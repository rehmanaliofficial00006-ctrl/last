// cr: Abdul MD
'use strict'
const fs = require('fs')
const { userOf } = require('./utils')
const { resolveDbPath, writeJsonAtomicSync } = require('./atomicjson')

const file = resolveDbPath('users.json')

let users = {}
try {
  users = JSON.parse(fs.readFileSync(file, 'utf8'))
} catch {}

let timer = null
let dirty = false

function flush() {
  clearTimeout(timer)
  timer = null
  if (!dirty) return
  dirty = false
  try {
    writeJsonAtomicSync(file, users, 2)
  } catch (err) {
    console.log('[DB] nakaam save kar raha hai:', err.message)
  }
}

function save() {
  dirty = true
  clearTimeout(timer)
  timer = setTimeout(flush, 2000)
  if (timer.unref) timer.unref()
}

process.once('exit', flush)

// EXP jo needed ke liye up se level ye
const expNeeded = (level) => 100000 * (level + 1)

function getUser(jid) {
  const id = userOf(jid)
  if (!users[id]) {
    users[id] = { name: '', exp: 0, level: 0, money: 100000, bank: 0, limit: 50 }
    save()
  }
  return users[id]
}

function addExp(jid, amount) {
  const u = getUser(jid)
  u.exp += amount
  while (u.exp >= expNeeded(u.level)) {
    u.exp -= expNeeded(u.level)
    u.level++
  }
  save()
  return u
}

const countUsers = () => Object.keys(users).length

// Board rank: by = 'money' (money + bank) ya 'level'
function topUsers(by = 'money', n = 10) {
  const list = Object.entries(users).map(([id, u]) => ({ id, ...u }))
  const score = (u) => (by === 'level' ? u.level * 1e12 + u.exp : u.money + u.bank)
  return list.sort((a, b) => score(b) - score(a)).slice(0, n)
}

const all = () => users

module.exports = { getUser, addExp, expNeeded, countUsers, topUsers, save, flush, all }
