import { describe, test, expect } from '@jest/globals'
import { generateWorkingPlan } from '../working-plan.js'
import { brackenhurstSpec } from './fixtures/brackenhurstSpec.js'
import { sr237Spec } from './fixtures/sr237Spec.js'
import { masunungureSpec } from './fixtures/masunungureSpec.js'

/** LINE entities on the CONNECTION layer, as [[e, n], [e, n]] (DXF x = easting = -Y, y = northing = -X). */
function connectionLines(dxf) {
  const L = dxf.split('\n').map((l) => l.trim())
  const out = []
  for (let i = 0; i < L.length - 1; i++) {
    if (L[i] !== '0' || L[i + 1] !== 'LINE') continue
    const d = {}
    for (let j = i + 2; j < L.length - 1 && L[j] !== '0'; j += 2) d[L[j]] ??= L[j + 1]
    if (d['8'] === 'CONNECTION') out.push([[+d['10'], +d['20']], [+d['11'], +d['21']]])
  }
  return out
}
const B = (name) => brackenhurstSpec.beacons.find((b) => b.name === name)
const ground = (b) => [-b.Y, -b.X]
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1])

// A connection is the survey's tie from a corner to a beacon off its boundary (SR 237: SLE -> DB, 455,67 m). The
// working plan draws it dashed wherever both ends are drawn: on the figure, or in the inset that holds the far end.
describe('connections on the working plan', () => {
  test('a tie between two beacons of the figure is one dashed line from sign rim to sign rim', () => {
    const out = generateWorkingPlan({ ...brackenhurstSpec, connections: [{ from: 'SD1', to: 'SD3' }] })
    const lines = connectionLines(out.dxf)
    expect(lines).toHaveLength(1)
    const [a, b] = lines[0]
    const sd1 = ground(B('SD1')), sd3 = ground(B('SD3'))
    // starts at SD1 and ends at SD3, short of each centre by the sign's reach (under 2 m at the sheet's scale)
    expect(dist(a, sd1)).toBeGreaterThan(0)
    expect(dist(a, sd1)).toBeLessThan(2.5 * out.scale / 1000)
    expect(dist(b, sd3)).toBeGreaterThan(0)
    expect(dist(b, sd3)).toBeLessThan(2.5 * out.scale / 1000)
  })

  test('the layer is declared dashed', () => {
    const dxf = generateWorkingPlan({ ...brackenhurstSpec, connections: [{ from: 'SD1', to: 'SD3' }] }).dxf
    const L = dxf.split('\n').map((l) => l.trim())
    const i = L.findIndex((l, k) => l === 'CONNECTION' && L[k - 1] === '2')
    expect(i).toBeGreaterThan(0)
    expect(L.slice(i, i + 12)).toContain('PLANDASH')
  })

  test('a tie along a drawn side is that side, and is not drawn again', () => {
    expect(connectionLines(generateWorkingPlan({ ...brackenhurstSpec, connections: [{ from: 'SD4', to: '86B' }] }).dxf))
      .toHaveLength(0)
  })

  test('a tie naming a beacon the sheet does not hold draws nothing', () => {
    expect(connectionLines(generateWorkingPlan({ ...brackenhurstSpec, connections: [{ from: 'SD1', to: 'NOPE' }] }).dxf))
      .toHaveLength(0)
  })

  const farPlan = (spec, metres) => {
    const sd1 = B('SD1')
    const far = { name: 'DB', X: sd1.X + metres, Y: sd1.Y, symbol: 'found' }
    return generateWorkingPlan({ ...spec, beacons: [...spec.beacons, far], connections: [{ from: 'SD1', to: 'DB' }] })
  }
  const notFromFigure = (line) => Math.min(dist(line[0], ground(B('SD1'))), dist(line[1], ground(B('SD1'))))
  // The inset's line, not the ray the figure draws from SD1 (the figure's ray starts at SD1's sign).
  const farTie = (spec, metres) => connectionLines(farPlan(spec, metres).dxf).filter((l) => notFromFigure(l) > 5)

  test('a tie to a far mark is drawn in the outlying-marks map that holds it, not across the figure', () => {
    // 700 m from the survey, as DB is from SR 237: too far for the figure. With no control the sheet has no trig
    // map, so the mark goes to the outlying-marks map.
    const { inset, ...noControl } = brackenhurstSpec
    const lines = farTie(noControl, 700)
    expect(lines).toHaveLength(1)
    // drawn at the inset's scale: far shorter on the sheet than the 700 m tie on the figure's ground
    expect(dist(lines[0][0], lines[0][1])).toBeLessThan(700 / 4)
    expect(notFromFigure(lines[0])).toBeGreaterThan(5)
  })

  test('a tie to a far mark moved to the trig map is drawn there, from the survey\'s place on that map', () => {
    // At the trig map's scale a 700 m tie is shorter than the two signs it joins, and nothing is left to draw;
    // 3 km shows.
    const lines = farTie(brackenhurstSpec, 3000)
    expect(lines).toHaveLength(1)
    expect(dist(lines[0][0], lines[0][1])).toBeLessThan(3000 / 4)
    expect(notFromFigure(lines[0])).toBeGreaterThan(5)
  })

  test('the figure still carries the connecting data of a tie to a mark it sets aside: a ray, its distance, the name', () => {
    const out = farPlan(brackenhurstSpec, 700)
    const sd1 = ground(B('SD1'))
    const ray = connectionLines(out.dxf).filter((l) => notFromFigure(l) <= 5)
    expect(ray).toHaveLength(1)
    const [a, b] = ray[0]
    // leaves SD1's sign toward DB (due south: X grows, so the northing falls), far shorter than the tie itself
    expect(dist(a, sd1)).toBeLessThan(2.5 * out.scale / 1000)
    expect(b[1]).toBeLessThan(a[1])
    expect(Math.abs(b[0] - a[0])).toBeLessThan(0.01)
    expect(dist(a, b)).toBeLessThan(60 * out.scale / 1000)
    const L = out.dxf.split('\n').map((l) => l.trim())
    const texts = []
    for (let i = 0; i < L.length - 1; i++) {
      if (L[i] !== '0' || L[i + 1] !== 'TEXT') continue
      const d = {}
      for (let j = i + 2; j < L.length - 1 && L[j] !== '0'; j += 2) d[L[j]] ??= L[j + 1]
      if (d['8'] === 'CONNECTION') texts.push(d['1'])
    }
    expect(texts).toEqual(expect.arrayContaining(['700,00m', 'DB']))
  })
})

