use std::io::Cursor;

use base64::Engine;
use image::{DynamicImage, ImageFormat, RgbaImage};
use serde::{Deserialize, Serialize};

use crate::registration::{
    auto_align_images, AffineTransform, LandmarkEstimator, LandmarkPair, LandmarkResiduals,
    RegistrationEvaluator, RegistrationMetrics, TransformDecomposition,
};

#[derive(Debug, Serialize, Deserialize)]
pub struct ResampleParams {
    pub src_bytes: Vec<u8>,
    pub src_width: usize,
    pub src_height: usize,
    pub dst_width: usize,
    pub dst_height: usize,
    pub transform: AffineTransform,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct EvaluateParams {
    pub img_a: Vec<u8>,
    pub img_b: Vec<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegistrationFullResponse {
    pub transform: AffineTransform,
    pub decomposition: TransformDecomposition,
    pub metrics: RegistrationMetrics,
    pub residuals: LandmarkResiduals,
    pub fixed_width: u32,
    pub fixed_height: u32,
    pub aligned_base64: String,
    pub difference_base64: String,
    pub checkerboard_base64: String,
    pub anaglyph_base64: String,
}

fn encode_rgba_png_url(raw_rgba: Vec<u8>, w: u32, h: u32) -> Result<String, String> {
    let img = RgbaImage::from_raw(w, h, raw_rgba)
        .ok_or_else(|| format!("Invalid RGBA buffer dimensions ({w}x{h})"))?;
    let mut buf = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut buf), ImageFormat::Png)
        .map_err(|e| format!("PNG encode failed: {e}"))?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&buf);
    Ok(format!("data:image/png;base64,{b64}"))
}

fn rgba_to_luma(rgba: &[u8]) -> Vec<u8> {
    rgba.chunks_exact(4)
        .map(|px| (0.299 * px[0] as f32 + 0.587 * px[1] as f32 + 0.114 * px[2] as f32).round() as u8)
        .collect()
}

#[tauri::command]
pub fn reg_estimate_affine(pairs: Vec<LandmarkPair>) -> Result<AffineTransform, String> {
    LandmarkEstimator::estimate_affine(&pairs)
}

#[tauri::command]
pub fn reg_apply_transform(params: ResampleParams) -> Result<Vec<u8>, String> {
    let resampled = params.transform.resample_bilinear(
        &params.src_bytes,
        params.src_width,
        params.src_height,
        params.dst_width,
        params.dst_height,
    );
    Ok(resampled)
}

#[tauri::command]
pub fn reg_evaluate_metrics(params: EvaluateParams) -> Result<RegistrationMetrics, String> {
    Ok(RegistrationEvaluator::evaluate(&params.img_a, &params.img_b))
}

#[tauri::command]
pub fn reg_compute_difference(params: EvaluateParams) -> Result<Vec<u8>, String> {
    Ok(RegistrationEvaluator::difference_image(&params.img_a, &params.img_b))
}

#[tauri::command]
pub async fn reg_run_alignment_files(
    fixed_path: String,
    moving_path: String,
    pairs: Vec<LandmarkPair>,
    model: String,
    auto_align: bool,
    checker_size: Option<usize>,
) -> Result<RegistrationFullResponse, String> {
    tokio::task::spawn_blocking(move || {
        let fixed_rgba = image::open(&fixed_path)
            .map_err(|e| format!("Failed to open Fixed image '{fixed_path}': {e}"))?
            .to_rgba8();
        let moving_rgba = image::open(&moving_path)
            .map_err(|e| format!("Failed to open Moving image '{moving_path}': {e}"))?
            .to_rgba8();

        let fw = fixed_rgba.width() as usize;
        let fh = fixed_rgba.height() as usize;
        let mw = moving_rgba.width() as usize;
        let mh = moving_rgba.height() as usize;

        let fixed_gray = rgba_to_luma(fixed_rgba.as_raw());
        let moving_gray = rgba_to_luma(moving_rgba.as_raw());

        let transform = if auto_align {
            auto_align_images(&fixed_gray, fw, fh, &moving_gray, mw, mh, &model)?
        } else {
            LandmarkEstimator::estimate_by_model(&pairs, &model)?
        };

        let decomposition = transform.decompose();
        let residuals = LandmarkEstimator::compute_residuals(&pairs, &transform);

        let aligned_rgba = transform.resample_bilinear_rgba(moving_rgba.as_raw(), mw, mh, fw, fh);
        let aligned_gray = rgba_to_luma(&aligned_rgba);

        let metrics = RegistrationEvaluator::evaluate(&fixed_gray, &aligned_gray);
        let diff_rgba = RegistrationEvaluator::difference_heatmap_rgba(&fixed_gray, &aligned_gray, fw, fh);
        let checker_rgba = RegistrationEvaluator::checkerboard_rgba(
            fixed_rgba.as_raw(),
            &aligned_rgba,
            fw,
            fh,
            checker_size.unwrap_or(64),
        );
        let anaglyph_rgba = RegistrationEvaluator::anaglyph_rgba(&fixed_gray, &aligned_gray, fw, fh);

        Ok(RegistrationFullResponse {
            transform,
            decomposition,
            metrics,
            residuals,
            fixed_width: fw as u32,
            fixed_height: fh as u32,
            aligned_base64: encode_rgba_png_url(aligned_rgba, fw as u32, fh as u32)?,
            difference_base64: encode_rgba_png_url(diff_rgba, fw as u32, fh as u32)?,
            checkerboard_base64: encode_rgba_png_url(checker_rgba, fw as u32, fh as u32)?,
            anaglyph_base64: encode_rgba_png_url(anaglyph_rgba, fw as u32, fh as u32)?,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn reg_save_aligned_image(base64_data: String, save_path: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        let b64_part = base64_data
            .split_once(',')
            .map(|(_, b)| b)
            .unwrap_or(&base64_data);
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(b64_part.trim())
            .map_err(|e| format!("Invalid image base64: {e}"))?;
        let dyn_img = image::load_from_memory(&bytes)
            .map_err(|e| format!("Failed to decode aligned image: {e}"))?;
        dyn_img
            .save(&save_path)
            .map_err(|e| format!("Failed to save image to '{save_path}': {e}"))?;
        Ok(())
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}
