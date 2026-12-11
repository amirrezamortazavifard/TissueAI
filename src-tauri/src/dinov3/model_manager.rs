use std::path::{Path, PathBuf};
use std::time::Instant;

use ort::ep::{self, ExecutionProvider};
use ort::session::builder::GraphOptimizationLevel;
use ort::session::Session;

use super::types::{DinoV3ModelInfo, DinoV3Variant};

pub struct LoadedDinoV3Session {
    pub model_info: DinoV3ModelInfo,
    pub session: Session,
    pub execution_provider: String,
    pub load_time_ms: f64,
}

unsafe impl Send for LoadedDinoV3Session {}
unsafe impl Sync for LoadedDinoV3Session {}

pub struct DinoV3ModelManager {
    pub custom_models_dir: Option<PathBuf>,
    pub active_session: Option<LoadedDinoV3Session>,
}

impl DinoV3ModelManager {
    pub fn new(custom_dir: Option<PathBuf>) -> Self {
        Self {
            custom_models_dir: custom_dir,
            active_session: None,
        }
    }

    pub fn set_models_dir(&mut self, dir: Option<PathBuf>) {
        self.custom_models_dir = dir;
    }

    /// Resolve the active DINOv3 models directory across user config, app resource dirs, and dev workspace.
    pub fn resolve_models_dir(&self) -> Option<PathBuf> {
        let mut candidates: Vec<PathBuf> = Vec::new();
        if let Some(ref custom) = self.custom_models_dir {
            if !custom.as_os_str().is_empty() {
                candidates.push(custom.clone());
            }
        }
        if let Ok(exe) = std::env::current_exe() {
            if let Some(exe_dir) = exe.parent() {
                candidates.push(exe_dir.join("models").join("DinoV3"));
                candidates.push(exe_dir.join("resources").join("models").join("DinoV3"));
            }
        }
        if let Some(local_data) = dirs::data_local_dir() {
            candidates.push(local_data.join("TissueAI").join("models").join("DinoV3"));
        }
        if let Ok(cwd) = std::env::current_dir() {
            candidates.push(cwd.join("models").join("DinoV3"));
            if let Some(parent) = cwd.parent() {
                candidates.push(parent.join("models").join("DinoV3"));
            }
        }

        candidates.into_iter().find(|p| p.is_dir())
    }

    pub fn discover_models(&self) -> Vec<DinoV3ModelInfo> {
        let dir = match self.resolve_models_dir() {
            Some(d) => d,
            None => return Vec::new(),
        };

        let mut models = Vec::new();
        let entries = match std::fs::read_dir(&dir) {
            Ok(e) => e,
            Err(_) => return Vec::new(),
        };

        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_lowercase();
            if ext != "onnx" {
                continue;
            }

            let file_name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("model.onnx")
                .to_string();
            let stem = path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("model")
                .to_string();

            let variant = classify_variant(&file_name);
            let id = format!("dinov3-{}", stem.to_lowercase());

            let onnx_size_bytes = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
            let ext_data_candidate = PathBuf::from(format!("{}_data", path.display()));
            let external_data_present = ext_data_candidate.is_file();
            let external_data_size_bytes = if external_data_present {
                std::fs::metadata(&ext_data_candidate)
                    .map(|m| m.len())
                    .unwrap_or(0)
            } else {
                0
            };

            let (valid, validation_error) = if onnx_size_bytes == 0 {
                (false, Some("ONNX file is empty (0 bytes)".to_string()))
            } else if onnx_size_bytes < 512_000 && !external_data_present {
                (
                    false,
                    Some(format!(
                        "Missing external weights file '{}_data' alongside '{}'",
                        file_name, file_name
                    )),
                )
            } else if external_data_present && external_data_size_bytes == 0 {
                (
                    false,
                    Some(format!("External weights file '{}_data' is empty", file_name)),
                )
            } else {
                (true, None)
            };

            let is_loaded = self
                .active_session
                .as_ref()
                .map_or(false, |s| s.model_info.id == id);
            let execution_provider = if is_loaded {
                self.active_session
                    .as_ref()
                    .map(|s| s.execution_provider.clone())
            } else {
                None
            };
            let last_load_ms = if is_loaded {
                self.active_session.as_ref().map(|s| s.load_time_ms)
            } else {
                None
            };

            models.push(DinoV3ModelInfo {
                id,
                variant,
                display_name: variant.display_name().to_string(),
                file_name,
                onnx_path: path.to_string_lossy().to_string(),
                external_data_path: if external_data_present {
                    Some(ext_data_candidate.to_string_lossy().to_string())
                } else {
                    None
                },
                external_data_present,
                onnx_size_bytes,
                external_data_size_bytes,
                valid,
                validation_error,
                loaded: is_loaded,
                execution_provider,
                last_load_ms,
            });
        }

