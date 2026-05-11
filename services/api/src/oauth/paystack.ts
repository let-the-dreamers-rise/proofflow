/**
 * Paystack does not have OAuth; merchants connect by pasting their secret key.
 * We accept it via a POST and validate by hitting `/transaction/totals`.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { and, desc, eq } from 'drizzle-orm';
import { ingest } from '@proofflow/ingestion/paystack';
import { db, schema } from '../db/client';

export const paystack = new Hono();

const ConnectSchema = z.object({
  walletAddress: z.string().min(32),
  merchantId: z.string().min(1),
  secretKey: z.string().regex(/^sk_(test|live)_/),
});

paystack.post('/connect', async (c) => {
  const body = ConnectSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ error: 'bad request' }, 400);

  // Validate by hitting an authenticated endpoint.
  const probe = await fetch('https://api.paystack.co/transaction/totals', {
    headers: { Authorization: `Bearer ${body.data.secretKey}` },
  });
  if (!probe.ok) return c.json({ error: 'invalid paystack key' }, 401);

  await db.insert(schema.oauthAccounts).values({
    merchantId: body.data.merchantId,
    walletAddress: body.data.walletAddress,
    processor: 'paystack',
    accessToken: body.data.secretKey,
  });

  return c.json({ ok: true, merchantId: body.data.merchantId });
});

const PullSchema = z.object({
  walletAddress: z.string().min(32),
  merchantId: z.string().min(1),
});

paystack.post('/pull', async (c) => {
  const body = PullSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ error: 'bad request' }, 400);

  const [account] = await db
    .select()
    .from(schema.oauthAccounts)
    .where(
      and(
        eq(schema.oauthAccounts.walletAddress, body.data.walletAddress),
        eq(schema.oauthAccounts.processor, 'paystack'),
      ),
    )
    .orderBy(desc(schema.oauthAccounts.createdAt))
    .limit(1);
  if (!account) return c.json({ error: 'not connected' }, 404);

  const ingestion = await ingest({
    secretKey: account.accessToken,
    merchantId: body.data.merchantId,
  });

  return c.json({
    monthlyUsdCents: ingestion.monthlyUsdCents.map((c) => c.toString()),
    monthsActive: ingestion.monthsActive,
    windowStartIso: ingestion.windowStartIso,
    windowEndIso: ingestion.windowEndIso,
    fxRatesUsed: ingestion.fxRatesUsed,
  });
});
