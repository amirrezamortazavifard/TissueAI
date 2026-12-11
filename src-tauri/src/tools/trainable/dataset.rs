use std::path::Path;

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct BBoxAnnotation {
    pub class_id: usize,
    pub x_center: f32,
    pub y_center: f32,
    pub width: f32,
    pub height: f32,
}

#[derive(Debug, Clone)]
pub struct DetectionItem {
    pub image_path: String,
    #[allow(dead_code)]
    pub image_width: u32,
    #[allow(dead_code)]
    pub image_height: u32,
    pub bboxes: Vec<BBoxAnnotation>,
}

#[derive(Debug, Clone)]
pub struct DetectionDataset {
    items: Vec<DetectionItem>,
}

impl DetectionDataset {
    pub fn new() -> Self {
        Self { items: Vec::new() }
    }

    pub fn add_item(&mut self, item: DetectionItem) {
        self.items.push(item);
    }

    pub fn items(&self) -> &[DetectionItem] {
        &self.items
    }

    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }

    #[allow(dead_code)]
    pub fn len(&self) -> usize {
        self.items.len()
    }

    #[allow(dead_code)]
    pub fn from_yolo_dir(
        images_dir: &str,
        labels_dir: &str,
        _class_names: &[(usize, String)],
    ) -> Result<Self, String> {
        let images_path = Path::new(images_dir);
        if !images_path.exists() {
            return Err(format!("Images directory not found: {}", images_dir));
        }

        let mut dataset = Self::new();
        let entries = std::fs::read_dir(images_path).map_err(|e| e.to_string())?;

        for entry in entries {
            let entry = entry.map_err(|e| e.to_string())?;
            let path = entry.path();
            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_lowercase();

            if !matches!(ext.as_str(), "jpg" | "jpeg" | "png" | "bmp") {
                continue;
            }

            let stem = path.file_stem().and_then(|e| e.to_str()).unwrap_or("");
            let label_path = Path::new(labels_dir).join(format!("{}.txt", stem));

            let (w, h) = match image::image_dimensions(&path) {
                Ok((w, h)) => (w, h),
                Err(_) => continue,
            };

            let mut bboxes = Vec::new();
            if label_path.exists() {
                if let Ok(content) = std::fs::read_to_string(&label_path) {
                    for line in content.lines() {
                        let parts: Vec<&str> = line.split_whitespace().collect();
                        if parts.len() >= 5 {
                            if let (Ok(class_id), Ok(cx), Ok(cy), Ok(bw), Ok(bh)) = (
                                parts[0].parse::<usize>(),
                                parts[1].parse::<f32>(),
                                parts[2].parse::<f32>(),
                                parts[3].parse::<f32>(),
                                parts[4].parse::<f32>(),
                            ) {
                                bboxes.push(BBoxAnnotation {
                                    class_id,
                                    x_center: cx,
                                    y_center: cy,
                                    width: bw,
                                    height: bh,
                                });
                            }
                        }
                    }
                }
            }

            dataset.add_item(DetectionItem {
                image_path: path.to_str().unwrap_or("").to_string(),
                image_width: w,
                image_height: h,
                bboxes,
            });
        }

        Ok(dataset)
    }

    /// Shuffled Train/Val/Test split with guarantees that non-empty small datasets still produce a valid train split.
    #[allow(dead_code)]
    pub fn split_shuffled(
        &self,
        val_ratio: f32,
        test_ratio: f32,
    ) -> (DetectionDataset, DetectionDataset, DetectionDataset) {
        self.split_shuffled_with_seed(val_ratio, test_ratio, 42)
    }

    pub fn split_shuffled_with_seed(
        &self,
        val_ratio: f32,
        test_ratio: f32,
        seed: u64,
    ) -> (DetectionDataset, DetectionDataset, DetectionDataset) {
        use rand::seq::SliceRandom;
        use rand::SeedableRng;

        let total = self.items.len();
        if total <= 2 || val_ratio <= 0.0 {
            return (self.clone(), DetectionDataset::new(), DetectionDataset::new());
        }

        let mut indices: Vec<usize> = (0..total).collect();
        let mut rng = rand::rngs::StdRng::seed_from_u64(seed);
        indices.shuffle(&mut rng);

        let val_count = ((total as f32 * val_ratio.clamp(0.0, 0.5)).round() as usize)
            .max(1)
            .min(total - 1);
        let test_count = if test_ratio > 0.0 && total > val_count + 1 {
            ((total as f32 * test_ratio.clamp(0.0, 0.3)).round() as usize)
                .min(total - val_count - 1)
        } else {
            0
        };
        let train_count = total - val_count - test_count;

        let mut train = DetectionDataset::new();
        let mut val = DetectionDataset::new();
        let mut test = DetectionDataset::new();

        for (pos, &idx) in indices.iter().enumerate() {
            if pos < train_count {
                train.add_item(self.items[idx].clone());
            } else if pos < train_count + val_count {
                val.add_item(self.items[idx].clone());
            } else {
                test.add_item(self.items[idx].clone());
            }
        }

        (train, val, test)
    }
}
