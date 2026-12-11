use std::io::Cursor;
use std::time::Instant;

use base64::Engine;
use image::{ImageFormat, RgbaImage};
use rand::rngs::StdRng;
use rand::{Rng, SeedableRng};

use super::types::{DinoV3FeatureMap, FeatureExplorerResult};

const CLUSTER_COLORS_HEX: [&str; 8] = [
    "#32D5E8", "#20C997", "#5BA8F5", "#F59E0B", "#EC4899", "#A78BFA", "#EF4444", "#84CC16",
];
const CLUSTER_COLORS_RGB: [[u8; 3]; 8] = [
    [50, 213, 232],
    [32, 201, 151],
    [91, 168, 245],
    [245, 158, 11],
    [236, 72, 153],
    [167, 139, 250],
    [239, 68, 68],
    [132, 204, 22],
];

/// Runs Top-3 PCA RGB projection + deterministic K-Means++ clustering on DINOv3 patch embeddings.
pub fn explore_features(
    fm: &DinoV3FeatureMap,
    k_clusters: usize,
) -> Result<FeatureExplorerResult, String> {
    let start = Instant::now();
    let n = fm.grid_w * fm.grid_h;
    let d = fm.feature_dim;
    if n < 3 || d == 0 {
        return Err("Feature map has too few patches for PCA / K-Means exploration".to_string());
    }

    // 1. Center embeddings
    let mut mean = vec![0.0f64; d];
    for i in 0..n {
        let row = &fm.patch_features[i * d..(i + 1) * d];
        for j in 0..d {
            mean[j] += row[j] as f64;
        }
    }
    for m in &mut mean {
        *m /= n as f64;
    }

    let mut centered = vec![0.0f64; n * d];
    for i in 0..n {
        let src = &fm.patch_features[i * d..(i + 1) * d];
        let dst = &mut centered[i * d..(i + 1) * d];
        for j in 0..d {
            dst[j] = src[j] as f64 - mean[j];
        }
    }

    // Total variance
    let total_var: f64 = centered.iter().map(|v| v * v).sum::<f64>().max(1e-12);

    // 2. Top-3 Principal Components via Power Iteration with Deflation (fast on n x 384)
    let mut pcs = [[0.0f64; 3]; 1]; // dummy placeholder
    let _ = &mut pcs;
    let mut basis: Vec<Vec<f64>> = Vec::with_capacity(3);
    let mut explained_ratio = [0.0f32; 3];
    let mut work = centered.clone();

    for c_idx in 0..3 {
        let mut v = vec![0.0f64; d];
        for j in 0..d {
            v[j] = ((j + c_idx * 17) as f64 * 0.137).sin() + 0.5;
        }
        normalize_f64(&mut v);

        for _ in 0..18 {
            // w_proj = X * v (length n), next_v = X^T * w_proj (length d)
            let mut x_v = vec![0.0f64; n];
            for i in 0..n {
                let row = &work[i * d..(i + 1) * d];
                let mut dot = 0.0f64;
                for j in 0..d {
                    dot += row[j] * v[j];
                }
                x_v[i] = dot;
            }
            let mut next_v = vec![0.0f64; d];
            for i in 0..n {
                let row = &work[i * d..(i + 1) * d];
                let s = x_v[i];
                for j in 0..d {
                    next_v[j] += row[j] * s;
                }
            }
            normalize_f64(&mut next_v);
            v = next_v;
        }

        // Compute scores & deflate
        let mut comp_var = 0.0f64;
        for i in 0..n {
            let row = &mut work[i * d..(i + 1) * d];
            let mut proj = 0.0f64;
            for j in 0..d {
                proj += row[j] * v[j];
            }
            comp_var += proj * proj;
            for j in 0..d {
                row[j] -= proj * v[j];
            }
        }
        explained_ratio[c_idx] = (comp_var / total_var).clamp(0.0, 1.0) as f32;
        basis.push(v);
    }

    // Project original centered embeddings onto 3 PCs -> normalize each channel to [0, 255]
    let mut pca_coords = vec![[0.0f64; 3]; n];
    let mut cmin = [f64::INFINITY; 3];
    let mut cmax = [f64::NEG_INFINITY; 3];
    for i in 0..n {
        let row = &centered[i * d..(i + 1) * d];
        for c in 0..3 {
            let mut dot = 0.0f64;
            for j in 0..d {
                dot += row[j] * basis[c][j];
            }
            pca_coords[i][c] = dot;
            if dot < cmin[c] {
                cmin[c] = dot;
            }
            if dot > cmax[c] {
                cmax[c] = dot;
            }
        }
    }

    let mut pca_img = RgbaImage::new(fm.grid_w as u32, fm.grid_h as u32);
    for y in 0..fm.grid_h {
        for x in 0..fm.grid_w {
            let idx = y * fm.grid_w + x;
            let r = norm_u8(pca_coords[idx][0], cmin[0], cmax[0]);
            let g = norm_u8(pca_coords[idx][1], cmin[1], cmax[1]);
            let b = norm_u8(pca_coords[idx][2], cmin[2], cmax[2]);
            pca_img.put_pixel(x as u32, y as u32, image::Rgba([r, g, b, 230]));
        }
    }
    let pca_rgb_data_url = encode_rgba_png(&pca_img)?;

    // 3. Deterministic K-Means++ Clustering on patch embeddings
    let k = k_clusters.clamp(2, 8).min(n);
    let assignments = kmeans_plusplus(&fm.patch_features, n, d, k);

    let mut cluster_counts = vec![0usize; k];
    let mut cluster_img = RgbaImage::new(fm.grid_w as u32, fm.grid_h as u32);
    for y in 0..fm.grid_h {
        for x in 0..fm.grid_w {
            let idx = y * fm.grid_w + x;
            let c = assignments[idx].min(k - 1);
            cluster_counts[c] += 1;
            let rgb = CLUSTER_COLORS_RGB[c % CLUSTER_COLORS_RGB.len()];
            cluster_img.put_pixel(x as u32, y as u32, image::Rgba([rgb[0], rgb[1], rgb[2], 200]));
        }
    }
    let cluster_map_data_url = encode_rgba_png(&cluster_img)?;
    let cluster_colors = (0..k)
        .map(|i| CLUSTER_COLORS_HEX[i % CLUSTER_COLORS_HEX.len()].to_string())
        .collect();

    Ok(FeatureExplorerResult {
        grid_w: fm.grid_w,
        grid_h: fm.grid_h,
        orig_width: fm.orig_width,
        orig_height: fm.orig_height,
        k_clusters: k,
        pca_rgb_data_url,
        cluster_map_data_url,
        cluster_assignments: assignments,
        cluster_counts,
        cluster_colors,
        explained_variance_ratio: explained_ratio,
        computation_time_ms: start.elapsed().as_secs_f64() * 1000.0,
    })
}

