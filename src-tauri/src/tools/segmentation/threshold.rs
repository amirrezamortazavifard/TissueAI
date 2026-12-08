use std::collections::{HashSet, VecDeque};

use base64::Engine;
use image::ImageEncoder;

use crate::image_processing::{DistanceTransform, Watershed};

use super::auto_thresholding::{
    calculate_histogram, get_li_threshold, get_mean_threshold, get_otsu_threshold,
};
use super::connected_components::find_connected_components;
use super::data_models::{
    AutoThresholdMethod, HsvRanges, ScaleCalibrationInfo, ThresholdAnalysisResult,
    ThresholdResultItem,
};
use super::scale::pixel_area_to_real;

/// Convert RGB (0..255) to OpenCV-compatible HSV (H: 0..179, S: 0..255, V: 0..255).
pub fn rgb_to_hsv(r: u8, g: u8, b: u8) -> (u8, u8, u8) {
    let rf = r as f64 / 255.0;
    let gf = g as f64 / 255.0;
    let bf = b as f64 / 255.0;

    let max = rf.max(gf).max(bf);
    let min = rf.min(gf).min(bf);
    let delta = max - min;

    let mut h = if delta < 1e-6 {
        0.0
    } else if (max - rf).abs() < 1e-6 {
        60.0 * (((gf - bf) / delta) % 6.0)
    } else if (max - gf).abs() < 1e-6 {
        60.0 * (((bf - rf) / delta) + 2.0)
    } else {
        60.0 * (((rf - gf) / delta) + 4.0)
    };
    if h < 0.0 {
        h += 360.0;
    }

    let h_u8 = (h / 2.0).round().clamp(0.0, 179.0) as u8;
    let s_u8 = if max < 1e-6 {
        0
    } else {
        ((delta / max) * 255.0).round().clamp(0.0, 255.0) as u8
    };
    let v_u8 = (max * 255.0).round().clamp(0.0, 255.0) as u8;

    (h_u8, s_u8, v_u8)
}

/// Full threshold analysis pipeline.
/// Takes raw RGBA pixel data, applies threshold, finds connected components, and analyzes them.
pub fn perform_threshold_analysis(
    rgba_pixels: &[u8],
    width: usize,
    height: usize,
    hsv_ranges: &HsvRanges,
    is_grayscale_mode: bool,
    grayscale_value_range: Option<(u8, u8)>,
    min_object_size: usize,
    calibration: &ScaleCalibrationInfo,
) -> ThresholdAnalysisResult {
    perform_threshold_analysis_with_invert(
        rgba_pixels,
        width,
        height,
        hsv_ranges,
        is_grayscale_mode,
        grayscale_value_range,
        false,
        min_object_size,
        calibration,
    )
}

pub fn perform_threshold_analysis_with_invert(
    rgba_pixels: &[u8],
    width: usize,
    height: usize,
    hsv_ranges: &HsvRanges,
    is_grayscale_mode: bool,
    grayscale_value_range: Option<(u8, u8)>,
    invert: bool,
    min_object_size: usize,
    calibration: &ScaleCalibrationInfo,
) -> ThresholdAnalysisResult {
    let mut binary_mask = generate_binary_mask(
        rgba_pixels,
        width,
        height,
        hsv_ranges,
        is_grayscale_mode,
        grayscale_value_range,
    );

    if invert {
        for row in &mut binary_mask {
            for cell in row {
                *cell = !*cell;
            }
        }
    }

    analyze_binary_mask(&binary_mask, width, height, min_object_size, calibration)
}

/// Analyze an existing binary mask (for re-analysis after morphology).
pub fn analyze_binary_mask(
    binary_mask: &[Vec<bool>],
    width: usize,
    height: usize,
    min_object_size: usize,
    calibration: &ScaleCalibrationInfo,
) -> ThresholdAnalysisResult {
    let (labeled_mask, _count, components) =
        find_connected_components(binary_mask, width, height, min_object_size);

    let results: Vec<ThresholdResultItem> = components
        .iter()
        .enumerate()
        .map(|(i, c)| {
            let real_area = pixel_area_to_real(c.area as f64, calibration);
            ThresholdResultItem {
                display_index: i + 1,
                label: c.label,
                area: c.area as f64,
                perimeter: c.perimeter,
                circularity: c.circularity,
                centroid_x: c.centroid_x,
                centroid_y: c.centroid_y,
                bounding_x: c.bounding_x,
                bounding_y: c.bounding_y,
                bounding_width: c.bounding_width,
                bounding_height: c.bounding_height,
                calculated_area_with_unit: super::manual::format_area(real_area, &calibration.unit_name),
            }
        })
        .collect();

    ThresholdAnalysisResult {
        results,
        binary_mask: binary_mask.to_vec(),
        labeled_mask,
        width: width as u32,
        height: height as u32,
    }
}

