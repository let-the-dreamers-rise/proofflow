/**
 * Tiny Redis-backed pub/sub for SSE fan-out. The Hono SSE handler subscribes
 * to a per-wallet channel; the Arcium webhook publishes to it.
 */
import Redis from 'ioredis';
import { env } from './env';
import type { SseProgressEvent } from '@proofflow/shared';

const pub = new Redis(env.REDIS_URL);
const sub = new Redis(env.REDIS_URL);

/**
 * Shared Redis client for non-pubsub uses (rate limiting, etc.). Reuses the
 * publisher connection because ioredis allows commands on a non-subscribing
 * client.
 */
export const redis = pub;

function channel(wallet: string): string {
  return `proofflow:progress:${wallet}`;
}

export async function publishProgress(wallet: string, event: SseProgressEvent): Promise<void> {
  await pub.publish(channel(wallet), JSON.stringify(event));
}

export function subscribeProgress(
  wallet: string,
  onEvent: (event: SseProgressEvent) => void,
): () => void {
  const c = channel(wallet);
  const handler = (ch: string, raw: string) => {
    if (ch !== c) return;
    try {
      onEvent(JSON.parse(raw) as SseProgressEvent);
    } catch (err) {
      console.error('bad SSE payload', err);
    }
  };
  sub.subscribe(c).catch((err) => console.error('redis subscribe', err));
  sub.on('message', handler);
  return () => {
    sub.off('message', handler);
    sub.unsubscribe(c).catch(() => {});
  };
}
