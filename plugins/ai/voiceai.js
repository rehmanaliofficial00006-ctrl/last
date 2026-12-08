// cr: Abdul MD
// plugins/ai/voiceai.js — .voicetranscribe / .transcribe / .vt / .stt (Roman Urdu + English) & .voiceai toggle
'use strict'
const voiceai = require('../../lib/voiceai.js')

const TRANSCRIBE_CMDS = new Set(['voicetranscribe', 'vtranscribe', 'vt', 'vtr', 'transcribe', 'stt', 'voicetext'])

module.exports = {
  name: 'voiceai',
  command: ['voiceai', 'vai', 'voicetranscribe', 'vtranscribe', 'vt', 'vtr', 'transcribe', 'stt', 'voicetext'],
  category: 'ai',
  desc: 'Voice note ko Roman Urdu aur English text mein transcribe karein (.voicetranscribe / voice transcribe reply)',
  usage: 'reply to voice note with .voicetranscribe | .voiceai on/off',
  selfReact: true,
  run: async ({ sock, msg, from, args, command, isOwner, prefix, reply, react }) => {
    if (TRANSCRIBE_CMDS.has(command)) {
      if (!voiceai.unwrapAudio(msg)) {
        return reply(`🎙️ Kisi voice note ya audio par reply karein aur *${prefix}voicetranscribe* (ya *voice transcribe*) likhein.`)
      }
      react?.('⏳')
      try {
        const res = await voiceai.transcribeDualMessage(msg)
        react?.('✅')
        await reply(voiceai.formatDualReply(res))
      } catch (e) {
        react?.('❌')
        await reply(`❌ ${e.message}`)
      }
      return
    }

    const sub = String(args[0] || 'status').toLowerCase()
    const val = String(args[1] || '').toLowerCase()

    if (sub === 'on') {
      voiceai.setChat(from, { enabled: true })
      const mode = voiceai.shouldReplyAsVoice(from) ? 'Voice Note 🎙️' : 'Text 💬'
      return reply(`✅ *Voice-Note AI ON* ho gaya is chat ke liye!\n• Reply Mode: *${mode}*\n• Switch mode: *${prefix}voiceai voice* ya *${prefix}voiceai text*\n• Band karne ke liye: *${prefix}voiceai off*`)
    }
    if (sub === 'off') {
      voiceai.setChat(from, { enabled: false })
      return reply('🛑 *Voice-Note AI OFF* kar diya gaya is chat ke liye.')
    }
    if (sub === 'voice' || sub === 'ptt') {
      voiceai.setChat(from, { enabled: true, replyAsVoice: true })
      return reply('🎙️ *Voice-Note AI Reply Mode: VOICE NOTE*\nAb bot aapke voice notes ka jawab voice note mein dega!')
    }
    if (sub === 'text') {
      voiceai.setChat(from, { enabled: true, replyAsVoice: false })
      return reply('💬 *Voice-Note AI Reply Mode: TEXT*\nAb bot aapke voice notes sun kar text reply dega.')
    }
    if (sub === 'transcript') {
      if (!isOwner) return reply('🔒 Sirf owner transcript setting tabdeel kar sakta hai.')
      const on = val !== 'off' && val !== '0'
      voiceai.updateConfig({ sendTranscript: on })
      return reply(`📝 Transcript preview ab *${on ? 'ON' : 'OFF'}* hai.`)
    }
    if (sub === 'global') {
      if (!isOwner) return reply('🔒 Sirf owner global Voice-Note AI toggle kar sakta hai.')
      const on = val === 'on' || val === '1'
      voiceai.updateConfig({ globalDm: on })
      return reply(`🌐 Global DM Voice-Note AI ab *${on ? 'ON' : 'OFF'}* hai.`)
    }

    const s = voiceai.getStatus(from)
    return reply(
      `╭─「 🎙️ *VOICE-NOTE AI* 」\n` +
      `│ • Is Chat par: *${s.chatEnabled ? 'ON ✅' : 'OFF ❌'}*\n` +
      `│ • Reply Mode: *${s.chatReplyAsVoice ? 'Voice Note 🎙️' : 'Text 💬'}*\n` +
      `│ • Transcript Caption: *${s.sendTranscript ? 'ON' : 'OFF'}*\n` +
      `│ • Global DM Auto: *${s.globalDm ? 'ON' : 'OFF'}*\n` +
      `│\n` +
      `│ *Commands:*\n` +
      `│ • Reply to voice with *voice transcribe* or *${prefix}voicetranscribe* (Roman Urdu + English)\n` +
      `│ • ${prefix}voiceai on / off\n` +
      `│ • ${prefix}voiceai voice / text\n` +
      `╰─ Roman Urdu · English`
    )
  }
}
