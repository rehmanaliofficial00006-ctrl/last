// cr: Abdul MD
'use strict'
const norepeat = require('../../lib/norepeat.js')

module.exports = {
  name: 'motivasi',
  command: ['motivasi', 'quotes', 'semangat'],
  category: 'fun',
  desc: 'Quotes motivasi random (no-repeat, 100+ items)',
  run: async ({ from, reply }) => {
    const list = norepeat.loadContent('motivasi')
    return reply(`💬 _${norepeat.pick('motivasi', from, list)}_`)
  }
}
