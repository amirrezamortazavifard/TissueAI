use burn::backend::{Autodiff, NdArray};
use burn::module::{AutodiffModule, Module};
use burn::nn::loss::BinaryCrossEntropyLossConfig;
use burn::optim::decay::WeightDecayConfig;
use burn::optim::{AdamConfig, AdamWConfig, GradientsParams, Optimizer, SgdConfig};
use burn::record::{BinGzFileRecorder, FullPrecisionSettings};
use burn::tensor::{backend::Backend, Tensor};
use image::{DynamicImage, GenericImageView, RgbImage};
use rand::seq::SliceRandom;
use rand::Rng;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Instant;
use tauri::Emitter;

use super::dataset::{BBoxAnnotation, DetectionDataset, DetectionItem};
use super::yolox::{decode_predictions, nms, BBox, YoloxModel};

type B = NdArray<f32>;
type AB = Autodiff<B>;

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct TrainableModelMetadata {
    pub arch: String, // "yolox" | "ssd" | "pixel_mlp"
    pub model_size: String,
    pub input_size: usize,
    pub classes: Vec<String>,
    pub model_path: String,
    pub epochs_trained: usize,
    pub best_loss: f32,
    pub val_loss: Option<f32>,
    pub val_map50: Option<f32>,
    pub created_at: String,
}

pub fn save_model_metadata(model_path: &Path, meta: &TrainableModelMetadata) -> Result<(), String> {
    let meta_path = model_path.with_extension("meta.json");
    let json = serde_json::to_string_pretty(meta).map_err(|e| e.to_string())?;
    std::fs::write(&meta_path, json).map_err(|e| format!("Failed to write metadata: {}", e))?;
    if let Some(parent) = model_path.parent() {
        let legacy_meta = parent.join("model_meta.json");
        let _ = std::fs::copy(&meta_path, legacy_meta);
    }
    Ok(())
}

pub fn load_model_metadata(model_path: &Path) -> Option<TrainableModelMetadata> {
    let specific = model_path.with_extension("meta.json");
    if specific.exists() {
        if let Ok(s) = std::fs::read_to_string(&specific) {
            if let Ok(m) = serde_json::from_str(&s) {
                return Some(m);
            }
        }
    }
    if let Some(parent) = model_path.parent() {
        let fallback = parent.join("model_meta.json");
        if fallback.exists() {
            if let Ok(s) = std::fs::read_to_string(&fallback) {
                if let Ok(m) = serde_json::from_str(&s) {
                    return Some(m);
                }
            }
        }
    }
    None
}

/// Burn's BinGzFileRecorder automatically appends `.bin.gz` to the given path.
/// Pass a stem without `.bin.gz` so save_file / load_file operate on `<stem>.bin.gz`.
pub fn burn_record_stem(path: &Path) -> String {
    let s = path.to_string_lossy();
    if let Some(stripped) = s.strip_suffix(".bin.gz") {
        stripped.to_string()
    } else if let Some(stripped) = s.strip_suffix(".bin") {
        stripped.to_string()
    } else {
        s.to_string()
    }
}

pub fn yolox_depth_mult(model_size: &str) -> f32 {
    match model_size {
        "yolox-micro" => 0.125,
        "yolox-nano" => 0.33,
        "yolox-tiny" => 0.33,
        "yolox-s" => 0.33,
        "yolox-m" => 0.67,
        "yolox-l" => 1.0,
        "yolox-x" => 1.33,
        _ => 0.33,
    }
}

pub struct TrainConfig {
    pub num_classes: usize,
    pub epochs: usize,
    pub batch_size: usize,
    pub learning_rate: f64,
    pub weight_decay: f64,
    pub optimizer: String,
    pub model_size: String,
    pub input_size: usize,
    pub val_split: f32,
    pub augment: bool,
    pub patience: usize,
}

pub struct TrainResult {
    pub loss_history: Vec<f32>,
    pub val_loss_history: Vec<f32>,
    pub final_loss: f32,
    pub best_val_loss: Option<f32>,
    pub val_map50: Option<f32>,
    pub epochs_trained: usize,
    pub model_path: String,
    pub cancelled: bool,
}

#[derive(Clone, serde::Serialize)]
pub struct TrainingProgressPayload {
    pub epoch: usize,
    pub total_epochs: usize,
    pub loss: f32,
    pub val_loss: Option<f32>,
    pub val_map: Option<f32>,
    pub lr: f64,
    pub elapsed_ms: u64,
    pub eta_ms: u64,
    pub best_val_loss: Option<f32>,
    pub message: String,
}

