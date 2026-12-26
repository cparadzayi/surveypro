import { describe, test, expect } from '@jest/globals'
import { generateDiagramDXFr12 as generateDiagramDXF } from './dxfTestHelpers.js'
import { onRoadSide } from '../diagramPdf.js'

/**
 * Roads on a diagram, as Masunungure Subdivision C of Lot 4 (Lot 1) showed them: a 31,49 m road along CD carried on
 * past both its corners, meeting a 12 m road along DA at D, and the 12 m road also digitised as a parcel named
 * ROAD. The diagram is to name each road once, colour CD's road on past D as it is past C, and not name the
 * ROAD parcel as a neighbour.
 */
const subject = {
  type: 'Feature',
  properties: { id: 'A', stand: '310', designation: 'STAND 310', area_m2: 4800 },
  geometry: { type: 'Polygon', coordinates: [[[0, 0], [0, 60], [80, 60], [80, 0], [0, 0]]] },
}
// A 12 m road parcel along side AB (Y 0, X 0..60), outside the figure.
const roadParcel = {
  type: 'Feature',
  properties: { id: 'R', stand: 'ROAD', designation: 'ROAD' },
  geometry: { type: 'Polygon', coordinates: [[[0, 0], [-12, 0], [-12, 60], [0, 60], [0, 0]]] },
}
const bcn = (name, y, x) => ({ type: 'Feature', properties: { name }, geometry: { type: 'Point', coordinates: [y, x] } })
const beacons = {
  type: 'FeatureCollection',
  features: [bcn('A1', 0, 0), bcn('B1', 0, 60), bcn('C1', 80, 60), bcn('D1', 80, 0)],
}
const logger = { info() {}, warn() {}, error() {} }
const sheet = (sideAnnotations, extra = []) => ({
  parcels: { type: 'FeatureCollection', features: [subject, ...extra] },
  beacons,
  metadata: { subjectParcelId: 'A', designation: 'STAND 310', centralMeridian: 29, sideAnnotations },
  projection: 'EPSG:22289', scale: 'auto', sheetSize: 'A4', orientation: 'portrait',
})

/** Every entity of one kind on one layer of an R12 DXF, as its group codes. */
function entities(dxf, kind, layer) {
  const t = dxf.split(/\r?\n/).map((l) => l.trim())
  const out = []
  for (let i = 0; i < t.length - 1; i++) {
    if (t[i] !== '0' || t[i + 1] !== kind) continue
    let j = i + 2; const d = {}
    while (j < t.length - 1 && t[j] !== '0') { (d[t[j]] ||= []).push(t[j + 1]); j += 2 }
    if ((d['8'] || [])[0] === layer) out.push(d)
  }
  return out
}
const dxfOf = async (s) => (await generateDiagramDXF(s, logger)).dxfBuffer.toString('utf8')
const texts = (dxf, layer) => entities(dxf, 'TEXT', layer).map((d) => (d['1'] || [''])[0])

describe('a road is named once', () => {
  test('along its side only, not again along each offshoot', async () => {
    const dxf = await dxfOf(sheet([{ side: 'AB', role: 'road', label: 'Road', widthM: 12, offshoots: 'both' }]))
    expect(texts(dxf, 'DIAGRAM_ROAD').filter((t) => t === 'Road 12,00m')).toHaveLength(1)
  })

  test('a road digitised as a parcel along a road side is not named as a neighbour as well', async () => {
    const tagged = await dxfOf(sheet([{ side: 'AB', role: 'road', label: 'Road', widthM: 12 }], [roadParcel]))
    const all = (dxf) => dxf.split(/\r?\n/).map((l) => l.trim())
    expect(all(tagged)).not.toContain('ROAD')
    // Control: on an untagged side the parcel is an ordinary neighbour and keeps its name.
    const untagged = await dxfOf(sheet([], [roadParcel]))
    expect(all(untagged)).toContain('ROAD')
  })
})

describe('two different roads meeting at a corner', () => {
  // Side AB runs A1 (0,0) -> B1 (0,60); BC is another road. The road band's fill (SOLIDs) reaches past B along
  // AB only when AB is carried on past B.
  const extent = (dxf) => {
    let xs = [], ys = []
    for (const d of entities(dxf, 'SOLID', 'DIAGRAM_ROAD')) {
      for (const k of ['10', '11', '12', '13']) if (d[k]) xs.push(Number(d[k][0]))
      for (const k of ['20', '21', '22', '23']) if (d[k]) ys.push(Number(d[k][0]))
    }
    return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
  }
  const roads = (abOffshoots) => [
    { side: 'AB', role: 'road', label: 'Road', widthM: 12, ...(abOffshoots ? { offshoots: abOffshoots } : {}) },
    { side: 'BC', role: 'road', label: 'Road', widthM: 31.49 },
  ]

  test('the road carried on past the corner keeps its colour past it', async () => {
    const met = extent(await dxfOf(sheet(roads())))
    const carried = extent(await dxfOf(sheet(roads('to'))))
    // The 8,4 mm offshoot is far longer than the 1,3 mm band, so the coloured area grows along AB's line.
    expect(Math.max(carried.w - met.w, carried.h - met.h)).toBeGreaterThan(5)
  })

  test('each road keeps its own name', async () => {
    const dxf = await dxfOf(sheet(roads('to')))
    const names = texts(dxf, 'DIAGRAM_ROAD')
    expect(names).toContain('Road 12,00m')
    expect(names).toContain('Road 31,49m')
  })
})

describe('onRoadSide', () => {
  const vertices = [{ letter: 'A', y: 0, x: 0 }, { letter: 'B', y: 0, x: 60 }, { letter: 'C', y: 80, x: 60 }, { letter: 'D', y: 80, x: 0 }]
  const ann = [{ side: 'AB', role: 'road', label: 'Road' }, { side: 'CD', role: 'contiguous', label: '12' }]
  test('a point on a road side', () => expect(onRoadSide([0.03, 30], vertices, ann)).toBe(true))
  test('a point on a side that is not a road', () => expect(onRoadSide([80, 30], vertices, ann)).toBe(false))
  test('a point off the side', () => expect(onRoadSide([-1, 30], vertices, ann)).toBe(false))
})
