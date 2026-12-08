'use strict'
const assert = require('assert')
const fs = require('fs')
const os = require('os')
const path = require('path')

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'phase23-core-'))
process.env.DATA_DIR = tmpDir
process.env.OWNER_NUMBER = '923001112223'

const utils = require('../lib/utils.js')
const atomic = require('../lib/atomicjson.js')
const quiz = require('../lib/adapter/quiz.js')
const hangman = require('../lib/hangman.js')
const safefetch = require('../lib/safefetch.js')

;(async () => {
  // 1) LID + participantAlt group admin resolution
  const mockSock = {
    user: { id: '923009998887:1@s.whatsapp.net', lid: '555000@lid' },
    groupMetadata: async () => ({
      id: '120363000001@g.us',
      subject: 'LID Test Group',
      participants: [
        { id: '555000@lid', phoneNumber: '923009998887@s.whatsapp.net', admin: 'admin' },
        { id: '999111@lid', phoneNumber: '923112223334@s.whatsapp.net', admin: 'admin' },
        { id: '888222@lid', phoneNumber: '923223334445@s.whatsapp.net', admin: null }
      ]
    })
  }
  const lidMsg = { key: { remoteJid: '120363000001@g.us', participant: '999111@lid', participantAlt: '923112223334@s.whatsapp.net' } }
  const infoAdmin = await utils.getGroupInfo(mockSock, '120363000001@g.us', '923112223334@s.whatsapp.net', lidMsg)
  assert.strictEqual(infoAdmin.isAdmin, true, 'LID admin must be detected')
  assert.strictEqual(infoAdmin.isBotAdmin, true, 'LID bot admin must be detected')
  assert.strictEqual(infoAdmin.canonicalId, '923112223334', 'Canonical ID should normalize to PN')

  const memberMsg = { key: { remoteJid: '120363000001@g.us', participant: '888222@lid', participantAlt: '923223334445@s.whatsapp.net' } }
  const infoMember = await utils.getGroupInfo(mockSock, '120363000001@g.us', '888222@lid', memberMsg)
  assert.strictEqual(infoMember.isAdmin, false)
  assert.strictEqual(infoMember.canonicalId, '923223334445')

  // 2) Atomic JSON writes under DATA_DIR
  const dbPath = atomic.resolveDbPath('atomic-test.json')
  assert.ok(dbPath.startsWith(tmpDir), 'resolveDbPath must live under DATA_DIR')
  atomic.writeJsonAtomicSync(dbPath, { ok: true, n: 42 }, 2)
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(dbPath, 'utf8')), { ok: true, n: 42 })

  // 3) Phase 3 quiz dataset path resolution
  const f100 = quiz.load('family100')
  assert.ok(Array.isArray(f100) && f100.length > 0, 'family100.json must load from lib/adapter/data/')
  const tg = quiz.load('tebakgambar')
  assert.ok(Array.isArray(tg) && tg.length > 0, 'tebakgambar.json must load from lib/adapter/data/')

  // 4) Hangman always returns lowercase solvable words
  for (let i = 0; i < 30; i++) {
    const { word } = hangman.randomWord()
    assert.strictEqual(word, word.toLowerCase(), `Hangman word must be lowercase: ${word}`)
  }

  // 5) safefetch module exports
  assert.strictEqual(typeof safefetch.safeFetch, 'function')
  assert.strictEqual(typeof safefetch.fetchWithFallback, 'function')

  console.log('PASS: phase23-core.test.js (LID getGroupInfo, atomic DATA_DIR writes, quiz data, hangman, safefetch)')
})().catch((err) => {
  console.error('FAIL: phase23-core.test.js ->', err)
  process.exitCode = 1
}).finally(() => {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch {}
})
