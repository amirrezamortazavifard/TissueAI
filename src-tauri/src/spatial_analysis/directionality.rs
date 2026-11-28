use serde::{Deserialize, Serialize};
use std::f64::consts::PI;

/// Directionality distribution results for fiber and tissue orientation
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DirectionalityResult {
    /// Dominant fiber direction in degrees (0.0 to 180.0)
    pub dominant_direction_deg: f64,
    /// Angular dispersion around dominant direction (standard deviation in degrees)
    pub dispersion_deg: f64,
    /// Anisotropy / alignment index (0.0 = completely isotropic/random, 1.0 = perfectly aligned)
    pub anisotropy_index: f64,
    /// Global resultant vector coherency (0.0 = uniform, 1.0 = unidirectional)
    pub coherency: f64,
    /// Bin centers in degrees
    pub bin_centers: Vec<f64>,
    /// Accumulated gradient magnitude per angular bin
    pub bin_counts: Vec<f64>,
    /// Fitted circular Gaussian curve aligned with `bin_centers`
    pub gaussian_fit: Vec<f64>,
}

pub struct DirectionalityEngine;

impl DirectionalityEngine {
    /// Computes local gradient directionality histogram using 2D Sobel operators
    pub fn analyze(
        image: &[u8],
        width: usize,
        height: usize,
        num_bins: usize,
    ) -> Result<DirectionalityResult, String> {
        if width < 3 || height < 3 || image.len() < width * height {
            return Err("Image dimensions too small for directionality gradient analysis".to_string());
        }
        let bins = num_bins.clamp(12, 180);
        let mut bin_counts = vec![0.0f64; bins];
        let bin_width = 180.0 / (bins as f64);

        let mut total_magnitude = 0.0f64;
        let mut sum_cos2 = 0.0f64;
        let mut sum_sin2 = 0.0f64;

        for y in 1..(height - 1) {
            for x in 1..(width - 1) {
                let p00 = image[(y - 1) * width + (x - 1)] as f64;
                let p01 = image[(y - 1) * width + x] as f64;
                let p02 = image[(y - 1) * width + (x + 1)] as f64;

                let p10 = image[y * width + (x - 1)] as f64;
                let p12 = image[y * width + (x + 1)] as f64;

                let p20 = image[(y + 1) * width + (x - 1)] as f64;
                let p21 = image[(y + 1) * width + x] as f64;
                let p22 = image[(y + 1) * width + (x + 1)] as f64;

                let gx = (p02 + 2.0 * p12 + p22) - (p00 + 2.0 * p10 + p20);
                let gy = (p20 + 2.0 * p21 + p22) - (p00 + 2.0 * p01 + p02);

                let mag = (gx * gx + gy * gy).sqrt();
                if mag < 5.0 {
                    continue;
                }

                // Fiber orientation is perpendicular to intensity gradient
                let mut angle_rad = gy.atan2(gx) + PI * 0.5;
                if angle_rad < 0.0 {
                    angle_rad += PI;
                }
                while angle_rad >= PI {
                    angle_rad -= PI;
                }

                let angle_deg = angle_rad * 180.0 / PI;
                let bin_idx = ((angle_deg / bin_width).floor() as usize).min(bins - 1);

                bin_counts[bin_idx] += mag;
                total_magnitude += mag;

                // Double-angle circular statistics for [0, pi) axial orientation
                sum_cos2 += mag * (2.0 * angle_rad).cos();
                sum_sin2 += mag * (2.0 * angle_rad).sin();
            }
        }

        let mut bin_centers = Vec::with_capacity(bins);
        for i in 0..bins {
            bin_centers.push((i as f64 + 0.5) * bin_width);
        }

        let mut max_count = 0.0f64;
        let mut min_count = f64::MAX;
        let mut max_idx = 0;

        for (i, &count) in bin_counts.iter().enumerate() {
            if count > max_count {
                max_count = count;
                max_idx = i;
            }
            if count < min_count {
                min_count = count;
            }
        }
        if min_count == f64::MAX {
            min_count = 0.0;
        }

        let dominant_direction_deg = bin_centers[max_idx];
        let anisotropy_index = if (max_count + min_count) > 1e-6 {
            (max_count - min_count) / (max_count + min_count)
        } else {
            0.0
        };

        let coherency = if total_magnitude > 1e-6 {
            ((sum_cos2 * sum_cos2 + sum_sin2 * sum_sin2).sqrt() / total_magnitude).clamp(0.0, 1.0)
        } else {
            0.0
        };

        // Circular dispersion around peak
        let mut dispersion_sum = 0.0f64;
        for i in 0..bins {
            let diff = (bin_centers[i] - dominant_direction_deg).abs();
            let cyclic_diff = diff.min(180.0 - diff);
            dispersion_sum += cyclic_diff * cyclic_diff * bin_counts[i];
        }

        let dispersion_deg = if total_magnitude > 1e-6 {
            (dispersion_sum / total_magnitude).sqrt()
        } else {
            0.0
        };

        // Gaussian curve fit centered at dominant direction with baseline min_count
        let sigma = dispersion_deg.max(bin_width);
        let amp = (max_count - min_count).max(0.0);
        let gaussian_fit = bin_centers
            .iter()
            .map(|&deg| {
                let d = (deg - dominant_direction_deg).abs();
                let cyclic = d.min(180.0 - d);
                min_count + amp * (-0.5 * (cyclic / sigma).powi(2)).exp()
            })
            .collect();

        Ok(DirectionalityResult {
            dominant_direction_deg,
            dispersion_deg,
            anisotropy_index,
            coherency,
            bin_centers,
            bin_counts,
            gaussian_fit,
        })
    }