#[derive(Clone)]
struct CachedYoloxSample {
    chw: Vec<f32>,
    bboxes: Vec<BBoxAnnotation>,
    input_w: usize,
    input_h: usize,
}

/// Letterbox-resize an image into [input_w x input_h] preserving aspect ratio with pad color 114,
/// returning CHW float vector + (scale, pad_x, pad_y).
pub fn letterbox_image(
    img: &DynamicImage,
    target_w: usize,
    target_h: usize,
) -> (Vec<f32>, f32, f32, f32) {
    let (orig_w, orig_h) = img.dimensions();
    let ow = orig_w.max(1) as f32;
    let oh = orig_h.max(1) as f32;
    let scale = (target_w as f32 / ow).min(target_h as f32 / oh);
    let new_w = ((ow * scale).round() as u32).max(1).min(target_w as u32);
    let new_h = ((oh * scale).round() as u32).max(1).min(target_h as u32);
    let pad_x = ((target_w as u32 - new_w) / 2) as f32;
    let pad_y = ((target_h as u32 - new_h) / 2) as f32;

    let resized = img
        .resize_exact(new_w, new_h, image::imageops::FilterType::Triangle)
        .to_rgb8();

    let mut canvas = RgbImage::from_pixel(
        target_w as u32,
        target_h as u32,
        image::Rgb([114, 114, 114]),
    );
    image::imageops::overlay(&mut canvas, &resized, pad_x as i64, pad_y as i64);

    let plane = target_w * target_h;
    let mut chw = vec![0.0f32; 3 * plane];
    for y in 0..target_h {
        for x in 0..target_w {
            let p = canvas.get_pixel(x as u32, y as u32);
            let idx = y * target_w + x;
            chw[idx] = p[0] as f32 / 255.0;
            chw[plane + idx] = p[1] as f32 / 255.0;
            chw[2 * plane + idx] = p[2] as f32 / 255.0;
        }
    }

    (chw, scale, pad_x, pad_y)
}

fn cache_items(items: &[DetectionItem], input_size: usize) -> Vec<CachedYoloxSample> {
    let mut cached = Vec::with_capacity(items.len());
    for item in items {
        let img = match image::open(&item.image_path) {
            Ok(i) => i,
            Err(_) => continue,
        };
        let (orig_w, orig_h) = img.dimensions();
        let (chw, scale, pad_x, pad_y) = letterbox_image(&img, input_size, input_size);

        // Map normalized original coords -> letterboxed normalized coords
        let mapped_bboxes = item
            .bboxes
            .iter()
            .map(|b| {
                let cx_orig = b.x_center * orig_w as f32;
                let cy_orig = b.y_center * orig_h as f32;
                let bw_orig = b.width * orig_w as f32;
                let bh_orig = b.height * orig_h as f32;
                BBoxAnnotation {
                    class_id: b.class_id,
                    x_center: ((cx_orig * scale + pad_x) / input_size as f32).clamp(0.0, 1.0),
                    y_center: ((cy_orig * scale + pad_y) / input_size as f32).clamp(0.0, 1.0),
                    width: ((bw_orig * scale) / input_size as f32).clamp(0.001, 1.0),
                    height: ((bh_orig * scale) / input_size as f32).clamp(0.001, 1.0),
                }
            })
            .collect();

        cached.push(CachedYoloxSample {
            chw,
            bboxes: mapped_bboxes,
            input_w: input_size,
            input_h: input_size,
        });
    }
    cached
}

fn augment_sample<R: Rng>(
    sample: &CachedYoloxSample,
    rng: &mut R,
) -> (Vec<f32>, Vec<BBoxAnnotation>) {
    let w = sample.input_w;
    let h = sample.input_h;
    let plane = w * h;
    let flip_h = rng.gen_bool(0.5);
    let flip_v = rng.gen_bool(0.5);
    let brightness_delta: f32 = rng.gen_range(-0.08..0.08);
    let contrast_scale: f32 = rng.gen_range(0.9..1.1);

    let mut out = vec![0.0f32; 3 * plane];
    for y in 0..h {
        let src_y = if flip_v { h - 1 - y } else { y };
        for x in 0..w {
            let src_x = if flip_h { w - 1 - x } else { x };
            let src_idx = src_y * w + src_x;
            let dst_idx = y * w + x;
            for c in 0..3 {
                let val = sample.chw[c * plane + src_idx];
                let adj = ((val - 0.5) * contrast_scale + 0.5 + brightness_delta).clamp(0.0, 1.0);
                out[c * plane + dst_idx] = adj;
            }
        }
    }

    let boxes = sample
        .bboxes
        .iter()
        .map(|b| BBoxAnnotation {
            class_id: b.class_id,
            x_center: if flip_h { 1.0 - b.x_center } else { b.x_center },
            y_center: if flip_v { 1.0 - b.y_center } else { b.y_center },
            width: b.width,
            height: b.height,
        })
        .collect();

    (out, boxes)
}

