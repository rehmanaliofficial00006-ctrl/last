// cr: Abdul MD
// lib/phishguard.js — Automatic Group Anti-Phishing & Suspicious Link Guard
'use strict'

const jstore = require('./jstore.js')
const { getGroupInfo, userOf } = require('./utils.js')

const st = jstore.open('phishguard', { groups: {} }) // jid -> { mode: 'off' | 'warn' | 'delete' }
const URL_RE = /https?:\/\/[^\s<>()]+/gi
const cache = new Map() // url -> { risk, flags, at }
const CACHE_MS = 10 * 60 * 1000

function getMode(groupJid) {
  return String(st.data.groups?.[groupJid]?.mode || 'off')
}

function setMode(groupJid, mode) {
  const m = ['off', 'warn', 'delete'].includes(String(mode || '').toLowerCase()) ? String(mode).toLowerCase() : 'off'
  if (!st.data.groups || typeof st.data.groups !== 'object') st.data.groups = {}
  if (m === 'off') delete st.data.groups[groupJid]
  else st.data.groups[groupJid] = { mode: m, updatedAt: Date.now() }
  st.save()
  return m
}

function heuristicCheck(rawUrl) {
  let u
  try { u = new URL(rawUrl) } catch { return { risk: 'low', flags: [] } }
  const h = u.hostname.toLowerCase()
  const flags = []
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) flags.push('Raw IP address link')
  if (h.includes('xn--')) flags.push('Punycode look-alike domain')
  if (h.split('.').length > 4) flags.push('Excessive subdomains')
  if (/@/.test(u.href.split('?')[0])) flags.push("Contains '@' spoofing")
  if (/\.(tk|ml|ga|cf|gq|xyz|top|click|zip|mov|work|loan|ru|cn)$/.test(h)) flags.push('High-risk TLD')
  if (/(login|verify|secure|account|update|bank|wallet|free|gift|claim|prize|whatsapp-verify|easypaisa|jazzcash|binance)/i.test(h)) {
    flags.push('Suspicious phishing keyword in domain')
  }
  if (u.protocol !== 'https:') flags.push('Not HTTPS')
  if (/(bit\.ly|tinyurl\.com|t\.co|cutt\.ly|is\.gd|rb\.gy)$/i.test(h)) flags.push('Shortened hidden destination')
  const risk = flags.length >= 3 ? 'high' : flags.length >= 2 ? 'medium' : 'low'
  return { risk, flags, host: h }
}

async function analyzeUrl(rawUrl) {
  const cleanUrl = String(rawUrl || '').trim().replace(/[.,!?;:)\]]+$/, '')
  const cached = cache.get(cleanUrl)
  if (cached && Date.now() - cached.at < CACHE_MS) return cached

  let result = heuristicCheck(cleanUrl)
  if (process.env.ABDUL_API_URL && result.risk !== 'low') {
    try {
      const abdulapi = require('./abdulapi.js')
      const r = await abdulapi.fetchMeta('phishcheck', { timeout: 6000, query: 'url=' + encodeURIComponent(cleanUrl) })
      if (r.ok && r.data?.result?.risk) {
        result = {
          risk: String(r.data.result.risk).toLowerCase(),
          flags: Array.isArray(r.data.result.flags) ? r.data.result.flags : result.flags,
          host: r.data.result.host || result.host
        }
      }
    } catch {}
  }

  if (cache.size > 300) cache.clear()
  const entry = { ...result, at: Date.now() }
  cache.set(cleanUrl, entry)
  return entry
}

async function handleAntiPhish(sock, msg, { from, sender, body, isOwner }) {
  const mode = getMode(from)
  if (mode === 'off' || !body || isOwner) return false
  const urls = String(body).match(URL_RE)
  if (!urls || !urls.length) return false

  let hit = null
  for (const raw of urls.slice(0, 3)) {
    const res = await analyzeUrl(raw)
    if (res.risk === 'high') {
      hit = { url: raw, ...res }
      break
    }
  }
  if (!hit) return false

  let info = { isAdmin: false, isBotAdmin: false }
  try { info = await getGroupInfo(sock, from, sender) } catch {}
  if (info.isAdmin) return false

  let deleted = false
  if (mode === 'delete' && info.isBotAdmin) {
    try {
      await sock.sendMessage(from, { delete: msg.key })
      deleted = true
    } catch {}
  }

  const tag = `@${userOf(sender)}`
  const reasons = (hit.flags || []).slice(0, 4).map(f => `• ${f}`).join('\n')
  const warnText = [
    '╭───「 🛡️ *ANTI-PHISHING ALERT* 」───╮',
    `│ 👤 *Sender* : ${tag}`,
    `│ ⚠️ *Risk*   : HIGH (${hit.host || 'suspicious link'})`,
    `│ 🧹 *Action* : ${deleted ? 'Message delete kar diya gaya' : 'Warning (is link par click na karein!)'}`,
    '╰──────────────────────────────────╯',
    reasons ? `\n*Wajuhat:*\n${reasons}` : ''
  ].filter(Boolean).join('\n')

  await sock.sendMessage(from, { text: warnText, mentions: [sender] }, { quoted: deleted ? undefined : msg }).catch(() => {})
  return deleted
}

module.exports = { getMode, setMode, heuristicCheck, analyzeUrl, handleAntiPhish }
