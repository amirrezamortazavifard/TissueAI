use std::path::Path;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Instant;

use base64::Engine;
use image::{GenericImageView, ImageFormat};
use tauri::{Emitter, State};

use crate::commands::trainable::dataset_io::open_trainable_image;
use crate::commands::trainable::model_registry::{
    build_versioned_model_filename, model_file_fingerprint, resolve_trainable_output_dir,
};
use crate::commands::trainable::{
    CachedMlpEntry, CachedRfEntry, TrainableState, TrainingRunGuard,
};
use crate::tools::trainable::{classifier, feature_extractor, random_forest, trainer};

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
    #[serde(default)]
    pub run_name: Option<String>,
    #[serde(default)]
    pub val_split: Option<f32>,
    #[serde(default)]
    pub arch: Option<String>,
    #[serde(default)]
    pub num_trees: Option<usize>,
    #[serde(default)]
    pub max_depth: Option<usize>,
    #[serde(default)]
    pub seed: Option<u64>,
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
    pub val_loss_history: Vec<f32>,
    pub accuracy: f32,
    pub val_accuracy: Option<f32>,
    pub num_classes: usize,
    pub feature_count: usize,
    pub epochs_trained: usize,
    pub model_path: String,
    pub cancelled: bool,
    pub message: String,
    pub per_class_metrics: Vec<trainer::ClassMetric>,
    pub confusion_matrix: Vec<Vec<usize>>,
}

fn compute_pixel_metrics<F>(
    samples: &[classifier::TrainingSample],
    active_classes: &[classifier::ClassInfo],
    mut predict_fn: F,
) -> (Vec<trainer::ClassMetric>, Vec<Vec<usize>>)
where
    F: FnMut(&[f32]) -> usize,
{
    let nc = active_classes.len().max(1);
    let mut cm = vec![vec![0usize; nc]; nc];
    let mut tp = vec![0usize; nc];
    let mut fp = vec![0usize; nc];
    let mut support = vec![0usize; nc];

    for sample in samples {
        let g = sample.label.min(nc - 1);
        let p = predict_fn(&sample.features).min(nc - 1);
        cm[g][p] += 1;
        support[g] += 1;
        if p == g {
            tp[g] += 1;
        } else {
            fp[p] += 1;
        }
    }

    let per_class = active_classes
        .iter()
        .enumerate()
        .map(|(i, c)| {
            let prec = if tp[i] + fp[i] > 0 {
                tp[i] as f32 / (tp[i] + fp[i]) as f32
            } else {
                0.0
            };
            let rec = if support[i] > 0 {
                tp[i] as f32 / support[i] as f32
            } else {
                0.0
            };
            let f1 = if prec + rec > 0.0 {
                2.0 * prec * rec / (prec + rec)
            } else {
                0.0
            };
            trainer::ClassMetric {
                class_name: c.name.clone(),
                precision: prec,
                recall: rec,
                f1,
                support: support[i],
            }
        })
        .collect();

    (per_class, cm)
}

