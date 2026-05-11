# ProofFlow

> **Stripe Capital for the 99% of merchants Stripe ignores.**
>
> Privacy-preserving, on-chain revenue-based credit for emerging-market SMBs. Built for the [Colosseum Frontier Hackathon](https://www.colosseum.com/frontier).

[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE)
[![Solana](https://img.shields.io/badge/Solana-Devnet-9945FF)](https://explorer.solana.com/?cluster=devnet)
[![Arcium](https://img.shields.io/badge/Arcium-MXE-00D4AA)](https://arcium.com)
[![SAS](https://img.shields.io/badge/SAS-Attestations-14F195)](https://attest.solana.com)

## What it does

A merchant in India running on Razorpay, or in Nigeria running on Paystack, plugs their account into ProofFlow. We pull 12 months of revenue, **encrypt it in their browser**, send the ciphertext to **Arcium's MPC network** which computes a credit score on the encrypted data without ever seeing it, then issues a **reusable Solana Attestation Service (SAS) credential** for their score band and eligible USDC line. They draw USDC from a pool in under one second.

The merchant's revenue numbers never touch a public ledger. The attestation is portable across any lender that integrates SAS. The settlement is global, instant, and costs $0.0001 in fees.

This is the first stack on which on-chain credit for sensitive financial data is actually possible.

## Why now

| Primitive       | Status                              | Why it unlocks ProofFlow                              |
| --------------- | ----------------------------------- | ----------------------------------------------------- |
| Arcium MXE      | Mainnet-alpha (live)                | First production MPC network on Solana                |
| SAS             | Live on Solana mainnet              | Reusable attestations replace bespoke per-lender KYC  |
| USDC + CCTP     | Live on Solana                      | Settlement in any geography in <1s, $0.0001 fees      |
| Privy passkeys  | Live                                | SMB onboarding without seed phrases                   |

## Architecture

```mermaid
flowchart TD
    Merchant[Emerging-market SMB] -->|Passkey login| Web[Next.js App]
    Web -->|OAuth| Razorpay[Razorpay Sandbox]
    Web -->|OAuth| Paystack[Paystack Test Mode]
    Razorpay --> Normalizer[Revenue Normalizer - Hono API]
    Paystack --> Normalizer
    Normalizer -->|12-month vector| EncryptClient[ProofFlow SDK encrypt - browser]
    EncryptClient -->|Encrypted submit| Arcis[Arcis MXE circuit on Arcium]
    Arcis -->|Encrypted score and eligible| CreditLine[Anchor: credit-line program]
    CreditLine -->|CPI| SAS[SAS Attestation - scoreBand and eligibleUSDC]
    CreditLine -->|Open line| MerchantPDA[Merchant CreditLine PDA]
    MerchantPDA -->|Draw USDC| Vault[USDC Pool Vault PDA]
    Vault -->|USDC SPL transfer| Privy[Privy embedded wallet]
    Privy -->|Repay schedule| MerchantPDA
```

## Repo layout

```
proofflow/
├── programs/
│   ├── credit-line/        # Anchor program: pool, draw, repay, ProofflowAttestation PDA
│   └── arcium-mxe/         # Arcis MXE: confidential revenue scoring
├── apps/
│   └── web/                # Next.js 15 + Tailwind + shadcn merchant app
│       └── public/embed.js # Drop-in widget for PSP/marketplace dashboards
├── services/
│   └── api/                # Hono backend: OAuth, SSE, public /v1 API, webhooks
├── packages/
│   ├── sdk/                # @proofflow/sdk - public TS client
│   ├── ingestion/          # Razorpay + Paystack + CSV adapters
│   └── shared/             # Cross-package types
├── infra/
│   ├── docker-compose.yml  # Postgres + Redis local dev
│   └── deploy.md
└── scripts/                # Devnet bootstrap helpers
```

## Integrating with existing systems

ProofFlow is built to slot into other stacks. Four entry points, see
[`INTEGRATIONS.md`](./INTEGRATIONS.md) for full samples:

1. **Embed widget** — one `<script>` tag for PSPs and marketplaces (`apps/web/public/embed.js`).
2. **Public REST API** — `GET /v1/attestations/:wallet`, `POST /v1/webhooks` for lenders (Stripe-flavoured JSON, `pf_live_…` keys).
3. **Webhook subscriptions** — signed callbacks on `decision.recorded`, `attestation.revoked`, `line.drawn`, `line.repaid` for risk engines and CRMs.
4. **Direct on-chain reads** — Borsh-decode the `ProofflowAttestation` PDA from any Solana program or indexer (no API key needed).

## Quickstart

### 1. Install toolchain

```bash
# Solana
sh -c "$(curl -sSfL https://release.anza.xyz/v2.3.0/install)"

# Anchor
cargo install --git https://github.com/coral-xyz/anchor avm --locked
avm install 0.32.1 && avm use 0.32.1

# Arcium
curl --proto '=https' --tlsv1.2 -sSfL https://install.arcium.com/ | bash

# Node + pnpm
corepack enable
corepack prepare pnpm@9.12.0 --activate
```

Windows users: install via WSL2 (Ubuntu) or use the Vercel-deployed demo at https://proofflow.xyz.

### 2. Setup

```bash
git clone https://github.com/proofflow/proofflow.git
cd proofflow
pnpm install
cp .env.example .env
# Fill in PRIVY_APP_ID, RAZORPAY_OAUTH_CLIENT_ID, etc.
pnpm infra:up                    # starts Postgres + Redis
```

### 3. Build & deploy programs to devnet

```bash
solana-keygen new -o deploy-keypair.json
solana airdrop 5 --keypair deploy-keypair.json --url devnet
solana airdrop 5 --keypair deploy-keypair.json --url devnet

pnpm anchor:build
pnpm anchor:deploy:devnet

pnpm arcium:build
pnpm arcium:deploy:devnet

pnpm exec tsx scripts/register-sas-schema.ts
pnpm exec tsx scripts/init-pool.ts
```

### 4. Run

```bash
pnpm dev          # web on :3000, api on :8787
```

## Demo flow

1. Land at `/`, click "I sell on Razorpay".
2. Privy passkey signup. No seed phrase, no email confirmation.
3. OAuth round-trip to Razorpay sandbox; we pull 12 months of transactions.
4. Click **Compute private score**. Browser encrypts the revenue vector and submits to Arcium. SSE streams MPC progress live.
5. Score band B, eligible **$8,400 USDC**. Click **Mint attestation** — a SAS attestation for `proofflow.credit` lands in the wallet.
6. Slide draw amount to $5,000, click **Draw**. USDC arrives in the Privy wallet in under a second.
7. Hit `/lender` to see the pool from a lender's perspective: TVL, lines outstanding, weighted score band, no merchant PII.

## Judging-criteria mapping

| Criterion                       | How ProofFlow scores                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------- |
| Functionality / code quality    | Real MXE, real Anchor program, real SAS attestation, deployed end-to-end on devnet    |
| Potential impact / TAM          | $200B+ underwriting gap for SMBs outside Stripe Capital's 8 supported countries       |
| Solana ecosystem impact         | Drives MXE compute, SAS issuance, USDC volume, Privy adoption                         |
| Novelty                         | First stack with privacy-preserving, attestation-portable, on-chain merchant credit    |
| UX using Solana performance     | Sub-second USDC draw; sub-cent fees make per-merchant origination economical          |
| Open-source composability       | Apache 2.0; SAS attestations reusable by any other lender; SDK published on npm       |
| Viable business plan            | Origination fees + interest on draws; $5M-$50M TAM addressable in year 1              |

## License

Apache 2.0. See [LICENSE](LICENSE).

## Acknowledgements

Built on [Arcium](https://arcium.com), [Solana Attestation Service](https://attest.solana.com), [Privy](https://privy.io), [Helius](https://helius.dev), and [Razorpay](https://razorpay.com) / [Paystack](https://paystack.com) sandbox APIs.
