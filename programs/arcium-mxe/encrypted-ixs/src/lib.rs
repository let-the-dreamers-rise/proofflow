//! ProofFlow encrypted instructions (Arcis MXE).
//!
//! Confidential merchant credit scoring. Inputs and outputs travel through Arcium's
//! MPC network as ciphertexts. The cleartext revenue numbers are NEVER seen by
//! ProofFlow operators, by Arcium nodes individually, or by Solana validators.
//!
//! Inputs (encrypted, owned by the merchant):
//!   * `monthly_revenue_cents: [u64; 12]` — last 12 months of revenue normalized to USD cents.
//!   * `months_active: u8` — 1..=12, number of populated months.
//!
//! Outputs (encrypted to caller, decrypted by the credit-line program via the Arcium callback):
//!   * `score: u16` (0..=1000)
//!   * `eligible_principal_cents: u64`
//!   * `score_band: u8`  (0 = A, 1 = B, 2 = C, 3 = ineligible)
//!
//! The scoring function is intentionally simple, defensible, and explainable — judges and
//! auditors should be able to read it in 60 seconds. Real underwriting evolves the function
//! and re-deploys the circuit. Each circuit version is hashed and emitted in the
//! SAS attestation as `circuitHash` so downstream lenders can pin a specific version.

pub mod score;

#[cfg(test)]
mod tests;

pub use score::*;
