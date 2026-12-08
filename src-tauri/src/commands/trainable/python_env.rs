use std::io::{Cursor, Read};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Instant;
use futures::StreamExt;
use tauri::{Emitter, State};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

use crate::commands::trainable::TrainableState;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, serde::Serialize)]
pub struct PackageStatus {
    pub name: String,
    pub installed: bool,
    pub version: Option<String>,
    pub est_size_mb: u32,
    pub est_size_cuda_mb: Option<u32>,
}

fn package_size_estimate(name: &str) -> (u32, Option<u32>) {
    match name {
        "torch" => (185, Some(2450)),
        "torchvision" => (7, Some(18)),
        "ultralytics" => (38, None),
        "onnx" => (18, None),
        "onnxslim" => (5, None),
        _ => (10, None),
    }
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct PythonMlEnvStatus {
    pub runtime_dir: String,
    pub uv_installed: bool,
    pub uv_path: Option<String>,
    pub python_installed: bool,
    pub python_path: Option<String>,
    pub python_version: Option<String>,
    pub venv_ready: bool,
    pub has_nvidia_gpu: bool,
    pub gpu_name: Option<String>,
    pub torch_cuda_available: bool,
    pub packages: Vec<PackageStatus>,
    pub ready: bool,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct PythonEnvProgressPayload {
    pub step: usize,
    pub total_steps: usize,
    pub progress_pct: u8,
    pub phase: String,       // "checking" | "downloading" | "extracting" | "installing" | "verifying" | "done" | "error" | "cancelled"
    pub active_item: String, // "uv" | "python" | "venv" | "torch" | "torchvision" | "ultralytics" | "onnx" | "onnxslim" | "model"
    pub message: String,
    pub log_line: Option<String>,
    pub downloaded_bytes: Option<u64>,
    pub total_bytes: Option<u64>,
    pub speed_bps: Option<f64>,
    pub eta_secs: Option<u64>,
    pub status: String, // "running" | "done" | "error" | "cancelled"
}

pub fn ml_runtime_root() -> PathBuf {
    if let Some(base) =
        dirs::data_local_dir().or_else(|| dirs::home_dir().map(|h| h.join(".local/share")))
    {
        return base.join("TissueAI").join("ml-runtime");
    }
    PathBuf::from("ml-runtime")
}

pub fn ml_venv_dir() -> PathBuf {
    ml_runtime_root().join("venv")
}

pub fn ml_venv_python() -> PathBuf {
    if cfg!(target_os = "windows") {
        ml_venv_dir().join("Scripts").join("python.exe")
    } else {
        ml_venv_dir().join("bin").join("python")
    }
}

pub fn local_uv_binary() -> PathBuf {
    let bin_dir = ml_runtime_root().join("bin");
    if cfg!(target_os = "windows") {
        bin_dir.join("uv.exe")
    } else {
        bin_dir.join("uv")
    }
}

pub fn find_uv_binary() -> Option<PathBuf> {
    let local = local_uv_binary();
    if local.exists() {
        return Some(local);
    }
    let mut cmd = std::process::Command::new(if cfg!(target_os = "windows") { "where" } else { "which" });
    cmd.arg("uv");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    if let Ok(out) = cmd.output() {
        if out.status.success() {
            let s = String::from_utf8_lossy(&out.stdout);
            if let Some(first) = s.lines().next().map(|l| l.trim()).filter(|l| !l.is_empty()) {
                let p = PathBuf::from(first);
                if p.exists() {
                    return Some(p);
                }
            }
        }
    }
    None
}

pub fn detect_nvidia_gpu() -> (bool, Option<String>) {
    let mut cmd = std::process::Command::new("nvidia-smi");
    cmd.args(["--query-gpu=name,memory.total", "--format=csv,noheader"]);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    match cmd.output() {
        Ok(out) if out.status.success() => {
            let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if let Some(first) = text.lines().next().map(|l| l.trim()).filter(|l| !l.is_empty()) {
                return (true, Some(first.to_string()));
            }
            (false, None)
        }
        _ => (false, None),
    }
}

fn probe_venv_packages(python_exe: &Path) -> (Option<String>, bool, Vec<PackageStatus>) {
    let required = ["torch", "torchvision", "ultralytics", "onnx", "onnxslim"];
    let fallback = required
        .iter()
        .map(|n| {
            let (est, est_cuda) = package_size_estimate(n);
            PackageStatus {
                name: (*n).to_string(),
                installed: false,
                version: None,
                est_size_mb: est,
                est_size_cuda_mb: est_cuda,
            }
        })
        .collect::<Vec<_>>();

    if !python_exe.exists() {
        return (None, false, fallback);
    }

    let script = r#"
import json, sys, importlib.metadata as md
pkgs = ["torch", "torchvision", "ultralytics", "onnx", "onnxslim"]
res = {"py": f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}", "cuda": False, "pkgs": {}}
for p in pkgs:
    try:
        res["pkgs"][p] = md.version(p)
    except Exception:
        res["pkgs"][p] = None
try:
    import torch
    res["cuda"] = bool(torch.cuda.is_available())
except Exception:
    pass
print(json.dumps(res))
"#;

    let mut cmd = std::process::Command::new(python_exe);
    cmd.args(["-c", script]);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let Ok(out) = cmd.output() else {
        return (None, false, fallback);
    };
    if !out.status.success() {
        return (None, false, fallback);
    }
    let stdout = String::from_utf8_lossy(&out.stdout);
    let Ok(val) = serde_json::from_str::<serde_json::Value>(stdout.trim()) else {
        return (None, false, fallback);
    };

    let py_ver = val.get("py").and_then(|v| v.as_str()).map(|s| s.to_string());
    let cuda = val.get("cuda").and_then(|v| v.as_bool()).unwrap_or(false);
    let pkgs_obj = val.get("pkgs");
    let packages = required
        .iter()
        .map(|name| {
            let ver = pkgs_obj
                .and_then(|o| o.get(*name))
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let (est, est_cuda) = package_size_estimate(name);
            PackageStatus {
                name: (*name).to_string(),
                installed: ver.is_some(),
                version: ver,
                est_size_mb: est,
                est_size_cuda_mb: est_cuda,
            }
        })
        .collect();

    (py_ver, cuda, packages)
}

#[tauri::command]
pub async fn check_python_ml_env() -> Result<PythonMlEnvStatus, String> {
    tokio::task::spawn_blocking(|| {
        let root = ml_runtime_root();
        let uv_path = find_uv_binary();
        let py_exe = ml_venv_python();
        let (has_nvidia_gpu, gpu_name) = detect_nvidia_gpu();
        let (py_ver, torch_cuda_available, packages) = probe_venv_packages(&py_exe);
        let venv_ready = py_exe.exists() && py_ver.is_some();
        let all_pkgs = packages.iter().all(|p| p.installed);

        Ok(PythonMlEnvStatus {
            runtime_dir: root.to_string_lossy().to_string(),
            uv_installed: uv_path.is_some(),
            uv_path: uv_path.map(|p| p.to_string_lossy().to_string()),
            python_installed: py_ver.is_some(),
            python_path: if py_exe.exists() {
                Some(py_exe.to_string_lossy().to_string())
            } else {
                None
            },
            python_version: py_ver,
            venv_ready,
            has_nvidia_gpu,
            gpu_name,
            torch_cuda_available,
            packages,
            ready: venv_ready && all_pkgs,
        })
    })
    .await
    .map_err(|e| format!("Failed to check Python ML environment: {}", e))?
}

async fn stream_download_to_file(
    url: &str,
    dest_file: &Path,
    app: &tauri::AppHandle,
    step: usize,
    total_steps: usize,
    base_pct: u8,
    pct_span: u8,
    active_item: &str,
    label: &str,
    cancel: &Arc<AtomicBool>,
) -> Result<u64, String> {
    if let Some(parent) = dest_file.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let part_path = dest_file.with_extension("part");

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(600))
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Network error downloading {}: {}", label, e))?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {} downloading {}", resp.status(), label));
    }

    let total_bytes = resp.content_length();
    let mut out = tokio::fs::File::create(&part_path)
        .await
        .map_err(|e| format!("Failed to create temp file: {}", e))?;

    let mut stream = resp.bytes_stream();
    let mut downloaded: u64 = 0;
    let start = Instant::now();
    let mut last_emit = Instant::now();

    while let Some(chunk_res) = stream.next().await {
        if cancel.load(Ordering::Relaxed) {
            drop(out);
            let _ = tokio::fs::remove_file(&part_path).await;
            return Err("Download cancelled by user".to_string());
        }
        let chunk = chunk_res.map_err(|e| format!("Stream read error: {}", e))?;
        out.write_all(&chunk)
            .await
            .map_err(|e| format!("Disk write error: {}", e))?;
        downloaded += chunk.len() as u64;

        if last_emit.elapsed().as_millis() >= 120 {
            let elapsed = start.elapsed().as_secs_f64().max(0.05);
            let speed = downloaded as f64 / elapsed;
            let eta = total_bytes.and_then(|tot| {
                if speed > 1.0 && tot > downloaded {
                    Some(((tot - downloaded) as f64 / speed).ceil() as u64)
                } else {
                    None
                }
            });
            let frac = total_bytes
                .filter(|&t| t > 0)
                .map(|t| (downloaded as f64 / t as f64).clamp(0.0, 1.0))
                .unwrap_or(0.5);
            let pct = (base_pct as f64 + pct_span as f64 * frac).round() as u8;
            emit_env_progress_detailed(
                app,
                step,
                total_steps,
                pct,
                "downloading",
                active_item,
                label,
                None,
                Some(downloaded),
                total_bytes,
                Some(speed),
                eta,
                "running",
            );
            last_emit = Instant::now();
        }
    }

    out.flush().await.map_err(|e| e.to_string())?;
    drop(out);
    if dest_file.exists() {
        let _ = tokio::fs::remove_file(dest_file).await;
    }
    tokio::fs::rename(&part_path, dest_file)
        .await
        .map_err(|e| format!("Failed to finalize {}: {}", label, e))?;
    Ok(downloaded)
}

