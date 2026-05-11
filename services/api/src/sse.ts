/**
 * SSE endpoint that streams Arcium progress to the merchant browser.
 *
 *   GET /sse/progress?wallet=<base58>
 *
 * The browser opens this as an EventSource and shows a live progress UI while
 * the MPC computation runs.
 */
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { subscribeProgress } from './bus';

export const sse = new Hono();

sse.get('/progress', async (c) => {
  const wallet = c.req.query('wallet');
  if (!wallet) return c.text('wallet required', 400);

  return streamSSE(c, async (stream) => {
    let unsubscribe: () => void = () => {};
    const closed = new Promise<void>((resolve) => {
      stream.onAbort(() => resolve());
    });

    unsubscribe = subscribeProgress(wallet, (event) => {
      stream
        .writeSSE({
          event: event.kind,
          data: JSON.stringify(event, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)),
        })
        .catch(() => {});
    });

    await stream.writeSSE({
      event: 'connected',
      data: JSON.stringify({ ts: new Date().toISOString() }),
    });

    // Heartbeat every 15s so proxies don't kill the connection.
    const hb = setInterval(() => {
      stream.writeSSE({ event: 'ping', data: '"ok"' }).catch(() => {});
    }, 15_000);

    try {
      await closed;
    } finally {
      clearInterval(hb);
      unsubscribe();
    }
  });
});
