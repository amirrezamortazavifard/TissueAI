use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Instant;

use base64::Engine;
use burn::backend::{Autodiff, NdArray};
use burn::module::{AutodiffModule, Module};
use burn::optim::decay::WeightDecayConfig;
use burn::optim::{AdamConfig, AdamWConfig, GradientsParams, Optimizer, SgdConfig};
use burn::prelude::Int;
use burn::record::{BinGzFileRecorder, FullPrecisionSettings};
use burn::tensor::Tensor;
use image::{GenericImageView, ImageFormat};
use tauri::{Emitter, State};

use crate::commands::roi::RoiState;
use crate::roi::{Point2D, RoiItem, RoiShape};
use crate::tools::trainable::classifier;
use crate::tools::trainable::dataset;
use crate::tools::trainable::dataset_export;
use crate::tools::trainable::feature_extractor;
use crate::tools::trainable::ssd::boxes::{box_generation, generate_all_default_boxes, xyxy_nms};
use crate::tools::trainable::ssd::loss::{calculate_loss, SSDLossInput};
use crate::tools::trainable::ssd::model::SSD;
use crate::tools::trainable::trainer;

pub struct TrainableState {
    pub cancel_training: Arc<AtomicBool>,
}

impl Default for TrainableState {
    fn default() -> Self {
        Self {
            cancel_training: Arc::new(AtomicBool::new(false)),
        }
    }
}

#[tauri::command]
pub fn cancel_trainable_training(state: State<'_, TrainableState>) -> bool {
    state.cancel_training.store(true, Ordering::Relaxed);
    true
}

// ======================= Pixel MLP Segmentation =======================

#[tauri::command]
pub fn get_feature_count(settings: feature_extractor::FeatureSettings) -> usize {
    settings.total_feature_count()
}

#[tauri::command]
pub fn extract_features_from_image(
    image_path: String,
    settings: feature_extractor::FeatureSettings,
) -> Result<Vec<Vec<f32>>, String> {
    let img = image::open(&image_path).map_err(|e| e.to_string())?;
    let feature_maps = feature_extractor::extract_feature_maps(&img, &settings);
    let (w, h) = (feature_maps.width, feature_maps.height);
    let mut all_features = Vec::with_capacity((w * h) as usize);
    for y in 0..h {
        for x in 0..w {
            all_features.push(feature_extractor::get_feature_vector(&feature_maps, x, y));
        }
    }
    Ok(all_features)
}

#[derive(serde::Deserialize)]
pub struct TrainRequest {
    pub image_paths: Vec<String>,
    pub annotations: Vec<Vec<AnnotationData>>,
    pub classes: Vec<classifier::ClassInfo>,
    pub settings: classifier::TrainingSettings,
    pub feature_settings: feature_extractor::FeatureSettings,
    #[serde(default)]
    pub output_dir: Option<String>,
}

#[derive(serde::Deserialize)]
pub struct AnnotationData {
    #[serde(default)]
    pub polygon: Vec<PointData>,
    #[serde(default)]
    pub shape_type: Option<String>,
    #[serde(default)]
    pub stroke_width: Option<f32>,
    pub class_id: usize,
}

#[derive(serde::Deserialize, Clone, Copy)]
pub struct PointData {
    pub x: f32,
    pub y: f32,
}

#[derive(serde::Serialize)]
pub struct PixelTrainResult {
    pub loss_history: Vec<f32>,
    pub accuracy: f32,
    pub num_classes: usize,
    pub feature_count: usize,
    pub epochs_trained: usize,
    pub model_path: String,
    pub message: String,
}

fn rasterize_annotation_into_mask(ann: &AnnotationData, mask: &mut [i32], w: u32, h: u32) {
    let class_val = ann.class_id as i32;
    let st = ann.shape_type.as_deref().unwrap_or("polygon");
    match st {
        "rectangle" if ann.polygon.len() >= 2 => {
            let x1 = ann.polygon[0].x.min(ann.polygon[1].x).max(0.0) as u32;
            let y1 = ann.polygon[0].y.min(ann.polygon[1].y).max(0.0) as u32;
            let x2 = ann.polygon[0].x.max(ann.polygon[1].x).min(w as f32 - 1.0) as u32;
            let y2 = ann.polygon[0].y.max(ann.polygon[1].y).min(h as f32 - 1.0) as u32;
            for y in y1..=y2 {
                for x in x1..=x2 {
                    mask[(y * w + x) as usize] = class_val;
                }
            }
        }
        "circle" if ann.polygon.len() >= 2 => {
            let cx = ann.polygon[0].x;
            let cy = ann.polygon[0].y;
            let r = (ann.polygon[1].x - cx).hypot(ann.polygon[1].y - cy);
            let r2 = r * r;
            let min_x = (cx - r).max(0.0) as u32;
            let max_x = (cx + r).min(w as f32 - 1.0) as u32;
            let min_y = (cy - r).max(0.0) as u32;
            let max_y = (cy + r).min(h as f32 - 1.0) as u32;
            for y in min_y..=max_y {
                for x in min_x..=max_x {
                    let dx = x as f32 - cx;
                    let dy = y as f32 - cy;
                    if dx * dx + dy * dy <= r2 {
                        mask[(y * w + x) as usize] = class_val;
                    }
                }
            }
        }
        "linestrip" | "line" | "brush" if !ann.polygon.is_empty() => {
            let radius = (ann.stroke_width.unwrap_or(6.0) * 0.5).max(1.5);
            let r2 = radius * radius;
            for seg in 0..ann.polygon.len() {
                let p0 = ann.polygon[seg];
                let p1 = if seg + 1 < ann.polygon.len() {
                    ann.polygon[seg + 1]
                } else {
                    p0
                };
                let dist = (p1.x - p0.x).hypot(p1.y - p0.y);
                let steps = (dist / 1.5).ceil().max(1.0) as usize;
                for s in 0..=steps {
                    let t = s as f32 / steps as f32;
                    let px = p0.x + (p1.x - p0.x) * t;
                    let py = p0.y + (p1.y - p0.y) * t;
                    let min_x = (px - radius).max(0.0) as u32;
                    let max_x = (px + radius).min(w as f32 - 1.0) as u32;
                    let min_y = (py - radius).max(0.0) as u32;
                    let max_y = (py + radius).min(h as f32 - 1.0) as u32;
                    for y in min_y..=max_y {
                        for x in min_x..=max_x {
                            if (x as f32 - px).powi(2) + (y as f32 - py).powi(2) <= r2 {
                                mask[(y * w + x) as usize] = class_val;
                            }
                        }
                    }
                }
            }
        }
        "point" if !ann.polygon.is_empty() => {
            let px = ann.polygon[0].x;
            let py = ann.polygon[0].y;
            let radius = 3.0f32;
            let min_x = (px - radius).max(0.0) as u32;
            let max_x = (px + radius).min(w as f32 - 1.0) as u32;
            let min_y = (py - radius).max(0.0) as u32;
            let max_y = (py + radius).min(h as f32 - 1.0) as u32;
            for y in min_y..=max_y {
                for x in min_x..=max_x {
                    if (x as f32 - px).powi(2) + (y as f32 - py).powi(2) <= 9.0 {
                        mask[(y * w + x) as usize] = class_val;
                    }
                }
            }
        }
        _ => {
            if ann.polygon.len() >= 3 {
                let points: Vec<(f32, f32)> = ann.polygon.iter().map(|p| (p.x, p.y)).collect();
                fill_polygon_i32(mask, w, h, &points, class_val);
            }
        }
    }
}

