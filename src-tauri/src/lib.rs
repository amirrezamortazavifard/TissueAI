pub mod ai_segmentation;
mod commands;
pub mod dinov3;
pub mod export;
pub mod hardware_id;
pub mod histology;
pub mod image_processing;
pub mod jobs;
pub mod llm;
pub mod pathology;
pub mod project;
pub mod registration;
pub mod roi;
pub mod scientific_models;
pub mod skeleton;
pub mod spatial_analysis;
mod tools;
pub mod workflow;
pub mod wsi;
pub use llm::open_webui;

use commands::color_analysis::{
    analyze_dominant_colors, analyze_region, analyze_with_seed_color, apply_isolation,
    color_analyze_dominant, color_analyze_seed, color_apply_isolation, color_cluster_mask,
    color_compare_rois, color_compute_histogram, color_count_objects, color_deconvolve_stains,
    color_export_image, color_export_report, color_generate_heatmap, color_inpaint_at_point,
    color_inpaint_clusters, color_inspect_pixel, color_load_image, color_merge_clusters,
    color_redo, color_replace_clusters, color_reset_to_original, color_send_to_rois, color_undo,
    deconvolve_stains, export_color_csv, find_cluster_for_pixel, find_objects_for_color,
    generate_heatmap, get_color_at_pixel, get_image_as_base64, get_quantitative_results,
    inpaint_artifact, inpaint_single_contour, load_color_image, remove_color, replace_color,
    undo_action, ColorAnalysisState,
};
use commands::detection::{
    cancel_detection, draw_bounding_boxes, export_annotated_image, export_detection_csv,
    export_detection_formats, get_detection_results, get_models_directory, inspect_detection_model,
    list_models_in_directory, load_detection_image_info, load_detection_model, read_file_bytes,
    refilter_detection_results, run_detection, run_detection_advanced, run_exemplar_detection,
    send_detections_to_rois, DetectionState,
};
use commands::editor::{
    apply_scale_bar, create_new_canvas, crop_image, editor_analyze_stain_region,
    editor_apply_filter, editor_apply_scale_bar_base64, editor_send_roi_to_manager, flip_image,
    flood_fill, get_editor_image_base64, get_image_dimensions, get_pixel_color, get_system_fonts,
    load_editor_image, redo_editor, resize_canvas, resize_canvas_base64, resize_image, rotate_90,
    rotate_image, save_editor_image, undo_editor, update_image_from_canvas, EditorState,
};
use commands::multi_slide::{
    batch_send_slide_to_rois, cancel_batch_detection, export_batch_csv, get_batch_image_preview,
    get_batch_slide_info, refilter_batch_slide, run_batch_detection, save_batch_export_file,
    scan_batch_folder, MultiSlideState,
};
use commands::segmentation::{
    apply_auto_threshold, apply_morphology, apply_threshold, calculate_measurement_distance,
    calculate_polygon_area, calculate_scale_calibration, calculate_smart_area, colorize_smart_mask,
    compute_sobel, create_segmentation_project, create_threshold_overlay,
    delete_segmentation_project, export_threshold_csv, find_edge_near, generate_contour,
    get_calibration_grid_data, get_current_calibration, get_segmentation_data_path,
    init_segmentation_projects, list_segmentation_projects, load_segmentation_project,
    re_analyze_mask, save_segmentation_project, seg_apply_auto_threshold,
    seg_apply_manual_threshold, seg_apply_morphology, seg_clear_mask, seg_export_manual_csv,
    seg_export_results, seg_find_edge_near_cached, seg_get_mask_rle, seg_load_image,
    seg_pick_object_at, seg_reanalyze_current, seg_redo_mask, seg_remove_object,
    seg_render_overlay, seg_restore_mask_rle, seg_restore_project_masks, seg_sample_hsv_at,
    seg_send_to_rois, seg_smart_segment, seg_undo_mask, smooth_smart_mask, update_grid_settings,
    SegmentationState,
};
use commands::three_d::{load_scene, save_binary_file, save_scene};
use commands::trainable::{
    batch_update_labelme_class, cancel_python_ml_setup, cancel_trainable_training,
    check_label_exists, check_python_ml_env, check_ultralytics_model_cached,
    delete_trainable_model, download_ultralytics_model, export_coco, export_pytorch,
    export_yolo, extract_features_from_image, get_feature_count, get_label_file_path,
    get_trainable_training_status, import_external_dataset, inspect_trainable_directory,
    inspect_trainable_model, list_trainable_models, load_labelme_json, load_trainable_image,
    load_trainable_image_info, load_trained_model, magic_wand_polygon, open_directory,
    predict_pixel_segmentation, predict_ssd, predict_ultralytics_onnx, predict_with_model,
    predict_yolox, save_labelme_json, save_trained_model, setup_python_ml_env,
    train_segmentation_model, train_ssd_model, train_ultralytics_model, train_yolox_model,
    trainable_import_from_rois, trainable_send_to_rois, TrainableState,
};

use commands::ai_segmentation::{ai_stardist_decode, ai_stardist_to_rois, ai_wsi_plan_tiles};
use commands::dinov3::{
    dinov3_cache_stats, dinov3_clear_cache, dinov3_clear_index, dinov3_discover_tissue_regions,
    dinov3_explore_features, dinov3_extract_features, dinov3_get_active_model,
    dinov3_get_models_dir, dinov3_hover_similarity, dinov3_index_image, dinov3_list_models,
    dinov3_load_image_preview, dinov3_load_model, dinov3_retrieve_similar,
    dinov3_send_candidates_to_roi,
    dinov3_set_models_dir, dinov3_similarity_search, dinov3_unload_model,
    dinov3_wsi_similarity_search,
};
use commands::export::{export_rois_csv, export_rois_ome_xml, export_rois_tsv};
use commands::histology::{
    histo_deconvolve, histo_detect_tissue, histo_extract_morphometry, histo_macenko_normalize,
    histo_score_nuclei_ihc,
};
use commands::image_processing::{
    proc_apply_adjustments, proc_apply_filter, proc_apply_threshold, proc_distance_transform,
    proc_watershed_segmentation,
};
use commands::jobs::{job_cancel, job_get, job_list, JobManagerState};
use commands::onnx_manager::{
    onnx_cancel_download, onnx_download_and_install, onnx_fetch_release_catalog,
    onnx_install_from_file, OnnxDownloadState,
};
use commands::pathology::{
    case_add_ancillary_test, case_add_block, case_add_clinical_lab_result, case_add_consultation,
    case_add_cytology_assessment, case_add_molecular_result, case_add_observation,
    case_add_qc_review, case_add_slide, case_add_specimen, case_archive, case_attach_image_ref,
    case_create, case_evaluate_and_save_ihc, case_export_consultation_package,
    case_export_fhir_bundle, case_export_report_markdown, case_get, case_link_roi_ref, case_list,
    case_record_ai_run, case_save_report_draft, case_transition_report_status,
    case_update_ancillary_status, case_update_meta, pathology_add_local_knowledge_doc,
    pathology_get_ai_registry, pathology_get_knowledge_sources, pathology_get_synoptic_templates,
    pathology_list_local_knowledge_docs, pathology_search_knowledge, PathologyState,
};
use commands::project::{
    project_add_image, project_close, project_create, project_get_current, project_open,
    project_save, ProjectState,
};
use commands::registration::{
    reg_apply_transform, reg_compute_difference, reg_estimate_affine, reg_evaluate_metrics,
    reg_run_alignment_files, reg_save_aligned_image,
};
use commands::roi::{
    roi_add, roi_boolean_operation, roi_clear, roi_delete, roi_export_geojson,
    roi_import_geojson, roi_list, roi_load_from_file, roi_measure, roi_measure_with_image,
    roi_redo, roi_save_to_file, roi_undo, roi_update, RoiState,
};
use commands::scientific_image::{
    sci_image_close_asset, sci_image_get_asset, sci_image_get_histogram, sci_image_get_pixel,
    sci_image_list_assets, sci_image_open, sci_image_set_calibration, ScientificWorkspaceState,
};
use commands::session::{
    session_get, session_get_all, session_remove, session_set, session_set_batch,
};
use commands::settings::{
    app_get_diagnostics, app_settings_get, app_settings_set, settings_get, settings_remove,
    settings_set,
};
use commands::updater::{
    updater_cancel, updater_check, updater_download, updater_get_state,
    updater_install_and_relaunch, updater_open_installer_folder, updater_pause, AppUpdaterState,
};
use commands::skeleton::{
    morph_watershed_analyze_file, skel_analyze_file, skel_analyze_graph, skel_thin_mask,
};
use commands::spatial_analysis::{
    spatial_biostats_compare, spatial_coloc_analyze_files, spatial_colocalization_analyze, spatial_colocalization_pdm,
    spatial_directionality_analyze, spatial_directionality_analyze_file,
    spatial_load_image_preview,
};
use commands::workflow::{
    workflow_clear_pipeline, workflow_generate_html_report, workflow_generate_report,
    workflow_get_pipeline, workflow_record_step, workflow_save_text_file, WorkflowState,
};
use commands::workspace::{list_directory, read_image_base64};
use commands::wsi::{
    wsi_clear_cache, wsi_close_slide, wsi_compute_visible_tiles, wsi_get_cache_stats,
    wsi_get_slide_info, wsi_get_thumbnail, wsi_get_tile, wsi_open_slide, wsi_read_region, WsiState,
};

