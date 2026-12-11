use std::collections::VecDeque;
use std::io::Cursor;
use std::time::Instant;

use base64::Engine;
use image::{ImageFormat, RgbaImage};

use super::feature_extractor::{cosine_similarity_normalized, l2_normalize_into};
use super::types::{
    DinoV3FeatureMap, DinoV3Prompt, SimilarityCandidate, SimilaritySearchResult,
};

/// Build normalized positive and negative prototype vectors from user prompts.
pub fn build_prototypes(
    fm: &DinoV3FeatureMap,
    prompts: &[DinoV3Prompt],
) -> Result<(Vec<Vec<f32>>, Vec<Vec<f32>>), String> {
    if prompts.is_empty() {
        return Err("Provide at least one positive prompt (Point, Box, Brush, or Polygon)".to_string());
    }

    let mut pos_protos = Vec::new();
    let mut neg_protos = Vec::new();

    for prompt in prompts {
        let (indices, is_positive) = prompt_to_patch_indices(fm, prompt);
        if indices.is_empty() {
            continue;
        }

        let mut pooled = vec![0.0f32; fm.feature_dim];
        for &p_idx in &indices {
            let start = p_idx * fm.feature_dim;
            let slice = &fm.patch_features[start..start + fm.feature_dim];
            for (acc, &v) in pooled.iter_mut().zip(slice.iter()) {
                *acc += v;
            }
        }
        let mut normalized = vec![0.0f32; fm.feature_dim];
        l2_normalize_into(&pooled, &mut normalized);

        if is_positive {
            pos_protos.push(normalized);
        } else {
            neg_protos.push(normalized);
        }
    }

    if pos_protos.is_empty() {
        return Err("No valid positive patches fell inside the image bounds".to_string());
    }

    Ok((pos_protos, neg_protos))
}

pub fn prompt_to_patch_indices(fm: &DinoV3FeatureMap, prompt: &DinoV3Prompt) -> (Vec<usize>, bool) {
    let sx = fm.grid_w as f32 / fm.orig_width.max(1) as f32;
    let sy = fm.grid_h as f32 / fm.orig_height.max(1) as f32;

    match prompt {
        DinoV3Prompt::Point { x, y, positive } => {
            let px = ((*x * sx).floor() as isize).clamp(0, fm.grid_w as isize - 1) as usize;
            let py = ((*y * sy).floor() as isize).clamp(0, fm.grid_h as isize - 1) as usize;
            (vec![py * fm.grid_w + px], *positive)
        }
        DinoV3Prompt::Box {
            x1,
            y1,
            x2,
            y2,
            positive,
        } => {
            let min_x = (((*x1).min(*x2) * sx).floor() as isize).clamp(0, fm.grid_w as isize - 1) as usize;
            let max_x = (((*x1).max(*x2) * sx).floor() as isize).clamp(0, fm.grid_w as isize - 1) as usize;
            let min_y = (((*y1).min(*y2) * sy).floor() as isize).clamp(0, fm.grid_h as isize - 1) as usize;
            let max_y = (((*y1).max(*y2) * sy).floor() as isize).clamp(0, fm.grid_h as isize - 1) as usize;
            let mut out = Vec::new();
            for py in min_y..=max_y {
                for px in min_x..=max_x {
                    out.push(py * fm.grid_w + px);
                }
            }
            (out, *positive)
        }
        DinoV3Prompt::Polygon { points, positive } => {
            if points.len() < 3 {
                return (Vec::new(), *positive);
            }
            let mut out = Vec::new();
            for py in 0..fm.grid_h {
                let cy = (py as f32 + 0.5) / sy;
                for px in 0..fm.grid_w {
                    let cx = (px as f32 + 0.5) / sx;
                    if point_in_polygon(cx, cy, points) {
                        out.push(py * fm.grid_w + px);
                    }
                }
            }
            if out.is_empty() {
                // Fallback to centroid patch if polygon is smaller than 1 patch
                let (mut ax, mut ay) = (0.0f32, 0.0f32);
                for p in points {
                    ax += p[0];
                    ay += p[1];
                }
                let px = ((ax / points.len() as f32 * sx).floor() as isize)
                    .clamp(0, fm.grid_w as isize - 1) as usize;
                let py = ((ay / points.len() as f32 * sy).floor() as isize)
                    .clamp(0, fm.grid_h as isize - 1) as usize;
                out.push(py * fm.grid_w + px);
            }
            (out, *positive)
        }
        DinoV3Prompt::Brush {
            points,
            radius,
            positive,
        } => {
            if points.is_empty() {
                return (Vec::new(), *positive);
            }
            let r_sq = radius.max(fm.patch_size as f32 * 0.5).powi(2);
            let mut out = Vec::new();
            for py in 0..fm.grid_h {
                let cy = (py as f32 + 0.5) / sy;
                for px in 0..fm.grid_w {
                    let cx = (px as f32 + 0.5) / sx;
                    if points.iter().any(|pt| {
                        let dx = cx - pt[0];
                        let dy = cy - pt[1];
                        dx * dx + dy * dy <= r_sq
                    }) {
                        out.push(py * fm.grid_w + px);
                    }
                }
            }
            (out, *positive)
        }
    }
}

