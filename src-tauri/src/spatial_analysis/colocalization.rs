use serde::{Deserialize, Serialize};

/// Colocalization statistical results (Pearson, Thresholded Manders, Costes, MOC, Li's ICQ)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ColocalizationResult {
    /// Pearson's Correlation Coefficient (-1.0 to +1.0)
    pub pearson_r: f64,
    /// Manders' Thresholded Coefficient tM1 (fraction of Ch1 intensity where Ch2 >= t2)
    pub manders_m1: f64,
    /// Manders' Thresholded Coefficient tM2 (fraction of Ch2 intensity where Ch1 >= t1)
    pub manders_m2: f64,
    /// Manders' Overlap Coefficient R (0.0 to 1.0)
    pub manders_overlap_r: f64,
    /// Li's Intensity Correlation Quotient (-0.5 to +0.5)
    pub li_icq: f64,
    /// Costes automated (or applied) threshold for Channel 1
    pub costes_threshold_ch1: u8,
    /// Costes automated (or applied) threshold for Channel 2
    pub costes_threshold_ch2: u8,
    /// Costes orthogonal linear regression slope (Ch2 = slope * Ch1 + intercept)
    pub costes_slope: f64,
    /// Costes orthogonal linear regression intercept
    pub costes_intercept: f64,
    /// Fraction of pixels where Ch1 >= t1 AND Ch2 >= t2 (0.0 to 1.0)
    pub colocalized_fraction: f64,
    /// Number of co-analyzed pixels
    pub sample_count: usize,
}

pub struct ColocalizationEngine;

impl ColocalizationEngine {
    /// Performs quantitative colocalization using Costes auto-thresholding (or manual overrides).
    pub fn analyze(ch1: &[u8], ch2: &[u8]) -> ColocalizationResult {
        Self::analyze_with_thresholds(ch1, ch2, None, None)
    }

    pub fn analyze_with_thresholds(
        ch1: &[u8],
        ch2: &[u8],
        manual_t1: Option<u8>,
        manual_t2: Option<u8>,
    ) -> ColocalizationResult {
        let n = ch1.len().min(ch2.len());
        if n == 0 {
            return ColocalizationResult {
                pearson_r: 0.0,
                manders_m1: 0.0,
                manders_m2: 0.0,
                manders_overlap_r: 0.0,
                li_icq: 0.0,
                costes_threshold_ch1: 0,
                costes_threshold_ch2: 0,
                costes_slope: 1.0,
                costes_intercept: 0.0,
                colocalized_fraction: 0.0,
                sample_count: 0,
            };
        }

        let mut sum_1 = 0.0f64;
        let mut sum_2 = 0.0f64;
        let mut sum_sq_1 = 0.0f64;
        let mut sum_sq_2 = 0.0f64;
        let mut sum_prod = 0.0f64;
        let mut max_1 = 0u8;

        for i in 0..n {
            let v1 = ch1[i] as f64;
            let v2 = ch2[i] as f64;
            sum_1 += v1;
            sum_2 += v2;
            sum_sq_1 += v1 * v1;
            sum_sq_2 += v2 * v2;
            sum_prod += v1 * v2;
            if ch1[i] > max_1 {
                max_1 = ch1[i];
            }
        }

        let mean_1 = sum_1 / (n as f64);
        let mean_2 = sum_2 / (n as f64);

        let mut numer = 0.0f64;
        let mut den_1 = 0.0f64;
        let mut den_2 = 0.0f64;
        let mut pdm_pos_count = 0usize;

        for i in 0..n {
            let d1 = ch1[i] as f64 - mean_1;
            let d2 = ch2[i] as f64 - mean_2;
            numer += d1 * d2;
            den_1 += d1 * d1;
            den_2 += d2 * d2;
            if d1 * d2 > 0.0 {
                pdm_pos_count += 1;
            }
        }

        let denom = (den_1 * den_2).sqrt();
        let pearson_r = if denom > 1e-10 { numer / denom } else { 0.0 };
        let moc_denom = (sum_sq_1 * sum_sq_2).sqrt();
        let manders_overlap_r = if moc_denom > 1e-10 { sum_prod / moc_denom } else { 0.0 };
        let li_icq = (pdm_pos_count as f64 / n as f64) - 0.5;

        // Costes orthogonal regression: Ch2 = a * Ch1 + b
        let (slope, intercept) = if numer.abs() > 1e-9 {
            let diff = den_2 - den_1;
            let disc = (diff * diff + 4.0 * numer * numer).sqrt();
            let a = (diff + disc) / (2.0 * numer);
            let a_clamped = if a.is_finite() && a > 0.05 && a < 20.0 { a } else { 1.0 };
            (a_clamped, mean_2 - a_clamped * mean_1)
        } else {
            (1.0, mean_2 - mean_1)
        };

        // Costes threshold determination via step-down Pearson-below-threshold <= 0
        // Stride sampling for very large images keeps threshold estimation < 5ms
        let stride = (n / 150_000).max(1);
        let (auto_t1, auto_t2) = if max_1 <= 2 {
            (1u8, 1u8)
        } else {
            let pearson_below = |t1_cand: u8| -> f64 {
                let t2_cand = ((slope * t1_cand as f64 + intercept).round()).clamp(1.0, 254.0) as u8;
                let mut cnt = 0usize;
                let mut sx = 0.0f64;
                let mut sy = 0.0f64;
                let mut sxx = 0.0f64;
                let mut syy = 0.0f64;
                let mut sxy = 0.0f64;
                for i in (0..n).step_by(stride) {
                    if ch1[i] < t1_cand && ch2[i] < t2_cand {
                        let x = ch1[i] as f64;
                        let y = ch2[i] as f64;
                        sx += x;
                        sy += y;
                        sxx += x * x;
                        syy += y * y;
                        sxy += x * y;
                        cnt += 1;
                    }
                }
                if cnt < 16 {
                    return 0.0;
                }
                let fcnt = cnt as f64;
                let cov = sxy - (sx * sy) / fcnt;
                let vx = sxx - (sx * sx) / fcnt;
                let vy = syy - (sy * sy) / fcnt;
                let d = (vx * vy).sqrt();
                if d > 1e-9 { cov / d } else { 0.0 }
            };

            let mut lo = 1u8;
            let mut hi = max_1.max(2);
            let mut best_t1 = ((mean_1 * 0.75).clamp(1.0, 254.0).round()) as u8;
            // Bisection on descending Pearson correlation below threshold
            for _ in 0..10 {
                if lo > hi {
                    break;
                }
                let mid = lo + (hi - lo) / 2;
                let r_below = pearson_below(mid);
                if r_below <= 0.02 {
                    best_t1 = mid;
                    lo = mid.saturating_add(1);
                } else {
                    if mid == 0 {
                        break;
                    }
                    hi = mid - 1;
                }
            }
            let best_t2 = ((slope * best_t1 as f64 + intercept).round()).clamp(1.0, 254.0) as u8;
            (best_t1, best_t2)
        };

        let th1 = manual_t1.unwrap_or(auto_t1);
        let th2 = manual_t2.unwrap_or(auto_t2);

        // Thresholded Manders' split coefficients tM1 & tM2 (Manders et al. 1993 + Costes)
        let mut coloc_intensity_1 = 0.0f64;
        let mut coloc_intensity_2 = 0.0f64;
        let mut coloc_pixels = 0usize;

        for i in 0..n {
            let v1 = ch1[i] as f64;
            let v2 = ch2[i] as f64;

            if ch2[i] >= th2 {
                coloc_intensity_1 += v1;
            }
            if ch1[i] >= th1 {
                coloc_intensity_2 += v2;
            }
            if ch1[i] >= th1 && ch2[i] >= th2 {
                coloc_pixels += 1;
            }
        }

        let manders_m1 = if sum_1 > 1e-6 { coloc_intensity_1 / sum_1 } else { 0.0 };
        let manders_m2 = if sum_2 > 1e-6 { coloc_intensity_2 / sum_2 } else { 0.0 };

        ColocalizationResult {
            pearson_r,
            manders_m1,
            manders_m2,
            manders_overlap_r,
            li_icq,
            costes_threshold_ch1: th1,
            costes_threshold_ch2: th2,
            costes_slope: slope,
            costes_intercept: intercept,
            colocalized_fraction: coloc_pixels as f64 / n as f64,
            sample_count: n,
        }
    }

