use serde::{Deserialize, Serialize};

/// Registration alignment quality assessment metrics (REG-06)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegistrationMetrics {
    pub mse: f64,
    pub ncc: f64,
    pub mutual_samples: usize,
}

pub struct RegistrationEvaluator;

impl RegistrationEvaluator {
    /// Computes MSE (Mean Squared Error) and NCC (Normalized Cross-Correlation)
    pub fn evaluate(img_a: &[u8], img_b: &[u8]) -> RegistrationMetrics {
        let n = img_a.len().min(img_b.len());
        if n == 0 {
            return RegistrationMetrics {
                mse: 0.0,
                ncc: 0.0,
                mutual_samples: 0,
            };
        }

        let mut sum_a = 0.0f64;
        let mut sum_b = 0.0f64;
        let mut sum_sq_diff = 0.0f64;

        for i in 0..n {
            let a = img_a[i] as f64;
            let b = img_b[i] as f64;
            sum_a += a;
            sum_b += b;
            let diff = a - b;
            sum_sq_diff += diff * diff;
        }

        let mse = sum_sq_diff / (n as f64);
        let mean_a = sum_a / (n as f64);
        let mean_b = sum_b / (n as f64);

        let mut numer = 0.0f64;
        let mut den_a = 0.0f64;
        let mut den_b = 0.0f64;

        for i in 0..n {
            let da = img_a[i] as f64 - mean_a;
            let db = img_b[i] as f64 - mean_b;
            numer += da * db;
            den_a += da * da;
            den_b += db * db;
        }

        let denom = (den_a * den_b).sqrt();
        let ncc = if denom > 1e-10 { numer / denom } else { 0.0 };

        RegistrationMetrics {
            mse,
            ncc,
            mutual_samples: n,
        }
    }

    /// Computes absolute difference image for visual overlay / flicker check (REG-08)
    pub fn difference_image(img_a: &[u8], img_b: &[u8]) -> Vec<u8> {
        let n = img_a.len().min(img_b.len());
        let mut diff = vec![0u8; n];
        for i in 0..n {
            let d = (img_a[i] as i16 - img_b[i] as i16).abs();
            diff[i] = d.min(255) as u8;
        }
        diff
    }

    /// Generates an RGBA difference heatmap (dark blue = aligned, amber/red = mismatch)
    pub fn difference_heatmap_rgba(fixed_gray: &[u8], aligned_gray: &[u8], w: usize, h: usize) -> Vec<u8> {
        let n = (w * h).min(fixed_gray.len()).min(aligned_gray.len());
        let mut out = vec![0u8; w * h * 4];
        for i in 0..n {
            let d = (fixed_gray[i] as i16 - aligned_gray[i] as i16).unsigned_abs().min(255) as f32 / 255.0;
            let idx = i * 4;
            if d < 0.25 {
                let t = d / 0.25;
                out[idx] = (10.0 + 30.0 * t) as u8;
                out[idx + 1] = (20.0 + 140.0 * t) as u8;
                out[idx + 2] = (50.0 + 180.0 * t) as u8;
            } else if d < 0.6 {
                let t = (d - 0.25) / 0.35;
                out[idx] = (40.0 + 205.0 * t) as u8;
                out[idx + 1] = (160.0 + 40.0 * t) as u8;
                out[idx + 2] = (230.0 - 180.0 * t) as u8;
            } else {
                let t = (d - 0.6) / 0.4;
                out[idx] = 255;
                out[idx + 1] = (200.0 - 160.0 * t).max(30.0) as u8;
                out[idx + 2] = (50.0 - 30.0 * t).max(20.0) as u8;
            }
            out[idx + 3] = 255;
        }
        out
    }

    /// Interleaves Fixed and Aligned RGBA images in a checkerboard grid for crisp edge inspection
    pub fn checkerboard_rgba(
        fixed_rgba: &[u8],
        aligned_rgba: &[u8],
        w: usize,
        h: usize,
        tile_size: usize,
    ) -> Vec<u8> {
        let ts = tile_size.max(8);
        let n = (w * h).min(fixed_rgba.len() / 4).min(aligned_rgba.len() / 4);
        let mut out = vec![0u8; w * h * 4];
        for i in 0..n {
            let x = i % w;
            let y = i / w;
            let use_fixed = ((x / ts) + (y / ts)) % 2 == 0;
            let src = if use_fixed { fixed_rgba } else { aligned_rgba };
            let off = i * 4;
            out[off..off + 4].copy_from_slice(&src[off..off + 4]);
        }
        out
    }

    /// Generates Red-Cyan Anaglyph overlay (Red = Fixed, Cyan = Aligned; white/gray = perfect match)
    pub fn anaglyph_rgba(fixed_gray: &[u8], aligned_gray: &[u8], w: usize, h: usize) -> Vec<u8> {
        let n = (w * h).min(fixed_gray.len()).min(aligned_gray.len());
        let mut out = vec![0u8; w * h * 4];
        for i in 0..n {
            let f = fixed_gray[i];
            let m = aligned_gray[i];
            let off = i * 4;
            out[off] = f;
            out[off + 1] = m;
            out[off + 2] = m;
            out[off + 3] = 255;
        }
        out
    }
}
