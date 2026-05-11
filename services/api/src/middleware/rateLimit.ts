/**
 * Per-API-key sliding-window rate limit, backed by Redis. Defaults to the
 * client's configured `rate_limit_per_min`.
 *
 * On Redis outage we fail OPEN rather than block legitimate traffic — the
 * downstream cost (a few extra Solana RPC reads) is bounded.
 */
import type { MiddlewareHandler } from 'hono';
import { redis } from '../bus';
import type { AuthedEnv } from './auth';

export const rateLimit: MiddlewareHandler<AuthedEnv> = async (c, next) => {
  const client = c.get('apiClient');
  const windowSec = 60;
  const key = `rl:${client.id}:${Math.floor(Date.now() / 1000 / windowSec)}`;

  try {
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, windowSec * 2);
    if (count > client.rateLimitPerMin) {
      c.header('Retry-After', String(windowSec));
      return c.json(
        {
          error: 'rate limit exceeded',
          limit_per_min: client.rateLimitPerMin,
          retry_after_sec: windowSec,
        },
        429,
      );
    }
    c.header('X-RateLimit-Limit', String(client.rateLimitPerMin));
    c.header('X-RateLimit-Remaining', String(Math.max(0, client.rateLimitPerMin - count)));
  } catch {
    // Redis unavailable — fail open.
  }
  return next();
};
