use std::collections::VecDeque;

use serde::{Deserialize, Serialize};

use super::data_models::ContourSegment;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SmartSeed {
    pub x: usize,
    pub y: usize,
    pub is_positive: bool,
}

/// Generate contour segments from a binary mask using marching squares.
pub fn generate_contour_segments(
    mask: &[f32],
    width: usize,
    height: usize,
    threshold: f32,
) -> Vec<ContourSegment> {
    let mut segments = Vec::new();
    if width < 2 || height < 2 {
        return segments;
    }

    for y in 0..height - 1 {
        for x in 0..width - 1 {
            let tl = mask[y * width + x];
            let tr = mask[y * width + x + 1];
            let br = mask[(y + 1) * width + x + 1];
            let bl = mask[(y + 1) * width + x];

            let mut config = 0u8;
            if tl >= threshold {
                config |= 1;
            }
            if tr >= threshold {
                config |= 2;
            }
            if br >= threshold {
                config |= 4;
            }
            if bl >= threshold {
                config |= 8;
            }

            if config == 0 || config == 15 {
                continue;
            }

            let x0 = x as f64;
            let y0 = y as f64;

            let interp_x = |left: f32, right: f32| -> f64 {
                let t = (threshold - left) as f64 / (right - left).max(1e-7) as f64;
                x0 + t
            };
            let interp_y = |top: f32, bottom: f32| -> f64 {
                let t = (threshold - top) as f64 / (bottom - top).max(1e-7) as f64;
                y0 + t
            };

            let top = (interp_x(tl, tr), y0);
            let right = (x0 + 1.0, interp_y(tr, br));
            let bottom = (interp_x(bl, br), y0 + 1.0);
            let left = (x0, interp_y(tl, bl));

            let mut add_segment = |p1: (f64, f64), p2: (f64, f64)| {
                segments.push(ContourSegment {
                    x1: p1.0,
                    y1: p1.1,
                    x2: p2.0,
                    y2: p2.1,
                });
            };

            match config {
                1 | 14 => add_segment(top, left),
                2 | 13 => add_segment(top, right),
                3 | 12 => add_segment(left, right),
                4 | 11 => add_segment(bottom, right),
                5 => {
                    add_segment(top, right);
                    add_segment(left, bottom);
                }
                6 | 9 => add_segment(top, bottom),
                7 | 8 => add_segment(left, bottom),
                10 => {
                    add_segment(top, left);
                    add_segment(bottom, right);
                }
                _ => {}
            }
        }
    }

    segments
}

/// Smooth a mask using a 3x3 median filter.
pub fn smooth_mask(mask: &[f32], width: usize, height: usize) -> Vec<f32> {
    let mut result = vec![0.0f32; width * height];

    for y in 0..height {
        for x in 0..width {
            let mut neighbors = Vec::with_capacity(9);
            for dy in -1i32..=1 {
                for dx in -1i32..=1 {
                    let nx = x as i32 + dx;
                    let ny = y as i32 + dy;
                    if nx >= 0 && nx < width as i32 && ny >= 0 && ny < height as i32 {
                        neighbors.push(mask[ny as usize * width + nx as usize]);
                    }
                }
            }
            neighbors.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
            result[y * width + x] = neighbors[neighbors.len() / 2];
        }
    }

    result
}

/// Smooth a boolean mask using a 3x3 majority filter.
pub fn smooth_binary_mask(mask: &[Vec<bool>], width: usize, height: usize) -> Vec<Vec<bool>> {
    let mut out = vec![vec![false; width]; height];
    for y in 0..height {
        for x in 0..width {
            let mut count = 0usize;
            let mut total = 0usize;
            for dy in -1i32..=1 {
                for dx in -1i32..=1 {
                    let nx = x as i32 + dx;
                    let ny = y as i32 + dy;
                    if nx >= 0 && nx < width as i32 && ny >= 0 && ny < height as i32 {
                        total += 1;
                        if mask[ny as usize][nx as usize] {
                            count += 1;
                        }
                    }
                }
            }
            out[y][x] = count * 2 >= total;
        }
    }
    out
}

fn seed_pixel_rgb(rgba: &[u8], width: usize, cx: usize, cy: usize) -> [f32; 3] {
    let i = (cy * width + cx) * 4;
    [rgba[i] as f32, rgba[i + 1] as f32, rgba[i + 2] as f32]
}

#[inline]
fn color_dist(rgba: &[u8], idx: usize, target: [f32; 3]) -> f32 {
    let p = idx * 4;
    let dr = rgba[p] as f32 - target[0];
    let dg = rgba[p + 1] as f32 - target[1];
    let db = rgba[p + 2] as f32 - target[2];
    (dr * dr + dg * dg + db * db).sqrt()
}

