/**
 * Razorpay revenue ingestion.
 *
 * Auth: OAuth (`Authorization: Bearer <access_token>`) with `read_only` scope.
 *  - Authorization URL: https://auth.razorpay.com/authorize
 *  - Token URL: https://auth.razorpay.com/token
 *
 * We hit `GET https://api.razorpay.com/v1/payments?from=&to=&count=100&skip=`
 * paginated until exhausted (12-month window). `payments` is the most accurate
 * proxy for revenue inflow per merchant; `transactions` is also valid but it
 * mixes payouts and adjustments which we don't want for top-line revenue.
 */
import type { NormalizedTx } from './normalize';
import { buildIngestion } from './normalize';
import type { RevenueIngestion } from '@proofflow/shared';

const API_BASE = 'https://api.razorpay.com/v1';

export interface RazorpayPayment {
  id: string;
  entity: 'payment';
  amount: number; // paise
  currency: 'INR' | 'USD' | string;
  status: 'created' | 'authorized' | 'captured' | 'refunded' | 'failed';
  captured: boolean;
  created_at: number; // unix seconds
}

export interface PullArgs {
  accessToken: string;
  merchantId: string;
  fromMs?: number;
  toMs?: number;
  fetchImpl?: typeof fetch;
}

export async function pullPayments(args: PullArgs): Promise<RazorpayPayment[]> {
  const fetchImpl = args.fetchImpl ?? fetch;
  const now = args.toMs ?? Date.now();
  const from = Math.floor((args.fromMs ?? now - 365 * 24 * 60 * 60 * 1000) / 1000);
  const to = Math.floor(now / 1000);

  const all: RazorpayPayment[] = [];
  let skip = 0;
  const PAGE = 100;

  while (true) {
    const url = `${API_BASE}/payments?from=${from}&to=${to}&count=${PAGE}&skip=${skip}`;
    const res = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${args.accessToken}` },
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Razorpay ${res.status}: ${body.slice(0, 200)}`);
    }
    const json = (await res.json()) as { items: RazorpayPayment[]; count: number };
    all.push(...json.items);
    if (!json.items || json.items.length < PAGE) break;
    skip += PAGE;
    // Razorpay caps skip at ~10000 results, plenty for SMB volume.
    if (skip >= 10_000) break;
  }
  return all.filter((p) => p.status === 'captured' || p.captured);
}

export function toNormalized(payment: RazorpayPayment): NormalizedTx {
  return {
    id: payment.id,
    amount_minor: BigInt(payment.amount),
    currency: (payment.currency === 'USD' ? 'USD' : 'INR') as 'INR' | 'USD',
    captured_at_ms: payment.created_at * 1000,
  };
}

export async function ingest(args: PullArgs): Promise<RevenueIngestion> {
  const payments = await pullPayments(args);
  return buildIngestion({
    processor: 'razorpay',
    merchantId: args.merchantId,
    txs: payments.map(toNormalized),
    now: new Date(args.toMs ?? Date.now()),
  });
}

/**
 * Build the Razorpay OAuth authorization URL.
 * Caller redirects the merchant browser to this URL; Razorpay redirects back
 * to `redirect_uri` with `?code=...` which the API server exchanges for tokens.
 */
export function buildAuthorizationUrl(args: {
  clientId: string;
  redirectUri: string;
  state: string;
  scope?: 'read_only' | 'read_write';
}): string {
  const u = new URL('https://auth.razorpay.com/authorize');
  u.searchParams.set('client_id', args.clientId);
  u.searchParams.set('redirect_uri', args.redirectUri);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('state', args.state);
  u.searchParams.set('scope', args.scope ?? 'read_only');
  return u.toString();
}

export async function exchangeCodeForToken(args: {
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
  fetchImpl?: typeof fetch;
}): Promise<{ access_token: string; refresh_token: string; expires_in: number }> {
  const fetchImpl = args.fetchImpl ?? fetch;
  const res = await fetchImpl('https://auth.razorpay.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: args.clientId,
      client_secret: args.clientSecret,
      code: args.code,
      redirect_uri: args.redirectUri,
    }).toString(),
  });
  if (!res.ok) {
    throw new Error(`Razorpay token exchange ${res.status}`);
  }
  return (await res.json()) as { access_token: string; refresh_token: string; expires_in: number };
}
