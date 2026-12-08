// cr: Abdul MD
// lib/ratelimit.js — Anti-ban per-user (8/30s) & per-group (25/30s) rate limiter (rate-limiter-flexible)
'use strict'
const { userOf } = require('./utils')
let RateLimiterMemory = null
try { ({ RateLimiterMemory } = require('rate-limiter-flexible')) } catch {}

class SimpleLimiter {
  constructor({ points, duration }) {
    this.points = points
    this.durationMs = duration * 1000
    this.buckets = new Map()
  }
  async consume(key) {
    const now = Date.now()
    let b = this.buckets.get(key)
    if (!b || now >= b.resetAt) { b = { count: 0, resetAt: now + this.durationMs }; this.buckets.set(key, b) }
    if (b.count >= this.points) {
      const err = new Error('Rate limit exceeded')
      err.msBeforeNext = Math.max(1000, b.resetAt - now)
      throw err
    }
    b.count++
    return { remainingPoints: this.points - b.count, msBeforeNext: b.resetAt - now }
  }
}

const LimiterCtor = RateLimiterMemory || SimpleLimiter
const USER_POINTS = Math.max(2, parseInt(process.env.RL_USER_POINTS || '8', 10) || 8)
const USER_DURATION = Math.max(5, parseInt(process.env.RL_USER_DURATION || '30', 10) || 30)
const GROUP_POINTS = Math.max(5, parseInt(process.env.RL_GROUP_POINTS || '25', 10) || 25)
const GROUP_DURATION = Math.max(5, parseInt(process.env.RL_GROUP_DURATION || '30', 10) || 30)

let userLimiter = new LimiterCtor({ points: USER_POINTS, duration: USER_DURATION })
let groupLimiter = new LimiterCtor({ points: GROUP_POINTS, duration: GROUP_DURATION })
const warnedUntil = new Map()

function shouldWarnOnce(key, msBeforeNext) {
  const now = Date.now()
  if (now < (warnedUntil.get(key) || 0)) return false
  warnedUntil.set(key, now + Math.max(1500, msBeforeNext))
  if (warnedUntil.size > 4000) for (const [k, exp] of warnedUntil) if (now >= exp) warnedUntil.delete(k)
  return true
}

async function check({ sender, from, isGroup, isOwner }) {
  if (isOwner) return { allowed: true }
  const uid = userOf(sender) || String(sender || 'anon')
  try { await userLimiter.consume(uid) } catch (rej) {
    const ms = rej?.msBeforeNext || USER_DURATION * 1000
    const sec = Math.max(1, Math.ceil(ms / 1000))
    const notify = shouldWarnOnce(`u:${uid}`, ms)
    return { allowed: false, scope: 'user', notify, message: notify ? `⏳ Aap bohot tez commands bhej rahe hain. Meherbani kar ke *${sec} second* intezar karein.` : null }
  }
  if (isGroup && from) {
    try { await groupLimiter.consume(from) } catch (rej) {
      const ms = rej?.msBeforeNext || GROUP_DURATION * 1000
      const sec = Math.max(1, Math.ceil(ms / 1000))
      const notify = shouldWarnOnce(`g:${from}`, ms)
      return { allowed: false, scope: 'group', notify, message: notify ? `⏳ Is group mein commands ki limit poori ho gayi hai. *${sec} second* baad dobara koshish karein.` : null }
    }
  }
  return { allowed: true }
}

function reset() {
  userLimiter = new LimiterCtor({ points: USER_POINTS, duration: USER_DURATION })
  groupLimiter = new LimiterCtor({ points: GROUP_POINTS, duration: GROUP_DURATION })
  warnedUntil.clear()
}

module.exports = { check, reset, USER_POINTS, USER_DURATION, GROUP_POINTS, GROUP_DURATION }
