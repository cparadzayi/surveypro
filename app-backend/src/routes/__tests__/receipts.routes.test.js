/**
 * /payments: job fees and receipts (routes/receipts.js).
 *
 * Pins: every route is behind authenticate + authenticateWithSchema + requireSchema and runs on request.db;
 * a job that is not in the caller's survey_projects is a 404; the ALLOW paths reach their handler and answer
 * (a deposit and a part payment with the right figures, a void, both PDFs); the balance rule refuses an
 * over-balance payment unless marked; numbers are taken in the same transaction as the insert.
 */
import { describe, test, expect, jest, beforeEach } from '@jest/globals'
import Fastify from 'fastify'
import { buildApp as baseApp } from './helpers/buildApp.js'

let schemaPresent = true
const state = {}
function reset() {
  Object.assign(state, {
    projects: [{ id: 3, name: 'scenic 1', sr_no: '236/2026', client_name: 'Shurugwi Town Council', designation: 'Stand 1343', township: 'Sebanga' }],
    fee: null, receipts: [], counter: 0, txCount: 0, sql: [], signings: [], signature: null,
  })
}

// A tiny stand-in for the tenant schema: enough SQL to exercise the handlers' real paths.
async function run(text, params = []) {
  const s = String(text).replace(/\s+/g, ' ').trim()
  state.sql.push(s)
  if (s.startsWith('SELECT id, name, sr_no')) return { rows: state.projects.filter((p) => p.id === params[0]) }
  if (s.startsWith('SELECT * FROM job_fees')) return { rows: state.fee && state.fee.project_id === params[0] ? [state.fee] : [] }
  if (s.includes('FROM receipts WHERE project_id = $1 AND voided_at IS NULL')) {
    const live = state.receipts.filter((r) => r.project_id === params[0] && !r.voided_at)
    return { rows: [{ paid: String(live.reduce((a, r) => a + r.amount_cents, 0)), n: String(live.length) }] }
  }
  if (s.includes('FILTER (WHERE voided_at IS NULL), 0) AS paid, COUNT(*) AS n')) {
    const all = state.receipts.filter((r) => r.project_id === params[0])
    return { rows: [{ paid: String(all.filter((r) => !r.voided_at).reduce((a, r) => a + r.amount_cents, 0)), n: String(all.length) }] }
  }
  if (s.startsWith('SELECT * FROM receipts WHERE project_id = $1 ORDER BY')) return { rows: state.receipts.filter((r) => r.project_id === params[0]) }
  if (s.startsWith('SELECT * FROM receipts WHERE id = $1 AND project_id = $2')) return { rows: state.receipts.filter((r) => r.id === params[0] && r.project_id === params[1]) }
  if (s.startsWith('SELECT s.* FROM receipt_signings')) return { rows: state.signings.filter((x) => state.receipts.some((r) => r.id === x.receipt_id && r.project_id === params[0])) }
  if (s.startsWith('SELECT * FROM receipt_signings WHERE receipt_id')) return { rows: state.signings.filter((x) => x.receipt_id === params[0]) }
  if (s.startsWith('INSERT INTO receipt_signings')) {
    const row = { receipt_id: params[0], signed_by: params[1], signed_by_name: params[2], signed_at: new Date('2026-12-27T09:00:00Z') }
    state.signings.push(row)
    return { rows: [row] }
  }
  if (s.startsWith('INSERT INTO job_fees')) {
    const [project_id, currency, fee_cents, vat_rate, vat_cents, total_cents, vat_number, description] = params
    state.fee = { project_id, currency, fee_cents: String(fee_cents), vat_rate, vat_cents: String(vat_cents), total_cents: String(total_cents), vat_number, description }
    return { rows: [state.fee] }
  }
  if (s.startsWith('UPDATE receipt_counter')) { state.counter += 1; return { rows: [{ last_number: state.counter }] } }
  if (s.startsWith('INSERT INTO receipts')) {
    const k = ['receipt_no', 'project_id', 'received_on', 'currency', 'amount_cents', 'method', 'reference', 'payer_name', 'kind',
      'is_overpayment', 'notes', 'fee_total_cents', 'paid_to_date_cents', 'balance_cents', 'issued_by', 'issued_by_name']
    const row = Object.fromEntries(k.map((key, i) => [key, params[i]]))
    row.id = state.receipts.length + 100
    row.created_at = new Date('2026-12-26T08:00:00Z')
    state.receipts.push(row)
    return { rows: [row] }
  }
  if (s.startsWith('UPDATE receipts SET voided_at')) {
    const r = state.receipts.find((x) => x.id === params[0])
    Object.assign(r, { voided_at: new Date(), void_reason: params[1], voided_by: params[2], voided_by_name: params[3] })
    return { rows: [r] }
  }
  if (s.includes('FROM survey_projects p LEFT JOIN job_fees')) {
    return { rows: state.projects.map((p) => ({ ...p, currency: state.fee?.currency ?? null, total_cents: state.fee?.total_cents ?? null, paid_cents: '0', live_receipts: '0' })) }
  }
  throw new Error(`unexpected SQL: ${s}`)
}
const fakeDb = {
  query: jest.fn(run),
  transaction: jest.fn(async (fn) => { state.txCount += 1; return fn({ query: run }) }),
}

