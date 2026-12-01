use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::State;
use uuid::Uuid;

use crate::pathology::extensions::{
    evaluate_ihc_rule, export_case_fhir_bundle, export_report_markdown, get_synoptic_templates,
    load_local_knowledge_docs, save_local_knowledge_doc, search_knowledge,
    serialize_consultation_package, KnowledgeSearchHit, LocalKnowledgeDocument, SynopticTemplate,
};
use crate::pathology::{
    build_ai_application_registry, default_knowledge_sources, transition_report_status,
    AiApplicationManifest, AiOutputQcDecision, AiOutputQcReview, AncillaryStatus, AncillaryTest,
    Block, CaseAiRunRef, CaseImageAssetRef, CasePriority, CaseRoiRef, CaseStatus, CaseSummary,
    ClinicalLabResult, ConsultationRecord, ContentSourceType, CreateCaseInput, CytologyAssessment,
    IhcBiomarkerAssessment, KnowledgeSourceRecord, MolecularResult, Observation, PathologyCase,
    PathologyStore, ReportDraft, ReportStatus, Slide, Specimen, SpecimenPart, StainMetadata,
};
use crate::scientific_models::SpatialCalibration;

pub struct PathologyState {
    pub store: Mutex<PathologyStore>,
}

impl Default for PathologyState {
    fn default() -> Self {
        Self {
            store: Mutex::new(PathologyStore::new(PathologyStore::default_app_dir())),
        }
    }
}

#[tauri::command]
pub async fn case_list(
    include_archived: Option<bool>,
    state: State<'_, PathologyState>,
) -> Result<Vec<CaseSummary>, String> {
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let all = store.list_cases()?;
    if include_archived.unwrap_or(true) {
        Ok(all)
    } else {
        Ok(all.into_iter().filter(|c| !c.is_archived).collect())
    }
}

#[tauri::command]
pub async fn case_create(
    input: CreateCaseInput,
    actor: Option<String>,
    state: State<'_, PathologyState>,
) -> Result<PathologyCase, String> {
    if input.accession_number.trim().is_empty() || input.title.trim().is_empty() {
        return Err("Accession number and case title are required.".to_string());
    }
    let actor_name = actor.unwrap_or_else(|| "Pathologist".to_string());
    let case = PathologyCase::new(input, &actor_name);
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    store.save_case(&case)?;
    Ok(case)
}

#[tauri::command]
pub async fn case_get(
    case_id: String,
    state: State<'_, PathologyState>,
) -> Result<PathologyCase, String> {
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    store.load_case(&case_id)
}

#[tauri::command]
pub async fn case_update_meta(
    case_id: String,
    status: Option<CaseStatus>,
    priority: Option<CasePriority>,
    assigned_to: Option<String>,
    clinical_history: Option<String>,
    title: Option<String>,
    specialty_domain: Option<String>,
    actor: Option<String>,
    state: State<'_, PathologyState>,
) -> Result<PathologyCase, String> {
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let mut case = store.load_case(&case_id)?;
    let actor_name = actor.unwrap_or_else(|| "Pathologist".to_string());
    let mut changes = Vec::new();

    if let Some(s) = status {
        changes.push(format!("status={:?}", s));
        case.status = s;
    }
    if let Some(p) = priority {
        changes.push(format!("priority={:?}", p));
        case.priority = p;
    }
    if let Some(a) = assigned_to {
        let trimmed = a.trim().to_string();
        case.assigned_to = if trimmed.is_empty() { None } else { Some(trimmed) };
        changes.push("assigned_to updated".to_string());
    }
    if let Some(ch) = clinical_history {
        case.clinical_history = ch;
        changes.push("clinical_history updated".to_string());
    }
    if let Some(t) = title {
        if !t.trim().is_empty() {
            case.title = t.trim().to_string();
            changes.push("title updated".to_string());
        }
    }
    if let Some(sd) = specialty_domain {
        if !sd.trim().is_empty() {
            case.specialty_domain = sd.trim().to_string();
            changes.push("specialty_domain updated".to_string());
        }
    }

    if !changes.is_empty() {
        case.record_audit(
            &actor_name,
            "case_updated",
            &changes.join(", "),
            ContentSourceType::Pathologist,
        );
        store.save_case(&case)?;
    }
    Ok(case)
}

