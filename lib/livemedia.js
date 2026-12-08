// cr: Abdul MD
// =====================================================================
// lib/livemedia.js — pengambilan MEDIA ke liye Card rich (play2, ytlive, ttlive)
//
// Sab media (audio / video / sampul / Lyrics) taken server par BOT phir DITANAM seedha mein Card
// (data URI), toh Card nahi zaroorat hai tunnel / server relay / network kya pun mein mein WhatsApp.
// Size Card dibatasi (WhatsApp membuang Card rich jo bohot bada hai baghair paigham error).
// =====================================================================
'use strict'

const axios = require('axios')
const lazy = (p) => { try { return require(p) } catch { return null } }
const yt = require('./youtube')
const ffm = lazy('./ffm')
const scriptmind = lazy('./scriptmind')
const ytultra = lazy('./ytultra')
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36'

// bitrate MP3 jo VALID: 22,05 kHz (<=32k) use karta hai MPEG-2 (8/16/24/32), 44,1 kHz use karta hai MPEG-1 (40..160)
const snapKbps = (k) => {
  const set = k <= 32 ? [8, 16, 24, 32] : [40, 48, 56, 64, 80, 96, 112, 128, 160]
  let best = set[0]
  for (const v of set) if (v <= k) best = v
  return best
}

const esc = (s = '') => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const toSec = (d) => String(d || '').split(':').reverse().reduce((a, v, i) => a + (parseInt(v, 10) || 0) * 60 ** i, 0)
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const jsonForScript = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')

// "Artist - Unwan (Official Video) | Lyrics" -> { artist, track }
function splitTitle(title, channel) {
  let t = String(title || '')
    .replace(/[\[(【][^\])】]*(official|video|lyrics?|lirik|audio|mv|clip|visualizer|hd|4k|remaster|live|sound|fyp|tiktok|viral)[^\])】]*[\])】]/gi, ' ')
    .replace(/\b(official\s*(music\s*)?(video|audio)|lyric\s*video|video\s*clip|lirik|lyrics?)\b/gi, ' ')
    .replace(/\s*[|｜•]\s*.*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
  let artist = String(channel || '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').replace(/\s*official\s*$/i, '').trim()
  const m = t.match(/^(.{2,60}?)\s+[-–—]\s+(.{2,100})$/)
  if (m) { artist = m[1].trim(); t = m[2].trim() }
  return { artist, track: t.replace(/\s+(ft|feat)\.?\s.*$/i, '').trim() }
}

// ---------------------------------------------------------------- talash video
async function findVideo(query) {
  if (/^https?:\/\//i.test(query)) {
    const id = yt.videoIdFrom(query)
    if (!id) throw new Error('Link YouTube ghalat hai.')
    let info = null
    try { info = await yt.infoFromUrl(query) } catch {}
    return { id, url: yt.watchUrl(id), title: info?.title || query, channel: info?.channel || info?.author || '', duration: info?.duration || '' }
  }
  try {
    const yts = require('yt-search')
    const r = await yts(query)
    const v = r.videos && r.videos[0]
    if (v) return { id: v.videoId, url: v.url, title: v.title, channel: v.author?.name || '', duration: v.timestamp || '' }
  } catch {}
  const [it] = await yt.search(query, 1)
  return { id: it.id, url: it.url || yt.watchUrl(it.id), title: it.title, channel: it.channel, duration: it.duration }
}

// ---------------------------------------------------------------- lein audio (kuch path Reserve)
// File zaroori hai sahi-sahi audio (nahi hai Page error HTML/JSON se API). Checked ke zariye "magic bytes".
function looksAudio(b) {
  if (!b || b.length < 12) return false
  const s4 = b.slice(0, 4).toString('latin1')
  if (s4 === 'OggS' || s4 === 'RIFF' || s4 === 'fLaC' || s4.startsWith('ID3')) return true
  if (b.slice(4, 8).toString('latin1') === 'ftyp') return true // mp4/m4a
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return true // webm/mkv
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return true // mp3/aac (frame sync)
  return false
}

