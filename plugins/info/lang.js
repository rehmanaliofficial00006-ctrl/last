// cr: Abdul MD
'use strict'
const userlang = require('../../lib/userlang')
module.exports = {
  name: 'lang',
  command: ['lang', 'bahasa', 'zaban'],
  category: 'info',
  desc: 'Bot ki zaban tabdeel karein (.lang ur / .lang en)',
  usage: 'ur | en',
  run: async ({ sender, args, prefix, reply }) => {
    const arg = String(args[0] || '').trim().toLowerCase()
    if (arg === 'ur' || arg === 'urdu' || arg === 'roman') {
      userlang.set(sender, 'ur')
      return reply('✅ Aap ki zaban *Roman Urdu (ur)* set kar di gayi hai.')
    }
    if (arg === 'en' || arg === 'english') {
      userlang.set(sender, 'en')
      return reply('✅ Your language has been set to *English (en)*.')
    }
    const cur = userlang.get(sender)
    return reply(['🌐 *LANGUAGE / ZABAN*', `Current: *${cur === 'en' ? 'English (en)' : 'Roman Urdu (ur)'}*`, '', `• *${prefix}lang ur* — Roman Urdu (Default)`, `• *${prefix}lang en* — English`].join('\n'))
  }
}
