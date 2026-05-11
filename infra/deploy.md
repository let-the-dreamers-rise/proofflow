# ProofFlow Deployment

## Frontend (Vercel)

1. Connect this repo to Vercel.
2. Project settings:
   - **Framework preset**: Next.js
   - **Root directory**: `apps/web`
   - **Build command**: `cd ../.. && pnpm install --frozen-lockfile && pnpm --filter @proofflow/web build`
   - **Output directory**: `apps/web/.next`
3. Environment: copy every `NEXT_PUBLIC_*` and Privy/Helius secret from `.env.example` into Vercel project environment variables.

## Backend (Railway)

1. New project → Deploy from repo.
2. Service settings:
   - **Root directory**: `services/api`
   - **Build command**: `pnpm install --frozen-lockfile && pnpm --filter @proofflow/api build`
   - **Start command**: `pnpm --filter @proofflow/api start`
3. Add Postgres and Redis plugins; copy `DATABASE_URL` and `REDIS_URL` to env.
4. Add OAuth/SAS/Arcium env vars from `.env.example`.

## Programs (Solana devnet)

```bash
solana config set --url devnet
solana airdrop 5
pnpm anchor:build
pnpm anchor:deploy:devnet
```

Record the deployed program ID and copy into `NEXT_PUBLIC_PROGRAM_ID` on Vercel.

## Arcium MXE (devnet)

```bash
arcium build programs/arcium-mxe
arcium deploy programs/arcium-mxe --cluster devnet
```

Record the MXE program ID and copy into `NEXT_PUBLIC_ARCIUM_MXE_PROGRAM` on Vercel.

## SAS schema bootstrap

```bash
solana-keygen new -o issuer-keypair.json --no-bip39-passphrase
solana airdrop 2 --keypair issuer-keypair.json
pnpm exec tsx scripts/register-sas-schema.ts
```

Record the schema PDA and copy into `NEXT_PUBLIC_SAS_SCHEMA_PUBKEY` on Vercel.

## Pool bootstrap (one-time)

```bash
pnpm exec tsx scripts/init-pool.ts
pnpm exec tsx scripts/lp-deposit.ts --amount 100000
```
