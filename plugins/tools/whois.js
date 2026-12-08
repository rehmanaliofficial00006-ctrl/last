// cr: Abdul MD
// .whois / .rdap — Domain registration info via private ABDUL X TECH API (/api/whois)
'use strict'

module.exports = {
  name: 'whois',
  command: ['whois', 'rdap'],
  category: 'tools',
  emoji: '🌐',
  desc: 'Domain ki RDAP/WHOIS registration info dekhein (.whois example.com)',
  usage: '<domain>',
  run: async ({ args, text, prefix, react, reply }) => {
    const p = prefix || '.'
    const domain = String(args?.[0] || text || '').trim()
    if (!domain) {
      return reply(`🌐 *Domain WHOIS / RDAP*\n\nIstemal: *${p}whois example.com*`)
    }
    if (!process.env.ABDUL_API_URL) {
      return reply('❌ *ABDUL_API_URL* set nahi hai. Railway Variables mein API URL aur key add karein.')
    }
    react?.('⏳')
    try {
      const abdulapi = require('../../lib/abdulapi.js')
      const r = await abdulapi.fetchMeta('whois', { timeout: 18000, query: 'domain=' + encodeURIComponent(domain) })
      if (!r.ok || !r.data?.result) {
        react?.('❌')
        return reply(`❌ ${r.data?.error || `WHOIS lookup fail (HTTP ${r.status})`}`)
      }
      const d = r.data.result
      const ns = Array.isArray(d.nameservers) && d.nameservers.length ? d.nameservers.slice(0, 6).join(', ') : '-'
      const st = Array.isArray(d.status) && d.status.length ? d.status.slice(0, 4).join(', ') : '-'
      const out = [
        '╭───「 🌐 *WHOIS / RDAP INFO* 」───╮',
        `│ 🏷️ *Domain*     : ${d.domain || domain}`,
        `│ 🏢 *Registrar*  : ${d.registrar || '-'}`,
        `│ 📅 *Created*    : ${d.created || '-'}`,
        `│ 🔄 *Updated*    : ${d.updated || '-'}`,
        `│ ⏰ *Expires*    : ${d.expires || '-'}`,
        `│ 🔐 *DNSSEC*     : ${d.dnssec ? 'Signed' : 'Unsigned'}`,
        `│ 📌 *Status*     : ${st}`,
        `│ 🛰️ *Nameserver* : ${ns}`,
        '╰──────────────────────────────────╯'
      ].join('\n')
      react?.('✅')
      return reply(out)
    } catch (e) {
      react?.('❌')
      return reply(`❌ WHOIS error: ${e.message}`)
    }
  }
}
