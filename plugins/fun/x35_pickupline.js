// cr: Abdul MD
'use strict'
const norepeat = require('../../lib/norepeat.js')

module.exports = {
  name: 'pickupline',
  command: ['pickupline'],
  category: 'fun',
  emoji: '😉',
  desc: 'Smooth Pickup Lines (no-repeat, 100+ items)',
  usage: '',
  run: async ({ from, reply }) => {
    const list = norepeat.loadContent('pickupline')
    return reply(`😉 *SMOOTH PICKUP LINE*\n\n${norepeat.pick('pickupline', from, list)}`)
  }
}
