// cr: Abdul MD
// .ytsum — Summarize any YouTube video via /api/yttranscript + AI Fallback Chain (/api/aichat)
'use strict'
const yt = require('../../lib/youtube.js')
const { getUrl, hostIs } = require('../../lib/downloader.js')

module.exports = {
  name: 'ytsum',
  command: ['ytsum'],
  category: 'ai',
  emoji: '🎬',
  desc: 'Kisi bhi YouTube video ka short AI summary nikalein (.ytsum <youtube_url ya title>)',
  usage: '<youtube_url ya title>',
  run: async ({ msg, text, prefix, react, reply }) => {
    const p = prefix || '.'
    const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage
    const qtext = quoted?.conversation || quoted?.extendedTextMessage?.text || ''
    const raw = String(text || qtext || '').trim()
    if (!raw) {
      return reply(`🎬 *YouTube AI Summarizer*\n\nIstemal:\n• *${p}ytsum https://youtu.be/VIDEO_ID*\n• *${p}ytsum How AI works*`)
    }
    if (!process.env.ABDUL_API_URL) {
      return reply('❌ *ABDUL_API_URL* set nahi hai. Railway Variables mein API URL aur key add karein.')
    }

    react?.('⏳')
    try {
      let url = getUrl([raw])
      if (url && hostIs(url, ['youtube.com', 'youtu.be'])) {
        url = yt.normalizeUrl(url)
      } else {
        const hit = (await yt.search(raw, 1))[0]
        if (!hit?.url) throw new Error('YouTube video nahi mili.')
        url = hit.url
      }

      const abdulapi = require('../../lib/abdulapi.js')
      const tr = await abdulapi.fetchMeta('yttranscript', { timeout: 35000, query: 'url=' + encodeURIComponent(url) })
      if (!tr.ok || !tr.data?.result?.plain_text) {
        react?.('❌')
        return reply(`❌ ${tr.data?.error || 'Is video ke captions/transcript available nahi hain.'}`)
      }
      const d = tr.data.result
      const snippet = String(d.plain_text).slice(0, 12000)
      const prompt = `Summarize this YouTube video titled "${d.title || 'Video'}" in clear bullet points (5-7 key takeaways + 1-line conclusion). Reply in the same language as the transcript if clear, otherwise English/Roman Urdu.\n\nTranscript:\n${snippet}`

      const ai = await abdulapi.fetchMeta('aichat', {
        timeout: 65000,
        query: 'text=' + encodeURIComponent(prompt)
      })
      if (!ai.ok || !ai.data?.result) {
        react?.('❌')
        return reply(`❌ ${ai.data?.error || 'AI summary fail ho gayi.'}`)
      }

      const summary = typeof ai.data.result === 'string' ? ai.data.result : (ai.data.result.answer || JSON.stringify(ai.data.result))
      const out = [
        '╭───「 🎬 *YOUTUBE AI SUMMARY* 」───╮',
        `│ 📌 *Title* : ${d.title || 'YouTube Video'}`,
        `│ 🌐 *Lang*  : ${d.language_name || d.language || '-'}`,
        `│ 🔗 *Link*  : ${d.url || url}`,
        '╰──────────────────────────────────╯',
        '',
        String(summary).trim().slice(0, 3400)
      ].join('\n')
      react?.('✅')
      return reply(out)
    } catch (e) {
      react?.('❌')
      return reply(`❌ YouTube summary error: ${e.message}`)
    }
  }
}
