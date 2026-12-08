// cr: Abdul MD
// lib/miniinbox.js — Live Sub-Bot & Main Bot Mini Inbox (in-memory bounded ring buffer + direct reply)
'use strict'

const { normalizeMessageContent } = require('@whiskeysockets/baileys')
const config = require('../config.js')

const MAX_THREADS_PER_SESSION = 40
const MAX_MSGS_PER_THREAD = 40

const inboxStore = new Map()

function sessionKeyOf(sock) {
  if (!sock) return 'main'
  if (sock.__abdulIsMain) return 'main'
  const ph = config.toDigits(sock.__abdulSubPhone || sock.user?.id || '')
  return ph || 'main'
}

function mediaLabel(msg) {
  const c = normalizeMessageContent(msg?.message) || msg?.message || {}
  if (c.audioMessage) return c.audioMessage.ptt ? '🎙️ [Voice Note]' : '🎵 [Audio]'
  if (c.imageMessage) return '🖼️ [Image]'
  if (c.videoMessage) return '🎬 [Video]'
  if (c.stickerMessage) return '✨ [Sticker]'
  if (c.documentMessage) return `📄 [File: ${c.documentMessage.fileName || 'document'}]`
  if (c.contactMessage) return '👤 [Contact]'
  if (c.locationMessage) return '📍 [Location]'
  return ''
}

function getSessionMap(sKey) {
  let m = inboxStore.get(sKey)
  if (!m) {
    m = new Map()
    inboxStore.set(sKey, m)
  }
  return m
}

