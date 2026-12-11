use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Instant;

use serde::{Deserialize, Serialize};

use crate::wsi::WsiReader;

use super::feature_extractor::extract_dinov3_features;
use super::model_manager::LoadedDinoV3Session;
use super::similarity::{compute_patch_similarity_map, extract_candidates_from_scores};
use super::types::{DinoV3PreprocessConfig, SimilarityCandidate};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WsiSimilarityResult {
    pub slide_id: String,
    pub pyramid_level: u32,
    pub tiles_processed: usize,
    pub total_tiles: usize,
    pub candidates: Vec<SimilarityCandidate>,
    pub elapsed_ms: f64,
}

/// Streams overlapping tiles from a WSI reader at `pyramid_level`, runs DINOv3 patch feature extraction,
/// matches against `pos_protos` / `neg_protos`, and maps all candidate bounding boxes back to Level-0 WSI coordinates.
pub fn search_wsi_by_prototypes<F>(
    reader: &dyn WsiReader,
    session: &mut LoadedDinoV3Session,
    pos_protos: &[Vec<f32>],
    neg_protos: &[Vec<f32>],
    pyramid_level: u32,
    tile_size: u32,
    overlap: u32,
    threshold: f32,
    min_area_px: f64,
    max_results: usize,
    neg_weight: f32,
    cancel_flag: Option<&AtomicBool>,
    mut on_progress: F,
) -> Result<WsiSimilarityResult, String>
where
    F: FnMut(usize, usize, &str),
{
    let start = Instant::now();
    let meta = reader.metadata();
    let level_info = meta
        .levels
        .iter()
        .find(|l| l.level == pyramid_level)
        .ok_or_else(|| format!("Invalid WSI pyramid level {}", pyramid_level))?;

    let ts = tile_size.clamp(128, 1024);
    let ov = overlap.min(ts / 2);
    let step = (ts - ov).max(64);

    let mut coords: Vec<(u32, u32, u32, u32)> = Vec::new();
    let mut y = 0u32;
    while y < level_info.height {
        let th = ts.min(level_info.height - y);
        let mut x = 0u32;
        while x < level_info.width {
            let tw = ts.min(level_info.width - x);
            if tw >= 32 && th >= 32 {
                coords.push((x, y, tw, th));
            }
            if x + tw >= level_info.width {
                break;
            }
            x += step;
        }
        if y + th >= level_info.height {
            break;
        }
        y += step;
    }

    let total_tiles = coords.len().max(1);
    let prep_cfg = DinoV3PreprocessConfig::default();
    let mut all_candidates: Vec<SimilarityCandidate> = Vec::new();
    let downsample = level_info.downsample as f32;

    for (idx, (tx, ty, tw, th)) in coords.iter().copied().enumerate() {
        if cancel_flag.map_or(false, |c| c.load(Ordering::Relaxed)) {
            return Err("WSI DINOv3 similarity search cancelled".to_string());
        }

        on_progress(
            idx,
            total_tiles,
            &format!("DINOv3 scanning WSI tile {}/{} (level {})", idx + 1, total_tiles, pyramid_level),
        );

        let jpeg_bytes = reader.read_region(pyramid_level, tx, ty, tw, th)?;
        let tile_img = image::load_from_memory(&jpeg_bytes)
            .map_err(|e| format!("Failed to decode WSI tile: {}", e))?;

        let tile_hash = format!("{}_L{}_{}_{}", meta.slide_id, pyramid_level, tx, ty);
        let fm = extract_dinov3_features(
            session,
            &tile_img,
            &tile_hash,
            &meta.file_path,
            &prep_cfg,
            Some(ts),
        )?;

        let (scores, _, _) =
            compute_patch_similarity_map(&fm, pos_protos, neg_protos, neg_weight);
        let tile_cands = extract_candidates_from_scores(&fm, &scores, threshold, min_area_px, 64);

        for mut c in tile_cands {
            c.bbox = [
                (c.bbox[0] + tx as f32) * downsample,
                (c.bbox[1] + ty as f32) * downsample,
                (c.bbox[2] + tx as f32) * downsample,
                (c.bbox[3] + ty as f32) * downsample,
            ];
            c.center = [(c.bbox[0] + c.bbox[2]) * 0.5, (c.bbox[1] + c.bbox[3]) * 0.5];
            c.area_px *= (downsample * downsample) as f64;
            all_candidates.push(c);
        }
    }

    // Deduplicate overlapping tile candidates via IoU NMS
    all_candidates.sort_by(|a, b| b.score.total_cmp(&a.score));
    let mut merged: Vec<SimilarityCandidate> = Vec::new();
    for cand in all_candidates {
        let dup = merged.iter().any(|m| box_iou(m.bbox, cand.bbox) > 0.40);
        if !dup {
            merged.push(cand);
            if max_results > 0 && merged.len() >= max_results {
                break;
            }
        }
    }
    for (i, c) in merged.iter_mut().enumerate() {
        c.rank = i + 1;
        c.id = format!("wsi-dino-{}", i + 1);
    }

    on_progress(total_tiles, total_tiles, "WSI DINOv3 search complete");

    Ok(WsiSimilarityResult {
        slide_id: meta.slide_id.clone(),
        pyramid_level,
        tiles_processed: total_tiles,
        total_tiles,
        candidates: merged,
        elapsed_ms: start.elapsed().as_secs_f64() * 1000.0,
    })
}

fn box_iou(a: [f32; 4], b: [f32; 4]) -> f32 {
    let ix1 = a[0].max(b[0]);
    let iy1 = a[1].max(b[1]);
    let ix2 = a[2].min(b[2]);
    let iy2 = a[3].min(b[3]);
    let inter = (ix2 - ix1).max(0.0) * (iy2 - iy1).max(0.0);
    let aa = (a[2] - a[0]).max(0.0) * (a[3] - a[1]).max(0.0);
    let ab = (b[2] - b[0]).max(0.0) * (b[3] - b[1]).max(0.0);
    inter / (aa + ab - inter).max(1e-5)
}
