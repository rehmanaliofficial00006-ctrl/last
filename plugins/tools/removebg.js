// cr: Abdul MD
// Port se 'plugin naya' (remove-background.js) — logika & text output sama ke sath plugin asal; executed ke zariye lib/haimiya.js.
const S = require("../../lib/adapter/core.js")
const axios = require('axios')
const FormData = require('form-data')

// Background removal via PixelAPI (set PIXELAPI_KEY). Sync call: image upload -> transparent PNG bytes.
const PIXELAPI_URL = process.env.PIXELAPI_URL || 'https://api.pixelapi.dev/v1/image/remove-background'

async function removeBackground(img) {
    const key = String(process.env.PIXELAPI_KEY || '').trim()
    if (!key) throw new Error('PIXELAPI_KEY set nahi hai. Variables mein PIXELAPI_KEY daalein.')
    const form = new FormData()
    form.append('image', img, { filename: 'source.jpg', contentType: 'image/jpeg' })
    const res = await axios.post(PIXELAPI_URL, form, {
        headers: { ...form.getHeaders(), Authorization: `Bearer ${key}` },
        responseType: 'arraybuffer',
        timeout: 60000,
        maxBodyLength: 25 * 1024 * 1024
    })
    const type = String(res.headers['content-type'] || '')
    if (/^image\//i.test(type)) return Buffer.from(res.data)
    // Some PixelAPI responses are JSON; accept a direct result URL if one is present.
    let j = {}
    try { j = JSON.parse(Buffer.from(res.data).toString('utf8')) } catch {}
    const url = j.url || j.output_url || j.result_url || j.image_url || j.output || j.result
    if (typeof url === 'string' && /^https:\/\//.test(url)) {
        const r2 = await axios.get(url, { responseType: 'arraybuffer', timeout: 60000 })
        return Buffer.from(r2.data)
    }
    throw new Error('PixelAPI se image nahi mili: ' + (j.error || j.message || j.status || type || 'unknown response'))
}

let handler = async (m, { sock, usedPrefix, command, isBan }) => {
    if (isBan) return m.reply("lu di ban")
    let q = m.quoted ? m.quoted : m
    let mime = (q.msg || q).mimetype || ''
    if (!/image/.test(mime)) return m.reply(`Bhejein/reply tasveer ke sath caption *${usedPrefix + command}*`)

    m.reply('Wait...')

    try {
        let img = await q.download()
        const result = await removeBackground(img)

        await sock.sendMessage(m.chat, {
            image: result,
            mimetype: 'image/png',
            fileName: 'result.png',
            caption: 'Kamyabi se background hata diya gaya!'
        }, { quoted: m })

    } catch (error) {
        if (error.response) {
            let detail = Buffer.from(error.response.data || '').toString().slice(0, 300)
            m.reply(`❌ *API ERROR* (${error.response.status}):\n\`\`\`${detail}\`\`\``)
        } else {
            m.reply(`❌ *Error:* ${error.message}`)
        }
    }
}

handler.command = ['removebg', 'rbg']
handler.limit = true

module.exports = S.wrap(handler, {"category": "premium", "premium": true})