fn build_batch_targets(
    batch_boxes: &[Vec<BBoxAnnotation>],
    num_classes: usize,
    input_h: usize,
    input_w: usize,
) -> (Vec<f32>, Vec<f32>, Vec<f32>, Vec<f32>) {
    let bs = batch_boxes.len();
    let n8 = (input_h / 8) * (input_w / 8);
    let n16 = (input_h / 16) * (input_w / 16);
    let n32 = (input_h / 32) * (input_w / 32);
    let num_anchors = n8 + n16 + n32;

    let mut obj_target = vec![0.0f32; bs * num_anchors];
    let mut obj_mask = vec![0.0f32; bs * 4 * num_anchors];
    let mut cls_target = vec![0.0f32; bs * num_classes * num_anchors];
    let mut reg_target = vec![0.0f32; bs * 4 * num_anchors];

    for (b, bboxes) in batch_boxes.iter().enumerate() {
        for bbox in bboxes {
            let cx = bbox.x_center * input_w as f32;
            let cy = bbox.y_center * input_h as f32;
            let bw = bbox.width * input_w as f32;
            let bh = bbox.height * input_h as f32;
            let area = bw * bh;

            let (feat_h, feat_w, stride, offset) = if area < 48.0 * 48.0 {
                (input_h / 8, input_w / 8, 8usize, 0usize)
            } else if area < 128.0 * 128.0 {
                (input_h / 16, input_w / 16, 16usize, n8)
            } else {
                (input_h / 32, input_w / 32, 32usize, n8 + n16)
            };

            let grid_x = ((cx / stride as f32).floor() as usize).min(feat_w.saturating_sub(1));
            let grid_y = ((cy / stride as f32).floor() as usize).min(feat_h.saturating_sub(1));
            let anchor_idx = offset + grid_y * feat_w + grid_x;

            if anchor_idx < num_anchors {
                obj_target[b * num_anchors + anchor_idx] = 1.0;

                let class_id = bbox.class_id.min(num_classes.saturating_sub(1));
                cls_target[b * (num_classes * num_anchors) + class_id * num_anchors + anchor_idx] =
                    1.0;

                let dx = ((cx / stride as f32) - (grid_x as f32)).clamp(0.01, 0.99);
                let dy = ((cy / stride as f32) - (grid_y as f32)).clamp(0.01, 0.99);
                let dw = (bw / stride as f32).max(1e-3).ln();
                let dh = (bh / stride as f32).max(1e-3).ln();

                for k in 0..4 {
                    obj_mask[b * (4 * num_anchors) + k * num_anchors + anchor_idx] = 1.0;
                }
                reg_target[b * (4 * num_anchors) + 0 * num_anchors + anchor_idx] = dx;
                reg_target[b * (4 * num_anchors) + 1 * num_anchors + anchor_idx] = dy;
                reg_target[b * (4 * num_anchors) + 2 * num_anchors + anchor_idx] = dw;
                reg_target[b * (4 * num_anchors) + 3 * num_anchors + anchor_idx] = dh;
            }
        }
    }

    (obj_target, cls_target, reg_target, obj_mask)
}

fn compute_batch_loss<Bk: Backend>(
    obj_pred: Tensor<Bk, 3>,
    cls_pred: Tensor<Bk, 3>,
    reg_pred: Tensor<Bk, 3>,
    obj_target_vec: Vec<f32>,
    cls_target_vec: Vec<f32>,
    reg_target_vec: Vec<f32>,
    obj_mask_vec: Vec<f32>,
    bs: usize,
    num_classes: usize,
    num_anchors: usize,
    device: &Bk::Device,
) -> Tensor<Bk, 1> {
    let bce = BinaryCrossEntropyLossConfig::new()
        .with_logits(true)
        .init::<Bk>(device);

    let obj_target: Tensor<Bk, 3> = Tensor::<Bk, 1>::from_floats(obj_target_vec.as_slice(), device)
        .reshape([bs, 1, num_anchors]);
    let cls_target: Tensor<Bk, 3> = Tensor::<Bk, 1>::from_floats(cls_target_vec.as_slice(), device)
        .reshape([bs, num_classes, num_anchors]);
    let reg_target: Tensor<Bk, 3> = Tensor::<Bk, 1>::from_floats(reg_target_vec.as_slice(), device)
        .reshape([bs, 4, num_anchors]);
    let reg_mask: Tensor<Bk, 3> =
        Tensor::<Bk, 1>::from_floats(obj_mask_vec.as_slice(), device).reshape([bs, 4, num_anchors]);

    let obj_loss = bce.forward(obj_pred, obj_target.int());
    let cls_loss = bce.forward(cls_pred, cls_target.int());

    // Apply sigmoid to dx, dy (first 2 reg channels) to match [0, 1] grid offset targets
    let reg_xy =
        burn::tensor::activation::sigmoid(reg_pred.clone().slice([0..bs, 0..2, 0..num_anchors]));
    let reg_wh = reg_pred.slice([0..bs, 2..4, 0..num_anchors]);
    let reg_decoded = Tensor::cat(vec![reg_xy, reg_wh], 1);

    let diff = (reg_decoded - reg_target) * reg_mask.clone();
    let pos_count = (reg_mask.sum().into_scalar_elem::<f32>()).max(1.0);
    let reg_loss = diff.powf_scalar(2.0).sum() / pos_count;

    obj_loss + cls_loss + reg_loss * 2.0
}

