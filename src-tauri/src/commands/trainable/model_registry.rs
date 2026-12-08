use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use crate::tools::trainable::trainer;

pub(crate) fn model_file_fingerprint(path: &Path) -> (u64, u128) {
    let Ok(meta) = std::fs::metadata(path) else {
        return (0, 0);
    };
    let mtime_ns = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    (meta.len(), mtime_ns)
}

pub(crate) fn resolve_trainable_output_dir(requested: Option<&str>, default_sub: &str) -> PathBuf {
    if let Some(raw) = requested.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        let legacy_prefixes = ["models/yolox", "models/ssd", "models/pixel_segmentation"];
        if !legacy_prefixes.iter().any(|p| raw.eq_ignore_ascii_case(p)) {
            return PathBuf::from(raw);
        }
    }
    if let Some(base) =
        dirs::data_local_dir().or_else(|| dirs::home_dir().map(|h| h.join(".local/share")))
    {
        return base.join("TissueAI").join("models").join(default_sub);
    }
    PathBuf::from("models").join(default_sub)
}

pub(crate) fn sanitize_run_name(raw: Option<&str>, fallback: &str) -> String {
    let candidate = raw.unwrap_or("").trim();
    let cleaned: String = candidate
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('_');
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed.chars().take(48).collect()
    }
}

pub(crate) fn build_versioned_model_filename(
    run_name: Option<&str>,
    prefix: &str,
    ext: &str,
) -> String {
    let stamp = chrono::Local::now().format("%Y%m%d_%H%M%S");
    let tag = sanitize_run_name(run_name, prefix);
    format!("{}_{}.{}", tag, stamp, ext)
}

#[derive(serde::Serialize)]
pub struct TrainableModelListItem {
    pub path: String,
    pub name: String,
    pub arch: String,
    pub size_bytes: u64,
    pub modified_ms: u64,
    pub metadata: Option<trainer::TrainableModelMetadata>,
}

#[tauri::command]
pub fn list_trainable_models(extra_dirs: Option<Vec<String>>) -> Vec<TrainableModelListItem> {
    let mut dirs_to_scan: Vec<PathBuf> = Vec::new();
    for sub in ["yolox", "ssd", "pixel_segmentation", "ultralytics"] {
        dirs_to_scan.push(resolve_trainable_output_dir(None, sub));
    }
    if let Some(extras) = extra_dirs {
        for raw in extras {
            let trimmed = raw.trim();
            if !trimmed.is_empty() {
                dirs_to_scan.push(PathBuf::from(trimmed));
            }
        }
    }

    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for root in dirs_to_scan {
        if !root.exists() {
            continue;
        }
        let Ok(entries) = std::fs::read_dir(&root) else {
            continue;
        };
        for entry in entries.flatten() {
            let p = entry.path();
            if !p.is_file() {
                continue;
            }
            let fname = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if fname.ends_with(".meta.json")
                || fname == "model_meta.json"
                || fname.ends_with(".tmp")
            {
                continue;
            }
            let is_weight = fname.ends_with(".bin.gz")
                || fname.ends_with(".bin")
                || fname.ends_with(".json")
                || fname.ends_with(".onnx");
            if !is_weight {
                continue;
            }
            let canon = p.to_string_lossy().to_string();
            if !seen.insert(canon.clone()) {
                continue;
            }
            let meta = trainer::load_model_metadata(&p);
            let arch = meta
                .as_ref()
                .map(|m| m.arch.clone())
                .unwrap_or_else(|| {
                    if fname.ends_with(".onnx") {
                        "ultralytics".to_string()
                    } else if fname.ends_with(".rf.json") {
                        "pixel_rf".to_string()
                    } else if fname.ends_with(".json") {
                        "pixel_mlp".to_string()
                    } else if fname.contains("ssd") {
                        "ssd".to_string()
                    } else {
                        "yolox".to_string()
                    }
                });
            let md = entry.metadata().ok();
            let size_bytes = md.as_ref().map(|m| m.len()).unwrap_or(0);
            let modified_ms = md
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            out.push(TrainableModelListItem {
                path: canon,
                name: fname.to_string(),
                arch,
                size_bytes,
                modified_ms,
                metadata: meta,
            });
        }
    }
    out.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms).then_with(|| a.name.cmp(&b.name)));
    out
}

#[tauri::command]
pub fn inspect_trainable_model(model_path: String) -> Option<trainer::TrainableModelMetadata> {
    trainer::load_model_metadata(Path::new(&model_path))
}

#[tauri::command]
pub fn delete_trainable_model(model_path: String) -> Result<bool, String> {
    let path = Path::new(&model_path);
    if !path.exists() {
        return Ok(false);
    }
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("");
    let fname = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
    if !(fname.ends_with(".bin.gz") || ext == "bin" || ext == "json") {
        return Err("Refusing to delete non-model file.".to_string());
    }
    std::fs::remove_file(path).map_err(|e| format!("Failed to remove model file: {}", e))?;
    let meta_path = path.with_extension("meta.json");
    if meta_path.exists() {
        let _ = std::fs::remove_file(&meta_path);
    }
    Ok(true)
}