async fn download_uv_binary(
    dest_bin: &Path,
    app: &tauri::AppHandle,
    step: usize,
    total_steps: usize,
    cancel: &Arc<AtomicBool>,
) -> Result<(), String> {
    if let Some(parent) = dest_bin.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    #[cfg(target_os = "windows")]
    {
        let url = "https://github.com/astral-sh/uv/releases/latest/download/uv-x86_64-pc-windows-msvc.zip";
        let archive_path = dest_bin.with_extension("zip");
        stream_download_to_file(url, &archive_path, app, step, total_steps, 4, 8, "uv", "Downloading uv package manager...", cancel).await?;
        emit_env_progress(app, step, total_steps, 12, "extracting", "uv", "Extracting uv.exe...", None, "running");
        let bytes = std::fs::read(&archive_path).map_err(|e| e.to_string())?;
        let _ = std::fs::remove_file(&archive_path);
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes))
            .map_err(|e| format!("Invalid uv zip archive: {}", e))?;
        for i in 0..archive.len() {
            let mut file = archive.by_index(i).map_err(|e| e.to_string())?;
            if file.name().ends_with("uv.exe") {
                let mut buf = Vec::new();
                file.read_to_end(&mut buf).map_err(|e| e.to_string())?;
                std::fs::write(dest_bin, &buf).map_err(|e| e.to_string())?;
                return Ok(());
            }
        }
        Err("uv.exe not found inside downloaded archive".to_string())
    }

    #[cfg(not(target_os = "windows"))]
    {
        let target = if cfg!(target_os = "macos") {
            if cfg!(target_arch = "aarch64") {
                "uv-aarch64-apple-darwin.tar.gz"
            } else {
                "uv-x86_64-apple-darwin.tar.gz"
            }
        } else if cfg!(target_arch = "aarch64") {
            "uv-aarch64-unknown-linux-gnu.tar.gz"
        } else {
            "uv-x86_64-unknown-linux-gnu.tar.gz"
        };
        let url = format!("https://github.com/astral-sh/uv/releases/latest/download/{}", target);
        let archive_path = dest_bin.with_extension("tar.gz");
        stream_download_to_file(&url, &archive_path, app, step, total_steps, 4, 8, "uv", "Downloading uv package manager...", cancel).await?;
        emit_env_progress(app, step, total_steps, 12, "extracting", "uv", "Extracting uv binary...", None, "running");
        let bytes = std::fs::read(&archive_path).map_err(|e| e.to_string())?;
        let _ = std::fs::remove_file(&archive_path);
        let gz = flate2::read::GzDecoder::new(Cursor::new(bytes));
        let mut tar_arch = tar::Archive::new(gz);
        for entry in tar_arch.entries().map_err(|e| e.to_string())? {
            let mut entry = entry.map_err(|e| e.to_string())?;
            let path = entry.path().map_err(|e| e.to_string())?;
            if path.file_name().and_then(|n| n.to_str()) == Some("uv") {
                let mut buf = Vec::new();
                entry.read_to_end(&mut buf).map_err(|e| e.to_string())?;
                std::fs::write(dest_bin, &buf).map_err(|e| e.to_string())?;
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    let _ = std::fs::set_permissions(dest_bin, std::fs::Permissions::from_mode(0o755));
                }
                return Ok(());
            }
        }
        Err("uv binary not found inside downloaded archive".to_string())
    }
}

