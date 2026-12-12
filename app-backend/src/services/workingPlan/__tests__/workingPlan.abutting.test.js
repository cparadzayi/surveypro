import { describe, test, expect } from '@jest/globals'
import { generateWorkingPlan } from '../working-plan.js'
import { brackenhurstSpec } from './fixtures/brackenhurstSpec.js'

/** Text entities of a layer, in order. */
function textsOn(dxf, layer) {
  const L = dxf.split('\n').map((l) => l.trim())
  const out = []
  for (let i = 0; i < L.length - 1; i++) {
    if (L[i] !== '0' || L[i + 1] !== 'TEXT') continue
    let lay = null, txt = null
    for (let j = i + 2; j < L.length - 1 && L[j] !== '0'; j += 2) {
      if (L[j] === '8') lay = L[j + 1]
      if (L[j] === '1') txt = L[j + 1]
    }
    if (lay === layer) out.push(txt)
  }
  return out
}

const withSymbols = (symbols) => ({
  ...brackenhurstSpec,
  beacons: brackenhurstSpec.beacons.map((b) => (symbols[b.name] ? { ...b, symbol: symbols[b.name] } : b)),
})

describe('abutting properties', () => {
  test('a found beacon on no ring names its stand from its own name (88X2 -> 88)', () => {
    const before = textsOn(generateWorkingPlan(brackenhurstSpec).dxf, 'PARCEL-TEXT').filter((t) => t === '88').length
    const after = textsOn(generateWorkingPlan(withSymbols({ '88X2': 'found' })).dxf, 'PARCEL-TEXT').filter((t) => t === '88').length
    expect(after).toBe(before + 1)
  })

  test('a reference mark states no abutter', () => {
    const rm = textsOn(generateWorkingPlan(withSymbols({ '88X2': 'rm' })).dxf, 'PARCEL-TEXT')
    const found = textsOn(generateWorkingPlan(withSymbols({ '88X2': 'found' })).dxf, 'PARCEL-TEXT')
    expect(found.length).toBe(rm.length + 1)
  })

  test('the site beacon in the inset letters its three properties', () => {
    const sd5 = brackenhurstSpec.beacons.find((b) => b.name === 'SD5')
    const spec = { ...brackenhurstSpec, abutInset: true, inset: { ...brackenhurstSpec.inset,
      beacons: [...brackenhurstSpec.inset.beacons, { name: 'SD5', X: sd5.X, Y: sd5.Y, symbol: 'peg' }] } }
    const inset = textsOn(generateWorkingPlan(spec).dxf, 'INSET')
    for (const label of ['405', '404', 'Rem./']) expect(inset).toContain(label)
  })
})

describe('a splay point abuts its stand and the roads it stands on', () => {
  test('88X2 on the Main Road line is lettered with its stand and that road', () => {
    const a = brackenhurstSpec.beacons.find((b) => b.name === 'SD1')
    const z = brackenhurstSpec.beacons.find((b) => b.name === '87CR')
    const splay = { name: '88X2', X: (a.X + z.X) / 2, Y: (a.Y + z.Y) / 2, symbol: 'peg', label: 'N' }
    const spec = { ...brackenhurstSpec, beacons: [...brackenhurstSpec.beacons.filter((b) => b.name !== '88X2'), splay] }
    expect(textsOn(generateWorkingPlan(spec).dxf, 'PARCEL-TEXT')).toContain('88, Main Road')
  })

  test('a width or destination label is not an abutter', () => {
    const a = brackenhurstSpec.beacons.find((b) => b.name === 'SD1')
    const z = brackenhurstSpec.beacons.find((b) => b.name === '87CR')
    const splay = { name: '88X2', X: (a.X + z.X) / 2, Y: (a.Y + z.Y) / 2, symbol: 'peg', label: 'N' }
    const spec = {
      ...brackenhurstSpec,
      beacons: [...brackenhurstSpec.beacons.filter((b) => b.name !== '88X2'), splay],
      roads: [...brackenhurstSpec.roads, { name: '20m', from: 'SD1', to: '87CR', part: 'width' }],
    }
    const t = textsOn(generateWorkingPlan(spec).dxf, 'PARCEL-TEXT')
    expect(t).toContain('88, Main Road')
    expect(t.some((x) => x.includes('20m'))).toBe(false)
  })
})

