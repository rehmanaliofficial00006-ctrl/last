// cr: Abdul MD
'use strict'
const norepeat = require('../../lib/norepeat.js')

module.exports = {
  name: 'riddleur',
  command: ['riddleur'],
  category: 'fun',
  emoji: '🤔',
  desc: 'Roman Urdu Paheliyan (no-repeat, 100+ items)',
  usage: '',
  run: async ({ from, reply }) => {
    const list = norepeat.loadContent('riddleur')
    return reply(`🤔 *ROMAN URDU PAHELI*\n\n${norepeat.pick('riddleur', from, list)}`)
  }
}
