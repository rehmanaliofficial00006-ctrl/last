// cr: Abdul MD
// lib/jstore.js — Non-blocking atomic JSON store with debounced saves, resolveDataPath() & sync flush on exit
'use strict'
const fs = require('fs')
const { resolveDbPath, writeJsonAtomic, writeJsonAtomicSync } = require('./atomicjson')

const cache = new Map()

function open(name, defaults = {}) {
  if (cache.has(name)) return cache.get(name)
  const file = resolveDbPath(`${name}.json`)
  let data = JSON.parse(JSON.stringify(defaults))
  try { Object.assign(data, JSON.parse(fs.readFileSync(file, 'utf8'))) } catch {}

  let timer = null
  let writing = false
  let dirty = false

  const flushAsync = async () => {
    if (writing) { dirty = true; return }
    writing = true
    dirty = false
    try {
      await writeJsonAtomic(file, data)
    } catch (err) {
      console.log(`[JSTORE:${name}] nakaam save kar raha hai:`, err.message)
    } finally {
      writing = false
      if (dirty) flushAsync()
    }
  }

  const flush = () => {
    clearTimeout(timer)
    timer = null
    try {
      writeJsonAtomicSync(file, data)
    } catch (err) { console.log(`[JSTORE:${name}] nakaam save kar raha hai:`, err.message) }
  }

  const st = {
    get data() { return data },
    save() {
      if (timer) return
      timer = setTimeout(() => {
        timer = null
        flushAsync()
      }, 2000)
      if (timer.unref) timer.unref()
    },
    flush
  }
  cache.set(name, st)
  return st
}

process.once('exit', () => {
  for (const s of cache.values()) { try { s.flush() } catch {} }
})

module.exports = { open }
