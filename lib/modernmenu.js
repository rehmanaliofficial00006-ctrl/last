// cr: Abdul MD
// lib/modernmenu.js — Clean Abdul MD Menu (Phase 8 View Channel + Forwarded label, Phase 10 simple list & pagination)
'use strict'
const fs = require('fs')
const path = require('path')
const catsLib = require('./categories.js')
const channelctx = require('./channelctx.js')
const hm = require('./haimiyamenu.js')

const btn = {
  reply: (text, id) => ({ name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: text, id }) }),
  url: (text, url) => ({ name: 'cta_url', buttonParamsJson: JSON.stringify({ display_text: text, url, merchant_url: url }) })
}

const BANNER = path.join(__dirname, 'media', 'menu_banner.jpg')
const FALLBACK_BANNER = path.join(__dirname, '..', 'media', 'thumbnail.jpg')
let _banner = null
const clearBannerCache = () => { _banner = null }
const banner = () => {
  if (_banner) return _banner
  try { _banner = fs.readFileSync(BANNER); return _banner } catch {}
  try { _banner = fs.readFileSync(FALLBACK_BANNER); return _banner } catch {}
  return null
}

const SECTION_GROUPS = [
  { title: 'CORE, AI & MEDIA', cats: ['info', 'profil', 'ai', 'downloader', 'movies', 'search', 'stalker'] },
  { title: 'CREATIVE, EDITING & TOOLS', cats: ['sticker', 'image', 'maker', 'anime', 'audio', 'video', 'tools', 'rich'] },
  { title: 'FUN, GAMES & KNOWLEDGE', cats: ['fun', 'shayari', 'game', 'rpg', 'islam', 'study', 'lifestyle'] },
  { title: 'GROUP, CHANNEL & CONTROL', cats: ['group', 'channel', 'broadcast', 'premium', 'owner'] }
]
const getCustom = () => { try { return require('./botcustom.js').st.data || {} } catch { return {} } }

function buildMainMenuButtons() {
  const buttons = [
    btn.reply('☰ Menu List', '.menu list'),
    btn.reply('⭐ Top 100 Lite', '.menu lite'),
    btn.reply('🎮 HTML Games', '.htmlgames'),
    btn.reply('📊 Dashboard', '.dashboard'),
    btn.reply('📖 Sab Commands', '.allmenu')
  ]
  if (channelctx.shouldShowMenuButton()) {
    const ch = channelctx.getDefaultChannel()
    if (ch && ch.link) buttons.push(btn.url('📢 View Channel', ch.link))
  }
  return buttons
}

async function sendMainMenu(sock, m, { isOwner, isPremium, name, greet, totalCmds, limitText, botVersion }) {
  const bc = getCustom()
  const botname = bc.botname || global.botname || 'Abdul MD'
  const ownername = bc.ownername || global.ownername || 'Abdul MD'
  const desc = (bc.botdesc || '').trim()
  const bio = (bc.bio || '').trim()
  const footerTxt = (bc.footer || '').trim() || `© ${botname} • Roman Urdu & English Edition`
  const status = isOwner ? '👑 Owner' : isPremium ? '💎 Premium' : '👤 User'
  const body = [
    `╭───「 ✦ *${botname.toUpperCase()}* ✦ 」───╮`, `│ Assalam-o-Alaikum *${name}*!`, `│ ${greet} 👋`, `╰──────────────────────────╯`, '',
    `┌──「 🤖 *BOT KI MALOOMAT* 」`,
    `│ ▸ *Bot*      : ${botname}`, `│ ▸ *Version*  : v${botVersion}`, `│ ▸ *Mode*     : Public`,
    `│ ▸ *Commands* : ${totalCmds} Active`, `│ ▸ *Owner*    : ${ownername}`,
    ...(desc ? [`│ ▸ *Desc*     : ${desc}`] : []), ...(bio && bio !== desc ? [`│ ▸ *Bio*      : ${bio}`] : []),
    `└──────────────────────────`, '',
    `┌──「 👤 *AAP KI PROFILE* 」`, `│ ▸ *Naam*     : ${name}`, `│ ▸ *Status*   : ${status}`, `│ ▸ *Limit*    : ${limitText}`, `└──────────────────────────`, '',
    `_Neeche diye gaye buttons se category kholein ya .menu <category> likhein._`
  ].join('\n')
  await sock.sendButtons(m.chat, { image: banner(), text: body, footer: footerTxt, contextInfo: channelctx.channelContext({ mentionedJid: [] }, { isMenu: true }), buttons: buildMainMenuButtons() }, { quoted: m })
  return true
}

