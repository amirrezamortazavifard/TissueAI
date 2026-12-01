use std::collections::VecDeque;
use std::io::Cursor;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Instant;

use base64::Engine;
use image::imageops::FilterType;
use image::{DynamicImage, ImageEncoder, ImageFormat, Rgb, RgbImage};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::commands::roi::RoiState;
use crate::histology::{HistologyAnalysis, StainVector};
use crate::roi::geometry::RoiShape;
use crate::roi::manager::RoiItem;
use crate::scientific_models::scientific_image::{CalibrationSource, SpatialCalibration};

const MAX_COLOR_HISTORY: usize = 25;
const MAX_COLOR_DIM: u32 = 1600;

#[derive(Clone)]
pub struct ColorHistoryItem {
    pub description: String,
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<u8>,
    pub assignments: Option<Vec<i32>>,
    pub centroids: Option<Vec<Rgb<u8>>>,
}

#[derive(Default)]
pub struct ColorAnalysisState {
    pub current_image: Arc<Mutex<Option<RgbImage>>>,
    pub original_image: Arc<Mutex<Option<RgbImage>>>,
    pub source_path: Arc<Mutex<Option<String>>>,
    pub original_dims: Arc<Mutex<(u32, u32)>>,
    pub pixel_cluster_assignments: Arc<Mutex<Option<Vec<i32>>>>,
    pub centroids: Arc<Mutex<Option<Vec<Rgb<u8>>>>>,
    pub history: Arc<Mutex<Vec<ColorHistoryItem>>>,
    pub redo_history: Arc<Mutex<Vec<ColorHistoryItem>>>,
    pub last_objects: Arc<Mutex<Vec<ColorObjectSummary>>>,
    pub last_object_labels: Arc<Mutex<Option<Vec<i32>>>>,
    pub mpp_x: Arc<Mutex<f64>>,
    pub mpp_y: Arc<Mutex<f64>>,
    pub is_calibrated: Arc<Mutex<bool>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DominantColorResult {
    pub r: u8,
    pub g: u8,
    pub b: u8,
    pub hex: String,
    pub percentage: f64,
    pub cluster_index: usize,
    #[serde(default)]
    pub pixel_count: u64,
    #[serde(default)]
    pub total_image_pct: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeconvolutionResult {
    pub channel_name: String,
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContourResult {
    pub points: Vec<(i32, i32)>,
    pub area: f64,
    pub centroid_x: f64,
    pub centroid_y: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QuantitativeResult {
    pub pixel_count: u64,
    pub percentage: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ColorImageInfo {
    pub file_path: String,
    pub width: u32,
    pub height: u32,
    pub original_width: u32,
    pub original_height: u32,
    pub preview_data_url: String,
    pub format: String,
    pub mpp_x: f64,
    pub mpp_y: f64,
    pub is_calibrated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ColorRoiEllipse {
    pub center_x: f64,
    pub center_y: f64,
    pub radius_x: f64,
    pub radius_y: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ColorRoiRegion {
    pub kind: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub center_x: Option<f64>,
    #[serde(default)]
    pub center_y: Option<f64>,
    #[serde(default)]
    pub radius_x: Option<f64>,
    #[serde(default)]
    pub radius_y: Option<f64>,
    #[serde(default)]
    pub points: Option<Vec<[f64; 2]>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CustomStainVectors {
    pub stain1_name: String,
    pub stain1_rgb: [u8; 3],
    pub stain2_name: String,
    pub stain2_rgb: [u8; 3],
    pub bg_rgb: [u8; 3],
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ColorHistogramData {
    pub r: Vec<u32>,
    pub g: Vec<u32>,
    pub b: Vec<u32>,
    pub od: Vec<u32>,
    pub bins: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ColorRoiComparisonItem {
    pub name: String,
    pub area_px: u64,
    pub area_um2: Option<f64>,
    pub tissue_coverage_pct: f64,
    pub dominant_hex: String,
    pub dominant_pct: f64,
    pub positive_area_pct: Option<f64>,
    pub h_score: Option<f64>,
    pub allred_total: Option<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ColorClusterAnalysisResult {
    pub colors: Vec<DominantColorResult>,
    pub active_pixel_count: u64,
    pub total_pixel_count: u64,
    pub tissue_coverage_pct: f64,
    pub roi_applied: bool,
    pub processing_time_ms: f64,
    pub can_undo: bool,
    pub can_redo: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ColorDeconvChannelSummary {
    pub channel_name: String,
    pub width: u32,
    pub height: u32,
    pub image_data_url: String,
    pub mean_od: f64,
    pub max_od: f64,
    pub positive_area_pct: f64,
    pub weak_pct: f64,
    pub moderate_pct: f64,
    pub strong_pct: f64,
    pub h_score: f64,
    #[serde(default)]
    pub allred_proportion: u8,
    #[serde(default)]
    pub allred_intensity: u8,
    #[serde(default)]
    pub allred_total: u8,
    #[serde(default)]
    pub ihc_overlay_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ColorObjectSummary {
    pub id: usize,
    pub cluster_index: i32,
    pub area_px: f64,
    pub area_um2: Option<f64>,
    pub perimeter_px: f64,
    pub circularity: f64,
    pub centroid_x: f64,
    pub centroid_y: f64,
    pub bbox_x: i32,
    pub bbox_y: i32,
    pub bbox_w: i32,
    pub bbox_h: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ColorObjectCountResponse {
    pub objects: Vec<ColorObjectSummary>,
    pub contours_overlay_url: String,
    pub total_area_px: f64,
    pub mean_area_px: f64,
    pub mean_circularity: f64,
    pub processing_time_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ColorMutationResponse {
    pub preview_data_url: String,
    pub can_undo: bool,
    pub can_redo: bool,
    pub quantitative: Option<QuantitativeResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ColorPixelInspection {
    pub x: u32,
    pub y: u32,
    pub r: u8,
    pub g: u8,
    pub b: u8,
    pub hex: String,
    pub cluster_index: i32,
}

#[inline]
fn color_distance(c1: Rgb<u8>, c2: Rgb<u8>) -> f64 {
    let dr = c1[0] as f64 - c2[0] as f64;
    let dg = c1[1] as f64 - c2[1] as f64;
    let db = c1[2] as f64 - c2[2] as f64;
    (dr * dr + dg * dg + db * db).sqrt()
}

#[inline]
fn color_distance_sq(c1: Rgb<u8>, c2: Rgb<u8>) -> f64 {
    let dr = c1[0] as f64 - c2[0] as f64;
    let dg = c1[1] as f64 - c2[1] as f64;
    let db = c1[2] as f64 - c2[2] as f64;
    dr * dr + dg * dg + db * db
}

fn rgb_to_hex(r: u8, g: u8, b: u8) -> String {
    format!("#{:02X}{:02X}{:02X}", r, g, b)
}

fn average_color(pixels: &[Rgb<u8>]) -> Rgb<u8> {
    if pixels.is_empty() {
        return Rgb([0, 0, 0]);
    }
    let mut total_r: u64 = 0;
    let mut total_g: u64 = 0;
    let mut total_b: u64 = 0;
    for p in pixels {
        total_r += p[0] as u64;
        total_g += p[1] as u64;
        total_b += p[2] as u64;
    }
    let n = pixels.len() as u64;
    Rgb([
        (total_r / n) as u8,
        (total_g / n) as u8,
        (total_b / n) as u8,
    ])
}

fn blend(c1: Rgb<u8>, c2: Rgb<u8>, amount: f64) -> Rgb<u8> {
    let a = amount.clamp(0.0, 1.0);
    Rgb([
        ((c1[0] as f64 * (1.0 - a)) + c2[0] as f64 * a).round() as u8,
        ((c1[1] as f64 * (1.0 - a)) + c2[1] as f64 * a).round() as u8,
        ((c1[2] as f64 * (1.0 - a)) + c2[2] as f64 * a).round() as u8,
    ])
}

fn encode_rgb_png_data_url(img: &RgbImage) -> Result<String, String> {
    let mut buf = Vec::new();
    let encoder = image::codecs::png::PngEncoder::new(&mut buf);
    encoder
        .write_image(
            img.as_raw(),
            img.width(),
            img.height(),
            image::ExtendedColorType::Rgb8,
        )
        .map_err(|e| format!("Failed to encode PNG: {}", e))?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&buf);
    Ok(format!("data:image/png;base64,{}", b64))
}

fn encode_rgba_png_data_url(rgba: &[u8], width: u32, height: u32) -> Result<String, String> {
    let mut buf = Vec::new();
    let encoder = image::codecs::png::PngEncoder::new(&mut buf);
    encoder
        .write_image(rgba, width, height, image::ExtendedColorType::Rgba8)
        .map_err(|e| format!("Failed to encode RGBA PNG: {}", e))?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&buf);
    Ok(format!("data:image/png;base64,{}", b64))
}

fn push_history_snapshot(
    img: &RgbImage,
    description: &str,
    assignments: Option<Vec<i32>>,
    centroids: Option<Vec<Rgb<u8>>>,
    history_arc: &Mutex<Vec<ColorHistoryItem>>,
    redo_arc: &Mutex<Vec<ColorHistoryItem>>,
) {
    let item = ColorHistoryItem {
        description: description.to_string(),
        width: img.width(),
        height: img.height(),
        pixels: img.as_raw().clone(),
        assignments,
        centroids,
    };
    if let Ok(mut h) = history_arc.lock() {
        h.push(item);
        if h.len() > MAX_COLOR_HISTORY {
            h.remove(0);
        }
    }
    if let Ok(mut r) = redo_arc.lock() {
        r.clear();
    }
}

fn save_state(state: &ColorAnalysisState, description: &str) {
    if let Some(img) = state.current_image.lock().unwrap().as_ref() {
        let assignments = state
            .pixel_cluster_assignments
            .lock()
            .ok()
            .and_then(|g| g.clone());
        let centroids = state.centroids.lock().ok().and_then(|g| g.clone());
        push_history_snapshot(
            img,
            description,
            assignments,
            centroids,
            &state.history,
            &state.redo_history,
        );
    }
}

fn srgb_to_linear(c: u8) -> f64 {
    let v = c as f64 / 255.0;
    if v <= 0.04045 {
        v / 12.92
    } else {
        ((v + 0.055) / 1.055).powf(2.4)
    }
}

fn lab_f(t: f64) -> f64 {
    if t > 0.008856 {
        t.cbrt()
    } else {
        7.787 * t + 16.0 / 116.0
    }
}

fn rgb_to_lab(px: Rgb<u8>) -> [f64; 3] {
    let r = srgb_to_linear(px[0]);
    let g = srgb_to_linear(px[1]);
    let b = srgb_to_linear(px[2]);

    let x = (r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047;
    let y = r * 0.2126729 + g * 0.7151522 + b * 0.0721750;
    let z = (r * 0.0193339 + g * 0.1191920 + b * 0.9503041) / 1.08883;

    let fx = lab_f(x);
    let fy = lab_f(y);
    let fz = lab_f(z);

    [116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz)]
}

fn rgb_to_hsv_vec(px: Rgb<u8>) -> [f64; 3] {
    let r = px[0] as f64 / 255.0;
    let g = px[1] as f64 / 255.0;
    let b = px[2] as f64 / 255.0;
    let max = r.max(g).max(b);
    let min = r.min(g).min(b);
    let delta = max - min;

    let h_deg = if delta < 1e-6 {
        0.0
    } else if (max - r).abs() < 1e-6 {
        60.0 * (((g - b) / delta) % 6.0)
    } else if (max - g).abs() < 1e-6 {
        60.0 * (((b - r) / delta) + 2.0)
    } else {
        60.0 * (((r - g) / delta) + 4.0)
    };
    let h_rad = h_deg.to_radians();
    let s = if max < 1e-6 { 0.0 } else { delta / max } * 100.0;
    let v = max * 100.0;
    [s * h_rad.cos(), s * h_rad.sin(), v]
}

#[inline]
fn pixel_feature_vec(px: Rgb<u8>, space: &str) -> [f64; 3] {
    match space {
        "lab" => rgb_to_lab(px),
        "hsv" => rgb_to_hsv_vec(px),
        _ => [px[0] as f64, px[1] as f64, px[2] as f64],
    }
}

#[inline]
fn vec_dist_sq(a: &[f64; 3], b: &[f64; 3]) -> f64 {
    let d0 = a[0] - b[0];
    let d1 = a[1] - b[1];
    let d2 = a[2] - b[2];
    d0 * d0 + d1 * d1 + d2 * d2
}

fn point_in_polygon(x: f64, y: f64, pts: &[[f64; 2]]) -> bool {
    if pts.len() < 3 {
        return false;
    }
    let mut inside = false;
    let mut j = pts.len() - 1;
    for i in 0..pts.len() {
        let xi = pts[i][0];
        let yi = pts[i][1];
        let xj = pts[j][0];
        let yj = pts[j][1];
        let intersect = ((yi > y) != (yj > y))
            && (x < (xj - xi) * (y - yi) / ((yj - yi) + 1e-12) + xi);
        if intersect {
            inside = !inside;
        }
        j = i;
    }
    inside
}

fn point_in_roi_region(x: f64, y: f64, r: &ColorRoiRegion) -> bool {
    if r.kind == "polygon" {
        if let Some(pts) = &r.points {
            return point_in_polygon(x, y, pts);
        }
        return false;
    }
    let rx = r.radius_x.unwrap_or(0.0);
    let ry = r.radius_y.unwrap_or(0.0);
    if rx <= 1.0 || ry <= 1.0 {
        return false;
    }
    let dx = (x - r.center_x.unwrap_or(0.0)) / rx;
    let dy = (y - r.center_y.unwrap_or(0.0)) / ry;
    dx * dx + dy * dy <= 1.0
}

fn point_in_any_roi(x: f64, y: f64, rois: &[ColorRoiRegion]) -> bool {
    rois.iter().any(|r| point_in_roi_region(x, y, r))
}

/// Deterministic K-Means++ clustering over a subset of active pixel indices in RGB, LAB, or HSV space.
pub fn run_kmeans_plusplus(
    raw: &[u8],
    active_indices: &[usize],
    k: usize,
) -> (Vec<Rgb<u8>>, Vec<i32>, usize) {
    run_kmeans_plusplus_space(raw, active_indices, k, "rgb")
}

pub fn run_kmeans_plusplus_space(
    raw: &[u8],
    active_indices: &[usize],
    k: usize,
    color_space: &str,
) -> (Vec<Rgb<u8>>, Vec<i32>, usize) {
    let total_pixels = raw.len() / 3;
    let mut assignments = vec![-1i32; total_pixels];
    if active_indices.is_empty() || k == 0 {
        return (Vec::new(), assignments, 0);
    }

    let eff_k = k.clamp(1, active_indices.len().min(12));
    let space = color_space.to_lowercase();

    let stride = (active_indices.len() / 60_000).max(1);
    let sampled_rgb: Vec<Rgb<u8>> = active_indices
        .iter()
        .step_by(stride)
        .map(|&idx| {
            let p = idx * 3;
            Rgb([raw[p], raw[p + 1], raw[p + 2]])
        })
        .collect();
    let sampled_feat: Vec<[f64; 3]> = sampled_rgb
        .iter()
        .map(|&px| pixel_feature_vec(px, &space))
        .collect();

    let mut cent_feat: Vec<[f64; 3]> = Vec::with_capacity(eff_k);
    cent_feat.push(sampled_feat[sampled_feat.len() / 2]);

    let mut min_dists_sq = vec![f64::MAX; sampled_feat.len()];
    while cent_feat.len() < eff_k {
        let last_c = *cent_feat.last().unwrap();
        let mut best_idx = 0usize;
        let mut best_dist = -1.0_f64;

        for (i, feat) in sampled_feat.iter().enumerate() {
            let d = vec_dist_sq(feat, &last_c);
            if d < min_dists_sq[i] {
                min_dists_sq[i] = d;
            }
            if min_dists_sq[i] > best_dist {
                best_dist = min_dists_sq[i];
                best_idx = i;
            }
        }
        cent_feat.push(sampled_feat[best_idx]);
    }

    for _ in 0..16 {
        let mut feat_sums = vec![[0.0f64; 3]; eff_k];
        let mut counts = vec![0u64; eff_k];

        for feat in &sampled_feat {
            let mut best_c = 0;
            let mut best_d = f64::MAX;
            for (c_idx, cf) in cent_feat.iter().enumerate() {
                let d = vec_dist_sq(feat, cf);
                if d < best_d {
                    best_d = d;
                    best_c = c_idx;
                }
            }
            feat_sums[best_c][0] += feat[0];
            feat_sums[best_c][1] += feat[1];
            feat_sums[best_c][2] += feat[2];
            counts[best_c] += 1;
        }

        let mut changed = false;
        for c_idx in 0..eff_k {
            if counts[c_idx] > 0 {
                let n = counts[c_idx] as f64;
                let next = [
                    feat_sums[c_idx][0] / n,
                    feat_sums[c_idx][1] / n,
                    feat_sums[c_idx][2] / n,
                ];
                if vec_dist_sq(&next, &cent_feat[c_idx]) > 1e-4 {
                    cent_feat[c_idx] = next;
                    changed = true;
                }
            }
        }
        if !changed {
            break;
        }
    }

    // Final exact assignment & compute true mean RGB per cluster
    let mut rgb_sums = vec![[0u64; 3]; eff_k];
    let mut rgb_counts = vec![0u64; eff_k];
    for &idx in active_indices {
        let p = idx * 3;
        let px = Rgb([raw[p], raw[p + 1], raw[p + 2]]);
        let feat = pixel_feature_vec(px, &space);
        let mut best_c = 0;
        let mut best_d = f64::MAX;
        for (c_idx, cf) in cent_feat.iter().enumerate() {
            let d = vec_dist_sq(&feat, cf);
            if d < best_d {
                best_d = d;
                best_c = c_idx;
            }
        }
        assignments[idx] = best_c as i32;
        rgb_sums[best_c][0] += px[0] as u64;
        rgb_sums[best_c][1] += px[1] as u64;
        rgb_sums[best_c][2] += px[2] as u64;
        rgb_counts[best_c] += 1;
    }

    let centroids: Vec<Rgb<u8>> = (0..eff_k)
        .map(|c| {
            let cnt = rgb_counts[c];
            if cnt == 0 {
                Rgb([0, 0, 0])
            } else {
                Rgb([
                    (rgb_sums[c][0] / cnt) as u8,
                    (rgb_sums[c][1] / cnt) as u8,
                    (rgb_sums[c][2] / cnt) as u8,
                ])
            }
        })
        .collect();

    (centroids, assignments, active_indices.len())
}

fn stain_vectors_for_type(stain_type: &str) -> Result<Vec<StainVector>, String> {
    let vecs = match stain_type {
        "H&E" => vec![
            StainVector {
                name: "Hematoxylin".into(),
                r: 0.650,
                g: 0.704,
                b: 0.286,
            },
            StainVector {
                name: "Eosin".into(),
                r: 0.072,
                g: 0.990,
                b: 0.105,
            },
        ],
        "H-DAB" => vec![
            StainVector {
                name: "Hematoxylin".into(),
                r: 0.650,
                g: 0.704,
                b: 0.286,
            },
            StainVector {
                name: "DAB".into(),
                r: 0.268,
                g: 0.570,
                b: 0.776,
            },
        ],
        "Masson's Trichrome" => vec![
            StainVector {
                name: "Hematoxylin".into(),
                r: 0.799,
                g: 0.591,
                b: 0.105,
            },
            StainVector {
                name: "Fuchsin".into(),
                r: 0.092,
                g: 0.851,
                b: 0.499,
            },
            StainVector {
                name: "Aniline Blue".into(),
                r: 0.435,
                g: 0.198,
                b: 0.882,
            },
        ],
        "PAS" => vec![
            StainVector {
                name: "Hematoxylin".into(),
                r: 0.650,
                g: 0.704,
                b: 0.286,
            },
            StainVector {
                name: "PAS".into(),
                r: 0.800,
                g: 0.160,
                b: 0.590,
            },
        ],
        "Giemsa" => vec![
            StainVector {
                name: "Methylene Blue".into(),
                r: 0.650,
                g: 0.704,
                b: 0.286,
            },
            StainVector {
                name: "Eosin".into(),
                r: 0.072,
                g: 0.990,
                b: 0.105,
            },
        ],
        "Alcian Blue" => vec![
            StainVector {
                name: "Nuclear Fast Red".into(),
                r: 0.880,
                g: 0.450,
                b: 0.150,
            },
            StainVector {
                name: "Alcian Blue".into(),
                r: 0.100,
                g: 0.770,
                b: 0.630,
            },
        ],
        "Feulgen-Light Green" => vec![
            StainVector {
                name: "Feulgen".into(),
                r: 0.990,
                g: 0.120,
                b: 0.060,
            },
            StainVector {
                name: "Light Green".into(),
                r: 0.100,
                g: 0.990,
                b: 0.030,
            },
        ],
        "Methyl Green-DAB" => vec![
            StainVector {
                name: "Methyl Green".into(),
                r: 0.980,
                g: 0.150,
                b: 0.120,
            },
            StainVector {
                name: "DAB".into(),
                r: 0.268,
                g: 0.570,
                b: 0.776,
            },
        ],
        _ => return Err(format!("Unsupported stain type: {}", stain_type)),
    };
    Ok(vecs)
}

fn reconstruct_channel_rgb(
    optical_density: &[f32],
    stain: &StainVector,
    width: usize,
    height: usize,
) -> Vec<u8> {
    let norm = stain.normalized();
    let num_pixels = width * height;
    let mut rgb = vec![0u8; num_pixels * 3];
    for i in 0..num_pixels {
        let od = optical_density[i].max(0.0) as f64;
        let r = (255.0 * 10f64.powf(-od * norm.r)).clamp(0.0, 255.0) as u8;
        let g = (255.0 * 10f64.powf(-od * norm.g)).clamp(0.0, 255.0) as u8;
        let b = (255.0 * 10f64.powf(-od * norm.b)).clamp(0.0, 255.0) as u8;
        rgb[i * 3] = r;
        rgb[i * 3 + 1] = g;
        rgb[i * 3 + 2] = b;
    }
    rgb
}

fn stain_vectors_from_custom(custom: &CustomStainVectors) -> Result<Vec<StainVector>, String> {
    let make_vec = |name: &str, rgb: [u8; 3], bg: [u8; 3]| -> StainVector {
        let r_od = -(rgb[0].max(1) as f64 / bg[0].max(1) as f64).log10().min(0.0);
        let g_od = -(rgb[1].max(1) as f64 / bg[1].max(1) as f64).log10().min(0.0);
        let b_od = -(rgb[2].max(1) as f64 / bg[2].max(1) as f64).log10().min(0.0);
        let norm = (r_od * r_od + g_od * g_od + b_od * b_od).sqrt().max(1e-6);
        StainVector {
            name: name.to_string(),
            r: (r_od / norm).max(0.01),
            g: (g_od / norm).max(0.01),
            b: (b_od / norm).max(0.01),
        }
    };
    Ok(vec![
        make_vec(&custom.stain1_name, custom.stain1_rgb, custom.bg_rgb),
        make_vec(&custom.stain2_name, custom.stain2_rgb, custom.bg_rgb),
    ])
}

fn allred_proportion_score(pos_pct: f64) -> u8 {
    if pos_pct <= 0.0 {
        0
    } else if pos_pct < 1.0 {
        1
    } else if pos_pct <= 10.0 {
        2
    } else if pos_pct <= 33.3 {
        3
    } else if pos_pct <= 66.6 {
        4
    } else {
        5
    }
}

fn compute_channel_quantification_with_thresholds(
    optical_density: &[f32],
    tissue_mask: &[bool],
    weak_th: f64,
    mod_th: f64,
    strong_th: f64,
) -> (f64, f64, f64, f64, f64, f64, f64, u8, u8, u8) {
    let mut tissue_cnt = 0usize;
    let mut sum_od = 0.0f64;
    let mut max_od = 0.0f64;
    let mut weak = 0usize;
    let mut moderate = 0usize;
    let mut strong = 0usize;
    let mut pos_sum_od = 0.0f64;
    let mut pos_cnt = 0usize;

    for (i, &od_f32) in optical_density.iter().enumerate() {
        if !tissue_mask.get(i).copied().unwrap_or(true) {
            continue;
        }
        tissue_cnt += 1;
        let od = od_f32 as f64;
        sum_od += od;
        if od > max_od {
            max_od = od;
        }
        if od >= strong_th {
            strong += 1;
            pos_sum_od += od;
            pos_cnt += 1;
        } else if od >= mod_th {
            moderate += 1;
            pos_sum_od += od;
            pos_cnt += 1;
        } else if od >= weak_th {
            weak += 1;
            pos_sum_od += od;
            pos_cnt += 1;
        }
    }

    if tissue_cnt == 0 {
        return (0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0, 0, 0);
    }

    let denom = tissue_cnt as f64;
    let weak_pct = weak as f64 * 100.0 / denom;
    let mod_pct = moderate as f64 * 100.0 / denom;
    let strong_pct = strong as f64 * 100.0 / denom;
    let pos_pct = weak_pct + mod_pct + strong_pct;
    let h_score = (1.0 * weak_pct + 2.0 * mod_pct + 3.0 * strong_pct).clamp(0.0, 300.0);
    let mean_od = sum_od / denom;

    let allred_p = allred_proportion_score(pos_pct);
    let allred_i = if pos_cnt == 0 {
        0
    } else {
        let mean_pos_od = pos_sum_od / pos_cnt as f64;
        if mean_pos_od >= strong_th {
            3
        } else if mean_pos_od >= mod_th {
            2
        } else {
            1
        }
    };
    let allred_total = allred_p + allred_i;

    (
        mean_od,
        max_od,
        pos_pct,
        weak_pct,
        mod_pct,
        strong_pct,
        h_score,
        allred_p,
        allred_i,
        allred_total,
    )
}

fn build_ihc_overlay_rgba(
    optical_density: &[f32],
    tissue_mask: &[bool],
    weak_th: f64,
    mod_th: f64,
    strong_th: f64,
) -> Vec<u8> {
    let mut rgba = vec![0u8; optical_density.len() * 4];
    for (i, &od_f32) in optical_density.iter().enumerate() {
        if !tissue_mask.get(i).copied().unwrap_or(true) {
            continue;
        }
        let od = od_f32 as f64;
        let p = i * 4;
        if od >= strong_th {
            // +3 Strong: Red
            rgba[p] = 239;
            rgba[p + 1] = 68;
            rgba[p + 2] = 68;
            rgba[p + 3] = 175;
        } else if od >= mod_th {
            // +2 Moderate: Orange
            rgba[p] = 249;
            rgba[p + 1] = 115;
            rgba[p + 2] = 22;
            rgba[p + 3] = 155;
        } else if od >= weak_th {
            // +1 Weak: Yellow
            rgba[p] = 250;
            rgba[p + 1] = 204;
            rgba[p + 2] = 21;
            rgba[p + 3] = 135;
        }
    }
    rgba
}

// ===================== UPGRADED ASYNC COMMANDS =====================

#[tauri::command]
pub async fn color_load_image(
    path: String,
    state: State<'_, ColorAnalysisState>,
) -> Result<ColorImageInfo, String> {
    let cur_arc = Arc::clone(&state.current_image);
    let orig_arc = Arc::clone(&state.original_image);
    let src_arc = Arc::clone(&state.source_path);
    let orig_dims_arc = Arc::clone(&state.original_dims);
    let assign_arc = Arc::clone(&state.pixel_cluster_assignments);
    let cent_arc = Arc::clone(&state.centroids);
    let hist_arc = Arc::clone(&state.history);
    let redo_arc = Arc::clone(&state.redo_history);
    let obj_arc = Arc::clone(&state.last_objects);
    let lbl_arc = Arc::clone(&state.last_object_labels);
    let mpp_x_arc = Arc::clone(&state.mpp_x);
    let mpp_y_arc = Arc::clone(&state.mpp_y);
    let cal_arc = Arc::clone(&state.is_calibrated);

    tokio::task::spawn_blocking(move || {
        let p = Path::new(&path);
        if !p.exists() {
            return Err(format!("Image not found: {}", path));
        }
        let ext = p
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();

        let (dyn_img, mpp_x, mpp_y, is_calibrated, format_label) = match image::ImageReader::open(p)
            .and_then(|r| r.with_guessed_format())
        {
            Ok(reader) => {
                let fmt = reader
                    .format()
                    .map(|f| format!("{:?}", f))
                    .unwrap_or_else(|| ext.to_uppercase());
                match reader.decode() {
                    Ok(img) => (img, 0.0, 0.0, false, fmt),
                    Err(dec_err) => {
                        let wsi = crate::wsi::open_slide_auto(&path, 256).map_err(|wsi_err| {
                            format!("Failed to decode image ({}) / WSI ({})", dec_err, wsi_err)
                        })?;
                        let meta = wsi.metadata().clone();
                        let thumb_bytes = wsi.get_thumbnail(MAX_COLOR_DIM)?;
                        let img = image::load_from_memory(&thumb_bytes)
                            .map_err(|e| format!("Failed to decode slide thumbnail: {}", e))?;
                        (
                            img,
                            meta.mpp_x,
                            meta.mpp_y,
                            meta.is_calibrated,
                            meta.vendor_format,
                        )
                    }
                }
            }
            Err(e) => return Err(format!("Failed to open image '{}': {}", path, e)),
        };

        let orig_w = dyn_img.width();
        let orig_h = dyn_img.height();

        // Preserve aspect ratio while capping working resolution for interactive clustering/KDE
        let resized = if orig_w > MAX_COLOR_DIM || orig_h > MAX_COLOR_DIM {
            dyn_img.resize(MAX_COLOR_DIM, MAX_COLOR_DIM, FilterType::Triangle)
        } else {
            dyn_img
        };

        let rgb = resized.to_rgb8();
        let w = rgb.width();
        let h = rgb.height();
        let preview_data_url = encode_rgb_png_data_url(&rgb)?;

        *orig_arc.lock().unwrap() = Some(rgb.clone());
        *cur_arc.lock().unwrap() = Some(rgb.clone());
        *src_arc.lock().unwrap() = Some(path.clone());
        *orig_dims_arc.lock().unwrap() = (orig_w, orig_h);
        *assign_arc.lock().unwrap() = None;
        *cent_arc.lock().unwrap() = None;
        hist_arc.lock().unwrap().clear();
        redo_arc.lock().unwrap().clear();
        obj_arc.lock().unwrap().clear();
        *lbl_arc.lock().unwrap() = None;
        *mpp_x_arc.lock().unwrap() = mpp_x;
        *mpp_y_arc.lock().unwrap() = mpp_y;
        *cal_arc.lock().unwrap() = is_calibrated;

        push_history_snapshot(&rgb, "Original Image", None, None, &hist_arc, &redo_arc);

        Ok(ColorImageInfo {
            file_path: path,
            width: w,
            height: h,
            original_width: orig_w,
            original_height: orig_h,
            preview_data_url,
            format: format_label,
            mpp_x,
            mpp_y,
            is_calibrated,
        })
    })
    .await
    .map_err(|e| format!("Color image loader failed: {}", e))?
}

#[tauri::command]
pub async fn color_analyze_dominant(
    k: usize,
    exclude_background: bool,
    bg_threshold: Option<u8>,
    region: Option<ColorRoiEllipse>,
    rois: Option<Vec<ColorRoiRegion>>,
    color_space: Option<String>,
    state: State<'_, ColorAnalysisState>,
) -> Result<ColorClusterAnalysisResult, String> {
    let cur_arc = Arc::clone(&state.current_image);
    let assign_arc = Arc::clone(&state.pixel_cluster_assignments);
    let cent_arc = Arc::clone(&state.centroids);
    let hist_arc = Arc::clone(&state.history);
    let redo_arc = Arc::clone(&state.redo_history);

    tokio::task::spawn_blocking(move || {
        let start = Instant::now();
        let img = cur_arc
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "No image loaded".to_string())?;
        let width = img.width() as usize;
        let height = img.height() as usize;
        let total_pixels = width * height;
        let raw = img.as_raw();

        let tissue_mask = if exclude_background {
            Some(HistologyAnalysis::detect_tissue_mask(
                raw,
                width,
                height,
                bg_threshold.unwrap_or(235),
            ))
        } else {
            None
        };

        let mut active_indices = Vec::with_capacity(total_pixels);
        let mut tissue_total = 0usize;
        let has_rois = rois.as_ref().map_or(false, |v| !v.is_empty());

        for y in 0..height {
            for x in 0..width {
                let idx = y * width + x;
                let in_tissue = tissue_mask.as_ref().map_or(true, |m| m[idx]);
                if in_tissue {
                    tissue_total += 1;
                }
                let in_roi = if has_rois {
                    point_in_any_roi(x as f64, y as f64, rois.as_ref().unwrap())
                } else {
                    match &region {
                        Some(r) if r.radius_x > 1.0 && r.radius_y > 1.0 => {
                            let dx = (x as f64 - r.center_x) / r.radius_x;
                            let dy = (y as f64 - r.center_y) / r.radius_y;
                            dx * dx + dy * dy <= 1.0
                        }
                        _ => true,
                    }
                };
                if in_tissue && in_roi {
                    active_indices.push(idx);
                }
            }
        }

        if active_indices.is_empty() {
            return Err(
                "No active tissue pixels matched the selected region/threshold".to_string(),
            );
        }

        let space = color_space.as_deref().unwrap_or("rgb");
        let (centroids, assignments, active_count) =
            run_kmeans_plusplus_space(raw, &active_indices, k, space);

        let mut results = Vec::new();
        for (c_idx, &cent) in centroids.iter().enumerate() {
            let count = active_indices
                .iter()
                .filter(|&&idx| assignments[idx] == c_idx as i32)
                .count() as u64;
            if count > 0 {
                results.push(DominantColorResult {
                    r: cent[0],
                    g: cent[1],
                    b: cent[2],
                    hex: rgb_to_hex(cent[0], cent[1], cent[2]),
                    percentage: count as f64 * 100.0 / active_count as f64,
                    cluster_index: c_idx,
                    pixel_count: count,
                    total_image_pct: count as f64 * 100.0 / total_pixels as f64,
                });
            }
        }
        results.sort_by(|a, b| {
            b.percentage
                .partial_cmp(&a.percentage)
                .unwrap_or(std::cmp::Ordering::Equal)
        });

        *assign_arc.lock().unwrap() = Some(assignments.clone());
        *cent_arc.lock().unwrap() = Some(centroids.clone());
        push_history_snapshot(
            &img,
            if has_rois || region.is_some() {
                "ROI Color Clustering"
            } else {
                "Dominant Color Clustering"
            },
            Some(assignments),
            Some(centroids),
            &hist_arc,
            &redo_arc,
        );

        let can_undo = hist_arc.lock().map(|h| h.len() > 1).unwrap_or(false);
        let can_redo = redo_arc.lock().map(|r| !r.is_empty()).unwrap_or(false);

        Ok(ColorClusterAnalysisResult {
            colors: results,
            active_pixel_count: active_count as u64,
            total_pixel_count: total_pixels as u64,
            tissue_coverage_pct: tissue_total as f64 * 100.0 / total_pixels.max(1) as f64,
            roi_applied: has_rois || region.is_some(),
            processing_time_ms: start.elapsed().as_secs_f64() * 1000.0,
            can_undo,
            can_redo,
        })
    })
    .await
    .map_err(|e| format!("Clustering worker failed: {}", e))?
}

#[tauri::command]
pub async fn color_analyze_seed(
    seed_r: u8,
    seed_g: u8,
    seed_b: u8,
    tolerance: Option<f64>,
    state: State<'_, ColorAnalysisState>,
) -> Result<ColorClusterAnalysisResult, String> {
    let cur_arc = Arc::clone(&state.current_image);
    let assign_arc = Arc::clone(&state.pixel_cluster_assignments);
    let cent_arc = Arc::clone(&state.centroids);
    let hist_arc = Arc::clone(&state.history);
    let redo_arc = Arc::clone(&state.redo_history);

    tokio::task::spawn_blocking(move || {
        let start = Instant::now();
        let img = cur_arc
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "No image loaded".to_string())?;
        let width = img.width() as usize;
        let height = img.height() as usize;
        let total_pixels = width * height;
        let raw = img.as_raw();

        let seed = Rgb([seed_r, seed_g, seed_b]);
        let thresh_sq = tolerance.unwrap_or(24.0).clamp(2.0, 150.0).powi(2);

        let mut assignments = vec![-1i32; total_pixels];
        let mut match_count = 0u64;
        for i in 0..total_pixels {
            let p = i * 3;
            let px = Rgb([raw[p], raw[p + 1], raw[p + 2]]);
            if color_distance_sq(px, seed) <= thresh_sq {
                assignments[i] = 0;
                match_count += 1;
            }
        }

        let mut colors = Vec::new();
        if match_count > 0 {
            let pct = match_count as f64 * 100.0 / total_pixels as f64;
            colors.push(DominantColorResult {
                r: seed_r,
                g: seed_g,
                b: seed_b,
                hex: rgb_to_hex(seed_r, seed_g, seed_b),
                percentage: pct,
                cluster_index: 0,
                pixel_count: match_count,
                total_image_pct: pct,
            });
        }

        let centroids = vec![seed];
        *assign_arc.lock().unwrap() = Some(assignments.clone());
        *cent_arc.lock().unwrap() = Some(centroids.clone());
        push_history_snapshot(
            &img,
            "Eyedropper Seed Match",
            Some(assignments),
            Some(centroids),
            &hist_arc,
            &redo_arc,
        );

        Ok(ColorClusterAnalysisResult {
            colors,
            active_pixel_count: match_count,
            total_pixel_count: total_pixels as u64,
            tissue_coverage_pct: match_count as f64 * 100.0 / total_pixels.max(1) as f64,
            roi_applied: false,
            processing_time_ms: start.elapsed().as_secs_f64() * 1000.0,
            can_undo: hist_arc.lock().map(|h| h.len() > 1).unwrap_or(false),
            can_redo: redo_arc.lock().map(|r| !r.is_empty()).unwrap_or(false),
        })
    })
    .await
    .map_err(|e| format!("Seed analysis failed: {}", e))?
}

#[tauri::command]
pub async fn color_deconvolve_stains(
    stain_type: String,
    weak_thresh: Option<f64>,
    moderate_thresh: Option<f64>,
    strong_thresh: Option<f64>,
    custom_vectors: Option<CustomStainVectors>,
    state: State<'_, ColorAnalysisState>,
) -> Result<Vec<ColorDeconvChannelSummary>, String> {
    let cur_arc = Arc::clone(&state.current_image);

    tokio::task::spawn_blocking(move || {
        let img = cur_arc
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "No image loaded".to_string())?;
        let width = img.width() as usize;
        let height = img.height() as usize;
        let raw = img.as_raw();

        let weak_th = weak_thresh.unwrap_or(0.15).clamp(0.02, 2.0);
        let mod_th = moderate_thresh.unwrap_or(0.35).max(weak_th + 0.02);
        let strong_th = strong_thresh.unwrap_or(0.60).max(mod_th + 0.02);

        let vectors = if let Some(cv) = &custom_vectors {
            stain_vectors_from_custom(cv)?
        } else {
            stain_vectors_for_type(&stain_type)?
        };
        let deconv = HistologyAnalysis::deconvolve(raw, width, height, &vectors)?;
        let tissue_mask = HistologyAnalysis::detect_tissue_mask(raw, width, height, 235);

        let mut summaries = Vec::with_capacity(deconv.len());
        for (idx, ch) in deconv.iter().enumerate() {
            let stain = &vectors[idx];
            let rgb_bytes = reconstruct_channel_rgb(&ch.optical_density, stain, width, height);
            let ch_img = RgbImage::from_raw(width as u32, height as u32, rgb_bytes)
                .ok_or_else(|| "Failed to construct stain channel image".to_string())?;
            let data_url = encode_rgb_png_data_url(&ch_img)?;

            let (
                mean_od,
                max_od,
                pos_pct,
                weak_pct,
                mod_pct,
                strong_pct,
                h_score,
                allred_p,
                allred_i,
                allred_total,
            ) = compute_channel_quantification_with_thresholds(
                &ch.optical_density,
                &tissue_mask,
                weak_th,
                mod_th,
                strong_th,
            );

            let ihc_rgba = build_ihc_overlay_rgba(
                &ch.optical_density,
                &tissue_mask,
                weak_th,
                mod_th,
                strong_th,
            );
            let ihc_overlay_url = encode_rgba_png_data_url(&ihc_rgba, width as u32, height as u32).ok();

            summaries.push(ColorDeconvChannelSummary {
                channel_name: ch.stain_name.clone(),
                width: width as u32,
                height: height as u32,
                image_data_url: data_url,
                mean_od,
                max_od,
                positive_area_pct: pos_pct,
                weak_pct,
                moderate_pct: mod_pct,
                strong_pct,
                h_score,
                allred_proportion: allred_p,
                allred_intensity: allred_i,
                allred_total,
                ihc_overlay_url,
            });
        }

        Ok(summaries)
    })
    .await
    .map_err(|e| format!("Deconvolution task failed: {}", e))?
}

#[tauri::command]
pub async fn color_compute_histogram(
    bins: Option<usize>,
    state: State<'_, ColorAnalysisState>,
) -> Result<ColorHistogramData, String> {
    let cur_arc = Arc::clone(&state.current_image);
    tokio::task::spawn_blocking(move || {
        let img = cur_arc
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "No image loaded".to_string())?;
        let n_bins = bins.unwrap_or(64).clamp(16, 256);
        let raw = img.as_raw();
        let total_px = (img.width() * img.height()) as usize;
        let stride = (total_px / 80_000).max(1);

        let mut r_hist = vec![0u32; n_bins];
        let mut g_hist = vec![0u32; n_bins];
        let mut b_hist = vec![0u32; n_bins];
        let mut od_hist = vec![0u32; n_bins];

        for i in (0..total_px).step_by(stride) {
            let p = i * 3;
            let r = raw[p];
            let g = raw[p + 1];
            let b = raw[p + 2];
            let rb = ((r as usize * n_bins) / 256).min(n_bins - 1);
            let gb = ((g as usize * n_bins) / 256).min(n_bins - 1);
            let bb = ((b as usize * n_bins) / 256).min(n_bins - 1);
            r_hist[rb] += 1;
            g_hist[gb] += 1;
            b_hist[bb] += 1;

            let luma = (0.299 * r as f64 + 0.587 * g as f64 + 0.114 * b as f64).max(1.0);
            let od = (255.0 / luma).log10().clamp(0.0, 2.0);
            let ob = ((od / 2.0) * (n_bins as f64 - 1.0)).round() as usize;
            od_hist[ob.min(n_bins - 1)] += 1;
        }

        Ok(ColorHistogramData {
            r: r_hist,
            g: g_hist,
            b: b_hist,
            od: od_hist,
            bins: n_bins,
        })
    })
    .await
    .map_err(|e| format!("Histogram failed: {}", e))?
}

#[tauri::command]
pub async fn color_merge_clusters(
    cluster_indices: Vec<usize>,
    state: State<'_, ColorAnalysisState>,
) -> Result<ColorClusterAnalysisResult, String> {
    let cur_arc = Arc::clone(&state.current_image);
    let assign_arc = Arc::clone(&state.pixel_cluster_assignments);
    let cent_arc = Arc::clone(&state.centroids);
    let hist_arc = Arc::clone(&state.history);
    let redo_arc = Arc::clone(&state.redo_history);

    tokio::task::spawn_blocking(move || {
        let start = Instant::now();
        if cluster_indices.len() < 2 {
            return Err("Select at least 2 clusters to merge".to_string());
        }
        let img = cur_arc
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "No image loaded".to_string())?;
        let mut assignments = assign_arc
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "Run clustering first".to_string())?;
        let mut centroids = cent_arc
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "No centroids available".to_string())?;

        let target = *cluster_indices.iter().min().unwrap() as i32;
        let raw = img.as_raw();
        let total_pixels = (img.width() * img.height()) as usize;

        for a in assignments.iter_mut() {
            if *a >= 0 && cluster_indices.contains(&(*a as usize)) {
                *a = target;
            }
        }

        let mut sums = vec![[0u64; 3]; centroids.len()];
        let mut counts = vec![0u64; centroids.len()];
        let mut active_count = 0u64;
        for (idx, &a) in assignments.iter().enumerate() {
            if a >= 0 && (a as usize) < centroids.len() {
                let c = a as usize;
                let p = idx * 3;
                sums[c][0] += raw[p] as u64;
                sums[c][1] += raw[p + 1] as u64;
                sums[c][2] += raw[p + 2] as u64;
                counts[c] += 1;
                active_count += 1;
            }
        }
        for c in 0..centroids.len() {
            if counts[c] > 0 {
                centroids[c] = Rgb([
                    (sums[c][0] / counts[c]) as u8,
                    (sums[c][1] / counts[c]) as u8,
                    (sums[c][2] / counts[c]) as u8,
                ]);
            }
        }

        let mut results = Vec::new();
        for (c_idx, &cent) in centroids.iter().enumerate() {
            let cnt = counts[c_idx];
            if cnt > 0 {
                results.push(DominantColorResult {
                    r: cent[0],
                    g: cent[1],
                    b: cent[2],
                    hex: rgb_to_hex(cent[0], cent[1], cent[2]),
                    percentage: cnt as f64 * 100.0 / active_count.max(1) as f64,
                    cluster_index: c_idx,
                    pixel_count: cnt,
                    total_image_pct: cnt as f64 * 100.0 / total_pixels.max(1) as f64,
                });
            }
        }
        results.sort_by(|a, b| {
            b.percentage
                .partial_cmp(&a.percentage)
                .unwrap_or(std::cmp::Ordering::Equal)
        });

        *assign_arc.lock().unwrap() = Some(assignments.clone());
        *cent_arc.lock().unwrap() = Some(centroids.clone());
        push_history_snapshot(
            &img,
            "Merge Clusters",
            Some(assignments),
            Some(centroids),
            &hist_arc,
            &redo_arc,
        );

        let can_undo = hist_arc.lock().map(|h| h.len() > 1).unwrap_or(false);
        let can_redo = redo_arc.lock().map(|r| !r.is_empty()).unwrap_or(false);

        Ok(ColorClusterAnalysisResult {
            colors: results,
            active_pixel_count: active_count,
            total_pixel_count: total_pixels as u64,
            tissue_coverage_pct: active_count as f64 * 100.0 / total_pixels.max(1) as f64,
            roi_applied: false,
            processing_time_ms: start.elapsed().as_secs_f64() * 1000.0,
            can_undo,
            can_redo,
        })
    })
    .await
    .map_err(|e| format!("Merge clusters failed: {}", e))?
}

#[tauri::command]
pub async fn color_cluster_mask(
    cluster_index: i32,
    state: State<'_, ColorAnalysisState>,
) -> Result<String, String> {
    let cur_arc = Arc::clone(&state.current_image);
    let assign_arc = Arc::clone(&state.pixel_cluster_assignments);

    tokio::task::spawn_blocking(move || {
        let img = cur_arc
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "No image loaded".to_string())?;
        let assignments = assign_arc
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "No cluster assignments".to_string())?;
        let width = img.width();
        let height = img.height();
        let total = (width * height) as usize;
        let mut rgba = vec![0u8; total * 4];

        for i in 0..total {
            let p = i * 4;
            if assignments[i] == cluster_index {
                // Bright cyan highlight for matching cluster
                rgba[p] = 50;
                rgba[p + 1] = 213;
                rgba[p + 2] = 232;
                rgba[p + 3] = 165;
            } else {
                // Subtle dim on non-matching pixels
                rgba[p] = 5;
                rgba[p + 1] = 10;
                rgba[p + 2] = 20;
                rgba[p + 3] = 110;
            }
        }
        encode_rgba_png_data_url(&rgba, width, height)
    })
    .await
    .map_err(|e| format!("Cluster mask failed: {}", e))?
}

#[tauri::command]
pub async fn color_compare_rois(
    rois: Vec<ColorRoiRegion>,
    stain_type: Option<String>,
    weak_thresh: Option<f64>,
    moderate_thresh: Option<f64>,
    strong_thresh: Option<f64>,
    custom_vectors: Option<CustomStainVectors>,
    state: State<'_, ColorAnalysisState>,
) -> Result<Vec<ColorRoiComparisonItem>, String> {
    let cur_arc = Arc::clone(&state.current_image);
    let mpp_x_arc = Arc::clone(&state.mpp_x);
    let mpp_y_arc = Arc::clone(&state.mpp_y);
    let cal_arc = Arc::clone(&state.is_calibrated);

    tokio::task::spawn_blocking(move || {
        if rois.is_empty() {
            return Err("No ROIs provided for comparison".to_string());
        }
        let img = cur_arc
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "No image loaded".to_string())?;
        let width = img.width() as usize;
        let height = img.height() as usize;
        let raw = img.as_raw();
        let mpp_x = *mpp_x_arc.lock().unwrap();
        let mpp_y = *mpp_y_arc.lock().unwrap();
        let is_cal = *cal_arc.lock().unwrap() && mpp_x > 0.0 && mpp_y > 0.0;
        let tissue_mask = HistologyAnalysis::detect_tissue_mask(raw, width, height, 235);

        let deconv_opt = if let Some(cv) = &custom_vectors {
            let vecs = stain_vectors_from_custom(cv)?;
            HistologyAnalysis::deconvolve(raw, width, height, &vecs).ok()
        } else if let Some(st) = &stain_type {
            let vecs = stain_vectors_for_type(st)?;
            HistologyAnalysis::deconvolve(raw, width, height, &vecs).ok()
        } else {
            None
        };

        let weak_th = weak_thresh.unwrap_or(0.15).clamp(0.02, 2.0);
        let mod_th = moderate_thresh.unwrap_or(0.35).max(weak_th + 0.02);
        let strong_th = strong_thresh.unwrap_or(0.60).max(mod_th + 0.02);

        let mut out = Vec::with_capacity(rois.len());
        for (idx, roi) in rois.iter().enumerate() {
            let mut area_px = 0u64;
            let mut active_indices = Vec::new();
            for y in 0..height {
                for x in 0..width {
                    if point_in_roi_region(x as f64, y as f64, roi) {
                        area_px += 1;
                        let p_idx = y * width + x;
                        if tissue_mask[p_idx] {
                            active_indices.push(p_idx);
                        }
                    }
                }
            }

            let area_um2 = if is_cal {
                Some(area_px as f64 * mpp_x * mpp_y)
            } else {
                None
            };
            let coverage_pct = if area_px > 0 {
                active_indices.len() as f64 * 100.0 / area_px as f64
            } else {
                0.0
            };

            let (dom_hex, dom_pct) = if !active_indices.is_empty() {
                let (cents, assigns, act_cnt) =
                    run_kmeans_plusplus_space(raw, &active_indices, 3, "lab");
                let mut best_c = 0usize;
                let mut best_cnt = 0usize;
                for c in 0..cents.len() {
                    let cnt = active_indices
                        .iter()
                        .filter(|&&i| assigns[i] == c as i32)
                        .count();
                    if cnt > best_cnt {
                        best_cnt = cnt;
                        best_c = c;
                    }
                }
                let cent = cents[best_c];
                (
                    rgb_to_hex(cent[0], cent[1], cent[2]),
                    best_cnt as f64 * 100.0 / act_cnt.max(1) as f64,
                )
            } else {
                ("#000000".to_string(), 0.0)
            };

            let (pos_pct, h_score, allred_total) = if let Some(deconv) = &deconv_opt {
                if let Some(ch) = deconv.last() {
                    let mut roi_mask = vec![false; width * height];
                    for &p_idx in &active_indices {
                        roi_mask[p_idx] = true;
                    }
                    let (_, _, p_pct, _, _, _, h_sc, _, _, a_tot) =
                        compute_channel_quantification_with_thresholds(
                            &ch.optical_density,
                            &roi_mask,
                            weak_th,
                            mod_th,
                            strong_th,
                        );
                    (Some(p_pct), Some(h_sc), Some(a_tot))
                } else {
                    (None, None, None)
                }
            } else {
                (None, None, None)
            };

            out.push(ColorRoiComparisonItem {
                name: roi
                    .name
                    .clone()
                    .unwrap_or_else(|| format!("ROI #{}", idx + 1)),
                area_px,
                area_um2,
                tissue_coverage_pct: coverage_pct,
                dominant_hex: dom_hex,
                dominant_pct: dom_pct,
                positive_area_pct: pos_pct,
                h_score,
                allred_total,
            });
        }

        Ok(out)
    })
    .await
    .map_err(|e| format!("ROI comparison failed: {}", e))?
}

#[tauri::command]
pub async fn color_replace_clusters(
    cluster_indices: Vec<i32>,
    new_r: u8,
    new_g: u8,
    new_b: u8,
    state: State<'_, ColorAnalysisState>,
) -> Result<ColorMutationResponse, String> {
    let cur_arc = Arc::clone(&state.current_image);
    let assign_arc = Arc::clone(&state.pixel_cluster_assignments);
    let cent_arc = Arc::clone(&state.centroids);
    let hist_arc = Arc::clone(&state.history);
    let redo_arc = Arc::clone(&state.redo_history);

    tokio::task::spawn_blocking(move || {
        let mut img = cur_arc
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "No image loaded".to_string())?;
        let assignments = assign_arc
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "No cluster analysis done".to_string())?;

        let width = img.width() as usize;
        for (i, &c) in assignments.iter().enumerate() {
            if cluster_indices.contains(&c) {
                let x = (i % width) as u32;
                let y = (i / width) as u32;
                img.put_pixel(x, y, Rgb([new_r, new_g, new_b]));
            }
        }

        let preview_data_url = encode_rgb_png_data_url(&img)?;
        *cur_arc.lock().unwrap() = Some(img.clone());
        let cents = cent_arc.lock().unwrap().clone();
        push_history_snapshot(
            &img,
            "Batch Color Replacement",
            Some(assignments),
            cents,
            &hist_arc,
            &redo_arc,
        );

        Ok(ColorMutationResponse {
            preview_data_url,
            can_undo: hist_arc.lock().map(|h| h.len() > 1).unwrap_or(false),
            can_redo: redo_arc.lock().map(|r| !r.is_empty()).unwrap_or(false),
            quantitative: None,
        })
    })
    .await
    .map_err(|e| format!("Replace clusters failed: {}", e))?
}

#[tauri::command]
pub async fn color_apply_isolation(
    cluster_indices: Vec<i32>,
    isolation_value: f64,
    state: State<'_, ColorAnalysisState>,
) -> Result<ColorMutationResponse, String> {
    let cur_arc = Arc::clone(&state.current_image);
    let assign_arc = Arc::clone(&state.pixel_cluster_assignments);
    let cent_arc = Arc::clone(&state.centroids);
    let hist_arc = Arc::clone(&state.history);
    let redo_arc = Arc::clone(&state.redo_history);

    tokio::task::spawn_blocking(move || {
        let mut img = cur_arc
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "No image loaded".to_string())?;
        let assignments = assign_arc
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "No cluster analysis done".to_string())?;

        let width = img.width() as usize;
        let amount = isolation_value.abs() / 100.0;
        let bg = Rgb([255u8, 255u8, 255u8]);

        let mut selected_count = 0u64;
        let mut active_total = 0u64;

        for (i, &cluster) in assignments.iter().enumerate() {
            if cluster >= 0 {
                active_total += 1;
            }
            let is_selected = cluster_indices.contains(&cluster);
            if is_selected {
                selected_count += 1;
            }
            let should_modify =
                (isolation_value > 0.0 && !is_selected) || (isolation_value < 0.0 && is_selected);
            if should_modify {
                let x = (i % width) as u32;
                let y = (i / width) as u32;
                let pixel = *img.get_pixel(x, y);
                img.put_pixel(x, y, blend(pixel, bg, amount));
            }
        }

        let preview_data_url = encode_rgb_png_data_url(&img)?;
        *cur_arc.lock().unwrap() = Some(img.clone());
        let cents = cent_arc.lock().unwrap().clone();
        push_history_snapshot(
            &img,
            &format!("Isolation {:.0}%", isolation_value),
            Some(assignments),
            cents,
            &hist_arc,
            &redo_arc,
        );

        let denom = active_total.max(1) as f64;
        Ok(ColorMutationResponse {
            preview_data_url,
            can_undo: hist_arc.lock().map(|h| h.len() > 1).unwrap_or(false),
            can_redo: redo_arc.lock().map(|r| !r.is_empty()).unwrap_or(false),
            quantitative: Some(QuantitativeResult {
                pixel_count: selected_count,
                percentage: selected_count as f64 * 100.0 / denom,
            }),
        })
    })
    .await
    .map_err(|e| format!("Isolation failed: {}", e))?
}

