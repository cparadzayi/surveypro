import { abuttingBaseParcels, unsharedPieces, standRings, drawAbuttingBaseParcels, labelPoint , planOffshootBound, withinFigure, abuttingStretches, trimToOffshoots, BASE_LABEL_PT } from '../generalPlanBaseParcels.js'

// [Y, X] rings in Lo order (X, the southing, in the millions).
const sq = (y0, x0, w, h) => [[y0, x0], [y0 + w, x0], [y0 + w, x0 + h], [y0, x0 + h]]
const feature = (ring, props = {}) => ({ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]]] } })

const stand = sq(96800, 2247900, 20, 30)
const parcels = { features: [feature(stand, { stand: '2283' }), feature(sq(96700, 2247800, 300, 300), { stand: 'outside figure 2283' })] }

test('the outside figure is not a stand', () => {
  expect(standRings(parcels)).toHaveLength(1)
})

test('only a base parcel sharing a side with a stand abuts it', () => {
  const beside = feature(sq(96820, 2247905, 12, 20), { id: 'base:1', stand: '2297' }) // its west side on the stand's east side
  const corner = feature(sq(96820, 2247930, 10, 10), { id: 'base:2', stand: '2298' })  // meets the stand at a corner only
  const apart = feature(sq(96850, 2247900, 10, 10), { id: 'base:3', stand: '2299' })
  expect(abuttingBaseParcels([beside, corner, apart], standRings(parcels)).map((f) => f.properties.stand)).toEqual(['2297'])
})

test('a side on the stand is left to the stand, the rest is drawn', () => {
  const ring = sq(96820, 2247905, 12, 20)
  const pieces = unsharedPieces(ring, [stand])
  // four sides, the west one (Y 96820, X 2247905-2247925) lies on the stand's east side
  expect(pieces).toHaveLength(3)
  expect(pieces.some(([a, b]) => a[0] === 96820 && b[0] === 96820)).toBe(false)
})

test('a side only partly on the stand keeps its overhang', () => {
  const ring = sq(96820, 2247920, 12, 20) // west side X 2247920-2247940, stand side ends at 2247930
  const pieces = unsharedPieces(ring, [stand])
  const west = pieces.filter(([a, b]) => Math.abs(a[0] - 96820) < 1e-9 && Math.abs(b[0] - 96820) < 1e-9)
  expect(west).toHaveLength(1)
  expect(Math.abs(west[0][0][1] - west[0][1][1])).toBeCloseTo(10, 6)
})

test('the label point is inside an L-shaped parcel', () => {
  const L = [[0, 0], [30, 0], [30, 10], [10, 10], [10, 30], [0, 30]].map(([y, x]) => [96000 + y, 2247000 + x])
  const [y, x] = labelPoint(L)
  expect(y > 96000 && y < 96030 && x > 2247000 && x < 2247030).toBe(true)
  expect(!(y > 96010 && x > 2247010)).toBe(true)
})

test('draws dashes and a number for each abutting parcel', () => {
  const calls = []
  const doc = new Proxy({}, { get: (_, k) => k === 'widthOfString' ? () => 10 : (...args) => { calls.push([k, ...args]); return doc } })
  const out = drawAbuttingBaseParcels(doc, {
    baseParcels: [feature(sq(96820, 2247905, 12, 20), { id: 'base:1', stand: '2297' })],
    parcels,
    figure: sq(96700, 2247800, 300, 300), // the parcel lies within the figure, so it is drawn in full
    toPage: (y, x) => ({ x: (y - 96800) * 3, y: (x - 2247900) * 3 }),
  })
  expect(out.parcels).toEqual([{ id: 'base:1', stand: '2297', pieces: 3, offshoots: false }])
  expect(calls.filter((c) => c[0] === 'text').map((c) => c[1])).toEqual(['2297'])
  expect(calls.filter((c) => c[0] === 'lineTo').length).toBeGreaterThan(10)
})

test('a side two base parcels share is drawn once', () => {
  const calls = []
  const doc = new Proxy({}, { get: (_, k) => k === 'widthOfString' ? () => 10 : (...args) => { calls.push([k, ...args]); return doc } })
  const out = drawAbuttingBaseParcels(doc, {
    baseParcels: [
      feature(sq(96820, 2247905, 12, 20), { id: 'base:1', stand: '2297' }),
      feature(sq(96820, 2247885, 12, 20), { id: 'base:2', stand: '2296' }), // its south side is 2297's north side
    ],
    parcels,
    figure: sq(96700, 2247800, 300, 300),
    toPage: (y, x) => ({ x: (y - 96800) * 3, y: (x - 2247900) * 3 }),
  })
  // 2297: three sides off the stand; 2296: its west side runs past the stand's end, so two of its four sides
  // remain whole, part of the west one remains, and the side shared with 2297 is not drawn again.
  expect(out.parcels.map((p) => p.pieces)).toEqual([3, 3])
})

