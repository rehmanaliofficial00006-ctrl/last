// cr: Abdul MD
// .ocrtr — Extract text from an image (/api/ocr) and translate it (/api/translate) in one command
'use strict'
const { getMedia } = require('../../lib/utils.js')
const { uploadBuffer } = require('../../lib/upload.js')

module.exports = {
  name: 'ocrtr',
  command: ['ocrtr', 'ocrtranslate'],
  category: 'tools',
  emoji: '🔤',
  desc: 'Tasveer se text nikal kar Urdu/English ya kisi bhi zubaan mein translate karein (.ocrtr [lang] — reply image)',
  usage: '[lang=ur] [image_url] (ya image par reply)',
  run: async ({ sock, msg, args, text, prefix, react, reply }) => {
    const p = prefix || '.'
    if (!process.env.ABDUL_API_URL) {
      return reply('❌ *ABDUL_API_URL* set nahi hai. Railway Variables mein API URL aur key add karein.')
    }

    const parts = String(text || '').trim().split(/\s+/).filter(Boolean)
    let lang = 'ur'
    let url = ''
    for (const part of parts) {
      if (/^https?:\/\//i.test(part)) url = part
      else if (/^[a-z]{2,5}(?:-[a-z]{2,4})?$/i.test(part)) lang = part.toLowerCase()
    }

    react?.('⏳')
    try {
      if (!url) {
        const media = await getMedia(sock, msg, ['imageMessage', 'documentMessage'])
        if (!media || !media.buffer?.length) {
          react?.('❌')
          return reply(`🔤 *OCR + Translate*\n\nIstemal:\n• Kisi tasveer par reply kar ke *${p}ocrtr* (Urdu) ya *${p}ocrtr en* likhein\n• Ya direct URL dein: *${p}ocrtr ur https://example.com/pic.jpg*`)
        }
        if (media.buffer.length > 5 * 1024 * 1024) {
          react?.('❌')
          return reply('❌ Tasveer 5 MB se bari hai.')
        }
        url = await uploadBuffer(media.buffer, `ocrtr-${Date.now()}.jpg`)
        if (!url) {
          react?.('❌')
          return reply('❌ Tasveer upload nahi ho saki.')
        }
      }

      const abdulapi = require('../../lib/abdulapi.js')
      const o = await abdulapi.fetchMeta('ocr', { timeout: 55000, query: 'url=' + encodeURIComponent(url) })
      if (!o.ok || !o.data?.result?.text) {
        react?.('❌')
        return reply(`❌ ${o.data?.error || 'Tasveer mein koi parhne layak text nahi mila.'}`)
      }
      const extracted = String(o.data.result.text).trim()
      const tr = await abdulapi.fetchMeta('translate', {
        timeout: 25000,
        query: new URLSearchParams({ text: extracted.slice(0, 3000), to: lang }).toString()
      })
      const translated = tr.ok && tr.data?.result?.text ? String(tr.data.result.text).trim() : '(Translation fail)'

      const out = [
        '╭───「 🔤 *OCR + TRANSLATE* 」───╮',
        `│ 🌐 *Detected* : ${o.data.result.language || 'Unknown'} → *${lang.toUpperCase()}*`,
        ...(o.data.result.provider ? [`│ 🤖 *Engine*   : ${o.data.result.provider}`] : []),
        '╰────────────────────────────────╯',
        '',
        '📝 *Original Text:*',
        extracted.slice(0, 1500),
        '',
        `🌍 *Translation (${lang.toUpperCase()}):*`,
        translated.slice(0, 1800)
      ].join('\n')
      react?.('✅')
      return reply(out)
    } catch (e) {
      react?.('❌')
      return reply(`❌ OCR+Translate error: ${e.message}`)
    }
  }
}
