use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DinoV3Variant {
    Full,
    Q4,
    Quantized,
    Custom,
}

impl DinoV3Variant {
    pub fn as_str(&self) -> &'static str {
        match self {
            DinoV3Variant::Full => "full",
            DinoV3Variant::Q4 => "q4",
            DinoV3Variant::Quantized => "quantized",
            DinoV3Variant::Custom => "custom",
        }
    }

    pub fn display_name(&self) -> &'static str {
        match self {
            DinoV3Variant::Full => "DINOv3 ViT-S/16 Full (FP32)",
            DinoV3Variant::Q4 => "DINOv3 ViT-S/16 Q4 (4-bit)",
            DinoV3Variant::Quantized => "DINOv3 ViT-S/16 Quantized (INT8)",
            DinoV3Variant::Custom => "DINOv3 Custom ONNX",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DinoV3ModelInfo {
    pub id: String,
    pub variant: DinoV3Variant,
    pub display_name: String,
    pub file_name: String,
    pub onnx_path: String,
    pub external_data_path: Option<String>,
    pub external_data_present: bool,
    pub onnx_size_bytes: u64,
    pub external_data_size_bytes: u64,
    pub valid: bool,
    pub validation_error: Option<String>,
    pub loaded: bool,
    pub execution_provider: Option<String>,
    pub last_load_ms: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DinoV3PreprocessConfig {
    pub patch_size: usize,
    pub start_index: usize,
    pub feature_dim: usize,
    pub scale: f32,
    pub mean: [f32; 3],
    pub std: [f32; 3],
}

impl Default for DinoV3PreprocessConfig {
    fn default() -> Self {
        Self {
            patch_size: 16,
            start_index: 5,
            feature_dim: 384,
            scale: 1.0,
            mean: [0.485, 0.456, 0.406],
            std: [0.229, 0.224, 0.225],
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DinoV3FeatureMap {
    pub image_hash: String,
    pub image_path: String,
    pub model_id: String,
    pub model_variant: DinoV3Variant,
    pub orig_width: u32,
    pub orig_height: u32,
    pub processed_width: u32,
    pub processed_height: u32,
    pub patch_size: usize,
    pub grid_w: usize,
    pub grid_h: usize,
    pub feature_dim: usize,
    pub scale_used: f32,
    /// L2-normalized spatial patch embeddings, row-major `[grid_h * grid_w * feature_dim]`
    #[serde(skip)]
    pub patch_features: Vec<f32>,
    /// L2-normalized CLS token embedding `[feature_dim]`
    #[serde(skip)]
    pub cls_embedding: Vec<f32>,
    pub inference_time_ms: f64,
    pub execution_provider: String,
    pub from_cache: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum DinoV3Prompt {
    Point {
        x: f32,
        y: f32,
        #[serde(default = "default_true")]
        positive: bool,
    },
    Box {
        x1: f32,
        y1: f32,
        x2: f32,
        y2: f32,
        #[serde(default = "default_true")]
        positive: bool,
    },
    Polygon {
        points: Vec<[f32; 2]>,
        #[serde(default = "default_true")]
        positive: bool,
    },
    Brush {
        points: Vec<[f32; 2]>,
        radius: f32,
        #[serde(default = "default_true")]
        positive: bool,
    },
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SimilarityCandidate {
    pub id: String,
    pub rank: usize,
    pub score: f32,
    /// `[x1, y1, x2, y2]` in original image pixel coordinates
    pub bbox: [f32; 4],
    pub area_px: f64,
    pub center: [f32; 2],
    pub patch_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SimilaritySearchResult {
    pub model_id: String,
    pub model_variant: DinoV3Variant,
    pub execution_provider: String,
    pub orig_width: u32,
    pub orig_height: u32,
    pub grid_w: usize,
    pub grid_h: usize,
    pub patch_size: usize,
    pub min_score: f32,
    pub max_score: f32,
    /// Flat row-major `[grid_h * grid_w]` similarity scores in `[-1, 1]`
    pub patch_scores: Vec<f32>,
    pub heatmap_data_url: String,
    pub candidates: Vec<SimilarityCandidate>,
    pub inference_time_ms: f64,
    pub search_time_ms: f64,
    pub from_cache: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegionDiscoveryItem {
    pub rank: usize,
    pub score: f32,
    pub bbox: [f32; 4],
    pub center: [f32; 2],
    pub preview_data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PatchIndexEntry {
    pub entry_id: String,
    pub image_id: String,
    pub image_path: String,
    pub bbox: [f32; 4],
    pub orig_width: u32,
    pub orig_height: u32,
    pub model_variant: DinoV3Variant,
    pub embedding: Vec<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RetrievalResultItem {
    pub rank: usize,
    pub entry_id: String,
    pub image_id: String,
    pub image_path: String,
    pub score: f32,
    pub bbox: [f32; 4],
    pub orig_width: u32,
    pub orig_height: u32,
    pub thumbnail_data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FeatureExplorerResult {
    pub grid_w: usize,
    pub grid_h: usize,
    pub orig_width: u32,
    pub orig_height: u32,
    pub k_clusters: usize,
    pub pca_rgb_data_url: String,
    pub cluster_map_data_url: String,
    pub cluster_assignments: Vec<usize>,
    pub cluster_counts: Vec<usize>,
    pub cluster_colors: Vec<String>,
    pub explained_variance_ratio: [f32; 3],
    pub computation_time_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CacheStats {
    pub entries: usize,
    pub max_entries: usize,
    pub approx_memory_bytes: usize,
    pub indexed_patches: usize,
}