fn infer_phase_from_line(line: &str, default_phase: &str) -> String {
    let low = line.to_lowercase();
    if low.contains("downloading") || low.contains("fetching") || low.contains("resolving") {
        "downloading".to_string()
    } else if low.contains("extract") || low.contains("unpack") || low.contains("preparing") {
        "extracting".to_string()
    } else if low.contains("installing") || low.contains("installed") || low.contains("built") {
        "installing".to_string()
    } else if low.contains("audited") || low.contains("verified") {
        "verifying".to_string()
    } else {
        default_phase.to_string()
    }
}

fn emit_env_progress_detailed(
    app: &tauri::AppHandle,
    step: usize,
    total_steps: usize,
    progress_pct: u8,
    phase: &str,
    active_item: &str,
    message: &str,
    log_line: Option<String>,
    downloaded_bytes: Option<u64>,
    total_bytes: Option<u64>,
    speed_bps: Option<f64>,
    eta_secs: Option<u64>,
    status: &str,
) {
    let _ = app.emit(
        "python-env-progress",
        PythonEnvProgressPayload {
            step,
            total_steps,
            progress_pct,
            phase: phase.to_string(),
            active_item: active_item.to_string(),
            message: message.to_string(),
            log_line,
            downloaded_bytes,
            total_bytes,
            speed_bps,
            eta_secs,
            status: status.to_string(),
        },
    );
}

