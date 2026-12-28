import jsPDF from 'jspdf'
import type { BeaconReceipt } from './beaconReceipt'

const M = { left: 25, right: 25, top: 28, bottom: 22 }
/** Past this many stands the beacons are listed together, not stand by stand. */
const MAX_STAND_ROWS = 25
/** Room the two signatures and the date take; they are never split over two pages. */
const SIGN_BLOCK_MM = 62

/** The Receipt for Beacons as an A4 PDF, for the client and the surveyor to sign by hand. */
export function generateBeaconReceiptPDF(receipt: BeaconReceipt): { blob: Blob; pageCount: number } {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const width = pageW - M.left - M.right
  let y = M.top
  const room = (h: number) => { if (y + h > pageH - M.bottom) { doc.addPage(); y = M.top } }

  if (receipt.srNumber) {
    doc.setFont('helvetica', 'bold').setFontSize(11)
    doc.text(`S.R. No: ${receipt.srNumber}`, pageW - M.right, y, { align: 'right' })
    y += 14
  }
  doc.setFont('helvetica', 'bold').setFontSize(15)
  doc.text('RECEIPT FOR BEACONS', pageW / 2, y, { align: 'center' })
  y += 16

  doc.setFont('helvetica', 'normal').setFontSize(12)
  const lead = 7.5
  for (const line of doc.splitTextToSize(receipt.statement, width) as string[]) {
    room(lead)
    doc.text(line, M.left, y)
    y += lead
  }
  y += 5

  room(14)
  doc.setFont('helvetica', 'bold').setFontSize(10)
  doc.text('Beacons pointed out', M.left, y)
  y += 6
  const together = receipt.rows.length > MAX_STAND_ROWS
  const rows = together || receipt.rows.length === 1 ? [{ label: '', beacons: receipt.beacons }] : receipt.rows
  doc.setFontSize(10)
  const labelW = Math.min(60, Math.max(0, ...rows.map((r) => (r.label ? doc.getTextWidth(r.label) + 6 : 0))))
  for (const r of rows) {
    doc.setFont('helvetica', 'normal')
    const lines = doc.splitTextToSize(r.beacons.join(', '), width - labelW) as string[]
    lines.forEach((line, i) => {
      room(5.5)
      if (i === 0 && r.label) doc.text(r.label, M.left, y)
      doc.text(line, M.left + labelW, y)
      y += 5.5
    })
  }

  room(SIGN_BLOCK_MM)
  y += 20
  const lineW = 70
  const signature = (caption: string, name: string) => {
    doc.setLineWidth(0.3)
    doc.line(M.left, y, M.left + lineW, y)
    doc.line(pageW - M.right - 50, y, pageW - M.right, y)
    doc.setFont('helvetica', 'normal').setFontSize(10)
    doc.text(caption, M.left, y + 5)
    doc.text('Date', pageW - M.right - 50, y + 5)
    const names = doc.splitTextToSize(name, lineW + 25) as string[]
    doc.text(names, M.left, y + 10)
  }
  signature('Signature of client', receipt.clientName)
  y += 30
  signature('Land Surveyor', receipt.surveyorName)

  const pageCount = doc.getNumberOfPages()
  if (pageCount > 1) {
    doc.setFont('helvetica', 'normal').setFontSize(9)
    for (let p = 1; p <= pageCount; p++) {
      doc.setPage(p)
      doc.text(`Receipt for Beacons, page ${p} of ${pageCount}`, pageW / 2, pageH - 12, { align: 'center' })
    }
  }
  return { blob: doc.output('blob'), pageCount }
}
