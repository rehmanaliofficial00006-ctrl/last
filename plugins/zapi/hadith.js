// cr: Abdul MD
// .hadith — Look up or search Hadith (Arabic, English, Reference, Grade) via private ABDUL X TECH API (/api/hadith)
'use strict'

const KNOWN_BOOKS = new Set([
  'bukhari', 'muslim', 'abudawud', 'abu-dawud', 'tirmidhi', 'nasai',
  'ibnmajah', 'ibn-majah', 'malik', 'nawawi', 'qudsi', 'dehlawi'
])

module.exports = {
  name: 'hadith',
  command: ['hadith', 'hadees'],
  category: 'islamic',
  emoji: '📖',
  desc: 'Hadith number ya keyword se talash karein (.hadith bukhari 1 | .hadith intentions)',
  usage: '<book> <number> ya <search text>',
  run: async ({ text, prefix, react, reply }) => {
    const p = prefix || '.'
    const raw = String(text || '').trim()
    if (!raw) {
      return reply([
        '╭───「 📖 *HADITH LOOKUP* 」───╮',
        `│ • Number : *${p}hadith bukhari 1*`,
        `│ • Search : *${p}hadith intentions*`,
        `│ • In Book: *${p}hadith muslim prayer*`,
        '│',
        '│ 📚 *Books*: bukhari, muslim, abudawud,',
        '│ tirmidhi, nasai, ibnmajah, malik, nawawi',
        '╰──────────────────────────────╯'
      ].join('\n'))
    }
    if (!process.env.ABDUL_API_URL) {
      return reply('❌ *ABDUL_API_URL* set nahi hai. Railway Variables mein API URL aur key add karein.')
    }

    const parts = raw.split(/\s+/)
    const params = new URLSearchParams()
    const firstLower = parts[0].toLowerCase()
    if (KNOWN_BOOKS.has(firstLower) && parts.length >= 2 && /^#?\d+$/.test(parts[1])) {
      params.set('book', firstLower)
      params.set('number', parts[1].replace(/^#/, ''))
    } else if (KNOWN_BOOKS.has(firstLower) && parts.length >= 2) {
      params.set('book', firstLower)
      params.set('q', parts.slice(1).join(' '))
    } else {
      params.set('q', raw)
    }

    react?.('⏳')
    try {
      const abdulapi = require('../../lib/abdulapi.js')
      const r = await abdulapi.fetchMeta('hadith', { timeout: 25000, query: params.toString() })
      if (!r.ok || !r.data?.result) {
        react?.('❌')
        return reply(`❌ ${r.data?.error || `Hadith lookup fail (HTTP ${r.status})`}`)
      }
      const d = r.data.result
      const lines = [
        '╭───「 📖 *HADITH* 」───╮',
        `│ 📚 *Reference* : ${d.reference || '-'}`,
        `│ ✅ *Grade*     : ${d.grade || '-'}`,
        '╰──────────────────────╯'
      ]
      if (d.arabic) lines.push('', String(d.arabic).slice(0, 1400))
      if (d.english) lines.push('', String(d.english).slice(0, 1800))
      if (Array.isArray(d.results) && d.results.length > 1) {
        lines.push('', `🔎 *Mazeed matches (${d.results.length - 1}):*`)
        for (const item of d.results.slice(1, 4)) {
          lines.push(`• ${item.reference} (${item.grade}): ${String(item.english || '').slice(0, 120)}…`)
        }
      }
      react?.('✅')
      return reply(lines.join('\n'))
    } catch (e) {
      react?.('❌')
      return reply(`❌ Hadith error: ${e.message}`)
    }
  }
}
