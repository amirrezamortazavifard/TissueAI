use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};

use crate::commands::trainable::dataset_io::{get_label_file_path, LabelmeFileData, LabelmeShape};

#[derive(Debug, Clone, serde::Serialize)]
pub struct ImportedDatasetSummary {
    pub format: String, // "yolo" | "coco" | "masks" | "labelme"
    pub image_paths: Vec<String>,
    pub classes: Vec<String>,
    pub total_images: usize,
    pub labeled_images: usize,
    pub total_annotations: usize,
}

fn is_image_file(p: &Path) -> bool {
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    matches!(ext.as_str(), "jpg" | "jpeg" | "png" | "bmp" | "tiff" | "tif" | "gif" | "webp")
}

fn collect_images_recursive(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut dirs = Vec::new();
    let mut files = Vec::new();
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() {
            let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if !name.starts_with('.') && !name.eq_ignore_ascii_case("masks") {
                dirs.push(p);
            }
        } else if p.is_file() && is_image_file(&p) {
            files.push(p);
        }
    }
    files.sort();
    dirs.sort();
    out.extend(files);
    for d in dirs {
        collect_images_recursive(&d, out);
    }
}

fn write_labelme_for_image(
    img_path: &Path,
    w: u32,
    h: u32,
    shapes: Vec<LabelmeShape>,
) -> Result<(), String> {
    let lbl_path = get_label_file_path(img_path.to_string_lossy().to_string());
    let file_name = img_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("image.png")
        .to_string();
    let data = LabelmeFileData {
        version: Some("5.8.0".to_string()),
        flags: Some(serde_json::json!({})),
        shapes,
        image_path: file_name.clone(),
        image_path_key: Some(file_name),
        image_data: None,
        image_data_key: None,
        image_width: Some(w),
        image_height: Some(h),
    };
    let json = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?;
    std::fs::write(&lbl_path, json).map_err(|e| format!("Failed to write {}: {}", lbl_path, e))
}

fn parse_yolo_yaml_names(yaml_path: &Path) -> Vec<String> {
    let Ok(text) = std::fs::read_to_string(yaml_path) else {
        return Vec::new();
    };
    let lines: Vec<&str> = text.lines().collect();
    let mut names_map: BTreeMap<usize, String> = BTreeMap::new();
    let mut list_names: Vec<String> = Vec::new();
    let mut in_names = false;

    for raw in lines {
        let line = raw.split('#').next().unwrap_or("").trim_end();
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if !in_names {
            if let Some(rest) = trimmed.strip_prefix("names:") {
                let r = rest.trim();
                if r.starts_with('[') && r.ends_with(']') {
                    let inner = &r[1..r.len() - 1];
                    for part in inner.split(',') {
                        let clean = part.trim().trim_matches(|c| c == '\'' || c == '"');
                        if !clean.is_empty() {
                            list_names.push(clean.to_string());
                        }
                    }
                    break;
                }
                in_names = true;
            }
            continue;
        }

        // Stop if another top-level key starts
        if !line.starts_with(' ') && !line.starts_with('\t') && trimmed.contains(':') {
            break;
        }
        if let Some(item) = trimmed.strip_prefix("- ") {
            let clean = item.trim().trim_matches(|c| c == '\'' || c == '"');
            if !clean.is_empty() {
                list_names.push(clean.to_string());
            }
        } else if let Some((k, v)) = trimmed.split_once(':') {
            if let Ok(idx) = k.trim().parse::<usize>() {
                let clean = v.trim().trim_matches(|c| c == '\'' || c == '"');
                if !clean.is_empty() {
                    names_map.insert(idx, clean.to_string());
                }
            }
        }
    }

    if !list_names.is_empty() {
        return list_names;
    }
    if !names_map.is_empty() {
        let max_id = *names_map.keys().max().unwrap_or(&0);
        let mut out = vec![String::new(); max_id + 1];
        for (k, v) in names_map {
            out[k] = v;
        }
        return out
            .into_iter()
            .enumerate()
            .map(|(i, s)| if s.is_empty() { format!("class_{}", i) } else { s })
            .collect();
    }
    Vec::new()
}

