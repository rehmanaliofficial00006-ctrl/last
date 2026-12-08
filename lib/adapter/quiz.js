// cr: Abdul MD
// lib/adapter/quiz.js — Engine Quiz Riddles: 1 Session on per chat, jawab via normal text (no prefix)
'use strict'
const fs = require('fs')
const path = require('path')
const { reward, rp } = require("../gamesession.js")
const { userOf } = require("../utils.js")

const games = new Map() // chat -> game
const cache = {}
const load = (n) => {
  if (cache[n]) return cache[n]
  const candidates = [
    path.join(__dirname, 'data', `${n}.json`),
    path.join(__dirname, '..', 'ext', 'json', `${n}.json`),
    path.join(__dirname, '..', 'ext', 'src', 'data', `${n}.json`)
  ]
  const found = candidates.find((p) => fs.existsSync(p))
  if (!found) throw new Error(`Quiz dataset missing: ${n}.json`)
  return (cache[n] = JSON.parse(fs.readFileSync(found, 'utf8')))
}
const pick = (l) => l[Math.floor(Math.random() * l.length)]
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '')

function lev(a, b) {
  if (a === b) return 0
  const m = a.length; const n = b.length
  if (!m || !n) return Math.max(m, n)
  let prev = Array.from({ length: n + 1 }, (_, i) => i)
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[n]
}
const near = (guess, answers) => answers.some((a) => a.length >= 4 && guess.length >= 3 && lev(guess, a) <= Math.max(1, Math.floor(a.length / 5)))

function stop(chat) { const g = games.get(chat); if (g) { clearTimeout(g.timer); games.delete(chat) } return g }

// g: {kind, title, answers:[...string], display, prize, ttl, family?:{all:[...], found:Set}}
async function start(sock, from, msg, g, send) {
  stop(from)
  const ttl = g.ttl || 60000
  g.answers = g.answers.map(norm).filter(Boolean)
  g.at = Date.now()
  g.endsAt = g.at + ttl
  g.timer = setTimeout(async () => {
    if (games.get(from) !== g) return
    games.delete(from)
    await sock.sendMessage(from, { text: `⌛ *Waqt khatam!*\n\n🎮 ${g.title}\n✅ Jawab: *${g.display}*` }).catch(() => {})
  }, ttl)
  if (g.timer.unref) g.timer.unref()
  games.set(from, g)
  try {
    await send()
  } catch (err) {
    stop(from)
    throw err
  }
}

// dipanggil se hook ke liye har paigham; return true agar paigham wo jawab sahi
async function answer(sock, from, sender, msg, body) {
  const g = games.get(from)
  if (!g) return false
  if (g.endsAt && Date.now() > g.endsAt) {
    stop(from)
    return false
  }
  const guess = norm(body)
  if (!guess || guess.length > 120) return false
  if (g.family) {
    const hit = g.family.all.findIndex((a, i) => !g.family.found.has(i) && norm(a) === guess)
    if (hit < 0) return false
    g.family.found.add(hit)
    const money = Math.round(g.prize / g.family.all.length) + 500
    reward(sender, money)
    const done = g.family.found.size === g.family.all.length
    const board = g.family.all.map((a, i) => `${i + 1}. ${g.family.found.has(i) ? `✅ ${a}` : '▫️ ???'}`).join('\n')
    await sock.sendMessage(from, { text: `🎯 @${userOf(sender)} jawab diya *${g.family.all[hit]}*  +${rp(money)}\n\n👨‍👩‍👧‍👦 *${g.title}*\n${g.question}\n\n${board}${done ? '\n\n🏁 *Tamam Answer terbongkar!*' : ''}`, mentions: [sender] }, { quoted: msg })
    if (done) stop(from)
    return true
  }
  if (g.answers.includes(guess)) {
    stop(from)
    const money = reward(sender, g.prize) !== null ? g.prize : 0
    await sock.sendMessage(from, { text: `🎉 *Sahi!* @${userOf(sender)}\n\n🎮 ${g.title}\n✅ Jawab: *${g.display}*\n💰 Reward ${rp(money)}`, mentions: [sender] }, { quoted: msg })
    return true
  }
  if (near(guess, g.answers)) await sock.sendMessage(from, { text: '🔥 Dikit dobara!' }, { quoted: msg })
  return false
}

module.exports = { games, load, pick, norm, start, stop, answer }
