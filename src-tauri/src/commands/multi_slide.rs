use std::collections::BTreeMap;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use base64::Engine;
use image::{GenericImageView, ImageFormat};
use serde::{Deserialize, Serialize};
use tauri::{Emitter, State};

use crate::commands::roi::RoiState;
use crate::roi::{RoiItem, RoiShape};
use crate::scientific_models::scientific_image::{CalibrationSource, SpatialCalibration};
use crate::tools::detection::bounding_box::BoundingBox;
use crate::tools::detection::yolo_model::YoloModel;

const BASE_RAW_CONF_FLOOR: f32 = 0.05;

pub struct CachedBatchModel {
    pub model_path: String,
    pub preferred_provider: String,
    pub model: YoloModel,
}

pub struct MultiSlideState {
    pub cached_model: Arc<Mutex<Option<CachedBatchModel>>>,
    pub cancel_flag: Arc<AtomicBool>,
}

impl MultiSlideState {
    pub fn new() -> Self {
        MultiSlideState {
            cached_model: Arc::new(Mutex::new(None)),
            cancel_flag: Arc::new(AtomicBool::new(false)),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatchImageResult {
    pub file_path: String,
    pub file_name: String,
    pub image_width: u32,
    pub image_height: u32,
    pub detections: Vec<BoundingBox>,
    #[serde(default)]
    pub raw_candidates: Vec<BoundingBox>,
    pub detection_count: usize,
    pub processing_time_ms: f64,
    pub tiles_processed: usize,
    pub execution_provider: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatchDetectionResult {
    pub results: Vec<BatchImageResult>,
    pub total_images: usize,
    pub total_detections: usize,
    pub total_time_ms: f64,
    pub class_names: Vec<String>,
    pub cancelled: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct BatchSlideProgressPayload {
    pub current: usize,
    pub total: usize,
    pub slide_index: usize,
    pub file_path: String,
    pub file_name: String,
    pub elapsed_ms: u64,
    pub eta_ms: u64,
    pub result: Option<BatchImageResult>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct BatchSlidePreviewInfo {
    pub file_path: String,
    pub width: u32,
    pub height: u32,
    pub format: String,
    pub file_size_bytes: u64,
    pub preview_data_url: String,
    pub mpp_x: f64,
    pub mpp_y: f64,
    pub is_calibrated: bool,
}

fn is_wsi_or_tiff_path(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|ext| {
            matches!(
                ext.to_ascii_lowercase().as_str(),
                "svs" | "tif" | "tiff" | "ndpi" | "mrxs" | "scn" | "vms" | "vmu"
            )
        })
        .unwrap_or(false)
}

fn decode_batch_image(path_str: &str) -> Result<image::DynamicImage, String> {
    let path = Path::new(path_str);
    if !path.exists() {
        return Err(format!("Image file not found: {}", path_str));
    }

    if !is_wsi_or_tiff_path(path) {
        if let Ok(reader) = image::ImageReader::open(path).and_then(|r| r.with_guessed_format()) {
            if let Ok(img) = reader.decode() {
                return Ok(img);
            }
        }
    }

    match crate::wsi::open_slide_auto(path_str, 256) {
        Ok(wsi) => {
            let meta = wsi.metadata().clone();
            let region = wsi.read_region(0, 0, 0, meta.level_0_width, meta.level_0_height)?;
            image::load_from_memory(&region)
                .map_err(|e| format!("Failed to decode slide level 0 image: {}", e))
        }
        Err(wsi_err) => {
            let reader = image::ImageReader::open(path)
                .map_err(|e| format!("Failed to open '{}': {} ({})", path_str, e, wsi_err))?
                .with_guessed_format()
                .map_err(|e| format!("Failed to probe '{}': {} ({})", path_str, e, wsi_err))?;
            reader
                .decode()
                .map_err(|e| format!("Failed to decode '{}': {} / WSI: {}", path_str, e, wsi_err))
        }
    }
}

#[tauri::command]
pub fn cancel_batch_detection(state: State<'_, MultiSlideState>) -> bool {
    state.cancel_flag.store(true, Ordering::Relaxed);
    true
}

#[tauri::command]
pub fn scan_batch_folder(directory: String) -> Result<Vec<String>, String> {
    let entries =
        std::fs::read_dir(&directory).map_err(|e| format!("Cannot read folder '{}': {}", directory, e))?;
    let mut paths = Vec::new();
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        let ext = p
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();
        if matches!(
            ext.as_str(),
            "jpg" | "jpeg" | "png" | "bmp" | "tif" | "tiff" | "webp" | "gif" | "svs" | "ndpi" | "scn" | "mrxs"
        ) {
            paths.push(p.to_string_lossy().to_string());
        }
    }
    paths.sort();
    Ok(paths)
}

#[tauri::command]
pub async fn run_batch_detection(
    app_handle: tauri::AppHandle,
    state: State<'_, MultiSlideState>,
    job_state: State<'_, crate::commands::jobs::JobManagerState>,
    image_paths: Vec<String>,
    model_path: Option<String>,
    models_dir: Option<String>,
    model_name: Option<String>,
    confidence_threshold: f32,
    nms_threshold: f32,
    tiled: Option<bool>,
    tile_size: Option<usize>,
    tile_overlap: Option<usize>,
    preferred_provider: Option<String>,
) -> Result<BatchDetectionResult, String> {
    if image_paths.is_empty() {
        return Err("No images provided".to_string());
    }

    let resolved_model_path = if let Some(mp) = model_path.filter(|s| !s.trim().is_empty()) {
        let p = PathBuf::from(&mp);
        if p.exists() {
            mp
        } else if let (Some(dir), Some(name)) = (
            models_dir.as_deref().filter(|s| !s.trim().is_empty()),
            model_name.as_deref().filter(|s| !s.trim().is_empty()),
        ) {
            PathBuf::from(dir).join(name).to_string_lossy().to_string()
        } else {
            mp
        }
    } else if let (Some(dir), Some(name)) = (
        models_dir.filter(|s| !s.trim().is_empty()),
        model_name.as_deref().filter(|s| !s.trim().is_empty()),
    ) {
        let candidate = PathBuf::from(&dir).join(name);
        if candidate.exists() {
            candidate.to_string_lossy().to_string()
        } else if let Ok(default_dir) = crate::commands::detection::get_models_directory() {
            let fallback = PathBuf::from(default_dir).join(name);
            if fallback.exists() {
                fallback.to_string_lossy().to_string()
            } else {
                candidate.to_string_lossy().to_string()
            }
        } else {
            candidate.to_string_lossy().to_string()
        }
    } else if let (Ok(default_dir), Some(name)) = (
        crate::commands::detection::get_models_directory(),
        model_name.filter(|s| !s.trim().is_empty()),
    ) {
        PathBuf::from(default_dir).join(name).to_string_lossy().to_string()
    } else {
        return Err("No ONNX model path provided".to_string());
    };

    state.cancel_flag.store(false, Ordering::Relaxed);
    let cancel_flag = state.cancel_flag.clone();
    let job_manager = job_state.manager.clone();
    let (job_id, job_cancel_token) =
        job_manager.create_job("Batch Slide Detection", image_paths.len() as u32);
    job_manager.start_job(&job_id);
    let job_manager_worker = job_manager.clone();
    let job_id_worker = job_id.clone();

    let model_cache = state.cached_model.clone();
    let provider = preferred_provider.unwrap_or_else(|| "cpu".to_string());
    let use_tiled = tiled.unwrap_or(false);
    let eff_tile_size = tile_size.unwrap_or(640);
    let eff_tile_overlap = tile_overlap.unwrap_or(96);

    let batch_res: Result<BatchDetectionResult, String> = tokio::task::spawn_blocking(move || {
        // Load or reuse cached ONNX session
        let class_names: Vec<String>;
        {
            let mut guard = model_cache
                .lock()
                .map_err(|_| "Model cache lock poisoned".to_string())?;
            let needs_reload = match guard.as_ref() {
                Some(entry) => {
                    entry.model_path != resolved_model_path
                        || !entry.preferred_provider.eq_ignore_ascii_case(&provider)
                }
                None => true,
            };
            if needs_reload {
                let loaded = YoloModel::from_file_with_provider(&resolved_model_path, &provider)
                    .map_err(|e| format!("Failed to load model '{}': {}", resolved_model_path, e))?;
                *guard = Some(CachedBatchModel {
                    model_path: resolved_model_path.clone(),
                    preferred_provider: provider.clone(),
                    model: loaded,
                });
            }
            class_names = guard.as_ref().unwrap().model.class_names.clone();
        }

        let total = image_paths.len();
        let mut results = Vec::with_capacity(total);
        let mut total_detections = 0usize;
        let mut total_time_ms = 0.0f64;
        let mut cancelled = false;
        let start_batch = Instant::now();

        for (idx, path) in image_paths.iter().enumerate() {
            if cancel_flag.load(Ordering::Relaxed) || job_cancel_token.load(Ordering::Relaxed) {
                cancelled = true;
                break;
            }

            let file_name = PathBuf::from(path)
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .to_string();

            let _ = app_handle.emit(
                "batch-slide-progress",
                BatchSlideProgressPayload {
                    current: idx,
                    total,
                    slide_index: idx,
                    file_path: path.clone(),
                    file_name: file_name.clone(),
                    elapsed_ms: start_batch.elapsed().as_millis() as u64,
                    eta_ms: 0,
                    result: None,
                    message: format!("Scanning {} ({}/{})...", file_name, idx + 1, total),
                },
            );

            let slide_res = match decode_batch_image(path) {
                Ok(img) => {
                    let (w, h) = img.dimensions();
                    let mut guard = model_cache
                        .lock()
                        .map_err(|_| "Model cache lock poisoned".to_string())?;
                    let model = &mut guard.as_mut().unwrap().model;
                    let slide_cancel = Arc::new(AtomicBool::new(false));
                    let slide_cancel_ref = Arc::clone(&slide_cancel);
                    let app_clone = app_handle.clone();
                    let path_clone = path.clone();
                    let fname_clone = file_name.clone();
                    let start_ref = start_batch;

                    match model.detect_objects_advanced_with_progress(
                        &img,
                        path,
                        confidence_threshold,
                        nms_threshold,
                        BASE_RAW_CONF_FLOOR,
                        use_tiled,
                        eff_tile_size,
                        eff_tile_overlap,
                        Some(&slide_cancel),
                        |tile_done, tile_total, _msg| {
                            if cancel_flag.load(Ordering::Relaxed)
                                || job_cancel_token.load(Ordering::Relaxed)
                            {
                                slide_cancel_ref.store(true, Ordering::Relaxed);
                            }
                            if use_tiled && tile_total > 1 {
                                let _ = app_clone.emit(
                                    "batch-slide-progress",
                                    BatchSlideProgressPayload {
                                        current: idx,
                                        total,
                                        slide_index: idx,
                                        file_path: path_clone.clone(),
                                        file_name: fname_clone.clone(),
                                        elapsed_ms: start_ref.elapsed().as_millis() as u64,
                                        eta_ms: 0,
                                        result: None,
                                        message: format!(
                                            "Scanning {} (tile {}/{})",
                                            fname_clone, tile_done, tile_total
                                        ),
                                    },
                                );
                            }
                        },
                    ) {
                        Ok((adv, raw_candidates)) => {
                            let count = adv.detections.len();
                            total_detections += count;
                            total_time_ms += adv.processing_time_ms;
                            BatchImageResult {
                                file_path: path.clone(),
                                file_name: file_name.clone(),
                                image_width: w,
                                image_height: h,
                                detections: adv.detections,
                                raw_candidates,
                                detection_count: count,
                                processing_time_ms: adv.processing_time_ms,
                                tiles_processed: adv.tiles_processed,
                                execution_provider: adv.execution_provider,
                                status: "completed".to_string(),
                            }
                        }
                        Err(e) => {
                            let msg_str = e.to_string();
                            if msg_str.to_lowercase().contains("cancelled") {
                                cancelled = true;
                                break;
                            }
                            BatchImageResult {
                                file_path: path.clone(),
                                file_name: file_name.clone(),
                                image_width: w,
                                image_height: h,
                                detections: Vec::new(),
                                raw_candidates: Vec::new(),
                                detection_count: 0,
                                processing_time_ms: 0.0,
                                tiles_processed: 0,
                                execution_provider: provider.clone(),
                                status: format!("error: {}", msg_str),
                            }
                        }
                    }
                }
                Err(e) => BatchImageResult {
                    file_path: path.clone(),
                    file_name: file_name.clone(),
                    image_width: 0,
                    image_height: 0,
                    detections: Vec::new(),
                    raw_candidates: Vec::new(),
                    detection_count: 0,
                    processing_time_ms: 0.0,
                    tiles_processed: 0,
                    execution_provider: provider.clone(),
                    status: format!("error: Failed to open image ({})", e),
                },
            };

            results.push(slide_res.clone());

            let done = idx + 1;
            let elapsed_ms = start_batch.elapsed().as_millis() as u64;
            let eta_ms = if done > 0 {
                (elapsed_ms / done as u64) * (total.saturating_sub(done)) as u64
            } else {
                0
            };

            let file_name_done = PathBuf::from(path)
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .to_string();
            job_manager_worker.update_progress(
                &job_id_worker,
                done as u32,
                &format!("Processed {}/{}: {}", done, total, file_name_done),
            );

            let _ = app_handle.emit(
                "batch-slide-progress",
                BatchSlideProgressPayload {
                    current: done,
                    total,
                    slide_index: idx,
                    file_path: path.clone(),
                    file_name,
                    elapsed_ms,
                    eta_ms,
                    result: Some(slide_res),
                    message: format!("Processed {}/{} slides", done, total),
                },
            );
        }

        Ok(BatchDetectionResult {
            total_images: results.len(),
            total_detections,
            total_time_ms,
            class_names,
            cancelled,
            results,
        })
    })
    .await
    .map_err(|e| format!("Batch task failed: {}", e))?;

    match &batch_res {
        Ok(res) if !res.cancelled => job_manager.finish_job(
            &job_id,
            Some(serde_json::json!({ "slides": res.total_images, "detections": res.total_detections })),
        ),
        Ok(_) => {
            let _ = job_manager.cancel_job(&job_id);
        }
        Err(e) => job_manager.fail_job(&job_id, e),
    }

    batch_res
}

#[tauri::command]
pub fn refilter_batch_slide(
    raw_candidates: Vec<BoundingBox>,
    confidence_threshold: f32,
    nms_threshold: f32,
) -> Vec<BoundingBox> {
    let filtered: Vec<BoundingBox> = raw_candidates
        .into_iter()
        .filter(|b| b.confidence >= confidence_threshold)
        .collect();
    YoloModel::apply_nms(filtered, nms_threshold)
}

fn escape_csv_cell(s: &str) -> String {
    if s.contains(',') || s.contains('"') || s.contains('\n') || s.contains('\r') {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s.to_string()
    }
}

pub fn build_batch_csv_report(results: &[BatchImageResult], mode: &str) -> String {
    if mode.eq_ignore_ascii_case("summary") {
        // Collect sorted unique class names across all detections
        let mut class_set = BTreeMap::<String, usize>::new();
        for res in results {
            for det in &res.detections {
                *class_set.entry(det.class_name.clone()).or_insert(0) += 1;
            }
        }
        let classes: Vec<String> = class_set.keys().cloned().collect();
        let mut header =
            "ImageName,FilePath,Width,Height,Status,TotalDetections,ScanTimeMs".to_string();
        for c in &classes {
            header.push(',');
            header.push_str(&escape_csv_cell(&format!("Class_{}", c)));
        }
        header.push('\n');

        let mut csv = header;
        for res in results {
            let mut per_class: BTreeMap<&str, usize> = BTreeMap::new();
            for det in &res.detections {
                *per_class.entry(det.class_name.as_str()).or_insert(0) += 1;
            }
            csv.push_str(&format!(
                "{},{},{},{},{},{},{:.2}",
                escape_csv_cell(&res.file_name),
                escape_csv_cell(&res.file_path),
                res.image_width,
                res.image_height,
                escape_csv_cell(&res.status),
                res.detection_count,
                res.processing_time_ms,
            ));
            for c in &classes {
                csv.push(',');
                csv.push_str(&per_class.get(c.as_str()).copied().unwrap_or(0).to_string());
            }
            csv.push('\n');
        }
        return csv;
    }

    // Detailed object-level CSV (always includes a status row for 0-detection / failed slides too)
    let mut csv = String::from(
        "ImageName,Status,TotalDetectionsInImage,DetectionTime(ms),DetectionID,ClassName,Confidence,Box_X,Box_Y,Box_Width,Box_Height\n",
    );
    for result in results {
        if result.detections.is_empty() {
            csv.push_str(&format!(
                "{},{},0,{:.2},0,,0.0000,0.00,0.00,0.00,0.00\n",
                escape_csv_cell(&result.file_name),
                escape_csv_cell(&result.status),
                result.processing_time_ms,
            ));
        } else {
            for (i, det) in result.detections.iter().enumerate() {
                csv.push_str(&format!(
                    "{},{},{},{:.2},{},{},{:.4},{:.2},{:.2},{:.2},{:.2}\n",
                    escape_csv_cell(&result.file_name),
                    escape_csv_cell(&result.status),
                    result.detection_count,
                    result.processing_time_ms,
                    i + 1,
                    escape_csv_cell(&det.class_name),
                    det.confidence,
                    det.x,
                    det.y,
                    det.width,
                    det.height
                ));
            }
        }
    }
    csv
}

#[tauri::command]
pub fn export_batch_csv(results: Vec<BatchImageResult>, mode: Option<String>) -> Result<String, String> {
    Ok(build_batch_csv_report(
        &results,
        mode.as_deref().unwrap_or("detailed"),
    ))
}

#[tauri::command]
pub fn save_batch_export_file(save_path: String, content: String) -> Result<String, String> {
    std::fs::write(&save_path, content.as_bytes())
        .map_err(|e| format!("Failed to write '{}': {}", save_path, e))?;
    Ok(save_path)
}

#[tauri::command]
pub async fn get_batch_slide_info(
    image_path: String,
    max_size: Option<u32>,
) -> Result<BatchSlidePreviewInfo, String> {
    tokio::task::spawn_blocking(move || {
        let meta = std::fs::metadata(&image_path).ok();
        let file_size_bytes = meta.map(|m| m.len()).unwrap_or(0);
        let path_ref = Path::new(&image_path);
        let ext = path_ref
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("unknown")
            .to_uppercase();
        let target_max = max_size.unwrap_or(200).clamp(64, 1800);

        let (orig_w, orig_h, resized, mpp_x, mpp_y, is_calibrated, format) =
            if is_wsi_or_tiff_path(path_ref) {
                match crate::wsi::open_slide_auto(&image_path, 256) {
                    Ok(wsi) => {
                        let m = wsi.metadata().clone();
                        let thumb_bytes = wsi.get_thumbnail(target_max)?;
                        let thumb = image::load_from_memory(&thumb_bytes)
                            .map_err(|e| format!("Failed to decode slide thumbnail: {}", e))?;
                        (
                            m.level_0_width,
                            m.level_0_height,
                            thumb,
                            m.mpp_x,
                            m.mpp_y,
                            m.is_calibrated,
                            m.vendor_format,
                        )
                    }
                    Err(_) => {
                        let img = decode_batch_image(&image_path)?;
                        let (w, h) = img.dimensions();
                        let r = if w > target_max || h > target_max {
                            img.resize(target_max, target_max, image::imageops::FilterType::Triangle)
                        } else {
                            img
                        };
                        (w, h, r, 0.0, 0.0, false, ext)
                    }
                }
            } else {
                let img = decode_batch_image(&image_path)?;
                let (w, h) = img.dimensions();
                let r = if w > target_max || h > target_max {
                    img.resize(target_max, target_max, image::imageops::FilterType::Triangle)
                } else {
                    img
                };
                (w, h, r, 0.0, 0.0, false, ext)
            };

        let mut buffer = Vec::new();
        resized
            .to_rgb8()
            .write_to(&mut Cursor::new(&mut buffer), ImageFormat::Jpeg)
            .map_err(|e| format!("Failed to encode preview JPEG: {}", e))?;

        let b64 = base64::engine::general_purpose::STANDARD.encode(&buffer);
        Ok(BatchSlidePreviewInfo {
            file_path: image_path,
            width: orig_w,
            height: orig_h,
            format,
            file_size_bytes,
            preview_data_url: format!("data:image/jpeg;base64,{}", b64),
            mpp_x,
            mpp_y,
            is_calibrated,
        })
    })
    .await
    .map_err(|e| format!("Preview task failed: {}", e))?
}

#[tauri::command]
pub async fn get_batch_image_preview(image_path: String) -> Result<String, String> {
    Ok(get_batch_slide_info(image_path, Some(220))
        .await?
        .preview_data_url)
}

#[tauri::command]
pub fn batch_send_slide_to_rois(
    image_path: String,
    detections: Vec<BoundingBox>,
    mpp_x: Option<f64>,
    mpp_y: Option<f64>,
    roi_state: State<'_, RoiState>,
) -> Result<usize, String> {
    let slide_name = Path::new(&image_path)
        .file_name()
        .and_then(|n| n.to_str())
        .map(|s| s.to_string());

    let calibration = match (mpp_x, mpp_y) {
        (Some(mx), Some(my)) if mx > 0.0 && my > 0.0 => Some(SpatialCalibration {
            pixel_size_x: mx,
            pixel_size_y: my,
            pixel_size_z: 1.0,
            time_interval: None,
            unit_name: "µm".to_string(),
            source: CalibrationSource::Metadata,
            origin_x: 0.0,
            origin_y: 0.0,
            is_calibrated: true,
        }),
        _ => None,
    };

    let palette = [
        "#32D5E8", "#20C997", "#F5B942", "#F16B75", "#A78BFA", "#579DFF", "#F472B6", "#A3E635",
    ];
    let mut added = 0usize;
    for (idx, b) in detections.iter().enumerate() {
        let color = palette[b.class_id.max(0) as usize % palette.len()].to_string();
        let x1 = (b.x - b.width / 2.0) as f64;
        let y1 = (b.y - b.height / 2.0) as f64;
        let item = RoiItem {
            id: String::new(),
            name: format!("{} #{}", b.class_name, idx + 1),
            shape: RoiShape::Rectangle {
                x: x1.max(0.0),
                y: y1.max(0.0),
                width: (b.width as f64).max(1.0),
                height: (b.height as f64).max(1.0),
            },
            color,
            group_name: "MultiSlide".to_string(),
            slide_id: slide_name.clone(),
            parent_id: None,
            class_id: Some(b.class_id.to_string()),
            class_name: Some(b.class_name.clone()),
            is_visible: true,
            is_locked: false,
            tags: vec!["multislide".to_string()],
            notes: Some(format!("conf={:.3}", b.confidence)),
            measurements: None,
        };
        roi_state.manager.add(item, calibration.as_ref());
        added += 1;
    }
    Ok(added)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_batch_csv_escaping_and_summary() {
        let results = vec![
            BatchImageResult {
                file_path: "/slides/case, 01.png".to_string(),
                file_name: "case, 01.png".to_string(),
                image_width: 1024,
                image_height: 768,
                detections: vec![
                    BoundingBox {
                        x: 100.0,
                        y: 200.0,
                        width: 40.0,
                        height: 40.0,
                        confidence: 0.91,
                        class_id: 0,
                        class_name: "Tumor, grade 2".to_string(),
                    },
                    BoundingBox {
                        x: 300.0,
                        y: 120.0,
                        width: 20.0,
                        height: 20.0,
                        confidence: 0.85,
                        class_id: 1,
                        class_name: "Nucleus".to_string(),
                    },
                ],
                raw_candidates: Vec::new(),
                detection_count: 2,
                processing_time_ms: 42.5,
                tiles_processed: 1,
                execution_provider: "CPU".to_string(),
                status: "completed".to_string(),
            },
            BatchImageResult {
                file_path: "/slides/empty.png".to_string(),
                file_name: "empty.png".to_string(),
                image_width: 800,
                image_height: 600,
                detections: Vec::new(),
                raw_candidates: Vec::new(),
                detection_count: 0,
                processing_time_ms: 19.0,
                tiles_processed: 1,
                execution_provider: "CPU".to_string(),
                status: "completed".to_string(),
            },
        ];

        let detailed = build_batch_csv_report(&results, "detailed");
        assert!(detailed.contains("\"case, 01.png\""));
        assert!(detailed.contains("\"Tumor, grade 2\""));
        assert!(detailed.contains("empty.png,completed,0,19.00"));

        let summary = build_batch_csv_report(&results, "summary");
        assert!(summary.contains("Class_Nucleus"));
        assert!(summary.contains("\"Class_Tumor, grade 2\""));
        assert!(summary.contains("empty.png,/slides/empty.png,800,600,completed,0,19.00,0,0"));
    }

    #[test]
    fn test_refilter_batch_slide() {
        let raw = vec![
            BoundingBox {
                x: 50.0,
                y: 50.0,
                width: 30.0,
                height: 30.0,
                confidence: 0.9,
                class_id: 0,
                class_name: "Cell".to_string(),
            },
            BoundingBox {
                x: 52.0,
                y: 52.0,
                width: 30.0,
                height: 30.0,
                confidence: 0.75,
                class_id: 0,
                class_name: "Cell".to_string(),
            },
            BoundingBox {
                x: 200.0,
                y: 200.0,
                width: 20.0,
                height: 20.0,
                confidence: 0.25,
                class_id: 0,
                class_name: "Cell".to_string(),
            },
        ];
        // Conf 0.5 drops 0.25 box; NMS 0.45 merges overlapping 0.75 box
        let out = refilter_batch_slide(raw, 0.5, 0.45);
        assert_eq!(out.len(), 1);
        assert!((out[0].confidence - 0.9).abs() < 1e-5);
    }
}
