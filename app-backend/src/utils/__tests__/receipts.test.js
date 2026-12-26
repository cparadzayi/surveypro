/**
 * Job fees and receipts: the rules (utils/receipts.js).
 */
import { describe, test, expect } from '@jest/globals'
import {
  parseMoney, parseRateBp, vatCents, cleanFee, checkFeeChange, cleanPayment, checkPayment, checkVoid,
  statementOf, formatMoney, numberInWords, amountInWords, receiptNumber,
} from '../receipts.js'

describe('money is parsed from its digits, never through a float', () => {
  test.each([
    ['1250', 125000], ['1250.5', 125050], ['1250.50', 125050], ['1 250,50', 125050], ['1,250.50', 125050],
    ['1,250', 125000], ['0.01', 1], ['0,1', 10], [1250.5, 125050], [0.1 + 0.2, 30], ['12,345,678.90', 1234567890],
  ])('%p -> %p cents', (input, cents) => expect(parseMoney(input)).toBe(cents))

  test.each(['', 'abc', '1.234', '-5', '1e3', null, undefined, NaN, '12.3.4'])('%p is not an amount', (input) => {
    expect(parseMoney(input)).toBeNull()
  })

  test('VAT is worked in basis points and rounded half up to the cent', () => {
    expect(parseRateBp('15')).toBe(1500)
    expect(parseRateBp('14,5')).toBe(1450)
    expect(parseRateBp('')).toBe(0)
    expect(parseRateBp('101')).toBeNull()
    expect(parseRateBp('15.555')).toBeNull()
    expect(vatCents(100000, 1500)).toBe(15000)
    expect(vatCents(333, 1500)).toBe(50) // 49.95 -> 50
    expect(vatCents(10, 1500)).toBe(2) // 1.5 -> 2
  })
})

describe('the fee', () => {
  test('a fee with VAT carries its total', () => {
    const { values } = cleanFee({ currency: 'usd', fee: '1000', vatRate: 15 })
    expect(values).toMatchObject({ currency: 'USD', feeCents: 100000, rateBp: 1500, vatCents: 15000, totalCents: 115000 })
  })
  test('refuses an unknown currency, a zero fee and a bad rate', () => {
    expect(cleanFee({ currency: 'XXX', fee: 10 }).error).toMatch(/Currency/)
    expect(cleanFee({ currency: 'USD', fee: 0 }).error).toMatch(/greater than 0/)
    expect(cleanFee({ currency: 'USD', fee: 10, vatRate: 'x' }).error).toMatch(/VAT/)
  })
  test('cannot fall below what has been paid, nor change currency once receipts exist', () => {
    expect(checkFeeChange({ totalCents: 5000, currency: 'USD' }, { paidCents: 6000, receiptCount: 1, currentCurrency: 'USD' }).error).toMatch(/cannot be less/)
    expect(checkFeeChange({ totalCents: 9000, currency: 'ZAR' }, { paidCents: 0, receiptCount: 1, currentCurrency: 'USD' }).error).toMatch(/currency/)
    expect(checkFeeChange({ totalCents: 9000, currency: 'ZAR' }, { paidCents: 0, receiptCount: 0, currentCurrency: 'USD' }).error).toBeUndefined()
    expect(checkFeeChange({ totalCents: 6000, currency: 'USD' }, { paidCents: 6000, receiptCount: 2, currentCurrency: 'USD' }).error).toBeUndefined()
  })
})

describe('a payment as typed', () => {
  const now = new Date('2026-12-26T10:00:00')
  const ok = { amount: '500', method: 'cash', kind: 'deposit', payerName: 'T. Moyo', receivedOn: '2026-12-20' }
  test('a cash deposit', () => {
    expect(cleanPayment(ok, { now }).values).toMatchObject({ amountCents: 50000, method: 'cash', kind: 'deposit', payerName: 'T. Moyo', allowOverpayment: false })
  })
  test('dated today when no date is given', () => {
    expect(cleanPayment({ ...ok, receivedOn: undefined }, { now }).values.receivedOn).toBe('2026-12-26')
  })
  test.each([
    [{ amount: '0' }, /greater than 0/], [{ amount: '-3' }, /greater than 0/], [{ amount: '1.005' }, /two decimals/],
    [{ receivedOn: '2026-12-27' }, /future/], [{ receivedOn: '2026-02-30' }, /date/], [{ method: 'barter' }, /method/],
    [{ kind: 'tip' }, /kind/], [{ payerName: '  ' }, /received from/],
    [{ method: 'bank_transfer' }, /reference/], [{ method: 'cheque' }, /reference/], [{ method: 'mobile_money' }, /reference/],
  ])('%p is refused', (change, msg) => expect(cleanPayment({ ...ok, ...change }, { now }).error).toMatch(msg))
  test('a transfer with its reference is taken', () => {
    expect(cleanPayment({ ...ok, method: 'bank_transfer', reference: 'FT2612' }, { now }).values.reference).toBe('FT2612')
  })
})

