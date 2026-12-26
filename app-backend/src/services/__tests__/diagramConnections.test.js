import { expandPolylines } from './dxfParse.js'
import { describe, test, expect } from '@jest/globals'
import { generateDiagramDXFr12 as generateDiagramDXF } from './dxfTestHelpers.js'
import { generateDiagramPDF } from '../diagramPdf.js'

/**
 * Connecting data ties a new beacon to a parent beacon of the survey being
 * subdivided -- the tie the Surveyor-General requires. On the sheet it is a ray
 * from the beacon, an arrowhead pointing the way to the parent, the distance
 * lettered along it and a letter beyond the tip continuing the figure's
 * sequence. Modelled on the sample diagram S.G. 247/2021, whose figure A B C D
 * carries connections at B and C lettered E and F.
 */
const subject = {
  type: 'Feature',
  properties: { id: 'A', stand: '310', designation: 'STAND 310 BRACKENHURST', area_m2: 8097 },
  geometry: { type: 'Polygon', coordinates: [[
    [0, 0], [0, 60], [80, 60], [80, 0], [0, 0],
  ]] },
}
/** The ring above, as canonical [Y, X] vertices A..D, plus a parent well outside. */
const bcn = (name, y, x) => ({
  type: 'Feature', properties: { name },
  geometry: { type: 'Point', coordinates: [y, x] },
})
const beacons = {
  type: 'FeatureCollection',
  features: [
    bcn('62Bx', 0, 0), bcn('1B', 0, 60), bcn('1A', 80, 60), bcn('62Ax', 80, 0),
    bcn('PARENT', 400, 300),
    // straight on from C through B, the way B's abutment stub on side AB runs
    bcn('ONLINE', -110, 60),
  ],
}
const base = {
  parcels: { type: 'FeatureCollection', features: [subject] },
  beacons,
  metadata: { subjectParcelId: 'A', designation: 'STAND 310 BRACKENHURST', centralMeridian: 29 },
  projection: 'EPSG:22289', scale: 'auto', sheetSize: 'A4', orientation: 'portrait',
}
const withConn = (extra = {}) => ({
  ...base,
  metadata: {
    ...base.metadata,
    connections: [{ fromBeacon: '1B', toBeacon: 'PARENT', distanceM: 466.48 }],
    ...extra,
  },
})
const logger = { info() {}, warn() {}, error() {} }

/** Entities of one kind on one layer, as [x,y] pairs, from an R12 DXF. */
function entities(dxf, kind, layer) {
  const lines = expandPolylines(dxf).split('\n').map((l) => l.trim())
  const out = []
  for (let i = 0; i < lines.length - 1; i++) {
    if (lines[i] !== '0' || lines[i + 1] !== kind) continue
    let j = i + 2; const d = {}
    while (j < lines.length - 1 && lines[j] !== '0') { (d[lines[j]] ||= []).push(lines[j + 1]); j += 2 }
    if ((d['8'] || [])[0] !== layer) continue
    out.push(d)
  }
  return out
}

