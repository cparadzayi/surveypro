import { describe, it, expect } from 'vitest'
import { CAPE, ENGLISH, capeToLocal, deriveLo, fitSimilarity, findLinkPoints, parseLegacyPoints, swingSeconds, toListed } from '../capeToLo'

// Hertfordshire: the old survey's beacons in Cape roods on the plan (E, N), linked to trig through 40 and FS2,
// whose Lo co-ordinates come from a survey tied to trig.
const HERT = [
  { name: '40', a: 1865.29, b: 1029.83 }, { name: 'FS2', a: 2260.02, b: 756.72 },
  { name: 'o', a: 1270.4833, b: -244.4 }, { name: 'n', a: 1112.6333, b: 277.1667 },
]
const LINK = [{ name: '40', lo: [-85263.68, 2140365.37] as [number, number] }, { name: 'FS2', lo: [-86750.13, 2141404.16] as [number, number] }]

describe('Cape measure to metric', () => {
  it('uses the given factors: a rood is 12 Cape feet', () => {
    expect(CAPE.ROOD_M).toBeCloseTo(12 * CAPE.FOOT_M, 6)
    expect(CAPE.SQROOD_M2).toBeCloseTo(CAPE.ROOD_M ** 2, 4)
  })
  it('turns plan (E, N) into Lo-signed local metres (Y = -E, X = -N)', () => {
    const [p] = capeToLocal([{ name: 'A', a: 10, b: 20 }], 'foot', 'plan')
    expect(p.Y).toBeCloseTo(-10 * CAPE.FOOT_M, 9)
    expect(p.X).toBeCloseTo(-20 * CAPE.FOOT_M, 9)
    const [e] = capeToLocal([{ name: 'A', a: 10, b: 20 }], 'englishFoot', 'plan')
    expect([e.Y, e.X]).toEqual([-10 * 0.304799472, -20 * 0.304799472])
    expect(ENGLISH.SQFOOT_M2).toBeCloseTo(ENGLISH.FOOT_M ** 2, 8)
    const [q] = capeToLocal([{ name: 'A', a: 10, b: 20 }], 'metre', 'lo')
    expect([q.Y, q.X]).toEqual([10, 20])
  })
})

describe('Hertfordshire to Lo through 40 and FS2', () => {
  const r = deriveLo(HERT, 'rood', 'plan', LINK)
  it('fits the swing and scale of the earlier computation', () => {
    expect(swingSeconds(r.sim)).toBeCloseTo(966.1, 1)
    expect(r.sim.scale).toBeCloseTo(0.9999357, 7)
  })
  it('reproduces the two controls exactly (two points: an exact fit)', () => {
    for (const c of LINK) {
      const p = r.points.find(q => q.name === c.name)!
      expect(p.Y).toBeCloseTo(c.lo[0], 6)
      expect(p.X).toBeCloseTo(c.lo[1], 6)
      expect(p.isControl).toBe(true)
    }
  })
  it('places o and n on Lo, and reports the shift if the grid scale were used', () => {
    const o = r.points.find(p => p.name === 'o')!
    expect(o.isControl).toBe(false)
    expect(Math.abs(o.Y)).toBeGreaterThan(80000)
    expect(o.shiftIfGridScale).toBeCloseTo(Math.hypot(o.YGrid - o.Y, o.XGrid - o.X), 9)
    expect(r.kGrid).toBeGreaterThan(1)
  })
})

describe('least squares with more controls', () => {
  it('recovers a known swing, scale and shift and leaves no residual', () => {
    const sw = 0.01, k = 1.0002
    const local: Array<[number, number]> = [[0, 0], [100, 0], [0, 250], [300, 400]]
    const ctrl = local.map(([y, x], i) => ({
      name: `P${i}`, local: [y, x] as [number, number],
      lo: [-80000 + k * (y * Math.cos(sw) + x * Math.sin(sw)), 2140000 + k * (x * Math.cos(sw) - y * Math.sin(sw))] as [number, number],
    }))
    const s = fitSimilarity(ctrl)
    expect(s.swingRad).toBeCloseTo(sw, 12)
    expect(s.scale).toBeCloseTo(k, 12)
    for (const r of s.residuals) expect(Math.hypot(r.dY, r.dX)).toBeLessThan(1e-6)
  })
  it('refuses controls that coincide', () => {
    expect(() => fitSimilarity([{ name: 'A', local: [1, 1], lo: [0, 0] }, { name: 'B', local: [1, 1], lo: [5, 5] }])).toThrow(/coincide/)
  })
  it('gives list values from full ones', () => {
    expect(toListed([-85263.68, 2140365.37], { y: -80000, x: 2140000 })).toEqual([expect.closeTo(-5263.68, 6), expect.closeTo(365.37, 6)])
  })
})

describe('reading legacy points and finding the link to trig', () => {
  it('reads a header, commas or spaces, and skips blank lines', () => {
    const pts = parseLegacyPoints('Name,E,N\r\n40,1865.29,1029.83\r\n,,\r\nFS2 2260.02 756.72\r\n')
    expect(pts).toEqual([{ name: '40', a: 1865.29, b: 1029.83 }, { name: 'FS2', a: 2260.02, b: 756.72 }])
  })
  it('names the line of a bad point', () => {
    expect(() => parseLegacyPoints('40,1,2\n41,x,2\n')).toThrow('Line 2 (41): needs two numbers after the name')
    expect(() => parseLegacyPoints('40,1,2\n40,3,4\n')).toThrow('Line 2: 40 is given twice')
  })
  it('finds the legacy points that a survey has on Lo, by name', () => {
    const c = findLinkPoints(HERT, [
      { from: 'Working points', points: [{ name: 'fs2 ', y: -86750.13, x: 2141404.16 }, { name: 'RBNF', y: 1, x: 2 }] },
      { from: 'Project A', points: [{ name: '40', y: -85263.68, x: 2140365.37 }] },
    ])
    expect(c).toEqual([
      { name: 'FS2', lo: [-86750.13, 2141404.16], from: 'Working points' },
      { name: '40', lo: [-85263.68, 2140365.37], from: 'Project A' },
    ])
  })
})
