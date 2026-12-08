// cr: Abdul MD
// Font helper for @napi-rs/canvas (.smeme, .ttp, cards) with bundled assets/ offline fallback
'use strict'
const fs = require('fs')
const path = require('path')
const axios = require('axios')

const FONT_URL = 'https://cdn.jsdelivr.net/gh/Napoleon-Fibonacci/assets@main/font/impact.ttf'
const BUNDLED_FALLBACKS = [
  path.join(__dirname, '..', 'assets', 'fonts', 'Outfit-Bold.ttf'),
  path.join(__dirname, '..', 'assets', 'haimiya-font.ttf')
]

function getFontFile() {
  try {
    const config = require('../config')
    if (typeof config.resolveDataPath === 'function') return config.resolveDataPath('media', 'brat', 'impact.ttf')
  } catch {}
  return path.join(__dirname, '..', 'media', 'brat', 'impact.ttf')
}

let readyFamily = null

async function ensureFont() {
  if (readyFamily) return readyFamily
  const { GlobalFonts } = require('@napi-rs/canvas')
  const fontFile = getFontFile()
  if (!fs.existsSync(fontFile)) {
    try {
      fs.mkdirSync(path.dirname(fontFile), { recursive: true })
      const res = await axios.get(FONT_URL, { responseType: 'arraybuffer', timeout: 20000 })
      const tmp = `${fontFile}.${process.pid}.tmp`
      fs.writeFileSync(tmp, Buffer.from(res.data))
      fs.renameSync(tmp, fontFile)
    } catch {}
  }
  if (fs.existsSync(fontFile)) {
    GlobalFonts.registerFromPath(fontFile, 'Impact')
    readyFamily = 'Impact'
    return readyFamily
  }
  const bundled = BUNDLED_FALLBACKS.find((p) => fs.existsSync(p))
  if (bundled) {
    GlobalFonts.registerFromPath(bundled, 'Impact')
    readyFamily = 'Impact'
    return readyFamily
  }
  readyFamily = 'sans-serif'
  return readyFamily
}

function wrapText(ctx, text, maxWidth) {
  const words = String(text).split(/\s+/).filter(Boolean)
  const lines = []
  let line = ''
  for (const w of words) {
    const test = line ? `${line} ${w}` : w
    if (line && ctx.measureText(test).width > maxWidth) {
      lines.push(line)
      line = w
    } else line = test
  }
  if (line) lines.push(line)
  return lines
}

module.exports = { ensureFont, wrapText }
