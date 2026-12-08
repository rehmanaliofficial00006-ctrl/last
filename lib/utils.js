// cr: Abdul MD
'use strict'
const { downloadMediaMessage, normalizeMessageContent } = require('@whiskeysockets/baileys')
const pino = require('pino')

const logger = pino({ level: 'silent' })

const userOf = (jid) => String(jid || '').split('@')[0].split(':')[0]
const sameUser = (a, b) => !!a && !!b && userOf(a) === userOf(b)

function isBot(sock, jid) {
  return sameUser(jid, sock?.user?.id) || sameUser(jid, sock?.user?.lid)
}

function senderCandidates(senderOrList, msg) {
  const k = msg?.key || {}
  const raw = Array.isArray(senderOrList) ? senderOrList : [senderOrList]
  return [...new Set([
    ...raw,
    k.participant,
    k.participantAlt,
    k.participantPn,
    k.participant_pn,
    k.senderPn,
    k.remoteJidAlt
  ].filter(Boolean))]
}

function participantAliases(p) {
  if (!p) return []
  if (typeof p === 'string') return [p]
  return [p.id, p.jid, p.lid, p.phoneNumber, p.phone_number].filter(Boolean)
}

function resolveParticipant(participants, candidates) {
  const list = Array.isArray(candidates) ? candidates : [candidates]
  const clean = list.filter(Boolean)
  if (!clean.length) return null
  return (participants || []).find((p) =>
    participantAliases(p).some((x) => clean.some((c) => sameUser(x, c)))
  ) || null
}

function canonicalId(participant, fallbackJid) {
  if (participant) {
    const pn = participant.phoneNumber || participant.phone_number ||
      (String(participant.jid || '').endsWith('@s.whatsapp.net') ? participant.jid : '') ||
      (String(participant.id || '').endsWith('@s.whatsapp.net') ? participant.id : '')
    if (pn) return userOf(pn)
    if (participant.id) return userOf(participant.id)
  }
  return userOf(fallbackJid)
}

function formatUptime(sec) {
  sec = Math.floor(sec)
  const d = Math.floor(sec / 86400)
  const h = Math.floor((sec % 86400) / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  return [d && `${d} Day`, h && `${h} jam`, m && `${m} minute`, `${s} second`]
    .filter(Boolean)
    .join(' ')
}

async function getGroupInfo(sock, from, sender, msg = null) {
  let metadata = null
  try {
    metadata = await require('./speedcache.js').getGroupMetadata(sock, from)
  } catch {}
  const participants = Array.isArray(metadata?.participants) ? metadata.participants : []
  const safeMeta = metadata || { id: from, subject: '', participants }

  const me = resolveParticipant(participants, [sock?.user?.id, sock?.user?.lid])
  const cands = senderCandidates(sender, msg)
  const user = resolveParticipant(participants, cands)
  const fallbackJid = Array.isArray(sender) ? (sender[0] || '') : (sender || '')
  const memberJid = user?.id || user?.jid || fallbackJid

  return {
    metadata: safeMeta,
    participant: user,
    memberJid,
    canonicalId: canonicalId(user, memberJid || cands[0] || ''),
    isAdmin: !!user?.admin,
    isBotAdmin: !!me?.admin
  }
}

function getContextInfo(msg) {
  const m = normalizeMessageContent(msg?.message)
  if (!m) return undefined
  const type = Object.keys(m)[0]
  return m[type]?.contextInfo
}

// Text se paigham jo di-reply
function getQuotedText(msg) {
  const q = normalizeMessageContent(getContextInfo(msg)?.quotedMessage)
  return (
    q?.conversation ||
    q?.extendedTextMessage?.text ||
    q?.imageMessage?.caption ||
    q?.videoMessage?.caption ||
    ''
  )
}

// Lein target se mention, reply (including participantAlt), ya number mein argumen
function getTargets(msg, args = []) {
  const ci = getContextInfo(msg) || {}
  const set = new Set(ci.mentionedJid || [])
  if (ci.quotedMessage) {
    const qSender = ci.participantAlt || ci.participantPn || ci.participant
    if (qSender) set.add(qSender)
  }
  for (const a of args) {
    if (a.startsWith('@')) continue
    const n = a.replace(/[^0-9]/g, '')
    if (n.length >= 8 && n.length <= 15) set.add(`${n}@s.whatsapp.net`)
  }
  return [...set]
}

// Lein media se paigham wo khud ya se paigham jo mein-reply
async function getMedia(sock, msg, types) {
  const content = normalizeMessageContent(msg.message)
  let type = types.find((t) => content?.[t])
  let target = msg
  let info = type ? content[type] : null

  if (!type) {
    const ci = getContextInfo(msg)
    const quoted = normalizeMessageContent(ci?.quotedMessage)
    type = types.find((t) => quoted?.[t])
    if (!type) return null
    info = quoted[type]
    target = {
      key: {
        remoteJid: msg.key.remoteJid,
        id: ci.stanzaId,
        participant: ci.participant
      },
      message: ci.quotedMessage
    }
  }

  const buffer = await downloadMediaMessage(
    target,
    'buffer',
    {},
    { logger, reuploadRequest: sock.updateMediaMessage }
  )
  return { type, info, buffer }
}

module.exports = {
  userOf,
  sameUser,
  isBot,
  senderCandidates,
  participantAliases,
  resolveParticipant,
  canonicalId,
  formatUptime,
  getGroupInfo,
  getContextInfo,
  getQuotedText,
  getTargets,
  getMedia
}
