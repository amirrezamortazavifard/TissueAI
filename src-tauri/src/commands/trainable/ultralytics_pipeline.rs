use std::path::Path;
use std::process::Stdio;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use tauri::{Emitter, State};
use tokio::io::{AsyncBufReadExt, BufReader};

use crate::commands::trainable::model_registry::{
    build_versioned_model_filename, model_file_fingerprint, resolve_trainable_output_dir,
};
use crate::commands::trainable::python_env::{ml_runtime_root, ml_venv_python, ml_weights_dir};
use crate::commands::trainable::yolox_pipeline::{DetectionBoxResult, YoloxAnnotation};
use crate::commands::trainable::{CachedOnnxEntry, TrainableState, TrainingRunGuard};
use crate::tools::detection::yolo_model::YoloModel;
use crate::tools::trainable::trainer;

const EMBEDDED_RUNNER_PY: &str = include_str!("ultralytics_runner.py");

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn default_optimizer() -> String {
    "adamw".to_string()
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
pub struct UltralyticsTrainRequest {
    pub image_paths: Vec<String>,
    pub annotations: Vec<Vec<YoloxAnnotation>>,
    pub classes: Vec<String>,
    pub model_weights: String, // e.g. "yolo26n.pt", "yolo11s.pt", "yolo12n.pt"
    pub epochs: usize,
    pub batch_size: usize,
    pub learning_rate: f64,
    pub output_dir: String,
    #[serde(default)]
    pub run_name: Option<String>,
    #[serde(default = "default_optimizer")]
    pub optimizer: String,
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

#[derive(serde::Serialize)]
pub struct UltralyticsTrainResult {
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

#[tauri::command]
pub async fn train_ultralytics_model(
    app_handle: tauri::AppHandle,
    state: State<'_, TrainableState>,
    request: UltralyticsTrainRequest,
) -> Result<UltralyticsTrainResult, String> {
    if request.classes.is_empty() {
        return Err("At least 1 foreground class is required.".to_string());
    }
    if request.image_paths.is_empty() {
        return Err("At least 1 image is required.".to_string());
    }
    if request.epochs == 0 {
        return Err("Epochs must be at least 1.".to_string());
    }

    let py_exe = ml_venv_python();
    if !py_exe.exists() {
        return Err("Python ML Engine is not installed yet. Click 'Install / Setup AI Engine' first.".to_string());
    }

    let run_guard = TrainingRunGuard::acquire(&state.training_active)?;
    state.cancel_training.store(false, Ordering::Relaxed);
    let cancel = state.cancel_training.clone();
    let onnx_cache = state.onnx_cache.clone();

    let runtime_root = ml_runtime_root();
    std::fs::create_dir_all(&runtime_root).map_err(|e| e.to_string())?;
    let runner_path = runtime_root.join("ultralytics_runner.py");
    std::fs::write(&runner_path, EMBEDDED_RUNNER_PY)
        .map_err(|e| format!("Failed to write runner script: {}", e))?;

    let job_stamp = chrono::Local::now().format("%Y%m%d_%H%M%S_%3f");
    let job_dir = runtime_root.join("jobs").join(format!("job_{}", job_stamp));
    let train_img_dir = job_dir.join("images").join("train");
    let val_img_dir = job_dir.join("images").join("val");
    let train_lbl_dir = job_dir.join("labels").join("train");
    let val_lbl_dir = job_dir.join("labels").join("val");
    for d in [&train_img_dir, &val_img_dir, &train_lbl_dir, &val_lbl_dir] {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }

    // Build filtered image + annotation pairs
    let mut items: Vec<(String, Vec<YoloxAnnotation>)> = Vec::new();
    for (i, img_path) in request.image_paths.iter().enumerate() {
        let anns = if i < request.annotations.len() {
            request.annotations[i]
                .iter()
                .map(|a| YoloxAnnotation {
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
        if request.skip_unannotated && anns.is_empty() {
            continue;
        }
        items.push((img_path.clone(), anns));
    }

    if items.is_empty() {
        return Err("No annotated images available for Ultralytics training.".to_string());
    }

    let seed = request.seed.unwrap_or(42);
    let mut indices: Vec<usize> = (0..items.len()).collect();
    {
        use rand::seq::SliceRandom;
        use rand::SeedableRng;
        let mut rng = rand::rngs::StdRng::seed_from_u64(seed);
        indices.shuffle(&mut rng);
    }

    let val_cnt = if items.len() > 2 && request.val_split > 0.0 {
        ((items.len() as f32 * request.val_split.clamp(0.0, 0.5)).round() as usize)
            .max(1)
            .min(items.len() - 1)
    } else {
        0
    };
    let train_cnt = items.len() - val_cnt;
    let mut val_images = Vec::new();

    for (pos, &idx) in indices.iter().enumerate() {
        let is_val = pos >= train_cnt;
        let (ref src_path, ref anns) = items[idx];
        let src = Path::new(src_path);
        if !src.exists() {
            continue;
        }
        let ext = src.extension().and_then(|e| e.to_str()).unwrap_or("png");
        let stem = format!("sample_{:05}", idx);
        let dest_img = if is_val {
            val_images.push(src_path.clone());
            val_img_dir.join(format!("{}.{}", stem, ext))
        } else {
            train_img_dir.join(format!("{}.{}", stem, ext))
        };
        let dest_lbl = if is_val {
            val_lbl_dir.join(format!("{}.txt", stem))
        } else {
            train_lbl_dir.join(format!("{}.txt", stem))
        };
        std::fs::copy(src, &dest_img).map_err(|e| format!("Copy failed: {}", e))?;
        let mut lbl_lines = String::new();
        for a in anns {
            lbl_lines.push_str(&format!(
                "{} {:.6} {:.6} {:.6} {:.6}\n",
                a.class_id, a.x_center, a.y_center, a.width, a.height
            ));
        }
        std::fs::write(&dest_lbl, lbl_lines).map_err(|e| format!("Label write failed: {}", e))?;
    }

    // Fallback: if val_cnt == 0, point val to train so Ultralytics has a valid yaml
    let val_rel = if val_cnt > 0 { "images/val" } else { "images/train" };
    let mut yaml = format!(
        "path: {}\ntrain: images/train\nval: {}\nnc: {}\nnames:\n",
        job_dir.to_string_lossy().replace('\\', "/"),
        val_rel,
        request.classes.len()
    );
    for (i, name) in request.classes.iter().enumerate() {
        let escaped = name.replace('"', "\\\"");
        yaml.push_str(&format!("  {}: \"{}\"\n", i, escaped));
    }
    let data_yaml = job_dir.join("data.yaml");
    std::fs::write(&data_yaml, yaml).map_err(|e| format!("Failed to write data.yaml: {}", e))?;

    let resolved_out_dir = resolve_trainable_output_dir(Some(&request.output_dir), "ultralytics");
    std::fs::create_dir_all(&resolved_out_dir).map_err(|e| e.to_string())?;
    let base_tag = request
        .model_weights
        .trim_end_matches(".pt")
        .trim_end_matches(".onnx");
    let onnx_fname = build_versioned_model_filename(request.run_name.as_deref(), base_tag, "onnx");
    let onnx_out = resolved_out_dir.join(&onnx_fname);
    let stop_flag = job_dir.join("stop.flag");
    let cfg_path = job_dir.join("runner_config.json");

    let weights_dir = ml_weights_dir();
    let cached_pt = weights_dir.join(&request.model_weights);
    let resolved_weights = if cached_pt.exists() {
        cached_pt.to_string_lossy().to_string()
    } else {
        request.model_weights.clone()
    };

    let cfg_json = serde_json::json!({
        "data_yaml": data_yaml.to_string_lossy(),
        "model_weights": resolved_weights,
        "resume_from": request.resume_from.as_deref().map(|s| {
            let p = Path::new(s);
            let pt = p.with_extension("pt");
            if pt.exists() { pt.to_string_lossy().to_string() } else { s.to_string() }
        }),
        "epochs": request.epochs,
        "imgsz": request.image_size.max(128),
        "batch": request.batch_size.max(1),
        "lr0": request.learning_rate,
        "patience": request.patience,
        "optimizer": request.optimizer,
        "seed": seed,
        "augment": request.augment,
        "project_dir": job_dir.join("runs").to_string_lossy(),
        "run_name": "train",
        "stop_flag": stop_flag.to_string_lossy(),
        "onnx_out": onnx_out.to_string_lossy(),
        "classes": request.classes,
    });
    std::fs::write(&cfg_path, serde_json::to_string_pretty(&cfg_json).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;

    let mut cmd = tokio::process::Command::new(&py_exe);
    cmd.args(["-u", &runner_path.to_string_lossy(), &cfg_path.to_string_lossy()])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to start Ultralytics runner: {}", e))?;

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let app_err = app_handle.clone();
    let err_task = tokio::spawn(async move {
        let mut last_err = String::new();
        if let Some(s) = stderr {
            let mut lines = BufReader::new(s).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                if !line.trim().is_empty() {
                    last_err = line;
                }
            }
        }
        let _ = app_err;
        last_err
    });

    let mut done_payload: Option<serde_json::Value> = None;
    let mut runner_error: Option<String> = None;

    if let Some(out) = stdout {
        let mut lines = BufReader::new(out).lines();
        loop {
            if cancel.load(Ordering::Relaxed) && !stop_flag.exists() {
                let _ = std::fs::write(&stop_flag, "stop");
            }
            tokio::select! {
                line_res = lines.next_line() => {
                    match line_res {
                        Ok(Some(line)) => {
                            let trimmed = line.trim();
                            if trimmed.is_empty() {
                                continue;
                            }
                            if let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed) {
                                let kind = val.get("type").and_then(|v| v.as_str()).unwrap_or("");
                                if kind == "progress" {
                                    let payload = trainer::TrainingProgressPayload {
                                        epoch: val.get("epoch").and_then(|v| v.as_u64()).unwrap_or(0) as usize,
                                        total_epochs: val.get("total_epochs").and_then(|v| v.as_u64()).unwrap_or(request.epochs as u64) as usize,
                                        loss: val.get("loss").and_then(|v| v.as_f64()).unwrap_or(0.0) as f32,
                                        val_loss: val.get("val_loss").and_then(|v| v.as_f64()).map(|x| x as f32),
                                        val_map: val.get("val_map").and_then(|v| v.as_f64()).map(|x| x as f32),
                                        lr: val.get("lr").and_then(|v| v.as_f64()).unwrap_or(request.learning_rate),
                                        elapsed_ms: val.get("elapsed_ms").and_then(|v| v.as_u64()).unwrap_or(0),
                                        eta_ms: val.get("eta_ms").and_then(|v| v.as_u64()).unwrap_or(0),
                                        best_val_loss: val.get("best_val_loss").and_then(|v| v.as_f64()).map(|x| x as f32),
                                        per_class_metrics: Vec::new(),
                                        confusion_matrix: Vec::new(),
                                        message: val.get("message").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                                    };
                                    let _ = app_handle.emit("training-progress", payload);
                                } else if kind == "done" {
                                    done_payload = Some(val);
                                } else if kind == "error" {
                                    runner_error = val.get("message").and_then(|v| v.as_str()).map(|s| s.to_string());
                                }
                            }
                        }
                        Ok(None) => break,
                        Err(e) => {
                            runner_error = Some(format!("Stdout read error: {}", e));
                            break;
                        }
                    }
                }
                _ = tokio::time::sleep(std::time::Duration::from_millis(200)) => {
                    if cancel.load(Ordering::Relaxed) && !stop_flag.exists() {
                        let _ = std::fs::write(&stop_flag, "stop");
                    }
                }
            }
        }
    }

    let status = child.wait().await.map_err(|e| e.to_string())?;
    let last_stderr = err_task.await.unwrap_or_default();
    drop(run_guard);

    if let Some(err) = runner_error {
        return Err(err);
    }
    if !status.success() && done_payload.is_none() {
        return Err(format!("Ultralytics exited with {}: {}", status, last_stderr));
    }

    let done = done_payload.ok_or_else(|| "Ultralytics finished without returning summary payload.".to_string())?;
    let epochs_trained = done.get("epochs_trained").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
    let final_loss = done.get("final_loss").and_then(|v| v.as_f64()).unwrap_or(0.0) as f32;
    let best_val_loss = done.get("best_val_loss").and_then(|v| v.as_f64()).map(|x| x as f32);
    let val_map50 = done.get("val_map50").and_then(|v| v.as_f64()).map(|x| x as f32);
    let cancelled = done.get("cancelled").and_then(|v| v.as_bool()).unwrap_or(false);
    let model_path = done.get("model_path").and_then(|v| v.as_str()).unwrap_or("").to_string();

    let loss_history: Vec<f32> = done
        .get("loss_history")
        .and_then(|v| serde_json::from_value(v.clone()).ok())
        .unwrap_or_default();
    let val_loss_history: Vec<f32> = done
        .get("val_loss_history")
        .and_then(|v| serde_json::from_value(v.clone()).ok())
        .unwrap_or_default();
    let per_class_metrics: Vec<trainer::ClassMetric> = done
        .get("per_class_metrics")
        .and_then(|v| serde_json::from_value(v.clone()).ok())
        .unwrap_or_default();
    let confusion_matrix: Vec<Vec<usize>> = done
        .get("confusion_matrix")
        .and_then(|v| serde_json::from_value(v.clone()).ok())
        .unwrap_or_default();

    if !model_path.is_empty() && Path::new(&model_path).exists() {
        let meta = trainer::TrainableModelMetadata {
            arch: "ultralytics".to_string(),
            model_size: request.model_weights.trim_end_matches(".pt").to_string(),
            input_size: request.image_size,
            classes: request.classes.clone(),
            model_path: model_path.clone(),
            epochs_trained,
            best_loss: best_val_loss.unwrap_or(final_loss),
            val_loss: val_loss_history.last().copied(),
            val_map50,
            created_at: chrono::Utc::now().to_rfc3339(),
            feature_settings: None,
            per_class_metrics: per_class_metrics.clone(),
            confusion_matrix: confusion_matrix.clone(),
            seed: Some(seed),
            val_images,
        };
        trainer::save_model_metadata(Path::new(&model_path), &meta)?;
    }

    if let Ok(mut guard) = onnx_cache.lock() {
        *guard = None;
    }

    Ok(UltralyticsTrainResult {
        message: format!(
            "{} {} complete! Epochs: {}, Final Loss: {:.4}{}",
            if cancelled { "Cancelled" } else { "Finished" },
            request.model_weights.trim_end_matches(".pt").to_uppercase(),
            epochs_trained,
            final_loss,
            val_map50
                .map(|m| format!(", mAP@0.5: {:.1}%", m * 100.0))
                .unwrap_or_default()
        ),
        loss_history,
        val_loss_history,
        final_loss,
        best_val_loss,
        val_map50,
        epochs_trained,
        model_path,
        cancelled,
        per_class_metrics,
        confusion_matrix,
    })
}

#[tauri::command]
pub async fn predict_ultralytics_onnx(
    state: State<'_, TrainableState>,
    model_path: String,
    image_path: String,
    classes: Vec<String>,
    conf_threshold: Option<f32>,
    nms_threshold: Option<f32>,
    tiled: Option<bool>,
) -> Result<Vec<DetectionBoxResult>, String> {
    let conf = conf_threshold.unwrap_or(0.30).clamp(0.01, 0.99);
    let nms_iou = nms_threshold.unwrap_or(0.45).clamp(0.05, 0.95);
    let onnx_cache = state.onnx_cache.clone();

    tokio::task::spawn_blocking(move || {
        let p = Path::new(&model_path);
        if !p.exists() {
            return Err(format!("ONNX model not found: {}", model_path));
        }
        let fp = model_file_fingerprint(p);

        let model_arc: Arc<std::sync::Mutex<YoloModel>> = {
            let cached = onnx_cache
                .lock()
                .ok()
                .and_then(|g| g.clone())
                .filter(|c| c.path == model_path && c.fingerprint == fp);
            if let Some(c) = cached {
                c.model
            } else {
                let loaded = YoloModel::from_file_with_provider(&model_path, "gpu")
                    .or_else(|_| YoloModel::from_file_with_provider(&model_path, "cpu"))
                    .map_err(|e| format!("Failed to load ONNX model: {}", e))?;
                let arc = Arc::new(std::sync::Mutex::new(loaded));
                if let Ok(mut guard) = onnx_cache.lock() {
                    *guard = Some(CachedOnnxEntry {
                        path: model_path.clone(),
                        fingerprint: fp,
                        model: arc.clone(),
                    });
                }
                arc
            }
        };

        let img = image::open(&image_path)
            .map_err(|e| format!("Failed to open image '{}': {}", image_path, e))?;
        let mut guard = model_arc
            .lock()
            .map_err(|_| "ONNX model mutex poisoned".to_string())?;

        // YoloModel::detect_objects_advanced returns (NMS-filtered AdvancedDetectionResult, raw_boxes)
        // where each BoundingBox uses center coordinates (x, y) -> use left(), top(), right(), bottom().
        let (adv_res, _) = guard
            .detect_objects_advanced(&img, &image_path, conf, nms_iou, conf, tiled.unwrap_or(false), 640, 128)
            .map_err(|e| format!("ONNX inference failed: {}", e))?;

        Ok(adv_res
            .detections
            .into_iter()
            .map(|b| {
                let cid = b.class_id.max(0) as usize;
                let cname = classes
                    .get(cid)
                    .cloned()
                    .unwrap_or_else(|| b.class_name.clone());
                DetectionBoxResult {
                    class_id: cid,
                    class_name: cname,
                    confidence: b.confidence,
                    x1: b.left().max(0.0),
                    y1: b.top().max(0.0),
                    x2: b.right(),
                    y2: b.bottom(),
                }
            })
            .collect())
    })
    .await
    .map_err(|e| format!("ONNX prediction task failed: {}", e))?
}