describe('abutters around an inset sign do not overlap', () => {
  test('405, 404 and Rem./ around SD5 are drawn clear of each other and of the name', () => {
    const sd5 = brackenhurstSpec.beacons.find((b) => b.name === 'SD5')
    const spec = {
      ...brackenhurstSpec,
      abutInset: true,
      remainderLabel: 'Rem./',
      inset: { ...brackenhurstSpec.inset,
        beacons: [{ name: 'SD5', X: sd5.X, Y: sd5.Y, symbol: 'peg' }] },
    }
    const ops = generateWorkingPlan(spec).model.doc.ops.filter((o) => o.t === 'text' && o.layer === 'INSET')
    const boxes = ['SD5', '405', '404', 'Rem./'].map((s) => {
      const o = ops.find((t) => t.str === s)
      expect(o).toBeDefined()
      const w = 0.55 * o.height * o.str.length * 1.1   // Arial's digits run to about 0.56 of the height
      const x0 = o.align === 'center' ? o.at[0] - w / 2 : o.align === 'right' ? o.at[0] - w : o.at[0]
      return [x0, o.at[1], x0 + w, o.at[1] + o.height]
    })
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]]
        const overlap = a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
        expect([i, j, overlap]).toEqual([i, j, false])
      }
    }
  })
})

describe('the parcels meeting at a station of the trig map are an inset of their own, drawn to scale', () => {
  const sd5 = brackenhurstSpec.beacons.find((b) => b.name === 'SD5')
  const spec = {
    ...brackenhurstSpec,
    abutInset: true,   // not added by default: its parcels are all on the main figure (see the 'abut' inset in working-plan.js)
    remainderLabel: 'Rem./',
    inset: { ...brackenhurstSpec.inset, beacons: [{ name: 'SD5', X: sd5.X, Y: sd5.Y, symbol: 'peg' }] },
  }
  const out = generateWorkingPlan(spec)
  const ops = out.model.doc.ops.filter((o) => o.layer === 'INSET')
  // In the narrow column beside the trig map a caption is set on two lines: "INSET 2" over "(1:3000)".
  const captionOf = (n) => {
    const one = ops.find((o) => o.t === 'text' && new RegExp('^INSET ' + n + ' \\(1:\\d+\\)$').test(o.str))
    if (one) return one
    const i = ops.findIndex((o) => o.t === 'text' && o.str === 'INSET ' + n)
    const sc = i >= 0 ? ops.slice(i + 1).find((o) => o.t === 'text' && /^\(1:\d+\)$/.test(o.str)) : null
    return sc ? { ...sc, str: 'INSET ' + n + ' ' + sc.str } : undefined
  }
  const caption = captionOf(2)

  test('is numbered after the trig map and states its scale', () => {
    expect(caption).toBeDefined()
    expect(captionOf(1)).toBeDefined()
    expect(out.dxf).not.toContain('NOT TO SCALE')
  })

  test('letters each abutting parcel once, and the beacon, which the trig map no longer surrounds with a diagram', () => {
    for (const label of ['405', '404', 'Rem./']) expect(ops.filter((o) => o.t === 'text' && o.str === label)).toHaveLength(1)
    // SD5 is named on the trig map and again above the circle of its own inset
    expect(ops.filter((o) => o.t === 'text' && o.str === 'SD5')).toHaveLength(2)
  })

  test('draws the real boundaries inside a circle round the beacon, at the scale the caption states', () => {
    const D = +caption.str.match(/1:(\d+)/)[1]
    // The circle: the closed 72-sided polyline; its centre is the beacon's place and its radius the reach.
    const ring = ops.find((o) => o.t === 'polyline' && o.closed && o.points.length === 72)
    expect(ring).toBeDefined()
    const cx = ring.points.reduce((t, p) => t + p[0], 0) / 72, cy = ring.points.reduce((t, p) => t + p[1], 0) / 72
    const radius = Math.hypot(ring.points[0][0] - cx, ring.points[0][1] - cy)
    const near = (p, q, tol) => Math.hypot(p[0] - q[0], p[1] - q[1]) < tol
    const tol = out.scale * 1e-6
    // Every boundary line drawn in it lies within the circle...
    const inside = ops.filter((o) => o.t === 'line' && Math.hypot(o.a[0] - cx, o.a[1] - cy) <= radius + tol && Math.hypot(o.b[0] - cx, o.b[1] - cy) <= radius + tol)
    expect(inside.length).toBeGreaterThanOrEqual(3)
    // ...and the side from SD5 to its nearest corner, SD6, is as long as the ground says at 1:D.
    const sd6 = brackenhurstSpec.beacons.find((b) => b.name === 'SD6')
    const ground = Math.hypot(sd5.X - sd6.X, sd5.Y - sd6.Y)
    const want = (ground * out.scale) / D        // ground metres at the sheet's scale, i.e. DXF units
    const fromCentre = inside.filter((o) => near(o.a, [cx, cy], tol) || near(o.b, [cx, cy], tol))
    expect(fromCentre.some((o) => Math.abs(Math.hypot(o.b[0] - o.a[0], o.b[1] - o.a[1]) - want) < tol)).toBe(true)
  })

  test('chooses the finest scale at which the nearest corner of its parcels is still inside the circle', () => {
    const D = +caption.str.match(/1:(\d+)/)[1]
    // The nearest corner is SD6, 18.8 m away; the circle's radius is 16 mm and the corner is to fall within 70% of it.
    const ground = Math.hypot(sd5.X - brackenhurstSpec.beacons.find((b) => b.name === 'SD6').X, sd5.Y - brackenhurstSpec.beacons.find((b) => b.name === 'SD6').Y)
    expect((ground * 1000) / D).toBeLessThanOrEqual(0.7 * 15 + 1e-9)
    // The circle is as large as its cell allows (the column beside the trig map is narrow, so its radius is 15 mm, not 16): 1:2000.
    expect(D).toBe(2000)
  })
})

