// cr: Abdul MD
'use strict'
const norepeat = require('../../lib/norepeat.js')

module.exports = {
  name: 'lateefa',
  command: ['joke', 'lateefa', 'hansna'],
  category: 'fun',
  emoji: '😂',
  desc: 'Mazedar Roman Urdu lateefa parhein (no-repeat, 100+ items)',
  usage: '',
  run: async ({ from, reply }) => {
    const list = norepeat.loadContent('lateefa')
    const j = norepeat.pick('lateefa', from, list)
    return reply(`😂 *LATEEFA*\n\n${j}`)
  }
}
