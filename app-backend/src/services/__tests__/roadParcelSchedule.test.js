import { describe, test, expect } from '@jest/globals'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { generateDXF } from '../dxfGenerator.js'
import { generateGeoPDF } from '../pdfkitGeoPDF.js'
import { sampleMinimalPlan } from './fixtures/sampleMinimalPlan.js'
import { sampleFixture } from './fixtures/sampleDxfPlan.js'
import { isRoadName, isRoadFeature } from '../../../../app-shared/roadParcel.js'

/**
 * A road the surveyor digitised as a parcel (Masunungure, Subdivision C of Lot 4: "ROAD") is road reserve, not a
 * stand. The General Plan still draws it, but the Schedule of Areas has no row for it and the designation does not
 * name it.
 */
const logger = { info() {}, warn() {}, error() {}, debug() {} }

/** The sample plan with its second stand renamed to a road. */
const withRoad = () => ({
  ...sampleFixture,
  parcels: {
    ...sampleFixture.parcels,
    features: sampleFixture.parcels.features.map((f, i) =>
      (i === 1 ? { ...f, properties: { ...f.properties, stand: 'ROAD', designation: 'ROAD' } } : f)),
  },
})
const texts = (dxf) => {
  const t = dxf.split(/\r?\n/).map((l) => l.trim())
  const out = []
  // Every text value (group code 1).
  for (let i = 0; i < t.length - 1; i += 1) if (t[i] === '1') out.push(t[i + 1])
  return out
}

describe('the road parcel on a General Plan', () => {
  test('has no row in the Schedule of Areas, and the stands keep theirs', () => {
    const plain = generateDXF(sampleFixture, logger).buffer.toString()
    const road = generateDXF(withRoad(), logger).buffer.toString()
    // The schedule's rows: the texts after its last heading (SURVEYOR-GENERAL) up to the next block's heading.
    const rows = (dxf) => {
      const t = texts(dxf), from = t.lastIndexOf('SURVEYOR-GENERAL'), to = t.indexOf('DESCRIPTION OF BEACONS')
      return t.slice(from + 1, to)
    }
    // Control: the second stand has its row when it is a stand.
    expect(rows(plain)).toEqual(expect.arrayContaining(['123', '124']))
    expect(rows(road)).toContain('123')
    expect(rows(road)).not.toContain('ROAD')
    // The designation names the stands only. (The road is still drawn, and lettered ROAD on the figure.)
    const title = (dxf) => texts(dxf).find((x) => /^STANDS? /.test(x)) ?? ''
    expect(title(road)).toMatch(/^STANDS 123 /)
    expect(title(road)).not.toMatch(/ROAD/)
  })
})

describe('the road parcel on the General Plan PDF', () => {
  /** Every text run the PDF draws. */
  const pdfTexts = async (buf) => {
    const pdf = await (await pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: false, verbosity: 0 })).promise
    const out = []
    for (let p = 1; p <= pdf.numPages; p++) {
      for (const it of (await (await pdf.getPage(p)).getTextContent()).items) if (it.str?.trim()) out.push(it.str.trim())
    }
    return out
  }
  test('has no row in the Schedule of Areas, and the stands keep theirs', async () => {
    const plan = {
      ...sampleMinimalPlan,
      parcels: {
        ...sampleMinimalPlan.parcels,
        features: sampleMinimalPlan.parcels.features.map((f) =>
          (f.properties?.stand === '2' ? { ...f, properties: { ...f.properties, stand: 'ROAD', designation: 'ROAD' } } : f)),
      },
    }
    const before = await pdfTexts((await generateGeoPDF(sampleMinimalPlan, logger)).pdfBuffer)
    const after = await pdfTexts((await generateGeoPDF(plan, logger)).pdfBuffer)
    // The schedule's rows: after its last heading (SURVEYOR-GENERAL), up to the next block (OUTSIDE FIGURE DATA).
    const rows = (t) => t.slice(t.lastIndexOf('SURVEYOR-GENERAL') + 1, t.indexOf('OUTSIDE FIGURE DATA'))
    expect(rows(before)).toEqual(['1', '3000', '2', '3000'])
    expect(rows(after)).toEqual(['1', '3000'])
  }, 120000)
})

describe('isRoadName / isRoadFeature', () => {
  test.each(['ROAD', 'Road', 'Road 12 m', ' road reserve'])('%s names a road', (n) => expect(isRoadName(n)).toBe(true))
  test.each(['BROADWAY', 'LOT 1', 'Roadside 4', '12 ROAD', '', null])('%s does not', (n) => expect(isRoadName(n)).toBe(false))
  test('by stand or by designation', () => {
    expect(isRoadFeature({ properties: { stand: '', designation: 'ROAD' } })).toBe(true)
    expect(isRoadFeature({ properties: { stand: 'LOT 2' } })).toBe(false)
  })
})
