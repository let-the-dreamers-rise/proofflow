/**
 * CSV fallback ingestion. Used by merchants who cannot or do not want to
 * connect via OAuth (e.g. demo flow, or if their PSP isn't supported).
 *
 * Expected columns (case-insensitive):
 *   amount, currency, captured_at (ISO 8601 or unix seconds)
 */
import Papa from 'papaparse';
import type { NormalizedTx } from './normalize';
import { buildIngestion } from './normalize';
import type { Currency, RevenueIngestion } from '@proofflow/shared';

export function parseCsv(text: string): NormalizedTx[] {
  const result = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim().toLowerCase(),
  });
  if (result.errors.length) {
    throw new Error(`CSV parse error: ${result.errors[0]?.message}`);
  }

  return result.data.map((row, i) => {
    const amountStr = row.amount ?? row.amount_minor ?? '';
    const currency = ((row.currency ?? 'USD').toUpperCase() as Currency) ?? 'USD';
    const captured = row.captured_at ?? row.date ?? row.timestamp ?? '';

    if (!amountStr) throw new Error(`row ${i}: missing amount`);
    if (!captured) throw new Error(`row ${i}: missing captured_at`);

    // Normalize amount: accept either major units ("123.45") or minor.
    const num = Number(amountStr);
    if (Number.isNaN(num)) throw new Error(`row ${i}: amount NaN`);
    const isMajor = String(amountStr).includes('.');
    const amount_minor = BigInt(Math.round(isMajor ? num * 100 : num));

    const captured_at_ms = /^\d+$/.test(captured)
      ? Number(captured) * (captured.length <= 10 ? 1000 : 1)
      : Date.parse(captured);
    if (Number.isNaN(captured_at_ms)) throw new Error(`row ${i}: captured_at parse failed`);

    return {
      id: row.id ?? `csv-${i}`,
      amount_minor,
      currency,
      captured_at_ms,
    } satisfies NormalizedTx;
  });
}

export function ingestCsv(args: {
  merchantId: string;
  csv: string;
  now?: Date;
  fx?: Partial<Record<Currency, number>>;
}): RevenueIngestion {
  const txs = parseCsv(args.csv);
  return buildIngestion({
    processor: 'csv',
    merchantId: args.merchantId,
    txs,
    now: args.now,
    fx: args.fx,
  });
}