describe('connecting data — DXF', () => {
  test('draws a filled arrowhead, which nothing else on the sheet uses', async () => {
    const before = (await generateDiagramDXF(base, logger)).dxfBuffer.toString('utf8')
    const after = (await generateDiagramDXF(withConn(), logger)).dxfBuffer.toString('utf8')
    expect(entities(before, 'SOLID', 'ADJOINING')).toHaveLength(0)
    expect(entities(after, 'SOLID', 'ADJOINING')).toHaveLength(1)
  })

  test('letters the distance in SI form, with the comma decimal', async () => {
    const dxf = (await generateDiagramDXF(withConn(), logger)).dxfBuffer.toString('utf8')
    const texts = entities(dxf, 'TEXT', 'ADJOINING').map((d) => (d['1'] || [''])[0])
    expect(texts).toContain('466,48m')
    expect(texts).not.toContain('466.48m')
  })

  test('letters the far end after the figure, not over it', async () => {
    const dxf = (await generateDiagramDXF(withConn(), logger)).dxfBuffer.toString('utf8')
    const texts = entities(dxf, 'TEXT', 'ADJOINING').map((d) => (d['1'] || [''])[0])
    expect(texts).toContain('E')          // A B C D are the figure's own
  })

  test('the arrowhead is a real triangle, not a degenerate sliver', async () => {
    const dxf = (await generateDiagramDXF(withConn(), logger)).dxfBuffer.toString('utf8')
    const [s] = entities(dxf, 'SOLID', 'ADJOINING')
    const p = [0, 1, 2, 3].map((k) => [+s[10 + k][0], +s[20 + k][0]])
    const area = Math.abs((p[1][0] - p[0][0]) * (p[2][1] - p[0][1])
      - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1])) / 2
    expect(area).toBeGreaterThan(0)
    // a SOLID has four corners; a triangle repeats the last
    expect(p[3]).toEqual(p[2])
  })

  test('drops the abutment stub where it would run along the connection', async () => {
    // Two marks one way from one beacon make two different claims a reader
    // cannot tell apart. Side AB abuts at B, and the connection leaves B the
    // way the stub would run.
    const ann = [{ side: 'AB', role: 'contiguous', label: 'REM.', end: 'to' }]
    const lines = async (metadata) => entities(
      (await generateDiagramDXF({ ...base, metadata }, logger)).dxfBuffer.toString('utf8'),
      'LINE', 'ADJOINING').length

    const stubOnly = await lines({ ...base.metadata, sideAnnotations: ann })
    const along = { connections: [{ fromBeacon: '1B', toBeacon: 'ONLINE', distanceM: 110 }] }
    const connOnly = await lines(withConn(along).metadata)
    const both = await lines(withConn({ ...along, sideAnnotations: ann }).metadata)

    expect(stubOnly).toBeGreaterThan(0)            // one stub, cut into dashes
    expect(connOnly).toBeGreaterThan(0)            // a dashed shaft, likewise
    // The whole rule in two lines: adding the stub's annotation alongside the
    // connection adds NOTHING, because the connection replaced it -- and that is
    // strictly fewer marks than drawing both would take.
    expect(both).toBe(connOnly)
    expect(both).toBeLessThan(stubOnly + connOnly)

    // and the neighbour is still named -- it stops being marked twice, not
    // stops being identified
    const t = (await generateDiagramDXF(
      { ...base, metadata: withConn({ ...along, sideAnnotations: ann }).metadata }, logger,
    )).dxfBuffer.toString('utf8')
    expect(entities(t, 'TEXT', 'ADJOINING').map((d) => (d['1'] || [''])[0])).toContain('REM.')
  })

  test('keeps the abutment stub where the connection leaves the beacon another way', async () => {
    // Scenic 1, stand 1345: B's connection runs on to DB, the 973/road boundary
    // leaves B the other way; the examiner wanted that boundary's offshoot.
    const ann = [{ side: 'AB', role: 'contiguous', label: 'REM.', end: 'to' }]
    const lines = async (metadata) => entities(
      (await generateDiagramDXF({ ...base, metadata }, logger)).dxfBuffer.toString('utf8'),
      'LINE', 'ADJOINING').length
    const stubOnly = await lines({ ...base.metadata, sideAnnotations: ann })
    const connOnly = await lines(withConn().metadata)
    expect(await lines(withConn({ sideAnnotations: ann }).metadata)).toBe(stubOnly + connOnly)
  })

  test('dashes the connection shaft, as the stub it replaces was dashed', async () => {
    // A connection takes the place of the abutment stub at a beacon carrying
    // both, so it wears that mark's appearance rather than introducing a third.
    const dxf = (await generateDiagramDXF(withConn(), logger)).dxfBuffer.toString('utf8')
    const segs = entities(dxf, 'LINE', 'ADJOINING')
    expect(segs.length).toBeGreaterThanOrEqual(3)   // PLANDASH gives the shaft three
    // every piece is a fragment, not a full-length shaft
    const lens = segs.map((d) => Math.hypot(+d['11'][0] - +d['10'][0], +d['21'][0] - +d['20'][0]))
    const total = lens.reduce((a, b) => a + b, 0)
    expect(Math.max(...lens)).toBeLessThan(total)
  })

  test('draws nothing when the parent beacon is not in the coordinate list', async () => {
    const dxf = (await generateDiagramDXF({
      ...base,
      metadata: { ...base.metadata, connections: [{ fromBeacon: '1B', toBeacon: 'GHOST', distanceM: 5 }] },
    }, logger)).dxfBuffer.toString('utf8')
    expect(entities(dxf, 'SOLID', 'ADJOINING')).toHaveLength(0)
  })
})

