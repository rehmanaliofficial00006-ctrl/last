// cr: Abdul MD
// .webtext — Extract clean article text from a URL via private ABDUL X TECH API (/api/webtext)
'use strict'

module.exports = {
  name: 'webtext',
  command: ['webtext'],
  category: 'tools',
  emoji: '📰',
  desc: 'Kisi bhi article/website link se saaf text, title, author aur date nikalein (.webtext <url>)',
  usage: '<url>',
  run: async ({ sock, msg, from, args, text, prefix, react, reply }) => {
    const p = prefix || '.'
    const url = String(args?.[0] || text || '').trim()
    if (!url) {
      return reply(`📰 *Web Article Extractor*\n\nIstemal: *${p}webtext https://example.com/article*`)
    }
    if (!process.env.ABDUL_API_URL) {
      return reply('❌ *ABDUL_API_URL* set nahi hai. Railway Variables mein API URL aur key add karein.')
    }
    react?.('⏳')
    try {
      const abdulapi = require('../../lib/abdulapi.js')
      const r = await abdulapi.fetchMeta('webtext', { timeout: 25000, query: 'url=' + encodeURIComponent(url) })
      if (!r.ok || !r.data?.result) {
        react?.('❌')
        return reply(`❌ ${r.data?.error || `Webtext extract fail (HTTP ${r.status})`}`)
      }
      const d = r.data.result
      const header = [
        '╭───「 📰 *WEB ARTICLE TEXT* 」───╮',
        `│ 📌 *Title*  : ${d.title || '-'}`,
        ...(d.author ? [`│ ✍️ *Author* : ${d.author}`] : []),
        ...(d.published_date ? [`│ 📅 *Date*   : ${d.published_date}`] : []),
        `│ 🔢 *Chars*  : ${d.char_count ?? String(d.text || '').length}${d.truncated ? ' (capped 20k)' : ''}`,
        '╰────────────────────────────────╯'
      ].join('\n')

      const body = String(d.text || '')
      if (body.length > 3200) {
        await reply(`${header}\n\n${body.slice(0, 3000)}…\n\n📄 Poora text file mein bhej diya gaya hai.`)
        await sock.sendMessage(from, {
          document: Buffer.from(`${d.title || 'Article'}\n${d.url || url}\n\n${body}`, 'utf8'),
          mimetype: 'text/plain; charset=utf-8',
          fileName: 'article.txt'
        }, { quoted: msg })
      } else {
        await reply(`${header}\n\n${body}`)
      }
      react?.('✅')
    } catch (e) {
      react?.('❌')
      return reply(`❌ Webtext error: ${e.message}`)
    }
  }
}