// A road side whose Boundaries & Abutters setting carries the road on past its corners (offshoots) is drawn so on
// the working plan as on the diagram: a dashed stub along the side's own line beyond each terminal. SR 237: the
// road past SLE is stand 1345's boundary.
describe('road offshoots on the working plan', () => {
  const adjoining = (dxf) => {
    const L = dxf.split('\n').map((l) => l.trim())
    const out = []
    for (let i = 0; i < L.length - 1; i++) {
      if (L[i] !== '0' || L[i + 1] !== 'LINE') continue
      const d = {}
      for (let j = i + 2; j < L.length - 1 && L[j] !== '0'; j += 2) d[L[j]] ??= L[j + 1]
      if (d['8'] === 'ADJOINING') out.push([[+d['10'], +d['20']], [+d['11'], +d['21']]])
    }
    return out
  }
  test('a stub carries the side on past each terminal named', () => {
    const ring = brackenhurstSpec.parcels[0].ring
    const [from, to] = [ring[0], ring[1]]
    const before = adjoining(generateWorkingPlan(brackenhurstSpec).dxf)
    const out = generateWorkingPlan({ ...brackenhurstSpec, roadOffshoots: [{ from, to, end: 'to' }] })
    const added = adjoining(out.dxf).filter((l) => !before.some((m) => dist(m[0], l[0]) < 1e-6 && dist(m[1], l[1]) < 1e-6))
    expect(added).toHaveLength(1)
    const A = ground(B(from)), T = ground(B(to))
    const [s, e] = added[0]
    // starts beyond the terminal and runs on in the side's own direction
    expect(dist(s, T)).toBeLessThan(2.5 * out.scale / 1000)
    const ux = (T[0] - A[0]) / dist(A, T), uy = (T[1] - A[1]) / dist(A, T)
    expect(((e[0] - s[0]) * ux + (e[1] - s[1]) * uy) / dist(s, e)).toBeCloseTo(1, 6)
  })
})