/// Interactive multi-seed Region Growing (Smart Point Segmentation with positive & negative seeds).
pub fn region_grow_seeded(
    rgba: &[u8],
    width: usize,
    height: usize,
    seeds: &[SmartSeed],
    tolerance: f32,
    smooth: bool,
) -> Vec<Vec<bool>> {
    let mut mask = vec![vec![false; width]; height];
    if width == 0 || height == 0 || seeds.is_empty() {
        return mask;
    }

    let max_dist = (tolerance.clamp(1.0, 100.0) * 2.1).max(6.0);
    let dirs: [(i32, i32); 4] = [(0, 1), (0, -1), (1, 0), (-1, 0)];

    // Grow negative exclusion regions first so positive seeds don't bleed into background structures
    let mut blocked = vec![false; width * height];
    for seed in seeds
        .iter()
        .filter(|s| !s.is_positive && s.x < width && s.y < height)
    {
        let ref_rgb = seed_pixel_rgb(rgba, width, seed.x, seed.y);
        let neg_dist = (max_dist * 0.85).max(5.0);
        let mut queue = VecDeque::new();
        let start_idx = seed.y * width + seed.x;
        if !blocked[start_idx] {
            blocked[start_idx] = true;
            queue.push_back((seed.x, seed.y));
        }
        while let Some((cx, cy)) = queue.pop_front() {
            for (dx, dy) in dirs {
                let nx = cx as i32 + dx;
                let ny = cy as i32 + dy;
                if nx >= 0 && nx < width as i32 && ny >= 0 && ny < height as i32 {
                    let ux = nx as usize;
                    let uy = ny as usize;
                    let n_idx = uy * width + ux;
                    if !blocked[n_idx] && color_dist(rgba, n_idx, ref_rgb) <= neg_dist {
                        blocked[n_idx] = true;
                        queue.push_back((ux, uy));
                    }
                }
            }
        }
    }

    // Grow positive seed regions
    for seed in seeds
        .iter()
        .filter(|s| s.is_positive && s.x < width && s.y < height)
    {
        let seed_rgb = seed_pixel_rgb(rgba, width, seed.x, seed.y);
        let mut queue = VecDeque::new();
        let start_idx = seed.y * width + seed.x;
        if !blocked[start_idx] && !mask[seed.y][seed.x] {
            mask[seed.y][seed.x] = true;
            queue.push_back((seed.x, seed.y));
        }

        while let Some((cx, cy)) = queue.pop_front() {
            for (dx, dy) in dirs {
                let nx = cx as i32 + dx;
                let ny = cy as i32 + dy;
                if nx >= 0 && nx < width as i32 && ny >= 0 && ny < height as i32 {
                    let ux = nx as usize;
                    let uy = ny as usize;
                    let n_idx = uy * width + ux;
                    if !blocked[n_idx]
                        && !mask[uy][ux]
                        && color_dist(rgba, n_idx, seed_rgb) <= max_dist
                    {
                        mask[uy][ux] = true;
                        queue.push_back((ux, uy));
                    }
                }
            }
        }
    }

    if smooth {
        smooth_binary_mask(&mask, width, height)
    } else {
        mask
    }
}

/// Interactive Box Segmentation: models foreground (inner core) vs background (outer border) colors
/// inside the user-drawn bounding box and refines via connected region selection.
pub fn segment_box_region(
    rgba: &[u8],
    width: usize,
    height: usize,
    bx: usize,
    by: usize,
    bw: usize,
    bh: usize,
    tolerance: f32,
    smooth: bool,
) -> Vec<Vec<bool>> {
    let mut mask = vec![vec![false; width]; height];
    if width == 0 || height == 0 || bw < 4 || bh < 4 {
        return mask;
    }

    let x1 = bx.min(width - 1);
    let y1 = by.min(height - 1);
    let x2 = (bx + bw).min(width);
    let y2 = (by + bh).min(height);
    if x2 <= x1 + 2 || y2 <= y1 + 2 {
        return mask;
    }

    let cw = x2 - x1;
    let ch = y2 - y1;

    // Sample outer border of the box as background model, inner 40% as foreground prior
    let mut bg_sum = [0.0f32; 3];
    let mut bg_cnt = 0.0f32;
    let mut fg_sum = [0.0f32; 3];
    let mut fg_cnt = 0.0f32;

    let core_x1 = x1 + cw / 4;
    let core_x2 = x2 - cw / 4;
    let core_y1 = y1 + ch / 4;
    let core_y2 = y2 - ch / 4;

    for y in y1..y2 {
        for x in x1..x2 {
            let i = (y * width + x) * 4;
            let is_border = x < x1 + 2 || x >= x2 - 2 || y < y1 + 2 || y >= y2 - 2;
            let is_core = x >= core_x1 && x < core_x2 && y >= core_y1 && y < core_y2;
            if is_border {
                bg_sum[0] += rgba[i] as f32;
                bg_sum[1] += rgba[i + 1] as f32;
                bg_sum[2] += rgba[i + 2] as f32;
                bg_cnt += 1.0;
            } else if is_core {
                fg_sum[0] += rgba[i] as f32;
                fg_sum[1] += rgba[i + 1] as f32;
                fg_sum[2] += rgba[i + 2] as f32;
                fg_cnt += 1.0;
            }
        }
    }

    if bg_cnt == 0.0 || fg_cnt == 0.0 {
        return mask;
    }

    let bg_mean = [bg_sum[0] / bg_cnt, bg_sum[1] / bg_cnt, bg_sum[2] / bg_cnt];
    let fg_mean = [fg_sum[0] / fg_cnt, fg_sum[1] / fg_cnt, fg_sum[2] / fg_cnt];
    let bias = (tolerance - 50.0) * 0.6;

    for y in y1..y2 {
        for x in x1..x2 {
            let idx = y * width + x;
            let d_fg = color_dist(rgba, idx, fg_mean);
            let d_bg = color_dist(rgba, idx, bg_mean);
            if d_fg < d_bg + bias {
                mask[y][x] = true;
            }
        }
    }

    if smooth {
        smooth_binary_mask(&mask, width, height)
    } else {
        mask
    }
}

