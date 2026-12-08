// cr: Abdul MD
// lib/webadmin.js — Unified Secure /admin Control Panel (replaces Telegram Admin Bot) + /status page
// Security: strong password policy, 5-fail/15m IP lockout, expiring HttpOnly cookie sessions,
// per-session CSRF token + Origin check, password re-prompt & audit log on sensitive actions.
'use strict'

const crypto = require('crypto')
const os = require('os')
const config = require('../config.js')
const st = require('./jstore.js').open('webadmin', {
  pw: null,
  expiry: {},
  pairs: [],
  off: {},
  offCat: {},
  errs: [],
  publicPairing: true,
  alerts: [],
  alertCfg: { newPair: true, verified: true, disconnect: true, tickets: true },
  tickets: [],
  audit: []
})

// Ensure backwards-compatible migration of existing webadmin.json in DATA_DIR
function ensureSchema() {
  if (!st.data.expiry || typeof st.data.expiry !== 'object') st.data.expiry = {}
  if (!Array.isArray(st.data.pairs)) st.data.pairs = []
  if (!st.data.off || typeof st.data.off !== 'object') st.data.off = {}
  if (!st.data.offCat || typeof st.data.offCat !== 'object') st.data.offCat = {}
  if (!Array.isArray(st.data.errs)) st.data.errs = []
  if (typeof st.data.publicPairing !== 'boolean') st.data.publicPairing = true
  if (!Array.isArray(st.data.alerts)) st.data.alerts = []
  if (!st.data.alertCfg || typeof st.data.alertCfg !== 'object') {
    st.data.alertCfg = { newPair: true, verified: true, disconnect: true, tickets: true }
  }
  if (!Array.isArray(st.data.tickets)) st.data.tickets = []
  if (!Array.isArray(st.data.audit)) st.data.audit = []
}
ensureSchema()

const MAX_FAILS = 5
const LOCK_MS = 15 * 60 * 1000
const SESSION_MS = 2 * 3600 * 1000
const COOKIE_NAME = 'abdul_admin_sid'

const fails = new Map()
const sessions = new Map()
const pendingBroadcasts = new Map()
const waMsgRate = new Map()
let lastBroadcastAt = 0

const lazy = (f) => { try { return require(f) } catch { return null } }
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest()
const safeEq = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false
  return crypto.timingSafeEqual(sha(a), sha(b))
}

function ipOf(req) {
  const x = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean)
  return x.length ? x[x.length - 1] : (req.socket.remoteAddress || 'unknown')
}

function isHttps(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase()
  return proto === 'https' || !!req.socket.encrypted
}

function parseCookies(req) {
  const out = {}
  const raw = String(req.headers.cookie || '')
  for (const part of raw.split(';')) {
    const i = part.indexOf('=')
    if (i < 1) continue
    const k = part.slice(0, i).trim()
    const v = part.slice(i + 1).trim()
    try { out[k] = decodeURIComponent(v) } catch { out[k] = v }
  }
  return out
}

function secHeaders(extra = {}) {
  return {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    ...extra
  }
}

function json(res, code, o, extra = {}) {
  res.writeHead(code, secHeaders({ 'Content-Type': 'application/json; charset=utf-8', ...extra }))
  res.end(JSON.stringify(o))
}

function page(res, html) {
  res.writeHead(200, secHeaders({ 'Content-Type': 'text/html; charset=utf-8' }))
  res.end(html)
}

function readRawBody(req, maxBytes = 256 * 1024) {
  return new Promise((resolve, reject) => {
    const cl = Number(req.headers['content-length'] || 0)
    if (Number.isFinite(cl) && cl > maxBytes) {
      const e = new Error(`Payload bohot bara hai (max ${Math.round(maxBytes / 1024)} KB).`)
      e.status = 413
      return reject(e)
    }
    const chunks = []
    let size = 0
    let done = false
    req.on('data', (c) => {
      if (done) return
      size += c.length
      if (size > maxBytes) {
        done = true
        const e = new Error(`Payload bohot bara hai (max ${Math.round(maxBytes / 1024)} KB).`)
        e.status = 413
        req.resume()
        return reject(e)
      }
      chunks.push(c)
    })
    req.on('end', () => { if (!done) { done = true; resolve(Buffer.concat(chunks)) } })
    req.on('error', () => { if (!done) { done = true; reject(new Error('Request read error')) } })
  })
}