    /// Generates Product of the Differences from the Mean (PDM) spatial map (COLOC-06)
    pub fn compute_pdm_map(ch1: &[u8], ch2: &[u8]) -> Vec<f32> {
        let n = ch1.len().min(ch2.len());
        let mut pdm = vec![0.0f32; n];
        if n == 0 {
            return pdm;
        }

        let mean_1 = ch1.iter().map(|&v| v as f64).sum::<f64>() / (n as f64);
        let mean_2 = ch2.iter().map(|&v| v as f64).sum::<f64>() / (n as f64);

        for i in 0..n {
            let d1 = (ch1[i] as f64) - mean_1;
            let d2 = (ch2[i] as f64) - mean_2;
            pdm[i] = (d1 * d2) as f32;
        }

        pdm
    }

    /// Computes a 2D joint intensity cytofluorogram histogram (`bins x bins`, row-major y=ch2, x=ch1).
    pub fn compute_cytofluorogram(ch1: &[u8], ch2: &[u8], bins: usize) -> Vec<u32> {
        let b = bins.clamp(16, 128);
        let mut hist = vec![0u32; b * b];
        let n = ch1.len().min(ch2.len());
        for i in 0..n {
            let bx = ((ch1[i] as usize * b) / 256).min(b - 1);
            let by = ((ch2[i] as usize * b) / 256).min(b - 1);
            hist[by * b + bx] = hist[by * b + bx].saturating_add(1);
        }
        hist
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_colocalization_correlated_vs_segregated() {
        let ch1: Vec<u8> = (0..100).map(|i| ((i % 10) * 25) as u8).collect();
        let ch2_pos = ch1.clone();
        let res_pos = ColocalizationEngine::analyze(&ch1, &ch2_pos);
        assert!(res_pos.pearson_r > 0.99);
        assert!(res_pos.li_icq > 0.4);
        assert!(res_pos.manders_overlap_r > 0.99);

        let ch2_neg: Vec<u8> = ch1.iter().map(|&v| 225u8.saturating_sub(v)).collect();
        let res_neg = ColocalizationEngine::analyze(&ch1, &ch2_neg);
        assert!(res_neg.pearson_r < -0.99);
        assert!(res_neg.li_icq < -0.4);

        let hist = ColocalizationEngine::compute_cytofluorogram(&ch1, &ch2_pos, 32);
        assert_eq!(hist.len(), 32 * 32);
        assert_eq!(hist.iter().sum::<u32>(), 100);
    }
}