fn fill_polygon_i32(mask: &mut [i32], w: u32, h: u32, points: &[(f32, f32)], class_id: i32) {
    if points.len() < 3 {
        return;
    }
    let min_y = points.iter().map(|p| p.1 as i32).min().unwrap_or(0).max(0) as u32;
    let max_y = points
        .iter()
        .map(|p| p.1 as i32)
        .max()
        .unwrap_or(0)
        .min(h as i32 - 1) as u32;
    if min_y > max_y {
        return;
    }
    for y in min_y..=max_y {
        let mut intersections = Vec::new();
        let n = points.len();
        for i in 0..n {
            let j = (i + 1) % n;
            let (x1, y1) = points[i];
            let (x2, y2) = points[j];
            if (y1 <= y as f32 && y2 > y as f32) || (y2 <= y as f32 && y1 > y as f32) {
                let t = (y as f32 - y1) / (y2 - y1);
                intersections.push(x1 + t * (x2 - x1));
            }
        }
        intersections.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        let mut i = 0;
        while i + 1 < intersections.len() {
            let x_start = (intersections[i] as i32).max(0) as u32;
            let x_end = (intersections[i + 1] as i32).min(w as i32 - 1) as u32;
            for x in x_start..=x_end {
                mask[(y * w + x) as usize] = class_id;
            }
            i += 2;
        }
    }
}

#[tauri::command]
pub async fn train_segmentation_model(
    app_handle: tauri::AppHandle,
    state: State<'_, TrainableState>,
    request: TrainRequest,
) -> Result<PixelTrainResult, String> {
    state.cancel_training.store(false, Ordering::Relaxed);
    let cancel = state.cancel_training.clone();

    tokio::task::spawn_blocking(move || {
        if request.classes.len() < 2 {
            return Err("At least 2 classes required for pixel segmentation".to_string());
        }
        let feature_count = request.feature_settings.total_feature_count();
        let mut model = classifier::initialize_mlp(
            feature_count,
            request.classes.len(),
            &request.settings.hidden_layers,
        );

        let mut per_class_samples: Vec<Vec<classifier::TrainingSample>> =
            vec![Vec::new(); request.classes.len()];

        for (img_idx, img_path) in request.image_paths.iter().enumerate() {
            if cancel.load(Ordering::Relaxed) {
                return Err("Training cancelled by user".to_string());
            }
            let img = match image::open(img_path) {
                Ok(i) => i,
                Err(_) => continue,
            };
            // Downscale very large images for fast interactive feature training while mapping coords
            let (orig_w, orig_h) = img.dimensions();
            let max_dim = orig_w.max(orig_h);
            let scale = if max_dim > 1024 {
                1024.0 / max_dim as f32
            } else {
                1.0
            };
            let proc_img = if scale < 1.0 {
                img.resize_exact(
                    ((orig_w as f32 * scale) as u32).max(32),
                    ((orig_h as f32 * scale) as u32).max(32),
                    image::imageops::FilterType::Triangle,
                )
            } else {
                img
            };

            let feature_maps =
                feature_extractor::extract_feature_maps(&proc_img, &request.feature_settings);
            let (w, h) = (feature_maps.width, feature_maps.height);
            let mut mask = vec![-1i32; (w * h) as usize];

            if img_idx < request.annotations.len() {
                for ann in &request.annotations[img_idx] {
                    let scaled_ann = AnnotationData {
                        polygon: ann
                            .polygon
                            .iter()
                            .map(|p| PointData {
                                x: p.x * scale,
                                y: p.y * scale,
                            })
                            .collect(),
                        shape_type: ann.shape_type.clone(),
                        stroke_width: ann.stroke_width.map(|sw| sw * scale),
                        class_id: ann.class_id,
                    };
                    rasterize_annotation_into_mask(&scaled_ann, &mut mask, w, h);
                }
            }

            // Collect explicitly labeled pixels (stride 1 or 2 if massive)
            for y in 0..h {
                for x in 0..w {
                    let lbl = mask[(y * w + x) as usize];
                    if lbl >= 0 && (lbl as usize) < request.classes.len() {
                        let c = lbl as usize;
                        if per_class_samples[c].len() < 4000 {
                            let fv = feature_extractor::get_feature_vector(&feature_maps, x, y);
                            per_class_samples[c].push(classifier::TrainingSample {
                                features: fv,
                                label: c,
                            });
                        }
                    }
                }
            }
        }

        // Subsample to balanced cap per class (max 1500 per class for crisp speed)
        use rand::seq::SliceRandom;
        let mut rng = rand::thread_rng();
        let mut all_samples: Vec<classifier::TrainingSample> = Vec::new();
        for mut bucket in per_class_samples {
            if bucket.len() > 1500 {
                bucket.shuffle(&mut rng);
                bucket.truncate(1500);
            }
            all_samples.extend(bucket);
        }

        if all_samples.is_empty() {
            return Err(
                "No labeled pixels found. Annotate regions/strokes for at least 2 classes first."
                    .to_string(),
            );
        }

        let start = Instant::now();
        let mut settings_chunk = request.settings.clone();
        settings_chunk.epochs = 1;
        let total_epochs = request.settings.epochs.max(1);
        let mut loss_history = Vec::with_capacity(total_epochs);
        let mut final_acc = 0.0f32;

        for ep in 0..total_epochs {
            if cancel.load(Ordering::Relaxed) {
                break;
            }
            let res = classifier::train_model(&mut model, &all_samples, &settings_chunk);
            let loss = res.loss_history.last().copied().unwrap_or(0.0);
            final_acc = res.accuracy;
            loss_history.push(loss);

            let elapsed = start.elapsed().as_millis() as u64;
            let done = ep + 1;
            let eta = (elapsed / done as u64) * (total_epochs.saturating_sub(done)) as u64;
            let _ = app_handle.emit(
                "training-progress",
                trainer::TrainingProgressPayload {
                    epoch: done,
                    total_epochs,
                    loss,
                    val_loss: None,
                    val_map: Some(final_acc),
                    lr: request.settings.learning_rate as f64,
                    elapsed_ms: elapsed,
                    eta_ms: eta,
                    best_val_loss: None,
                    message: format!(
                        "Pixel MLP Epoch {}/{} — Loss: {:.4} | Pixel Acc: {:.1}%",
                        done,
                        total_epochs,
                        loss,
                        final_acc * 100.0
                    ),
                },
            );
        }

        let out_dir = request
            .output_dir
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("models/pixel_segmentation");
        std::fs::create_dir_all(out_dir).map_err(|e| e.to_string())?;
        let model_file = Path::new(out_dir).join("pixel_mlp.json");
        classifier::save_model(&model, model_file.to_str().unwrap())?;

        // Also mirror to temp for legacy save_trained_model
        let temp_path = std::env::temp_dir().join("tissueai_current_model.json");
        let _ = classifier::save_model(&model, temp_path.to_str().unwrap());

        let meta = trainer::TrainableModelMetadata {
            arch: "pixel_mlp".to_string(),
            model_size: format!("MLP-{:?}", request.settings.hidden_layers),
            input_size: 0,
            classes: request.classes.iter().map(|c| c.name.clone()).collect(),
            model_path: model_file.to_string_lossy().to_string(),
            epochs_trained: loss_history.len(),
            best_loss: loss_history.last().copied().unwrap_or(0.0),
            val_loss: None,
            val_map50: Some(final_acc),
            created_at: chrono::Utc::now().to_rfc3339(),
        };
        trainer::save_model_metadata(&model_file, &meta)?;

        Ok(PixelTrainResult {
            loss_history: loss_history.clone(),
            accuracy: final_acc,
            num_classes: model.num_classes,
            feature_count: model.feature_count,
            epochs_trained: loss_history.len(),
            model_path: model_file.to_string_lossy().to_string(),
            message: format!(
                "Pixel Segmentation MLP trained ({} epochs, {:.1}% pixel accuracy)",
                loss_history.len(),
                final_acc * 100.0
            ),
        })
        .map(|r| r)
    })
    .await
    .map_err(|e| format!("Training task failed: {}", e))?
}

