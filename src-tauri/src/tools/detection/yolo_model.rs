use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Instant;

use image::{DynamicImage, GenericImageView};
use ndarray::{Array4, ArrayD};
use ort::ep::{self, ExecutionProvider};
use ort::session::builder::GraphOptimizationLevel;
use ort::value::ValueType;

use crate::ai_segmentation::tiled_inference::{TilingConfig, WsiTiledInference};

use super::bounding_box::{AdvancedDetectionResult, BoundingBox, ImageDetectionResult};

/// Letterbox transformation parameters mapping model coordinates back to original image pixels.
#[derive(Debug, Clone, Copy)]
pub struct LetterboxTransform {
    pub scale: f32,
    pub pad_x: f32,
    pub pad_y: f32,
    pub orig_width: f32,
    pub orig_height: f32,
}

impl LetterboxTransform {
    /// Convert a center-format box from letterboxed model space into original image pixel space.
    pub fn to_image_box(&self, box_item: &BoundingBox) -> BoundingBox {
        let model_left = box_item.x - box_item.width / 2.0;
        let model_top = box_item.y - box_item.height / 2.0;

        let orig_left = ((model_left - self.pad_x) / self.scale).clamp(0.0, self.orig_width);
        let orig_top = ((model_top - self.pad_y) / self.scale).clamp(0.0, self.orig_height);
        let orig_right =
            ((model_left + box_item.width - self.pad_x) / self.scale).clamp(0.0, self.orig_width);
        let orig_bottom =
            ((model_top + box_item.height - self.pad_y) / self.scale).clamp(0.0, self.orig_height);

        let w = (orig_right - orig_left).max(0.0);
        let h = (orig_bottom - orig_top).max(0.0);

        BoundingBox {
            x: orig_left + w / 2.0,
            y: orig_top + h / 2.0,
            width: w,
            height: h,
            confidence: box_item.confidence,
            class_id: box_item.class_id,
            class_name: box_item.class_name.clone(),
        }
    }
}

pub struct YoloModel {
    session: ort::session::Session,
    pub class_names: Vec<String>,
    pub input_width: u32,
    pub input_height: u32,
    pub execution_provider: String,
    pub is_initialized: bool,
}

unsafe impl Send for YoloModel {}
unsafe impl Sync for YoloModel {}

impl YoloModel {
    #[allow(dead_code)]
    pub fn new(model_data: &[u8]) -> Result<Self, Box<dyn std::error::Error>> {
        Self::new_with_provider(model_data, "cpu")
    }

    pub fn new_with_provider(
        model_data: &[u8],
        preferred_provider: &str,
    ) -> Result<Self, Box<dyn std::error::Error>> {
        let intra_threads = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(4)
            .clamp(1, 8);

        let mut builder = ort::session::Session::builder()?
            .with_optimization_level(GraphOptimizationLevel::Level3)?
            .with_intra_threads(intra_threads)?;

        let mut active_provider = "CPU".to_string();
        if preferred_provider.eq_ignore_ascii_case("gpu") {
            let mut providers = Vec::new();
            if cfg!(target_os = "windows") && ep::DirectML::default().is_available().unwrap_or(false)
            {
                providers.push(ep::DirectML::default().build());
                active_provider = "DirectML (GPU)".to_string();
            } else if ep::CUDA::default().is_available().unwrap_or(false) {
                providers.push(ep::CUDA::default().build());
                active_provider = "CUDA (GPU)".to_string();
            }
            providers.push(ep::CPU::default().build());
            builder = builder.with_execution_providers(providers)?;
        }

        let session = builder.commit_from_memory(model_data)?;
        let (input_width, input_height) = infer_input_dimensions(&session);

        let mut model = YoloModel {
            session,
            class_names: Vec::new(),
            input_width,
            input_height,
            execution_provider: active_provider,
            is_initialized: false,
        };

        model.load_class_names_from_metadata()?;
        model.is_initialized = true;
        Ok(model)
    }

    pub fn from_file(model_path: &str) -> Result<Self, Box<dyn std::error::Error>> {
        Self::from_file_with_provider(model_path, "cpu")
    }

    pub fn from_file_with_provider(
        model_path: &str,
        preferred_provider: &str,
    ) -> Result<Self, Box<dyn std::error::Error>> {
        let model_data = std::fs::read(model_path)?;
        Self::new_with_provider(&model_data, preferred_provider)
    }

