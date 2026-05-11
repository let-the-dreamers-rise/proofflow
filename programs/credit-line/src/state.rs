use anchor_lang::prelude::*;

#[account]
pub struct Pool {
    pub authority: Pubkey,         // 32  pool admin (changes APR, origination, circuit hash)
    pub decision_authority: Pubkey, // 32  pubkey allowed to sign `record_decision` (Arcium executor)
    pub usdc_mint: Pubkey,         // 32
    pub vault: Pubkey,             // 32
    pub total_deposits: u64,       // 8
    pub total_outstanding: u64,    // 8
    pub total_repaid: u64,         // 8
    pub lines_open: u64,           // 8
    pub apr_bps: u16,              // 2
    pub origination_bps: u16,      // 2
    pub circuit_hash: [u8; 32],    // 32
    pub bump: u8,                  // 1
    pub vault_bump: u8,            // 1
    pub _reserved: [u8; 64],       // future-proofing (shrunk by 32 to absorb decision_authority)
}

impl Pool {
    pub const SIZE: usize = 8     // discriminator
        + 32 + 32 + 32 + 32        // authority, decision_authority, usdc_mint, vault
        + 8 + 8 + 8 + 8            // counters
        + 2 + 2                    // apr, origination
        + 32                       // circuit_hash
        + 1 + 1                    // bumps
        + 64;                      // reserved
}

#[repr(u8)]
pub enum LineStatus {
    Pending = 0,
    Scored = 1,
    Active = 2,
    Ineligible = 3,
    Closed = 4,
}

#[account]
pub struct CreditLine {
    pub merchant: Pubkey,                   // 32
    pub pool: Pubkey,                       // 32
    pub score: u16,                         // 2
    pub score_band: u8,                     // 1
    pub months_active: u8,                  // 1
    pub eligible_principal_cents: u64,      // 8
    pub drawn_cents: u64,                   // 8
    pub interest_accrued_cents: u64,        // 8
    pub repaid_cents: u64,                  // 8
    pub last_accrual_ts: i64,               // 8
    pub last_request_ts: i64,               // 8
    pub last_request_digest: [u8; 32],      // 32
    pub attestation: Pubkey,                // 32
    pub attestation_issued_at: i64,         // 8
    pub attestation_expires_at: i64,        // 8
    pub status: u8,                         // 1
    pub bump: u8,                           // 1
    pub _reserved: [u8; 64],
}

impl CreditLine {
    pub const SIZE: usize = 8
        + 32 + 32
        + 2 + 1 + 1
        + 8 + 8 + 8 + 8
        + 8 + 8
        + 32
        + 32
        + 8 + 8
        + 1 + 1
        + 64;
}

/// Self-managed reusable attestation PDA. Any downstream lender can fetch this
/// account, verify the issuer is the credit-line program, and trust the
/// `score_band` / `eligible_usdc_cents` / `circuit_hash` fields.
///
/// We deliberately avoid CPI-ing into the Solana Attestation Service program
/// in v1 because its on-chain wire format isn't stable across devnet revisions
/// and binding to a brittle discriminator would make this program un-deployable
/// every time SAS upgrades. A future `attestation_bridge` program can mirror
/// this PDA into SAS once that program reaches a stable mainnet release.
#[account]
pub struct ProofflowAttestation {
    pub credit_line: Pubkey,        // 32  the line this attestation was issued for
    pub merchant: Pubkey,           // 32
    pub pool: Pubkey,               // 32
    pub score_band: u8,             // 1   0=A, 1=B, 2=C, 3=Ineligible
    pub eligible_usdc_cents: u64,   // 8
    pub issued_at: i64,             // 8
    pub expires_at: i64,            // 8
    pub circuit_hash: [u8; 32],     // 32  matches Pool.circuit_hash at issue time
    pub revoked: bool,              // 1   issuer can revoke; lenders should check
    pub bump: u8,                   // 1
    pub _reserved: [u8; 32],
}

impl ProofflowAttestation {
    pub const SIZE: usize = 8
        + 32 + 32 + 32
        + 1 + 8 + 8 + 8
        + 32
        + 1 + 1
        + 32;
}
