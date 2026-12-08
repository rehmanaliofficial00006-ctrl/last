// cr: Abdul MD
// Dola AI — routed via ABDUL X TECH API (/api/aichat: Gemini -> Groq -> OpenRouter fallback)
// Puppeteer / Chromium dependency removed for lightweight Railway deployment.

export async function dolaChat(prompt) {
  const q = String(prompt || '').trim()
  if (!q) return { status: false, prompt: '', error: 'Prompt sawal khali nahi ho sakta.' }

  const base = String(process.env.ABDUL_API_URL || '').trim().replace(/\/+$/, '')
  const key = String(process.env.ABDUL_API_KEY || '').trim()
  if (base && key) {
    try {
      const r = await fetch(`${base}/api/aichat?text=${encodeURIComponent(q)}`, {
        headers: { 'x-api-key': key },
        signal: AbortSignal.timeout(30000)
      })
      const d = await r.json().catch(() => null)
      const ans = d?.result?.reply || d?.result?.text || (typeof d?.result === 'string' ? d.result : '') || d?.reply
      if (r.ok && ans) return { status: true, prompt: q, result: String(ans).trim() }
    } catch {}
  }

  // Keyless fallback (Pollinations)
  try {
    const r = await fetch('https://gen.pollinations.ai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'openai', messages: [{ role: 'user', content: q }] }),
      signal: AbortSignal.timeout(25000)
    })
    const d = await r.json().catch(() => null)
    const ans = d?.choices?.[0]?.message?.content
    if (r.ok && ans) return { status: true, prompt: q, result: String(ans).trim() }
  } catch {}

  return { status: false, prompt: q, error: 'AI service is waqt unavailable hai. ABDUL_API_URL aur ABDUL_API_KEY set karein.' }
}

let handler = async (m, { text, prefix, command, reply }) => {
  const query = String(text || m.quoted?.text || '').trim()
  if (!query) return reply(`*Misaal:*\n${prefix || '.'}${command} rekomendasi film sci-fi Best`)
  try {
    await m.react?.('⏳')
    const res = await dolaChat(query)
    if (!res.status) throw new Error(res.error)
    await m.react?.('✅')
    return reply(res.result)
  } catch (e) {
    await m.react?.('❌')
    return reply(`❌ Nakaam: ${e?.message || e}`)
  }
}

handler.command = ['dola', 'dolaai']
handler.help = ['dola <pertanyaan>']
handler.tags = ['ai']
handler.limit = true

export default handler