describe('the parcels circle is not added when the main figure already shows its parcels', () => {
  const sd5 = brackenhurstSpec.beacons.find((b) => b.name === 'SD5')
  const base = {
    ...brackenhurstSpec,
    remainderLabel: 'Rem./',
    inset: { ...brackenhurstSpec.inset, beacons: [{ name: 'SD5', X: sd5.X, Y: sd5.Y, symbol: 'peg' }] },
  }
  const captions = (spec) => generateWorkingPlan(spec).model.doc.ops
    .filter((o) => o.t === 'text' && o.layer === 'INSET' && /^INSET \d+/.test(o.str)).map((o) => o.str)

  test('by default the site marker gets no circle of its own', () => {
    expect(generateWorkingPlan(base).insetCount).toBe(1)
    expect(captions(base).filter((c) => /^INSET 2/.test(c))).toEqual([])
  })

  test('abutInset: true still asks for it', () => {
    expect(generateWorkingPlan({ ...base, abutInset: true }).insetCount).toBe(2)
  })
})

// Examiners (Scenic 1, SR 236/2026): "add abutting property south of beacon DB on the WP inset", "add all abutting
// properties to beacon SLE", "add abutting properties to found beacon OF2 on WP". The plan names only parcels it
// draws, so the surveyor names the rest (spec.beaconAbutters).
describe('properties the surveyor names at a beacon', () => {
  test('a found beacon off every ring letters the named properties beside it', () => {
    const spec = { ...withSymbols({ '88X2': 'found' }), beaconAbutters: { '88X2': [{ label: 'Stand 88A' }, { label: 'Gardens Drive', toward: 'S' }] } }
    const t = textsOn(generateWorkingPlan(spec).dxf, 'PARCEL-TEXT')
    expect(t.some((x) => x.includes('Stand 88A') && x.includes('Gardens Drive'))).toBe(true)
  })

  // A far mark off every ring (DB of Scenic 1), so its own beacon name: a figure corner letters none there.
  const farStation = (sd5) => ({ name: 'DB', X: sd5.X + 400, Y: sd5.Y, symbol: 'found' })
  test('the trig map letters the names given for a station once each (DB of Scenic 1)', () => {
    const sd5 = brackenhurstSpec.beacons.find((b) => b.name === 'SD5')
    const spec = { ...brackenhurstSpec,
      inset: { ...brackenhurstSpec.inset, beacons: [...brackenhurstSpec.inset.beacons, farStation(sd5)] },
      beaconAbutters: { DB: [{ label: 'Main Road', toward: 'SE' }, { label: 'Brackenhurst Township', toward: 'S' }] } }
    const inset = textsOn(generateWorkingPlan(spec).dxf, 'INSET')
    const plain = textsOn(generateWorkingPlan({ ...spec, beaconAbutters: undefined }).dxf, 'INSET')
    expect(inset.filter((x) => x === 'Main Road')).toHaveLength(1)
    expect(inset.filter((x) => x === 'Brackenhurst Township')).toHaveLength(1)
    expect(inset.length).toBe(plain.length + 2)
  })

  test('the trig map letters no names round a corner of the figure: the main figure does (SLE of SR 237)', () => {
    const sd5 = brackenhurstSpec.beacons.find((b) => b.name === 'SD5')
    const spec = { ...brackenhurstSpec,
      inset: { ...brackenhurstSpec.inset, beacons: [...brackenhurstSpec.inset.beacons, { name: 'SD5', X: sd5.X, Y: sd5.Y, symbol: 'peg' }] },
      beaconAbutters: { SD5: [{ label: 'Main Road', toward: 'SE' }, { label: 'Brackenhurst Township', toward: 'S' }] } }
    const inset = textsOn(generateWorkingPlan(spec).dxf, 'INSET')
    expect(inset).not.toContain('Main Road')
    expect(inset).not.toContain('Brackenhurst Township')
  })

  test('without beaconAbutters the sheet is unchanged', () => {
    const a = generateWorkingPlan(brackenhurstSpec).dxf
    const b = generateWorkingPlan({ ...brackenhurstSpec, beaconAbutters: {} }).dxf
    expect(b).toBe(a)
  })
})

