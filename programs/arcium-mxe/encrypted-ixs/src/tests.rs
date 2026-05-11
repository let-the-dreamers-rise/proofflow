//! Plaintext sanity tests for the scoring function. These compile against a
//! minimal stand-in for the Arcis types so the math can be validated without
//! booting an MPC cluster. The compiled circuit is tested separately via
//! `arcium test` against devnet.

#[cfg(test)]
#[allow(dead_code, clippy::module_inception)]
mod plaintext {
    /// Mirror of `circuits::RevenueInput` used for plaintext tests.
    pub struct RevenueInput {
        pub monthly_revenue_cents: [u64; 12],
        pub months_active: u8,
    }

    pub struct CreditDecision {
        pub score: u16,
        pub eligible_principal_cents: u64,
        pub score_band: u8,
        pub months_active: u8,
    }

    /// Plaintext duplicate of `circuits::compute_decision` for unit tests.
    pub fn compute_decision(input: RevenueInput) -> CreditDecision {
        let revenue = input.monthly_revenue_cents;
        let months_active = input.months_active;

        let mut sum_cents: u64 = 0;
        for v in revenue.iter() {
            sum_cents += v;
        }
        let active = if months_active == 0 { 1u8 } else { months_active };
        let mean_cents: u64 = sum_cents / active as u64;

        let mut max_recent: u64 = revenue[6];
        let mut min_recent: u64 = revenue[6];
        for &v in revenue.iter().skip(7) {
            if v > max_recent {
                max_recent = v;
            }
            if v < min_recent {
                min_recent = v;
            }
        }
        let volatility_cents: u64 = max_recent - min_recent;
        let recent_3: u64 = revenue[9] + revenue[10] + revenue[11];
        let prior_3: u64 = revenue[6] + revenue[7] + revenue[8];
        let growth_positive = recent_3 >= prior_3;
        let growth_magnitude: u64 = if growth_positive {
            recent_3 - prior_3
        } else {
            prior_3 - recent_3
        };

        const BASE_CENTI: u64 = 40_000;

        let mean_capped = mean_cents.min(30_000_000);
        let mean_signal_centi: u64 = mean_capped / 1_000;
        let mean_per_pct: u64 = (mean_cents / 100).max(1);
        let growth_centi_capped: u64 = (growth_magnitude / mean_per_pct).min(200);
        let vol_centi_capped: u64 = (volatility_cents / mean_per_pct).min(250);
        let months_bonus_centi: u64 = if active >= 6 { ((active - 6) as u64) * 10 } else { 0 };

        let mut centi_score: u64 = BASE_CENTI + mean_signal_centi + months_bonus_centi;
        centi_score = if growth_positive {
            centi_score + growth_centi_capped
        } else {
            centi_score.saturating_sub(growth_centi_capped)
        };
        centi_score = centi_score.saturating_sub(vol_centi_capped);

        let mut score: u16 = (centi_score / 100) as u16;
        if score > 1000 {
            score = 1000;
        }

        let score_band: u8 = if score >= 750 {
            0
        } else if score >= 600 {
            1
        } else if score >= 450 {
            2
        } else {
            3
        };

        let factor_num: u64 = match score_band {
            0 => 3,
            1 => 2,
            2 => 1,
            _ => 0,
        };
        let factor_den: u64 = 2;
        let mut eligible_principal_cents: u64 = (mean_cents * factor_num) / factor_den;
        let cap: u64 = mean_cents * 6;
        if eligible_principal_cents > cap {
            eligible_principal_cents = cap;
        }

        CreditDecision {
            score,
            eligible_principal_cents,
            score_band,
            months_active: active,
        }
    }

    #[test]
    fn healthy_indian_smb_band_b() {
        // ~₹4 lakh/month ≈ $4,800 ≈ 480_000 cents, mild seasonality.
        let revenue = [
            440_000, 460_000, 470_000, 450_000, 480_000, 490_000, 500_000, 510_000, 495_000,
            520_000, 530_000, 540_000,
        ];
        let out = compute_decision(RevenueInput {
            monthly_revenue_cents: revenue,
            months_active: 12,
        });
        assert!(out.score >= 600 && out.score < 750, "score = {}", out.score);
        assert_eq!(out.score_band, 1);
        assert!(out.eligible_principal_cents > 0);
    }

    #[test]
    fn high_growth_band_a() {
        let revenue = [
            100_000, 120_000, 150_000, 180_000, 220_000, 260_000, 320_000, 400_000, 500_000,
            620_000, 760_000, 940_000,
        ];
        let out = compute_decision(RevenueInput {
            monthly_revenue_cents: revenue,
            months_active: 12,
        });
        assert!(out.score >= 600, "growth merchant score = {}", out.score);
        assert!(out.score_band <= 1);
    }

    #[test]
    fn volatile_low_band_c() {
        let revenue = [
            10_000, 200_000, 5_000, 300_000, 8_000, 250_000, 6_000, 280_000, 11_000, 270_000,
            7_000, 290_000,
        ];
        let out = compute_decision(RevenueInput {
            monthly_revenue_cents: revenue,
            months_active: 12,
        });
        assert!(out.score < 600, "volatile merchant score = {}", out.score);
    }

    #[test]
    fn ineligible_thin_file() {
        let revenue = [50_000, 60_000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        let out = compute_decision(RevenueInput {
            monthly_revenue_cents: revenue,
            months_active: 2,
        });
        assert_eq!(out.score_band, 3);
        assert_eq!(out.eligible_principal_cents, 0);
    }
}
