// cr: Abdul MD
// lib/owneralert.js — Owner WhatsApp alerts (max 1 per type every 10 min) + crash-restart detector
'use strict'
const fs = require('fs')
const config = require('../config.js')
const { resolveDbPath, writeJsonAtomicSync } = require('./atomicjson.js')

const COOLDOWN_MS = 10 * 60 * 1000
const BOOT_FILE = resolveDbPath('boot-state.json')
const lastSent = new Map()

function pickSocket() {
  if (global.sock?.user) return global.sock
  if (global.mainSock?.user) return global.mainSock
  return null
}

function canSend(type, cooldownMs = COOLDOWN_MS) {
  const prev = lastSent.get(type) || 0
  return (Date.now() - prev) >= cooldownMs
}

async function notify(type, title, body, { force = false, cooldownMs = COOLDOWN_MS } = {}) {
  const key = String(type || 'general')
  if (!force && !canSend(key, cooldownMs)) return { ok: false, throttled: true }
  const ownerDigits = config.toDigits(process.env.OWNER_NUMBER || config.OWNER_NUMBER || '')
  const ownerJid = ownerDigits ? `${ownerDigits}@s.whatsapp.net` : ''
  const text = [
    `🔔 *ABDUL MD ALERT — ${title}*`,
    '',
    String(body || ''),
    '',
    `🕒 ${new Date().toLocaleString('en-GB', { timeZone: 'Asia/Karachi', hour12: true })}`
  ].join('\n')
  try { require('./webadmin.js').pushAlert('system', title, body, { type: key }) } catch {}
  const sock = pickSocket()
  if (!sock || !ownerJid) return { ok: false, queued: false, reason: 'socket_or_owner_unavailable' }
  lastSent.set(key, Date.now())
  try {
    const rawSend = typeof sock.__rawSend === 'function' ? sock.__rawSend : sock.sendMessage.bind(sock)
    await rawSend(ownerJid, { text })
    return { ok: true, sent: true }
  } catch (err) {
    return { ok: false, error: err?.message || String(err) }
  }
}

let crashedPreviously = false
function initBootTracker() {
  let prev = null
  try { prev = JSON.parse(fs.readFileSync(BOOT_FILE, 'utf8')) } catch {}
  if (prev && prev.clean === false && prev.pid && prev.pid !== process.pid) crashedPreviously = true
  try { writeJsonAtomicSync(BOOT_FILE, { clean: false, pid: process.pid, startedAt: Date.now() }) } catch {}
  const markClean = () => { try { writeJsonAtomicSync(BOOT_FILE, { clean: true, pid: process.pid, stoppedAt: Date.now() }) } catch {} }
  process.once('SIGINT', markClean)
  process.once('SIGTERM', markClean)
  return crashedPreviously
}
function consumeCrashFlag() { const was = crashedPreviously; crashedPreviously = false; return was }
function _resetThrottle() { lastSent.clear() }

module.exports = { notify, canSend, initBootTracker, consumeCrashFlag, COOLDOWN_MS, _resetThrottle }
