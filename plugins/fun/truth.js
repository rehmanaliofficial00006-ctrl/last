// cr: Abdul MD
'use strict'
const norepeat = require('../../lib/norepeat.js')

module.exports = {
  get list() { return norepeat.loadContent('truth') },
  name: 'truth',
  command: ['truth', 'jujur'],
  category: 'fun',
  desc: 'Sawal truth (no-repeat, 100+ items)',
  run: async ({ from, reply }) => {
    const list = norepeat.loadContent('truth')
    return reply(`🎯 *TRUTH*\n\n${norepeat.pick('truth', from, list)}`)
  }
}
