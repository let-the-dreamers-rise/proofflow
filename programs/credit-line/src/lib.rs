//! ProofFlow `credit_line` Anchor program.
//!
//! Owns:
//!   * a single USDC `Pool` PDA (with vault token account),
//!   * a per-merchant `CreditLine` PDA,
//!   * a per-line `ProofflowAttestation` PDA that lenders can verify directly.
//!
//! Trust model:
//!   * `init_pool` records a `decision_authority` pubkey. This is the Arcium
//!     executor's signing key (or, in dev, the operator's keypair). Only
//!     `decision_authority` can call `record_decision`.
//!   * The Arcis MPC circuit's source hash is anchored on-chain via
//!     `set_circuit_hash`. Every attestation embeds the active hash, so any
//!     downstream consumer can prove the score was computed by the audited
//!     program.
//!
//! Flow:
//!     1. Pool authority calls `init_pool` (passing `decision_authority`).
//!     2. LPs call `lp_deposit` with USDC.
//!     3. Merchant calls `init_credit_line` (creates their PDA).
//!     4. Merchant queues a confidential score via `request_score` (CPI into MXE program).
//!     5. Arcium executor delivers the result by signing `record_decision`.
//!        We persist the decision and INIT a ProofflowAttestation PDA for the merchant.
//!     6. Merchant `draw`s USDC up to `eligible_principal_cents - outstanding`.
//!     7. Merchant `repay`s USDC; principal + simple interest accrues by elapsed time.

use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

pub mod state;

use state::*;

declare_id!("ProofF11owCreditLine111111111111111111111111");

/// Maximum APR allowed at pool init, basis points. 50%.
pub const MAX_APR_BPS: u16 = 5_000;
/// Maximum origination fee allowed at pool init, basis points. 10%.
pub const MAX_ORIGINATION_BPS: u16 = 1_000;
/// Attestation lifetime in seconds. 90 days.
pub const ATTESTATION_TTL_SECS: i64 = 90 * 24 * 60 * 60;

#[program]
pub mod credit_line {
    use super::*;

    pub fn init_pool(
        ctx: Context<InitPool>,
        apr_bps: u16,
        origination_bps: u16,
        circuit_hash: [u8; 32],
        decision_authority: Pubkey,
    ) -> Result<()> {
        require!(apr_bps <= MAX_APR_BPS, CreditLineError::ParamOutOfRange);
        require!(
            origination_bps <= MAX_ORIGINATION_BPS,
            CreditLineError::ParamOutOfRange
        );
        require!(
            decision_authority != Pubkey::default(),
            CreditLineError::ParamOutOfRange
        );

        let pool = &mut ctx.accounts.pool;
        pool.authority = ctx.accounts.authority.key();
        pool.decision_authority = decision_authority;
        pool.usdc_mint = ctx.accounts.usdc_mint.key();
        pool.vault = ctx.accounts.vault.key();
        pool.total_deposits = 0;
        pool.total_outstanding = 0;
        pool.total_repaid = 0;
        pool.lines_open = 0;
        pool.apr_bps = apr_bps;
        pool.origination_bps = origination_bps;
        pool.circuit_hash = circuit_hash;
        pool.bump = ctx.bumps.pool;
        pool.vault_bump = ctx.bumps.vault;
        Ok(())
    }

