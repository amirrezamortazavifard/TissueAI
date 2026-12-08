use std::collections::BTreeMap;
use std::io::{BufWriter, Cursor};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use base64::Engine;
use image::ImageFormat;
use serde::Deserialize;
use tauri::Emitter;

use crate::commands::roi::RoiState;
use crate::roi::geometry::RoiShape;
use crate::roi::manager::RoiItem;
use crate::scientific_models::scientific_image::{CalibrationSource, SpatialCalibration};
use crate::tools::detection::bounding_box::{
    AdvancedDetectionResult, BoundingBox, DetectionImageInfo, DetectionInfo, ImageDetectionResult,
    ModelMetadataInfo, RefilterResult,
};
use crate::tools::detection::exemplar::{
    detect_by_exemplars_with_progress, ExemplarBoxInput, ExemplarSearchConfig,
};
use crate::tools::detection::yolo_model::YoloModel;

const BASE_RAW_CONF_FLOOR: f32 = 0.05;

pub struct CachedYoloModel {
    pub model_path: String,
    pub preferred_provider: String,
    pub model: YoloModel,
}

pub struct CachedDetectionSession {
    #[allow(dead_code)]
    pub file_path: String,
    #[allow(dead_code)]
    pub image_width: u32,
    #[allow(dead_code)]
    pub image_height: u32,
    pub raw_boxes: Vec<BoundingBox>,
}

pub struct DetectionState {
    pub cached_model: Arc<Mutex<Option<CachedYoloModel>>>,
    pub last_raw_session: Arc<Mutex<Option<CachedDetectionSession>>>,
    pub last_detection_results: Arc<Mutex<Vec<DetectionInfo>>>,
    pub active_cancel: Arc<Mutex<Option<Arc<AtomicBool>>>>,
}

impl DetectionState {
    pub fn new() -> Self {
        DetectionState {
            cached_model: Arc::new(Mutex::new(None)),
            last_raw_session: Arc::new(Mutex::new(None)),
            last_detection_results: Arc::new(Mutex::new(Vec::new())),
            active_cancel: Arc::new(Mutex::new(None)),
        }
    }
}

fn is_wsi_or_tiff_ext(path: &Path) -> bool {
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

/// Decodes standard raster images or falls back to WSI slide reader for `.svs`/`.tiff`/`.ndpi`/etc.
fn decode_detection_image(image_path: &str) -> Result<image::DynamicImage, String> {
    let path = Path::new(image_path);
    if !path.exists() {
        return Err(format!("Image file not found: {}", image_path));
    }

    if !is_wsi_or_tiff_ext(path) {
        if let Ok(reader) = image::ImageReader::open(path).and_then(|r| r.with_guessed_format()) {
            if let Ok(img) = reader.decode() {
                return Ok(img);
            }
        }
    }

    // Try WSI reader first for SVS/TIFF or as fallback when standard decode fails
    match crate::wsi::open_slide_auto(image_path, 256) {
        Ok(wsi) => {
            let meta = wsi.metadata().clone();
            let region_bytes = wsi.read_region(0, 0, 0, meta.level_0_width, meta.level_0_height)?;
            image::load_from_memory(&region_bytes)
                .map_err(|e| format!("Failed to decode slide level 0 image: {}", e))
        }
        Err(wsi_err) => {
            let reader = image::ImageReader::open(path)
                .map_err(|e| format!("Failed to open image '{}': {} ({})", image_path, e, wsi_err))?
                .with_guessed_format()
                .map_err(|e| format!("Failed to probe image format: {} ({})", e, wsi_err))?;
            reader.decode().map_err(|e| {
                format!(
                    "Failed to decode image '{}': {} / WSI: {}",
                    image_path, e, wsi_err
                )
            })
        }
    }
}

#[tauri::command]
pub fn cancel_detection(state: tauri::State<'_, DetectionState>) -> Result<bool, String> {
    if let Ok(guard) = state.active_cancel.lock() {
        if let Some(flag) = guard.as_ref() {
            flag.store(true, Ordering::Relaxed);
            return Ok(true);
        }
    }
    Ok(false)
}

fn dir_has_onnx(dir: &Path) -> bool {
    if !dir.is_dir() {
        return false;
    }
    std::fs::read_dir(dir)
        .map(|mut r| {
            r.any(|e| {
                let Ok(entry) = e else { return false };
                let p = entry.path();
                if p.is_file() {
                    return p
                        .extension()
                        .and_then(|ext| ext.to_str())
                        .map_or(false, |ext| ext.eq_ignore_ascii_case("onnx"));
                }
                if p.is_dir() {
                    return std::fs::read_dir(&p)
                        .map(|mut sub| {
                            sub.any(|se| {
                                se.ok().map_or(false, |sf| {
                                    sf.path().is_file()
                                        && sf
                                            .path()
                                            .extension()
                                            .and_then(|ext| ext.to_str())
                                            .map_or(false, |ext| ext.eq_ignore_ascii_case("onnx"))
                                })
                            })
                        })
                        .unwrap_or(false);
                }
                false
            })
        })
        .unwrap_or(false)
}

fn tissueai_data_root() -> Option<PathBuf> {
    if let Some(dir) = dirs::data_dir() {
        return Some(dir.join("TissueAI"));
    }
    if let Ok(home) = std::env::var("USERPROFILE") {
        return Some(
            PathBuf::from(home)
                .join("AppData")
                .join("Roaming")
                .join("TissueAI"),
        );
    }
    if let Ok(home) = std::env::var("HOME") {
        return Some(
            PathBuf::from(home)
                .join(".local")
                .join("share")
                .join("TissueAI"),
        );
    }
    None
}

/// Seed any bundled ONNX models from the app's install/resource directory into
/// the writable AppData models directory on first launch.
pub fn seed_bundled_models(resource_dir: Option<&Path>) {
    let Some(root) = tissueai_data_root() else {
        return;
    };
    let app_data = root.join("models").join("detect");
    let _ = std::fs::create_dir_all(&app_data);

    let mut candidate_dirs: Vec<PathBuf> = Vec::new();
    if let Some(res) = resource_dir {
        candidate_dirs.push(res.join("models").join("detect"));
        candidate_dirs.push(res.join("_up_").join("models").join("detect"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            candidate_dirs.push(exe_dir.join("models").join("detect"));
            candidate_dirs.push(exe_dir.join("_up_").join("models").join("detect"));
            // macOS .app bundle Contents/MacOS -> Contents/Resources
            candidate_dirs.push(
                exe_dir
                    .join("..")
                    .join("Resources")
                    .join("models")
                    .join("detect"),
            );
        }
    }
    candidate_dirs.push(PathBuf::from("models").join("detect"));
    candidate_dirs.push(PathBuf::from("..").join("models").join("detect"));

    for src_dir in candidate_dirs {
        if !src_dir.is_dir() {
            continue;
        }
        if let Ok(entries) = std::fs::read_dir(&src_dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_file()
                    && p.extension()
                        .and_then(|e| e.to_str())
                        .map(|e| e.eq_ignore_ascii_case("onnx"))
                        .unwrap_or(false)
                {
                    if let Some(fname) = p.file_name() {
                        let dest = app_data.join(fname);
                        if !dest.exists() {
                            let _ = std::fs::copy(&p, &dest);
                        }
                    }
                }
            }
        }
    }
}

fn get_models_dir() -> PathBuf {
    if let Some(root) = tissueai_data_root() {
        let app_data = root.join("models").join("detect");

        if dir_has_onnx(&app_data) {
            return app_data;
        }

        if let Ok(exe) = std::env::current_exe() {
            if let Some(exe_dir) = exe.parent() {
                let bundled = exe_dir.join("models").join("detect");
                if dir_has_onnx(&bundled) {
                    return bundled;
                }
                let mac_res = exe_dir
                    .join("..")
                    .join("Resources")
                    .join("models")
                    .join("detect");
                if dir_has_onnx(&mac_res) {
                    return mac_res;
                }
            }
        }

        let local_dir = PathBuf::from("models").join("detect");
        if dir_has_onnx(&local_dir) {
            return local_dir;
        }

        // During `tauri dev`, CWD is `src-tauri/` while repo weights live under `../models/detect`
        let repo_dir = PathBuf::from("..").join("models").join("detect");
        if dir_has_onnx(&repo_dir) {
            return repo_dir;
        }

        if let Some(local_data) = dirs::data_local_dir() {
            let local_app_data = local_data.join("TissueAI").join("models").join("detect");
            if dir_has_onnx(&local_app_data) {
                return local_app_data;
            }
        }

        let _ = std::fs::create_dir_all(&app_data);
        return app_data;
    }
    let repo_fallback = PathBuf::from("..").join("models").join("detect");
    if dir_has_onnx(&repo_fallback) {
        return repo_fallback;
    }
    PathBuf::from("models").join("detect")
}

fn resolve_model_path(
    model_path: Option<String>,
    models_dir: Option<String>,
    model_name: Option<String>,
) -> Result<PathBuf, String> {
    if let Some(mp) = model_path.filter(|s| !s.trim().is_empty()) {
        return Ok(PathBuf::from(mp));
    }
    if let Some(name) = model_name.filter(|s| !s.trim().is_empty()) {
        let base = models_dir
            .filter(|s| !s.trim().is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(get_models_dir);
        return Ok(base.join(name));
    }
    Err("No model path or model name provided".to_string())
}

fn ensure_cached_model<'a>(
    guard: &'a mut Option<CachedYoloModel>,
    model_path: &str,
    preferred_provider: &str,
) -> Result<&'a mut YoloModel, String> {
    let needs_reload = match guard.as_ref() {
        Some(entry) => {
            entry.model_path != model_path
                || !entry
                    .preferred_provider
                    .eq_ignore_ascii_case(preferred_provider)
        }
        None => true,
    };

    if needs_reload {
        let loaded = YoloModel::from_file_with_provider(model_path, preferred_provider)
            .map_err(|e| format!("Failed to load model '{}': {}", model_path, e))?;
        *guard = Some(CachedYoloModel {
            model_path: model_path.to_string(),
            preferred_provider: preferred_provider.to_string(),
            model: loaded,
        });
    }

    Ok(&mut guard.as_mut().unwrap().model)
}

