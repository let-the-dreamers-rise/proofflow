# ProofFlow Integrations

ProofFlow is designed to slot into existing fintech and crypto stacks without
displacing them. There are four supported entry points, ordered from
"shallowest integration" to "deepest":

| Path | Audience | What you ship |
|---|---|---|
| **1. Embed widget** | PSPs (Razorpay, Paystack), marketplaces, merchant dashboards | one `<script>` tag |
| **2. Public REST API** | Lenders, underwriters, marketplaces that want to read attestations | API key + 1 GET |
| **3. Webhook subscription** | Risk engines, accounting tools, CRMs | one POST + receive signed callbacks |
| **4. On-chain reads (no API)** | Other Solana programs, on-chain DAOs, lender protocols | RPC + 100 lines of Borsh |

All paths read the same `ProofflowAttestation` PDA on Solana. The API and
embed are for ergonomics — your stack can always go straight to the chain.

---

## 1. Embed widget — drop into a PSP / marketplace dashboard

The merchant gets an "Estimate private credit" CTA inside your existing UI.
Their revenue is encrypted in the iframe; your dashboard never sees it.

### Drop-in markup

```html
<div id="proofflow-credit"></div>
<script
  src="https://app.proofflow.dev/embed.js"
  data-partner="razorpay"
  data-merchant-id="acct_LZ9XYZ"
  data-target="#proofflow-credit"
  data-theme="dark"
  data-currency="INR"
  async
></script>
```

### Lifecycle events

The iframe `postMessage`s back to your host page. Subscribe to the
`proofflow:*` `CustomEvent` we re-dispatch on `window`:

```js
window.addEventListener('proofflow:scored', (e) => {
  const { scoreBand, eligibleUsdCents, merchantId } = e.detail;
  analytics.track('proofflow_scored', { scoreBand, eligibleUsdCents });
  // e.g. light up a "Borrow $X" badge in your dashboard
});

window.addEventListener('proofflow:error', (e) => {
  console.warn('proofflow', e.detail.message);
});
```

Events emitted: `ready`, `connected`, `scored`, `drawn`, `error`, plus a
`resize` channel that auto-fits the iframe to its content.

### Customisation

| Attribute | Values | Notes |
|---|---|---|
| `data-partner` | `razorpay` \| `paystack` \| `mercadopago` \| `shopify` \| custom | wire OAuth pull |
| `data-merchant-id` | string | partner-side identifier; never PII |
| `data-target` | CSS selector | where to mount; defaults to inline |
| `data-theme` | `light` \| `dark` | matches host |
| `data-currency` | `USD` \| `INR` \| `NGN` \| `BRL` | localised display only |
| `data-origin` | URL | for self-hosted ProofFlow deployments |

Implementation: `apps/web/public/embed.js` (loader) +
`apps/web/app/embed/page.tsx` (iframe content).

---

## 2. Public REST API

Stripe-shaped JSON API at `https://api.proofflow.dev/v1`. Useful when a
lender's stack already speaks HTTP and they don't want to add a Solana RPC
dependency.

### Authenticate

```bash
curl https://api.proofflow.dev/v1/pool/stats \
  -H "Authorization: Bearer pf_live_<your_key>"
```

Issue keys with the operator-only admin endpoint:

```bash
curl https://api.proofflow.dev/admin/clients \
  -H "x-admin-token: $ADMIN_TOKEN" \
  -H "content-type: application/json" \
  -d '{ "name": "AcmeLend", "contact_email": "ops@acmelend.com", "rate_limit_per_min": 300 }'
```

### Endpoints

| Method | Path | Returns |
|---|---|---|
| `GET` | `/v1/attestations/:wallet` | decoded attestation (score band, eligible USDC, expiry, circuit hash, revoked) |
| `GET` | `/v1/attestations/:wallet/raw` | raw account bytes (base64) for clients that want to verify themselves |
| `GET` | `/v1/pool/stats` | aggregate pool stats: deposits, outstanding, APR, lines open |
| `POST` | `/v1/webhooks` | subscribe to events (see §3) |
| `GET` | `/v1/webhooks` | list your subscriptions |
| `DELETE` | `/v1/webhooks/:id` | unsubscribe |

### Example: lender reading a merchant's attestation

```ts
const res = await fetch(
  `https://api.proofflow.dev/v1/attestations/${merchantWallet}`,
  { headers: { Authorization: `Bearer ${process.env.PROOFFLOW_KEY}` } },
);
if (!res.ok) throw new Error(await res.text());
const att = await res.json();

