use image::{imageops::FilterType, DynamicImage, GenericImageView, ImageFormat, RgbImage, RgbaImage};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::File;
use std::io::{BufReader, Cursor, Read};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tiff::decoder::{Decoder, DecodingResult};
use tiff::tags::Tag;
use uuid::Uuid;

/// Details of a single resolution layer in a multi-resolution pyramid (WSI-02)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PyramidLevel {
    pub level: u32,
    pub width: u32,
    pub height: u32,
    pub downsample: f64,
    pub tile_width: u32,
    pub tile_height: u32,
    pub num_tiles_x: u32,
    pub num_tiles_y: u32,
}

/// Metadata and spatial calibration of a whole slide image (WSI-01, DATA-03, M2-01, M2-03)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WsiMetadata {
    pub slide_id: String,
    pub file_name: String,
    pub file_path: String,
    pub vendor_format: String,
    pub level_0_width: u32,
    pub level_0_height: u32,
    pub mpp_x: f64,
    pub mpp_y: f64,
    pub magnification: f64,
    pub channel_count: u32,
    pub is_calibrated: bool,
    pub is_pyramidal: bool,
    pub raw_tags: HashMap<String, String>,
    pub levels: Vec<PyramidLevel>,
}

pub trait WsiReader: Send + Sync {
    fn metadata(&self) -> &WsiMetadata;
    fn read_tile(&self, level: u32, tile_x: u32, tile_y: u32) -> Result<Vec<u8>, String>;
    fn read_region(
        &self,
        level: u32,
        x: u32,
        y: u32,
        width: u32,
        height: u32,
    ) -> Result<Vec<u8>, String>;
    fn get_thumbnail(&self, max_size: u32) -> Result<Vec<u8>, String>;
    fn reader_type(&self) -> &'static str;
    fn is_pyramidal(&self) -> bool {
        self.metadata().is_pyramidal
    }
}

// ── TIFF / SVS Metadata Probe Helpers (M2-02, FIND-001, FIND-002) ─────────────

fn parse_aperio_description(
    header_str: &str,
    tags: &mut HashMap<String, String>,
    mpp: &mut Option<(f64, f64)>,
    mag: &mut Option<f64>,
) {
    for part in header_str.split('|') {
        let mut kv = part.splitn(2, '=');
        if let (Some(k), Some(v)) = (kv.next(), kv.next()) {
            let key = k.trim().to_string();
            let val = v.trim().to_string();
            if key == "MPP" {
                if let Ok(parsed_mpp) = val.parse::<f64>() {
                    *mpp = Some((parsed_mpp, parsed_mpp));
                }
            } else if key == "AppMag" {
                if let Ok(parsed_mag) = val.parse::<f64>() {
                    *mag = Some(parsed_mag);
                }
            }
            if !key.is_empty() {
                tags.insert(format!("Aperio.{}", key), val);
            }
        }
    }
}

fn extract_xml_attr(xml: &str, attr: &str) -> Option<String> {
    let needle_dq = format!("{}=\"", attr);
    if let Some(start) = xml.find(&needle_dq) {
        let rest = &xml[start + needle_dq.len()..];
        if let Some(end) = rest.find('"') {
            return Some(rest[..end].to_string());
        }
    }
    let needle_sq = format!("{}='", attr);
    if let Some(start) = xml.find(&needle_sq) {
        let rest = &xml[start + needle_sq.len()..];
        if let Some(end) = rest.find('\'') {
            return Some(rest[..end].to_string());
        }
    }
    None
}

fn unit_to_microns_scale(unit: Option<&str>) -> f64 {
    match unit.map(|u| u.trim().to_lowercase()).as_deref() {
        Some("mm") => 1000.0,
        Some("cm") => 10_000.0,
        Some("nm") => 0.001,
        Some("m") => 1_000_000.0,
        _ => 1.0, // µm / um / micrometer
    }
}

