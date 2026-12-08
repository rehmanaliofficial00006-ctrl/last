'use strict'
const assert = require('assert')
const fs = require('fs')
const os = require('os')
const path = require('path')

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voicetranscribe-test-'))
process.env.DATA_DIR = tmpDir
process.env.OWNER_NUMBER = '923001112223'

const voiceai = require('../lib/voiceai.js')
const hook = require('../plugins/system/voicetranscribe-hook.js')
const plugin = require('../plugins/ai/voiceai.js')

;(async () => {
  // 1) Trigger regex matches "voice transcribe" and ".voice transcribe", ignores normal chat
  assert.strictEqual(hook.matchesTrigger('voice transcribe'), true)
  assert.strictEqual(hook.matchesTrigger('.voice transcribe'), true)
  assert.strictEqual(hook.matchesTrigger('  VOICE   TRANSCRIBE  '), true)
  assert.strictEqual(hook.matchesTrigger('hello voice transcribe please'), false)
  assert.strictEqual(hook.matchesTrigger('.voice'), false)

  // 2) unwrapAudio handles quoted normal voice note and quoted view-once voice note
  const quotedVoiceMsg = {
    message: {
      extendedTextMessage: {
        text: 'voice transcribe',
        contextInfo: {
          quotedMessage: { audioMessage: { mimetype: 'audio/ogg; codecs=opus', ptt: true } }
        }
      }
    }
  }
  const meta1 = voiceai.unwrapAudioMeta(quotedVoiceMsg)
  assert.ok(meta1 && meta1.kind === 'audio')

  const quotedViewOnceVoice = {
    message: {
      extendedTextMessage: {
        text: '.voicetranscribe',
        contextInfo: {
          quotedMessage: {
            viewOnceMessageV2: {
              message: { audioMessage: { mimetype: 'audio/ogg', ptt: true } }
            }
          }
        }
      }
    }
  }
  const meta2 = voiceai.unwrapAudioMeta(quotedViewOnceVoice)
  assert.ok(meta2 && meta2.kind === 'audio')

  // 3) parseDualJson + formatDualReply output clean Roman Urdu + English
  const parsed = voiceai.parseDualJson('```json\n{"roman_urdu":"Assalam-o-Alaikum bhai, kaise ho?","english":"Peace be upon you brother, how are you?"}\n```')
  assert.strictEqual(parsed.roman_urdu, 'Assalam-o-Alaikum bhai, kaise ho?')
  assert.strictEqual(parsed.english, 'Peace be upon you brother, how are you?')

  const formatted = voiceai.formatDualReply(parsed)
  assert.ok(formatted.includes('Roman Urdu:'))
  assert.ok(formatted.includes('English:'))
  assert.ok(formatted.includes('Assalam-o-Alaikum bhai'))
  assert.ok(formatted.includes('Peace be upon you brother'))

  // 4) Plugin exports voicetranscribe & vt triggers
  assert.ok(plugin.command.includes('voicetranscribe'))
  assert.ok(plugin.command.includes('vt'))
  assert.ok(plugin.command.includes('transcribe'))

  console.log('PASS: voicetranscribe.test.js (trigger match, quoted/view-once audio unwrap, Roman Urdu + English formatting)')
})().catch((err) => {
  console.error('FAIL: voicetranscribe.test.js ->', err)
  process.exitCode = 1
}).finally(() => {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch {}
})
