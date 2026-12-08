// cr: Abdul MD
// lib/watchdog.js — Automated Watchdog Alerts (RAM > 85%, Sub-Bot Offline, ABDUL X TECH API Down)
// Pushes instant WhatsApp alerts to Owner Number + logs into Web Admin Alerts feed.
'use strict'

const fs = require('fs')
const os = require('os')
const jstore = require('./jstore.js')
const config = require('../config.js')

const st = jstore.open('watchdog', {
  enabled: true,
  ramThresholdPct: 85,
  checkIntervalSec: 60,
  cooldownMin: 15,
  alertRam: true,
  alertSubbot: true,
  alertApi: true,
  notifyWhatsApp: true,
  ownerPhone: ''
})

function ensureSchema() {
  if (typeof st.data.enabled !== 'boolean') st.data.enabled = true
  if (!Number.isFinite(Number(st.data.ramThresholdPct))) st.data.ramThresholdPct = 85
  if (!Number.isFinite(Number(st.data.checkIntervalSec))) st.data.checkIntervalSec = 60
  if (!Number.isFinite(Number(st.data.cooldownMin))) st.data.cooldownMin = 15
  if (typeof st.data.alertRam !== 'boolean') st.data.alertRam = true
  if (typeof st.data.alertSubbot !== 'boolean') st.data.alertSubbot = true
  if (typeof st.data.alertApi !== 'boolean') st.data.alertApi = true
  if (typeof st.data.notifyWhatsApp !== 'boolean') st.data.notifyWhatsApp = true
  if (typeof st.data.ownerPhone !== 'string') st.data.ownerPhone = ''
}
ensureSchema()

let timer = null
const cooldowns = new Map()
const events = []
const knownOnlineSubbots = new Set()
let lastApiDown = false
let consecutiveApiFails = 0
let lastRamHigh = false
let lastSnapshot = {
  checkedAt: null,
  ramPct: 0,
  rssMB: 0,
  limitMB: 0,
  apiConfigured: false,
  apiOk: null,
  apiMs: 0,
  apiError: '',
  onlineSubbots: 0
}

function getContainerMemoryLimitBytes() {
  const envMB = Number(process.env.RAILWAY_MEMORY_LIMIT_MB || process.env.MEMORY_LIMIT_MB || 0)
  if (Number.isFinite(envMB) && envMB > 64) return envMB * 1024 * 1024
  for (const p of ['/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory/memory.limit_in_bytes']) {
    try {
      const raw = fs.readFileSync(p, 'utf8').trim()
      if (!raw || raw === 'max') continue
      const val = Number(raw)
      if (Number.isFinite(val) && val > 64 * 1024 * 1024 && val < os.totalmem() * 1.1) return val
    } catch {}
  }
  return 0
}

function measureRam() {
  const rss = process.memoryUsage().rss
  const cgroupLimit = getContainerMemoryLimitBytes()
  if (cgroupLimit > 0) {
    const pct = Math.min(100, Math.round((rss / cgroupLimit) * 100))
    return { pct, rssMB: Math.round(rss / 1048576), limitMB: Math.round(cgroupLimit / 1048576), mode: 'container' }
  }
  const total = os.totalmem() || 1
  const used = total - os.freemem()
  const pct = Math.min(100, Math.round((used / total) * 100))
  return { pct, rssMB: Math.round(rss / 1048576), limitMB: Math.round(total / 1048576), mode: 'host' }
}

function pickLiveSocket() {
  if (global.sock?.user) return global.sock
  try {
    const sb = require('./subbot.js')
    if (sb?.servers) {
      for (const srv of sb.servers.values()) {
        for (const entry of srv.sessions.values()) {
          if (entry && !entry.stopped && entry.status === 'connected' && entry.sock?.user) return entry.sock
        }
      }
    }
  } catch {}
  return null
}

function getTargetOwnerDigits() {
  const custom = config.toDigits(st.data.ownerPhone || '')
  return custom || config.toDigits(config.OWNER_NUMBER || '')
}

function canAlert(key, force = false) {
  if (force) return true
  const cdMs = Math.max(1, Number(st.data.cooldownMin) || 15) * 60000
  const prev = cooldowns.get(key) || 0
  return (Date.now() - prev) >= cdMs
}

