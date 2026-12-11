use std::io::Cursor;

use base64::Engine;
use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView, ImageFormat, Rgba, RgbaImage};
use serde::{Deserialize, Serialize};

use crate::spatial_analysis::{
    ColocalizationEngine, ColocalizationResult, DirectionalityEngine, DirectionalityResult,
};

#[derive(Debug, Serialize, Deserialize)]
pub struct ColocParams {
    pub ch1: Vec<u8>,
    pub ch2: Vec<u8>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct DirectionalityParams {
    pub image: Vec<u8>,
    pub width: usize,
    pub height: usize,
    pub num_bins: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpatialImageInfo {
    pub width: u32,
    pub height: u32,
    pub preview_base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ColocFullResponse {
    pub result: ColocalizationResult,
    pub width: u32,
    pub height: u32,
    pub resized_ch2: bool,
    pub pdm_base64: String,
    pub overlay_base64: String,
    pub cytofluorogram: Vec<u32>,
    pub cyto_bins: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DirectionalityFullResponse {
    pub result: DirectionalityResult,
    pub width: u32,
    pub height: u32,
    pub overlay_base64: String,
}

fn encode_rgba_png_data_url(img: &RgbaImage) -> Result<String, String> {
    let mut buf = Vec::new();
    DynamicImage::ImageRgba8(img.clone())
        .write_to(&mut Cursor::new(&mut buf), ImageFormat::Png)
        .map_err(|e| format!("PNG encode failed: {e}"))?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&buf);
    Ok(format!("data:image/png;base64,{b64}"))
}

fn extract_channel(img: &RgbaImage, channel: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity((img.width() * img.height()) as usize);
    for p in img.pixels() {
        let [r, g, b, _] = p.0;
        let val = match channel.to_lowercase().as_str() {
            "r" | "red" => r,
            "g" | "green" => g,
            "b" | "blue" => b,
            _ => (0.299 * r as f32 + 0.587 * g as f32 + 0.114 * b as f32).round() as u8,
        };
        out.push(val);
    }
    out
}

#[tauri::command]
pub fn spatial_colocalization_analyze(params: ColocParams) -> Result<ColocalizationResult, String> {
    Ok(ColocalizationEngine::analyze(&params.ch1, &params.ch2))
}

#[tauri::command]
pub fn spatial_colocalization_pdm(params: ColocParams) -> Result<Vec<f32>, String> {
    Ok(ColocalizationEngine::compute_pdm_map(&params.ch1, &params.ch2))
}

#[tauri::command]
pub fn spatial_directionality_analyze(
    params: DirectionalityParams,
) -> Result<DirectionalityResult, String> {
    DirectionalityEngine::analyze(&params.image, params.width, params.height, params.num_bins)
}

#[tauri::command]
pub async fn spatial_load_image_preview(
    path: String,
    max_dim: Option<u32>,
) -> Result<SpatialImageInfo, String> {
    tokio::task::spawn_blocking(move || {
        let dyn_img = image::open(&path).map_err(|e| format!("Failed to open image '{path}': {e}"))?;
        let (orig_w, orig_h) = dyn_img.dimensions();
        let preview_img = if let Some(limit) = max_dim {
            if orig_w > limit || orig_h > limit {
                dyn_img.resize(limit, limit, FilterType::Triangle).to_rgba8()
            } else {
                dyn_img.to_rgba8()
            }
        } else {
            dyn_img.to_rgba8()
        };
        let preview_base64 = encode_rgba_png_data_url(&preview_img)?;
        Ok(SpatialImageInfo {
            width: orig_w,
            height: orig_h,
            preview_base64,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn spatial_coloc_analyze_files(
    ch1_path: Option<String>,
    ch2_path: Option<String>,
    single_path: Option<String>,
    ch1_channel: String,
    ch2_channel: String,
    manual_t1: Option<u8>,
    manual_t2: Option<u8>,
) -> Result<ColocFullResponse, String> {
    tokio::task::spawn_blocking(move || {
        let (img1, img2, resized_ch2) = if let Some(sp) = single_path {
            let dyn_img = image::open(&sp).map_err(|e| format!("Failed to open '{sp}': {e}"))?;
            let rgba = dyn_img.to_rgba8();
            (rgba.clone(), rgba, false)
        } else {
            let p1 = ch1_path.ok_or("Missing Channel 1 file path")?;
            let p2 = ch2_path.ok_or("Missing Channel 2 file path")?;
            let d1 = image::open(&p1).map_err(|e| format!("Failed to open '{p1}': {e}"))?.to_rgba8();
            let d2_raw = image::open(&p2).map_err(|e| format!("Failed to open '{p2}': {e}"))?.to_rgba8();
            let needs_resize = d1.width() != d2_raw.width() || d1.height() != d2_raw.height();
            let d2 = if needs_resize {
                image::imageops::resize(&d2_raw, d1.width(), d1.height(), FilterType::Triangle)
            } else {
                d2_raw
            };
            (d1, d2, needs_resize)
        };

        let w = img1.width();
        let h = img1.height();
        let ch1 = extract_channel(&img1, &ch1_channel);
        let ch2 = extract_channel(&img2, &ch2_channel);

        let result = ColocalizationEngine::analyze_with_thresholds(&ch1, &ch2, manual_t1, manual_t2);
        let pdm = ColocalizationEngine::compute_pdm_map(&ch1, &ch2);
        let cyto_bins = 64usize;
        let cytofluorogram = ColocalizationEngine::compute_cytofluorogram(&ch1, &ch2, cyto_bins);

        // Normalize PDM heatmap cleanly using true width x height (no square crop distortion!)
        let max_abs_pdm = pdm
            .iter()
            .fold(1.0f32, |acc, &v| acc.max(v.abs()));
        let mut pdm_img = RgbaImage::new(w, h);
        let mut overlay_img = RgbaImage::new(w, h);

        for y in 0..h {
            for x in 0..w {
                let idx = (y * w + x) as usize;
                let v = pdm[idx];
                let norm = (v.abs() / max_abs_pdm).sqrt().clamp(0.0, 1.0);
                let px_pdm = if v >= 0.0 {
                    // Warm amber-red for colocalization
                    Rgba([
                        (255.0 * norm).round() as u8,
                        (95.0 * norm * norm).round() as u8,
                        (20.0 * norm).round() as u8,
                        255,
                    ])
                } else {
                    // Cool cyan-blue for segregation
                    Rgba([
                        (15.0 * norm).round() as u8,
                        (180.0 * norm).round() as u8,
                        (255.0 * norm).round() as u8,
                        255,
                    ])
                };
                pdm_img.put_pixel(x, y, px_pdm);

                // Dual-channel false color overlay: Ch1 = Magenta (R+B), Ch2 = Green (G) -> White overlap
                let c1 = ch1[idx];
                let c2 = ch2[idx];
                overlay_img.put_pixel(x, y, Rgba([c1, c2, (c1 as u16 / 2) as u8, 255]));
            }
        }

        // Downscale output previews if massive to keep UI snappy
        let max_preview = 1024u32;
        let pdm_scaled = if w > max_preview || h > max_preview {
            DynamicImage::ImageRgba8(pdm_img)
                .resize(max_preview, max_preview, FilterType::Triangle)
                .to_rgba8()
        } else {
            pdm_img
        };
        let overlay_scaled = if w > max_preview || h > max_preview {
            DynamicImage::ImageRgba8(overlay_img)
                .resize(max_preview, max_preview, FilterType::Triangle)
                .to_rgba8()
        } else {
            overlay_img
        };

        Ok(ColocFullResponse {
            result,
            width: w,
            height: h,
            resized_ch2,
            pdm_base64: encode_rgba_png_data_url(&pdm_scaled)?,
            overlay_base64: encode_rgba_png_data_url(&overlay_scaled)?,
            cytofluorogram,
            cyto_bins,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn spatial_directionality_analyze_file(
    path: String,
    num_bins: usize,
    roi: Option<[usize; 4]>,
    overlay_alpha: f32,
    draw_vectors: bool,
) -> Result<DirectionalityFullResponse, String> {
    tokio::task::spawn_blocking(move || {
        let dyn_img = image::open(&path).map_err(|e| format!("Failed to open '{path}': {e}"))?;
        let mut rgba = dyn_img.to_rgba8();

        if let Some([rx, ry, rw, rh]) = roi {
            let x = (rx as u32).min(rgba.width().saturating_sub(3));
            let y = (ry as u32).min(rgba.height().saturating_sub(3));
            let w = (rw as u32).max(4).min(rgba.width().saturating_sub(x));
            let h = (rh as u32).max(4).min(rgba.height().saturating_sub(y));
            rgba = image::imageops::crop_imm(&rgba, x, y, w, h).to_image();
        }

        let w = rgba.width() as usize;
        let h = rgba.height() as usize;
        let gray = extract_channel(&rgba, "luma");

        let result = DirectionalityEngine::analyze(&gray, w, h, num_bins)?;
        let overlay_buf = DirectionalityEngine::render_orientation_overlay(
            &gray,
            rgba.as_raw(),
            w,
            h,
            overlay_alpha,
            draw_vectors,
        )?;
        let overlay_img = RgbaImage::from_raw(w as u32, h as u32, overlay_buf)
            .ok_or("Failed to build orientation overlay image")?;

        let max_preview = 1024u32;
        let overlay_scaled = if w as u32 > max_preview || h as u32 > max_preview {
            DynamicImage::ImageRgba8(overlay_img)
                .resize(max_preview, max_preview, FilterType::Triangle)
                .to_rgba8()
        } else {
            overlay_img
        };

        Ok(DirectionalityFullResponse {
            result,
            width: w as u32,
            height: h as u32,
            overlay_base64: encode_rgba_png_data_url(&overlay_scaled)?,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BiostatisticsComparisonResponse {
    pub group_a_stats: crate::spatial_analysis::DescriptiveStats,
    pub group_b_stats: crate::spatial_analysis::DescriptiveStats,
    pub welch_t: crate::spatial_analysis::HypothesisTestResult,
    pub mann_whitney: crate::spatial_analysis::HypothesisTestResult,
    pub spearman: Option<crate::spatial_analysis::CorrelationResult>,
}

#[tauri::command]
pub fn spatial_biostats_compare(
    group_a: Vec<f64>,
    group_b: Vec<f64>,
) -> Result<BiostatisticsComparisonResponse, String> {
    use crate::spatial_analysis::BiostatisticsEngine;
    let group_a_stats =
        BiostatisticsEngine::descriptive_stats(&group_a).ok_or("Group A is empty")?;
    let group_b_stats =
        BiostatisticsEngine::descriptive_stats(&group_b).ok_or("Group B is empty")?;
    let welch_t = BiostatisticsEngine::welch_t_test(&group_a, &group_b)?;
    let mann_whitney = BiostatisticsEngine::mann_whitney_u(&group_a, &group_b)?;
    let spearman = if group_a.len() == group_b.len() && group_a.len() >= 3 {
        BiostatisticsEngine::spearman_correlation(&group_a, &group_b).ok()
    } else {
        None
    };

    Ok(BiostatisticsComparisonResponse {
        group_a_stats,
        group_b_stats,
        welch_t,
        mann_whitney,
        spearman,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_non_square_pdm_and_directionality_files() {
        let dir = std::env::temp_dir();
        let p1 = dir.join("tissueai_test_coloc_ch1.png");
        let p2 = dir.join("tissueai_test_coloc_ch2.png");

        // Create non-square 48x24 test images
        let mut img1 = RgbaImage::new(48, 24);
        let mut img2 = RgbaImage::new(48, 24);
        for y in 0..24 {
            for x in 0..48 {
                let v = if x < 24 { 200 } else { 20 };
                img1.put_pixel(x, y, Rgba([v, v, v, 255]));
                img2.put_pixel(x, y, Rgba([v, v, v, 255]));
            }
        }
        img1.save(&p1).unwrap();
        img2.save(&p2).unwrap();

        let coloc_resp = spatial_coloc_analyze_files(
            Some(p1.to_string_lossy().to_string()),
            Some(p2.to_string_lossy().to_string()),
            None,
            "luma".to_string(),
            "luma".to_string(),
            None,
            None,
        )
        .await
        .unwrap();

        assert_eq!(coloc_resp.width, 48);
        assert_eq!(coloc_resp.height, 24);
        assert!(coloc_resp.result.pearson_r > 0.99);
        assert!(coloc_resp.pdm_base64.starts_with("data:image/png;base64,"));

        let dir_resp = spatial_directionality_analyze_file(
            p1.to_string_lossy().to_string(),
            36,
            None,
            0.5,
            true,
        )
        .await
        .unwrap();
        assert_eq!(dir_resp.width, 48);
        assert_eq!(dir_resp.height, 24);
        assert!(dir_resp.overlay_base64.starts_with("data:image/png;base64,"));

        let _ = std::fs::remove_file(p1);
        let _ = std::fs::remove_file(p2);
    }
}