    fn load_class_names_from_metadata(&mut self) -> Result<(), Box<dyn std::error::Error>> {
        let metadata = self.session.metadata()?;
        if let Some(names_str) = metadata.custom("names") {
            self.class_names = parse_class_names(&names_str);
            if !self.class_names.is_empty() {
                return Ok(());
            }
        }

        // Fallback: infer class count from output tensor dimensions if metadata is absent
        if let Some(output) = self.session.outputs().first() {
            if let ValueType::Tensor { shape, .. } = output.dtype() {
                if shape.len() == 3 {
                    let c_dim = shape[1].min(shape[2]);
                    if c_dim > 4 {
                        let count = (c_dim - 4) as usize;
                        self.class_names = (0..count).map(|i| format!("class_{}", i)).collect();
                        return Ok(());
                    }
                }
            }
        }

        Err("No 'names' key in model metadata and unable to infer classes".into())
    }

    /// Standard single-pass detection returning boxes in model letterbox coordinates (legacy compatible).
    pub fn detect_objects(
        &mut self,
        image_path: &str,
        confidence_threshold: f32,
        nms_threshold: f32,
    ) -> Result<ImageDetectionResult, Box<dyn std::error::Error>> {
        let start = Instant::now();
        let img = image::open(image_path)?;
        let (raw_model_boxes, _) = self.infer_raw_on_image(&img, confidence_threshold)?;
        let nms_boxes = Self::apply_nms(raw_model_boxes, nms_threshold);
        let processing_time = start.elapsed().as_secs_f64() * 1000.0;

        Ok(ImageDetectionResult {
            file_path: image_path.to_string(),
            detections: nms_boxes,
            processing_time_ms: processing_time,
        })
    }

    /// Advanced detection returning raw candidates (for live re-filtering) and NMS-filtered boxes
    /// in original image pixel coordinates, supporting both single-pass and tiled sliding-window modes.
    pub fn detect_objects_advanced(
        &mut self,
        img: &DynamicImage,
        image_path: &str,
        confidence_threshold: f32,
        nms_threshold: f32,
        raw_floor: f32,
        tiled: bool,
        tile_size: usize,
        tile_overlap: usize,
    ) -> Result<(AdvancedDetectionResult, Vec<BoundingBox>), Box<dyn std::error::Error>> {
        self.detect_objects_advanced_with_progress(
            img,
            image_path,
            confidence_threshold,
            nms_threshold,
            raw_floor,
            tiled,
            tile_size,
            tile_overlap,
            None,
            |_, _, _| {},
        )
    }

