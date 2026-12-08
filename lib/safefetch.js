// cr: Abdul MD
// lib/safefetch.js — Shared HTTP helper: strict timeout, 1 retry, SSRF guard, x-api-key & provider-fallback list
'use strict'

const safeurl = require('./safeurl.js')

const DEFAULT_TIMEOUT_MS = 15000
const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504])
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function ownApiBase() {
  return String(process.env.ABDUL_API_URL || '').trim().replace(/\/+$/, '')
}

function ownApiKey() {
  return String(process.env.ABDUL_API_KEY || '').trim()
}

function isOwnApi(urlStr) {
  const base = ownApiBase()
  if (!base) return false
  try { return new URL(urlStr).origin === new URL(base).origin } catch { return false }
}

async function safeFetch(url, opts = {}) {
  const {
    method = 'GET',
    headers = {},
    body,
    timeout = DEFAULT_TIMEOUT_MS,
    retries = 1,
    responseType = 'json',
    allowPrivate = false
  } = opts

  if (!allowPrivate && !isOwnApi(url)) {
    await safeurl.assertPublicUrl(url)
  }

  const hdrs = { 'User-Agent': UA, ...headers }
  if (isOwnApi(url) && ownApiKey() && !hdrs['x-api-key'] && !hdrs['X-Api-Key'] && !hdrs.Authorization) {
    hdrs['x-api-key'] = ownApiKey()
  }

  let lastErr = null
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        method,
        headers: hdrs,
        body,
        redirect: 'follow',
        signal: AbortSignal.timeout(timeout)
      })

      if (!res.ok) {
        const snippet = (await res.text().catch(() => '')).slice(0, 180)
        const err = new Error(`HTTP ${res.status}${snippet ? `: ${snippet}` : ''}`)
        err.status = res.status
        if (attempt < retries && RETRYABLE_STATUS.has(res.status)) {
          lastErr = err
          await sleep(400 + Math.floor(Math.random() * 350))
          continue
        }
        throw err
      }

      if (responseType === 'buffer') {
        return { ok: true, status: res.status, headers: res.headers, data: Buffer.from(await res.arrayBuffer()) }
      }
      if (responseType === 'text') {
        return { ok: true, status: res.status, headers: res.headers, data: await res.text() }
      }
      const data = await res.json()
      return { ok: true, status: res.status, headers: res.headers, data }
    } catch (err) {
      lastErr = err
      const isRetryable = !err.status || RETRYABLE_STATUS.has(err.status)
      if (attempt < retries && isRetryable) {
        await sleep(400 + Math.floor(Math.random() * 350))
        continue
      }
      throw err
    }
  }
  throw lastErr || new Error('Request failed')
}

async function fetchWithFallback(providers, commonOpts = {}) {
  const errors = []
  for (const p of providers) {
    if (!p || !p.url) continue
    try {
      const res = await safeFetch(p.url, {
        method: p.method || commonOpts.method || 'GET',
        headers: { ...(commonOpts.headers || {}), ...(p.headers || {}) },
        body: p.body !== undefined ? p.body : commonOpts.body,
        timeout: p.timeout || commonOpts.timeout || DEFAULT_TIMEOUT_MS,
        retries: p.retries ?? commonOpts.retries ?? 1,
        responseType: p.responseType || commonOpts.responseType || 'json'
      })
      const mapped = typeof p.map === 'function' ? p.map(res.data, res) : res.data
      const valid = typeof p.validate === 'function' ? p.validate(mapped) : (mapped != null && mapped !== '')
      if (!valid) throw new Error('Empty or invalid provider payload')
      return { ok: true, provider: p.name || new URL(p.url).hostname, data: mapped, raw: res }
    } catch (err) {
      errors.push(`${p.name || 'provider'}: ${err.message}`)
    }
  }
  const err = new Error(`Tamam providers nakaam rahe (${errors.join(' | ')})`)
  err.providerErrors = errors
  err.userMessage = '⚠️ Server/API is waqt jawab nahi de rahi. Thori der baad dobara koshish karein.'
  throw err
}

module.exports = { safeFetch, fetchWithFallback, ownApiBase, ownApiKey }
