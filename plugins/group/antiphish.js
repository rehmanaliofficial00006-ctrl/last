// cr: Abdul MD
// .antiphish — Group Anti-Phishing Link Protection (warn / delete / off)
'use strict'
const phishguard = require('../../lib/phishguard.js')

module.exports = {
  name: 'antiphish',
  command: ['antiphish', 'phishguard'],
  category: 'group',
  group: true,
  admin: true,
  emoji: '🛡️',
  desc: 'Group mein suspicious / phishing links par automatic warning ya delete (.antiphish on|warn|delete|off)',
  usage: '<on|warn|delete|off|status>',
  run: async ({ from, args, prefix, reply }) => {
    const p = prefix || '.'
    const sub = String(args?.[0] || 'status').trim().toLowerCase()

    if (sub === 'status') {
      const cur = phishguard.getMode(from)
      return reply([
        '╭───「 🛡️ *ANTI-PHISHING GUARD* 」───╮',
        `│ 📌 *Status* : ${cur.toUpperCase()}`,
        '├──────────────────────────────────┤',
        `│ • *${p}antiphish warn*   — Sirf warning bheje`,
        `│ • *${p}antiphish delete* — Delete + warning (bot admin)`,
        `│ • *${p}antiphish off*    — Band karein`,
        '╰──────────────────────────────────╯'
      ].join('\n'))
    }

    const mapped = sub === 'on' ? 'delete' : sub
    if (!['warn', 'delete', 'off'].includes(mapped)) {
      return reply(`❌ Ghalat option. Istemal: *${p}antiphish warn | delete | off | status*`)
    }
    const saved = phishguard.setMode(from, mapped)
    return reply(`🛡️ Anti-Phishing is group ke liye *${saved.toUpperCase()}* set ho gaya hai.`)
  }
}
