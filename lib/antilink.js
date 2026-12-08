// cr: Abdul MD
// Delete karein paigham contains link Group mein jo enabling antilink (LID & PN compatible)
'use strict'
const config = require('../config')
const { getGroup } = require('./groups')
const { getGroupInfo, userOf } = require('./utils')

const WA_LINK = /chat\.whatsapp\.com\/[A-Za-z0-9]{8,}/i
const ANY_LINK = /(https?:\/\/|www\.)\S+|chat\.whatsapp\.com\/\S+/i

const warns = new Map() // `${group}:${canonicalId}` -> violation count

// return true agar paigham ditindak (taake nahi processed dobara)
async function handleAntiLink(sock, msg, { from, sender, body, isOwner }) {
  const mode = getGroup(from).antilink
  if (mode === 'off' || !body) return false
  if (!(mode === 'all' ? ANY_LINK : WA_LINK).test(body)) return false
  if (isOwner) return false

  const info = await getGroupInfo(sock, from, sender, msg)
  if (info.isAdmin || !info.isBotAdmin) return false

  await sock.sendMessage(from, { delete: msg.key }).catch(() => {})

  const targetJid = info.memberJid || sender
  const canon = info.canonicalId || userOf(targetJid)
  const maxWarn = config.antilink?.maxWarn ?? 3
  const key = `${from}:${canon}`
  const count = (warns.get(key) || 0) + 1
  const tag = `@${canon}`

  if (maxWarn > 0 && count >= maxWarn) {
    warns.delete(key)
    await sock.sendMessage(from, {
      text: `${tag} nikala gaya kyunke bhej raha link ${maxWarn}x.`,
      mentions: [targetJid]
    })
    await sock.groupParticipantsUpdate(from, [targetJid], 'remove').catch(() => {})
  } else {
    warns.set(key, count)
    await sock.sendMessage(from, {
      text: `⚠️ ${tag}, forbidden bhej raha link Group mein ye!${maxWarn > 0 ? ` Warning ${count}/${maxWarn}.` : ''}`,
      mentions: [targetJid]
    })
  }
  return true
}

module.exports = { handleAntiLink }
