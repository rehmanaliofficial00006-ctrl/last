// cr: Abdul MD
// lib/haimiyamenu.js — Phase 10 Simple Clean Menu UI (no numbering, no frames, 𓍼 prefix, pagination)
'use strict'
const SC = { a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ꜰ', g: 'ɢ', h: 'ʜ', i: 'ɪ', j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ', s: 'ꜱ', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ' }
const sc = (t) => String(t).toLowerCase().replace(/[a-z]/g, (c) => SC[c])
const LINE = '━━━━━━━━━━━━━━━━━━━━━━'
const PAGE_SIZE_DEFAULT = 150
const BULLET = '𓍼'
const getCatsLib = () => { try { return require('./categories.js') } catch { return null } }

function header(o = {}) {
  const botname = o.botname || global.botname || global.namaBot || 'Abdul MD'
  const rows = (arr) => arr.filter(Boolean).map(([k, v]) => `│ ▸ ${k.padEnd(8, ' ')}: ${v}`).join('\n')
  return [
    `╭${LINE}╮`, `│  ✦ *${sc(botname)}* ✦`, `│  Assalam-o-Alaikum *${o.name || 'Dost'}*!`, `│  ${o.ucapan || ucapan()}`, `╰${LINE}╯`, '',
    `┌──「 🤖 *${sc('bot info')}* 」`,
    rows([['Bot', botname], ['Version', o.versi || global.versi || '7.2.1'], ['Mode', o.mode || 'Public'], o.total ? ['Commands', `${o.total} Active`] : null, ['Owner', o.owner || global.ownername || 'Abdul MD'], ['Edition', 'Roman Urdu + English']]),
    `└${LINE}`, '',
    `┌──「 👤 *${sc('aap ki info')}* 」`,
    rows([['Naam', o.name || 'User'], ['Status', o.status || 'User'], ['Limit', o.limit || 'Free'], o.daftar ? ['Register', o.daftar] : null]),
    `└${LINE}`, o.readmore || ''
  ].join('\n')
}

function sectionPage(category, cmds = [], prefix = '.', { page = 1, pageSize = PAGE_SIZE_DEFAULT, includeBack = true } = {}) {
  const clean = [...new Set((cmds || []).map((c) => String(c || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b))
  if (!clean.length) return { text: '', total: 0, page: 1, totalPages: 1 }
  const cats = getCatsLib()
  const icon = cats ? cats.iconOf(category) : iconFor(category)
  const label = (cats ? cats.labelOf(category) : String(category)).toUpperCase()
  const size = Math.max(10, Number(pageSize) || PAGE_SIZE_DEFAULT)
  const totalPages = Math.max(1, Math.ceil(clean.length / size))
  const curPage = Math.max(1, Math.min(totalPages, parseInt(page, 10) || 1))
  const slice = totalPages > 1 ? clean.slice((curPage - 1) * size, curPage * size) : clean
  const head = totalPages > 1 ? `${icon} *${label} MENU* (${clean.length}) • Page ${curPage}/${totalPages}` : `${icon} *${label} MENU* (${clean.length})`
  const body = slice.map((c) => `${BULLET} ${prefix}${c}`).join('\n')
  const parts = [head, '', body]
  if (includeBack) parts.push('', `↩️ ${prefix}menu`)
  return { text: parts.join('\n'), total: clean.length, page: curPage, totalPages }
}

function section(category, cmds = [], prefix = '.', opts = {}) {
  const o = (opts && typeof opts === 'object') ? opts : { includeBack: false }
  return sectionPage(category, cmds, prefix, { page: o.page || 1, pageSize: o.pageSize || 100000, includeBack: o.includeBack !== false }).text
}

function categories(cats = [], prefix = '.', counts = null) {
  const catsLib = getCatsLib()
  const ordered = catsLib ? catsLib.sortCats(cats) : [...cats].sort()
  const lines = [`📖 ${prefix}menu all`]
  for (const c of ordered) {
    const icon = catsLib ? catsLib.iconOf(c) : iconFor(c)
    const cnt = counts && counts[c] ? ` (${counts[c]})` : ''
    lines.push(`${icon} ${prefix}menu ${c}${cnt}`)
  }
  return `📋 *CATEGORIES* (${ordered.length})\n\n${lines.join('\n')}`
}

const EXTRA = { converter: '🔁', information: '📋', info: 'ℹ️', linode: '☁️', vps: '🖧', other: '🎲', survival: '🏕️', system: '⚙️', random: '🎲', main: '🏠', menfess: '💌', clan: '🛡️', crypto: '🪙', economy: '💰', github: '🐙', freefire: '🔥', genshin: '🌌', minecraft: '⛏️', mobilelegends: '🗡️', catur: '♟️', blackjack: '🃏', ceme: '🎴', gaple: '🁢', ludo: '🎲', monopoli: '🎩', mafia: '🕶️', ninja: '🥷', esport: '🏆', kampus: '🎓', koboy: '🤠', canvas: '🖌️', ephoto: '🌈', jpm: '📣', gacha: '🎰', dam: '⚫', bajaklaut: '🏴‍☠️', rich: '✨', islam: '🕌', tools: '🧰', fun: '🎉', movies: '🍿', shayari: '🥀', study: '📚', lifestyle: '💪' }
const POOL = ['🌟', '🔔', '🧩', '🚀', '🎯', '🪄', '🧿', '🦋', '🌙', '🍀', '🎈', '🪐', '🎁', '✨']

function iconFor(cat, taken = new Set()) {
  let meta = ''
  try { meta = require('./categories.js').known(cat) ? require('./categories.js').iconOf(cat) : '' } catch {}
  const key = String(cat).toLowerCase()
  let ic = meta || EXTRA[key] || EXTRA[Object.keys(EXTRA).find((k) => key.includes(k)) || ''] || ''
  if (!ic || taken.has(ic)) {
    let h = 0
    for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0
    for (let i = 0; i < POOL.length; i++) { const c = POOL[(h + i) % POOL.length]; if (!taken.has(c)) { ic = c; break } }
    ic = ic || '✨'
  }
  taken.add(ic)
  return ic
}

const ucapan = () => {
  const h = parseInt(new Date().toLocaleString('en-US', { timeZone: 'Asia/Karachi', hour: 'numeric', hour12: false }), 10)
  return h < 5 ? '🌙 Shab Bakhair' : h < 12 ? '🌅 Subah Bakhair' : h < 17 ? '☀️ Din Bakhair' : h < 20 ? '🌤️ Shaam Bakhair' : '🌙 Shab Bakhair'
}
const footer = () => `© ${global.botname || 'Abdul MD'} • Roman Urdu & English Edition`

module.exports = { iconFor, sc, header, section, sectionPage, categories, ucapan, footer, PAGE_SIZE_DEFAULT, BULLET }