function pushEvent(kind, title, message, waSent) {
  events.unshift({ t: Date.now(), kind, title, message, waSent: !!waSent })
  if (events.length > 40) events.length = 40
}

async function emitAlert(key, title, message, { force = false } = {}) {
  if (!canAlert(key, force)) return { sent: false, throttled: true }
  cooldowns.set(key, Date.now())

  try {
    require('./webadmin.js').pushAlert('watchdog', title, message, { key })
  } catch {}

  let waSent = false
  if (st.data.notifyWhatsApp) {
    const owner = getTargetOwnerDigits()
    const sock = pickLiveSocket()
    if (owner && sock) {
      try {
        const fn = (typeof sock.__rawSend === 'function') ? sock.__rawSend : sock.sendMessage.bind(sock)
        await fn(config.toJid(owner), {
          text: `🚨 *WATCHDOG ALERT — ${global.botname || config.botName || 'Abdul MD'}*\n\n*${title}*\n${message}\n\n🕒 ${new Date().toLocaleString('en-GB', { timeZone: 'Asia/Karachi' })}`
        })
        waSent = true
      } catch (e) {
        console.log('[WATCHDOG:WA]', e.message)
      }
    }
  }
  pushEvent(key, title, message, waSent)
  return { sent: true, waSent }
}

async function notifySubbotDrop(phone, serverName = '', reason = 'disconnected') {
  ensureSchema()
  const p = config.toDigits(phone || '')
  if (!p) return
  knownOnlineSubbots.delete(p)
  if (!st.data.enabled || !st.data.alertSubbot) return
  await emitAlert(
    `subbot:${p}`,
    `Sub-Bot Offline (+${p})`,
    `Number +${p}${serverName ? ` (${serverName})` : ''} offline ho gaya.\nReason: ${String(reason || 'connection closed').slice(0, 140)}`
  )
}

async function checkApiHealth() {
  const base = String(process.env.ABDUL_API_URL || '').trim().replace(/\/+$/, '')
  if (!base) return { configured: false, ok: null, ms: 0, error: '' }
  const t0 = Date.now()
  try {
    const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(8000) })
    const ms = Date.now() - t0
    if (r.ok) return { configured: true, ok: true, ms, error: '' }
    return { configured: true, ok: false, ms, error: `HTTP ${r.status}` }
  } catch (e) {
    return { configured: true, ok: false, ms: Date.now() - t0, error: e.name === 'TimeoutError' ? 'Timeout (8s)' : (e.message || 'Unreachable') }
  }
}

async function runCheck({ forceNotify = false } = {}) {
  ensureSchema()
  const ram = measureRam()
  const api = await checkApiHealth()

  const currentOnline = new Set()
  try {
    const sb = require('./subbot.js')
    if (sb?.servers) {
      for (const srv of sb.servers.values()) {
        for (const entry of srv.sessions.values()) {
          if (entry && !entry.stopped && entry.status === 'connected' && entry.sock?.user) {
            const ph = config.toDigits(entry.sock.user.id || entry.phone)
            if (ph) currentOnline.add(ph)
          }
        }
      }
    }
  } catch {}

  lastSnapshot = {
    checkedAt: Date.now(),
    ramPct: ram.pct,
    rssMB: ram.rssMB,
    limitMB: ram.limitMB,
    ramMode: ram.mode,
    apiConfigured: api.configured,
    apiOk: api.ok,
    apiMs: api.ms,
    apiError: api.error,
    onlineSubbots: currentOnline.size
  }

  if (!st.data.enabled && !forceNotify) return lastSnapshot

  const thresh = Math.max(50, Math.min(99, Number(st.data.ramThresholdPct) || 85))
  if (st.data.alertRam) {
    if (ram.pct >= thresh) {
      lastRamHigh = true
      await emitAlert(
        'ram',
        `High RAM Usage (${ram.pct}%)`,
        `Memory usage ${ram.pct}% par pahunch gayi hai (RSS: ${ram.rssMB} MB / Limit: ${ram.limitMB} MB · threshold ${thresh}%).`,
        { force: forceNotify }
      )
    } else if (lastRamHigh && ram.pct < thresh - 10) {
      lastRamHigh = false
      await emitAlert('ram_ok', 'RAM Usage Normal ✅', `Memory usage wapas normal ho gayi hai (${ram.pct}%, ${ram.rssMB} MB).`, { force: true })
    }
  }

  if (st.data.alertSubbot) {
    for (const prevPh of [...knownOnlineSubbots]) {
      if (!currentOnline.has(prevPh)) {
        knownOnlineSubbots.delete(prevPh)
        await emitAlert(
          `subbot:${prevPh}`,
          `Sub-Bot Dropped Offline (+${prevPh})`,
          `Paired sub-bot +${prevPh} ab online nahi hai. Admin panel ke Pairing tab se check ya restart karein.`,
          { force: forceNotify }
        )
      }
    }
    for (const ph of currentOnline) knownOnlineSubbots.add(ph)
  }

  if (st.data.alertApi && api.configured) {
    if (!api.ok) {
      consecutiveApiFails++
      if (consecutiveApiFails >= 3 || forceNotify) {
        lastApiDown = true
        await emitAlert('api_down', `ABDUL X TECH API Down (${consecutiveApiFails}x fails)`, `API (${process.env.ABDUL_API_URL}) lagatar ${consecutiveApiFails} martaba /health fail kar chuki hai.\nError: ${api.error} (${api.ms} ms)`, { force: forceNotify })
        try { await require('./owneralert.js').notify('api_down_3x', 'FULLMDAPI /health Down (3x)', `API (${process.env.ABDUL_API_URL}) lagatar ${consecutiveApiFails} dafa fail hui.\nError: ${api.error}`) } catch {}
      }
    } else {
      consecutiveApiFails = 0
      if (lastApiDown) {
        lastApiDown = false
        await emitAlert('api_ok', 'ABDUL X TECH API Recovered ✅', `API dobara online ho gayi hai (${api.ms} ms).`, { force: true })
      }
    }
  }

  return lastSnapshot
}

