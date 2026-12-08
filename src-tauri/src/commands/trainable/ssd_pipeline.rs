use std::path::Path;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Instant;

use burn::backend::{Autodiff, NdArray};
use burn::module::{AutodiffModule, Module};
use burn::optim::decay::WeightDecayConfig;
use burn::optim::{AdamConfig, AdamWConfig, GradientsParams, Optimizer, SgdConfig};
use burn::prelude::Int;
use burn::record::{BinGzFileRecorder, FullPrecisionSettings};
use burn::tensor::Tensor;
use image::GenericImageView;
use tauri::{Emitter, State};

use crate::commands::trainable::dataset_io::open_trainable_image;
use crate::commands::trainable::model_registry::{
    build_versioned_model_filename, model_file_fingerprint, resolve_trainable_output_dir,
};
use crate::commands::trainable::yolox_pipeline::DetectionBoxResult;
use crate::commands::trainable::{
    run_with_large_stack, CachedSsdEntry, TrainableState, TrainingRunGuard,
};
use crate::tools::trainable::ssd::boxes::{
    box_generation, compute_iou_xyxy, generate_all_default_boxes, xyxy_nms,
};
use crate::tools::trainable::ssd::loss::{calculate_loss, SSDLossInput};
use crate::tools::trainable::ssd::model::SSD;
use crate::tools::trainable::trainer;

fn default_optimizer() -> String {
    "adamw".to_string()
}
fn default_weight_decay() -> f64 {
    0.0001
}
fn default_val_split() -> f32 {
    0.2
}
fn default_true() -> bool {
    true
}

#[derive(serde::Deserialize)]
pub struct SsdTrainRequest {
    pub image_paths: Vec<String>,
    pub annotations: Vec<Vec<SsdAnnotation>>,
    pub classes: Vec<String>,
    pub epochs: usize,
    pub batch_size: usize,
    pub learning_rate: f64,
    pub output_dir: String,
    #[serde(default)]
    pub run_name: Option<String>,
    #[serde(default = "default_optimizer")]
    pub optimizer: String,
    #[serde(default = "default_weight_decay")]
    pub weight_decay: f64,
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
    pub val_map50: Option<f32>,
    pub epochs_trained: usize,
    pub model_path: String,
    pub cancelled: bool,
    pub message: String,
    pub per_class_metrics: Vec<trainer::ClassMetric>,
    pub confusion_matrix: Vec<Vec<usize>>,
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
    chw_u8: Vec<u8>,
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

    if request.epochs == 0 {
        return Err("Epochs must be at least 1".to_string());
    }
    if request.batch_size == 0 {
        return Err("Batch size must be at least 1".to_string());
    }
    if !request.learning_rate.is_finite() || request.learning_rate <= 0.0 {
        return Err("Learning rate must be finite and > 0".to_string());
    }
    if !request.val_split.is_finite() || request.val_split < 0.0 || request.val_split >= 0.9 {
        return Err("Validation split must be between 0.0 and 0.9".to_string());
    }

    let run_guard = TrainingRunGuard::acquire(&state.training_active)?;
    state.cancel_training.store(false, Ordering::Relaxed);
    let cancel = state.cancel_training.clone();
    let ssd_cache = state.ssd_cache.clone();

