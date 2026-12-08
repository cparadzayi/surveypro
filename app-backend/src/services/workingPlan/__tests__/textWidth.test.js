import { describe, test, expect } from '@jest/globals'
import PDFDocument from 'pdfkit'
import { textWidthInHeights } from '../textWidth.js'

// The placer's widths are what the PDF prints: Helvetica at height / 0.718 (working-plan-pdf.js).
describe('textWidthInHeights', () => {
  const pdf = new PDFDocument({ autoFirstPage: false })
  const printed = (str, font) => pdf.font(font).fontSize(1 / 0.718).widthOfString(str)

  // pdfkit kerns pairs such as "Ro", so a printed string can be a little narrower than its advance widths:
  // the placer's figure is never short of it, and within 2%.
  test('matches pdfkit\'s own measurement, plain and bold, never short of it', () => {
    for (const s of ['REMA', '1344', 'Klein Road 25.19 m', 'X = +2176500', 'SHEET 1 STANDS 1294 - 1421']) {
      for (const [font, bold] of [['Helvetica', false], ['Helvetica-Bold', true]]) {
        const w = textWidthInHeights(s, { bold }), p = printed(s, font)
        expect(w).toBeGreaterThanOrEqual(p - 1e-9)
        expect(w / p).toBeLessThan(1.02)
      }
    }
  })

  test('is wider than the 0.63 a character the placer used to allow', () => {
    expect(textWidthInHeights('REMA') / 4).toBeGreaterThan(0.63 * 1.15)
    expect(textWidthInHeights('1344')).toBeCloseTo((4 * 556) / 1000 / 0.718, 9)
  })

  test('a character outside ASCII is taken at a digit\'s width', () => {
    expect(textWidthInHeights('m²')).toBeCloseTo((833 + 556) / 1000 / 0.718, 9)
  })
})