trait ScalarElem {
    fn into_scalar_elem<T: burn::tensor::Element>(self) -> f32;
}
impl<Bk: Backend> ScalarElem for Tensor<Bk, 1> {
    fn into_scalar_elem<T: burn::tensor::Element>(self) -> f32 {
        self.into_data()
            .to_vec::<f32>()
            .ok()
            .and_then(|v| v.into_iter().next())
            .unwrap_or(0.0)
    }
}

enum YoloxOptim<Bk: burn::tensor::backend::AutodiffBackend> {
    Adam(burn::optim::adaptor::OptimizerAdaptor<burn::optim::Adam, YoloxModel<Bk>, Bk>),
    AdamW(burn::optim::adaptor::OptimizerAdaptor<burn::optim::AdamW, YoloxModel<Bk>, Bk>),
    Sgd(
        burn::optim::adaptor::OptimizerAdaptor<
            burn::optim::Sgd<Bk::InnerBackend>,
            YoloxModel<Bk>,
            Bk,
        >,
    ),
}

impl YoloxOptim<AB> {
    fn step(&mut self, lr: f64, model: YoloxModel<AB>, grads: GradientsParams) -> YoloxModel<AB> {
        match self {
            Self::Adam(o) => o.step(lr, model, grads),
            Self::AdamW(o) => o.step(lr, model, grads),
            Self::Sgd(o) => o.step(lr, model, grads),
        }
    }
}

