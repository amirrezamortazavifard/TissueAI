use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DescriptiveStats {
    pub n: usize,
    pub mean: f64,
    pub std_dev: f64,
    pub median: f64,
    pub q1: f64,
    pub q3: f64,
    pub iqr: f64,
    pub min: f64,
    pub max: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HypothesisTestResult {
    pub test_name: String,
    pub statistic: f64,
    pub p_value: f64,
    pub significant_005: bool,
    pub group_a_n: usize,
    pub group_b_n: usize,
    pub group_a_mean: f64,
    pub group_b_mean: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CorrelationResult {
    pub method: String,
    pub rho: f64,
    pub p_value: f64,
    pub n: usize,
}

pub struct BiostatisticsEngine;

impl BiostatisticsEngine {
    pub fn descriptive_stats(values: &[f64]) -> Option<DescriptiveStats> {
        let mut clean: Vec<f64> = values.iter().copied().filter(|v| v.is_finite()).collect();
        if clean.is_empty() {
            return None;
        }
        clean.sort_by(|a, b| a.total_cmp(b));
        let n = clean.len();
        let mean = clean.iter().sum::<f64>() / n as f64;
        let var = if n > 1 {
            clean.iter().map(|v| (v - mean).powi(2)).sum::<f64>() / (n - 1) as f64
        } else {
            0.0
        };
        let median = percentile_sorted(&clean, 0.5);
        let q1 = percentile_sorted(&clean, 0.25);
        let q3 = percentile_sorted(&clean, 0.75);
        Some(DescriptiveStats {
            n,
            mean,
            std_dev: var.sqrt(),
            median,
            q1,
            q3,
            iqr: q3 - q1,
            min: clean[0],
            max: clean[n - 1],
        })
    }

    pub fn welch_t_test(a: &[f64], b: &[f64]) -> Result<HypothesisTestResult, String> {
        let sa = Self::descriptive_stats(a).ok_or("Group A has no finite values")?;
        let sb = Self::descriptive_stats(b).ok_or("Group B has no finite values")?;
        if sa.n < 2 || sb.n < 2 {
            return Err("Welch's t-test requires at least 2 observations per group".to_string());
        }
        let va = sa.std_dev * sa.std_dev / sa.n as f64;
        let vb = sb.std_dev * sb.std_dev / sb.n as f64;
        let se = (va + vb).sqrt();
        if se <= 1e-15 {
            return Ok(HypothesisTestResult {
                test_name: "Welch's t-test".to_string(),
                statistic: 0.0,
                p_value: 1.0,
                significant_005: false,
                group_a_n: sa.n,
                group_b_n: sb.n,
                group_a_mean: sa.mean,
                group_b_mean: sb.mean,
            });
        }
        let t = (sa.mean - sb.mean) / se;
        let df_num = (va + vb).powi(2);
        let df_den =
            (va * va) / (sa.n as f64 - 1.0) + (vb * vb) / (sb.n as f64 - 1.0);
        let df = (df_num / df_den.max(1e-15)).max(1.0);
        let p_value = two_tailed_student_t_p(t.abs(), df).clamp(0.0, 1.0);

        Ok(HypothesisTestResult {
            test_name: "Welch's t-test".to_string(),
            statistic: t,
            p_value,
            significant_005: p_value < 0.05,
            group_a_n: sa.n,
            group_b_n: sb.n,
            group_a_mean: sa.mean,
            group_b_mean: sb.mean,
        })
    }

    pub fn mann_whitney_u(a: &[f64], b: &[f64]) -> Result<HypothesisTestResult, String> {
        let ca: Vec<f64> = a.iter().copied().filter(|v| v.is_finite()).collect();
        let cb: Vec<f64> = b.iter().copied().filter(|v| v.is_finite()).collect();
        if ca.is_empty() || cb.is_empty() {
            return Err("Mann-Whitney U test requires non-empty groups".to_string());
        }
        let n1 = ca.len();
        let n2 = cb.len();
        let mean_a = ca.iter().sum::<f64>() / n1 as f64;
        let mean_b = cb.iter().sum::<f64>() / n2 as f64;

        let mut combined: Vec<(f64, u8)> = Vec::with_capacity(n1 + n2);
        for &v in &ca {
            combined.push((v, 0));
        }
        for &v in &cb {
            combined.push((v, 1));
        }
        combined.sort_by(|x, y| x.0.total_cmp(&y.0));

        let mut r1 = 0.0f64;
        let mut tie_sum = 0.0f64;
        let mut i = 0;
        while i < combined.len() {
            let mut j = i + 1;
            while j < combined.len() && (combined[j].0 - combined[i].0).abs() <= 1e-12 {
                j += 1;
            }
            let avg_rank = ((i + 1) + j) as f64 / 2.0;
            let count = (j - i) as f64;
            if count > 1.0 {
                tie_sum += count.powi(3) - count;
            }
            for k in i..j {
                if combined[k].1 == 0 {
                    r1 += avg_rank;
                }
            }
            i = j;
        }

        let u1 = r1 - (n1 as f64 * (n1 as f64 + 1.0)) / 2.0;
        let u2 = (n1 as f64 * n2 as f64) - u1;
        let u = u1.min(u2);

        let n_total = (n1 + n2) as f64;
        let mu = (n1 as f64 * n2 as f64) / 2.0;
        let tie_corr = 1.0 - tie_sum / (n_total.powi(3) - n_total).max(1.0);
        let sigma = ((n1 as f64 * n2 as f64 * (n_total + 1.0) / 12.0) * tie_corr.max(0.0)).sqrt();

        let p_value = if sigma <= 1e-15 {
            1.0
        } else {
            let z = ((u - mu).abs() - 0.5).max(0.0) / sigma;
            two_tailed_normal_p(z).clamp(0.0, 1.0)
        };

        Ok(HypothesisTestResult {
            test_name: "Mann-Whitney U".to_string(),
            statistic: u,
            p_value,
            significant_005: p_value < 0.05,
            group_a_n: n1,
            group_b_n: n2,
            group_a_mean: mean_a,
            group_b_mean: mean_b,
        })
    }

    pub fn spearman_correlation(x: &[f64], y: &[f64]) -> Result<CorrelationResult, String> {
        if x.len() != y.len() || x.len() < 3 {
            return Err("Spearman correlation requires equal-length slices with n >= 3".to_string());
        }
        let pairs: Vec<(f64, f64)> = x
            .iter()
            .copied()
            .zip(y.iter().copied())
            .filter(|(a, b)| a.is_finite() && b.is_finite())
            .collect();
        let n = pairs.len();
        if n < 3 {
            return Err("Fewer than 3 finite pairs for Spearman correlation".to_string());
        }

        let rx = average_ranks(&pairs.iter().map(|p| p.0).collect::<Vec<_>>());
        let ry = average_ranks(&pairs.iter().map(|p| p.1).collect::<Vec<_>>());
        let mean_rx = rx.iter().sum::<f64>() / n as f64;
        let mean_ry = ry.iter().sum::<f64>() / n as f64;

        let mut num = 0.0;
        let mut den_x = 0.0;
        let mut den_y = 0.0;
        for i in 0..n {
            let dx = rx[i] - mean_rx;
            let dy = ry[i] - mean_ry;
            num += dx * dy;
            den_x += dx * dx;
            den_y += dy * dy;
        }
        let den = (den_x * den_y).sqrt();
        let rho = if den > 1e-15 { (num / den).clamp(-1.0, 1.0) } else { 0.0 };
        let p_value = if (1.0 - rho * rho) <= 1e-12 {
            0.0
        } else {
            let df = (n - 2) as f64;
            let t = rho.abs() * (df / (1.0 - rho * rho)).sqrt();
            two_tailed_student_t_p(t, df).clamp(0.0, 1.0)
        };

        Ok(CorrelationResult {
            method: "Spearman rank".to_string(),
            rho,
            p_value,
            n,
        })
    }
}

fn percentile_sorted(sorted: &[f64], p: f64) -> f64 {
    if sorted.len() == 1 {
        return sorted[0];
    }
    let idx = p * (sorted.len() - 1) as f64;
    let lo = idx.floor() as usize;
    let hi = idx.ceil() as usize;
    let frac = idx - lo as f64;
    sorted[lo] * (1.0 - frac) + sorted[hi] * frac
}

fn average_ranks(vals: &[f64]) -> Vec<f64> {
    let mut indexed: Vec<(usize, f64)> = vals.iter().copied().enumerate().collect();
    indexed.sort_by(|a, b| a.1.total_cmp(&b.1));
    let mut ranks = vec![0.0; vals.len()];
    let mut i = 0;
    while i < indexed.len() {
        let mut j = i + 1;
        while j < indexed.len() && (indexed[j].1 - indexed[i].1).abs() <= 1e-12 {
            j += 1;
        }
        let avg = ((i + 1) + j) as f64 / 2.0;
        for k in i..j {
            ranks[indexed[k].0] = avg;
        }
        i = j;
    }
    ranks
}

fn two_tailed_normal_p(z: f64) -> f64 {
    // Abramowitz & Stegun 7.1.26 erfc approximation
    let x = z.abs() / std::f64::consts::SQRT_2;
    let t = 1.0 / (1.0 + 0.3275911 * x);
    let poly = t
        * (0.254829592
            + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
    (poly * (-x * x).exp()).clamp(0.0, 1.0)
}

fn two_tailed_student_t_p(t: f64, df: f64) -> f64 {
    if df > 200.0 {
        return two_tailed_normal_p(t);
    }
    // Numerical Simpson integration of Student-t PDF from 0 to |t|
    let n_steps = 200usize;
    let h = t.abs() / n_steps as f64;
    if h <= 1e-15 {
        return 1.0;
    }
    let log_norm = ln_gamma((df + 1.0) / 2.0)
        - ln_gamma(df / 2.0)
        - 0.5 * (df * std::f64::consts::PI).ln();
    let pdf = |x: f64| -> f64 {
        (log_norm - ((df + 1.0) / 2.0) * (1.0 + (x * x) / df).ln()).exp()
    };
    let mut sum = pdf(0.0) + pdf(t.abs());
    for i in 1..n_steps {
        let x = i as f64 * h;
        sum += (if i % 2 == 0 { 2.0 } else { 4.0 }) * pdf(x);
    }
    let cdf_half = (sum * h / 3.0).clamp(0.0, 0.5);
    (1.0 - 2.0 * cdf_half).clamp(0.0, 1.0)
}

fn ln_gamma(z: f64) -> f64 {
    // Lanczos approximation
    const COEFFS: [f64; 9] = [
        0.99999999999980993,
        676.5203681218851,
        -1259.1392167224028,
        771.32342877765313,
        -176.61502916214059,
        12.507343278686905,
        -0.13857109526572012,
        9.9843695780195716e-6,
        1.5056327351493116e-7,
    ];
    let z = z - 1.0;
    let mut x = COEFFS[0];
    for (i, &c) in COEFFS.iter().enumerate().skip(1) {
        x += c / (z + i as f64);
    }
    let t = z + 7.5;
    0.5 * (2.0 * std::f64::consts::PI).ln() + (z + 0.5) * t.ln() - t + x.ln()
}