fn find_yolo_label_for_image(img_path: &Path) -> Option<PathBuf> {
    let stem = img_path.file_stem()?.to_str()?;
    let parent = img_path.parent()?;
    // 1. Sibling .txt
    let sibling = parent.join(format!("{}.txt", stem));
    if sibling.exists() {
        return Some(sibling);
    }
    // 2. Replace `images` dir segment with `labels`
    let components: Vec<_> = img_path.components().collect();
    for (idx, comp) in components.iter().enumerate() {
        if comp.as_os_str().to_string_lossy().eq_ignore_ascii_case("images") {
            let mut candidate = PathBuf::new();
            for (i, c) in components.iter().enumerate() {
                if i == idx {
                    candidate.push("labels");
                } else if i == components.len() - 1 {
                    candidate.push(format!("{}.txt", stem));
                } else {
                    candidate.push(c.as_os_str());
                }
            }
            if candidate.exists() {
                return Some(candidate);
            }
        }
    }
    // 3. Parent/labels/<stem>.txt
    if let Some(grand) = parent.parent() {
        let lbl = grand.join("labels").join(format!("{}.txt", stem));
        if lbl.exists() {
            return Some(lbl);
        }
    }
    None
}

fn try_import_coco_in_dir(root: &Path) -> Option<Result<ImportedDatasetSummary, String>> {
    let mut coco_files: Vec<PathBuf> = Vec::new();
    let mut search_dirs = vec![root.to_path_buf()];
    if let Ok(entries) = std::fs::read_dir(root) {
        for e in entries.flatten() {
            if e.path().is_dir() {
                search_dirs.push(e.path());
            }
        }
    }
    for d in search_dirs {
        if let Ok(entries) = std::fs::read_dir(&d) {
            for e in entries.flatten() {
                let p = e.path();
                if p.is_file()
                    && p.extension().and_then(|x| x.to_str()).map(|x| x.eq_ignore_ascii_case("json")).unwrap_or(false)
                {
                    if let Ok(txt) = std::fs::read_to_string(&p) {
                        if txt.contains("\"annotations\"") && txt.contains("\"categories\"") && txt.contains("\"images\"") {
                            coco_files.push(p);
                        }
                    }
                }
            }
        }
    }
    if coco_files.is_empty() {
        return None;
    }

    let mut all_images: Vec<String> = Vec::new();
    let mut seen_imgs: HashSet<String> = HashSet::new();
    let mut class_set: Vec<String> = Vec::new();
    let mut labeled_images = 0usize;
    let mut total_annotations = 0usize;

    for coco_path in coco_files {
        let Ok(raw) = std::fs::read_to_string(&coco_path) else { continue };
        let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else { continue };
        let base_dir = coco_path.parent().unwrap_or(root);

        let mut cat_names: HashMap<i64, String> = HashMap::new();
        if let Some(cats) = val.get("categories").and_then(|v| v.as_array()) {
            for c in cats {
                if let (Some(id), Some(name)) = (c.get("id").and_then(|v| v.as_i64()), c.get("name").and_then(|v| v.as_str())) {
                    cat_names.insert(id, name.to_string());
                    if !class_set.iter().any(|x| x == name) {
                        class_set.push(name.to_string());
                    }
                }
            }
        }

        let mut img_by_id: HashMap<i64, (PathBuf, u32, u32)> = HashMap::new();
        if let Some(imgs) = val.get("images").and_then(|v| v.as_array()) {
            for im in imgs {
                let Some(id) = im.get("id").and_then(|v| v.as_i64()) else { continue };
                let Some(fname) = im.get("file_name").and_then(|v| v.as_str()) else { continue };
                let mut candidate = base_dir.join(fname);
                if !candidate.exists() {
                    let alt = base_dir.join("images").join(Path::new(fname).file_name().unwrap_or_default());
                    if alt.exists() {
                        candidate = alt;
                    } else if let Some(parent_alt) = base_dir.parent().map(|p| p.join(fname)) {
                        if parent_alt.exists() {
                            candidate = parent_alt;
                        }
                    }
                }
                if !candidate.exists() {
                    continue;
                }
                let (dw, dh) = image::image_dimensions(&candidate).unwrap_or((640, 640));
                let w = im.get("width").and_then(|v| v.as_u64()).unwrap_or(dw as u64) as u32;
                let h = im.get("height").and_then(|v| v.as_u64()).unwrap_or(dh as u64) as u32;
                img_by_id.insert(id, (candidate, w, h));
            }
        }

        let mut shapes_by_img: HashMap<i64, Vec<LabelmeShape>> = HashMap::new();
        if let Some(anns) = val.get("annotations").and_then(|v| v.as_array()) {
            for a in anns {
                let Some(img_id) = a.get("image_id").and_then(|v| v.as_i64()) else { continue };
                let cid = a.get("category_id").and_then(|v| v.as_i64()).unwrap_or(0);
                let label = cat_names.get(&cid).cloned().unwrap_or_else(|| format!("class_{}", cid));

                let mut poly_pts: Vec<Vec<f64>> = Vec::new();
                if let Some(segs) = a.get("segmentation").and_then(|v| v.as_array()) {
                    if let Some(first_poly) = segs.first().and_then(|v| v.as_array()) {
                        if first_poly.len() >= 6 {
                            for pair in first_poly.chunks_exact(2) {
                                if let (Some(x), Some(y)) = (pair[0].as_f64(), pair[1].as_f64()) {
                                    poly_pts.push(vec![x, y]);
                                }
                            }
                        }
                    }
                }

                let shape = if poly_pts.len() >= 3 {
                    LabelmeShape {
                        label,
                        points: poly_pts,
                        group_id: None,
                        description: None,
                        shape_type: "polygon".to_string(),
                        flags: None,
                        mask: None,
                        stroke_width: None,
                    }
                } else if let Some(bbox) = a.get("bbox").and_then(|v| v.as_array()) {
                    if bbox.len() >= 4 {
                        let x = bbox[0].as_f64().unwrap_or(0.0);
                        let y = bbox[1].as_f64().unwrap_or(0.0);
                        let bw = bbox[2].as_f64().unwrap_or(0.0);
                        let bh = bbox[3].as_f64().unwrap_or(0.0);
                        if bw <= 0.5 || bh <= 0.5 {
                            continue;
                        }
                        LabelmeShape {
                            label,
                            points: vec![vec![x, y], vec![x + bw, y + bh]],
                            group_id: None,
                            description: None,
                            shape_type: "rectangle".to_string(),
                            flags: None,
                            mask: None,
                            stroke_width: None,
                        }
                    } else {
                        continue;
                    }
                } else {
                    continue;
                };
                shapes_by_img.entry(img_id).or_default().push(shape);
            }
        }

        for (img_id, (path, w, h)) in img_by_id {
            let p_str = path.to_string_lossy().to_string();
            if seen_imgs.insert(p_str.clone()) {
                all_images.push(p_str);
            }
            let shapes = shapes_by_img.remove(&img_id).unwrap_or_default();
            if !shapes.is_empty() {
                labeled_images += 1;
                total_annotations += shapes.len();
                if let Err(e) = write_labelme_for_image(&path, w, h, shapes) {
                    return Some(Err(e));
                }
            }
        }
    }

    all_images.sort();
    Some(Ok(ImportedDatasetSummary {
        format: "coco".to_string(),
        total_images: all_images.len(),
        image_paths: all_images,
        classes: class_set,
        labeled_images,
        total_annotations,
    }))
}

