<template>
  <div class="payments max-w-6xl">
    <div class="mb-6">
      <h1 class="text-2xl font-bold text-gray-900">Payments &amp; receipts</h1>
      <p class="mt-1 text-sm text-gray-600">
        Record the agreed fee for each job and every payment received against it. Each payment is issued a
        numbered receipt on your letterhead showing the fee, what has been paid to date and the balance.
        A receipt is never deleted or changed: a wrong one is voided with a reason and keeps its number.
      </p>
    </div>

    <p v-if="error" class="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">{{ error }}</p>
    <p v-if="notice" class="mb-4 rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-800" role="status">{{ notice }}</p>

    <div class="bg-white rounded-lg shadow-md p-4 mb-6 flex flex-wrap items-end gap-3">
      <div class="flex-1 min-w-[16rem]">
        <label class="block text-sm font-medium text-gray-700" for="pay-job">Job</label>
        <select id="pay-job" v-model.number="projectId" class="mt-1 w-full rounded-md border border-gray-300 px-3 py-2" @change="open">
          <option :value="null" disabled>Choose a survey project</option>
          <option v-for="j in store.jobs" :key="j.id" :value="j.id">
            {{ j.name }}{{ j.srNo ? ` (S.R. ${j.srNo})` : '' }}{{ j.balanceCents != null ? ` - balance ${money(j.balanceCents, j.currency)}` : '' }}
          </option>
        </select>
      </div>
      <button v-if="acct" type="button" class="rounded-md border border-gray-300 px-4 py-2 text-sm" @click="statementPdf(false)">View statement</button>
      <button v-if="acct" type="button" class="rounded-md border border-gray-300 px-4 py-2 text-sm" @click="statementPdf(true)">Download statement</button>
    </div>

    <!-- The surveyor's electronic signature: receipts only. -->
    <section class="bg-white rounded-lg shadow-md p-4 mb-6" aria-labelledby="sig-heading">
      <h2 id="sig-heading" class="font-semibold text-gray-900">Your signature on receipts</h2>
      <p class="mt-1 text-sm text-gray-600">
        Upload an image of your signature to sign the payment receipts you issue. It is used on payment receipts
        only: never on diagrams, working plans, General Plans or any certificate for the Surveyor-General, which
        you sign by hand. Void receipts are never signed. A receipt issued before you added it stays unsigned
        unless you sign it with its Sign button; it then also states the date it was signed.
      </p>
      <div class="mt-3 flex flex-wrap items-center gap-4">
        <div class="h-20 w-64 rounded-md border border-dashed border-gray-300 flex items-center justify-center bg-white">
          <img v-if="signature" :src="signature.dataUrl" alt="Your signature" class="max-h-16 max-w-[15rem]" />
          <span v-else class="text-sm text-gray-500">No signature on file</span>
        </div>
        <div class="flex flex-col gap-2 text-sm">
          <label class="flex items-start gap-2 max-w-md">
            <input v-model="sigConsent" type="checkbox" class="mt-1" />
            <span>This is my own signature, and I authorise SurveyPro to place it on the payment receipts I issue.</span>
          </label>
          <div class="flex gap-2">
            <label class="rounded-md bg-gray-800 px-3 py-2 text-white" :class="sigConsent && !sigBusy ? 'cursor-pointer hover:bg-gray-900' : 'opacity-50 cursor-not-allowed'">
              {{ sigBusy ? 'Preparing...' : signature ? 'Replace signature' : 'Upload signature' }}
              <input type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" :disabled="!sigConsent || sigBusy" @change="uploadSignature" />
            </label>
            <button v-if="signature" type="button" :disabled="sigBusy" class="rounded-md border border-red-200 px-3 py-2 text-red-700 hover:bg-red-50 disabled:opacity-50" @click="deleteSignature">
              Remove
            </button>
          </div>
          <span class="text-xs text-gray-500">Sign in dark ink on plain white paper and scan or photograph it; the paper is made transparent.</span>
        </div>
      </div>
    </section>

    <div v-if="store.loading && !acct" class="py-8 text-center text-gray-600">Loading...</div>

    <template v-if="acct">
      <!-- Summary -->
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <div class="bg-white rounded-lg shadow-md p-4">
          <div class="text-xs uppercase text-gray-500">Total fee</div>
          <div class="text-xl font-semibold">{{ st.hasFee ? money(st.totalCents, cur) : 'not set' }}</div>
          <div v-if="st.vatCents" class="text-xs text-gray-500">{{ money(st.feeCents, cur) }} + VAT {{ Number(st.vatRate) }}% {{ money(st.vatCents, cur) }}</div>
        </div>
        <div class="bg-white rounded-lg shadow-md p-4">
          <div class="text-xs uppercase text-gray-500">Paid to date</div>
          <div class="text-xl font-semibold">{{ money(st.paidCents, cur) }}</div>
          <div class="text-xs text-gray-500">{{ st.liveReceipts }} receipt{{ st.liveReceipts === 1 ? '' : 's' }}</div>
        </div>
        <div class="bg-white rounded-lg shadow-md p-4">
          <div class="text-xs uppercase text-gray-500">{{ st.inCredit ? 'Credit held' : 'Balance outstanding' }}</div>
          <div class="text-xl font-semibold" :class="st.inCredit ? 'text-blue-700' : st.balanceCents > 0 ? 'text-amber-700' : 'text-green-700'">
            {{ st.hasFee ? money(Math.abs(st.balanceCents), cur) : '-' }}
          </div>
          <div v-if="st.settled && !st.inCredit" class="text-xs text-green-700">Paid in full</div>
        </div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        <!-- Fee -->
        <form class="bg-white rounded-lg shadow-md p-4" @submit.prevent="saveFee">
          <h2 class="font-semibold text-gray-900 mb-3">Agreed fee</h2>
          <div class="grid grid-cols-2 gap-3">
            <label class="text-sm text-gray-700">Currency
              <select v-model="fee.currency" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5" :disabled="hasReceipts">
                <option v-for="c in store.options?.currencies ?? []" :key="c" :value="c">{{ c }}</option>
              </select>
            </label>
            <label class="text-sm text-gray-700">Fee (before VAT)
              <input v-model="fee.fee" inputmode="decimal" required class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5" placeholder="1000.00" />
            </label>
            <label class="text-sm text-gray-700">VAT rate %
              <input v-model="fee.vatRate" inputmode="decimal" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5" placeholder="0" />
            </label>
            <label class="text-sm text-gray-700">VAT registration no.
              <input v-model="fee.vatNumber" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5" />
            </label>
            <label class="col-span-2 text-sm text-gray-700">Description (quote reference, scope)
              <input v-model="fee.description" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5" />
            </label>
          </div>
          <p v-if="hasReceipts" class="mt-2 text-xs text-gray-500">Receipts have been issued, so the currency is fixed and the fee cannot fall below what has been paid.</p>
          <button type="submit" :disabled="busy" class="mt-3 rounded-md bg-blue-600 px-4 py-2 text-white disabled:opacity-50">
            {{ acct.fee ? 'Update fee' : 'Set fee' }}
          </button>
        </form>

        <!-- Record a payment -->
        <form class="bg-white rounded-lg shadow-md p-4" @submit.prevent="record">
          <h2 class="font-semibold text-gray-900 mb-3">Record a payment</h2>
          <p v-if="!acct.fee" class="text-sm text-amber-700">Set the agreed fee first: each receipt shows the fee and the balance.</p>
          <fieldset :disabled="!acct.fee || busy" class="grid grid-cols-2 gap-3">
            <label class="text-sm text-gray-700">Date received
              <input v-model="pay.receivedOn" type="date" :max="todayIso" required class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5" />
            </label>
            <label class="text-sm text-gray-700">Amount ({{ cur }})
              <input v-model="pay.amount" inputmode="decimal" required class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5" placeholder="0.00" />
            </label>
            <label class="text-sm text-gray-700">Kind
              <select v-model="pay.kind" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5">
                <option v-for="(label, k) in store.options?.kinds ?? {}" :key="k" :value="k" :disabled="k === 'deposit' && st.liveReceipts > 0">{{ label }}</option>
              </select>
            </label>
            <label class="text-sm text-gray-700">Method
              <select v-model="pay.method" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5">
                <option v-for="(label, m) in store.options?.methods ?? {}" :key="m" :value="m">{{ label }}</option>
              </select>
            </label>
            <label class="text-sm text-gray-700">Reference{{ needsReference ? ' (required)' : '' }}
              <input v-model="pay.reference" :required="needsReference" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5" placeholder="transaction / cheque no." />
            </label>
            <label class="text-sm text-gray-700">Received from
              <input v-model="pay.payerName" required class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5" />
            </label>
            <label class="col-span-2 text-sm text-gray-700">Notes
              <input v-model="pay.notes" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5" />
            </label>
            <label v-if="overBalance" class="col-span-2 flex items-start gap-2 text-sm text-amber-800">
              <input v-model="pay.allowOverpayment" type="checkbox" class="mt-1" />
              <span>This is more than the balance outstanding ({{ money(st.balanceCents, cur) }}). Accept it as an overpayment and hold the difference as a credit.</span>
            </label>
          </fieldset>
          <div class="mt-3 flex flex-wrap gap-2">
            <button type="submit" :disabled="!acct.fee || busy" class="rounded-md bg-blue-600 px-4 py-2 text-white disabled:opacity-50">Issue receipt</button>
            <button v-if="acct.fee && st.balanceCents > 0" type="button" class="rounded-md border border-gray-300 px-3 py-2 text-sm" @click="fillBalance">
              Pay the balance ({{ money(st.balanceCents, cur) }})
            </button>
          </div>
        </form>
      </div>

      <!-- History -->
      <div class="bg-white rounded-lg shadow-md p-4">
        <h2 class="font-semibold text-gray-900 mb-3">Receipts</h2>
        <p v-if="!st.lines.length" class="text-sm text-gray-600">No payments received yet.</p>
        <div v-else class="overflow-x-auto">
          <table class="min-w-full text-sm">
            <thead class="text-left text-gray-600 border-b">
              <tr>
                <th class="py-2 pr-3">No.</th><th class="pr-3">Date</th><th class="pr-3">Kind</th><th class="pr-3">Method</th>
                <th class="pr-3">Reference</th><th class="pr-3">From</th><th class="pr-3 text-right">Amount</th>
                <th class="pr-3 text-right">Balance after</th><th class="pr-3"></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in st.lines" :key="r.id" class="border-b align-top" :class="r.voided ? 'text-gray-400' : ''">
                <td class="py-2 pr-3 font-mono">{{ r.number }}</td>
                <td class="pr-3 whitespace-nowrap">{{ r.receivedOn }}</td>
                <td class="pr-3 min-w-[9rem]">
                  {{ r.kindLabel }}
                  <span v-if="r.isOverpayment" class="ml-1 rounded bg-blue-100 px-1 text-xs text-blue-800">overpayment</span>
                  <div v-if="r.voided" class="text-xs text-red-700">VOID: {{ r.voidReason }}</div>
                  <div v-else-if="r.signedLaterAt" class="text-xs text-gray-500">signed {{ String(r.signedLaterAt).slice(0, 10) }}</div>
                  <div v-else-if="r.signed" class="text-xs text-gray-500">signed</div>
                </td>
                <td class="pr-3">{{ r.methodLabel }}</td>
                <td class="pr-3">{{ r.reference ?? '' }}</td>
                <td class="pr-3">{{ r.payerName }}</td>
                <td class="pr-3 text-right whitespace-nowrap" :class="r.voided ? 'line-through' : ''">{{ money(r.amountCents) }}</td>
                <td class="pr-3 text-right whitespace-nowrap">{{ money(r.runningBalanceCents) }}</td>
                <td class="pr-3 whitespace-nowrap">
                  <button type="button" class="text-blue-700 underline mr-2" @click="receiptPdf(r.id, r.number, false)">View</button>
                  <button type="button" class="text-blue-700 underline mr-2" @click="receiptPdf(r.id, r.number, true)">Download</button>
                  <button v-if="r.canSign" type="button" :disabled="busy" class="text-green-700 underline mr-2 disabled:opacity-50" @click="signEarlier(r.id, r.number)">Sign</button>
                  <button v-if="!r.voided" type="button" class="text-red-700 underline" @click="startVoid(r.id, r.number)">Void</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <form v-if="voiding" class="mt-4 rounded-md border border-red-200 bg-red-50 p-3" @submit.prevent="confirmVoid">
          <label class="block text-sm font-medium text-red-900">Why is receipt {{ voiding.number }} being voided?
            <input v-model="voidReason" required class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5" placeholder="e.g. amount entered wrongly; re-issued as the next receipt" />
          </label>
          <p class="mt-1 text-xs text-red-800">It will keep its number, be marked VOID, and no longer count towards the account. This cannot be undone.</p>
          <div class="mt-2 flex gap-2">
            <button type="submit" :disabled="busy" class="rounded-md bg-red-700 px-3 py-1.5 text-white disabled:opacity-50">Void receipt</button>
            <button type="button" class="rounded-md border border-gray-300 px-3 py-1.5 text-sm" @click="voiding = null">Cancel</button>
          </div>
        </form>
      </div>
    </template>

    <!-- All jobs -->
    <details v-if="store.jobs.some((j) => j.totalCents != null)" class="mt-6 bg-white rounded-lg shadow-md p-4">
      <summary class="cursor-pointer font-semibold text-gray-900">All jobs with a fee</summary>
      <table class="mt-3 min-w-full text-sm">
        <thead class="text-left text-gray-600 border-b">
          <tr><th class="py-2 pr-3">Job</th><th class="pr-3">S.R.</th><th class="pr-3 text-right">Fee</th><th class="pr-3 text-right">Paid</th><th class="pr-3 text-right">Balance</th></tr>
        </thead>
        <tbody>
          <tr v-for="j in store.jobs.filter((x) => x.totalCents != null)" :key="j.id" class="border-b cursor-pointer hover:bg-gray-50" @click="projectId = j.id; open()">
            <td class="py-2 pr-3">{{ j.name }}</td><td class="pr-3">{{ j.srNo ?? '' }}</td>
            <td class="pr-3 text-right">{{ money(j.totalCents, j.currency) }}</td>
            <td class="pr-3 text-right">{{ money(j.paidCents, j.currency) }}</td>
            <td class="pr-3 text-right">{{ money(j.balanceCents, j.currency) }}</td>
          </tr>
        </tbody>
      </table>
    </details>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { usePaymentsStore } from '@/stores/payments';
