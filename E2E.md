# ProofFlow End-to-End Verification Checklist

Run these in order to confirm the full stack works. Each checkbox should be
ticked before submission.

## Prerequisites

- [ ] `solana --version` reports `solana-cli 2.3.0`
- [ ] `anchor --version` reports `0.32.1`
- [ ] `arcium --version` is installed
- [ ] `pnpm --version` >= 9
- [ ] `docker compose version` works
- [ ] `.env` populated from `.env.example` with at least:
  - `NEXT_PUBLIC_PRIVY_APP_ID`
  - `RAZORPAY_OAUTH_CLIENT_ID` / `RAZORPAY_OAUTH_CLIENT_SECRET` (or skip — CSV path works without)
  - `DATABASE_URL` and `REDIS_URL` (`pnpm infra:up` provides defaults)
  - `ARCIUM_CALLBACK_SECRET` (any 32-byte hex value)

## 1. Programs deployed to devnet

```bash
solana-keygen new -o deploy-keypair.json --no-bip39-passphrase --silent
solana airdrop 5 --keypair deploy-keypair.json --url devnet
pnpm anchor:build
pnpm anchor:deploy:devnet
pnpm arcium:build
pnpm arcium:deploy:devnet
```

- [ ] `target/deploy/credit_line.so` exists
- [ ] Program ID printed by `anchor deploy` matches `NEXT_PUBLIC_PROGRAM_ID`
- [ ] Arcium MXE deployed and address recorded in `NEXT_PUBLIC_ARCIUM_MXE_PROGRAM`

## 2. SAS schema + pool bootstrap

```bash
pnpm exec tsx scripts/register-sas-schema.ts
pnpm exec tsx scripts/init-pool.ts
pnpm exec tsx scripts/lp-deposit.ts --amount 10000
```

- [ ] `proofflow.devnet.json` written, contains `sasSchema`, `pool`, `vault`
- [ ] LP deposit transaction confirmed on Solana Explorer

## 3. Backend stack

```bash
pnpm infra:up
pnpm --filter @proofflow/api db:migrate
pnpm dev:api
# in another shell:
pnpm exec tsx scripts/arcium-executor-mock.ts
```

- [ ] `curl http://localhost:8787/healthz` returns `{ "ok": true }`
- [ ] Mock executor logs `Arcium executor mock running.`

## 4. Frontend smoke

```bash
pnpm dev:web
```

Walk through:

- [ ] `/` landing renders with animated diagram
- [ ] `/onboard` opens, Privy passkey login completes
- [ ] CSV upload path: paste `examples/demo-revenue.csv`, navigate to `/score`
- [ ] `/score` runs the encrypt + submit flow; SSE timeline animates 5 shards
- [ ] Score band B + eligible $8,400 USDC appears
- [ ] `/credit` slider draws USDC, balance updates
- [ ] `/lender` renders pool stats from on-chain (or fallback)

## 5. Razorpay live OAuth (optional)

If you have a Razorpay sandbox account:

- [ ] `https://localhost:3000/onboard` → Razorpay → callback returns
- [ ] `revenue_pulls` row in Postgres
- [ ] Score page receives a non-fallback monthly vector

## Demo recording fallback

If anything in section 5 fails on the day, the CSV path (section 4) gives a
deterministic demo with the same on-chain primitives. Record a screen capture
of section 4 as the submission video fallback.
