// cr: Abdul MD
// lib/autoposter.js — Scheduled Islamic & Channel/Group Auto-Poster (persisted in DATA_DIR via jstore)
'use strict'

const jstore = require('./jstore.js')
const st = jstore.open('autoposter', { enabled: true, seq: 0, jobs: [] })

const TZ = process.env.TZ || 'Asia/Karachi'
let activeSock = null
let timer = null

function ensureSchema() {
  if (typeof st.data.enabled !== 'boolean') st.data.enabled = true
  if (!Number.isFinite(Number(st.data.seq))) st.data.seq = 0
  if (!Array.isArray(st.data.jobs)) st.data.jobs = []
}
ensureSchema()

function getClockNow(tz = TZ) {
  try {
    const fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false
    })
    const parts = Object.fromEntries(fmt.formatToParts(new Date()).map(p => [p.type, p.value]))
    const dateKey = `${parts.year}-${parts.month}-${parts.day}`
    const hhmm = `${parts.hour === '24' ? '00' : parts.hour}:${parts.minute}`
    return { dateKey, hhmm }
  } catch {
    const d = new Date()
    const pad = n => String(n).padStart(2, '0')
    return {
      dateKey: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
      hhmm: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
    }
  }
}

function validTime(t) {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(t || '').trim())
}

function addJob({ type, time, targetJid, args = '' }) {
  ensureSchema()
  const kind = String(type || '').trim().toLowerCase()
  if (!['hadith', 'quran', 'prayer', 'custom'].includes(kind)) {
    return { ok: false, error: 'Type sirf hadith, quran, prayer, ya custom ho sakta hai.' }
  }
  const hhmm = String(time || '').trim()
  if (!validTime(hhmm)) {
    return { ok: false, error: 'Time format HH:MM (24-hour) hona chahiye, maslan 06:00 ya 18:30.' }
  }
  const jid = String(targetJid || '').trim()
  if (!jid || !/@(g\.us|newsletter|s\.whatsapp\.net)$/i.test(jid)) {
    return { ok: false, error: 'Valid Group, Channel (@newsletter), ya Chat JID dein (ya "here" likhein).' }
  }
  if (st.data.jobs.length >= 40) {
    return { ok: false, error: 'Max 40 scheduled auto-post jobs allow hain.' }
  }
  const job = {
    id: ++st.data.seq,
    type: kind,
    time: hhmm,
    targetJid: jid,
    args: String(args || '').trim().slice(0, 1200),
    enabled: true,
    lastRunDate: '',
    runCount: 0,
    createdAt: Date.now()
  }
  st.data.jobs.push(job)
  st.flush()
  return { ok: true, job }
}

function removeJob(id) {
  ensureSchema()
  const num = Number(id)
  const before = st.data.jobs.length
  st.data.jobs = st.data.jobs.filter(j => j.id !== num)
  if (st.data.jobs.length === before) return false
  st.flush()
  return true
}

function setEnabled(val) {
  ensureSchema()
  st.data.enabled = !!val
  st.flush()
  return st.data.enabled
}

function listJobs() {
  ensureSchema()
  return { enabled: st.data.enabled, tz: TZ, jobs: st.data.jobs.slice() }
}