import { fetchReceiptPdf, fetchStatementPdf, formatMoney, errorMessage } from '@/services/payments';
import type { PaymentInput, PaymentMethod, PaymentKind } from '@/services/payments';
import { fetchSignature, saveSignature, removeSignature, type Signature } from '@/services/signature';
import { prepareSignature } from '@/utils/signaturePrepare';

const store = usePaymentsStore();
const route = useRoute();
const router = useRouter();

const projectId = ref<number | null>(null);
const error = ref('');
const notice = ref('');
const busy = ref(false);

const acct = computed(() => (store.account && store.account.job.id === projectId.value ? store.account : null));
const st = computed(() => acct.value!.statement);
const cur = computed(() => acct.value?.fee?.currency ?? acct.value?.statement.currency ?? '');
const hasReceipts = computed(() => (acct.value?.statement.lines.length ?? 0) > 0);
const money = (c: number | null | undefined, currency: string | null = '') => formatMoney(c, currency ?? '');

const todayIso = (() => { const d = new Date(); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; })();

const fee = reactive({ currency: 'USD', fee: '', vatRate: '0', vatNumber: '', description: '' });
const blankPayment = (): PaymentInput => ({
  amount: '', receivedOn: todayIso, method: 'cash' as PaymentMethod, reference: '', payerName: '', kind: 'deposit' as PaymentKind, notes: '', allowOverpayment: false,
});
const pay = reactive<PaymentInput>(blankPayment());