/// Generate binary mask from RGBA pixels based on HSV ranges or grayscale range.
pub fn generate_binary_mask(
    rgba_pixels: &[u8],
    width: usize,
    height: usize,
    hsv_ranges: &HsvRanges,
    is_grayscale_mode: bool,
    grayscale_value_range: Option<(u8, u8)>,
) -> Vec<Vec<bool>> {
    let mut mask = vec![vec![false; width]; height];

    if is_grayscale_mode {
        let (g_min, g_max) = grayscale_value_range.unwrap_or((0, 255));
        for y in 0..height {
            for x in 0..width {
                let idx = (y * width + x) * 4;
                let r = rgba_pixels[idx] as f64;
                let g = rgba_pixels[idx + 1] as f64;
                let b = rgba_pixels[idx + 2] as f64;
                let gray = (0.299 * r + 0.587 * g + 0.114 * b).round() as u8;
                mask[y][x] = gray >= g_min && gray <= g_max;
            }
        }
    } else {
        let wrap_hue = hsv_ranges.h_min > hsv_ranges.h_max;
        for y in 0..height {
            for x in 0..width {
                let idx = (y * width + x) * 4;
                let (h_u8, s_u8, v_u8) =
                    rgb_to_hsv(rgba_pixels[idx], rgba_pixels[idx + 1], rgba_pixels[idx + 2]);

                let h_match = if wrap_hue {
                    h_u8 >= hsv_ranges.h_min || h_u8 <= hsv_ranges.h_max
                } else {
                    h_u8 >= hsv_ranges.h_min && h_u8 <= hsv_ranges.h_max
                };
                let s_match = s_u8 >= hsv_ranges.s_min && s_u8 <= hsv_ranges.s_max;
                let v_match = v_u8 >= hsv_ranges.v_min && v_u8 <= hsv_ranges.v_max;

                mask[y][x] = h_match && s_match && v_match;
            }
        }
    }

    mask
}

/// Apply auto threshold method to RGBA image and return analysis results.
pub fn apply_auto_threshold(
    rgba_pixels: &[u8],
    width: usize,
    height: usize,
    method: &AutoThresholdMethod,
    min_object_size: usize,
    calibration: &ScaleCalibrationInfo,
) -> ThresholdAnalysisResult {
    let (res, _) = apply_auto_threshold_with_invert(
        rgba_pixels,
        width,
        height,
        method,
        false,
        min_object_size,
        calibration,
    );
    res
}

pub fn apply_auto_threshold_with_invert(
    rgba_pixels: &[u8],
    width: usize,
    height: usize,
    method: &AutoThresholdMethod,
    invert: bool,
    min_object_size: usize,
    calibration: &ScaleCalibrationInfo,
) -> (ThresholdAnalysisResult, u8) {
    let mut gray_pixels = vec![0u8; width * height];
    for i in 0..width * height {
        let r = rgba_pixels[i * 4] as f64;
        let g = rgba_pixels[i * 4 + 1] as f64;
        let b = rgba_pixels[i * 4 + 2] as f64;
        gray_pixels[i] = (0.299 * r + 0.587 * g + 0.114 * b).round() as u8;
    }

    let histogram = calculate_histogram(&gray_pixels);
    let threshold = match method {
        AutoThresholdMethod::Otsu => get_otsu_threshold(&histogram),
        AutoThresholdMethod::Mean => get_mean_threshold(&histogram),
        AutoThresholdMethod::Li => get_li_threshold(&histogram),
    };

    let mut mask = vec![vec![false; width]; height];
    for y in 0..height {
        for x in 0..width {
            let g = gray_pixels[y * width + x];
            mask[y][x] = if invert { g >= threshold } else { g <= threshold };
        }
    }

    let res = analyze_binary_mask(&mask, width, height, min_object_size, calibration);
    (res, threshold)
}