fn rasterize_annotation_into_mask(ann: &AnnotationData, mask: &mut [i32], w: u32, h: u32) {
    if w == 0 || h == 0 || mask.len() < (w as usize) * (h as usize) {
        return;
    }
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
            let radius = (ann.stroke_width.unwrap_or(10.0) * 0.5).max(1.5);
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
            let radius = 4.0f32;
            let min_x = (px - radius).max(0.0) as u32;
            let max_x = (px + radius).min(w as f32 - 1.0) as u32;
            let min_y = (py - radius).max(0.0) as u32;
            let max_y = (py + radius).min(h as f32 - 1.0) as u32;
            for y in min_y..=max_y {
                for x in min_x..=max_x {
                    if (x as f32 - px).powi(2) + (y as f32 - py).powi(2) <= radius * radius {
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
    if request.classes.len() < 2 {
        return Err("At least 2 classes required for pixel segmentation".to_string());
    }

    let run_guard = TrainingRunGuard::acquire(&state.training_active)?;
    state.cancel_training.store(false, Ordering::Relaxed);
    let cancel = state.cancel_training.clone();
    let mlp_cache = state.mlp_cache.clone();
    let rf_cache = state.rf_cache.clone();
    let target_arch = request.arch.as_deref().unwrap_or("pixel_mlp").to_string();

    tokio::task::spawn_blocking(move || {
        let inner = std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || -> Result<PixelTrainResult, String> {
        use rand::seq::SliceRandom;
        use rand::SeedableRng;
        let _guard = run_guard;
        const PIXEL_TRAIN_MAX_DIM: u32 = 1024;

        let seed = request.seed.unwrap_or(42);
        let num_images = request.image_paths.len().max(1);
        let per_image_cap = (2800usize / num_images).max(320);
        let mut rng = rand::rngs::StdRng::seed_from_u64(seed);
        let mut per_class_raw: Vec<Vec<Vec<f32>>> = vec![Vec::new(); request.classes.len()];

        for (img_idx, img_path) in request.image_paths.iter().enumerate() {
            if cancel.load(Ordering::Relaxed) {
                return Err("Training cancelled by user".to_string());
            }
            if img_idx >= request.annotations.len() || request.annotations[img_idx].is_empty() {
                continue;
            }
            let img = match open_trainable_image(img_path) {
                Ok(i) => i,
                Err(_) => continue,
            };
            let (orig_w, orig_h) = img.dimensions();
            let max_dim = orig_w.max(orig_h);
            let scale = if max_dim > PIXEL_TRAIN_MAX_DIM {
                PIXEL_TRAIN_MAX_DIM as f32 / max_dim as f32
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

            let mut img_class_coords: Vec<Vec<(u32, u32)>> = vec![Vec::new(); request.classes.len()];
            for y in 0..h {
                for x in 0..w {
                    let lbl = mask[(y * w + x) as usize];
                    if lbl >= 0 && (lbl as usize) < request.classes.len() {
                        img_class_coords[lbl as usize].push((x, y));
                    }
                }
            }
            for (c, mut coords) in img_class_coords.into_iter().enumerate() {
                if coords.is_empty() {
                    continue;
                }
                if coords.len() > per_image_cap {
                    coords.shuffle(&mut rng);
                    coords.truncate(per_image_cap);
                }
                for (x, y) in coords {
                    per_class_raw[c].push(feature_extractor::get_feature_vector(&feature_maps, x, y));
                }
            }
        }

        // Compact active classes: filter out unannotated classes so softmax never predicts ghosts!
        let mut active_classes: Vec<classifier::ClassInfo> = Vec::new();
        let mut train_samples: Vec<classifier::TrainingSample> = Vec::new();
        let mut val_samples: Vec<classifier::TrainingSample> = Vec::new();
        let val_ratio = request.val_split.unwrap_or(0.2).clamp(0.0, 0.4);

        for (orig_cid, mut bucket) in per_class_raw.into_iter().enumerate() {
            if bucket.len() < 4 {
                continue;
            }
            let compact_id = active_classes.len();
            active_classes.push(request.classes[orig_cid].clone());

            bucket.shuffle(&mut rng);
            bucket.truncate(1800);

            let val_cnt = if val_ratio > 0.0 && bucket.len() >= 10 {
                ((bucket.len() as f32 * val_ratio).round() as usize)
                    .max(2)
                    .min(bucket.len() / 2)
            } else {
                0
            };

            for (i, feats) in bucket.into_iter().enumerate() {
                let sample = classifier::TrainingSample {
                    features: feats,
                    label: compact_id,
                };
                if i < val_cnt {
                    val_samples.push(sample);
                } else {
                    train_samples.push(sample);
                }
            }
        }

        if active_classes.len() < 2 || train_samples.is_empty() {
            return Err(format!(
                "At least 2 annotated classes with >= 4 pixels each are required (found {} active classes). Label regions/strokes for at least 2 classes first.",
                active_classes.len()
            ));
        }

        let feature_count = request.feature_settings.total_feature_count();
        let out_path = resolve_trainable_output_dir(request.output_dir.as_deref(), "pixel_segmentation");
        std::fs::create_dir_all(&out_path).map_err(|e| e.to_string())?;

        if target_arch == "pixel_rf" {
            let n_trees = request.num_trees.unwrap_or(28).clamp(4, 120);
            let max_depth = request.max_depth.unwrap_or(10).clamp(4, 16);
            let fname = build_versioned_model_filename(request.run_name.as_deref(), "pixel_rf", "rf.json");
            let model_file = out_path.join(&fname);
            let start = Instant::now();

            let mut forest = random_forest::RandomForestModel {
                trees: Vec::with_capacity(n_trees),
                feature_count,
                num_classes: active_classes.len(),
                max_depth,
                feature_settings: Some(request.feature_settings.clone()),
            };

            let step_chunk = (n_trees / 6).max(2);
            let mut loss_history = Vec::new();
            let mut val_loss_history = Vec::new();
            let mut cancelled = false;
            let mut built = 0usize;

            while built < n_trees {
                if cancel.load(Ordering::Relaxed) {
                    cancelled = true;
                    break;
                }
                let batch = step_chunk.min(n_trees - built);
                let sub = random_forest::train_random_forest(
                    &train_samples,
                    feature_count,
                    active_classes.len(),
                    batch,
                    max_depth,
                );
                forest.trees.extend(sub.trees);
                built = forest.trees.len();

                let train_acc = random_forest::evaluate_rf(&forest, &train_samples);
                let val_acc_opt = if !val_samples.is_empty() {
                    Some(random_forest::evaluate_rf(&forest, &val_samples))
                } else {
                    None
                };
                let pseudo_loss = 1.0 - train_acc;
                let pseudo_val = val_acc_opt.map(|va| 1.0 - va);
                loss_history.push(pseudo_loss);
                if let Some(pv) = pseudo_val {
                    val_loss_history.push(pv);
                }

                let elapsed = start.elapsed().as_millis() as u64;
                let eta = (elapsed / built.max(1) as u64) * (n_trees.saturating_sub(built)) as u64;
                let shown_acc = val_acc_opt.unwrap_or(train_acc);
                let _ = app_handle.emit(
                    "training-progress",
                    trainer::TrainingProgressPayload {
                        epoch: built,
                        total_epochs: n_trees,
                        loss: pseudo_loss,
                        val_loss: pseudo_val,
                        val_map: Some(shown_acc),
                        lr: 0.0,
                        elapsed_ms: elapsed,
                        eta_ms: eta,
                        best_val_loss: pseudo_val.or(Some(pseudo_loss)),
                        per_class_metrics: Vec::new(),
                        confusion_matrix: Vec::new(),
                        message: format!(
                            "Pixel Random Forest ({}/{} trees) — {}: {:.1}%",
                            built,
                            n_trees,
                            if val_acc_opt.is_some() { "Val Acc" } else { "Train Acc" },
                            shown_acc * 100.0
                        ),
                    },
                );
            }

            if cancelled && forest.trees.is_empty() {
                return Err("Random Forest training cancelled before building any trees.".to_string());
            }

            random_forest::save_rf_model(&forest, &model_file.to_string_lossy())?;
            if let Ok(mut guard) = rf_cache.lock() {
                *guard = None;
            }

            let train_acc = random_forest::evaluate_rf(&forest, &train_samples);
            let val_acc = if !val_samples.is_empty() {
                Some(random_forest::evaluate_rf(&forest, &val_samples))
            } else {
                None
            };
            let report_acc = val_acc.unwrap_or(train_acc);
            let eval_set = if !val_samples.is_empty() {
                &val_samples
            } else {
                &train_samples
            };
            let (per_class_metrics, confusion_matrix) = compute_pixel_metrics(eval_set, &active_classes, |feat| {
                random_forest::predict_rf(&forest, feat).0
            });

            let meta = trainer::TrainableModelMetadata {
                arch: "pixel_rf".to_string(),
                model_size: format!("RF-{}trees-d{}", forest.trees.len(), max_depth),
                input_size: PIXEL_TRAIN_MAX_DIM as usize,
                classes: active_classes.iter().map(|c| c.name.clone()).collect(),
                model_path: model_file.to_string_lossy().to_string(),
                epochs_trained: forest.trees.len(),
                best_loss: 1.0 - report_acc,
                val_loss: val_acc.map(|va| 1.0 - va),
                val_map50: Some(report_acc),
                created_at: chrono::Utc::now().to_rfc3339(),
                feature_settings: Some(request.feature_settings.clone()),
                per_class_metrics: per_class_metrics.clone(),
                confusion_matrix: confusion_matrix.clone(),
                seed: Some(seed),
                val_images: Vec::new(),
            };
            trainer::save_model_metadata(&model_file, &meta)?;

            return Ok(PixelTrainResult {
                loss_history,
                val_loss_history,
                accuracy: train_acc,
                val_accuracy: val_acc,
                num_classes: active_classes.len(),
                feature_count,
                epochs_trained: forest.trees.len(),
                model_path: model_file.to_string_lossy().to_string(),
                cancelled,
                per_class_metrics,
                confusion_matrix,
                message: format!(
                    "{} Pixel Random Forest ({} trees, {} active classes, {:.1}% {})",
                    if cancelled { "Cancelled" } else { "Finished" },
                    forest.trees.len(),
                    active_classes.len(),
                    report_acc * 100.0,
                    if val_acc.is_some() { "val accuracy" } else { "train accuracy" }
                ),
            });
        }

        let (means, stds) = classifier::fit_feature_stats(&train_samples, feature_count);

        let mut model = classifier::initialize_mlp(
            feature_count,
            active_classes.len(),
            &request.settings.hidden_layers,
        );
        model.feature_settings = Some(request.feature_settings.clone());
        model.feature_means = means;
        model.feature_stds = stds;

        let fname = build_versioned_model_filename(request.run_name.as_deref(), "pixel_mlp", "json");
        let model_file = out_path.join(&fname);

        let start = Instant::now();
        let total_epochs = request.settings.epochs.max(1);
        let mut loss_history = Vec::with_capacity(total_epochs);
        let mut val_loss_history = Vec::with_capacity(total_epochs);
        let mut final_acc = 0.0f32;
        let mut best_val_loss = f32::INFINITY;
        let mut last_val_acc = None;
        let mut saved_best = false;
        let mut cancelled = false;
        let mut optimizer = classifier::AdamOptimizer::new(&model);

        for ep in 0..total_epochs {
            if cancel.load(Ordering::Relaxed) {
                cancelled = true;
                break;
            }
            let (loss, acc) = classifier::train_epoch_with_optimizer(
                &mut model,
                &mut optimizer,
                &train_samples,
                request.settings.batch_size,
                request.settings.learning_rate,
            );
            final_acc = acc;
            loss_history.push(loss);

            let (val_loss_opt, val_acc_opt) = if !val_samples.is_empty() {
                let (vl, va) = classifier::evaluate_samples(&model, &val_samples);
                val_loss_history.push(vl);
                last_val_acc = Some(va);
                (Some(vl), Some(va))
            } else {
                (None, None)
            };

            let tracked = val_loss_opt.unwrap_or(loss);
            let improved = tracked.is_finite() && tracked < best_val_loss;
            if improved {
                best_val_loss = tracked;
                classifier::save_model(&model, &model_file.to_string_lossy())?;
                saved_best = true;
            }

            let elapsed = start.elapsed().as_millis() as u64;
            let done = ep + 1;
            let eta = (elapsed / done as u64) * (total_epochs.saturating_sub(done)) as u64;
            let shown_acc = val_acc_opt.unwrap_or(final_acc);
            let msg = match (val_loss_opt, val_acc_opt) {
                (Some(vl), Some(va)) => format!(
                    "Pixel MLP Epoch {}/{} — Train: {:.4} | Val: {:.4} | Val Acc: {:.1}%{}",
                    done,
                    total_epochs,
                    loss,
                    vl,
                    va * 100.0,
                    if improved { " ★" } else { "" }
                ),
                _ => format!(
                    "Pixel MLP Epoch {}/{} — Loss: {:.4} | Train Acc: {:.1}%{}",
                    done,
                    total_epochs,
                    loss,
                    final_acc * 100.0,
                    if improved { " ★" } else { "" }
                ),
            };
            let _ = app_handle.emit(
                "training-progress",
                trainer::TrainingProgressPayload {
                    epoch: done,
                    total_epochs,
                    loss,
                    val_loss: val_loss_opt,
                    val_map: Some(shown_acc),
                    lr: request.settings.learning_rate as f64,
                    elapsed_ms: elapsed,
                    eta_ms: eta,
                    best_val_loss: if best_val_loss.is_finite() {
                        Some(best_val_loss)
                    } else {
                        None
                    },
                    per_class_metrics: Vec::new(),
                    confusion_matrix: Vec::new(),
                    message: msg,
                },
            );
        }

        if cancelled && loss_history.is_empty() {
            return Err("Pixel MLP training cancelled before completing any epoch.".to_string());
        }

        if !saved_best {
            classifier::save_model(&model, &model_file.to_string_lossy())?;
        }
        if let Ok(mut guard) = mlp_cache.lock() {
            *guard = None;
        }

        let temp_path = std::env::temp_dir().join("tissueai_current_model.json");
        let _ = classifier::save_model(&model, &temp_path.to_string_lossy());

        let eval_set = if !val_samples.is_empty() {
            &val_samples
        } else {
            &train_samples
        };
        let (per_class_metrics, confusion_matrix) = compute_pixel_metrics(eval_set, &active_classes, |feat| {
            classifier::predict(&model, feat).0
        });

        let meta = trainer::TrainableModelMetadata {
            arch: "pixel_mlp".to_string(),
            model_size: format!("MLP-{:?}", request.settings.hidden_layers),
            input_size: PIXEL_TRAIN_MAX_DIM as usize,
            classes: active_classes.iter().map(|c| c.name.clone()).collect(),
            model_path: model_file.to_string_lossy().to_string(),
            epochs_trained: loss_history.len(),
            best_loss: if best_val_loss.is_finite() {
                best_val_loss
            } else {
                loss_history.last().copied().unwrap_or(0.0)
            },
            val_loss: val_loss_history.last().copied(),
            val_map50: last_val_acc.or(Some(final_acc)),
            created_at: chrono::Utc::now().to_rfc3339(),
            feature_settings: Some(request.feature_settings.clone()),
            per_class_metrics: per_class_metrics.clone(),
            confusion_matrix: confusion_matrix.clone(),
            seed: Some(seed),
            val_images: Vec::new(),
        };
        trainer::save_model_metadata(&model_file, &meta)?;

        let report_acc = last_val_acc.unwrap_or(final_acc);
        Ok(PixelTrainResult {
            loss_history: loss_history.clone(),
            val_loss_history,
            accuracy: final_acc,
            val_accuracy: last_val_acc,
            num_classes: model.num_classes,
            feature_count: model.feature_count,
            epochs_trained: loss_history.len(),
            model_path: model_file.to_string_lossy().to_string(),
            cancelled,
            per_class_metrics,
            confusion_matrix,
            message: format!(
                "{} Pixel Segmentation MLP ({} active classes, {} epochs, {:.1}% {})",
                if cancelled { "Cancelled" } else { "Finished" },
                active_classes.len(),
                loss_history.len(),
                report_acc * 100.0,
                if last_val_acc.is_some() {
                    "val accuracy"
                } else {
                    "train accuracy"
                }
            ),
        })
        }));
        match inner {
            Ok(res) => res,
            Err(_) => Err("Pixel training aborted cleanly after an internal error.".to_string()),
        }
    })
    .await
    .map_err(|e| format!("Training task failed: {}", e))?
}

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
pub struct PixelEvalClassRow {
    pub class_name: String,
    pub color: String,
    pub gt_pixels: usize,
    pub pred_pixels: usize,
    pub intersection: usize,
    pub dice: f32,
    pub iou: f32,
}

#[derive(serde::Serialize)]
pub struct PixelEvalSummary {
    pub evaluated_pixels: usize,
    pub pixel_accuracy: f32,
    pub mean_dice: f32,
    pub mean_iou: f32,
    pub per_class: Vec<PixelEvalClassRow>,
}

#[derive(serde::Serialize)]
pub struct PixelOverlayPredictionResult {
    pub width: u32,
    pub height: u32,
    pub overlay_data_url: String,
    pub class_stats: Vec<PixelClassStat>,
    pub processing_time_ms: u64,
    pub pixel_eval: Option<PixelEvalSummary>,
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
    let eff = model.feature_settings.clone().unwrap_or(feature_settings);
    let feature_maps = feature_extractor::extract_feature_maps(&img, &eff);
    let (w, h) = (feature_maps.width, feature_maps.height);
    let mut predictions = vec![0u32; (w * h) as usize];
    let mut confidences = vec![0.0f32; (w * h) as usize];
    for y in 0..h {
        for x in 0..w {
            let fv = feature_extractor::get_feature_vector(&feature_maps, x, y);
            let (class, probs) = classifier::predict(&model, &fv);
            let idx = (y * w + x) as usize;
            predictions[idx] = class as u32;
            confidences[idx] = probs.get(class).copied().unwrap_or(0.0);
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
    state: State<'_, TrainableState>,
    model_path: String,
    image_path: String,
    classes: Vec<classifier::ClassInfo>,
    feature_settings: feature_extractor::FeatureSettings,
    confidence_threshold: f32,
    gt_annotations: Option<Vec<AnnotationData>>,
    gt_classes: Option<Vec<classifier::ClassInfo>>,
) -> Result<PixelOverlayPredictionResult, String> {
    let mlp_cache = state.mlp_cache.clone();
    let rf_cache = state.rf_cache.clone();
    tokio::task::spawn_blocking(move || {
        let start = Instant::now();
        let path_obj = Path::new(&model_path);
        let fp = model_file_fingerprint(path_obj);
        let meta = trainer::load_model_metadata(path_obj);
        let trained_max_dim = meta
            .as_ref()
            .and_then(|m| if m.input_size > 0 { Some(m.input_size as u32) } else { None })
            .unwrap_or(1024);

        let is_rf = meta
            .as_ref()
            .map(|m| m.arch == "pixel_rf")
            .unwrap_or_else(|| model_path.ends_with(".rf.json"));

        enum PixelEngine {
            Mlp(Arc<classifier::MlpModel>),
            Rf(Arc<random_forest::RandomForestModel>),
        }

        let (engine, model_feature_settings, expected_feat_cnt, model_num_classes) = if is_rf {
            let rf: Arc<random_forest::RandomForestModel> = {
                let cached = rf_cache
                    .lock()
                    .ok()
                    .and_then(|g| g.clone())
                    .filter(|c| c.path == model_path && c.fingerprint == fp);
                if let Some(c) = cached {
                    c.model
                } else {
                    let loaded = Arc::new(random_forest::load_rf_model(&model_path)?);
                    if let Ok(mut guard) = rf_cache.lock() {
                        *guard = Some(CachedRfEntry {
                            path: model_path.clone(),
                            fingerprint: fp,
                            model: loaded.clone(),
                        });
                    }
                    loaded
                }
            };
            let fs = rf.feature_settings.clone();
            let fc = rf.feature_count;
            let nc = rf.num_classes;
            (PixelEngine::Rf(rf), fs, fc, nc)
        } else {
            let model: Arc<classifier::MlpModel> = {
                let cached = mlp_cache
                    .lock()
                    .ok()
                    .and_then(|g| g.clone())
                    .filter(|c| c.path == model_path && c.fingerprint == fp);
                if let Some(c) = cached {
                    c.model
                } else {
                    let loaded = Arc::new(classifier::load_model(&model_path)?);
                    if let Ok(mut guard) = mlp_cache.lock() {
                        *guard = Some(CachedMlpEntry {
                            path: model_path.clone(),
                            fingerprint: fp,
                            model: loaded.clone(),
                        });
                    }
                    loaded
                }
            };
            let fs = model.feature_settings.clone();
            let fc = model.feature_count;
            let nc = model.num_classes;
            (PixelEngine::Mlp(model), fs, fc, nc)
        };

        let eff_feature_settings = model_feature_settings
            .or_else(|| meta.as_ref().and_then(|m| m.feature_settings.clone()))
            .unwrap_or(feature_settings);

        let img = open_trainable_image(&image_path)?;
        let (orig_w, orig_h) = img.dimensions();
        let max_dim = orig_w.max(orig_h);
        let scale = if max_dim > trained_max_dim {
            trained_max_dim as f32 / max_dim as f32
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
        let feature_maps = feature_extractor::extract_feature_maps(&proc_img, &eff_feature_settings);
        if feature_maps.feature_count != expected_feat_cnt {
            return Err(format!(
                "Pixel model feature mismatch: model expects {} features, extracted {}. Enable matching filters.",
                expected_feat_cnt, feature_maps.feature_count
            ));
        }
        let (w, h) = (feature_maps.width, feature_maps.height);
        let total = (w * h) as usize;

        let effective_class_info: Vec<(String, String)> = (0..model_num_classes)
            .map(|c| {
                let meta_name = meta.as_ref().and_then(|m| m.classes.get(c)).cloned();
                let ui_match = meta_name
                    .as_ref()
                    .and_then(|mn| classes.iter().find(|ci| ci.name == *mn))
                    .or_else(|| classes.get(c));
                let name = meta_name
                    .or_else(|| ui_match.map(|x| x.name.clone()))
                    .unwrap_or_else(|| format!("Class {}", c));
                let color = ui_match
                    .map(|x| x.color.clone())
                    .unwrap_or_else(|| "#32D5E8".to_string());
                (name, color)
            })
            .collect();

        let mut counts = vec![0usize; model_num_classes];
        let mut pred_grid = vec![-1i32; total];
        let mut rgba = image::RgbaImage::new(w, h);
        let palette: Vec<[u8; 3]> = effective_class_info
            .iter()
            .map(|(_, col)| parse_hex_color(col))
            .collect();

        for y in 0..h {
            for x in 0..w {
                let fv = feature_extractor::get_feature_vector(&feature_maps, x, y);
                let (class, probs) = match &engine {
                    PixelEngine::Mlp(m) => classifier::predict(m, &fv),
                    PixelEngine::Rf(rf) => random_forest::predict_rf(rf, &fv),
                };
                let conf = probs.get(class).copied().unwrap_or(0.0);
                if conf >= confidence_threshold && class < model_num_classes {
                    counts[class] += 1;
                    pred_grid[(y * w + x) as usize] = class as i32;
                    let is_bg = effective_class_info
                        .get(class)
                        .map(|(n, _)| n.eq_ignore_ascii_case("background"))
                        .unwrap_or(false);
                    let alpha = if is_bg { 35u8 } else { 155u8 };
                    let [r, g, b] = palette[class];
                    rgba.put_pixel(x, y, image::Rgba([r, g, b, alpha]));
                } else {
                    rgba.put_pixel(x, y, image::Rgba([0, 0, 0, 0]));
                }
            }
        }

        // Compute Pixel Dice & IoU Evaluation against Tab 1 GT annotations when provided
        let pixel_eval = if let Some(gt_anns) = gt_annotations.filter(|v| !v.is_empty()) {
            let gt_palette = gt_classes.as_ref().unwrap_or(&classes);
            let mut gt_mask = vec![-1i32; total];
            for ann in &gt_anns {
                let gt_name = gt_palette
                    .get(ann.class_id)
                    .map(|c| c.name.as_str())
                    .unwrap_or("");
                let mapped_model_cid = effective_class_info
                    .iter()
                    .position(|(name, _)| name.eq_ignore_ascii_case(gt_name));
                if let Some(mcid) = mapped_model_cid {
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
                        class_id: mcid,
                    };
                    rasterize_annotation_into_mask(&scaled_ann, &mut gt_mask, w, h);
                }
            }

            let mut evaluated_pixels = 0usize;
            let mut correct_pixels = 0usize;
            let mut gt_cnts = vec![0usize; model_num_classes];
            let mut pred_cnts = vec![0usize; model_num_classes];
            let mut inter_cnts = vec![0usize; model_num_classes];

            for i in 0..total {
                let g = gt_mask[i];
                if g < 0 || (g as usize) >= model_num_classes {
                    continue;
                }
                evaluated_pixels += 1;
                let gu = g as usize;
                gt_cnts[gu] += 1;
                let p = pred_grid[i];
                if p >= 0 && (p as usize) < model_num_classes {
                    let pu = p as usize;
                    pred_cnts[pu] += 1;
                    if pu == gu {
                        correct_pixels += 1;
                        inter_cnts[gu] += 1;
                    }
                }
            }

            if evaluated_pixels > 0 {
                let mut rows = Vec::new();
                let mut dice_sum = 0.0f32;
                let mut iou_sum = 0.0f32;
                for c in 0..model_num_classes {
                    if gt_cnts[c] == 0 && inter_cnts[c] == 0 {
                        continue;
                    }
                    let denom_dice = (gt_cnts[c] + pred_cnts[c]) as f32;
                    let denom_iou = (gt_cnts[c] + pred_cnts[c]).saturating_sub(inter_cnts[c]) as f32;
                    let dice = if denom_dice > 0.0 {
                        (2.0 * inter_cnts[c] as f32) / denom_dice
                    } else {
                        0.0
                    };
                    let iou = if denom_iou > 0.0 {
                        inter_cnts[c] as f32 / denom_iou
                    } else {
                        0.0
                    };
                    dice_sum += dice;
                    iou_sum += iou;
                    rows.push(PixelEvalClassRow {
                        class_name: effective_class_info[c].0.clone(),
                        color: effective_class_info[c].1.clone(),
                        gt_pixels: gt_cnts[c],
                        pred_pixels: pred_cnts[c],
                        intersection: inter_cnts[c],
                        dice,
                        iou,
                    });
                }
                let rc = rows.len().max(1) as f32;
                Some(PixelEvalSummary {
                    evaluated_pixels,
                    pixel_accuracy: correct_pixels as f32 / evaluated_pixels as f32,
                    mean_dice: dice_sum / rc,
                    mean_iou: iou_sum / rc,
                    per_class: rows,
                })
            } else {
                None
            }
        } else {
            None
        };

        let mut png_bytes = Vec::new();
        image::DynamicImage::ImageRgba8(rgba)
            .write_to(&mut std::io::Cursor::new(&mut png_bytes), ImageFormat::Png)
            .map_err(|e| format!("Failed to encode overlay PNG: {}", e))?;
        let overlay_data_url = format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(&png_bytes)
        );

        let orig_total = (orig_w as u64).saturating_mul(orig_h as u64).max(1);
        let class_stats = (0..model_num_classes)
            .map(|c| {
                let (name, color) = effective_class_info
                    .get(c)
                    .cloned()
                    .unwrap_or_else(|| (format!("Class {}", c), "#32D5E8".to_string()));
                let scaled_pixels = if total > 0 {
                    ((counts[c] as f64 / total as f64) * orig_total as f64).round() as usize
                } else {
                    0
                };
                PixelClassStat {
                    class_id: c,
                    class_name: name,
                    color,
                    pixel_count: scaled_pixels,
                    percentage: if total > 0 {
                        (counts[c] as f32 / total as f32) * 100.0
                    } else {
                        0.0
                    },
                }
            })
            .collect();

        Ok(PixelOverlayPredictionResult {
            width: orig_w,
            height: orig_h,
            overlay_data_url,
            class_stats,
            processing_time_ms: start.elapsed().as_millis() as u64,
            pixel_eval,
        })
    })
    .await
    .map_err(|e| format!("Pixel inference failed: {}", e))?
}
