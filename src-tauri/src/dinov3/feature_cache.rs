use std::collections::{HashMap, VecDeque};
use std::sync::Arc;

use sha2::{Digest, Sha256};

use super::types::{CacheStats, DinoV3FeatureMap, DinoV3Variant};

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct FeatureCacheKey {
    pub image_hash: String,
    pub model_id: String,
    pub model_variant: DinoV3Variant,
    pub scale_milli: u32,
}

pub struct DinoV3FeatureCache {
    max_entries: usize,
    entries: HashMap<FeatureCacheKey, Arc<DinoV3FeatureMap>>,
    lru_order: VecDeque<FeatureCacheKey>,
}

impl DinoV3FeatureCache {
    pub fn new(max_entries: usize) -> Self {
        Self {
            max_entries: max_entries.max(2),
            entries: HashMap::new(),
            lru_order: VecDeque::new(),
        }
    }

    pub fn make_key(
        image_hash: &str,
        model_id: &str,
        variant: DinoV3Variant,
        scale: f32,
    ) -> FeatureCacheKey {
        FeatureCacheKey {
            image_hash: image_hash.to_string(),
            model_id: model_id.to_string(),
            model_variant: variant,
            scale_milli: (scale * 1000.0).round() as u32,
        }
    }

    pub fn get(&mut self, key: &FeatureCacheKey) -> Option<Arc<DinoV3FeatureMap>> {
        if let Some(val) = self.entries.get(key).cloned() {
            self.lru_order.retain(|k| k != key);
            self.lru_order.push_back(key.clone());
            Some(val)
        } else {
            None
        }
    }

    pub fn insert(&mut self, key: FeatureCacheKey, mut feature_map: DinoV3FeatureMap) -> Arc<DinoV3FeatureMap> {
        feature_map.from_cache = false;
        let arc = Arc::new(feature_map);

        if self.entries.contains_key(&key) {
            self.lru_order.retain(|k| k != &key);
        } else if self.entries.len() >= self.max_entries {
            if let Some(oldest) = self.lru_order.pop_front() {
                self.entries.remove(&oldest);
            }
        }

        self.lru_order.push_back(key.clone());
        self.entries.insert(key, Arc::clone(&arc));
        arc
    }

    pub fn invalidate_model(&mut self, model_id: &str) {
        let to_remove: Vec<FeatureCacheKey> = self
            .entries
            .keys()
            .filter(|k| k.model_id == model_id)
            .cloned()
            .collect();
        for k in to_remove {
            self.entries.remove(&k);
            self.lru_order.retain(|x| x != &k);
        }
    }

    pub fn clear(&mut self) {
        self.entries.clear();
        self.lru_order.clear();
    }

    pub fn stats(&self, indexed_patches: usize) -> CacheStats {
        let approx_memory_bytes: usize = self
            .entries
            .values()
            .map(|fm| (fm.patch_features.len() + fm.cls_embedding.len()) * std::mem::size_of::<f32>())
            .sum();
        CacheStats {
            entries: self.entries.len(),
            max_entries: self.max_entries,
            approx_memory_bytes,
            indexed_patches,
        }
    }
}

pub fn compute_image_file_hash(path: &str) -> Result<String, String> {
    let meta = std::fs::metadata(path).map_err(|e| format!("Cannot stat '{}': {}", path, e))?;
    let bytes = std::fs::read(path).map_err(|e| format!("Cannot read '{}': {}", path, e))?;
    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    hasher.update(meta.len().to_le_bytes());
    Ok(format!("{:x}", hasher.finalize()))
}
