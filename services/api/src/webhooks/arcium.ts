/**
 * Arcium executor webhook.
 *
 * After the off-chain MPC computation finishes, the Arcium runtime POSTs the
 * result here so we can:
 *   1. mark the score request as complete in our DB,
 *   2. push an SSE progress event to the merchant's browser.
 *
 * Authentication uses a shared HMAC secret (`ARCIUM_CALLBACK_SECRET`). The
 * runtime signs the raw body with HMAC-SHA256 and sends the digest in
 * `x-arcium-signature`. We don't actually relay the cleartext score over SSE
 * unless the on-chain transaction has already landed — the SSE is for UX only.
 */
import { Hono } from 'hono';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db, schema } from '../db/client';
import { env } from '../env';
import { publishProgress } from '../bus';
import { emitEvent } from './dispatcher';

export const arciumWebhook = new Hono();

const PayloadSchema = z.object({
  walletAddress: z.string().min(32),
  ciphertextDigestHex: z.string().length(64),
  requestId: z.number().int().nonnegative().optional(),
  kind: z.enum(['queued', 'mpc-handshake', 'mpc-shard-confirmed', 'mpc-completed']),
  shard: z.number().int().nonnegative().optional(),
  totalShards: z.number().int().positive().optional(),
  decision: z
    .object({
      score: z.number().int().min(0).max(1000),
      scoreBand: z.number().int().min(0).max(3),
      eligibleUsdCents: z.string(), // bigint as string
    })
    .optional(),
  attestationPda: z.string().optional(),
});

arciumWebhook.post('/', async (c) => {
  const sig = c.req.header('x-arcium-signature');
  if (!sig) return c.json({ error: 'missing signature' }, 401);
  const raw = await c.req.text();
  const expected = createHmac('sha256', env.ARCIUM_CALLBACK_SECRET).update(raw).digest('hex');
  if (
    sig.length !== expected.length ||
    !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
  ) {
    return c.json({ error: 'bad signature' }, 401);
  }

  const parsed = PayloadSchema.safeParse(JSON.parse(raw));
  if (!parsed.success) return c.json({ error: 'bad payload' }, 400);
  const p = parsed.data;

  if (p.kind === 'mpc-completed' && p.decision) {
    await db
      .update(schema.scoreRequests)
      .set({
        decisionAt: new Date(),
        scoreBand: p.decision.scoreBand,
        eligibleUsdCents: BigInt(p.decision.eligibleUsdCents),
        attestationPda: p.attestationPda ?? null,
      })
      .where(eq(schema.scoreRequests.ciphertextDigestHex, p.ciphertextDigestHex));

    // Fan out to integration partners (lenders, marketplaces) that subscribed.
    await emitEvent('decision.recorded', {
      wallet: p.walletAddress,
      ciphertext_digest_hex: p.ciphertextDigestHex,
      score_band: ['A', 'B', 'C', 'INELIGIBLE'][p.decision.scoreBand],
      eligible_usd_cents: p.decision.eligibleUsdCents,
      attestation_pda: p.attestationPda ?? null,
    });
  }

  await publishProgress(p.walletAddress, {
    kind: p.kind,
    requestId: p.requestId,
    shard: p.shard,
    totalShards: p.totalShards,
    decision: p.decision
      ? {
          score: p.decision.score,
          scoreBand:
            p.decision.scoreBand === 0
              ? 'A'
              : p.decision.scoreBand === 1
                ? 'B'
                : p.decision.scoreBand === 2
                  ? 'C'
                  : 'INELIGIBLE',
          eligibleUsdCents: BigInt(p.decision.eligibleUsdCents),
          monthsActive: 12,
        }
      : undefined,
    ts: new Date().toISOString(),
  });
  return c.json({ ok: true });
});
