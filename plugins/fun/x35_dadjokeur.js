// cr: Abdul MD
'use strict'
const norepeat = require('../../lib/norepeat.js')

module.exports = {
  name: 'dadjokeur',
  command: ['dadjokeur'],
  category: 'fun',
  emoji: '😂',
  desc: 'Clean Dad Jokes (no-repeat, 100+ items)',
  usage: '',
  run: async ({ from, reply }) => {
    const list = norepeat.loadContent('dadjokeur')
    const item = norepeat.pick('dadjokeur', from, list)
    return reply(`😂 *CLEAN DAD JOKE*\n\n${item}`)
  }
}
