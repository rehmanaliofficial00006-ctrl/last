// cr: Abdul MD
// .yttranscript — Get YouTube video captions (timestamped + plain text) via private ABDUL X TECH API (/api/yttranscript)
'use strict'

module.exports = {
  name: 'yttranscript',
  command: ['yttranscript', 'transcript'],
  category: 'downloader',
  emoji: '📜',
  desc: 'YouTube video ke captions/transcript nikalein (.yttranscript <youtube_url> [lang])',
  usage: '<youtube_url> [lang]',
  run: async ({ sock, msg, from, args, text, prefix, react, reply }) => {
    const p = prefix || '.'
    const parts = String(text || '').trim().split(/\s+/).filter(Boolean)
    const url = parts[0] || String(args?.[0] || '').trim()
    const lang = parts[1] || ''
    if (!url) {
      return reply(`📜 *YouTube Transcript*\n\nIstemal:\n• *${p}yttranscript https://youtu.be/VIDEO_ID*\n• *${p}yttranscript https://youtu.be/VIDEO_ID en*`)
    }
    if (!process.env.ABDUL_API_URL) {
      return reply('❌ *ABDUL_API_URL* set nahi hai. Railway Variables mein API URL aur key add karein.')
    }
    react?.('⏳')
    try {
      const params = new URLSearchParams({ url })
      if (lang) params.set('lang', lang)
      const abdulapi = require('../../lib/abdulapi.js')
      const r = await abdulapi.fetchMeta('yttranscript', { timeout: 35000, query: params.toString() })
      if (!r.ok || !r.data?.result) {
        react?.('❌')
        return reply(`❌ ${r.data?.error || `Transcript fetch fail (HTTP ${r.status})`}`)
      }
      const d = r.data.result
      const header = [
        '╭───「 📜 *YOUTUBE TRANSCRIPT* 」───╮',
        `│ 📌 *Title* : ${d.title || '-'}`,
        `│ 🌐 *Lang*  : ${d.language_name || d.language || '-'}${d.is_auto ? ' (Auto)' : ''}`,
        `│ 🧾 *Lines* : ${d.line_count ?? (d.lines || []).length}`,
        '╰──────────────────────────────────╯'
      ].join('\n')

      const stamped = (d.lines || []).map(l => `[${l.timestamp}] ${l.text}`).join('\n')
      if (stamped.length > 3000) {
        await reply(`${header}\n\n${stamped.slice(0, 2600)}…\n\n📄 Poora transcript file mein bhej diya gaya hai.`)
        const docText = `${d.title || 'YouTube Transcript'}\n${d.url || url}\nLanguage: ${d.language}\n\n--- TIMESTAMPED ---\n${stamped}\n\n--- PLAIN TEXT ---\n${d.plain_text || ''}`
        await sock.sendMessage(from, {
          document: Buffer.from(docText, 'utf8'),
          mimetype: 'text/plain; charset=utf-8',
          fileName: `transcript-${d.id || 'yt'}.txt`
        }, { quoted: msg })
      } else {
        await reply(`${header}\n\n${stamped}`)
      }
      react?.('✅')
    } catch (e) {
      react?.('❌')
      return reply(`❌ Transcript error: ${e.message}`)
    }
  }
}
