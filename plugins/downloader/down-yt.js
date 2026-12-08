// cr: Abdul MD
// .yt / .ytinfo — Fast Multi-Engine YouTube Downloader (MP4 / MP3 / Info)
'use strict'
const yt = require('../../lib/youtube')
const { getUrl, hostIs } = require('../../lib/downloader')
const { fetchAndSend } = require('../../lib/mediadl')

module.exports = {
  name: 'yt',
  command: ['yt', 'ytinfo', 'youtube'],
  category: 'downloader',
  emoji: '📺',
  desc: 'YouTube video/audio download ya video info dekhein (.yt <link/title> | .yt mp3 <link/title>)',
  usage: '[mp3|mp4] <link youtube / title>',
  run: async ({ sock, msg, from, args, text, prefix, command, react, reply }) => {
    const p = prefix || '.'
    const cmd = String(command || '').toLowerCase()
    const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage
    const qtext = quoted?.conversation || quoted?.extendedTextMessage?.text || ''
    let raw = String(text || qtext || '').trim()

    if (!raw) {
      return reply([
        '╭───「 📺 *YOUTUBE DOWNLOADER* 」───╮',
        `│ • Video: *${p}yt <link ya naam>*`,
        `│ • Audio: *${p}yt mp3 <link ya naam>*`,
        `│ • Info : *${p}ytinfo <link ya naam>*`,
        `│ • Search: *${p}yts <naam>*`,
        '╰──────────────────────────────────╯'
      ].join('\n'))
    }

    let wantAudio = false
    if (/^(mp3|audio|yta)\s+/i.test(raw)) {
      wantAudio = true
      raw = raw.replace(/^(mp3|audio|yta)\s+/i, '').trim()
    } else if (/^(mp4|video|ytv)\s+/i.test(raw)) {
      raw = raw.replace(/^(mp4|video|ytv)\s+/i, '').trim()
    }

    react?.('⏳')
    try {
      let url = getUrl([raw])
      let info = null
      if (url && hostIs(url, ['youtube.com', 'youtu.be'])) {
        url = yt.normalizeUrl(url)
        try { info = (await yt.search(url, 1))[0] } catch {}
      } else {
        info = (await yt.search(raw, 1))[0]
        url = info.url
      }

      if (cmd === 'ytinfo') {
        let apiRes = null
        if (process.env.ABDUL_API_URL && url) {
          try {
            const abdulapi = require('../../lib/abdulapi.js')
            const r = await abdulapi.fetchMeta('ytinfo', { timeout: 20000, query: 'url=' + encodeURIComponent(url) })
            if (r.ok && r.data?.result) apiRes = r.data.result
          } catch {}
        }
        const meta = apiRes || {}
        const fmtList = Array.isArray(meta.formats)
          ? meta.formats.slice(0, 6).map((f) => `${f.quality || f.type} (${f.container || 'bin'})`).join(', ')
          : ''
        const descSnip = meta.description ? String(meta.description).replace(/\s+/g, ' ').trim().slice(0, 220) : ''
        const lines = [
          '╭───「 📺 *YOUTUBE VIDEO INFO* 」───╮',
          `│ 📌 *Title*    : ${meta.title || info?.title || 'YouTube Video'}`,
          `│ 👤 *Channel*  : ${meta.channel || info?.channel || '-'}`,
          `│ ⏱️ *Duration* : ${meta.duration || info?.duration || '-'}`,
          `│ 👀 *Views*    : ${meta.views !== undefined ? Number(meta.views).toLocaleString() : (info?.views || '-')}`,
          ...(meta.publish_date ? [`│ 📅 *Date*     : ${meta.publish_date}`] : []),
          ...(fmtList ? [`│ 🎞️ *Formats*  : ${fmtList}`] : []),
          ...(descSnip ? [`│ 📝 *Desc*     : ${descSnip}${meta.description.length > 220 ? '…' : ''}`] : []),
          `│ 🔗 *Link*     : ${meta.url || url}`,
          '├───────────────────────────────────┤',
          `│ • Video: *${p}ytmp4 ${meta.url || url}*`,
          `│ • Audio: *${p}ytmp3 ${meta.url || url}*`,
          '╰───────────────────────────────────╯'
        ]
        const cap = lines.join('\n')
        const thumb = meta.thumbnail || info?.thumb
        if (thumb) {
          await sock.sendMessage(from, { image: { url: thumb }, caption: cap }, { quoted: msg }).catch(() => reply(cap))
        } else {
          await reply(cap)
        }
        react?.('✅')
        return
      }

      const caption = `📺 *${info?.title || 'YouTube'}*\n👤 ${info?.channel || 'YouTube'} • ⏱️ ${info?.duration || ''}\n🔗 ${url}`
      await fetchAndSend(sock, from, msg, url, { audio: wantAudio, max: 1, caption })
      react?.('✅')
    } catch (err) {
      react?.('❌')
      return reply(`❌ YouTube download fail: ${err.message}`)
    }
  }
}