    pub fn detect_objects_advanced_with_progress<F>(
        &mut self,
        img: &DynamicImage,
        image_path: &str,
        confidence_threshold: f32,
        nms_threshold: f32,
        raw_floor: f32,
        tiled: bool,
        tile_size: usize,
        tile_overlap: usize,
        cancel_flag: Option<&AtomicBool>,
        mut on_progress: F,
    ) -> Result<(AdvancedDetectionResult, Vec<BoundingBox>), Box<dyn std::error::Error>>
    where
        F: FnMut(usize, usize, &str),
    {
        let start = Instant::now();
        let (img_w, img_h) = img.dimensions();
        let effective_floor = raw_floor.min(confidence_threshold).clamp(0.01, 0.95);

        let (raw_image_boxes, tiles_processed) = if tiled {
            let safe_tile_w = tile_size.max(128).min(img_w.max(1) as usize);
            let safe_tile_h = tile_size.max(128).min(img_h.max(1) as usize);
            let safe_overlap = tile_overlap.min(safe_tile_w / 2).min(safe_tile_h / 2);

            let config = TilingConfig {
                tile_width: safe_tile_w,
                tile_height: safe_tile_h,
                overlap: safe_overlap,
            };

            let tiles = WsiTiledInference::plan_tiles(img_w as usize, img_h as usize, &config);
            let tile_count = tiles.len().max(1);
            let mut all_raw = Vec::new();
            let intra_tile_nms = nms_threshold.max(0.60);

            for (idx, tile) in tiles.iter().enumerate() {
                if cancel_flag.map_or(false, |c| c.load(Ordering::Relaxed)) {
                    return Err("Detection cancelled by user".into());
                }

                let cropped = img.crop_imm(
                    tile.x as u32,
                    tile.y as u32,
                    tile.width as u32,
                    tile.height as u32,
                );
                let (tile_model_boxes, transform) =
                    self.infer_raw_on_image(&cropped, effective_floor)?;

                let tile_img_boxes: Vec<BoundingBox> = tile_model_boxes
                    .iter()
                    .map(|mb| {
                        let mut img_box = transform.to_image_box(mb);
                        img_box.x += tile.x as f32;
                        img_box.y += tile.y as f32;
                        img_box
                    })
                    .collect();

                // Deduplicate dense per-tile anchor proposals before merging tiles
                all_raw.extend(Self::apply_nms(tile_img_boxes, intra_tile_nms));

                on_progress(
                    idx + 1,
                    tile_count,
                    &format!("Processed tile {}/{}", idx + 1, tile_count),
                );
            }

            // Cap raw pool only at high density while preserving interactive slider headroom
            if all_raw.len() > 25000 {
                all_raw.sort_by(|a, b| {
                    b.confidence
                        .partial_cmp(&a.confidence)
                        .unwrap_or(std::cmp::Ordering::Equal)
                });
                all_raw.truncate(25000);
            }

            (all_raw, tiles.len())
        } else {
            if cancel_flag.map_or(false, |c| c.load(Ordering::Relaxed)) {
                return Err("Detection cancelled by user".into());
            }
            let (model_boxes, transform) = self.infer_raw_on_image(img, effective_floor)?;
            let image_boxes: Vec<BoundingBox> = model_boxes
                .iter()
                .map(|mb| transform.to_image_box(mb))
                .collect();
            on_progress(1, 1, "Inference complete");
            (image_boxes, 1)
        };

        let raw_candidate_count = raw_image_boxes.len();
        let filtered = Self::filter_and_nms(&raw_image_boxes, confidence_threshold, nms_threshold);
        let processing_time_ms = start.elapsed().as_secs_f64() * 1000.0;

        let result = AdvancedDetectionResult {
            file_path: image_path.to_string(),
            detections: filtered,
            raw_candidate_count,
            image_width: img_w,
            image_height: img_h,
            model_input_width: self.input_width,
            model_input_height: self.input_height,
            processing_time_ms,
            execution_provider: self.execution_provider.clone(),
            tiled,
            tiles_processed,
            class_names: self.class_names.clone(),
        };

        Ok((result, raw_image_boxes))
    }

    /// Filter raw candidate boxes by confidence and apply class-aware NMS.
    pub fn filter_and_nms(
        raw_boxes: &[BoundingBox],
        confidence_threshold: f32,
        nms_threshold: f32,
    ) -> Vec<BoundingBox> {
        let confident: Vec<BoundingBox> = raw_boxes
            .iter()
            .filter(|b| b.confidence >= confidence_threshold && b.width > 0.5 && b.height > 0.5)
            .cloned()
            .collect();
        Self::apply_nms(confident, nms_threshold)
    }

    /// Run ONNX forward pass on a `DynamicImage` and return raw (pre-NMS) detections in model space.
    pub fn infer_raw_on_image(
        &mut self,
        img: &DynamicImage,
        confidence_threshold: f32,
    ) -> Result<(Vec<BoundingBox>, LetterboxTransform), Box<dyn std::error::Error>> {
        let (input_array, transform) = self.preprocess_image(img)?;

        let input_name = self.session.inputs()[0].name().to_string();
        let input_value = ort::value::Value::from_array(input_array)?;
        let outputs = self
            .session
            .run(ort::inputs![input_name.as_str() => input_value])?;

        let (shape, data) = outputs[0].try_extract_tensor::<f32>()?;
        let dims: Vec<usize> = shape.iter().map(|&d| d as usize).collect();
        let output_array = ArrayD::from_shape_vec(dims, data.to_vec())?;
        drop(outputs);

        let detected_boxes = self.postprocess_output(&output_array, confidence_threshold);
        Ok((detected_boxes, transform))
    }