// convert(buf) dipanggil ke liye har Source; agar melempar error, Source wo dianggap damaged aur aage barhein ke Source agla / Next.
async function getAudio(video, convert) {
  const tries = []
  const dlMod = require('./downloader')
  const grab = async (u) => {
    const { buffer: b, mime: ct } = await dlMod.fetchBuffer(u)
    if (/text\/|json|html|xml/i.test(ct || '')) throw new Error(`nahi hai audio (${String(ct).split(';')[0]})`)
    if (b.length < 12000) throw new Error('File bohot chota hai')
    if (!looksAudio(b)) throw new Error('fill karein File nahi hai audio')
    return b
  }
  tries.push(['yt-multi', async () => {
    const got = await yt.resolveDownload(video.url, 'mp3')
    if (!got?.buffer || !looksAudio(got.buffer)) throw new Error('yt-multi audio unavailable')
    return got.buffer
  }])
  if (scriptmind) tries.push(['scriptmind', async () => grab((await scriptmind.resolve(video.url)).audio)])
  if (ytultra) tries.push(['ytultra', async () => {
    const { medias } = await ytultra.fetchMedias(video.url)
    const m = ytultra.pick(medias, { audio: true })
    if (!m) throw new Error('nahi maujood hai audio')
    return grab(m.url)
  }])
  tries.push(['azbry', async () => {
    const res = await axios.get(`https://api.azbry.com/api/download/ytmp3?url=${encodeURIComponent(video.url)}`, { timeout: 45000 })
    const link = res.data?.result?.download
    if (!res.data?.status || !link) throw new Error('API nahi returning link')
    return grab(link)
  }])
  // Reserve aakhri: engine yt-dlp ka bot (baghair server pihak teesra)
  tries.push(['yt-dlp', async () => {
    const r = await require('./ytdlp').download(video.url, { audio: true })
    try {
      const f = r.files.find((x) => x.kind === 'audio') || r.files[0]
      const b = require('fs').readFileSync(f.file)
      if (!looksAudio(b)) throw new Error('fill karein File nahi hai audio')
      return b
    } finally { r.cleanup() }
  }])
  const fails = []
  for (const [name, fn] of tries) {
    try {
      const buf = await fn()
      const out = convert ? await convert(buf) : null
      return { buf, out }
    } catch (e) {
      console.log(`[LIVEMEDIA] Source ${name} ditolak: ${e.message}`)
      fails.push(`${name}: ${e.message}`)
    }
  }
  throw new Error('Sab Source audio nakaam (' + fails.join('; ') + ')')
}

// cut + kecilkan taake load karein mein Card. Returning { data: Buffer, sec, ext, mime }
function sniffMime(b) {
  const h = b.slice(0, 12)
  if (h.slice(4, 8).toString('latin1') === 'ftyp') return 'audio/mp4'
  if (h.slice(0, 4).toString('latin1') === 'OggS') return 'audio/ogg'
  if (h[0] === 0x1a && h[1] === 0x45 && h[2] === 0xdf && h[3] === 0xa3) return 'audio/webm'
  if (h.slice(0, 4).toString('latin1') === 'RIFF') return 'audio/wav'
  return 'audio/mpeg'
}

