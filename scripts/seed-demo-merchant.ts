/**
 * Pre-seeds the database + on-chain state with a deterministic demo merchant.
 *
 * Idempotent: re-running is safe.
 *
 *   $ pnpm exec tsx scripts/seed-demo-merchant.ts
 */
import 'dotenv/config';
import postgres from 'postgres';

const DEMO_WALLET =
  process.env.DEMO_WALLET ?? '4Nd1mSmYGn2KqgmLUjhmRzG6e3y7XPQS6mAkMsSfEZWg';

async function main() {
  const sql = postgres(process.env.DATABASE_URL!);
  await sql`
    INSERT INTO oauth_accounts (merchant_id, wallet_address, processor, processor_merchant_id, access_token)
    VALUES ('demo-india', ${DEMO_WALLET}, 'razorpay', 'demo-razorpay-merchant', 'demo-token')
    ON CONFLICT DO NOTHING
  `;
  console.log(`Seeded demo merchant ${DEMO_WALLET}`);
  await sql.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
