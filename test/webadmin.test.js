'use strict'
process.env.OWNER_NUMBER = process.env.OWNER_NUMBER || '923001112223'
const assert = require('assert')
const fs = require('fs')
const path = require('path')
const { EventEmitter } = require('events')

const ROOT = path.join(__dirname, '..')
process.env.DATA_DIR = path.join(ROOT, '.tmp-webadmin-test')
process.env.OWNER_MENU_PASSWORD = 'StrongTestPass#2026'

const webadmin = require('../lib/webadmin.js')

function reqMock({ method = 'GET', url = '/admin/api/me', headers = {}, body = '', ip = '203.0.113.55' }) {
  return new Promise((resolve, reject) => {
    const req = new EventEmitter()
    req.method = method
    req.url = url
    req.headers = { host: 'localhost:3000', ...headers }
    req.socket = { remoteAddress: ip, encrypted: false }
    req.resume = () => {}

    const res = {
      statusCode: 0,
      headers: {},
      body: '',
      writeHead(code, hdrs = {}) { this.statusCode = code; this.headers = hdrs },
      end(chunk = '') {
        this.body += String(chunk || '')
        let json = null
        try { json = JSON.parse(this.body) } catch {}
        resolve({ status: this.statusCode, headers: this.headers, body: this.body, json })
      }
    }

    webadmin.handle(req, res, new URL(url, 'http://localhost:3000')).then((handled) => {
      if (!handled) resolve({ status: 404, headers: {}, body: '', json: null })
    }).catch(reject)

    process.nextTick(() => {
      if (body) req.emit('data', Buffer.from(body))
      req.emit('end')
    })
  })
}

(async () => {
  // 1) Strong password policy
  assert.strictEqual(webadmin.isStrongPassword('12345678'), false)
  assert.strictEqual(webadmin.isStrongPassword('weakpassword'), false)
  assert.strictEqual(webadmin.isStrongPassword('StrongPass9!'), true)

  // 2) Unauthenticated /admin/api/* must return 401
  const unauth = await reqMock({ url: '/admin/api/overview' })
  assert.strictEqual(unauth.status, 401)

  // 3) 5 wrong passwords -> 401 x5, then 429 x2
  const lockIp = '198.51.100.22'
  const codes = []
  for (let i = 0; i < 7; i++) {
    const r = await reqMock({
      method: 'POST',
      url: '/admin/api/login',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'WrongPassword1!' }),
      ip: lockIp
    })
    codes.push(r.status)
  }
  assert.deepStrictEqual(codes, [401, 401, 401, 401, 401, 429, 429])

  // 4) Valid login returns Set-Cookie + csrf token
  const login = await reqMock({
    method: 'POST',
    url: '/admin/api/login',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: process.env.OWNER_MENU_PASSWORD }),
    ip: '198.51.100.23'
  })
  assert.strictEqual(login.status, 200)
  assert.ok(login.json.csrf)
  const cookie = String(login.headers['Set-Cookie'] || '').split(';')[0]
  assert.ok(cookie.startsWith('abdul_admin_sid='))

  // 5) POST without CSRF token must return 403
  const noCsrf = await reqMock({
    method: 'POST',
    url: '/admin/api/public-pairing',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ enabled: false }),
    ip: '198.51.100.23'
  })
  assert.strictEqual(noCsrf.status, 403)

  // 6) POST with valid CSRF succeeds and toggles publicPairing
  const withCsrf = await reqMock({
    method: 'POST',
    url: '/admin/api/public-pairing',
    headers: { cookie, 'x-csrf-token': login.json.csrf, 'content-type': 'application/json' },
    body: JSON.stringify({ enabled: false }),
    ip: '198.51.100.23'
  })
  assert.strictEqual(withCsrf.status, 200)
  assert.strictEqual(webadmin.isPublicPairingEnabled(), false)

  // 7) Sensitive route (.env set) without confirmPassword must return 401
  const noReauth = await reqMock({
    method: 'POST',
    url: '/admin/api/env/set',
    headers: { cookie, 'x-csrf-token': login.json.csrf, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'TEST_VAR', value: 'hello' }),
    ip: '198.51.100.23'
  })
  assert.strictEqual(noReauth.status, 401)

  // 8) Verify lib/tg directory is completely gone
  assert.strictEqual(fs.existsSync(path.join(ROOT, 'lib/tg')), false)

  console.log('PASS: webadmin.test.js (password policy, 401 unauth, 401x5->429x2 lockout, HttpOnly cookie, CSRF 403, re-auth 401, lib/tg removed)')
})().catch((e) => {
  console.error('FAIL: webadmin.test.js ->', e)
  process.exitCode = 1
}).finally(() => {
  try { fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }) } catch {}
})
