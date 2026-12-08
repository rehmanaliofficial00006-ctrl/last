// cr: Abdul MD
// lib/groupset.js — Per-group feature category toggles (game, ai, downloader, sticker)
'use strict'
const { createStore } = require('./store')
const ALLOWED = ['game', 'ai', 'downloader', 'sticker']
const ALIASES = { game: 'game', games: 'game', rpg: 'game', ai: 'ai', downloader: 'downloader', dl: 'downloader', download: 'downloader', sticker: 'sticker', stiker: 'sticker' }
const store = createStore('groupset', { groups: {} })
const canonicalFeature = (raw) => ALIASES[String(raw || '').trim().toLowerCase()] || null
function getGroupSettings(groupJid) {
  const g = (store.data.groups && store.data.groups[groupJid]) || {}
  return { game: g.game !== false, ai: g.ai !== false, downloader: g.downloader !== false, sticker: g.sticker !== false }
}
function setGroupFeature(groupJid, feature, enabled) {
  const feat = canonicalFeature(feature)
  if (!feat) return null
  store.data.groups = store.data.groups || {}
  store.data.groups[groupJid] = { ...getGroupSettings(groupJid), [feat]: !!enabled }
  store.save()
  return store.data.groups[groupJid]
}
function isCategoryBlocked(groupJid, category) {
  if (!groupJid) return false
  const feat = canonicalFeature(category)
  return feat ? getGroupSettings(groupJid)[feat] === false : false
}
module.exports = { ALLOWED, canonicalFeature, getGroupSettings, setGroupFeature, isCategoryBlocked }