/// Fill interior holes inside foreground objects by flood-filling background from image borders.
pub fn fill_holes(mask: &[Vec<bool>], width: usize, height: usize) -> Vec<Vec<bool>> {
    if width == 0 || height == 0 {
        return mask.to_vec();
    }

    let mut reachable_bg = vec![vec![false; width]; height];
    let mut queue = VecDeque::new();

    for x in 0..width {
        if !mask[0][x] && !reachable_bg[0][x] {
            reachable_bg[0][x] = true;
            queue.push_back((x, 0));
        }
        if !mask[height - 1][x] && !reachable_bg[height - 1][x] {
            reachable_bg[height - 1][x] = true;
            queue.push_back((x, height - 1));
        }
    }
    for y in 0..height {
        if !mask[y][0] && !reachable_bg[y][0] {
            reachable_bg[y][0] = true;
            queue.push_back((0, y));
        }
        if !mask[y][width - 1] && !reachable_bg[y][width - 1] {
            reachable_bg[y][width - 1] = true;
            queue.push_back((width - 1, y));
        }
    }

    let dirs: [(i32, i32); 4] = [(0, 1), (0, -1), (1, 0), (-1, 0)];
    while let Some((cx, cy)) = queue.pop_front() {
        for (dx, dy) in dirs {
            let nx = cx as i32 + dx;
            let ny = cy as i32 + dy;
            if nx >= 0 && nx < width as i32 && ny >= 0 && ny < height as i32 {
                let ux = nx as usize;
                let uy = ny as usize;
                if !mask[uy][ux] && !reachable_bg[uy][ux] {
                    reachable_bg[uy][ux] = true;
                    queue.push_back((ux, uy));
                }
            }
        }
    }

    let mut filled = vec![vec![false; width]; height];
    for y in 0..height {
        for x in 0..width {
            filled[y][x] = !reachable_bg[y][x];
        }
    }
    filled
}

/// Remove any foreground object whose label touches the image border.
pub fn clear_border_objects(
    labeled: &[Vec<i32>],
    binary: &[Vec<bool>],
    width: usize,
    height: usize,
) -> Vec<Vec<bool>> {
    if width == 0 || height == 0 {
        return binary.to_vec();
    }

    let mut border_labels = HashSet::new();
    for x in 0..width {
        if labeled[0][x] > 0 {
            border_labels.insert(labeled[0][x]);
        }
        if labeled[height - 1][x] > 0 {
            border_labels.insert(labeled[height - 1][x]);
        }
    }
    for y in 0..height {
        if labeled[y][0] > 0 {
            border_labels.insert(labeled[y][0]);
        }
        if labeled[y][width - 1] > 0 {
            border_labels.insert(labeled[y][width - 1]);
        }
    }

    let mut out = binary.to_vec();
    for y in 0..height {
        for x in 0..width {
            if border_labels.contains(&labeled[y][x]) {
                out[y][x] = false;
            }
        }
    }
    out
}

/// Split touching objects using Euclidean Distance Transform + Marker-Controlled Watershed.
pub fn watershed_split_mask(
    binary: &[Vec<bool>],
    width: usize,
    height: usize,
    min_seed_distance: f32,
    min_object_size: usize,
    calibration: &ScaleCalibrationInfo,
) -> ThresholdAnalysisResult {
    let mut flat_mask = vec![false; width * height];
    for y in 0..height {
        for x in 0..width {
            flat_mask[y * width + x] = binary[y][x];
        }
    }

    let dist = DistanceTransform::compute_edt(&flat_mask, width, height);
    let (ws_labels, _) = Watershed::segment(&flat_mask, &dist, width, height, min_seed_distance);

    // Carve 1-pixel watershed boundary lines between adjacent pixels belonging to different seeds
    let mut split_binary = binary.to_vec();
    for y in 0..height {
        for x in 0..width {
            let lbl = ws_labels[y * width + x];
            if lbl == 0 {
                split_binary[y][x] = false;
                continue;
            }
            if x + 1 < width {
                let right_lbl = ws_labels[y * width + (x + 1)];
                if right_lbl != 0 && right_lbl != lbl {
                    split_binary[y][x] = false;
                }
            }
            if y + 1 < height {
                let down_lbl = ws_labels[(y + 1) * width + x];
                if down_lbl != 0 && down_lbl != lbl {
                    split_binary[y][x] = false;
                }
            }
        }
    }

    analyze_binary_mask(&split_binary, width, height, min_object_size, calibration)
}

