// cr: Abdul MD
// lib/ffpath.js — make sure `ffmpeg` & `ffprobe` are always on PATH (system or npm static binaries).
'use strict'
const fs = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')

function has(cmd) { try { return spawnSync(cmd, ['-version'], { stdio: 'ignore' }).status === 0 } catch { return false } }

function addBinDir(bin, targetName) {
  if (!bin || !fs.existsSync(bin)) return false
  try { fs.chmodSync(bin, 0o755) } catch {}
  const dir = path.dirname(bin)
  const want = path.join(dir, process.platform === 'win32' ? `${targetName}.exe` : targetName)
  if (!fs.existsSync(want)) {
    try { fs.symlinkSync(bin, want) } catch {
      try { fs.copyFileSync(bin, want); fs.chmodSync(want, 0o755) } catch {}
    }
  }
  const parts = String(process.env.PATH || '').split(path.delimiter)
  if (!parts.includes(dir)) process.env.PATH = dir + path.delimiter + (process.env.PATH || '')
  return has(targetName)
}

function install() {
  let ff = has('ffmpeg') ? 'System' : null
  if (!ff) {
    const cands = []
    try { cands.push(require('@ffmpeg-installer/ffmpeg').path) } catch {}
    try { cands.push(require('ffmpeg-static')) } catch {}
    for (const bin of cands) {
      if (addBinDir(bin, 'ffmpeg')) { ff = 'default'; break }
    }
  }
  if (!has('ffprobe')) {
    try { addBinDir(require('@ffprobe-installer/ffprobe').path, 'ffprobe') } catch {}
  }
  if (!ff) {
    console.log('[FFMPEG] ffmpeg nahi mila. Feature audio/video/Sticker Animation zaroorat hai ffmpeg: `apt install ffmpeg` ya `npm i @ffmpeg-installer/ffmpeg`.')
  }
  return ff
}

module.exports = { install, has }