// Limit Size audio mein Card (KB). Card rich jo bohot bada hai DIBUANG chupke se ki taraf se WhatsApp
// (paigham "Sent" lekin nahi appeared), toh gana lamba dipadatkan taake load karein Ke sath DURATION Bhara hua.
// Gana jo ho chuka chota istemal hota hai kya maujoodgi. Tabdeel karein ke zariye global.play2 = { maxKB: 1500 } agar Card bada abhi bhi pahunch gaya.
async function makeClip(buf, sec, kbps, maxKB = 640) {
  let total = 0
  if (ffm) { try { total = (await ffm.duration(buf)) || 0 } catch {} }
  const len = sec > 0 ? Math.min(sec, total || sec) : total
  const fits = buf.length <= maxKB * 1024
  // Card sirf andal playing MP3: format doosra (webm/m4a/ogg) aksar nakaam mein WebView -> "Audio nakaam: EncodingError"
  const isMp3 = sniffMime(buf) === 'audio/mpeg' && (buf.slice(0, 3).toString('latin1') === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0))
  if (!(kbps > 0) && !(sec > 0) && fits && isMp3) return { data: buf, sec: len, mime: 'audio/mpeg' }
  if (ffm) {
    // bitrate jo load karein mein limit Size (opus door zyada accha daripada mp3 mein bitrate neecha)
    let k = kbps > 0 ? kbps : Math.floor((maxKB * 1024 * 8) / 1000 / Math.max(10, len || 240) * 0.94)
    k = Math.max(12, Math.min(k, 160))
    k = snapKbps(k)
    const trims = sec > 0 ? ['-t', String(sec)] : []
    try {
      const out = await ffm.run(buf, 'mp3', (i, o) => ['-i', i, ...trims, '-vn', '-map_metadata', '-1', '-ac', k >= 96 ? '2' : '1', '-ar', k <= 32 ? '22050' : '44100', '-c:a', 'libmp3lame', '-b:a', `${k}k`, o], 300000)
      return { data: out, sec: len, mime: 'audio/mpeg', kbps: k }
    } catch (e) { console.log('[LIVEMEDIA] ffmpeg nakaam:', e.message) }
    try {
      const out = await ffm.run(buf, 'ogg', (i, o) => ['-i', i, ...trims, '-vn', '-map_metadata', '-1', '-ac', k >= 96 ? '2' : '1', '-c:a', 'libopus', '-b:a', `${k}k`, '-vbr', 'constrained', '-application', 'audio', o], 300000)
      return { data: out, sec: len, mime: 'audio/ogg', kbps: k }
    } catch (e) { console.log('[LIVEMEDIA] opus nakaam, koshish karein mp3:', e.message) }
  }
  // ffmpeg nahi Available/nakaam: sirf File jo waqai audio jo ijazat bheja gaya kya maujoodgi
  if (!looksAudio(buf)) throw new Error('data audio damaged / nahi hai audio')
  return { data: buf, sec: len, mime: sniffMime(buf) }
}

// ---------------------------------------------------------------- sampul
async function getCover(id) {
  let buf = null
  try { buf = await yt.thumbBuffer(id, 640, 640) } catch {}
  if (!buf) {
    try { buf = Buffer.from((await axios.get(yt.thumbOf(id), { responseType: 'arraybuffer', timeout: 15000 })).data) } catch {}
  }
  if (!buf) return ''
  try {
    const out = await require('sharp')(buf).resize(360, 360, { fit: 'cover' }).jpeg({ quality: 62 }).toBuffer()
    return `data:image/jpeg;base64,${out.toString('base64')}`
  } catch {
    return buf.length < 60000 ? `data:image/jpeg;base64,${buf.toString('base64')}` : ''
  }
}

// ---------------------------------------------------------------- Lyrics
function parseLrc(lrc) {
  const out = []
  for (const raw of String(lrc || '').split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)]
    if (!stamps.length) continue
    const text = raw.replace(/\[[^\]]*\]/g, '').trim()
    for (const s of stamps) {
      const frac = s[3] ? Number('0.' + s[3]) : 0
      out.push({ t: Number(s[1]) * 60 + Number(s[2]) + frac, s: text })
    }
  }
  out.sort((a, b) => a.t - b.t)
  return out
}