pub fn train_yolox(
    dataset: &DetectionDataset,
    classes: &[(usize, String)],
    config: &TrainConfig,
    output_dir: &str,
    app_handle: Option<&tauri::AppHandle>,
    cancel_flag: Option<&AtomicBool>,
) -> Result<TrainResult, String> {
    if dataset.is_empty() {
        return Err("No training items found".to_string());
    }

    // Clamp input_size to multiple of 32
    let input_size = ((config.input_size.max(128) + 16) / 32) * 32;
    let batch_size = config.batch_size.max(1);
    let device = Default::default();
    let depth_mult = yolox_depth_mult(&config.model_size);

    let (train_ds, val_ds, _) = dataset.split_shuffled(config.val_split, 0.0);
    let train_cached = cache_items(train_ds.items(), input_size);
    let val_cached = cache_items(val_ds.items(), input_size);

    if train_cached.is_empty() {
        return Err("No readable images found in training set".to_string());
    }

    let mut model: YoloxModel<AB> = YoloxModel::new(config.num_classes, depth_mult, &device);
    let mut optim = match config.optimizer.to_lowercase().as_str() {
        "adamw" => {
            let cfg = AdamWConfig::new()
                .with_weight_decay(config.weight_decay as f32)
                .with_beta_1(0.9)
                .with_beta_2(0.999);
            YoloxOptim::AdamW(cfg.init::<AB, YoloxModel<AB>>())
        }
        "sgd" => {
            let cfg = SgdConfig::new()
                .with_weight_decay(Some(WeightDecayConfig::new(config.weight_decay as f32)));
            YoloxOptim::Sgd(cfg.init::<AB, YoloxModel<AB>>())
        }
        _ => {
            let cfg = AdamConfig::new()
                .with_beta_1(0.9)
                .with_beta_2(0.999)
                .with_epsilon(1e-7);
            YoloxOptim::Adam(cfg.init::<AB, YoloxModel<AB>>())
        }
    };

    let num_anchors = (input_size / 8) * (input_size / 8)
        + (input_size / 16) * (input_size / 16)
        + (input_size / 32) * (input_size / 32);

    let out_path = Path::new(output_dir);
    std::fs::create_dir_all(out_path).map_err(|e| e.to_string())?;
    let model_file = out_path.join("yolox_model.bin.gz");
    let model_stem = burn_record_stem(&model_file);
    let recorder = BinGzFileRecorder::<FullPrecisionSettings>::default();

    let mut loss_history = Vec::new();
    let mut val_loss_history = Vec::new();
    let mut best_metric = f32::INFINITY;
    let mut epochs_no_improve = 0usize;
    let mut last_loss = 0.0f32;
    let mut last_val_map = None;
    let mut cancelled = false;
    let mut rng = rand::thread_rng();
    let start_time = Instant::now();

    for epoch in 0..config.epochs {
        if cancel_flag
            .map(|f| f.load(Ordering::Relaxed))
            .unwrap_or(false)
        {
            cancelled = true;
            break;
        }

        let mut indices: Vec<usize> = (0..train_cached.len()).collect();
        indices.shuffle(&mut rng);

        let mut epoch_loss = 0.0f32;
        let mut num_batches = 0usize;

        for chunk in indices.chunks(batch_size) {
            if cancel_flag
                .map(|f| f.load(Ordering::Relaxed))
                .unwrap_or(false)
            {
                cancelled = true;
                break;
            }

            let bs = chunk.len();
            let mut batch_chw = Vec::with_capacity(bs * 3 * input_size * input_size);
            let mut batch_boxes = Vec::with_capacity(bs);

            for &idx in chunk {
                let sample = &train_cached[idx];
                if config.augment {
                    let (aug_chw, aug_boxes) = augment_sample(sample, &mut rng);
                    batch_chw.extend_from_slice(&aug_chw);
                    batch_boxes.push(aug_boxes);
                } else {
                    batch_chw.extend_from_slice(&sample.chw);
                    batch_boxes.push(sample.bboxes.clone());
                }
            }

            let input: Tensor<AB, 4> = Tensor::<AB, 1>::from_floats(batch_chw.as_slice(), &device)
                .reshape([bs as i64, 3, input_size as i64, input_size as i64]);

            let (obj_tgt, cls_tgt, reg_tgt, reg_mask) =
                build_batch_targets(&batch_boxes, config.num_classes, input_size, input_size);

            let (obj_pred, cls_pred, reg_pred) = model.forward(input);
            let loss = compute_batch_loss(
                obj_pred,
                cls_pred,
                reg_pred,
                obj_tgt,
                cls_tgt,
                reg_tgt,
                reg_mask,
                bs,
                config.num_classes,
                num_anchors,
                &device,
            );

            last_loss = loss.clone().into_scalar();
            let grads = loss.backward();
            let grads = GradientsParams::from_grads(grads, &model);
            model = optim.step(config.learning_rate, model, grads);

            epoch_loss += last_loss;
            num_batches += 1;
        }

        if cancelled {
            break;
        }

        let avg_train_loss = if num_batches > 0 {
            epoch_loss / num_batches as f32
        } else {
            0.0
        };
        loss_history.push(avg_train_loss);

        // Validation evaluation on inner valid model
        let (val_loss, val_map) = if !val_cached.is_empty() {
            let valid_model = model.valid();
            let mut v_loss = 0.0f32;
            let mut tp = 0usize;
            let mut fp = 0usize;
            let mut total_gt = 0usize;

            for vs in &val_cached {
                let input = Tensor::<B, 1>::from_floats(vs.chw.as_slice(), &device).reshape([
                    1i64,
                    3,
                    input_size as i64,
                    input_size as i64,
                ]);
                let (obj_tgt, cls_tgt, reg_tgt, reg_mask) = build_batch_targets(
                    &[vs.bboxes.clone()],
                    config.num_classes,
                    input_size,
                    input_size,
                );
                let (obj_pred, cls_pred, reg_pred) = valid_model.forward(input);
                let l = compute_batch_loss(
                    obj_pred.clone(),
                    cls_pred.clone(),
                    reg_pred.clone(),
                    obj_tgt,
                    cls_tgt,
                    reg_tgt,
                    reg_mask,
                    1,
                    config.num_classes,
                    num_anchors,
                    &device,
                );
                v_loss += l.into_scalar();

                // Quick mAP@0.5 proxy on validation image
                let obj_vec: Vec<f32> = obj_pred.into_data().to_vec().unwrap_or_default();
                let cls_vec: Vec<f32> = cls_pred.into_data().to_vec().unwrap_or_default();
                let reg_vec: Vec<f32> = reg_pred.into_data().to_vec().unwrap_or_default();
                let raw_preds = decode_predictions(
                    &obj_vec,
                    &cls_vec,
                    &reg_vec,
                    config.num_classes,
                    num_anchors,
                    input_size,
                    input_size,
                    0.25,
                    &[8, 16, 32],
                );
                let keep = nms(&raw_preds, 0.45);
                let preds: Vec<BBox> = keep.into_iter().map(|i| raw_preds[i].clone()).collect();

                total_gt += vs.bboxes.len();
                let mut matched_gt = vec![false; vs.bboxes.len()];
                for p in &preds {
                    let mut best_iou = 0.0f32;
                    let mut best_gi = None;
                    for (gi, g) in vs.bboxes.iter().enumerate() {
                        if matched_gt[gi] || g.class_id != p.class_id {
                            continue;
                        }
                        let gb = BBox {
                            x1: (g.x_center - g.width / 2.0) * input_size as f32,
                            y1: (g.y_center - g.height / 2.0) * input_size as f32,
                            x2: (g.x_center + g.width / 2.0) * input_size as f32,
                            y2: (g.y_center + g.height / 2.0) * input_size as f32,
                            class_id: g.class_id,
                            confidence: 1.0,
                        };
                        let iou = super::yolox::compute_iou(p, &gb);
                        if iou > best_iou {
                            best_iou = iou;
                            best_gi = Some(gi);
                        }
                    }
                    if best_iou >= 0.5 {
                        if let Some(gi) = best_gi {
                            matched_gt[gi] = true;
                            tp += 1;
                        }
                    } else {
                        fp += 1;
                    }
                }
            }

            let avg_v = v_loss / val_cached.len() as f32;
            val_loss_history.push(avg_v);
            let precision = if tp + fp > 0 {
                tp as f32 / (tp + fp) as f32
            } else {
                0.0
            };
            let recall = if total_gt > 0 {
                tp as f32 / total_gt as f32
            } else {
                0.0
            };
            let f1 = if precision + recall > 0.0 {
                2.0 * precision * recall / (precision + recall)
            } else {
                0.0
            };
            (Some(avg_v), Some(f1))
        } else {
            (None, None)
        };

        last_val_map = val_map;
        let tracked = val_loss.unwrap_or(avg_train_loss);
        let improved = tracked < best_metric;
        if improved {
            best_metric = tracked;
            epochs_no_improve = 0;
            let best_model = model.clone().no_grad().valid();
            best_model
                .save_file(&model_stem, &recorder)
                .map_err(|e| format!("Failed to save YOLOX checkpoint: {:?}", e))?;
        } else {
            epochs_no_improve += 1;
        }

        let elapsed_ms = start_time.elapsed().as_millis() as u64;
        let done = epoch + 1;
        let eta_ms = if done > 0 {
            (elapsed_ms / done as u64) * (config.epochs.saturating_sub(done)) as u64
        } else {
            0
        };

        if let Some(app) = app_handle {
            let msg = match val_loss {
                Some(vl) => format!(
                    "Epoch {}/{} — Train: {:.4} | Val: {:.4} | F1@0.5: {:.1}%{}",
                    done,
                    config.epochs,
                    avg_train_loss,
                    vl,
                    val_map.unwrap_or(0.0) * 100.0,
                    if improved { " ★" } else { "" }
                ),
                None => format!(
                    "Epoch {}/{} — Train Loss: {:.4}{}",
                    done,
                    config.epochs,
                    avg_train_loss,
                    if improved { " ★" } else { "" }
                ),
            };
            let _ = app.emit(
                "training-progress",
                TrainingProgressPayload {
                    epoch: done,
                    total_epochs: config.epochs,
                    loss: avg_train_loss,
                    val_loss,
                    val_map,
                    lr: config.learning_rate,
                    elapsed_ms,
                    eta_ms,
                    best_val_loss: Some(best_metric),
                    message: msg,
                },
            );
        }

        if config.patience > 0 && epochs_no_improve >= config.patience {
            if let Some(app) = app_handle {
                let _ = app.emit(
                    "training-progress",
                    TrainingProgressPayload {
                        epoch: done,
                        total_epochs: config.epochs,
                        loss: avg_train_loss,
                        val_loss,
                        val_map,
                        lr: config.learning_rate,
                        elapsed_ms,
                        eta_ms: 0,
                        best_val_loss: Some(best_metric),
                        message: format!(
                            "Early stopping triggered at epoch {} (no improvement for {} epochs)",
                            done, config.patience
                        ),
                    },
                );
            }
            break;
        }
    }

    // Ensure final model is saved if no epoch improved
    if !model_file.exists() {
        let valid_model = model.no_grad().valid();
        valid_model
            .save_file(&model_stem, &recorder)
            .map_err(|e| format!("Failed to save YOLOX model: {:?}", e))?;
    }

    let class_names: Vec<String> = classes.iter().map(|(_, n)| n.clone()).collect();
    let meta = TrainableModelMetadata {
        arch: "yolox".to_string(),
        model_size: config.model_size.clone(),
        input_size,
        classes: class_names,
        model_path: model_file.to_string_lossy().to_string(),
        epochs_trained: loss_history.len(),
        best_loss: best_metric,
        val_loss: val_loss_history.last().copied(),
        val_map50: last_val_map,
        created_at: chrono::Utc::now().to_rfc3339(),
    };
    save_model_metadata(&model_file, &meta)?;

    Ok(TrainResult {
        epochs_trained: loss_history.len(),
        final_loss: loss_history.last().copied().unwrap_or(last_loss),
        best_val_loss: if best_metric.is_finite() {
            Some(best_metric)
        } else {
            None
        },
        val_map50: last_val_map,
        loss_history,
        val_loss_history,
        model_path: model_file.to_string_lossy().to_string(),
        cancelled,
    })
}

