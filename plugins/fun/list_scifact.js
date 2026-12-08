// cr: Abdul MD
'use strict'
const norepeat = require('../../lib/norepeat.js')

module.exports = {
  name: 'list_scifact',
  command: ['scifact'],
  category: 'fun',
  emoji: '🔬',
  desc: 'Dilchasp Science facts Roman Urdu mein (no-repeat, 100+ items)',
  usage: '',
  run: async ({ from, reply }) => {
    const list = norepeat.loadContent('scifact')
    return reply(`🔬 *SCIFACT*\n\n${norepeat.pick('scifact', from, list)}`)
  }
}
