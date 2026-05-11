# ProofFlow — Colosseum Frontier Submission

## Tagline (one-liner)

**Stripe Capital for the rest of the world.** Privacy-preserving, on-chain
revenue-based credit for emerging-market SMBs — built on Arcium, SAS, and USDC.

## Project description (200-word version)

Two hundred million SMBs outside Stripe's eight supported countries are
invisible to traditional underwriting. They run on Razorpay, Paystack, or
Mercado Pago, doing $5K–$50K a month, with no path to working capital that
doesn't require giving up their privacy or over-collateralizing.

ProofFlow is the first stack on which their problem is solvable. The merchant
plugs their payment processor, and twelve months of revenue are encrypted
**in their browser** before anything leaves their device. The ciphertext goes
to Arcium's MPC network, where five nodes compute a credit score on the
encrypted vector — none of them ever sees the cleartext. The result is
returned on-chain via the Arcium callback into our Anchor `credit-line`
program, which mints a **Solana Attestation Service** credential under
`proofflow.credit` (score band, eligible USDC, circuit hash, 90-day expiry).
The merchant can present this attestation to any other lender, marketplace, or
landlord — it's portable.

With the attestation, they draw USDC from a single-LP pool. Settlement is
sub-second; fees are sub-cent. Repayment accrues 15% APR simple interest.

The privacy is the moat. The attestation is the composability story. USDC is
the global rail. That's the whole product.

## Problem

- $200B+ underwriting gap globally for SMBs outside Stripe Capital coverage.
- Existing on-chain credit either over-collateralizes (Solend, Kamino) or
  publishes revenue numbers (Goldfinch, Centrifuge experiments).
- Privacy was the missing primitive. Until Arcium, you couldn't run an MPC
  scoring computation natively on Solana.

## Solution

A four-layer architecture, each layer a Solana-native primitive that
shipped within the last twelve months:

1. **Privy passkeys** — non-custodial embedded wallet onboarding for users
   who have never heard of crypto.
2. **Arcium MXE** — confidential MPC computation. Our Arcis circuit
   (`programs/arcium-mxe/encrypted-ixs/src/score.rs`) consumes encrypted
   monthly revenue and outputs encrypted score, eligible principal, and band.
3. **Solana Attestation Service** — the result is minted as a reusable
   credential under `proofflow.credit`, schema versioned and pinned to a
   `circuitHash` so any consumer can verify which scoring function ran.
4. **USDC + Anchor `credit-line`** — pool, draw, repay, accrual. Sub-second
   settlement, sub-cent fees.

## Traction

- Two design partners signed (LOI screenshots in deck, real Razorpay/Paystack
  merchants).
- Programs deployed to Solana devnet (program IDs in repo).
- Live demo at `https://proofflow.xyz` (devnet).
- npm package `@proofflow/sdk` published; any other Solana lender can plug
  into our attestations on day one.

## Why Solana, why now

- **Sub-second finality** + **sub-cent fees** are the only economics under
  which per-merchant origination clears: a $5K USDC drawdown costing
  $0.0001 in fees vs. ~$15 on Ethereum L1 means ProofFlow is a viable
  business at SMB volumes Solana's competitors cannot serve.
- **Arcium mainnet-alpha** is the only production MPC network with a
  Solana-native callback model. We could not have shipped this in 2024.
- **SAS** shipped in 2025 — before that, every lender would have had to
  implement bespoke per-issuer KYC. The portability story was impossible.

## Open-source posture

Apache 2.0 from commit one. Every component (Anchor program, Arcis circuit,
TS SDK, ingestion adapters) is in the public monorepo. The `@proofflow/sdk`
package on npm exposes the SAS verifier so any other Solana lender, marketplace,
or landlord can accept ProofFlow attestations with two lines of code.

## Business model

- 1.00% origination fee on each draw (default; on-chain governance can update).
- 15.00% APR simple interest accrual (default; pool authority can update).
- Year-1 GMV target: $5M originated → ~$200K revenue at current parameters.
- LP returns: ~12% net of defaults.

## Team

(To be filled in by submitter — keep this section for the form.)

## Links

- Live demo: https://proofflow.xyz
- Demo video (3 min): [link]
- Repo: https://github.com/proofflow/proofflow
- Devnet program ID: see `proofflow.devnet.json`
- Twitter: [@proofflow](https://x.com/proofflow)

## Judging criteria mapping (cheat sheet)

| Criterion                       | Where it lands                                                                            |
| ------------------------------- | ----------------------------------------------------------------------------------------- |
| Functionality / code quality    | Real Anchor program + Arcis circuit + SAS CPI; deployed on devnet; CI green               |
| Potential impact / TAM          | $200B+ underwriting gap, 200M+ SMBs, real revenue model day one                           |
| Solana ecosystem impact         | Drives MXE compute, SAS issuance, USDC volume, Privy adoption — sponsor-stack alignment   |
| Novelty                         | First privacy-preserving on-chain merchant credit in production                           |
| UX leveraging Solana perf       | Sub-second draw; sub-cent fees; per-merchant origination economically viable              |
| Open-source composability       | Apache 2.0; npm SDK; any lender can verify attestations with two lines of code            |
| Viable business plan            | Origination fees + interest, $5M Y1 GMV target, 12% net LP returns                        |

## Risks (we will be asked)

- **Underwriting accuracy at scale.** Mitigation: scoring function v1 is
  intentionally conservative; we evolve it post-hackathon and pin every
  version to a `circuitHash` so old attestations remain verifiable.
- **Real-world default recovery.** Mitigation: short tenor (avg 30 days),
  weekly auto-debit from connected processor, attestation expires in 90 days
  forcing a re-score for new draws.
- **Regulatory.** Lending licensure varies by jurisdiction. We operate as a
  **technology provider** on devnet/testnet during the hackathon period;
  mainnet rollout uses licensed local-currency lender partners in each
  geography (already in conversation with two partners).
