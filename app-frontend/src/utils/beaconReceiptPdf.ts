import jsPDF from 'jspdf'
import type { BeaconReceipt } from './beaconReceipt'
import { CoverPageGenerator, type LetterheadFields } from './cover-page'

const M = { left: 20, right: 20, top: 22, bottom: 18 }
/** Past this many stands the beacons are listed together, not stand by stand. */
const MAX_STAND_ROWS = 12
const LEAD = 5.4

/** The beacon receipt as an A4 letter on the surveyor's letterhead, for both parties to sign by hand. */
export function generateBeaconReceiptPDF(receipt: BeaconReceipt, letterhead: LetterheadFields = {}): { blob: Blob; pageCount: number } {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const width = pageW - M.left - M.right
  let y = new CoverPageGenerator().drawLetterhead(doc, letterhead)
  const room = (h: number) => { if (y + h > pageH - M.bottom) { doc.addPage(); y = M.top } }
  const font = (style: 'normal' | 'bold' | 'italic', size = 12) => { doc.setFont('times', style).setFontSize(size); doc.setTextColor(0, 0, 0) }
  const linesOf = (text: string) => doc.splitTextToSize(text, width) as string[]
  /** A justified paragraph; `lead` is the line spacing. */
  const para = (text: string, lead = LEAD) => {
    font('normal')
    const n = linesOf(text).length
    room(n * lead)
    doc.text(text, M.left, y, { maxWidth: width, align: 'justify', lineHeightFactor: lead / (12 * 25.4 / 72) })
    y += n * lead
  }

  font('normal')
  doc.text(`Date: ${receipt.date}`, M.left, y)
  if (receipt.srNumber) { font('bold'); doc.text(`S.R. No: ${receipt.srNumber}`, pageW - M.right, y, { align: 'right' }) }
  y += 10
  receipt.addressee.forEach((line, i) => {
    font(i === 0 ? 'bold' : 'normal')
    for (const l of linesOf(line)) { doc.text(l, M.left, y); y += LEAD }
  })
  y += 4
  font('normal')
  doc.text('Dear Sir/Madam,', M.left, y)
  y += 9

  font('bold')
  doc.setDrawColor(0, 0, 0).setLineWidth(0.4)
  for (const l of linesOf(receipt.heading)) {
    room(LEAD)
    doc.text(l, M.left, y)
    doc.line(M.left, y + 0.9, M.left + doc.getTextWidth(l), y + 0.9)
    y += LEAD
  }
  y += 4
  for (const p of receipt.declaration) { para(p); y += 3 }

  const together = receipt.rows.length > MAX_STAND_ROWS || receipt.rows.length === 1
  const rows = together ? [{ label: 'Beacons:', beacons: receipt.beacons }] : receipt.rows
  font('normal', 11)
  const labelW = Math.min(60, Math.max(...rows.map((r) => doc.getTextWidth(r.label))) + 5)
  for (const r of rows) {
    (doc.splitTextToSize(r.beacons.join(', '), width - labelW) as string[]).forEach((line, i) => {
      room(5)
      font('normal', 11)
      if (i === 0) doc.text(r.label, M.left, y)
      doc.text(line, M.left + labelW, y)
      y += 5
    })
  }

  // The surveyor signs by hand on the line; no signature image is ever placed here.
  room(38)
  y += 5
  font('normal')
  doc.text('Yours faithfully,', M.left, y)
  y += 17
  doc.setLineWidth(0.3)
  doc.line(M.left, y, M.left + 65, y)
  y += 5
  font('italic')
  doc.text(receipt.surveyorName, M.left, y)
  y += 5.5
  font('bold')
  doc.text('LAND SURVEYOR', M.left, y)
  y += 14

  // The acknowledgement and its signature stay on one page.
  const ackLead = 7
  font('normal')
  room(linesOf(receipt.acknowledgement).length * ackLead + 24)
  para(receipt.acknowledgement, ackLead)
  y += 14
  doc.setLineWidth(0.3)
  doc.line(M.left, y, M.left + 75, y)
  doc.line(pageW - M.right - 65, y, pageW - M.right, y)
  doc.text('Signature', M.left + 37.5, y + 5, { align: 'center' })
  doc.text('Date', pageW - M.right - 32.5, y + 5, { align: 'center' })

  const pageCount = doc.getNumberOfPages()
  if (pageCount > 1) {
    for (let p = 1; p <= pageCount; p++) {
      doc.setPage(p)
      font('normal', 9)
      doc.text(`Beacon receipt, page ${p} of ${pageCount}`, pageW / 2, pageH - 10, { align: 'center' })
    }
  }
  return { blob: doc.output('blob'), pageCount }
}
