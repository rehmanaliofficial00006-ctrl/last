// cr: Abdul MD
'use strict'
const norepeat = require('../../lib/norepeat.js')

module.exports = {
  get list() { return norepeat.loadContent('dare') },
  name: 'dare',
  command: ['dare', 'tantangan'],
  category: 'fun',
  desc: 'Challenge dare (no-repeat, 100+ items)',
  run: async ({ from, reply }) => {
    const list = norepeat.loadContent('dare')
    return reply(`🔥 *DARE*\n\n${norepeat.pick('dare', from, list)}`)
  }
}
