// cr: Abdul MD
// Lightweight global.db compatibility shim with atomic writes & resolveDataPath()
'use strict'
const fs = require('fs')
const { resolveDbPath, writeJsonAtomicSync } = require('../atomicjson')
const FILE = resolveDbPath('haimiya2', 'db.json')

function load() {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')) } catch { return { users: {}, chats: {}, settings: {}, cap: {} } }
}
function ensure() {
  if (!global.db || !global.db.__isHaimiyaShim) {
    const data = load()
    const writeSync = () => {
      try { writeJsonAtomicSync(FILE, data) } catch {}
    }
    global.db = {
      __isHaimiyaShim: true,
      data,
      async read() {},
      async write() { writeSync() }
    }
    setInterval(writeSync, 30000).unref?.()
    process.once('exit', writeSync)
  }
  return global.db
}
function ensureUser(jid) {
  const db = ensure()
  if (!db.data.users[jid]) {
    db.data.users[jid] = { exp: 0, limit: 999999, money: 0, level: 0, warn: 0, banned: false, premium: false, registered: true, name: '', afk: -1, afkReason: '' }
  }
  return db.data.users[jid]
}
function ensureChat(jid) {
  const db = ensure()
  if (!db.data.chats[jid]) db.data.chats[jid] = { isBanned: false, welcome: true, sWelcome: '', sBye: '' }
  return db.data.chats[jid]
}
module.exports = { ensure, ensureUser, ensureChat }
