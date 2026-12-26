import PDFDocument from 'pdfkit'
import { amountInWords, formatMoney, rateText, parseRateBp } from '../utils/receipts.js'

/**
 * A payment receipt and a job's statement of account, on the surveyor's own letterhead.
 *
 * letterhead: { firm, subtitle, address, phone, email, website, logo: Buffer|null, surveyorName, registration }
 * job:        { name, srNo, designation, clientName }
 *
 * Nothing here is a default for any firm: a letterhead field left blank is simply not printed.
 */

const MM = 72 / 25.4
const MARGIN = 18 * MM
const INK = '#000000'
const MUTED = '#444444'
const VOID_RED = '#c00000'

function toBuffer(doc) {
  return new Promise((resolve, reject) => {
    const chunks = []
    doc.on('data', (c) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
    doc.end()
  })
}

const clean = (s) => (s == null ? '' : String(s).trim())

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/** "26 December 2026" (the UTC date). */
const longDate = (d) => { const t = new Date(d); return `${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]} ${t.getUTCFullYear()}` }

/** The letterhead across the top; returns the y below it. */
function drawLetterhead(doc, lh) {
  const top = MARGIN
  const width = doc.page.width - 2 * MARGIN
  let textX = MARGIN
  let logoBottom = top
  if (lh.logo) {
    try {
      const maxW = 40 * MM
      const maxH = 22 * MM
      doc.image(lh.logo, MARGIN, top, { fit: [maxW, maxH] })
      textX = MARGIN + maxW + 6 * MM
      logoBottom = top + maxH
    } catch {
      // An unreadable logo leaves the letterhead as text; the receipt still prints.
    }
  }
  const textW = MARGIN + width - textX
  let y = top
  const firm = clean(lh.firm).toUpperCase()
  if (firm) {
    doc.font('Helvetica-Bold').fontSize(15).fillColor(INK).text(firm, textX, y, { width: textW })
    y = doc.y + 1
  }
  if (clean(lh.subtitle)) {
    doc.font('Helvetica-Oblique').fontSize(9).fillColor(MUTED).text(clean(lh.subtitle), textX, y, { width: textW })
    y = doc.y + 2
  }
  doc.font('Helvetica').fontSize(8.5).fillColor(MUTED)
  for (const line of [clean(lh.address), [clean(lh.phone) && `Tel: ${clean(lh.phone)}`, clean(lh.email), clean(lh.website)].filter(Boolean).join('   ')]) {
    if (line) { doc.text(line, textX, y, { width: textW }); y = doc.y + 1 }
  }
  y = Math.max(y, logoBottom) + 4 * MM
  doc.moveTo(MARGIN, y).lineTo(MARGIN + width, y).lineWidth(1).strokeColor(INK).stroke()
  return y + 5 * MM
}

function drawVoidMark(doc, receipt) {
  doc.save()
  const cx = doc.page.width / 2
  const cy = doc.page.height / 2.4
  doc.rotate(-30, { origin: [cx, cy] })
  doc.font('Helvetica-Bold').fontSize(120).fillColor(VOID_RED).opacity(0.18)
  doc.text('VOID', cx - 170, cy - 60, { width: 340, align: 'center', lineBreak: false })
  doc.restore()
  doc.opacity(1)
}

function labelValue(doc, label, value, x, y, { labelW = 42 * MM, width, bold = false, size = 10 } = {}) {
  doc.font('Helvetica-Bold').fontSize(size).fillColor(INK).text(label, x, y, { width: labelW })
  doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).text(value || '-', x + labelW, y, { width: width - labelW })
  return Math.max(doc.y, y + size * 1.2) + 2.5 * MM
}

function jobLine(job) {
  const parts = [clean(job.name)]
  if (clean(job.designation) && clean(job.designation) !== clean(job.name)) parts.push(clean(job.designation))
  return parts.filter(Boolean).join(' - ')
}

const vatLabel = (rate) => {
  const bp = parseRateBp(rate)
  return bp ? `VAT ${rateText(bp).replace(/\.00$/, '')}%` : null
}

/** One receipt as a PDF Buffer. */
/**
 * signature: the issuer's signature image (PNG Buffer) or null. It is drawn on payment receipts only; the
 * caller decides whether a receipt is signed (utils/signature.js receiptSigning). signedLaterAt: when an
 * earlier receipt was signed after issue; the receipt then says so under the signature line.
 */