// A neighbour's name stays on its own side of the stubs leaving its side's corners: the stub is the boundary
// between it and the next neighbour. SR 237's 1344, on a 7 m side, was set below the 1344/1345 offshoot, in 1345.
describe('neighbour names and the stubs beside them', () => {
  const textsAt = (dxf, text) => {
    const L = dxf.split('\n').map((l) => l.trim())
    const out = []
    for (let i = 0; i < L.length - 1; i++) {
      if (L[i] !== '0' || L[i + 1] !== 'TEXT') continue
      const d = {}
      for (let j = i + 2; j < L.length - 1 && L[j] !== '0'; j += 2) d[L[j]] ??= L[j + 1]
      if (d['1'] === text) out.push([+(d['11'] ?? d['10']), +(d['21'] ?? d['20'])])
    }
    return out
  }
  const crosses = (p, q, a, b) => {
    const o = (u, v, w) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0])
    return o(p, q, a) * o(p, q, b) < 0 && o(a, b, p) * o(a, b, q) < 0
  }
  test('the way from a side\'s middle to its neighbour\'s name crosses no stub', () => {
    const ring = brackenhurstSpec.parcels[0].ring
    const sides = ring.map((n, i) => [n, ring[(i + 1) % ring.length]])
    for (const [from, to] of sides) {
      const a = ground(B(from)), b = ground(B(to))
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      // a neighbour on this side, and stubs at both its corners and at the neighbouring sides' far corners
      // set a little out from the side's middle, square to it, away from the stand (as the spec sets it)
      const pts = ring.map((n) => ground(B(n)))
      const cen = [pts.reduce((t, q) => t + q[0], 0) / pts.length, pts.reduce((t, q) => t + q[1], 0) / pts.length]
      const sl = dist(a, b)
      let nx = -(b[1] - a[1]) / sl, ny = (b[0] - a[0]) / sl
      if ((mid[0] - cen[0]) * nx + (mid[1] - cen[1]) * ny < 0) { nx = -nx; ny = -ny }
      const g = [mid[0] + nx * 5, mid[1] + ny * 5]
      const spec = { ...brackenhurstSpec, notes: [{ text: 'NBR', X: -g[1], Y: -g[0], side: { from, to } }],
        contiguous: sides.map(([f, t]) => ({ from: f, to: t, end: 'both' })) }
      const out = generateWorkingPlan(spec)
      const stubs = []
      const L = out.dxf.split('\n').map((l) => l.trim())
      for (let i = 0; i < L.length - 1; i++) {
        if (L[i] !== '0' || L[i + 1] !== 'LINE') continue
        const d = {}
        for (let j = i + 2; j < L.length - 1 && L[j] !== '0'; j += 2) d[L[j]] ??= L[j + 1]
        if (d['8'] === 'ADJOINING') stubs.push([[+d['10'], +d['20']], [+d['11'], +d['21']]])
      }
      const at = textsAt(out.dxf, 'NBR')
      expect(at).toHaveLength(1)
      expect(stubs.some(([p, q]) => crosses(mid, at[0], p, q))).toBe(false)
    }
  })

  test('SR 237: 1344, 1345 and 1694 each stand between the stubs of their own side', () => {
    const out = generateWorkingPlan(sr237Spec)
    const G = (n) => { const b = sr237Spec.beacons.find((x) => x.name === n); return [-b.Y, -b.X] }
    const L = out.dxf.split('\n').map((l) => l.trim())
    const stubs = []
    for (let i = 0; i < L.length - 1; i++) {
      if (L[i] !== '0' || L[i + 1] !== 'LINE') continue
      const d = {}
      for (let j = i + 2; j < L.length - 1 && L[j] !== '0'; j += 2) d[L[j]] ??= L[j + 1]
      if (d['8'] === 'ADJOINING') stubs.push([[+d['10'], +d['20']], [+d['11'], +d['21']]])
    }
    for (const n of sr237Spec.notes.filter((x) => /^\d+$/.test(x.text))) {
      const a = G(n.side.from), b = G(n.side.to)
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      const at = textsAt(out.dxf, n.text)
      expect(at).toHaveLength(1)
      expect(stubs.some(([p, q]) => crosses(mid, at[0], p, q))).toBe(false)
    }
  })
})

