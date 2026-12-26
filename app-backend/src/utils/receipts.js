/**
 * Job fees and payment receipts: the rules, with no database in them (routes/receipts.js runs them inside
 * one transaction that locks the job's fee row, so two payments cannot both pass against the same balance).
 *
 * Money is integer cents throughout. Amounts typed by a person are parsed from their digits, never through
 * a float, and VAT is worked in integer basis points.
 */

/** The most a single amount may be: 99 999 999,99. Keeps cents x basis points well inside 2^53. */
export const MAX_CENTS = 9_999_999_999

export const METHODS = {
  cash: 'Cash',
  bank_transfer: 'Bank transfer',
  mobile_money: 'EcoCash / mobile money',
  cheque: 'Cheque',
  card: 'Card',
  other: 'Other',
}

/** Methods whose payment leaves a trail that the receipt must cite. */
export const METHODS_NEEDING_REFERENCE = new Set(['bank_transfer', 'mobile_money', 'cheque'])

export const KINDS = {
  deposit: 'Deposit',
  part_payment: 'Part payment',
  final: 'Final payment (balance)',
}

/** Currencies a fee may be set in, with the words for the major and minor unit. */
export const CURRENCIES = {
  USD: { major: ['US dollar', 'US dollars'], minor: ['cent', 'cents'] },
  ZWG: { major: ['Zimbabwe Gold', 'Zimbabwe Gold'], minor: ['cent', 'cents'] },
  ZAR: { major: ['rand', 'rand'], minor: ['cent', 'cents'] },
  BWP: { major: ['pula', 'pula'], minor: ['thebe', 'thebe'] },
  GBP: { major: ['pound sterling', 'pounds sterling'], minor: ['penny', 'pence'] },
  EUR: { major: ['euro', 'euros'], minor: ['cent', 'cents'] },
}

const text = (v, max = 500) => {
  if (v == null) return null
  const s = String(v).replace(/\s+/g, ' ').trim()
  return s ? s.slice(0, max) : null
}

/**
 * Cents from a typed amount: 1250, "1250.5", "1 250,50", "1,250.50". Null when it is not an amount
 * with at most two decimals. A lone comma followed by one or two digits is a decimal comma.
 */
export function parseMoney(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null
    value = value.toFixed(2) // a number arrives already a float; two places is what it can mean here
  }
  if (typeof value !== 'string') return null
  let s = value.replace(/[\s\u00a0]/g, '')
  if (!s) return null
  if (s.includes('.') && s.includes(',')) s = s.replace(/,/g, '')
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.')
  else s = s.replace(/,(?=\d{3}(\D|$))/g, '')
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(s)
  if (!m) return null
  const cents = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'))
  return Number.isSafeInteger(cents) ? cents : null
}

/** A VAT rate as integer basis points (15 -> 1500, "14.5" -> 1450); null when not 0-100 with <= 2 decimals. */
export function parseRateBp(value) {
  if (value == null || value === '') return 0
  const s = typeof value === 'number' ? String(value) : String(value).trim().replace(',', '.')
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(s)
  if (!m) return null
  const bp = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'))
  return bp <= 10000 ? bp : null
}

/** VAT on a fee, rounded to the cent, half up (cents and basis points are both integers, so this is exact). */
export function vatCents(feeCents, rateBp) {
  return Math.floor((feeCents * rateBp + 5000) / 10000)
}

/** "15.00" style, as the NUMERIC(5,2) column holds it. */
export const rateText = (bp) => `${Math.floor(bp / 100)}.${String(bp % 100).padStart(2, '0')}`

/** Today in the server's time zone as YYYY-MM-DD. */
export function today(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
}

function isRealDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

/** The fee a surveyor sets for a job. Returns { values } or { error }. */
export function cleanFee(body = {}) {
  const currency = String(body.currency ?? '').trim().toUpperCase()
  if (!CURRENCIES[currency]) return { error: `Currency must be one of ${Object.keys(CURRENCIES).join(', ')}` }
  const feeCents = parseMoney(body.fee ?? body.amount)
  if (feeCents == null || feeCents <= 0) return { error: 'The fee must be an amount greater than 0, with at most two decimals' }
  if (feeCents > MAX_CENTS) return { error: 'The fee is too large' }
  const rateBp = parseRateBp(body.vatRate ?? body.vat_rate)
  if (rateBp == null) return { error: 'The VAT rate must be a percentage from 0 to 100, with at most two decimals' }
  const vat = vatCents(feeCents, rateBp)
  return {
    values: {
      currency,
      feeCents,
      rateBp,
      vatCents: vat,
      totalCents: feeCents + vat,
      vatNumber: text(body.vatNumber ?? body.vat_number, 60),
      description: text(body.description, 500),
    },
  }
}