use llm::config::AppConfig as LlmAppConfig;
use llm::hardware;
use llm::huggingface;
use llm::models;
use llm::runtime;
use llm::server;
use llm::web_server;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tauri::Emitter;
use tauri::Manager;

// ── LLM App State ─────────────────────────────────────────────────────────────

pub struct LlmWebServerHandle {
    pub handle: Option<tokio::task::JoinHandle<()>>,
    pub port: u16,
    pub state: Option<Arc<web_server::WebServerState>>,
}

#[derive(Clone)]
pub struct SavedDownloadMeta {
    pub repo_id: String,
    pub download_url: String,
    pub size_bytes: u64,
    pub split_parts: Option<Vec<huggingface::HfFilePart>>,
    pub companion_model: Option<String>,
}

pub struct LlmAppState {
    pub config: Mutex<LlmAppConfig>,
    pub server: server::SharedServerState,
    pub http_client: reqwest::Client,
    pub downloads: Mutex<HashMap<String, bool>>,
    pub download_meta: Mutex<HashMap<String, SavedDownloadMeta>>,
    pub web_server: Mutex<Option<LlmWebServerHandle>>,
}

pub struct OpenWebUIState {
    pub manager: tokio::sync::Mutex<open_webui::OpenWebUIManager>,
    pub pause_flag: std::sync::Arc<std::sync::atomic::AtomicBool>,
}

// ── LLM Tauri Commands ──────────────────────────────────────────────────────

#[tauri::command]
async fn llm_get_lan_ip() -> Result<String, String> {
    let output = tokio::process::Command::new("powershell")
        .args([
            "-NoProfile", "-Command",
            "Get-NetIPAddress -AddressFamily IPv4 | \
             Where-Object { $_.IPAddress -ne '127.0.0.1' -and $_.PrefixOrigin -ne 'WellKnown' } | \
             ForEach-Object { $adapter = Get-NetAdapter -InterfaceIndex $_.InterfaceIndex -ErrorAction SilentlyContinue; \
               if ($adapter -and $adapter.Status -eq 'Up' -and $adapter.Virtual -eq $false) { \
                 $_.IPAddress \
               } \
             }"
        ])
        .output()
        .await
        .map_err(|e| format!("Failed to run PowerShell: {}", e))?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    let ips: Vec<&str> = stdout
        .lines()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty())
        .collect();

    if let Some(ip) = ips.iter().find(|ip| ip.starts_with("192.168.")) {
        return Ok(ip.to_string());
    }
    if let Some(ip) = ips.iter().find(|ip| ip.starts_with("10.")) {
        return Ok(ip.to_string());
    }
    if let Some(ip) = ips.first() {
        return Ok(ip.to_string());
    }
    local_ip_address::local_ip()
        .map(|ip| ip.to_string())
        .map_err(|e| format!("Failed to detect LAN IP: {}", e))
}

