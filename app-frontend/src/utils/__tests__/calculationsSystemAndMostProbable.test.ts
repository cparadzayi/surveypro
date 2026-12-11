/**
 * The Calculations state the system on every page, and print the most probable position of each beacon the
 * Beacon Comparison set aside (Hertfordshire 525: NN-4, the same beacon as RB1).
 */
import { describe, it, expect } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { PDFDocument } from 'pdf-lib'
import { CalculationsPart1Generator } from '../calculations-part1'
import { mostProbablePositions } from '../../../../app-shared/coordinateComparison67'

const info = { name: 'x', licenseNumber: '1', firm: '', address: '', surveyDate: '2026-01-01', projectTitle: 't' }
const point = { pointId: 'SD1', y: -85765.137, x: 2144017.161, status: 'P', description: '', surveyDate: '2026-01-01' }
const H525 = [
  ['FS2-3', -86750.06, 2141404.05, -86750.76, 2141404.39],
  ['40-3', -85263.75, 2140365.48, -85265.32, 2140366.32],
  ['RBNF', -83030.69, 2145132.01, -83030.07, 2145133.34],
  ['NN-4', -82445.11, 2143157.65, -82440.62, 2143158.13],
].map(([name, yH, xH, yS, xS]) => ({ name: name as string, yH: +yH, xH: +xH, yS: +yS, xS: +xS }))

const raw = async (blob: Blob) => Buffer.from(new Uint8Array(await blob.arrayBuffer())).toString('latin1')
const run = async (extras: any) => {
  setActivePinia(createPinia())
  return (await new CalculationsPart1Generator().generateCalculationsPart1PDF(
    [point], info, 116, false, [], {}, undefined, [], [], extras)) as any
}

describe('the Calculations state the system', () => {
  it('on every page', async () => {
    const r = await run({ loZone: 29, mostProbable: mostProbablePositions(H525, ['NN-4']) })
    const text = await raw(r.pdf)
    const pages = (await PDFDocument.load(await r.pdf.arrayBuffer())).getPageCount()
    expect(pages).toBeGreaterThanOrEqual(2)
    expect(text.split('System Lo 29').length - 1).toBe(pages)
    // In metres, on every page (Dec 2026): "System Lo 29° (Metres)".
    expect(text.split('(Metres\\)) Tj').length - 1).toBe(pages)
  })

  it('not when the zone is unknown', async () => {
    expect(await raw((await run({})).pdf)).not.toContain('System Lo')
  })
})

describe('the most probable position of a beacon set aside', () => {
  it('is a page of its own, with the figures to 2 dp', async () => {
    const none = await run({})
    const r = await run({ mostProbable: mostProbablePositions(H525, ['NN-4']) })
    expect(r.pageCount).toBe(none.pageCount + 1)
    const text = await raw(r.pdf)
    expect(text).toContain('Most probable position of beacons set aside')
    expect(text).toContain('-82445.50')
    expect(text).toContain('+2143158.02')
    expect(text).toContain('Distance 4.88 m')
  })
})

describe('the Area & Consistency pages state the system in metres too', () => {
  it('stampSystem prints "System Lo 29° (Metres)" on every page by default', async () => {
    const { jsPDF } = await import('jspdf')
    const doc = new jsPDF({ unit: 'mm', format: 'a4' })
    doc.addPage()
    CalculationsPart1Generator.stampSystem(doc, 29)
    const text = Buffer.from(doc.output('arraybuffer')).toString('latin1')
    expect(text.split('(Metres\\)) Tj').length - 1).toBe(2)
  })
})
