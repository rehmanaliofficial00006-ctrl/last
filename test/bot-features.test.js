'use strict'
process.env.OWNER_NUMBER = process.env.OWNER_NUMBER || '923001112223'
const assert = require('assert')
const fs = require('fs')
const os = require('os')
const path = require('path')

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-feat-test-'))
process.env.DATA_DIR = tmpDir

const phishguard = require('../lib/phishguard.js')
const autoposter = require('../lib/autoposter.js')

;(async () => {
  // 1) PhishGuard heuristic + group mode store
  const safe = phishguard.heuristicCheck('https://example.com/about')
  assert.strictEqual(safe.risk, 'low')

  const bad = phishguard.heuristicCheck('http://192.0.2.5/login-verify-bank-claim.tk')
  assert.strictEqual(bad.risk, 'high')
  assert.ok(bad.flags.length >= 3)

  const gid = '120363000000000001@g.us'
  assert.strictEqual(phishguard.getMode(gid), 'off')
  assert.strictEqual(phishguard.setMode(gid, 'delete'), 'delete')
  assert.strictEqual(phishguard.getMode(gid), 'delete')
  assert.strictEqual(phishguard.setMode(gid, 'off'), 'off')

  // 2) Auto-Poster job validation & CRUD
  assert.strictEqual(autoposter.validTime('06:30'), true)
  assert.strictEqual(autoposter.validTime('25:99'), false)

  const badJob = autoposter.addJob({ type: 'invalid', time: '06:00', targetJid: gid })
  assert.strictEqual(badJob.ok, false)

  const okJob = autoposter.addJob({ type: 'hadith', time: '06:00', targetJid: gid, args: 'bukhari' })
  assert.strictEqual(okJob.ok, true)
  assert.strictEqual(autoposter.listJobs().jobs.length, 1)

  const customJob = autoposter.addJob({ type: 'custom', time: '21:00', targetJid: gid, args: 'Hello test!' })
  assert.strictEqual(customJob.ok, true)

  let sent = null
  const mockSock = { sendMessage: async (to, msg) => { sent = { to, msg } } }
  await autoposter.runJobNow(mockSock, customJob.job.id)
  assert.strictEqual(sent.to, gid)
  assert.strictEqual(sent.msg.text, 'Hello test!')

  assert.strictEqual(autoposter.removeJob(okJob.job.id), true)
  assert.strictEqual(autoposter.removeJob(customJob.job.id), true)
  assert.strictEqual(autoposter.listJobs().jobs.length, 0)

  // 3) All new plugins export valid command arrays & run functions
  for (const rel of [
    '../plugins/group/antiphish.js',
    '../plugins/owner/autoposter.js',
    '../plugins/zapi/ytsum.js',
    '../plugins/zapi/ocrtr.js',
    '../plugins/zapi/myslot.js',
    '../plugins/zapi/askai.js'
  ]) {
    const mod = require(rel)
    assert.ok(mod && Array.isArray(mod.command) && mod.command.length > 0, `Invalid command export in ${rel}`)
    assert.strictEqual(typeof mod.run, 'function', `Missing run() in ${rel}`)
  }

  console.log('PASS: bot-features.test.js (phishguard, autoposter, ytsum, ocrtr, myslot, askai/voiceai)')
})().catch((err) => {
  console.error('FAIL: bot-features.test.js ->', err)
  process.exitCode = 1
}).finally(() => {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch {}
})
