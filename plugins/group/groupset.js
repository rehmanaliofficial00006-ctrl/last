// cr: Abdul MD
'use strict'
const gs = require('../../lib/groupset')
module.exports = {
  name: 'groupset',
  command: ['groupset', 'gcset', 'gsettings'],
  category: 'group',
  desc: 'Group ke liye game, ai, downloader, sticker ON/OFF karein (sirf admin)',
  usage: '<game|ai|downloader|sticker> <on|off>',
  group: true,
  admin: true,
  run: async ({ from, args, prefix, reply }) => {
    const feat = gs.canonicalFeature(args[0])
    const mode = String(args[1] || '').toLowerCase()
    if (!feat || (mode !== 'on' && mode !== 'off')) {
      const s = gs.getGroupSettings(from)
      const b = (v) => (v ? '✅ ON' : '❌ OFF')
      return reply([
        '⚙️ *GROUP SETTINGS*',
        '',
        `🎮 Games : ${b(s.game)}`,
        `🤖 AI : ${b(s.ai)}`,
        `📥 Downloader : ${b(s.downloader)}`,
        `🎨 Sticker : ${b(s.sticker)}`,
        '',
        `Istemal: *${prefix}groupset <game|ai|downloader|sticker> <on|off>*`,
        `Misaal: *${prefix}groupset game off*`
      ].join('\n'))
    }
    const updated = gs.setGroupFeature(from, feat, mode === 'on')
    return reply(`✅ Is group ke liye *${feat.toUpperCase()}* ab *${updated[feat] ? 'ON' : 'OFF'}* kar diya gaya hai.`)
  }
}
