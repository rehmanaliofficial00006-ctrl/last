// cr: Abdul MD
'use strict'
const { createStore } = require('./store')
const { userOf } = require('./utils')
const store = createStore('userlang', { users: {} })
function get(jid) {
  const id = userOf(jid)
  const saved = id && store.data.users ? store.data.users[id] : null
  if (saved === 'en' || saved === 'ur') return saved
  return String(global.lang || 'ur').toLowerCase() === 'en' ? 'en' : 'ur'
}
function set(jid, lang) {
  const l = String(lang || '').trim().toLowerCase()
  if (l !== 'ur' && l !== 'en') return null
  const id = userOf(jid)
  if (!id) return null
  store.data.users = store.data.users || {}
  store.data.users[id] = l
  store.save()
  return l
}
module.exports = { get, set }
