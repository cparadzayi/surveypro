import zlib from 'node:zlib'
import { describe, expect, it } from '@jest/globals'
import { parseSignatureDataUrl, signsReceipt, MAX_SIGNATURE_SIDE } from '../signature.js'
import { generateReceiptPDF } from '../../services/receiptPdf.js'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'

async function pdfText(buf) {
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: false, verbosity: 0 }).promise
  const page = await pdf.getPage(1)
  return (await page.getTextContent()).items.map((i) => i.str).join(' ')
}

/** A real RGBA PNG of the given size (a dark stroke on transparent), built by hand. */
export function makePng(width, height) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(body))
    return Buffer.concat([len, body, c])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6
  const rows = []
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 4)
    for (let x = 0; x < width; x++) if (Math.abs(y - height / 2) < 2) row.writeUInt32BE(0x101060ff, 1 + x * 4)
    rows.push(row)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0)),
  ])
}
const dataUrl = (buf) => `data:image/png;base64,${buf.toString('base64')}`

describe('parseSignatureDataUrl', () => {
  it('accepts a PNG and reads its size from the bytes', () => {
    const { signature, error } = parseSignatureDataUrl(dataUrl(makePng(300, 90)))
    expect(error).toBeUndefined()
    expect(signature).toMatchObject({ mime: 'image/png', width: 300, height: 90 })
  })
  it('refuses what is not a PNG, whatever the URL says', () => {
    expect(parseSignatureDataUrl('data:image/png;base64,' + Buffer.from('not a png at all, really').toString('base64')).error).toMatch(/not a valid PNG/)
    expect(parseSignatureDataUrl('data:image/jpeg;base64,AAAA').error).toMatch(/must be a PNG/)
    expect(parseSignatureDataUrl(undefined).error).toMatch(/missing/)
  })
  it('refuses a tiny or a huge image', () => {
    expect(parseSignatureDataUrl(dataUrl(makePng(20, 10))).error).toMatch(/smaller/)
    expect(parseSignatureDataUrl(dataUrl(makePng(MAX_SIGNATURE_SIDE + 1, 50))).error).toMatch(/larger/)
  })
})

describe('signsReceipt', () => {
  const row = { image: Buffer.from('x'), signing_since: '2026-12-26T10:00:00Z' }
  it('signs a live receipt issued after the signature was on file', () => {
    expect(signsReceipt(row, { createdAt: '2026-12-26T10:00:01Z', voided: false })).toBe(true)
  })
  it('never adds a signature to a receipt issued before it, nor signs a void receipt', () => {
    expect(signsReceipt(row, { createdAt: '2026-12-25T09:00:00Z', voided: false })).toBe(false)
    expect(signsReceipt(row, { createdAt: '2026-12-27T09:00:00Z', voided: true })).toBe(false)
    expect(signsReceipt(null, { createdAt: '2026-12-27T09:00:00Z' })).toBe(false)
  })
})

describe('generateReceiptPDF signature', () => {
  const receipt = {
    number: 'R00001', receivedOn: '2026-12-26', currency: 'USD', amountCents: 50000, payerName: 'A Client',
    kindLabel: 'Deposit', methodLabel: 'Cash', feeTotalCents: 100000, paidToDateCents: 50000, balanceCents: 50000,
    issuedByName: 'J Surveyor', createdAt: '2026-12-26T10:00:00Z', voided: false,
  }
  const base = { receipt, fee: null, job: { name: 'Stand 1' }, letterhead: { firm: 'Firm' } }
  const images = (pdf) => (pdf.toString('latin1').match(/\/Subtype \/Image/g) ?? []).length

  it('draws the signature image on the receipt when one is given', async () => {
    expect(images(await generateReceiptPDF(base))).toBe(0)
    expect(images(await generateReceiptPDF({ ...base, signature: makePng(300, 90) }))).toBeGreaterThan(0)
  })
  it('does not sign a void receipt even if handed a signature', async () => {
    const pdf = await generateReceiptPDF({ ...base, receipt: { ...receipt, voided: true, voidReason: 'wrong' }, signature: makePng(300, 90) })
    expect(images(pdf)).toBe(0)
  })
})

describe('signed later', () => {
  const row = { image: Buffer.from('x'), signing_since: '2026-12-26T10:00:00Z' }
  const earlier = { createdAt: '2026-12-20T09:00:00Z', voided: false }
  it('an earlier receipt is signed only once a signing is recorded, and says when', async () => {
    const { receiptSigning } = await import('../signature.js')
    expect(receiptSigning(row, earlier, null)).toEqual({ signed: false, signedLaterAt: null })
    expect(receiptSigning(row, earlier, { signed_at: '2026-12-27T09:00:00Z' })).toEqual({ signed: true, signedLaterAt: '2026-12-27T09:00:00Z' })
    expect(receiptSigning(row, { ...earlier, voided: true }, { signed_at: '2026-12-27T09:00:00Z' }).signed).toBe(false)
    expect(receiptSigning(null, earlier, { signed_at: '2026-12-27T09:00:00Z' }).signed).toBe(false)
  })
  it('the receipt states the signing date under the signature line', async () => {
    const receipt = {
      number: 'R00001', receivedOn: '2026-12-20', currency: 'USD', amountCents: 100, payerName: 'A', kindLabel: 'Deposit',
      methodLabel: 'Cash', feeTotalCents: 100, paidToDateCents: 100, balanceCents: 0, createdAt: earlier.createdAt, voided: false,
    }
    const args = { receipt, fee: null, job: { name: 'J' }, letterhead: {}, signature: makePng(300, 90) }
    expect(await pdfText(await generateReceiptPDF({ ...args, signedLaterAt: '2026-12-27T09:00:00Z' }))).toContain('Signed electronically on 27 December 2026')
    expect(await pdfText(await generateReceiptPDF(args))).not.toContain('Signed electronically')
    // A void receipt is never signed, so it states no signing either.
    expect(await pdfText(await generateReceiptPDF({ ...args, receipt: { ...receipt, voided: true, voidReason: 'x' }, signedLaterAt: '2026-12-27T09:00:00Z' }))).not.toContain('Signed electronically')
  })
})
