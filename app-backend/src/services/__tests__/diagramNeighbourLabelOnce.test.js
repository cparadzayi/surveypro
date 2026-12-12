import { describe, test, expect } from '@jest/globals'
import { generateDiagramPDF, contiguousLabels, cornerNeighbourPlacements, connectionReachExtent, beaconDescriptionHeight, stubAlongRay, roadOffshootSegments } from '../diagramPdf.js'
import { touchesSubject } from '../diagram/neighbourBuffer.js'

// Examiners' note (Scenic 1, SR 236/2026): the stand east of 1694 was lettered on the side it shares AND named
// again from its own outline, so the diagram read as two properties.
const subject = {
  type: 'Feature',
  properties: { id: 'S', stand: '1694', designation: '1694', area_m2: 10000 },
  geometry: { type: 'Polygon', coordinates: [[[2144000, 85000], [2144100, 85000], [2144100, 85100], [2144000, 85100], [2144000, 85000]]] },
}
const east = {
  type: 'Feature',
  properties: { id: 'N', stand: '973' },
  geometry: { type: 'Polygon', coordinates: [[[2144000, 84900], [2144100, 84900], [2144100, 85000], [2144000, 85000], [2144000, 84900]]] },
}
const render = (sideAnnotations) => generateDiagramPDF({
  parcels: { type: 'FeatureCollection', features: [subject, east] },
  beacons: { type: 'FeatureCollection', features: [] },
  metadata: { subjectParcelId: 'S', designation: 'STAND 1694', centralMeridian: 29, sideAnnotations },
  projection: 'EPSG:22289', scale: 'auto', sheetSize: 'A4', recordOps: true,
}, { info() {}, warn() {}, error() {} })
const count = (ops, s) => ops.filter((o) => o.type === 'text' && o.text.trim() === s).length

describe('a neighbour lettered on a contiguous side is named once', () => {
  test('without an annotation the neighbour is named from its outline', async () => {
    const { ops } = await render([])
    expect(count(ops, '973')).toBe(1)
  })

  test('with the side lettered "973" the outline label is dropped', async () => {
    const sides = ['AB', 'BC', 'CD', 'DA']
    let seen = 0
    for (const side of sides) {
      const { ops } = await render([{ side, role: 'contiguous', label: '973', end: 'mid' }])
      expect(count(ops, '973')).toBe(1)
      seen++
    }
    expect(seen).toBe(4)
  })

  test('names compare without case or spacing; other roles do not count', () => {
    const s = contiguousLabels([
      { role: 'contiguous', label: ' Stand  973 ' }, { role: 'road', label: 'Garden Drive' }, { role: 'contiguous', label: '' },
    ])
    expect([...s]).toEqual(['STAND 973'])
  })

  test('a stand named with its township also names the stand number its outline letters', () => {
    const s = contiguousLabels([{ role: 'contiguous', label: '973 Shurugwi Township' }])
    expect(s.has('973')).toBe(true)
    expect(s.has('973 SHURUGWI TOWNSHIP')).toBe(true)
  })
})

// Scenic 1, stand 973: the SLE -> DB connection's ray and letter ran past the figure's box into the scale bar,
// and a wrapped Description of Beacons group was overprinted by the next one.
describe('room for connections and wrapped beacon descriptions', () => {
  const extent = { minY: 0, maxY: 100, minX: 0, maxX: 100, widthM: 100, heightM: 100 }
  const mark = { fromYX: [50, 100], toYX: [50, 560], distanceM: 460, letter: 'H' }

  test('the extent takes in the ray and its letter, not the whole connection', () => {
    const grown = connectionReachExtent(extent, [mark], 1000)
    expect(grown.maxX).toBeGreaterThan(100)
    expect(grown.maxX).toBeLessThan(560)
    expect(grown.heightM).toBeCloseTo(grown.maxX - grown.minX, 9)
    expect(grown.minY).toBe(0)
    expect(grown.maxY).toBe(100)
  })

  test('the reach in ground metres shrinks as the scale gets coarser', () => {
    const at500 = connectionReachExtent(extent, [mark], 500).maxX - 100
    const at2000 = connectionReachExtent(extent, [mark], 2000).maxX - 100
    expect(at2000).toBeGreaterThan(at500)
  })

  test('no connections leaves the extent as it was', () => {
    expect(connectionReachExtent(extent, [], 1000)).toBe(extent)
  })

  test('a wrapped description group reserves its extra line', () => {
    const short = [{ names: 'A', description: 'Iron peg' }, { names: 'B', description: 'Iron peg' }]
    const long = [{ names: 'A, B, C, D, E, F, G', description: '12mm iron peg in concrete, found undisturbed' }, short[1]]
    expect(beaconDescriptionHeight(short, 120)).toBe(33)
    expect(beaconDescriptionHeight(long, 120)).toBeGreaterThan(33)
    expect(beaconDescriptionHeight([short[0]], 120)).toBe(22)
  })
})

