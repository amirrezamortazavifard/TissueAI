use crate::roi::geometry::Point2D;
use serde::{Deserialize, Serialize};

/// 2D Affine Transformation Matrix (REG-02, REG-03)
/// Represented as:
/// [ a  c  tx ]
/// [ b  d  ty ]
/// [ 0  0  1  ]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AffineTransform {
    pub a: f64,
    pub b: f64,
    pub c: f64,
    pub d: f64,
    pub tx: f64,
    pub ty: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TransformDecomposition {
    pub tx: f64,
    pub ty: f64,
    pub rotation_deg: f64,
    pub scale_x: f64,
    pub scale_y: f64,
    pub shear: f64,
}

impl Default for AffineTransform {
    fn default() -> Self {
        Self::identity()
    }
}

impl AffineTransform {
    pub fn identity() -> Self {
        Self {
            a: 1.0,
            b: 0.0,
            c: 0.0,
            d: 1.0,
            tx: 0.0,
            ty: 0.0,
        }
    }

    pub fn translation(tx: f64, ty: f64) -> Self {
        Self {
            a: 1.0,
            b: 0.0,
            c: 0.0,
            d: 1.0,
            tx,
            ty,
        }
    }

    pub fn rotation(angle_rad: f64) -> Self {
        let cos_a = angle_rad.cos();
        let sin_a = angle_rad.sin();
        Self {
            a: cos_a,
            b: sin_a,
            c: -sin_a,
            d: cos_a,
            tx: 0.0,
            ty: 0.0,
        }
    }

    pub fn scale(sx: f64, sy: f64) -> Self {
        Self {
            a: sx,
            b: 0.0,
            c: 0.0,
            d: sy,
            tx: 0.0,
            ty: 0.0,
        }
    }

    /// Decomposes 2D affine matrix into physical translation, rotation, scale, and shear.
    pub fn decompose(&self) -> TransformDecomposition {
        let scale_x = (self.a * self.a + self.b * self.b).sqrt();
        let rotation_rad = self.b.atan2(self.a);
        let det = self.a * self.d - self.b * self.c;
        let shear_num = self.a * self.c + self.b * self.d;
        let shear = if scale_x > 1e-9 { shear_num / (scale_x * scale_x) } else { 0.0 };
        let scale_y_abs = if scale_x > 1e-9 { det / scale_x } else { (self.c * self.c + self.d * self.d).sqrt() };
        TransformDecomposition {
            tx: self.tx,
            ty: self.ty,
            rotation_deg: rotation_rad.to_degrees(),
            scale_x,
            scale_y: scale_y_abs,
            shear,
        }
    }

    /// Multiply this transform with another (this * other)
    pub fn compose(&self, other: &Self) -> Self {
        Self {
            a: self.a * other.a + self.c * other.b,
            b: self.b * other.a + self.d * other.b,
            c: self.a * other.c + self.c * other.d,
            d: self.b * other.c + self.d * other.d,
            tx: self.a * other.tx + self.c * other.ty + self.tx,
            ty: self.b * other.tx + self.d * other.ty + self.ty,
        }
    }

    /// Inverts the affine transformation matrix
    pub fn inverse(&self) -> Option<Self> {
        let det = self.a * self.d - self.b * self.c;
        if det.abs() < 1e-12 {
            return None;
        }

        let inv_det = 1.0 / det;
        let inv_a = self.d * inv_det;
        let inv_b = -self.b * inv_det;
        let inv_c = -self.c * inv_det;
        let inv_d = self.a * inv_det;
        let inv_tx = (self.c * self.ty - self.d * self.tx) * inv_det;
        let inv_ty = (self.b * self.tx - self.a * self.ty) * inv_det;

        Some(Self {
            a: inv_a,
            b: inv_b,
            c: inv_c,
            d: inv_d,
            tx: inv_tx,
            ty: inv_ty,
        })
    }

    /// Transforms a single 2D point: (x', y') = M * (x, y)
    pub fn transform_point(&self, p: &Point2D) -> Point2D {
        Point2D {
            x: self.a * p.x + self.c * p.y + self.tx,
            y: self.b * p.x + self.d * p.y + self.ty,
        }
    }

