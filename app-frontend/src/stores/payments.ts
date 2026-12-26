import { defineStore } from 'pinia';
import { ref, watch } from 'vue';
import { useAuthStore } from './auth';
import * as service from '../services/payments';
import type { JobAccount, JobSummary, PaymentInput, FeeInput, PaymentOptions } from '../services/payments';

/**
 * Job fees and receipts for the Payments screen. Held in memory only and dropped when the signed-in user
 * changes, so one surveyor's accounts are never shown to another. The server is the source of every figure:
 * after each change the job's account is read again rather than worked out here.
 */
export const usePaymentsStore = defineStore('payments', () => {
  const options = ref<PaymentOptions | null>(null);
  const jobs = ref<JobSummary[]>([]);
  const account = ref<JobAccount | null>(null);
  const loading = ref(false);

  const auth = useAuthStore();
  watch(() => auth.token, () => { jobs.value = []; account.value = null; });

  async function loadJobs() {
    loading.value = true;
    try {
      const [o, j] = await Promise.all([options.value ? Promise.resolve(options.value) : service.fetchOptions(), service.fetchJobs()]);
      options.value = o;
      jobs.value = j;
    } finally {
      loading.value = false;
    }
  }

  async function openJob(projectId: number) {
    loading.value = true;
    try {
      account.value = await service.fetchAccount(projectId);
    } finally {
      loading.value = false;
    }
  }

  async function refresh(projectId: number) {
    await Promise.all([openJob(projectId), service.fetchJobs().then((j) => { jobs.value = j; })]);
  }

  async function setFee(projectId: number, fee: FeeInput) {
    await service.saveFee(projectId, fee);
    await refresh(projectId);
  }

  async function record(projectId: number, payment: PaymentInput) {
    const receipt = await service.recordPayment(projectId, payment);
    await refresh(projectId);
    return receipt;
  }

  async function voidOne(projectId: number, receiptId: number, reason: string) {
    await service.voidReceipt(projectId, receiptId, reason);
    await refresh(projectId);
  }

  async function signOne(projectId: number, receiptId: number) {
    await service.signReceipt(projectId, receiptId);
    await refresh(projectId);
  }

  return { options, jobs, account, loading, loadJobs, openJob, setFee, record, voidOne, signOne };
});
