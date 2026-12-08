// cr: Abdul MD
// lib/channelctx.js — WhatsApp Channel settings (DATA_DIR/channel-settings.json) + channelContext()
'use strict'
const fs = require('fs')
const crypto = require('crypto')
const config = require('../config.js')
const { writeJsonAtomicSync } = require('./atomicjson.js')

const LINK_RE = /^https:\/\/whatsapp\.com\/channel\/[A-Za-z0-9_-]{6,64}\/?$/i
const JID_RE = /^\d+@newsletter$/
const filePath = () => config.resolveDataPath('channel-settings.json')

function validateChannel({ name, link, jid }) {
  const cleanName = String(name || '').trim()
  const cleanLink = String(link || '').trim()
  const cleanJid = String(jid || '').trim()
  if (!cleanName || cleanName.length < 1 || cleanName.length > 60) return { ok: false, error: 'Channel name 1 se 60 characters ke darmiyan hona chahiye.' }
  if (!LINK_RE.test(cleanLink)) return { ok: false, error: 'Channel link https://whatsapp.com/channel/<code> format mein hona chahiye.' }
  if (!JID_RE.test(cleanJid)) return { ok: false, error: 'Newsletter JID <digits>@newsletter format mein hona chahiye.' }
  return { ok: true, value: { name: cleanName, link: cleanLink, jid: cleanJid } }
}

function seedDefaults() {
  const channels = []
  const link = String(global.saluran || config.links?.channel || '').trim()
  const jid = String(global.channel || config.newsletter?.jid || '').trim()
  const name = String(global.channeln || config.newsletter?.name || config.botName || 'Abdul MD').trim().slice(0, 60)
  const v = validateChannel({ name, link, jid })
  if (v.ok) channels.push({ id: 'ch_default', ...v.value, isDefault: true })
  return { version: 1, showMenuButton: true, showForwardLabel: true, labelScope: 'menu', channels }
}

let cache = null, cachePath = ''
function load(force = false) {
  const fp = filePath()
  if (!force && cache && cachePath === fp) return cache
  cachePath = fp
  try {
    if (fs.existsSync(fp)) {
      const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'))
      if (parsed && typeof parsed === 'object') {
        cache = {
          version: 1,
          showMenuButton: parsed.showMenuButton !== false,
          showForwardLabel: parsed.showForwardLabel !== false,
          labelScope: parsed.labelScope === 'all' ? 'all' : 'menu',
          channels: Array.isArray(parsed.channels) ? parsed.channels : []
        }
        return cache
      }
    }
  } catch {}
  cache = seedDefaults()
  try { writeJsonAtomicSync(fp, cache, 2) } catch {}
  return cache
}
const persist = () => writeJsonAtomicSync(filePath(), cache, 2)
const getSettings = () => JSON.parse(JSON.stringify(load()))
function getDefaultChannel() {
  const s = load()
  return s.channels.length ? (s.channels.find((c) => c.isDefault) || s.channels[0]) : null
}
function addChannel({ name, link, jid, isDefault = false }) {
  const v = validateChannel({ name, link, jid })
  if (!v.ok) return v
  const s = load()
  const id = 'ch_' + crypto.randomBytes(4).toString('hex')
  const makeDef = !!isDefault || s.channels.length === 0
  if (makeDef) s.channels.forEach((c) => { c.isDefault = false })
  const entry = { id, ...v.value, isDefault: makeDef }
  s.channels.push(entry)
  persist()
  return { ok: true, channel: entry, settings: getSettings() }
}
function updateChannel(id, patch = {}) {
  const s = load()
  const ch = s.channels.find((c) => c.id === id)
  if (!ch) return { ok: false, error: 'Channel nahi mila.' }
  const v = validateChannel({ name: patch.name ?? ch.name, link: patch.link ?? ch.link, jid: patch.jid ?? ch.jid })
  if (!v.ok) return v
  Object.assign(ch, v.value)
  if (patch.isDefault) s.channels.forEach((c) => { c.isDefault = (c.id === id) })
  persist()
  return { ok: true, channel: ch, settings: getSettings() }
}
function deleteChannel(id) {
  const s = load()
  const idx = s.channels.findIndex((c) => c.id === id)
  if (idx === -1) return { ok: false, error: 'Channel nahi mila.' }
  const wasDef = s.channels[idx].isDefault
  s.channels.splice(idx, 1)
  if (wasDef && s.channels.length) s.channels[0].isDefault = true
  persist()
  return { ok: true, settings: getSettings() }
}
function setDefault(id) {
  const s = load()
  if (!s.channels.some((c) => c.id === id)) return { ok: false, error: 'Channel nahi mila.' }
  s.channels.forEach((c) => { c.isDefault = (c.id === id) })
  persist()
  return { ok: true, settings: getSettings() }
}
function updateToggles({ showMenuButton, showForwardLabel, labelScope } = {}) {
  const s = load()
  if (showMenuButton !== undefined) s.showMenuButton = !!showMenuButton
  if (showForwardLabel !== undefined) s.showForwardLabel = !!showForwardLabel
  if (labelScope === 'menu' || labelScope === 'all') s.labelScope = labelScope
  persist()
  return { ok: true, settings: getSettings() }
}
function channelContext(extra = {}, { isMenu = false } = {}) {
  const base = (extra && typeof extra === 'object') ? { ...extra } : {}
  const s = load()
  if (!s.showForwardLabel) return base
  if (!isMenu && s.labelScope !== 'all') return base
  const ch = getDefaultChannel()
  if (!ch || !JID_RE.test(ch.jid)) return base
  return { ...base, forwardingScore: 1, isForwarded: true, forwardedNewsletterMessageInfo: { newsletterJid: ch.jid, newsletterName: ch.name, serverMessageId: -1 } }
}
function shouldShowMenuButton() {
  const s = load()
  const ch = getDefaultChannel()
  return !!(s.showMenuButton && ch && LINK_RE.test(ch.link))
}
function _reloadForTest() { cache = null; cachePath = '' }

module.exports = { LINK_RE, JID_RE, validateChannel, getSettings, getDefaultChannel, addChannel, updateChannel, deleteChannel, setDefault, updateToggles, channelContext, shouldShowMenuButton, _reloadForTest }
