import { authenticateWithSchema, requireSchema } from '../utils/schemaAuth.js'
import { isRowId } from '../utils/requestChecks.js'
import SurveyorLetterhead from '../models/SurveyorLetterhead.js'
import SurveyorSignature from '../models/SurveyorSignature.js'
import { receiptSigning, signRefusal } from '../utils/signature.js'
import {
  cleanFee, checkFeeChange, cleanPayment, checkPayment, checkVoid, statementOf, presentReceipt, rateText, CURRENCIES, METHODS, KINDS,
} from '../utils/receipts.js'
import { generateReceiptPDF, generateStatementPDF } from '../services/receiptPdf.js'

/**
 * Job fees and payment receipts (migration 113). A job is a survey_projects row in the caller's own schema:
 * every query runs on request.db, and a project id that is not a row of the caller's survey_projects is a 404,
 * so one surveyor cannot see or take payments on another's job.
 *
 * Writes that depend on the balance run in ONE transaction (request.db.transaction) that first locks the job's
 * fee row, so two payments recorded at once cannot both pass against the same balance, and the receipt number
 * is taken from the schema's counter in that same transaction: a refused or failed payment takes no number.
 *
 * Receipts are never deleted or edited; a wrong one is voided with a reason and keeps its number (the
 * database's receipts_guard trigger refuses anything else).
 */

const JOB_COLUMNS = 'id, name, sr_no, client_name, designation, township'

const presentFee = (f) => f && ({
  projectId: f.project_id,
  currency: String(f.currency).trim(),
  feeCents: Number(f.fee_cents),
  vatRate: String(f.vat_rate),
  vatCents: Number(f.vat_cents),
  totalCents: Number(f.total_cents),
  vatNumber: f.vat_number,
  description: f.description,
  updatedAt: f.updated_at,
})

const presentJob = (p) => ({
  id: p.id, name: p.name, srNo: p.sr_no, clientName: p.client_name, designation: p.designation, township: p.township,
})

/** The caller's name and user id, stamped on what they issue or void. */
const actor = (request) => ({
  id: Number(request.user?.sub ?? request.user?.id) || null,
  name: request.surveyorProfile?.name ?? request.user?.email ?? null,
})

async function loadLetterhead(request) {
  const p = request.surveyorProfile ?? {}
  let row = null
  try { row = p.id ? await SurveyorLetterhead.findByProfileId(p.id) : null } catch (e) { request.log.warn({ err: e }, 'letterhead not read') }
  return {
    firm: p.firm, address: p.address, phone: p.phone,
    subtitle: row?.subtitle, email: row?.email ?? request.user?.email, website: row?.website,
    logo: row?.logo ?? null,
    surveyorName: p.name,
    registration: p.registration_number ? `Reg. No. ${p.registration_number}` : null,
  }
}

