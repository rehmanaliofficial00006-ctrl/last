// cr: Abdul MD
const warns = require('../../lib/warns')
const { getTargets, isBot, userOf, getGroupInfo } = require('../../lib/utils')

module.exports = {
  name: 'warn',
  command: ['warn', 'peringatan'],
  category: 'group',
  desc: 'Dein warning ke member (kick automatic mein limit warn)',
  usage: '@user [Reason]',
  admin: true,
  run: async ({ sock, msg, from, args, config, prefix, reply }) => {
    const target = getTargets(msg, args).find((j) => !isBot(sock, j))
    if (!target) return reply(`Tag ya reply member.\nMisaal: ${prefix}warn @user spam`)

    const info = await getGroupInfo(sock, from, target)
    if (info.isAdmin) return reply('Nahi sakta hai de raha hai warning ke sesama admin.')

    const kickJid = info.memberJid || target
    const canon = info.canonicalId || userOf(kickJid)
    const reason = args.filter((a) => !a.startsWith('@') && !/^\d{8,15}$/.test(a)).join(' ')
    const limit = config.warnLimit ?? 3
    const count = warns.add(from, canon, reason)
    const tag = `@${canon}`

    if (count >= limit) {
      warns.clear(from, canon)
      if (info.isBotAdmin) {
        await sock.sendMessage(from, { text: `${tag} mencapai ${limit} warning aur nikala gaya.`, mentions: [kickJid] }, { quoted: msg })
        return sock.groupParticipantsUpdate(from, [kickJid], 'remove')
      }
      return sock.sendMessage(from, { text: `${tag} mencapai ${limit} warning, lekin bot nahi hai admin is liye nahi sakta hai removing.`, mentions: [kickJid] }, { quoted: msg })
    }
    await sock.sendMessage(
      from,
      { text: `⚠️ ${tag} diya gaya warning ${count}/${limit}${reason ? `\nAlasan: ${reason}` : ''}`, mentions: [kickJid] },
      { quoted: msg }
    )
  }
}
