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

/**
 * How a receipt prints with respect to the issuer's signature:
 *   { signed: true,  signedLaterAt: null }   issued while the signature was on file (signsReceipt)
 *   { signed: true,  signedLaterAt: <date> } an earlier receipt its issuer signed later (migration 115)
 *   { signed: false, signedLaterAt: null }   unsigned: a blank line to sign by hand
 * A void receipt is never signed, and nothing is signed without a signature image on file.
 */
export function receiptSigning(signatureRow, receipt, lateSigning = null) {
  if (!signatureRow?.image || !receipt || receipt.voided) return { signed: false, signedLaterAt: null }
  if (signsReceipt(signatureRow, receipt)) return { signed: true, signedLaterAt: null }
  if (lateSigning?.signed_at) return { signed: true, signedLaterAt: lateSigning.signed_at }
  return { signed: false, signedLaterAt: null }
}

/**
 * Why the caller may not sign this receipt now, or null if they may. Only its issuer, with a signature on
 * file, may sign a live receipt that is not already signed.
 */
export function signRefusal({ receipt, issuedBy, callerId, signatureRow, lateSigning }) {
  if (receipt.voided) return { code: 'void', error: 'A void receipt cannot be signed' }
  if (!callerId || Number(issuedBy) !== Number(callerId)) return { code: 'not_issuer', error: 'Only the surveyor who issued this receipt can sign it' }
  if (!signatureRow?.image) return { code: 'no_signature', error: 'Upload your signature first' }
  if (receiptSigning(signatureRow, receipt, lateSigning).signed) return { code: 'already_signed', error: 'This receipt is already signed' }
  return null
}