fn kmeans_plusplus(data: &[f32], n: usize, d: usize, k: usize) -> Vec<usize> {
    let mut rng = StdRng::seed_from_u64(42);
    let mut centroids: Vec<Vec<f32>> = Vec::with_capacity(k);
    let first = rng.gen_range(0..n);
    centroids.push(data[first * d..(first + 1) * d].to_vec());

    let mut dists = vec![f32::INFINITY; n];
    for _ in 1..k {
        let last_c = centroids.last().unwrap();
        let mut sum_d = 0.0f64;
        for i in 0..n {
            let row = &data[i * d..(i + 1) * d];
            let dist = sq_dist(row, last_c);
            if dist < dists[i] {
                dists[i] = dist;
            }
            sum_d += dists[i] as f64;
        }
        let target = rng.gen::<f64>() * sum_d.max(1e-9);
        let mut acc = 0.0f64;
        let mut chosen = 0usize;
        for (i, &di) in dists.iter().enumerate() {
            acc += di as f64;
            if acc >= target {
                chosen = i;
                break;
            }
        }
        centroids.push(data[chosen * d..(chosen + 1) * d].to_vec());
    }

    let mut assignments = vec![0usize; n];
    for _ in 0..15 {
        let mut changed = false;
        for i in 0..n {
            let row = &data[i * d..(i + 1) * d];
            let mut best_c = 0usize;
            let mut best_d = f32::INFINITY;
            for (c_idx, c) in centroids.iter().enumerate() {
                let dist = sq_dist(row, c);
                if dist < best_d {
                    best_d = dist;
                    best_c = c_idx;
                }
            }
            if assignments[i] != best_c {
                assignments[i] = best_c;
                changed = true;
            }
        }
        if !changed {
            break;
        }
        let mut sums = vec![vec![0.0f32; d]; k];
        let mut counts = vec![0usize; k];
        for i in 0..n {
            let c = assignments[i];
            counts[c] += 1;
            let row = &data[i * d..(i + 1) * d];
            for j in 0..d {
                sums[c][j] += row[j];
            }
        }
        for c in 0..k {
            if counts[c] > 0 {
                let inv = 1.0 / counts[c] as f32;
                for j in 0..d {
                    centroids[c][j] = sums[c][j] * inv;
                }
            }
        }
    }
    assignments
}

#[inline]
fn sq_dist(a: &[f32], b: &[f32]) -> f32 {
    let mut s = 0.0f32;
    for (&x, &y) in a.iter().zip(b.iter()) {
        let diff = x - y;
        s += diff * diff;
    }
    s
}

fn normalize_f64(v: &mut [f64]) {
    let norm = v.iter().map(|x| x * x).sum::<f64>().sqrt();
    if norm > 1e-12 {
        for x in v.iter_mut() {
            *x /= norm;
        }
    }
}

fn norm_u8(val: f64, min: f64, max: f64) -> u8 {
    let range = (max - min).max(1e-9);
    (((val - min) / range).clamp(0.0, 1.0) * 255.0).round() as u8
}

fn encode_rgba_png(img: &RgbaImage) -> Result<String, String> {
    let mut png = Vec::new();
    let mut cursor = Cursor::new(&mut png);
    image::DynamicImage::ImageRgba8(img.clone())
        .write_to(&mut cursor, ImageFormat::Png)
        .map_err(|e| format!("Failed to encode explorer PNG: {}", e))?;
    Ok(format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(&png)
    ))
}