/// Create a colored overlay for visualization (raw RGBA bytes).
pub fn create_colored_overlay(
    labeled_mask: &[Vec<i32>],
    width: usize,
    height: usize,
    highlight_label: Option<i32>,
) -> Vec<u8> {
    build_overlay_rgba(labeled_mask, width, height, highlight_label, "fill")
}

pub fn build_overlay_rgba(
    labeled_mask: &[Vec<i32>],
    width: usize,
    height: usize,
    highlight_label: Option<i32>,
    mode: &str,
) -> Vec<u8> {
    let colors: [(u8, u8, u8); 12] = [
        (50, 213, 232),  // Cyan
        (32, 201, 151),  // Emerald
        (245, 185, 66),  // Amber
        (241, 107, 117), // Coral
        (167, 139, 250), // Violet
        (87, 157, 255),  // Blue
        (244, 114, 182), // Pink
        (163, 230, 53),  // Lime
        (251, 146, 60),  // Orange
        (45, 212, 191),  // Teal
        (250, 204, 21),  // Yellow
        (129, 140, 248), // Indigo
    ];

    let mut overlay = vec![0u8; width * height * 4];
    if mode == "hidden" {
        return overlay;
    }

    let draw_fill = mode != "outline";
    let draw_outline = mode == "outline" || mode == "fill_outline";

    for y in 0..height {
        for x in 0..width {
            let label = labeled_mask[y][x];
            if label <= 0 {
                continue;
            }
            let idx = (y * width + x) * 4;
            let is_highlighted = highlight_label.map_or(false, |h| h == label);
            let dimmed = highlight_label.is_some() && !is_highlighted;

            let is_boundary = if draw_outline {
                x == 0
                    || y == 0
                    || x + 1 == width
                    || y + 1 == height
                    || labeled_mask[y][x - 1] != label
                    || labeled_mask[y][x + 1] != label
                    || labeled_mask[y - 1][x] != label
                    || labeled_mask[y + 1][x] != label
            } else {
                false
            };

            let (r, g, b) = if is_highlighted {
                (50, 213, 232)
            } else {
                colors[((label - 1) as usize) % colors.len()]
            };

            if is_boundary {
                overlay[idx] = if is_highlighted { 255 } else { r };
                overlay[idx + 1] = if is_highlighted { 255 } else { g };
                overlay[idx + 2] = if is_highlighted { 255 } else { b };
                overlay[idx + 3] = if dimmed { 110 } else { 235 };
            } else if draw_fill {
                overlay[idx] = r;
                overlay[idx + 1] = g;
                overlay[idx + 2] = b;
                overlay[idx + 3] = if is_highlighted {
                    175
                } else if dimmed {
                    45
                } else {
                    115
                };
            }
        }
    }

    overlay
}

/// Trace an ordered outer boundary contour for object `label` inside its bounding box
/// using Moore neighborhood boundary following, subsampled to at most `max_vertices`.
pub fn extract_object_contour_polygon(
    labeled_mask: &[Vec<i32>],
    label: i32,
    bbox_x: i32,
    bbox_y: i32,
    bbox_w: i32,
    bbox_h: i32,
    max_vertices: usize,
) -> Vec<(f64, f64)> {
    let h = labeled_mask.len() as i32;
    let w = labeled_mask.first().map(|r| r.len() as i32).unwrap_or(0);
    if w == 0 || h == 0 || bbox_w <= 0 || bbox_h <= 0 {
        return Vec::new();
    }

    let x0 = bbox_x.max(0);
    let y0 = bbox_y.max(0);
    let x1 = (bbox_x + bbox_w).min(w);
    let y1 = (bbox_y + bbox_h).min(h);

    let is_obj = |x: i32, y: i32| -> bool {
        x >= 0
            && y >= 0
            && x < w
            && y < h
            && labeled_mask[y as usize][x as usize] == label
    };

    // Find topmost-leftmost pixel belonging to `label`
    let mut start: Option<(i32, i32)> = None;
    'outer: for y in y0..y1 {
        for x in x0..x1 {
            if is_obj(x, y) {
                start = Some((x, y));
                break 'outer;
            }
        }
    }
    let Some(s) = start else {
        return Vec::new();
    };

    // Clockwise 8-connected Moore offsets starting from West (-1, 0)
    const DIRS: [(i32, i32); 8] = [
        (-1, 0),
        (-1, -1),
        (0, -1),
        (1, -1),
        (1, 0),
        (1, 1),
        (0, 1),
        (-1, 1),
    ];

    let mut raw: Vec<(f64, f64)> = vec![(s.0 as f64 + 0.5, s.1 as f64 + 0.5)];
    let mut curr = s;
    let mut backtrack_dir = 0usize; // entered from West
    let max_steps = ((bbox_w + bbox_h) as usize).saturating_mul(8).max(32);

    for _ in 0..max_steps {
        let mut found_next = None;
        for step in 0..8 {
            let d = (backtrack_dir + step) % 8;
            let nx = curr.0 + DIRS[d].0;
            let ny = curr.1 + DIRS[d].1;
            if is_obj(nx, ny) {
                found_next = Some(((nx, ny), (d + 5) % 8));
                break;
            }
        }
        let Some((next, next_backtrack)) = found_next else {
            break;
        };
        if next == s {
            break;
        }
        raw.push((next.0 as f64 + 0.5, next.1 as f64 + 0.5));
        curr = next;
        backtrack_dir = next_backtrack;
    }

    let cap = max_vertices.max(8);
    if raw.len() <= cap {
        return raw;
    }
    let step = raw.len() as f64 / cap as f64;
    let mut sampled = Vec::with_capacity(cap);
    for i in 0..cap {
        let idx = ((i as f64) * step).floor() as usize;
        if let Some(&pt) = raw.get(idx.min(raw.len() - 1)) {
            sampled.push(pt);
        }
    }
    sampled
}