fn emit_env_progress(
    app: &tauri::AppHandle,
    step: usize,
    total_steps: usize,
    progress_pct: u8,
    phase: &str,
    active_item: &str,
    message: &str,
    log_line: Option<String>,
    status: &str,
) {
    emit_env_progress_detailed(
        app,
        step,
        total_steps,
        progress_pct,
        phase,
        active_item,
        message,
        log_line,
        None,
        None,
        None,
        None,
        status,
    );
}

async fn run_uv_step(
    app: &tauri::AppHandle,
    uv_exe: &Path,
    args: &[&str],
    step: usize,
    total_steps: usize,
    progress_pct: u8,
    default_phase: &str,
    active_item: &str,
    title: &str,
    cancel: &Arc<AtomicBool>,
) -> Result<(), String> {
    if cancel.load(Ordering::Relaxed) {
        return Err("Setup cancelled by user (already installed items were preserved)".to_string());
    }
    let root = ml_runtime_root();
    let py_dir = root.join("python");
    let cache_dir = root.join("uv-cache");
    std::fs::create_dir_all(&py_dir).map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&cache_dir).map_err(|e| e.to_string())?;

    emit_env_progress(app, step, total_steps, progress_pct, default_phase, active_item, title, Some(format!("$ uv {}", args.join(" "))), "running");

    let mut cmd = tokio::process::Command::new(uv_exe);
    cmd.args(args)
        .env("UV_PYTHON_INSTALL_DIR", &py_dir)
        .env("UV_CACHE_DIR", &cache_dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to spawn uv: {}", e))?;

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let app_out = app.clone();
    let title_out = title.to_string();
    let def_phase_out = default_phase.to_string();
    let item_out = active_item.to_string();
    let out_task = tokio::spawn(async move {
        if let Some(s) = stdout {
            let mut lines = BufReader::new(s).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                if !line.trim().is_empty() {
                    let ph = infer_phase_from_line(&line, &def_phase_out);
                    emit_env_progress(&app_out, step, total_steps, progress_pct, &ph, &item_out, &title_out, Some(line), "running");
                }
            }
        }
    });

    let app_err = app.clone();
    let title_err = title.to_string();
    let def_phase_err = default_phase.to_string();
    let item_err = active_item.to_string();
    let mut last_err = String::new();
    let err_task = tokio::spawn(async move {
        let mut collected = String::new();
        if let Some(s) = stderr {
            let mut lines = BufReader::new(s).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                if !line.trim().is_empty() {
                    collected = line.clone();
                    let ph = infer_phase_from_line(&line, &def_phase_err);
                    emit_env_progress(&app_err, step, total_steps, progress_pct, &ph, &item_err, &title_err, Some(line), "running");
                }
            }
        }
        collected
    });

    loop {
        if cancel.load(Ordering::Relaxed) {
            let _ = child.kill().await;
            return Err("Setup cancelled by user (already installed items were preserved)".to_string());
        }
        match child.try_wait() {
            Ok(Some(status)) => {
                let _ = out_task.await;
                if let Ok(err_line) = err_task.await {
                    last_err = err_line;
                }
                if status.success() {
                    return Ok(());
                }
                return Err(format!("Step '{}' failed ({}): {}", title, status, last_err));
            }
            Ok(None) => {
                tokio::time::sleep(std::time::Duration::from_millis(120)).await;
            }
            Err(e) => return Err(format!("Process wait error: {}", e)),
        }
    }
}

