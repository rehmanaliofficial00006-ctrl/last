// cr: Abdul MD
// lib/atomicjson.js — Atomic JSON writes (unique temp file + rename) anchored to config.resolveDataPath()
'use strict'

const fs = require('fs')
const path = require('path')

function resolveDbPath(...parts) {
  try {
    const config = require('../config')
    if (typeof config.resolveDataPath === 'function') {
      return config.resolveDataPath('database', ...parts)
    }
  } catch {}
  const root = String(process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || '').trim()
  return root ? path.join(root, 'database', ...parts) : path.join(__dirname, '..', 'database', ...parts)
}

function writeJsonAtomicSync(file, data, pretty = 0) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`
  const payload = pretty ? JSON.stringify(data, null, pretty) : JSON.stringify(data)
  fs.writeFileSync(tmp, payload)
  fs.renameSync(tmp, file)
}

async function writeJsonAtomic(file, data, pretty = 0) {
  await fs.promises.mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`
  const payload = pretty ? JSON.stringify(data, null, pretty) : JSON.stringify(data)
  await fs.promises.writeFile(tmp, payload)
  await fs.promises.rename(tmp, file)
}

module.exports = { resolveDbPath, writeJsonAtomicSync, writeJsonAtomic }
