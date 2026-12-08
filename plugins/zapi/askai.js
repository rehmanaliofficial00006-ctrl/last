// cr: Abdul MD
// .askai / .openrouter / .voiceai — Context-aware AI Chat (Gemini -> Groq -> OpenRouter fallback) & AI Voice Note Reply
'use strict'

const chatHistory = new Map() // jid -> [{ role, text }]
const MAX_TURNS = 6

function pushTurn(jid, role, text) {
  const arr = chatHistory.get(jid) || []
  arr.push({ role, text: String(text || '').slice(0, 700) })
  if (arr.length > MAX_TURNS * 2) arr.splice(0, arr.length - MAX_TURNS * 2)
  if (chatHistory.size > 300) chatHistory.clear()
  chatHistory.set(jid, arr)
}

function buildContextPrompt(jid, userText) {
  const hist = chatHistory.get(jid) || []
  if (!hist.length) return userText
  const lines = hist.map(h => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.text}`)
  lines.push(`User: ${userText}`)
  return `Continue this conversation concisely in the user's language:\n\n${lines.join('\n')}`
}

module.exports = {
  name: 'askai',
  command: ['askai', 'openrouter', 'aichain', 'voiceai', 'aivoice'],
  category: 'ai',
  emoji: '🤖',
  desc: 'Memory ke sath AI chat (Gemini → Groq → OpenRouter fallback) aur .voiceai se voice note jawab (.askai <sawal> | .askai reset)',
  usage: '<sawal> | reset',
  run: async ({ sock, msg, from, text, command, prefix, react, reply }) => {
    const p = prefix || '.'
    const cmd = String(command || '').toLowerCase()
    const isVoice = cmd === 'voiceai' || cmd === 'aivoice'
    const isOpenRouter = cmd === 'openrouter'

    const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage
    const qtext = quoted?.conversation || quoted?.extendedTextMessage?.text || ''
    const raw = String(text || qtext || '').trim()

    if (!raw) {
      return reply([
        `╭───「 🤖 *${isVoice ? 'AI VOICE REPLY' : 'AI SMART CHAT'}* 」───╮`,
        `│ • Chat  : *${p}askai Assalam o Alaikum*`,
        `│ • Voice : *${p}voiceai Pakistan ki capital kya hai?*`,
        `│ • Direct: *${p}openrouter Write a Python loop*`,
        `│ • Reset : *${p}askai reset*`,
        '╰──────────────────────────────────╯'
      ].join('\n'))
    }

    if (raw.toLowerCase() === 'reset' || raw.toLowerCase() === 'clear') {
      chatHistory.delete(from)
      return reply('🧹 Is chat ki AI conversation memory clear kar di gayi hai.')
    }

    if (!process.env.ABDUL_API_URL) {
      return reply('❌ *ABDUL_API_URL* set nahi hai. Railway Variables mein API URL aur key add karein.')
    }

    react?.('⏳')
    try {
      const abdulapi = require('../../lib/abdulapi.js')
      const prompt = buildContextPrompt(from, raw)
      const endpoint = isOpenRouter ? 'openrouter' : 'gpt'
      const r = await abdulapi.fetchMeta(endpoint, {
        timeout: 65000,
        query: 'text=' + encodeURIComponent(prompt)
      })
      if (!r.ok || !r.data?.result) {
        react?.('❌')
        return reply(`❌ ${r.data?.error || `AI request fail (HTTP ${r.status})`}`)
      }
      const res = r.data.result
      const answer = String(typeof res === 'string' ? res : (res.answer || '')).trim()
      if (!answer) {
        react?.('❌')
        return reply('❌ AI ne khali jawab diya.')
      }

      pushTurn(from, 'user', raw)
      pushTurn(from, 'assistant', answer)

      const badge = res.provider ? `\n\n_⚡ ${res.provider}${res.model ? ' · ' + res.model : ''}${res.fallback_used ? ' (auto-fallback)' : ''}_` : ''
      await reply(answer.slice(0, 3500) + badge)

      if (isVoice) {
        const ttsRes = await abdulapi.fetchMeta('tts', {
          timeout: 30000,
          query: 'text=' + encodeURIComponent(answer.slice(0, 750)),
          raw: true
        })
        if (ttsRes.ok && ttsRes.buffer?.length && ttsRes.contentType.includes('audio')) {
          await sock.sendMessage(from, {
            audio: ttsRes.buffer,
            mimetype: 'audio/mpeg',
            ptt: true
          }, { quoted: msg })
        }
      }
      react?.('✅')
    } catch (e) {
      react?.('❌')
      return reply(`❌ AI error: ${e.message}`)
    }
  }
}