#[tauri::command]
pub async fn case_archive(
    case_id: String,
    archived: bool,
    actor: Option<String>,
    state: State<'_, PathologyState>,
) -> Result<PathologyCase, String> {
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let mut case = store.load_case(&case_id)?;
    case.is_archived = archived;
    let actor_name = actor.unwrap_or_else(|| "Pathologist".to_string());
    case.record_audit(
        &actor_name,
        if archived { "case_archived" } else { "case_restored" },
        if archived {
            "Case archived (non-destructive; all data preserved)"
        } else {
            "Case restored from archive"
        },
        ContentSourceType::Pathologist,
    );
    store.save_case(&case)?;
    Ok(case)
}

#[tauri::command]
pub async fn case_add_specimen(
    case_id: String,
    specimen_label: String,
    specimen_type: String,
    anatomic_site: String,
    procedure: Option<String>,
    notes: Option<String>,
    actor: Option<String>,
    state: State<'_, PathologyState>,
) -> Result<PathologyCase, String> {
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let mut case = store.load_case(&case_id)?;
    let spec_id = Uuid::new_v4().to_string();
    let part_id = Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();

    case.specimens.push(Specimen {
        id: spec_id,
        specimen_label: specimen_label.trim().to_string(),
        specimen_type: specimen_type.trim().to_string(),
        received_at: Some(now),
        parts: vec![SpecimenPart {
            id: part_id,
            part_label: format!("Part {}", case.specimens.len() + 1),
            anatomic_site: anatomic_site.trim().to_string(),
            procedure,
            blocks: Vec::new(),
        }],
        notes,
    });

    let actor_name = actor.unwrap_or_else(|| "Pathologist".to_string());
    case.record_audit(
        &actor_name,
        "specimen_added",
        &format!("Added specimen {} ({})", specimen_label, anatomic_site),
        ContentSourceType::Pathologist,
    );
    store.save_case(&case)?;
    Ok(case)
}

#[tauri::command]
pub async fn case_add_block(
    case_id: String,
    specimen_id: String,
    part_id: String,
    block_label: String,
    fixative: Option<String>,
    actor: Option<String>,
    state: State<'_, PathologyState>,
) -> Result<PathologyCase, String> {
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let mut case = store.load_case(&case_id)?;

    let spec = case
        .specimens
        .iter_mut()
        .find(|s| s.id == specimen_id)
        .ok_or_else(|| "Specimen not found".to_string())?;
    let part = spec
        .parts
        .iter_mut()
        .find(|p| p.id == part_id)
        .ok_or_else(|| "Specimen part not found".to_string())?;

    part.blocks.push(Block {
        id: Uuid::new_v4().to_string(),
        block_label: block_label.trim().to_string(),
        fixative,
        slides: Vec::new(),
    });

    let actor_name = actor.unwrap_or_else(|| "Pathologist".to_string());
    case.record_audit(
        &actor_name,
        "block_added",
        &format!("Added block {}", block_label),
        ContentSourceType::Pathologist,
    );
    store.save_case(&case)?;
    Ok(case)
}

#[tauri::command]
pub async fn case_add_slide(
    case_id: String,
    specimen_id: String,
    part_id: String,
    block_id: String,
    slide_label: String,
    stain: StainMetadata,
    notes: Option<String>,
    actor: Option<String>,
    state: State<'_, PathologyState>,
) -> Result<PathologyCase, String> {
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let mut case = store.load_case(&case_id)?;

    let spec = case
        .specimens
        .iter_mut()
        .find(|s| s.id == specimen_id)
        .ok_or_else(|| "Specimen not found".to_string())?;
    let part = spec
        .parts
        .iter_mut()
        .find(|p| p.id == part_id)
        .ok_or_else(|| "Specimen part not found".to_string())?;
    let block = part
        .blocks
        .iter_mut()
        .find(|b| b.id == block_id)
        .ok_or_else(|| "Block not found".to_string())?;

    block.slides.push(Slide {
        id: Uuid::new_v4().to_string(),
        slide_label: slide_label.trim().to_string(),
        stain: stain.clone(),
        image_assets: Vec::new(),
        notes,
    });

    let actor_name = actor.unwrap_or_else(|| "Pathologist".to_string());
    case.record_audit(
        &actor_name,
        "slide_added",
        &format!("Added slide {} ({})", slide_label, stain.stain_name),
        ContentSourceType::Pathologist,
    );
    store.save_case(&case)?;
    Ok(case)
}

