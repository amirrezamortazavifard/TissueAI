pub mod feature_cache;
pub mod feature_explorer;
pub mod feature_extractor;
pub mod model_manager;
pub mod patch_index;
pub mod preprocessing;
pub mod similarity;
pub mod types;
pub mod wsi_pipeline;

use std::sync::Mutex;

use feature_cache::DinoV3FeatureCache;
use model_manager::DinoV3ModelManager;
use patch_index::DinoV3PatchIndex;

pub struct DinoV3State {
    pub model_manager: Mutex<DinoV3ModelManager>,
    pub feature_cache: Mutex<DinoV3FeatureCache>,
    pub patch_index: Mutex<DinoV3PatchIndex>,
}

impl Default for DinoV3State {
    fn default() -> Self {
        Self {
            model_manager: Mutex::new(DinoV3ModelManager::new(None)),
            feature_cache: Mutex::new(DinoV3FeatureCache::new(16)),
            patch_index: Mutex::new(DinoV3PatchIndex::new()),
        }
    }
}
