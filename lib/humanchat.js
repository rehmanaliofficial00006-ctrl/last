// cr: Abdul MD
// lib/humanchat.js — Human-Like AI Chat for Friends (DM) & Groups
// Reads the last 5 previous messages in every chat to match tone, behavior, mood, slang, length & language,
// simulates realistic WhatsApp typing presence, and replies as natural plain text via sock.__rawSend.
'use strict'

const axios = require('axios')
const jstore = require('./jstore.js')
const config = require('../config.js')

const st = jstore.open('humanchat', {
  dmAll: false,
  groupAll: false,
  groupMode: 'mention', // 'mention' | 'smart' | 'all'
  typing: true,
  cooldownSec: 4,
  groupCooldownSec: 12,
  persona: '',
  triggers: ['abdul', 'rehman'],
  chats: {},    // jid -> true (enabled) | false (explicitly disabled)
  ignored: {}   // jid or digits -> true
})

function ensureSchema() {
  if (typeof st.data.dmAll !== 'boolean') st.data.dmAll = false
  if (typeof st.data.groupAll !== 'boolean') st.data.groupAll = false
  if (!['mention', 'smart', 'all'].includes(st.data.groupMode)) st.data.groupMode = 'mention'
  if (typeof st.data.typing !== 'boolean') st.data.typing = true
  if (!Number.isFinite(Number(st.data.cooldownSec))) st.data.cooldownSec = 4
  if (!Number.isFinite(Number(st.data.groupCooldownSec))) st.data.groupCooldownSec = 12
  if (typeof st.data.persona !== 'string') st.data.persona = ''
  if (!Array.isArray(st.data.triggers) || !st.data.triggers.length) st.data.triggers = ['abdul', 'rehman']
  if (!st.data.chats || typeof st.data.chats !== 'object') st.data.chats = {}
  if (!st.data.ignored || typeof st.data.ignored !== 'object') st.data.ignored = {}
}
ensureSchema()

// Bounded in-memory message history (stores up to 10 recent messages per chat; reads latest 5 previous messages)
const historyMap = new Map() // jid -> [{ id, fromMe, sender, name, text, ts }]
const MAX_CHATS = 400
const MAX_STORED_PER_CHAT = 10
const CONTEXT_COUNT = 5

const lastReplyAt = new Map() // jid -> ms
const inFlight = new Set()    // jid currently generating a reply

