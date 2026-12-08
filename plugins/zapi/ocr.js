// cr: Abdul MD
// .ocr — Extract text from an image URL or replied image via private ABDUL X TECH API (/api/ocr)
'use strict'
const { getMedia } = require('../../lib/utils')
const { uploadBuffer } = require('../../lib/upload')

module.exports = {
  name: 'ocr',
  command: ['ocr'],
  category: 'tools',
  emoji: '📝',
  desc: 'Tasveer (link ya reply) se text nikalein Gemini Vision OCR ke zariye (.ocr <image_url> ya reply image)',
  usage: '<image_url> ya reply image',
  run: async ({ sock, msg, args, text, prefix, react, reply }) => {
    const p = prefix || '.'
    if (!process.env.ABDUL_API_URL) {
      return reply('❌ *ABDUL_API_URL* set nahi hai. Railway Variables mein API URL aur key add karein.')
    }
    let url = String(args?.[0] || text || '').trim()
    if (!/^https?:\/\//i.test(url)) url = ''

    react?.('⏳')
    try {
      if (!url) {
        const media = await getMedia(sock, msg, ['imageMessage', 'documentMessage'])
        if (!media || !media.buffer?.length) {
          react?.('❌')
          return reply(`📝 *Image OCR*\n\nIstemal:\n• *${p}ocr https://example.com/photo.jpg*\n• Ya kisi tasveer ko reply kar ke *${p}ocr* likhein`)
        }
        if (media.buffer.length > 5 * 1024 * 1024) {
          react?.('❌')
          return reply('❌ Tasveer 5 MB se bari hai. Chhoti tasveer bhejein.')
        }
        url = await uploadBuffer(media.buffer, `ocr-${Date.now()}.jpg`)
        if (!url) {
          react?.('❌')
          return reply('❌ Tasveer upload nahi ho saki. Direct image URL dein.')
        }
      }

      const abdulapi = require('../../lib/abdulapi.js')
      const r = await abdulapi.fetchMeta('ocr', { timeout: 55000, query: 'url=' + encodeURIComponent(url) })
      if (!r.ok || !r.data?.result) {
        react?.('❌')
        return reply(`❌ ${r.data?.error || `OCR fail ho gaya (HTTP ${r.status})`}`)
      }
      const d = r.data.result
      if (!d.text) {
        react?.('❌')
        return reply('⚠️ Tasveer mein koi parhne layak text nahi mila.')
      }
      const out = [
        '╭───「 📝 *OCR EXTRACTED TEXT* 」───╮',
        `│ 🌐 *Language* : ${d.language || 'Unknown'}`,
        `│ 🔢 *Chars*    : ${d.char_count ?? d.text.length}`,
        '╰──────────────────────────────────╯',
        '',
        String(d.text).slice(0, 3500)
      ].join('\n')
      react?.('✅')
      return reply(out)
    } catch (e) {
      react?.('❌')
      return reply(`❌ OCR error: ${e.message}`)
    }
  }
}
