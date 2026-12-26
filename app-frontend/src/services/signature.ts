import api from '@/services/api';

/**
 * The signed-in surveyor's electronic signature. It signs PAYMENT RECEIPTS ONLY (backend migration 114):
 * never diagrams, working plans, General Plans or the Surveyor-General's certificates.
 */
export interface Signature { dataUrl: string; width: number; height: number; consentedAt: string; signingSince: string }

export async function fetchSignature(): Promise<Signature | null> {
  const { data } = await api.get('/surveyors/me/signature');
  return data.signature ?? null;
}

/** consent: the surveyor confirmed this is their signature and that it may sign their receipts. */
export async function saveSignature(dataUrl: string, consent: boolean): Promise<Signature> {
  const { data } = await api.put('/surveyors/me/signature', { dataUrl, consent });
  return data.signature;
}

export async function removeSignature(): Promise<void> {
  await api.delete('/surveyors/me/signature');
}
