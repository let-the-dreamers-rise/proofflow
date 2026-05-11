import { describe, it, expect } from 'vitest';
import { bucketTo12Months, buildIngestion, type NormalizedTx } from '../normalize';

const NOW = new Date('2026-05-10T00:00:00Z');

describe('bucketTo12Months', () => {
  it('puts the most recent month into index 11', () => {
    const txs: NormalizedTx[] = [
      {
        id: '1',
        amount_minor: 10_000n, // $100.00
        currency: 'USD',
        captured_at_ms: Date.parse('2026-05-01T12:00:00Z'),
      },
    ];
    const out = bucketTo12Months(txs, { now: NOW });
    expect(out.vector[11]).toBe(10_000n);
    expect(out.monthsActive).toBe(1);
  });

  it('drops transactions older than 12 months', () => {
    const txs: NormalizedTx[] = [
      {
        id: 'old',
        amount_minor: 10_000n,
        currency: 'USD',
        captured_at_ms: Date.parse('2024-12-01T00:00:00Z'),
      },
      {
        id: 'new',
        amount_minor: 5_000n,
        currency: 'USD',
        captured_at_ms: Date.parse('2026-04-15T00:00:00Z'),
      },
    ];
    const out = bucketTo12Months(txs, { now: NOW });
    const total = out.vector.reduce((a, b) => a + b, 0n);
    expect(total).toBe(5_000n);
    expect(out.monthsActive).toBe(1);
  });

  it('converts INR paise to USD cents using fallback FX', () => {
    const txs: NormalizedTx[] = [
      {
        id: 'inr',
        amount_minor: 100_000n, // ₹1000.00 in paise
        currency: 'INR',
        captured_at_ms: Date.parse('2026-05-01T12:00:00Z'),
      },
    ];
    const out = bucketTo12Months(txs, { now: NOW });
    // 1000 INR * 0.012 = 12 USD = 1200 cents
    expect(out.vector[11]).toBeGreaterThanOrEqual(1100n);
    expect(out.vector[11]).toBeLessThanOrEqual(1300n);
  });

  it('builds a stable ingestion record', () => {
    const txs: NormalizedTx[] = [
      {
        id: 'a',
        amount_minor: 50_000n,
        currency: 'USD',
        captured_at_ms: Date.parse('2026-04-15T00:00:00Z'),
      },
    ];
    const ingestion = buildIngestion({
      processor: 'csv',
      merchantId: 'demo',
      txs,
      now: NOW,
    });
    expect(ingestion.processor).toBe('csv');
    expect(ingestion.monthlyUsdCents.length).toBe(12);
    expect(ingestion.monthsActive).toBeGreaterThan(0);
  });
});
