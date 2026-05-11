/**
 * API key auth for /v1/*.
 *
 * Clients send `Authorization: Bearer pf_live_<hex>`; we sha256 the token and
 * look it up against `api_clients.api_key_hash`. Hashing means a database
 * leak doesn't expose plaintext keys.
 */
import type { MiddlewareHandler } from 'hono';
import { createHash } from 'node:crypto';
import { eq, and } from 'drizzle-orm';
import { db } from '../db/client';
import * as schema from '../db/schema';
import type { ApiClient } from '../db/schema';

export type AuthedEnv = {
  Variables: {
    apiClient: ApiClient;
  };
};

export const requireApiKey: MiddlewareHandler<AuthedEnv> = async (c, next) => {
  const auth = c.req.header('authorization') ?? '';
  const m = auth.match(/^Bearer\s+(pf_(?:live|test)_[a-f0-9]+)$/);
  if (!m) {
    return c.json(
      { error: 'missing or malformed Authorization header (expected `Bearer pf_…`)' },
      401,
    );
  }
  const apiKey = m[1]!;
  const apiKeyHash = createHash('sha256').update(apiKey).digest('hex');
  const apiKeyPrefix = apiKey.slice(0, 12);

  const rows = await db
    .select()
    .from(schema.apiClients)
    .where(
      and(
        eq(schema.apiClients.apiKeyPrefix, apiKeyPrefix),
        eq(schema.apiClients.apiKeyHash, apiKeyHash),
        eq(schema.apiClients.revoked, false),
      ),
    )
    .limit(1);
  const client = rows[0];
  if (!client) return c.json({ error: 'invalid api key' }, 401);

  c.set('apiClient', client);
  return next();
};
