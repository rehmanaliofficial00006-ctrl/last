'use strict'
const assert = require('assert')
const fs = require('fs')
const os = require('os')
const path = require('path')

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'channel-test-'))
process.env.DATA_DIR = tmpDir
process.env.OWNER_NUMBER = '923001112223'

const ch = require('../lib/channelctx.js')
const modernmenu = require('../lib/modernmenu.js')

;(async () => {
  ch._reloadForTest()

  // 1) Validation checks
  assert.strictEqual(ch.validateChannel({ name: '', link: 'https://whatsapp.com/channel/0029Vb7JOvhEwEjnQgO8Ui3d', jid: '120363424132521336@newsletter' }).ok, false)
  assert.strictEqual(ch.validateChannel({ name: 'A'.repeat(61), link: 'https://whatsapp.com/channel/0029Vb7JOvhEwEjnQgO8Ui3d', jid: '120363424132521336@newsletter' }).ok, false)
  assert.strictEqual(ch.validateChannel({ name: 'Bad Link', link: 'https://example.com/channel/123', jid: '120363424132521336@newsletter' }).ok, false)
  assert.strictEqual(ch.validateChannel({ name: 'Bad JID', link: 'https://whatsapp.com/channel/0029Vb7JOvhEwEjnQgO8Ui3d', jid: 'abc@s.whatsapp.net' }).ok, false)
  assert.strictEqual(ch.validateChannel({ name: 'Abdul MD Official', link: 'https://whatsapp.com/channel/0029Vb7JOvhEwEjnQgO8Ui3d', jid: '120363424132521336@newsletter' }).ok, true)

  // 2) Add & set default
  const added = ch.addChannel({
    name: 'Abdul MD Updates',
    link: 'https://whatsapp.com/channel/0029VbTestCode123456',
    jid: '120363999888777666@newsletter',
    isDefault: true
  })
  assert.strictEqual(added.ok, true)
  assert.strictEqual(ch.getDefaultChannel().jid, '120363999888777666@newsletter')

  // 3) channelContext() with toggles ON / OFF and menu vs all scope
  ch.updateToggles({ showMenuButton: true, showForwardLabel: true, labelScope: 'menu' })
  const menuCtx = ch.channelContext({ mentionedJid: ['123@s.whatsapp.net'] }, { isMenu: true })
  assert.strictEqual(menuCtx.isForwarded, true)
  assert.strictEqual(menuCtx.forwardingScore, 1)
  assert.strictEqual(menuCtx.forwardedNewsletterMessageInfo.newsletterJid, '120363999888777666@newsletter')
  assert.strictEqual(menuCtx.forwardedNewsletterMessageInfo.newsletterName, 'Abdul MD Updates')
  assert.deepStrictEqual(menuCtx.mentionedJid, ['123@s.whatsapp.net'])

  // Non-menu reply when labelScope='menu' must NOT attach forwardedNewsletterMessageInfo
  const replyCtxMenuOnly = ch.channelContext({ mentionedJid: [] }, { isMenu: false })
  assert.strictEqual(replyCtxMenuOnly.isForwarded, undefined)

  // Non-menu reply when labelScope='all' MUST attach forwardedNewsletterMessageInfo
  ch.updateToggles({ labelScope: 'all' })
  const replyCtxAll = ch.channelContext({ mentionedJid: [] }, { isMenu: false })
  assert.strictEqual(replyCtxAll.isForwarded, true)

  // Toggle label OFF -> returns only extra
  ch.updateToggles({ showForwardLabel: false })
  const ctxOff = ch.channelContext({ mentionedJid: [] }, { isMenu: true })
  assert.strictEqual(ctxOff.isForwarded, undefined)

  // 4) Menu includes cta_url button when showMenuButton=true and omits when false
  ch.updateToggles({ showMenuButton: true })
  const btnsOn = modernmenu.buildMainMenuButtons()
  const cta = btnsOn.find((b) => b.name === 'cta_url')
  assert.ok(cta, 'Expected cta_url View Channel button when enabled')
  const ctaParams = JSON.parse(cta.buttonParamsJson)
  assert.strictEqual(ctaParams.display_text, '📢 View Channel')
  assert.strictEqual(ctaParams.url, 'https://whatsapp.com/channel/0029VbTestCode123456')
  assert.strictEqual(ctaParams.merchant_url, 'https://whatsapp.com/channel/0029VbTestCode123456')

  ch.updateToggles({ showMenuButton: false })
  const btnsOff = modernmenu.buildMainMenuButtons()
  assert.strictEqual(btnsOff.some((b) => b.name === 'cta_url'), false, 'cta_url must be omitted when disabled')

  console.log('PASS: channel.test.js (validation, channelContext ON/OFF & scope, View Channel cta_url button)')
})().catch((err) => {
  console.error('FAIL: channel.test.js ->', err)
  process.exitCode = 1
}).finally(() => {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch {}
})
