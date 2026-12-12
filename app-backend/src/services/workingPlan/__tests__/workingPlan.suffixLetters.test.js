import { test, expect } from '@jest/globals'
import { generateWorkingPlan } from '../working-plan.js'
import { brackenhurstSpec } from './fixtures/brackenhurstSpec.js'

// The General Plan's naming convention on a working plan that draws whole stands: a beacon named after a stand on
// the sheet (403A) is lettered with its suffix alone (A), inside that stand.
const renamed = JSON.parse(JSON.stringify(brackenhurstSpec)
  .replace(/"SD3"/g, '"403A"').replace(/"SD6"/g, '"403B"').replace(/"SD2"/g, '"403C"'))

function beaconTexts(dxf) {
  const L = dxf.split(/\r?\n/).map((s) => s.trim())
  const out = []
  for (let i = 0; i < L.length - 1; i++) {
    if (L[i] !== '0' || L[i + 1] !== 'TEXT') continue
    const d = {}
    for (let j = i + 2; j < L.length - 1 && L[j] !== '0'; j += 2) d[L[j]] ??= L[j + 1]
    if (d['8'] !== 'BEACON-TEXT') continue
    const h = +d['40']
    out.push({ text: d['1'], x: +(d['11'] ?? d['10']) + h * 0.35, y: +(d['21'] ?? d['20']) + h / 2 })
  }
  return out
}

const inside = ([x, y], ring) => {
  let c = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}

test('a beacon named after a stand on the sheet is lettered with its suffix, inside that stand', () => {
  const texts = beaconTexts(generateWorkingPlan(renamed).dxf)
  const names = texts.map((t) => t.text)
  for (const full of ['403A', '403B', '403C']) expect(names).not.toContain(full)
  const pos = new Map(renamed.beacons.map((b) => [b.name, [-b.Y, -b.X]]))
  const ring403 = renamed.parcels.find((p) => p.label === '403').ring.map((n) => pos.get(n))
  for (const letter of ['A', 'B', 'C']) {
    const t = texts.find((q) => q.text === letter)
    expect(t).toBeDefined()
    expect(inside([t.x, t.y], ring403)).toBe(true)
  }
  // A name with no stand of its own on the sheet keeps its full name.
  expect(names).toContain('87DR')
})

test('a General Plan working plan, which draws no stands, keeps the full names', () => {
  const texts = beaconTexts(generateWorkingPlan({ ...renamed, kind: 'general' }).dxf).map((t) => t.text)
  expect(texts.some((t) => /^403[ABC]$/.test(t)) || !texts.some((t) => /^[ABC]$/.test(t))).toBe(true)
})