export async function generateReceiptPDF({ receipt, fee, job, letterhead, signature = null, signedLaterAt = null, issuedAt = new Date() }) {
  const doc = new PDFDocument({ size: 'A4', margin: MARGIN, info: { Title: `Receipt ${receipt.number}`, Author: clean(letterhead.firm) || 'SurveyPro' } })
  const width = doc.page.width - 2 * MARGIN
  const cur = receipt.currency
  if (receipt.voided) drawVoidMark(doc, receipt)

  let y = drawLetterhead(doc, letterhead)

  doc.font('Helvetica-Bold').fontSize(20).fillColor(INK).text(receipt.voided ? 'RECEIPT (VOID)' : 'RECEIPT', MARGIN, y)
  doc.font('Helvetica-Bold').fontSize(12).text(`No. ${receipt.number}`, MARGIN, y + 2, { width, align: 'right' })
  doc.font('Helvetica').fontSize(10).text(`Date: ${receipt.receivedOn}`, MARGIN, y + 18, { width, align: 'right' })
  y += 34 * MM / 2.5

  if (receipt.voided) {
    doc.rect(MARGIN, y, width, 13 * MM).lineWidth(1.2).strokeColor(VOID_RED).stroke()
    doc.font('Helvetica-Bold').fontSize(10).fillColor(VOID_RED)
      .text(`VOID - this receipt is cancelled and does not count towards the account.`, MARGIN + 3 * MM, y + 2.5 * MM, { width: width - 6 * MM })
    doc.font('Helvetica').fontSize(9)
      .text(`Reason: ${clean(receipt.voidReason)}${receipt.voidedAt ? `   (voided ${new Date(receipt.voidedAt).toISOString().slice(0, 10)}${receipt.voidedByName ? ` by ${receipt.voidedByName}` : ''})` : ''}`,
        MARGIN + 3 * MM, doc.y + 1, { width: width - 6 * MM })
    doc.fillColor(INK)
    y += 17 * MM
  }

  y = labelValue(doc, 'Received from:', receipt.payerName, MARGIN, y, { width, bold: true })
  y = labelValue(doc, 'The sum of:', amountInWords(receipt.amountCents, cur), MARGIN, y, { width })

  // Amount in figures, boxed.
  const boxW = 70 * MM
  doc.rect(MARGIN + width - boxW, y, boxW, 12 * MM).lineWidth(1.5).strokeColor(INK).stroke()
  doc.font('Helvetica-Bold').fontSize(15).fillColor(INK)
    .text(formatMoney(receipt.amountCents, cur), MARGIN + width - boxW, y + 3.2 * MM, { width: boxW, align: 'center' })
  doc.font('Helvetica-Bold').fontSize(10).text('Amount:', MARGIN, y + 4 * MM)
  y += 17 * MM

  const being = `${receipt.kindLabel}${receipt.isOverpayment ? ' (includes an overpayment held as a credit)' : ''} for survey: ${jobLine(job)}`
  y = labelValue(doc, 'Being:', being, MARGIN, y, { width })
  if (clean(job.srNo)) y = labelValue(doc, 'S.R. No.:', clean(job.srNo), MARGIN, y, { width })
  y = labelValue(doc, 'Payment method:', receipt.methodLabel, MARGIN, y, { width })
  if (clean(receipt.reference)) y = labelValue(doc, 'Reference:', clean(receipt.reference), MARGIN, y, { width })
  if (clean(receipt.notes)) y = labelValue(doc, 'Notes:', clean(receipt.notes), MARGIN, y, { width })

  // The account as at this receipt.
  y += 2 * MM
  const tW = 100 * MM
  const tX = MARGIN + width - tW
  const rowH = 7 * MM
  const vat = fee && Number(fee.vat_cents) > 0 ? vatLabel(fee.vat_rate) : null
  const balance = receipt.balanceCents
  const rows = [
    [`Total fee${vat ? ` (incl. ${vat})` : ''}`, formatMoney(receipt.feeTotalCents, cur)],
    ['Paid to date (incl. this receipt)', formatMoney(receipt.paidToDateCents, cur)],
    [balance < 0 ? 'Credit held' : 'Balance outstanding', formatMoney(Math.abs(balance), cur)],
  ]
  doc.font('Helvetica-Bold').fontSize(9).text('ACCOUNT AS AT THIS RECEIPT', tX, y)
  y += 5 * MM
  rows.forEach(([k, v], i) => {
    doc.rect(tX, y, tW, rowH).lineWidth(0.6).strokeColor(INK).stroke()
    doc.font(i === 2 ? 'Helvetica-Bold' : 'Helvetica').fontSize(10).fillColor(INK)
      .text(k, tX + 2.5 * MM, y + 2 * MM, { width: tW * 0.6 })
      .text(v, tX + tW * 0.55, y + 2 * MM, { width: tW * 0.45 - 2.5 * MM, align: 'right' })
    y += rowH
  })
  if (fee?.vat_number && vat) {
    doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(`VAT registration no.: ${fee.vat_number}`, tX, y + 1.5 * MM, { width: tW })
    doc.fillColor(INK)
  }

  // Signature.
  y = Math.max(y + 22 * MM, doc.y + 18 * MM)
  if (signature && !receipt.voided) {
    try {
      // Sits on the line, as a hand signature would: fitted in 60 x 18 mm, its foot just above the line.
      doc.image(signature, MARGIN + 2 * MM, y - 19 * MM, { fit: [60 * MM, 18 * MM], valign: 'bottom' })
    } catch {
      // An unreadable image leaves the line blank to be signed by hand; the receipt still prints.
    }
  }
  doc.moveTo(MARGIN, y).lineTo(MARGIN + 75 * MM, y).lineWidth(0.6).strokeColor(INK).stroke()
  doc.font('Helvetica').fontSize(9).fillColor(INK)
    .text(`Received by: ${clean(receipt.issuedByName) || clean(letterhead.surveyorName)}`, MARGIN, y + 2 * MM, { width: 90 * MM })
  if (clean(letterhead.registration)) doc.text(clean(letterhead.registration), MARGIN, doc.y + 1, { width: 90 * MM })
  doc.text('Signature', MARGIN, doc.y + 1)
  if (signature && !receipt.voided && signedLaterAt) {
    doc.font('Helvetica-Oblique').fontSize(8).fillColor(MUTED)
      .text(`Signed electronically on ${longDate(signedLaterAt)}`, MARGIN, doc.y + 1.5 * MM, { width: 90 * MM })
    doc.fillColor(INK)
  }

  doc.font('Helvetica').fontSize(7.5).fillColor(MUTED)
    .text(`Receipt ${receipt.number} issued ${new Date(receipt.createdAt ?? issuedAt).toISOString().replace('T', ' ').slice(0, 16)} UTC. Printed ${issuedAt.toISOString().slice(0, 10)}.`,
      MARGIN, doc.page.height - MARGIN - 10, { width, align: 'center', lineBreak: false })

  return toBuffer(doc)
}

