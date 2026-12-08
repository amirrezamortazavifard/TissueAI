use std::path::Path;

use base64::Engine;
use image::{GenericImageView, ImageFormat};

use crate::tools::trainable::dataset_export;

pub(crate) fn open_trainable_image(path: &str) -> Result<image::DynamicImage, String> {
    let ext = Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    if matches!(ext.as_str(), "svs" | "ndpi" | "mrxs" | "scn" | "vsi" | "bif") {
        return Err(format!(
            "Whole-slide file (.{}) must first be exported or cropped to standard tile images (PNG/JPEG/TIFF) before using Trainable Studio.",
            ext
        ));
    }
    image::open(path).map_err(|e| format!("Failed to open image '{}': {}", path, e))
}

#[derive(serde::Serialize)]
pub struct TrainableImagePayload {
    pub data_url: String,
    pub width: u32,
    pub height: u32,
    pub format: String,
}

fn encode_image_to_data_url(path: &str) -> Result<TrainableImagePayload, String> {
    let ext = Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("png")
        .to_lowercase();

    if matches!(ext.as_str(), "svs" | "ndpi" | "mrxs" | "scn" | "vsi" | "bif") {
        return Err(format!(
            "Whole-slide file (.{}) cannot be loaded directly into Trainable. Export tile crops first via Multi-Slide or ROI Manager.",
            ext
        ));
    }

    if matches!(ext.as_str(), "tif" | "tiff") {
        let img = open_trainable_image(path)?;
        let (w, h) = img.dimensions();
        let mut png_buf = Vec::new();
        img.write_to(&mut std::io::Cursor::new(&mut png_buf), ImageFormat::Png)
            .map_err(|e| format!("Failed to transcode TIFF to PNG: {}", e))?;
        let b64 = base64::engine::general_purpose::STANDARD.encode(&png_buf);
        return Ok(TrainableImagePayload {
            data_url: format!("data:image/png;base64,{}", b64),
            width: w,
            height: h,
            format: ext,
        });
    }

    let (w, h) = image::image_dimensions(path).unwrap_or((0, 0));
    let img_bytes = std::fs::read(path).map_err(|e| format!("Failed to read image: {}", e))?;
    let mime = match ext.as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "bmp" => "image/bmp",
        "gif" => "image/gif",
        "webp" => "image/webp",
        _ => "image/png",
    };
    let b64 = base64::engine::general_purpose::STANDARD.encode(&img_bytes);
    Ok(TrainableImagePayload {
        data_url: format!("data:{};base64,{}", mime, b64),
        width: w,
        height: h,
        format: ext,
    })
}

#[tauri::command]
pub async fn load_trainable_image(path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || Ok(encode_image_to_data_url(&path)?.data_url))
        .await
        .map_err(|e| format!("Image load task failed: {}", e))?
}

#[tauri::command]
pub async fn load_trainable_image_info(path: String) -> Result<TrainableImagePayload, String> {
    tokio::task::spawn_blocking(move || encode_image_to_data_url(&path))
        .await
        .map_err(|e| format!("Image load task failed: {}", e))?
}

#[derive(serde::Serialize)]
pub struct DirectoryImageEntry {
    pub path: String,
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub has_labels: bool,
    pub label_count: usize,
}