// Helper trait avoided above cleanly — remove unused field!
#[tauri::command]
pub fn save_trained_model(path: String) -> Result<(), String> {
    let temp_path = std::env::temp_dir().join("tissueai_current_model.json");
    if !temp_path.exists() {
        return Err("No trained model found. Train a model first.".to_string());
    }
    std::fs::copy(&temp_path, &path).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn load_trained_model(path: String) -> Result<classifier::MlpModel, String> {
    classifier::load_model(&path)
}

#[derive(serde::Serialize)]
pub struct PredictionResult {
    pub width: u32,
    pub height: u32,
    pub predictions: Vec<u32>,
    pub confidences: Vec<f32>,
    pub num_classes: usize,
}

#[derive(serde::Serialize)]
pub struct PixelClassStat {
    pub class_id: usize,
    pub class_name: String,
    pub color: String,
    pub pixel_count: usize,
    pub percentage: f32,
}

#[derive(serde::Serialize)]
pub struct PixelOverlayPredictionResult {
    pub width: u32,
    pub height: u32,
    pub overlay_data_url: String,
    pub class_stats: Vec<PixelClassStat>,
    pub processing_time_ms: u64,
}

fn parse_hex_color(hex: &str) -> [u8; 3] {
    let clean = hex.trim().trim_start_matches('#');
    if clean.len() == 6 {
        if let (Ok(r), Ok(g), Ok(b)) = (
            u8::from_str_radix(&clean[0..2], 16),
            u8::from_str_radix(&clean[2..4], 16),
            u8::from_str_radix(&clean[4..6], 16),
        ) {
            return [r, g, b];
        }
    }
    [50, 213, 232]
}

#[tauri::command]
pub fn predict_with_model(
    model_path: String,
    image_path: String,
    feature_settings: feature_extractor::FeatureSettings,
) -> Result<PredictionResult, String> {
    let model = classifier::load_model(&model_path)?;
    let img = image::open(&image_path).map_err(|e| e.to_string())?;
    let feature_maps = feature_extractor::extract_feature_maps(&img, &feature_settings);
    let (w, h) = (feature_maps.width, feature_maps.height);
    let mut predictions = vec![0u32; (w * h) as usize];
    let mut confidences = vec![0.0f32; (w * h) as usize];
    for y in 0..h {
        for x in 0..w {
            let fv = feature_extractor::get_feature_vector(&feature_maps, x, y);
            let (class, probs) = classifier::predict(&model, &fv);
            let idx = (y * w + x) as usize;
            predictions[idx] = class as u32;
            confidences[idx] = probs[class];
        }
    }
    Ok(PredictionResult {
        width: w,
        height: h,
        predictions,
        confidences,
        num_classes: model.num_classes,
    })
}

#[tauri::command]
pub async fn predict_pixel_segmentation(
    model_path: String,
    image_path: String,
    classes: Vec<classifier::ClassInfo>,
    feature_settings: feature_extractor::FeatureSettings,
    confidence_threshold: f32,
) -> Result<PixelOverlayPredictionResult, String> {
    tokio::task::spawn_blocking(move || {
        let start = Instant::now();
        let model = classifier::load_model(&model_path)?;
        let img = image::open(&image_path).map_err(|e| format!("Failed to open image: {}", e))?;
        let feature_maps = feature_extractor::extract_feature_maps(&img, &feature_settings);
        let (w, h) = (feature_maps.width, feature_maps.height);
        let total = (w * h) as usize;

        let mut counts = vec![0usize; model.num_classes];
        let mut rgba = image::RgbaImage::new(w, h);
        let palette: Vec<[u8; 3]> = (0..model.num_classes)
            .map(|c| {
                classes
                    .get(c)
                    .map(|ci| parse_hex_color(&ci.color))
                    .unwrap_or([50, 213, 232])
            })
            .collect();

        for y in 0..h {
            for x in 0..w {
                let fv = feature_extractor::get_feature_vector(&feature_maps, x, y);
                let (class, probs) = classifier::predict(&model, &fv);
                let conf = probs.get(class).copied().unwrap_or(0.0);
                if conf >= confidence_threshold && class < model.num_classes {
                    counts[class] += 1;
                    // Class 0 is typically background if named Background; make it subtle
                    let is_bg = classes
                        .get(class)
                        .map(|c| c.name.eq_ignore_ascii_case("background"))
                        .unwrap_or(false);
                    let alpha = if is_bg { 35u8 } else { 155u8 };
                    let [r, g, b] = palette[class];
                    rgba.put_pixel(x, y, image::Rgba([r, g, b, alpha]));
                } else {
                    rgba.put_pixel(x, y, image::Rgba([0, 0, 0, 0]));
                }
            }
        }

        let mut png_bytes = Vec::new();
        image::DynamicImage::ImageRgba8(rgba)
            .write_to(&mut std::io::Cursor::new(&mut png_bytes), ImageFormat::Png)
            .map_err(|e| format!("Failed to encode overlay PNG: {}", e))?;
        let overlay_data_url = format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(&png_bytes)
        );

        let class_stats = (0..model.num_classes)
            .map(|c| {
                let ci = classes.get(c);
                PixelClassStat {
                    class_id: c,
                    class_name: ci
                        .map(|x| x.name.clone())
                        .unwrap_or_else(|| format!("Class {}", c)),
                    color: ci
                        .map(|x| x.color.clone())
                        .unwrap_or_else(|| "#32D5E8".to_string()),
                    pixel_count: counts[c],
                    percentage: if total > 0 {
                        (counts[c] as f32 / total as f32) * 100.0
                    } else {
                        0.0
                    },
                }
            })
            .collect();

        Ok(PixelOverlayPredictionResult {
            width: w,
            height: h,
            overlay_data_url,
            class_stats,
            processing_time_ms: start.elapsed().as_millis() as u64,
        })
    })
    .await
    .map_err(|e| format!("Pixel inference failed: {}", e))?
}

// ======================= Dataset Export =======================

#[tauri::command]
pub fn export_yolo(
    images: Vec<dataset_export::ImageAnnotations>,
    classes: Vec<dataset_export::DatasetClass>,
    settings: dataset_export::ExportSettings,
) -> Result<String, String> {
    dataset_export::export_yolo_dataset(&images, &classes, &settings)
}

#[tauri::command]
pub fn export_pytorch(
    images: Vec<dataset_export::ImageAnnotations>,
    classes: Vec<dataset_export::DatasetClass>,
    settings: dataset_export::ExportSettings,
) -> Result<String, String> {
    dataset_export::export_pytorch_dataset(&images, &classes, &settings)
}

#[tauri::command]
pub fn export_coco(
    images: Vec<dataset_export::ImageAnnotations>,
    classes: Vec<dataset_export::DatasetClass>,
    settings: dataset_export::ExportSettings,
) -> Result<String, String> {
    dataset_export::export_coco_dataset(&images, &classes, &settings)
}