const safeName = (s) => String(s ?? '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'job'

export default async function receiptRoutes(app) {
  const guard = { preHandler: [app.authenticate, authenticateWithSchema, requireSchema] }

  /** The job, or a 404 already sent. */
  async function job(request, reply, db = request.db) {
    const { projectId } = request.params
    if (!isRowId(projectId)) { reply.code(400).send({ ok: false, error: 'projectId must be a row id' }); return null }
    const r = await db.query(`SELECT ${JOB_COLUMNS} FROM survey_projects WHERE id = $1`, [Number(projectId)])
    if (!r.rows[0]) { reply.code(404).send({ ok: false, error: 'No such job' }); return null }
    return r.rows[0]
  }

  async function account(db, projectId) {
    const [fee, receipts] = await Promise.all([
      db.query('SELECT * FROM job_fees WHERE project_id = $1', [projectId]),
      db.query('SELECT * FROM receipts WHERE project_id = $1 ORDER BY receipt_no', [projectId]),
    ])
    return { fee: fee.rows[0] ?? null, receipts: receipts.rows }
  }

  /** The job's receipts that were signed after issue, by receipt id. */
  async function lateSignings(db, projectId) {
    const r = await db.query(
      'SELECT s.* FROM receipt_signings s JOIN receipts r ON r.id = s.receipt_id WHERE r.project_id = $1', [projectId])
    return new Map(r.rows.map((x) => [String(x.receipt_id), x]))
  }

  app.get('/payments/options', guard, async () => ({
    ok: true, currencies: Object.keys(CURRENCIES), methods: METHODS, kinds: KINDS,
  }))

  // Every job with its fee, what has been received and the balance.
  app.get('/payments/jobs', guard, async (request) => {
    const r = await request.db.query(`
      SELECT p.id, p.name, p.sr_no, p.client_name,
             f.currency, f.total_cents,
             COALESCE(SUM(r.amount_cents) FILTER (WHERE r.voided_at IS NULL), 0) AS paid_cents,
             COUNT(r.id) FILTER (WHERE r.voided_at IS NULL) AS live_receipts
        FROM survey_projects p
        LEFT JOIN job_fees f ON f.project_id = p.id
        LEFT JOIN receipts r ON r.project_id = p.id
       GROUP BY p.id, f.project_id
       ORDER BY p.name`)
    return {
      ok: true,
      data: r.rows.map((row) => {
        const total = row.total_cents == null ? null : Number(row.total_cents)
        const paid = Number(row.paid_cents)
        return {
          id: row.id, name: row.name, srNo: row.sr_no, clientName: row.client_name,
          currency: row.currency ? String(row.currency).trim() : null,
          totalCents: total, paidCents: paid, balanceCents: total == null ? null : total - paid,
          liveReceipts: Number(row.live_receipts),
        }
      }),
    }
  })

  // One job's account: the fee, every receipt (void ones too) and the statement figures.
  app.get('/payments/jobs/:projectId', guard, async (request, reply) => {
    const p = await job(request, reply)
    if (!p) return
    const { fee, receipts } = await account(request.db, p.id)
    const statement = statementOf(fee, receipts)
    // Each receipt's signing state, and whether the caller may sign it now (an earlier receipt they issued).
    const callerId = actor(request).id
    const signings = await lateSignings(request.db, p.id)
    const signatures = new Map()
    const signatureOf = async (userId) => {
      if (!userId) return null
      if (!signatures.has(userId)) {
        let row = null
        try { row = await SurveyorSignature.findByUserId(userId) } catch (e) { request.log.warn({ err: e }, 'signature not read') }
        signatures.set(userId, row)
      }
      return signatures.get(userId)
    }
    const rawById = new Map(receipts.map((r) => [String(r.id), r]))
    for (const line of statement.lines) {
      const raw = rawById.get(String(line.id))
      const row = await signatureOf(raw?.issued_by)
      const late = signings.get(String(line.id)) ?? null
      const s = receiptSigning(row, line, late)
      line.signed = s.signed
      line.signedLaterAt = s.signedLaterAt
      line.canSign = !signRefusal({ receipt: line, issuedBy: raw?.issued_by, callerId, signatureRow: row, lateSigning: late })
    }
    reply.header('Cache-Control', 'no-store')
    return { ok: true, job: presentJob(p), fee: presentFee(fee), statement }
  })

  // Sign an earlier receipt (issued before the issuer's signature was on file). Recorded with the date, never
  // undone; the receipt itself is not changed and prints "Signed electronically on <date>".
  app.post('/payments/jobs/:projectId/receipts/:receiptId/sign', guard, async (request, reply) => {
    if (!isRowId(request.params.receiptId)) return reply.code(400).send({ ok: false, error: 'receiptId must be a row id' })
    const who = actor(request)
    const out = await request.db.transaction(async (db) => {
      const p = await job(request, reply, db)
      if (!p) return null
      const r = (await db.query('SELECT * FROM receipts WHERE id = $1 AND project_id = $2 FOR UPDATE',
        [Number(request.params.receiptId), p.id])).rows[0]
      if (!r) { reply.code(404).send({ ok: false, error: 'No such receipt on this job' }); return null }
      const receipt = presentReceipt(r)
      const late = (await db.query('SELECT * FROM receipt_signings WHERE receipt_id = $1', [r.id])).rows[0] ?? null
      const signatureRow = await SurveyorSignature.findByUserId(r.issued_by)
      const refused = signRefusal({ receipt, issuedBy: r.issued_by, callerId: who.id, signatureRow, lateSigning: late })
      if (refused) {
        reply.code(refused.code === 'not_issuer' ? 403 : 409).send({ ok: false, error: refused.error, code: refused.code })
        return null
      }
      const s = (await db.query(
        'INSERT INTO receipt_signings (receipt_id, signed_by, signed_by_name) VALUES ($1, $2, $3) RETURNING *',
        [r.id, who.id, who.name])).rows[0]
      return { ...receipt, signed: true, signedLaterAt: s.signed_at }
    })
    if (!out) return
    return { ok: true, receipt: out }
  })

  // Set or change the agreed fee. It may not fall below what has been received, nor change currency once
  // receipts exist.
  app.put('/payments/jobs/:projectId/fee', guard, async (request, reply) => {
    const { values, error } = cleanFee(request.body ?? {})
    if (error) return reply.code(400).send({ ok: false, error })
    const who = actor(request)
    const out = await request.db.transaction(async (db) => {
      const p = await job(request, reply, db)
      if (!p) return null
      const cur = (await db.query('SELECT * FROM job_fees WHERE project_id = $1 FOR UPDATE', [p.id])).rows[0]
      const sums = (await db.query(
        `SELECT COALESCE(SUM(amount_cents) FILTER (WHERE voided_at IS NULL), 0) AS paid, COUNT(*) AS n
           FROM receipts WHERE project_id = $1`, [p.id])).rows[0]
      const refused = checkFeeChange(values, {
        paidCents: Number(sums.paid), receiptCount: Number(sums.n), currentCurrency: cur ? String(cur.currency).trim() : null,
      })
      if (refused.error) { reply.code(409).send({ ok: false, error: refused.error }); return null }
      const saved = await db.query(`
        INSERT INTO job_fees (project_id, currency, fee_cents, vat_rate, vat_cents, total_cents, vat_number, description, updated_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        ON CONFLICT (project_id) DO UPDATE SET
          currency = EXCLUDED.currency, fee_cents = EXCLUDED.fee_cents, vat_rate = EXCLUDED.vat_rate,
          vat_cents = EXCLUDED.vat_cents, total_cents = EXCLUDED.total_cents, vat_number = EXCLUDED.vat_number,
          description = EXCLUDED.description, updated_by = EXCLUDED.updated_by, updated_at = now()
        RETURNING *`,
      [p.id, values.currency, values.feeCents, rateText(values.rateBp), values.vatCents, values.totalCents,
        values.vatNumber, values.description, who.id])
      return { fee: saved.rows[0] }
    })
    if (!out) return
    return { ok: true, fee: presentFee(out.fee) }
  })

  // Record a payment and issue its receipt.
  app.post('/payments/jobs/:projectId/receipts', guard, async (request, reply) => {
    const { values, error } = cleanPayment(request.body ?? {})
    if (error) return reply.code(400).send({ ok: false, error })
    const who = actor(request)
    const out = await request.db.transaction(async (db) => {
      const p = await job(request, reply, db)
      if (!p) return null
      const fee = (await db.query('SELECT * FROM job_fees WHERE project_id = $1 FOR UPDATE', [p.id])).rows[0]
      if (!fee) {
        reply.code(409).send({ ok: false, error: 'Set the agreed fee for this job before recording a payment', code: 'no_fee' })
        return null
      }
      const sums = (await db.query(
        `SELECT COALESCE(SUM(amount_cents), 0) AS paid, COUNT(*) AS n
           FROM receipts WHERE project_id = $1 AND voided_at IS NULL`, [p.id])).rows[0]
      const currency = String(fee.currency).trim()
      const verdict = checkPayment({
        totalCents: Number(fee.total_cents), paidCents: Number(sums.paid), liveReceipts: Number(sums.n),
        amountCents: values.amountCents, kind: values.kind, allowOverpayment: values.allowOverpayment, currency,
      })
      if (verdict.error) {
        reply.code(409).send({ ok: false, error: verdict.error, code: verdict.code, outstandingCents: verdict.outstandingCents })
        return null
      }
      const no = (await db.query('UPDATE receipt_counter SET last_number = last_number + 1 RETURNING last_number')).rows[0]?.last_number
      if (!no) throw new Error('receipt_counter has no row')
      const f = verdict.figures
      const ins = await db.query(`
        INSERT INTO receipts (receipt_no, project_id, received_on, currency, amount_cents, method, reference, payer_name, kind,
                              is_overpayment, notes, fee_total_cents, paid_to_date_cents, balance_cents, issued_by, issued_by_name)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
        RETURNING *`,
      [no, p.id, values.receivedOn, currency, values.amountCents, values.method, values.reference, values.payerName, values.kind,
        f.isOverpayment, values.notes, f.feeTotalCents, f.paidToDateCents, f.balanceCents, who.id, who.name])
      return ins.rows[0]
    })
    if (!out) return
    return reply.code(201).send({ ok: true, receipt: presentReceipt(out) })
  })

  // Void a receipt: it keeps its number and its figures, is marked void with the reason, and counts nothing.
  app.post('/payments/jobs/:projectId/receipts/:receiptId/void', guard, async (request, reply) => {
    if (!isRowId(request.params.receiptId)) return reply.code(400).send({ ok: false, error: 'receiptId must be a row id' })
    const who = actor(request)
    const out = await request.db.transaction(async (db) => {
      const p = await job(request, reply, db)
      if (!p) return null
      const r = (await db.query('SELECT * FROM receipts WHERE id = $1 AND project_id = $2 FOR UPDATE',
        [Number(request.params.receiptId), p.id])).rows[0]
      if (!r) { reply.code(404).send({ ok: false, error: 'No such receipt on this job' }); return null }
      const v = checkVoid(r, request.body?.reason)
      if (v.error) { reply.code(r.voided_at ? 409 : 400).send({ ok: false, error: v.error }); return null }
      const upd = await db.query(
        `UPDATE receipts SET voided_at = now(), void_reason = $2, voided_by = $3, voided_by_name = $4 WHERE id = $1 RETURNING *`,
        [r.id, v.reason, who.id, who.name])
      return upd.rows[0]
    })
    if (!out) return
    return { ok: true, receipt: presentReceipt(out) }
  })

  // The receipt as a PDF (a reprint prints the figures as at issue).
  app.get('/payments/jobs/:projectId/receipts/:receiptId/pdf', guard, async (request, reply) => {
    if (!isRowId(request.params.receiptId)) return reply.code(400).send({ ok: false, error: 'receiptId must be a row id' })
    const p = await job(request, reply)
    if (!p) return
    const r = (await request.db.query('SELECT * FROM receipts WHERE id = $1 AND project_id = $2',
      [Number(request.params.receiptId), p.id])).rows[0]
    if (!r) return reply.code(404).send({ ok: false, error: 'No such receipt on this job' })
    const fee = (await request.db.query('SELECT * FROM job_fees WHERE project_id = $1', [p.id])).rows[0] ?? null
    const receipt = presentReceipt(r)
    // Signed with the ISSUER's signature (not whoever reprints it), and only a live receipt issued while
    // that signature was on file. The signature is for receipts only; the statement is never signed.
    let signature = null
    let signedLaterAt = null
    try {
      const row = r.issued_by ? await SurveyorSignature.findByUserId(r.issued_by) : null
      const late = (await lateSignings(request.db, p.id)).get(String(r.id)) ?? null
      const s = receiptSigning(row, receipt, late)
      if (s.signed) { signature = Buffer.from(row.image); signedLaterAt = s.signedLaterAt }
    } catch (e) { request.log.warn({ err: e }, 'signature not read') }
    const pdf = await generateReceiptPDF({
      receipt, fee, signature, signedLaterAt, letterhead: await loadLetterhead(request),
      job: { name: p.name, srNo: p.sr_no, designation: p.designation, clientName: p.client_name },
    })
    const file = `Receipt_${receipt.number}${receipt.voided ? '_VOID' : ''}_${safeName(p.name)}.pdf`
    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `${request.query?.download ? 'attachment' : 'inline'}; filename="${file}"`)
      .header('Cache-Control', 'no-store')
      .send(pdf)
  })

  // The job's statement of account as a PDF.
  app.get('/payments/jobs/:projectId/statement/pdf', guard, async (request, reply) => {
    const p = await job(request, reply)
    if (!p) return
    const { fee, receipts } = await account(request.db, p.id)
    const pdf = await generateStatementPDF({
      statement: statementOf(fee, receipts), letterhead: await loadLetterhead(request),
      job: { name: p.name, srNo: p.sr_no, designation: p.designation, clientName: p.client_name },
    })
    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `${request.query?.download ? 'attachment' : 'inline'}; filename="Statement_${safeName(p.name)}.pdf"`)
      .header('Cache-Control', 'no-store')
      .send(pdf)
  })
}
