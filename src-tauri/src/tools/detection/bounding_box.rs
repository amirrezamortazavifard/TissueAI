use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BoundingBox {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub confidence: f32,
    pub class_id: i32,
    pub class_name: String,
}

impl BoundingBox {
    pub fn left(&self) -> f32 {
        self.x - self.width / 2.0
    }

    pub fn top(&self) -> f32 {
        self.y - self.height / 2.0
    }

    pub fn right(&self) -> f32 {
        self.x + self.width / 2.0
    }

    pub fn bottom(&self) -> f32 {
        self.y + self.height / 2.0
    }

    pub fn area(&self) -> f32 {
        self.width * self.height
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImageDetectionResult {
    pub file_path: String,
    pub detections: Vec<BoundingBox>,
    pub processing_time_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DetectionInfo {
    pub index: usize,
    pub label: String,
    pub confidence: f32,
    pub original_box: BoundingBox,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelMetadataInfo {
    pub model_path: String,
    pub file_name: String,
    pub class_names: Vec<String>,
    pub class_count: usize,
    pub input_width: u32,
    pub input_height: u32,
    pub execution_provider: String,
    pub file_size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdvancedDetectionResult {
    pub file_path: String,
    /// Detections in original image pixel coordinates (center x, y, width, height)
    pub detections: Vec<BoundingBox>,
    pub raw_candidate_count: usize,
    pub image_width: u32,
    pub image_height: u32,
    pub model_input_width: u32,
    pub model_input_height: u32,
    pub processing_time_ms: f64,
    pub execution_provider: String,
    pub tiled: bool,
    pub tiles_processed: usize,
    pub class_names: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RefilterResult {
    pub detections: Vec<BoundingBox>,
    pub raw_candidate_count: usize,
    pub filter_time_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DetectionImageInfo {
    pub file_path: String,
    pub width: u32,
    pub height: u32,
    pub preview_data_url: String,
    pub format: String,
    pub mpp_x: f64,
    pub mpp_y: f64,
    pub magnification: f64,
    pub is_calibrated: bool,
}