#[tauri::command]
pub async fn color_inpaint_clusters(
    cluster_indices: Vec<i32>,
    radius: Option<i32>,
    state: State<'_, ColorAnalysisState>,
) -> Result<ColorMutationResponse, String> {
    let cur_arc = Arc::clone(&state.current_image);
    let assign_arc = Arc::clone(&state.pixel_cluster_assignments);
    let cent_arc = Arc::clone(&state.centroids);
    let hist_arc = Arc::clone(&state.history);
    let redo_arc = Arc::clone(&state.redo_history);

    tokio::task::spawn_blocking(move || {
        let img = cur_arc
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "No image loaded".to_string())?;
        let assignments = assign_arc
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "No cluster analysis done".to_string())?;
        let width = img.width() as usize;
        let height = img.height() as usize;

        let mut mask = vec![0u8; width * height];
        for (i, &c) in assignments.iter().enumerate() {
            if cluster_indices.contains(&c) {
                mask[i] = 255;
            }
        }

        let inpainted =
            simple_inpaint(&img, &mask, width, height, radius.unwrap_or(5).clamp(2, 15));
        let preview_data_url = encode_rgb_png_data_url(&inpainted)?;
        *cur_arc.lock().unwrap() = Some(inpainted.clone());
        let cents = cent_arc.lock().unwrap().clone();
        push_history_snapshot(
            &inpainted,
            "Batch Artifact Inpaint",
            Some(assignments),
            cents,
            &hist_arc,
            &redo_arc,
        );

        Ok(ColorMutationResponse {
            preview_data_url,
            can_undo: hist_arc.lock().map(|h| h.len() > 1).unwrap_or(false),
            can_redo: redo_arc.lock().map(|r| !r.is_empty()).unwrap_or(false),
            quantitative: None,
        })
    })
    .await
    .map_err(|e| format!("Batch inpaint failed: {}", e))?
}

