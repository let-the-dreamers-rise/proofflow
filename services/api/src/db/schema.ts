import {
  pgTable,
  text,
  bigint,
  integer,
  timestamp,
  jsonb,
  uuid,
  boolean,
  index,
} from 'drizzle-orm/pg-core';

/** OAuth tokens (encrypted at rest in production via column-level encryption). */
export const oauthAccounts = pgTable('oauth_accounts', {
  id: uuid('id').primaryKey().defaultRandom(),
  merchantId: text('merchant_id').notNull(),
  walletAddress: text('wallet_address').notNull(),
  processor: text('processor').notNull(), // razorpay | paystack | mercadopago
  processorMerchantId: text('processor_merchant_id'),
  accessToken: text('access_token').notNull(),
  refreshToken: text('refresh_token'),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

/** Audit log of revenue pulls. We DO NOT store the cleartext numbers. */
export const revenuePulls = pgTable('revenue_pulls', {
  id: uuid('id').primaryKey().defaultRandom(),
  merchantId: text('merchant_id').notNull(),
  walletAddress: text('wallet_address').notNull(),
  processor: text('processor').notNull(),
  pulledAt: timestamp('pulled_at', { withTimezone: true }).defaultNow().notNull(),
  windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
  windowEnd: timestamp('window_end', { withTimezone: true }).notNull(),
  monthsActive: integer('months_active').notNull(),
  ciphertextDigestHex: text('ciphertext_digest_hex').notNull(),
  // Aggregate metadata only - never per-transaction line items.
  txCount: integer('tx_count').notNull(),
  fxRatesUsed: jsonb('fx_rates_used').notNull(),
});

/** Score requests + decisions. */
export const scoreRequests = pgTable('score_requests', {
  id: uuid('id').primaryKey().defaultRandom(),
  merchantId: text('merchant_id').notNull(),
  walletAddress: text('wallet_address').notNull(),
  ciphertextDigestHex: text('ciphertext_digest_hex').notNull(),
  nonceHex: text('nonce_hex').notNull(),
  requestedAt: timestamp('requested_at', { withTimezone: true }).defaultNow().notNull(),
  decisionAt: timestamp('decision_at', { withTimezone: true }),
  scoreBand: integer('score_band'),
  eligibleUsdCents: bigint('eligible_usd_cents', { mode: 'bigint' }),
  attestationPda: text('attestation_pda'),
});

/**
 * Integration partners (lenders, PSPs, marketplaces) that read attestations or
 * subscribe to events. API keys identify the caller for rate-limiting and
 * webhook delivery. Hashed at rest.
 */
export const apiClients = pgTable(
  'api_clients',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    apiKeyHash: text('api_key_hash').notNull().unique(),
    apiKeyPrefix: text('api_key_prefix').notNull(),
    contactEmail: text('contact_email'),
    rateLimitPerMin: integer('rate_limit_per_min').notNull().default(60),
    revoked: boolean('revoked').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    prefixIdx: index('api_clients_prefix_idx').on(t.apiKeyPrefix),
  }),
);

/**
 * Webhook subscriptions for downstream systems. We POST signed events
 * (HMAC-SHA256 over the body) to `endpointUrl` whenever a matching event
 * occurs.
 */
export const webhookSubscriptions = pgTable('webhook_subscriptions', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id')
    .notNull()
    .references(() => apiClients.id, { onDelete: 'cascade' }),
  endpointUrl: text('endpoint_url').notNull(),
  signingSecret: text('signing_secret').notNull(), // hex 32 bytes
  events: jsonb('events').notNull(), // ["decision.recorded", "line.drawn", ...]
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

/** Webhook deliveries — at-least-once with backoff. */
export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    subscriptionId: uuid('subscription_id')
      .notNull()
      .references(() => webhookSubscriptions.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(),
    payload: jsonb('payload').notNull(),
    attempts: integer('attempts').notNull().default(0),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    lastError: text('last_error'),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    pendingIdx: index('webhook_deliveries_pending_idx').on(t.deliveredAt, t.nextAttemptAt),
  }),
);

export type OauthAccount = typeof oauthAccounts.$inferSelect;
export type RevenuePull = typeof revenuePulls.$inferSelect;
export type ScoreRequest = typeof scoreRequests.$inferSelect;
export type ApiClient = typeof apiClients.$inferSelect;
export type WebhookSubscription = typeof webhookSubscriptions.$inferSelect;
export type WebhookDelivery = typeof webhookDeliveries.$inferSelect;
