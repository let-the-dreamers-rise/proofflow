/**
 * Cross-package types for ProofFlow.
 */

export type Currency = 'USD' | 'INR' | 'NGN' | 'BRL' | 'KES';

export type ProcessorId = 'razorpay' | 'paystack' | 'mercadopago' | 'csv';

export interface MerchantProfile {
  id: string;
  legalName?: string;
  country?: string;
  processor: ProcessorId;
  processorMerchantId?: string;
  walletAddress: string;
  createdAt: string;
}

/** 12-month vector of revenue, oldest first, in USD cents. */
export type RevenueVector = readonly [
  bigint, bigint, bigint, bigint, bigint, bigint,
  bigint, bigint, bigint, bigint, bigint, bigint,
];

export interface RevenueIngestion {
  processor: ProcessorId;
  merchantId: string;
  monthlyUsdCents: RevenueVector;
  monthsActive: number;
  windowStartIso: string;
  windowEndIso: string;
  rawCurrencyTotals: Partial<Record<Currency, bigint>>;
  fxRatesUsed: Partial<Record<Currency, number>>;
  pulledAt: string;
}

export type ScoreBand = 'A' | 'B' | 'C' | 'INELIGIBLE';

export interface CreditDecision {
  score: number;
  scoreBand: ScoreBand;
  eligibleUsdCents: bigint;
  monthsActive: number;
}

export interface AttestationRecord {
  attestationPda: string;
  schemaPda: string;
  credentialPda: string;
  scoreBand: ScoreBand;
  eligibleUsdCents: bigint;
  issuedAt: number;
  expiresAt: number;
  circuitHash: string;
}

export interface CreditLineSnapshot {
  merchant: string;
  pool: string;
  scoreBand: ScoreBand | null;
  eligibleUsdCents: bigint;
  drawnUsdCents: bigint;
  interestAccruedUsdCents: bigint;
  repaidUsdCents: bigint;
  attestation: AttestationRecord | null;
  status: 'pending' | 'scored' | 'active' | 'ineligible' | 'closed';
}

export const SCORE_BANDS: readonly ScoreBand[] = ['A', 'B', 'C', 'INELIGIBLE'];

export function bandFromU8(b: number): ScoreBand {
  return SCORE_BANDS[b] ?? 'INELIGIBLE';
}

export function bandToU8(b: ScoreBand): number {
  const i = SCORE_BANDS.indexOf(b);
  return i < 0 ? 3 : i;
}

export function centsToUsd(cents: bigint | number): string {
  const n = typeof cents === 'bigint' ? Number(cents) : cents;
  return (n / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

export interface SseProgressEvent {
  kind:
    | 'queued'
    | 'mpc-handshake'
    | 'mpc-shard-confirmed'
    | 'mpc-completed'
    | 'attestation-issued'
    | 'error';
  requestId?: number;
  shard?: number;
  totalShards?: number;
  message?: string;
  decision?: CreditDecision;
  attestation?: AttestationRecord;
  ts: string;
}