// ======================= YOLOX Training & Inference =======================

fn default_optimizer() -> String {
    "adam".to_string()
}
fn default_weight_decay() -> f64 {
    0.0001
}
fn default_input_size() -> usize {
    640
}
fn default_val_split() -> f32 {
    0.2
}
fn default_true() -> bool {
    true
}

#[derive(serde::Deserialize)]
pub struct YoloxTrainRequest {
    pub image_paths: Vec<String>,
    pub annotations: Vec<Vec<YoloxAnnotation>>,
    pub classes: Vec<(usize, String)>,
    pub epochs: usize,
    pub batch_size: usize,
    pub learning_rate: f64,
    pub model_size: String,
    pub output_dir: String,
    #[serde(default = "default_optimizer")]
    pub optimizer: String,
    #[serde(default = "default_weight_decay")]
    pub weight_decay: f64,
    #[serde(default = "default_input_size")]
    pub image_size: usize,
    #[serde(default = "default_val_split")]
    pub val_split: f32,
    #[serde(default = "default_true")]
    pub augment: bool,
    #[serde(default)]
    pub patience: usize,
}

#[derive(serde::Deserialize)]
pub struct YoloxAnnotation {
    pub class_id: usize,
    pub x_center: f32,
    pub y_center: f32,
    pub width: f32,
    pub height: f32,
}

#[derive(serde::Serialize)]
pub struct YoloxTrainResult {
    pub loss_history: Vec<f32>,
    pub val_loss_history: Vec<f32>,
    pub final_loss: f32,
    pub best_val_loss: Option<f32>,
    pub val_map50: Option<f32>,
    pub epochs_trained: usize,
    pub model_path: String,
    pub cancelled: bool,
    pub message: String,
}

#[tauri::command]
pub async fn train_yolox_model(
    app_handle: tauri::AppHandle,
    state: State<'_, TrainableState>,
    request: YoloxTrainRequest,
) -> Result<YoloxTrainResult, String> {
    if request.classes.is_empty() {
        return Err("At least 1 class required".to_string());
    }
    if request.image_paths.is_empty() {
        return Err("At least 1 image required".to_string());
    }

    state.cancel_training.store(false, Ordering::Relaxed);
    let cancel = state.cancel_training.clone();

    tokio::task::spawn_blocking(move || {
        let mut ds = dataset::DetectionDataset::new();
        for (i, path) in request.image_paths.iter().enumerate() {
            let (w, h) = image::image_dimensions(path).unwrap_or((640, 640));
            let bboxes: Vec<dataset::BBoxAnnotation> = if i < request.annotations.len() {
                request.annotations[i]
                    .iter()
                    .map(|a| dataset::BBoxAnnotation {
                        class_id: a.class_id,
                        x_center: a.x_center.clamp(0.0, 1.0),
                        y_center: a.y_center.clamp(0.0, 1.0),
                        width: a.width.clamp(0.001, 1.0),
                        height: a.height.clamp(0.001, 1.0),
                    })
                    .collect()
            } else {
                Vec::new()
            };
            ds.add_item(dataset::DetectionItem {
                image_path: path.clone(),
                image_width: w,
                image_height: h,
                bboxes,
            });
        }

        let config = trainer::TrainConfig {
            num_classes: request.classes.len(),
            epochs: request.epochs,
            batch_size: request.batch_size,
            learning_rate: request.learning_rate,
            weight_decay: request.weight_decay,
            optimizer: request.optimizer,
            model_size: request.model_size,
            input_size: request.image_size,
            val_split: request.val_split,
            augment: request.augment,
            patience: request.patience,
        };

        let result = trainer::train_yolox(
            &ds,
            &request.classes,
            &config,
            &request.output_dir,
            Some(&app_handle),
            Some(&cancel),
        )?;

        Ok(YoloxTrainResult {
            message: format!(
                "{} YOLOX complete! Epochs: {}, Final Loss: {:.4}{}",
                if result.cancelled {
                    "Cancelled"
                } else {
                    "Finished"
                },
                result.epochs_trained,
                result.final_loss,
                result
                    .val_map50
                    .map(|m| format!(", F1@0.5: {:.1}%", m * 100.0))
                    .unwrap_or_default()
            ),
            loss_history: result.loss_history,
            val_loss_history: result.val_loss_history,
            final_loss: result.final_loss,
            best_val_loss: result.best_val_loss,
            val_map50: result.val_map50,
            epochs_trained: result.epochs_trained,
            model_path: result.model_path,
            cancelled: result.cancelled,
        })
    })
    .await
    .map_err(|e| format!("YOLOX training task panicked: {}", e))?
}

#[derive(serde::Serialize, Clone)]
pub struct DetectionBoxResult {
    pub class_id: usize,
    pub class_name: String,
    pub confidence: f32,
    pub x1: f32,
    pub y1: f32,
    pub x2: f32,
    pub y2: f32,
}

#[tauri::command]
pub async fn predict_yolox(
    model_path: String,
    image_path: String,
    classes: Vec<String>,
    model_size: String,
    input_size: usize,
    confidence_threshold: f32,
    nms_threshold: f32,
    tiled: Option<bool>,
) -> Result<Vec<DetectionBoxResult>, String> {
    tokio::task::spawn_blocking(move || {
        let meta = trainer::load_model_metadata(Path::new(&model_path));
        let eff_classes: Vec<String> = meta
            .as_ref()
            .filter(|m| !m.classes.is_empty())
            .map(|m| m.classes.clone())
            .unwrap_or(classes);

        let boxes = trainer::predict_yolox_image(
            &model_path,
            &image_path,
            &eff_classes,
            &model_size,
            input_size,
            confidence_threshold,
            nms_threshold,
            tiled.unwrap_or(false),
        )?;

        Ok(boxes
            .into_iter()
            .map(|b| DetectionBoxResult {
                class_id: b.class_id,
                class_name: eff_classes
                    .get(b.class_id)
                    .cloned()
                    .unwrap_or_else(|| format!("Class {}", b.class_id)),
                confidence: b.confidence,
                x1: b.x1,
                y1: b.y1,
                x2: b.x2,
                y2: b.y2,
            })
            .collect())
    })
    .await
    .map_err(|e| format!("YOLOX inference failed: {}", e))?
}

// ======================= Image Loading & Directory Inspection =======================

#[derive(serde::Serialize)]
pub struct TrainableImagePayload {
    pub data_url: String,
    pub width: u32,
    pub height: u32,
    pub format: String,
}

fn encode_image_to_data_url(path: &str) -> Result<TrainableImagePayload, String> {
    let ext = Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("png")
        .to_lowercase();

    // Browser <img> natively decodes PNG, JPEG, GIF, WebP, BMP, but NOT TIFF.
    if matches!(ext.as_str(), "tif" | "tiff") {
        let img = image::open(path).map_err(|e| format!("Failed to decode TIFF image: {}", e))?;
        let (w, h) = img.dimensions();
        let mut png_buf = Vec::new();
        img.write_to(&mut std::io::Cursor::new(&mut png_buf), ImageFormat::Png)
            .map_err(|e| format!("Failed to transcode TIFF to PNG: {}", e))?;
        let b64 = base64::engine::general_purpose::STANDARD.encode(&png_buf);
        return Ok(TrainableImagePayload {
            data_url: format!("data:image/png;base64,{}", b64),
            width: w,
            height: h,
            format: ext,
        });
    }

    let (w, h) = image::image_dimensions(path).unwrap_or((0, 0));
    let img_bytes = std::fs::read(path).map_err(|e| format!("Failed to read image: {}", e))?;
    let mime = match ext.as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "bmp" => "image/bmp",
        "gif" => "image/gif",
        "webp" => "image/webp",
        _ => "image/png",
    };
    let b64 = base64::engine::general_purpose::STANDARD.encode(&img_bytes);
    Ok(TrainableImagePayload {
        data_url: format!("data:{};base64,{}", mime, b64),
        width: w,
        height: h,
        format: ext,
    })
}

