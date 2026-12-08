// cr: Abdul MD
// Settings per group (antilink, welcome, leave) + handler member dakhil hon/bahir niklein (LID & atomic DB)
'use strict'
const fs = require('fs')
const { userOf, isBot, participantAliases, sameUser } = require('./utils')
const { resolveDbPath, writeJsonAtomicSync } = require('./atomicjson')

const file = resolveDbPath('groups.json')

let data = {}
try {
  data = JSON.parse(fs.readFileSync(file, 'utf8'))
} catch {}

let timer = null
let dirty = false

function flush() {
  clearTimeout(timer)
  timer = null
  if (!dirty) return
  dirty = false
  try {
    writeJsonAtomicSync(file, data, 2)
  } catch (err) {
    console.log('[GROUPS] nakaam save kar raha hai:', err.message)
  }
}

function save() {
  dirty = true
  clearTimeout(timer)
  timer = setTimeout(flush, 1000)
  if (timer.unref) timer.unref()
}

process.once('exit', flush)

const DEFAULTS = {
  antilink: 'off', // 'off' | 'wa' (link group WhatsApp) | 'all' (sab link)
  welcome: false,
  leave: false,
  welcomeText: 'Salam @user, Khush Aamdeed *@group*! 👋',
  leaveText: 'Mubarak rehta hai @user 👋'
}

const getGroup = (jid) => ({ ...DEFAULTS, ...(data[jid] || {}) })
const listGroups = () => Object.entries(data)

function setGroup(jid, patch) {
  data[jid] = { ...(data[jid] || {}), ...patch }
  save()
}

function resolveEventParticipant(p, metaParticipants = []) {
  const aliases = participantAliases(p)
  const matched = metaParticipants.find((m) =>
    participantAliases(m).some((x) => aliases.some((a) => sameUser(x, a)))
  )
  const all = [...new Set([...aliases, ...participantAliases(matched)].filter(Boolean))]
  const mentionJid = matched?.id || (typeof p === 'string' ? p : (p?.id || p?.jid || p?.phoneNumber || ''))
  const pnJid = all.find((x) => String(x).endsWith('@s.whatsapp.net')) || mentionJid
  return { all, mentionJid, pnJid }
}

// ---------- Plugin welcome / leave ----------
function greetingPlugin(kind, label, desc) {
  const textKey = `${kind}Text`
  return {
    name: kind,
    command: [kind],
    category: 'group',
    desc,
    usage: 'on|off|set <text>',
    admin: true,
    run: async ({ from, args, body, prefix, reply }) => {
      const sub = (args[0] || '').toLowerCase()
      const g = getGroup(from)

      if (sub === 'on' || sub === 'off') {
        setGroup(from, { [kind]: sub === 'on' })
        return reply(`Paigham ${label} ${sub === 'on' ? 'enabled' : 'turned OFF'}.`)
      }

      if (sub === 'set') {
        const text = body.match(/^\S+\s+set\s+([\s\S]+)/i)?.[1]?.trim()
        if (!text) {
          return reply(`Fill karein teksnya.\nMisaal: ${prefix}${kind} set ${DEFAULTS[textKey]}`)
        }
        setGroup(from, { [textKey]: text })
        return reply(`Text ${label} tabdeel kiya gaya.`)
      }

      await reply(
        [
          `*Paigham ${label.toUpperCase()}*`,
          `Status: ${g[kind] ? 'Active' : 'Dead'}`,
          `Text: ${g[textKey]}`,
          '',
          `${prefix}${kind} on | off`,
          `${prefix}${kind} set <text>`,
          'Placeholder: @user, @group'
        ].join('\n')
      )
    }
  }
}

// ---------- Event member dakhil hon / bahir niklein ----------
async function handleParticipants(sock, ev) {
  try {
    await require('./groupguard').onParticipants(sock, ev)
  } catch (err) {
    console.log('[GUARD] nakaam:', err.message)
  }
  const { id, participants, action } = ev
  if (action !== 'add' && action !== 'remove') return
  const kind = action === 'add' ? 'welcome' : 'leave'
  const g = getGroup(id)

  let extGroup = null
  try { extGroup = require('./ext/src/lib/haimiya-database.js').getDatabase().getGroup(id) } catch {}
  const extOn = !!extGroup && (kind === 'welcome' ? extGroup.welcome === true : extGroup.leave === true || extGroup.goodbye === true)

  let meta = null
  try { meta = await sock.groupMetadata(id) } catch {}
  const metaParts = Array.isArray(meta?.participants) ? meta.participants : []

  if (extOn) {
    try {
      const send = kind === 'welcome'
        ? require('./ext/plugins/e8/group/welcome.js').sendWelcomeMessage
        : require('./ext/plugins/e8/group/goodbye.js').sendGoodbyeMessage
      let okAll = true
      for (const p of participants || []) {
        const rp = resolveEventParticipant(p, metaParts)
        if (!rp.mentionJid || rp.all.some((j) => isBot(sock, j))) continue
        const r = await send(sock, id, rp.mentionJid, meta || { id, subject: '', participants: metaParts })
        if (r === false) okAll = false
      }
      if (okAll) return
    } catch (err) {
      console.log(`[${kind.toUpperCase()}] Card engine nakaam, istemal karein text normal:`, err.message)
    }
  }
  if (!g[kind] && !extOn) return

  const subject = meta?.subject || ''

  for (const p of participants || []) {
    const rp = resolveEventParticipant(p, metaParts)
    if (!rp.mentionJid || rp.all.some((j) => isBot(sock, j))) continue

    const rawText = (extGroup && (kind === 'welcome' ? extGroup.welcomeMsg : extGroup.goodbyeMsg)) || g[`${kind}Text`]
    const text = String(rawText)
      .replace(/@user\b|\{user\}|\{number\}/gi, `@${userOf(rp.pnJid)}`)
      .replace(/@group\b|\{group\}/gi, subject)

    let photo
    try {
      photo = await sock.profilePictureUrl(rp.pnJid, 'image')
    } catch {
      if (rp.mentionJid !== rp.pnJid) {
        try { photo = await sock.profilePictureUrl(rp.mentionJid, 'image') } catch {}
      }
    }

    try {
      if (photo) {
        await sock.sendMessage(id, { image: { url: photo }, caption: text, mentions: [rp.mentionJid] })
        continue
      }
    } catch {}
    await sock.sendMessage(id, { text, mentions: [rp.mentionJid] })
  }
}

module.exports = { listGroups, getGroup, setGroup, greetingPlugin, handleParticipants, flush }
