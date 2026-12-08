'use strict'
const assert = require('assert')
const fs = require('fs')
const os = require('os')
const path = require('path')

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'norepeat-test-'))
process.env.DATA_DIR = tmpDir
process.env.OWNER_NUMBER = '923001112223'

const norepeat = require('../lib/norepeat.js')

;(async () => {
  norepeat._reloadForTest()
  const items = Array.from({ length: 100 }, (_, i) => `item_${i}`)
  const chatA = '120363000001@g.us'
  const chatB = '923112223334@s.whatsapp.net'

  // 1) 1,000 picks for chatA: verify no repeat within any window of 11 picks & full cycle coverage
  const picksA = []
  for (let i = 0; i < 1000; i++) {
    picksA.push(norepeat.pick('testcmd', chatA, items))
  }

  for (let i = 0; i < picksA.length; i++) {
    const winStart = Math.max(0, i - 10)
    for (let j = winStart; j < i; j++) {
      assert.notStrictEqual(
        picksA[i],
        picksA[j],
        `Item ${picksA[i]} repeated at distance ${i - j} (pick #${j} and #${i})`
      )
    }
  }

  // Every cycle of 100 picks must contain all 100 unique items
  for (let cycle = 0; cycle < 10; cycle++) {
    const slice = picksA.slice(cycle * 100, (cycle + 1) * 100)
    assert.strictEqual(new Set(slice).size, 100, `Cycle ${cycle + 1} did not cover all 100 unique items`)
  }

  // 2) Two different chats keep separate histories
  const seenB = new Set()
  for (let i = 0; i < 100; i++) seenB.add(norepeat.pick('testcmd', chatB, items))
  assert.strictEqual(seenB.size, 100, 'Chat B must have its own independent shuffle bag')

  // 3) State survives flush & reload from DATA_DIR/norepeat.json
  const beforeReload = []
  for (let i = 0; i < 10; i++) beforeReload.push(norepeat.pick('persistcmd', chatA, items))
  norepeat.flush()
  const persistedPath = path.join(tmpDir, 'norepeat.json')
  assert.strictEqual(fs.existsSync(persistedPath), true, 'norepeat.json must exist in DATA_DIR')
  const rawJson = fs.readFileSync(persistedPath, 'utf8')
  assert.strictEqual(rawJson.includes('item_0'), false, 'norepeat.json must save only indexes, not item text')

  norepeat._reloadForTest()
  const afterReload = norepeat.pick('persistcmd', chatA, items)
  assert.strictEqual(beforeReload.includes(afterReload), false, 'Reloaded bag must not repeat recent items')

  // 4) Batch 1 content JSONs all have >= 100 unique items
  for (const name of ['lateefa', 'jokes', 'dadjokeur', 'roast', 'truth', 'dare', 'pickupline', 'riddleur', 'motivasi', 'scifact']) {
    const arr = norepeat.loadContent(name)
    assert.ok(arr.length >= 100, `${name}.json must have >= 100 items, got ${arr.length}`)
  }

  console.log('PASS: norepeat.test.js (1000 picks gap>=10, full 100-item cycles, separate chats, DATA_DIR persistence, 10x100 content JSONs)')
})().catch((err) => {
  console.error('FAIL: norepeat.test.js ->', err)
  process.exitCode = 1
}).finally(() => {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch {}
})
