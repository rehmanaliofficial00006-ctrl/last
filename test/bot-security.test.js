'use strict'
const assert = require('assert')
const safeurl = require('../lib/safeurl.js')
const sharpguard = require('../lib/sharpguard.js')

;(async () => {
  // 1) SSRF IPv4 & IPv6 checks
  const blocked = [
    '127.0.0.1', '10.0.0.1', '169.254.169.254', '192.168.1.1',
    '::1', '::', '::127.0.0.1', '::ffff:127.0.0.1', '::ffff:7f00:1',
    '2002:7f00:1::', '2002:0a00:1::', 'fe80::1', 'fe81::1', 'fc00::1',
    'fd12::1', 'ff02::1', '64:ff9b::127.0.0.1', '2001:0::1'
  ]
  for (const ip of blocked) {
    assert.strictEqual(safeurl.privateIp(ip), true, `Expected privateIp(${ip}) === true`)
  }
  assert.strictEqual(safeurl.privateIp('8.8.8.8'), false)
  assert.strictEqual(safeurl.privateIp('2606:4700:4700::1111'), false)

  for (const badUrl of [
    'http://127.0.0.1:8080/secret',
    'http://[::127.0.0.1]/',
    'http://[2002:7f00:1::]/',
    'http://[::ffff:7f00:1]/',
    'http://localhost/admin',
    'file:///etc/passwd'
  ]) {
    let failed = false
    try { await safeurl.assertPublicUrl(badUrl) } catch { failed = true }
    assert.strictEqual(failed, true, `Expected assertPublicUrl to reject ${badUrl}`)
  }

  // 2) awesome-phonenumber CJS shim
  sharpguard.install()
  const PhoneNum = require('awesome-phonenumber')
  const r1 = PhoneNum('+923001112223')
  assert.strictEqual(r1.isValid(), true)
  assert.ok(r1.getNumber('international').startsWith('+92'))
  assert.strictEqual(r1.getRegionCode('mobile'), 'PK')
  const r2 = PhoneNum.parsePhoneNumber('+923001112223')
  assert.strictEqual(r2.valid, true)
  assert.ok(r2.number.international.startsWith('+92'))

  console.log('PASS: bot-security.test.js (SSRF IPv4/IPv6 + awesome-phonenumber CJS shim)')
})().catch((err) => {
  console.error('FAIL: bot-security.test.js ->', err)
  process.exit(1)
})