#[tauri::command]
async fn llm_get_system_info(
    _state: tauri::State<'_, LlmAppState>,
) -> Result<hardware::SystemInfo, String> {
    hardware::get_system_info().map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_suggest_model_config(
    model_size_mb: u64,
    _state: tauri::State<'_, LlmAppState>,
) -> Result<hardware::SuggestedConfig, String> {
    let system = hardware::get_system_info().map_err(|e| e.to_string())?;
    Ok(hardware::suggest_config(model_size_mb, &system))
}

#[tauri::command]
async fn llm_get_runtime_info(
    state: tauri::State<'_, LlmAppState>,
) -> Result<runtime::RuntimeInfo, String> {
    let config = state.config.lock().unwrap().clone();
    runtime::get_runtime_info(&config).map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_check_latest_release(
    state: tauri::State<'_, LlmAppState>,
) -> Result<runtime::ReleaseInfo, String> {
    let system = hardware::get_system_info().map_err(|e| e.to_string())?;
    let available_ids: Vec<String> = system
        .available_backends
        .iter()
        .filter(|b| b.available)
        .map(|b| b.id.clone())
        .collect();
    runtime::fetch_latest_release(&state.http_client, &available_ids)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_download_runtime(
    app: tauri::AppHandle,
    asset_name: String,
    state: tauri::State<'_, LlmAppState>,
) -> Result<(), String> {
    let system = hardware::get_system_info().map_err(|e| e.to_string())?;
    let available_ids: Vec<String> = system
        .available_backends
        .iter()
        .filter(|b| b.available)
        .map(|b| b.id.clone())
        .collect();
    let release = runtime::fetch_latest_release(&state.http_client, &available_ids)
        .await
        .map_err(|e| e.to_string())?;
    let asset = release
        .available_assets
        .iter()
        .find(|a| a.name == asset_name)
        .cloned()
        .ok_or_else(|| format!("Asset '{}' not found", asset_name))?;
    let tag_name = release.tag_name.clone();
    state
        .downloads
        .lock()
        .unwrap()
        .insert("runtime".to_string(), false);
    let result =
        runtime::download_runtime(&state.http_client, &asset, &tag_name, move |progress| {
            let _ = app.emit("download_progress", &progress);
        })
        .await;
    state.downloads.lock().unwrap().remove("runtime");
    match result {
        Ok(downloaded) => {
            let mut config = state.config.lock().unwrap();
            runtime::register_downloaded_runtime(&mut config, downloaded)
                .map_err(|e| e.to_string())?;
            config.save().map_err(|e| e.to_string())
        }
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
async fn llm_set_custom_runtime(
    path: String,
    state: tauri::State<'_, LlmAppState>,
) -> Result<(), String> {
    let path = std::path::PathBuf::from(path);
    let mut config = state.config.lock().unwrap();
    runtime::set_custom_runtime(&path, &mut config).map_err(|e| e.to_string())?;
    config.save().map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_scan_custom_runtime(path: String) -> Result<runtime::ScanResult, String> {
    let path = std::path::PathBuf::from(path);
    runtime::scan_for_builds(&path).map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_add_all_custom_runtime_binaries(
    builds: Vec<runtime::CustomBuild>,
    state: tauri::State<'_, LlmAppState>,
) -> Result<(), String> {
    let mut config = state.config.lock().unwrap();
    let mut first_new_index = None;
    for build in builds {
        let binary_path = build.binary_path;
        if config
            .custom_runtimes
            .iter()
            .any(|c| c.binary_path == binary_path)
        {
            continue;
        }
        let index = config.custom_runtimes.len();
        if first_new_index.is_none() {
            first_new_index = Some(index);
        }
        config.custom_runtimes.push(llm::config::CustomRuntime {
            label: build.label,
            binary_path,
        });
    }
    if let Some(idx) = first_new_index {
        config.active_runtime = llm::config::ActiveRuntime::Custom { index: idx };
    }
    config.save().map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_set_custom_runtime_binary(
    binary_path: String,
    state: tauri::State<'_, LlmAppState>,
) -> Result<(), String> {
    let binary_path = std::path::PathBuf::from(binary_path);
    let mut config = state.config.lock().unwrap();
    let label = binary_path
        .parent()
        .and_then(|p| p.file_name())
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "Custom".to_string());
    let index = config.custom_runtimes.len();
    if let Some(existing) = config
        .custom_runtimes
        .iter()
        .position(|c| c.binary_path == binary_path)
    {
        config.active_runtime = llm::config::ActiveRuntime::Custom { index: existing };
    } else {
        config
            .custom_runtimes
            .push(llm::config::CustomRuntime { label, binary_path });
        config.active_runtime = llm::config::ActiveRuntime::Custom { index };
    }
    config.save().map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_set_active_runtime(
    runtime_type: String,
    id: usize,
    backend_id: Option<String>,
    state: tauri::State<'_, LlmAppState>,
) -> Result<(), String> {
    let mut config = state.config.lock().unwrap();
    config.active_runtime = match runtime_type.as_str() {
        "managed" => {
            let build = id as u32;
            let bid = backend_id.unwrap_or_default();
            llm::config::ActiveRuntime::Managed {
                build,
                backend_id: bid,
            }
        }
        "custom" => {
            if id >= config.custom_runtimes.len() {
                return Err("Invalid index".to_string());
            }
            llm::config::ActiveRuntime::Custom { index: id }
        }
        _ => return Err("Invalid runtime type".to_string()),
    };
    config.save().map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_delete_managed_runtime(
    build: u32,
    backend_id: Option<String>,
    state: tauri::State<'_, LlmAppState>,
) -> Result<(), String> {
    let mut config = state.config.lock().unwrap();
    runtime::delete_managed_runtime(build, &backend_id.unwrap_or_default(), &mut config)
        .map_err(|e| e.to_string())?;
    config.save().map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_remove_custom_runtime(
    index: usize,
    state: tauri::State<'_, LlmAppState>,
) -> Result<(), String> {
    let mut config = state.config.lock().unwrap();
    if index >= config.custom_runtimes.len() {
        return Err("Invalid index".to_string());
    }
    config.custom_runtimes.remove(index);
    config.save().map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_set_auto_delete_runtimes(
    enabled: bool,
    state: tauri::State<'_, LlmAppState>,
) -> Result<(), String> {
    let mut config = state.config.lock().unwrap();
    config.auto_delete_old_runtimes = enabled;
    config.save().map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_get_available_backends(
    _state: tauri::State<'_, LlmAppState>,
) -> Result<Vec<hardware::BackendInfo>, String> {
    let system = hardware::get_system_info().map_err(|e| e.to_string())?;
    Ok(system.available_backends)
}

#[tauri::command]
async fn llm_list_installed_models(
    state: tauri::State<'_, LlmAppState>,
) -> Result<Vec<models::ModelInfo>, String> {
    let config = state.config.lock().unwrap().clone();
    models::list_installed_models(&config).map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_get_recommended_models(
    state: tauri::State<'_, LlmAppState>,
) -> Result<Vec<models::RecommendedModel>, String> {
    let config = state.config.lock().unwrap().clone();
    models::get_recommended_models(&config).map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_get_known_owners(
    state: tauri::State<'_, LlmAppState>,
) -> Result<Vec<serde_json::Value>, String> {
    let config = state.config.lock().unwrap().clone();
    let effective = config.effective_owners();
    Ok(effective
        .iter()
        .map(|id| {
            let desc = huggingface::KNOWN_GGUF_OWNERS
                .iter()
                .find(|(k, _)| *k == id.as_str())
                .map(|(_, d)| *d)
                .unwrap_or("User-added source");
            serde_json::json!({ "id": id, "description": desc })
        })
        .collect())
}

#[tauri::command]
async fn llm_get_preferred_owners(
    state: tauri::State<'_, LlmAppState>,
) -> Result<Vec<String>, String> {
    Ok(state.config.lock().unwrap().effective_owners())
}

#[tauri::command]
async fn llm_set_preferred_owners(
    owners: Vec<String>,
    state: tauri::State<'_, LlmAppState>,
) -> Result<(), String> {
    let mut config = state.config.lock().unwrap();
    config.preferred_owners = owners;
    config.save().map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_validate_hf_owner(
    owner: String,
    state: tauri::State<'_, LlmAppState>,
) -> Result<bool, String> {
    huggingface::validate_hf_gguf_author(&state.http_client, &owner)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_search_hf_models(
    query: String,
    owner: Option<String>,
    state: tauri::State<'_, LlmAppState>,
) -> Result<Vec<huggingface::HfModel>, String> {
    huggingface::search_models(&state.http_client, &query, owner.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_get_hf_repo_files(
    repo_id: String,
    state: tauri::State<'_, LlmAppState>,
) -> Result<Vec<huggingface::HfFile>, String> {
    huggingface::get_repo_files(&state.http_client, &repo_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_download_model(
    app: tauri::AppHandle,
    repo_id: Option<String>,
    filename: String,
    download_url: Option<String>,
    size_bytes: u64,
    split_parts: Option<Vec<huggingface::HfFilePart>>,
    companion_model: Option<String>,
    state: tauri::State<'_, LlmAppState>,
) -> Result<String, String> {
    let config = state.config.lock().unwrap().clone();
    let cached_meta = state.download_meta.lock().unwrap().get(&filename).cloned();

    let resolved_repo_id = repo_id
        .filter(|s| !s.is_empty())
        .or_else(|| cached_meta.as_ref().map(|m| m.repo_id.clone()))
        .ok_or_else(|| {
            format!(
                "Cannot resume '{}': original repository metadata unavailable",
                filename
            )
        })?;
    let resolved_url = download_url
        .filter(|s| !s.is_empty())
        .or_else(|| cached_meta.as_ref().map(|m| m.download_url.clone()))
        .ok_or_else(|| {
            format!(
                "Cannot resume '{}': original download URL unavailable",
                filename
            )
        })?;
    let resolved_size = if size_bytes > 0 {
        size_bytes
    } else {
        cached_meta.as_ref().map(|m| m.size_bytes).unwrap_or(0)
    };
    let resolved_parts =
        split_parts.or_else(|| cached_meta.as_ref().and_then(|m| m.split_parts.clone()));
    let resolved_companion =
        companion_model.or_else(|| cached_meta.as_ref().and_then(|m| m.companion_model.clone()));

    state.download_meta.lock().unwrap().insert(
        filename.clone(),
        SavedDownloadMeta {
            repo_id: resolved_repo_id.clone(),
            download_url: resolved_url.clone(),
            size_bytes: resolved_size,
            split_parts: resolved_parts.clone(),
            companion_model: resolved_companion.clone(),
        },
    );

    let (is_split, parts) = match resolved_parts {
        Some(parts) if !parts.is_empty() => (true, parts),
        _ => (false, vec![]),
    };
    let is_mmproj = huggingface::is_mmproj_file(&filename);
    let save_filename = if is_mmproj {
        if let Some(ref model_name) = resolved_companion {
            models::prefixed_mmproj_filename(model_name, &filename)
        } else {
            filename.clone()
        }
    } else {
        filename.clone()
    };
    let file = huggingface::HfFile {
        filename: save_filename.clone(),
        size_bytes: resolved_size,
        quant: huggingface::extract_quant(&filename),
        download_url: resolved_url,
        is_split,
        split_parts: parts,
        is_mmproj,
    };
    state
        .downloads
        .lock()
        .unwrap()
        .insert(filename.clone(), false);
    let result = models::download_model(
        &state.http_client,
        &resolved_repo_id,
        &file,
        &config,
        move |progress| {
            let _ = app.emit("download_progress", &progress);
        },
    )
    .await;
    state.downloads.lock().unwrap().remove(&filename);
    if result.is_ok() {
        state.download_meta.lock().unwrap().remove(&filename);
    }
    result
        .map(|p| p.to_string_lossy().to_string())
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_delete_model(
    path: String,
    _state: tauri::State<'_, LlmAppState>,
) -> Result<(), String> {
    models::delete_model(&std::path::PathBuf::from(path)).map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_abort_download(
    filename: String,
    state: tauri::State<'_, LlmAppState>,
) -> Result<(), String> {
    let config = state.config.lock().unwrap().clone();
    models::abort_download(&filename, &config).map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_get_model_dirs(
    state: tauri::State<'_, LlmAppState>,
) -> Result<serde_json::Value, String> {
    let config = state.config.lock().unwrap().clone();
    let dirs: Vec<String> = config
        .all_model_dirs()
        .iter()
        .map(|p| p.to_string_lossy().to_string())
        .collect();
    let download_dir = config
        .models_dir()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();
    Ok(serde_json::json!({ "dirs": dirs, "download_dir": download_dir }))
}

#[tauri::command]
async fn llm_add_model_dir(
    path: String,
    state: tauri::State<'_, LlmAppState>,
) -> Result<(), String> {
    let path = std::path::PathBuf::from(&path);
    if !path.exists() {
        return Err(format!("Directory does not exist: {}", path.display()));
    }
    let mut config = state.config.lock().unwrap();
    if !config.model_dirs.contains(&path) {
        config.model_dirs.push(path);
    }
    config.save().map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_remove_model_dir(
    path: String,
    state: tauri::State<'_, LlmAppState>,
) -> Result<(), String> {
    let path = std::path::PathBuf::from(&path);
    let mut config = state.config.lock().unwrap();
    config.model_dirs.retain(|p| p != &path);
    config.save().map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_set_download_dir(
    path: String,
    state: tauri::State<'_, LlmAppState>,
) -> Result<(), String> {
    let path = std::path::PathBuf::from(&path);
    if !path.exists() {
        std::fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    }
    let mut config = state.config.lock().unwrap();
    if !config.model_dirs.contains(&path) {
        config.model_dirs.push(path.clone());
    }
    config.download_dir = Some(path);
    config.save().map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_start_server(
    app: tauri::AppHandle,
    mut config: server::ServerConfig,
    state: tauri::State<'_, LlmAppState>,
) -> Result<(), String> {
    let app_config = state.config.lock().unwrap().clone();
    let runtime_info = runtime::get_runtime_info(&app_config).map_err(|e| e.to_string())?;
    let server_binary = runtime_info
        .server_binary
        .ok_or_else(|| "Runtime not installed".to_string())?;
    let server_state = state.server.clone();
    server::migrate_extra_params(&mut config.extra_params);
    server::start_server(&server_binary, &config, server_state, move |line| {
        let _ = app.emit("server_log", &line);
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_stop_server(state: tauri::State<'_, LlmAppState>) -> Result<(), String> {
    server::stop_server(&state.server)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_get_server_status(
    state: tauri::State<'_, LlmAppState>,
) -> Result<server::ServerStatus, String> {
    Ok(state.server.lock().unwrap().status.clone())
}

#[tauri::command]
async fn llm_get_server_logs(state: tauri::State<'_, LlmAppState>) -> Result<Vec<String>, String> {
    Ok(state.server.lock().unwrap().log_lines.clone())
}

#[tauri::command]
async fn llm_suggest_server_config(
    model_path: String,
    model_size_mb: u64,
    _state: tauri::State<'_, LlmAppState>,
) -> Result<server::ServerConfig, String> {
    let system = hardware::get_system_info().map_err(|e| e.to_string())?;
    Ok(server::suggest_server_config(
        &model_path,
        model_size_mb,
        &system,
    ))
}

#[tauri::command]
async fn llm_open_chat_window(app: tauri::AppHandle, port: u16) -> Result<(), String> {
    use tauri::WebviewWindowBuilder;
    let url = format!("http://127.0.0.1:{}", port);
    let webview_url =
        tauri::WebviewUrl::External(url.parse().map_err(|e: url::ParseError| e.to_string())?);
    if let Some(win) = app.get_webview_window("chat") {
        win.show().map_err(|e| e.to_string())?;
        win.set_focus().map_err(|e| e.to_string())?;
        return Ok(());
    }
    WebviewWindowBuilder::new(&app, "chat", webview_url)
        .title("Chat")
        .inner_size(960.0, 760.0)
        .min_inner_size(640.0, 480.0)
        .resizable(true)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn llm_get_config(state: tauri::State<'_, LlmAppState>) -> Result<LlmAppConfig, String> {
    Ok(state.config.lock().unwrap().clone())
}

#[tauri::command]
async fn llm_toggle_favorite_model(
    model_id: String,
    state: tauri::State<'_, LlmAppState>,
) -> Result<(), String> {
    let mut config = state.config.lock().unwrap();
    if let Some(pos) = config.favorite_models.iter().position(|id| id == &model_id) {
        config.favorite_models.remove(pos);
    } else {
        config.favorite_models.push(model_id);
    }
    config.save().map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_set_selected_model(
    model_path: Option<String>,
    state: tauri::State<'_, LlmAppState>,
) -> Result<(), String> {
    let mut config = state.config.lock().unwrap();
    config.selected_model = model_path;
    config.save().map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_list_server_presets() -> Result<Vec<String>, String> {
    let dir = LlmAppConfig::presets_dir().map_err(|e| e.to_string())?;
    if !dir.exists() {
        return Ok(vec![]);
    }
    let mut names = Vec::new();
    for entry in std::fs::read_dir(&dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) == Some("json") {
            if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
                names.push(stem.to_string());
            }
        }
    }
    names.sort();
    Ok(names)
}

#[tauri::command]
async fn llm_save_server_preset(name: String, config: server::ServerConfig) -> Result<(), String> {
    let dir = LlmAppConfig::presets_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(format!("{}.json", name));
    let content = serde_json::to_string_pretty(&config).map_err(|e| e.to_string())?;
    std::fs::write(path, content).map_err(|e| e.to_string())
}

#[tauri::command]
async fn llm_load_server_preset(name: String) -> Result<server::ServerConfig, String> {
    let dir = LlmAppConfig::presets_dir().map_err(|e| e.to_string())?;
    let path = dir.join(format!("{}.json", name));
    let content = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let mut config: server::ServerConfig =
        serde_json::from_str(&content).map_err(|e| e.to_string())?;
    server::migrate_extra_params(&mut config.extra_params);
    Ok(config)
}

#[tauri::command]
async fn llm_delete_server_preset(name: String) -> Result<(), String> {
    let dir = LlmAppConfig::presets_dir().map_err(|e| e.to_string())?;
    let path = dir.join(format!("{}.json", name));
    if path.exists() {
        std::fs::remove_file(&path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn llm_get_model_preset(
    model_path: String,
    state: tauri::State<'_, LlmAppState>,
) -> Result<Option<String>, String> {
    let config = state.config.lock().unwrap();
    Ok(config.model_presets.get(&model_path).cloned())
}

#[tauri::command]
async fn llm_set_model_preset(
    model_path: String,
    preset_name: String,
    state: tauri::State<'_, LlmAppState>,
) -> Result<(), String> {
    let mut config = state.config.lock().unwrap();
    if preset_name.trim().is_empty() {
        config.model_presets.remove(&model_path);
    } else {
        config.model_presets.insert(model_path, preset_name);
    }
    config.save().map_err(|e| e.to_string())
}

#[tauri::command]
async fn write_text_file(path: String, content: String) -> Result<(), String> {
    let target = std::path::PathBuf::from(&path);
    if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
    }
    std::fs::write(&target, content).map_err(|e| format!("Failed to write '{}': {}", path, e))
}

#[tauri::command]
async fn read_text_file(path: String) -> Result<String, String> {
    let target = std::path::PathBuf::from(&path);
    if !target.exists() {
        return Err(format!("File not found: {}", path));
    }
    let meta = std::fs::metadata(&target).map_err(|e| e.to_string())?;
    if meta.len() > 25 * 1024 * 1024 {
        return Err("File exceeds 25 MB text read limit".to_string());
    }
    std::fs::read_to_string(&target).map_err(|e| format!("Failed to read '{}': {}", path, e))
}

#[tauri::command]
async fn llm_start_web_server(
    port: u16,
    state: tauri::State<'_, LlmAppState>,
) -> Result<u16, String> {
    {
        let ws = state.web_server.lock().unwrap();
        if ws.is_some() {
            return Err("Already running".to_string());
        }
    }
    let data_dir = dirs::data_dir()
        .ok_or("Cannot find data directory")?
        .join("tissueai")
        .join("llm");
    let llama_port = {
        let ss = state.server.lock().unwrap();
        match &ss.status {
            server::ServerStatus::Running { port, .. } => *port,
            _ => 8081,
        }
    };
    let config = web_server::WebServerConfig {
        port,
        llama_server_port: llama_port,
        data_dir,
        bind_to_lan: false,
    };
    let (handle, actual_port, server_state) = web_server::start_web_server(config)
        .await
        .map_err(|e| e.to_string())?;
    {
        let mut ws = state.web_server.lock().unwrap();
        *ws = Some(LlmWebServerHandle {
            handle: Some(handle),
            port: actual_port,
            state: Some(server_state),
        });
    }
    Ok(actual_port)
}

#[tauri::command]
async fn llm_stop_web_server(state: tauri::State<'_, LlmAppState>) -> Result<(), String> {
    let handle = {
        let mut ws = state.web_server.lock().unwrap();
        ws.take()
    };
    if let Some(mut h) = handle {
        h.handle.take();
    }
    Ok(())
}

#[tauri::command]
async fn llm_get_web_server_status(
    state: tauri::State<'_, LlmAppState>,
) -> Result<serde_json::Value, String> {
    let ws = state.web_server.lock().unwrap();
    match ws.as_ref() {
        Some(h) => Ok(serde_json::json!({ "running": true, "port": h.port })),
        None => Ok(serde_json::json!({ "running": false, "port": null })),
    }
}

#[tauri::command]
async fn llm_get_monitoring_stats(
    state: tauri::State<'_, LlmAppState>,
) -> Result<serde_json::Value, String> {
    let ws_state = {
        let ws = state.web_server.lock().unwrap();
        ws.as_ref().and_then(|h| h.state.clone())
    };
    let Some(ws_state) = ws_state else {
        return Ok(serde_json::json!({
            "total_users": 0,
            "active_users": 0,
            "total_sessions": 0,
            "total_messages": 0,
            "online_now": 0,
            "total_tokens": 0,
            "total_images": 0,
            "avg_response_time": 0.0,
            "messages_last_hour": 0,
            "messages_last_24h": 0
        }));
    };
    let sessions = ws_state.sessions.read().await;
    let activity = ws_state.user_activity.read().await;
    let active = ws_state.active_connections.read().await;
    let total_sessions = sessions.len();
    let total_messages: usize = sessions.values().map(|s| s.messages.len()).sum();
    let active_users: usize = activity.values().filter(|a| a.is_active).count();
    let total_tokens: u64 = activity.values().map(|a| a.total_tokens).sum();
    let total_images: u64 = activity.values().map(|a| a.total_images).sum();
    let total_rt: u64 = activity.values().map(|a| a.total_response_time_ms).sum();
    let total_resp: u64 = activity.values().map(|a| a.response_count).sum();
    let avg_response_time = if total_resp > 0 {
        total_rt as f64 / total_resp as f64
    } else {
        0.0
    };

    let now = chrono::Utc::now();
    let one_hour_ago = now - chrono::Duration::hours(1);
    let one_day_ago = now - chrono::Duration::hours(24);
    let mut messages_last_hour = 0usize;
    let mut messages_last_24h = 0usize;
    for session in sessions.values() {
        for msg in &session.messages {
            if let Some(ref ts) = msg.timestamp {
                if let Ok(dt) = ts.parse::<chrono::DateTime<chrono::Utc>>() {
                    if dt > one_hour_ago {
                        messages_last_hour += 1;
                    }
                    if dt > one_day_ago {
                        messages_last_24h += 1;
                    }
                }
            }
        }
    }

    Ok(serde_json::json!({
        "total_users": activity.len(),
        "active_users": active_users,
        "total_sessions": total_sessions,
        "total_messages": total_messages,
        "online_now": active.len(),
        "total_tokens": total_tokens,
        "total_images": total_images,
        "avg_response_time": avg_response_time,
        "messages_last_hour": messages_last_hour,
        "messages_last_24h": messages_last_24h
    }))
}

#[tauri::command]
async fn llm_get_all_users(
    state: tauri::State<'_, LlmAppState>,
) -> Result<serde_json::Value, String> {
    let ws_state = {
        let ws = state.web_server.lock().unwrap();
        ws.as_ref().and_then(|h| h.state.clone())
    };
    let Some(ws_state) = ws_state else {
        return Ok(serde_json::json!([]));
    };
    let activity = ws_state.user_activity.read().await;
    let active = ws_state.active_connections.read().await;
    let mut users: Vec<web_server::UserActivity> = activity.values().cloned().collect();
    for user in &mut users {
        user.is_active = active.contains_key(&user.user_id);
    }
    users.sort_by(|a, b| b.last_seen.cmp(&a.last_seen));
    Ok(serde_json::json!(users))
}

#[tauri::command]
async fn llm_get_activity_log(
    state: tauri::State<'_, LlmAppState>,
) -> Result<serde_json::Value, String> {
    let ws_state = {
        let ws = state.web_server.lock().unwrap();
        ws.as_ref().and_then(|h| h.state.clone())
    };
    let Some(ws_state) = ws_state else {
        return Ok(serde_json::json!([]));
    };
    let log = ws_state.activity_log.read().await;
    let recent: Vec<_> = log.iter().rev().take(200).cloned().collect();
    Ok(serde_json::json!(recent))
}

#[tauri::command]
async fn llm_get_hourly_activity(
    state: tauri::State<'_, LlmAppState>,
) -> Result<serde_json::Value, String> {
    let ws_state = {
        let ws = state.web_server.lock().unwrap();
        ws.as_ref().and_then(|h| h.state.clone())
    };
    let Some(ws_state) = ws_state else {
        return Ok(serde_json::json!([]));
    };
    let hourly = ws_state.hourly_activity.read().await;
    Ok(serde_json::json!(*hourly))
}

#[tauri::command]
async fn llm_get_token_usage_over_time(
    state: tauri::State<'_, LlmAppState>,
) -> Result<serde_json::Value, String> {
    let ws_state = {
        let ws = state.web_server.lock().unwrap();
        ws.as_ref().and_then(|h| h.state.clone())
    };
    let Some(ws_state) = ws_state else {
        return Ok(serde_json::json!([]));
    };
    let sessions = ws_state.sessions.read().await;
    let mut by_date: std::collections::BTreeMap<String, (u64, u64)> =
        std::collections::BTreeMap::new();
    for session in sessions.values() {
        for msg in &session.messages {
            let date = msg
                .timestamp
                .as_deref()
                .and_then(|ts| ts.get(0..10))
                .unwrap_or(&session.created_at[..10.min(session.created_at.len())])
                .to_string();
            let toks = msg
                .tokens
                .unwrap_or_else(|| (msg.content.len() as u64 + 3) / 4);
            let entry = by_date.entry(date).or_insert((0, 0));
            if msg.role == "user" {
                entry.0 += toks;
            } else {
                entry.1 += toks;
            }
        }
    }
    let out: Vec<serde_json::Value> = by_date
        .into_iter()
        .map(|(date, (input_tokens, output_tokens))| {
            serde_json::json!({
                "date": date,
                "input_tokens": input_tokens,
                "output_tokens": output_tokens,
                "total_tokens": input_tokens + output_tokens
            })
        })
        .collect();
    Ok(serde_json::json!(out))
}

#[tauri::command]
async fn llm_get_model_usage(
    state: tauri::State<'_, LlmAppState>,
) -> Result<serde_json::Value, String> {
    let ws_state = {
        let ws = state.web_server.lock().unwrap();
        ws.as_ref().and_then(|h| h.state.clone())
    };
    let Some(ws_state) = ws_state else {
        return Ok(serde_json::json!({ "models": [] }));
    };
    let sessions = ws_state.sessions.read().await;
    let mut by_model: HashMap<String, (u64, u64)> = HashMap::new();
    for session in sessions.values() {
        for msg in &session.messages {
            if let Some(ref model) = msg.model {
                let toks = msg
                    .tokens
                    .unwrap_or_else(|| (msg.content.len() as u64 + 3) / 4);
                let entry = by_model.entry(model.clone()).or_insert((0, 0));
                entry.0 += 1;
                entry.1 += toks;
            }
        }
    }
    let mut models: Vec<serde_json::Value> = by_model
        .into_iter()
        .map(|(model, (messages, tokens))| {
            serde_json::json!({ "model": model, "messages": messages, "tokens": tokens })
        })
        .collect();
    models.sort_by(|a, b| {
        b["tokens"]
            .as_u64()
            .unwrap_or(0)
            .cmp(&a["tokens"].as_u64().unwrap_or(0))
    });
    Ok(serde_json::json!({ "models": models }))
}

#[tauri::command]
async fn llm_get_error_log(
    state: tauri::State<'_, LlmAppState>,
) -> Result<serde_json::Value, String> {
    let ws_state = {
        let ws = state.web_server.lock().unwrap();
        ws.as_ref().and_then(|h| h.state.clone())
    };
    let Some(ws_state) = ws_state else {
        return Ok(serde_json::json!([]));
    };
    let errors = ws_state.error_log.read().await;
    let recent: Vec<_> = errors.iter().rev().take(100).cloned().collect();
    Ok(serde_json::json!(recent))
}

#[tauri::command]
async fn llm_get_user_details(
    user_id: String,
    state: tauri::State<'_, LlmAppState>,
) -> Result<serde_json::Value, String> {
    let ws_state = {
        let ws = state.web_server.lock().unwrap();
        ws.as_ref()
            .and_then(|h| h.state.clone())
            .ok_or("Web server not running")?
    };
    let activity = ws_state.user_activity.read().await;
    let active = ws_state.active_connections.read().await;
    let sessions = ws_state.sessions.read().await;
    let user = activity.get(&user_id).ok_or("User not found")?;
    let mut user_sessions: Vec<&web_server::ChatSession> =
        sessions.values().filter(|s| s.user_id == user_id).collect();
    user_sessions.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    let mut user_messages = 0u64;
    let mut assistant_messages = 0u64;
    let session_summaries: Vec<serde_json::Value> = user_sessions
        .iter()
        .map(|s| {
            for m in &s.messages {
                if m.role == "user" {
                    user_messages += 1;
                } else {
                    assistant_messages += 1;
                }
            }
            serde_json::json!({
                "id": s.id,
                "title": s.title,
                "message_count": s.messages.len(),
                "created_at": s.created_at,
                "updated_at": s.updated_at
            })
        })
        .collect();
    Ok(serde_json::json!({
        "user_id": user.user_id,
        "ip_address": user.ip_address,
        "first_seen": user.first_seen,
        "last_seen": user.last_seen,
        "total_messages": user.total_messages,
        "total_sessions": user.total_sessions,
        "is_active": active.contains_key(&user.user_id),
        "total_tokens": user.total_tokens,
        "total_input_tokens": user.total_input_tokens,
        "total_output_tokens": user.total_output_tokens,
        "total_images": user.total_images,
        "avg_response_time_ms": user.avg_response_time_ms,
        "user_messages": user_messages,
        "assistant_messages": assistant_messages,
        "sessions": session_summaries
    }))
}

#[tauri::command]
async fn llm_get_session_messages(
    session_id: String,
    state: tauri::State<'_, LlmAppState>,
) -> Result<serde_json::Value, String> {
    let ws_state = {
        let ws = state.web_server.lock().unwrap();
        ws.as_ref()
            .and_then(|h| h.state.clone())
            .ok_or("Web server not running")?
    };
    let sessions = ws_state.sessions.read().await;
    let session = sessions.get(&session_id).ok_or("Session not found")?;
    Ok(serde_json::json!(session.messages))
}

#[tauri::command]
async fn llm_admin_delete_user(
    user_id: String,
    state: tauri::State<'_, LlmAppState>,
) -> Result<(), String> {
    let ws_state = {
        let ws = state.web_server.lock().unwrap();
        ws.as_ref()
            .and_then(|h| h.state.clone())
            .ok_or("Web server not running")?
    };
    let mut sessions = ws_state.sessions.write().await;
    let to_remove: Vec<_> = sessions
        .keys()
        .filter(|k| sessions.get(*k).map(|s| s.user_id.as_str()) == Some(user_id.as_str()))
        .cloned()
        .collect();
    for key in to_remove {
        sessions.remove(&key);
    }
    let _ = web_server::save_sessions(&ws_state.config.data_dir, &sessions);
    drop(sessions);

    let mut activity = ws_state.user_activity.write().await;
    activity.remove(&user_id);
    let _ = web_server::save_user_activity(&ws_state.config.data_dir, &activity);
    drop(activity);

    ws_state.active_connections.write().await.remove(&user_id);
    ws_state
        .active_connection_times
        .write()
        .await
        .remove(&user_id);
    Ok(())
}

#[tauri::command]
async fn llm_admin_delete_session(
    session_id: String,
    state: tauri::State<'_, LlmAppState>,
) -> Result<(), String> {
    let ws_state = {
        let ws = state.web_server.lock().unwrap();
        ws.as_ref()
            .and_then(|h| h.state.clone())
            .ok_or("Web server not running")?
    };
    let mut sessions = ws_state.sessions.write().await;
    if sessions.remove(&session_id).is_some() {
        let _ = web_server::save_sessions(&ws_state.config.data_dir, &sessions);
        Ok(())
    } else {
        Err("Session not found".to_string())
    }
}

#[tauri::command]
async fn llm_get_server_metrics(
    _state: tauri::State<'_, LlmAppState>,
) -> Result<serde_json::Value, String> {
    let mut sys = sysinfo::System::new_all();
    sys.refresh_memory();
    let total_memory = sys.total_memory() / 1024 / 1024;
    let used_memory = sys.used_memory() / 1024 / 1024;
    let memory_usage = if total_memory > 0 {
        (used_memory as f64 / total_memory as f64) * 100.0
    } else {
        0.0
    };
    sys.refresh_cpu_all();
    tokio::time::sleep(std::time::Duration::from_millis(250)).await;
    sys.refresh_cpu_all();
    let cpu_usage = sys.global_cpu_usage() as f64;
    let process_count = sys.processes().len();
    Ok(serde_json::json!({
        "cpu_usage": cpu_usage,
        "memory_usage": memory_usage,
        "total_memory_mb": total_memory,
        "used_memory_mb": used_memory,
        "process_count": process_count
    }))
}

// ── API Provider Commands ─────────────────────────────────────────────────────

#[tauri::command]
async fn llm_get_provider_presets() -> Result<Vec<llm::api_providers::ApiProviderPreset>, String> {
    Ok(llm::api_providers::get_provider_presets())
}

/// List stored providers. Real API keys live in the OS keyring (see
/// `provider_secrets`) and are never sent back to the webview: providers with
/// a stored key are returned with the [`llm::api_providers::KEY_MASK`]
/// sentinel so the UI can show "key set" without ever seeing the secret.
#[tauri::command]
async fn llm_get_api_providers() -> Result<llm::api_providers::ApiProvidersConfig, String> {
    let mut config = llm::api_providers::ApiProvidersConfig::load();
    for provider in config.providers.iter_mut() {
        let id = provider.id.clone();
        let keys = tauri::async_runtime::spawn_blocking(move || {
            llm::provider_secrets::load_provider_keys(&id)
        })
        .await
        .unwrap_or_default();
        provider.api_key = if keys.is_empty() {
            String::new()
        } else {
            llm::api_providers::KEY_MASK.to_string()
        };
        provider.api_keys.clear();
    }
    Ok(config)
}

/// Save a provider. The real key (when supplied) is moved into the OS keyring
/// first; only the non-secret config is persisted to `api_providers.json`. A
/// masked/empty key means "keep the stored key" and leaves the keyring entry
/// untouched.
#[tauri::command]
async fn llm_save_api_provider(
    provider: llm::api_providers::ApiProviderConfig,
) -> Result<(), String> {
    let mut provider = provider;
    let id = provider.id.clone();

    let mut chain: Vec<String> = Vec::new();
    if !llm::api_providers::is_masked_or_empty(&provider.api_key) {
        chain.push(provider.api_key.clone());
    }
    for key in &provider.api_keys {
        if !llm::api_providers::is_masked_or_empty(key) && !chain.contains(key) {
            chain.push(key.clone());
        }
    }

    if !chain.is_empty() {
        tauri::async_runtime::spawn_blocking(move || {
            llm::provider_secrets::store_provider_keys(&id, &chain)
        })
        .await
        .map_err(|e| e.to_string())??;
    }

    // Never persist secrets to the settings file.
    provider.api_key.clear();
    provider.api_keys.clear();

    let mut config = llm::api_providers::ApiProvidersConfig::load();
    if let Some(existing) = config.providers.iter_mut().find(|p| p.id == provider.id) {
        *existing = provider;
    } else {
        config.providers.push(provider);
    }
    config.save()
}

/// Delete a provider config and its stored keyring secret. This is the
/// explicit user-facing removal path (unlike `unregister_provider_config`,
/// which is pure in-memory reconciliation and must not touch the keyring).
#[tauri::command]
async fn llm_delete_api_provider(provider_id: String) -> Result<(), String> {
    let mut config = llm::api_providers::ApiProvidersConfig::load();
    config.providers.retain(|p| p.id != provider_id);
    config.save()?;

    tauri::async_runtime::spawn_blocking(move || {
        llm::provider_secrets::delete_provider_keys(&provider_id)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(())
}

/// Resolve the real API key for a provider from the OS keyring. Returns `None`
/// when no key is stored. The frontend calls this to get the actual secret for
/// AI SDK model construction (the in-memory provider only carries KEY_MASK).
#[tauri::command]
async fn llm_resolve_api_key(provider_id: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let keys = llm::provider_secrets::load_provider_keys(&provider_id);
        Ok(keys.into_iter().next())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn llm_test_api_provider(
    state: tauri::State<'_, LlmAppState>,
    provider: llm::api_providers::ApiProviderConfig,
) -> Result<llm::api_providers::ApiTestResult, String> {
    Ok(llm::api_providers::test_api_provider(&provider, &state.http_client).await)
}

#[tauri::command]
async fn llm_send_api_chat(
    state: tauri::State<'_, LlmAppState>,
    req: llm::api_providers::ApiChatRequest,
) -> Result<llm::api_providers::ApiChatResponse, String> {
    let config = llm::api_providers::ApiProvidersConfig::load();
    llm::api_providers::send_api_chat(&req, &config, &state.http_client).await
}

/// Streaming chat: emits `llm-api-chat-stream` Tauri events with JSON payloads
/// `{ provider_id, model, type }` where `type` is `"delta"` (with `delta`),
/// `"done"` (with `finish_reason` + `usage`) or `"error"` (with `error`).
/// Keys come from the keyring chain and are retried on 401/403/429.
#[tauri::command]
async fn llm_send_api_chat_stream(
    app: tauri::AppHandle,
    state: tauri::State<'_, LlmAppState>,
    req: llm::api_providers::ApiChatRequest,
) -> Result<(), String> {
    use std::sync::{Arc, Mutex};

    let providers = llm::api_providers::ApiProvidersConfig::load();
    let provider = providers
        .providers
        .iter()
        .find(|p| p.id == req.provider_id || p.provider_id == req.provider_id)
        .ok_or_else(|| format!("Provider '{}' not found", req.provider_id))?
        .clone();

    let config = llm::api_providers::build_provider_config(&provider)?;

    let body = serde_json::json!({
        "model": req.model,
        "messages": req.messages,
        "temperature": req.temperature.unwrap_or(0.7),
        "max_tokens": req.max_tokens.unwrap_or(4096),
        "stream": true,
    });

    let provider_id = req.provider_id.clone();
    let model = Arc::new(Mutex::new(req.model.clone()));
    let usage = Arc::new(Mutex::new(serde_json::Value::Null));
    let finish_reason = Arc::new(Mutex::new(None::<String>));
    let mut sse = llm::converters::SseAccumulator::new();

    let emit_payload = |payload: serde_json::Value| {
        let _ = app.emit("llm-api-chat-stream", payload);
    };

    let process_sse_data = |data: &str| {
        let data = data.trim();
        if data.is_empty() || data == "[DONE]" {
            return;
        }
        let Ok(event) = serde_json::from_str::<serde_json::Value>(data) else {
            return;
        };
        if let Some(delta) = event["choices"][0]["delta"]["content"].as_str() {
            emit_payload(serde_json::json!({
                "provider_id": provider_id,
                "type": "delta",
                "delta": delta,
            }));
        }
        if let Some(m) = event["model"].as_str() {
            *model.lock().unwrap() = m.to_string();
        }
        if let Some(reason) = event["choices"][0]["finish_reason"].as_str() {
            *finish_reason.lock().unwrap() = Some(reason.to_string());
        }
        if event["usage"].is_object() {
            *usage.lock().unwrap() = event["usage"].clone();
        }
    };

    let result =
        llm::remote_chat::chat_completions_stream(&state.http_client, &config, &body, |chunk| {
            for ev in sse.push(&chunk) {
                process_sse_data(&ev.data);
            }
        })
        .await;

    if result.is_ok() {
        if let Some(ev) = sse.finish() {
            process_sse_data(&ev.data);
        }
    }

    if let Err(error) = result {
        emit_payload(serde_json::json!({
            "provider_id": provider_id,
            "type": "error",
            "error": error,
        }));
        return Ok(());
    }

    emit_payload(serde_json::json!({
        "provider_id": provider_id,
        "model": model.lock().unwrap().clone(),
        "type": "done",
        "finish_reason": finish_reason.lock().unwrap().clone().unwrap_or_else(|| "stop".into()),
        "usage": usage.lock().unwrap().clone(),
    }));
    Ok(())
}

// ── Open WebUI Commands ───────────────────────────────────────────────────────

#[tauri::command]
async fn llm_check_python(
    state: tauri::State<'_, OpenWebUIState>,
) -> Result<Option<String>, String> {
    state.manager.lock().await.check_python().await
}

#[tauri::command]
async fn llm_check_open_webui(state: tauri::State<'_, OpenWebUIState>) -> Result<bool, String> {
    state.manager.lock().await.check_open_webui().await
}

#[tauri::command]
async fn llm_install_full(
    app: tauri::AppHandle,
    version: Option<String>,
    download_url: Option<String>,
    state: tauri::State<'_, OpenWebUIState>,
) -> Result<(), String> {
    let mut mgr = state.manager.lock().await;
    if version.is_some() || download_url.is_some() {
        mgr.set_selected_version(version, download_url);
    }
    mgr.install_full(app).await
}

#[tauri::command]
async fn llm_start_open_webui(
    app: tauri::AppHandle,
    state: tauri::State<'_, OpenWebUIState>,
) -> Result<String, String> {
    state.manager.lock().await.start(app).await
}

#[tauri::command]
async fn llm_stop_open_webui(state: tauri::State<'_, OpenWebUIState>) -> Result<(), String> {
    state.manager.lock().await.stop().await
}

#[tauri::command]
async fn llm_get_open_webui_status(
    state: tauri::State<'_, OpenWebUIState>,
) -> Result<open_webui::OpenWebUIStatus, String> {
    Ok(state.manager.lock().await.get_status())
}

#[tauri::command]
async fn llm_get_open_webui_logs(
    state: tauri::State<'_, OpenWebUIState>,
) -> Result<Vec<String>, String> {
    Ok(state.manager.lock().await.get_logs())
}

#[tauri::command]
async fn llm_get_open_webui_disk_usage(
    state: tauri::State<'_, OpenWebUIState>,
) -> Result<open_webui::OpenWebUIDiskInfo, String> {
    Ok(state.manager.lock().await.get_disk_usage())
}

#[tauri::command]
async fn llm_uninstall_open_webui(
    app: tauri::AppHandle,
    state: tauri::State<'_, OpenWebUIState>,
) -> Result<(), String> {
    state.manager.lock().await.uninstall(app).await
}

#[tauri::command]
async fn llm_check_python_status(
    state: tauri::State<'_, OpenWebUIState>,
) -> Result<open_webui::PythonStatusInfo, String> {
    Ok(state.manager.lock().await.check_python_status().await)
}

#[tauri::command]
async fn llm_discover_python_versions(
    app: tauri::AppHandle,
    state: tauri::State<'_, OpenWebUIState>,
) -> Result<Vec<open_webui::PythonVersion>, String> {
    state
        .manager
        .lock()
        .await
        .discover_versions(Some(&app))
        .await
}

#[tauri::command]
async fn llm_detect_platform(
    app: tauri::AppHandle,
    state: tauri::State<'_, OpenWebUIState>,
) -> Result<open_webui::PlatformInfo, String> {
    state.manager.lock().await.detect_platform(&app).await
}

#[tauri::command]
async fn llm_validate_prereqs(
    app: tauri::AppHandle,
    state: tauri::State<'_, OpenWebUIState>,
) -> Result<Vec<open_webui::PrereqCheck>, String> {
    state
        .manager
        .lock()
        .await
        .validate_prerequisites(&app)
        .await
}

#[tauri::command]
async fn llm_pause_installation(state: tauri::State<'_, OpenWebUIState>) -> Result<(), String> {
    state
        .pause_flag
        .store(true, std::sync::atomic::Ordering::Relaxed);
    if let Ok(mut guard) = state.manager.try_lock() {
        let _ = guard.pause().await;
    }
    Ok(())
}

#[tauri::command]
async fn llm_resume_installation(
    app: tauri::AppHandle,
    state: tauri::State<'_, OpenWebUIState>,
) -> Result<(), String> {
    state
        .pause_flag
        .store(false, std::sync::atomic::Ordering::Relaxed);
    if let Ok(mut guard) = state.manager.try_lock() {
        let _ = guard.resume(app).await;
    }
    Ok(())
}

// ── Window Controls ──────────────────────────────────────────────────────────

#[tauri::command]
fn app_window_minimize(window: tauri::WebviewWindow) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
fn app_window_toggle_maximize(window: tauri::WebviewWindow) -> Result<(), String> {
    if window.is_maximized().unwrap_or(false) {
        window.unmaximize().map_err(|e| e.to_string())
    } else {
        window.maximize().map_err(|e| e.to_string())
    }
}

#[tauri::command]
fn app_window_close(window: tauri::WebviewWindow) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

pub fn run() {
    let llm_config = match LlmAppConfig::load() {
        Ok(c) => c,
        Err(_) => LlmAppConfig::default(),
    };
    let http_client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .expect("Failed to build HTTP client");

    let wsi_state = WsiState::default();
    if let Ok(app_cfg) = app_settings_get() {
        wsi_state
            .registry
            .cache()
            .set_max_megabytes(app_cfg.wsi_cache_size_mb);
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_http::init())
        .setup(|app| {
            let res_dir = app.path().resource_dir().ok();
            commands::detection::seed_bundled_models(res_dir.as_deref());
            let ver = app.package_info().version.to_string();
            commands::updater::cleanup_stale_update_dirs(&ver);
            Ok(())
        })
        .manage(DetectionState::new())
        .manage(AppUpdaterState::default())
        .manage(ColorAnalysisState::default())
        .manage(EditorState::default())
        .manage(MultiSlideState::new())
        .manage(SegmentationState::default())
        .manage(ScientificWorkspaceState::default())
        .manage(wsi_state)
        .manage(RoiState::default())
        .manage(ProjectState::default())
        .manage(PathologyState::default())
        .manage(OnnxDownloadState::default())
        .manage(JobManagerState::default())
        .manage(TrainableState::default())
        .manage(std::sync::Arc::new(dinov3::DinoV3State::default()))
        .manage(LlmAppState {
            config: Mutex::new(llm_config),
            server: server::new_server_state(),
            http_client,
            downloads: Mutex::new(HashMap::new()),
            download_meta: Mutex::new(HashMap::new()),
            web_server: Mutex::new(None),
        })
        .manage({
            let mgr = open_webui::OpenWebUIManager::new();
            let pause_flag = std::sync::Arc::clone(&mgr.pause_flag);
            OpenWebUIState {
                manager: tokio::sync::Mutex::new(mgr),
                pause_flag,
            }
        })
        .manage(llm::mcp::MCPState::new())
        .manage(llm::remote_providers::ProviderState::default())
        .manage(WorkflowState {
            manager: std::sync::Arc::new(workflow::WorkflowManager::new()),
        })
        .invoke_handler(tauri::generate_handler![
            // Scientific Image & Data Integrity (Phase 1)
            sci_image_open,
            sci_image_get_asset,
            sci_image_list_assets,
            sci_image_get_pixel,
            sci_image_set_calibration,
            sci_image_get_histogram,
            sci_image_close_asset,
            // WSI Engine & Pyramidal Tile Streaming (Phase 2)
            wsi_open_slide,
            wsi_get_slide_info,
            wsi_get_tile,
            wsi_get_thumbnail,
            wsi_compute_visible_tiles,
            wsi_read_region,
            wsi_close_slide,
            wsi_get_cache_stats,
            wsi_clear_cache,
            // ROI Manager & Quantitative Measurements (Phase 3)
            roi_add,
            roi_list,
            roi_update,
            roi_delete,
            roi_clear,
            roi_measure,
            roi_measure_with_image,
            roi_boolean_operation,
            roi_export_geojson,
            roi_import_geojson,
            roi_undo,
            roi_redo,
            roi_save_to_file,
            roi_load_from_file,
            // Project & Persistence (Phase 4 M4)
            project_create,
            project_open,
            project_save,
            project_close,
            project_get_current,
            project_add_image,
            // Histology & Stain Deconvolution (Phase 6 M6)
            histo_detect_tissue,
            histo_deconvolve,
            histo_extract_morphometry,
            histo_macenko_normalize,
            histo_score_nuclei_ihc,
            // Job Engine & Background Processing (Phase 8 M8)
            job_list,
            job_get,
            job_cancel,
            // Export & Scientific Interoperability (Phase 9 M9)
            export_rois_ome_xml,
            export_rois_csv,
            export_rois_tsv,
            // DINOv3 Visual Intelligence Engine
            dinov3_get_models_dir,
            dinov3_set_models_dir,
            dinov3_load_image_preview,
            dinov3_list_models,
            dinov3_load_model,
            dinov3_unload_model,
            dinov3_get_active_model,
            dinov3_extract_features,
            dinov3_similarity_search,
            dinov3_hover_similarity,
            dinov3_discover_tissue_regions,
            dinov3_index_image,
            dinov3_retrieve_similar,
            dinov3_clear_index,
            dinov3_explore_features,
            dinov3_wsi_similarity_search,
            dinov3_cache_stats,
            dinov3_clear_cache,
            dinov3_send_candidates_to_roi,
            // Image Processing & Scientific Filters (Phase 4)
            proc_apply_filter,
            proc_apply_adjustments,
            proc_distance_transform,
            proc_watershed_segmentation,
            proc_apply_threshold,
            // AI Segmentation & StarDist Polygonal Inference (Phase 5)
            ai_stardist_decode,
            ai_wsi_plan_tiles,
            ai_stardist_to_rois,
            // Multi-Image Registration & Alignment (Phase 6)
            reg_estimate_affine,
            reg_apply_transform,
            reg_evaluate_metrics,
            reg_compute_difference,
            reg_run_alignment_files,
            reg_save_aligned_image,
            // Spatial Analysis & Colocalization & Directionality (Phase 7)
            spatial_colocalization_analyze,
            spatial_colocalization_pdm,
            spatial_directionality_analyze,
            spatial_load_image_preview,
            spatial_coloc_analyze_files,
            spatial_biostats_compare,
            spatial_directionality_analyze_file,
            // Skeletonization, Watershed Morphometry & Branch Graph Analysis (Phase 8)
            skel_thin_mask,
            skel_analyze_graph,
            skel_analyze_file,
            morph_watershed_analyze_file,
            // Workflow Automation & Research Audit Trail (Phase 9)
            workflow_record_step,
            workflow_get_pipeline,
            workflow_clear_pipeline,
            workflow_generate_report,
            workflow_generate_html_report,
            workflow_save_text_file,
            // Detection
            get_models_directory,
            load_detection_model,
            inspect_detection_model,
            run_detection,
            run_detection_advanced,
            run_exemplar_detection,
            cancel_detection,
            updater_get_state,
            updater_check,
            updater_download,
            updater_pause,
            updater_cancel,
            updater_install_and_relaunch,
            updater_open_installer_folder,
            refilter_detection_results,
            load_detection_image_info,
            draw_bounding_boxes,
            export_annotated_image,
            get_detection_results,
            export_detection_csv,
            export_detection_formats,
            send_detections_to_rois,
            list_models_in_directory,
            read_file_bytes,
            // Color Analysis
            color_load_image,
            color_analyze_dominant,
            color_analyze_seed,
            color_deconvolve_stains,
            color_replace_clusters,
            color_apply_isolation,
            color_inpaint_clusters,
            color_inpaint_at_point,
            color_undo,
            color_redo,
            color_reset_to_original,
            color_inspect_pixel,
            color_count_objects,
            color_generate_heatmap,
            color_send_to_rois,
            color_export_report,
            color_export_image,
            color_compute_histogram,
            color_merge_clusters,
            color_cluster_mask,
            color_compare_rois,
            load_color_image,
            analyze_dominant_colors,
            analyze_region,
            analyze_with_seed_color,
            replace_color,
            remove_color,
            apply_isolation,
            undo_action,
            get_color_at_pixel,
            find_cluster_for_pixel,
            deconvolve_stains,
            find_objects_for_color,
            generate_heatmap,
            inpaint_artifact,
            inpaint_single_contour,
            get_image_as_base64,
            get_quantitative_results,
            export_color_csv,
            // Editor
            load_editor_image,
            get_editor_image_base64,
            get_pixel_color,
            flood_fill,
            crop_image,
            rotate_image,
            apply_scale_bar,
            editor_apply_scale_bar_base64,
            undo_editor,
            redo_editor,
            save_editor_image,
            update_image_from_canvas,
            get_image_dimensions,
            flip_image,
            rotate_90,
            resize_image,
            resize_canvas,
            resize_canvas_base64,
            editor_apply_filter,
            editor_analyze_stain_region,
            editor_send_roi_to_manager,
            create_new_canvas,
            get_system_fonts,
            // Workspace (agent folder browsing + image reading)
            list_directory,
            read_image_base64,
            // 3D Viewer
            save_scene,
            load_scene,
            save_binary_file,
            // MultiSlide
            run_batch_detection,
            cancel_batch_detection,
            scan_batch_folder,
            refilter_batch_slide,
            export_batch_csv,
            save_batch_export_file,
            get_batch_image_preview,
            get_batch_slide_info,
            batch_send_slide_to_rois,
            // Trainable
            cancel_trainable_training,
            get_trainable_training_status,
            check_python_ml_env,
            setup_python_ml_env,
            cancel_python_ml_setup,
            check_ultralytics_model_cached,
            download_ultralytics_model,
            import_external_dataset,
            train_ultralytics_model,
            predict_ultralytics_onnx,
            batch_update_labelme_class,
            magic_wand_polygon,
            get_feature_count,
            extract_features_from_image,
            train_segmentation_model,
            save_trained_model,
            load_trained_model,
            predict_with_model,
            predict_pixel_segmentation,
            export_yolo,
            export_pytorch,
            export_coco,
            train_yolox_model,
            predict_yolox,
            load_trainable_image,
            load_trainable_image_info,
            inspect_trainable_directory,
            inspect_trainable_model,
            list_trainable_models,
            delete_trainable_model,
            save_labelme_json,
            load_labelme_json,
            open_directory,
            get_label_file_path,
            check_label_exists,
            train_ssd_model,
            predict_ssd,
            trainable_send_to_rois,
            trainable_import_from_rois,
            // Segmentation - Cached & Advanced
            seg_load_image,
            seg_sample_hsv_at,
            seg_apply_auto_threshold,
            seg_apply_manual_threshold,
            seg_apply_morphology,
            seg_undo_mask,
            seg_redo_mask,
            seg_render_overlay,
            seg_pick_object_at,
            seg_remove_object,
            seg_smart_segment,
            seg_clear_mask,
            seg_find_edge_near_cached,
            seg_export_results,
            seg_export_manual_csv,
            seg_send_to_rois,
            seg_get_mask_rle,
            seg_restore_mask_rle,
            seg_reanalyze_current,
            seg_restore_project_masks,
            // Segmentation - Scale
            calculate_scale_calibration,
            get_calibration_grid_data,
            update_grid_settings,
            get_current_calibration,
            // Segmentation - Threshold
            apply_threshold,
            apply_auto_threshold,
            apply_morphology,
            re_analyze_mask,
            create_threshold_overlay,
            // Segmentation - Smart
            generate_contour,
            smooth_smart_mask,
            calculate_smart_area,
            colorize_smart_mask,
            // Segmentation - Manual
            calculate_polygon_area,
            calculate_measurement_distance,
            compute_sobel,
            find_edge_near,
            // Segmentation - Projects
            init_segmentation_projects,
            create_segmentation_project,
            save_segmentation_project,
            load_segmentation_project,
            list_segmentation_projects,
            delete_segmentation_project,
            export_threshold_csv,
            get_segmentation_data_path,
            // LLM - LAN
            llm_get_lan_ip,
            // LLM - Hardware
            llm_get_system_info,
            llm_suggest_model_config,
            // LLM - Runtime
            llm_get_runtime_info,
            llm_check_latest_release,
            llm_download_runtime,
            llm_set_custom_runtime,
            llm_scan_custom_runtime,
            llm_set_custom_runtime_binary,
            llm_add_all_custom_runtime_binaries,
            llm_set_active_runtime,
            llm_delete_managed_runtime,
            llm_remove_custom_runtime,
            llm_set_auto_delete_runtimes,
            llm_get_available_backends,
            // LLM - Models
            llm_list_installed_models,
            llm_get_recommended_models,
            llm_get_known_owners,
            llm_get_preferred_owners,
            llm_set_preferred_owners,
            llm_validate_hf_owner,
            llm_search_hf_models,
            llm_get_hf_repo_files,
            llm_download_model,
            llm_delete_model,
            llm_abort_download,
            llm_get_model_dirs,
            llm_add_model_dir,
            llm_remove_model_dir,
            llm_set_download_dir,
            // LLM - Server
            llm_start_server,
            llm_stop_server,
            llm_get_server_status,
            llm_get_server_logs,
            llm_suggest_server_config,
            llm_open_chat_window,
            // LLM - Config
            llm_get_config,
            llm_toggle_favorite_model,
            llm_set_selected_model,
            // LLM - Presets
            llm_list_server_presets,
            llm_save_server_preset,
            llm_load_server_preset,
            llm_delete_server_preset,
            llm_get_model_preset,
            llm_set_model_preset,
            // LLM - Web Server
            llm_start_web_server,
            llm_stop_web_server,
            llm_get_web_server_status,
            // LLM - Monitoring
            llm_get_monitoring_stats,
            llm_get_all_users,
            llm_get_activity_log,
            llm_get_hourly_activity,
            llm_get_token_usage_over_time,
            llm_get_model_usage,
            llm_get_error_log,
            llm_get_user_details,
            llm_get_session_messages,
            llm_admin_delete_user,
            llm_admin_delete_session,
            llm_get_server_metrics,
            write_text_file,
            read_text_file,
            // LLM - API Providers
            llm_get_provider_presets,
            llm_get_api_providers,
            llm_save_api_provider,
            llm_delete_api_provider,
            llm_resolve_api_key,
            llm_test_api_provider,
            llm_send_api_chat,
            llm_send_api_chat_stream,
            // LLM - Remote Providers (Jan backend)
            llm::remote_providers::register_provider_config,
            llm::remote_providers::unregister_provider_config,
            llm::remote_providers::delete_provider_keys,
            llm::remote_providers::get_provider_keys,
            llm::remote_providers::get_provider_config,
            llm::remote_providers::list_provider_configs,
            llm::provider_secrets::set_secret,
            llm::provider_secrets::get_secret,
            // LLM - Open WebUI
            llm_check_python,
            llm_check_open_webui,
            llm_install_full,
            llm_start_open_webui,
            llm_stop_open_webui,
            llm_get_open_webui_status,
            llm_get_open_webui_logs,
            llm_get_open_webui_disk_usage,
            llm_uninstall_open_webui,
            llm_check_python_status,
            llm_discover_python_versions,
            llm_detect_platform,
            llm_validate_prereqs,
            llm_pause_installation,
            llm_resume_installation,
            // MCP
            llm::mcp::mcp_update_config,
            llm::mcp::mcp_restart_servers,
            llm::mcp::mcp_get_server_summaries,
            llm::mcp::mcp_get_tools,
            llm::mcp::mcp_get_tools_for_servers,
            llm::mcp::mcp_call_tool,
            llm::mcp::mcp_activate_server,
            llm::mcp::mcp_deactivate_server,
            // Clipboard
            llm::clipboard::read_clipboard_image,
            llm::clipboard::read_clipboard_text,
            llm::clipboard::get_os_username,
            // Window Controls
            app_window_minimize,
            app_window_toggle_maximize,
            app_window_close,
            // App & Key-Value Settings
            settings_get,
            settings_set,
            settings_remove,
            app_settings_get,
            app_settings_set,
            app_get_diagnostics,
            // Crash-Safe Workspace Session Persistence
            session_get,
            session_set,
            session_set_batch,
            session_get_all,
            session_remove,
            // Pathologist Workstation (Phase 1)
            case_list,
            case_create,
            case_get,
            case_update_meta,
            case_archive,
            case_add_specimen,
            case_add_block,
            case_add_slide,
            case_attach_image_ref,
            case_add_observation,
            case_add_ancillary_test,
            case_update_ancillary_status,
            case_link_roi_ref,
            case_record_ai_run,
            case_save_report_draft,
            case_transition_report_status,
            pathology_get_knowledge_sources,
            pathology_get_ai_registry,
            // Pathologist Workstation (Phases 2-6)
            case_add_qc_review,
            case_evaluate_and_save_ihc,
            case_add_molecular_result,
            case_add_clinical_lab_result,
            case_add_cytology_assessment,
            case_add_consultation,
            case_export_fhir_bundle,
            case_export_report_markdown,
            case_export_consultation_package,
            pathology_get_synoptic_templates,
            pathology_list_local_knowledge_docs,
            pathology_add_local_knowledge_doc,
            pathology_search_knowledge,
            // Dynamic ONNX Model Installer & Release Downloader
            onnx_install_from_file,
            onnx_fetch_release_catalog,
            onnx_download_and_install,
            onnx_cancel_download,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| {
            if matches!(
                event,
                tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit
            ) {
                if let Some(roi_state) = app_handle.try_state::<RoiState>() {
                    roi_state.persist();
                }
                if let Some(proj_state) = app_handle.try_state::<ProjectState>() {
                    proj_state.persist_if_open();
                }
            }
        });
}
