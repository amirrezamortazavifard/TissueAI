use std::collections::HashMap;
use std::io::Cursor;
use std::time::Instant;

use base64::Engine;
use image::imageops::FilterType;
use image::{DynamicImage, ImageFormat, Rgba, RgbaImage};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::commands::workflow::WorkflowState;
use crate::image_processing::{DistanceTransform, ThresholdMethod, Thresholding, Watershed};
use crate::skeleton::{PixelType, SkeletonAnalyzer, SkeletonStats, ZhangSuenThinning};

#[derive(Debug, Serialize, Deserialize)]
pub struct ThinningParams {
    pub mask: Vec<bool>,
    pub width: usize,
    pub height: usize,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct SkeletonAnalysisParams {
    pub skeleton: Vec<bool>,
    pub width: usize,
    pub height: usize,
    pub pixel_size_um: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SkeletonFileResponse {
    pub stats: SkeletonStats,
    pub width: usize,
    pub height: usize,
    pub threshold_used: u8,
    pub execution_ms: f64,
    pub overlay_base64: String,
    pub skeleton_only_base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CellMorphometryItem {
    pub cell_id: u32,
    pub area_px: usize,
    pub area_um2: f64,
    pub perimeter_um: f64,
    pub circularity: f64,
    pub equiv_diameter_um: f64,
    pub centroid_x: f64,
    pub centroid_y: f64,
    pub mean_intensity: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MorphometrySummary {
    pub cell_count: usize,
    pub filtered_noise_count: usize,
    pub threshold_used: u8,
    pub width: usize,
    pub height: usize,
    pub mean_area_um2: f64,
    pub std_area_um2: f64,
    pub median_area_um2: f64,
    pub mean_circularity: f64,
    pub mean_intensity: f64,
    pub density_per_mm2: f64,
    pub area_hist_labels: Vec<String>,
    pub area_hist_counts: Vec<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WatershedMorphometryResponse {
    pub summary: MorphometrySummary,
    pub cells: Vec<CellMorphometryItem>,
    pub execution_ms: f64,
    pub labels_overlay_base64: String,
    pub edt_heatmap_base64: String,
}

fn encode_rgba_png(img: RgbaImage, max_preview: u32) -> Result<String, String> {
    let scaled = if img.width() > max_preview || img.height() > max_preview {
        DynamicImage::ImageRgba8(img)
            .resize(max_preview, max_preview, FilterType::Triangle)
            .to_rgba8()
    } else {
        img
    };
    let mut buf = Vec::new();
    DynamicImage::ImageRgba8(scaled)
        .write_to(&mut Cursor::new(&mut buf), ImageFormat::Png)
        .map_err(|e| format!("PNG encode failed: {e}"))?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&buf);
    Ok(format!("data:image/png;base64,{b64}"))
}

fn binarize_image(
    gray: &[u8],
    threshold_mode: &str,
    manual_threshold: Option<u8>,
    invert: bool,
) -> Result<(Vec<bool>, u8), String> {
    let (mut mask, cutoff) = match threshold_mode.to_lowercase().as_str() {
        "otsu" => Thresholding::apply(gray, ThresholdMethod::Otsu),
        "triangle" => Thresholding::apply(gray, ThresholdMethod::Triangle),
        "mean" => Thresholding::apply(gray, ThresholdMethod::Mean),
        "fixed" => Thresholding::apply(gray, ThresholdMethod::Fixed(manual_threshold.unwrap_or(128) as f64)),
        _ => Thresholding::apply(gray, ThresholdMethod::Fixed(128.0)),
    };
    if invert {
        for v in &mut mask {
            *v = !*v;
        }
    }
    Ok((mask, cutoff))
}

fn label_color_hsl(label: u32) -> [u8; 3] {
    let hue = ((label.wrapping_mul(137)) % 360) as f32;
    let s = 0.78f32;
    let v = 0.92f32;
    let c = v * s;
    let x = c * (1.0 - ((hue / 60.0) % 2.0 - 1.0).abs());
    let m = v - c;
    let (r1, g1, b1) = match (hue as i32) / 60 {
        0 => (c, x, 0.0),
        1 => (x, c, 0.0),
        2 => (0.0, c, x),
        3 => (0.0, x, c),
        4 => (x, 0.0, c),
        _ => (c, 0.0, x),
    };
    [
        ((r1 + m) * 255.0).round() as u8,
        ((g1 + m) * 255.0).round() as u8,
        ((b1 + m) * 255.0).round() as u8,
    ]
}

fn stamp_marker(img: &mut RgbaImage, cx: usize, cy: usize, color: Rgba<u8>) {
    let w = img.width() as isize;
    let h = img.height() as isize;
    for dy in -1..=1 {
        for dx in -1..=1 {
            let nx = cx as isize + dx;
            let ny = cy as isize + dy;
            if nx >= 0 && ny >= 0 && nx < w && ny < h {
                img.put_pixel(nx as u32, ny as u32, color);
            }
        }
    }
}

#[tauri::command]
pub fn skel_thin_mask(params: ThinningParams) -> Result<Vec<bool>, String> {
    Ok(ZhangSuenThinning::thin(&params.mask, params.width, params.height))
}

#[tauri::command]
pub fn skel_analyze_graph(params: SkeletonAnalysisParams) -> Result<SkeletonStats, String> {
    Ok(SkeletonAnalyzer::analyze(
        &params.skeleton,
        params.width,
        params.height,
        params.pixel_size_um,
    ))
}

/// Pure file-path implementation usable by both Tauri command and unit tests.
pub fn run_skeleton_file_core(
    path: &str,
    threshold_mode: &str,
    manual_threshold: Option<u8>,
    invert: bool,
    min_branch_px: usize,
    pixel_size_um: f64,
    overlay_alpha: f32,
) -> Result<SkeletonFileResponse, String> {
    let start = Instant::now();
    let rgba = image::open(path)
        .map_err(|e| format!("Failed to open mask/image '{path}': {e}"))?
        .to_rgba8();
    let w = rgba.width() as usize;
    let h = rgba.height() as usize;
    let gray: Vec<u8> = rgba
        .pixels()
        .map(|p| (0.299 * p[0] as f32 + 0.587 * p[1] as f32 + 0.114 * p[2] as f32).round() as u8)
        .collect();

    let (mask, threshold_used) = binarize_image(&gray, threshold_mode, manual_threshold, invert)?;
    let thinned = ZhangSuenThinning::thin(&mask, w, h);
    let cleaned = SkeletonAnalyzer::prune_spurs(&thinned, w, h, min_branch_px);
    let stats = SkeletonAnalyzer::analyze(&cleaned, w, h, pixel_size_um);
    let types = SkeletonAnalyzer::classify_pixels(&cleaned, w, h);

    let alpha = overlay_alpha.clamp(0.0, 1.0);
    let mut overlay_img = rgba.clone();
    let mut skel_only = RgbaImage::from_pixel(w as u32, h as u32, Rgba([8, 13, 24, 255]));

    for y in 0..h {
        for x in 0..w {
            let idx = y * w + x;
            let orig = overlay_img.get_pixel(x as u32, y as u32).0;
            // Subtle dim for contrast when overlay alpha is high
            let dim = 1.0 - alpha * 0.45;
            overlay_img.put_pixel(
                x as u32,
                y as u32,
                Rgba([
                    (orig[0] as f32 * dim).round() as u8,
                    (orig[1] as f32 * dim).round() as u8,
                    (orig[2] as f32 * dim).round() as u8,
                    255,
                ]),
            );
            if cleaned[idx] {
                overlay_img.put_pixel(x as u32, y as u32, Rgba([50, 213, 232, 255]));
                skel_only.put_pixel(x as u32, y as u32, Rgba([50, 213, 232, 255]));
            }
        }
    }

    // Highlight Junctions (Amber) and Endpoints (Rose) cleanly
    for y in 0..h {
        for x in 0..w {
            match types[y * w + x] {
                PixelType::Junction => {
                    stamp_marker(&mut overlay_img, x, y, Rgba([245, 158, 11, 255]));
                    stamp_marker(&mut skel_only, x, y, Rgba([245, 158, 11, 255]));
                }
                PixelType::Endpoint => {
                    stamp_marker(&mut overlay_img, x, y, Rgba([241, 107, 117, 255]));
                    stamp_marker(&mut skel_only, x, y, Rgba([241, 107, 117, 255]));
                }
                _ => {}
            }
        }
    }

    let execution_ms = start.elapsed().as_secs_f64() * 1000.0;
    Ok(SkeletonFileResponse {
        stats,
        width: w,
        height: h,
        threshold_used,
        execution_ms,
        overlay_base64: encode_rgba_png(overlay_img, 1024)?,
        skeleton_only_base64: encode_rgba_png(skel_only, 1024)?,
    })
}

#[tauri::command]
pub async fn skel_analyze_file(
    path: String,
    threshold_mode: String,
    manual_threshold: Option<u8>,
    invert: bool,
    min_branch_px: usize,
    pixel_size_um: f64,
    overlay_alpha: f32,
    workflow: State<'_, WorkflowState>,
) -> Result<SkeletonFileResponse, String> {
    let p_clone = path.clone();
    let mode_clone = threshold_mode.clone();
    let resp = tokio::task::spawn_blocking(move || {
        run_skeleton_file_core(
            &p_clone,
            &mode_clone,
            manual_threshold,
            invert,
            min_branch_px,
            pixel_size_um,
            overlay_alpha,
        )
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))??;

    workflow.manager.record_step(
        "skel_analyze_file".to_string(),
        serde_json::json!({
            "path": path,
            "branches": resp.stats.branch_count,
            "junctions": resp.stats.junction_count,
            "total_length_um": resp.stats.total_length_um,
            "min_branch_px": min_branch_px
        }),
        resp.execution_ms,
        true,
    );

    Ok(resp)
}

/// Core Watershed segmentation + true per-cell Morphometry extraction from image path.
pub fn run_watershed_morphometry_core(
    path: &str,
    threshold_mode: &str,
    manual_threshold: Option<u8>,
    invert: bool,
    min_seed_distance: f32,
    min_area_px: usize,
    pixel_size_um: f64,
) -> Result<WatershedMorphometryResponse, String> {
    let start = Instant::now();
    let rgba = image::open(path)
        .map_err(|e| format!("Failed to open image '{path}': {e}"))?
        .to_rgba8();
    let w = rgba.width() as usize;
    let h = rgba.height() as usize;
    let gray: Vec<u8> = rgba
        .pixels()
        .map(|p| (0.299 * p[0] as f32 + 0.587 * p[1] as f32 + 0.114 * p[2] as f32).round() as u8)
        .collect();

    let (mask, threshold_used) = binarize_image(&gray, threshold_mode, manual_threshold, invert)?;
    let dist = DistanceTransform::compute_edt(&mask, w, h);
    let seed_dist = min_seed_distance.max(1.0);
    let (raw_labels, _) = Watershed::segment(&mask, &dist, w, h, seed_dist);

    #[derive(Default)]
    struct Acc {
        area_px: usize,
        perim_px: usize,
        sum_x: f64,
        sum_y: f64,
        sum_int: f64,
    }

    let mut acc_map: HashMap<u32, Acc> = HashMap::new();
    for y in 0..h {
        for x in 0..w {
            let idx = y * w + x;
            let lbl = raw_labels[idx];
            if lbl == 0 {
                continue;
            }
            let e = acc_map.entry(lbl).or_default();
            e.area_px += 1;
            e.sum_x += x as f64;
            e.sum_y += y as f64;
            e.sum_int += gray[idx] as f64;
            let is_edge = x == 0
                || x + 1 == w
                || y == 0
                || y + 1 == h
                || raw_labels[idx - 1] != lbl
                || raw_labels[idx + 1] != lbl
                || raw_labels[idx - w] != lbl
                || raw_labels[idx + w] != lbl;
            if is_edge {
                e.perim_px += 1;
            }
        }
    }

    // Filter tiny noise debris & renumber kept labels compactly 1..K
    let min_area = min_area_px.max(1);
    let mut kept_old_to_new: HashMap<u32, u32> = HashMap::new();
    let mut filtered_noise_count = 0usize;
    let mut sorted_keys: Vec<u32> = acc_map.keys().copied().collect();
    sorted_keys.sort_unstable();

    let px_um = if pixel_size_um > 0.0 { pixel_size_um } else { 0.25 };
    let px_area_um2 = px_um * px_um;
    let mut cells: Vec<CellMorphometryItem> = Vec::new();

    for old_lbl in sorted_keys {
        let acc = &acc_map[&old_lbl];
        if acc.area_px < min_area {
            filtered_noise_count += 1;
            continue;
        }
        let new_id = (cells.len() + 1) as u32;
        kept_old_to_new.insert(old_lbl, new_id);

        let area_f = acc.area_px as f64;
        let perim_f = acc.perim_px.max(1) as f64;
        let area_um2 = area_f * px_area_um2;
        let perimeter_um = perim_f * px_um;
        let circularity = ((4.0 * std::f64::consts::PI * area_f) / (perim_f * perim_f)).clamp(0.0, 1.0);
        let equiv_diameter_um = 2.0 * (area_um2 / std::f64::consts::PI).sqrt();

        cells.push(CellMorphometryItem {
            cell_id: new_id,
            area_px: acc.area_px,
            area_um2,
            perimeter_um,
            circularity,
            equiv_diameter_um,
            centroid_x: acc.sum_x / area_f,
            centroid_y: acc.sum_y / area_f,
            mean_intensity: acc.sum_int / area_f,
        });
    }

    // Summary statistics
    let n_cells = cells.len();
    let (mean_area_um2, std_area_um2, median_area_um2, mean_circularity, mean_intensity) = if n_cells > 0 {
        let m_area = cells.iter().map(|c| c.area_um2).sum::<f64>() / n_cells as f64;
        let var_area = cells
            .iter()
            .map(|c| (c.area_um2 - m_area).powi(2))
            .sum::<f64>()
            / n_cells as f64;
        let mut areas_sorted: Vec<f64> = cells.iter().map(|c| c.area_um2).collect();
        areas_sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        let med = areas_sorted[n_cells / 2];
        let m_circ = cells.iter().map(|c| c.circularity).sum::<f64>() / n_cells as f64;
        let m_int = cells.iter().map(|c| c.mean_intensity).sum::<f64>() / n_cells as f64;
        (m_area, var_area.sqrt(), med, m_circ, m_int)
    } else {
        (0.0, 0.0, 0.0, 0.0, 0.0)
    };

    let fov_mm2 = ((w as f64 * px_um) * (h as f64 * px_um)) / 1_000_000.0;
    let density_per_mm2 = if fov_mm2 > 1e-12 {
        n_cells as f64 / fov_mm2
    } else {
        0.0
    };

    // 8-bin histogram of cellular area (µm²)
    let n_bins = 8usize;
    let mut area_hist_counts = vec![0usize; n_bins];
    let mut area_hist_labels = Vec::with_capacity(n_bins);
    if n_cells > 0 {
        let min_a = cells.iter().map(|c| c.area_um2).fold(f64::MAX, f64::min);
        let max_a = cells.iter().map(|c| c.area_um2).fold(0.0f64, f64::max).max(min_a + 1.0);
        let span = (max_a - min_a) / n_bins as f64;
        for b in 0..n_bins {
            let lo = min_a + b as f64 * span;
            area_hist_labels.push(format!("{:.0}", lo));
        }
        for c in &cells {
            let bin = (((c.area_um2 - min_a) / span).floor() as usize).min(n_bins - 1);
            area_hist_counts[bin] += 1;
        }
    }

    // Build RGBA Labels Overlay + EDT Heatmap
    let max_dist = dist.iter().copied().fold(1.0f32, f32::max);
    let mut label_img = rgba.clone();
    let mut edt_img = RgbaImage::new(w as u32, h as u32);

    for y in 0..h {
        for x in 0..w {
            let idx = y * w + x;
            // EDT Heatmap
            let dn = (dist[idx] / max_dist).clamp(0.0, 1.0);
            let edt_px = if dn <= 0.001 {
                Rgba([8, 13, 24, 255])
            } else if dn < 0.5 {
                let t = dn * 2.0;
                Rgba([
                    (20.0 * t) as u8,
                    (120.0 + 110.0 * t) as u8,
                    (180.0 + 60.0 * t) as u8,
                    255,
                ])
            } else {
                let t = (dn - 0.5) * 2.0;
                Rgba([
                    (40.0 + 215.0 * t) as u8,
                    (230.0 - 70.0 * t) as u8,
                    (240.0 - 200.0 * t) as u8,
                    255,
                ])
            };
            edt_img.put_pixel(x as u32, y as u32, edt_px);

            let old_lbl = raw_labels[idx];
            if let Some(&new_id) = kept_old_to_new.get(&old_lbl) {
                let orig = label_img.get_pixel(x as u32, y as u32).0;
                let [cr, cg, cb] = label_color_hsl(new_id);
                // Check watershed split boundary vs neighbor cell
                let is_split_edge = (x > 0 && raw_labels[idx - 1] != old_lbl)
                    || (x + 1 < w && raw_labels[idx + 1] != old_lbl)
                    || (y > 0 && raw_labels[idx - w] != old_lbl)
                    || (y + 1 < h && raw_labels[idx + w] != old_lbl);
                if is_split_edge {
                    label_img.put_pixel(x as u32, y as u32, Rgba([245, 250, 255, 255]));
                } else {
                    label_img.put_pixel(
                        x as u32,
                        y as u32,
                        Rgba([
                            ((orig[0] as f32 * 0.45) + (cr as f32 * 0.55)).round() as u8,
                            ((orig[1] as f32 * 0.45) + (cg as f32 * 0.55)).round() as u8,
                            ((orig[2] as f32 * 0.45) + (cb as f32 * 0.55)).round() as u8,
                            255,
                        ]),
                    );
                }
            }
        }
    }

    let execution_ms = start.elapsed().as_secs_f64() * 1000.0;
    Ok(WatershedMorphometryResponse {
        summary: MorphometrySummary {
            cell_count: n_cells,
            filtered_noise_count,
            threshold_used,
            width: w,
            height: h,
            mean_area_um2,
            std_area_um2,
            median_area_um2,
            mean_circularity,
            mean_intensity,
            density_per_mm2,
            area_hist_labels,
            area_hist_counts,
        },
        cells,
        execution_ms,
        labels_overlay_base64: encode_rgba_png(label_img, 1024)?,
        edt_heatmap_base64: encode_rgba_png(edt_img, 1024)?,
    })
}

#[tauri::command]
pub async fn morph_watershed_analyze_file(
    path: String,
    threshold_mode: String,
    manual_threshold: Option<u8>,
    invert: bool,
    min_seed_distance: f32,
    min_area_px: usize,
    pixel_size_um: f64,
    workflow: State<'_, WorkflowState>,
) -> Result<WatershedMorphometryResponse, String> {
    let p_clone = path.clone();
    let mode_clone = threshold_mode.clone();
    let resp = tokio::task::spawn_blocking(move || {
        run_watershed_morphometry_core(
            &p_clone,
            &mode_clone,
            manual_threshold,
            invert,
            min_seed_distance,
            min_area_px,
            pixel_size_um,
        )
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))??;

    workflow.manager.record_step(
        "morph_watershed_analyze_file".to_string(),
        serde_json::json!({
            "path": path,
            "cell_count": resp.summary.cell_count,
            "mean_area_um2": resp.summary.mean_area_um2,
            "min_seed_distance": min_seed_distance,
            "min_area_px": min_area_px
        }),
        resp.execution_ms,
        true,
    );

    Ok(resp)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_skeleton_and_watershed_file_engines() {
        let dir = std::env::temp_dir();
        let ws_path = dir.join("tissueai_test_watershed_disks.png");
        let sk_path = dir.join("tissueai_test_skel_cross.png");

        // Create two overlapping bright circular disks on dark background
        let mut img = RgbaImage::from_pixel(64, 48, Rgba([0, 0, 0, 255]));
        for y in 0..48i32 {
            for x in 0..64i32 {
                let d1 = (x - 22).pow(2) + (y - 24).pow(2);
                let d2 = (x - 36).pow(2) + (y - 24).pow(2);
                if d1 <= 10 * 10 || d2 <= 10 * 10 {
                    img.put_pixel(x as u32, y as u32, Rgba([240, 240, 240, 255]));
                }
            }
        }
        img.save(&ws_path).unwrap();

        let ws_res = run_watershed_morphometry_core(
            &ws_path.to_string_lossy(),
            "otsu",
            None,
            false,
            3.0,
            15,
            0.25,
        )
        .unwrap();
        assert!(ws_res.summary.cell_count >= 2, "got {} cells", ws_res.summary.cell_count);
        assert!(ws_res.summary.mean_area_um2 > 5.0);
        assert!(ws_res.labels_overlay_base64.starts_with("data:image/png;base64,"));
        assert!(ws_res.edt_heatmap_base64.starts_with("data:image/png;base64,"));

        // Create a thick T-shaped cross mask for skeletonization
        let mut sk = RgbaImage::from_pixel(40, 40, Rgba([0, 0, 0, 255]));
        for y in 16..=20 {
            for x in 5..=35 {
                sk.put_pixel(x, y, Rgba([255, 255, 255, 255]));
            }
        }
        for y in 20..=35 {
            for x in 18..=22 {
                sk.put_pixel(x, y, Rgba([255, 255, 255, 255]));
            }
        }
        sk.save(&sk_path).unwrap();

        let sk_res = run_skeleton_file_core(
            &sk_path.to_string_lossy(),
            "fixed",
            Some(128),
            false,
            3,
            0.5,
            0.7,
        )
        .unwrap();
        assert!(sk_res.stats.branch_count >= 3);
        assert!(sk_res.stats.junction_count >= 1);
        assert!(sk_res.overlay_base64.starts_with("data:image/png;base64,"));

        let _ = std::fs::remove_file(ws_path);
        let _ = std::fs::remove_file(sk_path);
    }
}
