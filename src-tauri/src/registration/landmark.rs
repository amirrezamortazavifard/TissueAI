use crate::registration::transform::AffineTransform;
use crate::roi::geometry::Point2D;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LandmarkPair {
    pub source: Point2D,
    pub target: Point2D,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LandmarkResiduals {
    pub per_pair_errors: Vec<f64>,
    pub rms_error: f64,
    pub max_error: f64,
}

pub struct LandmarkEstimator;

impl LandmarkEstimator {
    /// Solves optimal 2D affine transformation from at least 3 landmark pairs using Least Squares
    pub fn estimate_affine(pairs: &[LandmarkPair]) -> Result<AffineTransform, String> {
        if pairs.len() < 3 {
            return Err("At least 3 landmark pairs are required for affine transformation".to_string());
        }

        let mut at_a = [[0.0f64; 3]; 3];
        let mut at_x = [0.0f64; 3];
        let mut at_y = [0.0f64; 3];

        for p in pairs {
            let x = p.source.x;
            let y = p.source.y;
            let xp = p.target.x;
            let yp = p.target.y;

            at_a[0][0] += x * x;
            at_a[0][1] += x * y;
            at_a[0][2] += x;

            at_a[1][0] += y * x;
            at_a[1][1] += y * y;
            at_a[1][2] += y;

            at_a[2][0] += x;
            at_a[2][1] += y;
            at_a[2][2] += 1.0;

            at_x[0] += x * xp;
            at_x[1] += y * xp;
            at_x[2] += xp;

            at_y[0] += x * yp;
            at_y[1] += y * yp;
            at_y[2] += yp;
        }

        let inv_at_a = invert_3x3(&at_a).ok_or_else(|| {
            "Degenerate collinear landmarks; place points non-collinearly or switch to Rigid/Similarity mode".to_string()
        })?;

        let a = inv_at_a[0][0] * at_x[0] + inv_at_a[0][1] * at_x[1] + inv_at_a[0][2] * at_x[2];
        let c = inv_at_a[1][0] * at_x[0] + inv_at_a[1][1] * at_x[1] + inv_at_a[1][2] * at_x[2];
        let tx = inv_at_a[2][0] * at_x[0] + inv_at_a[2][1] * at_x[1] + inv_at_a[2][2] * at_x[2];

        let b = inv_at_a[0][0] * at_y[0] + inv_at_a[0][1] * at_y[1] + inv_at_a[0][2] * at_y[2];
        let d = inv_at_a[1][0] * at_y[0] + inv_at_a[1][1] * at_y[1] + inv_at_a[1][2] * at_y[2];
        let ty = inv_at_a[2][0] * at_y[0] + inv_at_a[2][1] * at_y[1] + inv_at_a[2][2] * at_y[2];

        Ok(AffineTransform { a, b, c, d, tx, ty })
    }

    /// Estimates 2D Rigid or Similarity transform (orthogonal rotation + translation [+ optional uniform scale])
    /// from >= 2 landmark pairs without introducing shear distortion.
    pub fn estimate_similarity(pairs: &[LandmarkPair], allow_scale: bool) -> Result<AffineTransform, String> {
        if pairs.len() < 2 {
            return Err("At least 2 landmark pairs are required for rigid/similarity transform".to_string());
        }
        let n = pairs.len() as f64;
        let (mut sx, mut sy, mut dx, mut dy) = (0.0, 0.0, 0.0, 0.0);
        for p in pairs {
            sx += p.source.x;
            sy += p.source.y;
            dx += p.target.x;
            dy += p.target.y;
        }
        let msx = sx / n;
        let msy = sy / n;
        let mdx = dx / n;
        let mdy = dy / n;

        let mut num_c = 0.0;
        let mut num_s = 0.0;
        let mut den_src = 0.0;
        for p in pairs {
            let ux = p.source.x - msx;
            let uy = p.source.y - msy;
            let vx = p.target.x - mdx;
            let vy = p.target.y - mdy;
            num_c += ux * vx + uy * vy;
            num_s += ux * vy - uy * vx;
            den_src += ux * ux + uy * uy;
        }
        if den_src < 1e-12 {
            return Err("Identical source landmark coordinates; place landmarks further apart".to_string());
        }
        let norm = (num_c * num_c + num_s * num_s).sqrt().max(1e-12);
        let scale = if allow_scale { norm / den_src } else { 1.0 };
        let cos_a = num_c / norm;
        let sin_a = num_s / norm;

        let a = scale * cos_a;
        let b = scale * sin_a;
        let c = -scale * sin_a;
        let d = scale * cos_a;
        let tx = mdx - (a * msx + c * msy);
        let ty = mdy - (b * msx + d * msy);
        Ok(AffineTransform { a, b, c, d, tx, ty })
    }

    pub fn estimate_by_model(pairs: &[LandmarkPair], model: &str) -> Result<AffineTransform, String> {
        match model {
            "rigid" => Self::estimate_similarity(pairs, false),
            "similarity" => Self::estimate_similarity(pairs, true),
            _ => Self::estimate_affine(pairs),
        }
    }

    /// Computes per-pair Euclidean registration error (Target Registration / Fiducial Error in px).
    pub fn compute_residuals(pairs: &[LandmarkPair], transform: &AffineTransform) -> LandmarkResiduals {
        if pairs.is_empty() {
            return LandmarkResiduals {
                per_pair_errors: vec![],
                rms_error: 0.0,
                max_error: 0.0,
            };
        }
        let mut per_pair_errors = Vec::with_capacity(pairs.len());
        let mut sq_sum = 0.0;
        let mut max_err = 0.0f64;
        for p in pairs {
            let mapped = transform.transform_point(&p.source);
            let err = ((mapped.x - p.target.x).powi(2) + (mapped.y - p.target.y).powi(2)).sqrt();
            sq_sum += err * err;
            if err > max_err {
                max_err = err;
            }
            per_pair_errors.push(err);
        }
        LandmarkResiduals {
            rms_error: (sq_sum / pairs.len() as f64).sqrt(),
            max_error: max_err,
            per_pair_errors,
        }
    }
}

fn invert_3x3(m: &[[f64; 3]; 3]) -> Option<[[f64; 3]; 3]> {
    let det = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
        - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
        + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);

    if det.abs() < 1e-12 {
        return None;
    }

    let inv_det = 1.0 / det;
    Some([
        [
            (m[1][1] * m[2][2] - m[1][2] * m[2][1]) * inv_det,
            (m[0][2] * m[2][1] - m[0][1] * m[2][2]) * inv_det,
            (m[0][1] * m[1][2] - m[0][2] * m[1][1]) * inv_det,
        ],
        [
            (m[1][2] * m[2][0] - m[1][0] * m[2][2]) * inv_det,
            (m[0][0] * m[2][2] - m[0][2] * m[2][0]) * inv_det,
            (m[0][2] * m[1][0] - m[0][0] * m[1][2]) * inv_det,
        ],
        [
            (m[1][0] * m[2][1] - m[1][1] * m[2][0]) * inv_det,
            (m[0][1] * m[2][0] - m[0][0] * m[2][1]) * inv_det,
            (m[0][0] * m[1][1] - m[0][1] * m[1][0]) * inv_det,
        ],
    ])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_affine_and_rigid_landmark_recovery_with_residuals() {
        let pairs = vec![
            LandmarkPair { source: Point2D { x: 10.0, y: 10.0 }, target: Point2D { x: 20.0, y: 25.0 } },
            LandmarkPair { source: Point2D { x: 110.0, y: 10.0 }, target: Point2D { x: 120.0, y: 25.0 } },
            LandmarkPair { source: Point2D { x: 10.0, y: 110.0 }, target: Point2D { x: 20.0, y: 125.0 } },
        ];
        let affine = LandmarkEstimator::estimate_by_model(&pairs, "affine").unwrap();
        let res = LandmarkEstimator::compute_residuals(&pairs, &affine);
        assert!(res.rms_error < 1e-6);

        let rigid = LandmarkEstimator::estimate_by_model(&pairs[..2], "rigid").unwrap();
        let res_r = LandmarkEstimator::compute_residuals(&pairs, &rigid);
        assert!(res_r.rms_error < 1e-6);
    }
}
