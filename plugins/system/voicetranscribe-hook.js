// cr: Abdul MD
// plugins/system/voicetranscribe-hook.js — Reply to any voice note/audio with "voice transcribe" or ".voice transcribe"
// Fast Roman Urdu + English transcription without conflicting with .voice PTT converter.
'use strict'

const voiceai = require('../../lib/voiceai.js')

const TRIGGER_RE = /^[.!/#]?\s*voice\s+transcribe$/i

function matchesTrigger(body) {
  return TRIGGER_RE.test(String(body || '').trim())
}

module.exports = {
  name: 'voicetranscribe-hook',
  hook: true,
  matchesTrigger,
  passive: async ({ sock, msg, from, body }) => {
    if (!body || !matchesTrigger(body)) return false
    if (!voiceai.unwrapAudio(msg)) {
      await sock.sendMessage(from, { text: '🎙️ Kisi voice note ya audio par reply kar ke *voice transcribe* likhein.' }, { quoted: msg }).catch(() => {})
      return true
    }
    const react = (emoji) => sock.sendMessage(from, { react: { text: emoji, key: msg.key } }).catch(() => {})
    await react('⏳')
    try {
      const res = await voiceai.transcribeDualMessage(msg)
      await react('✅')
      await sock.sendMessage(from, { text: voiceai.formatDualReply(res) }, { quoted: msg })
    } catch (e) {
      await react('❌')
      await sock.sendMessage(from, { text: `❌ ${e?.message || 'Transcription fail ho gayi.'}` }, { quoted: msg }).catch(() => {})
    }
    return true
  }
}
