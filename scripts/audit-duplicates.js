// cr: Abdul MD
// Usage: OWNER_NUMBER=923001112223 node scripts/audit-duplicates.js
'use strict'
const fs = require('fs')
const path = require('path')

const root = path.join(__dirname, '..')
const pluginDir = path.join(root, 'plugins')

function walk(dir) {
  const out = []
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue
    const full = path.join(dir, e.name)
    if (e.isDirectory()) out.push(...walk(full))
    else if (e.name.endsWith('.js')) out.push(full)
  }
  return out
}

const found = []
for (const full of walk(pluginDir).sort()) {
  const file = path.relative(pluginDir, full).replace(/\\/g, '/')
  try {
    const p = require(full)
    if (!p || p.hook || typeof p.run !== 'function' || !p.command) continue
    const cmds = [...new Set([].concat(p.command).map((c) => String(c).toLowerCase()))]
    found.push({ file, ported: p.__ported || 0, override: !!p.override, cmds })
  } catch {}
}

found.sort((a, b) => a.ported - b.ported || (a.file < b.file ? -1 : 1))
const contenders = new Map()
const winner = new Map()

for (const r of found) {
  for (const c of r.cmds) {
    if (!contenders.has(c)) contenders.set(c, [])
    contenders.get(c).push(`${r.file} (r${r.ported}${r.override ? '/OVR' : ''})`)
    if (r.ported && !r.override) {
      if (!winner.has(c)) winner.set(c, r.file)
    } else {
      winner.set(c, r.file)
    }
  }
}

const dups = [...contenders.entries()].filter(([, v]) => v.length > 1).sort(([a], [b]) => a.localeCompare(b))
console.log(`Loaded: ${found.length} plugins | Unique triggers: ${contenders.size} | Duplicates: ${dups.length}\n`)
for (const [cmd, list] of dups) {
  console.log(`.${cmd}  =>  WINNER: ${winner.get(cmd)}\n   contenders: ${list.join(' | ')}`)
}