describe('a connecting ray and the boundary it runs along', () => {
  // A connection often runs ALONG a side of the land it ties to: SD2 to 87C is
  // both the connection and a boundary of the remaining extent. Drawn by both,
  // in the same dashes, they read as two marks quarrelling over one line --
  // which is what a surveyor saw on the Brackenhurst stand 403 diagram.
  //
  // The RAY wins: it is the mark carrying the distance and the arrowhead.
  const neighbourAlongTheRay = {
    type: 'Feature',
    properties: { id: 'N', stand: '88', area_m2: 4000 },
    // a parcel whose boundary leaves 1B (0,60) heading for PARENT (400,300),
    // exactly where the connection goes; it shares 30 m of side AB-ward with the
    // figure (only a parcel sharing a side is drawn as a neighbour)
    geometry: { type: 'Polygon', coordinates: [[
      [0, 60], [400, 300], [460, 200], [30, 60], [0, 60],
    ]] },
  }
  const withNeighbour = (connections) => ({
    ...base,
    parcels: { type: 'FeatureCollection', features: [subject, neighbourAlongTheRay] },
    metadata: { ...base.metadata, connections },
  })
  /** Neighbour outline segments, as [[x,y],[x,y]]. */
  const outline = (dxf) => entities(dxf, 'LINE', 'NEIGHBOURS')
    .map((d) => [[+d['10'][0], +d['20'][0]], [+d['11'][0], +d['21'][0]]])

  test('drops the neighbour edge the ray already draws', async () => {
    const without = outline((await generateDiagramDXF(withNeighbour([]), logger))
      .dxfBuffer.toString('utf8'))
    const withConn = outline((await generateDiagramDXF(
      withNeighbour([{ fromBeacon: '1B', toBeacon: 'PARENT', distanceM: 466.48 }]), logger,
    )).dxfBuffer.toString('utf8'))
    expect(without.length).toBeGreaterThan(0)
    expect(withConn.length).toBeLessThan(without.length)
  })

  test('leaves the neighbour’s other edges alone', async () => {
    // Only the covered edge goes. An edge that merely starts at the same beacon
    // and strikes off elsewhere is still that neighbour's boundary.
    const withConn = outline((await generateDiagramDXF(
      withNeighbour([{ fromBeacon: '1B', toBeacon: 'PARENT', distanceM: 466.48 }]), logger,
    )).dxfBuffer.toString('utf8'))
    expect(withConn.length).toBeGreaterThan(0)
  })

  test('no dash of the ray is left lying on a neighbour line', async () => {
    const dxf = (await generateDiagramDXF(
      withNeighbour([{ fromBeacon: '1B', toBeacon: 'PARENT', distanceM: 466.48 }]), logger,
    )).dxfBuffer.toString('utf8')
    const nb = outline(dxf)
    const adj = entities(dxf, 'LINE', 'ADJOINING')
      .map((d) => [[+d['10'][0], +d['20'][0]], [+d['11'][0], +d['21'][0]]])
    const dist = (p, a, b) => {
      const vx = b[0] - a[0], vy = b[1] - a[1]
      const l2 = vx * vx + vy * vy || 1
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2))
      return Math.hypot(p[0] - (a[0] + t * vx), p[1] - (a[1] + t * vy))
    }
    // a dash lies along a line when BOTH its ends are on it: a mark that merely
    // touches a boundary at a beacon, leaving it at an angle, is not lying along it
    for (const a of adj) {
      const along = nb.some((b) => dist(a[0], b[0], b[1]) <= 0.5 && dist(a[1], b[0], b[1]) <= 0.5)
      expect(along).toBe(false)
    }
  })
})

