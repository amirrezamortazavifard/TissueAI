use tissueai_lib::export::Exporter;
use tissueai_lib::histology::HistologyAnalysis;
use tissueai_lib::roi::geometry::{Point2D, RoiShape};
use tissueai_lib::roi::manager::{RoiItem, RoiManager};
use tissueai_lib::scientific_models::SpatialCalibration;
use tissueai_lib::spatial_analysis::BiostatisticsEngine;

#[test]
fn benchmark_morphometry_circle_and_ellipse_accuracy() {
    let w = 128usize;
    let h = 128usize;
    let mut labels = vec![0u32; w * h];
    let intensity = vec![180u8; w * h];

    // Label 1: Circle of radius 20 at (35, 35) -> expected circularity ~ 1.0, eccentricity ~ 0.0, solidity ~ 1.0
    for y in 0..h {
        for x in 0..w {
            let dx = x as f64 - 35.0;
            let dy = y as f64 - 35.0;
            if dx * dx + dy * dy <= 20.0 * 20.0 {
                labels[y * w + x] = 1;
            }
        }
    }

    // Label 2: Ellipse a=24, b=8 at (90, 90) -> expected eccentricity = sqrt(1 - (8/24)^2) ≈ 0.9428
    for y in 0..h {
        for x in 0..w {
            let dx = (x as f64 - 90.0) / 24.0;
            let dy = (y as f64 - 90.0) / 8.0;
            if dx * dx + dy * dy <= 1.0 {
                labels[y * w + x] = 2;
            }
        }
    }

    let mut calib = SpatialCalibration::default();
    calib.pixel_size_x = 0.5;
    calib.pixel_size_y = 0.5;
    calib.unit_name = "µm".to_string();
    calib.is_calibrated = true;

    let features = HistologyAnalysis::extract_morphometry(&labels, &intensity, w, h, Some(&calib));
    assert_eq!(features.len(), 2);

    let circle = &features[0];
    assert!(circle.circularity > 0.85, "Circle circularity={}", circle.circularity);
    assert!(circle.eccentricity < 0.15, "Circle eccentricity={}", circle.eccentricity);
    assert!(circle.solidity > 0.95, "Circle solidity={}", circle.solidity);
    assert!(circle.area_microns.unwrap() > 280.0);

    let ellipse = &features[1];
    let expected_ecc = (1.0 - (8.0f64 / 24.0).powi(2)).sqrt();
    assert!(
        (ellipse.eccentricity - expected_ecc).abs() < 0.06,
        "Ellipse eccentricity={} vs expected={}",
        ellipse.eccentricity,
        expected_ecc
    );
    assert!(ellipse.major_axis_px > ellipse.minor_axis_px * 2.5);
}

#[test]
fn benchmark_macenko_and_nuclear_ihc_scoring() {
    let w = 64usize;
    let h = 64usize;
    let mut rgb = vec![235u8; w * h * 3];
    let mut labels = vec![0u32; w * h];
    let mut dab_od = vec![0.02f32; w * h];

    // Paint synthetic H&E-like tissue and 4 nuclei with distinct DAB intensities (0, 1+, 2+, 3+)
    for y in 0..h {
        for x in 0..w {
            let idx = y * w + x;
            rgb[idx * 3] = 190;
            rgb[idx * 3 + 1] = 140;
            rgb[idx * 3 + 2] = 185;
        }
    }

    let nuclei_specs = [
        (16, 16, 1u32, 0.04f32), // Negative
        (48, 16, 2u32, 0.15f32), // Weak (1+)
        (16, 48, 3u32, 0.30f32), // Moderate (2+)
        (48, 48, 4u32, 0.60f32), // Strong (3+)
    ];
    for &(cx, cy, lbl, od) in &nuclei_specs {
        for y in (cy - 5)..=(cy + 5) {
            for x in (cx - 5)..=(cx + 5) {
                let idx = y * w + x;
                labels[idx] = lbl;
                dab_od[idx] = od;
                rgb[idx * 3] = 100;
                rgb[idx * 3 + 1] = 80;
                rgb[idx * 3 + 2] = 150;
            }
        }
    }

    let norm = HistologyAnalysis::normalize_macenko(&rgb, w, h, 0.15, 1.0).unwrap();
    assert_eq!(norm.len(), w * h * 3);

    let score = HistologyAnalysis::score_nuclei_ihc(&labels, &dab_od, 0.10, 0.25, 0.45);
    assert_eq!(score.total_nuclei, 4);
    assert_eq!(score.negative_count, 1);
    assert_eq!(score.weak_count, 1);
    assert_eq!(score.moderate_count, 1);
    assert_eq!(score.strong_count, 1);
    // H-score = 1*25 + 2*25 + 3*25 = 150.0
    assert!((score.h_score - 150.0).abs() < 1e-6, "H-score={}", score.h_score);
    assert!((score.positive_pct - 75.0).abs() < 1e-6);
}

#[test]
fn benchmark_biostatistics_accuracy() {
    let a = [10.1, 10.4, 9.8, 10.2, 10.0, 9.9, 10.3, 10.1];
    let b = [14.2, 14.5, 13.9, 14.1, 14.3, 14.0, 14.4, 14.2];

    let wt = BiostatisticsEngine::welch_t_test(&a, &b).unwrap();
    assert!(wt.significant_005);
    assert!(wt.p_value < 1e-4, "Welch p={}", wt.p_value);

    let mw = BiostatisticsEngine::mann_whitney_u(&a, &b).unwrap();
    assert!(mw.significant_005);
    assert!((mw.statistic - 0.0).abs() < 1e-9);
    assert!(mw.p_value < 0.002, "MW p={}", mw.p_value);

    let x = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0];
    let y = [2.0, 4.0, 6.0, 8.0, 10.0, 12.0];
    let sp = BiostatisticsEngine::spearman_correlation(&x, &y).unwrap();
    assert!((sp.rho - 1.0).abs() < 1e-9);
    assert!(sp.p_value < 0.001);
}

#[test]
fn benchmark_qupath_geojson_roundtrip_and_tsv() {
    let mgr = RoiManager::new();
    mgr.add(
        RoiItem {
            id: "roi-1".to_string(),
            name: "Tumor_Core".to_string(),
            shape: RoiShape::Polygon {
                points: vec![
                    Point2D { x: 10.0, y: 10.0 },
                    Point2D { x: 50.0, y: 10.0 },
                    Point2D { x: 50.0, y: 50.0 },
                    Point2D { x: 10.0, y: 50.0 },
                ],
            },
            color: "#FF0000".to_string(),
            group_name: "Default".to_string(),
            slide_id: Some("slide-A".to_string()),
            class_id: Some("1".to_string()),
            class_name: Some("Tumor".to_string()),
            is_visible: true,
            is_locked: false,
            parent_id: None,
            notes: None,
            tags: vec![],
            measurements: None,
        },
        None,
    );

    let geojson = mgr.export_geojson(Some("slide-A")).unwrap();
    assert!(geojson.contains("\"objectType\": \"annotation\""));
    assert!(geojson.contains("\"classification\""));

    let mgr2 = RoiManager::new();
    let imported = mgr2.import_geojson(&geojson, Some("slide-B")).unwrap();
    assert_eq!(imported.len(), 1);
    assert_eq!(imported[0].class_name.as_deref(), Some("Tumor"));

    let tsv = Exporter::export_measurements_tsv(&imported);
    assert!(tsv.starts_with("id\tname\tclass_name\t"));
}