#[tauri::command]
pub async fn color_inpaint_at_point(
    x: u32,
    y: u32,
    brush_radius: Option<i32>,
    state: State<'_, ColorAnalysisState>,
) -> Result<ColorMutationResponse, String> {
    let cur_arc = Arc::clone(&state.current_image);
    let lbl_arc = Arc::clone(&state.last_object_labels);
    let assign_arc = Arc::clone(&state.pixel_cluster_assignments);
    let cent_arc = Arc::clone(&state.centroids);
    let hist_arc = Arc::clone(&state.history);
    let redo_arc = Arc::clone(&state.redo_history);

    tokio::task::spawn_blocking(move || {
        let img = cur_arc
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "No image loaded".to_string())?;
        let width = img.width() as usize;
        let height = img.height() as usize;
        if x as usize >= width || y as usize >= height {
            return Err("Point outside image bounds".to_string());
        }

        let mut mask = vec![0u8; width * height];
        let mut used_object = false;

        if let Some(labels) = lbl_arc.lock().unwrap().as_ref() {
            let idx = y as usize * width + x as usize;
            if idx < labels.len() && labels[idx] > 0 {
                let target_lbl = labels[idx];
                for (i, &lbl) in labels.iter().enumerate() {
                    if lbl == target_lbl {
                        mask[i] = 255;
                    }
                }
                used_object = true;
            }
        }

        if !used_object {
            let r = brush_radius.unwrap_or(10).clamp(2, 50);
            let cx = x as i32;
            let cy = y as i32;
            for dy in -r..=r {
                for dx in -r..=r {
                    if dx * dx + dy * dy <= r * r {
                        let nx = cx + dx;
                        let ny = cy + dy;
                        if nx >= 0 && nx < width as i32 && ny >= 0 && ny < height as i32 {
                            mask[ny as usize * width + nx as usize] = 255;
                        }
                    }
                }
            }
        }

        let inpainted = simple_inpaint(&img, &mask, width, height, 6);
        let preview_data_url = encode_rgb_png_data_url(&inpainted)?;
        *cur_arc.lock().unwrap() = Some(inpainted.clone());
        let assigns = assign_arc.lock().unwrap().clone();
        let cents = cent_arc.lock().unwrap().clone();
        push_history_snapshot(
            &inpainted,
            if used_object {
                "Inpaint Object"
            } else {
                "Brush Erase"
            },
            assigns,
            cents,
            &hist_arc,
            &redo_arc,
        );

        Ok(ColorMutationResponse {
            preview_data_url,
            can_undo: hist_arc.lock().map(|h| h.len() > 1).unwrap_or(false),
            can_redo: redo_arc.lock().map(|r| !r.is_empty()).unwrap_or(false),
            quantitative: None,
        })
    })
    .await
    .map_err(|e| format!("Point inpaint failed: {}", e))?
}