/// Compute cosine similarity map across all spatial patches in `fm`.
pub fn compute_patch_similarity_map(
    fm: &DinoV3FeatureMap,
    pos_protos: &[Vec<f32>],
    neg_protos: &[Vec<f32>],
    neg_weight: f32,
) -> (Vec<f32>, f32, f32) {
    let num_patches = fm.grid_w * fm.grid_h;
    let mut scores = vec![0.0f32; num_patches];
    let mut min_s = f32::INFINITY;
    let mut max_s = f32::NEG_INFINITY;

    for i in 0..num_patches {
        let p = &fm.patch_features[i * fm.feature_dim..(i + 1) * fm.feature_dim];
        let mut best_pos = f32::NEG_INFINITY;
        for proto in pos_protos {
            let s = cosine_similarity_normalized(proto, p);
            if s > best_pos {
                best_pos = s;
            }
        }
        let mut final_s = best_pos;
        if !neg_protos.is_empty() {
            let mut best_neg = 0.0f32;
            for nproto in neg_protos {
                let ns = cosine_similarity_normalized(nproto, p);
                if ns > best_neg {
                    best_neg = ns;
                }
            }
            final_s = (best_pos - neg_weight * best_neg).clamp(-1.0, 1.0);
        }

        scores[i] = final_s;
        if final_s < min_s {
            min_s = final_s;
        }
        if final_s > max_s {
            max_s = final_s;
        }
    }

    if !min_s.is_finite() {
        min_s = 0.0;
    }
    if !max_s.is_finite() {
        max_s = 1.0;
    }

    (scores, min_s, max_s)
}

pub fn run_similarity_search(
    fm: &DinoV3FeatureMap,
    prompts: &[DinoV3Prompt],
    threshold: f32,
    min_area_px: f64,
    max_results: usize,
    neg_weight: f32,
    heatmap_opacity: f32,
) -> Result<SimilaritySearchResult, String> {
    let start = Instant::now();
    let (pos_protos, neg_protos) = build_prototypes(fm, prompts)?;
    let (patch_scores, min_score, max_score) =
        compute_patch_similarity_map(fm, &pos_protos, &neg_protos, neg_weight);

    let candidates = extract_candidates_from_scores(
        fm,
        &patch_scores,
        threshold,
        min_area_px,
        max_results,
    );

    let heatmap_data_url = render_heatmap_data_url(
        &patch_scores,
        fm.grid_w,
        fm.grid_h,
        min_score,
        max_score,
        threshold,
        heatmap_opacity,
    )?;

    let search_time_ms = start.elapsed().as_secs_f64() * 1000.0;

    Ok(SimilaritySearchResult {
        model_id: fm.model_id.clone(),
        model_variant: fm.model_variant,
        execution_provider: fm.execution_provider.clone(),
        orig_width: fm.orig_width,
        orig_height: fm.orig_height,
        grid_w: fm.grid_w,
        grid_h: fm.grid_h,
        patch_size: fm.patch_size,
        min_score,
        max_score,
        patch_scores,
        heatmap_data_url,
        candidates,
        inference_time_ms: fm.inference_time_ms,
        search_time_ms,
        from_cache: fm.from_cache,
    })
}