    /// Resamples a grayscale image buffer using inverse mapping with bilinear interpolation (REG-05)
    pub fn resample_bilinear(
        &self,
        src: &[u8],
        src_w: usize,
        src_h: usize,
        dst_w: usize,
        dst_h: usize,
    ) -> Vec<u8> {
        let mut dst = vec![0u8; dst_w * dst_h];
        if src_w < 2 || src_h < 2 || dst_w == 0 || dst_h == 0 || src.len() < src_w * src_h {
            return dst;
        }
        let inv = match self.inverse() {
            Some(m) => m,
            None => return dst,
        };

        let max_sx = (src_w - 1) as f64;
        let max_sy = (src_h - 1) as f64;

        for dy in 0..dst_h {
            for dx in 0..dst_w {
                let target_p = Point2D {
                    x: dx as f64,
                    y: dy as f64,
                };
                let src_p = inv.transform_point(&target_p);

                let sx = src_p.x;
                let sy = src_p.y;

                if sx >= 0.0 && sx < max_sx && sy >= 0.0 && sy < max_sy {
                    let x0 = sx.floor() as usize;
                    let y0 = sy.floor() as usize;
                    let x1 = x0 + 1;
                    let y1 = y0 + 1;

                    let fx = (sx - x0 as f64) as f32;
                    let fy = (sy - y0 as f64) as f32;

                    let p00 = src[y0 * src_w + x0] as f32;
                    let p10 = src[y0 * src_w + x1] as f32;
                    let p01 = src[y1 * src_w + x0] as f32;
                    let p11 = src[y1 * src_w + x1] as f32;

                    let val = (1.0 - fx) * (1.0 - fy) * p00
                        + fx * (1.0 - fy) * p10
                        + (1.0 - fx) * fy * p01
                        + fx * fy * p11;

                    dst[dy * dst_w + dx] = val.round().clamp(0.0, 255.0) as u8;
                }
            }
        }

        dst
    }

    /// Resamples a 4-channel RGBA image buffer using inverse mapping with bilinear interpolation.
    pub fn resample_bilinear_rgba(
        &self,
        src: &[u8],
        src_w: usize,
        src_h: usize,
        dst_w: usize,
        dst_h: usize,
    ) -> Vec<u8> {
        let mut dst = vec![0u8; dst_w * dst_h * 4];
        if src_w < 2 || src_h < 2 || dst_w == 0 || dst_h == 0 || src.len() < src_w * src_h * 4 {
            return dst;
        }
        let inv = match self.inverse() {
            Some(m) => m,
            None => return dst,
        };

        let max_sx = (src_w - 1) as f64;
        let max_sy = (src_h - 1) as f64;

        for dy in 0..dst_h {
            for dx in 0..dst_w {
                let src_p = inv.transform_point(&Point2D {
                    x: dx as f64,
                    y: dy as f64,
                });
                let sx = src_p.x;
                let sy = src_p.y;
                if sx >= 0.0 && sx < max_sx && sy >= 0.0 && sy < max_sy {
                    let x0 = sx.floor() as usize;
                    let y0 = sy.floor() as usize;
                    let x1 = x0 + 1;
                    let y1 = y0 + 1;

                    let fx = (sx - x0 as f64) as f32;
                    let fy = (sy - y0 as f64) as f32;
                    let w00 = (1.0 - fx) * (1.0 - fy);
                    let w10 = fx * (1.0 - fy);
                    let w01 = (1.0 - fx) * fy;
                    let w11 = fx * fy;

                    let i00 = (y0 * src_w + x0) * 4;
                    let i10 = (y0 * src_w + x1) * 4;
                    let i01 = (y1 * src_w + x0) * 4;
                    let i11 = (y1 * src_w + x1) * 4;
                    let out_idx = (dy * dst_w + dx) * 4;

                    for c in 0..4 {
                        let v = w00 * src[i00 + c] as f32
                            + w10 * src[i10 + c] as f32
                            + w01 * src[i01 + c] as f32
                            + w11 * src[i11 + c] as f32;
                        dst[out_idx + c] = v.round().clamp(0.0, 255.0) as u8;
                    }
                }
            }
        }
        dst
    }
}

fn downsample_gray(src: &[u8], w: usize, h: usize, max_dim: usize) -> (Vec<f64>, usize, usize, f64) {
    let scale = (max_dim as f64 / w.max(h).max(1) as f64).min(1.0);
    let nw = ((w as f64 * scale).round() as usize).clamp(8, max_dim);
    let nh = ((h as f64 * scale).round() as usize).clamp(8, max_dim);
    let mut out = vec![0.0f64; nw * nh];
    for y in 0..nh {
        let sy = ((y as f64 + 0.5) / nh as f64 * h as f64).min((h - 1) as f64) as usize;
        for x in 0..nw {
            let sx = ((x as f64 + 0.5) / nw as f64 * w as f64).min((w - 1) as f64) as usize;
            out[y * nw + x] = src[sy * w + sx] as f64;
        }
    }
    (out, nw, nh, scale)
}

