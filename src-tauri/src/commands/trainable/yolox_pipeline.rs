use std::path::Path;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use tauri::State;

use crate::commands::trainable::model_registry::{
    build_versioned_model_filename, model_file_fingerprint, resolve_trainable_output_dir,
};
use crate::commands::trainable::{
    run_with_large_stack, CachedYoloxEntry, TrainableState, TrainingRunGuard,
};
use crate::tools::trainable::{dataset, trainer};

fn default_optimizer() -> String {
    "adamw".to_string()
}
fn default_weight_decay() -> f64 {
    0.0001
}
fn default_input_size() -> usize {
    416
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
    #[serde(default)]
    pub run_name: Option<String>,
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
    #[serde(default = "default_true")]
    pub skip_unannotated: bool,
    #[serde(default)]
    pub seed: Option<u64>,
    #[serde(default)]
    pub resume_from: Option<String>,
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
    pub per_class_metrics: Vec<trainer::ClassMetric>,
    pub confusion_matrix: Vec<Vec<usize>>,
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

    if request.epochs == 0 {
        return Err("Epochs must be at least 1".to_string());
    }
    if request.batch_size == 0 {
        return Err("Batch size must be at least 1".to_string());
    }
    if !request.learning_rate.is_finite() || request.learning_rate <= 0.0 {
        return Err("Learning rate must be finite and > 0".to_string());
    }

    let run_guard = TrainingRunGuard::acquire(&state.training_active)?;
    state.cancel_training.store(false, Ordering::Relaxed);
    let cancel = state.cancel_training.clone();
    let yolox_cache = state.yolox_cache.clone();

    run_with_large_stack(move || {
        let _guard = run_guard;
        let resolved_out_dir = resolve_trainable_output_dir(Some(&request.output_dir), "yolox");
        let resolved_out_str = resolved_out_dir.to_string_lossy().to_string();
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
            if request.skip_unannotated && bboxes.is_empty() {
                continue;
            }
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
            model_size: request.model_size.clone(),
            input_size: request.image_size,
            val_split: request.val_split,
            augment: request.augment,
            patience: request.patience,
            seed: request.seed,
            resume_from: request.resume_from,
        };

        let model_fname = build_versioned_model_filename(
            request.run_name.as_deref(),
            &request.model_size,
            "bin.gz",
        );

        let result = trainer::train_yolox(
            &ds,
            &request.classes,
            &config,
            &resolved_out_str,
            Some(&model_fname),
            Some(&app_handle),
            Some(&cancel),
        )?;
        if let Ok(mut guard) = yolox_cache.lock() {
            *guard = None;
        }

        Ok(YoloxTrainResult {
            message: format!(
                "{} YOLOX complete! Epochs: {}, Final Loss: {:.4}{}",
                if result.cancelled { "Cancelled" } else { "Finished" },
                result.epochs_trained,
                result.final_loss,
                result
                    .val_map50
                    .map(|m| format!(", Val F1@0.5: {:.1}%", m * 100.0))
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
            per_class_metrics: result.per_class_metrics,
            confusion_matrix: result.confusion_matrix,
        })
    })
    .await
}

#[tauri::command]
pub async fn predict_yolox(
    state: State<'_, TrainableState>,
    model_path: String,
    image_path: String,
    classes: Vec<String>,
    model_size: String,
    input_size: usize,
    confidence_threshold: f32,
    nms_threshold: f32,
    tiled: Option<bool>,
) -> Result<Vec<DetectionBoxResult>, String> {
    let yolox_cache = state.yolox_cache.clone();
    tokio::task::spawn_blocking(move || {
        let path_obj = Path::new(&model_path);
        let fp = model_file_fingerprint(path_obj);

        let predictor: Arc<trainer::LoadedYoloxPredictor> = {
            let cached = yolox_cache
                .lock()
                .ok()
                .and_then(|g| g.clone())
                .filter(|c| c.path == model_path && c.fingerprint == fp);
            if let Some(c) = cached {
                c.predictor
            } else {
                let loaded = Arc::new(trainer::load_yolox_predictor(
                    &model_path,
                    &classes,
                    &model_size,
                    input_size,
                )?);
                if let Ok(mut guard) = yolox_cache.lock() {
                    *guard = Some(CachedYoloxEntry {
                        path: model_path.clone(),
                        fingerprint: fp,
                        predictor: loaded.clone(),
                    });
                }
                loaded
            }
        };

        let boxes = trainer::predict_yolox_with_predictor(
            &predictor,
            &image_path,
            confidence_threshold,
            nms_threshold,
            tiled.unwrap_or(false),
        )?;

        Ok(boxes
            .into_iter()
            .map(|b| DetectionBoxResult {
                class_id: b.class_id,
                class_name: predictor
                    .eff_classes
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