#[tauri::command]
pub fn color_undo(state: State<'_, ColorAnalysisState>) -> Result<ColorMutationResponse, String> {
    let mut history = state.history.lock().unwrap();
    if history.len() <= 1 {
        return Err("Nothing to undo".to_string());
    }
    let popped = history.pop().unwrap();
    state.redo_history.lock().unwrap().push(popped);

    let last = history.last().unwrap().clone();
    let img = RgbImage::from_raw(last.width, last.height, last.pixels)
        .ok_or("Failed to reconstruct image")?;
    let preview_data_url = encode_rgb_png_data_url(&img)?;

    *state.current_image.lock().unwrap() = Some(img);
    *state.pixel_cluster_assignments.lock().unwrap() = last.assignments;
    *state.centroids.lock().unwrap() = last.centroids;

    let can_undo = history.len() > 1;
    let can_redo = !state.redo_history.lock().unwrap().is_empty();

    Ok(ColorMutationResponse {
        preview_data_url,
        can_undo,
        can_redo,
        quantitative: None,
    })
}

#[tauri::command]
pub fn color_redo(state: State<'_, ColorAnalysisState>) -> Result<ColorMutationResponse, String> {
    let mut redo = state.redo_history.lock().unwrap();
    let next = redo.pop().ok_or("Nothing to redo")?;

    let img = RgbImage::from_raw(next.width, next.height, next.pixels.clone())
        .ok_or("Failed to reconstruct image")?;
    let preview_data_url = encode_rgb_png_data_url(&img)?;

    *state.current_image.lock().unwrap() = Some(img);
    *state.pixel_cluster_assignments.lock().unwrap() = next.assignments.clone();
    *state.centroids.lock().unwrap() = next.centroids.clone();

    let mut history = state.history.lock().unwrap();
    history.push(next);

    Ok(ColorMutationResponse {
        preview_data_url,
        can_undo: history.len() > 1,
        can_redo: !redo.is_empty(),
        quantitative: None,
    })
}

