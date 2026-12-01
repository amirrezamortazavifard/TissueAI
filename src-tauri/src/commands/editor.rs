use std::collections::VecDeque;
use std::io::Cursor;
use std::sync::Mutex;

use base64::Engine;
use image::imageops::FilterType;
use image::{DynamicImage, ImageFormat, Rgba, RgbaImage};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::commands::roi::RoiState;
use crate::histology::{HistologyAnalysis, StainVector};
use crate::image_processing::Filters;
use crate::roi::{Point2D, RoiItem, RoiShape};

const MAX_HISTORY: usize = 50;

#[derive(Default)]
pub struct EditorState {
    pub current_image: Mutex<Option<RgbaImage>>,
    pub history: Mutex<VecDeque<EditorHistoryItem>>,
    pub redo_stack: Mutex<VecDeque<EditorHistoryItem>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EditorHistoryItem {
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EditorImageInfo {
    pub width: u32,
    pub height: u32,
    pub base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PixelColor {
    pub r: u8,
    pub g: u8,
    pub b: u8,
    pub a: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CropResult {
    pub width: u32,
    pub height: u32,
    pub base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RotateResult {
    pub width: u32,
    pub height: u32,
    pub base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EditorStainAnalysisResult {
    pub area_px: u64,
    pub stain_1_name: String,
    pub stain_1_pct: f64,
    pub stain_1_mean_od: f64,
    pub stain_2_name: String,
    pub stain_2_pct: f64,
    pub stain_2_mean_od: f64,
    pub mean_optical_density: f64,
}

fn save_state(state: &EditorState) {
    if let Some(img) = state.current_image.lock().unwrap().as_ref() {
        let item = EditorHistoryItem {
            width: img.width(),
            height: img.height(),
            pixels: img.clone().into_raw(),
        };
        let mut history = state.history.lock().unwrap();
        if history.len() >= MAX_HISTORY {
            history.pop_front();
        }
        history.push_back(item);
    }
    state.redo_stack.lock().unwrap().clear();
}

fn img_to_base64(img: &RgbaImage) -> Result<String, String> {
    let dynamic = DynamicImage::ImageRgba8(img.clone());
    let mut buf = Cursor::new(Vec::new());
    dynamic
        .write_to(&mut buf, ImageFormat::Png)
        .map_err(|e| e.to_string())?;
    Ok(format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(buf.into_inner())
    ))
}

fn decode_base64_to_rgba(base64_data: &str) -> Result<RgbaImage, String> {
    let data = base64_data
        .split_once(",")
        .map(|(_, b)| b)
        .unwrap_or(base64_data);
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data)
        .map_err(|e| format!("Invalid base64 image data: {}", e))?;
    let img = image::load_from_memory(&bytes)
        .map_err(|e| format!("Failed to decode image bytes: {}", e))?;
    Ok(img.to_rgba8())
}

#[tauri::command]
pub async fn load_editor_image(
    path: String,
    state: State<'_, EditorState>,
) -> Result<EditorImageInfo, String> {
    let (w, h, base64, rgba) = tokio::task::spawn_blocking(move || {
        let img = image::open(&path).map_err(|e| format!("Failed to open '{}': {}", path, e))?;
        let rgba = img.to_rgba8();
        let (w, h) = (rgba.width(), rgba.height());
        let base64 = img_to_base64(&rgba)?;
        Ok::<_, String>((w, h, base64, rgba))
    })
    .await
    .map_err(|e| format!("Load task failed: {}", e))??;

    *state.current_image.lock().unwrap() = Some(rgba);
    state.history.lock().unwrap().clear();
    state.redo_stack.lock().unwrap().clear();
    save_state(&state);

    Ok(EditorImageInfo {
        width: w,
        height: h,
        base64,
    })
}

#[tauri::command]
pub async fn get_editor_image_base64(state: State<'_, EditorState>) -> Result<String, String> {
    let img = state
        .current_image
        .lock()
        .unwrap()
        .clone()
        .ok_or("No image loaded")?;
    img_to_base64(&img)
}

#[tauri::command]
pub async fn get_pixel_color(
    x: u32,
    y: u32,
    state: State<'_, EditorState>,
) -> Result<PixelColor, String> {
    let img = state
        .current_image
        .lock()
        .unwrap()
        .clone()
        .ok_or("No image loaded")?;
    if x >= img.width() || y >= img.height() {
        return Err("Coordinates out of bounds".to_string());
    }
    let pixel = img.get_pixel(x, y);
    Ok(PixelColor {
        r: pixel[0],
        g: pixel[1],
        b: pixel[2],
        a: pixel[3],
    })
}

#[tauri::command]
pub async fn flood_fill(
    start_x: i32,
    start_y: i32,
    fill_r: u8,
    fill_g: u8,
    fill_b: u8,
    fill_a: u8,
    tolerance: u8,
    state: State<'_, EditorState>,
) -> Result<String, String> {
    let mut img = state
        .current_image
        .lock()
        .unwrap()
        .clone()
        .ok_or("No image loaded")?;
    let width = img.width() as i32;
    let height = img.height() as i32;

    if start_x < 0 || start_x >= width || start_y < 0 || start_y >= height {
        return Err("Start coordinates out of bounds".to_string());
    }

    let target = *img.get_pixel(start_x as u32, start_y as u32);
    let fill_color = Rgba([fill_r, fill_g, fill_b, fill_a]);
    if target == fill_color {
        return img_to_base64(&img);
    }

    let tol = tolerance as i32;
    let mut visited = vec![false; (width * height) as usize];
    let mut queue = VecDeque::new();
    queue.push_back((start_x, start_y));
    visited[(start_y * width + start_x) as usize] = true;

    while let Some((x, y)) = queue.pop_front() {
        let pixel = *img.get_pixel(x as u32, y as u32);
        let dr = pixel[0] as i32 - target[0] as i32;
        let dg = pixel[1] as i32 - target[1] as i32;
        let db = pixel[2] as i32 - target[2] as i32;
        let da = pixel[3] as i32 - target[3] as i32;

        if dr.abs() <= tol && dg.abs() <= tol && db.abs() <= tol && da.abs() <= tol {
            img.put_pixel(x as u32, y as u32, fill_color);
            for &(dx, dy) in &[(0, 1), (0, -1), (1, 0), (-1, 0)] {
                let nx = x + dx;
                let ny = y + dy;
                if nx >= 0 && nx < width && ny >= 0 && ny < height {
                    let nidx = (ny * width + nx) as usize;
                    if !visited[nidx] {
                        visited[nidx] = true;
                        queue.push_back((nx, ny));
                    }
                }
            }
        }
    }

    *state.current_image.lock().unwrap() = Some(img.clone());
    save_state(&state);
    img_to_base64(&img)
}

#[tauri::command]
pub async fn crop_image(
    x: u32,
    y: u32,
    width: u32,
    height: u32,
    state: State<'_, EditorState>,
) -> Result<CropResult, String> {
    let img = state
        .current_image
        .lock()
        .unwrap()
        .clone()
        .ok_or("No image loaded")?;

    let crop_x = x.min(img.width().saturating_sub(1));
    let crop_y = y.min(img.height().saturating_sub(1));
    let crop_w = width.min(img.width() - crop_x);
    let crop_h = height.min(img.height() - crop_y);
    if crop_w == 0 || crop_h == 0 {
        return Err("Invalid crop dimensions".to_string());
    }

    let mut dynamic = DynamicImage::ImageRgba8(img);
    let cropped = dynamic.crop(crop_x, crop_y, crop_w, crop_h).to_rgba8();
    let base64 = img_to_base64(&cropped)?;

    *state.current_image.lock().unwrap() = Some(cropped);
    save_state(&state);

    Ok(CropResult {
        width: crop_w,
        height: crop_h,
        base64,
    })
}

#[tauri::command]
pub async fn rotate_image(
    degrees: f64,
    state: State<'_, EditorState>,
) -> Result<RotateResult, String> {
    let img = state
        .current_image
        .lock()
        .unwrap()
        .clone()
        .ok_or("No image loaded")?;
    let width = img.width();
    let height = img.height();

    let rad = degrees * std::f64::consts::PI / 180.0;
    let cos_theta = rad.cos();
    let sin_theta = rad.sin();
    let cx = width as f64 / 2.0;
    let cy = height as f64 / 2.0;

    let new_width = ((width as f64 * cos_theta.abs() + height as f64 * sin_theta.abs()).round() as u32).max(1);
    let new_height = ((width as f64 * sin_theta.abs() + height as f64 * cos_theta.abs()).round() as u32).max(1);
    let new_cx = new_width as f64 / 2.0;
    let new_cy = new_height as f64 / 2.0;

    let mut rotated = RgbaImage::new(new_width, new_height);
    let background = Rgba([0, 0, 0, 0]);

    for y in 0..new_height {
        for x in 0..new_width {
            let dx = x as f64 - new_cx;
            let dy = y as f64 - new_cy;
            let src_x = dx * cos_theta + dy * sin_theta + cx;
            let src_y = -dx * sin_theta + dy * cos_theta + cy;

            if src_x >= 0.0 && src_x < width as f64 && src_y >= 0.0 && src_y < height as f64 {
                let pixel = *img.get_pixel((src_x as u32).min(width - 1), (src_y as u32).min(height - 1));
                rotated.put_pixel(x, y, pixel);
            } else {
                rotated.put_pixel(x, y, background);
            }
        }
    }

    let (w, h) = (rotated.width(), rotated.height());
    let base64 = img_to_base64(&rotated)?;
    *state.current_image.lock().unwrap() = Some(rotated);
    save_state(&state);

    Ok(RotateResult {
        width: w,
        height: h,
        base64,
    })
}

fn draw_scale_bar_pixels(
    img: &mut RgbaImage,
    length_um: f64,
    pixels_per_um: f64,
    position: &str,
) -> Result<(), String> {
    let width = img.width();
    let height = img.height();
    let bar_length_pixels = (length_um * pixels_per_um).round() as u32;
    if bar_length_pixels < 4 || bar_length_pixels + 40 >= width {
        return Err(format!(
            "Invalid scale bar length ({} px for image width {} px)",
            bar_length_pixels, width
        ));
    }

    let pad_x = 24u32;
    let pad_y = 28u32;
    let bar_h = ((height / 140).max(5)).min(14);
    let (bar_x, bar_y) = match position {
        "bottom-left" => (pad_x, height.saturating_sub(pad_y + bar_h)),
        "top-right" => (width.saturating_sub(bar_length_pixels + pad_x), pad_y),
        "top-left" => (pad_x, pad_y),
        _ => (
            width.saturating_sub(bar_length_pixels + pad_x),
            height.saturating_sub(pad_y + bar_h),
        ),
    };

    let bg_pad = 6u32;
    let bg_x0 = bar_x.saturating_sub(bg_pad);
    let bg_y0 = bar_y.saturating_sub(bg_pad);
    let bg_x1 = (bar_x + bar_length_pixels + bg_pad).min(width);
    let bg_y1 = (bar_y + bar_h + bg_pad).min(height);

    for py in bg_y0..bg_y1 {
        for px in bg_x0..bg_x1 {
            img.put_pixel(px, py, Rgba([10, 14, 22, 215]));
        }
    }

    let white = Rgba([255u8, 255, 255, 255]);
    for dy in 0..bar_h {
        for dx in 0..bar_length_pixels {
            let px = bar_x + dx;
            let py = bar_y + dy;
            if px < width && py < height {
                img.put_pixel(px, py, white);
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn apply_scale_bar(
    length_um: f64,
    pixels_per_um: f64,
    position: String,
    state: State<'_, EditorState>,
) -> Result<String, String> {
    let mut img = state
        .current_image
        .lock()
        .unwrap()
        .clone()
        .ok_or("No image loaded")?;
    draw_scale_bar_pixels(&mut img, length_um, pixels_per_um, &position)?;
    *state.current_image.lock().unwrap() = Some(img.clone());
    save_state(&state);
    img_to_base64(&img)
}

#[tauri::command]
pub async fn editor_apply_scale_bar_base64(
    base64_data: String,
    length_um: f64,
    pixels_per_um: f64,
    position: String,
) -> Result<EditorImageInfo, String> {
    tokio::task::spawn_blocking(move || {
        let mut rgba = decode_base64_to_rgba(&base64_data)?;
        draw_scale_bar_pixels(&mut rgba, length_um, pixels_per_um, &position)?;
        let (w, h) = (rgba.width(), rgba.height());
        let base64 = img_to_base64(&rgba)?;
        Ok(EditorImageInfo {
            width: w,
            height: h,
            base64,
        })
    })
    .await
    .map_err(|e| format!("Scale bar task failed: {}", e))?
}

#[tauri::command]
pub async fn undo_editor(state: State<'_, EditorState>) -> Result<String, String> {
    let mut history = state.history.lock().unwrap();
    if history.len() > 1 {
        let current = history.pop_back().unwrap();
        state.redo_stack.lock().unwrap().push_back(current);

        let previous = history.back().unwrap().clone();
        let img = RgbaImage::from_raw(previous.width, previous.height, previous.pixels)
            .ok_or("Failed to reconstruct image")?;
        *state.current_image.lock().unwrap() = Some(img.clone());
        return img_to_base64(&img);
    }
    Err("Nothing to undo".to_string())
}

#[tauri::command]
pub async fn redo_editor(state: State<'_, EditorState>) -> Result<String, String> {
    let mut redo = state.redo_stack.lock().unwrap();
    if let Some(item) = redo.pop_back() {
        let img = RgbaImage::from_raw(item.width, item.height, item.pixels)
            .ok_or("Failed to reconstruct image")?;
        *state.current_image.lock().unwrap() = Some(img.clone());

        let mut history = state.history.lock().unwrap();
        let redo_item = EditorHistoryItem {
            width: img.width(),
            height: img.height(),
            pixels: img.clone().into_raw(),
        };
        if history.len() >= MAX_HISTORY {
            history.pop_front();
        }
        history.push_back(redo_item);
        return img_to_base64(&img);
    }
    Err("Nothing to redo".to_string())
}

#[tauri::command]
pub async fn save_editor_image(
    path: String,
    base64_data: Option<String>,
    state: State<'_, EditorState>,
) -> Result<(), String> {
    let rgba = if let Some(ref data_str) = base64_data {
        decode_base64_to_rgba(data_str)?
    } else {
        state
            .current_image
            .lock()
            .unwrap()
            .clone()
            .ok_or("No image loaded")?
    };

    tokio::task::spawn_blocking(move || {
        let ext = std::path::Path::new(&path)
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("png")
            .to_lowercase();
        if ext == "jpg" || ext == "jpeg" {
            let rgb = DynamicImage::ImageRgba8(rgba).to_rgb8();
            rgb.save(&path)
                .map_err(|e| format!("Failed to save JPEG '{}': {}", path, e))
        } else {
            DynamicImage::ImageRgba8(rgba)
                .save(&path)
                .map_err(|e| format!("Failed to save image '{}': {}", path, e))
        }
    })
    .await
    .map_err(|e| format!("Save task failed: {}", e))?
}

#[tauri::command]
pub async fn update_image_from_canvas(
    base64_data: String,
    state: State<'_, EditorState>,
) -> Result<(), String> {
    let rgba = decode_base64_to_rgba(&base64_data)?;
    *state.current_image.lock().unwrap() = Some(rgba);
    save_state(&state);
    Ok(())
}

#[tauri::command]
pub async fn get_image_dimensions(state: State<'_, EditorState>) -> Result<(u32, u32), String> {
    let img = state
        .current_image
        .lock()
        .unwrap()
        .clone()
        .ok_or("No image loaded")?;
    Ok((img.width(), img.height()))
}

#[tauri::command]
pub async fn flip_image(
    direction: String,
    state: State<'_, EditorState>,
) -> Result<EditorImageInfo, String> {
    let img = state
        .current_image
        .lock()
        .unwrap()
        .clone()
        .ok_or("No image loaded")?;
    let flipped = match direction.as_str() {
        "horizontal" => image::imageops::flip_horizontal(&img),
        "vertical" => image::imageops::flip_vertical(&img),
        _ => return Err("Invalid direction".to_string()),
    };
    let (w, h) = (flipped.width(), flipped.height());
    let base64 = img_to_base64(&flipped)?;
    *state.current_image.lock().unwrap() = Some(flipped);
    save_state(&state);
    Ok(EditorImageInfo {
        width: w,
        height: h,
        base64,
    })
}

#[tauri::command]
pub async fn rotate_90(
    direction: String,
    state: State<'_, EditorState>,
) -> Result<EditorImageInfo, String> {
    let img = state
        .current_image
        .lock()
        .unwrap()
        .clone()
        .ok_or("No image loaded")?;
    let rotated = match direction.as_str() {
        "left" => image::imageops::rotate90(&img),
        "right" => image::imageops::rotate270(&img),
        _ => return Err("Invalid direction".to_string()),
    };
    let (w, h) = (rotated.width(), rotated.height());
    let base64 = img_to_base64(&rotated)?;
    *state.current_image.lock().unwrap() = Some(rotated);
    save_state(&state);
    Ok(EditorImageInfo {
        width: w,
        height: h,
        base64,
    })
}

#[tauri::command]
pub async fn resize_image(
    new_width: u32,
    new_height: u32,
    state: State<'_, EditorState>,
) -> Result<EditorImageInfo, String> {
    let img = state
        .current_image
        .lock()
        .unwrap()
        .clone()
        .ok_or("No image loaded")?;
    if new_width == 0 || new_height == 0 {
        return Err("Invalid dimensions".to_string());
    }
    let resized = DynamicImage::ImageRgba8(img)
        .resize_exact(new_width, new_height, FilterType::Lanczos3)
        .to_rgba8();
    let (w, h) = (resized.width(), resized.height());
    let base64 = img_to_base64(&resized)?;
    *state.current_image.lock().unwrap() = Some(resized);
    save_state(&state);
    Ok(EditorImageInfo {
        width: w,
        height: h,
        base64,
    })
}

#[tauri::command]
pub async fn resize_canvas(
    new_width: u32,
    new_height: u32,
    bg_r: u8,
    bg_g: u8,
    bg_b: u8,
    bg_a: u8,
    state: State<'_, EditorState>,
) -> Result<EditorImageInfo, String> {
    let img = state
        .current_image
        .lock()
        .unwrap()
        .clone()
        .ok_or("No image loaded")?;
    if new_width == 0 || new_height == 0 {
        return Err("Invalid dimensions".to_string());
    }
    let bg = Rgba([bg_r, bg_g, bg_b, bg_a]);
    let mut new_img = RgbaImage::from_pixel(new_width, new_height, bg);
    let copy_w = new_width.min(img.width());
    let copy_h = new_height.min(img.height());
    for y in 0..copy_h {
        for x in 0..copy_w {
            new_img.put_pixel(x, y, *img.get_pixel(x, y));
        }
    }
    let (w, h) = (new_img.width(), new_img.height());
    let base64 = img_to_base64(&new_img)?;
    *state.current_image.lock().unwrap() = Some(new_img);
    save_state(&state);
    Ok(EditorImageInfo {
        width: w,
        height: h,
        base64,
    })
}

#[tauri::command]
pub async fn resize_canvas_base64(
    base64_data: String,
    new_width: u32,
    new_height: u32,
    mode: Option<String>,
    bg_r: u8,
    bg_g: u8,
    bg_b: u8,
    bg_a: u8,
) -> Result<EditorImageInfo, String> {
    if new_width == 0 || new_height == 0 || new_width > 12000 || new_height > 12000 {
        return Err("Invalid resize dimensions (must be 1..12000)".to_string());
    }
    tokio::task::spawn_blocking(move || {
        let src = decode_base64_to_rgba(&base64_data)?;
        let out = if mode.as_deref() == Some("stretch") {
            DynamicImage::ImageRgba8(src)
                .resize_exact(new_width, new_height, FilterType::Lanczos3)
                .to_rgba8()
        } else {
            let mut canvas = RgbaImage::from_pixel(new_width, new_height, Rgba([bg_r, bg_g, bg_b, bg_a]));
            let cw = new_width.min(src.width());
            let ch = new_height.min(src.height());
            for y in 0..ch {
                for x in 0..cw {
                    canvas.put_pixel(x, y, *src.get_pixel(x, y));
                }
            }
            canvas
        };
        let (w, h) = (out.width(), out.height());
        let base64 = img_to_base64(&out)?;
        Ok(EditorImageInfo {
            width: w,
            height: h,
            base64,
        })
    })
    .await
    .map_err(|e| format!("Resize task failed: {}", e))?
}

#[tauri::command]
pub async fn editor_apply_filter(
    base64_data: String,
    filter_type: String,
    param: Option<f32>,
) -> Result<EditorImageInfo, String> {
    tokio::task::spawn_blocking(move || {
        let mut rgba = decode_base64_to_rgba(&base64_data)?;
        let (w, h) = (rgba.width() as usize, rgba.height() as usize);
        let strength = param.unwrap_or(1.5).clamp(0.3, 12.0);

        match filter_type.to_lowercase().as_str() {
            "gaussian" | "blur" => {
                let raw = rgba.into_raw();
                let filtered = Filters::gaussian_blur(&raw, w, h, 4, strength);
                rgba = RgbaImage::from_raw(w as u32, h as u32, filtered)
                    .ok_or("Failed to reconstruct blurred image")?;
            }
            "median" => {
                let raw = rgba.into_raw();
                let radius = (strength.round() as usize).clamp(1, 4);
                let filtered = Filters::median_filter(&raw, w, h, 4, radius);
                rgba = RgbaImage::from_raw(w as u32, h as u32, filtered)
                    .ok_or("Failed to reconstruct median image")?;
            }
            "sharpen" | "unsharp" => {
                let dyn_img = DynamicImage::ImageRgba8(rgba);
                rgba = dyn_img.unsharpen(strength, 2).to_rgba8();
            }
            "sobel" | "edge" => {
                let gray = DynamicImage::ImageRgba8(rgba.clone()).to_luma8();
                let mut out = RgbaImage::new(w as u32, h as u32);
                for y in 0..h {
                    for x in 0..w {
                        if x == 0 || y == 0 || x + 1 >= w || y + 1 >= h {
                            out.put_pixel(x as u32, y as u32, Rgba([0, 0, 0, 255]));
                            continue;
                        }
                        let p = |dx: isize, dy: isize| -> f32 {
                            gray.get_pixel((x as isize + dx) as u32, (y as isize + dy) as u32)[0] as f32
                        };
                        let gx = -p(-1, -1) - 2.0 * p(-1, 0) - p(-1, 1)
                            + p(1, -1)
                            + 2.0 * p(1, 0)
                            + p(1, 1);
                        let gy = -p(-1, -1) - 2.0 * p(0, -1) - p(1, -1)
                            + p(-1, 1)
                            + 2.0 * p(0, 1)
                            + p(1, 1);
                        let mag = ((gx * gx + gy * gy).sqrt()).clamp(0.0, 255.0) as u8;
                        let a = rgba.get_pixel(x as u32, y as u32)[3];
                        out.put_pixel(x as u32, y as u32, Rgba([mag, mag, mag, a]));
                    }
                }
                rgba = out;
            }
            "invert" => {
                for px in rgba.pixels_mut() {
                    px[0] = 255 - px[0];
                    px[1] = 255 - px[1];
                    px[2] = 255 - px[2];
                }
            }
            "grayscale" => {
                for px in rgba.pixels_mut() {
                    let g = (0.299 * px[0] as f32 + 0.587 * px[1] as f32 + 0.114 * px[2] as f32)
                        .round()
                        .clamp(0.0, 255.0) as u8;
                    px[0] = g;
                    px[1] = g;
                    px[2] = g;
                }
            }
            other => return Err(format!("Unknown filter '{}'", other)),
        }

        let (rw, rh) = (rgba.width(), rgba.height());
        let base64 = img_to_base64(&rgba)?;
        Ok(EditorImageInfo {
            width: rw,
            height: rh,
            base64,
        })
    })
    .await
    .map_err(|e| format!("Filter task failed: {}", e))?
}

fn stain_vectors_for_preset(
    preset: &str,
    custom_stains: Option<&[StainVector]>,
) -> Result<(StainVector, StainVector, StainVector), String> {
    match preset.to_lowercase().as_str() {
        "custom" => {
            let stains = custom_stains.ok_or_else(|| {
                "Custom deconvolution selected but no custom stain vectors were provided".to_string()
            })?;
            if stains.len() < 2 {
                return Err("Custom deconvolution requires at least 2 stain vectors".to_string());
            }
            let s0 = stains[0].normalized();
            let s1 = stains[1].normalized();
            let s2 = if stains.len() >= 3 {
                stains[2].normalized()
            } else {
                let cx = s0.g * s1.b - s0.b * s1.g;
                let cy = s0.b * s1.r - s0.r * s1.b;
                let cz = s0.r * s1.g - s0.g * s1.r;
                StainVector {
                    name: "Residual".into(),
                    r: cx,
                    g: cy,
                    b: cz,
                }
                .normalized()
            };
            Ok((s0, s1, s2))
        }
        "dab" => Ok((
            StainVector { name: "Hematoxylin".into(), r: 0.650, g: 0.704, b: 0.286 },
            StainVector { name: "DAB".into(), r: 0.268, g: 0.570, b: 0.776 },
            StainVector { name: "Residual".into(), r: 0.711, g: 0.424, b: 0.562 },
        )),
        "masson" => Ok((
            StainVector { name: "Methyl Blue".into(), r: 0.799, g: 0.591, b: 0.105 },
            StainVector { name: "Acid Fuchsin".into(), r: 0.100, g: 0.737, b: 0.668 },
            StainVector { name: "Residual".into(), r: 0.592, g: 0.326, b: 0.736 },
        )),
        "pas" => Ok((
            StainVector { name: "Hematoxylin".into(), r: 0.644, g: 0.716, b: 0.267 },
            StainVector { name: "PAS Magenta".into(), r: 0.175, g: 0.972, b: 0.154 },
            StainVector { name: "Residual".into(), r: 0.744, g: -0.075, b: 0.664 },
        )),
        "giemsa" => Ok((
            StainVector { name: "Giemsa Eosin".into(), r: 0.140, g: 0.960, b: 0.244 },
            StainVector { name: "Giemsa Methylene Blue".into(), r: 0.834, g: 0.510, b: 0.209 },
            StainVector { name: "Residual".into(), r: 0.534, g: -0.170, b: 0.828 },
        )),
        _ => Ok((
            StainVector { name: "Hematoxylin (Nuclei)".into(), r: 0.644, g: 0.716, b: 0.267 },
            StainVector { name: "Eosin (Cytoplasm)".into(), r: 0.093, g: 0.954, b: 0.283 },
            StainVector { name: "Residual".into(), r: 0.759, g: -0.170, b: 0.628 },
        )),
    }
}

#[tauri::command]
pub async fn editor_analyze_stain_region(
    base64_data: String,
    x: u32,
    y: u32,
    width: u32,
    height: u32,
    preset: String,
    custom_stains: Option<Vec<StainVector>>,
) -> Result<EditorStainAnalysisResult, String> {
    tokio::task::spawn_blocking(move || {
        let rgba = decode_base64_to_rgba(&base64_data)?;
        let (iw, ih) = rgba.dimensions();
        if iw == 0 || ih == 0 {
            return Err("Empty image".to_string());
        }
        let cx = x.min(iw - 1);
        let cy = y.min(ih - 1);
        let cw = width.max(1).min(iw - cx);
        let ch = height.max(1).min(ih - cy);

        let dyn_img = DynamicImage::ImageRgba8(rgba).crop_imm(cx, cy, cw, ch);
        let rgb = dyn_img.to_rgb8();
        let rgb_bytes = rgb.as_raw();

        let (s1, s2, s3) = stain_vectors_for_preset(&preset, custom_stains.as_deref())?;
        let deconv = HistologyAnalysis::deconvolve(
            rgb_bytes,
            cw as usize,
            ch as usize,
            &[s1.clone(), s2.clone(), s3],
        )?;

        let mean_od = |v: &[f32]| -> f64 {
            if v.is_empty() {
                0.0
            } else {
                v.iter().map(|&val| val.max(0.0) as f64).sum::<f64>() / v.len() as f64
            }
        };
        let s1_od = deconv.get(0).map(|d| mean_od(&d.optical_density)).unwrap_or(0.0);
        let s2_od = deconv.get(1).map(|d| mean_od(&d.optical_density)).unwrap_or(0.0);
        let total_od = (s1_od + s2_od).max(1e-6);

        Ok(EditorStainAnalysisResult {
            area_px: (cw as u64) * (ch as u64),
            stain_1_name: s1.name,
            stain_1_pct: (s1_od / total_od) * 100.0,
            stain_1_mean_od: s1_od,
            stain_2_name: s2.name,
            stain_2_pct: (s2_od / total_od) * 100.0,
            stain_2_mean_od: s2_od,
            mean_optical_density: (s1_od + s2_od) * 0.5,
        })
    })
    .await
    .map_err(|e| format!("Stain analysis task failed: {}", e))?
}

#[derive(Deserialize)]
pub struct EditorRoiPayload {
    pub name: String,
    pub shape_type: String, // "rectangle" | "point"
    pub x: f64,
    pub y: f64,
    pub width: Option<f64>,
    pub height: Option<f64>,
    pub color: String,
    pub notes: Option<String>,
}

#[tauri::command]
pub fn editor_send_roi_to_manager(
    rois: Vec<EditorRoiPayload>,
    roi_state: State<'_, RoiState>,
) -> Result<usize, String> {
    let mut added = 0usize;
    for r in rois {
        let shape = if r.shape_type == "point" {
            RoiShape::Point {
                point: Point2D { x: r.x, y: r.y },
            }
        } else {
            RoiShape::Rectangle {
                x: r.x,
                y: r.y,
                width: r.width.unwrap_or(10.0).max(1.0),
                height: r.height.unwrap_or(10.0).max(1.0),
            }
        };
        let item = RoiItem {
            id: String::new(),
            name: r.name,
            shape,
            color: r.color,
            group_name: "Editor".to_string(),
            slide_id: Some("EditorCanvas".to_string()),
            parent_id: None,
            class_id: None,
            class_name: Some("Editor".to_string()),
            is_visible: true,
            is_locked: false,
            tags: vec!["editor".to_string()],
            notes: r.notes,
            measurements: None,
        };
        roi_state.manager.add(item, None);
        added += 1;
    }
    Ok(added)
}

#[tauri::command]
pub async fn create_new_canvas(
    width: u32,
    height: u32,
    bg_hex: String,
    state: State<'_, EditorState>,
) -> Result<EditorImageInfo, String> {
    if width == 0 || height == 0 {
        return Err("Invalid dimensions".to_string());
    }
    let bg = if bg_hex == "transparent" {
        Rgba([0, 0, 0, 0])
    } else {
        let hex = bg_hex.trim_start_matches('#');
        let r = hex.get(0..2).and_then(|s| u8::from_str_radix(s, 16).ok()).unwrap_or(255);
        let g = hex.get(2..4).and_then(|s| u8::from_str_radix(s, 16).ok()).unwrap_or(255);
        let b = hex.get(4..6).and_then(|s| u8::from_str_radix(s, 16).ok()).unwrap_or(255);
        Rgba([r, g, b, 255])
    };
    let img = RgbaImage::from_pixel(width, height, bg);
    let base64 = img_to_base64(&img)?;
    *state.current_image.lock().unwrap() = Some(img);
    state.history.lock().unwrap().clear();
    state.redo_stack.lock().unwrap().clear();
    save_state(&state);
    Ok(EditorImageInfo {
        width,
        height,
        base64,
    })
}

#[tauri::command]
pub async fn get_system_fonts() -> Result<Vec<String>, String> {
    let mut fonts: Vec<String> = Vec::new();
    if let Some(font_dirs) = dirs_next::font_dir() {
        if let Ok(entries) = std::fs::read_dir(font_dirs) {
            for entry in entries.flatten() {
                let path = entry.path();
                if let Some(ext) = path.extension() {
                    let ext_lower = ext.to_string_lossy().to_lowercase();
                    if ext_lower == "ttf" || ext_lower == "otf" || ext_lower == "woff" {
                        if let Some(name) = path.file_stem() {
                            fonts.push(name.to_string_lossy().to_string());
                        }
                    }
                }
            }
        }
    }
    fonts.sort();
    fonts.dedup();
    Ok(fonts)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_editor_filter_and_resize_and_stain_analysis() {
        // Build synthetic pinkish-purple H&E-like 32x32 image
        let img = RgbaImage::from_pixel(32, 32, Rgba([160, 95, 175, 255]));
        let b64 = img_to_base64(&img).unwrap();

        let resized = resize_canvas_base64(b64.clone(), 48, 40, Some("canvas".into()), 255, 255, 255, 255)
            .await
            .unwrap();
        assert_eq!(resized.width, 48);
        assert_eq!(resized.height, 40);

        let blurred = editor_apply_filter(b64.clone(), "gaussian".into(), Some(1.2))
            .await
            .unwrap();
        assert_eq!(blurred.width, 32);

        let stain = editor_analyze_stain_region(b64.clone(), 4, 4, 20, 20, "he".into(), None)
            .await
            .unwrap();
        assert_eq!(stain.area_px, 400);
        assert!((stain.stain_1_pct + stain.stain_2_pct - 100.0).abs() < 1e-3);
        assert!(stain.mean_optical_density > 0.0);

        let custom_stain = editor_analyze_stain_region(
            b64,
            4,
            4,
            20,
            20,
            "custom".into(),
            Some(vec![
                StainVector { name: "Custom A".into(), r: 0.65, g: 0.70, b: 0.29 },
                StainVector { name: "Custom B".into(), r: 0.27, g: 0.57, b: 0.78 },
            ]),
        )
        .await
        .unwrap();
        assert_eq!(custom_stain.stain_1_name, "Custom A");
        assert_eq!(custom_stain.stain_2_name, "Custom B");
    }
}
