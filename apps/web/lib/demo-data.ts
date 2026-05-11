import type { RevenueVector } from '@proofflow/shared';

/**
 * Stable, plausibly-realistic 12-month revenue series for a Razorpay merchant in
 * India running ~₹4 lakh/month. Used by the demo path so the score is always
 * deterministic for the judges.
 */
export const DEMO_REVENUE_USD_CENTS: RevenueVector = [
  440_000n, 460_000n, 470_000n, 450_000n, 480_000n, 490_000n,
  500_000n, 510_000n, 495_000n, 520_000n, 530_000n, 540_000n,
];

/** "Best case" demo for high-growth merchant. */
export const HIGH_GROWTH_USD_CENTS: RevenueVector = [
  100_000n, 120_000n, 150_000n, 180_000n, 220_000n, 260_000n,
  320_000n, 400_000n, 500_000n, 620_000n, 760_000n, 940_000n,
];
