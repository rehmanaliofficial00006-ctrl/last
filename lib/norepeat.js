// cr: Abdul MD
// lib/norepeat.js — Shared no-repeat shuffle-bag picker (DATA_DIR/norepeat.json, atomic writes)
'use strict'
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const config = require('../config.js')
const { writeJsonAtomicSync } = require('./atomicjson.js')

const MIN_GAP = 10
const EXPIRE_MS = 30 * 24 * 60 * 60 * 1000
const MAX_API_HISTORY = 50
const statePath = () => config.resolveDataPath('norepeat.json')

let state = null, stateFile = '', saveTimer = null
const warnedShort = new Set()
const contentCache = new Map()

function pruneOld(st, now = Date.now()) {
  for (const bucket of [st.bags, st.api]) {
    for (const [k, entry] of Object.entries(bucket)) {
      if (!entry || !entry.at || (now - entry.at) > EXPIRE_MS) delete bucket[k]
    }
  }
}

function loadState(force = false) {
  const fp = statePath()
  if (!force && state && stateFile === fp) return state
  stateFile = fp
  try {
    if (fs.existsSync(fp)) {
      const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'))
      if (parsed && typeof parsed === 'object') {
        state = { version: 1, bags: parsed.bags || {}, api: parsed.api || {} }
        pruneOld(state)
        return state
      }
    }
  } catch {}
  state = { version: 1, bags: {}, api: {} }
  return state
}

function flush() {
  clearTimeout(saveTimer)
  saveTimer = null
  if (!state) return
  try { pruneOld(state); writeJsonAtomicSync(statePath(), state) } catch (err) { console.log('[NOREPEAT]', err?.message || err) }
}
function scheduleSave() {
  if (saveTimer) return
  saveTimer = setTimeout(flush, 1500)
  if (saveTimer.unref) saveTimer.unref()
}
process.once('exit', flush)

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

function buildBag(len, recent) {
  const all = Array.from({ length: len }, (_, i) => i)
  const guardCount = Math.min(MIN_GAP, Math.max(0, len - 1))
  const blocked = new Set((recent || []).slice(-guardCount))
  const safe = shuffle(all.filter((i) => !blocked.has(i)))
  const deferred = shuffle(all.filter((i) => blocked.has(i)))
  const head = safe.slice(0, guardCount)
  const tail = shuffle([...safe.slice(guardCount), ...deferred])
  return [...head, ...tail]
}

function pick(commandName, chatId, items) {
  if (!Array.isArray(items) || items.length === 0) return undefined
  if (items.length === 1) return items[0]
  const cmd = String(commandName || 'default').toLowerCase().trim()
  const chat = String(chatId || 'global').trim()
  const len = items.length
  if (len < MIN_GAP + 1 && !warnedShort.has(cmd)) {
    warnedShort.add(cmd)
    console.warn(`[NOREPEAT] "${cmd}" only has ${len} items (< 11); keeping repeat gap as large as possible.`)
  }
  const st = loadState()
  const key = `${cmd}|${chat}`
  let entry = st.bags[key]
  if (!entry || entry.len !== len || !Array.isArray(entry.bag) || !Array.isArray(entry.recent)) {
    entry = { len, bag: [], recent: [], at: Date.now() }
    st.bags[key] = entry
  }
  if (entry.bag.length === 0) entry.bag = buildBag(len, entry.recent)
  const idx = entry.bag.shift()
  const safeIdx = Number.isInteger(idx) && idx >= 0 && idx < len ? idx : 0
  entry.recent.push(safeIdx)
  const keepRecent = Math.min(MIN_GAP, len - 1)
  if (entry.recent.length > keepRecent) entry.recent = entry.recent.slice(-keepRecent)
  entry.at = Date.now()
  scheduleSave()
  return items[safeIdx]
}

async function pickApi(commandName, chatId, fetchFn, keyFn = null, { maxRetries = 3 } = {}) {
  const cmd = String(commandName || 'api').toLowerCase().trim()
  const chat = String(chatId || 'global').trim()
  const st = loadState()
  const bucketKey = `${cmd}|${chat}`
  let entry = st.api[bucketKey]
  if (!entry || !Array.isArray(entry.seen)) { entry = { seen: [], at: Date.now() }; st.api[bucketKey] = entry }
  const seenSet = new Set(entry.seen)
  let lastItem = null, lastKey = ''
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const item = await fetchFn(attempt)
    if (item == null) continue
    const rawKey = typeof keyFn === 'function' ? String(keyFn(item) || '') : (typeof item === 'string' ? item : JSON.stringify(item))
    const hash = rawKey.length > 64 ? crypto.createHash('sha1').update(rawKey).digest('hex') : rawKey
    lastItem = item; lastKey = hash
    if (!hash || !seenSet.has(hash)) break
  }
  if (lastKey) {
    entry.seen = entry.seen.filter((x) => x !== lastKey)
    entry.seen.push(lastKey)
    if (entry.seen.length > MAX_API_HISTORY) entry.seen = entry.seen.slice(-MAX_API_HISTORY)
    entry.at = Date.now()
    scheduleSave()
  }
  return lastItem
}

function loadContent(name) {
  const clean = String(name || '').toLowerCase().replace(/[^a-z0-9_-]/g, '')
  if (contentCache.has(clean)) return contentCache.get(clean)
  const fp = path.join(__dirname, 'data', 'content', `${clean}.json`)
  const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'))
  const items = Array.isArray(parsed?.items) ? parsed.items : []
  contentCache.set(clean, items)
  return items
}

function _reloadForTest() { clearTimeout(saveTimer); saveTimer = null; state = null; stateFile = ''; contentCache.clear() }

module.exports = { pick, pickApi, loadContent, flush, MIN_GAP, EXPIRE_MS, MAX_API_HISTORY, _reloadForTest }
