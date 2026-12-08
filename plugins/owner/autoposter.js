// cr: Abdul MD
// .autoposter — Scheduled Daily Hadith, Quran, Prayer Times & Custom Auto-Poster for Groups/Channels
'use strict'
const autoposter = require('../../lib/autoposter.js')

module.exports = {
  name: 'autoposter',
  command: ['autoposter', 'autohadith', 'islamicpost'],
  category: 'owner',
  owner: true,
  emoji: '🗓️',
  desc: 'Groups aur Channels ke liye daily Hadith/Quran/Namaz/Custom scheduled auto-poster (.autoposter)',
  usage: 'add|list|del|run|on|off',
  run: async ({ sock, from, args, prefix, react, reply }) => {
    const p = prefix || '.'
    const sub = String(args?.[0] || 'help').toLowerCase()

    if (sub === 'list') {
      const info = autoposter.listJobs()
      if (!info.jobs.length) {
        return reply(`🗓️ *Auto-Poster (${info.enabled ? 'ON' : 'OFF'} · ${info.tz})*\n\nKoi scheduled job add nahi hai.\nMisaal: *${p}autoposter add hadith 06:00 here bukhari*`)
      }
      const rows = info.jobs.map(j =>
        `• *#${j.id}* [${j.type}] ⏰ ${j.time} → \`${j.targetJid}\`${j.args ? ` (${j.args.slice(0, 40)})` : ''} · runs: ${j.runCount || 0}`
      )
      return reply(`╭───「 🗓️ *AUTO-POSTER (${info.enabled ? 'ON' : 'OFF'})* 」───╮\n│ 🕒 Timezone: ${info.tz}\n╰──────────────────────────────────╯\n\n${rows.join('\n')}`)
    }

    if (sub === 'on' || sub === 'off') {
      const en = autoposter.setEnabled(sub === 'on')
      return reply(`🗓️ Auto-Poster ab *${en ? 'ON ✅' : 'OFF ⏸️'}* hai.`)
    }

    if (sub === 'del' || sub === 'delete' || sub === 'rm') {
      const id = args?.[1]
      if (!id) return reply(`Istemal: *${p}autoposter del <id>*`)
      const ok = autoposter.removeJob(id)
      return reply(ok ? `🗑️ Job #${id} delete ho gaya.` : `❌ Job #${id} nahi mila.`)
    }

    if (sub === 'run' || sub === 'test') {
      const id = args?.[1]
      if (!id) return reply(`Istemal: *${p}autoposter run <id>*`)
      react?.('⏳')
      try {
        await autoposter.runJobNow(sock, id)
        react?.('✅')
        return reply(`✅ Job #${id} turant post kar diya gaya hai!`)
      } catch (e) {
        react?.('❌')
        return reply(`❌ Post fail: ${e.message}`)
      }
    }

    if (sub === 'add') {
      const type = args?.[1]
      const time = args?.[2]
      const rawTarget = String(args?.[3] || 'here').trim()
      const targetJid = rawTarget.toLowerCase() === 'here' ? from : rawTarget
      const extraArgs = (args || []).slice(4).join(' ')
      const res = autoposter.addJob({ type, time, targetJid, args: extraArgs })
      if (!res.ok) return reply(`❌ ${res.error}`)
      return reply([
        '✅ *Auto-Poster Job Save Ho Gaya!*',
        `• ID     : *#${res.job.id}*`,
        `• Type   : ${res.job.type}`,
        `• Time   : ${res.job.time} (${autoposter.listJobs().tz})`,
        `• Target : \`${res.job.targetJid}\``,
        ...(res.job.args ? [`• Args   : ${res.job.args}`] : []),
        `\nTurant test karne ke liye: *${p}autoposter run ${res.job.id}*`
      ].join('\n'))
    }

    return reply([
      '╭───「 🗓️ *SCHEDULED AUTO-POSTER* 」───╮',
      `│ • *${p}autoposter add hadith 06:00 here bukhari*`,
      `│ • *${p}autoposter add prayer 05:00 here Lahore,Pakistan*`,
      `│ • *${p}autoposter add quran 08:00 <jid>*`,
      `│ • *${p}autoposter add custom 21:00 here Salam!*`,
      `│ • *${p}autoposter list* — Sab jobs dekhein`,
      `│ • *${p}autoposter run <id>* — Abhi test post karein`,
      `│ • *${p}autoposter del <id>* — Job delete karein`,
      `│ • *${p}autoposter on | off* — Enable / Disable`,
      '╰────────────────────────────────────╯'
    ].join('\n'))
  }
}