#[tauri::command]
pub fn color_reset_to_original(
    state: State<'_, ColorAnalysisState>,
) -> Result<ColorMutationResponse, String> {
    let orig = state
        .original_image
        .lock()
        .unwrap()
        .clone()
        .ok_or("No original image loaded")?;
    let preview_data_url = encode_rgb_png_data_url(&orig)?;

    *state.current_image.lock().unwrap() = Some(orig.clone());
    let assigns = state.pixel_cluster_assignments.lock().unwrap().clone();
    let cents = state.centroids.lock().unwrap().clone();
    push_history_snapshot(
        &orig,
        "Reset to Original",
        assigns,
        cents,
        &state.history,
        &state.redo_history,
    );

    Ok(ColorMutationResponse {
        preview_data_url,
        can_undo: state.history.lock().map(|h| h.len() > 1).unwrap_or(false),
        can_redo: false,
        quantitative: None,
    })
}

#[tauri::command]
pub fn color_inspect_pixel(
    x: u32,
    y: u32,
    state: State<'_, ColorAnalysisState>,
) -> Result<ColorPixelInspection, String> {
    let img_guard = state.current_image.lock().unwrap();
    let img = img_guard.as_ref().ok_or("No image loaded")?;
    let w = img.width();
    let h = img.height();
    if w == 0 || h == 0 {
        return Err("Empty image".to_string());
    }
    let cx = x.min(w - 1);
    let cy = y.min(h - 1);
    let px = img.get_pixel(cx, cy);

    let cluster_index = state
        .pixel_cluster_assignments
        .lock()
        .unwrap()
        .as_ref()
        .and_then(|a| a.get((cy * w + cx) as usize).copied())
        .unwrap_or(-1);

    Ok(ColorPixelInspection {
        x: cx,
        y: cy,
        r: px[0],
        g: px[1],
        b: px[2],
        hex: rgb_to_hex(px[0], px[1], px[2]),
        cluster_index,
    })
}

