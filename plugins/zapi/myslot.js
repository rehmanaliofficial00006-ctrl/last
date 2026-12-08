// cr: Abdul MD
// .myslot / .botstatus — Sub-Bot Self-Service Card (Server Slot, Verification, Referral & Premium Status)
'use strict'
const config = require('../../config.js')
const subbot = require('../../lib/subbot.js')
const referral = require('../../lib/referral.js')
const pairverify = require('../../lib/pairverify.js')

module.exports = {
  name: 'myslot',
  command: ['myslot', 'botstatus'],
  category: 'info',
  emoji: '🪪',
  desc: 'Apna connected bot slot, server, verification aur referral/premium status dekhein (.myslot)',
  usage: '',
  run: async ({ sock, sender, reply }) => {
    const phone = config.toDigits(sender || sock?.user?.id || '')
    const jid = config.toJid(phone)
    const st = jid ? subbot.getStatus(jid) : { status: 'idle' }
    const ref = referral.getInfo(jid || sender)
    const verified = pairverify.isEnabled() ? pairverify.isVerified(phone) : true
    const servers = subbot.getServerList()
    const totalUsed = servers.reduce((a, s) => a + (s.used || 0), 0)
    const totalCap = subbot.getTotalCapacity()

    const lines = [
      '╭───「 🪪 *MY BOT & SLOT STATUS* 」───╮',
      `│ 📱 *Number*   : +${phone || 'unknown'}`,
      `│ 🛰️ *Bot Slot* : ${st.status === 'connected' ? `🟢 Connected (${st.serverName || ('Server ' + (st.serverId || 1))})` : (sock?.__abdulIsMain ? '👑 Main Bot' : `⚪ ${st.status || 'Not Paired'}`)}`,
      `│ 🔐 *Verified* : ${verified ? '✅ Verified' : '⏳ Pending Verification'}`,
      `│ ⭐ *Premium*  : ${ref.isPremium ? `✅ Active (${ref.premLeft > 0 ? referral.fmtLeft(ref.premLeft) : 'Owner/Lifetime'})` : `❌ Free (${ref.validCount}/${ref.minRefs} valid refs)`}`,
      `│ 🎁 *Ref Code* : \`${ref.code || '-'}\``,
      `│ 🌐 *Servers*  : ${servers.length} active (${totalUsed}/${totalCap} slots used)`,
      '╰────────────────────────────────────╯'
    ]
    if (!verified && phone) {
      lines.push('', `🔗 *Instant Verify Link:* ${pairverify.getVerifyLink(phone)}`)
    }
    return reply(lines.join('\n'))
  }
}