/** A change of fee once money has been taken: it may not drop below what has been paid, nor change currency. */
export function checkFeeChange({ totalCents, currency }, { paidCents = 0, receiptCount = 0, currentCurrency = null } = {}) {
  if (receiptCount > 0 && currentCurrency && currency !== currentCurrency) {
    return { error: `Receipts have been issued in ${currentCurrency}; the currency of this job cannot be changed` }
  }
  if (totalCents < paidCents) {
    return { error: `The fee (${formatMoney(totalCents, currency)}) cannot be less than what has already been paid (${formatMoney(paidCents, currency)})` }
  }
  return {}
}

/** A payment as typed. Returns { values } or { error }. The balance is checked separately (checkPayment). */
export function cleanPayment(body = {}, { now = new Date() } = {}) {
  const amountCents = parseMoney(body.amount)
  if (amountCents == null || amountCents <= 0) return { error: 'The amount must be greater than 0, with at most two decimals' }
  if (amountCents > MAX_CENTS) return { error: 'The amount is too large' }
  const receivedOn = body.receivedOn ?? body.received_on ?? today(now)
  if (!isRealDate(receivedOn)) return { error: 'The date must be a date (YYYY-MM-DD)' }
  if (receivedOn > today(now)) return { error: 'A receipt cannot be dated in the future' }
  const method = String(body.method ?? '')
  if (!METHODS[method]) return { error: `The method must be one of ${Object.keys(METHODS).join(', ')}` }
  const kind = String(body.kind ?? '')
  if (!KINDS[kind]) return { error: `The kind must be one of ${Object.keys(KINDS).join(', ')}` }
  const payerName = text(body.payerName ?? body.payer_name, 200)
  if (!payerName) return { error: 'Who the payment was received from is required' }
  const reference = text(body.reference, 120)
  if (METHODS_NEEDING_REFERENCE.has(method) && !reference) {
    return { error: `A ${METHODS[method].toLowerCase()} payment needs its reference (transaction or cheque number)` }
  }
  return {
    values: {
      amountCents, receivedOn, method, kind, payerName, reference,
      notes: text(body.notes, 1000),
      allowOverpayment: body.allowOverpayment === true || body.allow_overpayment === true,
    },
  }
}

/**
 * Whether a payment may be taken against a job, and the figures its receipt prints.
 *
 *   - a deposit is the first payment on a job (no live receipt yet);
 *   - a payment above the balance outstanding is refused unless it is explicitly an overpayment, which
 *     leaves the job in credit;
 *   - a final payment settles the job: it may not leave a balance outstanding.
 */
export function checkPayment({ totalCents, paidCents, liveReceipts, amountCents, kind, allowOverpayment, currency = '' }) {
  const outstanding = totalCents - paidCents
  if (kind === 'deposit' && liveReceipts > 0) {
    return { error: 'A deposit is the first payment on a job; record this as a part payment or the final payment', code: 'kind' }
  }
  const isOverpayment = amountCents > outstanding
  if (isOverpayment && !allowOverpayment) {
    return {
      error: outstanding <= 0
        ? 'This job is already paid in full; mark the payment as an overpayment to hold it as a credit'
        : `The amount is more than the balance outstanding (${formatMoney(outstanding, currency)}); mark it as an overpayment to hold the difference as a credit`,
      code: 'exceeds_balance',
      outstandingCents: outstanding,
    }
  }
  const paidToDate = paidCents + amountCents
  const balance = totalCents - paidToDate
  if (kind === 'final' && balance > 0) {
    return { error: 'A final payment must settle the balance; record this as a part payment', code: 'kind', outstandingCents: outstanding }
  }
  return { figures: { feeTotalCents: totalCents, paidToDateCents: paidToDate, balanceCents: balance, isOverpayment } }
}

/** "Voided" needs a reason, and only a live receipt can be voided. */
export function checkVoid(receipt, reason) {
  const why = text(reason, 500)
  if (!why) return { error: 'Give the reason the receipt is being voided' }
  if (receipt.voided_at) return { error: `Receipt ${receiptNumber(receipt.receipt_no)} is already void` }
  return { reason: why }
}