#[tauri::command]
pub async fn case_attach_image_ref(
    case_id: String,
    slide_id: String,
    file_path: String,
    width: Option<u32>,
    height: Option<u32>,
    channels: Option<u16>,
    is_pyramidal: Option<bool>,
    calibration: Option<SpatialCalibration>,
    project_image_id: Option<String>,
    actor: Option<String>,
    state: State<'_, PathologyState>,
) -> Result<PathologyCase, String> {
    let path = PathBuf::from(&file_path);
    if !path.exists() {
        return Err(format!("Image file does not exist: {}", file_path));
    }
    let filename = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("unknown")
        .to_string();
    let format = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("unknown")
        .to_lowercase();

    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let mut case = store.load_case(&case_id)?;

    let mut attached = false;
    'outer: for spec in &mut case.specimens {
        for part in &mut spec.parts {
            for block in &mut part.blocks {
                if let Some(slide) = block.slides.iter_mut().find(|s| s.id == slide_id) {
                    slide.image_assets.push(CaseImageAssetRef {
                        id: Uuid::new_v4().to_string(),
                        filename: filename.clone(),
                        original_path: file_path.clone(),
                        format: format.clone(),
                        width,
                        height,
                        channels,
                        is_pyramidal: is_pyramidal.unwrap_or(
                            matches!(format.as_str(), "svs" | "ndpi" | "mrxs" | "scn" | "tif" | "tiff"),
                        ),
                        calibration: calibration.unwrap_or_default(),
                        sha256: None,
                        project_image_id,
                        added_at: chrono::Utc::now().to_rfc3339(),
                    });
                    attached = true;
                    break 'outer;
                }
            }
        }
    }

    if !attached {
        return Err("Target slide not found in case".to_string());
    }

    let actor_name = actor.unwrap_or_else(|| "Pathologist".to_string());
    case.record_audit(
        &actor_name,
        "image_attached",
        &format!("Attached image reference {} to slide {}", filename, slide_id),
        ContentSourceType::Pathologist,
    );
    store.save_case(&case)?;
    Ok(case)
}

#[tauri::command]
pub async fn case_add_observation(
    case_id: String,
    category: String,
    text: String,
    slide_id: Option<String>,
    roi_id: Option<String>,
    source_type: Option<ContentSourceType>,
    actor: Option<String>,
    state: State<'_, PathologyState>,
) -> Result<PathologyCase, String> {
    if text.trim().is_empty() {
        return Err("Observation text cannot be empty.".to_string());
    }
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let mut case = store.load_case(&case_id)?;
    let actor_name = actor.unwrap_or_else(|| "Pathologist".to_string());
    let src = source_type.unwrap_or(ContentSourceType::Pathologist);

    case.observations.push(Observation {
        id: Uuid::new_v4().to_string(),
        author: actor_name.clone(),
        source_type: src.clone(),
        category,
        slide_id,
        roi_id,
        text: text.trim().to_string(),
        created_at: chrono::Utc::now().to_rfc3339(),
    });

    case.record_audit(
        &actor_name,
        "observation_added",
        "Added diagnostic observation",
        src,
    );
    store.save_case(&case)?;
    Ok(case)
}

#[tauri::command]
pub async fn case_add_ancillary_test(
    case_id: String,
    test_name: String,
    category: String,
    target_specimen_id: Option<String>,
    source_reference: Option<String>,
    actor: Option<String>,
    state: State<'_, PathologyState>,
) -> Result<PathologyCase, String> {
    if test_name.trim().is_empty() {
        return Err("Ancillary test name is required.".to_string());
    }
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let mut case = store.load_case(&case_id)?;
    let now = chrono::Utc::now().to_rfc3339();

    case.ancillary_tests.push(AncillaryTest {
        id: Uuid::new_v4().to_string(),
        test_name: test_name.trim().to_string(),
        category,
        status: AncillaryStatus::Requested,
        target_specimen_id,
        result_summary: None,
        source_reference,
        requested_at: now.clone(),
        updated_at: now,
    });

    let actor_name = actor.unwrap_or_else(|| "Pathologist".to_string());
    case.record_audit(
        &actor_name,
        "ancillary_requested",
        &format!("Recorded ancillary study request: {}", test_name),
        ContentSourceType::Pathologist,
    );
    store.save_case(&case)?;
    Ok(case)
}

