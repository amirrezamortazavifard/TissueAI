use serde::{Deserialize, Serialize};
use tokio::fs;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[allow(dead_code)]
pub struct SavedSceneObject {
    pub name: String,
    pub model_type: String,
    pub model_path: Option<String>,
    pub position: [f64; 3],
    pub rotation: [f64; 3],
    pub scale: [f64; 3],
    pub color: String,
    pub visible: bool,
    pub wireframe: bool,
    #[serde(default)]
    pub opacity: Option<f64>,
    #[serde(default)]
    pub material_style: Option<String>,
    #[serde(default)]
    pub preserve_original_material: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[allow(dead_code)]
pub struct SavedScene {
    pub version: u32,
    pub objects: Vec<SavedSceneObject>,
}

#[tauri::command]
pub async fn save_scene(path: String, scene_json: String) -> Result<(), String> {
    fs::write(&path, scene_json.as_bytes())
        .await
        .map_err(|e| format!("Failed to save scene: {}", e))?;
    Ok(())
}

#[tauri::command]
pub async fn load_scene(path: String) -> Result<String, String> {
    let content = fs::read_to_string(&path)
        .await
        .map_err(|e| format!("Failed to load scene: {}", e))?;
    Ok(content)
}

#[tauri::command]
pub async fn save_binary_file(path: String, data: Vec<u8>) -> Result<(), String> {
    fs::write(&path, &data)
        .await
        .map_err(|e| format!("Failed to save binary file: {}", e))?;
    Ok(())
}
