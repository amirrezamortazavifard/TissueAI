use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use base64::Engine;
use image::{ImageEncoder, ImageFormat};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::commands::roi::RoiState;
use crate::roi::geometry::{Point2D, RoiShape};
use crate::roi::manager::RoiItem;
use crate::scientific_models::scientific_image::{CalibrationSource, SpatialCalibration};
use crate::tools::segmentation::auto_thresholding::calculate_histogram;
use crate::tools::segmentation::data_models::*;
use crate::tools::segmentation::manual;
use crate::tools::segmentation::morphology;
use crate::tools::segmentation::project_service::SegmentationProjectService;
use crate::tools::segmentation::scale;
use crate::tools::segmentation::smart::{self, SmartSeed};
use crate::tools::segmentation::threshold;

const MAX_MASK_HISTORY: usize = 20;

pub struct LoadedSegImage {
    pub file_path: String,
    pub width: usize,
    pub height: usize,
    pub rgba: Vec<u8>,
    pub gray: Vec<u8>,
    pub sobel_gradient: Mutex<Option<Vec<Vec<f64>>>>,
}

pub struct SegmentationState {
    pub project_service: Mutex<Option<SegmentationProjectService>>,
    pub current_calibration: Arc<Mutex<ScaleCalibrationInfo>>,
    pub current_grid_settings: Mutex<CalibrationGridSettings>,
    pub last_binary_mask: Arc<Mutex<Option<Vec<Vec<bool>>>>>,
    pub last_labeled_mask: Arc<Mutex<Option<Vec<Vec<i32>>>>>,
    pub last_results: Arc<Mutex<Vec<ThresholdResultItem>>>,
    pub undo_masks: Arc<Mutex<Vec<Vec<Vec<bool>>>>>,
    pub redo_masks: Arc<Mutex<Vec<Vec<Vec<bool>>>>>,
    pub loaded_image: Arc<Mutex<Option<Arc<LoadedSegImage>>>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MaskRleSnapshot {
    pub width: usize,
    pub height: usize,
    pub start_val: bool,
    pub runs: Vec<u32>,
}

fn encode_mask_rle(mask: &[Vec<bool>]) -> Option<MaskRleSnapshot> {
    let height = mask.len();
    let width = mask.first().map(|r| r.len()).unwrap_or(0);
    if width == 0 || height == 0 {
        return None;
    }
    let start_val = mask[0][0];
    let mut curr_val = start_val;
    let mut count: u32 = 0;
    let mut runs = Vec::new();
    for row in mask {
        for &cell in row {
            if cell == curr_val {
                count = count.saturating_add(1);
            } else {
                runs.push(count);
                curr_val = cell;
                count = 1;
            }
        }
    }
    if count > 0 {
        runs.push(count);
    }
    Some(MaskRleSnapshot {
        width,
        height,
        start_val,
        runs,
    })
}

fn decode_mask_rle(snap: &MaskRleSnapshot) -> Result<Vec<Vec<bool>>, String> {
    if snap.width == 0 || snap.height == 0 {
        return Err("Empty mask snapshot dimensions".to_string());
    }
    let total = snap.width.saturating_mul(snap.height);
    let mut flat = Vec::with_capacity(total);
    let mut val = snap.start_val;
    for &run in &snap.runs {
        let take = (run as usize).min(total.saturating_sub(flat.len()));
        flat.resize(flat.len() + take, val);
        val = !val;
        if flat.len() >= total {
            break;
        }
    }
    if flat.len() < total {
        flat.resize(total, false);
    }
    Ok(flat.chunks(snap.width).map(|c| c.to_vec()).collect())
}

impl Default for SegmentationState {
    fn default() -> Self {
        Self {
            project_service: Mutex::new(None),
            current_calibration: Arc::new(Mutex::new(ScaleCalibrationInfo::default())),
            current_grid_settings: Mutex::new(CalibrationGridSettings::default()),
            last_binary_mask: Arc::new(Mutex::new(None)),
            last_labeled_mask: Arc::new(Mutex::new(None)),
            last_results: Arc::new(Mutex::new(Vec::new())),
            undo_masks: Arc::new(Mutex::new(Vec::new())),
            redo_masks: Arc::new(Mutex::new(Vec::new())),
            loaded_image: Arc::new(Mutex::new(None)),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SegImageInfo {
    pub file_path: String,
    pub width: u32,
    pub height: u32,
    pub original_width: u32,
    pub original_height: u32,
    pub preview_data_url: String,
    pub format: String,
    pub histogram: Vec<u32>,
    pub mpp_x: f64,
    pub mpp_y: f64,
    pub is_calibrated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SegSampleInfo {
    pub x: u32,
    pub y: u32,
    pub r: u8,
    pub g: u8,
    pub b: u8,
    pub gray: u8,
    pub h: u8,
    pub s: u8,
    pub v: u8,
    pub suggested_hsv: HsvRanges,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SegAnalysisResponse {
    pub results: Vec<ThresholdResultItem>,
    pub overlay_data_url: String,
    pub width: u32,
    pub height: u32,
    pub foreground_pixels: usize,
    pub area_fraction_pct: f64,
    pub total_area_calibrated: f64,
    pub unit_name: String,
    pub computed_threshold: Option<u8>,
    pub processing_time_ms: f64,
    pub can_undo: bool,
    pub can_redo: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SegBoxRect {
    pub x: usize,
    pub y: usize,
    pub width: usize,
    pub height: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SegManualPolygonInput {
    pub name: String,
    pub points: Vec<Point>,
    pub area_text: Option<String>,
}

fn push_undo_snapshot(
    last_binary: &Mutex<Option<Vec<Vec<bool>>>>,
    undo: &Mutex<Vec<Vec<Vec<bool>>>>,
    redo: &Mutex<Vec<Vec<Vec<bool>>>>,
) {
    if let Ok(curr) = last_binary.lock() {
        if let Some(mask) = curr.as_ref() {
            if let Ok(mut u) = undo.lock() {
                u.push(mask.clone());
                if u.len() > MAX_MASK_HISTORY {
                    u.remove(0);
                }
            }
            if let Ok(mut r) = redo.lock() {
                r.clear();
            }
        }
    }
}

fn build_analysis_response(
    analysis: ThresholdAnalysisResult,
    calibration: &ScaleCalibrationInfo,
    overlay_mode: &str,
    highlight_label: Option<i32>,
    computed_threshold: Option<u8>,
    started_at: Instant,
    last_binary_arc: &Mutex<Option<Vec<Vec<bool>>>>,
    last_labeled_arc: &Mutex<Option<Vec<Vec<i32>>>>,
    last_results_arc: &Mutex<Vec<ThresholdResultItem>>,
    undo_arc: &Mutex<Vec<Vec<Vec<bool>>>>,
    redo_arc: &Mutex<Vec<Vec<Vec<bool>>>>,
) -> Result<SegAnalysisResponse, String> {
    let w = analysis.width as usize;
    let h = analysis.height as usize;

    let overlay_data_url = threshold::encode_overlay_png_data_url(
        &analysis.labeled_mask,
        w,
        h,
        highlight_label,
        overlay_mode,
    )?;

    let fg_pixels: usize = analysis.results.iter().map(|r| r.area as usize).sum();
    let total_pixels = (w * h).max(1);
    let area_fraction_pct = (fg_pixels as f64 / total_pixels as f64) * 100.0;
    let total_area_calibrated = scale::pixel_area_to_real(fg_pixels as f64, calibration);

    if let Ok(mut g) = last_binary_arc.lock() {
        *g = Some(analysis.binary_mask);
    }
    if let Ok(mut g) = last_labeled_arc.lock() {
        *g = Some(analysis.labeled_mask);
    }
    if let Ok(mut g) = last_results_arc.lock() {
        *g = analysis.results.clone();
    }

    let can_undo = undo_arc.lock().map(|u| !u.is_empty()).unwrap_or(false);
    let can_redo = redo_arc.lock().map(|r| !r.is_empty()).unwrap_or(false);

    Ok(SegAnalysisResponse {
        results: analysis.results,
        overlay_data_url,
        width: analysis.width,
        height: analysis.height,
        foreground_pixels: fg_pixels,
        area_fraction_pct,
        total_area_calibrated,
        unit_name: calibration.unit_name.clone(),
        computed_threshold,
        processing_time_ms: started_at.elapsed().as_secs_f64() * 1000.0,
        can_undo,
        can_redo,
    })
}

// ===================== CACHED IMAGE & ADVANCED WORKFLOW COMMANDS =====================

#[tauri::command]
pub async fn seg_load_image(
    image_path: String,
    max_preview_dim: Option<u32>,
    preserve_masks: Option<bool>,
    state: State<'_, SegmentationState>,
) -> Result<SegImageInfo, String> {
    let loaded_arc = Arc::clone(&state.loaded_image);
    let cal_arc = Arc::clone(&state.current_calibration);
    let bin_arc = Arc::clone(&state.last_binary_mask);
    let lbl_arc = Arc::clone(&state.last_labeled_mask);
    let res_arc = Arc::clone(&state.last_results);
    let undo_arc = Arc::clone(&state.undo_masks);
    let redo_arc = Arc::clone(&state.redo_masks);
    let keep_masks = preserve_masks.unwrap_or(false);

    tokio::task::spawn_blocking(move || {
        let path = Path::new(&image_path);
        if !path.exists() {
            return Err(format!("Image file not found: {}", image_path));
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();

        let (dyn_img, orig_w, orig_h, mpp_x, mpp_y, is_calibrated, format_label) =
            match image::ImageReader::open(path).and_then(|r| r.with_guessed_format()) {
                Ok(reader) => {
                    let fmt = reader
                        .format()
                        .map(|f| format!("{:?}", f))
                        .unwrap_or_else(|| ext.to_uppercase());
                    match reader.decode() {
                        Ok(img) => {
                            let (ow, oh) = (img.width(), img.height());
                            (img, ow, oh, 0.0, 0.0, false, fmt)
                        }
                        Err(decode_err) => {
                            let wsi =
                                crate::wsi::open_slide_auto(&image_path, 256).map_err(|e| {
                                    format!("Decode error ({}) / WSI error ({})", decode_err, e)
                                })?;
                            let meta = wsi.metadata().clone();
                            let cap = max_preview_dim.unwrap_or(2048).clamp(512, 4096);
                            let thumb_bytes = wsi.get_thumbnail(cap)?;
                            let img = image::load_from_memory(&thumb_bytes)
                                .map_err(|e| format!("Failed to decode thumbnail: {}", e))?;
                            (
                                img,
                                meta.level_0_width,
                                meta.level_0_height,
                                meta.mpp_x,
                                meta.mpp_y,
                                meta.is_calibrated,
                                meta.vendor_format,
                            )
                        }
                    }
                }
                Err(e) => return Err(format!("Failed to open image '{}': {}", image_path, e)),
            };

        let rgba_img = dyn_img.to_rgba8();
        let width = rgba_img.width() as usize;
        let height = rgba_img.height() as usize;
        let rgba = rgba_img.into_raw();
        let gray = manual::rgba_to_grayscale(&rgba, width, height);
        let hist = calculate_histogram(&gray).to_vec();

        // Encode preview (PNG for crispness; resize preview only if huge > 4096)
        let cap = max_preview_dim.unwrap_or(4096).clamp(512, 8192);
        let preview_img = if dyn_img.width() > cap || dyn_img.height() > cap {
            dyn_img.resize(cap, cap, image::imageops::FilterType::Triangle)
        } else {
            dyn_img
        };

        let mut buf = Vec::new();
        let mut cursor = Cursor::new(&mut buf);
        let use_jpeg = preview_img.width() > 2048 || preview_img.height() > 2048;
        let mime = if use_jpeg {
            preview_img
                .to_rgb8()
                .write_to(&mut cursor, ImageFormat::Jpeg)
                .map_err(|e| format!("Failed to encode JPEG preview: {}", e))?;
            "image/jpeg"
        } else {
            preview_img
                .write_to(&mut cursor, ImageFormat::Png)
                .map_err(|e| format!("Failed to encode PNG preview: {}", e))?;
            "image/png"
        };
        let b64 = base64::engine::general_purpose::STANDARD.encode(&buf);

        if is_calibrated && mpp_x > 0.0 {
            if let Ok(mut cal) = cal_arc.lock() {
                *cal = ScaleCalibrationInfo {
                    pixels_per_unit: 1.0 / mpp_x,
                    unit_name: "um".to_string(),
                };
            }
        }

        if let Ok(mut g) = loaded_arc.lock() {
            *g = Some(Arc::new(LoadedSegImage {
                file_path: image_path.clone(),
                width,
                height,
                rgba,
                gray,
                sobel_gradient: Mutex::new(None),
            }));
        }

        let dims_match = bin_arc
            .lock()
            .ok()
            .and_then(|g| g.as_ref().map(|m| m.len() == height && m.first().map(|r| r.len()).unwrap_or(0) == width))
            .unwrap_or(false);

        if !(keep_masks && dims_match) {
            if let Ok(mut g) = bin_arc.lock() {
                *g = None;
            }
            if let Ok(mut g) = lbl_arc.lock() {
                *g = None;
            }
            if let Ok(mut g) = res_arc.lock() {
                g.clear();
            }
            if let Ok(mut g) = undo_arc.lock() {
                g.clear();
            }
            if let Ok(mut g) = redo_arc.lock() {
                g.clear();
            }
        }

        Ok(SegImageInfo {
            file_path: image_path,
            width: width as u32,
            height: height as u32,
            original_width: orig_w,
            original_height: orig_h,
            preview_data_url: format!("data:{};base64,{}", mime, b64),
            format: format_label,
            histogram: hist,
            mpp_x,
            mpp_y,
            is_calibrated,
        })
    })
    .await
    .map_err(|e| format!("Image load task failed: {}", e))?
}

#[tauri::command]
pub fn seg_sample_hsv_at(
    x: u32,
    y: u32,
    radius: Option<u32>,
    state: State<'_, SegmentationState>,
) -> Result<SegSampleInfo, String> {
    let guard = state.loaded_image.lock().map_err(|e| e.to_string())?;
    let img = guard.as_ref().ok_or("No image loaded in Segmentation")?;
    if img.width == 0 || img.height == 0 {
        return Err("Empty image".to_string());
    }

    let cx = (x as usize).min(img.width - 1);
    let cy = (y as usize).min(img.height - 1);
    let rad = radius.unwrap_or(2).min(12) as i32;

    let mut h_vals = Vec::new();
    let mut s_vals = Vec::new();
    let mut v_vals = Vec::new();
    let mut r_sum = 0u64;
    let mut g_sum = 0u64;
    let mut b_sum = 0u64;
    let mut cnt = 0u64;

    for dy in -rad..=rad {
        for dx in -rad..=rad {
            let nx = cx as i32 + dx;
            let ny = cy as i32 + dy;
            if nx >= 0 && nx < img.width as i32 && ny >= 0 && ny < img.height as i32 {
                let idx = (ny as usize * img.width + nx as usize) * 4;
                let r = img.rgba[idx];
                let g = img.rgba[idx + 1];
                let b = img.rgba[idx + 2];
                let (h, s, v) = threshold::rgb_to_hsv(r, g, b);
                h_vals.push(h);
                s_vals.push(s);
                v_vals.push(v);
                r_sum += r as u64;
                g_sum += g as u64;
                b_sum += b as u64;
                cnt += 1;
            }
        }
    }

    let r = (r_sum / cnt.max(1)) as u8;
    let g = (g_sum / cnt.max(1)) as u8;
    let b = (b_sum / cnt.max(1)) as u8;
    let (h, s, v) = threshold::rgb_to_hsv(r, g, b);
    let gray = (0.299 * r as f64 + 0.587 * g as f64 + 0.114 * b as f64).round() as u8;

    let h_min = h_vals.iter().copied().min().unwrap_or(h).saturating_sub(14);
    let h_max = (h_vals.iter().copied().max().unwrap_or(h).saturating_add(14)).min(179);
    let s_min = s_vals.iter().copied().min().unwrap_or(s).saturating_sub(35);
    let s_max = s_vals.iter().copied().max().unwrap_or(s).saturating_add(35);
    let v_min = v_vals.iter().copied().min().unwrap_or(v).saturating_sub(40);
    let v_max = v_vals.iter().copied().max().unwrap_or(v).saturating_add(40);

    Ok(SegSampleInfo {
        x: cx as u32,
        y: cy as u32,
        r,
        g,
        b,
        gray,
        h,
        s,
        v,
        suggested_hsv: HsvRanges {
            h_min,
            h_max,
            s_min,
            s_max,
            v_min,
            v_max,
        },
    })
}

#[tauri::command]
pub async fn seg_apply_auto_threshold(
    method: AutoThresholdMethod,
    invert: bool,
    min_object_size: usize,
    overlay_mode: Option<String>,
    state: State<'_, SegmentationState>,
) -> Result<SegAnalysisResponse, String> {
    let loaded_arc = Arc::clone(&state.loaded_image);
    let cal_arc = Arc::clone(&state.current_calibration);
    let bin_arc = Arc::clone(&state.last_binary_mask);
    let lbl_arc = Arc::clone(&state.last_labeled_mask);
    let res_arc = Arc::clone(&state.last_results);
    let undo_arc = Arc::clone(&state.undo_masks);
    let redo_arc = Arc::clone(&state.redo_masks);
    let mode_str = overlay_mode.unwrap_or_else(|| "fill_outline".to_string());

    tokio::task::spawn_blocking(move || {
        let start = Instant::now();
        let img_arc = {
            let guard = loaded_arc.lock().map_err(|e| e.to_string())?;
            guard
                .as_ref()
                .cloned()
                .ok_or("No image loaded in Segmentation")?
        };
        let calibration = cal_arc.lock().map_err(|e| e.to_string())?.clone();

        push_undo_snapshot(&bin_arc, &undo_arc, &redo_arc);

        let (analysis, thresh) = threshold::apply_auto_threshold_with_invert(
            &img_arc.rgba,
            img_arc.width,
            img_arc.height,
            &method,
            invert,
            min_object_size.max(1),
            &calibration,
        );

        build_analysis_response(
            analysis,
            &calibration,
            &mode_str,
            None,
            Some(thresh),
            start,
            &bin_arc,
            &lbl_arc,
            &res_arc,
            &undo_arc,
            &redo_arc,
        )
    })
    .await
    .map_err(|e| format!("Auto threshold task failed: {}", e))?
}

#[tauri::command]
pub async fn seg_apply_manual_threshold(
    hsv_ranges: HsvRanges,
    is_grayscale_mode: bool,
    grayscale_min: u8,
    grayscale_max: u8,
    invert: bool,
    min_object_size: usize,
    overlay_mode: Option<String>,
    push_history: Option<bool>,
    state: State<'_, SegmentationState>,
) -> Result<SegAnalysisResponse, String> {
    let loaded_arc = Arc::clone(&state.loaded_image);
    let cal_arc = Arc::clone(&state.current_calibration);
    let bin_arc = Arc::clone(&state.last_binary_mask);
    let lbl_arc = Arc::clone(&state.last_labeled_mask);
    let res_arc = Arc::clone(&state.last_results);
    let undo_arc = Arc::clone(&state.undo_masks);
    let redo_arc = Arc::clone(&state.redo_masks);
    let mode_str = overlay_mode.unwrap_or_else(|| "fill_outline".to_string());
    let record_undo = push_history.unwrap_or(true);

    tokio::task::spawn_blocking(move || {
        let start = Instant::now();
        let img_arc = {
            let guard = loaded_arc.lock().map_err(|e| e.to_string())?;
            guard
                .as_ref()
                .cloned()
                .ok_or("No image loaded in Segmentation")?
        };
        let calibration = cal_arc.lock().map_err(|e| e.to_string())?.clone();

        if record_undo {
            push_undo_snapshot(&bin_arc, &undo_arc, &redo_arc);
        }

        let analysis = threshold::perform_threshold_analysis_with_invert(
            &img_arc.rgba,
            img_arc.width,
            img_arc.height,
            &hsv_ranges,
            is_grayscale_mode,
            Some((grayscale_min, grayscale_max)),
            invert,
            min_object_size.max(1),
            &calibration,
        );

        build_analysis_response(
            analysis,
            &calibration,
            &mode_str,
            None,
            None,
            start,
            &bin_arc,
            &lbl_arc,
            &res_arc,
            &undo_arc,
            &redo_arc,
        )
    })
    .await
    .map_err(|e| format!("Manual threshold task failed: {}", e))?
}

#[tauri::command]
pub async fn seg_apply_morphology(
    operation: String,
    min_object_size: usize,
    seed_distance: Option<f32>,
    overlay_mode: Option<String>,
    state: State<'_, SegmentationState>,
) -> Result<SegAnalysisResponse, String> {
    let cal_arc = Arc::clone(&state.current_calibration);
    let bin_arc = Arc::clone(&state.last_binary_mask);
    let lbl_arc = Arc::clone(&state.last_labeled_mask);
    let res_arc = Arc::clone(&state.last_results);
    let undo_arc = Arc::clone(&state.undo_masks);
    let redo_arc = Arc::clone(&state.redo_masks);
    let mode_str = overlay_mode.unwrap_or_else(|| "fill_outline".to_string());

    tokio::task::spawn_blocking(move || {
        let start = Instant::now();
        let old_mask = {
            let g = bin_arc.lock().map_err(|e| e.to_string())?;
            g.as_ref().cloned().ok_or_else(|| {
                "No active mask available. Run Threshold or Smart AI first.".to_string()
            })?
        };
        let height = old_mask.len();
        let width = old_mask.first().map(|r| r.len()).unwrap_or(0);
        if width == 0 || height == 0 {
            return Err("Active mask is empty".to_string());
        }

        let calibration = cal_arc.lock().map_err(|e| e.to_string())?.clone();
        push_undo_snapshot(&bin_arc, &undo_arc, &redo_arc);

        let min_sz = min_object_size.max(1);
        let analysis = match operation.to_lowercase().as_str() {
            "erode" => {
                let m = morphology::erode(&old_mask, width, height);
                threshold::analyze_binary_mask(&m, width, height, min_sz, &calibration)
            }
            "dilate" => {
                let m = morphology::dilate(&old_mask, width, height);
                threshold::analyze_binary_mask(&m, width, height, min_sz, &calibration)
            }
            "open" => {
                let m = morphology::open(&old_mask, width, height);
                threshold::analyze_binary_mask(&m, width, height, min_sz, &calibration)
            }
            "close" => {
                let m = morphology::close(&old_mask, width, height);
                threshold::analyze_binary_mask(&m, width, height, min_sz, &calibration)
            }
            "fillholes" | "fill_holes" => {
                let m = threshold::fill_holes(&old_mask, width, height);
                threshold::analyze_binary_mask(&m, width, height, min_sz, &calibration)
            }
            "clearborder" | "clear_border" => {
                let labeled = {
                    let g = lbl_arc.lock().map_err(|e| e.to_string())?;
                    g.clone()
                };
                let m = if let Some(lbl) = labeled {
                    threshold::clear_border_objects(&lbl, &old_mask, width, height)
                } else {
                    let pre = threshold::analyze_binary_mask(
                        &old_mask,
                        width,
                        height,
                        min_sz,
                        &calibration,
                    );
                    threshold::clear_border_objects(&pre.labeled_mask, &old_mask, width, height)
                };
                threshold::analyze_binary_mask(&m, width, height, min_sz, &calibration)
            }
            "watershed" | "watershed_split" => {
                let seed_dist = seed_distance.unwrap_or(4.0).clamp(1.0, 40.0);
                threshold::watershed_split_mask(
                    &old_mask,
                    width,
                    height,
                    seed_dist,
                    min_sz,
                    &calibration,
                )
            }
            other => return Err(format!("Unsupported morphology operation: {}", other)),
        };

        build_analysis_response(
            analysis,
            &calibration,
            &mode_str,
            None,
            None,
            start,
            &bin_arc,
            &lbl_arc,
            &res_arc,
            &undo_arc,
            &redo_arc,
        )
    })
    .await
    .map_err(|e| format!("Morphology task failed: {}", e))?
}

#[tauri::command]
pub async fn seg_undo_mask(
    min_object_size: usize,
    overlay_mode: Option<String>,
    state: State<'_, SegmentationState>,
) -> Result<SegAnalysisResponse, String> {
    let cal_arc = Arc::clone(&state.current_calibration);
    let bin_arc = Arc::clone(&state.last_binary_mask);
    let lbl_arc = Arc::clone(&state.last_labeled_mask);
    let res_arc = Arc::clone(&state.last_results);
    let undo_arc = Arc::clone(&state.undo_masks);
    let redo_arc = Arc::clone(&state.redo_masks);
    let mode_str = overlay_mode.unwrap_or_else(|| "fill_outline".to_string());

    tokio::task::spawn_blocking(move || {
        let start = Instant::now();
        let prev_mask = {
            let mut u = undo_arc.lock().map_err(|e| e.to_string())?;
            u.pop().ok_or_else(|| "Nothing to undo".to_string())?
        };

        if let Ok(curr) = bin_arc.lock() {
            if let Some(m) = curr.as_ref() {
                if let Ok(mut r) = redo_arc.lock() {
                    r.push(m.clone());
                }
            }
        }

        let height = prev_mask.len();
        let width = prev_mask.first().map(|r| r.len()).unwrap_or(0);
        let calibration = cal_arc.lock().map_err(|e| e.to_string())?.clone();
        let analysis = threshold::analyze_binary_mask(
            &prev_mask,
            width,
            height,
            min_object_size.max(1),
            &calibration,
        );

        build_analysis_response(
            analysis,
            &calibration,
            &mode_str,
            None,
            None,
            start,
            &bin_arc,
            &lbl_arc,
            &res_arc,
            &undo_arc,
            &redo_arc,
        )
    })
    .await
    .map_err(|e| format!("Undo mask task failed: {}", e))?
}

#[tauri::command]
pub async fn seg_redo_mask(
    min_object_size: usize,
    overlay_mode: Option<String>,
    state: State<'_, SegmentationState>,
) -> Result<SegAnalysisResponse, String> {
    let cal_arc = Arc::clone(&state.current_calibration);
    let bin_arc = Arc::clone(&state.last_binary_mask);
    let lbl_arc = Arc::clone(&state.last_labeled_mask);
    let res_arc = Arc::clone(&state.last_results);
    let undo_arc = Arc::clone(&state.undo_masks);
    let redo_arc = Arc::clone(&state.redo_masks);
    let mode_str = overlay_mode.unwrap_or_else(|| "fill_outline".to_string());

    tokio::task::spawn_blocking(move || {
        let start = Instant::now();
        let next_mask = {
            let mut r = redo_arc.lock().map_err(|e| e.to_string())?;
            r.pop().ok_or_else(|| "Nothing to redo".to_string())?
        };

        if let Ok(curr) = bin_arc.lock() {
            if let Some(m) = curr.as_ref() {
                if let Ok(mut u) = undo_arc.lock() {
                    u.push(m.clone());
                }
            }
        }

        let height = next_mask.len();
        let width = next_mask.first().map(|r| r.len()).unwrap_or(0);
        let calibration = cal_arc.lock().map_err(|e| e.to_string())?.clone();
        let analysis = threshold::analyze_binary_mask(
            &next_mask,
            width,
            height,
            min_object_size.max(1),
            &calibration,
        );

        build_analysis_response(
            analysis,
            &calibration,
            &mode_str,
            None,
            None,
            start,
            &bin_arc,
            &lbl_arc,
            &res_arc,
            &undo_arc,
            &redo_arc,
        )
    })
    .await
    .map_err(|e| format!("Redo mask task failed: {}", e))?
}

#[tauri::command]
pub async fn seg_render_overlay(
    highlight_label: Option<i32>,
    overlay_mode: Option<String>,
    state: State<'_, SegmentationState>,
) -> Result<String, String> {
    let lbl_arc = Arc::clone(&state.last_labeled_mask);
    let mode_str = overlay_mode.unwrap_or_else(|| "fill_outline".to_string());

    tokio::task::spawn_blocking(move || {
        let guard = lbl_arc.lock().map_err(|e| e.to_string())?;
        let labeled = guard.as_ref().ok_or("No labeled mask available")?;
        let height = labeled.len();
        let width = labeled.first().map(|r| r.len()).unwrap_or(0);
        threshold::encode_overlay_png_data_url(
            labeled,
            width,
            height,
            highlight_label,
            &mode_str,
        )
    })
    .await
    .map_err(|e| format!("Render overlay task failed: {}", e))?
}

#[tauri::command]
pub fn seg_pick_object_at(
    x: u32,
    y: u32,
    state: State<'_, SegmentationState>,
) -> Result<Option<i32>, String> {
    let guard = state.last_labeled_mask.lock().map_err(|e| e.to_string())?;
    let Some(labeled) = guard.as_ref() else {
        return Ok(None);
    };
    let uy = y as usize;
    let ux = x as usize;
    if uy < labeled.len() && ux < labeled[uy].len() {
        let lbl = labeled[uy][ux];
        return Ok(if lbl > 0 { Some(lbl) } else { None });
    }
    Ok(None)
}

#[tauri::command]
pub async fn seg_remove_object(
    label: i32,
    min_object_size: usize,
    overlay_mode: Option<String>,
    state: State<'_, SegmentationState>,
) -> Result<SegAnalysisResponse, String> {
    let cal_arc = Arc::clone(&state.current_calibration);
    let bin_arc = Arc::clone(&state.last_binary_mask);
    let lbl_arc = Arc::clone(&state.last_labeled_mask);
    let res_arc = Arc::clone(&state.last_results);
    let undo_arc = Arc::clone(&state.undo_masks);
    let redo_arc = Arc::clone(&state.redo_masks);
    let mode_str = overlay_mode.unwrap_or_else(|| "fill_outline".to_string());

    tokio::task::spawn_blocking(move || {
        let start = Instant::now();
        let mut binary = bin_arc
            .lock()
            .map_err(|e| e.to_string())?
            .as_ref()
            .cloned()
            .ok_or("No active binary mask")?;
        let labeled = lbl_arc
            .lock()
            .map_err(|e| e.to_string())?
            .as_ref()
            .cloned()
            .ok_or("No active labeled mask")?;

        push_undo_snapshot(&bin_arc, &undo_arc, &redo_arc);

        let height = binary.len();
        let width = binary.first().map(|r| r.len()).unwrap_or(0);
        for y in 0..height {
            for x in 0..width {
                if labeled[y][x] == label {
                    binary[y][x] = false;
                }
            }
        }

        let calibration = cal_arc.lock().map_err(|e| e.to_string())?.clone();
        let analysis = threshold::analyze_binary_mask(
            &binary,
            width,
            height,
            min_object_size.max(1),
            &calibration,
        );

        build_analysis_response(
            analysis,
            &calibration,
            &mode_str,
            None,
            None,
            start,
            &bin_arc,
            &lbl_arc,
            &res_arc,
            &undo_arc,
            &redo_arc,
        )
    })
    .await
    .map_err(|e| format!("Remove object task failed: {}", e))?
}

#[tauri::command]
pub async fn seg_smart_segment(
    mode: String,
    seeds: Vec<SmartSeed>,
    box_rect: Option<SegBoxRect>,
    tolerance: f32,
    smooth: bool,
    min_object_size: usize,
    overlay_mode: Option<String>,
    state: State<'_, SegmentationState>,
) -> Result<SegAnalysisResponse, String> {
    let loaded_arc = Arc::clone(&state.loaded_image);
    let cal_arc = Arc::clone(&state.current_calibration);
    let bin_arc = Arc::clone(&state.last_binary_mask);
    let lbl_arc = Arc::clone(&state.last_labeled_mask);
    let res_arc = Arc::clone(&state.last_results);
    let undo_arc = Arc::clone(&state.undo_masks);
    let redo_arc = Arc::clone(&state.redo_masks);
    let mode_str = overlay_mode.unwrap_or_else(|| "fill_outline".to_string());

    tokio::task::spawn_blocking(move || {
        let start = Instant::now();
        let img_arc = {
            let guard = loaded_arc.lock().map_err(|e| e.to_string())?;
            guard
                .as_ref()
                .cloned()
                .ok_or("No image loaded in Segmentation")?
        };
        let calibration = cal_arc.lock().map_err(|e| e.to_string())?.clone();

        push_undo_snapshot(&bin_arc, &undo_arc, &redo_arc);

        let mask = if mode == "box" {
            let rect = box_rect.ok_or("Box coordinates required for Box Smart mode")?;
            smart::segment_box_region(
                &img_arc.rgba,
                img_arc.width,
                img_arc.height,
                rect.x,
                rect.y,
                rect.width,
                rect.height,
                tolerance,
                smooth,
            )
        } else {
            smart::region_grow_seeded(
                &img_arc.rgba,
                img_arc.width,
                img_arc.height,
                &seeds,
                tolerance,
                smooth,
            )
        };

        let analysis = threshold::analyze_binary_mask(
            &mask,
            img_arc.width,
            img_arc.height,
            min_object_size.max(1),
            &calibration,
        );

        build_analysis_response(
            analysis,
            &calibration,
            &mode_str,
            None,
            None,
            start,
            &bin_arc,
            &lbl_arc,
            &res_arc,
            &undo_arc,
            &redo_arc,
        )
    })
    .await
    .map_err(|e| format!("Smart segmentation task failed: {}", e))?
}

#[tauri::command]
pub fn seg_clear_mask(state: State<'_, SegmentationState>) -> Result<(), String> {
    push_undo_snapshot(
        &state.last_binary_mask,
        &state.undo_masks,
        &state.redo_masks,
    );
    if let Ok(mut g) = state.last_binary_mask.lock() {
        *g = None;
    }
    if let Ok(mut g) = state.last_labeled_mask.lock() {
        *g = None;
    }
    if let Ok(mut g) = state.last_results.lock() {
        g.clear();
    }
    Ok(())
}

#[tauri::command]
pub fn seg_find_edge_near_cached(
    center_x: f64,
    center_y: f64,
    radius: f64,
    state: State<'_, SegmentationState>,
) -> Result<Point, String> {
    let img_arc = {
        let guard = state.loaded_image.lock().map_err(|e| e.to_string())?;
        guard
            .as_ref()
            .cloned()
            .ok_or("No image loaded in Segmentation")?
    };
    let mut grad_guard = img_arc.sobel_gradient.lock().map_err(|e| e.to_string())?;
    if grad_guard.is_none() {
        *grad_guard = Some(manual::compute_sobel_gradient(
            &img_arc.gray,
            img_arc.width,
            img_arc.height,
        ));
    }
    let grad = grad_guard.as_ref().unwrap();
    Ok(manual::find_strongest_edge(
        grad,
        center_x,
        center_y,
        radius,
        img_arc.width,
        img_arc.height,
    ))
}

#[tauri::command]
pub async fn seg_export_results(
    format: String,
    save_path: String,
    image_name: String,
    overlay_mode: Option<String>,
    state: State<'_, SegmentationState>,
) -> Result<String, String> {
    let loaded_arc = Arc::clone(&state.loaded_image);
    let cal_arc = Arc::clone(&state.current_calibration);
    let bin_arc = Arc::clone(&state.last_binary_mask);
    let lbl_arc = Arc::clone(&state.last_labeled_mask);
    let res_arc = Arc::clone(&state.last_results);

    tokio::task::spawn_blocking(move || {
        let results = res_arc.lock().map_err(|e| e.to_string())?.clone();
        let cal = cal_arc.lock().map_err(|e| e.to_string())?.clone();

        match format.to_lowercase().as_str() {
            "csv" => {
                SegmentationProjectService::export_threshold_csv(
                    &results,
                    &save_path,
                    &image_name,
                    &cal.unit_name,
                )?;
                Ok(save_path)
            }
            "json" => {
                let payload = serde_json::json!({
                    "image_name": image_name,
                    "calibration": cal,
                    "object_count": results.len(),
                    "objects": results,
                });
                let text = serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())?;
                std::fs::write(&save_path, text).map_err(|e| e.to_string())?;
                Ok(save_path)
            }
            "geojson" => {
                let labeled_opt = lbl_arc.lock().ok().and_then(|g| g.clone());
                let features: Vec<_> = results
                    .iter()
                    .map(|r| {
                        let contour = labeled_opt.as_ref().map(|labeled| {
                            threshold::extract_object_contour_polygon(
                                labeled,
                                r.label as i32,
                                r.bounding_x,
                                r.bounding_y,
                                r.bounding_width,
                                r.bounding_height,
                                96,
                            )
                        });
                        let coords = if let Some(pts) = contour.filter(|c| c.len() >= 3) {
                            let mut ring: Vec<[f64; 2]> = pts.into_iter().map(|(x, y)| [x, y]).collect();
                            if let Some(&first) = ring.first() {
                                ring.push(first);
                            }
                            ring
                        } else {
                            let x1 = r.bounding_x as f64;
                            let y1 = r.bounding_y as f64;
                            let x2 = x1 + r.bounding_width as f64;
                            let y2 = y1 + r.bounding_height as f64;
                            vec![[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]]
                        };
                        serde_json::json!({
                            "type": "Feature",
                            "id": r.display_index,
                            "geometry": {
                                "type": "Polygon",
                                "coordinates": [coords]
                            },
                            "properties": {
                                "objectType": "annotation",
                                "classification": { "name": r.label },
                                "label": r.label,
                                "area_px": r.area,
                                "calculated_area": r.calculated_area_with_unit,
                                "perimeter_px": r.perimeter,
                                "circularity": r.circularity,
                                "centroid": [r.centroid_x, r.centroid_y]
                            }
                        })
                    })
                    .collect();
                let fc = serde_json::json!({ "type": "FeatureCollection", "features": features });
                std::fs::write(
                    &save_path,
                    serde_json::to_string_pretty(&fc).map_err(|e| e.to_string())?,
                )
                .map_err(|e| e.to_string())?;
                Ok(save_path)
            }
            "binary_mask_png" => {
                let guard = bin_arc.lock().map_err(|e| e.to_string())?;
                let binary = guard.as_ref().ok_or("No active binary mask")?;
                let h = binary.len();
                let w = binary.first().map(|r| r.len()).unwrap_or(0);
                let mut raw = vec![0u8; w * h];
                for y in 0..h {
                    for x in 0..w {
                        raw[y * w + x] = if binary[y][x] { 255 } else { 0 };
                    }
                }
                let mut buf = Vec::new();
                let encoder = image::codecs::png::PngEncoder::new(&mut buf);
                encoder
                    .write_image(&raw, w as u32, h as u32, image::ExtendedColorType::L8)
                    .map_err(|e| e.to_string())?;
                std::fs::write(&save_path, buf).map_err(|e| e.to_string())?;
                Ok(save_path)
            }
            "labeled_mask_png" => {
                let guard = lbl_arc.lock().map_err(|e| e.to_string())?;
                let labeled = guard.as_ref().ok_or("No active labeled mask")?;
                let h = labeled.len();
                let w = labeled.first().map(|r| r.len()).unwrap_or(0);
                let mut raw = Vec::with_capacity(w * h * 2);
                for y in 0..h {
                    for x in 0..w {
                        let val = labeled[y][x].max(0).min(65535) as u16;
                        raw.extend_from_slice(&val.to_be_bytes());
                    }
                }
                let mut buf = Vec::new();
                let encoder = image::codecs::png::PngEncoder::new(&mut buf);
                encoder
                    .write_image(&raw, w as u32, h as u32, image::ExtendedColorType::L16)
                    .map_err(|e| e.to_string())?;
                std::fs::write(&save_path, buf).map_err(|e| e.to_string())?;
                Ok(save_path)
            }
            "overlay_png" => {
                let img_arc = {
                    let img_guard = loaded_arc.lock().map_err(|e| e.to_string())?;
                    img_guard.as_ref().cloned().ok_or("No image loaded")?
                };
                let lbl_guard = lbl_arc.lock().map_err(|e| e.to_string())?;
                let labeled = lbl_guard.as_ref().ok_or("No active labeled mask")?;
                let overlay = threshold::build_overlay_rgba(
                    labeled,
                    img_arc.width,
                    img_arc.height,
                    None,
                    &overlay_mode.unwrap_or_else(|| "fill_outline".to_string()),
                );
                let mut composited = img_arc.rgba.clone();
                for i in 0..(img_arc.width * img_arc.height) {
                    let p = i * 4;
                    let a = overlay[p + 3] as f32 / 255.0;
                    if a > 0.0 {
                        composited[p] = ((overlay[p] as f32 * a) + (composited[p] as f32 * (1.0 - a)))
                            .round() as u8;
                        composited[p + 1] = ((overlay[p + 1] as f32 * a)
                            + (composited[p + 1] as f32 * (1.0 - a)))
                            .round() as u8;
                        composited[p + 2] = ((overlay[p + 2] as f32 * a)
                            + (composited[p + 2] as f32 * (1.0 - a)))
                            .round() as u8;
                    }
                }
                let mut buf = Vec::new();
                let encoder = image::codecs::png::PngEncoder::new(&mut buf);
                encoder
                    .write_image(
                        &composited,
                        img_arc.width as u32,
                        img_arc.height as u32,
                        image::ExtendedColorType::Rgba8,
                    )
                    .map_err(|e| e.to_string())?;
                std::fs::write(&save_path, buf).map_err(|e| e.to_string())?;
                Ok(save_path)
            }
            other => Err(format!("Unsupported segmentation export format: {}", other)),
        }
    })
    .await
    .map_err(|e| format!("Export segmentation task failed: {}", e))?
}

#[tauri::command]
pub fn seg_export_manual_csv(
    polygons: Vec<SegManualPolygonInput>,
    save_path: String,
) -> Result<String, String> {
    let mut wtr = csv::Writer::from_path(&save_path).map_err(|e| e.to_string())?;
    wtr.write_record(["Index", "Name", "Vertices", "Area"])
        .map_err(|e| e.to_string())?;
    for (idx, poly) in polygons.iter().enumerate() {
        wtr.write_record([
            &(idx + 1).to_string(),
            poly.name.as_str(),
            &poly.points.len().to_string(),
            poly.area_text.as_deref().unwrap_or(""),
        ])
        .map_err(|e| e.to_string())?;
    }
    wtr.flush().map_err(|e| e.to_string())?;
    Ok(save_path)
}

#[tauri::command]
pub fn seg_send_to_rois(
    mode: String,
    manual_polygons: Option<Vec<SegManualPolygonInput>>,
    slide_id: Option<String>,
    state: State<'_, SegmentationState>,
    roi_state: State<'_, RoiState>,
) -> Result<usize, String> {
    let cal = state
        .current_calibration
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    let img_path = state
        .loaded_image
        .lock()
        .ok()
        .and_then(|g| g.as_ref().map(|i| i.file_path.clone()));

    let resolved_slide = slide_id.filter(|s| !s.trim().is_empty()).or_else(|| {
        img_path.as_deref().and_then(|p| {
            Path::new(p)
                .file_name()
                .and_then(|n| n.to_str())
                .map(|s| s.to_string())
        })
    });

    let spatial_cal = if cal.pixels_per_unit > 0.0 && cal.unit_name != "px" {
        let px_size = 1.0 / cal.pixels_per_unit;
        Some(SpatialCalibration {
            pixel_size_x: px_size,
            pixel_size_y: px_size,
            pixel_size_z: 1.0,
            time_interval: None,
            unit_name: cal.unit_name.clone(),
            source: CalibrationSource::UserDefined,
            origin_x: 0.0,
            origin_y: 0.0,
            is_calibrated: true,
        })
    } else {
        None
    };

    let mut count = 0usize;
    if mode == "manual" {
        for poly in manual_polygons.unwrap_or_default() {
            if poly.points.len() < 3 {
                continue;
            }
            let item = RoiItem {
                id: String::new(),
                name: poly.name,
                shape: RoiShape::Polygon {
                    points: poly
                        .points
                        .into_iter()
                        .map(|p| Point2D { x: p.x, y: p.y })
                        .collect(),
                },
                color: "#5BA8F5".to_string(),
                group_name: "Manual Segmentation".to_string(),
                slide_id: resolved_slide.clone(),
                parent_id: None,
                class_id: None,
                class_name: Some("Manual ROI".to_string()),
                is_visible: true,
                is_locked: false,
                tags: vec!["segmentation".to_string(), "manual".to_string()],
                notes: poly.area_text,
                measurements: None,
            };
            roi_state.manager.add(item, spatial_cal.as_ref());
            count += 1;
        }
        return Ok(count);
    }

    let results = state
        .last_results
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    let labeled_opt = state
        .last_labeled_mask
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    let palette = [
        "#32D5E8", "#20C997", "#F5B942", "#F16B75", "#A78BFA", "#579DFF",
    ];
    for (idx, obj) in results.iter().enumerate() {
        let shape = labeled_opt
            .as_ref()
            .map(|labeled| {
                threshold::extract_object_contour_polygon(
                    labeled,
                    obj.label as i32,
                    obj.bounding_x,
                    obj.bounding_y,
                    obj.bounding_width,
                    obj.bounding_height,
                    64,
                )
            })
            .filter(|pts| pts.len() >= 3)
            .map(|pts| RoiShape::Polygon {
                points: pts.into_iter().map(|(x, y)| Point2D { x, y }).collect(),
            })
            .unwrap_or_else(|| RoiShape::Rectangle {
                x: obj.bounding_x.max(0) as f64,
                y: obj.bounding_y.max(0) as f64,
                width: obj.bounding_width.max(1) as f64,
                height: obj.bounding_height.max(1) as f64,
            });
        let item = RoiItem {
            id: String::new(),
            name: format!("Seg #{}", obj.display_index),
            shape,
            color: palette[idx % palette.len()].to_string(),
            group_name: format!("Segmentation ({})", mode),
            slide_id: resolved_slide.clone(),
            parent_id: None,
            class_id: Some(obj.label.to_string()),
            class_name: Some("Segmented Object".to_string()),
            is_visible: true,
            is_locked: false,
            tags: vec!["segmentation".to_string(), mode.clone()],
            notes: Some(format!(
                "Area: {}, Circularity: {:.3}",
                obj.calculated_area_with_unit, obj.circularity
            )),
            measurements: None,
        };
        roi_state.manager.add(item, spatial_cal.as_ref());
        count += 1;
    }

    Ok(count)
}

// ===================== SCALE COMMANDS =====================

#[tauri::command]
pub fn calculate_scale_calibration(
    start_x: f64,
    start_y: f64,
    end_x: f64,
    end_y: f64,
    known_value: f64,
    unit: String,
    state: State<'_, SegmentationState>,
) -> Result<ScaleCalibrationInfo, String> {
    let p1 = Point {
        x: start_x,
        y: start_y,
    };
    let p2 = Point { x: end_x, y: end_y };
    let cal = scale::calculate_calibration(&p1, &p2, known_value, &unit);
    *state
        .current_calibration
        .lock()
        .map_err(|e| e.to_string())? = cal.clone();
    Ok(cal)
}

#[tauri::command]
pub fn get_calibration_grid_data(
    settings: CalibrationGridSettings,
    image_width: f64,
    image_height: f64,
) -> Result<GridData, String> {
    Ok(scale::generate_grid(&settings, image_width, image_height))
}

#[tauri::command]
pub fn update_grid_settings(
    settings: CalibrationGridSettings,
    state: State<'_, SegmentationState>,
) -> Result<(), String> {
    *state
        .current_grid_settings
        .lock()
        .map_err(|e| e.to_string())? = settings;
    Ok(())
}

// ===================== THRESHOLD COMMANDS (LEGACY COMPAT) =====================

#[tauri::command]
pub fn apply_threshold(
    image_data: Vec<u8>,
    width: usize,
    height: usize,
    hsv_ranges: HsvRanges,
    is_grayscale_mode: bool,
    grayscale_min: Option<u8>,
    grayscale_max: Option<u8>,
    min_object_size: usize,
    state: State<'_, SegmentationState>,
) -> Result<ThresholdAnalysisResult, String> {
    let calibration = state
        .current_calibration
        .lock()
        .map_err(|e| e.to_string())?
        .clone();

    let result = threshold::perform_threshold_analysis(
        &image_data,
        width,
        height,
        &hsv_ranges,
        is_grayscale_mode,
        grayscale_min.zip(grayscale_max),
        min_object_size,
        &calibration,
    );

    *state.last_binary_mask.lock().map_err(|e| e.to_string())? = Some(result.binary_mask.clone());
    *state.last_labeled_mask.lock().map_err(|e| e.to_string())? = Some(result.labeled_mask.clone());

    Ok(result)
}

#[tauri::command]
pub fn apply_auto_threshold(
    image_data: Vec<u8>,
    width: usize,
    height: usize,
    method: AutoThresholdMethod,
    min_object_size: usize,
    state: State<'_, SegmentationState>,
) -> Result<ThresholdAnalysisResult, String> {
    let calibration = state
        .current_calibration
        .lock()
        .map_err(|e| e.to_string())?
        .clone();

    let result = threshold::apply_auto_threshold(
        &image_data,
        width,
        height,
        &method,
        min_object_size,
        &calibration,
    );

    *state.last_binary_mask.lock().map_err(|e| e.to_string())? = Some(result.binary_mask.clone());
    *state.last_labeled_mask.lock().map_err(|e| e.to_string())? = Some(result.labeled_mask.clone());

    Ok(result)
}

#[tauri::command]
pub fn apply_morphology(
    operation: MorphologyOperation,
    width: usize,
    height: usize,
    state: State<'_, SegmentationState>,
) -> Result<ThresholdAnalysisResult, String> {
    let mask_guard = state.last_binary_mask.lock().map_err(|e| e.to_string())?;
    let old_mask = mask_guard
        .as_ref()
        .ok_or("No binary mask available. Apply threshold first.")?;
    let calibration = state
        .current_calibration
        .lock()
        .map_err(|e| e.to_string())?
        .clone();

    let new_mask = match operation {
        MorphologyOperation::Erode => morphology::erode(old_mask, width, height),
        MorphologyOperation::Dilate => morphology::dilate(old_mask, width, height),
        MorphologyOperation::Open => morphology::open(old_mask, width, height),
        MorphologyOperation::Close => morphology::close(old_mask, width, height),
    };

    drop(mask_guard);

    let result = threshold::analyze_binary_mask(&new_mask, width, height, 1, &calibration);

    *state.last_binary_mask.lock().map_err(|e| e.to_string())? = Some(result.binary_mask.clone());
    *state.last_labeled_mask.lock().map_err(|e| e.to_string())? = Some(result.labeled_mask.clone());

    Ok(result)
}

#[tauri::command]
pub fn re_analyze_mask(
    width: usize,
    height: usize,
    min_object_size: usize,
    state: State<'_, SegmentationState>,
) -> Result<ThresholdAnalysisResult, String> {
    let mask_guard = state.last_binary_mask.lock().map_err(|e| e.to_string())?;
    let mask = mask_guard.as_ref().ok_or("No binary mask available.")?;
    let calibration = state
        .current_calibration
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    let mask_clone = mask.clone();
    drop(mask_guard);

    let result =
        threshold::analyze_binary_mask(&mask_clone, width, height, min_object_size, &calibration);
    Ok(result)
}

#[tauri::command]
pub fn create_threshold_overlay(
    highlight_label: Option<i32>,
    width: usize,
    height: usize,
    state: State<'_, SegmentationState>,
) -> Result<Vec<u8>, String> {
    let labeled_guard = state.last_labeled_mask.lock().map_err(|e| e.to_string())?;
    let labeled = labeled_guard.as_ref().ok_or("No labeled mask available.")?;
    let overlay = threshold::create_colored_overlay(labeled, width, height, highlight_label);
    Ok(overlay)
}

// ===================== SMART SEGMENTATION COMMANDS =====================

#[tauri::command]
pub fn generate_contour(
    mask: Vec<f32>,
    width: usize,
    height: usize,
) -> Result<Vec<ContourSegment>, String> {
    Ok(smart::generate_contour_segments(&mask, width, height, 0.5))
}

#[tauri::command]
pub fn smooth_smart_mask(mask: Vec<f32>, width: usize, height: usize) -> Result<Vec<f32>, String> {
    Ok(smart::smooth_mask(&mask, width, height))
}

#[tauri::command]
pub fn calculate_smart_area(
    mask: Vec<f32>,
    width: usize,
    height: usize,
    pixels_per_unit: f64,
    unit: String,
) -> Result<String, String> {
    let area = smart::calculate_mask_area(&mask, width, height, 0.5);
    Ok(smart::mask_area_to_real(area, pixels_per_unit, &unit))
}

#[tauri::command]
pub fn colorize_smart_mask(mask: Vec<f32>, width: usize, height: usize) -> Result<Vec<u8>, String> {
    Ok(smart::colorize_mask(&mask, width, height, 0.5))
}

// ===================== MANUAL COMMANDS =====================

#[tauri::command]
pub fn calculate_polygon_area(
    points: Vec<Point>,
    state: State<'_, SegmentationState>,
) -> Result<String, String> {
    let calibration = state
        .current_calibration
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    let area = manual::polygon_area_real(&points, &calibration);
    Ok(manual::format_area(area, &calibration.unit_name))
}

#[tauri::command]
pub fn calculate_measurement_distance(
    start_x: f64,
    start_y: f64,
    end_x: f64,
    end_y: f64,
    state: State<'_, SegmentationState>,
) -> Result<String, String> {
    let calibration = state
        .current_calibration
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    let p1 = Point {
        x: start_x,
        y: start_y,
    };
    let p2 = Point { x: end_x, y: end_y };
    let dist = manual::measurement_distance(&p1, &p2, &calibration);
    Ok(manual::format_distance(dist, &calibration.unit_name))
}

#[tauri::command]
pub fn compute_sobel(
    image_data: Vec<u8>,
    width: usize,
    height: usize,
) -> Result<Vec<Vec<f64>>, String> {
    let gray = manual::rgba_to_grayscale(&image_data, width, height);
    Ok(manual::compute_sobel_gradient(&gray, width, height))
}

#[tauri::command]
pub fn find_edge_near(
    gradient: Vec<Vec<f64>>,
    center_x: f64,
    center_y: f64,
    radius: f64,
    width: usize,
    height: usize,
) -> Result<Point, String> {
    Ok(manual::find_strongest_edge(
        &gradient, center_x, center_y, radius, width, height,
    ))
}

// ===================== PROJECT COMMANDS =====================

#[tauri::command]
pub fn init_segmentation_projects(
    data_path: String,
    state: State<'_, SegmentationState>,
) -> Result<(), String> {
    let service = SegmentationProjectService::new(PathBuf::from(data_path));
    *state.project_service.lock().map_err(|e| e.to_string())? = Some(service);
    Ok(())
}

#[tauri::command]
pub fn create_segmentation_project(
    image_path: String,
    state: State<'_, SegmentationState>,
) -> Result<SegmentationProject, String> {
    let guard = state.project_service.lock().map_err(|e| e.to_string())?;
    let service = guard.as_ref().ok_or("Project service not initialized")?;
    service.create_new_project(&image_path)
}

#[tauri::command]
pub fn save_segmentation_project(
    mut project: SegmentationProject,
    state: State<'_, SegmentationState>,
) -> Result<(), String> {
    let bin_opt = state.last_binary_mask.lock().map_err(|e| e.to_string())?.clone();
    let lbl_opt = state.last_labeled_mask.lock().map_err(|e| e.to_string())?.clone();
    let res_vec = state.last_results.lock().map_err(|e| e.to_string())?.clone();

    if let Some(ref mut tr) = project.threshold_results {
        if tr.binary_mask.is_empty() {
            if let Some(b) = bin_opt {
                tr.height = b.len() as u32;
                tr.width = b.first().map(|r| r.len() as u32).unwrap_or(tr.width);
                tr.binary_mask = b;
            }
        }
        if tr.labeled_mask.is_empty() {
            if let Some(l) = lbl_opt {
                tr.labeled_mask = l;
            }
        }
        if tr.results.is_empty() && !res_vec.is_empty() {
            tr.results = res_vec;
        }
    } else if let Some(b) = bin_opt {
        let h = b.len() as u32;
        let w = b.first().map(|r| r.len() as u32).unwrap_or(0);
        project.threshold_results = Some(ThresholdAnalysisResult {
            results: res_vec,
            binary_mask: b,
            labeled_mask: lbl_opt.unwrap_or_default(),
            width: w,
            height: h,
        });
    }

    let guard = state.project_service.lock().map_err(|e| e.to_string())?;
    let service = guard.as_ref().ok_or("Project service not initialized")?;
    service.save_project(&project)
}

#[tauri::command]
pub fn load_segmentation_project(
    project_id: String,
    state: State<'_, SegmentationState>,
) -> Result<SegmentationProject, String> {
    let guard = state.project_service.lock().map_err(|e| e.to_string())?;
    let service = guard.as_ref().ok_or("Project service not initialized")?;
    service.load_project(&project_id)
}

#[tauri::command]
pub fn list_segmentation_projects(
    state: State<'_, SegmentationState>,
) -> Result<Vec<SegmentationProject>, String> {
    let guard = state.project_service.lock().map_err(|e| e.to_string())?;
    let service = guard.as_ref().ok_or("Project service not initialized")?;
    Ok(service.get_all_projects())
}

#[tauri::command]
pub fn export_threshold_csv(
    results: Vec<ThresholdResultItem>,
    path: String,
    image_name: String,
    unit: String,
) -> Result<(), String> {
    SegmentationProjectService::export_threshold_csv(&results, &path, &image_name, &unit)
}

#[tauri::command]
pub fn get_segmentation_data_path() -> Result<String, String> {
    let home = dirs_next::data_local_dir().ok_or("Cannot find local data directory")?;
    let path = home.join("TissueAI").join("segmentation");
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
pub fn get_current_calibration(
    state: State<'_, SegmentationState>,
) -> Result<ScaleCalibrationInfo, String> {
    Ok(state
        .current_calibration
        .lock()
        .map_err(|e| e.to_string())?
        .clone())
}

#[tauri::command]
pub fn seg_get_mask_rle(
    state: State<'_, SegmentationState>,
) -> Result<Option<MaskRleSnapshot>, String> {
    let guard = state.last_binary_mask.lock().map_err(|e| e.to_string())?;
    Ok(guard.as_ref().and_then(|m| encode_mask_rle(m)))
}

#[tauri::command]
pub async fn seg_restore_mask_rle(
    snapshot: MaskRleSnapshot,
    min_object_size: usize,
    overlay_mode: Option<String>,
    state: State<'_, SegmentationState>,
) -> Result<SegAnalysisResponse, String> {
    let cal_arc = Arc::clone(&state.current_calibration);
    let bin_arc = Arc::clone(&state.last_binary_mask);
    let lbl_arc = Arc::clone(&state.last_labeled_mask);
    let res_arc = Arc::clone(&state.last_results);
    let undo_arc = Arc::clone(&state.undo_masks);
    let redo_arc = Arc::clone(&state.redo_masks);
    let mode_str = overlay_mode.unwrap_or_else(|| "fill_outline".to_string());

    tokio::task::spawn_blocking(move || {
        let start = Instant::now();
        let mask = decode_mask_rle(&snapshot)?;
        let height = mask.len();
        let width = mask.first().map(|r| r.len()).unwrap_or(0);
        let calibration = cal_arc.lock().map_err(|e| e.to_string())?.clone();
        let analysis = threshold::analyze_binary_mask(
            &mask,
            width,
            height,
            min_object_size.max(1),
            &calibration,
        );
        build_analysis_response(
            analysis,
            &calibration,
            &mode_str,
            None,
            None,
            start,
            &bin_arc,
            &lbl_arc,
            &res_arc,
            &undo_arc,
            &redo_arc,
        )
    })
    .await
    .map_err(|e| format!("Restore mask RLE task failed: {}", e))?
}

#[tauri::command]
pub async fn seg_reanalyze_current(
    min_object_size: usize,
    overlay_mode: Option<String>,
    state: State<'_, SegmentationState>,
) -> Result<Option<SegAnalysisResponse>, String> {
    let cal_arc = Arc::clone(&state.current_calibration);
    let bin_arc = Arc::clone(&state.last_binary_mask);
    let lbl_arc = Arc::clone(&state.last_labeled_mask);
    let res_arc = Arc::clone(&state.last_results);
    let undo_arc = Arc::clone(&state.undo_masks);
    let redo_arc = Arc::clone(&state.redo_masks);
    let mode_str = overlay_mode.unwrap_or_else(|| "fill_outline".to_string());

    tokio::task::spawn_blocking(move || {
        let start = Instant::now();
        let Some(mask) = bin_arc.lock().map_err(|e| e.to_string())?.clone() else {
            return Ok(None);
        };
        let height = mask.len();
        let width = mask.first().map(|r| r.len()).unwrap_or(0);
        if width == 0 || height == 0 {
            return Ok(None);
        }
        let calibration = cal_arc.lock().map_err(|e| e.to_string())?.clone();
        let analysis = threshold::analyze_binary_mask(
            &mask,
            width,
            height,
            min_object_size.max(1),
            &calibration,
        );
        let resp = build_analysis_response(
            analysis,
            &calibration,
            &mode_str,
            None,
            None,
            start,
            &bin_arc,
            &lbl_arc,
            &res_arc,
            &undo_arc,
            &redo_arc,
        )?;
        Ok(Some(resp))
    })
    .await
    .map_err(|e| format!("Reanalyze current mask task failed: {}", e))?
}

#[tauri::command]
pub async fn seg_restore_project_masks(
    project_id: String,
    min_object_size: usize,
    overlay_mode: Option<String>,
    state: State<'_, SegmentationState>,
) -> Result<Option<SegAnalysisResponse>, String> {
    let binary_mask_opt = {
        let guard = state.project_service.lock().map_err(|e| e.to_string())?;
        let service = guard.as_ref().ok_or("Project service not initialized")?;
        let proj = service.load_project(&project_id)?;
        proj.threshold_results
            .map(|tr| tr.binary_mask)
            .filter(|m| !m.is_empty())
    };
    let Some(mask) = binary_mask_opt else {
        return Ok(None);
    };

    let cal_arc = Arc::clone(&state.current_calibration);
    let bin_arc = Arc::clone(&state.last_binary_mask);
    let lbl_arc = Arc::clone(&state.last_labeled_mask);
    let res_arc = Arc::clone(&state.last_results);
    let undo_arc = Arc::clone(&state.undo_masks);
    let redo_arc = Arc::clone(&state.redo_masks);
    let mode_str = overlay_mode.unwrap_or_else(|| "fill_outline".to_string());

    tokio::task::spawn_blocking(move || {
        let start = Instant::now();
        let height = mask.len();
        let width = mask.first().map(|r| r.len()).unwrap_or(0);
        if width == 0 || height == 0 {
            return Ok(None);
        }
        let calibration = cal_arc.lock().map_err(|e| e.to_string())?.clone();
        let analysis = threshold::analyze_binary_mask(
            &mask,
            width,
            height,
            min_object_size.max(1),
            &calibration,
        );
        let resp = build_analysis_response(
            analysis,
            &calibration,
            &mode_str,
            None,
            None,
            start,
            &bin_arc,
            &lbl_arc,
            &res_arc,
            &undo_arc,
            &redo_arc,
        )?;
        Ok(Some(resp))
    })
    .await
    .map_err(|e| format!("Restore project masks task failed: {}", e))?
}

#[tauri::command]
pub fn delete_segmentation_project(
    project_id: String,
    state: State<'_, SegmentationState>,
) -> Result<(), String> {
    let guard = state.project_service.lock().map_err(|e| e.to_string())?;
    let service = guard.as_ref().ok_or("Project service not initialized")?;
    service.delete_project(&project_id)
}
