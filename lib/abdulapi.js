// cr: ABDUL X TECH
// lib/abdulapi.js — connects Abdul MD to your private ABDUL X TECH API (Railway).
//
//  SET THESE 2 VARIABLES (Railway -> Variables, or .env):
//    ABDUL_API_URL = https://YOUR-API.up.railway.app
//    ABDUL_API_KEY = your secret key (must match API_KEYS on the API server)
//
//  What happens when they are set:
//   1. Commands that call dead/slow third-party providers (api-faa.my.id, nexray ...) are redirected to YOUR API with x-api-key.
//      Direct requests to ABDUL_API_URL (via global.APIs.faa or /api/*) also receive x-api-key automatically.
//   2. Protected metadata calls (/api/list, /api/compat, /api/stats, /api/requests, /api/status-detail, /api/health-check)
//      all send the x-api-key header.
//   3. Every tool of your API that the bot does not have yet becomes a bot command (.lyrics, .aio, .animeinfo ...).
//      Set ABDUL_API_COMMANDS=0 to turn this off, ABDUL_API_PUBLIC=0 to make these commands owner-only.
'use strict'

const HOSTS = /(^|\.)(api-faa\.my\.id|api\.nexray\.eu\.cc|api\.nexray\.web\.id)$/i
const NEXRAY_AI = /^\/ai\/(gpt|glm|simi|claude|copilot|deepseek)/i
const DENY = new Set(['editfoto', 'aichat', 'txt2img', 'ytdl', 'ytmp3', 'ytmp4', 'ytmp4v2'])

const BASE = () => String(process.env.ABDUL_API_URL || '').trim().replace(/\/+$/, '')
const KEY = () => String(process.env.ABDUL_API_KEY || '').trim()
const norm = (s) => String(s || '').toLowerCase().replace(/\.(json|php|js|html)$/, '').replace(/[^a-z0-9_-]/g, '')
const log = (...a) => console.log('[ABDUL-API]', ...a)

const origFetch = globalThis.fetch.bind(globalThis)
let T = null, loading = null, last = 0, hooked = false

function authHeaders(extra = {}) {
  const h = { ...extra }
  const k = KEY()
  if (k) h['x-api-key'] = k
  return h
}

function withFetchKey(input, init) {
  const k = KEY()
  if (!k) return init
  const next = { ...(init || {}) }
  const baseHeaders = next.headers || (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined)
  const h = new Headers(baseHeaders || {})
  if (!h.has('x-api-key') && !h.has('authorization')) h.set('x-api-key', k)
  next.headers = h
  return next
}

function isOwnApi(u) {
  const b = BASE()
  if (!b || !u) return false
  try { return new URL(u).origin === new URL(b).origin } catch { return false }
}