function recordMessage(sock, msg, { from, sender, pushName, isGroup, fromMe, body } = {}) {
  try {
    if (!from || from === 'status@broadcast' || from.endsWith('@newsletter')) return
    const sKey = sessionKeyOf(sock)
    const rawText = String(body || '').trim()
    const tag = rawText ? '' : mediaLabel(msg)
    const text = (rawText || tag).slice(0, 600)
    if (!text) return

    const sMap = getSessionMap(sKey)
    let thread = sMap.get(from)
    if (!thread) {
      if (sMap.size >= MAX_THREADS_PER_SESSION) {
        let oldestKey = null
        let oldestTs = Infinity
        for (const [k, v] of sMap) {
          if (v.lastTs < oldestTs) { oldestTs = v.lastTs; oldestKey = k }
        }
        if (oldestKey) sMap.delete(oldestKey)
      }
      const digits = config.toDigits(from)
      thread = {
        jid: from,
        title: isGroup ? `Group (${digits.slice(-6) || from.slice(0, 12)})` : (pushName && !fromMe ? String(pushName).slice(0, 40) : (digits ? `+${digits}` : from)),
        isGroup: !!isGroup,
        unread: 0,
        lastTs: 0,
        lastText: '',
        messages: []
      }
      sMap.set(from, thread)
    }

    const msgId = msg?.key?.id || `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    if (thread.messages.length && thread.messages[thread.messages.length - 1].id === msgId) return

    if (!isGroup && !fromMe && pushName && String(pushName).trim()) {
      thread.title = String(pushName).trim().slice(0, 40)
    }

    const ts = Date.now()
    const senderDigits = config.toDigits(sender || from)
    thread.messages.push({
      id: msgId,
      fromMe: !!fromMe,
      sender: senderDigits ? `+${senderDigits}` : '',
      name: fromMe ? 'Bot' : (String(pushName || '').trim().slice(0, 32) || (senderDigits ? `+${senderDigits}` : 'User')),
      text,
      ts
    })
    if (thread.messages.length > MAX_MSGS_PER_THREAD) {
      thread.messages.splice(0, thread.messages.length - MAX_MSGS_PER_THREAD)
    }
    thread.lastTs = ts
    thread.lastText = text.slice(0, 120)
    if (!fromMe) thread.unread = Math.min(99, (thread.unread || 0) + 1)
  } catch {}
}

function findSocketForSession(sessionKey) {
  const k = String(sessionKey || 'main').trim()
  if (k === 'main') {
    return global.sock?.user ? global.sock : null
  }
  try {
    const sb = require('./subbot.js')
    if (sb?.servers) {
      for (const srv of sb.servers.values()) {
        for (const entry of srv.sessions.values()) {
          if (!entry || entry.stopped || entry.status !== 'connected' || !entry.sock?.user) continue
          const ph = config.toDigits(entry.sock.user.id || entry.phone)
          if (ph === k) return entry.sock
        }
      }
    }
  } catch {}
  return null
}

function listSessions() {
  const out = []
  const mainOnline = !!global.sock?.user
  const mainPhone = config.toDigits(global.sock?.user?.id || global.__mainPairState?.phone || '')
  const mainThreads = inboxStore.get('main')
  let mainUnread = 0
  if (mainThreads) for (const t of mainThreads.values()) mainUnread += (t.unread || 0)
  out.push({
    key: 'main',
    label: mainPhone ? `Main Bot (+${mainPhone})` : 'Main Bot',
    online: mainOnline,
    threads: mainThreads ? mainThreads.size : 0,
    unread: mainUnread
  })

  try {
    const sb = require('./subbot.js')
    const seen = new Set()
    if (sb?.servers) {
      for (const srv of sb.servers.values()) {
        for (const entry of srv.sessions.values()) {
          if (!entry || entry.stopped || entry.status !== 'connected' || !entry.sock?.user) continue
          const ph = config.toDigits(entry.sock.user.id || entry.phone)
          if (!ph || seen.has(ph)) continue
          seen.add(ph)
          const tMap = inboxStore.get(ph)
          let unread = 0
          if (tMap) for (const t of tMap.values()) unread += (t.unread || 0)
          out.push({
            key: ph,
            label: `+${ph} (${srv.name})`,
            online: true,
            threads: tMap ? tMap.size : 0,
            unread
          })
        }
      }
    }
  } catch {}

  return out
}

function listThreads(sessionKey = 'main') {
  const sMap = inboxStore.get(String(sessionKey || 'main'))
  if (!sMap) return []
  return [...sMap.values()]
    .sort((a, b) => b.lastTs - a.lastTs)
    .map((t) => ({
      jid: t.jid,
      title: t.title,
      isGroup: t.isGroup,
      unread: t.unread || 0,
      lastTs: t.lastTs,
      lastText: t.lastText,
      count: t.messages.length
    }))
}

function getMessages(sessionKey = 'main', chatJid = '') {
  const sMap = inboxStore.get(String(sessionKey || 'main'))
  const thread = sMap?.get(String(chatJid || ''))
  if (!thread) return { thread: null, messages: [] }
  thread.unread = 0
  return {
    thread: { jid: thread.jid, title: thread.title, isGroup: thread.isGroup, lastTs: thread.lastTs },
    messages: thread.messages.slice()
  }
}

async function sendReply(sessionKey, chatJid, text) {
  const cleanText = String(text || '').trim().slice(0, 3500)
  if (!cleanText) throw new Error('Reply text khali hai.')
  let target = String(chatJid || '').trim()
  if (!target) throw new Error('Chat select karein.')
  if (!target.includes('@')) {
    const d = config.toDigits(target)
    if (!d || d.length < 7) throw new Error('Valid chat JID ya phone number dein.')
    target = config.toJid(d)
  }

  const sock = findSocketForSession(sessionKey)
  if (!sock) throw new Error(`Session "${sessionKey}" abhi online nahi hai.`)

  const fn = (typeof sock.__rawSend === 'function') ? sock.__rawSend : sock.sendMessage.bind(sock)
  const sent = await fn(target, { text: cleanText })
  recordMessage(sock, { key: { id: sent?.key?.id || `web_${Date.now()}` } }, {
    from: target,
    sender: sock.user?.id || '',
    pushName: 'Admin Panel',
    isGroup: target.endsWith('@g.us'),
    fromMe: true,
    body: cleanText
  })
  return { ok: true, id: sent?.key?.id || null, to: target }
}

module.exports = {
  recordMessage,
  listSessions,
  listThreads,
  getMessages,
  sendReply
}
