use std::time::Instant;

use image::DynamicImage;
use ort::value::Tensor;

use super::model_manager::LoadedDinoV3Session;
use super::preprocessing::preprocess_image_for_dinov3;
use super::types::{DinoV3FeatureMap, DinoV3PreprocessConfig};

/// Runs DINOv3 ViT-S/16 ONNX inference on `img` and extracts:
/// - CLS embedding (token 0, L2-normalized)
/// - Spatial patch embeddings (tokens `start_index .. start_index + grid_w * grid_h`, skipping CLS + 4 register tokens, each L2-normalized)
pub fn extract_dinov3_features(
    loaded: &mut LoadedDinoV3Session,
    img: &DynamicImage,
    image_hash: &str,
    image_path: &str,
    config: &DinoV3PreprocessConfig,
    max_work_dim: Option<u32>,
) -> Result<DinoV3FeatureMap, String> {
    let start = Instant::now();
    let prep = preprocess_image_for_dinov3(img, config, max_work_dim)?;
    let num_patches = prep.grid_w * prep.grid_h;

    let input_name = loaded
        .session
        .inputs()
        .first()
        .map(|i| i.name().to_string())
        .unwrap_or_else(|| "pixel_values".to_string());

    let input_tensor = Tensor::from_array(prep.tensor)
        .map_err(|e| format!("Failed to create ORT tensor: {}", e))?;

    let outputs = loaded
        .session
        .run(ort::inputs![input_name.as_str() => input_tensor])
        .map_err(|e| format!("DINOv3 ONNX inference failed: {}", e))?;

    let output_val = outputs
        .get("last_hidden_state")
        .unwrap_or(&outputs[0]);

    let (shape, data) = output_val
        .try_extract_tensor::<f32>()
        .map_err(|e| format!("Failed to extract DINOv3 output tensor: {}", e))?;

    if shape.len() != 3 {
        return Err(format!(
            "Expected 3D DINOv3 output tensor [1, tokens, dim], got {:?}",
            shape
        ));
    }

    let total_tokens = shape[1] as usize;
    let feat_dim = shape[2] as usize;

    if total_tokens < config.start_index + num_patches {
        return Err(format!(
            "DINOv3 output tensor has {} tokens, expected at least {} ({} register/CLS + {} patches)",
            total_tokens,
            config.start_index + num_patches,
            config.start_index,
            num_patches
        ));
    }

    let mut cls_embedding = vec![0.0f32; feat_dim];
    if data.len() >= feat_dim {
        l2_normalize_into(&data[0..feat_dim], &mut cls_embedding);
    }

    let mut patch_features = vec![0.0f32; num_patches * feat_dim];
    for i in 0..num_patches {
        let src_start = (i + config.start_index) * feat_dim;
        let dst_start = i * feat_dim;
        l2_normalize_into(
            &data[src_start..src_start + feat_dim],
            &mut patch_features[dst_start..dst_start + feat_dim],
        );
    }

    let inference_time_ms = start.elapsed().as_secs_f64() * 1000.0;

    Ok(DinoV3FeatureMap {
        image_hash: image_hash.to_string(),
        image_path: image_path.to_string(),
        model_id: loaded.model_info.id.clone(),
        model_variant: loaded.model_info.variant,
        orig_width: prep.orig_width,
        orig_height: prep.orig_height,
        processed_width: prep.processed_width,
        processed_height: prep.processed_height,
        patch_size: config.patch_size,
        grid_w: prep.grid_w,
        grid_h: prep.grid_h,
        feature_dim: feat_dim,
        scale_used: prep.scale_used,
        patch_features,
        cls_embedding,
        inference_time_ms,
        execution_provider: loaded.execution_provider.clone(),
        from_cache: false,
    })
}

#[inline]
pub fn l2_normalize_into(src: &[f32], dst: &mut [f32]) {
    let mut sum_sq = 0.0f32;
    for &v in src {
        if v.is_finite() {
            sum_sq += v * v;
        }
    }
    let norm = sum_sq.sqrt();
    if norm > 1e-6 {
        let inv = 1.0 / norm;
        for (d, &s) in dst.iter_mut().zip(src.iter()) {
            *d = if s.is_finite() { s * inv } else { 0.0 };
        }
    } else {
        dst.fill(0.0);
    }
}

#[inline]
pub fn cosine_similarity_normalized(a: &[f32], b: &[f32]) -> f32 {
    let mut dot = 0.0f32;
    for (&x, &y) in a.iter().zip(b.iter()) {
        dot += x * y;
    }
    dot.clamp(-1.0, 1.0)
}
