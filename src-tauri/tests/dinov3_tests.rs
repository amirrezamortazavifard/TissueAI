use image::{DynamicImage, Rgb, RgbImage};
use tissueai_lib::dinov3::feature_cache::DinoV3FeatureCache;
use tissueai_lib::dinov3::feature_explorer::explore_features;
use tissueai_lib::dinov3::feature_extractor::extract_dinov3_features;
use tissueai_lib::dinov3::model_manager::DinoV3ModelManager;
use tissueai_lib::dinov3::similarity::run_similarity_search;
use tissueai_lib::dinov3::types::{DinoV3PreprocessConfig, DinoV3Prompt};

fn build_synthetic_histology_image() -> DynamicImage {
    // 128x128 synthetic H&E image: pink stroma background + 3 dark purple nuclei
    let mut img = RgbImage::from_pixel(128, 128, Rgb([232, 185, 205]));
    let nuclei = [(28, 28, 10), (96, 32, 10), (36, 96, 10)];
    for (cx, cy, r) in nuclei {
        for y in (cy - r)..=(cy + r) {
            for x in (cx - r)..=(cx + r) {
                let dx = x - cx;
                let dy = y - cy;
                if dx * dx + dy * dy <= r * r {
                    img.put_pixel(x as u32, y as u32, Rgb([72, 42, 120]));
                }
            }
        }
    }
    DynamicImage::ImageRgb8(img)
}

#[test]
fn test_dinov3_all_three_models_load_inference_and_similarity() {
    let mut mgr = DinoV3ModelManager::new(None);
    let models = mgr.discover_models();
    assert!(
        !models.is_empty(),
        "Expected DINOv3 models in models/DinoV3 (resolved={:?})",
        mgr.resolve_models_dir()
    );

    let img = build_synthetic_histology_image();
    let cfg = DinoV3PreprocessConfig::default();

    for m in &models {
        assert!(m.valid, "Model {} invalid: {:?}", m.file_name, m.validation_error);
        assert!(m.external_data_present, "Missing .onnx_data for {}", m.file_name);

        let loaded_info = mgr.load_model(&m.id, "cpu").expect("Failed to load DINOv3 model");
        assert!(loaded_info.loaded);

        let session = mgr.active_session.as_mut().unwrap();
        let fm = extract_dinov3_features(session, &img, "syn-he-128", "synthetic.png", &cfg, None)
            .expect("Feature extraction failed");

        assert_eq!(fm.grid_w, 8);
        assert_eq!(fm.grid_h, 8);
        assert_eq!(fm.feature_dim, 384);
        assert_eq!(fm.patch_features.len(), 8 * 8 * 384);

        // Verify L2 norm of patch 0 is ~1.0
        let p0 = &fm.patch_features[0..384];
        let norm: f32 = p0.iter().map(|v| v * v).sum::<f32>().sqrt();
        assert!((norm - 1.0).abs() < 1e-3, "Expected L2 norm ~1.0, got {}", norm);

        // Positive prompt on nucleus 1 (28, 28) + negative prompt on stroma (64, 64)
        let prompts = vec![
            DinoV3Prompt::Point { x: 28.0, y: 28.0, positive: true },
            DinoV3Prompt::Point { x: 64.0, y: 64.0, positive: false },
        ];
        let search = run_similarity_search(&fm, &prompts, 0.35, 64.0, 20, 0.5, 0.75)
            .expect("Similarity search failed");
        assert!(!search.candidates.is_empty(), "Expected at least 1 matching nucleus candidate");
        assert!(search.heatmap_data_url.starts_with("data:image/png;base64,"));

        // Feature Explorer (PCA + K-Means)
        let explorer = explore_features(&fm, 3).expect("Feature explorer failed");
        assert_eq!(explorer.cluster_assignments.len(), 64);
        assert!(explorer.pca_rgb_data_url.starts_with("data:image/png;base64,"));

        // Cache round-trip
        let mut cache = DinoV3FeatureCache::new(4);
        let key = DinoV3FeatureCache::make_key(&fm.image_hash, &fm.model_id, fm.model_variant, 1.0);
        cache.insert(key.clone(), fm.clone());
        assert!(cache.get(&key).is_some());

        println!(
            "[DINOv3 Validation] {} | load={:.1}ms | infer={:.1}ms | cands={} | top_sim={:.3}",
            m.file_name,
            loaded_info.last_load_ms.unwrap_or(0.0),
            search.inference_time_ms,
            search.candidates.len(),
            search.candidates[0].score
        );
    }
}