#[tauri::command]
pub fn load_trainable_image(path: String) -> Result<String, String> {
    Ok(encode_image_to_data_url(&path)?.data_url)
}

#[tauri::command]
pub fn load_trainable_image_info(path: String) -> Result<TrainableImagePayload, String> {
    encode_image_to_data_url(&path)
}

#[derive(serde::Serialize)]
pub struct DirectoryImageEntry {
    pub path: String,
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub has_labels: bool,
    pub label_count: usize,
}

#[tauri::command]
pub fn inspect_trainable_directory(paths: Vec<String>) -> Result<Vec<DirectoryImageEntry>, String> {
    let mut out = Vec::with_capacity(paths.len());
    for p in paths {
        let path_obj = Path::new(&p);
        let name = path_obj
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(&p)
            .to_string();
        let (width, height) = image::image_dimensions(&p).unwrap_or((0, 0));
        let lbl_path = get_label_file_path(p.clone());
        let (has_labels, label_count) = if Path::new(&lbl_path).exists() {
            match std::fs::read_to_string(&lbl_path)
                .ok()
                .and_then(|s| serde_json::from_str::<LabelmeFile>(&s).ok())
            {
                Some(lf) => (!lf.shapes.is_empty(), lf.shapes.len()),
                None => (false, 0),
            }
        } else {
            (false, 0)
        };
        out.push(DirectoryImageEntry {
            path: p,
            name,
            width,
            height,
            has_labels,
            label_count,
        });
    }
    Ok(out)
}

#[tauri::command]
pub fn inspect_trainable_model(model_path: String) -> Option<trainer::TrainableModelMetadata> {
    trainer::load_model_metadata(Path::new(&model_path))
}

// ======================= LabelMe JSON IO =======================

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone)]
pub struct LabelmeShape {
    pub label: String,
    pub points: Vec<Vec<f64>>,
    pub group_id: Option<i64>,
    pub description: Option<String>,
    pub shape_type: String,
    pub flags: Option<serde_json::Value>,
    pub mask: Option<String>,
}

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone)]
pub struct LabelmeFile {
    pub version: Option<String>,
    pub flags: Option<serde_json::Value>,
    pub shapes: Vec<LabelmeShape>,
    pub image_path: String,
    #[serde(rename = "imagePath")]
    pub image_path_key: Option<String>,
    pub image_data: Option<String>,
    #[serde(rename = "imageData")]
    pub image_data_key: Option<String>,
    pub image_width: Option<u32>,
    pub image_height: Option<u32>,
}

#[tauri::command]
pub fn save_labelme_json(
    path: String,
    shapes: Vec<LabelmeShape>,
    image_path: String,
    image_width: u32,
    image_height: u32,
) -> Result<(), String> {
    let file = LabelmeFile {
        version: Some("5.8.0".to_string()),
        flags: Some(serde_json::json!({})),
        shapes,
        image_path: image_path.clone(),
        image_path_key: Some(image_path),
        image_data: None,
        image_data_key: None,
        image_width: Some(image_width),
        image_height: Some(image_height),
    };
    let json = serde_json::to_string_pretty(&file).map_err(|e| e.to_string())?;
    std::fs::write(&path, json).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn load_labelme_json(path: String) -> Result<LabelmeFile, String> {
    let data = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let file: LabelmeFile = serde_json::from_str(&data).map_err(|e| e.to_string())?;
    Ok(file)
}

#[tauri::command]
pub fn open_directory(path: String) -> Result<Vec<String>, String> {
    let entries = std::fs::read_dir(&path).map_err(|e| format!("Cannot read dir: {}", e))?;
    let mut files: Vec<String> = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|e| e.to_string())?;
        let p = entry.path();
        let ext = p
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();
        if matches!(
            ext.as_str(),
            "jpg" | "jpeg" | "png" | "bmp" | "tiff" | "tif" | "gif" | "webp"
        ) {
            files.push(p.to_string_lossy().to_string());
        }
    }
    files.sort();
    Ok(files)
}

#[tauri::command]
pub fn get_label_file_path(image_path: String) -> String {
    let p = Path::new(&image_path);
    let parent = p.parent().unwrap_or(Path::new("."));
    let stem = p.file_stem().and_then(|e| e.to_str()).unwrap_or("unknown");
    parent
        .join(format!("{}.json", stem))
        .to_string_lossy()
        .to_string()
}

#[tauri::command]
pub fn check_label_exists(image_path: String) -> bool {
    let label_path = get_label_file_path(image_path);
    Path::new(&label_path).exists()
}

// ======================= SSD Training & Inference =======================

#[derive(serde::Deserialize)]
#[allow(dead_code)]
pub struct SsdTrainRequest {
    pub image_paths: Vec<String>,
    pub annotations: Vec<Vec<SsdAnnotation>>,
    pub classes: Vec<String>,
    pub epochs: usize,
    pub batch_size: usize,
    pub learning_rate: f64,
    pub output_dir: String,
    #[serde(default = "default_optimizer")]
    pub optimizer: String,
    #[serde(default = "default_weight_decay")]
    pub weight_decay: f64,
    #[serde(default = "default_val_split")]
    pub val_split: f32,
    #[serde(default = "default_true")]
    pub augment: bool,
}

#[derive(serde::Deserialize, Clone)]
pub struct SsdAnnotation {
    pub class_id: usize,
    pub x1: f32,
    pub y1: f32,
    pub x2: f32,
    pub y2: f32,
}

#[derive(serde::Serialize)]
pub struct SsdTrainResult {
    pub loss_history: Vec<f32>,
    pub val_loss_history: Vec<f32>,
    pub final_loss: f32,
    pub best_val_loss: Option<f32>,
    pub epochs_trained: usize,
    pub model_path: String,
    pub cancelled: bool,
    pub message: String,
}

enum SsdOptim<Bk: burn::tensor::backend::AutodiffBackend> {
    Adam(burn::optim::adaptor::OptimizerAdaptor<burn::optim::Adam, SSD<Bk>, Bk>),
    AdamW(burn::optim::adaptor::OptimizerAdaptor<burn::optim::AdamW, SSD<Bk>, Bk>),
    Sgd(burn::optim::adaptor::OptimizerAdaptor<burn::optim::Sgd<Bk::InnerBackend>, SSD<Bk>, Bk>),
}

impl SsdOptim<Autodiff<NdArray<f32>>> {
    fn step(
        &mut self,
        lr: f64,
        model: SSD<Autodiff<NdArray<f32>>>,
        grads: GradientsParams,
    ) -> SSD<Autodiff<NdArray<f32>>> {
        match self {
            Self::Adam(o) => o.step(lr, model, grads),
            Self::AdamW(o) => o.step(lr, model, grads),
            Self::Sgd(o) => o.step(lr, model, grads),
        }
    }
}

struct CachedSsdSample {
    chw: Vec<f32>,
    gt_boxes: Vec<[f32; 4]>,
    labels: Vec<i32>,
}