// Fetch any protected API endpoint (/api/*) with x-api-key header (supports JSON and raw binary e.g. /api/sticker)
async function fetchMeta(endpoint, { timeout = 8000, query = '', raw = false } = {}) {
  const base = BASE()
  if (!base) return { ok: false, status: 0, error: 'ABDUL_API_URL set nahi hai' }
  const clean = String(endpoint || '').replace(/^\/+/, '').replace(/^api\//, '')
  const qs = query ? (query.startsWith('?') ? query : '?' + query) : ''
  const r = await origFetch(`${base}/api/${clean}${qs}`, {
    headers: authHeaders(),
    signal: AbortSignal.timeout(timeout)
  })
  const contentType = String(r.headers.get('content-type') || '').toLowerCase()
  if (raw) {
    const buffer = Buffer.from(await r.arrayBuffer())
    let data = null
    if (contentType.includes('application/json') || !r.ok) {
      try { data = JSON.parse(buffer.toString('utf8')) } catch {}
    }
    return { ok: r.ok && data?.status !== false, status: r.status, contentType, buffer, data }
  }
  let data = null
  try { data = await r.json() } catch {}
  return { ok: r.ok && data?.status !== false, status: r.status, contentType, data }
}

const getList = (opts) => fetchMeta('list', opts)
const getCompat = (opts) => fetchMeta('compat', opts)
const getStats = (opts) => fetchMeta('stats', opts)
const getRequests = (opts) => fetchMeta('requests', opts)
const getStatusDetail = (opts) => fetchMeta('status-detail', opts)
const getHealthCheck = (force = false, opts = {}) => fetchMeta('health-check', { ...opts, query: force ? 'force=1' : '' })

async function table() {
  if (!BASE()) return null
  if (T && Date.now() - last < 30 * 60e3) return T
  if (!loading) {
    loading = (async () => {
      try {
        if (!KEY()) log('Warning: ABDUL_API_KEY set nahi hai; private API requests reject hon gi.')
        const r = await getCompat({ timeout: 8000 })
        if (!r.ok || !r.data) throw new Error(r.data?.error || `HTTP ${r.status}`)
        T = { bridge: new Set((r.data.bridge || []).map(norm)) }
        last = Date.now()
      } catch (e) {
        last = Date.now() - 29 * 60e3 // try again in about a minute
        if (!T) log('API not reachable yet:', e.message)
      }
      loading = null
      return T
    })()
  }
  return loading
}

// Returns the rewritten URL on YOUR API, or null if this request should go to the original provider.
function target(u) {
  try {
    const x = new URL(u)
    if (!HOSTS.test(x.hostname) || !T) return null
    const segs = x.pathname.split('/').filter(Boolean)
    const ok = T.bridge.has(norm(segs[segs.length - 1])) || (/nexray/i.test(x.hostname) && NEXRAY_AI.test(x.pathname))
    if (!ok) return null
    const b = new URL(BASE())
    x.protocol = b.protocol
    x.host = b.host
    if (!/^\/faa\//.test(x.pathname)) x.pathname = '/api' + x.pathname
    x.searchParams.delete('apikey')
    x.searchParams.delete('api_key')
    return x.href
  } catch { return null }
}
const hostOf = (u) => { try { return new URL(u).hostname } catch { return '' } }

function hookFetch() {
  globalThis.fetch = async function (input, init) {
    try {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.href : (input && typeof input.url === 'string' ? input.url : '')
      if (u && BASE()) {
        // Direct call to our own private API (e.g. via global.APIs.faa or /api/*) -> always attach x-api-key
        if (isOwnApi(u)) {
          return origFetch(input, withFetchKey(input, init))
        }
        // Redirect supported third-party provider routes to our private API with x-api-key
        if (HOSTS.test(hostOf(u))) {
          await table()
          const t = target(u)
          if (t) {
            try {
              const r = await origFetch(t, withFetchKey(input, init))
              if (r.ok) return r
              log(`API returned ${r.status} for ${new URL(t).pathname}, using the original provider`)
            } catch (e) { log('API call failed, using the original provider:', e.message) }
          }
        }
      }
    } catch {}
    return origFetch(input, init)
  }
}

function hookAxios() {
  try {
    const axios = require('axios')
    if (axios.__abdulapi || typeof axios.getAdapter !== 'function') return
    const orig = axios.getAdapter(axios.defaults.adapter)
    axios.defaults.adapter = async (config) => {
      try {
        const fullUrl = config.baseURL && config.url && !/^https?:/i.test(config.url)
          ? new URL(config.url, config.baseURL).href
          : config.url
        if (BASE() && fullUrl && /^https?:/i.test(fullUrl)) {
          const withKeyCfg = (url) => {
            const k = KEY()
            if (!k) return { ...config, url }
            const headers = { ...(config.headers || {}) }
            if (!headers['x-api-key'] && !headers['X-Api-Key'] && !headers.Authorization && !headers.authorization) {
              headers['x-api-key'] = k
            }
            return { ...config, url, headers }
          }
          if (isOwnApi(fullUrl)) {
            return orig(withKeyCfg(fullUrl))
          }
          if (HOSTS.test(hostOf(fullUrl))) {
            await table()
            const t = target(fullUrl)
            if (t) {
              try { return await orig(withKeyCfg(t)) } catch (e) { log('API call failed, using the original provider:', e.message) }
            }
          }
        }
      } catch {}
      return orig(config)
    }
    axios.__abdulapi = true
  } catch (e) { log('axios hook skipped:', e.message) }
}

function init() {
  if (hooked) return
  hooked = true
  // Plugins build "${global.APIs.faa}/faa/..." but settings.js never defines it. Define it so those commands work.
  try { if (global.APIs && !global.APIs.faa) global.APIs.faa = BASE() || 'https://api-faa.my.id' } catch {}
  if (!BASE()) return
  hookFetch()
  hookAxios()
  table().then((t) => { if (t) log(`Connected to ${BASE()} (${t.bridge.size} redirected routes)`) })
}

// Turns tools of your API into bot commands (only names the bot does not already have).
async function sync() {
  if (!BASE() || process.env.ABDUL_API_COMMANDS === '0') return
  try {
    const apistore = require('./apistore.js')
    const r = await getList({ timeout: 10000 })
    if (!r.ok || !r.data) throw new Error(r.data?.error || `HTTP ${r.status}`)
    const isPublic = process.env.ABDUL_API_PUBLIC !== '0'
    let added = 0
    for (const t of r.data.tools || []) {
      if (!/^[a-z0-9_-]{2,24}$/.test(t.name) || DENY.has(t.name)) continue
      // Key is passed separately so apistore sends it via x-api-key / Bearer headers (never leaked in URL)
      const url = `${BASE()}/api/${t.name}?format=text&q={q}`
      const res = apistore.setEndpoint(t.name, url, KEY())
      if (res.ok) { apistore.setPublic(t.name, isPublic); added++ }
    }
    log(`${added} commands added from your API (use .<name> <text or link>)`)
  } catch (e) { log('Command sync failed:', e.message) }
}

module.exports = {
  init, sync, target, table, fetchMeta, authHeaders,
  getList, getCompat, getStats, getRequests, getStatusDetail, getHealthCheck
}