/** The statement of account of a job, from its fee row and its receipts (void ones listed, counting nothing). */
export function statementOf(fee, receipts) {
  const totalCents = fee ? Number(fee.total_cents) : 0
  let paid = 0
  const lines = [...receipts]
    .sort((a, b) => a.receipt_no - b.receipt_no)
    .map((r) => {
      const amount = Number(r.amount_cents)
      const voided = !!r.voided_at
      if (!voided) paid += amount
      return { ...presentReceipt(r), runningPaidCents: paid, runningBalanceCents: totalCents - paid }
    })
  const balance = totalCents - paid
  return {
    hasFee: !!fee,
    currency: fee?.currency?.trim() ?? null,
    feeCents: fee ? Number(fee.fee_cents) : 0,
    vatRate: fee ? String(fee.vat_rate) : '0.00',
    vatCents: fee ? Number(fee.vat_cents) : 0,
    totalCents,
    paidCents: paid,
    balanceCents: balance,
    inCredit: balance < 0,
    settled: !!fee && balance <= 0,
    liveReceipts: lines.filter((l) => !l.voided).length,
    lines,
  }
}

/** A receipt row as the API returns it: cents as numbers, labels beside codes. */
export function presentReceipt(r) {
  return {
    id: r.id,
    receiptNo: r.receipt_no,
    number: receiptNumber(r.receipt_no),
    projectId: r.project_id,
    receivedOn: r.received_on instanceof Date ? today(r.received_on) : String(r.received_on).slice(0, 10),
    currency: String(r.currency).trim(),
    amountCents: Number(r.amount_cents),
    method: r.method,
    methodLabel: METHODS[r.method] ?? r.method,
    reference: r.reference,
    payerName: r.payer_name,
    kind: r.kind,
    kindLabel: KINDS[r.kind] ?? r.kind,
    isOverpayment: r.is_overpayment,
    notes: r.notes,
    feeTotalCents: Number(r.fee_total_cents),
    paidToDateCents: Number(r.paid_to_date_cents),
    balanceCents: Number(r.balance_cents),
    issuedByName: r.issued_by_name,
    createdAt: r.created_at,
    voided: !!r.voided_at,
    voidedAt: r.voided_at,
    voidReason: r.void_reason,
    voidedByName: r.voided_by_name,
  }
}

export const receiptNumber = (n) => `R${String(n).padStart(5, '0')}`

/** "USD 1,250.00"; a negative amount (a credit) keeps its sign. */
export function formatMoney(cents, currency = '') {
  const neg = cents < 0
  const abs = Math.abs(cents)
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const s = `${whole}.${String(abs % 100).padStart(2, '0')}`
  return `${neg ? '-' : ''}${currency ? `${currency} ` : ''}${s}`
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

function under1000(n) {
  const h = Math.floor(n / 100)
  const r = n % 100
  const rest = r < 20 ? ONES[r] : `${TENS[Math.floor(r / 10)]}${r % 10 ? `-${ONES[r % 10]}` : ''}`
  if (!h) return rest
  return `${ONES[h]} hundred${r ? ` and ${rest}` : ''}`
}

/** A whole number in British English words: 1250 -> "one thousand two hundred and fifty". */
export function numberInWords(n) {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error('numberInWords takes a whole number >= 0')
  if (n === 0) return 'zero'
  const scales = [[1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']]
  const parts = []
  let rest = n
  for (const [size, word] of scales) {
    if (rest >= size) {
      parts.push(`${under1000(Math.floor(rest / size))} ${word}`)
      rest %= size
    }
  }
  if (rest) parts.push(rest < 100 && parts.length ? `and ${under1000(rest)}` : under1000(rest))
  return parts.join(' ')
}

/** The amount in words, as a receipt writes it: "One thousand two hundred and fifty US dollars and fifty cents only". */
export function amountInWords(cents, currency) {
  const names = CURRENCIES[currency] ?? { major: [currency, currency], minor: ['cent', 'cents'] }
  const major = Math.floor(cents / 100)
  const minor = cents % 100
  let s = ''
  if (major) s = `${numberInWords(major)} ${names.major[major === 1 ? 0 : 1]}`
  if (minor) s += `${s ? ' and ' : ''}${numberInWords(minor)} ${names.minor[minor === 1 ? 0 : 1]}`
  if (!s) s = `zero ${names.major[1]}`
  s += ' only'
  return s.charAt(0).toUpperCase() + s.slice(1)
}