fn parse_ome_xml_description(
    xml: &str,
    tags: &mut HashMap<String, String>,
    mpp: &mut Option<(f64, f64)>,
    mag: &mut Option<f64>,
) {
    if let (Some(px_str), Some(py_str)) = (
        extract_xml_attr(xml, "PhysicalSizeX"),
        extract_xml_attr(xml, "PhysicalSizeY"),
    ) {
        if let (Ok(px), Ok(py)) = (px_str.parse::<f64>(), py_str.parse::<f64>()) {
            let ux = extract_xml_attr(xml, "PhysicalSizeXUnit");
            let uy = extract_xml_attr(xml, "PhysicalSizeYUnit");
            let mx = px * unit_to_microns_scale(ux.as_deref());
            let my = py * unit_to_microns_scale(uy.as_deref());
            if mx > 0.0 && my > 0.0 {
                *mpp = Some((mx, my));
                tags.insert("OME.PhysicalSizeX_um".to_string(), format!("{:.6}", mx));
                tags.insert("OME.PhysicalSizeY_um".to_string(), format!("{:.6}", my));
            }
        }
    }
    if let Some(sc) = extract_xml_attr(xml, "SizeC") {
        tags.insert("OME.SizeC".to_string(), sc);
    }
    if let Some(nom_mag) = extract_xml_attr(xml, "NominalMagnification") {
        if let Ok(m) = nom_mag.parse::<f64>() {
            *mag = Some(m);
            tags.insert("OME.NominalMagnification".to_string(), nom_mag);
        }
    }
}

fn probe_svs_or_tiff_metadata(
    path: &Path,
) -> (
    HashMap<String, String>,
    Option<(f64, f64)>,
    Option<f64>,
    Vec<(usize, u32, u32)>,
) {
    let mut tags = HashMap::new();
    let mut mpp = None;
    let mut mag = None;
    let mut ifd_dims = Vec::new();

    // First try structured TIFF IFD inspection via `tiff` crate (reads ImageDescription + pyramid IFDs)
    if let Ok(file) = File::open(path) {
        if let Ok(mut decoder) = Decoder::new(BufReader::new(file)) {
            let mut idx = 0usize;
            loop {
                if let Ok((w, h)) = decoder.dimensions() {
                    ifd_dims.push((idx, w, h));
                    tags.insert(format!("TIFF.IFD{}.Size", idx), format!("{}x{}", w, h));
                }
                if let Ok(desc) = decoder.get_tag_ascii_string(Tag::ImageDescription) {
                    if desc.contains("Aperio") {
                        parse_aperio_description(&desc, &mut tags, &mut mpp, &mut mag);
                    } else if desc.contains("<OME") || desc.contains("PhysicalSizeX") {
                        parse_ome_xml_description(&desc, &mut tags, &mut mpp, &mut mag);
                    } else if idx == 0 && !desc.trim().is_empty() {
                        tags.insert(
                            "TIFF.ImageDescription".to_string(),
                            desc.chars().take(512).collect(),
                        );
                    }
                }
                idx += 1;
                if !decoder.more_images() || decoder.next_image().is_err() || idx >= 32 {
                    break;
                }
            }
            if !ifd_dims.is_empty() {
                tags.insert("TIFF.IFDCount".to_string(), ifd_dims.len().to_string());
            }
        }
    }

    // Fallback: raw 64KB header scan for embedded Aperio tags if structured IFD missed it
    if mpp.is_none() || mag.is_none() {
        if let Ok(mut file) = File::open(path) {
            let mut buffer = vec![0u8; 65536];
            if let Ok(bytes_read) = file.read(&mut buffer) {
                buffer.truncate(bytes_read);
                let text = String::from_utf8_lossy(&buffer);
                if let Some(aperio_pos) = text.find("Aperio") {
                    let snippet = &text[aperio_pos..];
                    let end_pos = snippet.find('\0').unwrap_or_else(|| snippet.len().min(4096));
                    parse_aperio_description(&snippet[..end_pos], &mut tags, &mut mpp, &mut mag);
                }
            }
        }
    }

    (tags, mpp, mag, ifd_dims)
}

