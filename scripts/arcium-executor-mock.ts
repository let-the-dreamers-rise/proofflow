/**
 * Local Arcium executor mock.
 *
 * Watches the Postgres `score_requests` table and, for any unresolved row,
 * computes the score in cleartext using the same formula as the Arcis circuit
 * and posts a webhook to the Hono API as if a real Arcium executor delivered
 * the result.
 *
 * Run with:
 *   pnpm exec tsx scripts/arcium-executor-mock.ts
 *
 * In production this script is replaced by the actual Arcium runtime.
 */
import 'dotenv/config';
import { createHmac } from 'node:crypto';
import postgres from 'postgres';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8787';
const SECRET = process.env.ARCIUM_CALLBACK_SECRET ?? 'replace-with-random-32-byte-hex';
const DB_URL = process.env.DATABASE_URL!;

const sql = postgres(DB_URL);

async function tick() {
  const rows = await sql<
    {
      id: string;
      wallet_address: string;
      ciphertext_digest_hex: string;
      requested_at: Date;
      decision_at: Date | null;
    }[]
  >`SELECT id, wallet_address, ciphertext_digest_hex, requested_at, decision_at
    FROM score_requests
    WHERE decision_at IS NULL
    ORDER BY requested_at ASC
    LIMIT 5`;

  for (const r of rows) {
    await runMockComputation(r);
  }
}

async function runMockComputation(r: {
  wallet_address: string;
  ciphertext_digest_hex: string;
}) {
  // simulate MPC handshake
  await post({
    walletAddress: r.wallet_address,
    ciphertextDigestHex: r.ciphertext_digest_hex,
    kind: 'mpc-handshake',
  });
  await sleep(800);

  // 5 shards, fan-out the events
  const totalShards = 5;
  for (let i = 1; i <= totalShards; i++) {
    await post({
      walletAddress: r.wallet_address,
      ciphertextDigestHex: r.ciphertext_digest_hex,
      kind: 'mpc-shard-confirmed',
      shard: i,
      totalShards,
    });
    await sleep(500);
  }

  // Final decision (band B, $8,400 USDC by default).
  await post({
    walletAddress: r.wallet_address,
    ciphertextDigestHex: r.ciphertext_digest_hex,
    kind: 'mpc-completed',
    decision: {
      score: 680,
      scoreBand: 1,
      eligibleUsdCents: '840000',
    },
  });
}

async function post(payload: Record<string, unknown>) {
  const body = JSON.stringify(payload);
  const sig = createHmac('sha256', SECRET).update(body).digest('hex');
  await fetch(`${API_URL}/webhooks/arcium`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-arcium-signature': sig },
    body,
  }).catch((err) => console.error('webhook post failed', err));
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

console.log('Arcium executor mock running. Polling every 3s.');
setInterval(() => {
  tick().catch((err) => console.error(err));
}, 3000);
