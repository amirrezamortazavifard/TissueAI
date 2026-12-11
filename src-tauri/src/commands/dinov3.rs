use std::path::PathBuf;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};

use crate::commands::jobs::JobManagerState;
use crate::commands::roi::RoiState;
use crate::commands::wsi::WsiState;
use crate::dinov3::feature_cache::{compute_image_file_hash, DinoV3FeatureCache};
use crate::dinov3::feature_extractor::extract_dinov3_features;
use crate::dinov3::patch_index::discover_similar_tissue_regions;
use crate::dinov3::similarity::{
    build_prototypes, compute_patch_similarity_map, render_heatmap_data_url, run_similarity_search,
};
use crate::dinov3::types::{
    CacheStats, DinoV3FeatureMap, DinoV3ModelInfo, DinoV3PreprocessConfig, DinoV3Prompt,
    FeatureExplorerResult, RegionDiscoveryItem, RetrievalResultItem, SimilarityCandidate,
    SimilaritySearchResult,
};
use crate::dinov3::wsi_pipeline::{search_wsi_by_prototypes, WsiSimilarityResult};
use crate::dinov3::DinoV3State;
use crate::roi::geometry::RoiShape;
use crate::roi::manager::RoiItem;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DinoV3ImagePreview {
    pub data_url: String,
    pub orig_width: u32,
    pub orig_height: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DinoV3ModelsDirInfo {
    pub configured_dir: Option<String>,
    pub resolved_dir: Option<String>,
    pub exists: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DinoV3FeatureExtractSummary {
    pub image_hash: String,
    pub model_id: String,
    pub orig_width: u32,
    pub orig_height: u32,
    pub processed_width: u32,
    pub processed_height: u32,
    pub grid_w: usize,
    pub grid_h: usize,
    pub patch_size: usize,
    pub feature_dim: usize,
    pub inference_time_ms: f64,
    pub execution_provider: String,
    pub from_cache: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoverSimilarityResponse {
    pub grid_w: usize,
    pub grid_h: usize,
    pub query_patch_x: usize,
    pub query_patch_y: usize,
    pub min_score: f32,
    pub max_score: f32,
    pub heatmap_data_url: String,
    pub patch_scores: Vec<f32>,
}

fn ensure_feature_map(
    dino: &DinoV3State,
    image_path: &str,
    scale: f32,
    max_work_dim: Option<u32>,
    force_recompute: bool,
) -> Result<Arc<DinoV3FeatureMap>, String> {
    let image_hash = compute_image_file_hash(image_path)?;
    let (model_id, variant) = {
        let mgr = dino.model_manager.lock().map_err(|e| e.to_string())?;
        let active = mgr
            .active_info()
            .ok_or_else(|| "No DINOv3 model is loaded. Please load a DINOv3 model first.".to_string())?;
        (active.id, active.variant)
    };

    let cache_key = DinoV3FeatureCache::make_key(&image_hash, &model_id, variant, scale);
    if !force_recompute {
        let mut cache = dino.feature_cache.lock().map_err(|e| e.to_string())?;
        if let Some(cached) = cache.get(&cache_key) {
            let mut cloned = (*cached).clone();
            cloned.from_cache = true;
            return Ok(Arc::new(cloned));
        }
    }

    let img = image::open(image_path).map_err(|e| format!("Failed to open image '{}': {}", image_path, e))?;
    let mut cfg = DinoV3PreprocessConfig::default();
    cfg.scale = scale;

    let fm = {
        let mut mgr = dino.model_manager.lock().map_err(|e| e.to_string())?;
        let session = mgr
            .active_session
            .as_mut()
            .ok_or_else(|| "No DINOv3 model session active".to_string())?;
        extract_dinov3_features(session, &img, &image_hash, image_path, &cfg, max_work_dim)?
    };

    let mut cache = dino.feature_cache.lock().map_err(|e| e.to_string())?;
    Ok(cache.insert(cache_key, fm))
}

#[tauri::command]
pub async fn dinov3_load_image_preview(
    image_path: String,
    max_dim: Option<u32>,
) -> Result<DinoV3ImagePreview, String> {
    tokio::task::spawn_blocking(move || {
        use base64::Engine;
        use image::{imageops::FilterType, GenericImageView, ImageFormat};
        use std::io::Cursor;

        let img = image::open(&image_path)
            .map_err(|e| format!("Failed to open image '{}': {}", image_path, e))?;
        let (orig_w, orig_h) = img.dimensions();
        let cap = max_dim.unwrap_or(1600).max(256);
        let preview = if orig_w > cap || orig_h > cap {
            img.resize(cap, cap, FilterType::Triangle)
        } else {
            img
        };
        let mut png = Vec::new();
        let mut cursor = Cursor::new(&mut png);
        preview
            .write_to(&mut cursor, ImageFormat::Png)
            .map_err(|e| format!("Failed to encode image preview: {}", e))?;

        Ok(DinoV3ImagePreview {
            data_url: format!(
                "data:image/png;base64,{}",
                base64::engine::general_purpose::STANDARD.encode(&png)
            ),
            orig_width: orig_w,
            orig_height: orig_h,
        })
    })
    .await
    .map_err(|e| format!("Image preview task failed: {}", e))?
}

#[tauri::command]
pub fn dinov3_get_models_dir(state: State<'_, Arc<DinoV3State>>) -> Result<DinoV3ModelsDirInfo, String> {
    let mgr = state.model_manager.lock().map_err(|e| e.to_string())?;
    let resolved = mgr.resolve_models_dir();
    Ok(DinoV3ModelsDirInfo {
        configured_dir: mgr
            .custom_models_dir
            .as_ref()
            .map(|p| p.to_string_lossy().to_string()),
        exists: resolved.as_ref().map_or(false, |p| p.is_dir()),
        resolved_dir: resolved.map(|p| p.to_string_lossy().to_string()),
    })
}

#[tauri::command]
pub fn dinov3_set_models_dir(
    dir: Option<String>,
    state: State<'_, Arc<DinoV3State>>,
) -> Result<DinoV3ModelsDirInfo, String> {
    let mut mgr = state.model_manager.lock().map_err(|e| e.to_string())?;
    mgr.set_models_dir(dir.filter(|s| !s.trim().is_empty()).map(PathBuf::from));
    let resolved = mgr.resolve_models_dir();
    Ok(DinoV3ModelsDirInfo {
        configured_dir: mgr
            .custom_models_dir
            .as_ref()
            .map(|p| p.to_string_lossy().to_string()),
        exists: resolved.as_ref().map_or(false, |p| p.is_dir()),
        resolved_dir: resolved.map(|p| p.to_string_lossy().to_string()),
    })
}

#[tauri::command]
pub fn dinov3_list_models(state: State<'_, Arc<DinoV3State>>) -> Result<Vec<DinoV3ModelInfo>, String> {
    let mgr = state.model_manager.lock().map_err(|e| e.to_string())?;
    Ok(mgr.discover_models())
}

#[tauri::command]
pub async fn dinov3_load_model(
    model_id: String,
    provider: Option<String>,
    state: State<'_, Arc<DinoV3State>>,
) -> Result<DinoV3ModelInfo, String> {
    let dino = Arc::clone(&state);
    let prov = provider.unwrap_or_else(|| "cpu".to_string());
    tokio::task::spawn_blocking(move || {
        let mut mgr = dino.model_manager.lock().map_err(|e| e.to_string())?;
        mgr.load_model(&model_id, &prov)
    })
    .await
    .map_err(|e| format!("DINOv3 model loader task failed: {}", e))?
}

#[tauri::command]
pub fn dinov3_unload_model(state: State<'_, Arc<DinoV3State>>) -> Result<(), String> {
    let mut mgr = state.model_manager.lock().map_err(|e| e.to_string())?;
    mgr.unload_model();
    Ok(())
}

#[tauri::command]
pub fn dinov3_get_active_model(state: State<'_, Arc<DinoV3State>>) -> Result<Option<DinoV3ModelInfo>, String> {
    let mgr = state.model_manager.lock().map_err(|e| e.to_string())?;
    Ok(mgr.active_info())
}

#[tauri::command]
pub async fn dinov3_extract_features(
    image_path: String,
    scale: Option<f32>,
    max_work_dim: Option<u32>,
    force_recompute: Option<bool>,
    state: State<'_, Arc<DinoV3State>>,
) -> Result<DinoV3FeatureExtractSummary, String> {
    let dino = Arc::clone(&state);
    let sc = scale.unwrap_or(1.0);
    let cap = max_work_dim.or(Some(896));
    let force = force_recompute.unwrap_or(false);

    tokio::task::spawn_blocking(move || {
        let fm = ensure_feature_map(&dino, &image_path, sc, cap, force)?;
        Ok(DinoV3FeatureExtractSummary {
            image_hash: fm.image_hash.clone(),
            model_id: fm.model_id.clone(),
            orig_width: fm.orig_width,
            orig_height: fm.orig_height,
            processed_width: fm.processed_width,
            processed_height: fm.processed_height,
            grid_w: fm.grid_w,
            grid_h: fm.grid_h,
            patch_size: fm.patch_size,
            feature_dim: fm.feature_dim,
            inference_time_ms: fm.inference_time_ms,
            execution_provider: fm.execution_provider.clone(),
            from_cache: fm.from_cache,
        })
    })
    .await
    .map_err(|e| format!("Feature extraction task failed: {}", e))?
}

#[tauri::command]
pub async fn dinov3_similarity_search(
    image_path: String,
    prompts: Vec<DinoV3Prompt>,
    threshold: Option<f32>,
    min_area_px: Option<f64>,
    max_results: Option<usize>,
    neg_weight: Option<f32>,
    heatmap_opacity: Option<f32>,
    scale: Option<f32>,
    max_work_dim: Option<u32>,
    state: State<'_, Arc<DinoV3State>>,
) -> Result<SimilaritySearchResult, String> {
    let dino = Arc::clone(&state);
    let sc = scale.unwrap_or(1.0);
    let cap = max_work_dim.or(Some(896));
    let th = threshold.unwrap_or(0.55);
    let min_area = min_area_px.unwrap_or(120.0);
    let max_res = max_results.unwrap_or(150);
    let nw = neg_weight.unwrap_or(0.6);
    let op = heatmap_opacity.unwrap_or(0.75);

    tokio::task::spawn_blocking(move || {
        let fm = ensure_feature_map(&dino, &image_path, sc, cap, false)?;
        run_similarity_search(&fm, &prompts, th, min_area, max_res, nw, op)
    })
    .await
    .map_err(|e| format!("Similarity search task failed: {}", e))?
}

#[tauri::command]
pub fn dinov3_hover_similarity(
    image_path: String,
    x: f32,
    y: f32,
    threshold: Option<f32>,
    heatmap_opacity: Option<f32>,
    scale: Option<f32>,
    state: State<'_, Arc<DinoV3State>>,
) -> Result<HoverSimilarityResponse, String> {
    let image_hash = compute_image_file_hash(&image_path)?;
    let (model_id, variant) = {
        let mgr = state.model_manager.lock().map_err(|e| e.to_string())?;
        let active = mgr
            .active_info()
            .ok_or_else(|| "No DINOv3 model loaded".to_string())?;
        (active.id, active.variant)
    };
    let key = DinoV3FeatureCache::make_key(&image_hash, &model_id, variant, scale.unwrap_or(1.0));
    let fm = {
        let mut cache = state.feature_cache.lock().map_err(|e| e.to_string())?;
        cache
            .get(&key)
            .ok_or_else(|| "Features not cached yet; extract features first".to_string())?
    };

    let sx = fm.grid_w as f32 / fm.orig_width.max(1) as f32;
    let sy = fm.grid_h as f32 / fm.orig_height.max(1) as f32;
    let px = ((x * sx).floor() as isize).clamp(0, fm.grid_w as isize - 1) as usize;
    let py = ((y * sy).floor() as isize).clamp(0, fm.grid_h as isize - 1) as usize;

    let prompt = vec![DinoV3Prompt::Point {
        x,
        y,
        positive: true,
    }];
    let (pos_protos, neg_protos) = build_prototypes(&fm, &prompt)?;
    let (patch_scores, min_score, max_score) =
        compute_patch_similarity_map(&fm, &pos_protos, &neg_protos, 0.0);
    let heatmap_data_url = render_heatmap_data_url(
        &patch_scores,
        fm.grid_w,
        fm.grid_h,
        min_score,
        max_score,
        threshold.unwrap_or(0.40),
        heatmap_opacity.unwrap_or(0.75),
    )?;

    Ok(HoverSimilarityResponse {
        grid_w: fm.grid_w,
        grid_h: fm.grid_h,
        query_patch_x: px,
        query_patch_y: py,
        min_score,
        max_score,
        heatmap_data_url,
        patch_scores,
    })
}

#[tauri::command]
pub async fn dinov3_discover_tissue_regions(
    image_path: String,
    prompts: Vec<DinoV3Prompt>,
    window_patches: Option<usize>,
    top_k: Option<usize>,
    min_score: Option<f32>,
    scale: Option<f32>,
    state: State<'_, Arc<DinoV3State>>,
) -> Result<Vec<RegionDiscoveryItem>, String> {
    let dino = Arc::clone(&state);
    let sc = scale.unwrap_or(1.0);
    let win = window_patches.unwrap_or(4);
    let k = top_k.unwrap_or(12);
    let min_s = min_score.unwrap_or(0.45);

    tokio::task::spawn_blocking(move || {
        let fm = ensure_feature_map(&dino, &image_path, sc, Some(896), false)?;
        let src_img = image::open(&image_path).ok();
        discover_similar_tissue_regions(&fm, &prompts, win, k, min_s, src_img.as_ref())
    })
    .await
    .map_err(|e| format!("Tissue region discovery failed: {}", e))?
}

#[tauri::command]
pub async fn dinov3_index_image(
    image_path: String,
    block_patches: Option<usize>,
    scale: Option<f32>,
    state: State<'_, Arc<DinoV3State>>,
) -> Result<usize, String> {
    let dino = Arc::clone(&state);
    let blk = block_patches.unwrap_or(4);
    let sc = scale.unwrap_or(1.0);

    tokio::task::spawn_blocking(move || {
        let fm = ensure_feature_map(&dino, &image_path, sc, Some(896), false)?;
        let mut index = dino.patch_index.lock().map_err(|e| e.to_string())?;
        Ok(index.index_feature_map(&fm, blk))
    })
    .await
    .map_err(|e| format!("Image indexing failed: {}", e))?
}

#[tauri::command]
pub async fn dinov3_retrieve_similar(
    image_path: String,
    prompts: Vec<DinoV3Prompt>,
    top_k: Option<usize>,
    min_score: Option<f32>,
    exclude_self: Option<bool>,
    scale: Option<f32>,
    state: State<'_, Arc<DinoV3State>>,
) -> Result<Vec<RetrievalResultItem>, String> {
    let dino = Arc::clone(&state);
    let sc = scale.unwrap_or(1.0);
    let k = top_k.unwrap_or(15);
    let min_s = min_score.unwrap_or(0.35);
    let ex_self = exclude_self.unwrap_or(false);

    tokio::task::spawn_blocking(move || {
        let fm = ensure_feature_map(&dino, &image_path, sc, Some(896), false)?;
        let (pos_protos, _) = build_prototypes(&fm, &prompts)?;
        let query_emb = &pos_protos[0];
        let index = dino.patch_index.lock().map_err(|e| e.to_string())?;
        let ex_id = if ex_self { Some(fm.image_hash.as_str()) } else { None };
        Ok(index.search_by_embedding(query_emb, k, min_s, ex_id))
    })
    .await
    .map_err(|e| format!("Retrieval search failed: {}", e))?
}

#[tauri::command]
pub fn dinov3_clear_index(state: State<'_, Arc<DinoV3State>>) -> Result<(), String> {
    let mut index = state.patch_index.lock().map_err(|e| e.to_string())?;
    index.clear();
    Ok(())
}

#[tauri::command]
pub async fn dinov3_explore_features(
    image_path: String,
    k_clusters: Option<usize>,
    scale: Option<f32>,
    state: State<'_, Arc<DinoV3State>>,
) -> Result<FeatureExplorerResult, String> {
    let dino = Arc::clone(&state);
    let k = k_clusters.unwrap_or(5);
    let sc = scale.unwrap_or(1.0);

    tokio::task::spawn_blocking(move || {
        let fm = ensure_feature_map(&dino, &image_path, sc, Some(896), false)?;
        crate::dinov3::feature_explorer::explore_features(&fm, k)
    })
    .await
    .map_err(|e| format!("Feature explorer failed: {}", e))?
}

#[tauri::command]
pub async fn dinov3_wsi_similarity_search(
    app: AppHandle,
    slide_id: String,
    query_image_path: String,
    prompts: Vec<DinoV3Prompt>,
    pyramid_level: Option<u32>,
    tile_size: Option<u32>,
    overlap: Option<u32>,
    threshold: Option<f32>,
    min_area_px: Option<f64>,
    max_results: Option<usize>,
    neg_weight: Option<f32>,
    dino_state: State<'_, Arc<DinoV3State>>,
    wsi_state: State<'_, WsiState>,
    job_state: State<'_, JobManagerState>,
) -> Result<WsiSimilarityResult, String> {
    let dino = Arc::clone(&dino_state);
    let reader = wsi_state
        .registry
        .get(&slide_id)
        .ok_or_else(|| format!("WSI slide '{}' is not open", slide_id))?;

    let (job_id, cancel_token) = job_state.manager.create_job("DINOv3 WSI Similarity Search", 100);
    let job_id_inner = job_id.clone();
    let jm = Arc::clone(&job_state.manager);
    let lvl = pyramid_level.unwrap_or(1);
    let ts = tile_size.unwrap_or(448);
    let ov = overlap.unwrap_or(64);
    let th = threshold.unwrap_or(0.55);
    let min_area = min_area_px.unwrap_or(200.0);
    let max_res = max_results.unwrap_or(200);
    let nw = neg_weight.unwrap_or(0.6);

    let res = tokio::task::spawn_blocking(move || {
        let query_fm = ensure_feature_map(&dino, &query_image_path, 1.0, Some(896), false)?;
        let (pos_protos, neg_protos) = build_prototypes(&query_fm, &prompts)?;

        let mut mgr = dino.model_manager.lock().map_err(|e| e.to_string())?;
        let session = mgr
            .active_session
            .as_mut()
            .ok_or_else(|| "No DINOv3 model loaded".to_string())?;

        search_wsi_by_prototypes(
            reader.as_ref(),
            session,
            &pos_protos,
            &neg_protos,
            lvl,
            ts,
            ov,
            th,
            min_area,
            max_res,
            nw,
            Some(&cancel_token),
            |cur, tot, msg| {
                let pct = ((cur as f64 / tot.max(1) as f64) * 100.0).round() as u32;
                jm.update_progress(&job_id_inner, pct, msg);
                let _ = app.emit(
                    "dinov3-progress",
                    serde_json::json!({
                        "job_id": job_id_inner,
                        "current": cur,
                        "total": tot,
                        "percentage": pct,
                        "message": msg,
                    }),
                );
            },
        )
    })
    .await
    .map_err(|e| format!("WSI DINOv3 worker failed: {}", e))?;

    match &res {
        Ok(_) => job_state.manager.finish_job(&job_id, None),
        Err(err) => job_state.manager.fail_job(&job_id, err),
    }
    res
}

#[tauri::command]
pub fn dinov3_cache_stats(state: State<'_, Arc<DinoV3State>>) -> Result<CacheStats, String> {
    let cache = state.feature_cache.lock().map_err(|e| e.to_string())?;
    let index = state.patch_index.lock().map_err(|e| e.to_string())?;
    Ok(cache.stats(index.len()))
}

#[tauri::command]
pub fn dinov3_clear_cache(state: State<'_, Arc<DinoV3State>>) -> Result<(), String> {
    let mut cache = state.feature_cache.lock().map_err(|e| e.to_string())?;
    cache.clear();
    Ok(())
}

#[tauri::command]
pub fn dinov3_send_candidates_to_roi(
    candidates: Vec<SimilarityCandidate>,
    class_name: Option<String>,
    slide_id: Option<String>,
    roi_state: State<'_, RoiState>,
) -> Result<usize, String> {
    let cls = class_name.unwrap_or_else(|| "DINOv3 Match".to_string());
    let mut added = 0usize;
    for cand in candidates {
        let [x1, y1, x2, y2] = cand.bbox;
        let item = RoiItem {
            id: uuid::Uuid::new_v4().to_string(),
            name: format!("{} #{} ({:.2})", cls, cand.rank, cand.score),
            shape: RoiShape::Rectangle {
                x: x1 as f64,
                y: y1 as f64,
                width: (x2 - x1).max(1.0) as f64,
                height: (y2 - y1).max(1.0) as f64,
            },
            color: "#32D5E8".to_string(),
            group_name: "DINOv3 Visual Intelligence".to_string(),
            slide_id: slide_id.clone(),
            class_id: None,
            class_name: Some(cls.clone()),
            is_visible: true,
            is_locked: false,
            parent_id: None,
            notes: Some(format!("DINOv3 cosine similarity score: {:.4}", cand.score)),
            tags: vec!["dinov3".to_string()],
            measurements: None,
        };
        roi_state.manager.add(item, None);
        added += 1;
    }
    roi_state.persist();
    Ok(added)
}
