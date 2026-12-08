use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

fn default_um_per_px() -> f64 {
    0.5
}

fn default_true() -> bool {
    true
}

fn default_update_channel() -> String {
    "stable".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TissueAiAppSettings {
    pub theme: String,
    pub accent_color: String,
    pub font_size: String,
    pub language: String,
    pub execution_provider: String,
    pub confidence_threshold: f32,
    pub nms_threshold: f32,
    pub default_models_dir: String,
    pub check_updates_on_startup: bool,
    pub wsi_cache_size_mb: usize,
    pub auto_save_interval_sec: u32,
    #[serde(default = "default_um_per_px")]
    pub default_um_per_px: f64,
    #[serde(default)]
    pub reports_dir: String,
    #[serde(default = "default_true")]
    pub auto_download_updates: bool,
    #[serde(default = "default_update_channel")]
    pub update_channel: String,
    #[serde(default)]
    pub skipped_update_version: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct OnnxModelEntry {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct AppDiagnosticsSummary {
    pub os: String,
    pub arch: String,
    pub app_version: String,
    pub settings_path: String,
    pub settings_exists: bool,
    pub llm_config_path: String,
    pub llm_config_exists: bool,
    pub models_dir: String,
    pub models_dir_exists: bool,
    pub reports_dir: String,
    pub onnx_models: Vec<OnnxModelEntry>,
    pub keyring_available: bool,
}

fn tissueai_data_root() -> Option<PathBuf> {
    if let Some(dir) = dirs::data_dir() {
        return Some(dir.join("TissueAI"));
    }
    if let Ok(home) = std::env::var("USERPROFILE") {
        return Some(
            PathBuf::from(home)
                .join("AppData")
                .join("Roaming")
                .join("TissueAI"),
        );
    }
    if let Ok(home) = std::env::var("HOME") {
        return Some(
            PathBuf::from(home)
                .join(".local")
                .join("share")
                .join("TissueAI"),
        );
    }
    None
}

impl Default for TissueAiAppSettings {
    fn default() -> Self {
        let root = tissueai_data_root();
        let models_dir = root
            .as_ref()
            .map(|r| r.join("models").join("detect").to_string_lossy().to_string())
            .unwrap_or_else(|| "models/detect".to_string());

        let reports_dir = root
            .as_ref()
            .map(|r| r.join("reports").to_string_lossy().to_string())
            .unwrap_or_else(|| "reports".to_string());

        Self {
            theme: "dark".to_string(),
            accent_color: "cyan".to_string(),
            font_size: "14px".to_string(),
            language: "en".to_string(),
            execution_provider: "cpu".to_string(),
            confidence_threshold: 0.50,
            nms_threshold: 0.45,
            default_models_dir: models_dir,
            check_updates_on_startup: true,
            wsi_cache_size_mb: 512,
            auto_save_interval_sec: 60,
            default_um_per_px: 0.5,
            reports_dir,
            auto_download_updates: true,
            update_channel: "stable".to_string(),
            skipped_update_version: String::new(),
        }
    }
}

fn get_settings_file_path() -> PathBuf {
    if let Some(dir) = tissueai_data_root() {
        let _ = fs::create_dir_all(&dir);
        return dir.join("settings.json");
    }
    PathBuf::from("settings.json")
}

fn load_raw_settings_map() -> HashMap<String, serde_json::Value> {
    let path = get_settings_file_path();
    if path.is_file() {
        if let Ok(content) = fs::read_to_string(&path) {
            if let Ok(map) = serde_json::from_str::<HashMap<String, serde_json::Value>>(&content) {
                return map;
            }
        }
    }
    HashMap::new()
}

fn save_raw_settings_map(map: &HashMap<String, serde_json::Value>) -> Result<(), String> {
    let path = get_settings_file_path();
    let content = serde_json::to_string_pretty(map).map_err(|e| e.to_string())?;
    fs::write(&path, content).map_err(|e| format!("Failed to write settings.json: {}", e))
}

#[tauri::command]
pub fn settings_get(key: String) -> Result<Option<String>, String> {
    let map = load_raw_settings_map();
    match map.get(&key) {
        Some(val) => {
            if let Some(s) = val.as_str() {
                Ok(Some(s.to_string()))
            } else {
                Ok(Some(serde_json::to_string(val).map_err(|e| e.to_string())?))
            }
        }
        None => Ok(None),
    }
}

#[tauri::command]
pub fn settings_set(key: String, value: String) -> Result<(), String> {
    let mut map = load_raw_settings_map();
    let parsed: serde_json::Value =
        serde_json::from_str(&value).unwrap_or(serde_json::Value::String(value));
    map.insert(key, parsed);
    save_raw_settings_map(&map)
}

#[tauri::command]
pub fn settings_remove(key: String) -> Result<(), String> {
    let mut map = load_raw_settings_map();
    map.remove(&key);
    save_raw_settings_map(&map)
}

#[tauri::command]
pub fn app_settings_get() -> Result<TissueAiAppSettings, String> {
    let map = load_raw_settings_map();
    if let Some(val) = map.get("app_settings") {
        if let Ok(settings) = serde_json::from_value::<TissueAiAppSettings>(val.clone()) {
            return Ok(settings);
        }
    }
    Ok(TissueAiAppSettings::default())
}

#[tauri::command]
pub fn app_settings_set(
    settings: TissueAiAppSettings,
    wsi_state: tauri::State<'_, crate::commands::wsi::WsiState>,
) -> Result<(), String> {
    wsi_state
        .registry
        .cache()
        .set_max_megabytes(settings.wsi_cache_size_mb);
    let mut map = load_raw_settings_map();
    let val = serde_json::to_value(&settings).map_err(|e| e.to_string())?;
    map.insert("app_settings".to_string(), val);
    save_raw_settings_map(&map)
}

#[tauri::command]
pub fn app_get_diagnostics() -> Result<AppDiagnosticsSummary, String> {
    let settings = app_settings_get().unwrap_or_default();
    let defaults = TissueAiAppSettings::default();
    let models_dir = if settings.default_models_dir.trim().is_empty() {
        defaults.default_models_dir.clone()
    } else {
        settings.default_models_dir.clone()
    };
    let reports_dir = if settings.reports_dir.trim().is_empty() {
        defaults.reports_dir.clone()
    } else {
        settings.reports_dir.clone()
    };

    let settings_path = get_settings_file_path();
    let llm_config_path = crate::llm::config::AppConfig::config_path()
        .unwrap_or_else(|_| PathBuf::from("llm/config.json"));

    let models_path = PathBuf::from(&models_dir);
    let mut onnx_models = Vec::new();
    if models_path.is_dir() {
        if let Ok(entries) = fs::read_dir(&models_path) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_file()
                    && p.extension()
                        .and_then(|e| e.to_str())
                        .map(|e| e.eq_ignore_ascii_case("onnx"))
                        .unwrap_or(false)
                {
                    let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
                    let name = p
                        .file_name()
                        .map(|n| n.to_string_lossy().to_string())
                        .unwrap_or_default();
                    onnx_models.push(OnnxModelEntry {
                        name,
                        path: p.to_string_lossy().to_string(),
                        size_bytes,
                    });
                }
            }
        }
        onnx_models.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    }

    let keyring_available = keyring::Entry::new("tissueai", "__diag_probe__").is_ok();

    Ok(AppDiagnosticsSummary {
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        settings_path: settings_path.to_string_lossy().to_string(),
        settings_exists: settings_path.is_file(),
        llm_config_path: llm_config_path.to_string_lossy().to_string(),
        llm_config_exists: llm_config_path.is_file(),
        models_dir,
        models_dir_exists: models_path.is_dir(),
        reports_dir,
        onnx_models,
        keyring_available,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_settings_roundtrip() {
        let mut settings = TissueAiAppSettings::default();
        settings.confidence_threshold = 0.65;
        settings.theme = "light".to_string();

        let val = serde_json::to_value(&settings).unwrap();
        let decoded: TissueAiAppSettings = serde_json::from_value(val).unwrap();
        assert_eq!(decoded.confidence_threshold, 0.65);
        assert_eq!(decoded.theme, "light");
    }
}
