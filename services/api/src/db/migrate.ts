/**
 * Bootstrap the Postgres schema. We use raw SQL DDL rather than drizzle-kit
 * here so the API container can self-migrate on first run without a separate
 * migrations folder.
 */
import postgres from 'postgres';
import { env } from '../env';

const DDL = `
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS oauth_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id TEXT NOT NULL,
  wallet_address TEXT NOT NULL,
  processor TEXT NOT NULL,
  processor_merchant_id TEXT,
  access_token TEXT NOT NULL,
  refresh_token TEXT,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS oauth_accounts_wallet ON oauth_accounts (wallet_address);

CREATE TABLE IF NOT EXISTS revenue_pulls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id TEXT NOT NULL,
  wallet_address TEXT NOT NULL,
  processor TEXT NOT NULL,
  pulled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  window_start TIMESTAMPTZ NOT NULL,
  window_end TIMESTAMPTZ NOT NULL,
  months_active INTEGER NOT NULL,
  ciphertext_digest_hex TEXT NOT NULL,
  tx_count INTEGER NOT NULL,
  fx_rates_used JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS revenue_pulls_wallet ON revenue_pulls (wallet_address);

CREATE TABLE IF NOT EXISTS score_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id TEXT NOT NULL,
  wallet_address TEXT NOT NULL,
  ciphertext_digest_hex TEXT NOT NULL,
  nonce_hex TEXT NOT NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decision_at TIMESTAMPTZ,
  score_band INTEGER,
  eligible_usd_cents BIGINT,
  attestation_pda TEXT
);
CREATE INDEX IF NOT EXISTS score_requests_digest ON score_requests (ciphertext_digest_hex);
CREATE INDEX IF NOT EXISTS score_requests_wallet ON score_requests (wallet_address);

CREATE TABLE IF NOT EXISTS api_clients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  api_key_hash TEXT NOT NULL UNIQUE,
  api_key_prefix TEXT NOT NULL,
  contact_email TEXT,
  rate_limit_per_min INTEGER NOT NULL DEFAULT 60,
  revoked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS api_clients_prefix_idx ON api_clients (api_key_prefix);

CREATE TABLE IF NOT EXISTS webhook_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES api_clients(id) ON DELETE CASCADE,
  endpoint_url TEXT NOT NULL,
  signing_secret TEXT NOT NULL,
  events JSONB NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id UUID NOT NULL REFERENCES webhook_subscriptions(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  delivered_at TIMESTAMPTZ,
  last_error TEXT,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS webhook_deliveries_pending_idx
  ON webhook_deliveries (delivered_at, next_attempt_at);
`;

async function main() {
  const sql = postgres(env.DATABASE_URL);
  console.log('Running migrations...');
  await sql.unsafe(DDL);
  console.log('OK');
  await sql.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