describe('SR 237: the arrow and the road read on past the figure', () => {
  const entities = (dxf, type, layer) => {
    const L = dxf.split('\n').map((l) => l.trim())
    const out = []
    for (let i = 0; i < L.length - 1; i++) {
      if (L[i] !== '0' || L[i + 1] !== type) continue
      const d = {}
      for (let j = i + 2; j < L.length - 1 && L[j] !== '0'; j += 2) d[L[j]] ??= L[j + 1]
      if (d['8'] === layer) out.push(d)
    }
    return out
  }
  test('the connection ray to DB ends in a filled arrowhead', () => {
    expect(entities(generateWorkingPlan(sr237Spec).dxf, 'SOLID', 'CONNECTION')).toHaveLength(1)
  })
  test('the road is named once, along SLE-SLC, not again on its offshoots (as the diagram names it)', () => {
    const roads = entities(generateWorkingPlan(sr237Spec).dxf, 'TEXT', 'ROAD-TEXT').filter((d) => d['1'] === 'Road')
    expect(roads).toHaveLength(1)
  })
  test('each side of 973 is lettered: State Land on both of its sides', () => {
    expect(entities(generateWorkingPlan(sr237Spec).dxf, 'TEXT', 'PARCEL-TEXT').filter((d) => d['1'] === 'State Land'))
      .toHaveLength(2)
  })
})

test('SR 237: every surrounding-property name is lettered alike (one face, one height, unstretched)', () => {
  const L = generateWorkingPlan(sr237Spec).dxf.split('\n').map((l) => l.trim())
  const looks = new Set()
  for (let i = 0; i < L.length - 1; i++) {
    if (L[i] !== '0' || L[i + 1] !== 'TEXT') continue
    const d = {}
    for (let j = i + 2; j < L.length - 1 && L[j] !== '0'; j += 2) d[L[j]] ??= L[j + 1]
    if (!['Road', 'State Land', '1344', '1345', '1694'].includes(d['1'])) continue
    looks.add(`${d['7'] ?? 'STANDARD'} ${(+d['40']).toFixed(3)} ${(+(d['41'] ?? 1)).toFixed(2)}`)
  }
  expect([...looks]).toHaveLength(1)
})

test('SR 237: the grid keeps only the crosses that surround the figure (it drew eight at 25 m)', () => {
  const out = generateWorkingPlan(sr237Spec)
  expect(out.gridTicks).toBe(4)
  const ys = [...out.dxf.matchAll(/\nY = (-?\d+)\r?\n/g)].map((m) => m[1])
  expect(ys.length).toBeGreaterThanOrEqual(4)
  expect(new Set(ys).size).toBe(ys.length)
})

// Masunungure: the remainder lies between Lots 2 and 4 on the parent's back boundary, and Lots 2 and 4 are tied
// along that line over the remainder (2B -> A4 over 3B, 3B -> PG6 over 2B and 1B). Those ties are the sides
// already drawn; drawn again they struck through the 3B and 2B signs.
describe('Masunungure: no line runs through a beacon', () => {
  test('a tie along drawn sides, beacon to beacon, is not drawn again', () => {
    const out = generateWorkingPlan({ ...masunungureSpec, connections: [{ from: '2B', to: 'A4' }, { from: '3B', to: 'PG6' }] })
    expect(connectionLines(out.dxf)).toHaveLength(0)
  })
  test('a tie that passes a sign but not along drawn sides is gapped there', () => {
    // RD -> 1D runs along the road's side RD-1D past 2A and 1A, but the road's ring has RD-1D as one side
    const out = generateWorkingPlan({ ...masunungureSpec, connections: [{ from: 'RD', to: '2B' }, { from: '1D', to: '2B' }] })
    const lines = connectionLines(out.dxf)
    expect(lines.length).toBeGreaterThan(0)
    // no piece of any tie comes within a sign's radius of a beacon it does not end at
    const r = 0.5 * out.scale / 1000   // half a millimetre on paper: well inside any sign
    for (const [a, b] of lines) {
      for (const bc of masunungureSpec.beacons) {
        const p = ground(bc)
        const len = dist(a, b), t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (len * len)))
        const q = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]
        if (['RD', '1D', '2B'].includes(bc.name)) continue
        expect(dist(p, q)).toBeGreaterThan(r)
      }
    }
  })
})
