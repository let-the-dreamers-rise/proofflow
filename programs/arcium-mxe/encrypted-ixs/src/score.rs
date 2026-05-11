//! ProofFlow private credit scoring circuit.
//!
//! Compiled and executed inside Arcium's MPC enclave. The body of the
//! `#[instruction]` function operates on `mu64`/`mu16` (encrypted scalars) — every
//! arithmetic operation is rewritten by Arcis into MPC-safe equivalents.

use arcis_imports::*;

#[encrypted]
mod circuits {
    use arcis_imports::*;

    /// Caller-supplied encrypted input.
    pub struct RevenueInput {
        /// Last 12 months of revenue in USD cents (most recent month at index 11).
        pub monthly_revenue_cents: [u64; 12],
        /// Number of populated months. We treat any month past `months_active` as zero.
        pub months_active: u8,
    }

    /// Result returned to the credit-line program (still encrypted to the caller).
    pub struct CreditDecision {
        /// 0..=1000.
        pub score: u16,
        /// Eligible principal in USD cents. Zero when ineligible.
        pub eligible_principal_cents: u64,
        /// 0 = A (best), 1 = B, 2 = C, 3 = ineligible.
        pub score_band: u8,
        /// Echoes the caller's `months_active` so the on-chain program can sanity check.
        pub months_active: u8,
    }

    /// The single MXE instruction. The Arcium callback returns `CreditDecision`
    /// to the calling Anchor program.
    #[instruction]
    pub fn score_merchant(input_ctxt: Enc<Shared, RevenueInput>) -> Enc<Shared, CreditDecision> {
        let input = input_ctxt.to_arcis();
        let decision = compute_decision(input);
        input_ctxt.owner.from_arcis(decision)
    }

    /// Pure scoring function. Kept inside the encrypted module so the MPC compiler
    /// can lower every operation; lifted out of `score_merchant` purely for readability
    /// and so the unit tests can call it directly.
    fn compute_decision(input: RevenueInput) -> CreditDecision {
        let revenue = input.monthly_revenue_cents;
        let months_active = input.months_active;

        // --- 1. Aggregate metrics ------------------------------------------------
        // sum(revenue) / clamp(months_active, 1, 12)
        let mut sum_cents: u64 = 0;
        for i in 0..12usize {
            sum_cents = sum_cents + revenue[i];
        }
        // Avoid divide-by-zero. Smallest valid divisor is 1.
        let active = if months_active == 0 { 1u8 } else { months_active };
        let active_u64: u64 = active as u64;
        let mean_cents: u64 = sum_cents / active_u64;

        // --- 2. Volatility on the most recent 6 months ---------------------------
        // max - min over the last 6 elements.
        let mut max_recent: u64 = revenue[6];
        let mut min_recent: u64 = revenue[6];
        for i in 7..12usize {
            let v = revenue[i];
            // MPC-friendly select: avoid `if` on encrypted bools by using cmov.
            if v > max_recent {
                max_recent = v;
            }
            if v < min_recent {
                min_recent = v;
            }
        }
        let volatility_cents: u64 = max_recent - min_recent;

        // --- 3. Growth signal: avg(last 3) - avg(prior 3) ------------------------
        let recent_3: u64 = revenue[9] + revenue[10] + revenue[11];
        let prior_3: u64 = revenue[6] + revenue[7] + revenue[8];
        // Signed-ish growth without going to i64: bool flag + magnitude.
        let growth_positive = recent_3 >= prior_3;
        let growth_magnitude: u64 = if growth_positive {
            recent_3 - prior_3
        } else {
            prior_3 - recent_3
        };

        // --- 4. Score assembly ---------------------------------------------------
        // Base = 400. We work in fixed point (centiscore = score * 100) for all the
        // intermediate math, then divide once at the end.
        const BASE_CENTI: u64 = 40_000; // = 400 * 100

        // (a) mean signal: clamp(mean / $1, 0, 30000 cents) -> contributes up to 300 centi.
        // i.e. every $100 of mean revenue gives +1 score, capped at +300.
        let mean_capped = if mean_cents > 30_000_000 {
            30_000_000u64
        } else {
            mean_cents
        };
        let mean_signal_centi: u64 = mean_capped / 1_000;

        // (b) growth signal: capped at +/- 200 centiscore.
        // 1% of mean ~ 1 centi. We approximate by dividing growth_magnitude by max(mean / 100, 1).
        let mean_per_pct: u64 = if mean_cents / 100 == 0 {
            1u64
        } else {
            mean_cents / 100
        };
        let growth_centi_raw: u64 = growth_magnitude / mean_per_pct;
        let growth_centi_capped: u64 = if growth_centi_raw > 200 {
            200u64
        } else {
            growth_centi_raw
        };

        // (c) volatility penalty: capped at -250 centiscore.
        let vol_centi_raw: u64 = volatility_cents / mean_per_pct;
        let vol_centi_capped: u64 = if vol_centi_raw > 250 {
            250u64
        } else {
            vol_centi_raw
        };

        // (d) months-active bonus: +10 per month over 6, capped at +60.
        let months_bonus_centi: u64 = if active >= 6 {
            ((active - 6) as u64) * 10
        } else {
            0u64
        };

        // Combine.
        let mut centi_score: u64 = BASE_CENTI + mean_signal_centi + months_bonus_centi;
        if growth_positive {
            centi_score = centi_score + growth_centi_capped;
        } else {
            // Saturating subtraction.
            centi_score = if centi_score > growth_centi_capped {
                centi_score - growth_centi_capped
            } else {
                0u64
            };
        }
        centi_score = if centi_score > vol_centi_capped {
            centi_score - vol_centi_capped
        } else {
            0u64
        };

        // Convert back: score = centi_score / 100, clamp 0..=1000.
        let mut score: u16 = (centi_score / 100) as u16;
        if score > 1000 {
            score = 1000;
        }

        // --- 5. Band + eligible principal ---------------------------------------
        // A: score >= 750, B: 600..749, C: 450..599, otherwise ineligible.
        let score_band: u8 = if score >= 750 {
            0
        } else if score >= 600 {
            1
        } else if score >= 450 {
            2
        } else {
            3
        };

        // Eligible principal = mean_cents * factor(band). Cap at 6 months MRR.
        // factor: A=1.5x, B=1.0x, C=0.5x, ineligible=0.
        // We compute as integer math (1.5 = mean * 3 / 2).
        let factor_num: u64 = if score_band == 0 {
            3
        } else if score_band == 1 {
            2
        } else if score_band == 2 {
            1
        } else {
            0
        };
        let factor_den: u64 = if score_band == 0 || score_band == 2 { 2 } else { 2 };
        // score band 0 -> 3/2 = 1.5x, band 1 -> 2/2 = 1.0x, band 2 -> 1/2 = 0.5x
        // (we keep den uniform at 2 for an MPC-friendly path)
        let eligible_principal_cents: u64 = (mean_cents * factor_num) / factor_den;

        // 6 months MRR cap.
        let cap: u64 = mean_cents * 6;
        let eligible_principal_cents = if eligible_principal_cents > cap {
            cap
        } else {
            eligible_principal_cents
        };

        CreditDecision {
            score,
            eligible_principal_cents,
            score_band,
            months_active: active,
        }
    }
}