async function buildPostText(job) {
  const abdulapi = require('./abdulapi.js')
  if (job.type === 'custom') {
    return job.args || '📢 Scheduled update from Abdul MD'
  }
  if (!process.env.ABDUL_API_URL) {
    throw new Error('ABDUL_API_URL set nahi hai')
  }

  if (job.type === 'hadith') {
    const book = (job.args || 'bukhari').split(/\s+/)[0].toLowerCase()
    const maxMap = { bukhari: 7000, muslim: 3000, nawawi: 42, qudsi: 40, tirmidhi: 3500, abudawud: 4500 }
    const num = Math.floor(Math.random() * (maxMap[book] || 1000)) + 1
    const r = await abdulapi.fetchMeta('hadith', { timeout: 20000, query: `book=${encodeURIComponent(book)}&number=${num}` })
    if (!r.ok || !r.data?.result) throw new Error(r.data?.error || 'Hadith API error')
    const d = r.data.result
    return [
      '╭───「 📖 *DAILY HADITH* 」───╮',
      `│ 📚 ${d.reference || book}`,
      `│ ✅ Grade: ${d.grade || '-'}`,
      '╰────────────────────────────╯',
      ...(d.arabic ? ['', String(d.arabic).slice(0, 1000)] : []),
      ...(d.english ? ['', String(d.english).slice(0, 1400)] : [])
    ].join('\n')
  }

  if (job.type === 'quran') {
    const parts = String(job.args || '').trim().split(/\s+/).filter(Boolean)
    const surah = Number(parts[0]) || (Math.floor(Math.random() * 114) + 1)
    const ayah = Number(parts[1]) || 1
    const r = await abdulapi.fetchMeta('quran', { timeout: 20000, query: `surah=${surah}&ayah=${ayah}` })
    if (!r.ok || !r.data?.result) throw new Error(r.data?.error || 'Quran API error')
    const d = r.data.result
    return [
      '╭───「 🕌 *DAILY QURAN AYAH* 」───╮',
      `│ 📖 Surah ${d.surah || surah} (${d.surah_number || surah}:${d.ayah || ayah})`,
      '╰────────────────────────────────╯',
      '',
      d.arabic || '',
      '',
      d.english || ''
    ].join('\n')
  }

  if (job.type === 'prayer') {
    const [cityRaw, countryRaw] = String(job.args || 'Lahore,Pakistan').split(',').map(s => s.trim())
    const city = cityRaw || 'Lahore'
    const country = countryRaw || 'Pakistan'
    const r = await abdulapi.fetchMeta('prayertimes', { timeout: 20000, query: `city=${encodeURIComponent(city)}&country=${encodeURIComponent(country)}` })
    if (!r.ok || !r.data?.result?.timings) throw new Error(r.data?.error || 'Prayer API error')
    const d = r.data.result
    const t = d.timings
    return [
      `╭───「 🕌 *NAMAZ TIMINGS — ${String(d.city || city).toUpperCase()}* 」───╮`,
      `│ 📅 ${d.date || ''} (${d.hijri || ''})`,
      '├──────────────────────────────────────┤',
      `│ 🌅 *Fajr*    : ${t.Fajr}`,
      `│ ☀️ *Sunrise* : ${t.Sunrise}`,
      `│ 🕛 *Dhuhr*   : ${t.Dhuhr}`,
      `│ 🌤️ *Asr*     : ${t.Asr}`,
      `│ 🌇 *Maghrib* : ${t.Maghrib}`,
      `│ 🌙 *Isha*    : ${t.Isha}`,
      '╰──────────────────────────────────────╯'
    ].join('\n')
  }

  throw new Error('Unknown job type')
}

async function runJobNow(sock, id) {
  ensureSchema()
  const s = sock || activeSock
  if (!s) throw new Error('WhatsApp socket connected nahi hai.')
  const job = st.data.jobs.find(j => j.id === Number(id))
  if (!job) throw new Error(`Job #${id} nahi mila.`)
  const text = await buildPostText(job)
  await s.sendMessage(job.targetJid, { text })
  job.runCount = (job.runCount || 0) + 1
  job.lastRunAt = Date.now()
  st.save()
  return { job, preview: text.slice(0, 120) }
}

async function tick() {
  ensureSchema()
  if (!activeSock || !st.data.enabled || !st.data.jobs.length) return
  const { dateKey, hhmm } = getClockNow()
  for (const job of st.data.jobs) {
    if (!job.enabled) continue
    if (job.time !== hhmm) continue
    if (job.lastRunDate === dateKey) continue
    job.lastRunDate = dateKey
    st.save()
    try {
      await runJobNow(activeSock, job.id)
      console.log(`[AUTOPOSTER] Posted job #${job.id} (${job.type}) -> ${job.targetJid}`)
    } catch (e) {
      console.log(`[AUTOPOSTER] Job #${job.id} failed:`, e.message)
    }
  }
}

function start(sock) {
  activeSock = sock
  if (timer) return
  timer = setInterval(() => { tick().catch(() => {}) }, 30000)
  if (timer.unref) timer.unref()
}

module.exports = { start, addJob, removeJob, setEnabled, listJobs, runJobNow, validTime, getClockNow }