fn decode_tiff_ifd(path: &Path, target_ifd: usize) -> Result<DynamicImage, String> {
    let file = File::open(path).map_err(|e| format!("Cannot open TIFF/SVS file: {}", e))?;
    let mut decoder = Decoder::new(BufReader::new(file))
        .map_err(|e| format!("Invalid TIFF/SVS header: {:?}", e))?;
    for _ in 0..target_ifd {
        if !decoder.more_images() {
            return Err(format!("TIFF IFD {} out of bounds", target_ifd));
        }
        decoder
            .next_image()
            .map_err(|e| format!("Failed to seek to TIFF IFD {}: {:?}", target_ifd, e))?;
    }
    let (w, h) = decoder
        .dimensions()
        .map_err(|e| format!("Cannot read TIFF dimensions: {:?}", e))?;
    let colortype = decoder
        .colortype()
        .map_err(|e| format!("Unsupported TIFF color type: {:?}", e))?;
    let img_data = decoder
        .read_image()
        .map_err(|e| format!("Failed to decode TIFF raster: {:?}", e))?;

    match (colortype, img_data) {
        (tiff::ColorType::RGB(8), DecodingResult::U8(buf)) => RgbImage::from_raw(w, h, buf)
            .map(DynamicImage::ImageRgb8)
            .ok_or_else(|| "TIFF RGB buffer length mismatch".to_string()),
        (tiff::ColorType::RGBA(8), DecodingResult::U8(buf)) => RgbaImage::from_raw(w, h, buf)
            .map(DynamicImage::ImageRgba8)
            .ok_or_else(|| "TIFF RGBA buffer length mismatch".to_string()),
        (tiff::ColorType::Gray(8), DecodingResult::U8(buf)) => {
            image::GrayImage::from_raw(w, h, buf)
                .map(DynamicImage::ImageLuma8)
                .ok_or_else(|| "TIFF Gray buffer length mismatch".to_string())
        }
        _ => Err(format!("Unsupported TIFF pixel layout: {:?}", colortype)),
    }
}

pub fn build_pyramid_levels(level_0_w: u32, level_0_h: u32, tile_size: u32) -> Vec<PyramidLevel> {
    let mut levels = Vec::new();
    let mut current_w = level_0_w;
    let mut current_h = level_0_h;
    let mut level_idx = 0;
    let mut downsample = 1.0;

    loop {
        let num_tiles_x = (current_w + tile_size - 1) / tile_size;
        let num_tiles_y = (current_h + tile_size - 1) / tile_size;

        levels.push(PyramidLevel {
            level: level_idx,
            width: current_w,
            height: current_h,
            downsample,
            tile_width: tile_size,
            tile_height: tile_size,
            num_tiles_x,
            num_tiles_y,
        });

        if current_w <= tile_size && current_h <= tile_size {
            break;
        }
        if level_idx >= 7 {
            break; // max 8 levels
        }

        current_w = (current_w / 2).max(1);
        current_h = (current_h / 2).max(1);
        downsample *= 2.0;
        level_idx += 1;
    }

    levels
}

// ── Standard Raster Reader (M2-03) ───────────────────────────────────────────

/// Reader for standard 2D raster images (PNG, JPEG, BMP) with on-demand tiling and genuine calibration
pub struct StandardRasterReader {
    metadata: WsiMetadata,
    base_image: DynamicImage,
    tile_size: u32,
}