    fn preprocess_image(
        &self,
        img: &DynamicImage,
    ) -> Result<(Array4<f32>, LetterboxTransform), Box<dyn std::error::Error>> {
        let target_w = self.input_width.max(32);
        let target_h = self.input_height.max(32);

        let img_width = img.width() as f32;
        let img_height = img.height() as f32;

        let scale = (target_w as f32 / img_width).min(target_h as f32 / img_height);
        let new_w = ((img_width * scale).round() as u32).clamp(1, target_w);
        let new_h = ((img_height * scale).round() as u32).clamp(1, target_h);

        let paste_x = (target_w - new_w) / 2;
        let paste_y = (target_h - new_h) / 2;

        let resized_rgb = if new_w == img.width() && new_h == img.height() {
            img.to_rgb8()
        } else {
            img.resize_exact(new_w, new_h, image::imageops::FilterType::Triangle)
                .to_rgb8()
        };

        let tw = target_w as usize;
        let th = target_h as usize;
        let plane_size = tw * th;
        let pad_val = 114.0_f32 / 255.0_f32;
        let mut flat = vec![pad_val; 3 * plane_size];

        let raw = resized_rgb.as_raw();
        let rw = new_w as usize;
        let rh = new_h as usize;
        let px_off = paste_x as usize;
        let py_off = paste_y as usize;

        let (r_plane, rest) = flat.split_at_mut(plane_size);
        let (g_plane, b_plane) = rest.split_at_mut(plane_size);

        for y in 0..rh {
            let dst_row = (py_off + y) * tw + px_off;
            let src_row = y * rw * 3;
            for x in 0..rw {
                let s = src_row + x * 3;
                let d = dst_row + x;
                r_plane[d] = raw[s] as f32 * (1.0 / 255.0);
                g_plane[d] = raw[s + 1] as f32 * (1.0 / 255.0);
                b_plane[d] = raw[s + 2] as f32 * (1.0 / 255.0);
            }
        }

        let tensor = Array4::from_shape_vec((1, 3, th, tw), flat)?;

        let transform = LetterboxTransform {
            scale,
            pad_x: paste_x as f32,
            pad_y: paste_y as f32,
            orig_width: img_width,
            orig_height: img_height,
        };

        Ok((tensor, transform))
    }

    fn postprocess_output(
        &self,
        output: &ArrayD<f32>,
        confidence_threshold: f32,
    ) -> Vec<BoundingBox> {
        let mut detections = Vec::new();
        let dims = output.shape();

        if dims.len() != 3 {
            return detections;
        }

        // End-to-end YOLO format: [1, N, 6] => [x1, y1, x2, y2, score, class_id]
        if dims[2] == 6 && self.class_names.len() != 2 && self.class_names.len() != 1 {
            for i in 0..dims[1] {
                let score = output[[0, i, 4]];
                if score < confidence_threshold {
                    continue;
                }
                let x1 = output[[0, i, 0]];
                let y1 = output[[0, i, 1]];
                let x2 = output[[0, i, 2]];
                let y2 = output[[0, i, 3]];
                let cid = (output[[0, i, 5]].round() as i32).max(0);
                let cname = self
                    .class_names
                    .get(cid as usize)
                    .cloned()
                    .unwrap_or_else(|| format!("class_{}", cid));
                let w = (x2 - x1).max(0.0);
                let h = (y2 - y1).max(0.0);
                detections.push(BoundingBox {
                    x: x1 + w / 2.0,
                    y: y1 + h / 2.0,
                    width: w,
                    height: h,
                    confidence: score,
                    class_id: cid,
                    class_name: cname,
                });
            }
            return Self::denormalize_if_needed(detections, self.input_width as f32, self.input_height as f32);
        }

        let is_transposed = dims[1] > dims[2];
        let (proposals_dim, features_dim) = if is_transposed {
            (dims[1], dims[2])
        } else {
            (dims[2], dims[1])
        };

        // Detect whether model has objectness column (YOLOv5/YOLOX: 5 + C vs YOLOv8/11: 4 + C)
        let has_objectness = !self.class_names.is_empty()
            && features_dim == 5 + self.class_names.len();
        let score_offset = if has_objectness { 5 } else { 4 };

        let effective_class_count = std::cmp::min(
            features_dim.saturating_sub(score_offset),
            self.class_names.len(),
        );

        if effective_class_count == 0 {
            return detections;
        }

        for i in 0..proposals_dim {
            let obj_conf = if has_objectness {
                if is_transposed {
                    output[[0, i, 4]]
                } else {
                    output[[0, 4, i]]
                }
            } else {
                1.0
            };

            if has_objectness && obj_conf < confidence_threshold {
                continue;
            }

            let mut max_class_id = 0;
            let mut max_score = 0.0f32;

            for c in 0..effective_class_count {
                let raw_cls = if is_transposed {
                    output[[0, i, score_offset + c]]
                } else {
                    output[[0, score_offset + c, i]]
                };
                let score = raw_cls * obj_conf;

                if score > max_score {
                    max_score = score;
                    max_class_id = c;
                }
            }

            if max_score > confidence_threshold {
                let x = if is_transposed {
                    output[[0, i, 0]]
                } else {
                    output[[0, 0, i]]
                };
                let y = if is_transposed {
                    output[[0, i, 1]]
                } else {
                    output[[0, 1, i]]
                };
                let w = if is_transposed {
                    output[[0, i, 2]]
                } else {
                    output[[0, 2, i]]
                };
                let h = if is_transposed {
                    output[[0, i, 3]]
                } else {
                    output[[0, 3, i]]
                };

                detections.push(BoundingBox {
                    x,
                    y,
                    width: w,
                    height: h,
                    confidence: max_score,
                    class_id: max_class_id as i32,
                    class_name: self.class_names[max_class_id].clone(),
                });
            }
        }

        Self::denormalize_if_needed(detections, self.input_width as f32, self.input_height as f32)
    }