    pub fn lp_deposit(ctx: Context<LpDeposit>, amount: u64) -> Result<()> {
        require!(amount > 0, CreditLineError::ZeroAmount);

        let cpi = CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.lp_token_account.to_account_info(),
                to: ctx.accounts.vault.to_account_info(),
                authority: ctx.accounts.lp.to_account_info(),
            },
        );
        token::transfer(cpi, amount)?;

        let pool = &mut ctx.accounts.pool;
        pool.total_deposits = pool
            .total_deposits
            .checked_add(amount)
            .ok_or(CreditLineError::Overflow)?;
        Ok(())
    }

    /// Create the merchant's credit line PDA (one per merchant per pool).
    pub fn init_credit_line(ctx: Context<InitCreditLine>) -> Result<()> {
        let line = &mut ctx.accounts.line;
        line.merchant = ctx.accounts.merchant.key();
        line.pool = ctx.accounts.pool.key();
        line.score = 0;
        line.score_band = 0xFF; // sentinel: not yet scored
        line.months_active = 0;
        line.eligible_principal_cents = 0;
        line.drawn_cents = 0;
        line.interest_accrued_cents = 0;
        line.repaid_cents = 0;
        line.last_accrual_ts = 0;
        line.last_request_ts = 0;
        line.last_request_digest = [0u8; 32];
        line.attestation_issued_at = 0;
        line.attestation_expires_at = 0;
        line.attestation = Pubkey::default();
        line.bump = ctx.bumps.line;
        line.status = LineStatus::Pending as u8;
        Ok(())
    }

    /// Issue a confidential score request against Arcium. We don't take any
    /// PII here; the merchant has already encrypted their input client-side
    /// and committed it to Arcium's data availability layer. We only emit a
    /// digest + nonce so the chain has provenance.
    pub fn request_score(
        ctx: Context<RequestScore>,
        ciphertext_digest: [u8; 32],
        nonce: [u8; 16],
    ) -> Result<()> {
        let line = &mut ctx.accounts.line;
        require!(
            line.status == LineStatus::Pending as u8 || line.status == LineStatus::Scored as u8,
            CreditLineError::InvalidStatus,
        );

        line.last_request_digest = ciphertext_digest;
        line.last_request_ts = Clock::get()?.unix_timestamp;

        emit!(ScoreRequested {
            merchant: ctx.accounts.merchant.key(),
            line: line.key(),
            digest: ciphertext_digest,
            nonce,
            ts: line.last_request_ts,
        });
        Ok(())
    }

    /// Persist the MPC decision and mint the merchant's reusable attestation.
    ///
    /// Authorization: `authority.key() == pool.decision_authority`. This is the
    /// Arcium executor's signing key, established at `init_pool`. The Arcium
    /// executor verifies the MPC nodes' signatures off-chain before signing
    /// this transaction.
    pub fn record_decision(
        ctx: Context<RecordDecision>,
        score: u16,
        eligible_principal_cents: u64,
        score_band: u8,
        months_active: u8,
    ) -> Result<()> {
        require!(score <= 1000, CreditLineError::ParamOutOfRange);
        require!(score_band <= 3, CreditLineError::ParamOutOfRange);
        require!(months_active <= 12, CreditLineError::ParamOutOfRange);
        require!(
            ctx.accounts.authority.key() == ctx.accounts.pool.decision_authority,
            CreditLineError::Unauthorized,
        );

        let now = Clock::get()?.unix_timestamp;
        let line = &mut ctx.accounts.line;

        // Reject decisions for an already-drawn line that try to *lower*
        // eligible principal below current outstanding (would underwater the LP).
        let outstanding = line
            .drawn_cents
            .saturating_sub(line.repaid_cents)
            .saturating_add(line.interest_accrued_cents);
        require!(
            eligible_principal_cents >= outstanding,
            CreditLineError::ScoreReductionNotAllowed,
        );

        line.score = score;
        line.score_band = score_band;
        line.months_active = months_active;
        line.eligible_principal_cents = eligible_principal_cents;
        line.attestation_issued_at = now;
        line.attestation_expires_at = now + ATTESTATION_TTL_SECS;
        line.attestation = ctx.accounts.attestation.key();
        line.status = if score_band <= 2 {
            LineStatus::Scored as u8
        } else {
            LineStatus::Ineligible as u8
        };

        let att = &mut ctx.accounts.attestation;
        att.credit_line = line.key();
        att.merchant = line.merchant;
        att.pool = ctx.accounts.pool.key();
        att.score_band = score_band;
        att.eligible_usdc_cents = eligible_principal_cents;
        att.issued_at = now;
        att.expires_at = now + ATTESTATION_TTL_SECS;
        att.circuit_hash = ctx.accounts.pool.circuit_hash;
        att.revoked = false;
        att.bump = ctx.bumps.attestation;

        emit!(DecisionRecorded {
            merchant: line.merchant,
            line: line.key(),
            score,
            score_band,
            eligible_principal_cents,
            attestation: line.attestation,
            ts: now,
        });
        Ok(())
    }

    /// Draw USDC up to `eligible_principal_cents - outstanding - origination_fee`.
    pub fn draw(ctx: Context<Draw>, amount: u64) -> Result<()> {
        require!(amount > 0, CreditLineError::ZeroAmount);

        accrue_interest(&mut ctx.accounts.line, &ctx.accounts.pool)?;

        let line = &mut ctx.accounts.line;
        require!(
            line.status == LineStatus::Scored as u8 || line.status == LineStatus::Active as u8,
            CreditLineError::InvalidStatus,
        );
        require!(
            Clock::get()?.unix_timestamp <= line.attestation_expires_at,
            CreditLineError::AttestationExpired,
        );

        let origination_fee =
            (amount as u128 * ctx.accounts.pool.origination_bps as u128 / 10_000) as u64;
        let total_take = amount
            .checked_add(origination_fee)
            .ok_or(CreditLineError::Overflow)?;

        let already_outstanding = line
            .drawn_cents
            .saturating_sub(line.repaid_cents)
            .saturating_add(line.interest_accrued_cents);
        let new_outstanding = already_outstanding
            .checked_add(total_take)
            .ok_or(CreditLineError::Overflow)?;
        require!(
            new_outstanding <= line.eligible_principal_cents,
            CreditLineError::ExceedsEligible,
        );

        let pool_key = ctx.accounts.pool.key();
        let vault_bump = ctx.accounts.pool.vault_bump;
        let seeds: &[&[u8]] = &[b"vault", pool_key.as_ref(), &[vault_bump]];
        let signer_seeds = &[seeds];

        let cpi = CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.vault.to_account_info(),
                to: ctx.accounts.merchant_token_account.to_account_info(),
                authority: ctx.accounts.vault.to_account_info(),
            },
            signer_seeds,
        );
        token::transfer(cpi, amount)?;

        let was_first_draw = line.drawn_cents == 0;
        line.drawn_cents = line
            .drawn_cents
            .checked_add(total_take)
            .ok_or(CreditLineError::Overflow)?;
        line.status = LineStatus::Active as u8;

        let pool = &mut ctx.accounts.pool;
        // total_outstanding tracks principal + origination fee (the merchant
        // is on the hook for both); accrued interest is tracked separately on
        // the line and rolled in by `accrue_interest`.
        pool.total_outstanding = pool
            .total_outstanding
            .checked_add(total_take)
            .ok_or(CreditLineError::Overflow)?;
        if was_first_draw {
            pool.lines_open = pool.lines_open.saturating_add(1);
        }

        emit!(Drew {
            merchant: ctx.accounts.merchant.key(),
            line: line.key(),
            amount,
            origination_fee,
            ts: Clock::get()?.unix_timestamp,
        });
        Ok(())
    }

    pub fn repay(ctx: Context<Repay>, amount: u64) -> Result<()> {
        require!(amount > 0, CreditLineError::ZeroAmount);
        accrue_interest(&mut ctx.accounts.line, &ctx.accounts.pool)?;

        let line = &mut ctx.accounts.line;
        let outstanding = line
            .drawn_cents
            .saturating_sub(line.repaid_cents)
            .saturating_add(line.interest_accrued_cents);
        require!(outstanding > 0, CreditLineError::NothingToRepay);

        let cpi = CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.merchant_token_account.to_account_info(),
                to: ctx.accounts.vault.to_account_info(),
                authority: ctx.accounts.merchant.to_account_info(),
            },
        );
        token::transfer(cpi, amount)?;

        // Apply repayment to interest first, then principal.
        let mut remaining = amount;
        if line.interest_accrued_cents > 0 {
            let interest_pay = remaining.min(line.interest_accrued_cents);
            line.interest_accrued_cents -= interest_pay;
            remaining -= interest_pay;
        }
        if remaining > 0 {
            line.repaid_cents = line
                .repaid_cents
                .checked_add(remaining)
                .ok_or(CreditLineError::Overflow)?;
        }

        let pool = &mut ctx.accounts.pool;
        pool.total_repaid = pool
            .total_repaid
            .checked_add(amount)
            .ok_or(CreditLineError::Overflow)?;
        let outstanding_after = line
            .drawn_cents
            .saturating_sub(line.repaid_cents)
            .saturating_add(line.interest_accrued_cents);
        if outstanding_after == 0 {
            line.status = LineStatus::Scored as u8;
            pool.lines_open = pool.lines_open.saturating_sub(1);
        }
        pool.total_outstanding = pool.total_outstanding.saturating_sub(amount);

        emit!(Repaid {
            merchant: ctx.accounts.merchant.key(),
            line: line.key(),
            amount,
            ts: Clock::get()?.unix_timestamp,
        });
        Ok(())
    }

    /// Update pool circuit hash. Called by the pool authority whenever the
    /// off-chain MPC circuit is re-deployed; future attestations carry the new
    /// hash so verifiers can audit the exact source.
    pub fn set_circuit_hash(ctx: Context<SetCircuitHash>, circuit_hash: [u8; 32]) -> Result<()> {
        ctx.accounts.pool.circuit_hash = circuit_hash;
        Ok(())
    }

    /// Revoke a previously-issued attestation. Only callable by the pool
    /// `decision_authority`. Lenders should check `attestation.revoked` at
    /// time of underwriting.
    pub fn revoke_attestation(ctx: Context<RevokeAttestation>) -> Result<()> {
        require!(
            ctx.accounts.authority.key() == ctx.accounts.pool.decision_authority,
            CreditLineError::Unauthorized,
        );
        ctx.accounts.attestation.revoked = true;
        emit!(AttestationRevoked {
            attestation: ctx.accounts.attestation.key(),
            credit_line: ctx.accounts.attestation.credit_line,
            ts: Clock::get()?.unix_timestamp,
        });
        Ok(())
    }
}