const needsReference = computed(() => ['bank_transfer', 'mobile_money', 'cheque'].includes(pay.method));

/** Cents from what is typed, for the overpayment prompt only (the server parses and decides). */
function typedCents(s: string): number | null {
  let t = (s ?? '').replace(/\s/g, '');
  if (/^\d+,\d{1,2}$/.test(t)) t = t.replace(',', '.'); else t = t.replace(/,/g, '');
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(t);
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
}
const overBalance = computed(() => {
  const c = typedCents(pay.amount);
  return !!acct.value?.fee && c != null && c > st.value.balanceCents;
});
watch(overBalance, (v) => { if (!v) pay.allowOverpayment = false; });

function fillForms() {
  const a = acct.value;
  if (!a) return;
  const f = a.fee;
  Object.assign(fee, f
    ? { currency: f.currency, fee: (f.feeCents / 100).toFixed(2), vatRate: String(Number(f.vatRate)), vatNumber: f.vatNumber ?? '', description: f.description ?? '' }
    : { currency: store.options?.currencies[0] ?? 'USD', fee: '', vatRate: '0', vatNumber: '', description: '' });
  Object.assign(pay, blankPayment(), {
    payerName: a.job.clientName ?? '',
    kind: a.statement.liveReceipts > 0 ? 'part_payment' : 'deposit',
  });
}

