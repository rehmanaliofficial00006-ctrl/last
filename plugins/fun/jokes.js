// cr: Abdul MD
'use strict'
const norepeat = require('../../lib/norepeat.js')

module.exports = {
  name: 'jokes',
  command: ['jokes', 'receh', 'lawak'],
  category: 'fun',
  desc: 'Jokes receh random (no-repeat, 100+ items)',
  run: async ({ from, reply }) => {
    const list = norepeat.loadContent('jokes')
    const [q, a] = norepeat.pick('jokes', from, list)
    await reply(`😆 *JOKES RECEH*\n\n${q}\n\n➡️ ${a}`)
  }
}
