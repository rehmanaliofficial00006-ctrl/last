// cr: Abdul MD
'use strict'
const { targetOf, userOf } = require('../../lib/fx')
const norepeat = require('../../lib/norepeat.js')

module.exports = {
  name: 'roast',
  command: ['roast', 'ejek'],
  category: 'fun',
  emoji: '🔥',
  desc: 'Roasting funny (friendly, no-repeat, 100+ items)',
  usage: '[@user]',
  run: async ({ sock, msg, from, sender, args }) => {
    const t = targetOf(msg, args, sender)
    const list = norepeat.loadContent('roast')
    const line = norepeat.pick('roast', from, list)
    await sock.sendMessage(from, {
      text: `🔥 *ROASTING TIME*\n\n@${userOf(t)}, ${line}\n\n_Sirf mazaaq hai, dil par mat lena 😆_`,
      mentions: [t]
    }, { quoted: msg })
  }
}