    fn denormalize_if_needed(
        mut detections: Vec<BoundingBox>,
        input_w: f32,
        input_h: f32,
    ) -> Vec<BoundingBox> {
        if detections.is_empty() {
            return detections;
        }
        let max_coord = detections
            .iter()
            .fold(0.0_f32, |acc, b| acc.max(b.x).max(b.y).max(b.width).max(b.height));

        if max_coord > 0.0 && max_coord <= 1.5 {
            for b in &mut detections {
                b.x *= input_w;
                b.width *= input_w;
                b.y *= input_h;
                b.height *= input_h;
            }
        }
        detections
    }

    pub fn apply_nms(mut boxes: Vec<BoundingBox>, nms_threshold: f32) -> Vec<BoundingBox> {
        if boxes.is_empty() {
            return boxes;
        }

        boxes.sort_by(|a, b| {
            b.confidence
                .partial_cmp(&a.confidence)
                .unwrap_or(std::cmp::Ordering::Equal)
        });

        let mut keep = Vec::new();
        let mut suppressed = vec![false; boxes.len()];

        for i in 0..boxes.len() {
            if suppressed[i] {
                continue;
            }

            keep.push(boxes[i].clone());

            for j in (i + 1)..boxes.len() {
                if suppressed[j] {
                    continue;
                }

                if boxes[i].class_id == boxes[j].class_id {
                    let iou = Self::calculate_iou(&boxes[i], &boxes[j]);
                    if iou >= nms_threshold {
                        suppressed[j] = true;
                    }
                }
            }
        }

        keep
    }

    pub fn calculate_iou(box1: &BoundingBox, box2: &BoundingBox) -> f32 {
        let inter_left = box1.left().max(box2.left());
        let inter_top = box1.top().max(box2.top());
        let inter_right = box1.right().min(box2.right());
        let inter_bottom = box1.bottom().min(box2.bottom());

        let inter_width = (inter_right - inter_left).max(0.0);
        let inter_height = (inter_bottom - inter_top).max(0.0);
        let inter_area = inter_width * inter_height;

        let union_area = box1.area() + box2.area() - inter_area;

        if union_area > 0.0 {
            inter_area / union_area
        } else {
            0.0
        }
    }
}

fn infer_input_dimensions(session: &ort::session::Session) -> (u32, u32) {
    if let Some(input) = session.inputs().first() {
        if let ValueType::Tensor { shape, .. } = input.dtype() {
            if shape.len() == 4 {
                // Standard NCHW: [N, C, H, W]
                let h = shape[2];
                let w = shape[3];
                if h > 0 && w > 0 {
                    return ((w as u32).clamp(32, 4096), (h as u32).clamp(32, 4096));
                }
            }
        }
    }
    (640, 640)
}

