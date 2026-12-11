use std::io::Cursor;

use base64::Engine;
use image::{DynamicImage, GenericImageView, ImageFormat};
use uuid::Uuid;

use super::feature_extractor::{cosine_similarity_normalized, l2_normalize_into};
use super::similarity::build_prototypes;
use super::types::{
    DinoV3FeatureMap, DinoV3Prompt, PatchIndexEntry, RegionDiscoveryItem, RetrievalResultItem,
};

pub struct DinoV3PatchIndex {
    entries: Vec<PatchIndexEntry>,
}

impl DinoV3PatchIndex {
    pub fn new() -> Self {
        Self {
            entries: Vec::new(),
        }
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn clear(&mut self) {
        self.entries.clear();
    }

    pub fn remove_image(&mut self, image_id: &str) {
        self.entries.retain(|e| e.image_id != image_id);
    }

    /// Indexes pooled region patches (e.g., 4x4 patch blocks or single-patch stride) from a FeatureMap.
    pub fn index_feature_map(&mut self, fm: &DinoV3FeatureMap, block_patches: usize) -> usize {
        self.remove_image(&fm.image_hash);
        let blk = block_patches.max(1);
        let patch_w_orig = fm.orig_width as f32 / fm.grid_w.max(1) as f32;
        let patch_h_orig = fm.orig_height as f32 / fm.grid_h.max(1) as f32;
        let mut added = 0usize;

        let mut py = 0usize;
        while py < fm.grid_h {
            let py_end = (py + blk).min(fm.grid_h);
            let mut px = 0usize;
            while px < fm.grid_w {
                let px_end = (px + blk).min(fm.grid_w);

                let mut pooled = vec![0.0f32; fm.feature_dim];
                for y in py..py_end {
                    for x in px..px_end {
                        let idx = (y * fm.grid_w + x) * fm.feature_dim;
                        let slice = &fm.patch_features[idx..idx + fm.feature_dim];
                        for (acc, &v) in pooled.iter_mut().zip(slice.iter()) {
                            *acc += v;
                        }
                    }
                }
                let mut norm = vec![0.0f32; fm.feature_dim];
                l2_normalize_into(&pooled, &mut norm);

                let x1 = px as f32 * patch_w_orig;
                let y1 = py as f32 * patch_h_orig;
                let x2 = (px_end as f32 * patch_w_orig).min(fm.orig_width as f32);
                let y2 = (py_end as f32 * patch_h_orig).min(fm.orig_height as f32);

                self.entries.push(PatchIndexEntry {
                    entry_id: Uuid::new_v4().to_string(),
                    image_id: fm.image_hash.clone(),
                    image_path: fm.image_path.clone(),
                    bbox: [x1, y1, x2, y2],
                    orig_width: fm.orig_width,
                    orig_height: fm.orig_height,
                    model_variant: fm.model_variant,
                    embedding: norm,
                });
                added += 1;
                px += blk;
            }
            py += blk;
        }
        added
    }

    pub fn search_by_embedding(
        &self,
        query_emb: &[f32],
        top_k: usize,
        min_score: f32,
        exclude_image_id: Option<&str>,
    ) -> Vec<RetrievalResultItem> {
        let mut scored: Vec<(f32, &PatchIndexEntry)> = self
            .entries
            .iter()
            .filter(|e| {
                e.embedding.len() == query_emb.len()
                    && exclude_image_id.map_or(true, |ex| e.image_id != ex)
            })
            .map(|e| (cosine_similarity_normalized(query_emb, &e.embedding), e))
            .filter(|(s, _)| *s >= min_score)
            .collect();

        scored.sort_by(|a, b| b.0.total_cmp(&a.0));
        scored.truncate(top_k.max(1));

        scored
            .into_iter()
            .enumerate()
            .map(|(i, (score, entry))| {
                let thumb = crop_preview_data_url(&entry.image_path, entry.bbox, 96).ok();
                RetrievalResultItem {
                    rank: i + 1,
                    entry_id: entry.entry_id.clone(),
                    image_id: entry.image_id.clone(),
                    image_path: entry.image_path.clone(),
                    score,
                    bbox: entry.bbox,
                    orig_width: entry.orig_width,
                    orig_height: entry.orig_height,
                    thumbnail_data_url: thumb,
                }
            })
            .collect()
    }
}

/// Discover similar tissue regions within an image using pooled sliding-window DINOv3 embeddings.
pub fn discover_similar_tissue_regions(
    fm: &DinoV3FeatureMap,
    prompts: &[DinoV3Prompt],
    window_patches: usize,
    top_k: usize,
    min_score: f32,
    source_image: Option<&DynamicImage>,
) -> Result<Vec<RegionDiscoveryItem>, String> {
    let (pos_protos, neg_protos) = build_prototypes(fm, prompts)?;
    let win = window_patches.clamp(1, fm.grid_w.min(fm.grid_h).max(1));
    let step = (win / 2).max(1);

    let patch_w_orig = fm.orig_width as f32 / fm.grid_w.max(1) as f32;
    let patch_h_orig = fm.orig_height as f32 / fm.grid_h.max(1) as f32;

    let mut raw_regions: Vec<(f32, [f32; 4])> = Vec::new();
    let mut py = 0usize;
    while py + win <= fm.grid_h {
        let mut px = 0usize;
        while px + win <= fm.grid_w {
            let mut pooled = vec![0.0f32; fm.feature_dim];
            for y in py..(py + win) {
                for x in px..(px + win) {
                    let idx = (y * fm.grid_w + x) * fm.feature_dim;
                    let slice = &fm.patch_features[idx..idx + fm.feature_dim];
                    for (acc, &v) in pooled.iter_mut().zip(slice.iter()) {
                        *acc += v;
                    }
                }
            }
            let mut norm = vec![0.0f32; fm.feature_dim];
            l2_normalize_into(&pooled, &mut norm);

            let mut best_pos = f32::NEG_INFINITY;
            for p in &pos_protos {
                let s = cosine_similarity_normalized(p, &norm);
                if s > best_pos {
                    best_pos = s;
                }
            }
            let mut score = best_pos;
            if !neg_protos.is_empty() {
                let mut best_neg = 0.0f32;
                for n in &neg_protos {
                    let ns = cosine_similarity_normalized(n, &norm);
                    if ns > best_neg {
                        best_neg = ns;
                    }
                }
                score = (best_pos - 0.5 * best_neg).clamp(-1.0, 1.0);
            }

            if score >= min_score {
                let x1 = (px as f32 * patch_w_orig).clamp(0.0, fm.orig_width as f32);
                let y1 = (py as f32 * patch_h_orig).clamp(0.0, fm.orig_height as f32);
                let x2 = (((px + win) as f32) * patch_w_orig).clamp(0.0, fm.orig_width as f32);
                let y2 = (((py + win) as f32) * patch_h_orig).clamp(0.0, fm.orig_height as f32);
                raw_regions.push((score, [x1, y1, x2, y2]));
            }
            px += step;
        }
        py += step;
    }

    // NMS over overlapping tissue region windows (IoU > 0.35)
    raw_regions.sort_by(|a, b| b.0.total_cmp(&a.0));
    let mut kept: Vec<(f32, [f32; 4])> = Vec::new();
    for (score, bbox) in raw_regions {
        let overlaps = kept.iter().any(|(_, kb)| bbox_iou(bbox, *kb) > 0.35);
        if !overlaps {
            kept.push((score, bbox));
            if kept.len() >= top_k.max(1) {
                break;
            }
        }
    }

    let items = kept
        .into_iter()
        .enumerate()
        .map(|(idx, (score, bbox))| {
            let preview_data_url = source_image.and_then(|img| encode_crop_preview(img, bbox, 112).ok());
            RegionDiscoveryItem {
                rank: idx + 1,
                score,
                bbox,
                center: [(bbox[0] + bbox[2]) * 0.5, (bbox[1] + bbox[3]) * 0.5],
                preview_data_url,
            }
        })
        .collect();

    Ok(items)
}

fn bbox_iou(a: [f32; 4], b: [f32; 4]) -> f32 {
    let ix1 = a[0].max(b[0]);
    let iy1 = a[1].max(b[1]);
    let ix2 = a[2].min(b[2]);
    let iy2 = a[3].min(b[3]);
    let iw = (ix2 - ix1).max(0.0);
    let ih = (iy2 - iy1).max(0.0);
    let inter = iw * ih;
    let area_a = (a[2] - a[0]).max(0.0) * (a[3] - a[1]).max(0.0);
    let area_b = (b[2] - b[0]).max(0.0) * (b[3] - b[1]).max(0.0);
    let union = (area_a + area_b - inter).max(1e-5);
    inter / union
}

fn crop_preview_data_url(path: &str, bbox: [f32; 4], size: u32) -> Result<String, String> {
    let img = image::open(path).map_err(|e| e.to_string())?;
    encode_crop_preview(&img, bbox, size)
}

fn encode_crop_preview(img: &DynamicImage, bbox: [f32; 4], size: u32) -> Result<String, String> {
    let (iw, ih) = img.dimensions();
    let x1 = (bbox[0].floor() as u32).min(iw.saturating_sub(1));
    let y1 = (bbox[1].floor() as u32).min(ih.saturating_sub(1));
    let w = ((bbox[2] - bbox[0]).ceil() as u32).max(1).min(iw - x1);
    let h = ((bbox[3] - bbox[1]).ceil() as u32).max(1).min(ih - y1);
    let thumb = img.crop_imm(x1, y1, w, h).thumbnail(size, size);
    let mut png = Vec::new();
    let mut cursor = Cursor::new(&mut png);
    thumb
        .write_to(&mut cursor, ImageFormat::Png)
        .map_err(|e| e.to_string())?;
    Ok(format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(&png)
    ))
}
