/**
 * Public v1 API for integration partners (lenders, PSPs, marketplaces).
 *
 * All endpoints under /v1/* require an API key in the `Authorization: Bearer
 * pf_live_…` header. Issue keys with `POST /admin/clients` (operator-only).
 *
 * Endpoints
 *   GET  /v1/attestations/:wallet            decoded ProofflowAttestation
 *   GET  /v1/attestations/:wallet/raw        raw account bytes (base64)
 *   GET  /v1/pool/stats                      aggregate pool stats
 *   POST /v1/webhooks                        subscribe to events
 *   DEL  /v1/webhooks/:id                    unsubscribe
 *   GET  /v1/webhooks                        list your subscriptions
 *
 * The shape is intentionally Stripe-flavoured so any integrator who has
 * touched a payments API can wire ProofFlow in 15 minutes.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { Connection, PublicKey } from '@solana/web3.js';
import { ProofflowClient, fetchPoolStats } from '@proofflow/sdk';
import { eq, and } from 'drizzle-orm';
import { randomBytes, createHash } from 'node:crypto';
import { db } from '../db/client';
import * as schema from '../db/schema';
import { env } from '../env';
import { rateLimit } from '../middleware/rateLimit';
import { requireApiKey, type AuthedEnv } from '../middleware/auth';

export const v1 = new Hono<AuthedEnv>();

v1.use('*', requireApiKey);
v1.use('*', rateLimit);

const cluster = (env.NEXT_PUBLIC_SOLANA_CLUSTER ?? 'devnet') as
  | 'devnet'
  | 'mainnet-beta';
const conn = new Connection(env.NEXT_PUBLIC_SOLANA_RPC, 'confirmed');

function buildClient(walletStr: string): ProofflowClient | null {
  try {
    return new ProofflowClient(
      {
        programId: new PublicKey(env.NEXT_PUBLIC_PROGRAM_ID),
        mxeProgramId: new PublicKey(env.NEXT_PUBLIC_ARCIUM_MXE_PROGRAM),
        poolAuthority: new PublicKey(env.NEXT_PUBLIC_POOL_AUTHORITY ?? env.NEXT_PUBLIC_PROGRAM_ID),
        usdcMint: new PublicKey(env.NEXT_PUBLIC_USDC_MINT),
        decisionAuthority: new PublicKey(
          env.NEXT_PUBLIC_DECISION_AUTHORITY ?? env.NEXT_PUBLIC_PROGRAM_ID,
        ),
      },
      conn,
    );
  } catch {
    return null;
  }
}

// --- attestations --------------------------------------------------------

v1.get('/attestations/:wallet', async (c) => {
  const wallet = c.req.param('wallet');
  let merchantPk: PublicKey;
  try {
    merchantPk = new PublicKey(wallet);
  } catch {
    return c.json({ error: 'invalid wallet pubkey' }, 400);
  }
  const client = buildClient(wallet);
  if (!client) return c.json({ error: 'server not configured' }, 503);

  const att = await client.fetchAttestation(merchantPk);
  if (!att) return c.json({ error: 'no attestation for wallet' }, 404);

  const now = Math.floor(Date.now() / 1000);
  return c.json({
    object: 'attestation',
    cluster,
    program_id: env.NEXT_PUBLIC_PROGRAM_ID,
    ...att,
    expired: att.expiresAt > 0 && att.expiresAt < now,
    seconds_to_expiry: Math.max(0, att.expiresAt - now),
    eligible_usd_cents: att.eligibleUsdCents.toString(),
  });
});

v1.get('/attestations/:wallet/raw', async (c) => {
  const wallet = c.req.param('wallet');
  let merchantPk: PublicKey;
  try {
    merchantPk = new PublicKey(wallet);
  } catch {
    return c.json({ error: 'invalid wallet pubkey' }, 400);
  }
  const client = buildClient(wallet);
  if (!client) return c.json({ error: 'server not configured' }, 503);
  const { attestation } = (await import('@proofflow/sdk')).deriveAddresses(client.cfg, merchantPk);
  const acct = await conn.getAccountInfo(attestation, 'confirmed');
  if (!acct) return c.json({ error: 'no attestation for wallet' }, 404);
  return c.json({
    object: 'attestation_raw',
    pubkey: attestation.toBase58(),
    owner: acct.owner.toBase58(),
    data_base64: acct.data.toString('base64'),
    lamports: acct.lamports,
  });
});

// --- pool stats ---------------------------------------------------------

v1.get('/pool/stats', async (c) => {
  const client = buildClient(env.NEXT_PUBLIC_PROGRAM_ID);
  if (!client) return c.json({ error: 'server not configured' }, 503);
  const stats = await fetchPoolStats(conn, client.cfg);
  if (!stats) return c.json({ error: 'pool not initialized' }, 503);
  return c.json({
    object: 'pool_stats',
    cluster,
    total_deposits_usd_cents: stats.totalDepositsUsdCents.toString(),
    total_outstanding_usd_cents: stats.totalOutstandingUsdCents.toString(),
    total_repaid_usd_cents: stats.totalRepaidUsdCents.toString(),
    lines_open: stats.linesOpen,
    apr_bps: stats.aprBps,
    origination_bps: stats.originationBps,
  });
});

// --- webhook subscriptions -----------------------------------------------

const subscribeBody = z.object({
  endpoint_url: z.string().url(),
  events: z
    .array(
      z.enum([
        'decision.recorded',
        'attestation.revoked',
        'line.drawn',
        'line.repaid',
      ]),
    )
    .nonempty(),
});

v1.post('/webhooks', async (c) => {
  const client = c.get('apiClient');
  const body = subscribeBody.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: 'invalid body', issues: body.error.issues }, 400);

  const signingSecret = randomBytes(32).toString('hex');
  const [row] = await db
    .insert(schema.webhookSubscriptions)
    .values({
      clientId: client.id,
      endpointUrl: body.data.endpoint_url,
      signingSecret,
      events: body.data.events,
    })
    .returning();
  if (!row) return c.json({ error: 'insert failed' }, 500);

  return c.json({
    object: 'webhook_subscription',
    id: row.id,
    endpoint_url: row.endpointUrl,
    events: row.events,
    signing_secret: signingSecret,
    created_at: row.createdAt.toISOString(),
  });
});

v1.get('/webhooks', async (c) => {
  const client = c.get('apiClient');
  const rows = await db
    .select()
    .from(schema.webhookSubscriptions)
    .where(eq(schema.webhookSubscriptions.clientId, client.id));
  return c.json({
    object: 'list',
    data: rows.map((r) => ({
      id: r.id,
      endpoint_url: r.endpointUrl,
      events: r.events,
      active: r.active,
      created_at: r.createdAt.toISOString(),
    })),
  });
});

v1.delete('/webhooks/:id', async (c) => {
  const client = c.get('apiClient');
  const id = c.req.param('id');
  const result = await db
    .delete(schema.webhookSubscriptions)
    .where(
      and(
        eq(schema.webhookSubscriptions.id, id),
        eq(schema.webhookSubscriptions.clientId, client.id),
      ),
    )
    .returning();
  if (result.length === 0) return c.json({ error: 'not found' }, 404);
  return c.json({ object: 'deleted', id });
});

// --- admin (operator-only) -----------------------------------------------

const adminRouter = new Hono();

const issueKeyBody = z.object({
  name: z.string().min(1).max(64),
  contact_email: z.string().email().optional(),
  rate_limit_per_min: z.number().int().min(1).max(10_000).optional(),
});

adminRouter.use('*', async (c, next) => {
  const token = c.req.header('x-admin-token');
  if (!token || token !== env.ADMIN_TOKEN) {
    return c.json({ error: 'forbidden' }, 403);
  }
  return next();
});

adminRouter.post('/clients', async (c) => {
  const body = issueKeyBody.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: 'invalid body', issues: body.error.issues }, 400);

  const apiKey = `pf_${cluster === 'mainnet-beta' ? 'live' : 'test'}_${randomBytes(24).toString('hex')}`;
  const apiKeyHash = createHash('sha256').update(apiKey).digest('hex');
  const apiKeyPrefix = apiKey.slice(0, 12);

  const [row] = await db
    .insert(schema.apiClients)
    .values({
      name: body.data.name,
      apiKeyHash,
      apiKeyPrefix,
      contactEmail: body.data.contact_email,
      rateLimitPerMin: body.data.rate_limit_per_min ?? 60,
    })
    .returning();
  if (!row) return c.json({ error: 'insert failed' }, 500);

  return c.json({
    object: 'api_client',
    id: row.id,
    name: row.name,
    api_key: apiKey, // shown ONCE
    api_key_prefix: apiKeyPrefix,
    rate_limit_per_min: row.rateLimitPerMin,
  });
});

export const v1Admin = adminRouter;