#[tauri::command]
pub async fn inspect_trainable_directory(
    paths: Vec<String>,
) -> Result<Vec<DirectoryImageEntry>, String> {
    tokio::task::spawn_blocking(move || {
        let mut out = Vec::with_capacity(paths.len());
        for p in paths {
            let path_obj = Path::new(&p);
            let name = path_obj
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or(&p)
                .to_string();
            let (width, height) = image::image_dimensions(&p).unwrap_or((0, 0));
            let lbl_path = get_label_file_path(p.clone());
            let (has_labels, label_count) = if Path::new(&lbl_path).exists() {
                match std::fs::read_to_string(&lbl_path)
                    .ok()
                    .and_then(|s| serde_json::from_str::<LabelmeFileData>(&s).ok())
                {
                    Some(lf) => (!lf.shapes.is_empty(), lf.shapes.len()),
                    None => (false, 0),
                }
            } else {
                (false, 0)
            };
            out.push(DirectoryImageEntry {
                path: p,
                name,
                width,
                height,
                has_labels,
                label_count,
            });
        }
        Ok(out)
    })
    .await
    .map_err(|e| format!("Directory inspection failed: {}", e))?
}

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone)]
pub struct LabelmeShape {
    pub label: String,
    pub points: Vec<Vec<f64>>,
    pub group_id: Option<i64>,
    pub description: Option<String>,
    pub shape_type: String,
    pub flags: Option<serde_json::Value>,
    pub mask: Option<String>,
    #[serde(default)]
    pub stroke_width: Option<f64>,
}

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone)]
pub struct LabelmeFileData {
    pub version: Option<String>,
    pub flags: Option<serde_json::Value>,
    pub shapes: Vec<LabelmeShape>,
    pub image_path: String,
    #[serde(rename = "imagePath")]
    pub image_path_key: Option<String>,
    pub image_data: Option<String>,
    #[serde(rename = "imageData")]
    pub image_data_key: Option<String>,
    pub image_width: Option<u32>,
    pub image_height: Option<u32>,
}

#[allow(dead_code)]
trait LabelmeFile {}
impl LabelmeFile for LabelmeFileData {}

#[tauri::command]
pub fn save_labelme_json(
    path: String,
    shapes: Vec<LabelmeShape>,
    image_path: String,
    image_width: u32,
    image_height: u32,
) -> Result<(), String> {
    let file = LabelmeFileData {
        version: Some("5.8.0".to_string()),
        flags: Some(serde_json::json!({})),
        shapes,
        image_path: image_path.clone(),
        image_path_key: Some(image_path),
        image_data: None,
        image_data_key: None,
        image_width: Some(image_width),
        image_height: Some(image_height),
    };
    let json = serde_json::to_string_pretty(&file).map_err(|e| e.to_string())?;
    std::fs::write(&path, json).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn load_labelme_json(path: String) -> Result<LabelmeFileData, String> {
    let data = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let file: LabelmeFileData = serde_json::from_str(&data).map_err(|e| e.to_string())?;
    Ok(file)
}

#[tauri::command]
pub fn open_directory(path: String) -> Result<Vec<String>, String> {
    let entries = std::fs::read_dir(&path).map_err(|e| format!("Cannot read dir: {}", e))?;
    let mut files: Vec<String> = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|e| e.to_string())?;
        let p = entry.path();
        let ext = p
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();
        if matches!(
            ext.as_str(),
            "jpg" | "jpeg" | "png" | "bmp" | "tiff" | "tif" | "gif" | "webp"
        ) {
            files.push(p.to_string_lossy().to_string());
        }
    }
    files.sort();
    Ok(files)
}

#[tauri::command]
pub fn get_label_file_path(image_path: String) -> String {
    let p = Path::new(&image_path);
    let parent = p.parent().unwrap_or(Path::new("."));
    let stem = p.file_stem().and_then(|e| e.to_str()).unwrap_or("unknown");
    parent
        .join(format!("{}.json", stem))
        .to_string_lossy()
        .to_string()
}

#[tauri::command]
pub fn check_label_exists(image_path: String) -> bool {
    let label_path = get_label_file_path(image_path);
    Path::new(&label_path).exists()
}

#[tauri::command]
pub fn export_yolo(
    images: Vec<dataset_export::ImageAnnotations>,
    classes: Vec<dataset_export::DatasetClass>,
    settings: dataset_export::ExportSettings,
) -> Result<String, String> {
    dataset_export::export_yolo_dataset(&images, &classes, &settings)
}

#[tauri::command]
pub fn export_pytorch(
    images: Vec<dataset_export::ImageAnnotations>,
    classes: Vec<dataset_export::DatasetClass>,
    settings: dataset_export::ExportSettings,
) -> Result<String, String> {
    dataset_export::export_pytorch_dataset(&images, &classes, &settings)
}

#[tauri::command]
pub fn export_coco(
    images: Vec<dataset_export::ImageAnnotations>,
    classes: Vec<dataset_export::DatasetClass>,
    settings: dataset_export::ExportSettings,
) -> Result<String, String> {
    dataset_export::export_coco_dataset(&images, &classes, &settings)
}

