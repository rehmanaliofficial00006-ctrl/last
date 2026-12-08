// cr: Abdul MD
// Penjaga paigham: ban, AFK, antibadword, mute bot per group (LID & PN compatible)
'use strict'
const { createStore } = require('./store')
const { getGroup } = require('./groups')
const { getGroupInfo, getContextInfo, userOf, senderCandidates, formatUptime } = require('./utils')
const config = require('../config')
const warns = require('./warns')

const bans = createStore('bans', { users: {} })
const afkStore = createStore('afk', { users: {} })

// ---------- Ban ----------
const isBanned = (jid, msg = null) => senderCandidates(jid, msg).some((c) => !!bans.data.users[userOf(c)])
function ban(jid, reason) {
  bans.data.users[userOf(jid)] = { reason: reason || '-', time: Date.now() }
  bans.save()
}
function unban(jid) {
  const had = !!bans.data.users[userOf(jid)]
  delete bans.data.users[userOf(jid)]
  bans.save()
  return had
}
const banList = () => Object.entries(bans.data.users).map(([id, v]) => ({ id, ...v }))

// ---------- AFK ----------
function setAfk(jid, reason) {
  afkStore.data.users[userOf(jid)] = { reason: reason || '', since: Date.now(), jid }
  afkStore.save()
}

async function handleAfk(sock, msg, { from, sender, body, prefix }) {
  try {
    const users = afkStore.data.users
    if (!Object.keys(users).length) return
    const meCands = senderCandidates(sender, msg)
    const meIds = [...new Set(meCands.map(userOf).filter(Boolean))]
    const isAfkCmd = String(body || '').toLowerCase().startsWith(`${prefix}afk`)

    const matchedMe = meIds.find((id) => users[id])
    if (matchedMe && !isAfkCmd) {
      const secs = (Date.now() - users[matchedMe].since) / 1000
      delete users[matchedMe]
      afkStore.save()
      await sock.sendMessage(
        from,
        { text: `👋 @${matchedMe} ho chuka nahi AFK dobara (AFK dauran ${formatUptime(secs)}).`, mentions: [sender] },
        { quoted: msg }
      )
    }

    const ci = getContextInfo(msg) || {}
    const targetJids = [
      ...(ci.mentionedJid || []),
      ci.quotedMessage ? ci.participantAlt : null,
      ci.quotedMessage ? ci.participantPn : null,
      ci.quotedMessage ? ci.participant : null
    ].filter(Boolean)

    const seenIds = new Set()
    for (const jid of targetJids) {
      const id = userOf(jid)
      if (!id || seenIds.has(id) || meIds.includes(id)) continue
      seenIds.add(id)
      const a = users[id]
      if (!a) continue
      const mentionJid = String(jid).includes('@') ? jid : (a.jid || `${id}@s.whatsapp.net`)
      await sock.sendMessage(
        from,
        {
          text: `💤 @${id} ho raha AFK${a.reason ? `: ${a.reason}` : ''}\nSejak ${formatUptime((Date.now() - a.since) / 1000)} lalu.`,
          mentions: [mentionJid]
        },
        { quoted: msg }
      )
    }
  } catch (err) {
    console.log('[AFK]', err.message)
  }
}

// ---------- Antibadword ----------
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

async function handleBadWord(sock, msg, { from, sender, body, isOwner }) {
  const g = getGroup(from)
  if (!g.badword || !g.badwords?.length || !body || isOwner) return false

  const hit = g.badwords.find((w) => new RegExp(`(^|[^a-z0-9])${esc(w)}([^a-z0-9]|$)`, 'i').test(body))
  if (!hit) return false

  const info = await getGroupInfo(sock, from, sender, msg)
  if (info.isAdmin || !info.isBotAdmin) return false

  await sock.sendMessage(from, { delete: msg.key }).catch(() => {})
  const targetJid = info.memberJid || sender
  const canon = info.canonicalId || userOf(targetJid)
  const limit = config.warnLimit ?? 3
  const count = warns.add(from, canon, 'Word terlarang')
  const tag = `@${canon}`

  if (count >= limit) {
    warns.clear(from, canon)
    await sock.sendMessage(from, { text: `${tag} nikala gaya kyunke melanggar qawaneen Word ${limit}x.`, mentions: [targetJid] })
    await sock.groupParticipantsUpdate(from, [targetJid], 'remove').catch(() => {})
  } else {
    await sock.sendMessage(from, {
      text: `⚠️ ${tag}, jaga ucapanmu! Warning ${count}/${limit}.`,
      mentions: [targetJid]
    })
  }
  return true
}

// ---------- Mute bot per group ----------
async function isMutedFor(sock, { from, sender, command, msg = null }) {
  if (!getGroup(from).muted) return false
  if (['botmute', 'mutebot'].includes(command)) return false
  try {
    return !(await getGroupInfo(sock, from, sender, msg)).isAdmin
  } catch {
    return false
  }
}

module.exports = { isBanned, ban, unban, banList, setAfk, handleAfk, handleBadWord, isMutedFor }
