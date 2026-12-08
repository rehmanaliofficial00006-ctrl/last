// cr: Abdul MD
// Image enhancer — rewritten from dead abot-scraper to installed sharp/hdkit pipeline
'use strict'
Object.defineProperty(exports, "__esModule", { value: true });
const __hmExports = {};

async function remini2(imageBuffer) {
  if (!Buffer.isBuffer(imageBuffer) || !imageBuffer.length) {
    throw new Error('Image buffer khali hai.')
  }
  const sharp = require('sharp')
  const meta = await sharp(imageBuffer).metadata()
  const targetW = Math.min(2048, Math.max(800, Math.round((meta.width || 640) * 2)))
  return sharp(imageBuffer)
    .resize({ width: targetW, withoutEnlargement: false, kernel: 'lanczos3' })
    .sharpen({ sigma: 1.1 })
    .modulate({ saturation: 1.08 })
    .jpeg({ quality: 92 })
    .toBuffer()
}

Object.defineProperty(__hmExports, "remini2", { enumerable: true, get: () => remini2 });
Object.defineProperties(exports, Object.getOwnPropertyDescriptors(__hmExports));