#[tauri::command]
pub fn batch_update_labelme_class(
    image_paths: Vec<String>,
    old_class: String,
    new_class: Option<String>,
) -> Result<usize, String> {
    let old_lower = old_class.trim().to_lowercase();
    let mut updated_files = 0usize;
    for img_path in image_paths {
        let lbl_path = get_label_file_path(img_path);
        let p = Path::new(&lbl_path);
        if !p.exists() {
            continue;
        }
        let Ok(content) = std::fs::read_to_string(p) else {
            continue;
        };
        let Ok(mut root) = serde_json::from_str::<serde_json::Value>(&content) else {
            continue;
        };
        let Some(shapes) = root.get_mut("shapes").and_then(|v| v.as_array_mut()) else {
            continue;
        };
        let mut changed = false;
        if let Some(ref target_name) = new_class {
            for s in shapes.iter_mut() {
                if let Some(lbl) = s.get("label").and_then(|v| v.as_str()) {
                    if lbl.trim().to_lowercase() == old_lower {
                        s["label"] = serde_json::Value::String(target_name.clone());
                        changed = true;
                    }
                }
            }
        } else {
            let before = shapes.len();
            shapes.retain(|s| {
                s.get("label")
                    .and_then(|v| v.as_str())
                    .map(|l| l.trim().to_lowercase() != old_lower)
                    .unwrap_or(true)
            });
            if shapes.len() != before {
                changed = true;
            }
        }
        if changed {
            if let Ok(out) = serde_json::to_string_pretty(&root) {
                let tmp = p.with_extension("json.tmp");
                if std::fs::write(&tmp, &out).is_ok() {
                    let _ = std::fs::rename(&tmp, p);
                    updated_files += 1;
                }
            }
        }
    }
    Ok(updated_files)
}

fn rdp_simplify(pts: &[[f32; 2]], epsilon: f32) -> Vec<[f32; 2]> {
    if pts.len() <= 3 {
        return pts.to_vec();
    }
    let first = pts[0];
    let last = pts[pts.len() - 1];
    let dx = last[0] - first[0];
    let dy = last[1] - first[1];
    let len_sq = dx * dx + dy * dy;
    let mut max_dist = 0.0f32;
    let mut idx = 0usize;
    for (i, p) in pts.iter().enumerate().take(pts.len() - 1).skip(1) {
        let d = if len_sq < 1e-6 {
            (p[0] - first[0]).hypot(p[1] - first[1])
        } else {
            ((p[0] - first[0]) * dy - (p[1] - first[1]) * dx).abs() / len_sq.sqrt()
        };
        if d > max_dist {
            max_dist = d;
            idx = i;
        }
    }
    if max_dist > epsilon {
        let mut left = rdp_simplify(&pts[..=idx], epsilon);
        let right = rdp_simplify(&pts[idx..], epsilon);
        left.pop();
        left.extend_from_slice(&right);
        left
    } else {
        vec![first, last]
    }
}