describe('the balance rule', () => {
  const job = { totalCents: 115000, paidCents: 0, liveReceipts: 0, currency: 'USD' }
  test('a deposit, then a part payment, then the final payment', () => {
    const a = checkPayment({ ...job, amountCents: 30000, kind: 'deposit' })
    expect(a.figures).toEqual({ feeTotalCents: 115000, paidToDateCents: 30000, balanceCents: 85000, isOverpayment: false })
    const b = checkPayment({ ...job, paidCents: 30000, liveReceipts: 1, amountCents: 50000, kind: 'part_payment' })
    expect(b.figures).toMatchObject({ paidToDateCents: 80000, balanceCents: 35000 })
    const c = checkPayment({ ...job, paidCents: 80000, liveReceipts: 2, amountCents: 35000, kind: 'final' })
    expect(c.figures).toMatchObject({ paidToDateCents: 115000, balanceCents: 0, isOverpayment: false })
  })
  test('a payment above the balance is refused unless it is marked as an overpayment', () => {
    const r = checkPayment({ ...job, paidCents: 100000, liveReceipts: 1, amountCents: 20000, kind: 'final' })
    expect(r.code).toBe('exceeds_balance')
    expect(r.error).toMatch(/USD 150\.00/)
    const o = checkPayment({ ...job, paidCents: 100000, liveReceipts: 1, amountCents: 20000, kind: 'final', allowOverpayment: true })
    expect(o.figures).toMatchObject({ balanceCents: -5000, isOverpayment: true })
  })
  test('a paid-up job takes nothing more without the overpayment mark', () => {
    expect(checkPayment({ ...job, paidCents: 115000, liveReceipts: 2, amountCents: 1, kind: 'part_payment' }).error).toMatch(/paid in full/)
  })
  test('a deposit is the first payment only, and a final payment must settle', () => {
    expect(checkPayment({ ...job, paidCents: 100, liveReceipts: 1, amountCents: 100, kind: 'deposit' }).code).toBe('kind')
    expect(checkPayment({ ...job, amountCents: 100, kind: 'final' }).error).toMatch(/settle/)
  })
  test('a deposit may follow a voided one (no live receipt)', () => {
    expect(checkPayment({ ...job, liveReceipts: 0, amountCents: 100, kind: 'deposit' }).figures).toBeDefined()
  })
})

describe('voiding and the statement', () => {
  test('a void needs a reason and happens once', () => {
    expect(checkVoid({ receipt_no: 3 }, ' ').error).toMatch(/reason/)
    expect(checkVoid({ receipt_no: 3, voided_at: new Date() }, 'twice').error).toMatch(/R00003 is already void/)
    expect(checkVoid({ receipt_no: 3 }, 'wrong payer').reason).toBe('wrong payer')
  })
  test('void receipts are listed and count nothing', () => {
    const fee = { currency: 'USD', fee_cents: '100000', vat_rate: '15.00', vat_cents: '15000', total_cents: '115000' }
    const row = (n, amount, extra = {}) => ({
      id: n, receipt_no: n, project_id: 3, received_on: '2026-12-20', currency: 'USD', amount_cents: String(amount), method: 'cash',
      payer_name: 'T. Moyo', kind: 'part_payment', fee_total_cents: '115000', paid_to_date_cents: '0', balance_cents: '0', ...extra,
    })
    const s = statementOf(fee, [row(2, 20000, { voided_at: new Date(), void_reason: 'typed twice' }), row(1, 30000), row(3, 20000)])
    expect(s).toMatchObject({ totalCents: 115000, paidCents: 50000, balanceCents: 65000, inCredit: false, settled: false, liveReceipts: 2 })
    expect(s.lines.map((l) => [l.number, l.voided, l.runningBalanceCents])).toEqual([
      ['R00001', false, 85000], ['R00002', true, 85000], ['R00003', false, 65000],
    ])
  })
  test('a job with no fee has no balance to show', () => {
    expect(statementOf(null, [])).toMatchObject({ hasFee: false, totalCents: 0, settled: false })
  })
})

describe('amounts in words and figures', () => {
  test.each([
    [0, 'zero'], [7, 'seven'], [21, 'twenty-one'], [100, 'one hundred'], [105, 'one hundred and five'],
    [1000, 'one thousand'], [1005, 'one thousand and five'], [1250, 'one thousand two hundred and fifty'],
    [1000000, 'one million'], [2_000_015, 'two million and fifteen'], [99_999_999, 'ninety-nine million nine hundred and ninety-nine thousand nine hundred and ninety-nine'],
  ])('%p', (n, words) => expect(numberInWords(n)).toBe(words))

  test('as a receipt writes it', () => {
    expect(amountInWords(125050, 'USD')).toBe('One thousand two hundred and fifty US dollars and fifty cents only')
    expect(amountInWords(100, 'USD')).toBe('One US dollar only')
    expect(amountInWords(1, 'USD')).toBe('One cent only')
    expect(amountInWords(50000, 'ZAR')).toBe('Five hundred rand only')
  })
  test('figures', () => {
    expect(formatMoney(125050, 'USD')).toBe('USD 1,250.50')
    expect(formatMoney(-5000)).toBe('-50.00')
    expect(formatMoney(5)).toBe('0.05')
    expect(receiptNumber(12)).toBe('R00012')
  })
})
