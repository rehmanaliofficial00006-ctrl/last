// cr: Abdul MD
// .humanchat / .humanai / .friendai — Human-like AI Chat for Friends (DM) & Groups
// Reads 5 previous messages to match tone, behavior, slang, length & language automatically.
'use strict'

const humanchat = require('../../lib/humanchat.js')

module.exports = {
  name: 'humanchat',
  command: ['humanchat', 'humanai', 'friendai', 'smartchat'],
  category: 'ai',
  owner: true,
  emoji: '🗣️',
  desc: 'Friends aur Groups mein human jaisa AI chat (pichle 5 messages ka tone, behavior aur language match kar ke reply)',
  usage: 'on|off|dm|group|groupmode|persona|triggers|ignore|typing|cooldown|debug|clear',
  run: async ({ from, isGroup, args, text, prefix, reply }) => {
    const p = prefix || '.'
    const sub = String(args?.[0] || 'status').trim().toLowerCase()
    const arg1 = String(args?.[1] || '').trim().toLowerCase()
    const rest = (args || []).slice(1).join(' ').trim()

    if (sub === 'on' || sub === 'off') {
      const enabled = humanchat.setChat(from, sub === 'on')
      return reply(
        enabled
          ? `🗣️ *Human AI Chat ON ✅* (${isGroup ? 'is group' : 'is chat'} ke liye)\n\nAb bot pichle 5 messages ka tone, behavior aur language dekh kar bilkul insaan ki tarah reply karega.${isGroup ? `\nGroup mode: *${humanchat.getStatus(from).groupMode}*` : ''}`
          : `⏸️ *Human AI Chat OFF* (${isGroup ? 'is group' : 'is chat'} ke liye).`
      )
    }

    if (sub === 'dm') {
      if (!['on', 'off'].includes(arg1)) return reply(`Istemal: *${p}humanchat dm on* ya *${p}humanchat dm off*`)
      const v = humanchat.setDmAll(arg1 === 'on')
      return reply(`💬 *All Friends DM Human AI Chat:* *${v ? 'ON ✅' : 'OFF ⏸️'}*`)
    }

    if (sub === 'group' || sub === 'gc') {
      if (!['on', 'off'].includes(arg1)) return reply(`Istemal: *${p}humanchat group on* ya *${p}humanchat group off*`)
      const v = humanchat.setGroupAll(arg1 === 'on')
      return reply(`👥 *All Groups Human AI Chat:* *${v ? 'ON ✅' : 'OFF ⏸️'}* (mode: *${humanchat.getStatus(from).groupMode}*)`)
    }

    if (sub === 'groupmode' || sub === 'gmode') {
      const saved = humanchat.setGroupMode(arg1)
      if (!saved) {
        return reply([
          '👥 *Group Modes:*',
          `• *${p}humanchat groupmode mention* — Sirf tag, reply, ya naam lene par`,
          `• *${p}humanchat groupmode smart*   — Tag/reply + sawalon aur active baaton par`,
          `• *${p}humanchat groupmode all*     — Har group message par (cooldown ke sath)`
        ].join('\n'))
      }
      return reply(`👥 Group Human AI mode ab *${saved.toUpperCase()}* set ho gaya hai.`)
    }

    if (sub === 'ignore' || sub === 'block') {
      const target = args?.[1] || from
      const k = humanchat.setIgnored(target, true)
      return reply(`🚫 \`${k}\` ignore list mein add ho gaya — yahan Human AI kabhi auto-reply nahi karega.`)
    }

    if (sub === 'unignore' || sub === 'unblock') {
      const target = args?.[1] || from
      const k = humanchat.setIgnored(target, false)
      return reply(`✅ \`${k}\` ignore list se hata diya gaya hai.`)
    }

    if (sub === 'persona') {
      if (!rest) {
        const cur = humanchat.getStatus(from).persona
        return reply(`🎭 *Current Persona:*\n${cur || '(Default: Adaptive chill human friend)'}\n\nSet: *${p}humanchat persona I am Rehman, chill gamer & coder from Lahore*\nReset: *${p}humanchat persona reset*`)
      }
      if (rest.toLowerCase() === 'reset' || rest.toLowerCase() === 'clear') {
        humanchat.setPersona('')
        return reply('🎭 Persona default adaptive human mode par reset ho gaya hai.')
      }
      humanchat.setPersona(rest)
      return reply(`🎭 *Custom Persona Save Ho Gaya:*\n${rest}`)
    }

    if (sub === 'triggers' || sub === 'trigger') {
      if (!rest) return reply(`🔔 *Current Triggers:* ${humanchat.getStatus(from).triggers.join(', ')}\nSet: *${p}humanchat triggers abdul,rehman,bro*`)
      const list = humanchat.setTriggers(rest)
      return reply(`🔔 *Group Trigger Words Updated:* ${list.join(', ')}`)
    }

    if (sub === 'typing') {
      if (!['on', 'off'].includes(arg1)) return reply(`Istemal: *${p}humanchat typing on* ya *${p}humanchat typing off*`)
      const v = humanchat.setTyping(arg1 === 'on')
      return reply(`⌨️ Human Typing Indicator & Delay: *${v ? 'ON ✅' : 'OFF ⏸️'}*`)
    }

    if (sub === 'cooldown' || sub === 'cd') {
      const sec = parseInt(args?.[1], 10)
      if (!Number.isFinite(sec)) return reply(`Istemal: *${p}humanchat cooldown 5* (DM) ya *${p}humanchat cooldown 15 group*`)
      const forGroup = String(args?.[2] || '').toLowerCase() === 'group'
      const saved = humanchat.setCooldown(sec, forGroup)
      return reply(`⏱️ ${forGroup ? 'Group' : 'DM'} Human AI Cooldown: *${saved}s*`)
    }

    if (sub === 'clear' || sub === 'reset') {
      humanchat.clearHistory(from)
      return reply('🧹 Is chat ki 5-message memory clear kar di gayi hai.')
    }

    if (sub === 'debug' || sub === 'tone') {
      const prev5 = humanchat.getPreviousMessages(from, '', 5)
      const info = humanchat.analyzeContext(prev5, '', isGroup)
      const histText = prev5.length
        ? prev5.map((m, i) => `${i + 1}. *${m.fromMe ? 'Me' : m.name}:* ${m.text}`).join('\n')
        : '_Abhi koi message record nahi hua._'
      return reply([
        '╭───「 🧠 *5-MESSAGE TONE ANALYSIS* 」───╮',
        `│ 🌐 *Language* : ${info.language}`,
        `│ 🎭 *Tone*     : ${info.tone}`,
        `│ 💬 *Style*    : ${info.lengthGuide}`,
        `│ 😊 *Emojis*   : ${info.usesEmojis ? 'Yes' : 'Minimal'}`,
        `│ 📝 *Behavior* : ${info.behavior}`,
        '╰──────────────────────────────────────╯',
        '',
        `*Last ${prev5.length} Previous Messages:*`,
        histText
      ].join('\n'))
    }

    const s = humanchat.getStatus(from)
    return reply([
      '╭───「 🗣️ *HUMAN-LIKE AI CHAT* 」───╮',
      `│ 📍 *This Chat*  : ${s.chatIgnored ? '🚫 IGNORED' : (s.chatEnabled ? '🟢 ON' : '⚪ OFF')}`,
      `│ 💬 *All DMs*    : ${s.dmAll ? '🟢 ON' : '⚪ OFF'}`,
      `│ 👥 *All Groups* : ${s.groupAll ? '🟢 ON' : '⚪ OFF'} (${s.groupMode})`,
      `│ ⌨️ *Typing Sim* : ${s.typing ? 'ON' : 'OFF'} (DM ${s.cooldownSec}s / GC ${s.groupCooldownSec}s)`,
      `│ 🔔 *Triggers*   : ${s.triggers.join(', ')}`,
      `│ 🚫 *Ignored*    : ${s.ignoredCount} chats`,
      '├──────────────────────────────────┤',
      `│ • *${p}humanchat on / off* — Is chat mein ON/OFF`,
      `│ • *${p}humanchat dm on / off* — Sab friends DM`,
      `│ • *${p}humanchat group on / off* — Sab groups`,
      `│ • *${p}humanchat groupmode mention|smart|all*`,
      `│ • *${p}humanchat persona <text>* — Custom style`,
      `│ • *${p}humanchat ignore / unignore* — Skip chat`,
      `│ • *${p}humanchat debug* — 5-msg tone check`,
      '╰──────────────────────────────────╯'
    ].join('\n'))
  }
}