const ROMAN_URDU_RE = /\b(kya|kia|hai|hain|han|haan|nahi|nhi|nai|bhai|bhaiya|yaar|yar|acha|achha|accha|theek|thik|kaisa|kesa|kaisy|kaise|kar|kro|karo|krna|karna|mein|main|mai|tum|aap|ap|hum|ham|woh|wo|yeh|ye|abhi|abi|chal|chalo|bhaijaan|salam|aoa|walaikum|shukriya|mast|scene|kahan|kidhar|kyun|q|kyu|kal|aaj|raat|subah|bata|batao|sun|suno|dekho|dekh|samajh|pata|pta|bohot|bahut|zyada|thora|bilkul|zaroor|inshallah|mashallah|allah|hafiz|janab|dost|behen|chhor|chod|bhej|bhejo|kr|raha|rahi|rahe|hogaya|hoga|tha|thi|the)\b/i
const PUNJABI_RE = /\b(paaji|paji|oey|oye|ki haal|vadiya|wadia|changa|tusi|tussi|menu|mainu|tenu|tainu|kiddan|kiven|chakk|jatt|veer|veere|pind)\b/i
const HINGLISH_RE = /\b(kya|hai|nahi|bhai|yaar|arey|arre|abe|abey|thik|accha|bhaiya|didi|mast|ekdum|bilkul|bahut|zyada|chal|bol|bolo|batao)\b/i
const FORMAL_RE = /\b(aap|sir|madam|ma'am|ji|please|kindly|excuse me|thank you|thanks|shukriya|assalam|assalamu|respect|janab|meherbani)\b/i
const CASUAL_RE = /\b(bro|bruh|bhai|yaar|yar|dude|homie|bestie|lol|lmao|haha|hehe|hahaha|omg|wtf|btw|idk|tbh|fr|ngl|scene|chill|mast|op|gg|oye|abe|abey|jani|jigar)\b/i
const PLAYFUL_RE = /\b(haha|hehe|hahaha|lol|lmao|rofl|joke|mazak|mazaq|funny|pagal|bewaqoof|chawal|bakwas|roast)\b|[😂🤣😜😝😆😅😏🔥💀]/u
const FRUSTRATED_RE = /\b(gussa|angry|irritat|annoy|bakwas|shut up|chup|pagal|stupid|hate|tension|dimag|kharab|bekar|worst|ugh|wtf|ffs|band kar|chhor de)\b|[😡🤬😤😠💢]/u
const SAD_RE = /\b(sad|udas|udaas|dukhi|rona|cry|depress|lonely|akela|hurt|toot|broken|thak|tired|bura lag|pareshan|tension|miss you|sorry|maaf)\b|[😢😭😔😞💔🥺]/u
const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu

function cleanText(s, maxLen = 280) {
  return String(s || '').replace(/\s+/g, ' ').trim().slice(0, maxLen)
}

function observeMessage({ from, sender, pushName, body, isGroup, fromMe, id, timestamp } = {}) {
  if (!from || !body) return
  if (from === 'status@broadcast' || from.endsWith('@newsletter')) return
  const text = cleanText(body, 300)
  if (!text) return
  // Do not store explicit bot commands (e.g. .menu, .humanchat) in conversational context
  const pfx = String(config.prefix || '.')
  if (pfx && text.startsWith(pfx) && text.length > pfx.length && !/^\.{2,}/.test(text)) return

  let arr = historyMap.get(from)
  if (!arr) {
    if (historyMap.size >= MAX_CHATS) {
      historyMap.delete(historyMap.keys().next().value)
    }
    arr = []
    historyMap.set(from, arr)
  }
  if (id && arr.length && arr[arr.length - 1].id === id) return

  const digits = config.toDigits(sender || from)
  const name = fromMe
    ? 'Me'
    : (cleanText(pushName, 28) || (digits ? digits.slice(-4) : 'Friend'))

  arr.push({
    id: id || `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    fromMe: !!fromMe,
    sender: sender || from,
    name,
    text,
    ts: timestamp || Date.now()
  })
  if (arr.length > MAX_STORED_PER_CHAT) {
    arr.splice(0, arr.length - MAX_STORED_PER_CHAT)
  }
}

// Returns strictly the latest 5 PREVIOUS messages before currentMsgId
function getPreviousMessages(from, currentMsgId = '', count = CONTEXT_COUNT) {
  const arr = historyMap.get(from) || []
  const filtered = currentMsgId ? arr.filter((m) => m.id !== currentMsgId) : arr.slice()
  return filtered.slice(-count)
}

function clearHistory(from) {
  historyMap.delete(from)
}

function detectLanguage(samples) {
  const joined = samples.join(' ')
  if (/[\u0600-\u06FF]{3,}/.test(joined)) return 'Urdu (Arabic script)'
  if (/[\u0900-\u097F]{3,}/.test(joined)) return 'Hindi (Devanagari script)'
  if (PUNJABI_RE.test(joined)) return 'Roman Urdu with Punjabi flavor'
  const urMatches = (joined.match(new RegExp(ROMAN_URDU_RE.source, 'gi')) || []).length
  if (urMatches >= 2) return 'Roman Urdu'
  if (urMatches === 1 && samples.length <= 2) return 'Roman Urdu'
  if (HINGLISH_RE.test(joined)) return 'Roman Urdu / Hinglish'
  return 'English'
}

function analyzeContext(prevMessages, currentText, isGroup) {
  const incomingTexts = prevMessages.filter((m) => !m.fromMe).map((m) => m.text)
  if (currentText) incomingTexts.push(currentText)
  const allTexts = prevMessages.map((m) => m.text).concat(currentText ? [currentText] : [])
  const sampleForStyle = incomingTexts.length ? incomingTexts : allTexts
  const combined = sampleForStyle.join(' ')

  const language = detectLanguage(sampleForStyle)

  let tone = 'casual_friendly'
  if (FRUSTRATED_RE.test(combined)) tone = 'heated_frustrated'
  else if (SAD_RE.test(combined)) tone = 'emotional_supportive'
  else if (PLAYFUL_RE.test(combined)) tone = 'humorous_playful'
  else if (FORMAL_RE.test(combined) && !CASUAL_RE.test(combined)) tone = 'formal_respectful'
  else if (CASUAL_RE.test(combined)) tone = 'casual_friendly'
  else {
    const avgWords = sampleForStyle.reduce((a, t) => a + t.split(/\s+/).filter(Boolean).length, 0) / Math.max(1, sampleForStyle.length)
    tone = avgWords <= 3 ? 'short_dry' : 'casual_friendly'
  }

  const avgWords = Math.round(
    sampleForStyle.reduce((a, t) => a + t.split(/\s+/).filter(Boolean).length, 0) / Math.max(1, sampleForStyle.length)
  )
  const emojiCount = (combined.match(EMOJI_RE) || []).length
  const usesEmojis = emojiCount >= 1
  const mostlyLowercase = sampleForStyle.length > 0 && sampleForStyle.filter((t) => t === t.toLowerCase()).length >= Math.ceil(sampleForStyle.length * 0.6)

  const lengthGuide = avgWords <= 4
    ? 'very short (3 to 10 words, crisp WhatsApp style)'
    : avgWords <= 12
      ? 'short (1 concise natural sentence)'
      : 'natural (1 to 2 short conversational sentences)'

  const behaviorMap = {
    casual_friendly: 'Warm, chill, friendly buddy vibe — relaxed and natural.',
    humorous_playful: 'Lighthearted, witty, playful banter matching their humor.',
    formal_respectful: 'Polite, respectful, calm, and helpful without sounding stiff.',
    emotional_supportive: 'Empathetic, caring, gentle, and reassuring like a close friend.',
    heated_frustrated: 'Calm, grounded, de-escalating, not robotic or preachy.',
    short_dry: 'Brief, direct, low-effort natural reply matching their short texting style.'
  }

  return {
    language,
    tone,
    behavior: behaviorMap[tone] || behaviorMap.casual_friendly,
    avgWords,
    lengthGuide,
    usesEmojis,
    mostlyLowercase,
    chatType: isGroup ? 'WhatsApp group chat' : '1-on-1 WhatsApp friend chat',
    contextCount: prevMessages.length
  }
}

function buildHumanPrompt({ prevMessages, currentText, senderName, quotedText, isGroup, botName }) {
  const analysis = analyzeContext(prevMessages, currentText, isGroup)
  const customPersona = String(st.data.persona || '').trim()

  const sysLines = [
    customPersona
      ? `Persona: ${customPersona}`
      : `You are ${botName || 'Abdul'}, chatting naturally with friends on WhatsApp like a real human.`,
    `Chat type: ${analysis.chatType}.`,
    `Detected language from the last ${analysis.contextCount} previous messages + current message: ${analysis.language}. Reply strictly in this exact language & script!`,
    `Detected tone & behavior: ${analysis.tone} — ${analysis.behavior}`,
    `Length & style: ${analysis.lengthGuide}. ${analysis.usesEmojis ? 'Using 0–1 natural emoji is okay.' : 'Avoid emojis unless truly needed.'} ${analysis.mostlyLowercase && analysis.language !== 'Urdu (Arabic script)' ? 'Keep casing relaxed/natural.' : ''}`,
    'STRICT HUMAN RULES:',
    '- NEVER mention being an AI, bot, model, or assistant.',
    '- NEVER use markdown headings, bullet lists, numbered lists, or formal robotic openings like "Certainly!" or "How can I help you today?".',
    '- Read the 5 previous messages carefully so your reply continues the exact topic, mood, and relationship naturally.',
    '- Output ONLY the final WhatsApp message text to send.'
  ]

  const convLines = []
  if (prevMessages.length) {
    convLines.push(`Previous ${prevMessages.length} messages in this chat:`)
    for (const m of prevMessages) {
      convLines.push(`${m.fromMe ? 'Me' : m.name}: ${m.text}`)
    }
    convLines.push('')
  }
  if (quotedText) {
    convLines.push(`[Replying to message: "${cleanText(quotedText, 160)}"]`)
  }
  convLines.push(`Latest message from ${senderName || 'Friend'}: ${currentText}`)
  convLines.push('Reply naturally as Me:')

  return {
    system: sysLines.join('\n').slice(0, 1200),
    prompt: convLines.join('\n').slice(0, 2000),
    analysis
  }
}

// Sanitize reply so it always looks like genuine human WhatsApp texting
function sanitizeHumanReply(raw) {
  let s = String(raw || '').trim()
  s = s.replace(/^["'`]+|["'`]+$/g, '').trim()
  s = s.replace(/^(?:Me|Assistant|Reply|Bot)\s*:\s*/i, '').trim()
  s = s.replace(/^```[\s\S]*?```$/g, (m) => m.replace(/```/g, '').trim())
  // Collapse excessive newlines
  s = s.replace(/\n{3,}/g, '\n\n').trim()
  return s.slice(0, 900)
}

// Multi-engine AI caller: 1) Private ABDUL X TECH API (Gemini -> Groq -> OpenRouter), 2) Direct env fallback
async function generateHumanReply({ system, prompt }) {
  // 1) Primary: Private ABDUL X TECH API (/api/aichat) -> uses Gemini -> Groq -> OpenRouter fallback chain
  if (process.env.ABDUL_API_URL) {
    try {
      const abdulapi = require('./abdulapi.js')
      const qs = new URLSearchParams({ text: prompt, system }).toString()
      const r = await abdulapi.fetchMeta('aichat', { timeout: 35000, query: qs })
      if (r.ok && r.data?.result) {
        const ans = typeof r.data.result === 'string' ? r.data.result : (r.data.result.answer || '')
        const clean = sanitizeHumanReply(ans)
        if (clean) return { ok: true, text: clean, source: 'abdul_api' }
      }
    } catch (e) {
      console.log('[HUMANCHAT:API]', e.message)
    }
  }

  // 2) Direct fallback: Gemini -> Groq -> OpenRouter from bot env vars
  const gemKey = String(process.env.GEMINI_API_KEY || '').split(/[,\r\n]+/).map((s) => s.trim()).filter(Boolean)[0]
  if (gemKey) {
    try {
      const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash'
      const r = await axios.post(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(gemKey)}`,
        {
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.85, maxOutputTokens: 220 }
        },
        { timeout: 25000 }
      )
      const parts = r.data?.candidates?.[0]?.content?.parts
      const ans = Array.isArray(parts) ? parts.map((p) => p.text || '').join('') : ''
      const clean = sanitizeHumanReply(ans)
      if (clean) return { ok: true, text: clean, source: 'gemini' }
    } catch {}
  }

  const groqKey = String(process.env.GROQ_API_KEY || '').split(/[,\r\n]+/).map((s) => s.trim()).filter(Boolean)[0]
  if (groqKey) {
    try {
      const model = process.env.GPT_MODEL || 'llama-3.3-70b-versatile'
      const r = await axios.post(
        'https://api.groq.com/openai/v1/chat/completions',
        {
          model,
          messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
          temperature: 0.85,
          max_tokens: 220
        },
        { headers: { Authorization: 'Bearer ' + groqKey }, timeout: 25000 }
      )
      const clean = sanitizeHumanReply(r.data?.choices?.[0]?.message?.content || '')
      if (clean) return { ok: true, text: clean, source: 'groq' }
    } catch {}
  }

  const orKey = String(process.env.OPENROUTER_API_KEY || '').split(/[,\r\n]+/).map((s) => s.trim()).filter(Boolean)[0]
  if (orKey) {
    try {
      const model = process.env.OPENROUTER_MODEL || 'openrouter/auto'
      const r = await axios.post(
        'https://openrouter.ai/api/v1/chat/completions',
        {
          model,
          messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
          temperature: 0.85,
          max_tokens: 220
        },
        { headers: { Authorization: 'Bearer ' + orKey }, timeout: 25000 }
      )
      const clean = sanitizeHumanReply(r.data?.choices?.[0]?.message?.content || '')
      if (clean) return { ok: true, text: clean, source: 'openrouter' }
    } catch {}
  }

  return { ok: false, error: 'No AI backend available' }
}

function isIgnored(from, sender) {
  ensureSchema()
  const ig = st.data.ignored || {}
  if (ig[from]) return true
  const dFrom = config.toDigits(from)
  const dSend = config.toDigits(sender)
  if (dFrom && ig[dFrom]) return true
  if (dSend && ig[dSend]) return true
  return false
}

function isEnabledForChat(from, isGroup) {
  ensureSchema()
  if (from in st.data.chats) return !!st.data.chats[from]
  return isGroup ? !!st.data.groupAll : !!st.data.dmAll
}

function isDirectedAtBot(sock, msg, body) {
  const ctxInfo = msg?.message?.extendedTextMessage?.contextInfo
    || msg?.message?.imageMessage?.contextInfo
    || msg?.message?.videoMessage?.contextInfo
    || {}

  const myDigits = config.toDigits(sock?.user?.id || '')
  const myLidDigits = config.toDigits(sock?.user?.lid || '')
  const mentioned = Array.isArray(ctxInfo.mentionedJid) ? ctxInfo.mentionedJid : []
  for (const m of mentioned) {
    const md = config.toDigits(m)
    if (md && (md === myDigits || (myLidDigits && md === myLidDigits))) return true
  }

  // Replied to bot's own message
  if (ctxInfo.participant) {
    const pd = config.toDigits(ctxInfo.participant)
    if (pd && (pd === myDigits || (myLidDigits && pd === myLidDigits))) return true
  }

  // Trigger word match (e.g. "abdul", "rehman")
  const lower = String(body || '').toLowerCase()
  for (const trig of st.data.triggers || []) {
    const t = String(trig || '').trim().toLowerCase()
    if (t && new RegExp(`(?:^|\\W)${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|\\W)`, 'i').test(lower)) {
      return true
    }
  }
  return false
}

function getQuotedText(msg) {
  const qm = msg?.message?.extendedTextMessage?.contextInfo?.quotedMessage
  if (!qm) return ''
  return qm.conversation || qm.extendedTextMessage?.text || qm.imageMessage?.caption || qm.videoMessage?.caption || ''
}

function shouldReply(sock, msg, { from, sender, isGroup, body }) {
  if (!from || !body) return false
  if (from === 'status@broadcast' || from.endsWith('@newsletter')) return false
  if (msg?.key?.fromMe) return false
  if (isIgnored(from, sender)) return false
  if (!isEnabledForChat(from, isGroup)) return false
  if (inFlight.has(from)) return false

  // Cooldown check
  const cdMs = Math.max(2, Number(isGroup ? st.data.groupCooldownSec : st.data.cooldownSec) || 4) * 1000
  const prevAt = lastReplyAt.get(from) || 0
  if (Date.now() - prevAt < cdMs) return false

  if (isGroup) {
    const gm = st.data.groupMode || 'mention'
    if (gm === 'mention') return isDirectedAtBot(sock, msg, body)
    if (gm === 'smart') {
      if (isDirectedAtBot(sock, msg, body)) return true
      // Chime in naturally if message is a question or meaningful conversation (3+ words)
      const words = String(body).trim().split(/\s+/).filter(Boolean).length
      return (body.includes('?') && words >= 2) || words >= 4
    }
    return true // 'all'
  }
  return true
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function handleMessage(sock, msg, { from, sender, isGroup, body, pushName } = {}) {
  if (!shouldReply(sock, msg, { from, sender, isGroup, body })) return false

  inFlight.add(from)
  try {
    const prev5 = getPreviousMessages(from, msg?.key?.id || '', CONTEXT_COUNT)
    const senderName = cleanText(pushName, 28) || (config.toDigits(sender).slice(-4) || 'Friend')
    const quotedText = getQuotedText(msg)
    const ownerName = String(global.ownername || config.ownerName || 'Abdul').trim()
    const { system, prompt } = buildHumanPrompt({
      prevMessages: prev5,
      currentText: cleanText(body, 400),
      senderName,
      quotedText,
      isGroup,
      botName: ownerName
    })

    if (st.data.typing && typeof sock.sendPresenceUpdate === 'function') {
      sock.sendPresenceUpdate('composing', from).catch(() => {})
    }

    const t0 = Date.now()
    const res = await generateHumanReply({ system, prompt })
    if (!res.ok || !res.text) {
      if (st.data.typing && typeof sock.sendPresenceUpdate === 'function') {
        sock.sendPresenceUpdate('paused', from).catch(() => {})
      }
      return false
    }

    // Realistic human typing delay (1.2s - 3.2s depending on reply length, minus API wait time)
    if (st.data.typing) {
      const targetMs = Math.min(3200, Math.max(1100, res.text.length * 28))
      const remain = targetMs - (Date.now() - t0)
      if (remain > 150) await sleep(remain)
    }

    // Use unwrapped __rawSend so richui/fmt/i18n NEVER wrap human chat in bot cards or boxes!
    const rawSend = typeof sock.__rawSend === 'function' ? sock.__rawSend : sock.sendMessage.bind(sock)
    const sendOpts = isGroup ? { quoted: msg } : {}
    await rawSend(from, { text: res.text }, sendOpts)

    if (st.data.typing && typeof sock.sendPresenceUpdate === 'function') {
      sock.sendPresenceUpdate('paused', from).catch(() => {})
    }

    lastReplyAt.set(from, Date.now())
    observeMessage({
      from,
      sender: sock?.user?.id || from,
      pushName: 'Me',
      body: res.text,
      isGroup,
      fromMe: true,
      id: `ai_${Date.now()}`,
      timestamp: Date.now()
    })
    return true
  } catch (e) {
    console.log('[HUMANCHAT]', e?.message || e)
    return false
  } finally {
    inFlight.delete(from)
  }
}

// ---- Configuration Helpers ----
function setChat(jid, val) {
  ensureSchema()
  if (val === null) delete st.data.chats[jid]
  else st.data.chats[jid] = !!val
  st.flush()
  return isEnabledForChat(jid, jid.endsWith('@g.us'))
}
function setDmAll(val) { ensureSchema(); st.data.dmAll = !!val; st.flush(); return st.data.dmAll }
function setGroupAll(val) { ensureSchema(); st.data.groupAll = !!val; st.flush(); return st.data.groupAll }
function setGroupMode(mode) {
  ensureSchema()
  const m = String(mode || '').toLowerCase()
  if (!['mention', 'smart', 'all'].includes(m)) return null
  st.data.groupMode = m
  st.flush()
  return m
}
function setTyping(val) { ensureSchema(); st.data.typing = !!val; st.flush(); return st.data.typing }
function setCooldown(sec, forGroup = false) {
  ensureSchema()
  const n = Math.max(2, Math.min(120, parseInt(sec, 10) || 4))
  if (forGroup) st.data.groupCooldownSec = n
  else st.data.cooldownSec = n
  st.flush()
  return n
}
function setPersona(text) {
  ensureSchema()
  st.data.persona = String(text || '').trim().slice(0, 500)
  st.flush()
  return st.data.persona
}
function setTriggers(list) {
  ensureSchema()
  const clean = (Array.isArray(list) ? list : String(list || '').split(/[,\s]+/))
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 2 && s.length <= 24)
    .slice(0, 12)
  st.data.triggers = clean.length ? clean : ['abdul', 'rehman']
  st.flush()
  return st.data.triggers
}
function setIgnored(target, val) {
  ensureSchema()
  const raw = String(target || '').trim()
  const key = raw.includes('@') ? raw : config.toDigits(raw)
  if (!key) return ''
  if (val) st.data.ignored[key] = true
  else delete st.data.ignored[key]
  st.flush()
  return key
}
function getStatus(from = '') {
  ensureSchema()
  return {
    dmAll: st.data.dmAll,
    groupAll: st.data.groupAll,
    groupMode: st.data.groupMode,
    typing: st.data.typing,
    cooldownSec: st.data.cooldownSec,
    groupCooldownSec: st.data.groupCooldownSec,
    persona: st.data.persona,
    triggers: st.data.triggers,
    chatEnabled: from ? isEnabledForChat(from, from.endsWith('@g.us')) : false,
    chatIgnored: from ? isIgnored(from, from) : false,
    enabledChatCount: Object.values(st.data.chats).filter(Boolean).length,
    ignoredCount: Object.keys(st.data.ignored).length
  }
}

module.exports = {
  observeMessage,
  getPreviousMessages,
  clearHistory,
  analyzeContext,
  buildHumanPrompt,
  sanitizeHumanReply,
  handleMessage,
  setChat,
  setDmAll,
  setGroupAll,
  setGroupMode,
  setTyping,
  setCooldown,
  setPersona,
  setTriggers,
  setIgnored,
  getStatus,
  isEnabledForChat,
  isIgnored
}
