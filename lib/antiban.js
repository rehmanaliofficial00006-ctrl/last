// cr: Abdul MD
// lib/antiban.js — Smart Anti-Ban & Anti-Call Protection Shield
'use strict'

const lastHit = new Map()

function attach(sock, opts = {}) {
  if (!sock || sock.__abdulAntiBan) return
  sock.__abdulAntiBan = true
  // Anti-call ab lib/anticall.js handle karta hai (toggle .anticall se, owner exempt)
  if (opts.rejectCalls !== false) {
    try { require('./anticall').attach(sock) } catch (e) { console.log('[ANTICALL] attach:', e.message) }
  }
}

function checkCooldown(jid, ms = 1500) {
  const now = Date.now()
  const prev = lastHit.get(jid) || 0
  if (now - prev < ms) return false
  lastHit.set(jid, now)
  if (lastHit.size > 5000) lastHit.clear()
  return true
}

module.exports = { attach, checkCooldown }
