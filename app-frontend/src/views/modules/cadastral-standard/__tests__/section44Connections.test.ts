import { describe, it, expect } from 'vitest'
import { autoConnections, parentBoundaryRuns, adoptedConnectionWarnings, sideKey, type LoPoint } from '../connections'

/**
 * SI 727 s.44(2): a beacon placed on a rectilinear boundary of the parent property is connected to "the
 * beacons of the immediate parent property or any subdivision thereof, which are on the line". The remainder
 * here is a strip between surveyed parcels: across its north boundary A-B lie stands surveyed earlier, and F,
 * the beacon between two of them, stands on the line A-B. The new stand S (S1-S4) has its side S1-S2 on that line.
 *
 *   A(0,0) ---- F(-60) ---- S1(-100) ==== S2(-150) ----------- B(-300)      X = 0, the parent's north boundary
 *               |                  |  S  |
 *               (surveyed stands)  S4 -- S3                                  X = 30
 *   A2(0,50) --------------------------------------------- B2(-300,50)       X = 50
 */
const P = (y: number, x: number): LoPoint => ({ Y: y, X: x })
const base = (): Map<string, LoPoint> => new Map([
  ['A', P(0, 0)], ['B', P(-300, 0)], ['A2', P(0, 50)], ['B2', P(-300, 50)],
  ['S1', P(-100, 0)], ['S2', P(-150, 0)], ['S3', P(-150, 30)], ['S4', P(-100, 30)],
  ['F', P(-60, 0.02)],
])
const stand = ['S1', 'S2', 'S3', 'S4']
const remainder = ['A', 'S1', 'S4', 'S3', 'S2', 'B', 'B2', 'A2']
const newBeacons = stand
const ties = (cs: Array<{ fromBeacon: string; toBeacon: string }>) => cs.map(c => `${c.fromBeacon}>${c.toBeacon}`).sort()

const sidesOf = (...rings: string[][]) => new Set(rings.flatMap(r => r.map((n, i) => sideKey(n, r[(i + 1) % r.length]))))
function connect(points: Map<string, LoPoint>, found: string[]) {
  const parentRuns = parentBoundaryRuns([remainder, stand], points)
  return autoConnections({ corners: stand, remainder, newBeacons, points, found, parentRuns, standSides: sidesOf(stand) })
}

describe('parentBoundaryRuns', () => {
  it('joins the boundary sides along one straight line into a run, and leaves out sides the parcels share', () => {
    const points = base()
    const runs = parentBoundaryRuns([remainder, stand], points)
    const north = runs.find(r => r.members.has('S1') && r.members.has('S2'))
    expect(north && [...north.members].sort()).toEqual(['A', 'B', 'S1', 'S2'])
    // S1-S4 and S3-S4 are shared by the stand and the remainder: not boundary.
    expect(runs.some(r => r.members.has('S4'))).toBe(false)
  })
})

describe('SI 727 s.44(2) connections to found beacons on the line', () => {
  it('without the found beacon, the corners tie to the remainder terminals as before', () => {
    expect(ties(connect(base(), []))).toEqual(['S1>A', 'S2>B'])
  })

  it('a found beacon between surveyed parcels, on the line, is the nearer beacon to connect to', () => {
    const got = connect(base(), ['F'])
    expect(ties(got)).toEqual(['S1>F', 'S2>B'])
    expect(got.find(c => c.toBeacon === 'F')!.distanceM).toBe(40)
  })

  it('a found beacon off the line, past the run\'s terminal, or beyond a side the parcels share is not taken', () => {
    const off = base(); off.set('F', P(-60, 1.0))
    expect(ties(connect(off, ['F']))).toEqual(['S1>A', 'S2>B'])
    const past = base(); past.set('F', P(40, 0))
    expect(ties(connect(past, ['F']))).toEqual(['S1>A', 'S2>B'])
    // On the line carried on from the shared side S4-S1, across the boundary: not "on the line" of s.44(2).
    const across = base(); across.set('F', P(-100, -20))
    expect(ties(connect(across, ['F']))).toEqual(['S1>A', 'S2>B'])
  })

})

describe('SI 727 s.44(2) proviso (i): adopted beacons', () => {
  const points = new Map<string, LoPoint>([['S1', P(0, 0)], ['ADP', P(-455.67, 0)], ['FAR', P(-700, 0)], ['FND', P(-10, 0)]])
  it('flags a connection under 600 m to an adopted beacon, and nothing else', () => {
    const w = adoptedConnectionWarnings(
      [{ fromBeacon: 'S1', toBeacon: 'ADP' }, { fromBeacon: 'S1', toBeacon: 'FAR' }, { fromBeacon: 'S1', toBeacon: 'FND' }, { fromBeacon: 'S1', toBeacon: 'ADP' }],
      ['ADP', 'FAR'], points)
    expect(w).toHaveLength(1)
    expect(w[0]).toMatch(/S1 to ADP \(455\.67 m\)/)
    expect(w[0]).toMatch(/Section 44\(2\) proviso \(i\)/)
  })
})

