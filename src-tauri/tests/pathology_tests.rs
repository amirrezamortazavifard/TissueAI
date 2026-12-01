use std::fs;
use tempfile::TempDir;
use tissueai_lib::pathology::extensions::{
    evaluate_ihc_rule, export_case_fhir_bundle, export_report_markdown, get_synoptic_templates,
    load_local_knowledge_docs, save_local_knowledge_doc, search_knowledge,
    serialize_consultation_package,
};
use tissueai_lib::pathology::{
    build_ai_application_registry, default_knowledge_sources, transition_report_status,
    Block, CaseImageAssetRef, CasePriority, CaseStatus, ContentSourceType, CreateCaseInput,
    PathologyCase, PathologyStore, ReportDraft, ReportStatus, Slide, Specimen, SpecimenPart,
    StainCategory, StainMetadata, CASE_SCHEMA_VERSION,
};
use tissueai_lib::project::{TissueAiProject, PROJECT_FILE_NAME, PROJECT_SCHEMA_VERSION};
use tissueai_lib::scientific_models::SpatialCalibration;

#[test]
fn test_case_hierarchy_persistence_and_archive() {
    let dir = TempDir::new().expect("tempdir");
    let store = PathologyStore::new(dir.path().to_path_buf());

    let mut case = PathologyCase::new(
        CreateCaseInput {
            accession_number: "SP-2026-0001".to_string(),
            patient_pseudonym: "PT-ANON-901".to_string(),
            title: "Colon polyp excision (synthetic test)".to_string(),
            specialty_domain: "GI Pathology".to_string(),
            priority: Some(CasePriority::Urgent),
            assigned_to: Some("Dr. Test".to_string()),
            clinical_history: Some("Screening colonoscopy".to_string()),
            clinical_indication: Some("Polypectomy".to_string()),
            ordering_department: Some("Gastroenterology".to_string()),
            is_synthetic: Some(true),
        },
        "Dr. Test",
    );

    // Build Specimen -> Part -> Block -> Slide -> ImageAssetRef
    case.specimens.push(Specimen {
        id: "spec-1".to_string(),
        specimen_label: "A".to_string(),
        specimen_type: "Biopsy".to_string(),
        received_at: Some("2026-12-01T10:00:00Z".to_string()),
        parts: vec![SpecimenPart {
            id: "part-1".to_string(),
            part_label: "Part 1".to_string(),
            anatomic_site: "Sigmoid colon".to_string(),
            procedure: Some("Endoscopic polypectomy".to_string()),
            blocks: vec![Block {
                id: "blk-1".to_string(),
                block_label: "A1".to_string(),
                fixative: Some("10% NBF".to_string()),
                slides: vec![Slide {
                    id: "sld-1".to_string(),
                    slide_label: "A1-1".to_string(),
                    stain: StainMetadata {
                        stain_name: "H&E".to_string(),
                        stain_category: StainCategory::He,
                        antibody_clone: None,
                        control_status: None,
                    },
                    image_assets: vec![CaseImageAssetRef {
                        id: "img-1".to_string(),
                        filename: "sample_slide.svs".to_string(),
                        original_path: "/data/slides/sample_slide.svs".to_string(),
                        format: "svs".to_string(),
                        width: Some(40000),
                        height: Some(30000),
                        channels: Some(3),
                        is_pyramidal: true,
                        calibration: SpatialCalibration::default(),
                        sha256: None,
                        project_image_id: None,
                        added_at: "2026-12-01T10:05:00Z".to_string(),
                    }],
                    notes: None,
                }],
            }],
        }],
        notes: None,
    });

    store.save_case(&case).expect("save case");

    let list = store.list_cases().expect("list cases");
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].accession_number, "SP-2026-0001");
    assert_eq!(list[0].slide_count, 1);
    assert_eq!(list[0].image_count, 1);
    assert!(list[0].is_synthetic);

    let mut reloaded = store.load_case(&case.id).expect("reload case");
    assert_eq!(reloaded.schema_version, CASE_SCHEMA_VERSION);
    assert_eq!(reloaded.specimens[0].parts[0].blocks[0].slides[0].image_assets[0].filename, "sample_slide.svs");

    // Non-destructive archive
    reloaded.is_archived = true;
    reloaded.record_audit("Dr. Test", "case_archived", "Archived", ContentSourceType::Pathologist);
    store.save_case(&reloaded).expect("save archived");

    let after_archive = store.load_case(&case.id).expect("load archived");
    assert!(after_archive.is_archived);
    assert_eq!(after_archive.specimens.len(), 1);
    assert_eq!(after_archive.status, CaseStatus::Received);
}