#[tauri::command]
pub async fn import_external_dataset(source_dir: String) -> Result<ImportedDatasetSummary, String> {
    tokio::task::spawn_blocking(move || {
        let root = Path::new(&source_dir);
        if !root.exists() || !root.is_dir() {
            return Err(format!("Dataset directory not found: {}", source_dir));
        }

        // 1. Check COCO first
        if let Some(coco_res) = try_import_coco_in_dir(root) {
            let summary = coco_res?;
            if summary.total_images > 0 {
                return Ok(summary);
            }
        }

        // 2. Collect all images recursively
        let mut img_paths = Vec::new();
        collect_images_recursive(root, &mut img_paths);
        if img_paths.is_empty() {
            return Err("No supported image files found in selected dataset directory.".to_string());
        }

        // 3. Check YOLO data.yaml / dataset.yaml
        let yaml_candidate = ["data.yaml", "dataset.yaml", "data.yml", "dataset.yml"]
            .iter()
            .map(|f| root.join(f))
            .find(|p| p.exists());
        let mut class_names = yaml_candidate
            .as_ref()
            .map(|p| parse_yolo_yaml_names(p))
            .unwrap_or_default();

        // Also check classes.txt
        if class_names.is_empty() {
            let cls_txt = root.join("classes.txt");
            if cls_txt.exists() {
                if let Ok(txt) = std::fs::read_to_string(&cls_txt) {
                    class_names = txt
                        .lines()
                        .map(|l| l.trim().to_string())
                        .filter(|l| !l.is_empty())
                        .collect();
                }
            }
        }

        let masks_dir = root.join("masks");
        let has_masks_dir = masks_dir.is_dir();

        let mut detected_yolo = false;
        let mut detected_masks = false;
        let mut labeled_images = 0usize;
        let mut total_annotations = 0usize;
        let mut discovered_classes: HashSet<String> = class_names.iter().cloned().collect();

        for img_path in &img_paths {
            let (w, h) = image::image_dimensions(img_path).unwrap_or((640, 640));
            let wf = w.max(1) as f64;
            let hf = h.max(1) as f64;

            if let Some(lbl_path) = find_yolo_label_for_image(img_path) {
                detected_yolo = true;
                let Ok(txt) = std::fs::read_to_string(&lbl_path) else { continue };
                let mut shapes = Vec::new();
                for line in txt.lines() {
                    let parts: Vec<&str> = line.split_whitespace().collect();
                    if parts.len() < 5 {
                        continue;
                    }
                    let Ok(cid) = parts[0].parse::<usize>() else { continue };
                    let label = class_names
                        .get(cid)
                        .cloned()
                        .unwrap_or_else(|| format!("class_{}", cid));
                    discovered_classes.insert(label.clone());

                    if parts.len() == 5 {
                        let (Ok(cx), Ok(cy), Ok(bw), Ok(bh)) = (
                            parts[1].parse::<f64>(),
                            parts[2].parse::<f64>(),
                            parts[3].parse::<f64>(),
                            parts[4].parse::<f64>(),
                        ) else {
                            continue;
                        };
                        let x1 = ((cx - bw / 2.0) * wf).max(0.0);
                        let y1 = ((cy - bh / 2.0) * hf).max(0.0);
                        let x2 = ((cx + bw / 2.0) * wf).min(wf);
                        let y2 = ((cy + bh / 2.0) * hf).min(hf);
                        if x2 > x1 + 0.5 && y2 > y1 + 0.5 {
                            shapes.push(LabelmeShape {
                                label,
                                points: vec![vec![x1, y1], vec![x2, y2]],
                                group_id: None,
                                description: None,
                                shape_type: "rectangle".to_string(),
                                flags: None,
                                mask: None,
                                stroke_width: None,
                            });
                        }
                    } else if parts.len() >= 7 && parts.len() % 2 == 1 {
                        // YOLO segmentation polygon: cls x1 y1 x2 y2 ...
                        let mut poly = Vec::new();
                        for pair in parts[1..].chunks_exact(2) {
                            if let (Ok(nx), Ok(ny)) = (pair[0].parse::<f64>(), pair[1].parse::<f64>()) {
                                poly.push(vec![(nx * wf).clamp(0.0, wf), (ny * hf).clamp(0.0, hf)]);
                            }
                        }
                        if poly.len() >= 3 {
                            shapes.push(LabelmeShape {
                                label,
                                points: poly,
                                group_id: None,
                                description: None,
                                shape_type: "polygon".to_string(),
                                flags: None,
                                mask: None,
                                stroke_width: None,
                            });
                        }
                    }
                }
                if !shapes.is_empty() {
                    labeled_images += 1;
                    total_annotations += shapes.len();
                    write_labelme_for_image(img_path, w, h, shapes)?;
                }
            } else if has_masks_dir {
                let stem = img_path.file_stem().and_then(|s| s.to_str()).unwrap_or("");
                let mask_candidate = ["png", "tif", "tiff", "bmp"]
                    .iter()
                    .map(|ext| masks_dir.join(format!("{}.{}", stem, ext)))
                    .find(|p| p.exists());
                if let Some(mp) = mask_candidate {
                    if let Ok(mask_img) = image::open(&mp) {
                        detected_masks = true;
                        let gray = mask_img.to_luma8();
                        let (mw, mh) = gray.dimensions();
                        let sx = wf / mw.max(1) as f64;
                        let sy = hf / mh.max(1) as f64;
                        let mut bounds: HashMap<u8, (u32, u32, u32, u32, usize)> = HashMap::new();
                        for (x, y, px) in gray.enumerate_pixels() {
                            let v = px[0];
                            if v == 0 {
                                continue;
                            }
                            let entry = bounds.entry(v).or_insert((x, y, x, y, 0));
                            entry.0 = entry.0.min(x);
                            entry.1 = entry.1.min(y);
                            entry.2 = entry.2.max(x);
                            entry.3 = entry.3.max(y);
                            entry.4 += 1;
                        }
                        let mut shapes = Vec::new();
                        for (cid, (x1, y1, x2, y2, cnt)) in bounds {
                            if cnt < 4 {
                                continue;
                            }
                            let label = class_names
                                .get(cid as usize)
                                .cloned()
                                .unwrap_or_else(|| format!("class_{}", cid));
                            discovered_classes.insert(label.clone());
                            shapes.push(LabelmeShape {
                                label,
                                points: vec![
                                    vec![x1 as f64 * sx, y1 as f64 * sy],
                                    vec![(x2 + 1) as f64 * sx, (y2 + 1) as f64 * sy],
                                ],
                                group_id: None,
                                description: Some("Imported Mask BBox".to_string()),
                                shape_type: "rectangle".to_string(),
                                flags: None,
                                mask: None,
                                stroke_width: None,
                            });
                        }
                        if !shapes.is_empty() {
                            labeled_images += 1;
                            total_annotations += shapes.len();
                            write_labelme_for_image(img_path, w, h, shapes)?;
                        }
                    }
                }
            }
        }

        let format = if detected_yolo || yaml_candidate.is_some() {
            "yolo"
        } else if detected_masks {
            "masks"
        } else {
            "labelme"
        }
        .to_string();

        let final_classes = if !class_names.is_empty() {
            class_names
        } else {
            let mut v: Vec<String> = discovered_classes.into_iter().collect();
            v.sort();
            v
        };

        let out_paths: Vec<String> = img_paths
            .into_iter()
            .map(|p| p.to_string_lossy().to_string())
            .collect();

        Ok(ImportedDatasetSummary {
            format,
            total_images: out_paths.len(),
            image_paths: out_paths,
            classes: final_classes,
            labeled_images,
            total_annotations,
        })
    })
    .await
    .map_err(|e| format!("Dataset import task failed: {}", e))?
}