async function getLyrics(video) {
  const { artist, track } = splitTitle(video.title, video.channel)
  const dur = toSec(video.duration)
  const H = { headers: { 'User-Agent': 'Abdul MD-play2/1.0' }, timeout: 15000 }
  const pick = (list) => {
    if (!Array.isArray(list) || !list.length) return null
    const withSync = list.filter((x) => x.syncedLyrics)
    const pool = withSync.length ? withSync : list.filter((x) => x.plainLyrics)
    if (!pool.length) return null
    if (dur) pool.sort((a, b) => Math.abs((a.duration || 0) - dur) - Math.abs((b.duration || 0) - dur))
    const best = pool[0]
    if (dur && best.duration && Math.abs(best.duration - dur) > 25) return null // farq bohot zyada door = gana doosra
    return best
  }
  const attempts = [
    () => axios.get('https://lrclib.net/api/get', { ...H, params: { track_name: track, artist_name: artist, duration: dur || undefined } }).then((r) => [r.data]),
    () => axios.get('https://lrclib.net/api/search', { ...H, params: { track_name: track, artist_name: artist } }).then((r) => r.data),
    () => axios.get('https://lrclib.net/api/search', { ...H, params: { q: `${artist} ${track}`.trim() } }).then((r) => r.data),
    () => axios.get('https://lrclib.net/api/search', { ...H, params: { q: String(video.title).slice(0, 80) } }).then((r) => r.data)
  ]
  for (const a of attempts) {
    try {
      const hit = pick(await a())
      if (hit) {
        const synced = hit.syncedLyrics ? parseLrc(hit.syncedLyrics) : []
        if (synced.length >= 3) return { mode: 'sync', lines: synced, title: hit.trackName, artist: hit.artistName }
        if (hit.plainLyrics) return { mode: 'plain', lines: String(hit.plainLyrics).split(/\r?\n/).map((s) => ({ s: s.trim() })), title: hit.trackName, artist: hit.artistName }
      }
    } catch {}
  }
  // Reserve: Lyrics normal (baghair timestamp)
  try {
    const r = await axios.get('https://api-faa.my.id/faa/lyrics', { params: { q: `${artist} ${track}`.trim() }, timeout: 15000 })
    const txt = r.data?.result?.lyrics
    if (r.data?.status && txt) return { mode: 'plain', lines: String(txt).split(/\r?\n/).map((s) => ({ s: s.trim() })) }
  } catch {}
  return { mode: 'none', lines: [] }
}


// ---------------------------------------------------------------- tasveer chota (sampul / thumbnail nateeja talash karein)
async function imgUri(buf, size = 360, quality = 62) {
  if (!buf || !buf.length) return ''
  try {
    const out = await require('sharp')(buf).resize(size, size, { fit: 'cover' }).jpeg({ quality }).toBuffer()
    return `data:image/jpeg;base64,${out.toString('base64')}`
  } catch {
    return buf.length < 40000 ? `data:image/jpeg;base64,${buf.toString('base64')}` : ''
  }
}
async function imgFromUrl(url, size = 360, quality = 62) {
  if (!url) return ''
  try {
    const r = await axios.get(url, { responseType: 'arraybuffer', timeout: 15000, headers: { 'User-Agent': UA } })
    return await imgUri(Buffer.from(r.data), size, quality)
  } catch { return '' }
}

// ---------------------------------------------------------------- YouTube: list nateeja talash karein
async function ytSearch(query, n = 6) {
  const out = []
  try {
    const r = await require('yt-search')(query)
    for (const v of (r.videos || []).slice(0, n)) out.push({ id: v.videoId, url: v.url, title: v.title, channel: v.author?.name || '', duration: v.timestamp || '', thumb: v.thumbnail || v.image || '' })
  } catch {}
  if (!out.length) {
    const list = await yt.search(query, n)
    for (const it of list) out.push({ id: it.id, url: it.url || yt.watchUrl(it.id), title: it.title, channel: it.channel, duration: it.duration, thumb: yt.thumbOf(it.id) })
  }
  return out
}

// ---------------------------------------------------------------- video: kecilkan taake load karein mein Card
// Nateeja: { data: Buffer(mp4 h264+aac), sec, mime, w, h, kbps }. Video bhara hua bheja gaya Separate ke taur par paigham video normal.
async function videoPreview(buf, { maxKB = 900, maxSec = 45 } = {}) {
  if (!ffm) throw new Error('ffmpeg nahi Available')
  let total = 0
  try { total = (await ffm.duration(buf)) || 0 } catch {}
  const sec = Math.max(5, Math.min(maxSec, total || maxSec))
  let budget = Math.floor((maxKB * 1024 * 8) / 1000 / sec * 0.86) // kbps total (video+audio)
  for (let attempt = 0; attempt < 3; attempt++) {
    const aK = budget < 90 ? 16 : 24
    const vK = Math.max(40, budget - aK)
    const h = vK < 110 ? 240 : vK < 260 ? 288 : 360
    const out = await ffm.run(buf, 'mp4', (i, o) => [
      '-i', i, '-t', String(sec), '-map_metadata', '-1',
      '-vf', `scale=-2:${h},fps=20`, '-c:v', 'libx264', '-profile:v', 'baseline', '-level', '3.0', '-pix_fmt', 'yuv420p',
      '-preset', 'veryfast', '-b:v', `${vK}k`, '-maxrate', `${Math.round(vK * 1.25)}k`, '-bufsize', `${vK * 2}k`,
      '-c:a', 'aac', '-ac', '1', '-ar', '22050', '-b:a', `${aK}k`, '-movflags', '+faststart', o
    ], 300000)
    if (out.length <= maxKB * 1024 || attempt === 2) return { data: out, sec, mime: 'video/mp4', h, kbps: vK + aK, fits: out.length <= maxKB * 1024 }
    budget = Math.floor(budget * (maxKB * 1024) / out.length * 0.9) // bohot bada hai -> lower karein bitrate phir repeat karein
  }
}