#[test]
fn test_report_sign_out_requires_human_confirmation_and_diagnosis() {
    let mut draft = ReportDraft {
        id: "rep-1".to_string(),
        template_id: "generic-surgical".to_string(),
        template_version: "1.0.0".to_string(),
        status: ReportStatus::Draft,
        clinical_info: "Polyp".to_string(),
        gross_description: "Tan tissue".to_string(),
        microscopic_description: "Tubular adenoma".to_string(),
        final_diagnosis: "".to_string(),
        comment: "".to_string(),
        pending_studies: "".to_string(),
        ai_assisted_sections: vec![],
        signed_out_by: None,
        signed_out_at: None,
        versions: vec![],
        synoptic_fields: Default::default(),
    };

    // Must reject sign-out without human confirmation
    let err = transition_report_status(&mut draft, ReportStatus::SignedOut, "AI", false)
        .expect_err("sign out without human confirmation must fail");
    assert!(err.contains("Explicit human pathologist confirmation"));

    // Must reject sign-out with empty final diagnosis
    let err2 = transition_report_status(&mut draft, ReportStatus::SignedOut, "Dr. A", true)
        .expect_err("sign out with empty diagnosis must fail");
    assert!(err2.contains("empty Final Diagnosis"));

    // Valid sign-out
    draft.final_diagnosis = "Tubular adenoma, low-grade dysplasia".to_string();
    transition_report_status(&mut draft, ReportStatus::SignedOut, "Dr. A", true)
        .expect("valid sign out");
    assert_eq!(draft.status, ReportStatus::SignedOut);
    assert_eq!(draft.signed_out_by.as_deref(), Some("Dr. A"));
    assert_eq!(draft.versions.len(), 1);
}

#[test]
fn test_unknown_case_fields_preserved_on_roundtrip() {
    let dir = TempDir::new().expect("tempdir");
    let store = PathologyStore::new(dir.path().to_path_buf());
    let case = PathologyCase::new(
        CreateCaseInput {
            accession_number: "SP-2026-0002".to_string(),
            patient_pseudonym: "PT-ANON-902".to_string(),
            title: "Unknown field preservation".to_string(),
            specialty_domain: "General".to_string(),
            priority: None,
            assigned_to: None,
            clinical_history: None,
            clinical_indication: None,
            ordering_department: None,
            is_synthetic: Some(true),
        },
        "Tester",
    );
    store.save_case(&case).expect("save");

    // Inject unknown future field into case.json
    let case_path = dir.path().join("cases").join(&case.id).join("case.json");
    let mut json_val: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(&case_path).unwrap()).unwrap();
    json_val
        .as_object_mut()
        .unwrap()
        .insert("future_lis_extension".to_string(), serde_json::json!({"lis_id": "EXT-42"}));
    fs::write(&case_path, serde_json::to_string_pretty(&json_val).unwrap()).unwrap();

    let reloaded = store.load_case(&case.id).expect("reload");
    assert_eq!(
        reloaded.extra.get("future_lis_extension"),
        Some(&serde_json::json!({"lis_id": "EXT-42"}))
    );
}

#[test]
fn test_backward_compatible_v1_project_fixture_still_opens() {
    let dir = TempDir::new().expect("tempdir");
    let fixture_json = serde_json::json!({
        "schema_version": PROJECT_SCHEMA_VERSION,
        "id": "legacy-proj-1",
        "name": "Legacy TissueAI Project",
        "description": "Created before Pathologist Workstation",
        "created_at": "2026-11-01T00:00:00Z",
        "modified_at": "2026-11-01T00:00:00Z",
        "datasets": [],
        "images": [],
        "pipeline_runs": []
    });
    fs::write(
        dir.path().join(PROJECT_FILE_NAME),
        serde_json::to_string_pretty(&fixture_json).unwrap(),
    )
    .unwrap();

    let loaded = TissueAiProject::load_from_directory(dir.path()).expect("load legacy v1 project");
    assert_eq!(loaded.name, "Legacy TissueAI Project");
    assert_eq!(loaded.schema_version, 1);
}