async function sendMenuList(sock, m, { categories, totalCmds }) {
  const bc = getCustom()
  const botname = bc.botname || global.botname || 'Abdul MD'
  const footerTxt = (bc.footer || '').trim() || `© ${botname} • Roman Urdu & English Edition`
  const merged = {}
  for (const [rawId, cmds] of Object.entries(categories || {})) {
    const id = catsLib.canon(rawId)
    if (cmds && cmds.length) merged[id] = (merged[id] || []).concat(cmds)
  }
  const orderedIds = catsLib.sortCats(Object.keys(merged))
  const makeRow = (id) => ({ header: '', title: `${catsLib.iconOf(id)} .menu ${id} (${merged[id].length})`, description: `${catsLib.labelOf(id)} — ${catsLib.descOf(id)}`, id: `.menu ${id}` })
  const used = new Set()
  const sections = [{
    title: 'QUICK ACCESS',
    rows: [
      { header: '', title: '⭐ .menu lite (Top 100)', description: 'Sab se zyada istemal hone wali 100 commands', id: '.menu lite' },
      { header: '', title: `📖 .allmenu (${totalCmds})`, description: `Tamam ${totalCmds} commands dekhein`, id: '.allmenu' },
      { header: '', title: '🎮 .htmlgames', description: 'WhatsApp ke andar khelne wale HTML5 games', id: '.htmlgames' }
    ]
  }]
  for (const grp of SECTION_GROUPS) {
    const rows = grp.cats.filter((id) => orderedIds.includes(id)).map((id) => { used.add(id); return makeRow(id) })
    if (rows.length) sections.push({ title: grp.title, rows })
  }
  const extra = orderedIds.filter((id) => !used.has(id)).map(makeRow)
  if (extra.length) sections.push({ title: 'OTHER CATEGORIES', rows: extra })

  const listButtons = [{ title: 'Category Chunein', sections, icon: 'NONE' }]
  if (channelctx.shouldShowMenuButton()) {
    const ch = channelctx.getDefaultChannel()
    if (ch && ch.link) listButtons.push(btn.url('📢 View Channel', ch.link))
  }
  await sock.sendButtons(m.chat, { image: banner(), text: `✦ *${botname} — Category Menu*\n*${orderedIds.length}* categories · *${totalCmds}* commands.\nNeeche se apni pasand ki category chunein:`, footer: footerTxt, contextInfo: channelctx.channelContext({ mentionedJid: [] }, { isMenu: true }), buttons: listButtons }, { quoted: m })
  return true
}

async function sendCategoryPage(sock, m, { category, cmds, prefix = '.', page = 1, pageSize = hm.PAGE_SIZE_DEFAULT }) {
  const res = hm.sectionPage(category, cmds, prefix, { page, pageSize, includeBack: true })
  if (!res.text) return false
  const ctxInfo = channelctx.channelContext({ mentionedJid: [] }, { isMenu: true })
  const buttons = []
  if (res.page > 1) buttons.push(btn.reply('◀️ Prev page', `${prefix}menu ${category} ${res.page - 1}`))
  if (res.page < res.totalPages) buttons.push(btn.reply('Next page ▶️', `${prefix}menu ${category} ${res.page + 1}`))
  if (channelctx.shouldShowMenuButton()) {
    const ch = channelctx.getDefaultChannel()
    if (ch && ch.link) buttons.push(btn.url('📢 View Channel', ch.link))
  }
  if (buttons.length && typeof sock.sendButtons === 'function') {
    await sock.sendButtons(m.chat, { text: res.text, footer: hm.footer(), contextInfo: ctxInfo, buttons }, { quoted: m })
  } else {
    await sock.sendMessage(m.chat, { text: res.text, contextInfo: ctxInfo }, { quoted: m })
  }
  return true
}

module.exports = { btn, buildMainMenuButtons, sendMainMenu, sendMenuList, sendCategoryPage, clearBannerCache }