#[tauri::command]
pub async fn train_ssd_model(
    app_handle: tauri::AppHandle,
    state: State<'_, TrainableState>,
    request: SsdTrainRequest,
) -> Result<SsdTrainResult, String> {
    if request.classes.is_empty() {
        return Err("No classes defined".to_string());
    }
    if request.image_paths.is_empty() {
        return Err("No images provided".to_string());
    }

    state.cancel_training.store(false, Ordering::Relaxed);
    let cancel = state.cancel_training.clone();

    tokio::task::spawn_blocking(move || {
        use rand::seq::SliceRandom;
        use rand::SeedableRng;

        type B = NdArray<f32>;
        type AB = Autodiff<B>;

        let device = Default::default();
        let num_classes = request.classes.len() + 1; // +1 for background at id 0

        // Pre-cache resized CHW tensors + true original-dimension normalized boxes!
        let mut all_samples: Vec<CachedSsdSample> = Vec::new();
        for (idx, path) in request.image_paths.iter().enumerate() {
            let img = match image::open(path) {
                Ok(i) => i,
                Err(_) => continue,
            };
            let orig_w = img.width().max(1) as f32;
            let orig_h = img.height().max(1) as f32;

            let resized = img
                .resize_exact(300, 300, image::imageops::FilterType::Triangle)
                .to_rgb8();
            let plane = 300 * 300;
            let mut chw = vec![0.0f32; 3 * plane];
            for y in 0..300u32 {
                for x in 0..300u32 {
                    let p = resized.get_pixel(x, y);
                    let pos = (y * 300 + x) as usize;
                    chw[pos] = p[0] as f32 / 255.0;
                    chw[plane + pos] = p[1] as f32 / 255.0;
                    chw[2 * plane + pos] = p[2] as f32 / 255.0;
                }
            }

            let mut gt_boxes = Vec::new();
            let mut labels = Vec::new();
            if idx < request.annotations.len() {
                for ann in &request.annotations[idx] {
                    let x1 = (ann.x1 / orig_w).clamp(0.0, 0.99);
                    let y1 = (ann.y1 / orig_h).clamp(0.0, 0.99);
                    let x2 = (ann.x2 / orig_w).clamp(x1 + 0.005, 1.0);
                    let y2 = (ann.y2 / orig_h).clamp(y1 + 0.005, 1.0);
                    gt_boxes.push([x1, y1, x2, y2]);
                    labels.push((ann.class_id + 1).min(num_classes - 1) as i32);
                }
            }
            if gt_boxes.is_empty() {
                gt_boxes.push([0.0, 0.0, 0.01, 0.01]);
                labels.push(0);
            }

            all_samples.push(CachedSsdSample {
                chw,
                gt_boxes,
                labels,
            });
        }

        if all_samples.is_empty() {
            return Err("No readable images found for SSD training".to_string());
        }

        let mut split_indices: Vec<usize> = (0..all_samples.len()).collect();
        let mut seed_rng = rand::rngs::StdRng::seed_from_u64(42);
        split_indices.shuffle(&mut seed_rng);
        let val_cnt = if all_samples.len() > 2 && request.val_split > 0.0 {
            ((all_samples.len() as f32 * request.val_split.clamp(0.0, 0.5)).round() as usize)
                .max(1)
                .min(all_samples.len() - 1)
        } else {
            0
        };
        let train_indices = &split_indices[..all_samples.len() - val_cnt];
        let val_indices = &split_indices[all_samples.len() - val_cnt..];

        let mut model = SSD::<AB>::new(&device, num_classes);
        let mut optim = match request.optimizer.to_lowercase().as_str() {
            "adamw" => SsdOptim::AdamW(
                AdamWConfig::new()
                    .with_weight_decay(request.weight_decay as f32)
                    .init::<AB, SSD<AB>>(),
            ),
            "sgd" => SsdOptim::Sgd(
                SgdConfig::new()
                    .with_weight_decay(Some(WeightDecayConfig::new(request.weight_decay as f32)))
                    .init::<AB, SSD<AB>>(),
            ),
            _ => SsdOptim::Adam(AdamConfig::new().init::<AB, SSD<AB>>()),
        };

        std::fs::create_dir_all(&request.output_dir).map_err(|e| e.to_string())?;
        let model_path = Path::new(&request.output_dir).join("ssd_model.bin.gz");
        let model_stem = trainer::burn_record_stem(&model_path);
        let recorder = BinGzFileRecorder::<FullPrecisionSettings>::default();

        let mut loss_history = Vec::new();
        let mut val_loss_history = Vec::new();
        let mut best_metric = f32::INFINITY;
        let mut last_loss = 0.0f32;
        let mut cancelled = false;
        let start = Instant::now();
        let mut rng = rand::thread_rng();

        for epoch in 0..request.epochs {
            if cancel.load(Ordering::Relaxed) {
                cancelled = true;
                break;
            }

            let mut epoch_order = train_indices.to_vec();
            epoch_order.shuffle(&mut rng);

            let mut epoch_loss = 0.0f32;
            let mut step_count = 0usize;

            for &img_idx in &epoch_order {
                if cancel.load(Ordering::Relaxed) {
                    cancelled = true;
                    break;
                }
                let sample = &all_samples[img_idx];
                // Horizontal flip augmentation when enabled
                let (chw_data, flip_boxes) =
                    if request.augment && rand::Rng::gen_bool(&mut rng, 0.5) {
                        let plane = 300 * 300;
                        let mut flipped = vec![0.0f32; 3 * plane];
                        for c in 0..3 {
                            for y in 0..300 {
                                for x in 0..300 {
                                    flipped[c * plane + y * 300 + x] =
                                        sample.chw[c * plane + y * 300 + (299 - x)];
                                }
                            }
                        }
                        let fboxes: Vec<[f32; 4]> = sample
                            .gt_boxes
                            .iter()
                            .map(|b| [1.0 - b[2], b[1], 1.0 - b[0], b[3]])
                            .collect();
                        (flipped, fboxes)
                    } else {
                        (sample.chw.clone(), sample.gt_boxes.clone())
                    };

                let input_tensor = Tensor::<AB, 1>::from_floats(chw_data.as_slice(), &device)
                    .reshape([1, 3, 300, 300]);

                let (class_logits, bbox_logits, layer_outputs) = model.forward(input_tensor);

                let box_cnt = flip_boxes.len();
                let gt_flat: Vec<f32> = flip_boxes.iter().flat_map(|b| b.iter().copied()).collect();
                let gt_boxes =
                    Tensor::<AB, 1>::from_floats(gt_flat.as_slice(), &device).reshape([box_cnt, 4]);
                let labels = Tensor::<AB, 1, Int>::from_data(sample.labels.as_slice(), &device);

                let loss = calculate_loss(SSDLossInput {
                    class_logits,
                    bbox_logits,
                    layer_outputs,
                    gt_boxes,
                    target_labels: labels,
                });
                let loss_val: f32 = loss.clone().into_scalar();

                let grads = loss.backward();
                let grads = GradientsParams::from_grads(grads, &model);
                model = optim.step(request.learning_rate, model, grads);

                epoch_loss += loss_val;
                step_count += 1;
            }

            if cancelled {
                break;
            }

            let avg_train = if step_count > 0 {
                epoch_loss / step_count as f32
            } else {
                0.0
            };
            last_loss = avg_train;
            loss_history.push(avg_train);

            let val_loss = if !val_indices.is_empty() {
                let valid_model = model.valid();
                let mut v_sum = 0.0f32;
                for &vi in val_indices {
                    let s = &all_samples[vi];
                    let inp = Tensor::<B, 1>::from_floats(s.chw.as_slice(), &device)
                        .reshape([1, 3, 300, 300]);
                    let (cl, bl, lo) = valid_model.forward(inp);
                    let bc = s.gt_boxes.len();
                    let gf: Vec<f32> = s.gt_boxes.iter().flat_map(|b| b.iter().copied()).collect();
                    let gb = Tensor::<B, 1>::from_floats(gf.as_slice(), &device).reshape([bc, 4]);
                    let lb = Tensor::<B, 1, Int>::from_data(s.labels.as_slice(), &device);
                    let vl = calculate_loss(SSDLossInput {
                        class_logits: cl,
                        bbox_logits: bl,
                        layer_outputs: lo,
                        gt_boxes: gb,
                        target_labels: lb,
                    });
                    v_sum += vl.into_scalar();
                }
                let avg_v = v_sum / val_indices.len() as f32;
                val_loss_history.push(avg_v);
                Some(avg_v)
            } else {
                None
            };

            let tracked = val_loss.unwrap_or(avg_train);
            let improved = tracked < best_metric;
            if improved {
                best_metric = tracked;
                let save_mod = model.clone().no_grad().valid();
                save_mod
                    .save_file(&model_stem, &recorder)
                    .map_err(|e| format!("Failed to save SSD checkpoint: {:?}", e))?;
            }

            let elapsed_ms = start.elapsed().as_millis() as u64;
            let done = epoch + 1;
            let eta_ms = (elapsed_ms / done as u64) * (request.epochs.saturating_sub(done)) as u64;

            let _ = app_handle.emit(
                "training-progress",
                trainer::TrainingProgressPayload {
                    epoch: done,
                    total_epochs: request.epochs,
                    loss: avg_train,
                    val_loss,
                    val_map: None,
                    lr: request.learning_rate,
                    elapsed_ms,
                    eta_ms,
                    best_val_loss: Some(best_metric),
                    message: match val_loss {
                        Some(vl) => format!(
                            "SSD Epoch {}/{} — Train: {:.4} | Val: {:.4}{}",
                            done,
                            request.epochs,
                            avg_train,
                            vl,
                            if improved { " ★" } else { "" }
                        ),
                        None => format!(
                            "SSD Epoch {}/{} — Loss: {:.4}{}",
                            done,
                            request.epochs,
                            avg_train,
                            if improved { " ★" } else { "" }
                        ),
                    },
                },
            );
        }

        if !model_path.exists() {
            let final_valid = model.no_grad().valid();
            final_valid
                .save_file(&model_stem, &recorder)
                .map_err(|e| format!("Failed to save SSD model: {:?}", e))?;
        }

        let meta = trainer::TrainableModelMetadata {
            arch: "ssd".to_string(),
            model_size: "ssd-vgg16-300".to_string(),
            input_size: 300,
            classes: request.classes.clone(),
            model_path: model_path.to_string_lossy().to_string(),
            epochs_trained: loss_history.len(),
            best_loss: best_metric,
            val_loss: val_loss_history.last().copied(),
            val_map50: None,
            created_at: chrono::Utc::now().to_rfc3339(),
        };
        trainer::save_model_metadata(&model_path, &meta)?;

        Ok(SsdTrainResult {
            epochs_trained: loss_history.len(),
            final_loss: loss_history.last().copied().unwrap_or(last_loss),
            best_val_loss: if best_metric.is_finite() {
                Some(best_metric)
            } else {
                None
            },
            loss_history,
            val_loss_history,
            model_path: model_path.to_string_lossy().to_string(),
            cancelled,
            message: format!(
                "{} SSD complete! Saved weights to {}. Final loss: {:.4}",
                if cancelled { "Cancelled" } else { "Finished" },
                model_path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("ssd_model.bin.gz"),
                last_loss
            ),
        })
    })
    .await
    .map_err(|e| format!("SSD training task failed: {}", e))?
}

