use image::{imageops::FilterType, DynamicImage, GenericImageView};
use ndarray::Array4;

use super::types::DinoV3PreprocessConfig;

pub struct PreprocessedDinoV3Input {
    pub tensor: Array4<f32>,
    pub orig_width: u32,
    pub orig_height: u32,
    pub processed_width: u32,
    pub processed_height: u32,
    pub grid_w: usize,
    pub grid_h: usize,
    pub scale_used: f32,
}

/// Exact WPF-compatible preprocessing for DINOv3 ViT-S/16:
/// - Scales by `config.scale` (auto-clamped to keep max dim <= 1024 for responsiveness unless tiny)
/// - Crops/rounds down dimensions to multiples of `patch_size` (16)
/// - Resizes/crops using Lanczos3 in RGB order
/// - Normalizes to `[1, 3, H, W]` with ImageNet mean & std
pub fn preprocess_image_for_dinov3(
    img: &DynamicImage,
    config: &DinoV3PreprocessConfig,
    max_work_dim: Option<u32>,
) -> Result<PreprocessedDinoV3Input, String> {
    let (orig_w, orig_h) = img.dimensions();
    if orig_w < config.patch_size as u32 || orig_h < config.patch_size as u32 {
        return Err(format!(
            "Image ({}x{}) is smaller than DINOv3 patch size ({}px)",
            orig_w, orig_h, config.patch_size
        ));
    }

    let mut effective_scale = config.scale.clamp(0.1, 4.0);
    if let Some(cap) = max_work_dim {
        let max_orig = orig_w.max(orig_h) as f32;
        if max_orig * effective_scale > cap as f32 {
            effective_scale = (cap as f32 / max_orig).max(0.05);
        }
    }

    let ps = config.patch_size as u32;
    let final_w = ((orig_w as f32) * effective_scale).floor() as u32;
    let final_h = ((orig_h as f32) * effective_scale).floor() as u32;

    let cropped_w = (final_w / ps) * ps;
    let cropped_h = (final_h / ps) * ps;

    if cropped_w < ps || cropped_h < ps {
        return Err("Scaled image is too small to form a valid 16x16 DINOv3 patch grid".to_string());
    }

    let rgb = if cropped_w == orig_w && cropped_h == orig_h {
        img.to_rgb8()
    } else {
        img.resize_exact(cropped_w, cropped_h, FilterType::Lanczos3)
            .to_rgb8()
    };

    let w = cropped_w as usize;
    let h = cropped_h as usize;
    let plane_len = w * h;
    let mut flat = vec![0.0f32; 3 * plane_len];

    let raw = rgb.as_raw();
    let mean = config.mean;
    let std_dev = config.std;

    let (r_plane, rest) = flat.split_at_mut(plane_len);
    let (g_plane, b_plane) = rest.split_at_mut(plane_len);

    for i in 0..plane_len {
        let s = i * 3;
        r_plane[i] = ((raw[s] as f32 / 255.0) - mean[0]) / std_dev[0];
        g_plane[i] = ((raw[s + 1] as f32 / 255.0) - mean[1]) / std_dev[1];
        b_plane[i] = ((raw[s + 2] as f32 / 255.0) - mean[2]) / std_dev[2];
    }

    let tensor = Array4::from_shape_vec((1, 3, h, w), flat)
        .map_err(|e| format!("Failed to construct DINOv3 input tensor: {}", e))?;

    Ok(PreprocessedDinoV3Input {
        tensor,
        orig_width: orig_w,
        orig_height: orig_h,
        processed_width: cropped_w,
        processed_height: cropped_h,
        grid_w: w / config.patch_size,
        grid_h: h / config.patch_size,
        scale_used: effective_scale,
    })
}
