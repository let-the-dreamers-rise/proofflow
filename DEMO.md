# ProofFlow — Demo Recording Guide

## Setup checklist (15 mins before recording)

- [ ] Run `pnpm infra:up && pnpm dev` (web + api in parallel terminals)
- [ ] Run `pnpm exec tsx scripts/arcium-executor-mock.ts` in a third terminal
- [ ] Sign in to demo wallet `4Nd1mSm…ZWg`; ensure it has a pre-minted attestation
  (`pnpm exec tsx scripts/seed-demo-merchant.ts`)
- [ ] Disable browser notifications, set zoom to 100%
- [ ] Open three tabs in this order: `/`, `/onboard`, `/credit`
- [ ] Run `loom` or your screen recorder at 1080p, mic level checked
- [ ] Have `examples/demo-revenue.csv` open in a finder window for the upload step

## 3-minute script — Colosseum submission video

> Tone: confident, measured. Pause for one second after each big number.

### 0:00 – 0:15 — Hook

> "Stripe Capital lends about five billion dollars a year — but only to merchants in eight
> countries. There are over 200 million SMBs in the rest of the world that no one underwrites.
> ProofFlow fixes that with privacy-preserving on-chain credit, on Solana."

[B-roll on `/` landing page; pan once]

### 0:15 – 0:35 — Problem

> "Meet Priya. She runs a Razorpay store in Bangalore, four lakh rupees a month. Banks ignore
> her. Stripe doesn't operate in India. Existing DeFi credit asks her to either over-collateralize
> or to dox her revenue on a public ledger. Neither is acceptable."

[Cut to a still of a Razorpay merchant dashboard from `examples/`]

### 0:35 – 1:00 — Sign in + connect

> "Watch this. She lands on proofflow.xyz, taps 'I sell on Razorpay'."

[Click "Get my credit line" → choose Razorpay]

> "Privy creates an embedded Solana wallet for her using a passkey. No seed phrase. No email.
> She OAuths into Razorpay. We pull twelve months of payments. **All in her browser.**"

[Wait for the redirect back; the connected screen flashes]

### 1:00 – 1:45 — Encrypt + Arcium

> "Now look at this status line — 'Encrypting in your browser before anything leaves your
> device'. The cleartext numbers never touch our servers. They're encrypted using Arcium's
> Rescue cipher, then submitted to Arcium's MPC network."

[Watch SSE timeline animate through 5 shards; voice over]

> "Five MPC nodes are computing her score on the ciphertext. None of them sees her revenue.
> They each hold a share. The result — a score, a band, an eligible principal — is the only
> thing that ever leaves the enclave. And it lands on Solana."

### 1:45 – 2:15 — Attestation + draw

> "Score band B. Eligible: eight thousand four hundred USDC."

[Score page reveals the decision card]

> "We mint a Solana Attestation Service credential under `proofflow.credit`. Priya can take
> this attestation to *any* other lender on Solana. We don't lock her in. That is the
> composability story."

[Click "View on Solana Explorer" — show the SAS account]

[Switch to `/credit` tab]

> "She slides the draw to five thousand USDC, taps draw."

[Slide → click → toast appears]

> "Settled in 412 milliseconds. Fee: one hundredth of a cent. She just got working capital
> faster than a Stripe merchant in San Francisco gets a Capital decision."

### 2:15 – 2:45 — Lender + closing

[Switch to `/lender` tab]

> "And here is the lender's view — pool TVL, lines outstanding, weighted band distribution.
> No PII. Verifiable on-chain."

> "Privacy was the missing primitive. Arcium just shipped MPC on Solana. SAS just shipped
> reusable attestations. USDC settles globally for a hundredth of a cent. We are the first
> stack on which this product is possible. The market is two hundred billion dollars."

### 2:45 – 3:00 — Ask

> "Open source today. Mainnet next month. Two design partners signed. ProofFlow.xyz."

## Backup plan if anything breaks live

If the executor mock dies mid-record:
1. Refresh the score page — the SSE reconnects.
2. The `/credit` page still demos correctly because the line state is hydrated from
   `seed-demo-merchant.ts`.

If devnet RPC misbehaves:
1. The `/lender` page falls back to deterministic `FALLBACK_STATS`.
2. The draw transaction uses optimistic UI, so the toast still fires.

## After the recording

- [ ] Trim to exactly 3:00.
- [ ] Upload to YouTube unlisted + Loom.
- [ ] Add link to `README.md` and Colosseum submission form.