pub fn parse_class_names(names_str: &str) -> Vec<String> {
    let trimmed = names_str.trim();

    // Try JSON array: ["a", "b"]
    if trimmed.starts_with('[') {
        if let Ok(arr) = serde_json::from_str::<Vec<String>>(trimmed) {
            if !arr.is_empty() {
                return arr;
            }
        }
    }

    // Parse dict format: "{0: 'purkinje', 1: 'granule'}" or JSON object
    let mut indexed: Vec<(usize, String)> = Vec::new();
    let cleaned = trimmed
        .replace('{', "")
        .replace('}', "")
        .replace('\'', "")
        .replace('"', "");

    for part in cleaned.split(',') {
        let parts: Vec<&str> = part.split(':').collect();
        if parts.len() >= 2 {
            let idx_str = parts[0].trim();
            let name = parts[1..].join(":").trim().to_string();
            if !name.is_empty() {
                let idx = idx_str.parse::<usize>().unwrap_or(indexed.len());
                indexed.push((idx, name));
            }
        }
    }

    indexed.sort_by_key(|(idx, _)| *idx);
    indexed.into_iter().map(|(_, name)| name).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_class_names_formats() {
        assert_eq!(
            parse_class_names("{0: 'purkinje', 1: 'granule'}"),
            vec!["purkinje".to_string(), "granule".to_string()]
        );
        assert_eq!(
            parse_class_names("{1: 'b', 0: 'a'}"),
            vec!["a".to_string(), "b".to_string()]
        );
        assert_eq!(
            parse_class_names("[\"tumor\", \"stroma\"]"),
            vec!["tumor".to_string(), "stroma".to_string()]
        );
    }

    #[test]
    fn test_letterbox_transform_roundtrip() {
        let transform = LetterboxTransform {
            scale: 0.5,
            pad_x: 0.0,
            pad_y: 80.0,
            orig_width: 1280.0,
            orig_height: 960.0,
        };
        let model_box = BoundingBox {
            x: 320.0,
            y: 320.0,
            width: 100.0,
            height: 60.0,
            confidence: 0.9,
            class_id: 0,
            class_name: "cell".to_string(),
        };
        let orig = transform.to_image_box(&model_box);
        assert!((orig.x - 640.0).abs() < 0.01);
        assert!((orig.y - 480.0).abs() < 0.01);
        assert!((orig.width - 200.0).abs() < 0.01);
        assert!((orig.height - 120.0).abs() < 0.01);
    }

    #[test]
    fn test_filter_and_nms_deduplicates_overlapping() {
        let raw = vec![
            BoundingBox {
                x: 100.0,
                y: 100.0,
                width: 40.0,
                height: 40.0,
                confidence: 0.92,
                class_id: 0,
                class_name: "cell".to_string(),
            },
            BoundingBox {
                x: 104.0,
                y: 102.0,
                width: 40.0,
                height: 40.0,
                confidence: 0.78,
                class_id: 0,
                class_name: "cell".to_string(),
            },
            BoundingBox {
                x: 104.0,
                y: 102.0,
                width: 40.0,
                height: 40.0,
                confidence: 0.65,
                class_id: 1,
                class_name: "vessel".to_string(),
            },
            BoundingBox {
                x: 300.0,
                y: 300.0,
                width: 30.0,
                height: 30.0,
                confidence: 0.30,
                class_id: 0,
                class_name: "cell".to_string(),
            },
        ];

        let filtered = YoloModel::filter_and_nms(&raw, 0.50, 0.45);
        assert_eq!(filtered.len(), 2);
        assert_eq!(filtered[0].class_id, 0);
        assert!((filtered[0].confidence - 0.92).abs() < 1e-5);
        assert_eq!(filtered[1].class_id, 1);
    }

    #[test]
    fn test_load_purkinje_onnx_model_directly() {
        let candidates = vec![
            format!("{}\\AppData\\Roaming\\TissueAI\\models\\detect\\brain_cerebellum_purkinje_v1.onnx", std::env::var("USERPROFILE").unwrap_or_default()),
            "..\\models\\detect\\brain_cerebellum_purkinje_v1.onnx".to_string(),
        ];

        for model_path in candidates {
            if std::path::Path::new(&model_path).exists() {
                let model = YoloModel::from_file(&model_path).expect("Failed to load onnx model directly");
                assert!(model.is_initialized);
                assert_eq!(model.class_names, vec!["purkinje".to_string()]);
                println!("Successfully verified direct onnx load from: {}", model_path);
                return;
            }
        }
        panic!("No onnx model found to verify!");
    }
}
