// cr: Abdul MD
// lib/voiceai.js — Voice-Note AI (Auto-Transcribe Urdu/English/Hindi/Arabic + AI Voice-Note Reply)
'use strict'

const axios = require('axios')
const { downloadContentFromMessage, normalizeMessageContent } = require('@whiskeysockets/baileys')
const jstore = require('./jstore.js')
const config = require('../config.js')

const st = jstore.open('voiceai', {
  globalDm: false,
  replyAsVoice: true,
  sendTranscript: true,
  lang: 'auto',
  chats: {}
})

function ensureSchema() {
  if (typeof st.data.globalDm !== 'boolean') st.data.globalDm = false
  if (typeof st.data.replyAsVoice !== 'boolean') st.data.replyAsVoice = true
  if (typeof st.data.sendTranscript !== 'boolean') st.data.sendTranscript = true
  if (typeof st.data.lang !== 'string' || !st.data.lang) st.data.lang = 'auto'
  if (!st.data.chats || typeof st.data.chats !== 'object') st.data.chats = {}
}
ensureSchema()

const inFlight = new Set()
const lastAt = new Map()
const MAX_AUDIO_BYTES = 10 * 1024 * 1024

function deepUnwrapMsg(raw) {
  let cur = raw
  for (let i = 0; i < 6 && cur && typeof cur === 'object'; i++) {
    if (cur.ephemeralMessage?.message) cur = cur.ephemeralMessage.message
    else if (cur.viewOnceMessage?.message) cur = cur.viewOnceMessage.message
    else if (cur.viewOnceMessageV2?.message) cur = cur.viewOnceMessageV2.message
    else if (cur.viewOnceMessageV2Extension?.message) cur = cur.viewOnceMessageV2Extension.message
    else if (cur.documentWithCaptionMessage?.message) cur = cur.documentWithCaptionMessage.message
    else break
  }
  return normalizeMessageContent(cur) || cur || {}
}

function extractAudioNode(node) {
  const n = deepUnwrapMsg(node)
  if (n.audioMessage) return { node: n.audioMessage, kind: 'audio', mimetype: n.audioMessage.mimetype || 'audio/ogg' }
  if (n.documentMessage && /^audio\//i.test(String(n.documentMessage.mimetype || ''))) {
    return { node: n.documentMessage, kind: 'document', mimetype: n.documentMessage.mimetype }
  }
  return null
}

function unwrapAudio(msg) {
  const content = deepUnwrapMsg(msg?.message)
  const direct = extractAudioNode(content)
  if (direct) return direct.node
  // Check contextInfo on any message type (extendedTextMessage, imageMessage, etc.)
  const typeKey = Object.keys(content).find((k) => content[k]?.contextInfo?.quotedMessage)
  const quoted = typeKey ? content[typeKey].contextInfo.quotedMessage : null
  if (quoted) {
    const qAudio = extractAudioNode(quoted)
    if (qAudio) return qAudio.node
  }
  return null
}

function unwrapAudioMeta(msg) {
  const content = deepUnwrapMsg(msg?.message)
  const direct = extractAudioNode(content)
  if (direct) return direct
  const typeKey = Object.keys(content).find((k) => content[k]?.contextInfo?.quotedMessage)
  const quoted = typeKey ? content[typeKey].contextInfo.quotedMessage : null
  return quoted ? extractAudioNode(quoted) : null
}

function getDirectAudio(msg) {
  const content = normalizeMessageContent(msg?.message) || msg?.message || {}
  return content.audioMessage || null
}

async function downloadAudioBuffer(audioMsg, kind = 'audio') {
  const stream = await downloadContentFromMessage(audioMsg, kind === 'document' ? 'document' : 'audio')
  const chunks = []
  let size = 0
  for await (const chunk of stream) {
    size += chunk.length
    if (size > MAX_AUDIO_BYTES) throw new Error('Voice note 10 MB se bara hai.')
    chunks.push(chunk)
  }
  const buf = Buffer.concat(chunks)
  if (!buf.length) throw new Error('Audio download khali aaya.')
  return buf
}