#[tauri::command]
pub async fn color_count_objects(
    cluster_indices: Vec<i32>,
    threshold: f64,
    min_area: f64,
    state: State<'_, ColorAnalysisState>,
) -> Result<ColorObjectCountResponse, String> {
    let cur_arc = Arc::clone(&state.current_image);
    let cent_arc = Arc::clone(&state.centroids);
    let obj_arc = Arc::clone(&state.last_objects);
    let lbl_arc = Arc::clone(&state.last_object_labels);
    let mpp_x_arc = Arc::clone(&state.mpp_x);
    let mpp_y_arc = Arc::clone(&state.mpp_y);
    let cal_arc = Arc::clone(&state.is_calibrated);

    tokio::task::spawn_blocking(move || {
        let start = Instant::now();
        let img = cur_arc
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "No image loaded".to_string())?;
        let centroids = cent_arc
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "Run color analysis first".to_string())?;

        let width = img.width() as usize;
        let height = img.height() as usize;
        let raw = img.as_raw();
        let thresh_sq = threshold * threshold;

        let targets: Vec<(i32, Rgb<u8>)> = cluster_indices
            .iter()
            .filter_map(|&cid| centroids.get(cid as usize).map(|&rgb| (cid, rgb)))
            .collect();

        if targets.is_empty() {
            return Ok(ColorObjectCountResponse {
                objects: Vec::new(),
                contours_overlay_url: encode_rgba_png_data_url(
                    &vec![0u8; width * height * 4],
                    width as u32,
                    height as u32,
                )?,
                total_area_px: 0.0,
                mean_area_px: 0.0,
                mean_circularity: 0.0,
                processing_time_ms: start.elapsed().as_secs_f64() * 1000.0,
            });
        }

        let mut matched_cluster = vec![-1i32; width * height];
        for i in 0..(width * height) {
            let p = i * 3;
            let px = Rgb([raw[p], raw[p + 1], raw[p + 2]]);
            let mut best_cid = -1i32;
            let mut best_d = f64::MAX;
            for &(cid, target) in &targets {
                let d = color_distance_sq(px, target);
                if d <= thresh_sq && d < best_d {
                    best_d = d;
                    best_cid = cid;
                }
            }
            matched_cluster[i] = best_cid;
        }

        let is_cal = *cal_arc.lock().unwrap();
        let mx = *mpp_x_arc.lock().unwrap();
        let my = *mpp_y_arc.lock().unwrap();

        let mut label_map = vec![0i32; width * height];
        let mut objects = Vec::new();
        let mut next_lbl = 0i32;
        let dirs: [(i32, i32); 8] = [
            (0, 1),
            (0, -1),
            (1, 0),
            (-1, 0),
            (1, 1),
            (1, -1),
            (-1, 1),
            (-1, -1),
        ];

        for y in 0..height {
            for x in 0..width {
                let start_idx = y * width + x;
                if matched_cluster[start_idx] >= 0 && label_map[start_idx] == 0 {
                    let cid = matched_cluster[start_idx];
                    next_lbl += 1;
                    let mut queue = VecDeque::new();
                    let mut pixels = Vec::new();
                    label_map[start_idx] = next_lbl;
                    queue.push_back((x, y));

                    while let Some((cx, cy)) = queue.pop_front() {
                        pixels.push((cx, cy));
                        for &(dx, dy) in &dirs {
                            let nx = cx as i32 + dx;
                            let ny = cy as i32 + dy;
                            if nx >= 0 && nx < width as i32 && ny >= 0 && ny < height as i32 {
                                let ux = nx as usize;
                                let uy = ny as usize;
                                let nidx = uy * width + ux;
                                if matched_cluster[nidx] >= 0 && label_map[nidx] == 0 {
                                    label_map[nidx] = next_lbl;
                                    queue.push_back((ux, uy));
                                }
                            }
                        }
                    }

                    let area = pixels.len() as f64;
                    if area >= min_area {
                        let mut sum_x = 0.0;
                        let mut sum_y = 0.0;
                        let mut min_x = width;
                        let mut min_y = height;
                        let mut max_x = 0usize;
                        let mut max_y = 0usize;
                        let mut perimeter = 0.0;

                        for &(px_x, px_y) in &pixels {
                            sum_x += px_x as f64;
                            sum_y += px_y as f64;
                            min_x = min_x.min(px_x);
                            min_y = min_y.min(px_y);
                            max_x = max_x.max(px_x);
                            max_y = max_y.max(px_y);

                            let is_edge = px_x == 0
                                || px_y == 0
                                || px_x + 1 == width
                                || px_y + 1 == height
                                || label_map[px_y * width + (px_x - 1)] != next_lbl
                                || label_map[px_y * width + (px_x + 1)] != next_lbl
                                || label_map[(px_y - 1) * width + px_x] != next_lbl
                                || label_map[(px_y + 1) * width + px_x] != next_lbl;
                            if is_edge {
                                perimeter += 1.0;
                            }
                        }

                        let circularity = if perimeter > 0.0 {
                            (4.0 * std::f64::consts::PI * area / (perimeter * perimeter)).min(1.0)
                        } else {
                            0.0
                        };

                        let area_um2 = if is_cal && mx > 0.0 && my > 0.0 {
                            Some(area * mx * my)
                        } else {
                            None
                        };

                        objects.push(ColorObjectSummary {
                            id: objects.len() + 1,
                            cluster_index: cid,
                            area_px: area,
                            area_um2,
                            perimeter_px: perimeter,
                            circularity,
                            centroid_x: sum_x / area,
                            centroid_y: sum_y / area,
                            bbox_x: min_x as i32,
                            bbox_y: min_y as i32,
                            bbox_w: (max_x - min_x + 1) as i32,
                            bbox_h: (max_y - min_y + 1) as i32,
                        });
                    } else {
                        for &(px_x, px_y) in &pixels {
                            label_map[px_y * width + px_x] = 0;
                        }
                        next_lbl -= 1;
                    }
                }
            }
        }

        // Render crisp contour outline PNG
        let mut overlay = vec![0u8; width * height * 4];
        for y in 0..height {
            for x in 0..width {
                let idx = y * width + x;
                let lbl = label_map[idx];
                if lbl <= 0 {
                    continue;
                }
                let is_boundary = x == 0
                    || y == 0
                    || x + 1 == width
                    || y + 1 == height
                    || label_map[y * width + (x - 1)] != lbl
                    || label_map[y * width + (x + 1)] != lbl
                    || label_map[(y - 1) * width + x] != lbl
                    || label_map[(y + 1) * width + x] != lbl;

                let p = idx * 4;
                if is_boundary {
                    overlay[p] = 50;
                    overlay[p + 1] = 213;
                    overlay[p + 2] = 232;
                    overlay[p + 3] = 240;
                } else {
                    overlay[p] = 50;
                    overlay[p + 1] = 213;
                    overlay[p + 2] = 232;
                    overlay[p + 3] = 55;
                }
            }
        }

        let contours_overlay_url = encode_rgba_png_data_url(&overlay, width as u32, height as u32)?;
        let total_area_px: f64 = objects.iter().map(|o| o.area_px).sum();
        let mean_area_px = if objects.is_empty() {
            0.0
        } else {
            total_area_px / objects.len() as f64
        };
        let mean_circularity = if objects.is_empty() {
            0.0
        } else {
            objects.iter().map(|o| o.circularity).sum::<f64>() / objects.len() as f64
        };

        *obj_arc.lock().unwrap() = objects.clone();
        *lbl_arc.lock().unwrap() = Some(label_map);

        Ok(ColorObjectCountResponse {
            objects,
            contours_overlay_url,
            total_area_px,
            mean_area_px,
            mean_circularity,
            processing_time_ms: start.elapsed().as_secs_f64() * 1000.0,
        })
    })
    .await
    .map_err(|e| format!("Object counting failed: {}", e))?
}