fn ssd_infer_crop<Bk: burn::tensor::backend::Backend>(
    model: &SSD<Bk>,
    crop: &image::DynamicImage,
    num_classes: usize,
    confidence_threshold: f32,
    device: &Bk::Device,
) -> Vec<(f32, f32, f32, f32, f32, usize)> {
    let crop_w = crop.width().max(1) as f32;
    let crop_h = crop.height().max(1) as f32;
    let resized = crop
        .resize_exact(300, 300, image::imageops::FilterType::Triangle)
        .to_rgb8();
    let plane = 300 * 300;
    let mut chw = vec![0.0f32; 3 * plane];
    for y in 0..300u32 {
        for x in 0..300u32 {
            let p = resized.get_pixel(x, y);
            let pos = (y * 300 + x) as usize;
            chw[pos] = p[0] as f32 / 255.0;
            chw[plane + pos] = p[1] as f32 / 255.0;
            chw[2 * plane + pos] = p[2] as f32 / 255.0;
        }
    }

    let input_tensor =
        Tensor::<Bk, 1>::from_floats(chw.as_slice(), device).reshape([1, 3, 300, 300]);
    let (class_logits_3d, bbox_logits_3d, layer_outputs) = model.forward(input_tensor);

    // Vectorized softmax across all anchors at once instead of per-anchor Burn ops
    let class_logits: Tensor<Bk, 2> = class_logits_3d.squeeze::<2>();
    let bbox_logits: Tensor<Bk, 2> = bbox_logits_3d.squeeze::<2>();
    let default_boxes = generate_all_default_boxes(&layer_outputs);
    let decoded_all = box_generation(bbox_logits, default_boxes, (10.0, 10.0, 5.0, 5.0));

    let probs = burn::tensor::activation::softmax(class_logits, 1);
    let num_boxes = probs.dims()[0];
    let probs_data: Vec<f32> = probs.into_data().to_vec().unwrap_or_default();
    let boxes_data: Vec<f32> = decoded_all.into_data().to_vec().unwrap_or_default();

    let mut out = Vec::new();
    for i in 0..num_boxes {
        let base_c = i * num_classes;
        if base_c + num_classes > probs_data.len() || i * 4 + 4 > boxes_data.len() {
            break;
        }
        let mut best_c = 0usize;
        let mut best_p = 0.0f32;
        for c in 1..num_classes {
            let p = probs_data[base_c + c];
            if p > best_p {
                best_p = p;
                best_c = c;
            }
        }
        if best_c > 0 && best_p >= confidence_threshold {
            let x1 = (boxes_data[i * 4] * crop_w).clamp(0.0, crop_w);
            let y1 = (boxes_data[i * 4 + 1] * crop_h).clamp(0.0, crop_h);
            let x2 = (boxes_data[i * 4 + 2] * crop_w).clamp(0.0, crop_w);
            let y2 = (boxes_data[i * 4 + 3] * crop_h).clamp(0.0, crop_h);
            if x2 > x1 + 1.0 && y2 > y1 + 1.0 {
                out.push((x1, y1, x2, y2, best_p, best_c));
            }
        }
    }
    out
}