#[tauri::command]
pub async fn case_update_ancillary_status(
    case_id: String,
    test_id: String,
    status: AncillaryStatus,
    result_summary: Option<String>,
    actor: Option<String>,
    state: State<'_, PathologyState>,
) -> Result<PathologyCase, String> {
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let mut case = store.load_case(&case_id)?;
    let test = case
        .ancillary_tests
        .iter_mut()
        .find(|t| t.id == test_id)
        .ok_or_else(|| "Ancillary test not found".to_string())?;
    test.status = status.clone();
    if let Some(summary) = result_summary {
        test.result_summary = Some(summary);
    }
    test.updated_at = chrono::Utc::now().to_rfc3339();
    let name = test.test_name.clone();

    let actor_name = actor.unwrap_or_else(|| "Pathologist".to_string());
    case.record_audit(
        &actor_name,
        "ancillary_updated",
        &format!("Updated ancillary test {} -> {:?}", name, status),
        ContentSourceType::Pathologist,
    );
    store.save_case(&case)?;
    Ok(case)
}

#[tauri::command]
pub async fn case_link_roi_ref(
    case_id: String,
    slide_id: String,
    roi_id: String,
    label: String,
    source_module: String,
    actor: Option<String>,
    state: State<'_, PathologyState>,
) -> Result<PathologyCase, String> {
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let mut case = store.load_case(&case_id)?;
    case.roi_refs.push(CaseRoiRef {
        id: Uuid::new_v4().to_string(),
        slide_id,
        roi_id,
        label: label.clone(),
        source_module: source_module.clone(),
        created_at: chrono::Utc::now().to_rfc3339(),
    });
    let actor_name = actor.unwrap_or_else(|| "Pathologist".to_string());
    case.record_audit(
        &actor_name,
        "roi_linked",
        &format!("Linked ROI '{}' from {}", label, source_module),
        ContentSourceType::Pathologist,
    );
    store.save_case(&case)?;
    Ok(case)
}

#[tauri::command]
pub async fn case_record_ai_run(
    case_id: String,
    model_id: String,
    model_version: String,
    task_type: String,
    slide_id: Option<String>,
    status: String,
    summary: String,
    intended_use_note: String,
    actor: Option<String>,
    state: State<'_, PathologyState>,
) -> Result<PathologyCase, String> {
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let mut case = store.load_case(&case_id)?;
    case.ai_runs.push(CaseAiRunRef {
        id: Uuid::new_v4().to_string(),
        model_id: model_id.clone(),
        model_version,
        task_type,
        slide_id,
        status,
        summary,
        intended_use_note,
        executed_at: chrono::Utc::now().to_rfc3339(),
    });
    let actor_name = actor.unwrap_or_else(|| "System".to_string());
    case.record_audit(
        &actor_name,
        "ai_run_recorded",
        &format!("Recorded AI run provenance for model {}", model_id),
        ContentSourceType::AiAssisted,
    );
    store.save_case(&case)?;
    Ok(case)
}

#[tauri::command]
pub async fn case_save_report_draft(
    case_id: String,
    draft_id: Option<String>,
    template_id: String,
    template_version: String,
    clinical_info: String,
    gross_description: String,
    microscopic_description: String,
    final_diagnosis: String,
    comment: String,
    pending_studies: String,
    ai_assisted_sections: Vec<String>,
    synoptic_fields: Option<HashMap<String, String>>,
    actor: Option<String>,
    state: State<'_, PathologyState>,
) -> Result<PathologyCase, String> {
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let mut case = store.load_case(&case_id)?;
    let actor_name = actor.unwrap_or_else(|| "Pathologist".to_string());

    if let Some(id) = draft_id {
        if let Some(existing) = case.report_drafts.iter_mut().find(|d| d.id == id) {
            existing.template_id = template_id;
            existing.template_version = template_version;
            existing.clinical_info = clinical_info;
            existing.gross_description = gross_description;
            existing.microscopic_description = microscopic_description;
            existing.final_diagnosis = final_diagnosis;
            existing.comment = comment;
            existing.pending_studies = pending_studies;
            existing.ai_assisted_sections = ai_assisted_sections;
            if let Some(sf) = synoptic_fields {
                existing.synoptic_fields = sf;
            }
            let _ = transition_report_status(
                existing,
                existing.status.clone(),
                &actor_name,
                false,
            );
        } else {
            return Err("Report draft not found".to_string());
        }
    } else {
        let mut draft = ReportDraft {
            id: Uuid::new_v4().to_string(),
            template_id,
            template_version,
            status: ReportStatus::Draft,
            clinical_info,
            gross_description,
            microscopic_description,
            final_diagnosis,
            comment,
            pending_studies,
            ai_assisted_sections,
            signed_out_by: None,
            signed_out_at: None,
            versions: Vec::new(),
            synoptic_fields: synoptic_fields.unwrap_or_default(),
        };
        let _ = transition_report_status(&mut draft, ReportStatus::Draft, &actor_name, false);
        case.report_drafts.push(draft);
    }

    case.record_audit(
        &actor_name,
        "report_draft_saved",
        "Saved report draft version",
        ContentSourceType::Pathologist,
    );
    store.save_case(&case)?;
    Ok(case)
}