    /// Generates an RGBA orientation heatmap blended over the source image with optional quiver arrows.
    pub fn render_orientation_overlay(
        gray: &[u8],
        base_rgba: &[u8],
        width: usize,
        height: usize,
        alpha: f32,
        draw_vectors: bool,
    ) -> Result<Vec<u8>, String> {
        if width < 3 || height < 3 || gray.len() < width * height || base_rgba.len() < width * height * 4 {
            return Err("Invalid image dimensions for orientation overlay".to_string());
        }
        let mut out = base_rgba[..width * height * 4].to_vec();
        let a_blend = alpha.clamp(0.0, 1.0);

        for y in 1..(height - 1) {
            for x in 1..(width - 1) {
                let p00 = gray[(y - 1) * width + (x - 1)] as f64;
                let p01 = gray[(y - 1) * width + x] as f64;
                let p02 = gray[(y - 1) * width + (x + 1)] as f64;
                let p10 = gray[y * width + (x - 1)] as f64;
                let p12 = gray[y * width + (x + 1)] as f64;
                let p20 = gray[(y + 1) * width + (x - 1)] as f64;
                let p21 = gray[(y + 1) * width + x] as f64;
                let p22 = gray[(y + 1) * width + (x + 1)] as f64;

                let gx = (p02 + 2.0 * p12 + p22) - (p00 + 2.0 * p10 + p20);
                let gy = (p20 + 2.0 * p21 + p22) - (p00 + 2.0 * p01 + p02);
                let mag = (gx * gx + gy * gy).sqrt();
                if mag < 12.0 {
                    continue;
                }

                let mut angle_rad = gy.atan2(gx) + PI * 0.5;
                if angle_rad < 0.0 {
                    angle_rad += PI;
                }
                while angle_rad >= PI {
                    angle_rad -= PI;
                }
                let hue = (angle_rad / PI) * 360.0;
                let strength = ((mag / 180.0).min(1.0) as f32) * a_blend;
                let (cr, cg, cb) = hsv_to_rgb(hue as f32, 0.9, 1.0);

                let idx = (y * width + x) * 4;
                out[idx] = ((1.0 - strength) * out[idx] as f32 + strength * cr as f32).round() as u8;
                out[idx + 1] = ((1.0 - strength) * out[idx + 1] as f32 + strength * cg as f32).round() as u8;
                out[idx + 2] = ((1.0 - strength) * out[idx + 2] as f32 + strength * cb as f32).round() as u8;
            }
        }

        if draw_vectors {
            let step = (width.max(height) / 22).clamp(16, 48);
            let half_len = (step as f64 * 0.36).max(4.0);
            for cy in (step / 2..height.saturating_sub(step / 2)).step_by(step) {
                for cx in (step / 2..width.saturating_sub(step / 2)).step_by(step) {
                    let mut sc = 0.0f64;
                    let mut ss = 0.0f64;
                    let mut smag = 0.0f64;
                    let r = (step / 3).max(2);
                    for yy in cy.saturating_sub(r).max(1)..(cy + r).min(height - 1) {
                        for xx in cx.saturating_sub(r).max(1)..(cx + r).min(width - 1) {
                            let gx = (gray[yy * width + (xx + 1)] as f64) - (gray[yy * width + (xx - 1)] as f64);
                            let gy = (gray[(yy + 1) * width + xx] as f64) - (gray[(yy - 1) * width + xx] as f64);
                            let mag = (gx * gx + gy * gy).sqrt();
                            if mag > 8.0 {
                                let ang = gy.atan2(gx) + PI * 0.5;
                                sc += mag * (2.0 * ang).cos();
                                ss += mag * (2.0 * ang).sin();
                                smag += mag;
                            }
                        }
                    }
                    if smag > 20.0 {
                        let mean_ang = 0.5 * ss.atan2(sc);
                        let dx = half_len * mean_ang.cos();
                        let dy = half_len * mean_ang.sin();
                        draw_line_rgba(
                            &mut out,
                            width,
                            height,
                            (cx as f64 - dx).round() as i32,
                            (cy as f64 - dy).round() as i32,
                            (cx as f64 + dx).round() as i32,
                            (cy as f64 + dy).round() as i32,
                            [50, 213, 232, 230],
                        );
                    }
                }
            }
        }

        Ok(out)
    }
}

