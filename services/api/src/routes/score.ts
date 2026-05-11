/**
 * Score request bookkeeping endpoint. Called by the browser AFTER it has
 * encrypted the revenue vector locally and sent the on-chain `request_score`
 * transaction. We just record provenance so the dashboard has a request log.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db, schema } from '../db/client';
import { publishProgress } from '../bus';

export const score = new Hono();

const RecordSchema = z.object({
  walletAddress: z.string().min(32),
  merchantId: z.string().min(1),
  ciphertextDigestHex: z.string().length(64),
  nonceHex: z.string().length(32),
  txSignature: z.string(),
});

score.post('/record', async (c) => {
  const body = RecordSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ error: 'bad request' }, 400);

  await db.insert(schema.scoreRequests).values({
    merchantId: body.data.merchantId,
    walletAddress: body.data.walletAddress,
    ciphertextDigestHex: body.data.ciphertextDigestHex,
    nonceHex: body.data.nonceHex,
  });

  await publishProgress(body.data.walletAddress, {
    kind: 'queued',
    message: `Submitted to Arcium. Tx ${body.data.txSignature.slice(0, 8)}…`,
    ts: new Date().toISOString(),
  });

  return c.json({ ok: true });
});

const PullsSchema = z.object({ wallet: z.string().min(32) });

score.get('/list', async (c) => {
  const parsed = PullsSchema.safeParse({ wallet: c.req.query('wallet') });
  if (!parsed.success) return c.json({ error: 'wallet required' }, 400);
  const rows = await db
    .select()
    .from(schema.scoreRequests)
    .where(eq(schema.scoreRequests.walletAddress, parsed.data.wallet));
  return c.json(rows);
});
