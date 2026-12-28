import { generateWorkingPlan } from '../working-plan.js'
import { textWidthInHeights } from '../textWidth.js'

// Hertfordshire 525 (Dec 2026): Lot B and the remainder of a farm, drawn at 1:30000.
const pts = [
  ['H26', 2141035.193, -84587.646, 'placed'], ['H25', 2142309.246, -84721.091, 'placed'],
  ['T17', 2142462.145, -84773.892, 'placed'], ['1227Y', 2142587.32, -84847.74, 'peg'],
  ['R1', 2143035.302, -85123.589, 'peg'], ['RA123N', 2143195.282, -84963.977, 'found'],
  ['RBN', 2145133.338, -83030.066, 'found'], ['RB1', 2143158.952, -82440.184, 'found'],
  ['FSB', 2141404.388, -86750.758, 'found'], ['FORT', 2140365.412, -85264.902, 'found'],
  ['CUM3', 2141699.979, -85018.171, 'found'], ['CUM4', 2142007.224, -85050.56, 'found'],
  ['CUM1', 2142041.725, -84724.733, 'found'], ['6B', 2143046.533, -85112.428, 'placed'],
  ['CUM2', 2141734.565, -84692.561, 'found'],
]
const spec = (label = 'LOT B') => ({
  scale: 25000, orientation: 'landscape',
  beacons: pts.map(([name, X, Y, symbol]) => ({ name, X, Y, symbol, label: 'auto' })),
  parcels: [{ label, ring: ['H26', 'H25', 'T17', '1227Y', 'R1', 'RA123N', 'RBN', 'RB1'] }],
  title: ['WORKING PLAN OF', 'LOT B OF HERTFORDSHIRE', 'OF FIFE SCOTT BLOCK', 'GWELO DISTRICT'],
  certificate: { line1: 'Surveyed by me,', line2: 'Land Surveyor' }, approvalBox: true,
  notes: [{ text: 'Railway Strip of Hertfordshire', X: 2144342.4627, Y: -82078.0327, side: { from: 'RBN', to: 'RB1' } }],
  roads: [{ name: 'Road', from: 'H26', to: 'H25', part: 'name' }, { name: '31,49m', from: 'H26', to: 'H25', part: 'width' }],
  contiguous: [{ from: 'RBN', to: 'RB1', end: 'both' }],
  remainderBoundary: [{ from: 'FORT', to: 'FSB' }, { from: 'FSB', to: 'R1' }, { from: 'H26', to: 'FORT' }],
  remainderLabel: 'REMAINDER', remainderRing: ['FORT', 'FSB', 'R1', '1227Y', 'T17', 'H25', 'H26'],
})

/** Every text of the drawing: { s, x, y, h, rot, align, layer } in drawing units. */
const texts = (dxf) => {
  const L = dxf.split(/\r?\n/), out = []
  for (let i = 0; i < L.length - 1; i += 2) {
    if (L[i].trim() !== '0' || L[i + 1].trim() !== 'TEXT') continue
    const g = {}
    for (let j = i + 2; j < L.length - 1 && L[j].trim() !== '0'; j += 2) g[L[j].trim()] ??= L[j + 1].trim()
    const c = g['72'] && g['72'] !== '0' && g['11'] !== undefined
    out.push({ s: g['1'], x: +(c ? g['11'] : g['10']), y: +(c ? g['21'] : g['20']), h: +g['40'], rot: +(g['50'] ?? 0), align: +(g['72'] ?? 0) })
  }
  return out
}
/** Upright box of a text, as printed. */
const box = (t) => {
  const w = t.h * textWidthInHeights(t.s), a = (t.rot * Math.PI) / 180
  const u0 = t.align === 1 ? -w / 2 : t.align === 2 ? -w : 0
  const c = [[u0, 0], [u0 + w, 0], [u0 + w, t.h], [u0, t.h]]
    .map(([u, v]) => [t.x + u * Math.cos(a) - v * Math.sin(a), t.y + u * Math.sin(a) + v * Math.cos(a)])
  return [Math.min(...c.map((p) => p[0])), Math.min(...c.map((p) => p[1])), Math.max(...c.map((p) => p[0])), Math.max(...c.map((p) => p[1]))]
}
const meet = (p, q) => p[0] < q[2] && p[2] > q[0] && p[1] < q[3] && p[3] > q[1]

describe('working plan of a lot', () => {
  const all = texts(generateWorkingPlan(spec()).dxf)

  test('6B names no stand 6 where the land has lots, and still does where stands are numbered', () => {
    expect(all.some((t) => t.s === '6B')).toBe(true)
    expect(all.filter((t) => t.s === '6')).toEqual([])
    expect(texts(generateWorkingPlan(spec('403')).dxf).some((t) => t.s === '6')).toBe(true)
  })

  test('the neighbour\'s name stands clear of the grid figures', () => {
    const strip = all.filter((t) => t.s === 'Railway Strip of Hertfordshire')
    const grid = all.filter((t) => /^[XY] = /.test(t.s))
    expect(strip).toHaveLength(1)
    expect(grid.length).toBeGreaterThanOrEqual(8)
    expect(grid.filter((g) => meet(box(g), box(strip[0]))).map((g) => g.s)).toEqual([])
  })

  test('the road\'s width is lettered beside its own side, not past its end', () => {
    const at = (s) => { const b = box(all.find((t) => t.s === s || t.s.endsWith(` ${s}`))); return [(b[1]), b[3]] }
    // set with the road's name now, as one label ("Road 31,49m")
    const [lo, hi] = at('31,49m')
    // the side runs nearly north-south: its beacons' names stand just beyond its two ends
    expect(hi).toBeLessThan(at('H26')[0])
    expect(lo).toBeGreaterThan(at('H25')[1])
  })
})

// INSET 2 (R1 and 6B, 16 m apart) was headed "INSET 2 (NOT TO SCALE)" on one line, across its north point and frame.
test.each(['A3', 'A4'])('an inset heading keeps clear of its north point and frame (%s)', (sheetSize) => {
  const trig = [['170/P', 2136777.89, -81600], ['49/T', 2146857.23, -88700], ['50/T', 2149103.82, -88963.45], ['176/P', 2148000, -71000]]
  const s = spec()
  const out = generateWorkingPlan({ ...s, scale: 30000, sheetSize,
    inset: { beacons: [...trig.map(([name, X, Y]) => ({ name, X, Y, symbol: 'trig' })), s.beacons[0]] } })
  const mm = (u) => (u * 1000) / out.scale
  const ops = out.model.doc.ops
  const heads = ops.filter((o) => o.t === 'text' && o.style === 'ARIAL-BOLD' && /^(INSET \d|\()|SCALE\)$/.test(o.str))
  expect(heads.map((o) => o.str).join(' ')).toContain('INSET 2 (NOT TO SCALE)')
  const norths = ops.filter((o) => o.t === 'text' && o.layer === 'NORTH-ARROW')
  expect(norths.length).toBeGreaterThan(1)
  for (const h of heads) {
    const x0 = mm(h.at[0]), x1 = x0 + textWidthInHeights(h.str, { bold: true }) * mm(h.height)
    for (const n of norths) {
      const nx = mm(n.at[0]), dy = Math.abs(mm(n.at[1]) - mm(h.at[1]))
      if (dy < 14 && nx > x0) expect(x1).toBeLessThan(nx - 1.5)
    }
  }
})