fn hsv_to_rgb(h: f32, s: f32, v: f32) -> (u8, u8, u8) {
    let c = v * s;
    let x = c * (1.0 - ((h / 60.0) % 2.0 - 1.0).abs());
    let m = v - c;
    let (r1, g1, b1) = match (h as i32) / 60 {
        0 => (c, x, 0.0),
        1 => (x, c, 0.0),
        2 => (0.0, c, x),
        3 => (0.0, x, c),
        4 => (x, 0.0, c),
        _ => (c, 0.0, x),
    };
    (
        ((r1 + m) * 255.0).round() as u8,
        ((g1 + m) * 255.0).round() as u8,
        ((b1 + m) * 255.0).round() as u8,
    )
}

fn draw_line_rgba(
    buf: &mut [u8],
    w: usize,
    h: usize,
    mut x0: i32,
    mut y0: i32,
    x1: i32,
    y1: i32,
    color: [u8; 4],
) {
    let dx = (x1 - x0).abs();
    let sx = if x0 < x1 { 1 } else { -1 };
    let dy = -(y1 - y0).abs();
    let sy = if y0 < y1 { 1 } else { -1 };
    let mut err = dx + dy;

    loop {
        if x0 >= 0 && x0 < w as i32 && y0 >= 0 && y0 < h as i32 {
            let idx = (y0 as usize * w + x0 as usize) * 4;
            buf[idx] = color[0];
            buf[idx + 1] = color[1];
            buf[idx + 2] = color[2];
            buf[idx + 3] = color[3];
        }
        if x0 == x1 && y0 == y1 {
            break;
        }
        let e2 = 2 * err;
        if e2 >= dy {
            err += dy;
            x0 += sx;
        }
        if e2 <= dx {
            err += dx;
            y0 += sy;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_directionality_vertical_stripes() {
        // Vertical intensity stripes -> fiber orientation along 90 deg
        let w = 40;
        let h = 40;
        let mut img = vec![0u8; w * h];
        for y in 0..h {
            for x in 0..w {
                img[y * w + x] = if (x / 4) % 2 == 0 { 220 } else { 20 };
            }
        }
        let res = DirectionalityEngine::analyze(&img, w, h, 36).unwrap();
        assert!((res.dominant_direction_deg - 90.0).abs() <= 10.0);
        assert!(res.coherency > 0.85);
        assert_eq!(res.gaussian_fit.len(), 36);
    }
}
