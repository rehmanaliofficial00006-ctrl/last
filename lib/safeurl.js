// cr: Abdul MD
// lib/safeurl.js — lein URL se user ke sath Safe (anti-SSRF)
//
// Feature jo download kar raha link kiriman user (swgc, stalk, wagera) nahi ijazat sakta hai disuruh open kar raha hai Address
// internal server (localhost, 192.168.x.x, metadata cloud 169.254.x.x, 6to4, IPv4-mapped/compat IPv6, wagera).
// Sab Address checked pehle opened, including har pengalihan (redirect).
'use strict'

const dns = require('dns').promises
const net = require('net')

const blockedIps = new net.BlockList()
;[
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]
].forEach(([a, p]) => blockedIps.addSubnet(a, p, 'ipv4'))

;[
  ['::', 96],             // IPv4-compatible IPv6 (also covers :: and ::1)
  ['::ffff:0:0:0', 96],   // IPv4-translated SIIT
  ['64:ff9b::', 96],      // NAT64 well-known prefix
  ['64:ff9b:1::', 48],    // NAT64 local-use prefix
  ['100::', 64],          // Discard-only
  ['2001::', 32],         // Teredo tunneling
  ['2001:db8::', 32],     // Documentation
  ['2002::', 16],         // 6to4 tunneling
  ['fc00::', 7],          // Unique local IPv6
  ['fe80::', 10],         // Link-local IPv6 (fe80:: - febf::)
  ['fec0::', 10],         // Deprecated site-local IPv6
  ['ff00::', 8]           // Multicast IPv6
].forEach(([a, p]) => blockedIps.addSubnet(a, p, 'ipv6'))

function expandIPv6(ip) {
  let addr = ip.toLowerCase()
  const lastColon = addr.lastIndexOf(':')
  if (lastColon !== -1 && addr.slice(lastColon + 1).includes('.')) {
    const v4 = addr.slice(lastColon + 1).split('.').map(Number)
    if (v4.length !== 4 || v4.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null
    const hi = ((v4[0] << 8) | v4[1]).toString(16)
    const lo = ((v4[2] << 8) | v4[3]).toString(16)
    addr = addr.slice(0, lastColon + 1) + hi + ':' + lo
  }
  const halves = addr.split('::')
  if (halves.length > 2) return null
  const left = halves[0] ? halves[0].split(':') : []
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const fill = 8 - (left.length + right.length)
  if ((halves.length === 1 && fill !== 0) || fill < 0) return null
  const parts = [...left, ...Array(fill).fill('0'), ...right]
  if (parts.length !== 8) return null
  const nums = parts.map((p) => parseInt(p, 16))
  if (nums.some((n) => Number.isNaN(n) || n < 0 || n > 0xffff)) return null
  return nums
}

function privateIp(raw) {
  const ip = String(raw || '').trim().replace(/^\[|\]$/g, '').split('%')[0]
  const fam = net.isIP(ip)
  if (fam === 4) return blockedIps.check(ip, 'ipv4')
  if (fam === 6) {
    if (blockedIps.check(ip, 'ipv6')) return true
    const g = expandIPv6(ip)
    if (!g) return true
    if (g[0] === 0x2002) return true // 6to4
    if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) return true // ::/96
    if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff) {
      const v4 = `${g[6] >> 8}.${g[6] & 0xff}.${g[7] >> 8}.${g[7] & 0xff}`
      return blockedIps.check(v4, 'ipv4')
    }
    return false
  }
  return true
}

async function assertPublicUrl(raw) {
  let u
  try {
    u = new URL(String(raw))
  } catch {
    throw new Error('URL ghalat hai')
  }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Sirf link http/https jo allowed')
  if (u.username || u.password) throw new Error('URL nahi ijazat loading kredensial')
  const host = u.hostname.replace(/^\[|\]$/g, '').split('%')[0].toLowerCase().replace(/\.$/, '')
  if (!host) throw new Error('Address nahi allowed')
  if (!net.isIP(host) && (!host.includes('.') || /(^|\.)(localhost|local|internal|localdomain|lan|home)$/i.test(host))) {
    throw new Error('Address nahi allowed')
  }
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true })
  if (!addrs.length || addrs.some((a) => privateIp(a.address))) throw new Error('Address nahi allowed')
  return u
}

// -> { buffer, contentType, url }
async function fetchPublic(raw, { maxBytes = 25 * 1024 * 1024, timeout = 30000, headers = {}, hops = 3 } = {}) {
  let url = String(raw)
  for (let i = 0; i <= hops; i++) {
    await assertPublicUrl(url)
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', ...headers },
      redirect: 'manual',
      signal: AbortSignal.timeout(timeout)
    })
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      res.body?.cancel?.().catch(() => {})
      url = new URL(res.headers.get('location'), url).href
      continue
    }
    if (!res.ok) {
      res.body?.cancel?.().catch(() => {})
      throw new Error(`HTTP ${res.status}`)
    }
    if (Number(res.headers.get('content-length') || 0) > maxBytes) {
      res.body?.cancel?.().catch(() => {})
      throw new Error('File bohot bada hai')
    }
    const chunks = []
    let size = 0
    if (res.body && typeof res.body[Symbol.asyncIterator] === 'function') {
      for await (const chunk of res.body) {
        size += chunk.length
        if (size > maxBytes) {
          res.body?.cancel?.().catch(() => {})
          throw new Error('File bohot bada hai')
        }
        chunks.push(chunk)
      }
    } else {
      const buf = Buffer.from(await res.arrayBuffer())
      if (buf.length > maxBytes) throw new Error('File bohot bada hai')
      chunks.push(buf)
    }
    return { buffer: Buffer.concat(chunks), contentType: res.headers.get('content-type') || '', url }
  }
  throw new Error('Bohot zyada hai pengalihan')
}

module.exports = { assertPublicUrl, fetchPublic, privateIp }
