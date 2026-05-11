/**
 * Webhook dispatcher.
 *
 * `emitEvent(type, payload)` enqueues a delivery row per matching subscription.
 * `runDeliveryLoop()` polls pending deliveries and POSTs them with an
 * HMAC-SHA256 signature in `X-ProofFlow-Signature`.
 *
 * Retry policy: exponential backoff, max 8 attempts (~17 min total). After
 * the cap a delivery is marked permanently failed with `last_error` set.
 */
import { createHmac } from 'node:crypto';
import { eq, and, isNull, lte, sql } from 'drizzle-orm';
import { db } from '../db/client';
import * as schema from '../db/schema';

export type WebhookEvent =
  | 'decision.recorded'
  | 'attestation.revoked'
  | 'line.drawn'
  | 'line.repaid';

export interface WebhookPayload {
  type: WebhookEvent;
  created_at: string;
  data: Record<string, unknown>;
}

const MAX_ATTEMPTS = 8;

export async function emitEvent(
  type: WebhookEvent,
  data: Record<string, unknown>,
): Promise<void> {
  const subs = await db
    .select()
    .from(schema.webhookSubscriptions)
    .where(eq(schema.webhookSubscriptions.active, true));
  const matching = subs.filter((s) => Array.isArray(s.events) && (s.events as string[]).includes(type));
  if (matching.length === 0) return;
  const created_at = new Date().toISOString();
  await db.insert(schema.webhookDeliveries).values(
    matching.map((s) => ({
      subscriptionId: s.id,
      eventType: type,
      payload: { type, created_at, data } satisfies WebhookPayload,
    })),
  );
}

async function deliverOnce(
  delivery: schema.WebhookDelivery,
  sub: schema.WebhookSubscription,
): Promise<void> {
  const body = JSON.stringify(delivery.payload);
  const signature = createHmac('sha256', sub.signingSecret).update(body).digest('hex');
  const res = await fetch(sub.endpointUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-proofflow-event': delivery.eventType,
      'x-proofflow-delivery': delivery.id,
      'x-proofflow-signature': `sha256=${signature}`,
      'user-agent': 'ProofFlow/1.0 webhook',
    },
    body,
    signal: AbortSignal.timeout(5_000),
  });
  if (res.status >= 200 && res.status < 300) {
    await db
      .update(schema.webhookDeliveries)
      .set({ deliveredAt: new Date(), lastError: null })
      .where(eq(schema.webhookDeliveries.id, delivery.id));
    return;
  }
  throw new Error(`HTTP ${res.status}`);
}

function backoffMs(attempts: number): number {
  // 5s, 15s, 45s, 2m, 5m, 10m, 20m, 30m
  const ladder = [5, 15, 45, 120, 300, 600, 1_200, 1_800];
  return (ladder[Math.min(attempts, ladder.length - 1)] ?? 1_800) * 1_000;
}

export async function runDeliveryLoopOnce(now: Date = new Date()): Promise<number> {
  const pending = await db
    .select()
    .from(schema.webhookDeliveries)
    .where(
      and(
        isNull(schema.webhookDeliveries.deliveredAt),
        lte(schema.webhookDeliveries.nextAttemptAt, now),
        sql`${schema.webhookDeliveries.attempts} < ${MAX_ATTEMPTS}`,
      ),
    )
    .limit(50);
  let processed = 0;
  for (const d of pending) {
    const subRows = await db
      .select()
      .from(schema.webhookSubscriptions)
      .where(eq(schema.webhookSubscriptions.id, d.subscriptionId))
      .limit(1);
    const sub = subRows[0];
    if (!sub || !sub.active) continue;
    try {
      await deliverOnce(d, sub);
      processed++;
    } catch (err) {
      const attempts = d.attempts + 1;
      await db
        .update(schema.webhookDeliveries)
        .set({
          attempts,
          lastError: String(err).slice(0, 1024),
          nextAttemptAt: new Date(now.getTime() + backoffMs(attempts)),
        })
        .where(eq(schema.webhookDeliveries.id, d.id));
    }
  }
  return processed;
}

export function startDeliveryLoop(intervalMs = 3_000): () => void {
  let alive = true;
  (async () => {
    while (alive) {
      try {
        await runDeliveryLoopOnce();
      } catch (err) {
        console.error('webhook delivery loop error', err);
      }
      await new Promise((r) => setTimeout(r, intervalMs));
    }
  })();
  return () => {
    alive = false;
  };
}