fn update_last_detection_info(target: &Mutex<Vec<DetectionInfo>>, detections: &[BoundingBox]) {
    if let Ok(mut stored) = target.lock() {
        *stored = detections
            .iter()
            .enumerate()
            .map(|(idx, b)| DetectionInfo {
                index: idx + 1,
                label: b.class_name.clone(),
                confidence: b.confidence,
                original_box: b.clone(),
            })
            .collect();
    }
}

#[tauri::command]
pub fn get_models_directory() -> Result<String, String> {
    Ok(get_models_dir().to_string_lossy().to_string())
}

#[tauri::command]
pub fn load_detection_model(model_path: String) -> Result<String, String> {
    let model =
        YoloModel::from_file(&model_path).map_err(|e| format!("Failed to load model: {}", e))?;

    let class_count = model.class_names.len();
    let class_names = model.class_names.clone();

    Ok(format!(
        "Model loaded with {} classes: {}",
        class_count,
        class_names.join(", ")
    ))
}

#[tauri::command]
pub async fn inspect_detection_model(
    model_path: Option<String>,
    models_dir: Option<String>,
    model_name: Option<String>,
    execution_provider: Option<String>,
    state: tauri::State<'_, DetectionState>,
) -> Result<ModelMetadataInfo, String> {
    let resolved = resolve_model_path(model_path, models_dir, model_name)?;
    let path_str = resolved.to_string_lossy().to_string();
    let provider = execution_provider.unwrap_or_else(|| "cpu".to_string());
    let cache_arc = Arc::clone(&state.cached_model);

    tokio::task::spawn_blocking(move || {
        let file_size_bytes = std::fs::metadata(&resolved).map(|m| m.len()).unwrap_or(0);
        let file_name = resolved
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("model.onnx")
            .to_string();

        let mut guard = cache_arc
            .lock()
            .map_err(|_| "Detection model cache lock poisoned".to_string())?;
        let model = ensure_cached_model(&mut guard, &path_str, &provider)?;

        Ok(ModelMetadataInfo {
            model_path: path_str,
            file_name,
            class_count: model.class_names.len(),
            class_names: model.class_names.clone(),
            input_width: model.input_width,
            input_height: model.input_height,
            execution_provider: model.execution_provider.clone(),
            file_size_bytes,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
pub fn run_detection(
    image_path: String,
    model_path: String,
    confidence_threshold: f32,
    nms_threshold: f32,
    state: tauri::State<'_, DetectionState>,
) -> Result<ImageDetectionResult, String> {
    let mut guard = state
        .cached_model
        .lock()
        .map_err(|_| "Detection model cache lock poisoned".to_string())?;
    let model = ensure_cached_model(&mut guard, &model_path, "cpu")?;

    let result = model
        .detect_objects(&image_path, confidence_threshold, nms_threshold)
        .map_err(|e| format!("Detection failed: {}", e))?;

    update_last_detection_info(&state.last_detection_results, &result.detections);
    Ok(result)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdvancedDetectionParams {
    pub image_path: String,
    pub model_path: Option<String>,
    pub models_dir: Option<String>,
    pub model_name: Option<String>,
    pub confidence_threshold: f32,
    pub nms_threshold: f32,
    pub execution_provider: Option<String>,
    pub tiled_enabled: Option<bool>,
    pub tile_size: Option<usize>,
    pub tile_overlap: Option<usize>,
}

#[tauri::command]
pub async fn run_detection_advanced(
    app: tauri::AppHandle,
    params: AdvancedDetectionParams,
    state: tauri::State<'_, DetectionState>,
    job_state: tauri::State<'_, crate::commands::jobs::JobManagerState>,
) -> Result<AdvancedDetectionResult, String> {
    let resolved_model =
        resolve_model_path(params.model_path, params.models_dir, params.model_name)?;
    let model_path_str = resolved_model.to_string_lossy().to_string();
    let provider = params
        .execution_provider
        .unwrap_or_else(|| "cpu".to_string());
    let tiled = params.tiled_enabled.unwrap_or(false);
    let tile_size = params.tile_size.unwrap_or(640);
    let tile_overlap = params.tile_overlap.unwrap_or(96);

    let job_manager = job_state.manager.clone();
    let (job_id, cancel_token) = job_manager.create_job("AI Cell Detection", 1);
    job_manager.start_job(&job_id);
    job_manager.update_progress(&job_id, 0, "Decoding image & loading model...");
    let _ = app.emit(
        "detection-progress",
        serde_json::json!({ "current": 0, "total": 1, "percentage": 0.0, "message": "Decoding image & loading model..." }),
    );

    if let Ok(mut cancel_guard) = state.active_cancel.lock() {
        *cancel_guard = Some(cancel_token.clone());
    }

    let cache_arc = Arc::clone(&state.cached_model);
    let raw_arc = Arc::clone(&state.last_raw_session);
    let last_info_arc = Arc::clone(&state.last_detection_results);
    let active_cancel_arc = Arc::clone(&state.active_cancel);
    let cancel_for_worker = cancel_token.clone();
    let app_for_worker = app.clone();
    let jm_for_worker = job_manager.clone();
    let job_id_for_worker = job_id.clone();

    let res: Result<AdvancedDetectionResult, String> = tokio::task::spawn_blocking(move || {
        if cancel_for_worker.load(Ordering::Relaxed) {
            return Err("Detection cancelled by user".to_string());
        }

        let img = decode_detection_image(&params.image_path)?;

        if cancel_for_worker.load(Ordering::Relaxed) {
            return Err("Detection cancelled by user".to_string());
        }

        let (result, raw_boxes) = {
            let mut guard = cache_arc
                .lock()
                .map_err(|_| "Detection model cache lock poisoned".to_string())?;
            let model = ensure_cached_model(&mut guard, &model_path_str, &provider)?;
            model
                .detect_objects_advanced_with_progress(
                    &img,
                    &params.image_path,
                    params.confidence_threshold,
                    params.nms_threshold,
                    BASE_RAW_CONF_FLOOR,
                    tiled,
                    tile_size,
                    tile_overlap,
                    Some(&cancel_for_worker),
                    |cur, tot, msg| {
                        let pct = if tot > 0 {
                            (cur as f64 / tot as f64) * 100.0
                        } else {
                            0.0
                        };
                        jm_for_worker.update_progress(&job_id_for_worker, cur as u32, msg);
                        let _ = app_for_worker.emit(
                            "detection-progress",
                            serde_json::json!({
                                "current": cur,
                                "total": tot,
                                "percentage": pct,
                                "message": msg
                            }),
                        );
                    },
                )
                .map_err(|e| format!("Detection failed: {}", e))?
        };

        if let Ok(mut raw_guard) = raw_arc.lock() {
            *raw_guard = Some(CachedDetectionSession {
                file_path: params.image_path.clone(),
                image_width: result.image_width,
                image_height: result.image_height,
                raw_boxes,
            });
        }

        update_last_detection_info(&last_info_arc, &result.detections);
        Ok(result)
    })
    .await
    .map_err(|e| format!("Detection worker failed: {}", e))?;

    if let Ok(mut cancel_guard) = active_cancel_arc.lock() {
        *cancel_guard = None;
    }

    match &res {
        Ok(r) => job_manager.finish_job(
            &job_id,
            Some(serde_json::json!({ "detections": r.detections.len() })),
        ),
        Err(e) if e.contains("cancelled by user") => {
            let _ = job_manager.cancel_job(&job_id);
        }
        Err(e) => job_manager.fail_job(&job_id, e),
    }

    res
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExemplarDetectionParams {
    pub image_path: String,
    pub exemplars: Vec<ExemplarBoxInput>,
    pub confidence_threshold: f32,
    pub nms_threshold: f32,
    pub rotation_invariant: Option<bool>,
    pub scale_invariant: Option<bool>,
    pub class_name: Option<String>,
}

#[tauri::command]
pub async fn run_exemplar_detection(
    app: tauri::AppHandle,
    params: ExemplarDetectionParams,
    state: tauri::State<'_, DetectionState>,
    job_state: tauri::State<'_, crate::commands::jobs::JobManagerState>,
) -> Result<AdvancedDetectionResult, String> {
    let job_manager = job_state.manager.clone();
    let (job_id, cancel_token) = job_manager.create_job("Exemplar Cell Detection", 1);
    job_manager.start_job(&job_id);
    job_manager.update_progress(&job_id, 0, "Matching exemplar across image...");
    let _ = app.emit(
        "detection-progress",
        serde_json::json!({ "current": 0, "total": 1, "percentage": 0.0, "message": "Matching exemplar templates..." }),
    );

    if let Ok(mut cancel_guard) = state.active_cancel.lock() {
        *cancel_guard = Some(cancel_token.clone());
    }

    let raw_arc = Arc::clone(&state.last_raw_session);
    let last_info_arc = Arc::clone(&state.last_detection_results);
    let active_cancel_arc = Arc::clone(&state.active_cancel);
    let cancel_for_worker = cancel_token.clone();
    let app_for_worker = app.clone();
    let jm_for_worker = job_manager.clone();
    let job_id_for_worker = job_id.clone();

    let res: Result<AdvancedDetectionResult, String> = tokio::task::spawn_blocking(move || {
        let start = Instant::now();
        if cancel_for_worker.load(Ordering::Relaxed) {
            return Err("Detection cancelled by user".to_string());
        }

        let img = decode_detection_image(&params.image_path)?;

        let pos: Vec<ExemplarBoxInput> = params
            .exemplars
            .iter()
            .filter(|b| !b.negative)
            .cloned()
            .collect();
        let neg: Vec<ExemplarBoxInput> = params
            .exemplars
            .iter()
            .filter(|b| b.negative)
            .cloned()
            .collect();

        let class_name = params
            .class_name
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "Exemplar Cell".to_string());

        let cfg = ExemplarSearchConfig {
            confidence_threshold: params.confidence_threshold,
            nms_threshold: params.nms_threshold,
            raw_conf_floor: 0.20,
            rotation_invariant: params.rotation_invariant.unwrap_or(true),
            scale_invariant: params.scale_invariant.unwrap_or(true),
            class_name: class_name.clone(),
        };

        let (raw_boxes, orig_w, orig_h) = detect_by_exemplars_with_progress(
            &img,
            &pos,
            &neg,
            &cfg,
            Some(&cancel_for_worker),
            |cur, tot, msg| {
                let pct = if tot > 0 {
                    (cur as f64 / tot as f64) * 100.0
                } else {
                    0.0
                };
                jm_for_worker.update_progress(&job_id_for_worker, cur as u32, msg);
                let _ = app_for_worker.emit(
                    "detection-progress",
                    serde_json::json!({
                        "current": cur,
                        "total": tot,
                        "percentage": pct,
                        "message": msg
                    }),
                );
            },
        )?;
        let raw_candidate_count = raw_boxes.len();
        let detections = YoloModel::filter_and_nms(
            &raw_boxes,
            params.confidence_threshold,
            params.nms_threshold,
        );

        if let Ok(mut raw_guard) = raw_arc.lock() {
            *raw_guard = Some(CachedDetectionSession {
                file_path: params.image_path.clone(),
                image_width: orig_w,
                image_height: orig_h,
                raw_boxes,
            });
        }
        update_last_detection_info(&last_info_arc, &detections);

        Ok(AdvancedDetectionResult {
            file_path: params.image_path,
            detections,
            raw_candidate_count,
            image_width: orig_w,
            image_height: orig_h,
            model_input_width: orig_w,
            model_input_height: orig_h,
            processing_time_ms: start.elapsed().as_secs_f64() * 1000.0,
            execution_provider: "Built-in Exemplar Matcher".to_string(),
            tiled: false,
            tiles_processed: 1,
            class_names: vec![class_name],
        })
    })
    .await
    .map_err(|e| format!("Exemplar detection worker failed: {}", e))?;

    if let Ok(mut cancel_guard) = active_cancel_arc.lock() {
        *cancel_guard = None;
    }

    match &res {
        Ok(r) => job_manager.finish_job(
            &job_id,
            Some(serde_json::json!({ "detections": r.detections.len() })),
        ),
        Err(e) if e.contains("cancelled by user") => {
            let _ = job_manager.cancel_job(&job_id);
        }
        Err(e) => job_manager.fail_job(&job_id, e),
    }

    res
}

#[tauri::command]
pub fn refilter_detection_results(
    confidence_threshold: f32,
    nms_threshold: f32,
    state: tauri::State<'_, DetectionState>,
) -> Result<RefilterResult, String> {
    let start = Instant::now();
    let raw_guard = state
        .last_raw_session
        .lock()
        .map_err(|_| "Raw detection session lock poisoned".to_string())?;

    let session = raw_guard
        .as_ref()
        .ok_or_else(|| "No cached detection session available".to_string())?;

    let filtered =
        YoloModel::filter_and_nms(&session.raw_boxes, confidence_threshold, nms_threshold);
    update_last_detection_info(&state.last_detection_results, &filtered);

    Ok(RefilterResult {
        detections: filtered,
        raw_candidate_count: session.raw_boxes.len(),
        filter_time_ms: start.elapsed().as_secs_f64() * 1000.0,
    })
}

#[tauri::command]
pub async fn load_detection_image_info(
    image_path: String,
    max_preview_dim: Option<u32>,
) -> Result<DetectionImageInfo, String> {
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

        // Probe SVS / TIFF / WSI through WsiReader first to preserve spatial calibration metadata (MPP/Mag)
        let cap = max_preview_dim.unwrap_or(4096).clamp(512, 8192);
        let (width, height, preview_img, mpp_x, mpp_y, mag, is_calibrated, format_label) =
            if is_wsi_or_tiff_ext(path) {
                match crate::wsi::open_slide_auto(&image_path, 256) {
                    Ok(wsi) => {
                        let meta = wsi.metadata().clone();
                        let thumb_bytes = wsi.get_thumbnail(cap)?;
                        let thumb = image::load_from_memory(&thumb_bytes)
                            .map_err(|e| format!("Failed to decode slide thumbnail: {}", e))?;
                        (
                            meta.level_0_width,
                            meta.level_0_height,
                            thumb,
                            meta.mpp_x,
                            meta.mpp_y,
                            meta.magnification,
                            meta.is_calibrated,
                            meta.vendor_format,
                        )
                    }
                    Err(wsi_err) => {
                        let reader = image::ImageReader::open(path)
                            .and_then(|r| r.with_guessed_format())
                            .map_err(|e| {
                                format!(
                                    "Failed to open slide '{}': {} ({})",
                                    image_path, e, wsi_err
                                )
                            })?;
                        let guessed_fmt = reader
                            .format()
                            .map(|f| format!("{:?}", f))
                            .unwrap_or_else(|| ext.to_uppercase());
                        let img = reader.decode().map_err(|e| {
                            format!("Failed to decode slide ({}) / WSI ({})", e, wsi_err)
                        })?;
                        let w = img.width();
                        let h = img.height();
                        let preview = if w > cap || h > cap {
                            img.resize(cap, cap, image::imageops::FilterType::Triangle)
                        } else {
                            img
                        };
                        (w, h, preview, 0.0, 0.0, 0.0, false, guessed_fmt)
                    }
                }
            } else {
                match image::ImageReader::open(path).and_then(|r| r.with_guessed_format()) {
                    Ok(reader) => {
                        let guessed_fmt = reader
                            .format()
                            .map(|f| format!("{:?}", f))
                            .unwrap_or_else(|| ext.to_uppercase());
                        match reader.decode() {
                            Ok(img) => {
                                let w = img.width();
                                let h = img.height();
                                let preview = if w > cap || h > cap {
                                    img.resize(cap, cap, image::imageops::FilterType::Triangle)
                                } else {
                                    img
                                };
                                (w, h, preview, 0.0, 0.0, 0.0, false, guessed_fmt)
                            }
                            Err(decode_err) => {
                                let wsi = crate::wsi::open_slide_auto(&image_path, 256).map_err(
                                    |wsi_err| {
                                        format!(
                                            "Failed to decode image ({}) / WSI ({})",
                                            decode_err, wsi_err
                                        )
                                    },
                                )?;
                                let meta = wsi.metadata().clone();
                                let thumb_bytes = wsi.get_thumbnail(cap)?;
                                let thumb = image::load_from_memory(&thumb_bytes).map_err(|e| {
                                    format!("Failed to decode slide thumbnail: {}", e)
                                })?;
                                (
                                    meta.level_0_width,
                                    meta.level_0_height,
                                    thumb,
                                    meta.mpp_x,
                                    meta.mpp_y,
                                    meta.magnification,
                                    meta.is_calibrated,
                                    meta.vendor_format,
                                )
                            }
                        }
                    }
                    Err(open_err) => {
                        return Err(format!(
                            "Failed to open image '{}': {}",
                            image_path, open_err
                        ));
                    }
                }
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

        Ok(DetectionImageInfo {
            file_path: image_path,
            width,
            height,
            preview_data_url: format!("data:{};base64,{}", mime, b64),
            format: format_label,
            mpp_x,
            mpp_y,
            magnification: mag,
            is_calibrated,
        })
    })
    .await
    .map_err(|e| format!("Image loader task failed: {}", e))?
}

pub fn box_color_rgb(class_id: i32) -> [u8; 3] {
    let palette: [[u8; 3]; 10] = [
        [50, 213, 232],  // Cyan (primary)
        [32, 201, 151],  // Emerald
        [245, 185, 66],  // Amber
        [241, 107, 117], // Coral
        [167, 139, 250], // Violet
        [87, 157, 255],  // Blue
        [244, 114, 182], // Pink
        [163, 230, 53],  // Lime
        [251, 146, 60],  // Orange
        [45, 212, 191],  // Teal
    ];
    palette[((class_id % 10 + 10) % 10) as usize]
}

fn box_color_hex(class_id: i32) -> String {
    let [r, g, b] = box_color_rgb(class_id);
    format!("#{:02X}{:02X}{:02X}", r, g, b)
}

fn render_boxes_on_rgb(
    rgb_img: &mut image::RgbImage,
    boxes: &[BoundingBox],
    show_labels: bool,
    show_confidence: bool,
    model_letterbox_640: bool,
) {
    let img_width = rgb_img.width() as f32;
    let img_height = rgb_img.height() as f32;

    let (scale, offset_x, offset_y) = if model_letterbox_640 {
        let s = 640.0_f32 / img_width.max(img_height);
        let ox = (640.0 - img_width * s) / 2.0;
        let oy = (640.0 - img_height * s) / 2.0;
        (s, ox, oy)
    } else {
        (1.0_f32, 0.0_f32, 0.0_f32)
    };

    let line_thickness = ((img_width.max(img_height) / 450.0) as u32).clamp(2, 6);

    for (idx, box_item) in boxes.iter().enumerate() {
        let color = box_color_rgb(box_item.class_id);

        let raw_left = box_item.x - box_item.width / 2.0;
        let raw_top = box_item.y - box_item.height / 2.0;

        let orig_left = ((raw_left - offset_x) / scale).max(0.0);
        let orig_top = ((raw_top - offset_y) / scale).max(0.0);
        let orig_right = ((raw_left + box_item.width - offset_x) / scale).min(img_width);
        let orig_bottom = ((raw_top + box_item.height - offset_y) / scale).min(img_height);

        let left = orig_left.round() as i32;
        let top = orig_top.round() as i32;
        let right = orig_right.round() as i32;
        let bottom = orig_bottom.round() as i32;

        let w = (right - left).max(1);
        let h = (bottom - top).max(1);

        for x in left..(left + w) {
            if x < 0 || x >= img_width as i32 {
                continue;
            }
            for t in 0..line_thickness as i32 {
                let py1 = top + t;
                if py1 >= 0 && py1 < img_height as i32 {
                    rgb_img.put_pixel(x as u32, py1 as u32, image::Rgb(color));
                }
                let py2 = top + h - 1 - t;
                if py2 >= 0 && py2 < img_height as i32 {
                    rgb_img.put_pixel(x as u32, py2 as u32, image::Rgb(color));
                }
            }
        }
        for y in top..(top + h) {
            if y < 0 || y >= img_height as i32 {
                continue;
            }
            for t in 0..line_thickness as i32 {
                let px1 = left + t;
                if px1 >= 0 && px1 < img_width as i32 {
                    rgb_img.put_pixel(px1 as u32, y as u32, image::Rgb(color));
                }
                let px2 = left + w - 1 - t;
                if px2 >= 0 && px2 < img_width as i32 {
                    rgb_img.put_pixel(px2 as u32, y as u32, image::Rgb(color));
                }
            }
        }

        if show_labels {
            let label = if show_confidence {
                format!(
                    "#{} {} {:.0}%",
                    idx + 1,
                    box_item.class_name,
                    box_item.confidence * 100.0
                )
            } else {
                format!("#{} {}", idx + 1, box_item.class_name)
            };

            let label_w = label.chars().count() as i32 * 8 + 6;
            let label_h = 14;
            let label_x = left.max(0);
            let label_y = if top >= label_h + 2 {
                top - label_h - 2
            } else {
                top + 2
            }
            .max(0);

            for lx in label_x..(label_x + label_w).min(img_width as i32) {
                for ly in label_y..(label_y + label_h).min(img_height as i32) {
                    rgb_img.put_pixel(lx as u32, ly as u32, image::Rgb([16, 24, 39]));
                }
            }

            let mut draw_x = label_x + 3;
            for ch in label.chars() {
                if draw_x + 8 > img_width as i32 {
                    break;
                }
                let ascii = ch as u8;
                if (32..=126).contains(&ascii) {
                    let glyph = FONT_8X8[(ascii - 32) as usize];
                    for (gy, row) in glyph.iter().enumerate() {
                        for gx in 0..8 {
                            if row & (1 << gx) != 0 {
                                let px = draw_x + gx;
                                let py = label_y + 3 + gy as i32;
                                if px >= 0
                                    && px < img_width as i32
                                    && py >= 0
                                    && py < img_height as i32
                                {
                                    rgb_img.put_pixel(
                                        px as u32,
                                        py as u32,
                                        image::Rgb([255, 255, 255]),
                                    );
                                }
                            }
                        }
                    }
                }
                draw_x += 8;
            }
        }
    }
}

#[tauri::command]
pub fn draw_bounding_boxes(image_path: String, boxes: Vec<BoundingBox>) -> Result<String, String> {
    let img = image::open(&image_path).map_err(|e| format!("Failed to open image: {}", e))?;
    let mut rgb_img = img.to_rgb8();

    render_boxes_on_rgb(&mut rgb_img, &boxes, true, true, true);

    let mut buffer: Vec<u8> = Vec::new();
    let encoder = image::codecs::png::PngEncoder::new(&mut buffer);
    image::ImageEncoder::write_image(
        encoder,
        rgb_img.as_raw(),
        rgb_img.width(),
        rgb_img.height(),
        image::ExtendedColorType::Rgb8,
    )
    .map_err(|e| format!("Failed to encode PNG: {}", e))?;

    let base64_string = base64::engine::general_purpose::STANDARD.encode(&buffer);
    Ok(format!("data:image/png;base64,{}", base64_string))
}

#[tauri::command]
pub async fn export_annotated_image(
    image_path: String,
    boxes: Vec<BoundingBox>,
    save_path: Option<String>,
    show_labels: Option<bool>,
    show_confidence: Option<bool>,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let img = decode_detection_image(&image_path)?;

        let mut rgb_img = img.to_rgb8();
        render_boxes_on_rgb(
            &mut rgb_img,
            &boxes,
            show_labels.unwrap_or(true),
            show_confidence.unwrap_or(true),
            false,
        );

        if let Some(target_path) = save_path.filter(|s| !s.trim().is_empty()) {
            let file = std::fs::File::create(&target_path).map_err(|e| {
                format!("Failed to create annotated image '{}': {}", target_path, e)
            })?;
            let writer = BufWriter::new(file);
            let encoder = image::codecs::png::PngEncoder::new(writer);
            image::ImageEncoder::write_image(
                encoder,
                rgb_img.as_raw(),
                rgb_img.width(),
                rgb_img.height(),
                image::ExtendedColorType::Rgb8,
            )
            .map_err(|e| format!("Failed to encode PNG: {}", e))?;
            return Ok(target_path);
        }

        let mut buffer: Vec<u8> = Vec::new();
        let encoder = image::codecs::png::PngEncoder::new(&mut buffer);
        image::ImageEncoder::write_image(
            encoder,
            rgb_img.as_raw(),
            rgb_img.width(),
            rgb_img.height(),
            image::ExtendedColorType::Rgb8,
        )
        .map_err(|e| format!("Failed to encode PNG: {}", e))?;

        let b64 = base64::engine::general_purpose::STANDARD.encode(&buffer);
        Ok(format!("data:image/png;base64,{}", b64))
    })
    .await
    .map_err(|e| format!("Annotated export task failed: {}", e))?
}

#[tauri::command]
pub fn get_detection_results(
    state: tauri::State<'_, DetectionState>,
) -> Result<Vec<DetectionInfo>, String> {
    Ok(state.last_detection_results.lock().unwrap().clone())
}

pub fn build_detection_csv(
    image_path: &str,
    detections: &[BoundingBox],
    processing_time_ms: f64,
) -> Result<String, String> {
    let mut wtr = csv::Writer::from_writer(Vec::new());
    wtr.write_record([
        "ImageName",
        "TotalDetectionsInImage",
        "DetectionTime(ms)",
        "DetectionID",
        "ClassID",
        "ClassName",
        "Confidence",
        "Box_X",
        "Box_Y",
        "Box_Width",
        "Box_Height",
    ])
    .map_err(|e| e.to_string())?;

    let image_name = PathBuf::from(image_path)
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_string();
    let total_str = detections.len().to_string();
    let time_str = format!("{:.2}", processing_time_ms);

    for (i, det) in detections.iter().enumerate() {
        wtr.write_record([
            image_name.as_str(),
            total_str.as_str(),
            time_str.as_str(),
            &(i + 1).to_string(),
            &det.class_id.to_string(),
            det.class_name.as_str(),
            &format!("{:.4}", det.confidence),
            &format!("{:.2}", det.x),
            &format!("{:.2}", det.y),
            &format!("{:.2}", det.width),
            &format!("{:.2}", det.height),
        ])
        .map_err(|e| e.to_string())?;
    }

    let bytes = wtr.into_inner().map_err(|e| e.to_string())?;
    String::from_utf8(bytes).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn export_detection_csv(
    image_path: String,
    detections: Vec<BoundingBox>,
    processing_time_ms: f64,
) -> Result<String, String> {
    build_detection_csv(&image_path, &detections, processing_time_ms)
}

#[tauri::command]
pub fn export_detection_formats(
    image_path: String,
    detections: Vec<BoundingBox>,
    image_width: u32,
    image_height: u32,
    processing_time_ms: f64,
    format: String,
    save_path: String,
    mpp_x: Option<f64>,
    mpp_y: Option<f64>,
) -> Result<String, String> {
    let image_name = PathBuf::from(&image_path)
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_string();

    let content = match format.to_lowercase().as_str() {
        "csv" => build_detection_csv(&image_path, &detections, processing_time_ms)?,
        "json" => {
            let payload = serde_json::json!({
                "image_name": image_name,
                "file_path": image_path,
                "image_width": image_width,
                "image_height": image_height,
                "processing_time_ms": processing_time_ms,
                "mpp_x": mpp_x,
                "mpp_y": mpp_y,
                "total_detections": detections.len(),
                "detections": detections.iter().enumerate().map(|(idx, d)| {
                    serde_json::json!({
                        "id": idx + 1,
                        "class_id": d.class_id,
                        "class_name": d.class_name,
                        "confidence": d.confidence,
                        "center_x": d.x,
                        "center_y": d.y,
                        "width": d.width,
                        "height": d.height,
                        "left": d.left(),
                        "top": d.top(),
                    })
                }).collect::<Vec<_>>()
            });
            serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())?
        }
        "coco" => {
            let mut cat_map: BTreeMap<i32, String> = BTreeMap::new();
            for d in &detections {
                cat_map
                    .entry(d.class_id)
                    .or_insert_with(|| d.class_name.clone());
            }
            let categories: Vec<_> = cat_map
                .iter()
                .map(|(id, name)| {
                    serde_json::json!({
                        "id": id + 1,
                        "name": name,
                        "supercategory": "tissue"
                    })
                })
                .collect();
            let annotations: Vec<_> = detections
                .iter()
                .enumerate()
                .map(|(idx, d)| {
                    serde_json::json!({
                        "id": idx + 1,
                        "image_id": 1,
                        "category_id": d.class_id + 1,
                        "bbox": [d.left(), d.top(), d.width, d.height],
                        "area": d.area(),
                        "score": d.confidence,
                        "iscrowd": 0
                    })
                })
                .collect();
            let coco = serde_json::json!({
                "images": [{
                    "id": 1,
                    "file_name": image_name,
                    "width": image_width,
                    "height": image_height
                }],
                "categories": categories,
                "annotations": annotations
            });
            serde_json::to_string_pretty(&coco).map_err(|e| e.to_string())?
        }
        "yolo" => {
            let w = (image_width as f32).max(1.0);
            let h = (image_height as f32).max(1.0);
            let mut out = String::new();
            for d in &detections {
                let cx = (d.x / w).clamp(0.0, 1.0);
                let cy = (d.y / h).clamp(0.0, 1.0);
                let bw = (d.width / w).clamp(0.0, 1.0);
                let bh = (d.height / h).clamp(0.0, 1.0);
                out.push_str(&format!(
                    "{} {:.6} {:.6} {:.6} {:.6} {:.4}\n",
                    d.class_id, cx, cy, bw, bh, d.confidence
                ));
            }
            out
        }
        "geojson" => {
            let features: Vec<_> = detections
                .iter()
                .enumerate()
                .map(|(idx, d)| {
                    let x1 = d.left();
                    let y1 = d.top();
                    let x2 = d.right();
                    let y2 = d.bottom();
                    serde_json::json!({
                        "type": "Feature",
                        "id": idx + 1,
                        "geometry": {
                            "type": "Polygon",
                            "coordinates": [[[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]]]
                        },
                        "properties": {
                            "objectType": "detection",
                            "classification": {
                                "name": d.class_name,
                                "color": box_color_rgb(d.class_id)
                            },
                            "measurements": {
                                "confidence": d.confidence,
                                "width_px": d.width,
                                "height_px": d.height,
                                "area_px": d.area()
                            }
                        }
                    })
                })
                .collect();
            let fc = serde_json::json!({
                "type": "FeatureCollection",
                "features": features
            });
            serde_json::to_string_pretty(&fc).map_err(|e| e.to_string())?
        }
        other => return Err(format!("Unsupported export format: {}", other)),
    };

    std::fs::write(&save_path, content.as_bytes())
        .map_err(|e| format!("Failed to write export file '{}': {}", save_path, e))?;

    Ok(save_path)
}

#[tauri::command]
pub fn send_detections_to_rois(
    image_path: String,
    detections: Vec<BoundingBox>,
    slide_id: Option<String>,
    mpp_x: Option<f64>,
    mpp_y: Option<f64>,
    group_name: Option<String>,
    roi_state: tauri::State<'_, RoiState>,
) -> Result<usize, String> {
    let resolved_slide = slide_id.filter(|s| !s.trim().is_empty()).or_else(|| {
        Path::new(&image_path)
            .file_name()
            .and_then(|n| n.to_str())
            .map(|s| s.to_string())
    });
    let resolved_group = group_name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "AI Detections".to_string());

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

    let mut count = 0usize;
    for (idx, det) in detections.iter().enumerate() {
        let item = RoiItem {
            id: String::new(),
            name: format!("{} #{}", det.class_name, idx + 1),
            shape: RoiShape::Rectangle {
                x: det.left().max(0.0) as f64,
                y: det.top().max(0.0) as f64,
                width: det.width.max(1.0) as f64,
                height: det.height.max(1.0) as f64,
            },
            color: box_color_hex(det.class_id),
            group_name: resolved_group.clone(),
            slide_id: resolved_slide.clone(),
            parent_id: None,
            class_id: Some(det.class_id.to_string()),
            class_name: Some(det.class_name.clone()),
            is_visible: true,
            is_locked: false,
            tags: vec!["detection".to_string(), det.class_name.clone()],
            notes: Some(format!("Confidence: {:.1}%", det.confidence * 100.0)),
            measurements: None,
        };
        roi_state.manager.add(item, calibration.as_ref());
        count += 1;
    }

    Ok(count)
}

#[tauri::command]
pub fn list_models_in_directory(directory: String) -> Result<Vec<String>, String> {
    let mut models = Vec::new();

    let dir = PathBuf::from(&directory);
    if !dir.exists() {
        let _ = std::fs::create_dir_all(&dir);
        return Ok(models);
    }

    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file() {
                if let Some(ext) = path.extension().and_then(|s| s.to_str()) {
                    if ext.eq_ignore_ascii_case("onnx") {
                        models.push(
                            path.file_name()
                                .unwrap_or_default()
                                .to_string_lossy()
                                .to_string(),
                        );
                    }
                }
            } else if path.is_dir() {
                let sub_name = path
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("")
                    .to_string();
                if sub_name.is_empty() {
                    continue;
                }
                if let Ok(sub_entries) = std::fs::read_dir(&path) {
                    for sub_entry in sub_entries.flatten() {
                        let sp = sub_entry.path();
                        if sp.is_file()
                            && sp
                                .extension()
                                .and_then(|s| s.to_str())
                                .map(|s| s.eq_ignore_ascii_case("onnx"))
                                .unwrap_or(false)
                        {
                            let fname = sp.file_name().unwrap_or_default().to_string_lossy();
                            models.push(format!("{}/{}", sub_name, fname));
                        }
                    }
                }
            }
        }
    }

    models.sort();
    Ok(models)
}

