import api from '@/services/api';

/** Job fees and payment receipts (backend routes/receipts.js). Money is integer cents throughout. */

export type PaymentMethod = 'cash' | 'bank_transfer' | 'mobile_money' | 'cheque' | 'card' | 'other';
export type PaymentKind = 'deposit' | 'part_payment' | 'final';

export interface JobSummary {
  id: number;
  name: string;
  srNo: string | null;
  clientName: string | null;
  currency: string | null;
  totalCents: number | null;
  paidCents: number;
  balanceCents: number | null;
  liveReceipts: number;
}

export interface JobFee {
  projectId: number;
  currency: string;
  feeCents: number;
  vatRate: string;
  vatCents: number;
  totalCents: number;
  vatNumber: string | null;
  description: string | null;
}

export interface Receipt {
  id: number;
  receiptNo: number;
  number: string;
  projectId: number;
  receivedOn: string;
  currency: string;
  amountCents: number;
  method: PaymentMethod;
  methodLabel: string;
  reference: string | null;
  payerName: string;
  kind: PaymentKind;
  kindLabel: string;
  isOverpayment: boolean;
  notes: string | null;
  feeTotalCents: number;
  paidToDateCents: number;
  balanceCents: number;
  issuedByName: string | null;
  createdAt: string;
  voided: boolean;
  voidedAt: string | null;
  voidReason: string | null;
  voidedByName: string | null;
}

export interface StatementLine extends Receipt {
  runningPaidCents: number;
  runningBalanceCents: number;
  /** Prints with the issuer's signature. */
  signed?: boolean;
  /** An earlier receipt its issuer signed later: when. */
  signedLaterAt?: string | null;
  /** The caller issued it, has a signature on file, and it is live and unsigned. */
  canSign?: boolean;
}

export interface Statement {
  hasFee: boolean;
  currency: string | null;
  feeCents: number;
  vatRate: string;
  vatCents: number;
  totalCents: number;
  paidCents: number;
  balanceCents: number;
  inCredit: boolean;
  settled: boolean;
  liveReceipts: number;
  lines: StatementLine[];
}

export interface JobAccount {
  job: { id: number; name: string; srNo: string | null; clientName: string | null; designation: string | null };
  fee: JobFee | null;
  statement: Statement;
}

export interface PaymentOptions {
  currencies: string[];
  methods: Record<PaymentMethod, string>;
  kinds: Record<PaymentKind, string>;
}

export interface FeeInput { currency: string; fee: string; vatRate: string; vatNumber?: string; description?: string }
export interface PaymentInput {
  amount: string;
  receivedOn: string;
  method: PaymentMethod;
  reference?: string;
  payerName: string;
  kind: PaymentKind;
  notes?: string;
  allowOverpayment?: boolean;
}

export async function fetchOptions(): Promise<PaymentOptions> {
  const { data } = await api.get('/payments/options');
  return data;
}

export async function fetchJobs(): Promise<JobSummary[]> {
  const { data } = await api.get('/payments/jobs');
  return data.data;
}

export async function fetchAccount(projectId: number): Promise<JobAccount> {
  const { data } = await api.get(`/payments/jobs/${projectId}`);
  return data;
}

export async function saveFee(projectId: number, fee: FeeInput): Promise<JobFee> {
  const { data } = await api.put(`/payments/jobs/${projectId}/fee`, fee);
  return data.fee;
}

export async function recordPayment(projectId: number, payment: PaymentInput): Promise<Receipt> {
  const { data } = await api.post(`/payments/jobs/${projectId}/receipts`, payment);
  return data.receipt;
}

export async function voidReceipt(projectId: number, receiptId: number, reason: string): Promise<Receipt> {
  const { data } = await api.post(`/payments/jobs/${projectId}/receipts/${receiptId}/void`, { reason });
  return data.receipt;
}

/** A receipt's or the statement's PDF as a Blob (through the authenticated client). */
/** Signs an earlier receipt with the issuer's signature; recorded with the date and never undone. */
export async function signReceipt(projectId: number, receiptId: number): Promise<Receipt> {
  const { data } = await api.post(`/payments/jobs/${projectId}/receipts/${receiptId}/sign`);
  return data.receipt;
}

export async function fetchReceiptPdf(projectId: number, receiptId: number): Promise<Blob> {
  const { data } = await api.get(`/payments/jobs/${projectId}/receipts/${receiptId}/pdf`, { responseType: 'blob' });
  return data;
}

export async function fetchStatementPdf(projectId: number): Promise<Blob> {
  const { data } = await api.get(`/payments/jobs/${projectId}/statement/pdf`, { responseType: 'blob' });
  return data;
}

/** "USD 1,250.00"; the same rule as the backend's formatMoney. */
export function formatMoney(cents: number | null | undefined, currency = ''): string {
  if (cents == null) return '-';
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}${currency ? `${currency} ` : ''}${whole}.${String(abs % 100).padStart(2, '0')}`;
}

/** The message a refused request carries, for display. */
export function errorMessage(e: unknown): string {
  const err = e as { response?: { data?: { error?: string; message?: string } }; message?: string };
  return err?.response?.data?.error ?? err?.response?.data?.message ?? err?.message ?? 'Something went wrong';
}