/**
 * Masunungure, Subdivision C of Lot 4 (project 16, the project's own co-ordinates). The parent's back boundary
 * is one straight line from found A4 to found PG6, through the new beacons 3B, 2B and 1B; the remainder fills
 * 3B-2B between Lot 4 (A4-3B) and Lot 2 (2B-1B), and Lot 1 has 1B-PG6. The remainder has no diagram, so
 * nothing lodged gives 3B-2B: Lot 2 is tied 2B -> A4 and Lot 4 3B -> PG6. 1B needs none: the stretch beyond it
 * either way is a side of a lot whose diagram gives it.
 */
describe('Masunungure: a remainder between two new lots on the parent boundary', () => {
  const pts = new Map<string, LoPoint>(Object.entries({
    A4: P(-91621.34, 2148770.48), PG6: P(-91507.47, 2148952.07), PG7: P(-91427.58, 2148901.77), A3: P(-91541.3, 2148720.4),
    '1D': P(-91437.75, 2148908.14), '3B': P(-91579.84, 2148836.65), '2B': P(-91554.63, 2148876.85), '1B': P(-91531.05, 2148914.46),
    '4C': P(-91521.87, 2148785.27), '3C': P(-91512.31, 2148800.52), '4D': P(-91506.61, 2148775.72), RD: P(-91504.1, 2148802.32),
    '2A': P(-91484.9, 2148832.94), '1A': P(-91461.32, 2148870.55),
  }))
  const lots: Record<string, string[]> = {
    'LOT 1': ['1A', '1B', 'PG6', '1D'], 'LOT 2': ['2A', '2B', '1B', '1A'], 'LOT 3': ['A3', 'A4', '4C', '4D'], 'LOT 4': ['A4', '3B', '3C', '4C'],
  }
  const rem = ['3C', '3B', '2B', '2A', 'RD']
  const road = ['4D', '4C', '3C', 'RD', '1D', 'PG7']
  const found = ['A4', 'PG6', 'PG7', 'A3x']
  const news = Object.values(lots).flat()
  const remainderNames = [...new Set([...rem, ...road])]
  const parentRuns = parentBoundaryRuns([rem, road, ...Object.values(lots)], pts)
  const standSides = sidesOf(...Object.values(lots))
  const tiesOf = (lot: string) => ties(autoConnections({ corners: lots[lot], remainder: remainderNames, newBeacons: news, points: pts, found, parentRuns, standSides, oldsFoundOnly: true }))

  it('the back boundary is one run from A4 to PG6', () => {
    const run = parentRuns.find(r => r.members.has('2B'))!
    expect([...run.members].sort()).toEqual(['1B', '2B', '3B', 'A4', 'PG6'])
  })
  it('Lot 2 is tied 2B -> A4 and Lot 4 3B -> PG6, over the remainder', () => {
    expect(tiesOf('LOT 2')).toContain('2B>A4')
    expect(tiesOf('LOT 4')).toContain('3B>PG6')
  })
  it('1B, between two lots, gets no tie along the line; the ties found before are kept', () => {
    expect(tiesOf('LOT 1').filter(t => t.startsWith('1B>'))).toEqual([])
    expect(tiesOf('LOT 2').filter(t => t.startsWith('1B>'))).toEqual([])
    expect(tiesOf('LOT 1')).toContain('1D>PG7')
  })
  it('RD, a remainder corner placed in this survey, is not a beacon to connect to; PG7, found, is', () => {
    expect(tiesOf('LOT 2')).not.toContain('2A>RD')
    expect(tiesOf('LOT 2')).toEqual(['2B>A4'])
    expect(tiesOf('LOT 3')).toEqual(['4D>PG7'])
    // with an outside figure in place of a remainder (oldsFoundOnly off) RD would still count
    expect(ties(autoConnections({ corners: lots['LOT 2'], remainder: remainderNames, newBeacons: news, points: pts }))).toContain('2A>RD')
  })
  it('without the stands\' sides the s.44(2) ties are not made (nothing to tell a lodged stretch from the remainder)', () => {
    const got = ties(autoConnections({ corners: lots['LOT 2'], remainder: remainderNames, newBeacons: news, points: pts, found, parentRuns }))
    expect(got).not.toContain('2B>A4')
  })
})