// Scenic 1, stand 1345 (examiner and surveyor): 1694, 7,41 m off beyond 1344, was named as an abutter; and
// the 973/road boundary leaving B got no offshoot because B carries the SLE -> DB connection.
describe('only abutting neighbours, and offshoots beside a connection', () => {
  const subj = [[0, 0], [100, 0], [100, 100], [0, 100]]
  test('a neighbour sharing a side or a corner touches; one 7,41 m off does not', () => {
    expect(touchesSubject([[100, 0], [200, 0], [200, 100], [100, 100], [100, 0]], subj)).toBe(true)
    expect(touchesSubject([[100, 100], [200, 100], [200, 200], [100, 200], [100, 100]], subj)).toBe(true)
    expect(touchesSubject([[107.41, 0], [200, 0], [200, 100], [107.41, 100], [107.41, 0]], subj)).toBe(false)
  })
  test('a stub is dropped only when it runs along the ray', () => {
    const b = [0, 0], ray = { px: 0, py: 100 }
    expect(stubAlongRay(b, [0, 10], ray)).toBe(true)
    expect(stubAlongRay(b, [3, 10], ray)).toBe(true)
    expect(stubAlongRay(b, [10, 3], ray)).toBe(false)
    expect(stubAlongRay(b, [0, -10], ray)).toBe(false)
  })
})

// Scenic 1, stand 1343: the 1344/1694 boundary running on from B was drawn by both neighbours, walked opposite
// ways, so the dashes filled each other's gaps and the offshoot printed solid.
describe('a boundary two neighbours share is drawn once', () => {
  const sq = (id, stand, y0, x0) => ({ type: 'Feature', properties: { id, stand, designation: stand, area_m2: 10000 },
    geometry: { type: 'Polygon', coordinates: [[[y0, x0], [y0 + 100, x0], [y0 + 100, x0 + 100], [y0, x0 + 100], [y0, x0]]] } })
  test('one dashed segment along the shared line, not two', async () => {
    // subject S at the origin; N1 and N2 north of it, side by side, sharing the line y = 2144050
    const S = sq('S', '1', 2144000, 85000)
    const N1 = { ...sq('N1', '2', 2144000, 85100), geometry: { type: 'Polygon', coordinates: [[[2144000, 85100], [2144050, 85100], [2144050, 85200], [2144000, 85200], [2144000, 85100]]] } }
    const N2 = { ...sq('N2', '3', 2144050, 85100), geometry: { type: 'Polygon', coordinates: [[[2144050, 85100], [2144100, 85100], [2144100, 85200], [2144050, 85200], [2144050, 85100]]] } }
    const out = await generateDiagramPDF({ parcels: { type: 'FeatureCollection', features: [S, N1, N2] },
      metadata: { subjectParcelId: 'S', designation: '1', centralMeridian: 29 }, projection: 'EPSG:22289',
      scale: 'auto', sheetSize: 'A4', recordOps: true }, { info() {}, warn() {}, error() {} })
    const segs = out.ops.filter((o) => o.layer === 'NEIGHBOURS' && o.type === 'stroke')
      .flatMap((o) => o.pts.slice(1).map((q, k) => [o.pts[k], q]))
    expect(segs.length).toBeGreaterThan(0)
    const same = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.5
    let twice = 0
    for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
      const [a, b] = segs[i], [c, d] = segs[j]
      if ((same(a, c) && same(b, d)) || (same(a, d) && same(b, c))) twice++
    }
    expect(twice).toBe(0)
  })
})