if (att.expired || att.revoked || att.score_band === 'INELIGIBLE') {
  return decline();
}
const eligibleUsd = Number(BigInt(att.eligible_usd_cents)) / 100;
return underwrite({ band: att.score_band, eligibleUsd, expiresAt: att.expires_at });
```

### Rate limits

Each API key has `rate_limit_per_min` (default 60). Responses include
`X-RateLimit-Limit` and `X-RateLimit-Remaining`; over the limit you get
`429` with a `Retry-After` header.

### Stability

`/v1/*` is versioned. Breaking changes ship as `/v2/*`; old versions stay up
for 12 months minimum.

Implementation: `services/api/src/routes/v1.ts` +
`services/api/src/middleware/{auth,rateLimit}.ts`.

---

## 3. Webhook subscriptions — push events to your risk engine

Subscribe once, get signed callbacks every time something on-chain changes.

### Subscribe

```bash
curl https://api.proofflow.dev/v1/webhooks \
  -H "Authorization: Bearer pf_live_<your_key>" \
  -H "content-type: application/json" \
  -d '{
    "endpoint_url": "https://risk.acmelend.com/proofflow",
    "events": ["decision.recorded", "attestation.revoked", "line.drawn", "line.repaid"]
  }'
# => { "id": "...", "signing_secret": "<hex>", ... }
```

Save the `signing_secret`. We won't show it again.

### Event types

| Type | When |
|---|---|
| `decision.recorded` | Arcium MPC delivers a score + attestation is minted |
| `attestation.revoked` | Pool authority revokes (e.g. fraud detected) |
| `line.drawn` | Merchant draws USDC against the line |
| `line.repaid` | Merchant repays principal or interest |

### Verifying a delivery

We sign the raw body with HMAC-SHA256 and send the digest in
`X-ProofFlow-Signature: sha256=<hex>`. Verify in your handler:

```ts
import express from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';

const SECRET = process.env.PROOFFLOW_WEBHOOK_SECRET!; // saved from subscribe

app.post(
  '/proofflow',
  express.raw({ type: 'application/json' }),
  (req, res) => {
    const sigHeader = req.header('x-proofflow-signature') ?? '';
    const provided = sigHeader.replace(/^sha256=/, '');
    const expected = createHmac('sha256', SECRET).update(req.body).digest('hex');
    if (
      provided.length !== expected.length ||
      !timingSafeEqual(Buffer.from(provided, 'hex'), Buffer.from(expected, 'hex'))
    ) {
      return res.status(401).end();
    }
    const event = JSON.parse(req.body.toString());
    handle(event);
    res.status(200).end();
  },
);
```

### Delivery guarantees

- **At-least-once.** Acknowledge with HTTP 2xx; we won't redeliver.
- **Backoff:** 5s → 15s → 45s → 2m → 5m → 10m → 20m → 30m, max 8 attempts (~17 min total).
- **Idempotency:** every delivery has a unique `X-ProofFlow-Delivery` UUID. Use it as a dedup key.

Implementation: `services/api/src/webhooks/dispatcher.ts`.

---

## 4. On-chain reads (no API, no key)

If you're another Solana program or a lender that already runs an indexer,
skip the API entirely. Read the `ProofflowAttestation` PDA directly.

### From TypeScript (10 lines)

```ts
import { Connection, PublicKey } from '@solana/web3.js';
import { verifyAttestation } from '@proofflow/sdk';

const conn = new Connection('https://api.devnet.solana.com');
const [attPda] = PublicKey.findProgramAddressSync(
  [Buffer.from('attest'), creditLinePda.toBuffer()],
  PROOFFLOW_PROGRAM_ID,
);
const att = await verifyAttestation(conn, attPda);
// { scoreBand, eligibleUsdCents, expiresAt, circuitHash, revoked, ... }
```

### From the SDK with a known merchant wallet

```ts
import { ProofflowClient } from '@proofflow/sdk';

const client = new ProofflowClient({
  programId: PROOFFLOW_PROGRAM_ID,
  mxeProgramId: ARCIUM_MXE,
  poolAuthority: POOL_AUTHORITY,
  usdcMint: USDC_MINT,
  decisionAuthority: DECISION_AUTHORITY,
}, conn);

const att = await client.fetchAttestation(merchantWallet);
```

### From another Solana program (CPI / direct read)

The PDA is derived as `["attest", credit_line_pda]` under the ProofFlow
program ID. The on-chain layout is documented in
`programs/credit-line/src/state.rs::ProofflowAttestation`. Borsh-decode the
account data after the 8-byte discriminator (verifiable via
`sha256("account:ProofflowAttestation")[0..8]`).

You can also embed the verifier inside another Anchor program with a one-off
account validator — no CPI required, since reads on Solana are just account
loads.

---

## NPM packages

| Package | Use case |
|---|---|
| `@proofflow/sdk` | full TS client: encrypt revenue, build instructions, decode accounts, verify attestations |
| `@proofflow/shared` | shared types (`ScoreBand`, `RevenueVector`, etc.) — zero deps, <2KB |
| `@proofflow/ingestion` | normalise Razorpay / Paystack / CSV revenue → 12-month USD vector |

Install only what you need:

```bash
# A lender that just wants to read attestations:
npm i @proofflow/sdk @solana/web3.js

# A PSP integrating the embed: nothing — use the script tag.
```

---

## CLI

```bash
pnpm exec proofflow attestation <wallet>      # decode and pretty-print
pnpm exec proofflow pool stats                # aggregate pool stats
pnpm exec proofflow verify <attestation_pda>  # standalone verifier (no API key)
```

(CLI ships in `packages/sdk/bin` — see open items in `README.md`.)

---

## Quick decision tree

> **"I'm a PSP and I want to add a credit CTA in my merchant dashboard."**
> → Embed widget (§1). Five lines of HTML.

> **"I'm a lender and I want to underwrite based on ProofFlow scores."**
> → Public API (§2) + webhook on `decision.recorded` (§3). 50 lines of code.

> **"I'm building a Solana protocol that gates access by credit band."**
> → On-chain read (§4). No API key, no off-chain dependency.

> **"I'm Stripe / Razorpay / Paystack and I want to white-label this."**
> → All four — embed for the dashboard, API for risk decisioning, webhooks for
>   accounting reconciliation, on-chain reads for your in-house lending arm.

---

## What ProofFlow does **not** ask integrators to do

- **No KYC sharing.** We don't need your customer's PII; we never had it.
- **No cleartext revenue uplink.** Encryption happens in the merchant's browser.
- **No private key custody.** Privy handles wallet auth; you never see seeds.
- **No protocol token.** The pool is plain USDC. Use whatever stablecoin policy
  you already have.

That's the integration surface. Everything else is a config knob.