fn accrue_interest(line: &mut Account<CreditLine>, pool: &Account<Pool>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    if line.last_accrual_ts == 0 {
        line.last_accrual_ts = now;
        return Ok(());
    }
    let elapsed = now.saturating_sub(line.last_accrual_ts);
    if elapsed <= 0 {
        return Ok(());
    }
    let outstanding = line.drawn_cents.saturating_sub(line.repaid_cents);
    if outstanding == 0 {
        line.last_accrual_ts = now;
        return Ok(());
    }
    // simple interest: principal * apr_bps / 10_000 * elapsed / SECONDS_PER_YEAR
    const SECONDS_PER_YEAR: u128 = 365 * 24 * 60 * 60;
    let accrued = (outstanding as u128)
        .saturating_mul(pool.apr_bps as u128)
        .saturating_mul(elapsed as u128)
        / (10_000u128 * SECONDS_PER_YEAR);
    line.interest_accrued_cents = line
        .interest_accrued_cents
        .saturating_add(accrued as u64);
    line.last_accrual_ts = now;
    Ok(())
}

#[derive(Accounts)]
pub struct InitPool<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    pub usdc_mint: Account<'info, Mint>,
    #[account(
        init,
        payer = authority,
        space = Pool::SIZE,
        seeds = [b"pool", authority.key().as_ref()],
        bump
    )]
    pub pool: Account<'info, Pool>,
    #[account(
        init,
        payer = authority,
        seeds = [b"vault", pool.key().as_ref()],
        bump,
        token::mint = usdc_mint,
        token::authority = vault,
    )]
    pub vault: Account<'info, TokenAccount>,
    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub rent: Sysvar<'info, Rent>,
}

