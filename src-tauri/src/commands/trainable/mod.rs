pub mod dataset_import;
pub mod dataset_io;
pub mod model_registry;
pub mod pixel_pipeline;
pub mod python_env;
pub mod roi_bridge;
pub mod ssd_pipeline;
pub mod ultralytics_pipeline;
pub mod yolox_pipeline;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use crate::tools::detection::yolo_model::YoloModel;
use crate::tools::trainable::{classifier, random_forest, ssd::model::SSD, trainer};
use burn::backend::NdArray;
use tauri::State;

#[derive(Clone)]
pub(crate) struct CachedMlpEntry {
    pub path: String,
    pub fingerprint: (u64, u128),
    pub model: Arc<classifier::MlpModel>,
}

#[derive(Clone)]
pub(crate) struct CachedRfEntry {
    pub path: String,
    pub fingerprint: (u64, u128),
    pub model: Arc<random_forest::RandomForestModel>,
}

#[derive(Clone)]
pub(crate) struct CachedYoloxEntry {
    pub path: String,
    pub fingerprint: (u64, u128),
    pub predictor: Arc<trainer::LoadedYoloxPredictor>,
}

#[derive(Clone)]
pub(crate) struct CachedSsdEntry {
    pub path: String,
    pub fingerprint: (u64, u128),
    pub model: Arc<SSD<NdArray<f32>>>,
    pub eff_classes: Vec<String>,
}

#[derive(Clone)]
pub(crate) struct CachedOnnxEntry {
    pub path: String,
    pub fingerprint: (u64, u128),
    pub model: Arc<Mutex<YoloModel>>,
}

pub struct TrainableState {
    pub cancel_training: Arc<AtomicBool>,
    pub training_active: Arc<AtomicBool>,
    pub cancel_env_setup: Arc<AtomicBool>,
    pub env_setup_active: Arc<AtomicBool>,
    pub(crate) mlp_cache: Arc<Mutex<Option<CachedMlpEntry>>>,
    pub(crate) rf_cache: Arc<Mutex<Option<CachedRfEntry>>>,
    pub(crate) yolox_cache: Arc<Mutex<Option<CachedYoloxEntry>>>,
    pub(crate) ssd_cache: Arc<Mutex<Option<CachedSsdEntry>>>,
    pub(crate) onnx_cache: Arc<Mutex<Option<CachedOnnxEntry>>>,
}

impl Default for TrainableState {
    fn default() -> Self {
        Self {
            cancel_training: Arc::new(AtomicBool::new(false)),
            training_active: Arc::new(AtomicBool::new(false)),
            cancel_env_setup: Arc::new(AtomicBool::new(false)),
            env_setup_active: Arc::new(AtomicBool::new(false)),
            mlp_cache: Arc::new(Mutex::new(None)),
            rf_cache: Arc::new(Mutex::new(None)),
            yolox_cache: Arc::new(Mutex::new(None)),
            ssd_cache: Arc::new(Mutex::new(None)),
            onnx_cache: Arc::new(Mutex::new(None)),
        }
    }
}

/// RAII lock guard ensuring concurrent trainings cannot start and the lock releases even on error.
pub(crate) struct TrainingRunGuard(pub Arc<AtomicBool>);

impl TrainingRunGuard {
    pub fn acquire(flag: &Arc<AtomicBool>) -> Result<Self, String> {
        if flag
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return Err("Another training job is already active. Wait for it to finish or cancel it first.".to_string());
        }
        Ok(Self(flag.clone()))
    }
}

impl Drop for TrainingRunGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// Runs heavy Burn autodiff training on a dedicated 16 MB stack thread so Windows
/// never hits STATUS_STACK_OVERFLOW on deep recursive backward tapes.
/// Also catches any Rust panic so the app never silently loses the worker thread.
pub(crate) async fn run_with_large_stack<F, T>(f: F) -> Result<T, String>
where
    F: FnOnce() -> Result<T, String> + Send + 'static,
    T: Send + 'static,
{
    let (tx, rx) = tokio::sync::oneshot::channel();
    std::thread::Builder::new()
        .name("trainable-worker".to_string())
        .stack_size(16 * 1024 * 1024)
        .spawn(move || {
            let res = match std::panic::catch_unwind(std::panic::AssertUnwindSafe(f)) {
                Ok(inner) => inner,
                Err(payload) => {
                    let msg = if let Some(s) = payload.downcast_ref::<&str>() {
                        (*s).to_string()
                    } else if let Some(s) = payload.downcast_ref::<String>() {
                        s.clone()
                    } else {
                        "Unknown internal panic during training".to_string()
                    };
                    Err(format!("Training aborted cleanly after internal error: {}", msg))
                }
            };
            let _ = tx.send(res);
        })
        .map_err(|e| format!("Failed to spawn training thread: {}", e))?;
    rx.await
        .map_err(|_| "Training worker thread terminated unexpectedly.".to_string())?
}

#[tauri::command]
pub fn cancel_trainable_training(state: State<'_, TrainableState>) -> bool {
    state.cancel_training.store(true, Ordering::Relaxed);
    true
}

#[tauri::command]
pub fn get_trainable_training_status(state: State<'_, TrainableState>) -> bool {
    state.training_active.load(Ordering::SeqCst)
}

pub use dataset_import::import_external_dataset;
pub use dataset_io::{
    batch_update_labelme_class, check_label_exists, export_coco, export_pytorch, export_yolo,
    get_label_file_path, inspect_trainable_directory, load_labelme_json, load_trainable_image,
    load_trainable_image_info, magic_wand_polygon, open_directory, save_labelme_json,
};
pub use model_registry::{delete_trainable_model, inspect_trainable_model, list_trainable_models};
pub use pixel_pipeline::{
    extract_features_from_image, get_feature_count, load_trained_model,
    predict_pixel_segmentation, predict_with_model, save_trained_model, train_segmentation_model,
};
pub use python_env::{
    cancel_python_ml_setup, check_python_ml_env, check_ultralytics_model_cached,
    download_ultralytics_model, setup_python_ml_env,
};
pub use roi_bridge::{trainable_import_from_rois, trainable_send_to_rois};
pub use ssd_pipeline::{predict_ssd, train_ssd_model};
pub use ultralytics_pipeline::{predict_ultralytics_onnx, train_ultralytics_model};
pub use yolox_pipeline::{predict_yolox, train_yolox_model};
