use serde::{Deserialize, Serialize};
use crate::scientific_models::SpatialCalibration;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StainVector {
    pub name: String,
    pub r: f64,
    pub g: f64,
    pub b: f64,
}

impl StainVector {
    pub fn normalized(&self) -> Self {
        let norm = (self.r * self.r + self.g * self.g + self.b * self.b).sqrt();
        if norm > 0.0 {
            Self {
                name: self.name.clone(),
                r: self.r / norm,
                g: self.g / norm,
                b: self.b / norm,
            }
        } else {
            self.clone()
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HistologyDeconvolutionResult {
    pub stain_name: String,
    pub optical_density: Vec<f32>,
    pub width: usize,
    pub height: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MorphometryFeature {
    pub cell_id: u32,
    pub area_px: f64,
    pub area_microns: Option<f64>,
    pub perimeter_px: f64,
    pub perimeter_microns: Option<f64>,
    pub circularity: f64,
    pub eccentricity: f64,
    pub solidity: f64,
    pub major_axis_px: f64,
    pub minor_axis_px: f64,
    pub mean_intensity: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NuclearIhcScore {
    pub total_nuclei: usize,
    pub negative_count: usize,
    pub weak_count: usize,
    pub moderate_count: usize,
    pub strong_count: usize,
    pub positive_pct: f64,
    pub h_score: f64,
    pub allred_proportion: u8,
    pub allred_intensity: u8,
    pub allred_total: u8,
}

pub struct HistologyAnalysis;

impl HistologyAnalysis {
    /// Detect tissue area vs brightfield glass background
    /// Glass typically has high luminosity and very low saturation in RGB space
    pub fn detect_tissue_mask(rgb: &[u8], width: usize, height: usize, threshold: u8) -> Vec<bool> {
        let mut mask = vec![false; width * height];
        for i in 0..(width * height) {
            let r = rgb[i * 3] as u32;
            let g = rgb[i * 3 + 1] as u32;
            let b = rgb[i * 3 + 2] as u32;
            // Inverted luminosity: glass background ~ 255 -> 0; tissue -> higher value
            let lum = (299 * r + 587 * g + 114 * b) / 1000;
            if lum < threshold as u32 {
                mask[i] = true;
            }
        }
        mask
    }

    /// Color Deconvolution using Beer-Lambert optical density law
    /// Computes accurate OD matrix inversion for stain unmixing (e.g. H&E, H-DAB)
    pub fn deconvolve(
        rgb: &[u8],
        width: usize,
        height: usize,
        stains: &[StainVector],
    ) -> Result<Vec<HistologyDeconvolutionResult>, String> {
        if stains.len() < 2 {
            return Err("At least 2 stain vectors required".to_string());
        }

        // Standardize 3x3 stain matrix (pad third vector as orthogonal background if 2 stains provided)
        let s0 = stains[0].normalized();
        let s1 = stains[1].normalized();
        let s2 = if stains.len() >= 3 {
            stains[2].normalized()
        } else {
            // Cross product of s0 and s1 for optical density completeness
            let cx = s0.g * s1.b - s0.b * s1.g;
            let cy = s0.b * s1.r - s0.r * s1.b;
            let cz = s0.r * s1.g - s0.g * s1.r;
            StainVector {
                name: "Residual".to_string(),
                r: cx,
                g: cy,
                b: cz,
            }.normalized()
        };

        // Determinant of 3x3 matrix
        let det = s0.r * (s1.g * s2.b - s1.b * s2.g)
            - s0.g * (s1.r * s2.b - s1.b * s2.r)
            + s0.b * (s1.r * s2.g - s1.g * s2.r);

        if det.abs() < 1e-6 {
            return Err("Stain vectors are linearly dependent".to_string());
        }

        // Inverse matrix coefficients
        let inv = [
            (s1.g * s2.b - s1.b * s2.g) / det,
            (s0.b * s2.g - s0.g * s2.b) / det,
            (s0.g * s1.b - s0.b * s1.g) / det,
            (s1.b * s2.r - s1.r * s2.b) / det,
            (s0.r * s2.b - s0.b * s2.r) / det,
            (s0.b * s1.r - s0.r * s1.b) / det,
            (s1.r * s2.g - s1.g * s2.r) / det,
            (s0.g * s2.r - s0.r * s2.g) / det,
            (s0.r * s1.g - s0.g * s1.r) / det,
        ];

        let num_pixels = width * height;
        let mut ch0 = vec![0.0f32; num_pixels];
        let mut ch1 = vec![0.0f32; num_pixels];
        let mut ch2 = vec![0.0f32; num_pixels];

        for i in 0..num_pixels {
            let r = rgb[i * 3].max(1) as f64;
            let g = rgb[i * 3 + 1].max(1) as f64;
            let b = rgb[i * 3 + 2].max(1) as f64;

            // Optical density: OD = -log10(I / 255.0)
            let od_r = -(r / 255.0).log10();
            let od_g = -(g / 255.0).log10();
            let od_b = -(b / 255.0).log10();

            ch0[i] = (inv[0] * od_r + inv[1] * od_g + inv[2] * od_b).max(0.0) as f32;
            ch1[i] = (inv[3] * od_r + inv[4] * od_g + inv[5] * od_b).max(0.0) as f32;
            ch2[i] = (inv[6] * od_r + inv[7] * od_g + inv[8] * od_b).max(0.0) as f32;
        }

        let mut results = vec![
            HistologyDeconvolutionResult {
                stain_name: s0.name,
                optical_density: ch0,
                width,
                height,
            },
            HistologyDeconvolutionResult {
                stain_name: s1.name,
                optical_density: ch1,
                width,
                height,
            },
        ];

        if stains.len() >= 3 {
            results.push(HistologyDeconvolutionResult {
                stain_name: s2.name,
                optical_density: ch2,
                width,
                height,
            });
        }

        Ok(results)
    }

    /// Extract morphometry measurements for segmented cell labels
    pub fn extract_morphometry(
        labels: &[u32],
        intensity: &[u8],
        width: usize,
        height: usize,
        calibration: Option<&SpatialCalibration>,
    ) -> Vec<MorphometryFeature> {
        use std::collections::HashMap;

        #[derive(Default)]
        struct CellAcc {
            pixel_count: u32,
            sum_intensity: f64,
            perimeter_count: u32,
            sum_x: f64,
            sum_y: f64,
            sum_xx: f64,
            sum_yy: f64,
            sum_xy: f64,
            edge_points: Vec<(f64, f64)>,
        }

        let mut map: HashMap<u32, CellAcc> = HashMap::new();

        for y in 0..height {
            for x in 0..width {
                let idx = y * width + x;
                let lbl = labels[idx];
                if lbl == 0 {
                    continue;
                }

                let xf = x as f64;
                let yf = y as f64;
                let entry = map.entry(lbl).or_default();
                entry.pixel_count += 1;
                entry.sum_intensity += intensity[idx] as f64;
                entry.sum_x += xf;
                entry.sum_y += yf;
                entry.sum_xx += xf * xf;
                entry.sum_yy += yf * yf;
                entry.sum_xy += xf * yf;

                // Check 4-connected boundary
                let mut is_edge = false;
                if x == 0 || labels[idx - 1] != lbl { is_edge = true; }
                if x == width - 1 || labels[idx + 1] != lbl { is_edge = true; }
                if y == 0 || labels[idx - width] != lbl { is_edge = true; }
                if y == height - 1 || labels[idx + width] != lbl { is_edge = true; }

                if is_edge {
                    entry.perimeter_count += 1;
                    entry.edge_points.push((xf, yf));
                }
            }
        }

        let mut features = Vec::new();
        let (px_area_scale, px_linear_scale) = if let Some(calib) = calibration {
            if calib.is_calibrated {
                (Some(calib.pixel_size_x * calib.pixel_size_y), Some((calib.pixel_size_x + calib.pixel_size_y) / 2.0))
            } else {
                (None, None)
            }
        } else {
            (None, None)
        };

        for (lbl, acc) in map {
            if acc.pixel_count == 0 {
                continue;
            }
            let area_px = acc.pixel_count as f64;
            let perim_px = acc.perimeter_count as f64;
            let circularity = if perim_px > 0.0 {
                ((4.0 * std::f64::consts::PI * area_px) / (perim_px * perim_px)).min(1.0)
            } else {
                0.0
            };

            // 2nd-order central moments for major/minor axis & eccentricity
            let mx = acc.sum_x / area_px;
            let my = acc.sum_y / area_px;
            let mu20 = (acc.sum_xx / area_px - mx * mx) + 1.0 / 12.0;
            let mu02 = (acc.sum_yy / area_px - my * my) + 1.0 / 12.0;
            let mu11 = acc.sum_xy / area_px - mx * my;
            let common = ((mu20 - mu02).powi(2) + 4.0 * mu11 * mu11).sqrt();
            let lambda1 = (0.5 * (mu20 + mu02 + common)).max(0.0);
            let lambda2 = (0.5 * (mu20 + mu02 - common)).max(0.0);
            let major_axis_px = 4.0 * lambda1.sqrt();
            let minor_axis_px = 4.0 * lambda2.sqrt();
            let eccentricity = if lambda1 > 1e-12 {
                (1.0 - (lambda2 / lambda1)).clamp(0.0, 1.0).sqrt()
            } else {
                0.0
            };

            let hull_area = convex_hull_area(&acc.edge_points);
            let solidity = if hull_area > area_px {
                (area_px / hull_area).clamp(0.0, 1.0)
            } else {
                1.0
            };

            let area_microns = px_area_scale.map(|s| area_px * s);
            let perimeter_microns = px_linear_scale.map(|s| perim_px * s);
            let mean_intensity = acc.sum_intensity / area_px;

            features.push(MorphometryFeature {
                cell_id: lbl,
                area_px,
                area_microns,
                perimeter_px: perim_px,
                perimeter_microns,
                circularity,
                eccentricity,
                solidity,
                major_axis_px,
                minor_axis_px,
                mean_intensity,
            });
        }

        features.sort_by_key(|f| f.cell_id);
        features
    }

    /// Nuclear-level IHC H-score and Allred score over segmented nuclei (`labels > 0`) and DAB OD map.
    pub fn score_nuclei_ihc(
        labels: &[u32],
        dab_od: &[f32],
        weak_th: f64,
        mod_th: f64,
        strong_th: f64,
    ) -> NuclearIhcScore {
        use std::collections::HashMap;
        let mut sums: HashMap<u32, (f64, usize)> = HashMap::new();
        for (&lbl, &od) in labels.iter().zip(dab_od.iter()) {
            if lbl == 0 {
                continue;
            }
            let e = sums.entry(lbl).or_insert((0.0, 0));
            e.0 += od as f64;
            e.1 += 1;
        }
        let total = sums.len();
        let (mut neg, mut weak, mut moderate, mut strong) = (0usize, 0usize, 0usize, 0usize);
        for (_, (sum, cnt)) in sums {
            let mean_od = sum / cnt.max(1) as f64;
            if mean_od >= strong_th {
                strong += 1;
            } else if mean_od >= mod_th {
                moderate += 1;
            } else if mean_od >= weak_th {
                weak += 1;
            } else {
                neg += 1;
            }
        }
        if total == 0 {
            return NuclearIhcScore {
                total_nuclei: 0,
                negative_count: 0,
                weak_count: 0,
                moderate_count: 0,
                strong_count: 0,
                positive_pct: 0.0,
                h_score: 0.0,
                allred_proportion: 0,
                allred_intensity: 0,
                allred_total: 0,
            };
        }
        let tf = total as f64;
        let p_weak = (weak as f64 / tf) * 100.0;
        let p_mod = (moderate as f64 / tf) * 100.0;
        let p_strong = (strong as f64 / tf) * 100.0;
        let positive_pct = p_weak + p_mod + p_strong;
        let h_score = (1.0 * p_weak + 2.0 * p_mod + 3.0 * p_strong).clamp(0.0, 300.0);

        let allred_proportion = if positive_pct <= 0.0 {
            0
        } else if positive_pct < 1.0 {
            1
        } else if positive_pct <= 10.0 {
            2
        } else if positive_pct <= 33.0 {
            3
        } else if positive_pct <= 66.0 {
            4
        } else {
            5
        };
        let allred_intensity = if strong >= moderate && strong >= weak && strong > 0 {
            3
        } else if moderate >= weak && moderate > 0 {
            2
        } else if weak > 0 {
            1
        } else {
            0
        };
        let allred_total = if allred_proportion == 0 {
            0
        } else {
            allred_proportion + allred_intensity
        };

        NuclearIhcScore {
            total_nuclei: total,
            negative_count: neg,
            weak_count: weak,
            moderate_count: moderate,
            strong_count: strong,
            positive_pct,
            h_score,
            allred_proportion,
            allred_intensity,
            allred_total,
        }
    }

    /// Macenko (2009) adaptive stain vector estimation and H&E normalization in Optical Density space.
    pub fn normalize_macenko(
        rgb: &[u8],
        width: usize,
        height: usize,
        beta: f64,
        alpha_pct: f64,
    ) -> Result<Vec<u8>, String> {
        let n_pixels = width * height;
        if rgb.len() < n_pixels * 3 || n_pixels == 0 {
            return Err("Invalid RGB buffer dimensions for Macenko normalization".to_string());
        }
        let io = 240.0f64;
        let mut od_pixels: Vec<[f64; 3]> = Vec::with_capacity(n_pixels / 2);
        let mut all_od: Vec<[f64; 3]> = Vec::with_capacity(n_pixels);

        for i in 0..n_pixels {
            let r = (rgb[i * 3] as f64).max(1.0);
            let g = (rgb[i * 3 + 1] as f64).max(1.0);
            let b = (rgb[i * 3 + 2] as f64).max(1.0);
            let od = [-(r / io).ln(), -(g / io).ln(), -(b / io).ln()];
            all_od.push(od);
            if od[0] > beta && od[1] > beta && od[2] > beta {
                od_pixels.push(od);
            }
        }
        if od_pixels.len() < 16 {
            return Ok(rgb.to_vec());
        }

        // 3x3 covariance of foreground OD
        let mut mean = [0.0f64; 3];
        for p in &od_pixels {
            mean[0] += p[0];
            mean[1] += p[1];
            mean[2] += p[2];
        }
        let nf = od_pixels.len() as f64;
        mean[0] /= nf;
        mean[1] /= nf;
        mean[2] /= nf;

        let mut cov = [[0.0f64; 3]; 3];
        for p in &od_pixels {
            let d = [p[0] - mean[0], p[1] - mean[1], p[2] - mean[2]];
            for r in 0..3 {
                for c in 0..3 {
                    cov[r][c] += d[r] * d[c];
                }
            }
        }
        for r in 0..3 {
            for c in 0..3 {
                cov[r][c] /= nf;
            }
        }

        let (v1, v2) = top_two_eigenvectors_3x3(cov);
        let mut angles: Vec<f64> = od_pixels
            .iter()
            .map(|p| {
                let p1 = p[0] * v1[0] + p[1] * v1[1] + p[2] * v1[2];
                let p2 = p[0] * v2[0] + p[1] * v2[1] + p[2] * v2[2];
                p2.atan2(p1)
            })
            .collect();
        angles.sort_by(|a, b| a.total_cmp(b));

        let lo_idx = ((alpha_pct / 100.0) * (angles.len() - 1) as f64).round() as usize;
        let hi_idx = (((100.0 - alpha_pct) / 100.0) * (angles.len() - 1) as f64).round() as usize;
        let phi_min = angles[lo_idx.min(angles.len() - 1)];
        let phi_max = angles[hi_idx.min(angles.len() - 1)];

        let mut vec1 = [
            phi_min.cos() * v1[0] + phi_min.sin() * v2[0],
            phi_min.cos() * v1[1] + phi_min.sin() * v2[1],
            phi_min.cos() * v1[2] + phi_min.sin() * v2[2],
        ];
        let mut vec2 = [
            phi_max.cos() * v1[0] + phi_max.sin() * v2[0],
            phi_max.cos() * v1[1] + phi_max.sin() * v2[1],
            phi_max.cos() * v1[2] + phi_max.sin() * v2[2],
        ];
        // Ensure Hematoxylin (higher R OD / lower R intensity) is first
        if vec1[0] < vec2[0] {
            std::mem::swap(&mut vec1, &mut vec2);
        }
        normalize_vec3(&mut vec1);
        normalize_vec3(&mut vec2);

        // Project onto 2-stain basis via pseudoinverse of 3x2 matrix [vec1, vec2]
        let (c1, c2) = solve_2x2_least_squares(vec1, vec2, &od_pixels);
        let max_c1 = percentile_val(&c1, 0.99).max(1e-4);
        let max_c2 = percentile_val(&c2, 0.99).max(1e-4);

        // Reference H&E stain matrix & max concentrations (Macenko 2009)
        let ref_h = [0.5626, 0.2159, 0.7201];
        let ref_e = [0.7201, 0.8012, 0.4062];
        let ref_max = [1.9705, 1.0308];

        let mut out = vec![0u8; n_pixels * 3];
        let mut all_c1 = Vec::with_capacity(n_pixels);
        let mut all_c2 = Vec::with_capacity(n_pixels);
        let (ac1, ac2) = solve_2x2_least_squares(vec1, vec2, &all_od);
        all_c1.extend_from_slice(&ac1);
        all_c2.extend_from_slice(&ac2);

        for i in 0..n_pixels {
            let n1 = (all_c1[i] / max_c1) * ref_max[0];
            let n2 = (all_c2[i] / max_c2) * ref_max[1];
            let od_r = (ref_h[0] * n1 + ref_e[0] * n2).clamp(0.0, 5.0);
            let od_g = (ref_h[1] * n1 + ref_e[1] * n2).clamp(0.0, 5.0);
            let od_b = (ref_h[2] * n1 + ref_e[2] * n2).clamp(0.0, 5.0);
            out[i * 3] = (io * (-od_r).exp()).clamp(0.0, 255.0).round() as u8;
            out[i * 3 + 1] = (io * (-od_g).exp()).clamp(0.0, 255.0).round() as u8;
            out[i * 3 + 2] = (io * (-od_b).exp()).clamp(0.0, 255.0).round() as u8;
        }

        Ok(out)
    }
}

fn convex_hull_area(points: &[(f64, f64)]) -> f64 {
    if points.len() < 3 {
        return points.len() as f64;
    }
    let mut pts = points.to_vec();
    pts.sort_by(|a, b| a.0.total_cmp(&b.0).then_with(|| a.1.total_cmp(&b.1)));
    pts.dedup();
    if pts.len() < 3 {
        return pts.len() as f64;
    }
    let cross = |o: (f64, f64), a: (f64, f64), b: (f64, f64)| -> f64 {
        (a.0 - o.0) * (b.1 - o.1) - (a.1 - o.1) * (b.0 - o.0)
    };
    let mut lower = Vec::new();
    for &p in &pts {
        while lower.len() >= 2 && cross(lower[lower.len() - 2], lower[lower.len() - 1], p) <= 0.0 {
            lower.pop();
        }
        lower.push(p);
    }
    let mut upper = Vec::new();
    for &p in pts.iter().rev() {
        while upper.len() >= 2 && cross(upper[upper.len() - 2], upper[upper.len() - 1], p) <= 0.0 {
            upper.pop();
        }
        upper.push(p);
    }
    lower.pop();
    upper.pop();
    lower.extend(upper);
    if lower.len() < 3 {
        return pts.len() as f64;
    }
    let mut area = 0.0;
    for i in 0..lower.len() {
        let j = (i + 1) % lower.len();
        area += lower[i].0 * lower[j].1 - lower[j].0 * lower[i].1;
    }
    0.5 * area.abs()
}

fn normalize_vec3(v: &mut [f64; 3]) {
    let n = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    if n > 1e-12 {
        v[0] /= n;
        v[1] /= n;
        v[2] /= n;
    }
}

fn top_two_eigenvectors_3x3(mut a: [[f64; 3]; 3]) -> ([f64; 3], [f64; 3]) {
    let mut v = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];
    for _ in 0..32 {
        let (mut p, mut q, mut max_val) = (0, 1, a[0][1].abs());
        for &(r, c) in &[(0, 2), (1, 2)] {
            if a[r][c].abs() > max_val {
                max_val = a[r][c].abs();
                p = r;
                q = c;
            }
        }
        if max_val < 1e-12 {
            break;
        }
        let tau = (a[q][q] - a[p][p]) / (2.0 * a[p][q]);
        let t = if tau >= 0.0 {
            1.0 / (tau + (1.0 + tau * tau).sqrt())
        } else {
            -1.0 / (-tau + (1.0 + tau * tau).sqrt())
        };
        let c = 1.0 / (1.0 + t * t).sqrt();
        let s = t * c;
        let app = a[p][p] - t * a[p][q];
        let aqq = a[q][q] + t * a[p][q];
        a[p][p] = app;
        a[q][q] = aqq;
        a[p][q] = 0.0;
        a[q][p] = 0.0;
        for r in 0..3 {
            if r != p && r != q {
                let arp = c * a[r][p] - s * a[r][q];
                let arq = s * a[r][p] + c * a[r][q];
                a[r][p] = arp;
                a[p][r] = arp;
                a[r][q] = arq;
                a[q][r] = arq;
            }
            let vrp = c * v[r][p] - s * v[r][q];
            let vrq = s * v[r][p] + c * v[r][q];
            v[r][p] = vrp;
            v[r][q] = vrq;
        }
    }
    let mut order = [0, 1, 2];
    order.sort_by(|&i, &j| a[j][j].total_cmp(&a[i][i]));
    let e0 = [v[0][order[0]], v[1][order[0]], v[2][order[0]]];
    let e1 = [v[0][order[1]], v[1][order[1]], v[2][order[1]]];
    (e0, e1)
}

fn solve_2x2_least_squares(v1: [f64; 3], v2: [f64; 3], od: &[[f64; 3]]) -> (Vec<f64>, Vec<f64>) {
    let g11 = v1[0] * v1[0] + v1[1] * v1[1] + v1[2] * v1[2];
    let g12 = v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2];
    let g22 = v2[0] * v2[0] + v2[1] * v2[1] + v2[2] * v2[2];
    let det = (g11 * g22 - g12 * g12).max(1e-12);
    let mut c1 = Vec::with_capacity(od.len());
    let mut c2 = Vec::with_capacity(od.len());
    for p in od {
        let b1 = v1[0] * p[0] + v1[1] * p[1] + v1[2] * p[2];
        let b2 = v2[0] * p[0] + v2[1] * p[1] + v2[2] * p[2];
        c1.push((g22 * b1 - g12 * b2) / det);
        c2.push((g11 * b2 - g12 * b1) / det);
    }
    (c1, c2)
}

fn percentile_val(vals: &[f64], p: f64) -> f64 {
    if vals.is_empty() {
        return 0.0;
    }
    let mut s = vals.to_vec();
    s.sort_by(|a, b| a.total_cmp(b));
    let idx = ((s.len() - 1) as f64 * p).round() as usize;
    s[idx.min(s.len() - 1)]
}
