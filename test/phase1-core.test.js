'use strict'
const assert = require('assert')
const cp = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')

const ROOT = path.join(__dirname, '..')
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'phase1-core-'))
process.env.DATA_DIR = tmpDir
process.env.OWNER_NUMBER = '923001112223'

;(async () => {
  // 1) package.json version pinning check
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  for (const section of ['dependencies', 'optionalDependencies', 'devDependencies']) {
    for (const [name, ver] of Object.entries(pkg[section] || {})) {
      const v = String(ver).trim()
      assert.notStrictEqual(v, '*', `Unpinned "*" in ${section}.${name}`)
      assert.notStrictEqual(v, 'latest', `Unpinned "latest" in ${section}.${name}`)
      assert.ok(!v.endsWith('@latest'), `Unpinned "@latest" in ${section}.${name}: ${v}`)
    }
  }
  assert.ok(
    /^npm:@itsliaaa\/baileys@\d+\.\d+\.\d+/.test(pkg.dependencies['@whiskeysockets/baileys']),
    `Baileys must be pinned to an exact @itsliaaa/baileys version, got: ${pkg.dependencies['@whiskeysockets/baileys']}`
  )

  // 2) Missing OWNER_NUMBER must log clear error and exit non-zero
  const envNoOwner = { ...process.env, DATA_DIR: tmpDir }
  delete envNoOwner.OWNER_NUMBER
  const probe = cp.spawnSync(process.execPath, ['-e', 'require("./config.js")'], {
    cwd: ROOT,
    env: envNoOwner,
    encoding: 'utf8'
  })
  assert.notStrictEqual(probe.status, 0, 'config.js must exit non-zero when OWNER_NUMBER is missing')
  assert.ok(/OWNER_NUMBER/i.test((probe.stderr || '') + (probe.stdout || '')), 'Expected clear OWNER_NUMBER error')

  // 3) Valid OWNER_NUMBER + DATA_DIR session resolution
  const config = require('../config.js')
  assert.strictEqual(config.OWNER_NUMBER, '923001112223')
  assert.strictEqual(config.OWNER_JID, '923001112223@s.whatsapp.net')
  assert.strictEqual(config.resolveDataPath(config.sessionDir), path.join(tmpDir, config.sessionDir))

  // 4) Owner gate
  const owners = require('../lib/owners.js')
  assert.strictEqual(owners.isOwner('923001112223@s.whatsapp.net'), true)
  assert.strictEqual(owners.isOwner('923999999999@s.whatsapp.net'), false)

  console.log('PASS: phase1-core.test.js (pinned versions, strict OWNER_NUMBER, DATA_DIR, owner gate)')
})().catch((err) => {
  console.error('FAIL: phase1-core.test.js ->', err)
  process.exitCode = 1
}).finally(() => {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch {}
})