jest.unstable_mockModule('../../utils/schemaAuth.js', () => ({
  authenticateWithSchema: async (request) => {
    request.db = schemaPresent ? fakeDb : null
    request.surveyorProfile = schemaPresent ? { id: 3, name: 'C. Paradzayi', firm: 'Test Survey Co', registration_number: '123' } : null
  },
  requireSchema: async (request, reply) => {
    if (!request.db) return reply.code(400).send({ error: 'no schema' })
  },
}))
jest.unstable_mockModule('../../models/SurveyorLetterhead.js', () => ({
  default: { findByProfileId: jest.fn(async () => ({ subtitle: 'Land surveyors', email: 'office@example.com', website: null, logo: null })) },
}))
// The issuer's signature: none unless a test puts one on file (state.signature, for user 2 only).
jest.unstable_mockModule('../../models/SurveyorSignature.js', () => ({
  default: { findByUserId: jest.fn(async (userId) => (Number(userId) === 2 ? state.signature : null)) },
}))
const { default: receiptRoutes } = await import('../receipts.js')
const schemaAuth = await import('../../utils/schemaAuth.js')

const routes = []
function build() {
  const app = baseApp(Fastify)
  app.addHook('onRoute', (r) => routes.push(r))
  app.addHook('onRequest', async (request) => { request.user = { sub: 2, email: 'surveyor@example.com' } })
  app.register(receiptRoutes)
  return app
}
const call = (method, url, payload) => build().inject({ method, url, payload })

beforeEach(() => { reset(); schemaPresent = true; fakeDb.query.mockClear(); fakeDb.transaction.mockClear() })