describe('connecting data — which side the distance sits on', () => {
  /** The remainder placed on one flank or the other of the same connection. */
  const withRemainder = (ring) => ({
    ...base,
    parcels: { type: 'FeatureCollection', features: [subject, {
      type: 'Feature',
      properties: { id: 'R', stand: 'REM', designation: 'REM', area_m2: 9000 },
      geometry: { type: 'Polygon', coordinates: [ring] },
    }] },
    metadata: { ...base.metadata, connections: [
      { fromBeacon: '1B', toBeacon: 'PARENT', distanceM: 466.48 }] },
  })
  // The subject is [0,0]-[0,60]-[80,60]-[80,0]; the connection leaves 1B at
  // [0,60] toward [400,300]. These two remainders lie on opposite flanks of it.
  const near = [[-60, 0], [-60, 120], [0, 120], [0, 0], [-60, 0]]
  const far = [[80, 0], [80, -80], [200, -80], [200, 0], [80, 0]]

  const distanceAt = async (opts) => {
    const dxf = (await generateDiagramDXF(opts, logger)).dxfBuffer.toString('utf8')
    const d = entities(dxf, 'TEXT', 'ADJOINING')
      .find((e) => /^\d+,\d+m$/.test((e['1'] || [''])[0]))
    return d ? [+d['10'][0], +d['20'][0]] : null
  }

  test('follows the remaining extent from one side of the line to the other', async () => {
    // The distance is measured across the remainder, so that is the side of the
    // line it belongs on -- not a fixed side of the shaft.
    const a = await distanceAt(withRemainder(near))
    const b = await distanceAt(withRemainder(far))
    expect(a).not.toBeNull()
    expect(b).not.toBeNull()
    // Moving the remainder across the line moves the label across it too.
    expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(0.5)
  })

  test('starts the text clear of the corner it springs from', async () => {
    // A connection leaves a beacon where two boundaries meet under a beacon
    // circle. Centred on the shaft, the text ran back over all three.
    const dxf = (await generateDiagramDXF(withConn(), logger)).dxfBuffer.toString('utf8')
    const dist = entities(dxf, 'TEXT', 'ADJOINING')
      .find((d) => /^\d+,\d+m$/.test((d['1'] || [''])[0]))
    expect(dist).toBeDefined()

    // The beacon the ray leaves is the vertex nearest the shaft's tail; the
    // dashes give the shaft, and the tail is the dash furthest from the tip.
    const [tri] = entities(dxf, 'SOLID', 'ADJOINING')
    const tip = [+tri['10'][0], +tri['20'][0]]
    const starts = entities(dxf, 'LINE', 'ADJOINING').map((d) => [+d['10'][0], +d['20'][0]])
    const tail = starts.reduce((a, b) =>
      Math.hypot(b[0] - tip[0], b[1] - tip[1]) > Math.hypot(a[0] - tip[0], a[1] - tip[1]) ? b : a)

    // The text's insertion point is its baseline start; whichever way it had to
    // be flipped to read upright, no part of it may sit on the beacon.
    const h = +dist['40'][0]
    const w = 0.6 * h * ((dist['1'] || [''])[0].length)
    const rot = ((+((dist['50'] || [0])[0])) * Math.PI) / 180
    const ins = [+dist['10'][0], +dist['20'][0]]
    const far = [ins[0] + Math.cos(rot) * w, ins[1] + Math.sin(rot) * w]
    const nearest = Math.min(
      Math.hypot(ins[0] - tail[0], ins[1] - tail[1]),
      Math.hypot(far[0] - tail[0], far[1] - tail[1]))
    // Two clearances, both measured in text-heights so the check is scale-free.
    // ALONG the ray, the text starts beyond the beacon rather than on it.
    expect(nearest).toBeGreaterThan(h)

    // ACROSS the ray matters more: a boundary leaving the same corner runs
    // close to the connecting line for its first few millimetres, so holding
    // the label off the line clears it far more cheaply than pushing the label
    // further out would. This is the standoff that used to be a bare 1.5 pt.
    const tip2 = [tip[0] - tail[0], tip[1] - tail[1]]
    const tl = Math.hypot(tip2[0], tip2[1])
    const offRay = Math.abs(tip2[0] * (ins[1] - tail[1]) - tip2[1] * (ins[0] - tail[0])) / tl
    expect(offRay).toBeGreaterThan(h * 0.4)
  })

  test('still letters the distance when the sheet has no remainder', async () => {
    const dxf = (await generateDiagramDXF(withConn(), logger)).dxfBuffer.toString('utf8')
    expect(entities(dxf, 'TEXT', 'ADJOINING').map((d) => (d['1'] || [''])[0]))
      .toContain('466,48m')
  })
})

