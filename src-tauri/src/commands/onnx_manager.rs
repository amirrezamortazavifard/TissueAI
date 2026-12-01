use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use futures::StreamExt;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};

use crate::pathology::{build_ai_application_registry, compute_file_sha256, AiApplicationManifest};

pub const DEFAULT_ONNX_RELEASE_TAG: &str = "onnx-models-v1";
pub const GITHUB_REPO_SLUG: &str = "amirrezamortazavifard/TissueAI";

pub struct OnnxDownloadState {
    pub cancellations: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl Default for OnnxDownloadState {
    fn default() -> Self {
        Self {
            cancellations: Mutex::new(HashMap::new()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoteOnnxAsset {
    pub name: String,
    pub model_id: String,
    pub download_url: String,
    pub size_bytes: u64,
    pub updated_at: String,
    pub digest: Option<String>,
    pub release_tag: String,
    pub is_installed: bool,
    pub local_path: Option<String>,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OnnxDownloadProgressEvent {
    pub file_name: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percentage: f64,
    pub speed_bps: f64,
    pub status: String,
    pub error: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GhReleaseResponse {
    tag_name: String,
    assets: Vec<GhReleaseAsset>,
}

#[derive(Debug, Deserialize)]
struct GhReleaseAsset {
    name: String,
    size: u64,
    browser_download_url: String,
    updated_at: String,
    digest: Option<String>,
}

fn resolve_models_dir(target_dir: Option<String>) -> Result<PathBuf, String> {
    match target_dir.filter(|s| !s.trim().is_empty()) {
        Some(d) => Ok(PathBuf::from(d)),
        None => crate::commands::detection::get_models_directory().map(PathBuf::from),
    }
}

fn sanitize_onnx_filename(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty()
        || trimmed.contains("..")
        || trimmed.contains('/')
        || trimmed.contains('\\')
    {
        return Err("Invalid ONNX filename".to_string());
    }
    if !trimmed.to_lowercase().ends_with(".onnx") {
        return Err("Only .onnx model files are supported".to_string());
    }
    Ok(trimmed.to_string())
}

#[tauri::command]
pub async fn onnx_install_from_file(
    source_path: String,
    target_dir: Option<String>,
) -> Result<AiApplicationManifest, String> {
    let src = PathBuf::from(&source_path);
    if !src.exists() || !src.is_file() {
        return Err(format!("Source file does not exist: {}", source_path));
    }
    let fname = src
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "Invalid source filename".to_string())?;
    let safe_name = sanitize_onnx_filename(fname)?;

    let dest_dir = resolve_models_dir(target_dir)?;
    fs::create_dir_all(&dest_dir)
        .map_err(|e| format!("Failed to create models directory: {}", e))?;

    let dest_path = dest_dir.join(&safe_name);
    let tmp_path = dest_dir.join(format!("{}.tmp", safe_name));

    let bytes = fs::read(&src).map_err(|e| format!("Failed to read source ONNX file: {}", e))?;
    {
        let mut f = fs::File::create(&tmp_path)
            .map_err(|e| format!("Failed to create staging file: {}", e))?;
        f.write_all(&bytes)
            .map_err(|e| format!("Failed to write staging file: {}", e))?;
        f.sync_all()
            .map_err(|e| format!("Failed to sync staging file: {}", e))?;
    }
    fs::rename(&tmp_path, &dest_path)
        .map_err(|e| format!("Failed to finalize ONNX install: {}", e))?;

    let sha = compute_file_sha256(&dest_path);
    let registry = build_ai_application_registry(Some(&dest_dir));
    let model_id = safe_name.trim_end_matches(".onnx").to_string();
    if let Some(m) = registry.into_iter().find(|m| m.model_id == model_id) {
        return Ok(m);
    }

    Ok(AiApplicationManifest {
        model_id,
        display_name: safe_name,
        version: "local".into(),
        publisher: "Local User Model".into(),
        task_type: "detection".into(),
        status: "Installed".into(),
        regulatory_label: "Research Use Only (RUO)".into(),
        intended_use: "Locally installed ONNX model.".into(),
        non_intended_use: "Not validated for autonomous clinical diagnosis.".into(),
        supported_organs: vec!["Unspecified".into()],
        supported_stains: vec!["Unspecified".into()],
        input_format: "RGB image / tiled WSI".into(),
        runtime_requirements: "ONNX Runtime (CPU / DirectML)".into(),
        file_path: Some(dest_path.to_string_lossy().to_string()),
        sha256: sha,
        license: "User Provided".into(),
        limitations: "Requires pathologist verification.".into(),
    })
}

#[tauri::command]
pub async fn onnx_fetch_release_catalog(
    release_tag: Option<String>,
    models_dir: Option<String>,
) -> Result<Vec<RemoteOnnxAsset>, String> {
    let tag = release_tag
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_ONNX_RELEASE_TAG.to_string());
    let local_dir = resolve_models_dir(models_dir).ok();

    let url = format!(
        "https://api.github.com/repos/{}/releases/tags/{}",
        GITHUB_REPO_SLUG, tag
    );

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| format!("HTTP client error: {}", e))?;

    let resp = client
        .get(&url)
        .header("User-Agent", "TissueAI-Workstation")
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("Unable to reach GitHub Releases (offline?): {}", e))?;

    if !resp.status().is_success() {
        return Err(format!(
            "GitHub Release '{}' returned HTTP {}",
            tag,
            resp.status()
        ));
    }

    let release: GhReleaseResponse = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse GitHub Release JSON: {}", e))?;

    let mut out = Vec::new();
    for asset in release.assets {
        if !asset.name.to_lowercase().ends_with(".onnx") {
            continue;
        }
        let local_candidate = local_dir.as_ref().map(|d| d.join(&asset.name));
        let is_installed = local_candidate.as_ref().map(|p| p.exists()).unwrap_or(false);
        let local_path = if is_installed {
            local_candidate.map(|p| p.to_string_lossy().to_string())
        } else {
            None
        };
        let model_id = asset.name.trim_end_matches(".onnx").to_string();
        let description = if asset.name == "brain_cerebellum_purkinje_v1.onnx" {
            Some("Pre-trained cerebellum Purkinje cell detector (v1, RUO).".to_string())
        } else {
            Some(format!("ONNX model asset from release {}", release.tag_name))
        };

        out.push(RemoteOnnxAsset {
            name: asset.name,
            model_id,
            download_url: asset.browser_download_url,
            size_bytes: asset.size,
            updated_at: asset.updated_at,
            digest: asset.digest,
            release_tag: release.tag_name.clone(),
            is_installed,
            local_path,
            description,
        });
    }

    Ok(out)
}

#[tauri::command]
pub async fn onnx_download_and_install(
    app: AppHandle,
    download_url: String,
    file_name: String,
    target_dir: Option<String>,
    state: State<'_, OnnxDownloadState>,
) -> Result<String, String> {
    let safe_name = sanitize_onnx_filename(&file_name)?;
    if !download_url.starts_with("https://github.com/")
        && !download_url.starts_with("https://objects.githubusercontent.com/")
        && !download_url.starts_with("https://release-assets.githubusercontent.com/")
    {
        return Err("Download URL must be an official GitHub release asset URL.".to_string());
    }

    let dest_dir = resolve_models_dir(target_dir)?;
    fs::create_dir_all(&dest_dir)
        .map_err(|e| format!("Failed to create models directory: {}", e))?;

    let cancel_flag = Arc::new(AtomicBool::new(false));
    {
        let mut map = state.cancellations.lock().map_err(|e| e.to_string())?;
        map.insert(safe_name.clone(), cancel_flag.clone());
    }

    let part_path = dest_dir.join(format!("{}.part", safe_name));
    let dest_path = dest_dir.join(&safe_name);

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(600))
        .build()
        .map_err(|e| format!("HTTP client error: {}", e))?;

    let resp = client
        .get(&download_url)
        .header("User-Agent", "TissueAI-Workstation")
        .send()
        .await
        .map_err(|e| format!("Download request failed: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("Download failed with HTTP {}", resp.status()));
    }

    let total_bytes = resp.content_length().unwrap_or(0);
    let mut downloaded_bytes: u64 = 0;
    let start_time = Instant::now();
    let mut last_emit = Instant::now();

    let mut file = fs::File::create(&part_path)
        .map_err(|e| format!("Failed to create partial file: {}", e))?;
    let mut stream = resp.bytes_stream();

    while let Some(chunk_res) = stream.next().await {
        if cancel_flag.load(Ordering::Relaxed) {
            drop(file);
            let _ = fs::remove_file(&part_path);
            let _ = app.emit(
                "onnx_download_progress",
                OnnxDownloadProgressEvent {
                    file_name: safe_name.clone(),
                    downloaded_bytes,
                    total_bytes,
                    percentage: 0.0,
                    speed_bps: 0.0,
                    status: "cancelled".into(),
                    error: None,
                },
            );
            return Err("Download cancelled by user.".to_string());
        }

        let chunk = chunk_res.map_err(|e| format!("Stream read error: {}", e))?;
        file.write_all(&chunk)
            .map_err(|e| format!("Disk write error: {}", e))?;
        downloaded_bytes += chunk.len() as u64;

        if last_emit.elapsed().as_millis() >= 150 {
            let elapsed = start_time.elapsed().as_secs_f64().max(0.001);
            let pct = if total_bytes > 0 {
                (downloaded_bytes as f64 / total_bytes as f64) * 100.0
            } else {
                0.0
            };
            let _ = app.emit(
                "onnx_download_progress",
                OnnxDownloadProgressEvent {
                    file_name: safe_name.clone(),
                    downloaded_bytes,
                    total_bytes,
                    percentage: pct,
                    speed_bps: downloaded_bytes as f64 / elapsed,
                    status: "downloading".into(),
                    error: None,
                },
            );
            last_emit = Instant::now();
        }
    }

    file.sync_all()
        .map_err(|e| format!("Failed to sync downloaded file: {}", e))?;
    drop(file);

    let _ = app.emit(
        "onnx_download_progress",
        OnnxDownloadProgressEvent {
            file_name: safe_name.clone(),
            downloaded_bytes,
            total_bytes: total_bytes.max(downloaded_bytes),
            percentage: 100.0,
            speed_bps: 0.0,
            status: "installing".into(),
            error: None,
        },
    );

    if dest_path.exists() {
        let _ = fs::remove_file(&dest_path);
    }
    fs::rename(&part_path, &dest_path)
        .map_err(|e| format!("Failed to install ONNX model: {}", e))?;

    if let Ok(mut map) = state.cancellations.lock() {
        map.remove(&safe_name);
    }

    let _ = app.emit(
        "onnx_download_progress",
        OnnxDownloadProgressEvent {
            file_name: safe_name,
            downloaded_bytes,
            total_bytes: total_bytes.max(downloaded_bytes),
            percentage: 100.0,
            speed_bps: 0.0,
            status: "completed".into(),
            error: None,
        },
    );

    Ok(dest_path.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn onnx_cancel_download(
    file_name: String,
    state: State<'_, OnnxDownloadState>,
) -> Result<(), String> {
    let map = state.cancellations.lock().map_err(|e| e.to_string())?;
    if let Some(flag) = map.get(&file_name) {
        flag.store(true, Ordering::Relaxed);
    }
    Ok(())
}