async function open() {
  error.value = ''; notice.value = ''; store.account = null; voiding.value = null;
  if (projectId.value == null) return;
  if (String(route.query.project ?? '') !== String(projectId.value)) router.replace({ query: { ...route.query, project: String(projectId.value) } });
  try {
    await store.openJob(projectId.value);
    fillForms();
  } catch (e) { error.value = errorMessage(e); }
}

async function act(fn: () => Promise<unknown>, done: string) {
  error.value = ''; notice.value = ''; busy.value = true;
  try { await fn(); if (done) notice.value = done; } catch (e) { error.value = errorMessage(e); } finally { busy.value = false; }
}

/** Signs a receipt issued before the signature was on file; it then prints "Signed electronically on <date>". */
function signEarlier(id: number, number: string) {
  if (!window.confirm(`Sign receipt ${number} with your signature? It will print with your signature and "Signed electronically on" today's date. This cannot be undone.`)) return;
  return act(() => store.signOne(projectId.value!, id), `Receipt ${number} signed.`);
}

const saveFee = () => act(async () => { await store.setFee(projectId.value!, { ...fee }); fillForms(); }, 'Fee saved.');

const record = () => act(async () => {
  const r = await store.record(projectId.value!, { ...pay });
  fillForms();
  notice.value = `Receipt ${r.number} issued: ${money(r.amountCents, r.currency)}. Balance ${money(r.balanceCents, r.currency)}.`;
  await receiptPdf(r.id, r.number, false);
}, '');