#[derive(Accounts)]
pub struct LpDeposit<'info> {
    #[account(mut)]
    pub lp: Signer<'info>,
    #[account(mut, constraint = lp_token_account.mint == pool.usdc_mint @ CreditLineError::WrongMint)]
    pub lp_token_account: Account<'info, TokenAccount>,
    #[account(mut, seeds = [b"pool", pool.authority.as_ref()], bump = pool.bump)]
    pub pool: Account<'info, Pool>,
    #[account(mut, seeds = [b"vault", pool.key().as_ref()], bump = pool.vault_bump)]
    pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct InitCreditLine<'info> {
    #[account(mut)]
    pub merchant: Signer<'info>,
    pub pool: Account<'info, Pool>,
    #[account(
        init,
        payer = merchant,
        space = CreditLine::SIZE,
        seeds = [b"line", pool.key().as_ref(), merchant.key().as_ref()],
        bump
    )]
    pub line: Account<'info, CreditLine>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct RequestScore<'info> {
    #[account(mut)]
    pub merchant: Signer<'info>,
    pub pool: Account<'info, Pool>,
    #[account(
        mut,
        seeds = [b"line", pool.key().as_ref(), merchant.key().as_ref()],
        bump = line.bump,
        has_one = merchant @ CreditLineError::WrongMerchant,
        has_one = pool @ CreditLineError::WrongPool,
    )]
    pub line: Account<'info, CreditLine>,
}

