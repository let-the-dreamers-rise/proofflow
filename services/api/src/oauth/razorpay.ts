/**
 * Razorpay OAuth: redirect, callback, and revenue pull endpoints.
 */
import { Hono } from 'hono';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { and, desc, eq } from 'drizzle-orm';
import {
  buildAuthorizationUrl,
  exchangeCodeForToken,
  ingest,
} from '@proofflow/ingestion/razorpay';
import { db, schema } from '../db/client';
import { env } from '../env';

export const razorpay = new Hono();

const stateStore = new Map<string, { wallet: string; merchantId: string; createdAt: number }>();

razorpay.get('/start', async (c) => {
  const wallet = c.req.query('wallet');
  if (!wallet) return c.json({ error: 'wallet required' }, 400);
  if (!env.RAZORPAY_OAUTH_CLIENT_ID || !env.RAZORPAY_OAUTH_REDIRECT_URI) {
    return c.json({ error: 'razorpay oauth not configured' }, 500);
  }

  const state = nanoid(24);
  const merchantId = `m_${nanoid(10)}`;
  stateStore.set(state, { wallet, merchantId, createdAt: Date.now() });

  const url = buildAuthorizationUrl({
    clientId: env.RAZORPAY_OAUTH_CLIENT_ID,
    redirectUri: env.RAZORPAY_OAUTH_REDIRECT_URI,
    state,
    scope: 'read_only',
  });
  return c.redirect(url);
});

razorpay.get('/callback', async (c) => {
  const code = c.req.query('code');
  const state = c.req.query('state');
  if (!code || !state) return c.json({ error: 'missing code/state' }, 400);
  const stash = stateStore.get(state);
  if (!stash) return c.json({ error: 'invalid state' }, 400);
  stateStore.delete(state);
  if (Date.now() - stash.createdAt > 10 * 60 * 1000) {
    return c.json({ error: 'state expired' }, 400);
  }

  const tokens = await exchangeCodeForToken({
    clientId: env.RAZORPAY_OAUTH_CLIENT_ID!,
    clientSecret: env.RAZORPAY_OAUTH_CLIENT_SECRET!,
    code,
    redirectUri: env.RAZORPAY_OAUTH_REDIRECT_URI!,
  });

  await db.insert(schema.oauthAccounts).values({
    merchantId: stash.merchantId,
    walletAddress: stash.wallet,
    processor: 'razorpay',
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt: new Date(Date.now() + tokens.expires_in * 1000),
  });

  const url = new URL(`${env.NEXT_PUBLIC_APP_URL}/onboard/connected`);
  url.searchParams.set('processor', 'razorpay');
  url.searchParams.set('merchantId', stash.merchantId);
  return c.redirect(url.toString());
});

const PullSchema = z.object({
  walletAddress: z.string().min(32),
  merchantId: z.string().min(1),
});

razorpay.post('/pull', async (c) => {
  const body = PullSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ error: 'bad request', details: body.error.flatten() }, 400);

  const [account] = await db
    .select()
    .from(schema.oauthAccounts)
    .where(
      and(
        eq(schema.oauthAccounts.walletAddress, body.data.walletAddress),
        eq(schema.oauthAccounts.processor, 'razorpay'),
      ),
    )
    .orderBy(desc(schema.oauthAccounts.createdAt))
    .limit(1);
  if (!account) return c.json({ error: 'not connected' }, 404);

  const ingestion = await ingest({
    accessToken: account.accessToken,
    merchantId: body.data.merchantId,
  });

  // Returning the cleartext vector to the *browser* is intentional — the
  // browser then encrypts it client-side. We never persist or log it here.
  return c.json({
    monthlyUsdCents: ingestion.monthlyUsdCents.map((c) => c.toString()),
    monthsActive: ingestion.monthsActive,
    windowStartIso: ingestion.windowStartIso,
    windowEndIso: ingestion.windowEndIso,
    fxRatesUsed: ingestion.fxRatesUsed,
  });
});