impl StandardRasterReader {
    pub fn open(path_str: &str, tile_size: u32) -> Result<Self, String> {
        let path = Path::new(path_str);
        if !path.exists() {
            return Err(format!("Slide file not found: {}", path_str));
        }

        let extension = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();

        let vendor_format = match extension.as_str() {
            "png" => "Portable Network Graphics (Raster PNG)",
            "jpg" | "jpeg" => "JPEG Raster Image",
            "bmp" => "Bitmap Raster (BMP)",
            _ => "Standard Raster Image",
        }
        .to_string();

        let dynamic_img = image::ImageReader::open(path)
            .map_err(|e| format!("Cannot open file: {}", e))?
            .with_guessed_format()
            .map_err(|e| format!("Failed to probe format: {}", e))?
            .decode()
            .map_err(|e| format!("Failed to decode image data: {}", e))?;

        let (width, height) = dynamic_img.dimensions();
        let slide_id = Uuid::new_v4().to_string();
        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("Raster Image")
            .to_string();

        let levels = build_pyramid_levels(width, height, tile_size);

        // Standard raster images have NO assumed MPP or magnification unless user-specified
        let metadata = WsiMetadata {
            slide_id,
            file_name,
            file_path: path_str.to_string(),
            vendor_format,
            level_0_width: width,
            level_0_height: height,
            mpp_x: 0.0,
            mpp_y: 0.0,
            magnification: 0.0,
            channel_count: 3,
            is_calibrated: false,
            is_pyramidal: false,
            raw_tags: HashMap::new(),
            levels,
        };

        Ok(Self {
            metadata,
            base_image: dynamic_img,
            tile_size,
        })
    }
}

impl WsiReader for StandardRasterReader {
    fn metadata(&self) -> &WsiMetadata {
        &self.metadata
    }

    fn reader_type(&self) -> &'static str {
        "StandardRasterReader"
    }

    fn read_tile(&self, level: u32, tile_x: u32, tile_y: u32) -> Result<Vec<u8>, String> {
        let level_info = self
            .metadata
            .levels
            .iter()
            .find(|l| l.level == level)
            .ok_or_else(|| format!("Invalid pyramid level: {}", level))?;

        if tile_x >= level_info.num_tiles_x || tile_y >= level_info.num_tiles_y {
            return Err(format!(
                "Tile coordinates ({}, {}) out of bounds for level {}",
                tile_x, tile_y, level
            ));
        }

        let downsample = level_info.downsample;
        let x_level0 = (tile_x as f64 * self.tile_size as f64 * downsample).round() as u32;
        let y_level0 = (tile_y as f64 * self.tile_size as f64 * downsample).round() as u32;

        let w_level0 = ((self.tile_size as f64 * downsample).round() as u32)
            .min(self.metadata.level_0_width.saturating_sub(x_level0));
        let h_level0 = ((self.tile_size as f64 * downsample).round() as u32)
            .min(self.metadata.level_0_height.saturating_sub(y_level0));

        if w_level0 == 0 || h_level0 == 0 {
            return Err("Zero-sized tile requested".to_string());
        }

        let cropped = self.base_image.crop_imm(x_level0, y_level0, w_level0, h_level0);
        let target_tile = if downsample > 1.0 {
            let target_w = (w_level0 as f64 / downsample).round().max(1.0) as u32;
            let target_h = (h_level0 as f64 / downsample).round().max(1.0) as u32;
            cropped.resize_exact(target_w, target_h, FilterType::Triangle)
        } else {
            cropped
        };

        let mut jpeg_bytes = Vec::new();
        let mut cursor = Cursor::new(&mut jpeg_bytes);
        target_tile
            .write_to(&mut cursor, ImageFormat::Jpeg)
            .map_err(|e| format!("Failed to encode tile JPEG: {}", e))?;

        Ok(jpeg_bytes)
    }

    fn read_region(
        &self,
        level: u32,
        x: u32,
        y: u32,
        width: u32,
        height: u32,
    ) -> Result<Vec<u8>, String> {
        let level_info = self
            .metadata
            .levels
            .iter()
            .find(|l| l.level == level)
            .ok_or_else(|| format!("Invalid pyramid level: {}", level))?;

        let downsample = level_info.downsample;
        let x_l0 = (x as f64 * downsample).round() as u32;
        let y_l0 = (y as f64 * downsample).round() as u32;
        let w_l0 = ((width as f64 * downsample).round() as u32)
            .min(self.metadata.level_0_width.saturating_sub(x_l0));
        let h_l0 = ((height as f64 * downsample).round() as u32)
            .min(self.metadata.level_0_height.saturating_sub(y_l0));

        if w_l0 == 0 || h_l0 == 0 {
            return Err("Zero region requested".to_string());
        }

        let cropped = self.base_image.crop_imm(x_l0, y_l0, w_l0, h_l0);
        let target_region = if downsample > 1.0 {
            cropped.resize_exact(width, height, FilterType::Triangle)
        } else {
            cropped
        };

        let mut jpeg_bytes = Vec::new();
        let mut cursor = Cursor::new(&mut jpeg_bytes);
        target_region
            .write_to(&mut cursor, ImageFormat::Jpeg)
            .map_err(|e| format!("Failed to encode region JPEG: {}", e))?;

        Ok(jpeg_bytes)
    }

    fn get_thumbnail(&self, max_size: u32) -> Result<Vec<u8>, String> {
        let thumb = self.base_image.thumbnail(max_size, max_size);
        let mut jpeg_bytes = Vec::new();
        let mut cursor = Cursor::new(&mut jpeg_bytes);
        thumb
            .write_to(&mut cursor, ImageFormat::Jpeg)
            .map_err(|e| format!("Failed to encode thumbnail JPEG: {}", e))?;
        Ok(jpeg_bytes)
    }
}

