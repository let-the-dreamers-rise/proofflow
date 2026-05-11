/**
 * Paystack revenue ingestion.
 *
 * Auth: secret key (`Authorization: Bearer sk_live_...` or `sk_test_...`).
 * Endpoint: `GET https://api.paystack.co/transaction?status=success&from=&to=&perPage=100&page=`
 * Amounts are in kobo (NGN minor unit). Multi-currency merchants will see
 * `currency` other than NGN; we honour whatever the API returns.
 */
import type { NormalizedTx } from './normalize';
import { buildIngestion } from './normalize';
import type { Currency, RevenueIngestion } from '@proofflow/shared';

const API_BASE = 'https://api.paystack.co';

export interface PaystackTransaction {
  id: number;
  reference: string;
  amount: number; // kobo for NGN; subunit for whatever currency
  status: 'success' | 'failed' | 'abandoned' | string;
  paid_at: string | null;
  created_at: string;
  currency: 'NGN' | 'USD' | 'GHS' | 'ZAR' | 'KES' | string;
}

export interface PullArgs {
  secretKey: string;
  merchantId: string;
  fromMs?: number;
  toMs?: number;
  fetchImpl?: typeof fetch;
}

export async function pullTransactions(args: PullArgs): Promise<PaystackTransaction[]> {
  const fetchImpl = args.fetchImpl ?? fetch;
  const now = args.toMs ?? Date.now();
  const fromIso = new Date(args.fromMs ?? now - 365 * 24 * 60 * 60 * 1000).toISOString();
  const toIso = new Date(now).toISOString();

  const all: PaystackTransaction[] = [];
  let page = 1;
  const PER_PAGE = 100;

  while (true) {
    const url = `${API_BASE}/transaction?status=success&from=${fromIso}&to=${toIso}&perPage=${PER_PAGE}&page=${page}`;
    const res = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${args.secretKey}` },
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Paystack ${res.status}: ${body.slice(0, 200)}`);
    }
    const json = (await res.json()) as {
      data: PaystackTransaction[];
      meta: { total: number; perPage: number; page: number };
    };
    all.push(...json.data);
    if (!json.data || json.data.length < PER_PAGE) break;
    page += 1;
    if (page > 200) break; // 20k tx safety
  }
  return all;
}

export function toNormalized(tx: PaystackTransaction): NormalizedTx {
  const allowed: ReadonlySet<Currency> = new Set(['USD', 'INR', 'NGN', 'BRL', 'KES']);
  const currency: Currency = allowed.has(tx.currency as Currency)
    ? (tx.currency as Currency)
    : 'NGN';
  return {
    id: tx.reference,
    amount_minor: BigInt(tx.amount),
    currency,
    captured_at_ms: new Date(tx.paid_at ?? tx.created_at).getTime(),
  };
}

export async function ingest(args: PullArgs): Promise<RevenueIngestion> {
  const txs = await pullTransactions(args);
  return buildIngestion({
    processor: 'paystack',
    merchantId: args.merchantId,
    txs: txs.map(toNormalized),
    now: new Date(args.toMs ?? Date.now()),
  });
}
