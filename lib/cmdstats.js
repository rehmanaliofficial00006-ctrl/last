// cr: Abdul MD
// lib/cmdstats.js — Command usage & health tracker (10 failures/1h auto-disable + owner alert)
'use strict'
const { createStore } = require('./store')
const { userOf } = require('./utils')

const HOUR_MS = 60 * 60 * 1000
const AUTO_DISABLE_THRESHOLD = 10
const store = createStore('cmdstats', { total: 0, cmds: {}, users: {}, health: {} })

function ensureHealth(cmd) {
  store.data.health = store.data.health || {}
  const k = String(cmd || '').toLowerCase()
  if (!store.data.health[k]) {
    store.data.health[k] = { ok: 0, fail: 0, lastError: '', lastErrorAt: 0, failTs: [], autoDisabled: false }
  }
  const h = store.data.health[k]
  if (!Array.isArray(h.failTs)) h.failTs = []
  return h
}

function hit(command, sender) {
  const s = store.data
  const k = String(command || '').toLowerCase()
  s.total++
  s.cmds[k] = (s.cmds[k] || 0) + 1
  const u = (s.users[userOf(sender)] ||= { n: 0, cmds: {} })
  u.n++
  u.cmds[k] = (u.cmds[k] || 0) + 1
  store.save()
}

function recordSuccess(command) {
  const h = ensureHealth(command)
  h.ok = (h.ok || 0) + 1
  store.save()
}

function recordFailure(command, err, { onAutoDisable } = {}) {
  const k = String(command || '').toLowerCase()
  const h = ensureHealth(k)
  const now = Date.now()
  h.fail = (h.fail || 0) + 1
  h.lastError = String(err?.message || err || 'Unknown error').slice(0, 220)
  h.lastErrorAt = now
  h.failTs = h.failTs.filter((t) => now - t < HOUR_MS)
  h.failTs.push(now)

  let disabledNow = false
  if (h.failTs.length >= AUTO_DISABLE_THRESHOLD && !h.autoDisabled) {
    h.autoDisabled = true
    disabledNow = true
    if (typeof onAutoDisable === 'function') {
      try { onAutoDisable(k, h) } catch {}
    } else {
      try { require('./webadmin.js').disableCommand(k, `Auto-disabled (${h.failTs.length} failures in 1h)`) } catch {}
      try {
        require('./owneralert.js').notify(
          `cmd_disabled:${k}`,
          `Command Auto-Disabled: .${k}`,
          `Command *.${k}* 1 ghante mein ${h.failTs.length} dafa fail hui hai is liye auto-disable kar di gayi hai.\nLast error: ${h.lastError}\n/admin → Commands se dobara enable kar sakte hain.`
        ).catch(() => {})
      } catch {}
    }
  }
  store.save()
  return { count1h: h.failTs.length, autoDisabled: disabledNow }
}

function resetFailures(command) {
  const k = String(command || '').toLowerCase()
  const h = ensureHealth(k)
  h.failTs = []
  h.autoDisabled = false
  store.save()
}

function topFailing(n = 20) {
  const health = store.data.health || {}
  const now = Date.now()
  return Object.entries(health)
    .filter(([, h]) => (h.fail || 0) > 0)
    .map(([cmd, h]) => ({
      cmd,
      ok: h.ok || 0,
      fail: h.fail || 0,
      fail1h: (h.failTs || []).filter((t) => now - t < HOUR_MS).length,
      lastError: h.lastError || '',
      lastErrorAt: h.lastErrorAt || 0,
      autoDisabled: !!h.autoDisabled
    }))
    .sort((a, b) => b.fail1h - a.fail1h || b.fail - a.fail)
    .slice(0, n)
}

const topCmds = (n = 10) => Object.entries(store.data.cmds || {}).sort((a, b) => b[1] - a[1]).slice(0, n)
const userStat = (sender) => (store.data.users || {})[userOf(sender)] || { n: 0, cmds: {} }
const total = () => store.data.total || 0

module.exports = { hit, recordSuccess, recordFailure, resetFailures, topFailing, topCmds, userStat, total, AUTO_DISABLE_THRESHOLD, HOUR_MS, store }