// ── Pyramidal Whole Slide Reader (M2-02, FIND-001, FIND-002) ──────────────────

/// Native pyramidal slide reader for multi-resolution digital pathology formats
pub struct PyramidalSlideReader {
    metadata: WsiMetadata,
    file_path: PathBuf,
    native_ifd_map: HashMap<u32, usize>,
    level_cache: Mutex<HashMap<u32, Arc<DynamicImage>>>,
    fallback_base: Option<Arc<DynamicImage>>,
    tile_size: u32,
}

impl PyramidalSlideReader {
    pub fn open(path_str: &str, tile_size: u32) -> Result<Self, String> {
        let path = Path::new(path_str);
        if !path.exists() {
            return Err(format!("Slide file not found: {}", path_str));
        }

        let extension = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();

        let vendor_format = match extension.as_str() {
            "svs" => "Aperio SVS (WSI)",
            "ndpi" => "Hamamatsu NanoZoomer NDPI",
            "mrxs" => "3DHISTECH MRXS",
            "tif" | "tiff" => "Pyramidal BigTIFF / OME-TIFF",
            _ => "Digital Pathology Whole Slide",
        }
        .to_string();

        let (mut raw_tags, mpp_opt, mag_opt, ifd_dims) = probe_svs_or_tiff_metadata(path);

        let mut native_ifd_map: HashMap<u32, usize> = HashMap::new();
        let mut fallback_base: Option<Arc<DynamicImage>> = None;
        let (width, height, levels);

        if ifd_dims.len() > 1 {
            // Native multi-IFD pyramid: select IFDs matching the base aspect ratio sorted largest -> smallest
            let (_, base_w, base_h) = ifd_dims[0];
            let base_aspect = base_w as f64 / base_h.max(1) as f64;
            let mut pyramid_ifds: Vec<(usize, u32, u32)> = ifd_dims
                .iter()
                .copied()
                .filter(|&(_, w, h)| {
                    if w == 0 || h == 0 || w > base_w || h > base_h {
                        return false;
                    }
                    let aspect = w as f64 / h as f64;
                    (aspect - base_aspect).abs() / base_aspect.max(0.001) <= 0.15
                })
                .collect();
            pyramid_ifds.sort_by(|a, b| (b.1 as u64 * b.2 as u64).cmp(&(a.1 as u64 * a.2 as u64)));
            pyramid_ifds.dedup_by(|a, b| a.1 == b.1 && a.2 == b.2);

            width = base_w;
            height = base_h;
            raw_tags.insert(
                "TIFF.NativePyramid".to_string(),
                format!("{} native IFD levels", pyramid_ifds.len()),
            );

            let mut built_levels = Vec::with_capacity(pyramid_ifds.len());
            for (lvl_idx, (ifd_idx, lw, lh)) in pyramid_ifds.into_iter().enumerate() {
                let lvl = lvl_idx as u32;
                native_ifd_map.insert(lvl, ifd_idx);
                built_levels.push(PyramidLevel {
                    level: lvl,
                    width: lw,
                    height: lh,
                    downsample: (base_w as f64 / lw.max(1) as f64).max(1.0),
                    tile_width: tile_size,
                    tile_height: tile_size,
                    num_tiles_x: (lw + tile_size - 1) / tile_size,
                    num_tiles_y: (lh + tile_size - 1) / tile_size,
                });
            }
            levels = built_levels;
        } else {
            let dynamic_img = match image::ImageReader::open(path) {
                Ok(reader) => match reader.with_guessed_format() {
                    Ok(fmt_reader) => match fmt_reader.decode() {
                        Ok(img) => img,
                        Err(e) => decode_tiff_ifd(path, 0).map_err(|tiff_err| {
                            if matches!(extension.as_str(), "ndpi" | "mrxs") {
                                format!(
                                    "Vendor WSI format .{} requires native OpenSlide libraries (libopenslide-0.dll) or OME-TIFF conversion ({}; {})",
                                    extension, e, tiff_err
                                )
                            } else {
                                format!("Failed to decode slide image data: {} ({})", e, tiff_err)
                            }
                        })?,
                    },
                    Err(e) => decode_tiff_ifd(path, 0)
                        .map_err(|tiff_err| format!("Failed to probe format: {} ({})", e, tiff_err))?,
                },
                Err(e) => return Err(format!("Cannot open file: {}", e)),
            };
            let (w, h) = dynamic_img.dimensions();
            width = w;
            height = h;
            levels = build_pyramid_levels(width, height, tile_size);
            fallback_base = Some(Arc::new(dynamic_img));
        }

        let slide_id = Uuid::new_v4().to_string();
        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("Slide")
            .to_string();

        // Genuine calibration: if metadata contains MPP or OME PhysicalSize, use it; otherwise Unknown (0.0)
        let (mpp_x, mpp_y, is_calibrated) = match mpp_opt {
            Some((mx, my)) if mx > 0.0 && my > 0.0 => (mx, my, true),
            _ => (0.0, 0.0, false),
        };
        let magnification = mag_opt.unwrap_or(0.0);
        let channel_count = raw_tags
            .get("OME.SizeC")
            .and_then(|s| s.parse::<u32>().ok())
            .unwrap_or(3);

        let metadata = WsiMetadata {
            slide_id,
            file_name,
            file_path: path_str.to_string(),
            vendor_format,
            level_0_width: width,
            level_0_height: height,
            mpp_x,
            mpp_y,
            magnification,
            channel_count,
            is_calibrated,
            is_pyramidal: true,
            raw_tags,
            levels,
        };

        Ok(Self {
            metadata,
            file_path: path.to_path_buf(),
            native_ifd_map,
            level_cache: Mutex::new(HashMap::new()),
            fallback_base,
            tile_size,
        })
    }