function detectTtsLang(text) {
  const s = String(text || '')
  if (/[\u0600-\u06FF]/.test(s)) {
    return /[ٹڈڑںےہگچپژ]/.test(s) ? 'ur' : 'ar'
  }
  if (/[\u0900-\u097F]/.test(s)) return 'hi'
  if (/\b(kya|hai|hain|nahi|nhi|bhai|yaar|acha|theek|kaise|karo|mein|aap|shukriya|salam|bohot|zaroor)\b/i.test(s)) return 'ur'
  return 'en'
}

// 3-Tier Transcription: 1) ABDUL X TECH API POST /api/transcribe -> 2) Direct Groq Whisper -> 3) Direct Gemini Audio
async function transcribeBuffer(buf, mime = 'audio/ogg', lang = 'auto') {
  const cleanMime = String(mime || 'audio/ogg').split(';')[0].trim().toLowerCase() || 'audio/ogg'
  const errors = []

  const apiBase = String(process.env.ABDUL_API_URL || '').trim().replace(/\/+$/, '')
  const apiKey = String(process.env.ABDUL_API_KEY || '').trim()
  if (apiBase && apiKey) {
    try {
      const r = await axios.post(
        `${apiBase}/api/transcribe`,
        { audioBase64: buf.toString('base64'), mime: cleanMime, lang: lang || 'auto' },
        { headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json' }, timeout: 45000 }
      )
      const res = r.data?.result || r.data
      if (r.data?.status !== false && res?.text) {
        return {
          text: String(res.text).trim(),
          language: String(res.language || 'auto'),
          provider: `abdulapi:${res.provider || 'whisper'}`
        }
      }
      errors.push('abdulapi: empty text')
    } catch (e) {
      errors.push('abdulapi: ' + (e.response?.data?.error || e.message))
    }
  }

  const groqKey = String(process.env.GROQ_API_KEY || '').split(/[\r\n,]+/)[0]?.trim()
  if (groqKey) {
    try {
      const fd = new FormData()
      fd.append('file', new Blob([buf], { type: cleanMime }), 'voice.ogg')
      fd.append('model', process.env.GROQ_WHISPER_MODEL || 'whisper-large-v3-turbo')
      fd.append('response_format', 'verbose_json')
      if (lang && lang !== 'auto') fd.append('language', String(lang).split('-')[0])
      const r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + groqKey },
        body: fd,
        signal: AbortSignal.timeout(40000)
      })
      const d = await r.json().catch(() => ({}))
      if (r.ok && d.text) {
        return { text: String(d.text).trim(), language: String(d.language || 'auto'), provider: 'groq' }
      }
      errors.push('groq: ' + (d?.error?.message || `HTTP ${r.status}`))
    } catch (e) {
      errors.push('groq: ' + e.message)
    }
  }

  const gemKey = String(process.env.GEMINI_API_KEY || '').split(/[\r\n,]+/)[0]?.trim()
  if (gemKey) {
    try {
      const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash'
      const r = await axios.post(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(gemKey)}`,
        {
          contents: [{
            parts: [
              { text: 'Transcribe this voice note verbatim in its spoken language (Urdu, English, Hindi, or Arabic). Return ONLY the transcribed text.' },
              { inline_data: { mime_type: cleanMime, data: buf.toString('base64') } }
            ]
          }]
        },
        { timeout: 45000 }
      )
      const txt = (r.data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim()
      if (txt) return { text: txt, language: 'auto', provider: 'gemini' }
      errors.push('gemini: empty')
    } catch (e) {
      errors.push('gemini: ' + (e.response?.data?.error?.message || e.message))
    }
  }

  throw new Error('Transcription fail ho gayi: ' + (errors.join(' | ') || 'GROQ_API_KEY ya ABDUL_API_URL set karein'))
}

async function generateVoiceAiAnswer(transcript, language, pushName = '') {
  const botName = global.botname || config.botName || 'Abdul MD'
  const system = `You are ${botName}, a warm, concise WhatsApp voice assistant. Reply naturally in the same language as the user's voice note (${language || 'same language as user'}; Urdu, Roman Urdu, English, Hindi, or Arabic). Keep replies clear, helpful, and under 45 words so they sound natural when spoken aloud. No markdown symbols like ** or ##.`
  const prompt = pushName ? `${pushName} said: ${transcript}` : transcript

  const apiBase = String(process.env.ABDUL_API_URL || '').trim().replace(/\/+$/, '')
  const apiKey = String(process.env.ABDUL_API_KEY || '').trim()
  if (apiBase && apiKey) {
    try {
      const r = await axios.get(`${apiBase}/api/aichat`, {
        params: { text: prompt, system },
        headers: { 'x-api-key': apiKey },
        timeout: 30000
      })
      const ans = r.data?.result || r.data?.answer
      if (typeof ans === 'string' && ans.trim()) return ans.trim().replace(/[*_`#]/g, '')
    } catch {}
  }

  const groqKey = String(process.env.GROQ_API_KEY || '').split(/[\r\n,]+/)[0]?.trim()
  if (groqKey) {
    try {
      const r = await axios.post(
        'https://api.groq.com/openai/v1/chat/completions',
        { model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile', messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] },
        { headers: { Authorization: 'Bearer ' + groqKey }, timeout: 25000 }
      )
      const ans = r.data?.choices?.[0]?.message?.content
      if (ans && ans.trim()) return ans.trim().replace(/[*_`#]/g, '')
    } catch {}
  }

  const gemKey = String(process.env.GEMINI_API_KEY || '').split(/[\r\n,]+/)[0]?.trim()
  if (gemKey) {
    try {
      const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash'
      const r = await axios.post(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(gemKey)}`,
        { systemInstruction: { parts: [{ text: system }] }, contents: [{ parts: [{ text: prompt }] }] },
        { timeout: 25000 }
      )
      const ans = (r.data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim()
      if (ans) return ans.replace(/[*_`#]/g, '')
    } catch {}
  }

  throw new Error('AI reply generate nahi ho saki (API key configure karein).')
}

async function synthesizeVoiceBuffer(text, langHint = '') {
  const cleanTxt = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 600)
  if (!cleanTxt) throw new Error('Empty TTS text')
  const lang = (langHint && /^[a-z]{2}$/i.test(langHint)) ? langHint.toLowerCase() : detectTtsLang(cleanTxt)

  const apiBase = String(process.env.ABDUL_API_URL || '').trim().replace(/\/+$/, '')
  const apiKey = String(process.env.ABDUL_API_KEY || '').trim()
  if (apiBase && apiKey) {
    try {
      const r = await axios.get(`${apiBase}/api/tts`, {
        params: { text: cleanTxt, lang },
        headers: { 'x-api-key': apiKey },
        responseType: 'arraybuffer',
        timeout: 25000
      })
      const ct = String(r.headers['content-type'] || '')
      if (ct.includes('audio') && r.data?.byteLength > 200) {
        return { buffer: Buffer.from(r.data), mimetype: 'audio/mpeg' }
      }
    } catch {}
  }

  const parts = []
  let line = ''
  for (const w of cleanTxt.split(/\s+/)) {
    if (line && (line + ' ' + w).length > 175) { parts.push(line); line = w }
    else line = line ? line + ' ' + w : w
  }
  if (line) parts.push(line)
  const bufs = []
  for (const p of parts) {
    const r = await axios.get('https://translate.google.com/translate_tts', {
      params: { ie: 'UTF-8', q: p, tl: lang, client: 'tw-ob' },
      responseType: 'arraybuffer',
      headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://translate.google.com/' },
      timeout: 15000
    })
    bufs.push(Buffer.from(r.data))
  }
  return { buffer: Buffer.concat(bufs), mimetype: 'audio/mpeg' }
}

function isEnabledForChat(from, isGroup) {
  ensureSchema()
  const c = st.data.chats[from]
  if (c && typeof c.enabled === 'boolean') return c.enabled
  return !isGroup && !!st.data.globalDm
}

function shouldReplyAsVoice(from) {
  ensureSchema()
  const c = st.data.chats[from]
  if (c && typeof c.replyAsVoice === 'boolean') return c.replyAsVoice
  return st.data.replyAsVoice !== false
}

function parseDualJson(raw, fallbackText = '') {
  const clean = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
  const tryParse = (s) => {
    try {
      const j = JSON.parse(s)
      const ru = String(j.roman_urdu || j.romanUrdu || j.urdu || '').trim()
      const en = String(j.english || j.en || '').trim()
      if (ru || en) {
        return {
          roman_urdu: ru || fallbackText,
          english: en || fallbackText,
          text: String(j.text || '').trim(),
          language: String(j.language || '').trim()
        }
      }
    } catch {}
    return null
  }
  const direct = tryParse(clean)
  if (direct) return direct
  const m = clean.match(/\{[\s\S]*\}/)
  if (m) {
    const inner = tryParse(m[0])
    if (inner) return inner
  }
  return { roman_urdu: fallbackText, english: fallbackText, text: fallbackText, language: '' }
}

async function formatRomanUrduAndEnglish(rawText) {
  const txt = String(rawText || '').trim()
  if (!txt) return { roman_urdu: '', english: '' }

  const sys = 'Convert the given voice transcript into TWO clean versions: 1) "roman_urdu": natural Roman Urdu written in Latin letters (e.g. "Assalam-o-Alaikum, kya haal hai?"), 2) "english": clear, accurate English translation/transcription. Return strictly valid JSON with keys "roman_urdu" and "english" only. No markdown fences.'

  const apiBase = String(process.env.ABDUL_API_URL || '').trim().replace(/\/+$/, '')
  const apiKey = String(process.env.ABDUL_API_KEY || '').trim()
  if (apiBase && apiKey) {
    try {
      const r = await axios.get(`${apiBase}/api/aichat`, {
        params: { text: txt, system: sys },
        headers: { 'x-api-key': apiKey },
        timeout: 20000
      })
      const ans = r.data?.result?.reply || r.data?.result?.answer || r.data?.result || r.data?.answer
      if (typeof ans === 'string' && ans.trim()) {
        const p = parseDualJson(ans, txt)
        if (p.roman_urdu && p.english) return { roman_urdu: p.roman_urdu, english: p.english }
      }
    } catch {}
  }

  const groqKey = String(process.env.GROQ_API_KEY || '').split(/[\r\n,]+/)[0]?.trim()
  if (groqKey) {
    try {
      const r = await axios.post(
        'https://api.groq.com/openai/v1/chat/completions',
        {
          model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
          temperature: 0,
          response_format: { type: 'json_object' },
          messages: [{ role: 'system', content: sys }, { role: 'user', content: txt }]
        },
        { headers: { Authorization: 'Bearer ' + groqKey }, timeout: 20000 }
      )
      const ans = r.data?.choices?.[0]?.message?.content
      if (ans) {
        const p = parseDualJson(ans, txt)
        return { roman_urdu: p.roman_urdu, english: p.english }
      }
    } catch {}
  }

  const gemKey = String(process.env.GEMINI_API_KEY || '').split(/[\r\n,]+/)[0]?.trim()
  if (gemKey) {
    try {
      const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash'
      const r = await axios.post(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(gemKey)}`,
        {
          systemInstruction: { parts: [{ text: sys }] },
          contents: [{ parts: [{ text: txt }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0 }
        },
        { timeout: 20000 }
      )
      const ans = (r.data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim()
      if (ans) {
        const p = parseDualJson(ans, txt)
        return { roman_urdu: p.roman_urdu, english: p.english }
      }
    } catch {}
  }

  return { roman_urdu: txt, english: txt }
}

// Fast dual transcription (Roman Urdu + English):
// 1) Single-call FULLMDAPI POST /api/transcribe { dual: true }
// 2) Direct Groq Whisper + fast Groq JSON formatter
// 3) Direct Gemini Audio single-call JSON { text, language, roman_urdu, english }
async function transcribeBufferDual(buf, mime = 'audio/ogg') {
  const cleanMime = String(mime || 'audio/ogg').split(';')[0].trim().toLowerCase() || 'audio/ogg'
  const errors = []

  const apiBase = String(process.env.ABDUL_API_URL || '').trim().replace(/\/+$/, '')
  const apiKey = String(process.env.ABDUL_API_KEY || '').trim()
  if (apiBase && apiKey) {
    try {
      const r = await axios.post(
        `${apiBase}/api/transcribe`,
        { audioBase64: buf.toString('base64'), mime: cleanMime, lang: 'auto', dual: true },
        { headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json' }, timeout: 30000 }
      )
      const res = r.data?.result || r.data
      if (r.data?.status !== false && res?.text) {
        const text = String(res.text).trim()
        let romanUrdu = String(res.roman_urdu || '').trim()
        let english = String(res.english || '').trim()
        if (!romanUrdu || !english) {
          const dual = await formatRomanUrduAndEnglish(text)
          romanUrdu = romanUrdu || dual.roman_urdu
          english = english || dual.english
        }
        return {
          text,
          roman_urdu: romanUrdu || text,
          english: english || text,
          language: String(res.language || 'auto'),
          provider: `abdulapi:${res.provider || 'whisper'}`
        }
      }
      errors.push('abdulapi: empty text')
    } catch (e) {
      errors.push('abdulapi: ' + (e.response?.data?.error || e.message))
    }
  }

  const groqKey = String(process.env.GROQ_API_KEY || '').split(/[\r\n,]+/)[0]?.trim()
  if (groqKey) {
    try {
      const fd = new FormData()
      fd.append('file', new Blob([buf], { type: cleanMime }), 'voice.ogg')
      fd.append('model', process.env.GROQ_WHISPER_MODEL || 'whisper-large-v3-turbo')
      fd.append('response_format', 'verbose_json')
      const r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + groqKey },
        body: fd,
        signal: AbortSignal.timeout(30000)
      })
      const d = await r.json().catch(() => ({}))
      if (r.ok && d.text) {
        const text = String(d.text).trim()
        const dual = await formatRomanUrduAndEnglish(text)
        return {
          text,
          roman_urdu: dual.roman_urdu || text,
          english: dual.english || text,
          language: String(d.language || 'auto'),
          provider: 'groq'
        }
      }
      errors.push('groq: ' + (d?.error?.message || `HTTP ${r.status}`))
    } catch (e) {
      errors.push('groq: ' + e.message)
    }
  }

  const gemKey = String(process.env.GEMINI_API_KEY || '').split(/[\r\n,]+/)[0]?.trim()
  if (gemKey) {
    try {
      const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash'
      const r = await axios.post(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(gemKey)}`,
        {
          contents: [{
            parts: [
              { text: 'Listen to this voice note and transcribe it. Return strictly valid JSON with keys "text" (verbatim), "language" (spoken language), "roman_urdu" (natural Roman Urdu in Latin script), and "english" (clear English translation/transcription). No markdown fences.' },
              { inline_data: { mime_type: cleanMime, data: buf.toString('base64') } }
            ]
          }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0 }
        },
        { timeout: 30000 }
      )
      const raw = (r.data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim()
      if (raw) {
        const p = parseDualJson(raw, raw)
        return {
          text: p.text || raw,
          roman_urdu: p.roman_urdu || raw,
          english: p.english || raw,
          language: p.language || 'auto',
          provider: 'gemini'
        }
      }
      errors.push('gemini: empty')
    } catch (e) {
      errors.push('gemini: ' + (e.response?.data?.error?.message || e.message))
    }
  }

  throw new Error('⚠️ Transcription ke liye ABDUL_API_URL + ABDUL_API_KEY, GROQ_API_KEY, ya GEMINI_API_KEY set nahi hai.' + (errors.length ? ` (${errors.join(' | ')})` : ''))
}

function formatDualReply(res) {
  const ru = String(res?.roman_urdu || res?.text || '').trim()
  const en = String(res?.english || res?.text || '').trim()
  return [
    '🎙️ *VOICE TRANSCRIPT*',
    '',
    '🇵🇰 *Roman Urdu:*',
    ru || '-',
    '',
    '🇬🇧 *English:*',
    en || '-'
  ].join('\n')
}

async function transcribeMessage(msg, lang = 'auto') {
  const meta = unwrapAudioMeta(msg)
  if (!meta) throw new Error('Kisi voice note ya audio par reply karein.')
  const buf = await downloadAudioBuffer(meta.node, meta.kind)
  return transcribeBuffer(buf, meta.mimetype || 'audio/ogg', lang)
}

async function transcribeDualMessage(msg) {
  const meta = unwrapAudioMeta(msg)
  if (!meta) throw new Error('Kisi voice note ya audio par reply karein.')
  const buf = await downloadAudioBuffer(meta.node, meta.kind)
  return transcribeBufferDual(buf, meta.mimetype || 'audio/ogg')
}

async function handleVoiceMessage(sock, msg, { from, sender, isGroup, pushName } = {}) {
  try {
    if (!from || msg.key?.fromMe) return false
    const audioMsg = getDirectAudio(msg)
    if (!audioMsg) return false
    if (!isEnabledForChat(from, isGroup)) return false
    if (Number(audioMsg.seconds || 0) > 180) return false

    const now = Date.now()
    if (inFlight.has(from) || (now - (lastAt.get(from) || 0) < 4000)) return false
    inFlight.add(from)
    lastAt.set(from, now)

    try {
      const rawSend = (typeof sock.__rawSend === 'function') ? sock.__rawSend : sock.sendMessage.bind(sock)
      const buf = await downloadAudioBuffer(audioMsg)
      const tr = await transcribeBuffer(buf, audioMsg.mimetype || 'audio/ogg', st.data.lang || 'auto')
      if (!tr.text) return false

      try {
        require('./humanchat.js').observeMessage({
          from, sender, pushName: pushName || '', body: tr.text, isGroup, fromMe: false, id: msg.key?.id, timestamp: Date.now()
        })
      } catch {}
      try {
        require('./miniinbox.js').recordMessage(sock, msg, { from, sender, pushName, isGroup, fromMe: false, body: `🎙️ [Voice] ${tr.text}` })
      } catch {}

      const answer = await generateVoiceAiAnswer(tr.text, tr.language, pushName)
      const asVoice = shouldReplyAsVoice(from)

      if (st.data.sendTranscript) {
        await rawSend(from, { text: `🎙️ *Heard (${tr.language}):* _${tr.text}_` }, { quoted: msg }).catch(() => {})
      }

      if (asVoice) {
        try { await sock.sendPresenceUpdate('recording', from) } catch {}
        const tts = await synthesizeVoiceBuffer(answer)
        await rawSend(from, { audio: tts.buffer, mimetype: tts.mimetype, ptt: true }, { quoted: msg })
        try { await sock.sendPresenceUpdate('paused', from) } catch {}
      } else {
        await rawSend(from, { text: answer }, { quoted: msg })
      }
      return true
    } finally {
      inFlight.delete(from)
    }
  } catch (e) {
    console.log('[VOICE-AI]', e.message)
    return false
  }
}

function setChat(from, patch = {}) {
  ensureSchema()
  const cur = st.data.chats[from] || {}
  if (typeof patch.enabled === 'boolean') cur.enabled = patch.enabled
  if (typeof patch.replyAsVoice === 'boolean') cur.replyAsVoice = patch.replyAsVoice
  st.data.chats[from] = cur
  st.save()
  return cur
}

function updateConfig(patch = {}) {
  ensureSchema()
  if (typeof patch.globalDm === 'boolean') st.data.globalDm = patch.globalDm
  if (typeof patch.replyAsVoice === 'boolean') st.data.replyAsVoice = patch.replyAsVoice
  if (typeof patch.sendTranscript === 'boolean') st.data.sendTranscript = patch.sendTranscript
  if (typeof patch.lang === 'string' && patch.lang.trim()) st.data.lang = patch.lang.trim().slice(0, 12)
  st.save()
  return getStatus()
}

function getStatus(from = '') {
  ensureSchema()
  const chatCfg = from ? (st.data.chats[from] || null) : null
  const enabledChats = Object.entries(st.data.chats).filter(([, v]) => v && v.enabled).length
  return {
    globalDm: st.data.globalDm,
    replyAsVoice: st.data.replyAsVoice,
    sendTranscript: st.data.sendTranscript,
    lang: st.data.lang,
    enabledChats,
    chatEnabled: from ? isEnabledForChat(from, from.endsWith('@g.us')) : null,
    chatReplyAsVoice: from ? shouldReplyAsVoice(from) : null,
    chatCfg
  }
}

module.exports = {
  handleVoiceMessage,
  unwrapAudio,
  unwrapAudioMeta,
  transcribeMessage,
  transcribeDualMessage,
  transcribeBuffer,
  transcribeBufferDual,
  formatRomanUrduAndEnglish,
  parseDualJson,
  formatDualReply,
  synthesizeVoiceBuffer,
  setChat,
  updateConfig,
  getStatus,
  isEnabledForChat,
  shouldReplyAsVoice
}