fn eval_rigid_ncc(
    fixed: &[f64],
    fw: usize,
    fh: usize,
    moving: &[f64],
    mw: usize,
    mh: usize,
    angle_rad: f64,
    scale_m: f64,
    tx: f64,
    ty: f64,
) -> f64 {
    // Forward transform centers around image centers:
    // p_fixed = R * scale_m * (p_mov - c_mov) + c_fix + (tx, ty)
    let fcx = fw as f64 * 0.5;
    let fcy = fh as f64 * 0.5;
    let mcx = mw as f64 * 0.5;
    let mcy = mh as f64 * 0.5;
    let cos_a = angle_rad.cos() / scale_m.max(0.2);
    let sin_a = angle_rad.sin() / scale_m.max(0.2);

    let mut sum_f = 0.0;
    let mut sum_m = 0.0;
    let mut sum_ff = 0.0;
    let mut sum_mm = 0.0;
    let mut sum_fm = 0.0;
    let mut count = 0usize;

    let step = if fw * fh > 14_000 { 2 } else { 1 };
    for dy in (0..fh).step_by(step) {
        let y_rel = dy as f64 - (fcy + ty);
        for dx in (0..fw).step_by(step) {
            let x_rel = dx as f64 - (fcx + tx);
            let sx = cos_a * x_rel + sin_a * y_rel + mcx;
            let sy = -sin_a * x_rel + cos_a * y_rel + mcy;
            if sx >= 0.0 && sx < (mw - 1) as f64 && sy >= 0.0 && sy < (mh - 1) as f64 {
                let x0 = sx.floor() as usize;
                let y0 = sy.floor() as usize;
                let fx = sx - x0 as f64;
                let fy = sy - y0 as f64;
                let v00 = moving[y0 * mw + x0];
                let v10 = moving[y0 * mw + x0 + 1];
                let v01 = moving[(y0 + 1) * mw + x0];
                let v11 = moving[(y0 + 1) * mw + x0 + 1];
                let mval = (1.0 - fx) * (1.0 - fy) * v00
                    + fx * (1.0 - fy) * v10
                    + (1.0 - fx) * fy * v01
                    + fx * fy * v11;
                let fval = fixed[dy * fw + dx];
                sum_f += fval;
                sum_m += mval;
                sum_ff += fval * fval;
                sum_mm += mval * mval;
                sum_fm += fval * mval;
                count += 1;
            }
        }
    }

    if count < (fw * fh) / (8 * step * step) {
        return -1.0;
    }
    let fc = count as f64;
    let cov = sum_fm - (sum_f * sum_m) / fc;
    let vf = sum_ff - (sum_f * sum_f) / fc;
    let vm = sum_mm - (sum_m * sum_m) / fc;
    let denom = (vf * vm).sqrt();
    if denom > 1e-9 { cov / denom } else { -1.0 }
}

