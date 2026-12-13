import { describe, test, expect } from '@jest/globals'
import { generateDiagramDXFr12 as generateDiagramDXF } from './dxfTestHelpers.js'

/**
 * A road along several consecutive sides of a figure is one road, named once with its lettering following the
 * bends. Named side by side, a road of short sides stacked its copies over each other (Hertfordshire 525 Lot B,
 * "Road 31,49m" four times between B and E).
 */
const subject = {
  type: 'Feature',
  properties: { id: 'S', stand: '1', designation: 'STAND 1 TESTVILLE', area_m2: 0 },
  geometry: { type: 'Polygon', coordinates: [[[0, 0], [0, 100], [60, 130], [120, 130], [120, 0], [0, 0]]] },
}
const bcn = (name, y, x) => ({ type: 'Feature', properties: { name }, geometry: { type: 'Point', coordinates: [y, x] } })
const beacons = { type: 'FeatureCollection', features: [bcn('P1', 0, 0), bcn('P2', 0, 100), bcn('P3', 60, 130), bcn('P4', 120, 130), bcn('P5', 120, 0)] }
const road = (side) => ({ side, role: 'road', label: 'Road', widthM: 31.49 })
const request = (sideAnnotations) => ({
  parcels: { type: 'FeatureCollection', features: [subject] },
  beacons,
  metadata: { subjectParcelId: 'S', designation: 'STAND 1 TESTVILLE', centralMeridian: 29, sideAnnotations },
  projection: 'EPSG:22289', scale: 'auto', sheetSize: 'A4', orientation: 'portrait',
})
const logger = { info() {}, warn() {}, error() {} }

/** Every TEXT entity's string in the DXF. */
function texts(dxf) {
  const lines = dxf.split('\n').map((l) => l.trim())
  const out = []
  for (let i = 0; i < lines.length - 1; i++) {
    if (lines[i] !== '0' || lines[i + 1] !== 'TEXT') continue
    let j = i + 2
    while (j < lines.length - 1 && lines[j] !== '0') { if (lines[j] === '1') out.push(lines[j + 1]); j += 2 }
  }
  return out
}

describe('a road along consecutive sides', () => {
  test('is named once, a glyph at a time, instead of once per side', async () => {
    const dxf = (await generateDiagramDXF(request([road('AB'), road('BC'), road('CD')]), logger)).dxfBuffer.toString('utf8')
    const all = texts(dxf)
    expect(all.filter((t) => t.includes('Road'))).toHaveLength(0) // no whole copy of the name
    // the name's letters once each: R, o, a, d once; "31,49m" once
    expect(all.filter((t) => t === 'R')).toHaveLength(1)
    expect(all.filter((t) => t === 'm')).toHaveLength(1)
  })
  test('a road on one side keeps its single straight name', async () => {
    const dxf = (await generateDiagramDXF(request([road('AB')]), logger)).dxfBuffer.toString('utf8')
    expect(texts(dxf).filter((t) => t === 'Road 31,49m')).toHaveLength(1)
  })
  test('two roads of different names are named apart', async () => {
    const dxf = (await generateDiagramDXF(request([road('AB'), { ...road('BC'), label: 'Harare Road' }]), logger)).dxfBuffer.toString('utf8')
    const all = texts(dxf)
    expect(all.filter((t) => t === 'Road 31,49m')).toHaveLength(1)
    expect(all.filter((t) => t === 'Harare Road 31,49m')).toHaveLength(1)
  })
})

describe('a neighbour name longer than its side', () => {
  test('is set on two lines, the longer line as short as it can be', async () => {
    const { wrapToSide } = await import('../diagramPdf.js')
    const widthOf = (t) => t.length * 5
    expect(wrapToSide('Railway Strip of Hertfordshire', 200, widthOf)).toEqual(['Railway Strip of Hertfordshire'])
    expect(wrapToSide('Railway Strip of Hertfordshire', 100, widthOf)).toEqual(['Railway Strip', 'of Hertfordshire'])
    expect(wrapToSide('Hertfordshire', 10, widthOf)).toEqual(['Hertfordshire'])
  })
})
