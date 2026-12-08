// cr: Abdul MD
// Deteksi flood: paigham beruntun se ek shakhs mein waqt singkat (LID & PN compatible)
'use strict'
const { createStore } = require('./store')
const { userOf, senderCandidates } = require('./utils')

const store = createStore('antispam', { groups: {} })
const WINDOW = 8000 // ms
const LIMIT = 6 // paigham mein WINDOW
const WARN_COOLDOWN = 60000

const track = new Map() // `${group}:${user}` -> [{ t, key }]
const lastWarn = new Map()

const enabled = (g) => !!store.data.groups[g]
function setEnabled(g, on) {
  if (on) store.data.groups[g] = true
  else delete store.data.groups[g]
  store.save()
}

function canonicalBucket(sender, msg) {
  const cands = senderCandidates(sender, msg)
  const pn = cands.find((c) => String(c).endsWith('@s.whatsapp.net'))
  return userOf(pn || cands[0] || sender)
}

// Catat ek paigham. Nateeja: null, ya { keys: [...paigham jo zaroorat hai delete kiya gaya], warn: boolean }
function check(group, sender, key, now = Date.now(), msg = null) {
  const id = `${group}:${canonicalBucket(sender, msg)}`
  const arr = (track.get(id) || []).filter((x) => now - x.t < WINDOW)
  arr.push({ t: now, key })
  if (arr.length < LIMIT) {
    track.set(id, arr)
    if (track.size > 5000) track.delete(track.keys().next().value)
    return null
  }
  track.delete(id)
  const warn = now - (lastWarn.get(id) || 0) > WARN_COOLDOWN
  if (warn) lastWarn.set(id, now)
  return { keys: arr.map((x) => x.key), warn }
}

module.exports = { enabled, setEnabled, check, WINDOW, LIMIT }