/// Intensity-based coarse-to-fine Normalized Cross-Correlation automatic registration.
/// `mode` can be `"translation"`, `"rigid"`, or `"similarity"`.
pub fn auto_align_images(
    fixed_gray: &[u8],
    fw: usize,
    fh: usize,
    moving_gray: &[u8],
    mw: usize,
    mh: usize,
    mode: &str,
) -> Result<AffineTransform, String> {
    if fw < 8 || fh < 8 || mw < 8 || mh < 8 || fixed_gray.len() < fw * fh || moving_gray.len() < mw * mh {
        return Err("Images too small for automatic registration".to_string());
    }

    let (fg, fdw, fdh, f_scale) = downsample_gray(fixed_gray, fw, fh, 128);
    let (mg, mdw, mdh, m_scale) = downsample_gray(moving_gray, mw, mh, 128);

    let max_shift_x = (fdw as f64 * 0.25).round() as i32;
    let max_shift_y = (fdh as f64 * 0.25).round() as i32;
    let shift_step = (max_shift_x.max(max_shift_y) / 6).max(2);

    let angles_deg: Vec<f64> = if mode == "translation" {
        vec![0.0]
    } else {
        (-24..=24).step_by(4).map(|d| d as f64).collect()
    };

    let mut best_score = -2.0f64;
    let mut best_ang = 0.0f64;
    let mut best_tx = 0.0f64;
    let mut best_ty = 0.0f64;
    let mut best_s = 1.0f64;

    // Coarse grid search
    for &deg in &angles_deg {
        let rad = deg.to_radians();
        for sy in (-max_shift_y..=max_shift_y).step_by(shift_step as usize) {
            for sx in (-max_shift_x..=max_shift_x).step_by(shift_step as usize) {
                let s = eval_rigid_ncc(&fg, fdw, fdh, &mg, mdw, mdh, rad, 1.0, sx as f64, sy as f64);
                if s > best_score {
                    best_score = s;
                    best_ang = rad;
                    best_tx = sx as f64;
                    best_ty = sy as f64;
                }
            }
        }
    }

    // Fine coordinate-descent refinement
    let allow_rot = mode != "translation";
    let allow_scale = mode == "similarity";
    let mut step_t = shift_step as f64 * 0.6;
    let mut step_a = 2.0f64.to_radians();
    let mut step_s = 0.04f64;

    for _ in 0..6 {
        let mut improved = true;
        while improved {
            improved = false;
            for &(dtx, dty) in &[
                (step_t, 0.0),
                (-step_t, 0.0),
                (0.0, step_t),
                (0.0, -step_t),
            ] {
                let s = eval_rigid_ncc(&fg, fdw, fdh, &mg, mdw, mdh, best_ang, best_s, best_tx + dtx, best_ty + dty);
                if s > best_score + 1e-5 {
                    best_score = s;
                    best_tx += dtx;
                    best_ty += dty;
                    improved = true;
                }
            }
            if allow_rot {
                for &da in &[step_a, -step_a] {
                    let s = eval_rigid_ncc(&fg, fdw, fdh, &mg, mdw, mdh, best_ang + da, best_s, best_tx, best_ty);
                    if s > best_score + 1e-5 {
                        best_score = s;
                        best_ang += da;
                        improved = true;
                    }
                }
            }
            if allow_scale {
                for &ds in &[step_s, -step_s] {
                    let cand_s = (best_s + ds).clamp(0.7, 1.4);
                    let s = eval_rigid_ncc(&fg, fdw, fdh, &mg, mdw, mdh, best_ang, cand_s, best_tx, best_ty);
                    if s > best_score + 1e-5 {
                        best_score = s;
                        best_s = cand_s;
                        improved = true;
                    }
                }
            }
        }
        step_t *= 0.5;
        step_a *= 0.5;
        step_s *= 0.5;
    }

    // Lift centered downsample transform to full-resolution Moving -> Fixed pixel coordinates:
    // p_fixed = (1 / f_scale) * [ R * best_s * (m_scale * p_mov - c_md) + c_fd + best_t ]
    let full_scale = best_s * (m_scale / f_scale);
    let cos_a = best_ang.cos();
    let sin_a = best_ang.sin();
    let a = full_scale * cos_a;
    let b = full_scale * sin_a;
    let c = -full_scale * sin_a;
    let d = full_scale * cos_a;

    let fcx_full = fw as f64 * 0.5 + best_tx / f_scale;
    let fcy_full = fh as f64 * 0.5 + best_ty / f_scale;
    let mcx_full = mw as f64 * 0.5;
    let mcy_full = mh as f64 * 0.5;

    let tx = fcx_full - (a * mcx_full + c * mcy_full);
    let ty = fcy_full - (b * mcx_full + d * mcy_full);

    Ok(AffineTransform { a, b, c, d, tx, ty })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_resample_underflow_guard_and_rgba() {
        let tf = AffineTransform::translation(2.0, 3.0);
        // Should safely return zero buffer instead of panicking on tiny inputs
        let tiny = tf.resample_bilinear(&[], 0, 0, 10, 10);
        assert_eq!(tiny.len(), 100);

        // RGBA translation test on 16x16
        let mut src = vec![0u8; 16 * 16 * 4];
        src[(5 * 16 + 5) * 4] = 200;
        src[(5 * 16 + 5) * 4 + 3] = 255;
        let out = tf.resample_bilinear_rgba(&src, 16, 16, 16, 16);
        assert_eq!(out[(8 * 16 + 7) * 4], 200);
        assert_eq!(out[(8 * 16 + 7) * 4 + 3], 255);
    }

    #[test]
    fn test_auto_align_synthetic_shift() {
        let w = 64;
        let h = 64;
        let mut fixed = vec![20u8; w * h];
        let mut moving = vec![20u8; w * h];
        for y in 20..40 {
            for x in 20..40 {
                fixed[y * w + x] = ((x + y) % 10 * 20 + 50) as u8;
            }
        }
        // Shift texture in moving by (-4, -3) so Moving -> Fixed requires (+4, +3)
        for y in 17..37 {
            for x in 16..36 {
                moving[y * w + x] = ((x + 4 + y + 3) % 10 * 20 + 50) as u8;
            }
        }
        let est = auto_align_images(&fixed, w, h, &moving, w, h, "translation").unwrap();
        assert!((est.tx - 4.0).abs() <= 2.5, "tx was {}", est.tx);
        assert!((est.ty - 3.0).abs() <= 2.5, "ty was {}", est.ty);
    }
}
