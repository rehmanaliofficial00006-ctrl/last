// cr: Abdul MD
// lib/anticall.js — ek hi jagah anti-call (off | reject | block). Owner ke calls kabhi reject nahi hote.
// State lib/ownerx.js mein: anticall (true/false) + callBlock (true = reject + block caller).
'use strict'

const st = require('./ownerx')

const WARN_GAP_MS = 60_000
const warned = new Map()

const digits = (j) => String(j || '').split('@')[0].split(':')[0].replace(/\D/g, '')

function getMode() {
  if (!st.data.anticall) return 'off'
  return st.data.callBlock ? 'block' : 'reject'
}

// mode: 'off' | 'reject' | 'block'  (return: mode jo set hua, ya null agar mode ghalat ho)
function setMode(mode) {
  const m = String(mode || '').toLowerCase()
  if (!['off', 'reject', 'block'].includes(m)) return null
  st.data.anticall = m !== 'off'
  st.data.callBlock = m === 'block'
  st.save()
  return m
}

// aliases jo user likh sakta hai: on/reject/tolak -> reject, off/mati/nonaktif -> off, block/blokir -> block
function parseMode(arg) {
  const a = String(arg || '').trim().toLowerCase()
  if (/^(on|1|true|aktif|nyala|reject|tolak)$/.test(a)) return 'reject'
  if (/^(off|0|false|mati|nonaktif)$/.test(a)) return 'off'
  if (/^(block|blok|blokir)$/.test(a)) return 'block'
  return null
}

// owner check: pehle lib/owners.js (extra owners + @lid yaad), fallback config.OWNER_NUMBER
// (taake owners.js load na ho tab bhi owner ke calls kabhi reject na hon)
function ownerDigits() {
  const out = new Set()
  try { const c = require('../config'); if (c.OWNER_NUMBER) out.add(digits(c.OWNER_NUMBER)) } catch {}
  try {
    const o = require('./owners')
    if (typeof o.all === 'function') for (const x of o.all()) out.add(digits(x))
  } catch {}
  out.delete('')
  return out
}

function isOwnerCall(sock, call) {
  const ids = [call.callerPn, call.fromAlt, call.callerLid, call.from, call.chatId].filter(Boolean).map(digits)
  const me = [sock?.user?.id, sock?.user?.lid].filter(Boolean).map(digits)
  const owners = ownerDigits()
  return ids.some((d) => d && (me.includes(d) || owners.has(d)))
}

async function handle(sock, calls) {
  const mode = getMode()
  if (mode === 'off') return

  for (const call of calls || []) {
    if (!call || call.status !== 'offer') continue
    try {
      if (isOwnerCall(sock, call)) continue

      const rejectJid = call.from || call.chatId
      if (!rejectJid) continue
      const actionJid = call.callerPn || call.fromAlt || rejectJid
      const warnKey = digits(actionJid) || rejectJid

      await sock.rejectCall(call.id, rejectJid)

      // group call: sirf reject, private message/block nahi
      if (call.isGroup) continue

      const last = warned.get(warnKey) || 0
      if (Date.now() - last > WARN_GAP_MS) {
        warned.set(warnKey, Date.now())
        if (warned.size > 500) warned.delete(warned.keys().next().value)
        await sock.sendMessage(actionJid, {
          text: mode === 'block'
            ? '📵 Bot calls receive nahi karta. Call karne ki wajah se aap block kar diye gaye hain.'
            : '📵 Bot calls receive nahi karta. Meherbani kar ke sirf text message bhejein.'
        }).catch(() => {})
      }
      if (mode === 'block') {
        await sock.updateBlockStatus(actionJid, 'block').catch(() => sock.updateBlockStatus(rejectJid, 'block'))
      }
    } catch (e) {
      console.log('[ANTICALL]', e?.message || e)
    }
  }
}

function attach(sock) {
  if (!sock || !sock.ev || sock.__abdulAntiCall) return
  sock.__abdulAntiCall = true
  sock.ev.on('call', (calls) => { handle(sock, calls).catch(() => {}) })
}

module.exports = { attach, handle, getMode, setMode, parseMode }