    run_with_large_stack(move || {
        use rand::seq::SliceRandom;
        use rand::SeedableRng;
        let _guard = run_guard;

        let resolved_out_dir = resolve_trainable_output_dir(Some(&request.output_dir), "ssd");
        std::fs::create_dir_all(&resolved_out_dir).map_err(|e| e.to_string())?;
        let fname = build_versioned_model_filename(request.run_name.as_deref(), "ssd300", "bin.gz");
        let model_path = resolved_out_dir.join(&fname);
        let model_stem = trainer::burn_record_stem(&model_path);
        let recorder = BinGzFileRecorder::<FullPrecisionSettings>::default();

        type B = NdArray<f32>;
        type AB = Autodiff<B>;

        let device = Default::default();
        let num_classes = request.classes.len() + 1;
        let seed = request.seed.unwrap_or(42);

        let mut all_samples: Vec<CachedSsdSample> = Vec::new();
        for (idx, path) in request.image_paths.iter().enumerate() {
            let ann_slice = if idx < request.annotations.len() {
                &request.annotations[idx][..]
            } else {
                &[]
            };
            if request.skip_unannotated && ann_slice.is_empty() {
                continue;
            }
            let img = match open_trainable_image(path) {
                Ok(i) => i,
                Err(_) => continue,
            };
            let orig_w = img.width().max(1) as f32;
            let orig_h = img.height().max(1) as f32;

            let resized = img
                .resize_exact(300, 300, image::imageops::FilterType::Triangle)
                .to_rgb8();
            let plane = 300 * 300;
            let mut chw_u8 = vec![0u8; 3 * plane];
            for y in 0..300u32 {
                for x in 0..300u32 {
                    let p = resized.get_pixel(x, y);
                    let pos = (y * 300 + x) as usize;
                    chw_u8[pos] = p[0];
                    chw_u8[plane + pos] = p[1];
                    chw_u8[2 * plane + pos] = p[2];
                }
            }

            let mut gt_boxes = Vec::new();
            let mut labels = Vec::new();
            for ann in ann_slice {
                let x1 = (ann.x1 / orig_w).clamp(0.0, 0.99);
                let y1 = (ann.y1 / orig_h).clamp(0.0, 0.99);
                let x2 = (ann.x2 / orig_w).clamp(x1 + 0.005, 1.0);
                let y2 = (ann.y2 / orig_h).clamp(y1 + 0.005, 1.0);
                gt_boxes.push([x1, y1, x2, y2]);
                labels.push((ann.class_id + 1).min(num_classes - 1) as i32);
            }
            if gt_boxes.is_empty() {
                gt_boxes.push([0.0, 0.0, 0.01, 0.01]);
                labels.push(0);
            }

            all_samples.push(CachedSsdSample {
                chw_u8,
                gt_boxes,
                labels,
            });
        }

        if all_samples.is_empty() {
            return Err("No readable images found for SSD training".to_string());
        }

        let mut split_indices: Vec<usize> = (0..all_samples.len()).collect();
        let mut seed_rng = rand::rngs::StdRng::seed_from_u64(seed);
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
        let val_image_paths: Vec<String> = val_indices
            .iter()
            .filter_map(|&idx| request.image_paths.get(idx).cloned())
            .collect();

        let mut model = SSD::<AB>::new(&device, num_classes);
        if let Some(ref resume_path) = request.resume_from {
            let trimmed = resume_path.trim();
            if !trimmed.is_empty() && Path::new(trimmed).exists() {
                let stem = trainer::burn_record_stem(Path::new(trimmed));
                model = model
                    .load_file(&stem, &recorder, &device)
                    .map_err(|e| format!("Failed to load SSD resume checkpoint '{}': {:?}", trimmed, e))?;
            }
        }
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

        let mut loss_history = Vec::new();
        let mut val_loss_history = Vec::new();
        let mut best_metric = f32::INFINITY;
        let mut saved_best_in_run = false;
        let mut epochs_no_improve = 0usize;
        let mut last_loss = 0.0f32;
        let mut last_val_map = None;
        let mut last_per_class: Vec<trainer::ClassMetric> = Vec::new();
        let mut last_cm: Vec<Vec<usize>> = Vec::new();
        let mut cancelled = false;
        let start = Instant::now();
        let mut rng = rand::rngs::StdRng::seed_from_u64(seed);
        let effective_micro_batch = request.batch_size.clamp(1, 2);

        for epoch in 0..request.epochs {
            if cancel.load(Ordering::Relaxed) {
                cancelled = true;
                break;
            }

            let mut epoch_order = train_indices.to_vec();
            epoch_order.shuffle(&mut rng);

            let mut epoch_loss = 0.0f32;
            let mut step_count = 0usize;

            // Cap Autodiff graph count per step to max 2 samples to prevent VGG16 OOM crashes
            for chunk in epoch_order.chunks(effective_micro_batch) {
                if cancel.load(Ordering::Relaxed) {
                    cancelled = true;
                    break;
                }
                let bs_len = chunk.len().max(1);
                let mut accum_loss: Option<Tensor<AB, 1>> = None;

                for &img_idx in chunk {
                    let sample = &all_samples[img_idx];
                    let plane = 300 * 300;
                    let (chw_data, flip_boxes) =
                        if request.augment && rand::Rng::gen_bool(&mut rng, 0.5) {
                            let mut flipped = vec![0.0f32; 3 * plane];
                            for c in 0..3 {
                                for y in 0..300 {
                                    for x in 0..300 {
                                        flipped[c * plane + y * 300 + x] = sample.chw_u8
                                            [c * plane + y * 300 + (299 - x)]
                                            as f32
                                            / 255.0;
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
                            let norm: Vec<f32> = sample.chw_u8.iter().map(|&v| v as f32 / 255.0).collect();
                            (norm, sample.gt_boxes.clone())
                        };

                    let input_tensor = Tensor::<AB, 1>::from_floats(chw_data.as_slice(), &device)
                        .reshape([1, 3, 300, 300]);

                    let (class_logits, bbox_logits, layer_outputs) = model.forward(input_tensor);

                    let box_cnt = flip_boxes.len();
                    let gt_flat: Vec<f32> = flip_boxes.iter().flat_map(|b| b.iter().copied()).collect();
                    let gt_boxes =
                        Tensor::<AB, 1>::from_floats(gt_flat.as_slice(), &device).reshape([box_cnt, 4]);
                    let labels = Tensor::<AB, 1, Int>::from_data(sample.labels.as_slice(), &device);

                    let sample_loss = calculate_loss(SSDLossInput {
                        class_logits,
                        bbox_logits,
                        layer_outputs,
                        gt_boxes,
                        target_labels: labels,
                    });
                    accum_loss = Some(match accum_loss {
                        Some(acc) => acc + sample_loss,
                        None => sample_loss,
                    });
                }

                if let Some(batch_sum) = accum_loss {
                    let batch_loss = batch_sum / (bs_len as f32);
                    let loss_val: f32 = batch_loss.clone().into_scalar();
                    if loss_val.is_finite() {
                        let grads = batch_loss.backward();
                        let grads = GradientsParams::from_grads(grads, &model);
                        model = optim.step(request.learning_rate, model, grads);
                        epoch_loss += loss_val;
                        last_loss = loss_val;
                        step_count += 1;
                    }
                }
            }

            if cancelled {
                break;
            }

            if step_count == 0 {
                return Err("SSD training diverged: all batch losses were NaN/Inf. Try lowering the learning rate.".to_string());
            }
            let avg_train = epoch_loss / step_count as f32;
            loss_history.push(avg_train);

            let (val_loss, val_map, epoch_per_class, epoch_cm) = if !val_indices.is_empty() {
                let valid_model = model.valid();
                let mut v_sum = 0.0f32;
                let mut tp = 0usize;
                let mut fp = 0usize;
                let mut total_gt = 0usize;
                let fg_nc = request.classes.len().max(1);
                let mut cls_tp = vec![0usize; fg_nc];
                let mut cls_fp = vec![0usize; fg_nc];
                let mut cls_gt = vec![0usize; fg_nc];
                let mut cm = vec![vec![0usize; fg_nc + 1]; fg_nc + 1];

                for &vi in val_indices {
                    let s = &all_samples[vi];
                    let norm: Vec<f32> = s.chw_u8.iter().map(|&v| v as f32 / 255.0).collect();
                    let inp =
                        Tensor::<B, 1>::from_floats(norm.as_slice(), &device).reshape([1, 3, 300, 300]);
                    let (cl, bl, lo) = valid_model.forward(inp);
                    let bc = s.gt_boxes.len();
                    let gf: Vec<f32> = s.gt_boxes.iter().flat_map(|b| b.iter().copied()).collect();
                    let gb = Tensor::<B, 1>::from_floats(gf.as_slice(), &device).reshape([bc, 4]);
                    let lb = Tensor::<B, 1, Int>::from_data(s.labels.as_slice(), &device);
                    let vl = calculate_loss(SSDLossInput {
                        class_logits: cl.clone(),
                        bbox_logits: bl.clone(),
                        layer_outputs: lo.clone(),
                        gt_boxes: gb,
                        target_labels: lb,
                    })
                    .into_scalar();
                    if vl.is_finite() {
                        v_sum += vl;
                    }

                    // Val F1@0.5 evaluation in normalized [0..1] space
                    let class_logits_2d: Tensor<B, 2> = cl.squeeze::<2>();
                    let bbox_logits_2d: Tensor<B, 2> = bl.squeeze::<2>();
                    let dflt = generate_all_default_boxes(&lo);
                    let decoded = box_generation(bbox_logits_2d, dflt, (10.0, 10.0, 5.0, 5.0));
                    let probs = burn::tensor::activation::softmax(class_logits_2d, 1);
                    let num_boxes = probs.dims()[0];
                    let probs_data: Vec<f32> = probs.into_data().to_vec().unwrap_or_default();
                    let boxes_data: Vec<f32> = decoded.into_data().to_vec().unwrap_or_default();

                    let mut raw_preds: Vec<(f32, f32, f32, f32, f32, usize)> = Vec::new();
                    for bi in 0..num_boxes {
                        let base_c = bi * num_classes;
                        if base_c + num_classes > probs_data.len() || bi * 4 + 4 > boxes_data.len() {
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
                        if best_c > 0 && best_p >= 0.25 {
                            let x1 = boxes_data[bi * 4].clamp(0.0, 1.0);
                            let y1 = boxes_data[bi * 4 + 1].clamp(0.0, 1.0);
                            let x2 = boxes_data[bi * 4 + 2].clamp(0.0, 1.0);
                            let y2 = boxes_data[bi * 4 + 3].clamp(0.0, 1.0);
                            if x2 > x1 + 0.005 && y2 > y1 + 0.005 {
                                raw_preds.push((x1, y1, x2, y2, best_p, best_c));
                            }
                        }
                    }
                    let keep = xyxy_nms(&raw_preds, 0.45);
                    let fg_gt: Vec<(usize, [f32; 4])> = s
                        .gt_boxes
                        .iter()
                        .zip(s.labels.iter())
                        .filter(|(_, &lbl)| lbl > 0)
                        .map(|(&b, &lbl)| (lbl as usize, b))
                        .collect();
                    total_gt += fg_gt.len();
                    for &(glbl, _) in &fg_gt {
                        if glbl >= 1 && glbl - 1 < fg_nc {
                            cls_gt[glbl - 1] += 1;
                        }
                    }
                    let mut matched = vec![false; fg_gt.len()];
                    for pid in keep {
                        let p = raw_preds[pid];
                        let pred_fg = p.5.saturating_sub(1);
                        let mut best_iou = 0.0f32;
                        let mut best_gi = None;
                        let mut best_any_iou = 0.0f32;
                        let mut best_any_gi = None;
                        for (gi, (glbl, gb)) in fg_gt.iter().enumerate() {
                            if matched[gi] {
                                continue;
                            }
                            let iou = compute_iou_xyxy((p.0, p.1, p.2, p.3), (gb[0], gb[1], gb[2], gb[3]));
                            if iou > best_any_iou {
                                best_any_iou = iou;
                                best_any_gi = Some(gi);
                            }
                            if *glbl == p.5 && iou > best_iou {
                                best_iou = iou;
                                best_gi = Some(gi);
                            }
                        }
                        if best_iou >= 0.5 {
                            if let Some(gi) = best_gi {
                                matched[gi] = true;
                                tp += 1;
                                if pred_fg < fg_nc {
                                    cls_tp[pred_fg] += 1;
                                    cm[pred_fg][pred_fg] += 1;
                                }
                            }
                        } else {
                            fp += 1;
                            if pred_fg < fg_nc {
                                cls_fp[pred_fg] += 1;
                                if best_any_iou >= 0.5 {
                                    if let Some(gi) = best_any_gi {
                                        let gt_fg = fg_gt[gi].0.saturating_sub(1).min(fg_nc);
                                        cm[gt_fg][pred_fg] += 1;
                                        matched[gi] = true;
                                    } else {
                                        cm[fg_nc][pred_fg] += 1;
                                    }
                                } else {
                                    cm[fg_nc][pred_fg] += 1;
                                }
                            }
                        }
                    }
                    for (gi, &(glbl, _)) in fg_gt.iter().enumerate() {
                        let gt_fg = glbl.saturating_sub(1);
                        if !matched[gi] && gt_fg < fg_nc {
                            cm[gt_fg][fg_nc] += 1;
                        }
                    }
                }

                let avg_v = v_sum / val_indices.len() as f32;
                val_loss_history.push(avg_v);
                let prec = if tp + fp > 0 { tp as f32 / (tp + fp) as f32 } else { 0.0 };
                let rec = if total_gt > 0 { tp as f32 / total_gt as f32 } else { 0.0 };
                let f1 = if prec + rec > 0.0 { 2.0 * prec * rec / (prec + rec) } else { 0.0 };
                let per_cls: Vec<trainer::ClassMetric> = request
                    .classes
                    .iter()
                    .enumerate()
                    .map(|(i, name)| {
                        let c_tp = cls_tp.get(i).copied().unwrap_or(0);
                        let c_fp = cls_fp.get(i).copied().unwrap_or(0);
                        let c_gt = cls_gt.get(i).copied().unwrap_or(0);
                        let p = if c_tp + c_fp > 0 { c_tp as f32 / (c_tp + c_fp) as f32 } else { 0.0 };
                        let r = if c_gt > 0 { c_tp as f32 / c_gt as f32 } else { 0.0 };
                        let cf1 = if p + r > 0.0 { 2.0 * p * r / (p + r) } else { 0.0 };
                        trainer::ClassMetric {
                            class_name: name.clone(),
                            precision: p,
                            recall: r,
                            f1: cf1,
                            support: c_gt,
                        }
                    })
                    .collect();
                (Some(avg_v), Some(f1), per_cls, cm)
            } else {
                (None, None, Vec::new(), Vec::new())
            };

            last_val_map = val_map;
            if !epoch_per_class.is_empty() {
                last_per_class = epoch_per_class;
                last_cm = epoch_cm;
            }
            let tracked = val_loss.unwrap_or(avg_train);
            let improved = tracked.is_finite() && tracked < best_metric;
            if improved {
                best_metric = tracked;
                epochs_no_improve = 0;
                let save_mod = model.clone().no_grad().valid();
                save_mod
                    .save_file(&model_stem, &recorder)
                    .map_err(|e| format!("Failed to save SSD checkpoint: {:?}", e))?;
                saved_best_in_run = true;
            } else {
                epochs_no_improve += 1;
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
                    val_map,
                    lr: request.learning_rate,
                    elapsed_ms,
                    eta_ms,
                    best_val_loss: if best_metric.is_finite() { Some(best_metric) } else { None },
                    per_class_metrics: last_per_class.clone(),
                    confusion_matrix: last_cm.clone(),
                    message: match val_loss {
                        Some(vl) => format!(
                            "SSD Epoch {}/{} — Train: {:.4} | Val: {:.4} | F1@0.5: {:.1}%{}",
                            done,
                            request.epochs,
                            avg_train,
                            vl,
                            val_map.unwrap_or(0.0) * 100.0,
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

            if request.patience > 0 && epochs_no_improve >= request.patience {
                break;
            }
        }

        if !saved_best_in_run {
            if cancelled {
                return Ok(SsdTrainResult {
                    epochs_trained: loss_history.len(),
                    final_loss: loss_history.last().copied().unwrap_or(0.0),
                    best_val_loss: None,
                    val_map50: None,
                    loss_history,
                    val_loss_history,
                    model_path: String::new(),
                    cancelled: true,
                    message: "SSD training cancelled before saving any checkpoint.".to_string(),
                    per_class_metrics: Vec::new(),
                    confusion_matrix: Vec::new(),
                });
            }
            let final_valid = model.no_grad().valid();
            final_valid
                .save_file(&model_stem, &recorder)
                .map_err(|e| format!("Failed to save SSD model: {:?}", e))?;
        }
        if let Ok(mut guard) = ssd_cache.lock() {
            *guard = None;
        }

        let meta = trainer::TrainableModelMetadata {
            arch: "ssd".to_string(),
            model_size: "ssd-vgg16-300".to_string(),
            input_size: 300,
            classes: request.classes.clone(),
            model_path: model_path.to_string_lossy().to_string(),
            epochs_trained: loss_history.len(),
            best_loss: if best_metric.is_finite() { best_metric } else { last_loss },
            val_loss: val_loss_history.last().copied(),
            val_map50: last_val_map,
            created_at: chrono::Utc::now().to_rfc3339(),
            feature_settings: None,
            per_class_metrics: last_per_class.clone(),
            confusion_matrix: last_cm.clone(),
            seed: Some(seed),
            val_images: val_image_paths,
        };
        trainer::save_model_metadata(&model_path, &meta)?;

        Ok(SsdTrainResult {
            epochs_trained: loss_history.len(),
            final_loss: loss_history.last().copied().unwrap_or(last_loss),
            best_val_loss: if best_metric.is_finite() { Some(best_metric) } else { None },
            val_map50: last_val_map,
            loss_history,
            val_loss_history,
            model_path: model_path.to_string_lossy().to_string(),
            cancelled,
            per_class_metrics: last_per_class,
            confusion_matrix: last_cm,
            message: format!(
                "{} SSD complete! Saved {}. Final loss: {:.4}{}",
                if cancelled { "Cancelled" } else { "Finished" },
                fname,
                last_loss,
                last_val_map
                    .map(|m| format!(", Val F1@0.5: {:.1}%", m * 100.0))
                    .unwrap_or_default()
            ),
        })
    })
    .await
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
    state: State<'_, TrainableState>,
    model_path: String,
    image_path: String,
    classes: Vec<String>,
    confidence_threshold: f32,
    nms_threshold: f32,
    tiled: Option<bool>,
) -> Result<Vec<DetectionBoxResult>, String> {
    let ssd_cache = state.ssd_cache.clone();
    tokio::task::spawn_blocking(move || {
        type B = NdArray<f32>;

        let path = Path::new(&model_path);
        if !path.exists() {
            return Err(format!("Trained SSD model file not found: {}", model_path));
        }

        let device = Default::default();
        let fp = model_file_fingerprint(path);
        let (model, eff_classes) = {
            let cached = ssd_cache
                .lock()
                .ok()
                .and_then(|g| g.clone())
                .filter(|c| c.path == model_path && c.fingerprint == fp);
            if let Some(c) = cached {
                (c.model, c.eff_classes)
            } else {
                let meta = trainer::load_model_metadata(path);
                let eff_cls: Vec<String> = meta
                    .as_ref()
                    .filter(|m| !m.classes.is_empty())
                    .map(|m| m.classes.clone())
                    .unwrap_or(classes);
                let num_classes = eff_cls.len() + 1;
                let recorder = BinGzFileRecorder::<FullPrecisionSettings>::default();
                let model_stem = trainer::burn_record_stem(path);
                let loaded = Arc::new(
                    SSD::<B>::new(&device, num_classes)
                        .load_file(&model_stem, &recorder, &device)
                        .map_err(|e| format!("Failed to load SSD weights from '{}': {:?}", model_path, e))?,
                );
                if let Ok(mut guard) = ssd_cache.lock() {
                    *guard = Some(CachedSsdEntry {
                        path: model_path.clone(),
                        fingerprint: fp,
                        model: loaded.clone(),
                        eff_classes: eff_cls.clone(),
                    });
                }
                (loaded, eff_cls)
            }
        };

        let num_classes = eff_classes.len() + 1;
        let img = open_trainable_image(&image_path)?;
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