pub fn extract_candidates_from_scores(
    fm: &DinoV3FeatureMap,
    scores: &[f32],
    threshold: f32,
    min_area_px: f64,
    max_results: usize,
) -> Vec<SimilarityCandidate> {
    let gw = fm.grid_w;
    let gh = fm.grid_h;
    let mut visited = vec![false; gw * gh];
    let mut candidates = Vec::new();

    let patch_w_orig = fm.orig_width as f32 / gw.max(1) as f32;
    let patch_h_orig = fm.orig_height as f32 / gh.max(1) as f32;
    let patch_area_orig = (patch_w_orig * patch_h_orig) as f64;

    for y in 0..gh {
        for x in 0..gw {
            let idx = y * gw + x;
            if visited[idx] || scores[idx] < threshold {
                continue;
            }
            visited[idx] = true;
            let mut queue = VecDeque::new();
            queue.push_back((x, y));

            let mut min_px = x;
            let mut max_px = x;
            let mut min_py = y;
            let mut max_py = y;
            let mut count = 0usize;
            let mut peak_score = scores[idx];
            let mut sum_score = 0.0f64;

            while let Some((cx, cy)) = queue.pop_front() {
                let c_idx = cy * gw + cx;
                let s = scores[c_idx];
                count += 1;
                sum_score += s as f64;
                if s > peak_score {
                    peak_score = s;
                }
                min_px = min_px.min(cx);
                max_px = max_px.max(cx);
                min_py = min_py.min(cy);
                max_py = max_py.max(cy);

                for dy in -1isize..=1 {
                    for dx in -1isize..=1 {
                        if dx == 0 && dy == 0 {
                            continue;
                        }
                        let nx = cx as isize + dx;
                        let ny = cy as isize + dy;
                        if nx >= 0 && nx < gw as isize && ny >= 0 && ny < gh as isize {
                            let n_idx = ny as usize * gw + nx as usize;
                            if !visited[n_idx] && scores[n_idx] >= threshold {
                                visited[n_idx] = true;
                                queue.push_back((nx as usize, ny as usize));
                            }
                        }
                    }
                }
            }

            let area_px = count as f64 * patch_area_orig;
            if area_px < min_area_px {
                continue;
            }

            let x1 = (min_px as f32 * patch_w_orig).clamp(0.0, fm.orig_width as f32);
            let y1 = (min_py as f32 * patch_h_orig).clamp(0.0, fm.orig_height as f32);
            let x2 = (((max_px + 1) as f32) * patch_w_orig).clamp(0.0, fm.orig_width as f32);
            let y2 = (((max_py + 1) as f32) * patch_h_orig).clamp(0.0, fm.orig_height as f32);
            let mean_score = (sum_score / count as f64) as f32;

            candidates.push(SimilarityCandidate {
                id: format!("dino-cand-{}", candidates.len() + 1),
                rank: 0,
                score: (0.65 * peak_score + 0.35 * mean_score).clamp(-1.0, 1.0),
                bbox: [x1, y1, x2, y2],
                area_px,
                center: [(x1 + x2) * 0.5, (y1 + y2) * 0.5],
                patch_count: count,
            });
        }
    }

    candidates.sort_by(|a, b| b.score.total_cmp(&a.score));
    if max_results > 0 && candidates.len() > max_results {
        candidates.truncate(max_results);
    }
    for (idx, c) in candidates.iter_mut().enumerate() {
        c.rank = idx + 1;
        c.id = format!("dino-cand-{}", idx + 1);
    }
    candidates
}

pub fn render_heatmap_data_url(
    scores: &[f32],
    gw: usize,
    gh: usize,
    min_score: f32,
    max_score: f32,
    threshold: f32,
    opacity: f32,
) -> Result<String, String> {
    let mut img = RgbaImage::new(gw as u32, gh as u32);
    let range = (max_score - min_score).max(1e-5);
    let alpha_scale = opacity.clamp(0.0, 1.0);

    for y in 0..gh {
        for x in 0..gw {
            let s = scores[y * gw + x];
            if s < threshold {
                img.put_pixel(x as u32, y as u32, image::Rgba([0, 0, 0, 0]));
            } else {
                let norm = ((s - min_score) / range).clamp(0.0, 1.0);
                let [r, g, b] = inferno_colormap(norm);
                let a = ((0.35 + 0.65 * norm) * 255.0 * alpha_scale)
                    .clamp(0.0, 255.0)
                    .round() as u8;
                img.put_pixel(x as u32, y as u32, image::Rgba([r, g, b, a]));
            }
        }
    }

    let mut png = Vec::new();
    let mut cursor = Cursor::new(&mut png);
    image::DynamicImage::ImageRgba8(img)
        .write_to(&mut cursor, ImageFormat::Png)
        .map_err(|e| format!("Failed to encode similarity heatmap PNG: {}", e))?;

    Ok(format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(&png)
    ))
}

#[inline]
pub fn inferno_colormap(t: f32) -> [u8; 3] {
    // 5-stop Inferno colormap (matches WPF reference aesthetic)
    let t = t.clamp(0.0, 1.0);
    const STOPS: [[f32; 3]; 5] = [
        [0.0, 0.0, 4.0],
        [87.0, 16.0, 110.0],
        [188.0, 55.0, 84.0],
        [249.0, 142.0, 9.0],
        [252.0, 255.0, 164.0],
    ];
    let scaled = t * 4.0;
    let idx = (scaled.floor() as usize).min(3);
    let frac = scaled - idx as f32;
    let c0 = STOPS[idx];
    let c1 = STOPS[idx + 1];
    [
        (c0[0] + (c1[0] - c0[0]) * frac).round() as u8,
        (c0[1] + (c1[1] - c0[1]) * frac).round() as u8,
        (c0[2] + (c1[2] - c0[2]) * frac).round() as u8,
    ]
}

fn point_in_polygon(x: f32, y: f32, poly: &[[f32; 2]]) -> bool {
    let mut inside = false;
    let n = poly.len();
    let mut j = n - 1;
    for i in 0..n {
        let xi = poly[i][0];
        let yi = poly[i][1];
        let xj = poly[j][0];
        let yj = poly[j][1];
        let intersect =
            ((yi > y) != (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi).abs().max(1e-7) * (yj - yi).signum()) + xi);
        if intersect {
            inside = !inside;
        }
        j = i;
    }
    inside
}