// The cadastral base names the land at a beacon the sheet does not draw (docs/ABUTTING_BASE_LAYER_DESIGN.md
// §9 step 4), lettered as the surveyor's own names are; a beacon the surveyor named anything at keeps those.
describe('properties the cadastral base names at a beacon', () => {
  const found88X2 = withSymbols({ '88X2': 'found' })

  test('a found beacon off every ring letters what the base says it stands on', () => {
    const spec = { ...found88X2, baseAbutters: { '88X2': [{ label: 'Stand 88A Brackenhurst Township', bearing: 200 }] } }
    const t = textsOn(generateWorkingPlan(spec).dxf, 'PARCEL-TEXT')
    expect(t.some((x) => x.includes('Stand 88A Brackenhurst Township'))).toBe(true)
  })

  test('the surveyor\'s names at a beacon override the base\'s', () => {
    const spec = { ...found88X2,
      baseAbutters: { '88X2': [{ label: 'Stand 88A Brackenhurst Township', bearing: 200 }] },
      beaconAbutters: { '88X2': [{ label: 'Gardens Drive', toward: 'S' }] } }
    const t = textsOn(generateWorkingPlan(spec).dxf, 'PARCEL-TEXT')
    expect(t.some((x) => x.includes('Gardens Drive'))).toBe(true)
    expect(t.some((x) => x.includes('Stand 88A Brackenhurst Township'))).toBe(false)
  })

  test('the trig map letters a base name outside a station\'s wedges once', () => {
    const sd5 = brackenhurstSpec.beacons.find((b) => b.name === 'SD5')
    const spec = { ...brackenhurstSpec,
      inset: { ...brackenhurstSpec.inset, beacons: [...brackenhurstSpec.inset.beacons, { name: 'DB', X: sd5.X + 400, Y: sd5.Y, symbol: 'found' }] },
      baseAbutters: { DB: [{ label: 'Brackenhurst Township', bearing: 180 }, { label: 'Brackenhurst Township', bearing: 190 }] } }
    const inset = textsOn(generateWorkingPlan(spec).dxf, 'INSET')
    expect(inset.filter((x) => x === 'Brackenhurst Township')).toHaveLength(1)
  })

  test('without baseAbutters the sheet is unchanged', () => {
    expect(generateWorkingPlan({ ...brackenhurstSpec, baseAbutters: {} }).dxf).toBe(generateWorkingPlan(brackenhurstSpec).dxf)
  })
})