// Scenic 1, stand 973: the examiner asked for the road followed past C and D.
describe('road offshoots', () => {
  const a = [0, 0], b = [100, 0]
  test('none unless asked, so road sides saved before the setting keep their look', () => {
    expect(roadOffshootSegments(a, b, undefined)).toEqual([])
  })
  test('along the side\'s own line, past the named ends', () => {
    const both = roadOffshootSegments(a, b, 'both')
    expect(both).toHaveLength(2)
    const [[s0, t0], [s1, t1]] = both
    expect(s0).toEqual(a); expect(t0[1]).toBeCloseTo(0, 9); expect(t0[0]).toBeLessThan(0)
    expect(s1).toEqual(b); expect(t1[1]).toBeCloseTo(0, 9); expect(t1[0]).toBeGreaterThan(100)
    expect(roadOffshootSegments(a, b, 'from')).toHaveLength(1)
    expect(roadOffshootSegments(a, b, 'to')[0][0]).toEqual(b)
  })
  test('none where the road turns onto another road side', () => {
    expect(roadOffshootSegments(a, b, 'both', { toIsRoadTurn: true })).toHaveLength(1)
  })
})

// SR 236 stand 1694: State Land meets the figure at A only, north-east of it; 1303 at C only, north-west.
describe('land meeting the figure at a corner only', () => {
  const vertices = [{ letter: 'A', y: 0, x: 0 }, { letter: 'B', y: 0, x: 100 }, { letter: 'C', y: 60, x: 0 }]
  const subjPt = [{ px: 300, py: 100 }, { px: 300, py: 400 }, { px: 100, py: 100 }]
  const opts = { beaconR: 2, labelH: 9, widthOf: (t) => t.length * 5 }

  test('the name stands in its compass direction from the corner, clear of the beacon', () => {
    const [ne] = cornerNeighbourPlacements(vertices, subjPt, [{ y: 0, x: 0, label: 'State Land', toward: 'NE' }], opts)
    expect(ne.text).toBe('State Land')
    expect(ne.box.x).toBeGreaterThan(300 + 2)          // east of A
    expect(ne.box.y + ne.box.h).toBeLessThan(100 - 2)  // north of A (page y runs down)
    const [nw] = cornerNeighbourPlacements(vertices, subjPt, [{ y: 60, x: 0, label: '1303', toward: 'nw' }], opts)
    expect(nw.box.x + nw.box.w).toBeLessThan(100 - 2)
    expect(nw.box.y + nw.box.h).toBeLessThan(100 - 2)
  })

  test('an entry with no compass point, or at no corner of the figure, is not placed', () => {
    expect(cornerNeighbourPlacements(vertices, subjPt, [
      { y: 0, x: 0, label: 'State Land' }, { y: 5, x: 5, label: '1303', toward: 'NW' },
    ], opts)).toEqual([])
  })
})

test('the corner letter is sent across the offshoot from a corner name: below it at a north corner', () => {
  const vertices = [{ letter: 'A', y: 0, x: 0 }]
  const subjPt = [{ px: 300, py: 100 }]
  const opts = { beaconR: 2, labelH: 9, widthOf: (t) => t.length * 5 }
  const [nw] = cornerNeighbourPlacements(vertices, subjPt, [{ y: 0, x: 0, label: '1311', toward: 'NW' }], opts)
  expect(nw.vertex).toBe(0)
  expect(Math.cos(nw.letterBearing)).toBeLessThan(0)   // west
  expect(Math.sin(nw.letterBearing)).toBeGreaterThan(0) // south (page y down)
  const [e] = cornerNeighbourPlacements(vertices, subjPt, [{ y: 0, x: 0, label: 'State Land', toward: 'E' }], opts)
  expect(Math.cos(e.letterBearing)).toBeLessThan(-0.99) // west, across from the east name
})