#[tauri::command]
pub async fn case_transition_report_status(
    case_id: String,
    draft_id: String,
    next_status: ReportStatus,
    human_confirmed: bool,
    actor: Option<String>,
    state: State<'_, PathologyState>,
) -> Result<PathologyCase, String> {
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let mut case = store.load_case(&case_id)?;
    let actor_name = actor.unwrap_or_else(|| "Pathologist".to_string());

    let draft = case
        .report_drafts
        .iter_mut()
        .find(|d| d.id == draft_id)
        .ok_or_else(|| "Report draft not found".to_string())?;

    transition_report_status(draft, next_status.clone(), &actor_name, human_confirmed)?;

    if matches!(next_status, ReportStatus::SignedOut) {
        case.status = CaseStatus::SignedOut;
    } else if matches!(next_status, ReportStatus::Amended) {
        case.status = CaseStatus::Amended;
    } else if matches!(next_status, ReportStatus::InReview) {
        case.status = CaseStatus::InReview;
    }

    case.record_audit(
        &actor_name,
        "report_status_changed",
        &format!("Report {} transitioned to {:?}", draft_id, next_status),
        ContentSourceType::Pathologist,
    );
    store.save_case(&case)?;
    Ok(case)
}

#[tauri::command]
pub async fn pathology_get_knowledge_sources() -> Result<Vec<KnowledgeSourceRecord>, String> {
    Ok(default_knowledge_sources())
}

#[tauri::command]
pub async fn pathology_get_ai_registry(
    models_dir: Option<String>,
) -> Result<Vec<AiApplicationManifest>, String> {
    let resolved_dir = match models_dir.filter(|s| !s.trim().is_empty()) {
        Some(d) => Some(PathBuf::from(d)),
        None => crate::commands::detection::get_models_directory()
            .ok()
            .map(PathBuf::from),
    };
    Ok(build_ai_application_registry(resolved_dir.as_deref()))
}

// ── Phase 2-6 Extensions ─────────────────────────────────────────────────────

#[tauri::command]
pub async fn case_add_qc_review(
    case_id: String,
    ai_run_id: String,
    decision: AiOutputQcDecision,
    reason: String,
    reviewer: Option<String>,
    state: State<'_, PathologyState>,
) -> Result<PathologyCase, String> {
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let mut case = store.load_case(&case_id)?;
    let actor_name = reviewer.unwrap_or_else(|| "Pathologist".to_string());
    case.qc_reviews.push(AiOutputQcReview {
        id: Uuid::new_v4().to_string(),
        ai_run_id: ai_run_id.clone(),
        decision: decision.clone(),
        reason: reason.trim().to_string(),
        reviewer: actor_name.clone(),
        reviewed_at: chrono::Utc::now().to_rfc3339(),
    });
    case.record_audit(
        &actor_name,
        "ai_qc_reviewed",
        &format!("QC {:?} for AI run {}", decision, ai_run_id),
        ContentSourceType::Pathologist,
    );
    store.save_case(&case)?;
    Ok(case)
}