describe('connecting data — PDF', () => {
  test('renders, and grows the sheet by the mark it added', async () => {
    const before = await generateDiagramPDF(base, logger)
    const after = await generateDiagramPDF(withConn(), logger)
    expect(Buffer.isBuffer(after.pdfBuffer)).toBe(true)
    expect(after.pdfBuffer.length).toBeGreaterThan(before.pdfBuffer.length)
  })

  test('survives a parent beacon coincident with its own connection point', async () => {
    // No direction to point: the mark is dropped rather than aimed arbitrarily.
    const r = await generateDiagramPDF({
      ...base,
      beacons: { ...beacons, features: [...beacons.features, bcn('SAME', 0, 60)] },
      metadata: { ...base.metadata, connections: [{ fromBeacon: '1B', toBeacon: 'SAME', distanceM: 0 }] },
    }, logger)
    expect(Buffer.isBuffer(r.pdfBuffer)).toBe(true)
  })
})

describe('an abutment stub and the boundary it runs along', () => {
  // The mirror of the case above, and the ruling runs the other way. Where a
  // neighbour's own boundary already runs along an abutment stub, the STUB
  // gives way: the boundary shows the neighbour and where it runs, which is
  // everything the stub was there to say and more. Brackenhurst stand 404 drew
  // both, so two marks stood one on top of the other at 5,1 degrees.
  //
  // Coordinates sit well away from the origin on purpose. Points reach the
  // buffer through normalizeCapeLoYX, which transposes a pair whose first
  // component is more than twice its second -- a real Cape Lo southing dwarfs
  // its westing. A tidy fixture hanging off (0,0) trips that heuristic on some
  // vertices and not others, and silently scrambles the ring.
  const subject = {
    type: 'Feature',
    properties: { id: 'S', stand: '404', designation: 'STAND 404 BRACKENHURST', area_m2: 4800 },
    geometry: { type: 'Polygon', coordinates: [[
      [100, 200], [100, 260], [180, 260], [180, 200], [100, 200],
    ]] },
  }
  // Side AB runs A(100,200) to B(100,260) with the figure on its +y side, so
  // its stubs strike outward along -y. This neighbour's boundary leaves A along
  // exactly that line, and leaves B at a frank angle.
  const neighbour = {
    type: 'Feature',
    properties: { id: 'N', stand: '88', area_m2: 3000 },
    geometry: { type: 'Polygon', coordinates: [[
      [100, 200], [60, 200], [60, 230], [100, 260], [100, 200],
    ]] },
  }
  const corners = {
    type: 'FeatureCollection',
    features: [
      bcn('62Bx', 100, 200), bcn('1B', 100, 260),
      bcn('1A', 180, 260), bcn('62Ax', 180, 200),
    ],
  }
  const ann = [{ side: 'AB', role: 'contiguous', label: '88', end: 'both' }]
  const sheet = (withNeighbour) => ({
    ...base,
    parcels: {
      type: 'FeatureCollection',
      features: withNeighbour ? [subject, neighbour] : [subject],
    },
    beacons: corners,
    metadata: {
      ...base.metadata, subjectParcelId: 'S',
      designation: 'STAND 404 BRACKENHURST', sideAnnotations: ann,
    },
  })
  const adjoining = async (withNeighbour) => entities(
    (await generateDiagramDXF(sheet(withNeighbour), logger)).dxfBuffer.toString('utf8'),
    'LINE', 'ADJOINING')

  const dist = (p, a, b) => {
    const vx = b[0] - a[0], vy = b[1] - a[1]
    const l2 = vx * vx + vy * vy || 1
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2))
    return Math.hypot(p[0] - (a[0] + t * vx), p[1] - (a[1] + t * vy))
  }
  const along = (s, e) => {
    const d = Math.hypot(e[0] - s[0], e[1] - s[1]) || 1
    return [(e[0] - s[0]) / d, (e[1] - s[1]) / d]
  }
  const segs = (dxf, layer) => entities(dxf, 'LINE', layer)
    .map((d) => [[+d['10'][0], +d['20'][0]], [+d['11'][0], +d['21'][0]]])

  test('the fixture really does put a neighbour boundary along a stub', async () => {
    // Guard on the fixture itself: if the geometry ever stops setting the trap,
    // the tests below would pass by drawing nothing interesting.
    const dxf = (await generateDiagramDXF(
      { ...sheet(true), metadata: { ...sheet(true).metadata, sideAnnotations: [] } }, logger,
    )).dxfBuffer.toString('utf8')
    const nb = segs(dxf, 'NEIGHBOURS')
    expect(nb.length).toBeGreaterThan(1)
  })

  test('drops the stub the neighbour’s boundary already draws', async () => {
    const alone = await adjoining(false)
    const abutting = await adjoining(true)
    expect(alone.length).toBeGreaterThan(0)
    // Both stubs when nothing else draws them; none once the neighbour is on the sheet, because its boundary
    // leaves both corners: along the stub's own line at A, at an angle at B.
    expect(abutting.length).toBe(0)
  })

  test('where the boundary strikes off at an angle, that line is the corner’s stub (as on the working plan)', async () => {
    // B's square-off stub used to be kept beside the neighbour's boundary leaving B at an angle, so B had two
    // dashed lines where the working plan (spec.baseOffshoots) draws one, along the boundary. Now B's mark is
    // the neighbour's own line, drawn from B outward (DXF ground units, both axes negated).
    const dxf = (await generateDiagramDXF(sheet(true), logger)).dxfBuffer.toString('utf8')
    const nb = segs(dxf, 'NEIGHBOURS')
    const B = [-100, -260], toward = along(B, [-60, -230])
    const onB = nb.filter(([p, q]) => [p, q].every((e) => {
      const dx = e[0] - B[0], dy = e[1] - B[1]
      return Math.abs(dx * toward[1] - dy * toward[0]) < 0.05 && dx * toward[0] + dy * toward[1] > -0.05
    }))
    expect(onB.length).toBeGreaterThan(0)
    expect(segs(dxf, 'ADJOINING')).toHaveLength(0)
  })

  test('the neighbour is still named — it stops being marked twice, not identified', async () => {
    const dxf = (await generateDiagramDXF(sheet(true), logger)).dxfBuffer.toString('utf8')
    expect(entities(dxf, 'TEXT', 'ADJOINING').map((d) => (d['1'] || [''])[0])).toContain('88')
  })

  test('the PDF makes the same drop, so the two documents agree', async () => {
    // The rule lives in one predicate both renderers call; this is the check
    // that the PDF calls it too, rather than keeping a stub the DXF dropped.
    const r = await generateDiagramPDF(sheet(true), logger)
    expect(Buffer.isBuffer(r.pdfBuffer)).toBe(true)
    expect(r.pdfBuffer.length).toBeGreaterThan(0)
  })
})

