// cr: Abdul MD
// Disabled: Portal requires headless Chromium/Puppeteer (not installed in slim production containers).

let handler = async (m, { reply }) => {
  const send = typeof reply === 'function' ? reply : (t) => m.reply(t)
  return send('⚠️ *radarmbg* is server par disabled hai (Cloudflare Turnstile headless browser/Puppeteer mangta hai jo slim container mein installed nahi hai).')
}

handler.command = ['radarmbg']
handler.help = ['radarmbg (disabled)']
handler.tags = ['tools']

export default handler
