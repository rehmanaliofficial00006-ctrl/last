'use strict'
const assert = require('assert')
process.env.OWNER_NUMBER = process.env.OWNER_NUMBER || '923001112223'

const hm = require('../lib/haimiyamenu.js')
const fmt = require('../lib/fmt.js')

;(async () => {
  const sampleCmds = ['zebra', 'abdul', 'blackbox', 'abdulai', 'bard', 'abdul'] // includes duplicate & unsorted
  const res = hm.sectionPage('ai', sampleCmds, '.', { page: 1, pageSize: 150, includeBack: true })
  const txt = res.text

  // 1) No "\d+\. " numbering patterns
  assert.strictEqual(/\d+\.\s/.test(txt), false, `Menu must not contain numbering, got:\n${txt}`)
  // 2) No frame chars so fmt.restyleFrames() leaves it untouched
  assert.strictEqual(fmt.restyleFrames(txt), txt, 'fmt.restyleFrames() must not alter the clean menu')

  const lines = txt.split('\n')
  assert.ok(lines[0].includes('*AI MENU* (5)'), `Unexpected header: ${lines[0]}`)
  assert.strictEqual(lines[1], '')
  assert.strictEqual(lines[lines.length - 1], '↩️ .menu')

  const cmdLines = lines.slice(2, lines.length - 2)
  assert.strictEqual(cmdLines.length, 5, 'Duplicate command should be deduplicated')
  const rendered = []
  for (const l of cmdLines) {
    assert.ok(l.startsWith('𓍼 .'), `Command line must start with "𓍼 .", got: ${l}`)
    rendered.push(l.slice('𓍼 .'.length))
  }
  const sorted = [...rendered].sort((a, b) => a.localeCompare(b))
  assert.deepStrictEqual(rendered, sorted, 'Commands must be sorted A-Z')
  assert.strictEqual(new Set(rendered).size, rendered.length, 'Every command must appear once')

  // 3) Pagination for long categories (>150 commands)
  const big = Array.from({ length: 320 }, (_, i) => `tool${String(i).padStart(3, '0')}`)
  const p1 = hm.sectionPage('tools', big, '.', { page: 1, pageSize: 150 })
  assert.strictEqual(p1.totalPages, 3)
  assert.ok(p1.text.includes('• Page 1/3'), `Expected pagination header, got: ${p1.text.split('\n')[0]}`)

  // 4) Categories list has zero "00." / "01." numbering
  const catsTxt = hm.categories(['ai', 'tools', 'fun'], '.', { ai: 10, tools: 320, fun: 50 })
  assert.strictEqual(/\d+\.\s/.test(catsTxt), false, `Categories must not contain numbering: ${catsTxt}`)

  console.log('PASS: menu-format.test.js (no numbering, 𓍼 prefix, A-Z dedupe, pagination, fmt.restyleFrames safe)')
})().catch((err) => {
  console.error('FAIL: menu-format.test.js ->', err)
  process.exitCode = 1
})