    fn get_or_decode_level(&self, level: u32) -> Result<Option<Arc<DynamicImage>>, String> {
        if let Some(&ifd_idx) = self.native_ifd_map.get(&level) {
            {
                let cache = self
                    .level_cache
                    .lock()
                    .map_err(|e| format!("Level cache lock poisoned: {}", e))?;
                if let Some(img) = cache.get(&level) {
                    return Ok(Some(Arc::clone(img)));
                }
            }
            let decoded = Arc::new(decode_tiff_ifd(&self.file_path, ifd_idx)?);
            let mut cache = self
                .level_cache
                .lock()
                .map_err(|e| format!("Level cache lock poisoned: {}", e))?;
            cache.insert(level, Arc::clone(&decoded));
            return Ok(Some(decoded));
        }
        Ok(None)
    }
}

impl WsiReader for PyramidalSlideReader {
    fn metadata(&self) -> &WsiMetadata {
        &self.metadata
    }

    fn reader_type(&self) -> &'static str {
        "PyramidalSlideReader"
    }

    fn read_tile(&self, level: u32, tile_x: u32, tile_y: u32) -> Result<Vec<u8>, String> {
        let level_info = self
            .metadata
            .levels
            .iter()
            .find(|l| l.level == level)
            .ok_or_else(|| format!("Invalid pyramid level: {}", level))?;

        if tile_x >= level_info.num_tiles_x || tile_y >= level_info.num_tiles_y {
            return Err(format!(
                "Tile coordinates ({}, {}) out of bounds for level {}",
                tile_x, tile_y, level
            ));
        }

        let target_tile = if let Some(native_img) = self.get_or_decode_level(level)? {
            let x_l = tile_x * self.tile_size;
            let y_l = tile_y * self.tile_size;
            let w_l = self.tile_size.min(level_info.width.saturating_sub(x_l));
            let h_l = self.tile_size.min(level_info.height.saturating_sub(y_l));
            if w_l == 0 || h_l == 0 {
                return Err("Zero-sized tile requested".to_string());
            }
            native_img.crop_imm(x_l, y_l, w_l, h_l)
        } else if let Some(ref base) = self.fallback_base {
            let downsample = level_info.downsample;
            let x_level0 = (tile_x as f64 * self.tile_size as f64 * downsample).round() as u32;
            let y_level0 = (tile_y as f64 * self.tile_size as f64 * downsample).round() as u32;

            let w_level0 = ((self.tile_size as f64 * downsample).round() as u32)
                .min(self.metadata.level_0_width.saturating_sub(x_level0));
            let h_level0 = ((self.tile_size as f64 * downsample).round() as u32)
                .min(self.metadata.level_0_height.saturating_sub(y_level0));

            if w_level0 == 0 || h_level0 == 0 {
                return Err("Zero-sized tile requested".to_string());
            }

            let cropped = base.crop_imm(x_level0, y_level0, w_level0, h_level0);
            if downsample > 1.0 {
                let target_w = (w_level0 as f64 / downsample).round().max(1.0) as u32;
                let target_h = (h_level0 as f64 / downsample).round().max(1.0) as u32;
                cropped.resize_exact(target_w, target_h, FilterType::Triangle)
            } else {
                cropped
            }
        } else {
            return Err("No slide image source available".to_string());
        };

        let mut jpeg_bytes = Vec::new();
        let mut cursor = Cursor::new(&mut jpeg_bytes);
        target_tile
            .write_to(&mut cursor, ImageFormat::Jpeg)
            .map_err(|e| format!("Failed to encode tile JPEG: {}", e))?;

        Ok(jpeg_bytes)
    }

    fn read_region(
        &self,
        level: u32,
        x: u32,
        y: u32,
        width: u32,
        height: u32,
    ) -> Result<Vec<u8>, String> {
        let level_info = self
            .metadata
            .levels
            .iter()
            .find(|l| l.level == level)
            .ok_or_else(|| format!("Invalid pyramid level: {}", level))?;

        let target_region = if let Some(native_img) = self.get_or_decode_level(level)? {
            let w_l = width.min(level_info.width.saturating_sub(x));
            let h_l = height.min(level_info.height.saturating_sub(y));
            if w_l == 0 || h_l == 0 {
                return Err("Zero region requested".to_string());
            }
            native_img.crop_imm(x, y, w_l, h_l)
        } else if let Some(ref base) = self.fallback_base {
            let downsample = level_info.downsample;
            let x_l0 = (x as f64 * downsample).round() as u32;
            let y_l0 = (y as f64 * downsample).round() as u32;
            let w_l0 = ((width as f64 * downsample).round() as u32)
                .min(self.metadata.level_0_width.saturating_sub(x_l0));
            let h_l0 = ((height as f64 * downsample).round() as u32)
                .min(self.metadata.level_0_height.saturating_sub(y_l0));

            if w_l0 == 0 || h_l0 == 0 {
                return Err("Zero region requested".to_string());
            }

            let cropped = base.crop_imm(x_l0, y_l0, w_l0, h_l0);
            if downsample > 1.0 {
                cropped.resize_exact(width, height, FilterType::Triangle)
            } else {
                cropped
            }
        } else {
            return Err("No slide image source available".to_string());
        };

        let mut jpeg_bytes = Vec::new();
        let mut cursor = Cursor::new(&mut jpeg_bytes);
        target_region
            .write_to(&mut cursor, ImageFormat::Jpeg)
            .map_err(|e| format!("Failed to encode region JPEG: {}", e))?;

        Ok(jpeg_bytes)
    }

    fn get_thumbnail(&self, max_size: u32) -> Result<Vec<u8>, String> {
        let thumb_source = if !self.native_ifd_map.is_empty() {
            // Choose the smallest pyramid level that still satisfies max_size (avoids decoding level 0!)
            let best_level = self
                .metadata
                .levels
                .iter()
                .rev()
                .find(|l| l.width >= max_size || l.height >= max_size)
                .or_else(|| self.metadata.levels.last())
                .map(|l| l.level)
                .unwrap_or(0);
            self.get_or_decode_level(best_level)?
                .ok_or_else(|| "Failed to decode thumbnail IFD".to_string())?
        } else if let Some(ref base) = self.fallback_base {
            Arc::clone(base)
        } else {
            return Err("No slide image source available".to_string());
        };

        let thumb = thumb_source.thumbnail(max_size, max_size);
        let mut jpeg_bytes = Vec::new();
        let mut cursor = Cursor::new(&mut jpeg_bytes);
        thumb
            .write_to(&mut cursor, ImageFormat::Jpeg)
            .map_err(|e| format!("Failed to encode thumbnail JPEG: {}", e))?;
        Ok(jpeg_bytes)
    }
}

// ── Reader Factory (M2-01, M2-03) ─────────────────────────────────────────────

/// Automatically selects and instantiates the correct slide reader based on file inspection
pub fn open_slide_auto(path_str: &str, tile_size: u32) -> Result<Arc<dyn WsiReader>, String> {
    let path = Path::new(path_str);
    if !path.exists() {
        return Err(format!("File not found: {}", path_str));
    }

    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();

    match ext.as_str() {
        "png" | "jpg" | "jpeg" | "bmp" => {
            let reader = StandardRasterReader::open(path_str, tile_size)?;
            Ok(Arc::new(reader))
        }
        "svs" | "ndpi" | "mrxs" | "tif" | "tiff" => {
            let reader = PyramidalSlideReader::open(path_str, tile_size)?;
            Ok(Arc::new(reader))
        }
        _ => {
            // Fallback: try Pyramidal, then StandardRaster
            if let Ok(pyramidal) = PyramidalSlideReader::open(path_str, tile_size) {
                Ok(Arc::new(pyramidal))
            } else {
                let raster = StandardRasterReader::open(path_str, tile_size)?;
                Ok(Arc::new(raster))
            }
        }
    }
}