/** A job's statement of account (statementOf in utils/receipts.js) as a PDF Buffer. */
export async function generateStatementPDF({ statement, job, letterhead, asAt = new Date() }) {
  const doc = new PDFDocument({ size: 'A4', margin: MARGIN, info: { Title: `Statement of account - ${clean(job.name)}`, Author: clean(letterhead.firm) || 'SurveyPro' } })
  const width = doc.page.width - 2 * MARGIN
  const cur = statement.currency ?? ''
  let y = drawLetterhead(doc, letterhead)

  doc.font('Helvetica-Bold').fontSize(18).fillColor(INK).text('STATEMENT OF ACCOUNT', MARGIN, y)
  doc.font('Helvetica').fontSize(10).text(`As at ${asAt.toISOString().slice(0, 10)}`, MARGIN, y + 3, { width, align: 'right' })
  y = doc.y + 6 * MM
  if (clean(job.clientName)) y = labelValue(doc, 'Client:', clean(job.clientName), MARGIN, y, { width, bold: true })
  y = labelValue(doc, 'Survey:', jobLine(job), MARGIN, y, { width })
  if (clean(job.srNo)) y = labelValue(doc, 'S.R. No.:', clean(job.srNo), MARGIN, y, { width })

  const vat = statement.vatCents > 0 ? vatLabel(statement.vatRate) : null
  y += 2 * MM
  y = labelValue(doc, 'Agreed fee:', statement.hasFee ? formatMoney(statement.feeCents, cur) : 'not set', MARGIN, y, { width })
  if (vat) y = labelValue(doc, `${vat}:`, formatMoney(statement.vatCents, cur), MARGIN, y, { width })
  if (vat) y = labelValue(doc, 'Total fee:', formatMoney(statement.totalCents, cur), MARGIN, y, { width, bold: true })

  // Receipts.
  y += 3 * MM
  const cols = [
    ['Receipt', 18], ['Date', 20], ['Kind', 30], ['Method', 34], ['Reference', 34], ['Amount', 19], ['Balance', 19],
  ].map(([t, w]) => [t, w * MM * (width / (174 * MM))])
  const drawRow = (cells, yy, { bold = false, strike = false } = {}) => {
    let x = MARGIN
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5).fillColor(strike ? MUTED : INK)
    cells.forEach((c, i) => {
      const right = i >= 5
      const w = cols[i][1] - 2.4 * MM
      // One line per cell: a value too wide is shortened with an ellipsis (pdfkit would wrap it into the next row).
      let s = String(c ?? '')
      if (doc.widthOfString(s) > w) {
        while (s.length > 1 && doc.widthOfString(`${s}...`) > w) s = s.slice(0, -1)
        s = `${s.trimEnd()}...`
      }
      doc.text(s, x + 1.2 * MM, yy + 1.6 * MM, { width: w + 1, align: right ? 'right' : 'left', lineBreak: false })
      x += cols[i][1]
    })
    if (strike) {
      doc.moveTo(MARGIN, yy + 3.4 * MM).lineTo(MARGIN + width, yy + 3.4 * MM).lineWidth(0.4).strokeColor(MUTED).stroke()
    }
    doc.fillColor(INK)
  }
  const rowH = 6.5 * MM
  doc.rect(MARGIN, y, width, rowH).lineWidth(0.6).strokeColor(INK).stroke()
  drawRow(cols.map((c) => c[0]), y, { bold: true })
  y += rowH
  if (!statement.lines.length) {
    doc.font('Helvetica-Oblique').fontSize(9).text('No payments received.', MARGIN + 1.2 * MM, y + 2 * MM)
    y += rowH
  }
  for (const l of statement.lines) {
    if (y > doc.page.height - MARGIN - 40 * MM) { doc.addPage(); y = MARGIN }
    drawRow([
      l.number, l.receivedOn, `${l.kindLabel.replace(' (balance)', '')}${l.voided ? ' (VOID)' : ''}`, l.methodLabel, l.reference ?? '',
      formatMoney(l.amountCents), formatMoney(l.runningBalanceCents),
    ], y, { strike: l.voided })
    y += rowH
    doc.moveTo(MARGIN, y).lineTo(MARGIN + width, y).lineWidth(0.3).strokeColor('#999999').stroke()
  }
  const voids = statement.lines.filter((l) => l.voided)
  if (voids.length) {
    y += 2 * MM
    doc.font('Helvetica').fontSize(7.5).fillColor(MUTED)
    for (const v of voids) { doc.text(`${v.number} void: ${clean(v.voidReason)}`, MARGIN, y, { width }); y = doc.y + 0.5 * MM }
    doc.fillColor(INK)
  }

  y += 5 * MM
  const tW = 90 * MM
  const tX = MARGIN + width - tW
  const totals = [
    ['Total fee', formatMoney(statement.totalCents, cur)],
    ['Total received', formatMoney(statement.paidCents, cur)],
    [statement.inCredit ? 'Credit held' : 'Balance outstanding', formatMoney(Math.abs(statement.balanceCents), cur)],
  ]
  totals.forEach(([k, v], i) => {
    doc.rect(tX, y, tW, 7 * MM).lineWidth(0.6).strokeColor(INK).stroke()
    doc.font(i === 2 ? 'Helvetica-Bold' : 'Helvetica').fontSize(10)
      .text(k, tX + 2.5 * MM, y + 2 * MM, { width: tW * 0.55 })
      .text(v, tX + tW * 0.5, y + 2 * MM, { width: tW * 0.5 - 2.5 * MM, align: 'right' })
    y += 7 * MM
  })
  if (cur) {
    doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(`All amounts in ${cur}. Void receipts are listed and count nothing.`, MARGIN, y + 3 * MM, { width })
  }
  return toBuffer(doc)
}
