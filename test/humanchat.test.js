'use strict'
process.env.OWNER_NUMBER = process.env.OWNER_NUMBER || '923001112223'
const assert = require('assert')
const fs = require('fs')
const os = require('os')
const path = require('path')

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'humanchat-test-'))
process.env.DATA_DIR = tmpDir

const humanchat = require('../lib/humanchat.js')
const plugin = require('../plugins/ai/humanchat.js')

;(async () => {
  // 1) Observe 8 messages (including a .command that must be skipped) and verify strictly last 5 previous messages
  const dm = '923001112233@s.whatsapp.net'
  for (let i = 1; i <= 7; i++) {
    humanchat.observeMessage({
      from: dm,
      sender: dm,
      pushName: 'Ali',
      body: `bhai msg ${i} kya scene hai`,
      isGroup: false,
      fromMe: i % 2 === 0,
      id: `m${i}`
    })
  }
  humanchat.observeMessage({ from: dm, sender: dm, pushName: 'Ali', body: '.menu', isGroup: false, fromMe: false, id: 'cmd1' })
  humanchat.observeMessage({ from: dm, sender: dm, pushName: 'Ali', body: 'aaj raat game khelein?', isGroup: false, fromMe: false, id: 'm8' })

  const prev5 = humanchat.getPreviousMessages(dm, 'm8', 5)
  assert.strictEqual(prev5.length, 5, 'Should return exactly 5 previous messages')
  assert.deepStrictEqual(prev5.map((m) => m.id), ['m3', 'm4', 'm5', 'm6', 'm7'])

  // 2) Language, tone & behavior detection
  const aRoman = humanchat.analyzeContext(prev5, 'haha yaar aaj pubg lagate hain 😂', false)
  assert.strictEqual(aRoman.language, 'Roman Urdu')
  assert.strictEqual(aRoman.tone, 'humorous_playful')
  assert.strictEqual(aRoman.usesEmojis, true)

  const aEng = humanchat.analyzeContext(
    [{ fromMe: false, name: 'Client', text: 'Hello sir, please share the update when convenient.' }],
    'Thank you for your time sir.',
    false
  )
  assert.strictEqual(aEng.language, 'English')
  assert.strictEqual(aEng.tone, 'formal_respectful')

  const aUr = humanchat.analyzeContext(
    [{ fromMe: false, name: 'Dost', text: 'السلام علیکم کیسے ہیں آپ' }],
    'سب خیریت ہے؟',
    false
  )
  assert.strictEqual(aUr.language, 'Urdu (Arabic script)')

  const aSad = humanchat.analyzeContext(
    [{ fromMe: false, name: 'Hamza', text: 'yaar aaj bohot udaas hoon' }],
    'dil kharab ho raha hai 😔',
    false
  )
  assert.strictEqual(aSad.tone, 'emotional_supportive')

  // 3) Prompt construction includes 5 previous messages & human rules
  const built = humanchat.buildHumanPrompt({
    prevMessages: prev5,
    currentText: 'aaj raat game khelein?',
    senderName: 'Ali',
    isGroup: false,
    botName: 'Rehman'
  })
  assert.ok(built.prompt.includes('Previous 5 messages in this chat:'))
  assert.ok(built.prompt.includes('bhai msg 3 kya scene hai'))
  assert.ok(built.prompt.includes('bhai msg 7 kya scene hai'))
  assert.ok(built.system.includes('NEVER mention being an AI'))

  // 4) Reply sanitizer
  assert.strictEqual(humanchat.sanitizeHumanReply('"Me: haan bhai zaroor!"'), 'haan bhai zaroor!')

  // 5) Enable/Disable, Ignore & Group Mode toggles
  assert.strictEqual(humanchat.isEnabledForChat(dm, false), false)
  humanchat.setDmAll(true)
  assert.strictEqual(humanchat.isEnabledForChat(dm, false), true)
  humanchat.setIgnored(dm, true)
  assert.strictEqual(humanchat.isIgnored(dm, dm), true)
  humanchat.setIgnored(dm, false)
  assert.strictEqual(humanchat.isIgnored(dm, dm), false)
  assert.strictEqual(humanchat.setGroupMode('smart'), 'smart')
  assert.strictEqual(humanchat.setGroupMode('invalid'), null)

  // 6) Plugin exports check
  assert.ok(Array.isArray(plugin.command) && plugin.command.includes('humanchat'))
  assert.strictEqual(typeof plugin.run, 'function')

  console.log('PASS: humanchat.test.js (5-message context, tone/behavior/language detection, prompt, toggles, plugin)')
})().catch((err) => {
  console.error('FAIL: humanchat.test.js ->', err)
  process.exitCode = 1
}).finally(() => {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch {}
})
