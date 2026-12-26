import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from '@jest/globals'

/**
 * The surveyor's electronic signature signs PAYMENT RECEIPTS ONLY (migration 114): never a diagram, a
 * working plan, a General Plan or a Surveyor-General certificate. This holds that in code: only the files
 * below may touch the signature's table, model or helpers. Widening it is a decision, not a refactor.
 */
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const ALLOWED = new Set([
  'models/SurveyorSignature.js',
  'routes/signature.js',
  'routes/receipts.js',
  'utils/signature.js',
  'services/receiptPdf.js',
])
const PATTERN = /surveyor_signatures|SurveyorSignature|utils\/signature\.js|signsReceipt|parseSignatureDataUrl/

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) { if (e.name !== '__tests__' && e.name !== 'node_modules') walk(p, out) } else if (/\.(js|mjs|cjs)$/.test(e.name)) out.push(p)
  }
  return out
}

describe('signature scope', () => {
  it('is read only by the receipt code and its own routes', () => {
    const offenders = walk(SRC)
      .map((f) => path.relative(SRC, f).split(path.sep).join('/'))
      .filter((rel) => !ALLOWED.has(rel) && PATTERN.test(fs.readFileSync(path.join(SRC, rel), 'utf8')))
    expect(offenders).toEqual([])
  })
  it('the receipt PDF module draws no plan or certificate', () => {
    const src = fs.readFileSync(path.join(SRC, 'services/receiptPdf.js'), 'utf8')
    expect(src).not.toMatch(/diagram|workingPlan|generalPlan|certificate/i)
  })
})
