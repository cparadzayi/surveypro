/**
 * Validation for a surveyor's electronic signature: the image that signs their payment receipts.
 *
 * The signature is for receipts ONLY (migration 114): never diagrams, working plans, General Plans or the
 * Surveyor-General's certificates. Pure functions, tested without a server or database.
 */
import { pngSize } from './letterhead.js'

/** The largest stored signature, in bytes; the migration's CHECK repeats it. */
export const MAX_SIGNATURE_BYTES = 512 * 1024
/** Smallest and largest side, pixels: a legible signature needs some resolution, and no more than this. */
export const MIN_SIGNATURE_SIDE = 40
export const MAX_SIGNATURE_SIDE = 2000

/**
 * Checks a signature sent as `data:image/png;base64,...` and returns its bytes and size.
 * The type and size are read from the bytes, not from what the URL claims. Returns { signature } or { error }.
 */
export function parseSignatureDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string') return { error: 'signature is missing' }
  const m = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl)
  if (!m) return { error: 'signature must be a PNG image' }
  const bytes = Buffer.from(m[1], 'base64')
  if (bytes.length > MAX_SIGNATURE_BYTES) return { error: `signature is larger than ${MAX_SIGNATURE_BYTES / 1024} KB` }
  const size = pngSize(bytes)
  if (!size) return { error: 'signature is not a valid PNG image' }
  if (size.width < MIN_SIGNATURE_SIDE && size.height < MIN_SIGNATURE_SIDE) return { error: `signature is smaller than ${MIN_SIGNATURE_SIDE} pixels` }
  if (size.width > MAX_SIGNATURE_SIDE || size.height > MAX_SIGNATURE_SIDE) return { error: `signature is larger than ${MAX_SIGNATURE_SIDE} pixels` }
  return { signature: { bytes, mime: 'image/png', width: size.width, height: size.height } }
}

/**
 * Whether a receipt is signed with a signature row: only a live (not void) receipt, issued at or after the
 * signature was first put on file, so a reprint never gains a signature the receipt did not carry.
 */
export function signsReceipt(signatureRow, receipt) {
  if (!signatureRow?.image || !receipt || receipt.voided) return false
  const since = new Date(signatureRow.signing_since).getTime()
  const issued = new Date(receipt.createdAt ?? receipt.created_at).getTime()
  return Number.isFinite(since) && Number.isFinite(issued) && issued >= since
}