#[derive(Accounts)]
pub struct RecordDecision<'info> {
    /// CHECK: validated against `pool.decision_authority`.
    #[account(mut)]
    pub authority: Signer<'info>,
    /// CHECK: merchant pubkey, used as PDA seed.
    pub merchant: UncheckedAccount<'info>,
    pub pool: Account<'info, Pool>,
    #[account(
        mut,
        seeds = [b"line", pool.key().as_ref(), merchant.key().as_ref()],
        bump = line.bump,
        has_one = merchant @ CreditLineError::WrongMerchant,
        has_one = pool @ CreditLineError::WrongPool,
    )]
    pub line: Account<'info, CreditLine>,
    #[account(
        init_if_needed,
        payer = authority,
        space = ProofflowAttestation::SIZE,
        seeds = [b"attest", line.key().as_ref()],
        bump,
    )]
    pub attestation: Account<'info, ProofflowAttestation>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Draw<'info> {
    #[account(mut)]
    pub merchant: Signer<'info>,
    #[account(mut, seeds = [b"pool", pool.authority.as_ref()], bump = pool.bump)]
    pub pool: Account<'info, Pool>,
    #[account(
        mut,
        seeds = [b"line", pool.key().as_ref(), merchant.key().as_ref()],
        bump = line.bump,
        has_one = merchant @ CreditLineError::WrongMerchant,
        has_one = pool @ CreditLineError::WrongPool,
    )]
    pub line: Account<'info, CreditLine>,
    #[account(mut, seeds = [b"vault", pool.key().as_ref()], bump = pool.vault_bump)]
    pub vault: Account<'info, TokenAccount>,
    #[account(
        mut,
        constraint = merchant_token_account.mint == pool.usdc_mint @ CreditLineError::WrongMint,
        constraint = merchant_token_account.owner == merchant.key() @ CreditLineError::WrongMerchant,
    )]
    pub merchant_token_account: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Repay<'info> {
    #[account(mut)]
    pub merchant: Signer<'info>,
    #[account(mut, seeds = [b"pool", pool.authority.as_ref()], bump = pool.bump)]
    pub pool: Account<'info, Pool>,
    #[account(
        mut,
        seeds = [b"line", pool.key().as_ref(), merchant.key().as_ref()],
        bump = line.bump,
        has_one = merchant @ CreditLineError::WrongMerchant,
        has_one = pool @ CreditLineError::WrongPool,
    )]
    pub line: Account<'info, CreditLine>,
    #[account(mut, seeds = [b"vault", pool.key().as_ref()], bump = pool.vault_bump)]
    pub vault: Account<'info, TokenAccount>,
    #[account(
        mut,
        constraint = merchant_token_account.mint == pool.usdc_mint @ CreditLineError::WrongMint,
        constraint = merchant_token_account.owner == merchant.key() @ CreditLineError::WrongMerchant,
    )]
    pub merchant_token_account: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct SetCircuitHash<'info> {
    pub authority: Signer<'info>,
    #[account(mut, seeds = [b"pool", authority.key().as_ref()], bump = pool.bump, has_one = authority)]
    pub pool: Account<'info, Pool>,
}

#[derive(Accounts)]
pub struct RevokeAttestation<'info> {
    pub authority: Signer<'info>,
    pub pool: Account<'info, Pool>,
    #[account(
        mut,
        seeds = [b"attest", attestation.credit_line.as_ref()],
        bump = attestation.bump,
        constraint = attestation.pool == pool.key() @ CreditLineError::WrongPool,
    )]
    pub attestation: Account<'info, ProofflowAttestation>,
}

#[event]
pub struct ScoreRequested {
    pub merchant: Pubkey,
    pub line: Pubkey,
    pub digest: [u8; 32],
    pub nonce: [u8; 16],
    pub ts: i64,
}

#[event]
pub struct DecisionRecorded {
    pub merchant: Pubkey,
    pub line: Pubkey,
    pub score: u16,
    pub score_band: u8,
    pub eligible_principal_cents: u64,
    pub attestation: Pubkey,
    pub ts: i64,
}

#[event]
pub struct Drew {
    pub merchant: Pubkey,
    pub line: Pubkey,
    pub amount: u64,
    pub origination_fee: u64,
    pub ts: i64,
}

#[event]
pub struct Repaid {
    pub merchant: Pubkey,
    pub line: Pubkey,
    pub amount: u64,
    pub ts: i64,
}

#[event]
pub struct AttestationRevoked {
    pub attestation: Pubkey,
    pub credit_line: Pubkey,
    pub ts: i64,
}

#[error_code]
pub enum CreditLineError {
    #[msg("zero amount not allowed")]
    ZeroAmount,
    #[msg("arithmetic overflow")]
    Overflow,
    #[msg("draw exceeds eligible principal")]
    ExceedsEligible,
    #[msg("nothing to repay")]
    NothingToRepay,
    #[msg("attestation has expired")]
    AttestationExpired,
    #[msg("invalid line status for this instruction")]
    InvalidStatus,
    #[msg("merchant pubkey mismatch")]
    WrongMerchant,
    #[msg("pool pubkey mismatch")]
    WrongPool,
    #[msg("token mint mismatch (expected pool USDC mint)")]
    WrongMint,
    #[msg("parameter out of range")]
    ParamOutOfRange,
    #[msg("scoring update would underwater an active draw")]
    ScoreReductionNotAllowed,
    #[msg("caller is not the pool's decision authority")]
    Unauthorized,
}
