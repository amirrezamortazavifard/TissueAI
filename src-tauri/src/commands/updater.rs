use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use futures::StreamExt;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::Emitter;
use tokio::sync::Mutex;

const GITHUB_OWNER: &str = "amirrezamortazavifard";
const GITHUB_REPO: &str = "TissueAI";
const GITHUB_RELEASES_URL: &str = "https://github.com/amirrezamortazavifard/TissueAI/releases";
const UPDATER_EVENT: &str = "app-updater:state";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum UpdaterPhase {
    Idle,
    Checking,
    Available,
    UpToDate,
    Downloading,
    Paused,
    Verifying,
    ReadyToInstall,
    Installing,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdaterReleaseInfo {
    pub version: String,
    pub tag_name: String,
    pub name: String,
    pub published_at: String,
    pub notes: String,
    pub html_url: String,
    pub asset_name: String,
    pub asset_size: u64,
    pub asset_digest: Option<String>,
    pub checksum_url: Option<String>,
    pub download_url: String,
    pub is_prerelease: bool,
    pub platform_label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdaterErrorInfo {
    pub code: String,
    pub message: String,
    pub hint: String,
    pub retryable: bool,
    pub fallback_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdaterSnapshot {
    pub phase: UpdaterPhase,
    pub channel: String,
    pub current_version: String,
    pub latest_release: Option<UpdaterReleaseInfo>,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percentage: f64,
    pub speed_bps: f64,
    pub eta_seconds: Option<u64>,
    pub downloaded_file_path: Option<String>,
    pub verified_sha256: Option<String>,
    pub last_checked_at: Option<String>,
    pub error: Option<UpdaterErrorInfo>,
}

impl Default for UpdaterSnapshot {
    fn default() -> Self {
        Self {
            phase: UpdaterPhase::Idle,
            channel: "stable".to_string(),
            current_version: env!("CARGO_PKG_VERSION").to_string(),
            latest_release: None,
            downloaded_bytes: 0,
            total_bytes: 0,
            percentage: 0.0,
            speed_bps: 0.0,
            eta_seconds: None,
            downloaded_file_path: None,
            verified_sha256: None,
            last_checked_at: None,
            error: None,
        }
    }
}

pub struct AppUpdaterState {
    pub snapshot: Arc<Mutex<UpdaterSnapshot>>,
    pub cancel_flag: Arc<AtomicBool>,
    pub pause_flag: Arc<AtomicBool>,
    pub active_gen: Arc<AtomicU64>,
    pub http: Client,
}

impl Default for AppUpdaterState {
    fn default() -> Self {
        let http = Client::builder()
            .connect_timeout(Duration::from_secs(15))
            .timeout(Duration::from_secs(1800))
            .redirect(reqwest::redirect::Policy::limited(10))
            .user_agent(format!("TissueAI-Updater/{}", env!("CARGO_PKG_VERSION")))
            .build()
            .unwrap_or_else(|_| Client::new());

        Self {
            snapshot: Arc::new(Mutex::new(UpdaterSnapshot::default())),
            cancel_flag: Arc::new(AtomicBool::new(false)),
            pause_flag: Arc::new(AtomicBool::new(false)),
            active_gen: Arc::new(AtomicU64::new(0)),
            http,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
struct GitHubAsset {
    name: String,
    size: u64,
    browser_download_url: String,
    #[serde(default)]
    digest: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct GitHubRelease {
    tag_name: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    published_at: Option<String>,
    html_url: String,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    prerelease: bool,
    #[serde(default)]
    assets: Vec<GitHubAsset>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ParsedSemver {
    major: u64,
    minor: u64,
    patch: u64,
    prerelease: Option<String>,
}

fn parse_semver(raw: &str) -> Option<ParsedSemver> {
    let trimmed = raw.trim().trim_start_matches(['v', 'V']);
    if trimmed.is_empty() {
        return None;
    }
    let no_build = trimmed.split('+').next().unwrap_or(trimmed);
    let mut parts = no_build.splitn(2, '-');
    let core = parts.next().unwrap_or("");
    let prerelease = parts
        .next()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let mut nums = core.split('.');
    let major = nums.next()?.parse::<u64>().ok()?;
    let minor = nums.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    let patch = nums.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    Some(ParsedSemver {
        major,
        minor,
        patch,
        prerelease,
    })
}

fn compare_prerelease(a: &str, b: &str) -> std::cmp::Ordering {
    let a_parts: Vec<&str> = a.split('.').collect();
    let b_parts: Vec<&str> = b.split('.').collect();
    for i in 0..a_parts.len().max(b_parts.len()) {
        match (a_parts.get(i), b_parts.get(i)) {
            (None, Some(_)) => return std::cmp::Ordering::Less,
            (Some(_), None) => return std::cmp::Ordering::Greater,
            (Some(x), Some(y)) => {
                let ord = match (x.parse::<u64>(), y.parse::<u64>()) {
                    (Ok(nx), Ok(ny)) => nx.cmp(&ny),
                    (Ok(_), Err(_)) => std::cmp::Ordering::Less,
                    (Err(_), Ok(_)) => std::cmp::Ordering::Greater,
                    (Err(_), Err(_)) => x.cmp(y),
                };
                if ord != std::cmp::Ordering::Equal {
                    return ord;
                }
            }
            (None, None) => break,
        }
    }
    std::cmp::Ordering::Equal
}

pub fn compare_semver(remote: &str, current: &str) -> std::cmp::Ordering {
    let Some(a) = parse_semver(remote) else {
        return std::cmp::Ordering::Equal;
    };
    let Some(b) = parse_semver(current) else {
        return std::cmp::Ordering::Greater;
    };
    let core_ord = (a.major, a.minor, a.patch).cmp(&(b.major, b.minor, b.patch));
    if core_ord != std::cmp::Ordering::Equal {
        return core_ord;
    }
    match (a.prerelease.as_deref(), b.prerelease.as_deref()) {
        (None, None) => std::cmp::Ordering::Equal,
        (None, Some(_)) => std::cmp::Ordering::Greater,
        (Some(_), None) => std::cmp::Ordering::Less,
        (Some(pa), Some(pb)) => compare_prerelease(pa, pb),
    }
}

fn updates_base_dir() -> PathBuf {
    let root = dirs::data_local_dir()
        .or_else(dirs::data_dir)
        .unwrap_or_else(std::env::temp_dir);
    root.join("TissueAI").join("updates")
}

fn sanitize_tag_dir(tag: &str) -> String {
    tag.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect()
}

fn is_ignored_metadata_asset(name_lower: &str) -> bool {
    name_lower.ends_with(".sig")
        || name_lower.ends_with(".sha256")
        || name_lower.ends_with(".sha256sum")
        || name_lower.ends_with(".sha512")
        || name_lower.ends_with(".blockmap")
        || name_lower.ends_with(".txt")
        || name_lower.ends_with(".json")
        || name_lower.ends_with(".yml")
        || name_lower.ends_with(".yaml")
}

fn select_platform_asset_for(
    assets: &[GitHubAsset],
    os: &str,
    arch: &str,
    prefer_appimage: bool,
) -> Option<(GitHubAsset, String)> {
    let arch_matches = |name: &str| -> i32 {
        match arch {
            "x86_64" => {
                if name.contains("arm64") || name.contains("aarch64") {
                    -50
                } else if name.contains("x64") || name.contains("x86_64") || name.contains("amd64") {
                    20
                } else {
                    0
                }
            }
            "aarch64" => {
                if name.contains("aarch64") || name.contains("arm64") {
                    25
                } else if name.contains("universal") {
                    10
                } else if name.contains("x64") || name.contains("x86_64") || name.contains("amd64") {
                    -50
                } else {
                    0
                }
            }
            _ => 0,
        }
    };

    let mut best: Option<(i32, &GitHubAsset)> = None;
    for asset in assets {
        let lower = asset.name.to_lowercase();
        if is_ignored_metadata_asset(&lower) {
            continue;
        }
        let arch_score = arch_matches(&lower);
        if arch_score < 0 {
            continue;
        }

        let os_score = match os {
            "windows" => {
                if lower.ends_with("-setup.exe") || lower.ends_with(".exe") {
                    100
                } else if lower.ends_with(".msi") {
                    85
                } else {
                    continue;
                }
            }
            "macos" => {
                if lower.ends_with(".dmg") {
                    100
                } else if lower.ends_with(".app.tar.gz") {
                    90
                } else {
                    continue;
                }
            }
            "linux" => {
                if lower.ends_with(".appimage") {
                    if prefer_appimage { 110 } else { 95 }
                } else if lower.ends_with(".deb") {
                    if prefer_appimage { 80 } else { 100 }
                } else if lower.ends_with(".rpm") {
                    70
                } else {
                    continue;
                }
            }
            _ => continue,
        };

        let total = os_score + arch_score;
        if best.map_or(true, |(s, _)| total > s) {
            best = Some((total, asset));
        }
    }

    best.map(|(_, a)| (a.clone(), format!("{} / {}", os, arch)))
}

fn find_checksum_asset(assets: &[GitHubAsset], target_asset_name: &str) -> Option<String> {
    let lower_target = target_asset_name.to_lowercase();
    for a in assets {
        let l = a.name.to_lowercase();
        if l == format!("{}.sha256", lower_target) || l == format!("{}.sha256sum", lower_target) {
            return Some(a.browser_download_url.clone());
        }
    }
    for a in assets {
        let l = a.name.to_lowercase();
        if l.contains("sha256sums") || l == "checksums.txt" || l == "sha256.txt" {
            return Some(a.browser_download_url.clone());
        }
    }
    None
}

fn extract_sha256_from_text(text: &str, asset_name: &str) -> Option<String> {
    let mut fallback_hash: Option<String> = None;
    for line in text.lines() {
        let hex_token = line
            .split(|c: char| c.is_whitespace() || c == ':' || c == '`' || c == '*')
            .find(|tok| tok.len() == 64 && tok.bytes().all(|b| b.is_ascii_hexdigit()));
        if let Some(hash) = hex_token {
            if line.contains(asset_name) {
                return Some(hash.to_ascii_lowercase());
            }
            if fallback_hash.is_none() && text.lines().count() <= 3 {
                fallback_hash = Some(hash.to_ascii_lowercase());
            }
        }
    }
    fallback_hash
}

fn normalize_expected_digest(raw: Option<&str>) -> Option<String> {
    let val = raw?.trim();
    let stripped = val
        .strip_prefix("sha256:")
        .or_else(|| val.strip_prefix("SHA256:"))
        .unwrap_or(val)
        .trim();
    if stripped.len() == 64 && stripped.bytes().all(|b| b.is_ascii_hexdigit()) {
        Some(stripped.to_ascii_lowercase())
    } else {
        None
    }
}

fn compute_file_sha256(path: &Path) -> Result<String, String> {
    let mut file = File::open(path).map_err(|e| format!("Failed to open file for SHA-256: {}", e))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf).map_err(|e| format!("Failed to read file for SHA-256: {}", e))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let digest = hasher.finalize();
    Ok(digest.iter().map(|b| format!("{:02x}", b)).collect())
}

fn verify_binary_magic(path: &Path, asset_name: &str) -> Result<(), String> {
    let mut file = File::open(path).map_err(|e| format!("Cannot inspect downloaded file: {}", e))?;
    let mut head = [0u8; 64];
    let n = file.read(&mut head).map_err(|e| format!("Cannot read file header: {}", e))?;
    if n < 16 {
        return Err("Downloaded installer is unexpectedly empty or truncated.".to_string());
    }
    let slice = &head[..n];
    // Reject accidental HTML / JSON error pages saved instead of binary
    let text_prefix = String::from_utf8_lossy(slice).trim_start().to_ascii_lowercase();
    if text_prefix.starts_with("<!doctype")
        || text_prefix.starts_with("<html")
        || text_prefix.starts_with("{\"message\"")
    {
        return Err("Server returned a web page or API error instead of the installer binary.".to_string());
    }

    let lower = asset_name.to_ascii_lowercase();
    if lower.ends_with(".exe") && &slice[..2] != b"MZ" {
        return Err("Invalid Windows executable signature (expected MZ header).".to_string());
    }
    if lower.ends_with(".msi") && slice[..4] != [0xD0, 0xCF, 0x11, 0xE0] {
        return Err("Invalid Windows MSI package header.".to_string());
    }
    if lower.ends_with(".appimage") && slice[..4] != [0x7F, b'E', b'L', b'F'] {
        return Err("Invalid Linux AppImage ELF header.".to_string());
    }
    if lower.ends_with(".deb") && &slice[..7] != b"!<arch>" {
        return Err("Invalid Debian package header.".to_string());
    }
    if (lower.ends_with(".tar.gz") || lower.ends_with(".tgz")) && slice[..2] != [0x1F, 0x8B] {
        return Err("Invalid gzip archive header.".to_string());
    }
    Ok(())
}

fn classify_reqwest_error(err: &reqwest::Error, fallback_url: Option<String>) -> UpdaterErrorInfo {
    if err.is_timeout() {
        return UpdaterErrorInfo {
            code: "timeout".to_string(),
            message: "Connection to GitHub release server timed out.".to_string(),
            hint: "Verify internet connectivity or retry when your network is stable.".to_string(),
            retryable: true,
            fallback_url,
        };
    }
    if err.is_connect() {
        return UpdaterErrorInfo {
            code: "network".to_string(),
            message: "Could not reach GitHub update servers.".to_string(),
            hint: "Check your internet connection, DNS, firewall, or proxy/VPN settings and try again."
                .to_string(),
            retryable: true,
            fallback_url,
        };
    }
    UpdaterErrorInfo {
        code: "network".to_string(),
        message: format!("Network error during update request: {}", err),
        hint: "Try again in a moment or download manually from GitHub Releases.".to_string(),
        retryable: true,
        fallback_url,
    }
}

fn emit_snapshot(app: &tauri::AppHandle, snap: &UpdaterSnapshot) {
    let _ = app.emit(UPDATER_EVENT, snap);
}

#[tauri::command]
pub async fn updater_get_state(state: tauri::State<'_, AppUpdaterState>) -> Result<UpdaterSnapshot, String> {
    Ok(state.snapshot.lock().await.clone())
}

#[tauri::command]
pub async fn updater_check(
    app: tauri::AppHandle,
    channel: Option<String>,
    force: Option<bool>,
    state: tauri::State<'_, AppUpdaterState>,
) -> Result<UpdaterSnapshot, String> {
    let resolved_channel = channel
        .filter(|c| c.eq_ignore_ascii_case("beta") || c.eq_ignore_ascii_case("stable"))
        .map(|c| c.to_ascii_lowercase())
        .unwrap_or_else(|| "stable".to_string());

    {
        let mut guard = state.snapshot.lock().await;
        if !force.unwrap_or(false)
            && matches!(
                guard.phase,
                UpdaterPhase::Downloading | UpdaterPhase::Verifying | UpdaterPhase::Installing
            )
        {
            return Ok(guard.clone());
        }
        guard.phase = UpdaterPhase::Checking;
        guard.channel = resolved_channel.clone();
        guard.error = None;
        emit_snapshot(&app, &guard);
    }

    let endpoint = if resolved_channel == "beta" {
        format!(
            "https://api.github.com/repos/{}/{}/releases?per_page=10",
            GITHUB_OWNER, GITHUB_REPO
        )
    } else {
        format!(
            "https://api.github.com/repos/{}/{}/releases/latest",
            GITHUB_OWNER, GITHUB_REPO
        )
    };

    let response = match state
        .http
        .get(&endpoint)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            let err_info = classify_reqwest_error(&e, Some(GITHUB_RELEASES_URL.to_string()));
            let mut guard = state.snapshot.lock().await;
            guard.phase = UpdaterPhase::Error;
            guard.error = Some(err_info);
            guard.last_checked_at = Some(chrono::Utc::now().to_rfc3339());
            emit_snapshot(&app, &guard);
            return Ok(guard.clone());
        }
    };

    let status = response.status();
    if !status.is_success() {
        let rate_remaining = response
            .headers()
            .get("x-ratelimit-remaining")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.parse::<u64>().ok());
        let rate_reset = response
            .headers()
            .get("x-ratelimit-reset")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.parse::<i64>().ok());

        let err_info = if status.as_u16() == 404 {
            UpdaterErrorInfo {
                code: "no_release".to_string(),
                message: "No published GitHub release was found for this repository yet.".to_string(),
                hint: "Once a release tag (v*) finishes building on GitHub Releases, in-app updates will appear automatically."
                    .to_string(),
                retryable: true,
                fallback_url: Some(GITHUB_RELEASES_URL.to_string()),
            }
        } else if (status.as_u16() == 403 || status.as_u16() == 429) && rate_remaining == Some(0) {
            let wait_hint = rate_reset
                .map(|ts| {
                    let mins = ((ts - chrono::Utc::now().timestamp()).max(60) + 59) / 60;
                    format!("GitHub API limit will reset in ~{} minute(s).", mins)
                })
                .unwrap_or_else(|| "Please try checking again in a few minutes.".to_string());
            UpdaterErrorInfo {
                code: "rate_limit".to_string(),
                message: "GitHub API rate limit temporarily reached.".to_string(),
                hint: wait_hint,
                retryable: true,
                fallback_url: Some(GITHUB_RELEASES_URL.to_string()),
            }
        } else {
            UpdaterErrorInfo {
                code: "network".to_string(),
                message: format!("Update check failed (HTTP {}).", status.as_u16()),
                hint: "Try again shortly or view releases directly on GitHub.".to_string(),
                retryable: true,
                fallback_url: Some(GITHUB_RELEASES_URL.to_string()),
            }
        };

        let mut guard = state.snapshot.lock().await;
        guard.phase = UpdaterPhase::Error;
        guard.error = Some(err_info);
        guard.last_checked_at = Some(chrono::Utc::now().to_rfc3339());
        emit_snapshot(&app, &guard);
        return Ok(guard.clone());
    }

    let picked_release: Option<GitHubRelease> = if resolved_channel == "beta" {
        let list: Vec<GitHubRelease> = response
            .json()
            .await
            .map_err(|e| format!("Failed to parse releases list: {}", e))?;
        list.into_iter()
            .filter(|r| !r.draft && !r.assets.is_empty())
            .max_by(|a, b| compare_semver(&a.tag_name, &b.tag_name))
    } else {
        let rel: GitHubRelease = response
            .json()
            .await
            .map_err(|e| format!("Failed to parse release metadata: {}", e))?;
        Some(rel)
    };

    let Some(release) = picked_release else {
        let mut guard = state.snapshot.lock().await;
        guard.phase = UpdaterPhase::Error;
        guard.error = Some(UpdaterErrorInfo {
            code: "no_release".to_string(),
            message: "No downloadable release found on GitHub.".to_string(),
            hint: "Check GitHub Releases manually to verify release artifacts.".to_string(),
            retryable: true,
            fallback_url: Some(GITHUB_RELEASES_URL.to_string()),
        });
        guard.last_checked_at = Some(chrono::Utc::now().to_rfc3339());
        emit_snapshot(&app, &guard);
        return Ok(guard.clone());
    };

    let current_version = app.package_info().version.to_string();
    let remote_version = release.tag_name.trim_start_matches(['v', 'V']).to_string();
    let prefer_appimage = std::env::var("APPIMAGE").map(|v| !v.is_empty()).unwrap_or(false);
    let selected_asset = select_platform_asset_for(
        &release.assets,
        std::env::consts::OS,
        std::env::consts::ARCH,
        prefer_appimage,
    );

    let is_newer = compare_semver(&remote_version, &current_version) == std::cmp::Ordering::Greater;
    let notes_raw = release.body.unwrap_or_default();

    let (asset, platform_label) = match selected_asset {
        Some(pair) => pair,
        None => {
            let mut guard = state.snapshot.lock().await;
            guard.current_version = current_version;
            guard.last_checked_at = Some(chrono::Utc::now().to_rfc3339());
            if !is_newer {
                guard.phase = UpdaterPhase::UpToDate;
                guard.latest_release = None;
                guard.error = None;
            } else {
                guard.phase = UpdaterPhase::Error;
                guard.error = Some(UpdaterErrorInfo {
                    code: "asset_missing".to_string(),
                    message: format!(
                        "Release v{} has no installer package for {} ({}).",
                        remote_version,
                        std::env::consts::OS,
                        std::env::consts::ARCH
                    ),
                    hint: "Build artifacts may still be uploading to GitHub Actions, or download manually from the release page."
                        .to_string(),
                    retryable: true,
                    fallback_url: Some(release.html_url),
                });
            }
            emit_snapshot(&app, &guard);
            return Ok(guard.clone());
        }
    };

    let expected_digest = normalize_expected_digest(asset.digest.as_deref())
        .or_else(|| extract_sha256_from_text(&notes_raw, &asset.name));
    let checksum_url = find_checksum_asset(&release.assets, &asset.name);

    let rel_info = UpdaterReleaseInfo {
        version: remote_version.clone(),
        tag_name: release.tag_name.clone(),
        name: release
            .name
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| format!("TissueAI v{}", remote_version)),
        published_at: release.published_at.unwrap_or_default(),
        notes: notes_raw,
        html_url: release.html_url,
        asset_name: asset.name.clone(),
        asset_size: asset.size,
        asset_digest: expected_digest.clone(),
        checksum_url,
        download_url: asset.browser_download_url,
        is_prerelease: release.prerelease,
        platform_label,
    };

    let mut guard = state.snapshot.lock().await;
    guard.current_version = current_version;
    guard.latest_release = Some(rel_info.clone());
    guard.last_checked_at = Some(chrono::Utc::now().to_rfc3339());
    guard.error = None;
    guard.speed_bps = 0.0;
    guard.eta_seconds = None;

    if !is_newer {
        guard.phase = UpdaterPhase::UpToDate;
        guard.downloaded_bytes = 0;
        guard.total_bytes = 0;
        guard.percentage = 0.0;
        guard.downloaded_file_path = None;
        guard.verified_sha256 = None;
        emit_snapshot(&app, &guard);
        return Ok(guard.clone());
    }

    // Check if verified installer for this tag already exists on disk (instant Resume like Telegram!)
    let target_dir = updates_base_dir().join(sanitize_tag_dir(&rel_info.tag_name));
    let final_path = target_dir.join(&rel_info.asset_name);
    let part_path = target_dir.join(format!("{}.part", rel_info.asset_name));

    if final_path.is_file() {
        let on_disk_size = fs::metadata(&final_path).map(|m| m.len()).unwrap_or(0);
        let size_ok = rel_info.asset_size == 0 || on_disk_size == rel_info.asset_size;
        if size_ok && verify_binary_magic(&final_path, &rel_info.asset_name).is_ok() {
            let sha_ok = match (&rel_info.asset_digest, compute_file_sha256(&final_path)) {
                (Some(expected), Ok(actual)) => {
                    if &actual == expected {
                        Some(actual)
                    } else {
                        None
                    }
                }
                (None, Ok(actual)) => Some(actual),
                _ => None,
            };
            if let Some(verified_hash) = sha_ok {
                guard.phase = UpdaterPhase::ReadyToInstall;
                guard.downloaded_bytes = on_disk_size;
                guard.total_bytes = on_disk_size;
                guard.percentage = 100.0;
                guard.downloaded_file_path = Some(final_path.to_string_lossy().to_string());
                guard.verified_sha256 = Some(verified_hash);
                emit_snapshot(&app, &guard);
                return Ok(guard.clone());
            }
        }
        let _ = fs::remove_file(&final_path);
    }

    if part_path.is_file() {
        let part_len = fs::metadata(&part_path).map(|m| m.len()).unwrap_or(0);
        guard.downloaded_bytes = part_len;
        guard.total_bytes = rel_info.asset_size;
        guard.percentage = if rel_info.asset_size > 0 {
            ((part_len as f64 / rel_info.asset_size as f64) * 100.0).min(99.9)
        } else {
            0.0
        };
    } else {
        guard.downloaded_bytes = 0;
        guard.total_bytes = rel_info.asset_size;
        guard.percentage = 0.0;
    }

    guard.phase = UpdaterPhase::Available;
    guard.downloaded_file_path = None;
    guard.verified_sha256 = None;
    emit_snapshot(&app, &guard);
    Ok(guard.clone())
}

#[tauri::command]
pub async fn updater_download(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppUpdaterState>,
) -> Result<(), String> {
    let release = {
        let mut guard = state.snapshot.lock().await;
        if matches!(
            guard.phase,
            UpdaterPhase::Downloading | UpdaterPhase::Verifying | UpdaterPhase::Installing
        ) {
            return Ok(());
        }
        if guard.phase == UpdaterPhase::ReadyToInstall {
            return Ok(());
        }
        let Some(rel) = guard.latest_release.clone() else {
            return Err("No update release loaded. Check for updates first.".to_string());
        };
        guard.phase = UpdaterPhase::Downloading;
        guard.error = None;
        guard.speed_bps = 0.0;
        guard.eta_seconds = None;
        emit_snapshot(&app, &guard);
        rel
    };

    state.cancel_flag.store(false, Ordering::SeqCst);
    state.pause_flag.store(false, Ordering::SeqCst);
    let my_gen = state.active_gen.fetch_add(1, Ordering::SeqCst) + 1;

    let snap_arc = Arc::clone(&state.snapshot);
    let cancel_flag = Arc::clone(&state.cancel_flag);
    let pause_flag = Arc::clone(&state.pause_flag);
    let active_gen = Arc::clone(&state.active_gen);
    let http = state.http.clone();

    tokio::spawn(async move {
        let target_dir = updates_base_dir().join(sanitize_tag_dir(&release.tag_name));
        if let Err(e) = fs::create_dir_all(&target_dir) {
            let mut guard = snap_arc.lock().await;
            guard.phase = UpdaterPhase::Error;
            guard.error = Some(UpdaterErrorInfo {
                code: "disk_space".to_string(),
                message: format!("Cannot prepare update cache folder: {}", e),
                hint: "Verify write permissions to AppData/Local.".to_string(),
                retryable: true,
                fallback_url: Some(release.html_url),
            });
            emit_snapshot(&app, &guard);
            return;
        }

        let part_path = target_dir.join(format!("{}.part", release.asset_name));
        let final_path = target_dir.join(&release.asset_name);

        let mut existing_len = fs::metadata(&part_path).map(|m| m.len()).unwrap_or(0);
        if release.asset_size > 0 && existing_len > release.asset_size {
            let _ = fs::remove_file(&part_path);
            existing_len = 0;
        }

        let mut req = http.get(&release.download_url);
        if existing_len > 0 {
            req = req.header("Range", format!("bytes={}-", existing_len));
        }

        let mut response = match req.send().await {
            Ok(r) => r,
            Err(e) => {
                if active_gen.load(Ordering::SeqCst) != my_gen {
                    return;
                }
                let mut guard = snap_arc.lock().await;
                guard.phase = UpdaterPhase::Error;
                guard.error = Some(classify_reqwest_error(&e, Some(release.html_url)));
                emit_snapshot(&app, &guard);
                return;
            }
        };

        // Handle 416 Range Not Satisfiable by restarting cleanly
        if response.status().as_u16() == 416 && existing_len > 0 {
            let _ = fs::remove_file(&part_path);
            existing_len = 0;
            match http.get(&release.download_url).send().await {
                Ok(r) => response = r,
                Err(e) => {
                    let mut guard = snap_arc.lock().await;
                    guard.phase = UpdaterPhase::Error;
                    guard.error = Some(classify_reqwest_error(&e, Some(release.html_url)));
                    emit_snapshot(&app, &guard);
                    return;
                }
            }
        }

        if !response.status().is_success() {
            let mut guard = snap_arc.lock().await;
            guard.phase = UpdaterPhase::Error;
            guard.error = Some(UpdaterErrorInfo {
                code: "network".to_string(),
                message: format!(
                    "Failed to download update asset (HTTP {}).",
                    response.status().as_u16()
                ),
                hint: "Try again or download directly from the GitHub Releases page.".to_string(),
                retryable: true,
                fallback_url: Some(release.html_url),
            });
            emit_snapshot(&app, &guard);
            return;
        }

        let is_resumed = response.status().as_u16() == 206 && existing_len > 0;
        let start_offset = if is_resumed { existing_len } else { 0 };
        let content_len = response.content_length().unwrap_or(0);
        let expected_total = if is_resumed && content_len > 0 {
            start_offset + content_len
        } else if content_len > 0 {
            content_len
        } else {
            release.asset_size
        };

        let file_res = if is_resumed {
            OpenOptions::new().create(true).append(true).open(&part_path)
        } else {
            File::create(&part_path)
        };
        let mut file = match file_res {
            Ok(f) => f,
            Err(e) => {
                let mut guard = snap_arc.lock().await;
                guard.phase = UpdaterPhase::Error;
                guard.error = Some(UpdaterErrorInfo {
                    code: "disk_space".to_string(),
                    message: format!("Cannot open temporary update file: {}", e),
                    hint: "Check available disk space and antivirus permissions.".to_string(),
                    retryable: true,
                    fallback_url: Some(release.html_url),
                });
                emit_snapshot(&app, &guard);
                return;
            }
        };

        let mut downloaded = start_offset;
        let mut window_bytes: u64 = 0;
        let mut window_start = Instant::now();
        let mut last_emit = Instant::now();
        let mut ema_speed: f64 = 0.0;
        let mut stream = response.bytes_stream();

        while let Some(chunk_res) = stream.next().await {
            if active_gen.load(Ordering::SeqCst) != my_gen {
                return;
            }
            if cancel_flag.load(Ordering::SeqCst) {
                drop(file);
                let _ = fs::remove_file(&part_path);
                let mut guard = snap_arc.lock().await;
                guard.phase = UpdaterPhase::Available;
                guard.downloaded_bytes = 0;
                guard.percentage = 0.0;
                guard.speed_bps = 0.0;
                guard.eta_seconds = None;
                guard.error = None;
                emit_snapshot(&app, &guard);
                return;
            }
            if pause_flag.load(Ordering::SeqCst) {
                let _ = file.flush();
                let mut guard = snap_arc.lock().await;
                guard.phase = UpdaterPhase::Paused;
                guard.downloaded_bytes = downloaded;
                guard.total_bytes = expected_total;
                guard.percentage = if expected_total > 0 {
                    (downloaded as f64 / expected_total as f64) * 100.0
                } else {
                    0.0
                };
                guard.speed_bps = 0.0;
                guard.eta_seconds = None;
                emit_snapshot(&app, &guard);
                return;
            }

            let chunk = match chunk_res {
                Ok(c) => c,
                Err(e) => {
                    let _ = file.flush();
                    let mut guard = snap_arc.lock().await;
                    guard.phase = UpdaterPhase::Error;
                    guard.downloaded_bytes = downloaded;
                    guard.total_bytes = expected_total;
                    guard.speed_bps = 0.0;
                    guard.eta_seconds = None;
                    guard.error = Some(classify_reqwest_error(&e, Some(release.html_url)));
                    emit_snapshot(&app, &guard);
                    return;
                }
            };

            if let Err(e) = file.write_all(&chunk) {
                let mut guard = snap_arc.lock().await;
                guard.phase = UpdaterPhase::Error;
                guard.error = Some(UpdaterErrorInfo {
                    code: "disk_space".to_string(),
                    message: format!("Disk write error while downloading update: {}", e),
                    hint: "Ensure sufficient free disk space in AppData/Local.".to_string(),
                    retryable: true,
                    fallback_url: Some(release.html_url),
                });
                emit_snapshot(&app, &guard);
                return;
            }

            let len = chunk.len() as u64;
            downloaded += len;
            window_bytes += len;

            let win_elapsed = window_start.elapsed().as_secs_f64();
            if win_elapsed >= 0.4 {
                let inst_speed = window_bytes as f64 / win_elapsed;
                ema_speed = if ema_speed <= 0.0 {
                    inst_speed
                } else {
                    ema_speed * 0.65 + inst_speed * 0.35
                };
                window_bytes = 0;
                window_start = Instant::now();
            }

            if last_emit.elapsed() >= Duration::from_millis(120) {
                let pct = if expected_total > 0 {
                    ((downloaded as f64 / expected_total as f64) * 100.0).min(99.9)
                } else {
                    0.0
                };
                let eta = if expected_total > downloaded && ema_speed > 100.0 {
                    Some(((expected_total - downloaded) as f64 / ema_speed).ceil() as u64)
                } else {
                    None
                };
                let mut guard = snap_arc.lock().await;
                guard.downloaded_bytes = downloaded;
                guard.total_bytes = expected_total;
                guard.percentage = pct;
                guard.speed_bps = ema_speed;
                guard.eta_seconds = eta;
                emit_snapshot(&app, &guard);
                last_emit = Instant::now();
            }
        }

        if let Err(e) = file.flush() {
            let mut guard = snap_arc.lock().await;
            guard.phase = UpdaterPhase::Error;
            guard.error = Some(UpdaterErrorInfo {
                code: "disk_space".to_string(),
                message: format!("Failed to flush update file: {}", e),
                hint: "Check available disk space and retry.".to_string(),
                retryable: true,
                fallback_url: Some(release.html_url),
            });
            emit_snapshot(&app, &guard);
            return;
        }
        drop(file);

        // Transition to Verifying phase
        {
            let mut guard = snap_arc.lock().await;
            guard.phase = UpdaterPhase::Verifying;
            guard.downloaded_bytes = downloaded;
            guard.total_bytes = expected_total.max(downloaded);
            guard.percentage = 100.0;
            guard.speed_bps = 0.0;
            guard.eta_seconds = None;
            emit_snapshot(&app, &guard);
        }

        // Resolve optional companion .sha256 file if asset.digest wasn't present
        let mut expected_sha = release.asset_digest.clone();
        if expected_sha.is_none() {
            if let Some(ref c_url) = release.checksum_url {
                if let Ok(resp) = http.get(c_url).send().await {
                    if resp.status().is_success() {
                        if let Ok(txt) = resp.text().await {
                            expected_sha = extract_sha256_from_text(&txt, &release.asset_name);
                        }
                    }
                }
            }
        }

        let part_clone = part_path.clone();
        let asset_name_clone = release.asset_name.clone();
        let verify_res = tokio::task::spawn_blocking(move || -> Result<String, (String, String)> {
            if let Err(e) = verify_binary_magic(&part_clone, &asset_name_clone) {
                return Err(("invalid_binary".to_string(), e));
            }
            let actual_sha = compute_file_sha256(&part_clone)
                .map_err(|e| ("checksum_mismatch".to_string(), e))?;
            if let Some(ref expected) = expected_sha {
                if &actual_sha != expected {
                    return Err((
                        "checksum_mismatch".to_string(),
                        format!(
                            "SHA-256 verification failed (expected {}, got {}).",
                            &expected[..12],
                            &actual_sha[..12]
                        ),
                    ));
                }
            }
            Ok(actual_sha)
        })
        .await;

        let verified_hash = match verify_res {
            Ok(Ok(h)) => h,
            Ok(Err((code, msg))) => {
                let _ = fs::remove_file(&part_path);
                let mut guard = snap_arc.lock().await;
                guard.phase = UpdaterPhase::Error;
                guard.downloaded_bytes = 0;
                guard.percentage = 0.0;
                guard.error = Some(UpdaterErrorInfo {
                    code,
                    message: msg,
                    hint: "The corrupted partial download was purged cleanly. Click Retry to download a fresh copy."
                        .to_string(),
                    retryable: true,
                    fallback_url: Some(release.html_url),
                });
                emit_snapshot(&app, &guard);
                return;
            }
            Err(e) => {
                let mut guard = snap_arc.lock().await;
                guard.phase = UpdaterPhase::Error;
                guard.error = Some(UpdaterErrorInfo {
                    code: "unknown".to_string(),
                    message: format!("Verification task failed: {}", e),
                    hint: "Retry the download.".to_string(),
                    retryable: true,
                    fallback_url: Some(release.html_url),
                });
                emit_snapshot(&app, &guard);
                return;
            }
        };

        if final_path.exists() {
            let _ = fs::remove_file(&final_path);
        }
        if let Err(e) = fs::rename(&part_path, &final_path) {
            let mut guard = snap_arc.lock().await;
            guard.phase = UpdaterPhase::Error;
            guard.error = Some(UpdaterErrorInfo {
                code: "disk_space".to_string(),
                message: format!("Failed to finalize installer file: {}", e),
                hint: "An antivirus or lock may have held the file briefly. Click Retry.".to_string(),
                retryable: true,
                fallback_url: Some(release.html_url),
            });
            emit_snapshot(&app, &guard);
            return;
        }

        let final_size = fs::metadata(&final_path).map(|m| m.len()).unwrap_or(downloaded);
        let mut guard = snap_arc.lock().await;
        guard.phase = UpdaterPhase::ReadyToInstall;
        guard.downloaded_bytes = final_size;
        guard.total_bytes = final_size;
        guard.percentage = 100.0;
        guard.downloaded_file_path = Some(final_path.to_string_lossy().to_string());
        guard.verified_sha256 = Some(verified_hash);
        guard.error = None;
        emit_snapshot(&app, &guard);
    });

    Ok(())
}

#[tauri::command]
pub async fn updater_pause(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppUpdaterState>,
) -> Result<(), String> {
    state.pause_flag.store(true, Ordering::SeqCst);
    let guard = state.snapshot.lock().await;
    emit_snapshot(&app, &guard);
    Ok(())
}

#[tauri::command]
pub async fn updater_cancel(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppUpdaterState>,
) -> Result<(), String> {
    state.cancel_flag.store(true, Ordering::SeqCst);
    let mut guard = state.snapshot.lock().await;
    if let Some(ref rel) = guard.latest_release {
        let part_path = updates_base_dir()
            .join(sanitize_tag_dir(&rel.tag_name))
            .join(format!("{}.part", rel.asset_name));
        let _ = fs::remove_file(&part_path);
        guard.phase = UpdaterPhase::Available;
    } else {
        guard.phase = UpdaterPhase::Idle;
    }
    guard.downloaded_bytes = 0;
    guard.percentage = 0.0;
    guard.speed_bps = 0.0;
    guard.eta_seconds = None;
    guard.downloaded_file_path = None;
    guard.error = None;
    emit_snapshot(&app, &guard);
    Ok(())
}

#[cfg(target_os = "windows")]
fn ps_escape_single_quoted(s: &str) -> String {
    s.replace('\'', "''")
}

#[tauri::command]
pub async fn updater_install_and_relaunch(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppUpdaterState>,
) -> Result<(), String> {
    let (installer_path, fallback_url) = {
        let mut guard = state.snapshot.lock().await;
        let Some(ref p) = guard.downloaded_file_path else {
            return Err("No verified update installer is ready on disk.".to_string());
        };
        let path_buf = PathBuf::from(p);
        if !path_buf.is_file() {
            guard.phase = UpdaterPhase::Available;
            guard.downloaded_file_path = None;
            emit_snapshot(&app, &guard);
            return Err("Downloaded installer file is missing. Please download it again.".to_string());
        }
        guard.phase = UpdaterPhase::Installing;
        guard.error = None;
        emit_snapshot(&app, &guard);
        (
            path_buf,
            guard.latest_release.as_ref().map(|r| r.html_url.clone()),
        )
    };

    let current_exe = std::env::current_exe()
        .map_err(|e| format!("Failed to locate running executable: {}", e))?;
    let current_pid = std::process::id();
    let lower_name = installer_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    let launch_res: Result<(), String> = (|| {
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;

            let script_path = std::env::temp_dir().join(format!("tissueai_update_{}.ps1", current_pid));
            let installer_esc = ps_escape_single_quoted(&installer_path.to_string_lossy());
            let exe_esc = ps_escape_single_quoted(&current_exe.to_string_lossy());
            let script_esc = ps_escape_single_quoted(&script_path.to_string_lossy());

            let install_cmd = if lower_name.ends_with(".msi") {
                format!(
                    "$proc = Start-Process -FilePath 'msiexec.exe' -ArgumentList @('/i', '\"{}\"','/passive','/norestart') -PassThru -Wait",
                    installer_esc
                )
            } else {
                format!(
                    "$proc = Start-Process -FilePath '{}' -ArgumentList '/S' -PassThru -Wait\n\
                     if ($proc.ExitCode -ne 0) {{\n\
                       Start-Process -FilePath '{}' -Wait\n\
                     }}",
                    installer_esc, installer_esc
                )
            };

            let script_body = format!(
                "$ErrorActionPreference = 'SilentlyContinue'\n\
                 try {{ Wait-Process -Id {pid} -Timeout 15 }} catch {{}}\n\
                 Start-Sleep -Milliseconds 350\n\
                 {install}\n\
                 $candidates = @(\n\
                   '{exe}',\n\
                   (Join-Path $env:LOCALAPPDATA 'TissueAI\\TissueAI.exe'),\n\
                   (Join-Path $env:ProgramFiles 'TissueAI\\TissueAI.exe')\n\
                 )\n\
                 foreach ($c in $candidates) {{\n\
                   if ($c -and (Test-Path $c)) {{ Start-Process -FilePath $c; break }}\n\
                 }}\n\
                 Remove-Item -LiteralPath '{script}' -Force -ErrorAction SilentlyContinue\n",
                pid = current_pid,
                install = install_cmd,
                exe = exe_esc,
                script = script_esc,
            );

            fs::write(&script_path, script_body)
                .map_err(|e| format!("Failed to stage updater launcher script: {}", e))?;

            std::process::Command::new("powershell.exe")
                .args([
                    "-NoProfile",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-WindowStyle",
                    "Hidden",
                    "-File",
                    &script_path.to_string_lossy(),
                ])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| format!("Failed to launch Windows updater trampoline: {}", e))?;

            return Ok(());
        }

        #[cfg(target_os = "macos")]
        {
            let _ = (current_exe, current_pid, lower_name);
            std::process::Command::new("open")
                .arg(&installer_path)
                .spawn()
                .map_err(|e| format!("Failed to open macOS installer: {}", e))?;
            return Ok(());
        }

        #[cfg(target_os = "linux")]
        {
            if lower_name.ends_with(".appimage") {
                if let Ok(appimage_target) = std::env::var("APPIMAGE") {
                    if !appimage_target.is_empty() {
                        let script = format!(
                            "sleep 1; chmod +x '{src}'; mv -f '{src}' '{dst}'; exec '{dst}' &",
                            src = installer_path.to_string_lossy().replace('\'', "'\\''"),
                            dst = appimage_target.replace('\'', "'\\''"),
                        );
                        std::process::Command::new("sh")
                            .args(["-c", &script])
                            .spawn()
                            .map_err(|e| format!("Failed to schedule AppImage replacement: {}", e))?;
                        return Ok(());
                    }
                }
            }
            let _ = (current_exe, current_pid);
            std::process::Command::new("xdg-open")
                .arg(&installer_path)
                .spawn()
                .map_err(|e| format!("Failed to open Linux installer package: {}", e))?;
            return Ok(());
        }

        #[allow(unreachable_code)]
        Err("Unsupported operating system for automated update installation.".to_string())
    })();

    if let Err(err_msg) = launch_res {
        let mut guard = state.snapshot.lock().await;
        guard.phase = UpdaterPhase::Error;
        guard.error = Some(UpdaterErrorInfo {
            code: "install_failed".to_string(),
            message: err_msg.clone(),
            hint: "You can open the downloaded installer folder and run the setup manually."
                .to_string(),
            retryable: true,
            fallback_url,
        });
        emit_snapshot(&app, &guard);
        return Err(err_msg);
    }

    let app_handle = app.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(180)).await;
        app_handle.exit(0);
    });

    Ok(())
}