/// Calculate area from a binary mask (count pixels above threshold).
pub fn calculate_mask_area(mask: &[f32], width: usize, height: usize, threshold: f32) -> usize {
    let mut count = 0;
    for y in 0..height {
        for x in 0..width {
            if mask[y * width + x] >= threshold {
                count += 1;
            }
        }
    }
    count
}

/// Calculate real-world area from pixel area using calibration.
pub fn mask_area_to_real(pixel_area: usize, pixels_per_unit: f64, unit: &str) -> String {
    let real_area = pixel_area as f64 / (pixels_per_unit * pixels_per_unit);
    format!("{:.2} {}", real_area, unit)
}

/// Convert mask float array to colored RGBA overlay (orange tint).
pub fn colorize_mask(mask: &[f32], width: usize, height: usize, threshold: f32) -> Vec<u8> {
    let mut rgba = vec![0u8; width * height * 4];
    for y in 0..height {
        for x in 0..width {
            let idx = y * width + x;
            let rgba_idx = idx * 4;
            if mask[idx] >= threshold {
                rgba[rgba_idx] = 255;
                rgba[rgba_idx + 1] = 165;
                rgba[rgba_idx + 2] = 0;
                rgba[rgba_idx + 3] = 150;
            }
        }
    }
    rgba
}

/// Create a masked pixel overlay with vibrance modulation.
#[allow(dead_code)]
pub fn create_masked_pixels(mask: &[f32], width: usize, height: usize, threshold: f32) -> Vec<u8> {
    let mut rgba = vec![0u8; width * height * 4];
    for i in 0..width * height {
        let rgba_idx = i * 4;
        let alpha = if mask[i] >= threshold { 255u8 } else { 100u8 };
        rgba[rgba_idx] = 255;
        rgba[rgba_idx + 1] = 165;
        rgba[rgba_idx + 2] = 0;
        rgba[rgba_idx + 3] = alpha;
    }
    rgba
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_contour_generation() {
        let width = 4;
        let height = 4;
        let mask = vec![
            0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 0.0, 0.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0,
        ];
        let segments = generate_contour_segments(&mask, width, height, 0.5);
        assert!(
            !segments.is_empty(),
            "Should have contour segments around the square"
        );
    }

    #[test]
    fn test_smooth_mask() {
        let mask = vec![0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0];
        let smoothed = smooth_mask(&mask, 3, 3);
        assert!(smoothed[4] >= 0.0);
    }

    #[test]
    fn test_mask_area() {
        let mask = vec![0.0, 1.0, 1.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0];
        let area = calculate_mask_area(&mask, 3, 3, 0.5);
        assert_eq!(area, 3);
    }

    #[test]
    fn test_region_grow_seeded_isolates_target() {
        let w = 6;
        let h = 6;
        let mut rgba = vec![240u8; w * h * 4];
        for y in 2..=3 {
            for x in 2..=3 {
                let i = (y * w + x) * 4;
                rgba[i] = 30;
                rgba[i + 1] = 30;
                rgba[i + 2] = 30;
                rgba[i + 3] = 255;
            }
        }
        let seeds = vec![SmartSeed {
            x: 2,
            y: 2,
            is_positive: true,
        }];
        let mask = region_grow_seeded(&rgba, w, h, &seeds, 20.0, false);
        assert!(mask[2][2]);
        assert!(mask[3][3]);
        assert!(!mask[0][0]);
    }
}
