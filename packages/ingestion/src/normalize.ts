import type { Currency, RevenueIngestion, RevenueVector, ProcessorId } from '@proofflow/shared';

/**
 * A single processor-side transaction normalized to a common shape.
 * `amount_minor` is in the processor's smallest unit (paise, kobo, cents).
 */
export interface NormalizedTx {
  id: string;
  amount_minor: bigint;
  currency: Currency;
  /** Successful capture timestamp (ms epoch). */
  captured_at_ms: number;
}

/** Minor-unit divisor for each currency (10^decimals). */
const MINOR_PER_UNIT: Record<Currency, bigint> = {
  USD: 100n,
  INR: 100n,
  NGN: 100n,
  BRL: 100n,
  KES: 100n,
};

/**
 * Conservative fallback FX rates (currency -> USD). Real builds should fetch
 * live rates from a paid feed; we cache the result alongside the ingestion
 * so the score is reproducible.
 */
const FALLBACK_FX_TO_USD: Record<Currency, number> = {
  USD: 1.0,
  INR: 0.012,
  NGN: 0.00065,
  BRL: 0.18,
  KES: 0.0073,
};

export interface BucketOptions {
  now?: Date;
  fx?: Partial<Record<Currency, number>>;
}

/**
 * Bucket a flat array of normalized transactions into a 12-month revenue
 * vector in USD cents (most recent month at index 11). Transactions outside
 * the 12-month window are dropped.
 */
export function bucketTo12Months(
  txs: readonly NormalizedTx[],
  options: BucketOptions = {},
): { vector: RevenueVector; monthsActive: number; perCurrencyTotals: Partial<Record<Currency, bigint>>; fxUsed: Partial<Record<Currency, number>> } {
  const now = options.now ?? new Date();
  const fxUsed: Partial<Record<Currency, number>> = { ...FALLBACK_FX_TO_USD, ...options.fx };

  const vec: bigint[] = Array.from({ length: 12 }, () => 0n);
  const perCurrency: Partial<Record<Currency, bigint>> = {};
  const monthBuckets = new Set<number>();

  // index 11 = the month containing `now`, index 0 = 11 months earlier.
  const baseYear = now.getUTCFullYear();
  const baseMonth = now.getUTCMonth(); // 0..11

  for (const tx of txs) {
    if (tx.amount_minor <= 0n) continue;
    const d = new Date(tx.captured_at_ms);
    const monthsBack =
      (baseYear - d.getUTCFullYear()) * 12 + (baseMonth - d.getUTCMonth());
    if (monthsBack < 0 || monthsBack >= 12) continue;
    const idx = 11 - monthsBack;

    const minorPerUnit = MINOR_PER_UNIT[tx.currency];
    const fx = fxUsed[tx.currency] ?? 1;
    // amount_in_usd_cents = amount_minor / minor_per_unit * fx * 100
    // We avoid floating math on bigint by going through Number for the FX
    // conversion (acceptable: tx amounts are bounded). Round half-up.
    const units = Number(tx.amount_minor) / Number(minorPerUnit);
    const usd = units * fx;
    const usdCents = BigInt(Math.round(usd * 100));
    if (usdCents > 0n) {
      vec[idx] = (vec[idx] ?? 0n) + usdCents;
      monthBuckets.add(idx);
    }
    perCurrency[tx.currency] = (perCurrency[tx.currency] ?? 0n) + tx.amount_minor;
  }

  const vector: RevenueVector = vec as unknown as RevenueVector;
  return {
    vector,
    monthsActive: monthBuckets.size,
    perCurrencyTotals: perCurrency,
    fxUsed,
  };
}

export function buildIngestion(args: {
  processor: ProcessorId;
  merchantId: string;
  txs: readonly NormalizedTx[];
  fx?: Partial<Record<Currency, number>>;
  now?: Date;
}): RevenueIngestion {
  const now = args.now ?? new Date();
  const { vector, monthsActive, perCurrencyTotals, fxUsed } = bucketTo12Months(args.txs, {
    now,
    fx: args.fx,
  });

  const windowEnd = endOfMonthUTC(now);
  const windowStart = monthsAgoUTC(windowEnd, 11);

  return {
    processor: args.processor,
    merchantId: args.merchantId,
    monthlyUsdCents: vector,
    monthsActive,
    windowStartIso: windowStart.toISOString(),
    windowEndIso: windowEnd.toISOString(),
    rawCurrencyTotals: perCurrencyTotals,
    fxRatesUsed: fxUsed,
    pulledAt: now.toISOString(),
  };
}

function endOfMonthUTC(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 23, 59, 59, 999));
}

function monthsAgoUTC(d: Date, n: number): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - n, 1, 0, 0, 0, 0));
}
