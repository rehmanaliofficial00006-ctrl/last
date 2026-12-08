'use strict'
const assert = require('assert')
const fs = require('fs')
const os = require('os')
const path = require('path')

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'phase7-test-'))
process.env.DATA_DIR = tmpDir
process.env.OWNER_NUMBER = '923001112223'

const cmdstats = require('../lib/cmdstats.js')
const groupset = require('../lib/groupset.js')
const ratelimit = require('../lib/ratelimit.js')
const backup = require('../lib/backup.js')
const owneralert = require('../lib/owneralert.js')
const userlang = require('../lib/userlang.js')

;(async () => {
  // 1) Command health: 10 failures within 1h triggers auto-disable callback
  let disabledCmd = null
  for (let i = 1; i <= 10; i++) {
    cmdstats.recordFailure('broken_cmd', new Error(`fail #${i}`), {
      onAutoDisable: (c) => { disabledCmd = c }
    })
  }
  assert.strictEqual(disabledCmd, 'broken_cmd', 'Should auto-disable after 10 failures in 1 hour')
  const top = cmdstats.topFailing(5)
  assert.ok(top.some((x) => x.cmd === 'broken_cmd' && x.fail === 10 && x.autoDisabled))
  cmdstats.resetFailures('broken_cmd')
  assert.strictEqual(cmdstats.topFailing(5).find((x) => x.cmd === 'broken_cmd').autoDisabled, false)

  // 2) Per-group settings (.groupset)
  const gid = '120363000012345678@g.us'
  assert.strictEqual(groupset.isCategoryBlocked(gid, 'game'), false)
  groupset.setGroupFeature(gid, 'game', false)
  assert.strictEqual(groupset.isCategoryBlocked(gid, 'game'), true)
  assert.strictEqual(groupset.isCategoryBlocked(gid, 'ai'), false)
  groupset.setGroupFeature(gid, 'game', true)
  assert.strictEqual(groupset.isCategoryBlocked(gid, 'game'), false)

  // 3) Anti-ban rate limit (8/30s per user, owner exempt, notify once then silent)
  ratelimit.reset()
  const userJid = '923111111111@s.whatsapp.net'
  for (let i = 0; i < ratelimit.USER_POINTS; i++) {
    const r = await ratelimit.check({ sender: userJid, from: userJid, isGroup: false, isOwner: false })
    assert.strictEqual(r.allowed, true)
  }
  const hit1 = await ratelimit.check({ sender: userJid, from: userJid, isGroup: false, isOwner: false })
  assert.strictEqual(hit1.allowed, false)
  assert.strictEqual(hit1.notify, true, 'First rate-limit hit should notify once')
  const hit2 = await ratelimit.check({ sender: userJid, from: userJid, isGroup: false, isOwner: false })
  assert.strictEqual(hit2.allowed, false)
  assert.strictEqual(hit2.notify, false, 'Subsequent hits in same window must stay silent')
  const ownerHit = await ratelimit.check({ sender: '923001112223@s.whatsapp.net', from: userJid, isGroup: false, isOwner: true })
  assert.strictEqual(ownerHit.allowed, true, 'Owner must be exempt from rate limit')

  // 4) Backup validation & restore
  const badCheck = backup.validateBackup({ files: { '../evil.json': {} } })
  assert.strictEqual(badCheck.ok, false, 'Invalid/path-traversal backup must fail validation')
  const goodBundle = { exportedAt: new Date().toISOString(), files: { 'users.json': { '92300': { exp: 5 } } } }
  const goodCheck = backup.validateBackup(goodBundle)
  assert.strictEqual(goodCheck.ok, true)
  const restored = backup.restoreBackup(goodBundle)
  assert.strictEqual(restored.ok, true)
  assert.deepStrictEqual(restored.restored, ['users.json'])

  // 5) Owner alert throttle (max 1 per type per 10 min)
  owneralert._resetThrottle()
  const sentMsgs = []
  global.sock = { user: { id: '923001112223:1@s.whatsapp.net' }, sendMessage: async (to, c) => { sentMsgs.push([to, c.text]) } }
  const a1 = await owneralert.notify('reconnect', 'Reconnected', 'Bot online')
  const a2 = await owneralert.notify('reconnect', 'Reconnected', 'Bot online again')
  assert.strictEqual(a1.ok, true)
  assert.strictEqual(a2.throttled, true)
  assert.strictEqual(sentMsgs.length, 1)
  delete global.sock

  // 6) Per-user language switch (.lang ur / .lang en)
  assert.strictEqual(userlang.get(userJid), 'ur')
  userlang.set(userJid, 'en')
  assert.strictEqual(userlang.get(userJid), 'en')
  userlang.set(userJid, 'ur')
  assert.strictEqual(userlang.get(userJid), 'ur')

  console.log('PASS: phase7-features.test.js (cmdstats health, groupset, ratelimit, backup restore, owneralert, userlang)')
})().catch((err) => {
  console.error('FAIL: phase7-features.test.js ->', err)
  process.exitCode = 1
}).finally(() => {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch {}
})