#[tauri::command]
pub fn read_file_bytes(path: String) -> Result<Vec<u8>, String> {
    std::fs::read(&path).map_err(|e| format!("Failed to read file: {}", e))
}

const FONT_8X8: [[u8; 8]; 95] = [
    [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
    [0x18, 0x3C, 0x3C, 0x18, 0x18, 0x00, 0x18, 0x00],
    [0x36, 0x36, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
    [0x36, 0x36, 0x7F, 0x36, 0x7F, 0x36, 0x36, 0x00],
    [0x0C, 0x3E, 0x03, 0x1E, 0x30, 0x1F, 0x0C, 0x00],
    [0x00, 0x63, 0x33, 0x18, 0x0C, 0x66, 0x63, 0x00],
    [0x1C, 0x36, 0x1C, 0x6E, 0x3B, 0x33, 0x6E, 0x00],
    [0x06, 0x06, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00],
    [0x18, 0x0C, 0x06, 0x06, 0x06, 0x0C, 0x18, 0x00],
    [0x06, 0x0C, 0x18, 0x18, 0x18, 0x0C, 0x06, 0x00],
    [0x00, 0x66, 0x3C, 0xFF, 0x3C, 0x66, 0x00, 0x00],
    [0x00, 0x0C, 0x0C, 0x3F, 0x0C, 0x0C, 0x00, 0x00],
    [0x00, 0x00, 0x00, 0x00, 0x00, 0x0C, 0x0C, 0x06],
    [0x00, 0x00, 0x00, 0x3F, 0x00, 0x00, 0x00, 0x00],
    [0x00, 0x00, 0x00, 0x00, 0x00, 0x0C, 0x0C, 0x00],
    [0x60, 0x30, 0x18, 0x0C, 0x06, 0x03, 0x01, 0x00],
    [0x3E, 0x63, 0x73, 0x7B, 0x6F, 0x67, 0x3E, 0x00],
    [0x0C, 0x0E, 0x0C, 0x0C, 0x0C, 0x0C, 0x3F, 0x00],
    [0x1E, 0x33, 0x30, 0x1C, 0x06, 0x33, 0x3F, 0x00],
    [0x1E, 0x33, 0x30, 0x1C, 0x30, 0x33, 0x1E, 0x00],
    [0x38, 0x3C, 0x36, 0x33, 0x7F, 0x30, 0x78, 0x00],
    [0x3F, 0x03, 0x1F, 0x30, 0x30, 0x33, 0x1E, 0x00],
    [0x1C, 0x06, 0x03, 0x1F, 0x33, 0x33, 0x1E, 0x00],
    [0x3F, 0x33, 0x18, 0x0C, 0x0C, 0x0C, 0x0C, 0x00],
    [0x1E, 0x33, 0x33, 0x1E, 0x33, 0x33, 0x1E, 0x00],
    [0x1E, 0x33, 0x33, 0x3E, 0x30, 0x18, 0x0E, 0x00],
    [0x00, 0x0C, 0x0C, 0x00, 0x00, 0x0C, 0x0C, 0x00],
    [0x00, 0x0C, 0x0C, 0x00, 0x00, 0x0C, 0x0C, 0x06],
    [0x18, 0x0C, 0x06, 0x03, 0x06, 0x0C, 0x18, 0x00],
    [0x00, 0x00, 0x3F, 0x00, 0x00, 0x3F, 0x00, 0x00],
    [0x06, 0x0C, 0x18, 0x30, 0x18, 0x0C, 0x06, 0x00],
    [0x1E, 0x33, 0x30, 0x18, 0x0C, 0x00, 0x0C, 0x00],
    [0x3E, 0x63, 0x7B, 0x7B, 0x7B, 0x03, 0x1E, 0x00],
    [0x0C, 0x1E, 0x33, 0x33, 0x3F, 0x33, 0x33, 0x00],
    [0x3F, 0x66, 0x66, 0x3E, 0x66, 0x66, 0x3F, 0x00],
    [0x3C, 0x66, 0x03, 0x03, 0x03, 0x66, 0x3C, 0x00],
    [0x1F, 0x36, 0x66, 0x66, 0x66, 0x36, 0x1F, 0x00],
    [0x7F, 0x46, 0x16, 0x1E, 0x16, 0x46, 0x7F, 0x00],
    [0x7F, 0x46, 0x16, 0x1E, 0x16, 0x06, 0x0F, 0x00],
    [0x3C, 0x66, 0x03, 0x03, 0x73, 0x66, 0x7C, 0x00],
    [0x33, 0x33, 0x33, 0x3F, 0x33, 0x33, 0x33, 0x00],
    [0x1E, 0x0C, 0x0C, 0x0C, 0x0C, 0x0C, 0x1E, 0x00],
    [0x78, 0x30, 0x30, 0x30, 0x33, 0x33, 0x1E, 0x00],
    [0x67, 0x66, 0x36, 0x1E, 0x36, 0x66, 0x67, 0x00],
    [0x0F, 0x06, 0x06, 0x06, 0x46, 0x66, 0x7F, 0x00],
    [0x63, 0x77, 0x7F, 0x7F, 0x6B, 0x63, 0x63, 0x00],
    [0x63, 0x73, 0x7B, 0x6F, 0x67, 0x63, 0x63, 0x00],
    [0x1C, 0x36, 0x63, 0x63, 0x63, 0x36, 0x1C, 0x00],
    [0x3F, 0x66, 0x66, 0x3E, 0x06, 0x06, 0x0F, 0x00],
    [0x1E, 0x33, 0x33, 0x33, 0x3B, 0x1E, 0x38, 0x00],
    [0x3F, 0x66, 0x66, 0x3E, 0x36, 0x66, 0x67, 0x00],
    [0x1E, 0x33, 0x07, 0x0E, 0x38, 0x33, 0x1E, 0x00],
    [0x3F, 0x2D, 0x0C, 0x0C, 0x0C, 0x0C, 0x1E, 0x00],
    [0x33, 0x33, 0x33, 0x33, 0x33, 0x33, 0x3F, 0x00],
    [0x33, 0x33, 0x33, 0x33, 0x33, 0x1E, 0x0C, 0x00],
    [0x63, 0x63, 0x63, 0x6B, 0x7F, 0x77, 0x63, 0x00],
    [0x63, 0x63, 0x36, 0x1C, 0x1C, 0x36, 0x63, 0x00],
    [0x33, 0x33, 0x33, 0x1E, 0x0C, 0x0C, 0x1E, 0x00],
    [0x7F, 0x63, 0x31, 0x18, 0x4C, 0x66, 0x7F, 0x00],
    [0x1E, 0x06, 0x06, 0x06, 0x06, 0x06, 0x1E, 0x00],
    [0x03, 0x06, 0x0C, 0x18, 0x30, 0x60, 0x40, 0x00],
    [0x1E, 0x18, 0x18, 0x18, 0x18, 0x18, 0x1E, 0x00],
    [0x08, 0x1C, 0x36, 0x63, 0x00, 0x00, 0x00, 0x00],
    [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xFF],
    [0x0C, 0x0C, 0x18, 0x00, 0x00, 0x00, 0x00, 0x00],
    [0x00, 0x00, 0x1E, 0x30, 0x3E, 0x33, 0x6E, 0x00],
    [0x07, 0x06, 0x06, 0x3E, 0x66, 0x66, 0x3B, 0x00],
    [0x00, 0x00, 0x1E, 0x33, 0x03, 0x33, 0x1E, 0x00],
    [0x38, 0x30, 0x30, 0x3E, 0x33, 0x33, 0x6E, 0x00],
    [0x00, 0x00, 0x1E, 0x33, 0x3F, 0x03, 0x1E, 0x00],
    [0x1C, 0x36, 0x06, 0x0F, 0x06, 0x06, 0x0F, 0x00],
    [0x00, 0x00, 0x6E, 0x33, 0x33, 0x3E, 0x30, 0x1F],
    [0x07, 0x06, 0x36, 0x6E, 0x66, 0x66, 0x67, 0x00],
    [0x0C, 0x00, 0x0E, 0x0C, 0x0C, 0x0C, 0x1E, 0x00],
    [0x30, 0x00, 0x30, 0x30, 0x30, 0x33, 0x33, 0x1E],
    [0x07, 0x06, 0x66, 0x36, 0x1E, 0x36, 0x67, 0x00],
    [0x0E, 0x0C, 0x0C, 0x0C, 0x0C, 0x0C, 0x1E, 0x00],
    [0x00, 0x00, 0x33, 0x7F, 0x7F, 0x6B, 0x63, 0x00],
    [0x00, 0x00, 0x1F, 0x33, 0x33, 0x33, 0x33, 0x00],
    [0x00, 0x00, 0x1E, 0x33, 0x33, 0x33, 0x1E, 0x00],
    [0x00, 0x00, 0x3B, 0x66, 0x66, 0x3E, 0x06, 0x0F],
    [0x00, 0x00, 0x6E, 0x33, 0x33, 0x3E, 0x30, 0x78],
    [0x00, 0x00, 0x3B, 0x6E, 0x66, 0x06, 0x0F, 0x00],
    [0x00, 0x00, 0x3E, 0x03, 0x1E, 0x30, 0x1F, 0x00],
    [0x08, 0x0C, 0x3E, 0x0C, 0x0C, 0x2C, 0x18, 0x00],
    [0x00, 0x00, 0x33, 0x33, 0x33, 0x33, 0x6E, 0x00],
    [0x00, 0x00, 0x33, 0x33, 0x33, 0x1E, 0x0C, 0x00],
    [0x00, 0x00, 0x63, 0x6B, 0x7F, 0x7F, 0x36, 0x00],
    [0x00, 0x00, 0x63, 0x36, 0x1C, 0x36, 0x63, 0x00],
    [0x00, 0x00, 0x33, 0x33, 0x33, 0x3E, 0x30, 0x1F],
    [0x00, 0x00, 0x3F, 0x19, 0x0C, 0x26, 0x3F, 0x00],
    [0x38, 0x0C, 0x0C, 0x07, 0x0C, 0x0C, 0x38, 0x00],
    [0x18, 0x18, 0x18, 0x00, 0x18, 0x18, 0x18, 0x00],
    [0x07, 0x0C, 0x0C, 0x38, 0x0C, 0x0C, 0x07, 0x00],
    [0x6E, 0x3B, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_list_models_in_directory_onnx_only() {
        let temp_dir = tempfile::tempdir().unwrap();
        let path = temp_dir.path();
        std::fs::write(path.join("model_a.onnx"), b"onnx content").unwrap();
        std::fs::write(path.join("model_b.tissueaimodel"), b"encrypted content").unwrap();
        std::fs::write(path.join("other.txt"), b"text").unwrap();

        let models = list_models_in_directory(path.to_str().unwrap().to_string()).unwrap();
        assert_eq!(models, vec!["model_a.onnx".to_string()]);
    }

    #[test]
    fn test_list_models_includes_one_level_subdirectories() {
        let temp_dir = tempfile::tempdir().unwrap();
        let root = temp_dir.path();
        let detect_sub = root.join("detect");
        std::fs::create_dir_all(&detect_sub).unwrap();
        std::fs::write(root.join("root_model.onnx"), b"onnx").unwrap();
        std::fs::write(detect_sub.join("sub_model.onnx"), b"onnx").unwrap();

        let models = list_models_in_directory(root.to_str().unwrap().to_string()).unwrap();
        assert_eq!(
            models,
            vec![
                "detect/sub_model.onnx".to_string(),
                "root_model.onnx".to_string(),
            ]
        );
        assert!(dir_has_onnx(root));
    }

    #[test]
    fn test_csv_escaping_and_formats() {
        let boxes = vec![BoundingBox {
            x: 120.5,
            y: 240.25,
            width: 40.0,
            height: 30.0,
            confidence: 0.8765,
            class_id: 0,
            class_name: "cell, type A".to_string(),
        }];

        let csv_out = build_detection_csv("slide, 01.png", &boxes, 14.5).unwrap();
        assert!(csv_out.contains("\"slide, 01.png\""));
        assert!(csv_out.contains("\"cell, type A\""));

        let temp_dir = tempfile::tempdir().unwrap();
        let yolo_path = temp_dir.path().join("out.txt");
        export_detection_formats(
            "img.png".to_string(),
            boxes.clone(),
            1000,
            500,
            10.0,
            "yolo".to_string(),
            yolo_path.to_string_lossy().to_string(),
            None,
            None,
        )
        .unwrap();
        let yolo_txt = std::fs::read_to_string(yolo_path).unwrap();
        assert!(yolo_txt.starts_with("0 0.120500 0.480500 0.040000 0.060000"));
    }
}