// video YouTube bhara hua (Max ~360p) ke zariye engine yt-dlp default bot
async function ytVideoBuffer(url) {
  const d = require('./ytdlp')
  const r = await d.download(url, { audio: false, height: 360 })
  try {
    const f = (r.files || []).find((x) => x.kind !== 'audio') || (r.files || [])[0]
    if (!f) throw new Error('File video nahi mila')
    return { buf: require('fs').readFileSync(f.file), title: r.title || '' }
  } finally { try { r.cleanup() } catch {} }
}

// ---------------------------------------------------------------- TikTok (tikwm.com)
const twAbs = (u) => (u && u.startsWith('/') ? `https://www.tikwm.com${u}` : u)
async function ttSearch(query, n = 6) {
  const { data } = await axios.post('https://www.tikwm.com/api/feed/search', new URLSearchParams({ keywords: query, count: String(n), cursor: '0', hd: '1' }), { headers: { 'User-Agent': UA }, timeout: 25000 })
  const vids = data?.data?.videos || []
  if (!vids.length) throw new Error(data?.msg && data.code !== 0 ? `TikTok: ${data.msg}` : 'Maujood nahi hai Result TikTok.')
  return vids.slice(0, n).map((v) => ({
    id: v.video_id, url: `https://www.tiktok.com/@${v.author?.unique_id || 'user'}/video/${v.video_id}`, title: v.title || '(baghair Title)',
    author: v.author?.nickname || v.author?.unique_id || '', duration: v.duration ? mmss(v.duration) : '', sec: v.duration || 0,
    thumb: twAbs(v.cover || v.origin_cover), play: twAbs(v.hdplay || v.play), music: twAbs(v.music_info?.play || v.music)
  }))
}
async function ttInfo(url) {
  const { data } = await axios.post('https://www.tikwm.com/api/', new URLSearchParams({ url, hd: '1' }), { headers: { 'User-Agent': UA }, timeout: 25000 })
  if (!data || data.code !== 0 || !data.data) throw new Error(`Nakaam fetch kar raha hai data TikTok${data?.msg ? ': ' + data.msg : '.'}`)
  const d = data.data
  return { id: d.id, url, title: d.title || '', author: d.author?.nickname || d.author?.unique_id || '', sec: d.duration || 0, duration: d.duration ? mmss(d.duration) : '', thumb: twAbs(d.cover || d.origin_cover), play: twAbs(d.hdplay || d.play), music: twAbs(d.music), images: Array.isArray(d.images) ? d.images.map(twAbs) : [] }
}
async function ttVideoBuffer(info) {
  if (!info.play) throw new Error('video TikTok nahi ke paas hai link download karein (shayad slide Photo)')
  const r = await axios.get(info.play, { responseType: 'arraybuffer', timeout: 90000, maxContentLength: 120 * 1024 * 1024, headers: { 'User-Agent': UA, Referer: 'https://www.tiktok.com/' } })
  const b = Buffer.from(r.data)
  if (b.length < 20000) throw new Error('video TikTok bohot chota hai / damaged')
  return b
}

module.exports = {
  esc, toSec, mmss, jsonForScript, splitTitle, findVideo, looksAudio, getAudio, sniffMime, makeClip, getCover, parseLrc, getLyrics,
  imgUri, imgFromUrl, ytSearch, videoPreview, ytVideoBuffer, ttSearch, ttInfo, ttVideoBuffer, snapKbps
}
