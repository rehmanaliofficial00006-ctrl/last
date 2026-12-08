// cr: Abdul MD
// lib/store.js — Non-blocking atomic JSON store with debounced saves & resolveDataPath()
'use strict'
const fs = require('fs')
const { resolveDbPath, writeJsonAtomic, writeJsonAtomicSync } = require('./atomicjson')

const stores = new Map()

function createStore(name, defaults = {}) {
  if (stores.has(name)) return stores.get(name)

  const file = resolveDbPath(`${name}.json`)
  const data = JSON.parse(JSON.stringify(defaults))
  try {
    Object.assign(data, JSON.parse(fs.readFileSync(file, 'utf8')))
  } catch {}

  let timer = null
  let writing = false
  let dirty = false

  const writeAsync = async () => {
    if (writing) { dirty = true; return }
    writing = true
    dirty = false
    try {
      await writeJsonAtomic(file, data)
    } catch (err) {
      console.log(`[STORE:${name}] nakaam save kar raha hai:`, err.message)
    } finally {
      writing = false
      if (dirty) writeAsync()
    }
  }

  const writeSync = () => {
    try {
      writeJsonAtomicSync(file, data)
    } catch (err) {
      console.log(`[STORE:${name}] nakaam save kar raha hai:`, err.message)
    }
  }

  const save = () => {
    if (timer) return
    timer = setTimeout(() => {
      timer = null
      writeAsync()
    }, 2000)
    if (timer.unref) timer.unref()
  }

  const store = { data, save, flush: () => { clearTimeout(timer); timer = null; writeSync() } }
  stores.set(name, store)
  return store
}

const flushAll = () => stores.forEach((s) => s.flush())
process.once('exit', flushAll)
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.once(sig, () => {
    flushAll()
    process.exit(0)
  })
}

module.exports = { createStore, flushAll }
