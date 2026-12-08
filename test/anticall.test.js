'use strict'
// Anti-call: toggle respect, owner exempt, reject vs block, warning rate-limit
const assert = require('assert')
const path = require('path')
const os = require('os')
const fs = require('fs')
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'anticall-'))
process.env.OWNER_NUMBER = '923001112223'

const anticall = require('../lib/anticall.js')

function fakeSock() {
  const log = { rejected: [], sent: [], blocked: [] }
  return {
    log,
    user: { id: '923009998887:5@s.whatsapp.net' },
    rejectCall: async (id, from) => { log.rejected.push([id, from]) },
    sendMessage: async (jid, c) => { log.sent.push([jid, c.text]); return {} },
    updateBlockStatus: async (jid, a) => { log.blocked.push([jid, a]) }
  }
}
const offer = (from, extra = {}) => ({ id: 'C' + Math.random(), from, status: 'offer', ...extra })

;(async () => {
  assert.strictEqual(anticall.parseMode('on'), 'reject')
  assert.strictEqual(anticall.parseMode('tolak'), 'reject')
  assert.strictEqual(anticall.parseMode('off'), 'off')
  assert.strictEqual(anticall.parseMode('blokir'), 'block')
  assert.strictEqual(anticall.parseMode('xyz'), null)
  assert.strictEqual(anticall.setMode('xyz'), null)

  // OFF: kuch nahi hona chahiye
  anticall.setMode('off')
  let s = fakeSock()
  await anticall.handle(s, [offer('923331234567@s.whatsapp.net')])
  assert.strictEqual(s.log.rejected.length, 0, 'off mode must not reject')

  // REJECT: reject + ek warning, block nahi
  anticall.setMode('reject')
  assert.strictEqual(anticall.getMode(), 'reject')
  s = fakeSock()
  await anticall.handle(s, [offer('923331234567@s.whatsapp.net')])
  assert.strictEqual(s.log.rejected.length, 1)
  assert.strictEqual(s.log.sent.length, 1)
  assert.strictEqual(s.log.blocked.length, 0)
  // 60s ke andar doosra call: reject ho, warning dobara nahi
  await anticall.handle(s, [offer('923331234567@s.whatsapp.net')])
  assert.strictEqual(s.log.rejected.length, 2)
  assert.strictEqual(s.log.sent.length, 1, 'warning rate-limited')

  // OWNER exempt (number se aur callerPn se, lid ke sath bhi)
  s = fakeSock()
  await anticall.handle(s, [
    offer('923001112223@s.whatsapp.net'),
    offer('1234567890@lid', { callerPn: '923001112223@s.whatsapp.net' })
  ])
  assert.strictEqual(s.log.rejected.length, 0, 'owner calls must pass')

  // BOT ka apna number exempt
  s = fakeSock()
  await anticall.handle(s, [offer('923009998887@s.whatsapp.net')])
  assert.strictEqual(s.log.rejected.length, 0)

  // BLOCK: reject + block
  anticall.setMode('block')
  assert.strictEqual(anticall.getMode(), 'block')
  s = fakeSock()
  await anticall.handle(s, [offer('923441112223@s.whatsapp.net')])
  assert.strictEqual(s.log.rejected.length, 1)
  assert.deepStrictEqual(s.log.blocked, [['923441112223@s.whatsapp.net', 'block']])

  // non-offer status ignore (accept/timeout/reject)
  s = fakeSock()
  await anticall.handle(s, [{ id: 'x', from: '923551112223@s.whatsapp.net', status: 'timeout' }])
  assert.strictEqual(s.log.rejected.length, 0)

  // Group call: sirf reject, na message na block
  s = fakeSock()
  await anticall.handle(s, [offer('923661112223@s.whatsapp.net', { isGroup: true })])
  assert.strictEqual(s.log.rejected.length, 1)
  assert.strictEqual(s.log.sent.length, 0)
  assert.strictEqual(s.log.blocked.length, 0)

  // attach: ek hi listener, dobara attach par duplicate nahi
  let n = 0
  const sock = { ev: { on: () => { n++ } } }
  anticall.attach(sock); anticall.attach(sock)
  assert.strictEqual(n, 1)

  anticall.setMode('off')
  console.log('anticall tests passed')
  setTimeout(() => process.exit(0), 50)
})().catch((e) => { console.error(e); process.exit(1) })