function fillBalance() {
  pay.amount = (st.value.balanceCents / 100).toFixed(2);
  pay.kind = 'final';
}

const voiding = ref<{ id: number; number: string } | null>(null);
const voidReason = ref('');
function startVoid(id: number, number: string) { voiding.value = { id, number }; voidReason.value = ''; }
const confirmVoid = () => act(async () => {
  const v = voiding.value!;
  await store.voidOne(projectId.value!, v.id, voidReason.value);
  voiding.value = null;
}, 'Receipt voided.');

function showBlob(blob: Blob, filename: string, download: boolean) {
  const url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  if (download) a.download = filename; else a.target = '_blank';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function receiptPdf(id: number, number: string, download: boolean) {
  try {
    showBlob(await fetchReceiptPdf(projectId.value!, id), `Receipt_${number}.pdf`, download);
  } catch (e) { error.value = errorMessage(e); }
}
async function statementPdf(download: boolean) {
  try {
    showBlob(await fetchStatementPdf(projectId.value!), `Statement_${acct.value?.job.name ?? 'job'}.pdf`, download);
  } catch (e) { error.value = errorMessage(e); }
}

// The signature that signs this surveyor's receipts (and nothing else).
const signature = ref<Signature | null>(null);
const sigConsent = ref(false);
const sigBusy = ref(false);

async function uploadSignature(ev: Event) {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file || !sigConsent.value) return;
  sigBusy.value = true; error.value = ''; notice.value = '';
  try {
    const prepared = await prepareSignature(file);
    signature.value = await saveSignature(prepared.dataUrl, true);
    notice.value = 'Signature saved. Receipts you issue from now on will be signed with it.';
    sigConsent.value = false;
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    sigBusy.value = false;
  }
}

async function deleteSignature() {
  if (!window.confirm('Remove your signature? Receipts will print with a blank line to sign by hand.')) return;
  sigBusy.value = true; error.value = ''; notice.value = '';
  try {
    await removeSignature();
    signature.value = null;
    notice.value = 'Signature removed.';
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    sigBusy.value = false;
  }
}

onMounted(async () => {
  fetchSignature().then((s) => { signature.value = s; }).catch(() => { /* no profile yet: the section shows none */ });
  try {
    await store.loadJobs();
    const q = Number(route.query.project);
    if (Number.isInteger(q) && store.jobs.some((j) => j.id === q)) { projectId.value = q; await open(); }
  } catch (e) { error.value = errorMessage(e); }
});
</script>
