/**
 * Every label and line on a diagram or General Plan is black; filled areas keep their colours, white
 * (mask) text stays white, and the DXF -- written from the recorded ops -- is black too.
 * Run: cd app-backend && node --experimental-vm-modules node_modules/jest/bin/jest.js blackInk
 */
import { describe, test, expect } from '@jest/globals'
import PDFDocument from 'pdfkit'
import { recordPdfOps } from '../diagram/pdfOps.js'
import { blackInk } from '../diagram/blackInk.js'

const setup = () => {
  const pdf = new PDFDocument({ size: [400, 400], margin: 0 })
  const rec = recordPdfOps(pdf)
  return { pdf, rec, doc: blackInk(rec.doc) }
}
const texts = (ops) => ops.filter((o) => o.type === 'text')

describe('blackInk', () => {
  test('every line is black, however its colour is given; white (mask) lines stay white', () => {
    const { pdf, rec, doc } = setup()
    doc.strokeColor('#FF0000').moveTo(0, 0).lineTo(10, 10).stroke()
    doc.moveTo(0, 0).lineTo(20, 20).stroke('#00ff00')
    doc.rect(5, 5, 10, 10).fillAndStroke('#FFAD5C', '#1a3a5c')
    doc.strokeColor('#FFFFFF').moveTo(0, 0).lineTo(30, 30).stroke()
    const strokes = rec.ops.filter((o) => o.type === 'stroke').map((o) => o.color.toLowerCase())
    expect(strokes).toEqual(['#000000', '#000000', '#000000', '#ffffff'])
    // A filled area keeps its colour.
    expect(rec.ops.find((o) => o.type === 'fill').color.toLowerCase()).toBe('#ffad5c')
    pdf.end()
  })


  test('coloured lettering is recorded (and drawn) black, in a chain or not', () => {
    const { pdf, rec, doc } = setup()
    doc.fillColor('#0000FF').fontSize(8).text('A', 10, 10)
    doc.fillColor('#555555')
    doc.text('404', 50, 50)
    doc.fillColor('#1a3a5c').text('TITLE', 100, 100, { width: 80 })
    expect(texts(rec.ops).map((o) => [o.text, o.color])).toEqual([['A', '#000000'], ['404', '#000000'], ['TITLE', '#000000']])
    expect(pdf._fillColor[0]).toBe('#1a3a5c') // restored after the text
    pdf.end()
  })

  test('shapes keep their colour, including after a label', () => {
    const { pdf, rec, doc } = setup()
    doc.fillColor('#FF0000').text('X', 5, 5)
    doc.rect(10, 10, 20, 20).fill()
    const fill = rec.ops.find((o) => o.type === 'fill')
    expect(fill.color.toLowerCase()).toBe('#ff0000')
    pdf.end()
  })

  test('white text is a mask and stays white', () => {
    const { pdf, rec, doc } = setup()
    doc.fillColor('#FFFFFF').text('mask', 5, 5)
    expect(texts(rec.ops)[0].color.toLowerCase()).toBe('#ffffff')
    pdf.end()
  })

  test('works on a bare PDFKit document too', () => {
    const pdf = new PDFDocument({ size: [200, 200], margin: 0 })
    const doc = blackInk(pdf)
    expect(doc.fillColor('#00f')).toBe(doc) // the chain stays wrapped
    doc.text('B', 5, 5)
    expect(pdf._fillColor[0]).toBe('#00f')
    pdf.end()
  })
})