#[tauri::command]
pub async fn case_evaluate_and_save_ihc(
    case_id: String,
    marker: String,
    organ_protocol: String,
    slide_id: Option<String>,
    pixel_positive_pct: Option<f64>,
    positive_cell_count: u64,
    total_cell_count: u64,
    mean_dab_od: Option<f64>,
    pathologist_override: Option<String>,
    interpretation_note: Option<String>,
    actor: Option<String>,
    state: State<'_, PathologyState>,
) -> Result<PathologyCase, String> {
    let res = evaluate_ihc_rule(
        &marker,
        &organ_protocol,
        positive_cell_count,
        total_cell_count,
        mean_dab_od,
    )?;
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let mut case = store.load_case(&case_id)?;
    let actor_name = actor.unwrap_or_else(|| "Pathologist".to_string());
    case.ihc_assessments.push(IhcBiomarkerAssessment {
        id: Uuid::new_v4().to_string(),
        marker: res.marker.clone(),
        organ_protocol: res.organ_protocol.clone(),
        rule_version: res.rule_version.clone(),
        slide_id,
        pixel_positive_pct,
        positive_cell_count,
        total_cell_count,
        computed_score_label: res.computed_score_label.clone(),
        pathologist_override: pathologist_override.filter(|s| !s.trim().is_empty()),
        interpretation_note: interpretation_note.unwrap_or(res.interpretation_guidance),
        validation_status: res.validation_status,
        assessed_by: actor_name.clone(),
        assessed_at: chrono::Utc::now().to_rfc3339(),
    });
    case.record_audit(
        &actor_name,
        "ihc_assessed",
        &format!("IHC {} ({}) -> {}", res.marker, res.rule_version, res.computed_score_label),
        ContentSourceType::Pathologist,
    );
    store.save_case(&case)?;
    Ok(case)
}

#[tauri::command]
pub async fn case_add_molecular_result(
    case_id: String,
    assay_type: String,
    gene: String,
    transcript: Option<String>,
    hgvs_c: Option<String>,
    hgvs_p: Option<String>,
    vaf_percent: Option<f64>,
    classification: String,
    source_report_name: String,
    imported_or_manual: Option<String>,
    actor: Option<String>,
    state: State<'_, PathologyState>,
) -> Result<PathologyCase, String> {
    if gene.trim().is_empty() {
        return Err("Gene symbol is required.".to_string());
    }
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let mut case = store.load_case(&case_id)?;
    let actor_name = actor.unwrap_or_else(|| "Pathologist".to_string());
    let origin = imported_or_manual.unwrap_or_else(|| "manual".to_string());
    case.molecular_results.push(MolecularResult {
        id: Uuid::new_v4().to_string(),
        assay_type,
        gene: gene.trim().to_string(),
        transcript,
        hgvs_c,
        hgvs_p,
        vaf_percent,
        classification,
        source_report_name,
        imported_or_manual: origin.clone(),
        recorded_at: chrono::Utc::now().to_rfc3339(),
    });
    case.record_audit(
        &actor_name,
        "molecular_added",
        &format!("Recorded molecular finding for {} ({})", gene, origin),
        ContentSourceType::Imported,
    );
    store.save_case(&case)?;
    Ok(case)
}

#[tauri::command]
pub async fn case_add_clinical_lab_result(
    case_id: String,
    panel: String,
    test_name: String,
    value: String,
    unit: String,
    reference_range: String,
    abnormal_flag: Option<String>,
    source_system: String,
    actor: Option<String>,
    state: State<'_, PathologyState>,
) -> Result<PathologyCase, String> {
    if test_name.trim().is_empty() || value.trim().is_empty() {
        return Err("Lab test name and value are required.".to_string());
    }
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let mut case = store.load_case(&case_id)?;
    let actor_name = actor.unwrap_or_else(|| "Pathologist".to_string());
    case.clinical_lab_results.push(ClinicalLabResult {
        id: Uuid::new_v4().to_string(),
        panel: panel.clone(),
        test_name: test_name.trim().to_string(),
        value: value.trim().to_string(),
        unit: unit.trim().to_string(),
        reference_range: reference_range.trim().to_string(),
        abnormal_flag: abnormal_flag.filter(|s| !s.trim().is_empty()),
        source_system,
        collected_at: chrono::Utc::now().to_rfc3339(),
    });
    case.record_audit(
        &actor_name,
        "clinical_lab_added",
        &format!("Recorded {} lab result: {}", panel, test_name),
        ContentSourceType::Imported,
    );
    store.save_case(&case)?;
    Ok(case)
}