#[tauri::command]
pub async fn predict_ssd(
    model_path: String,
    image_path: String,
    classes: Vec<String>,
    confidence_threshold: f32,
    nms_threshold: f32,
    tiled: Option<bool>,
) -> Result<Vec<DetectionBoxResult>, String> {
    tokio::task::spawn_blocking(move || {
        type B = NdArray<f32>;

        let path = Path::new(&model_path);
        if !path.exists() {
            return Err(format!("Trained SSD model file not found: {}", model_path));
        }

        let meta = trainer::load_model_metadata(path);
        let eff_classes: Vec<String> = meta
            .as_ref()
            .filter(|m| !m.classes.is_empty())
            .map(|m| m.classes.clone())
            .unwrap_or(classes);

        let device = Default::default();
        let num_classes = eff_classes.len() + 1;
        let recorder = BinGzFileRecorder::<FullPrecisionSettings>::default();
        let model_stem = trainer::burn_record_stem(path);
        let model = SSD::<B>::new(&device, num_classes)
            .load_file(&model_stem, &recorder, &device)
            .map_err(|e| format!("Failed to load SSD weights from '{}': {:?}", model_path, e))?;

        let img = image::open(&image_path).map_err(|e| format!("Failed to open image: {}", e))?;
        let (orig_w, orig_h) = img.dimensions();
        let mut raw_boxes: Vec<(f32, f32, f32, f32, f32, usize)> = Vec::new();

        if tiled.unwrap_or(false) && (orig_w > 450 || orig_h > 450) {
            let tile = 300u32;
            let step = 240u32;
            let mut ys = Vec::new();
            let mut y = 0u32;
            while y < orig_h {
                ys.push(y);
                if y + tile >= orig_h {
                    break;
                }
                y += step;
            }
            let mut xs = Vec::new();
            let mut x = 0u32;
            while x < orig_w {
                xs.push(x);
                if x + tile >= orig_w {
                    break;
                }
                x += step;
            }
            for &ty in &ys {
                for &tx in &xs {
                    let cw = tile.min(orig_w - tx);
                    let ch = tile.min(orig_h - ty);
                    let crop = img.crop_imm(tx, ty, cw, ch);
                    for (x1, y1, x2, y2, conf, cls) in
                        ssd_infer_crop(&model, &crop, num_classes, confidence_threshold, &device)
                    {
                        raw_boxes.push((
                            x1 + tx as f32,
                            y1 + ty as f32,
                            x2 + tx as f32,
                            y2 + ty as f32,
                            conf,
                            cls,
                        ));
                    }
                }
            }
        } else {
            raw_boxes = ssd_infer_crop(&model, &img, num_classes, confidence_threshold, &device);
        }

        let keep = xyxy_nms(&raw_boxes, nms_threshold);
        Ok(keep
            .into_iter()
            .filter_map(|idx| raw_boxes.get(idx))
            .map(|d| {
                let zero_cls = d.5.saturating_sub(1);
                DetectionBoxResult {
                    class_id: zero_cls,
                    class_name: eff_classes
                        .get(zero_cls)
                        .cloned()
                        .unwrap_or_else(|| format!("Class {}", zero_cls)),
                    confidence: d.4,
                    x1: d.0,
                    y1: d.1,
                    x2: d.2,
                    y2: d.3,
                }
            })
            .collect())
    })
    .await
    .map_err(|e| format!("SSD inference task failed: {}", e))?
}

// ======================= ROI Manager Bidirectional Sync =======================

#[derive(serde::Deserialize)]
pub struct TrainableShapeForRoi {
    pub label: String,
    pub shape_type: String,
    pub points: Vec<Vec<f64>>,
    pub color: String,
}

#[derive(serde::Serialize)]
pub struct ImportedRoiShape {
    pub label: String,
    pub shape_type: String,
    pub points: Vec<Vec<f64>>,
    pub color: String,
}

#[tauri::command]
pub fn trainable_send_to_rois(
    image_path: String,
    shapes: Vec<TrainableShapeForRoi>,
    roi_state: State<'_, RoiState>,
) -> Result<usize, String> {
    let slide_name = Path::new(&image_path)
        .file_name()
        .and_then(|n| n.to_str())
        .map(|s| s.to_string());
    let mut added = 0usize;

    for (idx, s) in shapes.iter().enumerate() {
        let roi_shape = match s.shape_type.as_str() {
            "rectangle" if s.points.len() >= 2 => {
                let x1 = s.points[0][0].min(s.points[1][0]);
                let y1 = s.points[0][1].min(s.points[1][1]);
                let w = (s.points[1][0] - s.points[0][0]).abs().max(1.0);
                let h = (s.points[1][1] - s.points[0][1]).abs().max(1.0);
                RoiShape::Rectangle {
                    x: x1,
                    y: y1,
                    width: w,
                    height: h,
                }
            }
            "circle" if s.points.len() >= 2 => {
                let r = (s.points[1][0] - s.points[0][0])
                    .hypot(s.points[1][1] - s.points[0][1])
                    .max(1.0);
                RoiShape::Ellipse {
                    center_x: s.points[0][0],
                    center_y: s.points[0][1],
                    radius_x: r,
                    radius_y: r,
                }
            }
            "point" if !s.points.is_empty() => RoiShape::Point {
                point: Point2D {
                    x: s.points[0][0],
                    y: s.points[0][1],
                },
            },
            "line" | "linestrip" if s.points.len() >= 2 => RoiShape::Polyline {
                points: s
                    .points
                    .iter()
                    .map(|p| Point2D { x: p[0], y: p[1] })
                    .collect(),
            },
            _ if s.points.len() >= 3 => RoiShape::Polygon {
                points: s
                    .points
                    .iter()
                    .map(|p| Point2D { x: p[0], y: p[1] })
                    .collect(),
            },
            _ => continue,
        };

        let item = RoiItem {
            id: String::new(),
            name: format!("Trainable #{} ({})", idx + 1, s.label),
            shape: roi_shape,
            color: s.color.clone(),
            group_name: "Trainable".to_string(),
            slide_id: slide_name.clone(),
            parent_id: None,
            class_id: None,
            class_name: Some(s.label.clone()),
            is_visible: true,
            is_locked: false,
            tags: vec!["trainable".to_string()],
            notes: Some(format!("From {}", image_path)),
            measurements: None,
        };
        roi_state.manager.add(item, None);
        added += 1;
    }

    Ok(added)
}

#[tauri::command]
pub fn trainable_import_from_rois(
    roi_state: State<'_, RoiState>,
) -> Result<Vec<ImportedRoiShape>, String> {
    let items = roi_state.manager.list(None);
    let mut out = Vec::new();
    for item in items {
        let label = item.class_name.clone().unwrap_or_else(|| {
            if item.group_name.is_empty() {
                "Tissue".to_string()
            } else {
                item.group_name.clone()
            }
        });
        let (shape_type, points) = match item.shape {
            RoiShape::Rectangle {
                x,
                y,
                width,
                height,
            } => (
                "rectangle".to_string(),
                vec![vec![x, y], vec![x + width, y + height]],
            ),
            RoiShape::Ellipse {
                center_x,
                center_y,
                radius_x,
                radius_y,
            } => (
                "circle".to_string(),
                vec![
                    vec![center_x, center_y],
                    vec![center_x + radius_x.max(radius_y), center_y],
                ],
            ),
            RoiShape::Polygon { points } => (
                "polygon".to_string(),
                points.into_iter().map(|p| vec![p.x, p.y]).collect(),
            ),
            RoiShape::Polyline { points } => (
                "linestrip".to_string(),
                points.into_iter().map(|p| vec![p.x, p.y]).collect(),
            ),
            RoiShape::Point { point } => ("point".to_string(), vec![vec![point.x, point.y]]),
            RoiShape::MultiPoint { points } => (
                "point".to_string(),
                points.into_iter().take(1).map(|p| vec![p.x, p.y]).collect(),
            ),
        };
        if !points.is_empty() {
            out.push(ImportedRoiShape {
                label,
                shape_type,
                points,
                color: item.color,
            });
        }
    }
    Ok(out)
}