async function sendTestAlert() {
  const ram = measureRam()
  return emitAlert(
    'test',
    'Watchdog Test Alert ✅',
    `Watchdog active hai!\n• RAM: ${ram.pct}% (${ram.rssMB}/${ram.limitMB} MB)\n• Online Sub-Bots: ${lastSnapshot.onlineSubbots}\n• API: ${lastSnapshot.apiConfigured ? (lastSnapshot.apiOk ? `Online (${lastSnapshot.apiMs} ms)` : `Down (${lastSnapshot.apiError})`) : 'Not Set'}`,
    { force: true }
  )
}

function start() {
  ensureSchema()
  stop()
  const sec = Math.max(20, Math.min(600, Number(st.data.checkIntervalSec) || 60))
  setTimeout(() => { runCheck().catch(() => {}) }, 12000).unref()
  timer = setInterval(() => { runCheck().catch(() => {}) }, sec * 1000)
  timer.unref()
}

function stop() {
  if (timer) { clearInterval(timer); timer = null }
}

function updateConfig(patch = {}) {
  ensureSchema()
  if (typeof patch.enabled === 'boolean') st.data.enabled = patch.enabled
  if (patch.ramThresholdPct !== undefined) st.data.ramThresholdPct = Math.max(50, Math.min(99, parseInt(patch.ramThresholdPct, 10) || 85))
  if (patch.checkIntervalSec !== undefined) st.data.checkIntervalSec = Math.max(20, Math.min(600, parseInt(patch.checkIntervalSec, 10) || 60))
  if (patch.cooldownMin !== undefined) st.data.cooldownMin = Math.max(1, Math.min(180, parseInt(patch.cooldownMin, 10) || 15))
  if (typeof patch.alertRam === 'boolean') st.data.alertRam = patch.alertRam
  if (typeof patch.alertSubbot === 'boolean') st.data.alertSubbot = patch.alertSubbot
  if (typeof patch.alertApi === 'boolean') st.data.alertApi = patch.alertApi
  if (typeof patch.notifyWhatsApp === 'boolean') st.data.notifyWhatsApp = patch.notifyWhatsApp
  if (patch.ownerPhone !== undefined) st.data.ownerPhone = config.toDigits(patch.ownerPhone || '')
  st.save()
  start()
  return getStatus()
}

function getStatus() {
  ensureSchema()
  return {
    config: { ...st.data, effectiveOwner: getTargetOwnerDigits() },
    snapshot: lastSnapshot,
    events: events.slice()
  }
}

module.exports = {
  start,
  stop,
  runCheck,
  notifySubbotDrop,
  sendTestAlert,
  updateConfig,
  getStatus
}