pub fn predict_yolox_image(
    model_path: &str,
    image_path: &str,
    classes: &[String],
    model_size: &str,
    input_size: usize,
    conf_threshold: f32,
    nms_threshold: f32,
    tiled: bool,
) -> Result<Vec<BBox>, String> {
    let device = Default::default();
    let path = Path::new(model_path);
    if !path.exists() {
        return Err(format!("Model file not found: {}", model_path));
    }

    let meta = load_model_metadata(path);
    let eff_classes: Vec<String> = meta
        .as_ref()
        .filter(|m| !m.classes.is_empty())
        .map(|m| m.classes.clone())
        .unwrap_or_else(|| classes.to_vec());
    let eff_size = meta
        .as_ref()
        .map(|m| m.model_size.as_str())
        .unwrap_or(model_size);
    let eff_input = meta
        .as_ref()
        .map(|m| m.input_size)
        .unwrap_or(input_size)
        .max(128);
    let num_classes = eff_classes.len().max(1);

    let recorder = BinGzFileRecorder::<FullPrecisionSettings>::default();
    let stem = burn_record_stem(path);
    let model = YoloxModel::<B>::new(num_classes, yolox_depth_mult(eff_size), &device)
        .load_file(&stem, &recorder, &device)
        .map_err(|e| format!("Failed to load YOLOX model weights: {:?}", e))?;

    let img = image::open(image_path).map_err(|e| format!("Failed to open image: {}", e))?;
    let (orig_w, orig_h) = img.dimensions();

    let num_anchors = (eff_input / 8) * (eff_input / 8)
        + (eff_input / 16) * (eff_input / 16)
        + (eff_input / 32) * (eff_input / 32);

    let mut all_boxes: Vec<BBox> = Vec::new();

    if tiled && (orig_w as usize > eff_input || orig_h as usize > eff_input) {
        let tile = eff_input;
        let overlap = (tile / 6).max(32);
        let step = (tile - overlap).max(64);
        let mut ys = Vec::new();
        let mut y = 0usize;
        while y < orig_h as usize {
            ys.push(y);
            if y + tile >= orig_h as usize {
                break;
            }
            y += step;
        }
        let mut xs = Vec::new();
        let mut x = 0usize;
        while x < orig_w as usize {
            xs.push(x);
            if x + tile >= orig_w as usize {
                break;
            }
            x += step;
        }

        for &ty in &ys {
            for &tx in &xs {
                let cw = (tile as u32).min(orig_w - tx as u32);
                let ch = (tile as u32).min(orig_h - ty as u32);
                let crop = img.crop_imm(tx as u32, ty as u32, cw, ch);
                let (chw, scale, pad_x, pad_y) = letterbox_image(&crop, eff_input, eff_input);

                let input = Tensor::<B, 1>::from_floats(chw.as_slice(), &device).reshape([
                    1i64,
                    3,
                    eff_input as i64,
                    eff_input as i64,
                ]);
                let (obj, cls, reg) = model.forward(input);
                let obj_vec: Vec<f32> = obj.into_data().to_vec().unwrap_or_default();
                let cls_vec: Vec<f32> = cls.into_data().to_vec().unwrap_or_default();
                let reg_vec: Vec<f32> = reg.into_data().to_vec().unwrap_or_default();

                let boxes = decode_predictions(
                    &obj_vec,
                    &cls_vec,
                    &reg_vec,
                    num_classes,
                    num_anchors,
                    eff_input,
                    eff_input,
                    conf_threshold,
                    &[8, 16, 32],
                );
                for mut b in boxes {
                    b.x1 = ((b.x1 - pad_x) / scale + tx as f32).clamp(0.0, orig_w as f32);
                    b.y1 = ((b.y1 - pad_y) / scale + ty as f32).clamp(0.0, orig_h as f32);
                    b.x2 = ((b.x2 - pad_x) / scale + tx as f32).clamp(0.0, orig_w as f32);
                    b.y2 = ((b.y2 - pad_y) / scale + ty as f32).clamp(0.0, orig_h as f32);
                    if b.x2 > b.x1 + 1.0 && b.y2 > b.y1 + 1.0 {
                        all_boxes.push(b);
                    }
                }
            }
        }
    } else {
        let (chw, scale, pad_x, pad_y) = letterbox_image(&img, eff_input, eff_input);
        let input = Tensor::<B, 1>::from_floats(chw.as_slice(), &device).reshape([
            1i64,
            3,
            eff_input as i64,
            eff_input as i64,
        ]);
        let (obj, cls, reg) = model.forward(input);
        let obj_vec: Vec<f32> = obj.into_data().to_vec().unwrap_or_default();
        let cls_vec: Vec<f32> = cls.into_data().to_vec().unwrap_or_default();
        let reg_vec: Vec<f32> = reg.into_data().to_vec().unwrap_or_default();

        let boxes = decode_predictions(
            &obj_vec,
            &cls_vec,
            &reg_vec,
            num_classes,
            num_anchors,
            eff_input,
            eff_input,
            conf_threshold,
            &[8, 16, 32],
        );
        for mut b in boxes {
            b.x1 = ((b.x1 - pad_x) / scale).clamp(0.0, orig_w as f32);
            b.y1 = ((b.y1 - pad_y) / scale).clamp(0.0, orig_h as f32);
            b.x2 = ((b.x2 - pad_x) / scale).clamp(0.0, orig_w as f32);
            b.y2 = ((b.y2 - pad_y) / scale).clamp(0.0, orig_h as f32);
            if b.x2 > b.x1 + 1.0 && b.y2 > b.y1 + 1.0 {
                all_boxes.push(b);
            }
        }
    }

    let keep = nms(&all_boxes, nms_threshold);
    Ok(keep.into_iter().map(|i| all_boxes[i].clone()).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_yolox_train_save_and_predict_roundtrip() {
        let dir = tempfile::tempdir().unwrap();
        let img_path = dir.path().join("sample.png");
        let img = image::RgbImage::from_pixel(96, 80, image::Rgb([180, 120, 160]));
        image::DynamicImage::ImageRgb8(img).save(&img_path).unwrap();

        let mut ds = DetectionDataset::new();
        ds.add_item(DetectionItem {
            image_path: img_path.to_string_lossy().to_string(),
            image_width: 96,
            image_height: 80,
            bboxes: vec![BBoxAnnotation {
                class_id: 0,
                x_center: 0.5,
                y_center: 0.5,
                width: 0.25,
                height: 0.25,
            }],
        });

        let out_dir = dir.path().join("out");
        let cfg = TrainConfig {
            num_classes: 2,
            epochs: 1,
            batch_size: 1,
            learning_rate: 0.001,
            weight_decay: 0.0001,
            optimizer: "adam".to_string(),
            model_size: "yolox-micro".to_string(),
            input_size: 128,
            val_split: 0.0,
            augment: false,
            patience: 0,
        };
        let classes = vec![(0, "Nucleus".to_string()), (1, "Tumor".to_string())];
        let res = train_yolox(&ds, &classes, &cfg, out_dir.to_str().unwrap(), None, None).unwrap();
        assert_eq!(res.epochs_trained, 1);
        assert!(Path::new(&res.model_path).exists());
        let meta = load_model_metadata(Path::new(&res.model_path)).unwrap();
        assert_eq!(meta.arch, "yolox");
        assert_eq!(
            meta.classes,
            vec!["Nucleus".to_string(), "Tumor".to_string()]
        );

        let preds = predict_yolox_image(
            &res.model_path,
            img_path.to_str().unwrap(),
            &["Nucleus".to_string(), "Tumor".to_string()],
            "yolox-micro",
            128,
            0.01,
            0.45,
            false,
        )
        .unwrap();
        for p in preds {
            assert!(p.x1 >= 0.0 && p.x2 <= 96.0);
            assert!(p.y1 >= 0.0 && p.y2 <= 80.0);
        }
    }
}