#[test]
fn test_knowledge_sources_and_ai_registry_honesty() {
    let sources = default_knowledge_sources();
    assert!(sources.iter().any(|s| s.id == "who-iarc-tumours"));
    assert!(sources.iter().any(|s| s.id == "cap-cancer-protocols"));
    assert!(sources.iter().any(|s| s.id == "dicom-wsi"));

    let registry = build_ai_application_registry(None);
    assert!(registry.iter().all(|m| m.status == "Not Installed"));
}

#[test]
fn test_ihc_marker_specific_rules_and_guards() {
    let err = evaluate_ihc_rule("ER", "Breast", 5, 0, None).expect_err("zero total must fail");
    assert!(err.contains("greater than 0"));

    let er_low = evaluate_ihc_rule("ER", "Breast", 5, 100, None).expect("ER low");
    assert_eq!(er_low.rule_version, "ihc-er-pr-v1.0");
    assert!(er_low.computed_score_label.contains("Low Positive"));
    assert!(er_low.validation_status.contains("Research Use Only"));

    let ki67 = evaluate_ihc_rule("Ki-67", "Breast", 25, 100, None).expect("Ki67");
    assert_eq!(ki67.rule_version, "ihc-ki67-v1.0");
    assert_eq!(ki67.positive_cell_pct, 25.0);

    let her2 = evaluate_ihc_rule("HER2", "Breast", 30, 100, Some(0.45)).expect("HER2");
    assert_eq!(her2.rule_version, "ihc-her2-v1.0");
    assert!(her2.computed_score_label.contains("0.450"));
}

#[test]
fn test_fhir_bundle_synoptic_markdown_and_local_rag() {
    let dir = TempDir::new().expect("tempdir");
    let mut case = PathologyCase::new(
        CreateCaseInput {
            accession_number: "SP-2026-0099".to_string(),
            patient_pseudonym: "PT-ANON-99".to_string(),
            title: "Breast core needle biopsy".to_string(),
            specialty_domain: "Breast Pathology".to_string(),
            priority: None,
            assigned_to: None,
            clinical_history: None,
            clinical_indication: None,
            ordering_department: None,
            is_synthetic: Some(true),
        },
        "Dr. Tester",
    );
    let mut draft = ReportDraft {
        id: "rep-99".to_string(),
        template_id: "generic-surgical-biopsy".to_string(),
        template_version: "1.0.0".to_string(),
        status: ReportStatus::Draft,
        clinical_info: "Palpable mass".to_string(),
        gross_description: "Two tan cores".to_string(),
        microscopic_description: "Invasive ductal carcinoma".to_string(),
        final_diagnosis: "Invasive carcinoma of no special type".to_string(),
        comment: "Pending ER/PR/HER2".to_string(),
        pending_studies: "ER, PR, HER2".to_string(),
        ai_assisted_sections: vec![],
        signed_out_by: None,
        signed_out_at: None,
        versions: vec![],
        synoptic_fields: [("specimen_adequacy".to_string(), "Adequate".to_string())]
            .into_iter()
            .collect(),
    };
    transition_report_status(&mut draft, ReportStatus::InReview, "Dr. Tester", false).unwrap();
    case.report_drafts.push(draft);

    let md = export_report_markdown(&case, "rep-99").expect("markdown");
    assert!(md.contains("SYNTHETIC DEMO RECORD"));
    assert!(md.contains("specimen_adequacy"));

    let bundle = export_case_fhir_bundle(&case);
    assert_eq!(bundle["resourceType"], "Bundle");
    let entries = bundle["entry"].as_array().unwrap();
    assert!(entries.iter().any(|e| e["resource"]["resourceType"] == "DiagnosticReport"));

    let pkg = serialize_consultation_package(&case);
    assert_eq!(pkg["package_type"], "TissueAI_Consultation_Package");

    let templates = get_synoptic_templates();
    assert!(templates.len() >= 4);

    // Local Knowledge RAG test
    let root = dir.path().to_path_buf();
    save_local_knowledge_doc(
        &root,
        "Lab SOP: Ki-67 Hotspot Counting".to_string(),
        "Internal Pathology Lab".to_string(),
        "v2.1".to_string(),
        "Internal SOP".to_string(),
        "Count at least 500 tumor cells in the hotspot region for Ki-67 proliferation index.".to_string(),
    )
    .expect("save local doc");
    let docs = load_local_knowledge_docs(&root);
    let hits = search_knowledge(&default_knowledge_sources(), &docs, "Ki-67 hotspot");
    assert!(!hits.is_empty());
    assert_eq!(hits[0].title, "Lab SOP: Ki-67 Hotspot Counting");
}
