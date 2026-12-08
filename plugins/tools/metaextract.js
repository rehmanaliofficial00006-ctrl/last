// cr: Abdul MD
// .metaextract — Extract OpenGraph, Twitter Card & HTML metadata via private ABDUL X TECH API (/api/metaextract)
'use strict'

module.exports = {
  name: 'metaextract',
  command: ['metaextract', 'ogmeta'],
  category: 'tools',
  emoji: '🔎',
  desc: 'Kisi bhi website link se OpenGraph, Twitter aur HTML metadata nikalein (.metaextract <url>)',
  usage: '<url>',
  run: async ({ sock, msg, from, args, text, prefix, react, reply }) => {
    const p = prefix || '.'
    const url = String(args?.[0] || text || '').trim()
    if (!url) {
      return reply(`🔎 *URL Metadata Extractor*\n\nIstemal: *${p}metaextract https://example.com*`)
    }
    if (!process.env.ABDUL_API_URL) {
      return reply('❌ *ABDUL_API_URL* set nahi hai. Railway Variables mein API URL aur key add karein.')
    }
    react?.('⏳')
    try {
      const abdulapi = require('../../lib/abdulapi.js')
      const r = await abdulapi.fetchMeta('metaextract', { timeout: 20000, query: 'url=' + encodeURIComponent(url) })
      if (!r.ok || !r.data?.result) {
        react?.('❌')
        return reply(`❌ ${r.data?.error || `Metadata fetch fail (HTTP ${r.status})`}`)
      }
      const d = r.data.result
      const og = d.opengraph || {}
      const tw = d.twitter || {}
      const ht = d.html || {}
      const lines = [
        '╭───「 🔎 *WEBSITE METADATA* 」───╮',
        `│ 📌 *Title*     : ${d.title || '-'}`,
        ...(d.site_name ? [`│ 🏷️ *Site*      : ${d.site_name}`] : []),
        ...(d.description ? [`│ 📝 *Desc*      : ${String(d.description).slice(0, 260)}`] : []),
        ...(og.type ? [`│ 🧩 *OG Type*   : ${og.type}`] : []),
        ...(tw.card ? [`│ 🐦 *Twitter*   : ${tw.card}${tw.site ? ' (' + tw.site + ')' : ''}`] : []),
        ...(ht.author ? [`│ ✍️ *Author*    : ${ht.author}`] : []),
        ...(d.canonical ? [`│ 🔗 *Canonical* : ${d.canonical}`] : []),
        `│ 🌐 *URL*       : ${d.url || url}`,
        '╰──────────────────────────────────╯'
      ]
      const cap = lines.join('\n')
      if (d.image && /^https?:\/\//i.test(d.image)) {
        await sock.sendMessage(from, { image: { url: d.image }, caption: cap }, { quoted: msg }).catch(() => reply(cap))
      } else {
        await reply(cap)
      }
      react?.('✅')
    } catch (e) {
      react?.('❌')
      return reply(`❌ Metadata error: ${e.message}`)
    }
  }
}