#[tauri::command]
pub async fn setup_python_ml_env(
    app_handle: tauri::AppHandle,
    state: State<'_, TrainableState>,
    install_cuda: Option<bool>,
    selected_packages: Option<Vec<String>>,
) -> Result<PythonMlEnvStatus, String> {
    if state
        .env_setup_active
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("Python ML environment setup is already in progress.".to_string());
    }
    state.cancel_env_setup.store(false, Ordering::Relaxed);
    let cancel = state.cancel_env_setup.clone();
    let active_flag = state.env_setup_active.clone();

    struct SetupGuard(Arc<AtomicBool>);
    impl Drop for SetupGuard {
        fn drop(&mut self) {
            self.0.store(false, Ordering::SeqCst);
        }
    }
    let _guard = SetupGuard(active_flag);

    let default_pkgs = vec![
        "torch".to_string(),
        "torchvision".to_string(),
        "ultralytics".to_string(),
        "onnx".to_string(),
        "onnxslim".to_string(),
    ];
    let wanted_pkgs = selected_packages.unwrap_or(default_pkgs);
    let total_steps = 3 + wanted_pkgs.len().max(1);
    let res: Result<PythonMlEnvStatus, String> = async {
        // Step 1: Ensure uv
        let uv_exe = match find_uv_binary() {
            Some(p) => {
                emit_env_progress(&app_handle, 1, total_steps, 8, "verifying", "uv", "Found uv package manager", Some(format!("Using uv: {}", p.display())), "running");
                p
            }
            None => {
                let dest = local_uv_binary();
                download_uv_binary(&dest, &app_handle, 1, total_steps, &cancel).await?;
                emit_env_progress(&app_handle, 1, total_steps, 14, "verifying", "uv", "uv ready", Some(format!("Installed to {}", dest.display())), "running");
                dest
            }
        };

        // Step 2: Install isolated Python 3.11
        run_uv_step(
            &app_handle,
            &uv_exe,
            &["python", "install", "3.11"],
            2,
            total_steps,
            20,
            "downloading",
            "python",
            "Installing isolated Python 3.11 runtime...",
            &cancel,
        )
        .await?;

        // Step 3: Create venv if needed
        let venv_dir = ml_venv_dir();
        let venv_str = venv_dir.to_string_lossy().to_string();
        if !ml_venv_python().exists() {
            run_uv_step(
                &app_handle,
                &uv_exe,
                &["venv", &venv_str, "--python", "3.11"],
                3,
                total_steps,
                30,
                "installing",
                "venv",
                "Creating isolated ML virtual environment...",
                &cancel,
            )
            .await?;
        } else {
            emit_env_progress(&app_handle, 3, total_steps, 30, "verifying", "venv", "Virtual environment already exists", None, "running");
        }

        let py_exe = ml_venv_python();
        let py_str = py_exe.to_string_lossy().to_string();
        let (has_gpu, _) = detect_nvidia_gpu();
        let use_cuda = install_cuda.unwrap_or(has_gpu);
        let torch_index = if use_cuda && (cfg!(target_os = "windows") || cfg!(target_os = "linux")) {
            "https://download.pytorch.org/whl/cu124"
        } else {
            "https://download.pytorch.org/whl/cpu"
        };

        // Step 4..N: Install selected packages one-by-one so partial progress is always preserved
        for (idx, pkg) in wanted_pkgs.iter().enumerate() {
            let step_num = 4 + idx;
            let pct = (35 + ((idx + 1) * 58 / wanted_pkgs.len().max(1))).min(95) as u8;
            let title = format!("Installing {}...", pkg);
            if pkg == "torch" || pkg == "torchvision" {
                run_uv_step(
                    &app_handle,
                    &uv_exe,
                    &["pip", "install", "--python", &py_str, pkg, "--index-url", torch_index],
                    step_num,
                    total_steps,
                    pct,
                    "downloading",
                    pkg,
                    &title,
                    &cancel,
                )
                .await?;
            } else {
                run_uv_step(
                    &app_handle,
                    &uv_exe,
                    &["pip", "install", "--python", &py_str, pkg],
                    step_num,
                    total_steps,
                    pct,
                    "downloading",
                    pkg,
                    &title,
                    &cancel,
                )
                .await?;
            }
        }

        emit_env_progress(&app_handle, total_steps, total_steps, 97, "verifying", "venv", "Verifying installed Python packages...", None, "running");
        let status = check_python_ml_env().await?;
        emit_env_progress(&app_handle, total_steps, total_steps, 100, "done", "venv", "AI Engine Ready!", None, "done");
        Ok(status)
    }
    .await;

    if let Err(ref e) = res {
        let st = if e.contains("cancelled") { "cancelled" } else { "error" };
        emit_env_progress(&app_handle, 0, total_steps, 0, st, "venv", e, Some(e.clone()), st);
    }
    res
}

