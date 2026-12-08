use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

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

pub fn get_session_dir() -> PathBuf {
    let dir = tissueai_data_root()
        .map(|r| r.join("session"))
        .unwrap_or_else(|| PathBuf::from("session"));
    let _ = fs::create_dir_all(&dir);
    dir
}

fn sanitize_key(key: &str) -> String {
    let mut out = String::with_capacity(key.len());
    for ch in key.chars() {
        if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' || ch == '.' {
            out.push(ch);
        } else {
            out.push_str(&format!("_{:02x}_", ch as u32));
        }
    }
    if out.is_empty() {
        "_empty".to_string()
    } else {
        out
    }
}

pub fn atomic_write_string(target_file: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = target_file.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create session dir: {}", e))?;
    }

    let file_name = target_file
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "session.dat".to_string());
    let temp_file = target_file.with_file_name(format!("{}.tmp", file_name));
    let backup_file = target_file.with_file_name(format!("{}.bak", file_name));

    {
        let mut file = fs::File::create(&temp_file)
            .map_err(|e| format!("Failed to create temp session file: {}", e))?;
        file.write_all(content.as_bytes())
            .map_err(|e| format!("Failed to write temp session file: {}", e))?;
        file.sync_all()
            .map_err(|e| format!("Failed to sync temp session file: {}", e))?;
    }

    if target_file.exists() {
        let _ = fs::copy(target_file, &backup_file);
    }

    fs::rename(&temp_file, target_file)
        .map_err(|e| format!("Failed to finalize session file: {}", e))?;

    Ok(())
}

pub fn safe_read_string(target_file: &Path) -> Option<String> {
    if target_file.is_file() {
        if let Ok(content) = fs::read_to_string(target_file) {
            if !content.trim().is_empty() {
                return Some(content);
            }
        }
    }
    let file_name = target_file
        .file_name()
        .map(|n| n.to_string_lossy().to_string())?;
    let backup_file = target_file.with_file_name(format!("{}.bak", file_name));
    if backup_file.is_file() {
        if let Ok(content) = fs::read_to_string(&backup_file) {
            if !content.trim().is_empty() {
                return Some(content);
            }
        }
    }
    None
}

#[derive(serde::Serialize, serde::Deserialize)]
struct SessionEnvelope {
    key: String,
    value: String,
    updated_at: i64,
}

fn entry_path_for_key(key: &str) -> PathBuf {
    get_session_dir().join(format!("{}.json", sanitize_key(key)))
}

#[tauri::command]
pub fn session_get(key: String) -> Result<Option<String>, String> {
    let path = entry_path_for_key(&key);
    let Some(raw) = safe_read_string(&path) else {
        return Ok(None);
    };
    if let Ok(env) = serde_json::from_str::<SessionEnvelope>(&raw) {
        return Ok(Some(env.value));
    }
    Ok(Some(raw))
}

#[tauri::command]
pub fn session_set(key: String, value: String) -> Result<(), String> {
    let path = entry_path_for_key(&key);
    let env = SessionEnvelope {
        key,
        value,
        updated_at: chrono::Utc::now().timestamp_millis(),
    };
    let encoded = serde_json::to_string(&env).map_err(|e| e.to_string())?;
    atomic_write_string(&path, &encoded)
}

#[tauri::command]
pub fn session_set_batch(entries: HashMap<String, String>) -> Result<(), String> {
    for (key, value) in entries {
        session_set(key, value)?;
    }
    Ok(())
}

#[tauri::command]
pub fn session_get_all() -> Result<HashMap<String, String>, String> {
    let dir = get_session_dir();
    let mut out = HashMap::new();
    let Ok(entries) = fs::read_dir(&dir) else {
        return Ok(out);
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        let Some(fname) = p.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if !fname.ends_with(".json") || fname.starts_with("__") {
            continue;
        }
        if let Some(raw) = safe_read_string(&p) {
            if let Ok(env) = serde_json::from_str::<SessionEnvelope>(&raw) {
                out.insert(env.key, env.value);
            }
        }
    }
    Ok(out)
}

#[tauri::command]
pub fn session_remove(key: String) -> Result<(), String> {
    let path = entry_path_for_key(&key);
    let bak = path.with_file_name(format!(
        "{}.bak",
        path.file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default()
    ));
    let _ = fs::remove_file(&path);
    let _ = fs::remove_file(&bak);
    Ok(())
}

pub fn save_active_project_dir(dir_path: Option<&Path>) {
    let path = get_session_dir().join("__active_project_dir__.json");
    match dir_path {
        Some(p) => {
            if let Ok(encoded) = serde_json::to_string(&p.to_string_lossy().to_string()) {
                let _ = atomic_write_string(&path, &encoded);
            }
        }
        None => {
            let _ = fs::remove_file(&path);
            let _ = fs::remove_file(path.with_file_name("__active_project_dir__.json.bak"));
        }
    }
}

pub fn load_active_project_dir() -> Option<PathBuf> {
    let path = get_session_dir().join("__active_project_dir__.json");
    let raw = safe_read_string(&path)?;
    let dir_str: String = serde_json::from_str(&raw).ok()?;
    let p = PathBuf::from(dir_str);
    if p.exists() {
        Some(p)
    } else {
        None
    }
}

pub fn active_rois_file_path() -> PathBuf {
    get_session_dir().join("__active_rois__.json")
}
