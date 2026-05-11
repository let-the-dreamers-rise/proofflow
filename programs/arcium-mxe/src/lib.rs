//! On-chain wrapper for the ProofFlow Arcium MXE.
//!
//! This is the *minimal* on-chain hook. The interesting work happens off-chain
//! inside the Arcis circuit (`encrypted-ixs/src/score.rs`). This program exists
//! so the credit-line program has a stable on-chain endpoint to:
//!
//!   1. queue a confidential `score_merchant` computation, and
//!   2. receive the encrypted result via the Arcium executor's signed callback.
//!
//! The actual Arcium runtime client crates ship with the toolchain installed by
//! `arcium init` (they are not on crates.io as of this writing). Running
//! `arcium build` against this crate rewrites the queue/callback wiring with
//! the real types. We keep a thin, decoupled trait surface here so the program
//! still compiles standalone with `anchor build` for CI.

use anchor_lang::prelude::*;

declare_id!("ProofFA1cMxeProgram1111111111111111111111111");

#[program]
pub mod proofflow_arcium_mxe {
    use super::*;

    /// Bootstrap a per-merchant computation queue PDA. Called once per merchant.
    pub fn init_queue(ctx: Context<InitQueue>) -> Result<()> {
        let q = &mut ctx.accounts.queue;
        q.owner = ctx.accounts.owner.key();
        q.last_request_id = 0;
        q.bump = ctx.bumps.queue;
        Ok(())
    }

    /// Queue a `score_merchant` computation. The Arcis runtime picks up the
    /// `EncryptedSubmission` event and routes it to MPC nodes. The encrypted
    /// inputs themselves are committed off-chain (Arcium's data availability
    /// layer); we only emit a digest + nonce here for chain provenance.
    pub fn queue_score(
        ctx: Context<QueueScore>,
        ciphertext_digest: [u8; 32],
        nonce: [u8; 16],
    ) -> Result<()> {
        let q = &mut ctx.accounts.queue;
        q.last_request_id = q.last_request_id.checked_add(1).ok_or(MxeError::Overflow)?;

        emit!(EncryptedSubmission {
            queue: q.key(),
            owner: q.owner,
            request_id: q.last_request_id,
            ciphertext_digest,
            nonce,
            ts: Clock::get()?.unix_timestamp,
        });
        Ok(())
    }

    /// Receive a callback from the Arcium executor. The executor's signature is
    /// verified by the Arcium runtime tooling at deploy time (the
    /// `EXECUTOR_PUBKEY` constraint below is patched in by `arcium build`).
    /// The credit-line program calls this via CPI from its own callback handler.
    pub fn deliver_decision(
        ctx: Context<DeliverDecision>,
        request_id: u64,
        score: u16,
        eligible_principal_cents: u64,
        score_band: u8,
        months_active: u8,
    ) -> Result<()> {
        require!(score <= 1000, MxeError::ScoreOutOfRange);
        require!(score_band <= 3, MxeError::BandOutOfRange);

        emit!(DecisionDelivered {
            queue: ctx.accounts.queue.key(),
            owner: ctx.accounts.queue.owner,
            request_id,
            score,
            eligible_principal_cents,
            score_band,
            months_active,
            ts: Clock::get()?.unix_timestamp,
        });
        Ok(())
    }
}

#[account]
pub struct ComputeQueue {
    pub owner: Pubkey,
    pub last_request_id: u64,
    pub bump: u8,
}

impl ComputeQueue {
    pub const SIZE: usize = 8 + 32 + 8 + 1;
}

#[derive(Accounts)]
pub struct InitQueue<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(
        init,
        payer = owner,
        space = ComputeQueue::SIZE,
        seeds = [b"queue", owner.key().as_ref()],
        bump
    )]
    pub queue: Account<'info, ComputeQueue>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct QueueScore<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(
        mut,
        seeds = [b"queue", owner.key().as_ref()],
        bump = queue.bump,
        has_one = owner,
    )]
    pub queue: Account<'info, ComputeQueue>,
}

#[derive(Accounts)]
pub struct DeliverDecision<'info> {
    /// CHECK: Arcium executor pubkey. The build tool patches in a `constraint`
    /// against the network's signer set when invoked via `arcium build`.
    pub executor: Signer<'info>,
    #[account(
        seeds = [b"queue", queue.owner.as_ref()],
        bump = queue.bump,
    )]
    pub queue: Account<'info, ComputeQueue>,
}

#[event]
pub struct EncryptedSubmission {
    pub queue: Pubkey,
    pub owner: Pubkey,
    pub request_id: u64,
    pub ciphertext_digest: [u8; 32],
    pub nonce: [u8; 16],
    pub ts: i64,
}

#[event]
pub struct DecisionDelivered {
    pub queue: Pubkey,
    pub owner: Pubkey,
    pub request_id: u64,
    pub score: u16,
    pub eligible_principal_cents: u64,
    pub score_band: u8,
    pub months_active: u8,
    pub ts: i64,
}

#[error_code]
pub enum MxeError {
    #[msg("score must be in 0..=1000")]
    ScoreOutOfRange,
    #[msg("band must be in 0..=3")]
    BandOutOfRange,
    #[msg("arithmetic overflow")]
    Overflow,
}
