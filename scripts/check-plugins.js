#!/usr/bin/env node
// cr: Abdul MD
// scripts/check-plugins.js — Requires every plugin and prints a per-category audit:
//   loaded OK | missing module | missing env key | load error
// Usage: OWNER_NUMBER=923001112223 node scripts/check-plugins.js
'use strict'

const fs = require('fs')
const path = require('path')

process.env.OWNER_NUMBER = process.env.OWNER_NUMBER || '923001112223'
process.env.SKIP_BOOTSTRAP = '1'

const ROOT = path.join(__dirname, '..')
const PLUGIN_DIR = path.join(ROOT, 'plugins')

try { require(path.join(ROOT, 'lib/sharpguard.js')).install() } catch {}
try { require(path.join(ROOT, 'settings.js')) } catch {}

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

const ENV_RE = /process\.env\.([A-Z][A-Z0-9_]{2,})/g
const IGNORED_ENV = new Set(['NODE_ENV', 'PORT', 'SERVER_PORT', 'DATA_DIR', 'RAILWAY_VOLUME_MOUNT_PATH', 'RAILWAY_ENVIRONMENT', 'RAILWAY_PROJECT_ID', 'HOME', 'PATH', 'PREFIX', 'TMPDIR', 'TZ', 'OWNER_NUMBER'])

const byCat = {}
const ensureCat = (c) => (byCat[c] ||= { ok: 0, missingModule: [], missingEnv: [], loadError: [] })

for (const full of walk(PLUGIN_DIR).sort()) {
  const rel = path.relative(PLUGIN_DIR, full).replace(/\\/g, '/')
  const cat = rel.includes('/') ? rel.split('/')[0] : 'root'
  const bucket = ensureCat(cat)

  const src = fs.readFileSync(full, 'utf8')
  const envKeys = new Set()
  let m
  while ((m = ENV_RE.exec(src)) !== null) {
    if (!IGNORED_ENV.has(m[1]) && !String(process.env[m[1]] || '').trim()) envKeys.add(m[1])
  }

  try {
    const mod = require(full)
    if (!mod) {
      bucket.loadError.push(`${rel}: empty export`)
      continue
    }
    bucket.ok++
    if (envKeys.size) bucket.missingEnv.push(`${rel} (${[...envKeys].join(', ')})`)
  } catch (err) {
    const msg = String(err?.message || err).split('\n')[0]
    if (err?.code === 'MODULE_NOT_FOUND' || /Cannot find module/i.test(msg)) {
      const mm = msg.match(/Cannot find module ['"]([^'"]+)['"]/i)
      bucket.missingModule.push(`${rel} -> ${mm ? mm[1] : msg}`)
    } else {
      bucket.loadError.push(`${rel} -> ${msg}`)
    }
  }
}

let totOk = 0, totMod = 0, totEnv = 0, totErr = 0
console.log('=== ABDUL MD PLUGIN AUDIT BY CATEGORY ===\n')
console.log(`${'Category'.padEnd(16)} | ${'OK'.padStart(5)} | ${'MissMod'.padStart(7)} | ${'MissEnv'.padStart(7)} | ${'LoadErr'.padStart(7)}`)
console.log('-'.repeat(56))
for (const cat of Object.keys(byCat).sort()) {
  const b = byCat[cat]
  totOk += b.ok
  totMod += b.missingModule.length
  totEnv += b.missingEnv.length
  totErr += b.loadError.length
  console.log(
    `${cat.padEnd(16)} | ${String(b.ok).padStart(5)} | ${String(b.missingModule.length).padStart(7)} | ${String(b.missingEnv.length).padStart(7)} | ${String(b.loadError.length).padStart(7)}`
  )
}
console.log('-'.repeat(56))
console.log(`${'TOTAL'.padEnd(16)} | ${String(totOk).padStart(5)} | ${String(totMod).padStart(7)} | ${String(totEnv).padStart(7)} | ${String(totErr).padStart(7)}\n`)

if (totMod) {
  console.log('--- MISSING MODULES ---')
  for (const cat of Object.keys(byCat).sort()) for (const x of byCat[cat].missingModule) console.log('  ' + x)
}
if (totErr) {
  console.log('\n--- LOAD ERRORS ---')
  for (const cat of Object.keys(byCat).sort()) for (const x of byCat[cat].loadError) console.log('  ' + x)
}
if (totEnv) {
  console.log('\n--- PLUGINS WITH OPTIONAL UNSET ENV KEYS (sample first 40) ---')
  let shown = 0
  for (const cat of Object.keys(byCat).sort()) {
    for (const x of byCat[cat].missingEnv) {
      if (shown++ < 40) console.log('  ' + x)
    }
  }
  if (totEnv > 40) console.log(`  ... (+${totEnv - 40} more)`)
}