test('the base replaces the stand number guessed from a beacon\'s name (88X2 -> 88)', () => {
  const spec = { ...withSymbols({ '88X2': 'found' }), baseAbutters: { '88X2': [{ label: 'Stand 88 Brackenhurst Township', bearing: 200 }] } }
  const t = textsOn(generateWorkingPlan(spec).dxf, 'PARCEL-TEXT')
  const plain = textsOn(generateWorkingPlan(withSymbols({ '88X2': 'found' })).dxf, 'PARCEL-TEXT')
  expect(t.filter((x) => x === '88').length).toBe(plain.filter((x) => x === '88').length - 1)
  expect(t).toContain('Stand 88 Brackenhurst Township')
})

const names = (texts) => texts.flatMap((t) => t.split(',').map((s) => s.trim()))

// A neighbour's offshoot follows the base's own boundary out of the corner (its outline is not drawn); a name the
// sheet already letters is not repeated, and a name the base gives at several beacons is lettered once.
describe('the base on the working plan: offshoots along its lines and no repeated names', () => {
  const twoFound = withSymbols({ '88X2': 'found', RM15: 'found' })

  /** ADJOINING lines starting within 5 m of a beacon, as unit directions (easting, northing). */
  const stubsAt = (dxf, beacon) => {
    const L = dxf.split('\n').map((l) => l.trim())
    const out = []
    for (let i = 0; i < L.length - 1; i++) {
      if (L[i] !== '0' || L[i + 1] !== 'LINE') continue
      const d = {}
      for (let j = i + 2; j < L.length - 1 && L[j] !== '0'; j += 2) d[L[j]] ??= L[j + 1]
      if (d['8'] !== 'ADJOINING') continue
      const a = [+d['10'], +d['20']], b = [+d['11'], +d['21']]
      if (Math.hypot(a[0] + beacon.Y, a[1] + beacon.X) > 5) continue
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      out.push([(b[0] - a[0]) / len, (b[1] - a[1]) / len])
    }
    return out
  }
  const b86B = brackenhurstSpec.beacons.find((b) => b.name === '86B')
  const tagged = { ...brackenhurstSpec, contiguous: [{ from: 'SD4', to: '86B', end: 'both' }] }

  test('the offshoot runs along the neighbour\'s own boundary where the base says it leaves the corner', () => {
    const north = { X: b86B.X - 5, Y: b86B.Y }
    const [u] = stubsAt(generateWorkingPlan({ ...tagged, baseOffshoots: { '86B': [north] } }).dxf, b86B)
    expect(u[0]).toBeCloseTo(0, 6)
    expect(u[1]).toBeCloseTo(1, 6)
    const [plain] = stubsAt(generateWorkingPlan(tagged).dxf, b86B)
    expect(Math.abs(plain[0])).toBeGreaterThan(0.1)
  })

  test('a base line heading into the stand is not taken; without one the stub is unchanged', () => {
    const sd4 = brackenhurstSpec.beacons.find((b) => b.name === 'SD4')
    const inward = { X: (b86B.X + sd4.X) / 2 + 3, Y: (b86B.Y + sd4.Y) / 2 - 3 }
    const plain = generateWorkingPlan(tagged).dxf
    expect(stubsAt(generateWorkingPlan({ ...tagged, baseOffshoots: { '86B': [inward] } }).dxf, b86B)).toEqual(stubsAt(plain, b86B))
    expect(generateWorkingPlan({ ...tagged, baseOffshoots: {} }).dxf).toBe(plain)
  })

  test('a beacon part-way along a side (not a corner) gets the base’s outward line as its stub', () => {
    // SR 237: REMA and 1345A stand on stand 973's straight side SLE-97Z, where 1694, 1344 and 1345 divide.
    const b87B = brackenhurstSpec.beacons.find((b) => b.name === '87B')
    const mid = { ...b87B, name: 'MID', symbol: 'found', X: (b86B.X + b87B.X) / 2, Y: (b86B.Y + b87B.Y) / 2 }
    const ring = ['SD4', '86B', '87B', 'SD1', 'SD5'].map((n) => brackenhurstSpec.beacons.find((b) => b.name === n))
    const cX = ring.reduce((t, b) => t + b.X, 0) / ring.length, cY = ring.reduce((t, b) => t + b.Y, 0) / ring.length
    const sY = b87B.Y - b86B.Y, sX = b87B.X - b86B.X, l = Math.hypot(sY, sX)
    let nY = -sX / l, nX = sY / l
    if (nY * (mid.Y - cY) + nX * (mid.X - cX) < 0) { nY = -nY; nX = -nX }
    const spec = { ...brackenhurstSpec, beacons: [...brackenhurstSpec.beacons, mid] }
    const out = { X: mid.X + nX * 5, Y: mid.Y + nY * 5 }
    const into = { X: mid.X - nX * 5, Y: mid.Y - nY * 5 }
    expect(stubsAt(generateWorkingPlan(spec).dxf, mid)).toHaveLength(0)
    const [u, ...rest] = stubsAt(generateWorkingPlan({ ...spec, baseOffshoots: { MID: [out, into] } }).dxf, mid)
    expect(rest).toHaveLength(0)
    // ground easting is -Y, northing -X
    expect(u[0]).toBeCloseTo(-nY, 6)
    expect(u[1]).toBeCloseTo(-nX, 6)
  })

  // SR 236: 1312-1315 of BCG 407 divide stand 1694's long side at 99B, 100B and 101B, which are no beacons of SR 236.
  const sideMid = () => {
    const b87B = brackenhurstSpec.beacons.find((b) => b.name === '87B')
    const ring = ['SD4', '86B', '87B', 'SD1', 'SD5'].map((n) => brackenhurstSpec.beacons.find((b) => b.name === n))
    const cX = ring.reduce((t, b) => t + b.X, 0) / ring.length, cY = ring.reduce((t, b) => t + b.Y, 0) / ring.length
    const mid = { X: (b86B.X + b87B.X) / 2, Y: (b86B.Y + b87B.Y) / 2 }
    const sY = b87B.Y - b86B.Y, sX = b87B.X - b86B.X, l = Math.hypot(sY, sX)
    let nY = -sX / l, nX = sY / l
    if (nY * (mid.Y - cY) + nX * (mid.X - cX) < 0) { nY = -nY; nX = -nX }
    return { mid, nY, nX, b87B }
  }

  test('a point where base parcels divide part-way along a side, at no beacon, gets the outward stub', () => {
    const { mid, nY, nX } = sideMid()
    const dirs = [{ X: mid.X + nX * 5, Y: mid.Y + nY * 5 }, { X: mid.X - nX * 5, Y: mid.Y - nY * 5 }]
    expect(stubsAt(generateWorkingPlan(brackenhurstSpec).dxf, mid)).toHaveLength(0)
    const [u, ...rest] = stubsAt(generateWorkingPlan({ ...brackenhurstSpec, baseDivisions: [{ ...mid, dirs }] }).dxf, mid)
    expect(rest).toHaveLength(0)
    expect(u[0]).toBeCloseTo(-nY, 6)
    expect(u[1]).toBeCloseTo(-nX, 6)
  })

  test('a neighbour holding one stretch of a side is named outside the stand, off that stretch', () => {
    const { mid, nY, nX, b87B } = sideMid()
    const s0 = [-b86B.Y, -b86B.X], s1 = [-b87B.Y, -b87B.X], sl = Math.hypot(s1[0] - s0[0], s1[1] - s0[1])
    const place = (a, b) => {
      const out = generateWorkingPlan({ ...brackenhurstSpec,
        notes: [...(brackenhurstSpec.notes ?? []), { text: '1313', X: (a.X + b.X) / 2, Y: (a.Y + b.Y) / 2, piece: { a, b } }] })
      const L = out.dxf.split('\n').map((l) => l.trim())
      let at = null
      for (let i = 0; i < L.length - 1; i++) {
        if (L[i] !== '0' || L[i + 1] !== 'TEXT') continue
        const d = {}
        for (let j = i + 2; j < L.length - 1 && L[j] !== '0'; j += 2) d[L[j]] ??= L[j + 1]
        if (d['1'] === '1313') at = d['11'] != null ? [+d['11'], +d['21']] : [+d['10'], +d['20']]
      }
      return at
    }
    const first = place({ X: b86B.X, Y: b86B.Y }, mid), second = place(mid, { X: b87B.X, Y: b87B.Y })
    const along = (p) => ((p[0] - s0[0]) * (s1[0] - s0[0]) + (p[1] - s0[1]) * (s1[1] - s0[1])) / (sl * sl)
    const outward = (p) => (p[0] - (s0[0] + s1[0]) / 2) * -nY + (p[1] - (s0[1] + s1[1]) / 2) * -nX
    // Lettered, and outside the stand (ground easting -Y, northing -X). Where along the side it lands is not
    // asserted here: this side is 10 mm on paper at 1:2000, narrower than the name, so the clear spot may be
    // anywhere along it (SR 236's 215 m side at 1:2500 is checked on the plan itself).
    expect(first).not.toBeNull()
    expect(second).not.toBeNull()
    expect(Number.isFinite(along(first))).toBe(true)
    expect(outward(first)).toBeGreaterThan(0)
    expect(outward(second)).toBeGreaterThan(0)
  })

  test('a name the sheet already letters (86, from the notes) is not repeated from the base', () => {
    const t = names(textsOn(generateWorkingPlan({ ...twoFound, baseAbutters: { RM15: [{ label: '86', bearing: 200, distanceM: 10 }] } }).dxf, 'PARCEL-TEXT'))
    const plain = names(textsOn(generateWorkingPlan(twoFound).dxf, 'PARCEL-TEXT'))
    expect(t.filter((x) => x === '86')).toHaveLength(plain.filter((x) => x === '86').length)
  })

  test('a name the base gives at two beacons is lettered once, never homed to a beacon on a ring', () => {
    const at = (d1, d2) => names(textsOn(generateWorkingPlan({ ...twoFound, baseAbutters: {
      SD1: [{ label: '1694', bearing: 90, distanceM: 1 }],
      '88X2': [{ label: '1694', bearing: 200, distanceM: d1 }],
      RM15: [{ label: '1694', bearing: 200, distanceM: d2 }],
    } }).dxf, 'PARCEL-TEXT')).filter((x) => x === '1694')
    expect(at(20, 40)).toHaveLength(1)
    expect(at(40, 20)).toHaveLength(1)
  })

  // SR 236 stand 1694: State Land north-east of 97Z, 1311 north-west of 96C, meeting the figure at a corner only.
  test('land typed at a corner with a compass point is named in that angle, and the beacon name goes across', () => {
    const auto = { ...brackenhurstSpec, beacons: brackenhurstSpec.beacons.map((b) => ({ ...b, label: 'auto' })) }
    const sd4 = auto.beacons.find((b) => b.name === 'SD4')
    const out = generateWorkingPlan({ ...auto, beaconAbutters: { SD4: [{ label: 'State Land', toward: 'NE' }] } })
    const L = out.dxf.split('\n').map((l) => l.trim())
    const at = {}
    for (let i = 0; i < L.length - 1; i++) {
      if (L[i] !== '0' || L[i + 1] !== 'TEXT') continue
      const d = {}
      for (let j = i + 2; j < L.length - 1 && L[j] !== '0'; j += 2) d[L[j]] ??= L[j + 1]
      if (d['1'] === 'State Land' || d['1'] === 'SD4') at[d['1']] = d['11'] != null ? [+d['11'], +d['21']] : [+d['10'], +d['20']]
    }
    const e = -sd4.Y, n = -sd4.X
    expect(at['State Land']).toBeDefined()
    expect(at['State Land'][0]).toBeGreaterThan(e)   // east of the corner
    expect(at['State Land'][1]).toBeGreaterThan(n)   // north of it
    expect(at.SD4[1]).toBeLessThan(n)                // the beacon's name below, across the offshoot
  })
})

test('a corner name the sheet already letters as a road is not set again at the corner', () => {
  const auto = { ...brackenhurstSpec, beacons: brackenhurstSpec.beacons.map((b) => ({ ...b, label: 'auto' })) }
  const road = (auto.roads ?? [])[0]
  expect(road).toBeDefined()
  const name = String(road.name).replace(/\s+[\d.]+\s*m$/i, '').trim()
  const count = (spec) => textsOn(generateWorkingPlan(spec).dxf, 'PARCEL-TEXT').filter((t) => t === name).length
  expect(count({ ...auto, beaconAbutters: { [road.from]: [{ label: name, toward: 'S' }] } })).toBe(count(auto))
})