#[tauri::command]
pub async fn case_add_cytology_assessment(
    case_id: String,
    specimen_site: String,
    reporting_system: String,
    adequacy: String,
    category_label: String,
    notes: String,
    actor: Option<String>,
    state: State<'_, PathologyState>,
) -> Result<PathologyCase, String> {
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let mut case = store.load_case(&case_id)?;
    let actor_name = actor.unwrap_or_else(|| "Pathologist".to_string());
    case.cytology_assessments.push(CytologyAssessment {
        id: Uuid::new_v4().to_string(),
        specimen_site,
        reporting_system: reporting_system.clone(),
        adequacy,
        category_label: category_label.clone(),
        notes,
        assessed_by: actor_name.clone(),
        assessed_at: chrono::Utc::now().to_rfc3339(),
    });
    case.record_audit(
        &actor_name,
        "cytology_assessed",
        &format!("Cytology {} -> {}", reporting_system, category_label),
        ContentSourceType::Pathologist,
    );
    store.save_case(&case)?;
    Ok(case)
}

#[tauri::command]
pub async fn case_add_consultation(
    case_id: String,
    reviewer_name: String,
    consult_type: String,
    status: String,
    comments: String,
    resolution_note: Option<String>,
    actor: Option<String>,
    state: State<'_, PathologyState>,
) -> Result<PathologyCase, String> {
    if reviewer_name.trim().is_empty() {
        return Err("Reviewer name is required.".to_string());
    }
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let mut case = store.load_case(&case_id)?;
    let actor_name = actor.unwrap_or_else(|| "Pathologist".to_string());
    let now = chrono::Utc::now().to_rfc3339();
    case.consultations.push(ConsultationRecord {
        id: Uuid::new_v4().to_string(),
        reviewer_name: reviewer_name.trim().to_string(),
        consult_type: consult_type.clone(),
        status,
        comments,
        resolution_note,
        created_at: now.clone(),
        updated_at: now,
    });
    case.record_audit(
        &actor_name,
        "consultation_recorded",
        &format!("Recorded {} consultation with {}", consult_type, reviewer_name),
        ContentSourceType::Pathologist,
    );
    store.save_case(&case)?;
    Ok(case)
}

#[tauri::command]
pub async fn case_export_fhir_bundle(
    case_id: String,
    state: State<'_, PathologyState>,
) -> Result<String, String> {
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let case = store.load_case(&case_id)?;
    let bundle = export_case_fhir_bundle(&case);
    serde_json::to_string_pretty(&bundle).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn case_export_report_markdown(
    case_id: String,
    draft_id: String,
    state: State<'_, PathologyState>,
) -> Result<String, String> {
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let case = store.load_case(&case_id)?;
    export_report_markdown(&case, &draft_id)
}

#[tauri::command]
pub async fn case_export_consultation_package(
    case_id: String,
    state: State<'_, PathologyState>,
) -> Result<String, String> {
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let case = store.load_case(&case_id)?;
    let pkg = serialize_consultation_package(&case);
    serde_json::to_string_pretty(&pkg).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn pathology_get_synoptic_templates() -> Result<Vec<SynopticTemplate>, String> {
    Ok(get_synoptic_templates())
}

#[tauri::command]
pub async fn pathology_list_local_knowledge_docs(
    state: State<'_, PathologyState>,
) -> Result<Vec<LocalKnowledgeDocument>, String> {
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    Ok(load_local_knowledge_docs(&store.root_dir().to_path_buf()))
}

#[tauri::command]
pub async fn pathology_add_local_knowledge_doc(
    title: String,
    organization: String,
    version: String,
    license_note: String,
    content: String,
    state: State<'_, PathologyState>,
) -> Result<LocalKnowledgeDocument, String> {
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    save_local_knowledge_doc(
        &store.root_dir().to_path_buf(),
        title,
        organization,
        version,
        license_note,
        content,
    )
}

#[tauri::command]
pub async fn pathology_search_knowledge(
    query: String,
    state: State<'_, PathologyState>,
) -> Result<Vec<KnowledgeSearchHit>, String> {
    let store = state.store.lock().map_err(|e| format!("Lock error: {}", e))?;
    let docs = load_local_knowledge_docs(&store.root_dir().to_path_buf());
    Ok(search_knowledge(&default_knowledge_sources(), &docs, &query))
}