        models.sort_by_key(|m| match m.variant {
            DinoV3Variant::Quantized => 0,
            DinoV3Variant::Q4 => 1,
            DinoV3Variant::Full => 2,
            DinoV3Variant::Custom => 3,
        });
        models
    }

    pub fn load_model(
        &mut self,
        model_id_or_path: &str,
        preferred_provider: &str,
    ) -> Result<DinoV3ModelInfo, String> {
        let models = self.discover_models();
        let target = models
            .into_iter()
            .find(|m| m.id == model_id_or_path || m.onnx_path == model_id_or_path || m.file_name == model_id_or_path)
            .ok_or_else(|| format!("DINOv3 model '{}' not found in models directory", model_id_or_path))?;

        if !target.valid {
            return Err(target
                .validation_error
                .unwrap_or_else(|| "Invalid DINOv3 model".to_string()));
        }

        // Prevent redundant reload if same model & compatible provider is already active
        if let Some(ref active) = self.active_session {
            if active.model_info.id == target.id {
                let want_gpu = preferred_provider.eq_ignore_ascii_case("gpu");
                let is_gpu = active.execution_provider.contains("GPU")
                    || active.execution_provider.contains("DirectML")
                    || active.execution_provider.contains("CUDA");
                if want_gpu == is_gpu || !want_gpu {
                    return Ok(active.model_info.clone());
                }
            }
        }

        // Unload previous session before loading new one to control memory
        self.unload_model();

        let start = Instant::now();
        let intra_threads = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(4)
            .clamp(1, 8);

        let mut builder = Session::builder()
            .map_err(|e| format!("Failed to create ONNX Runtime session builder: {}", e))?
            .with_optimization_level(GraphOptimizationLevel::Level3)
            .map_err(|e| format!("Failed to set optimization level: {}", e))?
            .with_intra_threads(intra_threads)
            .map_err(|e| format!("Failed to set intra-op threads: {}", e))?;

        let mut active_provider = "CPU".to_string();
        if preferred_provider.eq_ignore_ascii_case("gpu") {
            let mut providers = Vec::new();
            if cfg!(target_os = "windows")
                && ep::DirectML::default().is_available().unwrap_or(false)
            {
                providers.push(ep::DirectML::default().build());
                active_provider = "DirectML (GPU)".to_string();
            } else if ep::CUDA::default().is_available().unwrap_or(false) {
                providers.push(ep::CUDA::default().build());
                active_provider = "CUDA (GPU)".to_string();
            }
            providers.push(ep::CPU::default().build());
            builder = builder
                .with_execution_providers(providers)
                .map_err(|e| format!("Failed to configure execution providers: {}", e))?;
        }

        // commit_from_file is essential so ONNX Runtime resolves external `.onnx_data` weights in the same directory
        let session = builder
            .commit_from_file(Path::new(&target.onnx_path))
            .map_err(|e| format!("Failed to load DINOv3 ONNX model '{}': {}", target.file_name, e))?;

        let load_time_ms = start.elapsed().as_secs_f64() * 1000.0;
        let mut info = target;
        info.loaded = true;
        info.execution_provider = Some(active_provider.clone());
        info.last_load_ms = Some(load_time_ms);

        self.active_session = Some(LoadedDinoV3Session {
            model_info: info.clone(),
            session,
            execution_provider: active_provider,
            load_time_ms,
        });

        Ok(info)
    }

    pub fn unload_model(&mut self) {
        self.active_session = None;
    }

    pub fn active_info(&self) -> Option<DinoV3ModelInfo> {
        self.active_session.as_ref().map(|s| s.model_info.clone())
    }
}

fn classify_variant(file_name: &str) -> DinoV3Variant {
    let lower = file_name.to_lowercase();
    if lower.contains("_q4") {
        DinoV3Variant::Q4
    } else if lower.contains("quantized") || lower.contains("int8") {
        DinoV3Variant::Quantized
    } else if lower == "model.onnx" || lower.contains("full") || lower.contains("fp32") {
        DinoV3Variant::Full
    } else {
        DinoV3Variant::Custom
    }
}