test('a base parcel within the outside figure is shown though it touches no stand', () => {
  const figure = sq(96700, 2247800, 300, 300)
  const within = feature(sq(96900, 2247950, 10, 10), { id: 'base:5', stand: '2295' })
  const beyond = feature(sq(97100, 2247950, 10, 10), { id: 'base:6', stand: '2500' })
  const s = standRings(parcels)
  expect(abuttingBaseParcels([within, beyond], s, figure).map((f) => f.properties.stand)).toEqual(['2295'])
  expect(abuttingBaseParcels([within, beyond], s)).toEqual([])
})

test('a base parcel sharing a side with the outside figure is shown', () => {
  const figure = sq(96700, 2247800, 300, 300)
  const onFigure = feature(sq(96750, 2247780, 20, 20), { id: 'base:7', stand: '2459' }) // its south side on the figure's north side
  expect(abuttingBaseParcels([onFigure], standRings(parcels), figure).map((f) => f.properties.stand)).toEqual(['2459'])
})

describe('offshoots for a parcel outside the figure', () => {
  // The figure is the stand itself; base parcels stand east of it, outside.
  const figure = stand
  const shallow = feature(sq(96820, 2247905, 12, 20), { id: 'base:1', stand: '2297' }) // 12 m deep from the shared side
  const deep = feature(sq(96820, 2247885, 30, 20), { id: 'base:2', stand: '2296' })   // 30 m deep, shares 5 m of side

  test('the bound is half the depth of the shallowest such parcel', () => {
    expect(planOffshootBound([shallow, deep], parcels, figure)).toBeCloseTo(6, 6)
  })

  test('a parcel within the figure sets no bound and is drawn in full', () => {
    const big = sq(96700, 2247800, 300, 300)
    expect(planOffshootBound([shallow], parcels, big)).toBeNull()
    expect(withinFigure(sq(96820, 2247905, 12, 20), big)).toBe(true)
  })

  test('only the sides leaving the abutting line are drawn, cut at the bound', () => {
    const ring = sq(96820, 2247905, 12, 20)
    const stretches = abuttingStretches(ring, standRings(parcels), figure)
    const pieces = trimToOffshoots(unsharedPieces(ring, standRings(parcels)), stretches, 6)
    // north and south sides, each cut to 6 m from the line; the back side (12 m off) is dropped
    expect(pieces).toHaveLength(2)
    for (const [a, b] of pieces) expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeCloseTo(6, 1)
  })

  test('the paper floor lengthens a bound that would print too short', () => {
    const doc = new Proxy({}, { get: (_, k) => k === 'widthOfString' ? () => 10 : () => doc })
    const at = (scaleDenominator) => drawAbuttingBaseParcels(doc, { baseParcels: [shallow], parcels, figure, offshootM: 6, scaleDenominator, toPage: (y, x) => ({ x: y, y: x }) }).bound
    expect(at(1000)).toBe(6)                   // 4 mm at 1:1000 is 4 m: the bound stands
    expect(at(2500)).toBeCloseTo(10, 6)        // 4 mm at 1:2500 is 10 m
  })

  test('the number stands inside the band, off the middle of the abutting line', () => {
    const texts = []
    const doc = new Proxy({}, { get: (_, k) => k === 'widthOfString' ? () => 0 : (...a) => { if (k === 'text') texts.push(a); return doc } })
    drawAbuttingBaseParcels(doc, { baseParcels: [shallow], parcels, figure, offshootM: 6, toPage: (y, x) => ({ x: y, y: x }) })
    const [, x, y] = texts[0]
    expect(x).toBeCloseTo(96823, 1)                 // half the 6 m bound east of the line Y = 96820
    expect(y + BASE_LABEL_PT * 0.75 / 2).toBeCloseTo(2247915, 1) // the middle of the 20 m shared side
  })
})

test('a parcel abutting one neighbour along two lines keeps both', () => {
  // An L of figure round the parcel's corner: the parcel shares its west side and its south side with it.
  const fig = [[96800, 2247900], [96820, 2247900], [96820, 2247925], [96840, 2247925], [96840, 2247960], [96800, 2247960]]
  const ring = sq(96820, 2247905, 12, 20) // west side on Y 96820 (X 2247905-2247925), south side on X 2247925 (Y 96820-96832)
  const st = abuttingStretches(ring, [], fig)
  expect(st.map((s) => Math.round(s.length))).toEqual([20, 12])
})