const today = (() => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` })()
const deposit = { amount: '300', method: 'cash', kind: 'deposit', payerName: 'Shurugwi Town Council', receivedOn: today }

describe('wiring and isolation', () => {
  test('every route is guarded by authenticate, authenticateWithSchema and requireSchema', async () => {
    routes.length = 0
    const app = build()
    await app.ready()
    const mine = routes.filter((r) => r.url.startsWith('/payments') && r.method !== 'HEAD')
    expect(mine).toHaveLength(9)
    for (const r of mine) {
      expect(r.preHandler).toHaveLength(3)
      expect(r.preHandler[1]).toBe(schemaAuth.authenticateWithSchema)
      expect(r.preHandler[2]).toBe(schemaAuth.requireSchema)
    }
  })

  test('a caller with no schema is refused before any query', async () => {
    schemaPresent = false
    const res = await call('GET', '/payments/jobs/3')
    expect(res.statusCode).toBe(400)
    expect(fakeDb.query).not.toHaveBeenCalled()
  })

  test('a job that is not one of the caller\'s survey projects is a 404, and takes no payment', async () => {
    expect((await call('GET', '/payments/jobs/99')).statusCode).toBe(404)
    const res = await call('POST', '/payments/jobs/99/receipts', deposit)
    expect(res.statusCode).toBe(404)
    expect(state.receipts).toHaveLength(0)
    expect(state.counter).toBe(0)
  })

  test('a non-numeric id is a 400', async () => {
    expect((await call('GET', '/payments/jobs/abc')).statusCode).toBe(400)
  })
})

describe('the allow paths', () => {
  test('list of jobs and options answer', async () => {
    const jobs = await call('GET', '/payments/jobs')
    expect(jobs.statusCode).toBe(200)
    expect(jobs.json().data[0]).toMatchObject({ id: 3, name: 'scenic 1', totalCents: null })
    expect((await call('GET', '/payments/options')).json().currencies).toContain('USD')
  })

  test('a payment before the fee is set is refused', async () => {
    const res = await call('POST', '/payments/jobs/3/receipts', deposit)
    expect(res.statusCode).toBe(409)
    expect(res.json().code).toBe('no_fee')
    expect(state.counter).toBe(0)
  })

  test('fee, deposit, part payment: the receipts carry fee, paid to date and balance', async () => {
    const fee = await call('PUT', '/payments/jobs/3/fee', { currency: 'USD', fee: '1000', vatRate: '15' })
    expect(fee.statusCode).toBe(200)
    expect(fee.json().fee).toMatchObject({ currency: 'USD', feeCents: 100000, vatCents: 15000, totalCents: 115000, vatRate: '15.00' })

    const a = await call('POST', '/payments/jobs/3/receipts', deposit)
    expect(a.statusCode).toBe(201)
    expect(a.json().receipt).toMatchObject({
      number: 'R00001', amountCents: 30000, kind: 'deposit', feeTotalCents: 115000, paidToDateCents: 30000, balanceCents: 85000,
      issuedByName: 'C. Paradzayi',
    })
    const b = await call('POST', '/payments/jobs/3/receipts', { ...deposit, kind: 'part_payment', amount: '500', method: 'mobile_money', reference: 'MP261226.1' })
    expect(b.statusCode).toBe(201)
    expect(b.json().receipt).toMatchObject({ number: 'R00002', paidToDateCents: 80000, balanceCents: 35000, methodLabel: 'EcoCash / mobile money' })
    expect(state.receipts.map((r) => r.issued_by)).toEqual([2, 2])

    const acct = (await call('GET', '/payments/jobs/3')).json()
    expect(acct.statement).toMatchObject({ totalCents: 115000, paidCents: 80000, balanceCents: 35000, liveReceipts: 2 })
    expect(acct.job).toMatchObject({ srNo: '236/2026' })
  })

  test('the balance check and the number run in one transaction that locks the fee row', async () => {
    await call('PUT', '/payments/jobs/3/fee', { currency: 'USD', fee: '100' })
    state.sql = []
    await call('POST', '/payments/jobs/3/receipts', deposit.amount ? { ...deposit, amount: '40' } : deposit)
    expect(fakeDb.transaction).toHaveBeenCalled()
    const lock = state.sql.findIndex((s) => s.startsWith('SELECT * FROM job_fees') && s.endsWith('FOR UPDATE'))
    const num = state.sql.findIndex((s) => s.startsWith('UPDATE receipt_counter'))
    const ins = state.sql.findIndex((s) => s.startsWith('INSERT INTO receipts'))
    expect(lock).toBeGreaterThanOrEqual(0)
    expect(lock).toBeLessThan(num)
    expect(num).toBeLessThan(ins)
  })

  test('over the balance: refused, takes no number; accepted when marked as an overpayment', async () => {
    await call('PUT', '/payments/jobs/3/fee', { currency: 'USD', fee: '100' })
    await call('POST', '/payments/jobs/3/receipts', { ...deposit, amount: '80' })
    const over = await call('POST', '/payments/jobs/3/receipts', { ...deposit, kind: 'final', amount: '30' })
    expect(over.statusCode).toBe(409)
    expect(over.json()).toMatchObject({ code: 'exceeds_balance', outstandingCents: 2000 })
    expect(state.counter).toBe(1)
    const ok = await call('POST', '/payments/jobs/3/receipts', { ...deposit, kind: 'final', amount: '30', allowOverpayment: true })
    expect(ok.statusCode).toBe(201)
    expect(ok.json().receipt).toMatchObject({ number: 'R00002', balanceCents: -1000, isOverpayment: true })
  })

  test('an invalid payment is a 400 before any transaction', async () => {
    const res = await call('POST', '/payments/jobs/3/receipts', { ...deposit, amount: '0' })
    expect(res.statusCode).toBe(400)
    expect(fakeDb.transaction).not.toHaveBeenCalled()
  })

  test('void: needs a reason, keeps the number, counts nothing; a second void is refused', async () => {
    await call('PUT', '/payments/jobs/3/fee', { currency: 'USD', fee: '100' })
    const r = (await call('POST', '/payments/jobs/3/receipts', { ...deposit, amount: '40' })).json().receipt
    expect((await call('POST', `/payments/jobs/3/receipts/${r.id}/void`, { reason: '' })).statusCode).toBe(400)
    const v = await call('POST', `/payments/jobs/3/receipts/${r.id}/void`, { reason: 'Payer named wrongly' })
    expect(v.statusCode).toBe(200)
    expect(v.json().receipt).toMatchObject({ number: 'R00001', voided: true, voidReason: 'Payer named wrongly' })
    expect((await call('POST', `/payments/jobs/3/receipts/${r.id}/void`, { reason: 'again' })).statusCode).toBe(409)
    const acct = (await call('GET', '/payments/jobs/3')).json().statement
    expect(acct).toMatchObject({ paidCents: 0, balanceCents: 10000, liveReceipts: 0 })
    // A deposit may be taken again: no live receipt remains. It gets the NEXT number.
    const again = await call('POST', '/payments/jobs/3/receipts', { ...deposit, amount: '40' })
    expect(again.json().receipt.number).toBe('R00002')
  })

  test('the fee cannot be set below what has been paid', async () => {
    await call('PUT', '/payments/jobs/3/fee', { currency: 'USD', fee: '100' })
    await call('POST', '/payments/jobs/3/receipts', { ...deposit, amount: '60' })
    const res = await call('PUT', '/payments/jobs/3/fee', { currency: 'USD', fee: '50' })
    expect(res.statusCode).toBe(409)
    expect((await call('PUT', '/payments/jobs/3/fee', { currency: 'ZAR', fee: '500' })).statusCode).toBe(409)
  })

  test('the receipt and the statement are PDFs', async () => {
    await call('PUT', '/payments/jobs/3/fee', { currency: 'USD', fee: '1000', vatRate: 15 })
    const r = (await call('POST', '/payments/jobs/3/receipts', deposit)).json().receipt
    const pdf = await call('GET', `/payments/jobs/3/receipts/${r.id}/pdf`)
    expect(pdf.statusCode).toBe(200)
    expect(pdf.headers['content-type']).toBe('application/pdf')
    expect(pdf.headers['content-disposition']).toMatch(/Receipt_R00001_scenic_1\.pdf/)
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-')
    const st = await call('GET', '/payments/jobs/3/statement/pdf?download=1')
    expect(st.statusCode).toBe(200)
    expect(st.headers['content-disposition']).toMatch(/^attachment/)
    expect(st.rawPayload.subarray(0, 5).toString()).toBe('%PDF-')
    expect((await call('GET', '/payments/jobs/3/receipts/999/pdf')).statusCode).toBe(404)
  })
})

describe('signing an earlier receipt', () => {
  // A 1x1 PNG is enough for the route; the PDF tests use a real signature.
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
  async function earlierReceipt() {
    await call('PUT', '/payments/jobs/3/fee', { currency: 'USD', fee: '100' })
    await call('POST', '/payments/jobs/3/receipts', { ...deposit, amount: '40' })
    return state.receipts[0]
  }
  const onFileFrom = (iso) => { state.signature = { image: PNG, signing_since: iso } }

  test('an earlier receipt is unsigned, and its issuer may sign it once; it then prints signed', async () => {
    const r = await earlierReceipt()
    onFileFrom('2026-12-26T12:00:00Z') // after the receipt was issued (08:00)
    let line = (await call('GET', '/payments/jobs/3')).json().statement.lines[0]
    expect(line).toMatchObject({ signed: false, signedLaterAt: null, canSign: true })

    const res = await call('POST', `/payments/jobs/3/receipts/${r.id}/sign`)
    expect(res.statusCode).toBe(200)
    expect(state.signings).toEqual([expect.objectContaining({ receipt_id: r.id, signed_by: 2, signed_by_name: 'C. Paradzayi' })])
    line = (await call('GET', '/payments/jobs/3')).json().statement.lines[0]
    expect(line).toMatchObject({ signed: true, canSign: false })
    expect(line.signedLaterAt).toBeTruthy()

    const again = await call('POST', `/payments/jobs/3/receipts/${r.id}/sign`)
    expect(again.statusCode).toBe(409)
    expect(again.json().code).toBe('already_signed')
    expect(state.signings).toHaveLength(1)

    const pdf = await call('GET', `/payments/jobs/3/receipts/${r.id}/pdf`)
    expect(pdf.statusCode).toBe(200)
    expect(pdf.rawPayload.toString('latin1')).toMatch(/\/Subtype \/Image/)
  })

  test('refused: no signature on file, a receipt already signed by date, a void one, another issuer', async () => {
    const r = await earlierReceipt()
    let res = await call('POST', `/payments/jobs/3/receipts/${r.id}/sign`)
    expect(res.json().code).toBe('no_signature')

    onFileFrom('2026-12-26T07:00:00Z') // before the receipt: it is signed already
    res = await call('POST', `/payments/jobs/3/receipts/${r.id}/sign`)
    expect(res.json().code).toBe('already_signed')

    onFileFrom('2026-12-26T12:00:00Z')
    r.issued_by = 7
    res = await call('POST', `/payments/jobs/3/receipts/${r.id}/sign`)
    expect(res.statusCode).toBe(403)
    r.issued_by = 2

    r.voided_at = new Date(); r.void_reason = 'wrong'
    res = await call('POST', `/payments/jobs/3/receipts/${r.id}/sign`)
    expect(res.json().code).toBe('void')
    expect(state.signings).toHaveLength(0)
  })

  test('a receipt that is not on this job is a 404', async () => {
    await earlierReceipt()
    onFileFrom('2026-12-26T12:00:00Z')
    expect((await call('POST', '/payments/jobs/3/receipts/9999/sign')).statusCode).toBe(404)
  })
})