#[tauri::command]
pub async fn color_generate_heatmap(
    radius: i32,
    opacity: f64,
    state: State<'_, ColorAnalysisState>,
) -> Result<String, String> {
    let cur_arc = Arc::clone(&state.current_image);
    let obj_arc = Arc::clone(&state.last_objects);

    tokio::task::spawn_blocking(move || {
        let img = cur_arc
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "No image loaded".to_string())?;
        let objects = obj_arc.lock().unwrap().clone();
        if objects.is_empty() {
            return Err("Count objects before generating heatmap".to_string());
        }

        let centroids: Vec<(f64, f64)> = objects
            .iter()
            .map(|o| (o.centroid_x, o.centroid_y))
            .collect();
        let rgba = compute_heatmap_rgba(
            img.width() as usize,
            img.height() as usize,
            &centroids,
            radius.clamp(5, 120),
            opacity.clamp(0.05, 1.0),
        );
        encode_rgba_png_data_url(&rgba, img.width(), img.height())
    })
    .await
    .map_err(|e| format!("Heatmap generation failed: {}", e))?
}

#[tauri::command]
pub fn color_send_to_rois(
    slide_id: Option<String>,
    state: State<'_, ColorAnalysisState>,
    roi_state: State<'_, RoiState>,
) -> Result<usize, String> {
    let objects = state.last_objects.lock().unwrap().clone();
    if objects.is_empty() {
        return Ok(0);
    }

    let src = state.source_path.lock().unwrap().clone();
    let resolved_slide = slide_id.filter(|s| !s.trim().is_empty()).or_else(|| {
        src.as_deref().and_then(|p| {
            Path::new(p)
                .file_name()
                .and_then(|n| n.to_str())
                .map(|s| s.to_string())
        })
    });

    let is_cal = *state.is_calibrated.lock().unwrap();
    let mx = *state.mpp_x.lock().unwrap();
    let my = *state.mpp_y.lock().unwrap();
    let cal = if is_cal && mx > 0.0 && my > 0.0 {
        Some(SpatialCalibration {
            pixel_size_x: mx,
            pixel_size_y: my,
            pixel_size_z: 1.0,
            time_interval: None,
            unit_name: "µm".to_string(),
            source: CalibrationSource::Metadata,
            origin_x: 0.0,
            origin_y: 0.0,
            is_calibrated: true,
        })
    } else {
        None
    };

    let mut count = 0usize;
    for obj in &objects {
        let item = RoiItem {
            id: String::new(),
            name: format!("ColorObj #{}", obj.id),
            shape: RoiShape::Rectangle {
                x: obj.bbox_x.max(0) as f64,
                y: obj.bbox_y.max(0) as f64,
                width: obj.bbox_w.max(1) as f64,
                height: obj.bbox_h.max(1) as f64,
            },
            color: "#32D5E8".to_string(),
            group_name: "Color Analysis".to_string(),
            slide_id: resolved_slide.clone(),
            parent_id: None,
            class_id: Some(obj.cluster_index.to_string()),
            class_name: Some(format!("Cluster {}", obj.cluster_index + 1)),
            is_visible: true,
            is_locked: false,
            tags: vec!["color_analysis".to_string()],
            notes: Some(format!(
                "Area: {:.0} px, Circularity: {:.3}",
                obj.area_px, obj.circularity
            )),
            measurements: None,
        };
        roi_state.manager.add(item, cal.as_ref());
        count += 1;
    }

    Ok(count)
}

#[tauri::command]
pub fn color_export_report(
    format: String,
    save_path: String,
    colors: Vec<DominantColorResult>,
    deconv_stats: Vec<ColorDeconvChannelSummary>,
    state: State<'_, ColorAnalysisState>,
) -> Result<String, String> {
    let objects = state.last_objects.lock().unwrap().clone();
    let src = state
        .source_path
        .lock()
        .unwrap()
        .clone()
        .unwrap_or_else(|| "color_analysis".to_string());

    match format.to_lowercase().as_str() {
        "csv" => {
            let mut wtr = csv::Writer::from_path(&save_path).map_err(|e| e.to_string())?;
            wtr.write_record([
                "Section",
                "Name_Or_Hex",
                "Cluster_Or_ID",
                "Value1",
                "Value2",
                "Value3",
            ])
            .map_err(|e| e.to_string())?;
            for c in &colors {
                wtr.write_record([
                    "DominantColor",
                    c.hex.as_str(),
                    &c.cluster_index.to_string(),
                    &format!("{:.2}%", c.percentage),
                    &c.pixel_count.to_string(),
                    &format!("RGB({},{},{})", c.r, c.g, c.b),
                ])
                .map_err(|e| e.to_string())?;
            }
            for ch in &deconv_stats {
                wtr.write_record([
                    "StainChannel",
                    ch.channel_name.as_str(),
                    "-",
                    &format!("Pos:{:.2}%", ch.positive_area_pct),
                    &format!("H-Score:{:.1}", ch.h_score),
                    &format!("MeanOD:{:.3}", ch.mean_od),
                ])
                .map_err(|e| e.to_string())?;
            }
            for obj in &objects {
                wtr.write_record([
                    "CountedObject",
                    &format!("Obj#{}", obj.id),
                    &obj.cluster_index.to_string(),
                    &format!("{:.1}px", obj.area_px),
                    &format!("Circ:{:.3}", obj.circularity),
                    &format!("({:.1},{:.1})", obj.centroid_x, obj.centroid_y),
                ])
                .map_err(|e| e.to_string())?;
            }
            wtr.flush().map_err(|e| e.to_string())?;
            Ok(save_path)
        }
        "json" => {
            let payload = serde_json::json!({
                "source_image": src,
                "dominant_colors": colors,
                "stain_deconvolution": deconv_stats,
                "counted_objects": objects,
            });
            std::fs::write(
                &save_path,
                serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())?,
            )
            .map_err(|e| e.to_string())?;
            Ok(save_path)
        }
        other => Err(format!("Unsupported report format: {}", other)),
    }
}

#[tauri::command]
pub fn color_export_image(
    save_path: String,
    state: State<'_, ColorAnalysisState>,
) -> Result<String, String> {
    let img = state
        .current_image
        .lock()
        .unwrap()
        .clone()
        .ok_or("No image loaded")?;
    img.save_with_format(&save_path, ImageFormat::Png)
        .map_err(|e| format!("Failed to save PNG '{}': {}", save_path, e))?;
    Ok(save_path)
}

// ===================== LEGACY COMPATIBLE COMMANDS =====================

#[tauri::command]
pub async fn load_color_image(
    path: String,
    state: State<'_, ColorAnalysisState>,
) -> Result<(u32, u32), String> {
    let info = color_load_image(path, state).await?;
    Ok((info.width, info.height))
}

#[tauri::command]
pub async fn analyze_dominant_colors(
    k: usize,
    state: State<'_, ColorAnalysisState>,
) -> Result<Vec<DominantColorResult>, String> {
    let res = color_analyze_dominant(k, false, None, None, None, None, state).await?;
    Ok(res.colors)
}

#[tauri::command]
pub async fn analyze_region(
    center_x: f64,
    center_y: f64,
    radius_x: f64,
    radius_y: f64,
    k: usize,
    state: State<'_, ColorAnalysisState>,
) -> Result<Vec<DominantColorResult>, String> {
    let roi = Some(ColorRoiEllipse {
        center_x,
        center_y,
        radius_x,
        radius_y,
    });
    let res = color_analyze_dominant(k, false, None, roi, None, None, state).await?;
    Ok(res.colors)
}

#[tauri::command]
pub async fn analyze_with_seed_color(
    seed_r: u8,
    seed_g: u8,
    seed_b: u8,
    state: State<'_, ColorAnalysisState>,
) -> Result<Vec<DominantColorResult>, String> {
    let res = color_analyze_seed(seed_r, seed_g, seed_b, Some(20.0), state).await?;
    Ok(res.colors)
}

#[tauri::command]
pub async fn replace_color(
    cluster_index: i32,
    new_r: u8,
    new_g: u8,
    new_b: u8,
    state: State<'_, ColorAnalysisState>,
) -> Result<(), String> {
    color_replace_clusters(vec![cluster_index], new_r, new_g, new_b, state).await?;
    Ok(())
}

#[tauri::command]
pub async fn remove_color(
    cluster_index: i32,
    state: State<'_, ColorAnalysisState>,
) -> Result<(), String> {
    replace_color(cluster_index, 128, 128, 128, state).await
}

#[tauri::command]
pub async fn apply_isolation(
    cluster_indices: Vec<i32>,
    isolation_value: f64,
    state: State<'_, ColorAnalysisState>,
) -> Result<(), String> {
    color_apply_isolation(cluster_indices, isolation_value, state).await?;
    Ok(())
}

#[tauri::command]
pub async fn undo_action(state: State<'_, ColorAnalysisState>) -> Result<(), String> {
    let _ = color_undo(state);
    Ok(())
}

#[tauri::command]
pub async fn get_color_at_pixel(
    x: u32,
    y: u32,
    state: State<'_, ColorAnalysisState>,
) -> Result<(u8, u8, u8), String> {
    let info = color_inspect_pixel(x, y, state)?;
    Ok((info.r, info.g, info.b))
}

#[tauri::command]
pub async fn find_cluster_for_pixel(
    x: u32,
    y: u32,
    state: State<'_, ColorAnalysisState>,
) -> Result<i32, String> {
    let info = color_inspect_pixel(x, y, state)?;
    Ok(info.cluster_index)
}

#[tauri::command]
pub async fn deconvolve_stains(
    stain_type: String,
    state: State<'_, ColorAnalysisState>,
) -> Result<Vec<DeconvolutionResult>, String> {
    let img = state
        .current_image
        .lock()
        .unwrap()
        .clone()
        .ok_or("No image loaded")?;
    let width = img.width() as usize;
    let height = img.height() as usize;
    let raw = img.into_raw();

    let vectors = stain_vectors_for_type(&stain_type)?;
    let deconv = HistologyAnalysis::deconvolve(&raw, width, height, &vectors)?;

    let out = deconv
        .iter()
        .enumerate()
        .map(|(i, ch)| DeconvolutionResult {
            channel_name: ch.stain_name.clone(),
            width: width as u32,
            height: height as u32,
            pixels: reconstruct_channel_rgb(&ch.optical_density, &vectors[i], width, height),
        })
        .collect();

    save_state(&state, &format!("Deconvolution: {}", stain_type));
    Ok(out)
}