/// Encode labeled mask overlay directly as a compact PNG data URL for WebView display.
pub fn encode_overlay_png_data_url(
    labeled_mask: &[Vec<i32>],
    width: usize,
    height: usize,
    highlight_label: Option<i32>,
    mode: &str,
) -> Result<String, String> {
    let rgba = build_overlay_rgba(labeled_mask, width, height, highlight_label, mode);
    let mut buf = Vec::new();
    let encoder = image::codecs::png::PngEncoder::new(&mut buf);
    encoder
        .write_image(&rgba, width as u32, height as u32, image::ExtendedColorType::Rgba8)
        .map_err(|e| format!("Failed to encode overlay PNG: {}", e))?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&buf);
    Ok(format!("data:image/png;base64,{}", b64))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_fill_holes_fills_interior() {
        let mask = vec![
            vec![false, false, false, false, false],
            vec![false, true, true, true, false],
            vec![false, true, false, true, false],
            vec![false, true, true, true, false],
            vec![false, false, false, false, false],
        ];
        let filled = fill_holes(&mask, 5, 5);
        assert!(filled[2][2]);
        assert!(!filled[0][0]);
    }

    #[test]
    fn test_clear_border_removes_edge_component() {
        let binary = vec![
            vec![true, true, false, false, false],
            vec![true, false, false, false, false],
            vec![false, false, true, true, false],
            vec![false, false, true, true, false],
            vec![false, false, false, false, false],
        ];
        let (labeled, _, _) = find_connected_components(&binary, 5, 5, 1);
        let cleared = clear_border_objects(&labeled, &binary, 5, 5);
        assert!(!cleared[0][0]);
        assert!(cleared[2][2]);
    }

    #[test]
    fn test_watershed_split_separates_two_touching_disks() {
        let w = 25;
        let h = 15;
        let mut mask = vec![vec![false; w]; h];
        for y in 0..h {
            for x in 0..w {
                let d1 = ((x as f32 - 7.0).powi(2) + (y as f32 - 7.0).powi(2)).sqrt();
                let d2 = ((x as f32 - 16.0).powi(2) + (y as f32 - 7.0).powi(2)).sqrt();
                if d1 <= 5.2 || d2 <= 5.2 {
                    mask[y][x] = true;
                }
            }
        }
        let cal = ScaleCalibrationInfo::default();
        let res = watershed_split_mask(&mask, w, h, 2.0, 5, &cal);
        assert!(res.results.len() >= 2, "Expected >=2 split objects, got {}", res.results.len());
    }

    #[test]
    fn test_extract_object_contour_polygon_square() {
        let mut labeled = vec![vec![0i32; 8]; 8];
        for y in 2..6 {
            for x in 2..6 {
                labeled[y][x] = 1;
            }
        }
        let poly = extract_object_contour_polygon(&labeled, 1, 2, 2, 4, 4, 32);
        assert!(poly.len() >= 8, "Expected perimeter vertices, got {}", poly.len());
        assert!(poly.iter().all(|&(x, y)| x >= 2.0 && x <= 6.0 && y >= 2.0 && y <= 6.0));
    }
}