async function readJson(req, maxBytes = 256 * 1024) {
  const buf = await readRawBody(req, maxBytes)
  if (!buf.length) return {}
  try {
    const parsed = JSON.parse(buf.toString('utf8'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

// ---------- Strong Password, Lockout, Sessions & CSRF ----------
const WEAK_LIST = new Set([
  'password', 'password123', 'admin123', 'admin1234', '12345678', '1234567890',
  'qwerty123', 'abdulmd123', 'letmein123', 'changeme123'
])

function passwordPolicyError(p) {
  const s = String(p || '')
  if (s.length < 10) return 'Password kam az kam 10 characters ka hona chahiye.'
  if (s.length > 128) return 'Password 128 characters se zyada nahi ho sakta.'
  if (!/[a-z]/.test(s) || !/[A-Z]/.test(s) || !/[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(s)) {
    return 'Password mein uppercase, lowercase aur kam az kam ek number ya symbol hona zaroori hai.'
  }
  if (WEAK_LIST.has(s.toLowerCase())) return 'Ye password bohot kamzor hai. Mazboot password rakhein.'
  return ''
}

function getFallbackEnvPassword() {
  return String(global.__ownerMenuPassword || process.env.OWNER_MENU_PASSWORD || '')
}

function isUsingWeakPassword() {
  if (st.data.pw) return false
  return !!passwordPolicyError(getFallbackEnvPassword())
}

function checkPw(p) {
  p = String(p || '')
  if (!p) return false
  const w = st.data.pw
  if (w && w.salt && w.hash) {
    try {
      return crypto.timingSafeEqual(crypto.scryptSync(p, w.salt, 32), Buffer.from(w.hash, 'hex'))
    } catch {
      return false
    }
  }
  const envPw = getFallbackEnvPassword()
  if (!envPw) return false
  return safeEq(p, envPw)
}

function setPw(p) {
  const salt = crypto.randomBytes(16).toString('hex')
  st.data.pw = { salt, hash: crypto.scryptSync(String(p), salt, 32).toString('hex'), updatedAt: Date.now() }
  st.save()
}

// Fixed lockout logic: never clear fail counter until lockout expires
function locked(ip) {
  const f = fails.get(ip)
  if (!f) return false
  if (f.until > Date.now()) return true
  if (f.until) fails.delete(ip)
  return false
}

function recordFail(ip) {
  const now = Date.now()
  const f = fails.get(ip) || { n: 0, until: 0 }
  if (f.until && f.until <= now) { f.n = 0; f.until = 0 }
  f.n++
  if (f.n >= MAX_FAILS) f.until = now + LOCK_MS
  fails.set(ip, f)
  if (fails.size > 2000) fails.clear()
}

function sweepSessions() {
  const now = Date.now()
  for (const [k, s] of sessions) if (s.expiresAt <= now) sessions.delete(k)
  for (const [k, b] of pendingBroadcasts) if (b.expiresAt <= now) pendingBroadcasts.delete(k)
}
setInterval(sweepSessions, 5 * 60 * 1000).unref()

function createSession(req) {
  const sid = crypto.randomBytes(32).toString('hex')
  const csrf = crypto.randomBytes(24).toString('hex')
  const now = Date.now()
  sessions.set(sid, {
    sid,
    csrf,
    ip: ipOf(req),
    createdAt: now,
    expiresAt: now + SESSION_MS
  })
  if (sessions.size > 200) sweepSessions()
  return { sid, csrf, expiresAt: now + SESSION_MS }
}

function getSession(req) {
  const cookies = parseCookies(req)
  const sid = cookies[COOKIE_NAME] || String(req.headers['x-admin-token'] || '').trim()
  if (!sid) return null
  const sess = sessions.get(sid)
  if (!sess) return null
  if (sess.expiresAt <= Date.now()) {
    sessions.delete(sid)
    return null
  }
  return sess
}

function sameOriginOk(req) {
  const host = String(req.headers.host || '').toLowerCase()
  if (!host) return true
  const origin = String(req.headers.origin || '').trim()
  if (origin) {
    try { return new URL(origin).host.toLowerCase() === host } catch { return false }
  }
  const ref = String(req.headers.referer || '').trim()
  if (ref) {
    try { return new URL(ref).host.toLowerCase() === host } catch { return false }
  }
  return true
}

function checkCsrf(req, sess) {
  if (!sameOriginOk(req)) return false
  const given = String(req.headers['x-csrf-token'] || '').trim()
  return safeEq(given, sess.csrf)
}

function sessionCookieHeader(req, sid, clear = false) {
  const parts = [
    `${COOKIE_NAME}=${clear ? '' : sid}`,
    'Path=/admin',
    'HttpOnly',
    'SameSite=Strict',
    clear ? 'Max-Age=0' : `Max-Age=${Math.floor(SESSION_MS / 1000)}`
  ]
  if (isHttps(req)) parts.push('Secure')
  return parts.join('; ')
}

// ---------- Audit Log, Alerts & Support Tickets ----------
function auditLog(action, detail = '', ip = '', ok = true) {
  ensureSchema()
  st.data.audit.push({
    t: Date.now(),
    ip: String(ip || '').slice(0, 64),
    action: String(action || '').slice(0, 60),
    detail: String(detail || '').slice(0, 240),
    ok: !!ok
  })
  if (st.data.audit.length > 500) st.data.audit = st.data.audit.slice(-500)
  st.save()
}

function pushAlert(kind, title, message, meta = {}) {
  ensureSchema()
  const cfg = st.data.alertCfg || {}
  if (kind in cfg && !cfg[kind]) return false
  st.data.alerts.push({
    id: crypto.randomBytes(6).toString('hex'),
    t: Date.now(),
    kind: String(kind || 'info'),
    title: String(title || 'Alert').slice(0, 100),
    message: String(message || '').slice(0, 400),
    meta: meta && typeof meta === 'object' ? meta : {},
    read: false
  })
  if (st.data.alerts.length > 200) st.data.alerts = st.data.alerts.slice(-200)
  st.save()
  return true
}

// Replaces lib/tg/index.js notifyNewPair / forgetPair / notifyVerified
async function notifyNewPair(info = {}) {
  try {
    const p = config.toDigits(info.phone || '')
    if (!p) return false
    const name = String(info.name || 'Not Set').slice(0, 60)
    const srv = info.isMain ? 'Main Bot' : (info.serverName || `Server #${info.serverId || '?'}`)
    const src = String(info.source || 'Web Pair')
    const verified = !!info.verified
    pushAlert(
      'newPair',
      info.isMain ? 'Main Bot Connected' : `Naya Device Pair Hua (+${p})`,
      `${name} (+${p}) | ${srv} | ${src} | Verified: ${verified ? 'Yes' : 'Pending'}`,
      { phone: p, name, server: srv, source: src, verified, isMain: !!info.isMain }
    )
    return true
  } catch {
    return false
  }
}

function forgetPair(phone) {
  try {
    const p = config.toDigits(phone || '')
    if (!p) return false
    pushAlert('disconnect', `Device Unpaired (+${p})`, `Number +${p} ka session unpair / remove ho gaya.`, { phone: p })
    return true
  } catch {
    return false
  }
}

async function notifyVerified(phone) {
  try {
    const p = config.toDigits(phone || '')
    if (!p) return false
    pushAlert('verified', `Number Verified (+${p})`, `Number +${p} ab verified hai aur commands use kar sakta hai.`, { phone: p })
    return true
  } catch {
    return false
  }
}

function addTicket({ phone = '', subject = '', message = '', source = 'admin' } = {}) {
  ensureSchema()
  const tk = {
    id: 'TK-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
    t: Date.now(),
    phone: config.toDigits(phone || ''),
    subject: String(subject || 'Support Request').trim().slice(0, 100),
    message: String(message || '').trim().slice(0, 800),
    source: String(source || 'admin').slice(0, 32),
    status: 'open',
    replies: []
  }
  st.data.tickets.unshift(tk)
  if (st.data.tickets.length > 200) st.data.tickets = st.data.tickets.slice(0, 200)
  st.save()
  pushAlert('tickets', `Naya Support Ticket (${tk.id})`, `${tk.subject}${tk.phone ? ` (+${tk.phone})` : ''}`, { ticketId: tk.id })
  return tk
}

function isPublicPairingEnabled() {
  ensureSchema()
  return st.data.publicPairing !== false
}

// ---------- Command ON/OFF + Error Tracking (called from bot.js) ----------
const cname = (p, c) => String([].concat(p.command || c)[0] || c).toLowerCase()
function blocked(plugin, command, isOwner) {
  if (isOwner) return false
  const raw = String(command || '').toLowerCase()
  const canon = cname(plugin, command)
  return !!(st.data.off[canon] || st.data.off[raw] || (plugin.category && st.data.offCat[plugin.category]))
}
function disableCommand(name, reason = '') {
  const n = String(name || '').toLowerCase().trim()
  if (!n) return false
  st.data.off[n] = true
  if (reason) pushAlert('cmd_health', `Command Auto-Disabled: .${n}`, reason, { cmd: n })
  st.save()
  return true
}
function enableCommand(name) {
  const n = String(name || '').toLowerCase().trim()
  if (!n) return false
  delete st.data.off[n]
  try { require('./cmdstats.js').resetFailures(n) } catch {}
  st.save()
  return true
}

function err(command, e) {
  st.data.errs.push({ t: Date.now(), cmd: String(command), msg: String(e?.message || e).slice(0, 200) })
  if (st.data.errs.length > 100) st.data.errs.shift()
  st.save()
}

// ---------- Pairing stats tracker ----------
function trackPair(res) {
  const end = res.end.bind(res)
  res.end = (chunk, ...a) => {
    try {
      const j = JSON.parse(String(chunk || '{}'))
      st.data.pairs.push({ t: Date.now(), ok: !!j.ok, code: j.code || '' })
      if (st.data.pairs.length > 2000) st.data.pairs.shift()
      st.save()
    } catch {}
    return end(chunk, ...a)
  }
}

function pairStats() {
  const now = Date.now()
  const d = st.data.pairs.filter((x) => now - x.t < 864e5)
  const h = Array(24).fill(0)
  for (const x of d) if (x.ok) h[23 - Math.min(23, Math.floor((now - x.t) / 36e5))]++
  return { ok24: d.filter((x) => x.ok).length, fail24: d.filter((x) => !x.ok).length, perHour: h }
}

// ---------- Expiry Sweeper ----------
setInterval(async () => {
  const sb = lazy('./subbot.js')
  if (!sb) return
  for (const [ph, t] of Object.entries(st.data.expiry)) {
    if (t < Date.now()) {
      try { await sb.unpair(ph) } catch {}
      delete st.data.expiry[ph]
      st.save()
    }
  }
}, 5 * 60e3).unref()

// ---------- Private ABDUL X TECH API Status ----------
let apiCache = { t: 0, v: null }
async function apiInfo(force) {
  const base = String(process.env.ABDUL_API_URL || '').trim().replace(/\/+$/, '')
  if (!base) return { configured: false }
  if (!force && Date.now() - apiCache.t < 60e3 && apiCache.v) return apiCache.v
  const t0 = Date.now()
  let v
  try {
    const ab = lazy('./abdulapi.js')
    const r = ab && typeof ab.getStatusDetail === 'function'
      ? await ab.getStatusDetail({ timeout: 8000 })
      : await (async () => {
          const k = String(process.env.ABDUL_API_KEY || '').trim()
          const res = await fetch(`${base}/api/status-detail`, { headers: k ? { 'x-api-key': k } : {}, signal: AbortSignal.timeout(8000) })
          const data = await res.json().catch(() => ({}))
          return { ok: res.ok && data?.status !== false, status: res.status, data }
        })()
    const j = r.data || {}
    v = {
      configured: true, url: base, ok: !!r.ok, ms: Date.now() - t0,
      total: j.total, ready: j.ready, needKey: j.needKey,
      missing: j.missing || [], tools: j.tools || [],
      error: r.ok ? undefined : (j.error || `HTTP ${r.status}`)
    }
  } catch (e) {
    v = { configured: true, url: base, ok: false, ms: Date.now() - t0, error: e.message }
  }
  apiCache = { t: Date.now(), v }
  return v
}

function pickLiveWaSocket() {
  if (global.sock?.user) return global.sock
  const sb = lazy('./subbot.js')
  if (sb?.servers) {
    for (const srv of sb.servers.values()) {
      for (const entry of srv.sessions.values()) {
        if (entry && !entry.stopped && entry.status === 'connected' && entry.sock?.user) return entry.sock
      }
    }
  }
  return null
}

function listConnectedSubBots() {
  const sb = lazy('./subbot.js')
  const out = []
  if (!sb?.servers) return out
  for (const srv of sb.servers.values()) {
    for (const entry of srv.sessions.values()) {
      if (!entry || entry.stopped || entry.status !== 'connected' || !entry.sock?.user) continue
      const phone = config.toDigits(entry.sock.user.id || entry.phone)
      if (!phone) continue
      out.push({ phone, serverName: srv.name, sock: entry.sock })
    }
  }
  return out
}

function csvCell(v) {
  let s = String(v ?? '').replace(/\r?\n/g, ' ')
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s
  return `"${s.replace(/"/g, '""')}"`
}

function overview() {
  const sb = lazy('./subbot.js'), maint = lazy('./maint.js'), cs = lazy('./cmdstats.js')
  const servers = sb ? sb.getServerList() : []
  const unreadAlerts = st.data.alerts.filter((a) => !a.read).length
  const openTickets = st.data.tickets.filter((t) => t.status === 'open').length
  return {
    bot: global.botname || config.botName || 'Abdul MD',
    ownerNumber: config.OWNER_NUMBER,
    main: (global.__mainPairState || {}).status || 'starting',
    mainPhone: (global.__mainPairState || {}).phone || null,
    uptime: Math.floor(process.uptime()),
    memMB: Math.round(process.memoryUsage().rss / 1048576),
    heapMB: Math.round(process.memoryUsage().heapUsed / 1048576),
    freeGB: +(os.freemem() / 1073741824).toFixed(1),
    totalGB: +(os.totalmem() / 1073741824).toFixed(1),
    node: process.version,
    servers,
    active: sb ? sb.activeCount() : 0,
    capacity: sb ? sb.getTotalCapacity() : 0,
    maint: maint ? maint.get() : { enabled: false, reason: '' },
    publicPairing: isPublicPairingEnabled(),
    commandsRun: cs ? cs.total() : 0,
    plugins: (global.__vanPlugins ? global.__vanPlugins().length : 0),
    pairs: pairStats(),
    unreadAlerts,
    openTickets,
    weakPassword: isUsingWeakPassword()
  }
}

// Re-authentication check for sensitive actions (.env edit, restart)
function requireReauth(req, b, action, detail, ip) {
  const pw = String(b?.confirmPassword || req.headers['x-confirm-password'] || '')
  if (!checkPw(pw)) {
    auditLog(action, `Re-auth failed: ${detail}`, ip, false)
    return false
  }
  return true
}

// ---------- Admin API Router ----------
async function api(req, res, p, q) {
  const ip = ipOf(req)

  // 1) Login endpoint (no session required, strict lockout)
  if (p === '/admin/api/login' && req.method === 'POST') {
    if (locked(ip)) return json(res, 429, { ok: false, error: 'Bohot zyada ghalat koshishein. 15 minute baad dobara try karein.' })
    const b = await readJson(req, 8192)
    if (!checkPw(b.password)) {
      recordFail(ip)
      auditLog('login_fail', 'Wrong admin password', ip, false)
      return json(res, 401, { ok: false, error: 'Ghalat password.' })
    }
    fails.delete(ip)
    const sess = createSession(req)
    auditLog('login_ok', 'Admin panel unlocked', ip, true)
    return json(
      res,
      200,
      {
        ok: true,
        csrf: sess.csrf,
        expiresInMin: Math.floor(SESSION_MS / 60000),
        weakPassword: isUsingWeakPassword()
      },
      { 'Set-Cookie': sessionCookieHeader(req, sess.sid) }
    )
  }

  // 2) Server-side session check for EVERY other /admin/api/* route
  const sess = getSession(req)
  if (!sess) return json(res, 401, { ok: false, error: 'Session expire ho gaya hai ya login nahi hai. Dobara login karein.' })

  // 3) CSRF check for every non-GET request
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    if (!checkCsrf(req, sess)) {
      auditLog('csrf_blocked', `${req.method} ${p}`, ip, false)
      return json(res, 403, { ok: false, error: 'CSRF check fail ho gaya. Page refresh kar ke dobara try karein.' })
    }
  }

  // Session info / CSRF sync on reload
  if (p === '/admin/api/me') {
    return json(res, 200, {
      ok: true,
      csrf: sess.csrf,
      expiresAt: sess.expiresAt,
      weakPassword: isUsingWeakPassword()
    })
  }

  if (p === '/admin/api/logout' && req.method === 'POST') {
    sessions.delete(sess.sid)
    auditLog('logout', 'Admin logged out', ip, true)
    return json(res, 200, { ok: true }, { 'Set-Cookie': sessionCookieHeader(req, '', true) })
  }

  const sb = lazy('./subbot.js')
  const pv = lazy('./pairverify.js')
  const fj = lazy('./forcejoin.js')
  const guard = lazy('./guard.js')
  const premx = lazy('./premx.js')
  const promo = lazy('./promocode.js')
  const owners = lazy('./owners.js')
  const dbMod = lazy('./db.js')
  const maint = lazy('./maint.js')
  const bc = lazy('./botcustom.js')
  const apistore = lazy('./apistore.js')
  const envstore = lazy('./envstore.js')
  const backup = lazy('./backup.js')
  const cmdstats = lazy('./cmdstats.js')
  const referral = lazy('./referral.js')
  const miniinbox = lazy('./miniinbox.js')
  const watchdog = lazy('./watchdog.js')
  const voiceai = lazy('./voiceai.js')

  // ---------- OVERVIEW & GLOBAL TOGGLES ----------
  if (p === '/admin/api/overview') return json(res, 200, { ok: true, ...overview() })

  if (p === '/admin/api/maint' && req.method === 'POST') {
    const b = await readJson(req, 8192)
    const state = maint ? maint.set(!!b.enabled, b.reason) : { enabled: false }
    auditLog('maintenance', `enabled=${state.enabled}`, ip, true)
    return json(res, 200, { ok: true, maint: state })
  }

  if (p === '/admin/api/public-pairing' && req.method === 'POST') {
    const b = await readJson(req, 4096)
    st.data.publicPairing = !!b.enabled
    st.save()
    auditLog('public_pairing', `enabled=${st.data.publicPairing}`, ip, true)
    return json(res, 200, { ok: true, publicPairing: st.data.publicPairing })
  }

  // ---------- PAIRING (Main Bot + User Code/QR + List + Verify + ForceJoin) ----------
  if (p === '/admin/api/pairing') {
    const list = sb ? sb.listSessions() : []
    const vStats = pv ? pv.listStats() : { enabled: false, verified: [], pending: [] }
    const fjData = fj ? fj.getData() : { enabled: true, channels: [], groups: [] }
    return json(res, 200, {
      ok: true,
      main: global.__mainPairState || { status: 'starting' },
      publicPairing: isPublicPairingEnabled(),
      servers: sb ? sb.getServerList() : [],
      list: list.map((s) => ({
        ...s,
        expiry: st.data.expiry[s.phone] || null,
        verified: pv ? pv.isVerified(s.phone) : true
      })),
      verify: vStats,
      forcejoin: fjData
    })
  }

  if (p === '/admin/api/pairing/main' && req.method === 'POST') {
    const b = await readJson(req, 8192)
    const mode = b.mode === 'qr' ? 'qr' : 'code'
    const phone = config.toDigits(b.phone || config.OWNER_NUMBER)
    if (typeof global.__pairMainViaWeb !== 'function') {
      return json(res, 500, { ok: false, error: 'Main bot pair handler tayyar nahi hai.' })
    }
    try {
      const r = await global.__pairMainViaWeb(phone, mode)
      auditLog('main_pair', `mode=${mode} phone=+${phone}`, ip, !!r.ok)
      return json(res, r.ok ? 200 : 400, r)
    } catch (e) {
      return json(res, 500, { ok: false, error: e.message || 'Main bot pairing fail ho gayi.' })
    }
  }

  if (p === '/admin/api/pairing/user' && req.method === 'POST') {
    const b = await readJson(req, 8192)
    if (!sb) return json(res, 500, { ok: false, error: 'Subbot module mojood nahi hai.' })
    const mode = b.mode === 'qr' ? 'qr' : 'code'
    const serverId = parseInt(b.serverId, 10) || 0
    let cleanPhone = ''
    if (mode === 'code') {
      const v = config.validatePhone(b.phone)
      if (!v.ok) return json(res, 400, { ok: false, error: v.error })
      cleanPhone = v.digits
    } else {
      cleanPhone = config.toDigits(b.phone || '')
    }
    const userJid = cleanPhone ? config.toJid(cleanPhone) : `qr_${Date.now()}@s.whatsapp.net`
    try {
      const r = await sb.startConnect(userJid, cleanPhone, null, { mode, serverId, source: 'admin' })
      auditLog('user_pair', `mode=${mode} phone=+${cleanPhone || 'qr'} server=${serverId}`, ip, !!r.ok)
      return json(res, r.ok ? 200 : 400, r)
    } catch (e) {
      return json(res, 500, { ok: false, error: e.message || 'User pairing fail ho gayi.' })
    }
  }

  if (p === '/admin/api/subbots') {
    const list = sb ? sb.listSessions() : []
    return json(res, 200, {
      ok: true,
      list: list.map((s) => ({
        ...s,
        expiry: st.data.expiry[s.phone] || null,
        verified: pv ? pv.isVerified(s.phone) : true
      }))
    })
  }

  if (p === '/admin/api/subbots/action' && req.method === 'POST') {
    const b = await readJson(req, 8192)
    const ph = config.toDigits(b.phone || '')
    if (!sb) return json(res, 500, { ok: false, error: 'Subbot module missing' })
    if (b.action === 'restart_all') {
      const list = sb.listSessions()
      let n = 0
      for (const s of list) { try { if (await sb.restartSession(s.phone)) n++ } catch {} }
      auditLog('subbots_restart_all', `restarted=${n}`, ip, true)
      return json(res, 200, { ok: true, count: n })
    }
    if (!ph) return json(res, 400, { ok: false, error: 'Valid phone number darj karein.' })
    if (b.action === 'restart') {
      const ok = await sb.restartSession(ph)
      auditLog('subbot_restart', `+${ph}`, ip, ok)
      return json(res, 200, { ok })
    }
    if (b.action === 'unpair') {
      delete st.data.expiry[ph]
      st.save()
      const ok = await sb.unpair(ph)
      auditLog('subbot_unpair', `+${ph}`, ip, ok)
      return json(res, 200, { ok })
    }
    if (b.action === 'expiry') {
      const d = Number(b.days) || 0
      if (d > 0) st.data.expiry[ph] = Date.now() + Math.min(d, 3650) * 864e5
      else delete st.data.expiry[ph]
      st.save()
      auditLog('subbot_expiry', `+${ph} days=${d}`, ip, true)
      return json(res, 200, { ok: true, expiry: st.data.expiry[ph] || null })
    }
    return json(res, 400, { ok: false, error: 'Unknown action' })
  }

  if (p === '/admin/api/verify' && req.method === 'POST') {
    const b = await readJson(req, 8192)
    if (!pv) return json(res, 500, { ok: false, error: 'pairverify module unavailable' })
    const action = String(b.action || '')
    if (action === 'toggle') {
      const enabled = pv.setEnabled(!!b.enabled)
      auditLog('verify_toggle', `enabled=${enabled}`, ip, true)
      return json(res, 200, { ok: true, stats: pv.listStats() })
    }
    const ph = config.toDigits(b.phone || '')
    if (!ph) return json(res, 400, { ok: false, error: 'Valid number darj karein.' })
    if (action === 'verify') {
      pv.markVerified(ph, { by: 'admin' })
      auditLog('verify_num', `+${ph}`, ip, true)
      return json(res, 200, { ok: true, stats: pv.listStats() })
    }
    if (action === 'unverify') {
      pv.unverify(ph)
      auditLog('unverify_num', `+${ph}`, ip, true)
      return json(res, 200, { ok: true, stats: pv.listStats() })
    }
    return json(res, 400, { ok: false, error: 'Invalid action' })
  }

  if (p === '/admin/api/forcejoin' && req.method === 'POST') {
    const b = await readJson(req, 8192)
    if (!fj) return json(res, 500, { ok: false, error: 'forcejoin module unavailable' })
    const action = String(b.action || '')
    let r = { ok: false, error: 'Invalid action' }
    if (action === 'toggle') {
      fj.setEnabled(!!b.enabled)
      r = { ok: true }
    } else if (action === 'add_channel') {
      r = fj.addChannel(b.url)
      if (r.ok && global.sock) {
        const arr = fj.getData().channels
        const last = arr[arr.length - 1]
        if (last) fj.resolveChannelJid(global.sock, last).catch(() => {})
      }
    } else if (action === 'del_channel') {
      r = fj.delChannel(b.index)
    } else if (action === 'add_group') {
      r = fj.addGroup(b.url)
    } else if (action === 'del_group') {
      r = fj.delGroup(b.index)
    }
    auditLog('forcejoin', `${action} ${b.url ?? b.index ?? b.enabled ?? ''}`, ip, !!r.ok)
    return json(res, r.ok ? 200 : 400, { ...r, forcejoin: fj.getData() })
  }

  // ---------- SERVERS (CRUD, 0-50 slots, region, ON/OFF, reset health) ----------
  if (p === '/admin/api/servers') {
    if (req.method === 'GET') {
      return json(res, 200, {
        ok: true,
        servers: sb ? sb.getServerList() : [],
        capacity: sb ? sb.getTotalCapacity() : 0
      })
    }
    if (req.method === 'POST') {
      const b = await readJson(req, 8192)
      if (!sb) return json(res, 500, { ok: false, error: 'Subbot module missing' })
      const action = String(b.action || '')
      try {
        if (action === 'add') {
          const slots = Math.max(0, Math.min(50, parseInt(b.maxSlots, 10) || 0))
          const s = sb.createServer({
            name: String(b.name || 'Abdul Server').trim().slice(0, 40),
            maxSlots: slots,
            region: String(b.region || 'Global').trim().slice(0, 32),
            enabled: b.enabled !== false
          })
          auditLog('server_add', `#${s.id} ${s.name} (${s.max} slots)`, ip, true)
          return json(res, 200, { ok: true, server: s, servers: sb.getServerList() })
        }
        if (action === 'edit') {
          const upd = {}
          if (b.name !== undefined && String(b.name).trim()) upd.name = String(b.name).trim().slice(0, 40)
          if (b.region !== undefined && String(b.region).trim()) upd.region = String(b.region).trim().slice(0, 32)
          if (b.maxSlots !== undefined && b.maxSlots !== '') upd.maxSlots = Math.max(0, Math.min(50, parseInt(b.maxSlots, 10) || 0))
          if (typeof b.enabled === 'boolean') upd.enabled = b.enabled
          const s = sb.editServer(b.id, upd)
          if (!s) return json(res, 404, { ok: false, error: 'Server nahi mila.' })
          auditLog('server_edit', `#${b.id} ${JSON.stringify(upd)}`, ip, true)
          return json(res, 200, { ok: true, server: s, servers: sb.getServerList() })
        }
        if (action === 'reset_health') {
          const ok = sb.resetServerHealth(b.id)
          auditLog('server_reset_health', `#${b.id}`, ip, !!ok)
          return json(res, ok ? 200 : 404, { ok: !!ok, servers: sb.getServerList() })
        }
        if (action === 'delete') {
          const r = await sb.deleteServer(b.id)
          auditLog('server_delete', `#${b.id}`, ip, !!r?.ok)
          return json(res, r?.ok ? 200 : 400, { ...r, servers: sb.getServerList() })
        }
        return json(res, 400, { ok: false, error: 'Invalid server action' })
      } catch (e) {
        return json(res, 400, { ok: false, error: e.message || 'Server action fail' })
      }
    }
  }

  // ---------- USERS (Search Dossier, Ban/Unban, Premium, Limit, Promo Codes) ----------
  if (p === '/admin/api/users') {
    const bans = guard ? guard.banList() : []
    const premExp = premx?.st?.data?.exp || {}
    const now = Date.now()
    const premiums = Object.entries(premExp)
      .filter(([, exp]) => exp > now)
      .map(([id, exp]) => ({ id, exp, left: premx.fmt(exp - now) }))
      .sort((a, b) => b.exp - a.exp)
    const promos = promo ? promo.list() : []
    const totalUsers = dbMod ? dbMod.countUsers() : 0
    return json(res, 200, { ok: true, totalUsers, bans, premiums, promos })
  }

  if (p === '/admin/api/users/search') {
    const raw = String(q.get('q') || '').trim()
    const digits = config.toDigits(raw)
    if (!digits || digits.length < 7) return json(res, 400, { ok: false, error: 'Valid phone number darj karein (e.g. 923XXXXXXXXX).' })
    const jid = config.toJid(digits)
    const sessList = sb ? sb.listSessions() : []
    const sessHit = sessList.find((s) => s.phone === digits) || null
    const u = dbMod ? dbMod.getUser(jid) : { limit: 0, level: 0, exp: 0, money: 0 }
    const premLeft = premx ? premx.left(jid) : null
    const refInfo = referral ? referral.getInfo(jid) : {}
    const cs = cmdstats ? cmdstats.userStat(jid) : { n: 0 }
    return json(res, 200, {
      ok: true,
      user: {
        phone: digits,
        jid,
        banned: guard ? guard.isBanned(jid) : false,
        verified: pv ? pv.isVerified(digits) : false,
        premium: premLeft && premLeft > 0 ? premx.fmt(premLeft) : null,
        limit: u.limit ?? 0,
        level: u.level ?? 0,
        exp: u.exp ?? 0,
        commandsUsed: cs.n || 0,
        refCode: refInfo.code || '-',
        refValid: refInfo.valid || 0,
        refPending: refInfo.pending || 0,
        session: sessHit,
        expiry: st.data.expiry[digits] || null
      }
    })
  }

  if (p === '/admin/api/users/action' && req.method === 'POST') {
    const b = await readJson(req, 8192)
    const action = String(b.action || '')

    if (action === 'prem_sweep') {
      const gone = premx ? premx.sweep() : []
      auditLog('prem_sweep', `removed=${gone.length}`, ip, true)
      return json(res, 200, { ok: true, removed: gone.length })
    }
    if (action === 'promo_create') {
      if (!promo) return json(res, 500, { ok: false, error: 'Promo module missing' })
      try {
        const entry = promo.create({ days: b.days || 7, maxUses: b.maxUses || 1, code: b.code || '', createdBy: 'admin' })
        auditLog('promo_create', `${entry.code} (${entry.days}d, max=${entry.maxUses})`, ip, true)
        return json(res, 200, { ok: true, entry })
      } catch (e) {
        return json(res, 400, { ok: false, error: e.message })
      }
    }
    if (action === 'promo_delete') {
      const ok = promo ? promo.remove(b.code) : false
      auditLog('promo_delete', String(b.code || ''), ip, ok)
      return json(res, ok ? 200 : 404, { ok })
    }

    const digits = config.toDigits(b.phone || '')
    if (!digits || digits.length < 7) return json(res, 400, { ok: false, error: 'Valid phone number darj karein.' })
    const jid = config.toJid(digits)

    if (action === 'ban') {
      if (!guard) return json(res, 500, { ok: false, error: 'guard module missing' })
      guard.ban(jid, String(b.reason || 'Admin panel se ban kiya gaya').slice(0, 120))
      auditLog('wa_ban', `+${digits} (${b.reason || '-'})`, ip, true)
      return json(res, 200, { ok: true })
    }
    if (action === 'unban') {
      if (!guard) return json(res, 500, { ok: false, error: 'guard module missing' })
      const ok = guard.unban(jid)
      auditLog('wa_unban', `+${digits}`, ip, ok)
      return json(res, 200, { ok: true, had: ok })
    }
    if (action === 'prem_add') {
      if (!premx) return json(res, 500, { ok: false, error: 'premx module missing' })
      const days = Math.max(1, Math.min(3650, Number(b.days) || 30))
      const until = premx.give(jid, days)
      auditLog('prem_add', `+${digits} +${days}d`, ip, true)
      return json(res, 200, { ok: true, until })
    }
    if (action === 'prem_remove') {
      if (!premx) return json(res, 500, { ok: false, error: 'premx module missing' })
      const had = premx.clear(jid)
      auditLog('prem_remove', `+${digits}`, ip, true)
      return json(res, 200, { ok: true, had })
    }
    if (action === 'set_limit') {
      if (!dbMod) return json(res, 500, { ok: false, error: 'db module missing' })
      const lim = Math.max(0, Math.min(1000000, parseInt(b.limit, 10)))
      if (!Number.isFinite(lim)) return json(res, 400, { ok: false, error: 'Limit valid number honi chahiye.' })
      const u = dbMod.getUser(jid)
      u.limit = lim
      dbMod.save()
      auditLog('user_limit', `+${digits} limit=${lim}`, ip, true)
      return json(res, 200, { ok: true, limit: lim })
    }
    return json(res, 400, { ok: false, error: 'Unknown user action' })
  }

  // ---------- ADMINS & AUDIT LOG ----------
  if (p === '/admin/api/admins') {
    return json(res, 200, {
      ok: true,
      fixed: owners ? owners.fixed() : [config.OWNER_NUMBER],
      all: owners ? owners.all() : [config.OWNER_NUMBER],
      audit: st.data.audit.slice(-200).reverse()
    })
  }

  if (p === '/admin/api/admins/action' && req.method === 'POST') {
    const b = await readJson(req, 4096)
    if (!owners) return json(res, 500, { ok: false, error: 'owners module missing' })
    const digits = config.toDigits(b.phone || '')
    if (!digits || digits.length < 7) return json(res, 400, { ok: false, error: 'Valid WhatsApp number darj karein.' })
    if (b.action === 'add') {
      const ok = owners.add(digits)
      auditLog('admin_add', `+${digits}`, ip, ok)
      return json(res, 200, { ok, all: owners.all(), error: ok ? undefined : 'Ye number pehle se admin hai.' })
    }
    if (b.action === 'remove') {
      const r = owners.remove(digits)
      if (r === 'fixed') return json(res, 400, { ok: false, error: 'Primary owner ko remove nahi kiya ja sakta.' })
      auditLog('admin_remove', `+${digits}`, ip, !!r)
      return json(res, 200, { ok: !!r, all: owners.all(), error: r ? undefined : 'Number admin list mein nahi mila.' })
    }
    return json(res, 400, { ok: false, error: 'Unknown action' })
  }

  // ---------- WHATSAPP MESSAGE & SUB-BOT BROADCAST (Confirm Step + Rate Limit) ----------
  if (p === '/admin/api/messaging/send' && req.method === 'POST') {
    const b = await readJson(req, 16384)
    const now = Date.now()
    const bucket = (waMsgRate.get(ip) || []).filter((t) => now - t < 60000)
    if (bucket.length >= 10) {
      return json(res, 429, { ok: false, error: 'Rate limit: 1 minute mein max 10 WhatsApp messages bhej sakte hain.' })
    }
    const digits = config.toDigits(b.phone || '')
    const text = String(b.text || '').trim().slice(0, 3500)
    if (!digits || digits.length < 10 || digits.length > 15) return json(res, 400, { ok: false, error: 'Valid WhatsApp number (10-15 digits) darj karein.' })
    if (!text) return json(res, 400, { ok: false, error: 'Message khali hai.' })
    const sock = pickLiveWaSocket()
    if (!sock) return json(res, 503, { ok: false, error: 'Koi bhi WhatsApp bot abhi connected nahi hai.' })
    try {
      await sock.sendMessage(config.toJid(digits), { text })
      bucket.push(now)
      waMsgRate.set(ip, bucket)
      auditLog('wa_send', `to=+${digits} len=${text.length}`, ip, true)
      return json(res, 200, { ok: true, phone: digits })
    } catch (e) {
      auditLog('wa_send', `to=+${digits} err=${e.message}`, ip, false)
      return json(res, 500, { ok: false, error: 'Message bhejne mein masla: ' + e.message })
    }
  }

  if (p === '/admin/api/messaging/broadcast/preview' && req.method === 'POST') {
    const b = await readJson(req, 16384)
    const text = String(b.text || '').trim().slice(0, 3000)
    if (!text) return json(res, 400, { ok: false, error: 'Broadcast message khali hai.' })
    const cooldownLeft = Math.max(0, Math.ceil((lastBroadcastAt + 60000 - Date.now()) / 1000))
    if (cooldownLeft > 0) {
      return json(res, 429, { ok: false, error: `Broadcast cooldown active hai. ${cooldownLeft} second baad dobara try karein.` })
    }
    const targets = listConnectedSubBots()
    if (!targets.length) return json(res, 400, { ok: false, error: 'Abhi koi connected sub-bot mojood nahi hai.' })
    const token = crypto.randomBytes(12).toString('hex')
    pendingBroadcasts.set(token, { sid: sess.sid, text, count: targets.length, expiresAt: Date.now() + 5 * 60 * 1000 })
    return json(res, 200, {
      ok: true,
      token,
      recipients: targets.length,
      preview: `📢 *${String(global.botname || config.botName || 'Abdul MD').toUpperCase()} — ANNOUNCEMENT*\n\n${text}`
    })
  }

  if (p === '/admin/api/messaging/broadcast/confirm' && req.method === 'POST') {
    const b = await readJson(req, 4096)
    const token = String(b.token || '').trim()
    const job = pendingBroadcasts.get(token)
    if (!job || job.sid !== sess.sid || job.expiresAt <= Date.now()) {
      pendingBroadcasts.delete(token)
      return json(res, 400, { ok: false, error: 'Confirm token invalid ya expire ho gaya. Dobara preview karein.' })
    }
    const cooldownLeft = Math.max(0, Math.ceil((lastBroadcastAt + 60000 - Date.now()) / 1000))
    if (cooldownLeft > 0) {
      return json(res, 429, { ok: false, error: `Broadcast cooldown active hai (${cooldownLeft}s).` })
    }
    pendingBroadcasts.delete(token)
    lastBroadcastAt = Date.now()

    const targets = listConnectedSubBots()
    const payload = `📢 *${String(global.botname || config.botName || 'Abdul MD').toUpperCase()} — ANNOUNCEMENT*\n\n${job.text}`
    let sent = 0
    for (const t of targets) {
      try {
        const fn = t.sock.__rawSend || t.sock.sendMessage.bind(t.sock)
        await fn(config.toJid(t.phone), { text: payload })
        sent++
      } catch {}
      await new Promise((r) => setTimeout(r, 400))
    }
    auditLog('wa_broadcast', `sent=${sent}/${targets.length} len=${job.text.length}`, ip, true)
    return json(res, 200, { ok: true, sent, total: targets.length })
  }

  // ---------- BRANDING ----------
  if (p === '/admin/api/branding') {
    if (req.method === 'GET') {
      const d = bc?.st?.data || {}
      return json(res, 200, {
        ok: true,
        branding: {
          botname: d.botname || global.botname || config.botName || 'Abdul MD',
          ownername: d.ownername || global.ownername || config.ownerName || 'Rehman Ali',
          bio: d.bio || d.botdesc || '',
          footer: d.footer || global.footer || '',
          menuPromo: d.menuPromo || global.menuPromo || ''
        }
      })
    }
    if (req.method === 'POST') {
      const b = await readJson(req, 16384)
      if (!bc) return json(res, 500, { ok: false, error: 'botcustom module missing' })
      const patch = {}
      if (b.botname !== undefined) patch.botname = String(b.botname).trim().slice(0, 60)
      if (b.ownername !== undefined) patch.ownername = String(b.ownername).trim().slice(0, 60)
      if (b.bio !== undefined) { patch.bio = String(b.bio).trim().slice(0, 240); patch.botdesc = patch.bio }
      if (b.footer !== undefined) patch.footer = String(b.footer).trim().slice(0, 160)
      if (b.menuPromo !== undefined) patch.menuPromo = String(b.menuPromo).trim().slice(0, 240)
      bc.savePatch(patch)
      auditLog('branding_update', Object.keys(patch).join(','), ip, true)
      return json(res, 200, { ok: true })
    }
  }

  // ---------- APIS (Custom keys, URL -> WA Command, Test, Delete + Private API Status) ----------
  if (p === '/admin/api/api') {
    const a = await apiInfo(q.get('force') === '1')
    const storeList = apistore ? apistore.list() : { keys: [], endpoints: [] }
    return json(res, 200, {
      ok: true,
      ...a,
      addedCommands: storeList.endpoints.length,
      keys: storeList.keys,
      endpoints: storeList.endpoints
    })
  }

  if (p === '/admin/api/apis/action' && req.method === 'POST') {
    const b = await readJson(req, 16384)
    if (!apistore) return json(res, 500, { ok: false, error: 'apistore module missing' })
    const action = String(b.action || '')
    if (action === 'add_key') {
      const r = apistore.setKey(b.name, b.value)
      auditLog('api_add_key', String(b.name || ''), ip, !!r.ok)
      return json(res, r.ok ? 200 : 400, { ...r, ...apistore.list() })
    }
    if (action === 'add_endpoint') {
      const r = apistore.setEndpoint(b.name, b.url, b.key || '')
      if (r.ok && b.public !== undefined) apistore.setPublic(r.name, !!b.public)
      auditLog('api_add_endpoint', String(r.name || b.name || ''), ip, !!r.ok)
      return json(res, r.ok ? 200 : 400, { ...r, ...apistore.list() })
    }
    if (action === 'toggle_public') {
      const ok = apistore.setPublic(b.name, !!b.public)
      auditLog('api_toggle_public', `${b.name}=${!!b.public}`, ip, ok)
      return json(res, ok ? 200 : 404, { ok, ...apistore.list() })
    }
    if (action === 'delete') {
      const r = apistore.remove(b.name)
      auditLog('api_delete', String(b.name || ''), ip, !!r.ok)
      return json(res, r.ok ? 200 : 404, { ...r, ...apistore.list() })
    }
    if (action === 'test') {
      try {
        const resCall = await apistore.call(b.name, String(b.query || 'test'), { allowPrivate: true })
        return json(res, 200, {
          ok: true,
          kind: resCall.kind,
          type: resCall.type,
          preview: resCall.kind === 'text' ? String(resCall.text || '').slice(0, 1200) : `Binary (${resCall.type}, ${resCall.buffer?.length || 0} bytes)`
        })
      } catch (e) {
        return json(res, 400, { ok: false, error: e.message })
      }
    }
    return json(res, 400, { ok: false, error: 'Unknown API action' })
  }

  // ---------- COMMANDS ON/OFF ----------
  if (p === '/admin/api/commands') {
    const uses = {}
    try { for (const [n, c] of cmdstats.topCmds(100000)) uses[n] = c } catch {}
    const list = (global.__vanPlugins ? global.__vanPlugins() : []).map((x) => {
      const n = cname(x, '')
      return {
        name: n,
        aliases: [].concat(x.command || []).slice(1, 4),
        category: x.category || 'other',
        desc: String(x.desc || '').slice(0, 80),
        off: !!st.data.off[n],
        uses: uses[x.name] || uses[n] || 0
      }
    })
    let health = []
    try { health = cmdstats.topFailing ? cmdstats.topFailing(30) : [] } catch {}
    return json(res, 200, { ok: true, list, offCat: Object.keys(st.data.offCat).filter((k) => st.data.offCat[k]), errs: st.data.errs.slice(-30).reverse(), health })
  }

  if (p === '/admin/api/commands/toggle' && req.method === 'POST') {
    const b = await readJson(req, 4096)
    const v = !!b.off
    if (b.category) {
      if (v) st.data.offCat[String(b.category)] = true
      else delete st.data.offCat[String(b.category)]
      auditLog('cmd_cat_toggle', `${b.category} off=${v}`, ip, true)
    } else if (b.name) {
      const n = String(b.name).toLowerCase()
      if (v) st.data.off[n] = true
      else { delete st.data.off[n]; try { cmdstats.resetFailures && cmdstats.resetFailures(n) } catch {} }
      auditLog('cmd_toggle', `.${n} off=${v}`, ip, true)
    } else {
      return json(res, 400, { ok: false, error: 'name ya category dein.' })
    }
    st.save()
    return json(res, 200, { ok: true })
  }

  // ---------- SYSTEM (Analytics, Live/Error Logs, Exports TXT/CSV, Backup Download, Restart) ----------
  if (p === '/admin/api/analytics') {
    const top = cmdstats ? cmdstats.topCmds(20).map(([cmd, count]) => ({ cmd, count })) : []
    return json(res, 200, {
      ok: true,
      ...overview(),
      topCommands: top,
      totalUsers: dbMod ? dbMod.countUsers() : 0,
      bannedUsers: guard ? guard.banList().length : 0
    })
  }

  if (p === '/admin/api/logs') {
    const L = global.__abdulLogs
    return json(res, 200, { ok: true, lines: L ? L.list(q.get('err') === '1').slice(-200).reverse() : [] })
  }

  if (p === '/admin/api/logs/clear' && req.method === 'POST') {
    if (global.__abdulLogs?.clear) global.__abdulLogs.clear()
    auditLog('logs_clear', 'Cleared live console buffer', ip, true)
    return json(res, 200, { ok: true })
  }

  if (p === '/admin/api/export') {
    const type = String(q.get('type') || 'pairs')
    const fmt = String(q.get('fmt') || 'csv') === 'txt' ? 'txt' : 'csv'
    let content = ''
    let filename = `abdulmd-${type}.${fmt}`

    if (type === 'pairs') {
      const list = sb ? sb.listSessions() : []
      if (fmt === 'csv') {
        content = 'phone,server,status,verified,connectedAt,expiry\n' + list.map((s) => [
          csvCell(s.phone), csvCell(s.serverName), csvCell(s.status),
          csvCell(pv ? pv.isVerified(s.phone) : true),
          csvCell(s.connectedAt ? new Date(s.connectedAt).toISOString() : ''),
          csvCell(st.data.expiry[s.phone] ? new Date(st.data.expiry[s.phone]).toISOString() : '')
        ].join(',')).join('\n')
      } else {
        content = list.map((s) => `+${s.phone} | ${s.serverName} | ${s.status}`).join('\n') || '(No paired sessions)'
      }
    } else if (type === 'users') {
      const all = dbMod ? Object.entries(dbMod.all()) : []
      if (fmt === 'csv') {
        content = 'id,level,exp,limit,banned\n' + all.map(([id, u]) => [
          csvCell(id), csvCell(u.level || 0), csvCell(u.exp || 0), csvCell(u.limit || 0),
          csvCell(guard ? guard.isBanned(id + '@s.whatsapp.net') : false)
        ].join(',')).join('\n')
      } else {
        content = all.map(([id, u]) => `${id} | lvl=${u.level || 0} | limit=${u.limit || 0}`).join('\n') || '(No users)'
      }
    } else if (type === 'audit') {
      const rows = st.data.audit.slice().reverse()
      if (fmt === 'csv') {
        content = 'time,ip,action,ok,detail\n' + rows.map((r) => [
          csvCell(new Date(r.t).toISOString()), csvCell(r.ip), csvCell(r.action), csvCell(r.ok), csvCell(r.detail)
        ].join(',')).join('\n')
      } else {
        content = rows.map((r) => `${new Date(r.t).toISOString()} [${r.ok ? 'OK' : 'FAIL'}] ${r.action} (${r.ip}) ${r.detail}`).join('\n') || '(Empty audit log)'
      }
    } else if (type === 'logs') {
      const L = global.__abdulLogs
      const rows = L ? L.list(q.get('err') === '1') : []
      filename = `abdulmd-logs.txt`
      content = rows.map((l) => `${l.t} [${l.level}] ${l.line}`).join('\n') || '(No logs)'
    } else {
      return json(res, 400, { ok: false, error: 'Invalid export type' })
    }

    auditLog('export', `${type}.${fmt}`, ip, true)
    res.writeHead(200, secHeaders({
      'Content-Type': fmt === 'csv' ? 'text/csv; charset=utf-8' : 'text/plain; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`
    }))
    return res.end(content)
  }

  if (p === '/admin/api/backup') {
    if (!backup) return json(res, 500, { ok: false, error: 'backup module missing' })
    const buf = backup.buildBackupBuffer()
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
    auditLog('backup_download', `${(buf.length / 1024).toFixed(1)} KB`, ip, true)
    res.writeHead(200, secHeaders({
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="Abdul_MD_Backup_${stamp}.json"`
    }))
    return res.end(buf)
  }

  if (p === '/admin/api/backup/restore' && req.method === 'POST') {
    if (!backup || typeof backup.restoreBackup !== 'function') return json(res, 500, { ok: false, error: 'backup restore unavailable' })
    const b = await readJson(req, 8 * 1024 * 1024)
    if (b.__tooLarge) return json(res, 413, { ok: false, error: 'Backup file 8 MB se badi hai.' })
    if (b.validateOnly) { const check = backup.validateBackup(b.bundle); return json(res, check.ok ? 200 : 400, check) }
    if (!requireReauth(req, b, 'backup_restore', 'Backup restore requested', ip)) return json(res, 401, { ok: false, error: 'Restore ke liye sahi admin password dubara darj karein.' })
    const r = backup.restoreBackup(b.bundle)
    auditLog('backup_restore', r.ok ? `restored ${(r.restored || []).length} files` : (r.error || 'failed'), ip, r.ok)
    return json(res, r.ok ? 200 : 400, r)
  }

  const KNOWN_ENV_KEYS = [
    { key: 'OWNER_NUMBER', group: 'Core', testable: false, desc: 'Primary bot owner WhatsApp number' },
    { key: 'OWNER_MENU_PASSWORD', group: 'Core', testable: false, desc: '/admin control panel password' },
    { key: 'DATA_DIR', group: 'Core', testable: false, desc: 'Persistent volume directory' },
    { key: 'ABDUL_API_URL', group: 'Private API', testable: true, desc: 'ABDUL X TECH API base URL' },
    { key: 'ABDUL_API_KEY', group: 'Private API', testable: true, desc: 'x-api-key matching FULLMDAPI API_KEYS' },
    { key: 'GEMINI_API_KEY', group: 'AI', testable: true, desc: 'Google Gemini API key' },
    { key: 'GROQ_API_KEY', group: 'AI', testable: true, desc: 'Groq API key (Whisper / LLM)' },
    { key: 'OPENROUTER_API_KEY', group: 'AI', testable: true, desc: 'OpenRouter AI fallback key' },
    { key: 'PIXELAPI_KEY', group: 'Media', testable: true, desc: 'PixelAPI background removal key' },
    { key: 'YT_COOKIES_B64', group: 'YouTube', testable: false, desc: 'Base64 Netscape YouTube cookies' },
    { key: 'YTDLP_PATH', group: 'YouTube', testable: false, desc: 'Optional custom yt-dlp binary path' },
    { key: 'YTDLP_PROXY', group: 'YouTube', testable: false, desc: 'Optional proxy URL for yt-dlp' },
    { key: 'GITHUB_TOKEN', group: 'Tools', testable: true, desc: 'GitHub PAT for gist/upload/stalk' },
    { key: 'NEOXR_API_KEY', group: 'Scrapers', testable: false, desc: 'api.neoxr.eu API key' },
    { key: 'AQUA_API_KEY', group: 'Scrapers', testable: false, desc: 'free-restapi.biz.id API key' },
    { key: 'CUKI_API_KEY', group: 'Scrapers', testable: false, desc: 'api.cuki.biz.id API key' },
    { key: 'VAMX_API_KEY', group: 'Scrapers', testable: false, desc: 'VamxAPI key' },
    { key: 'VXAPI_KEY', group: 'Scrapers', testable: false, desc: 'VX API key' }
  ]
  if (p === '/admin/api/env-keys/status') {
    return json(res, 200, { ok: true, items: KNOWN_ENV_KEYS.map((item) => ({ key: item.key, group: item.group, desc: item.desc, testable: item.testable, isSet: Boolean(String(process.env[item.key] || '').trim()) })) })
  }
  if (p === '/admin/api/env-keys/test' && req.method === 'POST') {
    const b = await readJson(req, 4096)
    const keyName = String(b.key || '').trim().toUpperCase()
    const val = String(process.env[keyName] || '').trim()
    if (!val) return json(res, 400, { ok: false, error: `${keyName} set nahi hai.` })
    const t0 = Date.now()
    try {
      let r = null
      if (keyName === 'ABDUL_API_URL') r = await fetch(`${val.replace(/\/+$/, '')}/health`, { signal: AbortSignal.timeout(8000) })
      else if (keyName === 'ABDUL_API_KEY') {
        const base = String(process.env.ABDUL_API_URL || '').trim().replace(/\/+$/, '')
        if (!base) return json(res, 400, { ok: false, error: 'ABDUL_API_URL set nahi hai.' })
        r = await fetch(`${base}/api/stats`, { headers: { 'x-api-key': val }, signal: AbortSignal.timeout(8000) })
      } else if (keyName === 'GEMINI_API_KEY') r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(val)}`, { signal: AbortSignal.timeout(8000) })
      else if (keyName === 'GROQ_API_KEY') r = await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: `Bearer ${val}` }, signal: AbortSignal.timeout(8000) })
      else if (keyName === 'OPENROUTER_API_KEY') r = await fetch('https://openrouter.ai/api/v1/models', { headers: { Authorization: `Bearer ${val}` }, signal: AbortSignal.timeout(8000) })
      else if (keyName === 'GITHUB_TOKEN') r = await fetch('https://api.github.com/user', { headers: { Authorization: `Bearer ${val}`, 'User-Agent': 'Abdul-MD' }, signal: AbortSignal.timeout(8000) })
      else if (keyName === 'PIXELAPI_KEY') {
        r = await fetch(process.env.PIXELAPI_URL || 'https://api.pixelapi.dev/v1/image/remove-background', { method: 'HEAD', headers: { Authorization: `Bearer ${val}` }, signal: AbortSignal.timeout(8000) })
        const okPx = r.status !== 401 && r.status !== 403 && r.status < 500
        return json(res, 200, { ok: okPx, status: r.status, ms: Date.now() - t0, message: okPx ? `Reachable (HTTP ${r.status})` : `Auth failed (HTTP ${r.status})` })
      } else return json(res, 400, { ok: false, error: `${keyName} ke liye live test supported nahi hai.` })
      const ms = Date.now() - t0
      return json(res, 200, { ok: r.ok, status: r.status, ms, message: r.ok ? `OK (HTTP ${r.status}, ${ms} ms)` : `Failed (HTTP ${r.status})` })
    } catch (e) { return json(res, 200, { ok: false, ms: Date.now() - t0, message: e?.message || 'Connection error' }) }
  }

  if (p === '/admin/api/channels') return json(res, 200, { ok: true, settings: require('./channelctx.js').getSettings() })
  if (p === '/admin/api/channels/action' && req.method === 'POST') {
    const chCtx = require('./channelctx.js')
    const b = await readJson(req, 8192)
    const action = String(b.action || '').toLowerCase()
    let out = { ok: false, error: 'Unknown channel action' }
    if (action === 'add') out = chCtx.addChannel({ name: b.name, link: b.link, jid: b.jid, isDefault: !!b.isDefault })
    else if (action === 'edit') out = chCtx.updateChannel(String(b.id || ''), { name: b.name, link: b.link, jid: b.jid, isDefault: b.isDefault })
    else if (action === 'delete') out = chCtx.deleteChannel(String(b.id || ''))
    else if (action === 'set_default') out = chCtx.setDefault(String(b.id || ''))
    else if (action === 'toggles') out = chCtx.updateToggles({ showMenuButton: b.showMenuButton, showForwardLabel: b.showForwardLabel, labelScope: b.labelScope })
    auditLog('channel_' + action, out.ok ? 'ok' : (out.error || 'err'), ip, !!out.ok)
    return json(res, out.ok ? 200 : 400, out)
  }

  if (p === '/admin/api/system/restart' && req.method === 'POST') {
    const b = await readJson(req, 4096)
    if (!requireReauth(req, b, 'system_restart', 'Process restart requested', ip)) {
      return json(res, 401, { ok: false, error: 'Restart ke liye sahi admin password dubara darj karein.' })
    }
    auditLog('system_restart', 'Confirmed restart initiated', ip, true)
    if (typeof st.flush === 'function') st.flush()
    json(res, 200, { ok: true, message: 'Bot 2 second mein restart ho raha hai...' })
    setTimeout(() => process.exit(0), 1500)
    return
  }

  // ---------- .ENV SETTINGS (Never show full secrets, Password Re-Prompt + Audit) ----------
  if (p === '/admin/api/env') {
    return json(res, 200, { ok: true, vars: envstore ? envstore.list() : [] })
  }

  if (p === '/admin/api/env/set' && req.method === 'POST') {
    if (!envstore) return json(res, 500, { ok: false, error: 'envstore module missing' })
    const b = await readJson(req, 256 * 1024)
    if (!requireReauth(req, b, 'env_set', 'Env edit attempt', ip)) {
      return json(res, 401, { ok: false, error: '.env update karne ke liye sahi admin password dubara darj karein.' })
    }
    let parsed
    if (b.rawText) {
      parsed = envstore.parse(b.rawText)
    } else {
      const c = envstore.checkName(b.name)
      if (c.error) return json(res, 400, { ok: false, error: c.error })
      const val = String(b.value || '').trim()
      if (!val || val.includes('\0') || val.length > 200000) return json(res, 400, { ok: false, error: 'Value khali ya ghalat hai.' })
      parsed = { vars: [[c.name, val]], skipped: [] }
    }
    if (!parsed.vars.length) {
      return json(res, 400, { ok: false, error: parsed.skipped[0]?.reason || 'Koi valid variable nahi mila.', skipped: parsed.skipped })
    }
    const done = envstore.setMany(parsed.vars)
    auditLog('env_set', `updated=${done.join(',')}`, ip, true)
    return json(res, 200, { ok: true, updated: done, skipped: parsed.skipped, vars: envstore.list() })
  }

  if (p === '/admin/api/env/delete' && req.method === 'POST') {
    if (!envstore) return json(res, 500, { ok: false, error: 'envstore module missing' })
    const b = await readJson(req, 4096)
    const name = String(b.name || '').trim().toUpperCase()
    if (!requireReauth(req, b, 'env_delete', `var=${name}`, ip)) {
      return json(res, 401, { ok: false, error: '.env delete karne ke liye sahi admin password dubara darj karein.' })
    }
    const ok = envstore.remove(name)
    auditLog('env_delete', name, ip, ok)
    return json(res, ok ? 200 : 404, { ok, vars: envstore.list() })
  }

  // ---------- TICKETS & ALERTS ----------
  if (p === '/admin/api/alerts') {
    return json(res, 200, {
      ok: true,
      alertCfg: st.data.alertCfg,
      alerts: st.data.alerts.slice(-100).reverse(),
      tickets: st.data.tickets.slice(0, 100)
    })
  }

  if (p === '/admin/api/alerts/action' && req.method === 'POST') {
    const b = await readJson(req, 8192)
    const action = String(b.action || '')
    if (action === 'mark_read') {
      for (const a of st.data.alerts) a.read = true
      st.save()
      return json(res, 200, { ok: true })
    }
    if (action === 'clear_alerts') {
      st.data.alerts = []
      st.save()
      auditLog('alerts_clear', 'Cleared alert feed', ip, true)
      return json(res, 200, { ok: true })
    }
    if (action === 'toggle_cfg') {
      const k = String(b.key || '')
      if (k in st.data.alertCfg) {
        st.data.alertCfg[k] = !!b.enabled
        st.save()
        return json(res, 200, { ok: true, alertCfg: st.data.alertCfg })
      }
      return json(res, 400, { ok: false, error: 'Unknown alert key' })
    }
    if (action === 'ticket_create') {
      if (!String(b.subject || '').trim() && !String(b.message || '').trim()) {
        return json(res, 400, { ok: false, error: 'Subject ya message likhein.' })
      }
      const tk = addTicket({ phone: b.phone, subject: b.subject, message: b.message, source: 'admin' })
      auditLog('ticket_create', tk.id, ip, true)
      return json(res, 200, { ok: true, ticket: tk })
    }
    if (action === 'ticket_reply') {
      const tk = st.data.tickets.find((x) => x.id === b.id)
      if (!tk) return json(res, 404, { ok: false, error: 'Ticket nahi mila.' })
      const msgText = String(b.text || '').trim().slice(0, 1000)
      if (!msgText) return json(res, 400, { ok: false, error: 'Reply khali hai.' })
      let waSent = false
      if (b.sendWa && tk.phone) {
        const sock = pickLiveWaSocket()
        if (sock) {
          try {
            await sock.sendMessage(config.toJid(tk.phone), { text: `🎫 *Support Reply (${tk.id})*\n\n${msgText}` })
            waSent = true
          } catch {}
        }
      }
      tk.replies.push({ t: Date.now(), text: msgText, waSent })
      st.save()
      auditLog('ticket_reply', `${tk.id} waSent=${waSent}`, ip, true)
      return json(res, 200, { ok: true, waSent, ticket: tk })
    }
    if (action === 'ticket_status') {
      const tk = st.data.tickets.find((x) => x.id === b.id)
      if (!tk) return json(res, 404, { ok: false, error: 'Ticket nahi mila.' })
      tk.status = b.status === 'resolved' ? 'resolved' : 'open'
      st.save()
      auditLog('ticket_status', `${tk.id}=${tk.status}`, ip, true)
      return json(res, 200, { ok: true, ticket: tk })
    }
    if (action === 'ticket_delete') {
      const idx = st.data.tickets.findIndex((x) => x.id === b.id)
      if (idx === -1) return json(res, 404, { ok: false, error: 'Ticket nahi mila.' })
      st.data.tickets.splice(idx, 1)
      st.save()
      auditLog('ticket_delete', String(b.id), ip, true)
      return json(res, 200, { ok: true })
    }
    return json(res, 400, { ok: false, error: 'Unknown alert/ticket action' })
  }

  // ---------- LIVE SUB-BOT MINI INBOX ----------
  if (p === '/admin/api/inbox/sessions') {
    return json(res, 200, { ok: true, sessions: miniinbox ? miniinbox.listSessions() : [] })
  }

  if (p === '/admin/api/inbox/threads') {
    const sKey = String(q.get('session') || 'main')
    return json(res, 200, { ok: true, session: sKey, threads: miniinbox ? miniinbox.listThreads(sKey) : [] })
  }

  if (p === '/admin/api/inbox/messages') {
    const sKey = String(q.get('session') || 'main')
    const chat = String(q.get('chat') || '')
    const data = miniinbox ? miniinbox.getMessages(sKey, chat) : { thread: null, messages: [] }
    return json(res, 200, { ok: true, session: sKey, ...data })
  }

  if (p === '/admin/api/inbox/reply' && req.method === 'POST') {
    if (!miniinbox) return json(res, 500, { ok: false, error: 'miniinbox module missing' })
    const b = await readJson(req, 16384)
    try {
      const r = await miniinbox.sendReply(b.session || 'main', b.chat || '', b.text || '')
      auditLog('inbox_reply', `session=${b.session || 'main'} to=${r.to}`, ip, true)
      return json(res, 200, r)
    } catch (e) {
      auditLog('inbox_reply', `session=${b.session || 'main'} err=${e.message}`, ip, false)
      return json(res, 400, { ok: false, error: e.message || 'Reply fail ho gaya.' })
    }
  }

  // ---------- AUTOMATED WATCHDOG ALERTS & VOICE-NOTE AI ----------
  if (p === '/admin/api/watchdog') {
    return json(res, 200, {
      ok: true,
      watchdog: watchdog ? watchdog.getStatus() : null,
      voiceai: voiceai ? voiceai.getStatus() : null
    })
  }

  if (p === '/admin/api/watchdog/config' && req.method === 'POST') {
    if (!watchdog) return json(res, 500, { ok: false, error: 'watchdog module missing' })
    const b = await readJson(req, 8192)
    const status = watchdog.updateConfig(b)
    auditLog('watchdog_cfg', `enabled=${status.config.enabled} ram=${status.config.ramThresholdPct}%`, ip, true)
    return json(res, 200, { ok: true, watchdog: status })
  }

  if (p === '/admin/api/watchdog/check' && req.method === 'POST') {
    if (!watchdog) return json(res, 500, { ok: false, error: 'watchdog module missing' })
    const snap = await watchdog.runCheck({ forceNotify: false })
    return json(res, 200, { ok: true, snapshot: snap, watchdog: watchdog.getStatus() })
  }

  if (p === '/admin/api/watchdog/test' && req.method === 'POST') {
    if (!watchdog) return json(res, 500, { ok: false, error: 'watchdog module missing' })
    const r = await watchdog.sendTestAlert()
    auditLog('watchdog_test', `waSent=${!!r.waSent}`, ip, true)
    return json(res, 200, { ok: true, ...r, watchdog: watchdog.getStatus() })
  }

  if (p === '/admin/api/voiceai/config' && req.method === 'POST') {
    if (!voiceai) return json(res, 500, { ok: false, error: 'voiceai module missing' })
    const b = await readJson(req, 4096)
    const status = voiceai.updateConfig(b)
    auditLog('voiceai_cfg', `globalDm=${status.globalDm} voice=${status.replyAsVoice}`, ip, true)
    return json(res, 200, { ok: true, voiceai: status })
  }

  // ---------- PASSWORD CHANGE (Strong Password Policy) ----------
  if (p === '/admin/api/password' && req.method === 'POST') {
    const b = await readJson(req, 4096)
    if (!checkPw(b.current)) {
      auditLog('password_change', 'Wrong current password', ip, false)
      return json(res, 401, { ok: false, error: 'Mojooda password ghalat hai.' })
    }
    const policyErr = passwordPolicyError(b.next)
    if (policyErr) return json(res, 400, { ok: false, error: policyErr })
    setPw(String(b.next))
    sessions.clear()
    auditLog('password_change', 'Admin password updated (all sessions cleared)', ip, true)
    return json(res, 200, { ok: true }, { 'Set-Cookie': sessionCookieHeader(req, '', true) })
  }

  return json(res, 404, { ok: false, error: 'Endpoint nahi mila.' })
}

// ---------- Main HTTP Hook (called from lib/railway-server.js) ----------
async function handle(req, res, urlObj) {
  const p = urlObj.pathname
  if (p === '/api/pair' && req.method === 'POST') {
    trackPair(res)
    return false
  }
  if (p.startsWith('/api/admin/')) {
    const ip = ipOf(req)
    if (locked(ip)) {
      json(res, 429, { ok: false, error: 'Bohot zyada ghalat koshishein. 15 minute baad dobara try karein.' })
      return true
    }
    const wh = res.writeHead.bind(res)
    res.writeHead = (c, ...a) => {
      if (c === 401) recordFail(ip)
      else if (c === 200 && p === '/api/admin/auth') fails.delete(ip)
      return wh(c, ...a)
    }
    return false
  }
  if (p === '/status') {
    const ui = require('./webadmin-ui.js')
    page(res, ui.STATUS_HTML())
    return true
  }
  if (p === '/api/public-status') {
    const o = overview(), a = await apiInfo(false)
    json(res, 200, {
      bot: o.bot, main: o.main, uptime: o.uptime,
      maintenance: o.maint.enabled ? o.maint.reason : '',
      publicPairing: o.publicPairing,
      servers: o.servers.map((s) => ({ name: s.name, used: s.used, max: s.max, enabled: s.enabled })),
      api: a.configured ? { ok: a.ok, ms: a.ms } : null,
      pairs24: o.pairs.ok24
    })
    return true
  }
  if (p === '/admin' || p === '/admin/') {
    const ui = require('./webadmin-ui.js')
    page(res, ui.ADMIN_HTML())
    return true
  }
  if (p.startsWith('/admin/api/')) {
    try {
      await api(req, res, p, urlObj.searchParams)
    } catch (e) {
      const code = e && e.status >= 400 && e.status < 600 ? e.status : 500
      if (!res.headersSent) json(res, code, { ok: false, error: e?.message || 'Admin request failed' })
      else if (!res.writableEnded) res.end()
    }
    return true
  }
  return false
}

module.exports = {
  handle,
  blocked,
  disableCommand,
  enableCommand,
  err,
  checkPw,
  getSession,
  isStrongPassword: (p) => !passwordPolicyError(p),
  isPublicPairingEnabled,
  notifyNewPair,
  forgetPair,
  notifyVerified,
  addTicket,
  pushAlert,
  auditLog
}