#[tauri::command]
pub async fn find_objects_for_color(
    cluster_index: i32,
    threshold: f64,
    min_area: f64,
    state: State<'_, ColorAnalysisState>,
) -> Result<Vec<ContourResult>, String> {
    let img = state
        .current_image
        .lock()
        .unwrap()
        .clone()
        .ok_or("No image loaded")?;
    let centroids = state
        .centroids
        .lock()
        .unwrap()
        .clone()
        .ok_or("No centroids")?;
    let width = img.width() as usize;
    let height = img.height() as usize;

    if cluster_index < 0 || cluster_index >= centroids.len() as i32 {
        return Ok(Vec::new());
    }

    let target = centroids[cluster_index as usize];
    let raw = img.into_raw();
    let thresh_sq = threshold * threshold;

    let mut mask = vec![false; width * height];
    for i in 0..(width * height) {
        let idx = i * 3;
        let pixel = Rgb([raw[idx], raw[idx + 1], raw[idx + 2]]);
        if color_distance_sq(pixel, target) <= thresh_sq {
            mask[i] = true;
        }
    }

    let mut visited = vec![false; width * height];
    let mut contours = Vec::new();

    for y in 0..height {
        for x in 0..width {
            let idx = y * width + x;
            if mask[idx] && !visited[idx] {
                let mut stack = vec![(x as i32, y as i32)];
                let mut component = Vec::new();
                visited[idx] = true;

                while let Some((cx, cy)) = stack.pop() {
                    component.push((cx, cy));
                    for &(dx, dy) in &[
                        (0, 1),
                        (0, -1),
                        (1, 0),
                        (-1, 0),
                        (1, 1),
                        (1, -1),
                        (-1, 1),
                        (-1, -1),
                    ] {
                        let nx = cx + dx;
                        let ny = cy + dy;
                        if nx >= 0 && nx < width as i32 && ny >= 0 && ny < height as i32 {
                            let nidx = ny as usize * width + nx as usize;
                            if mask[nidx] && !visited[nidx] {
                                visited[nidx] = true;
                                stack.push((nx, ny));
                            }
                        }
                    }
                }

                let area = component.len() as f64;
                if area >= min_area {
                    let sum_x: f64 = component.iter().map(|&(x, _)| x as f64).sum();
                    let sum_y: f64 = component.iter().map(|&(_, y)| y as f64).sum();
                    contours.push(ContourResult {
                        points: component,
                        area,
                        centroid_x: sum_x / area,
                        centroid_y: sum_y / area,
                    });
                }
            }
        }
    }

    Ok(contours)
}

fn compute_heatmap_rgba(
    width: usize,
    height: usize,
    contour_centroids: &[(f64, f64)],
    radius: i32,
    opacity: f64,
) -> Vec<u8> {
    let mut density_map = vec![0.0f64; width * height];
    let r = radius as f64;

    for &(cx, cy) in contour_centroids {
        let min_x = ((cx - r).max(0.0) as usize).min(width.saturating_sub(1));
        let max_x = (cx + r).min(width as f64 - 1.0).max(0.0) as usize;
        let min_y = ((cy - r).max(0.0) as usize).min(height.saturating_sub(1));
        let max_y = (cy + r).min(height as f64 - 1.0).max(0.0) as usize;

        for y in min_y..=max_y {
            for x in min_x..=max_x {
                let dx = x as f64 - cx;
                let dy = y as f64 - cy;
                let dist = (dx * dx + dy * dy).sqrt();
                if dist <= r {
                    density_map[y * width + x] += 1.0 - dist / r;
                }
            }
        }
    }

    let max_val = density_map.iter().copied().fold(0.0_f64, f64::max);
    if max_val > 0.0 {
        for v in &mut density_map {
            *v = *v / max_val * 255.0;
        }
    }

    let kernel_size = (radius * 2 + 1) as usize;
    let blurred = gaussian_blur(&density_map, width, height, kernel_size);

    let mut output = vec![0u8; width * height * 4];
    for i in 0..(width * height) {
        let intensity = blurred[i];
        if intensity > 15.0 {
            let (cr, cg, cb) = color_for_intensity(intensity / 255.0);
            let idx = i * 4;
            output[idx] = (cr * 255.0) as u8;
            output[idx + 1] = (cg * 255.0) as u8;
            output[idx + 2] = (cb * 255.0) as u8;
            output[idx + 3] = (opacity * intensity).clamp(0.0, 255.0) as u8;
        }
    }

    output
}

#[tauri::command]
pub async fn generate_heatmap(
    contour_centroids: Vec<(f64, f64)>,
    radius: i32,
    opacity: f64,
    state: State<'_, ColorAnalysisState>,
) -> Result<(u32, u32, Vec<u8>), String> {
    let img = state
        .current_image
        .lock()
        .unwrap()
        .clone()
        .ok_or("No image loaded")?;
    let width = img.width() as usize;
    let height = img.height() as usize;
    let output = compute_heatmap_rgba(width, height, &contour_centroids, radius, opacity);
    Ok((width as u32, height as u32, output))
}

fn gaussian_blur(data: &[f64], width: usize, height: usize, kernel_size: usize) -> Vec<f64> {
    let mut result = vec![0.0; width * height];
    let half = kernel_size / 2;
    let sigma = (kernel_size as f64 / 6.0).max(0.5);
    let mut kernel = vec![0.0; kernel_size];
    let mut sum = 0.0;
    for i in 0..kernel_size {
        let x = i as f64 - half as f64;
        kernel[i] = (-x * x / (2.0 * sigma * sigma)).exp();
        sum += kernel[i];
    }
    for k in &mut kernel {
        *k /= sum;
    }

    let mut temp = vec![0.0; width * height];
    for y in 0..height {
        for x in 0..width {
            let mut val = 0.0;
            for k in 0..kernel_size {
                let sx = (x as i32 + k as i32 - half as i32)
                    .max(0)
                    .min(width as i32 - 1) as usize;
                val += data[y * width + sx] * kernel[k];
            }
            temp[y * width + x] = val;
        }
    }

    for y in 0..height {
        for x in 0..width {
            let mut val = 0.0;
            for k in 0..kernel_size {
                let sy = (y as i32 + k as i32 - half as i32)
                    .max(0)
                    .min(height as i32 - 1) as usize;
                val += temp[sy * width + x] * kernel[k];
            }
            result[y * width + x] = val;
        }
    }

    result
}

fn color_for_intensity(intensity: f64) -> (f64, f64, f64) {
    if intensity < 0.25 {
        (0.0, 4.0 * intensity, 1.0)
    } else if intensity < 0.5 {
        (0.0, 1.0, 1.0 - 4.0 * (intensity - 0.25))
    } else if intensity < 0.75 {
        (4.0 * (intensity - 0.5), 1.0, 0.0)
    } else {
        (1.0, 1.0 - 4.0 * (intensity - 0.75), 0.0)
    }
}

#[tauri::command]
pub async fn inpaint_artifact(
    cluster_index: i32,
    state: State<'_, ColorAnalysisState>,
) -> Result<(), String> {
    color_inpaint_clusters(vec![cluster_index], Some(5), state).await?;
    Ok(())
}

#[tauri::command]
pub async fn inpaint_single_contour(
    contour_points: Vec<(i32, i32)>,
    state: State<'_, ColorAnalysisState>,
) -> Result<(), String> {
    let img = state
        .current_image
        .lock()
        .unwrap()
        .clone()
        .ok_or("No image loaded")?;
    let width = img.width() as usize;
    let height = img.height() as usize;

    let mut mask = vec![0u8; width * height];
    for &(x, y) in &contour_points {
        if x >= 0 && x < width as i32 && y >= 0 && y < height as i32 {
            mask[y as usize * width + x as usize] = 255;
        }
    }

    let inpainted = simple_inpaint(&img, &mask, width, height, 5);
    *state.current_image.lock().unwrap() = Some(inpainted);
    save_state(&state, "Single artifact removed");
    Ok(())
}

fn simple_inpaint(
    img: &RgbImage,
    mask: &[u8],
    width: usize,
    height: usize,
    radius: i32,
) -> RgbImage {
    let raw = img.as_raw();
    let mut result = raw.clone();

    for y in 0..height {
        for x in 0..width {
            if mask[y * width + x] == 255 {
                let mut sum_r = 0u64;
                let mut sum_g = 0u64;
                let mut sum_b = 0u64;
                let mut count = 0u64;

                for dy in -radius..=radius {
                    for dx in -radius..=radius {
                        let nx = x as i32 + dx;
                        let ny = y as i32 + dy;
                        if nx >= 0 && nx < width as i32 && ny >= 0 && ny < height as i32 {
                            let n_flat = ny as usize * width + nx as usize;
                            if mask[n_flat] == 0 {
                                let nidx = n_flat * 3;
                                sum_r += raw[nidx] as u64;
                                sum_g += raw[nidx + 1] as u64;
                                sum_b += raw[nidx + 2] as u64;
                                count += 1;
                            }
                        }
                    }
                }

                if count > 0 {
                    let idx = (y * width + x) * 3;
                    result[idx] = (sum_r / count) as u8;
                    result[idx + 1] = (sum_g / count) as u8;
                    result[idx + 2] = (sum_b / count) as u8;
                }
            }
        }
    }

    RgbImage::from_raw(width as u32, height as u32, result).unwrap_or_else(|| img.clone())
}

#[tauri::command]
pub async fn get_image_as_base64(state: State<'_, ColorAnalysisState>) -> Result<String, String> {
    let img = state
        .current_image
        .lock()
        .unwrap()
        .clone()
        .ok_or("No image loaded")?;
    encode_rgb_png_data_url(&img)
}

#[tauri::command]
pub async fn get_quantitative_results(
    cluster_index: i32,
    state: State<'_, ColorAnalysisState>,
) -> Result<QuantitativeResult, String> {
    let assignments = state
        .pixel_cluster_assignments
        .lock()
        .unwrap()
        .clone()
        .ok_or("No analysis done")?;
    let active_total = assignments.iter().filter(|&&a| a >= 0).count().max(1) as f64;
    let count = assignments.iter().filter(|&&a| a == cluster_index).count() as u64;

    Ok(QuantitativeResult {
        pixel_count: count,
        percentage: count as f64 * 100.0 / active_total,
    })
}

#[tauri::command]
pub async fn export_color_csv(results: Vec<DominantColorResult>) -> Result<String, String> {
    let mut wtr = csv::Writer::from_writer(Vec::new());
    wtr.write_record(["Hex", "Percentage", "ClusterIndex", "PixelCount"])
        .map_err(|e| e.to_string())?;
    for r in &results {
        wtr.write_record([
            r.hex.as_str(),
            &format!("{:.2}", r.percentage),
            &r.cluster_index.to_string(),
            &r.pixel_count.to_string(),
        ])
        .map_err(|e| e.to_string())?;
    }
    let bytes = wtr.into_inner().map_err(|e| e.to_string())?;
    String::from_utf8(bytes).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_kmeans_plusplus_separates_two_colors() {
        let mut raw = Vec::new();
        for i in 0..100 {
            if i < 50 {
                raw.extend_from_slice(&[20, 30, 200]);
            } else {
                raw.extend_from_slice(&[220, 40, 30]);
            }
        }
        let active: Vec<usize> = (0..100).collect();
        let (centroids, assignments, count) = run_kmeans_plusplus(&raw, &active, 2);
        assert_eq!(count, 100);
        assert_eq!(centroids.len(), 2);
        assert_ne!(assignments[0], assignments[99]);
    }

    #[test]
    fn test_stain_deconvolution_masson_3_channels() {
        let stain_vecs = stain_vectors_for_type("Masson's Trichrome").unwrap();
        assert_eq!(stain_vecs.len(), 3);
        let rgb = vec![120u8, 80, 180, 200, 60, 90, 250, 250, 250, 40, 40, 90];
        let deconv = HistologyAnalysis::deconvolve(&rgb, 2, 2, &stain_vecs).unwrap();
        assert_eq!(deconv.len(), 3);
    }

    #[test]
    fn test_compute_channel_quantification_h_score() {
        let od = vec![0.05f32, 0.20, 0.45, 0.80];
        let tissue = vec![true, true, true, true];
        let (_, _, pos_pct, weak, mod_p, strong, h_score, _, _, _) =
            compute_channel_quantification_with_thresholds(&od, &tissue, 0.15, 0.35, 0.60);
        assert!((pos_pct - 75.0).abs() < 1e-5);
        assert!((weak - 25.0).abs() < 1e-5);
        assert!((mod_p - 25.0).abs() < 1e-5);
        assert!((strong - 25.0).abs() < 1e-5);
        assert!((h_score - 150.0).abs() < 1e-5);
    }
}
