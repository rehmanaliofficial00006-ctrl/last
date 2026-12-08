// cr: Abdul MD
// .sticker — Convert an image URL or replied image to a 512x512 WebP sticker via private ABDUL X TECH API (/api/sticker)
'use strict'
const { getMedia } = require('../../lib/utils')
const { uploadBuffer } = require('../../lib/upload')

module.exports = {
  name: 'api-sticker',
  command: ['sticker'],
  category: 'sticker',
  emoji: '🎨',
  desc: 'Image link ya replied tasveer ko 512x512 WebP sticker mein badlein (.sticker <image_url> [pack|author])',
  usage: '<image_url> [pack|author] ya reply image',
  run: async ({ sock, msg, from, args, text, config, prefix, react, reply }) => {
    const p = prefix || '.'
    if (!process.env.ABDUL_API_URL) {
      return reply('❌ *ABDUL_API_URL* set nahi hai. Railway Variables mein API URL aur key add karein.')
    }
    const raw = String(text || '').trim()
    let url = ''
    let metaStr = raw
    const urlMatch = raw.match(/https?:\/\/\S+/i)
    if (urlMatch) {
      url = urlMatch[0]
      metaStr = raw.replace(url, '').trim()
    }

    const [packRaw, ...authorParts] = metaStr.split('|')
    const pack = (packRaw || '').trim() || config?.stickerPack || 'Abdul MD'
    const author = authorParts.join('|').trim() || config?.stickerAuthor || 'ABDUL X TECH'

    react?.('⏳')
    try {
      if (!url) {
        const media = await getMedia(sock, msg, ['imageMessage', 'documentMessage'])
        if (!media || !media.buffer?.length) {
          react?.('❌')
          return reply(`🎨 *Sticker Maker*\n\nIstemal:\n• *${p}sticker https://example.com/pic.png pack|author*\n• Ya kisi tasveer ko reply kar ke *${p}sticker [pack|author]* likhein`)
        }
        url = await uploadBuffer(media.buffer, `sticker-${Date.now()}.png`)
        if (!url) {
          react?.('❌')
          return reply('❌ Tasveer upload nahi ho saki. Direct image URL dein.')
        }
      }

      const qs = new URLSearchParams({ url, pack, author }).toString()
      const abdulapi = require('../../lib/abdulapi.js')
      const r = await abdulapi.fetchMeta('sticker', { timeout: 30000, query: qs, raw: true })
      if (!r.ok || !r.buffer?.length || !r.contentType.includes('image/webp')) {
        react?.('❌')
        return reply(`❌ ${r.data?.error || `Sticker create fail (HTTP ${r.status})`}`)
      }
      await sock.sendMessage(from, { sticker: r.buffer }, { quoted: msg })
      react?.('✅')
    } catch (e) {
      react?.('❌')
      return reply(`❌ Sticker error: ${e.message}`)
    }
  }
}