pub fn ml_weights_dir() -> PathBuf {
    ml_runtime_root().join("weights")
}

#[tauri::command]
pub fn check_ultralytics_model_cached(model_weights: String) -> bool {
    let fname = Path::new(&model_weights)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(&model_weights);
    ml_weights_dir().join(fname).exists()
}

#[tauri::command]
pub async fn download_ultralytics_model(
    app_handle: tauri::AppHandle,
    state: State<'_, TrainableState>,
    model_weights: String,
) -> Result<String, String> {
    let fname = Path::new(&model_weights)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(&model_weights)
        .to_string();
    let weights_dir = ml_weights_dir();
    std::fs::create_dir_all(&weights_dir).map_err(|e| e.to_string())?;
    let dest = weights_dir.join(&fname);
    if dest.exists() {
        return Ok(dest.to_string_lossy().to_string());
    }

    state.cancel_env_setup.store(false, Ordering::Relaxed);
    let cancel = state.cancel_env_setup.clone();

    // Try fast direct streaming HTTP download with real byte/speed/ETA first
    let candidate_urls = [
        format!("https://github.com/ultralytics/assets/releases/download/v8.4.0/{}", fname),
        format!("https://github.com/ultralytics/assets/releases/download/v8.3.0/{}", fname),
    ];
    for url in &candidate_urls {
        if let Ok(bytes) = stream_download_to_file(
            url,
            &dest,
            &app_handle,
            1,
            2,
            10,
            85,
            "model",
            &format!("Downloading {}...", fname),
            &cancel,
        )
        .await
        {
            if bytes > 100_000 && dest.exists() {
                emit_env_progress(
                    &app_handle,
                    2,
                    2,
                    100,
                    "done",
                    "model",
                    &format!("Downloaded {} ({:.1} MB)!", fname, bytes as f64 / (1024.0 * 1024.0)),
                    None,
                    "done",
                );
                return Ok(dest.to_string_lossy().to_string());
            }
        }
        if cancel.load(Ordering::Relaxed) {
            return Err("Model download cancelled".to_string());
        }
    }

    let py_exe = ml_venv_python();
    if !py_exe.exists() {
        return Err("Install the Ultralytics Python Engine first before downloading pretrained weights.".to_string());
    }

    emit_env_progress(
        &app_handle,
        1,
        2,
        25,
        "downloading",
        "model",
        &format!("Downloading pretrained {} weights via Ultralytics...", fname),
        Some(format!("Fetching {} via Ultralytics...", fname)),
        "running",
    );

    let script = format!(
        "import shutil; from pathlib import Path; from ultralytics import YOLO; m = YOLO('{}'); src = Path(getattr(m, 'ckpt_path', '{}')); shutil.copy2(str(src), r'{}') if src.exists() else None; print('OK')",
        fname,
        fname,
        dest.to_string_lossy()
    );

    let mut cmd = tokio::process::Command::new(&py_exe);
    cmd.args(["-c", &script])
        .current_dir(&weights_dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd.spawn().map_err(|e| format!("Failed to start download: {}", e))?;
    loop {
        if cancel.load(Ordering::Relaxed) {
            let _ = child.kill().await;
            return Err("Model download cancelled".to_string());
        }
        match child.try_wait() {
            Ok(Some(st)) => {
                if st.success() && dest.exists() {
                    emit_env_progress(
                        &app_handle,
                        2,
                        2,
                        100,
                        "done",
                        "model",
                        &format!("Downloaded {} successfully!", fname),
                        None,
                        "done",
                    );
                    return Ok(dest.to_string_lossy().to_string());
                }
                return Err(format!("Failed to download {} (exit {})", fname, st));
            }
            Ok(None) => tokio::time::sleep(std::time::Duration::from_millis(150)).await,
            Err(e) => return Err(e.to_string()),
        }
    }
}

#[tauri::command]
pub fn cancel_python_ml_setup(state: State<'_, TrainableState>) -> bool {
    state.cancel_env_setup.store(true, Ordering::Relaxed);
    true
}