#[tauri::command]
pub async fn updater_open_installer_folder(
    state: tauri::State<'_, AppUpdaterState>,
) -> Result<(), String> {
    let guard = state.snapshot.lock().await;
    let folder = guard
        .downloaded_file_path
        .as_deref()
        .and_then(|p| Path::new(p).parent().map(|d| d.to_path_buf()))
        .unwrap_or_else(updates_base_dir);
    let _ = fs::create_dir_all(&folder);

    #[cfg(target_os = "windows")]
    {
        if let Some(ref file_path) = guard.downloaded_file_path {
            if Path::new(file_path).is_file() {
                std::process::Command::new("explorer.exe")
                    .args([format!("/select,{}", file_path)])
                    .spawn()
                    .map_err(|e| e.to_string())?;
                return Ok(());
            }
        }
        std::process::Command::new("explorer.exe")
            .arg(&folder)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&folder)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&folder)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Remove cached installers for versions <= running version on startup.
pub fn cleanup_stale_update_dirs(current_version: &str) {
    let base = updates_base_dir();
    if !base.is_dir() {
        return;
    }
    if let Ok(entries) = fs::read_dir(&base) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                if compare_semver(name, current_version) != std::cmp::Ordering::Greater {
                    let _ = fs::remove_dir_all(&path);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_compare_semver_ordering() {
        assert_eq!(compare_semver("v2.1.0", "2.0.0"), std::cmp::Ordering::Greater);
        assert_eq!(compare_semver("2.0.10", "2.0.2"), std::cmp::Ordering::Greater);
        assert_eq!(compare_semver("2.0.0", "v2.0.0"), std::cmp::Ordering::Equal);
        assert_eq!(compare_semver("2.1.0", "2.1.0-beta.1"), std::cmp::Ordering::Greater);
        assert_eq!(compare_semver("2.1.0-beta.2", "2.1.0-beta.10"), std::cmp::Ordering::Less);
        assert_eq!(compare_semver("1.9.9", "2.0.0"), std::cmp::Ordering::Less);
    }

    #[test]
    fn test_select_platform_asset_windows_prefers_setup_exe() {
        let assets = vec![
            GitHubAsset {
                name: "TissueAI_2.1.0_x64_en-US.msi.sig".into(),
                size: 100,
                browser_download_url: "https://example.com/msi.sig".into(),
                digest: None,
            },
            GitHubAsset {
                name: "TissueAI_2.1.0_x64_en-US.msi".into(),
                size: 120_000_000,
                browser_download_url: "https://example.com/msi".into(),
                digest: None,
            },
            GitHubAsset {
                name: "TissueAI_2.1.0_x64-setup.exe".into(),
                size: 115_000_000,
                browser_download_url: "https://example.com/setup.exe".into(),
                digest: Some("sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef".into()),
            },
        ];

        let (picked, _) = select_platform_asset_for(&assets, "windows", "x86_64", false).unwrap();
        assert_eq!(picked.name, "TissueAI_2.1.0_x64-setup.exe");
    }

    #[test]
    fn test_select_platform_asset_macos_and_linux() {
        let assets = vec![
            GitHubAsset {
                name: "TissueAI_2.1.0_aarch64.dmg".into(),
                size: 90_000_000,
                browser_download_url: "https://example.com/mac.dmg".into(),
                digest: None,
            },
            GitHubAsset {
                name: "TissueAI_2.1.0_amd64.AppImage".into(),
                size: 110_000_000,
                browser_download_url: "https://example.com/linux.AppImage".into(),
                digest: None,
            },
            GitHubAsset {
                name: "TissueAI_2.1.0_amd64.deb".into(),
                size: 105_000_000,
                browser_download_url: "https://example.com/linux.deb".into(),
                digest: None,
            },
        ];

        let (mac, _) = select_platform_asset_for(&assets, "macos", "aarch64", false).unwrap();
        assert_eq!(mac.name, "TissueAI_2.1.0_aarch64.dmg");

        let (lin_deb, _) = select_platform_asset_for(&assets, "linux", "x86_64", false).unwrap();
        assert_eq!(lin_deb.name, "TissueAI_2.1.0_amd64.deb");

        let (lin_appimg, _) = select_platform_asset_for(&assets, "linux", "x86_64", true).unwrap();
        assert_eq!(lin_appimg.name, "TissueAI_2.1.0_amd64.AppImage");
    }

    #[test]
    fn test_extract_sha256_and_binary_magic() {
        let hash = "a3f5c0123456789abcdef0123456789abcdef0123456789abcdef01234567890";
        let notes = format!("Checksums:\n`{}  TissueAI_2.1.0_x64-setup.exe`\n", hash);
        assert_eq!(
            extract_sha256_from_text(&notes, "TissueAI_2.1.0_x64-setup.exe").as_deref(),
            Some(hash)
        );

        let dir = tempfile::tempdir().unwrap();
        let bad_exe = dir.path().join("bad-setup.exe");
        fs::write(&bad_exe, b"<!DOCTYPE html><html>404 Not Found</html>").unwrap();
        assert!(verify_binary_magic(&bad_exe, "bad-setup.exe").is_err());

        let good_exe = dir.path().join("good-setup.exe");
        let mut payload = vec![b'M', b'Z'];
        payload.extend_from_slice(&[0u8; 32]);
        fs::write(&good_exe, payload).unwrap();
        assert!(verify_binary_magic(&good_exe, "good-setup.exe").is_ok());
    }
}
