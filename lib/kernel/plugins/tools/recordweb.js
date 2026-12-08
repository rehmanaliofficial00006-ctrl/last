// cr: Abdul MD
// Disabled: Puppeteer + puppeteer-screen-recorder are not installed in slim production containers.

let handler = async (m, { usedPrefix, prefix }) => {
  const p = usedPrefix || prefix || '.'
  return m.reply(
    `⚠️ *recordweb* is server par disabled hai (headless Chrome/Puppeteer slim container mein installed nahi hai).\n` +
    `💡 Website screenshot ke liye *${p}ssweb <url>* istemal karein.`
  )
}

handler.command = ['recordweb']
handler.help = ['recordweb <url> (disabled)']
handler.tags = ['tools']

export default handler