#[tauri::command]
pub async fn magic_wand_polygon(
    image_path: String,
    seed_x: f32,
    seed_y: f32,
    tolerance: f32,
) -> Result<Vec<[f32; 2]>, String> {
    tokio::task::spawn_blocking(move || {
        let img = open_trainable_image(&image_path)?.to_rgb8();
        let (w, h) = img.dimensions();
        if w < 2 || h < 2 {
            return Err("Image too small for Magic Wand".to_string());
        }
        let sx = (seed_x.round() as i32).clamp(0, w as i32 - 1) as u32;
        let sy = (seed_y.round() as i32).clamp(0, h as i32 - 1) as u32;

        // 3x3 mean seed color for noise robustness
        let mut sr = 0f32;
        let mut sg = 0f32;
        let mut sb = 0f32;
        let mut sc = 0f32;
        for dy in -1..=1 {
            for dx in -1..=1 {
                let nx = (sx as i32 + dx).clamp(0, w as i32 - 1) as u32;
                let ny = (sy as i32 + dy).clamp(0, h as i32 - 1) as u32;
                let p = img.get_pixel(nx, ny);
                sr += p[0] as f32;
                sg += p[1] as f32;
                sb += p[2] as f32;
                sc += 1.0;
            }
        }
        sr /= sc;
        sg /= sc;
        sb /= sc;

        let tol_sq = tolerance.max(4.0).powi(2) * 3.0;
        let total = (w as usize) * (h as usize);
        let mut visited = vec![false; total];
        let mut mask = vec![false; total];
        let mut queue = std::collections::VecDeque::new();
        let start_idx = (sy * w + sx) as usize;
        visited[start_idx] = true;
        mask[start_idx] = true;
        queue.push_back((sx, sy));

        let max_pixels = 300_000usize;
        let mut count = 1usize;
        while let Some((cx, cy)) = queue.pop_front() {
            if count >= max_pixels {
                break;
            }
            for (dx, dy) in [(-1i32, 0i32), (1, 0), (0, -1), (0, 1)] {
                let nx = cx as i32 + dx;
                let ny = cy as i32 + dy;
                if nx < 0 || ny < 0 || nx >= w as i32 || ny >= h as i32 {
                    continue;
                }
                let nidx = (ny as u32 * w + nx as u32) as usize;
                if visited[nidx] {
                    continue;
                }
                visited[nidx] = true;
                let p = img.get_pixel(nx as u32, ny as u32);
                let dr = p[0] as f32 - sr;
                let dg = p[1] as f32 - sg;
                let db = p[2] as f32 - sb;
                if dr * dr + dg * dg + db * db <= tol_sq {
                    mask[nidx] = true;
                    count += 1;
                    queue.push_back((nx as u32, ny as u32));
                }
            }
        }

        if count < 6 {
            return Err("Region too small at selected pixel; try increasing tolerance.".to_string());
        }

        // Find topmost-leftmost boundary pixel and trace outer contour (Moore neighborhood)
        let mut start_pt: Option<(i32, i32)> = None;
        'outer: for y in 0..h as i32 {
            for x in 0..w as i32 {
                if mask[(y as u32 * w + x as u32) as usize] {
                    start_pt = Some((x, y));
                    break 'outer;
                }
            }
        }
        let Some((bx, by)) = start_pt else {
            return Err("Failed to locate region boundary".to_string());
        };

        let is_fg = |x: i32, y: i32| -> bool {
            x >= 0 && y >= 0 && x < w as i32 && y < h as i32 && mask[(y as u32 * w + x as u32) as usize]
        };
        // 8-neighbors clockwise starting from West
        let dirs: [(i32, i32); 8] = [
            (-1, 0), (-1, -1), (0, -1), (1, -1),
            (1, 0), (1, 1), (0, 1), (-1, 1),
        ];

        let mut contour: Vec<[f32; 2]> = Vec::new();
        let mut cur = (bx, by);
        let mut back_dir = 0usize; // West
        let max_steps = count * 4 + 256;
        for step in 0..max_steps {
            contour.push([cur.0 as f32 + 0.5, cur.1 as f32 + 0.5]);
            let mut found = None;
            for offset in 1..=8 {
                let d_idx = (back_dir + offset) % 8;
                let nx = cur.0 + dirs[d_idx].0;
                let ny = cur.1 + dirs[d_idx].1;
                if is_fg(nx, ny) {
                    found = Some(((nx, ny), (d_idx + 4) % 8));
                    break;
                }
            }
            match found {
                Some((next_pt, next_back)) => {
                    if step > 2 && next_pt == (bx, by) {
                        break;
                    }
                    cur = next_pt;
                    back_dir = next_back;
                }
                None => break,
            }
        }

        if contour.len() < 3 {
            return Err("Could not trace valid polygon boundary".to_string());
        }
        let mut simplified = rdp_simplify(&contour, 1.5);
        if simplified.len() > 250 {
            simplified = rdp_simplify(&contour, 3.0);
        }
        if simplified.len() < 3 {
            return Err("Simplified polygon has fewer than 3 vertices".to_string());
        }
        Ok(simplified)
    })
    .await
    .map_err(|e| format!("Magic wand task failed: {}", e))?
}