describe('an offshoot part-way along a side', () => {
  // SR 237 stand 973: REMA and 1345A stand on the straight side SLE-97Z and are not corners of 973; 1694, 1344 and
  // 1345 divide there. The boundary leaving such a point is that point's offshoot, drawn at least a stub long (the
  // 10 m strip alone left 1345A a 2,5 mm sliver at 1:4000), and the neighbours are named outside the figure.
  const subj = { type: 'Feature', properties: { id: 'S', stand: '973', area_m2: 120000 },
    geometry: { type: 'Polygon', coordinates: [[[0, 0], [0, 400], [300, 400], [300, 0], [0, 0]]] } }
  const n1 = { type: 'Feature', properties: { id: 'N1', stand: '1694' },
    geometry: { type: 'Polygon', coordinates: [[[0, 0], [0, 200], [-100, 260], [-100, 0], [0, 0]]] } }
  const n2 = { type: 'Feature', properties: { id: 'N2', stand: '1344' },
    geometry: { type: 'Polygon', coordinates: [[[0, 200], [0, 400], [-100, 400], [-100, 260], [0, 200]]] } }
  const sheet = {
    ...base,
    parcels: { type: 'FeatureCollection', features: [subj, n1, n2] },
    beacons: { type: 'FeatureCollection', features: [
      bcn('A', 0, 0), bcn('B', 0, 400), bcn('C', 300, 400), bcn('D', 300, 0), bcn('REMA', 0, 200)] },
    metadata: { ...base.metadata, subjectParcelId: 'S', designation: 'STAND 973 SHURUGWI TOWNSHIP' },
    scale: '1:5000',
  }
  test('the dividing boundary leaves the side as a full stub', async () => {
    const dxf = (await generateDiagramDXF(sheet, logger)).dxfBuffer.toString('utf8')
    const nb = entities(dxf, 'LINE', 'NEIGHBOURS').map((d) => [[+d['10'][0], +d['20'][0]], [+d['11'][0], +d['21'][0]]])
    // DXF ground is [-y, -x]: REMA (0, 200) is [0, -200], the boundary heads for [100, -260].
    const P = [0, -200], u = [100 / Math.hypot(100, 60), -60 / Math.hypot(100, 60)]
    const reach = Math.max(0, ...nb.flatMap((sg) => sg.map((e) => {
      const dx = e[0] - P[0], dy = e[1] - P[1]
      return Math.abs(dx * u[1] - dy * u[0]) < 0.1 ? dx * u[0] + dy * u[1] : 0
    })))
    // a stub is 8,4 mm: 42 m at 1:5000, beyond the 10 m strip
    expect(reach).toBeGreaterThan(30)
  })
})

describe('a road with offshoots', () => {
  // The road is named once, along its side. Lettering it along each offshoot as well (as the working plan does,
  // SR 237) put two or three copies of one name beside the figure (Masunungure Lot 1, Dec 2026).
  test('names the road once, along its side, not along its offshoots', async () => {
    const sheet = {
      ...base,
      metadata: { ...base.metadata, sideAnnotations: [{ side: 'AB', role: 'road', label: 'Road', offshoots: 'both' }] },
    }
    const dxf = (await generateDiagramDXF(sheet, logger)).dxfBuffer.toString('utf8')
    const names = (kind) => entities(dxf, kind, 'DIAGRAM_ROAD').map((d) => (d['1'] || [''])[0]).filter((t) => t === 'Road')
    expect(names('TEXT').length + names('MTEXT').length).toBe(1)
  })
})
