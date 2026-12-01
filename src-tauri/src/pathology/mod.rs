use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::scientific_models::SpatialCalibration;

pub mod extensions;

pub const CASE_SCHEMA_VERSION: u32 = 1;
pub const CASES_INDEX_FILE: &str = "cases_index.json";
pub const CASE_FILE_NAME: &str = "case.json";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CaseStatus {
    Received,
    InReview,
    AwaitingTests,
    DraftReport,
    ReadyForSignOut,
    SignedOut,
    Amended,
}

impl Default for CaseStatus {
    fn default() -> Self {
        Self::Received
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CasePriority {
    Routine,
    Urgent,
    Stat,
}

impl Default for CasePriority {
    fn default() -> Self {
        Self::Routine
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PatientReference {
    pub id: String,
    pub pseudonym_id: String,
    pub external_ref: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Encounter {
    pub id: String,
    pub patient_id: String,
    pub encounter_number: String,
    pub ordering_department: Option<String>,
    pub clinical_indication: Option<String>,
    pub encounter_date: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum StainCategory {
    He,
    SpecialStain,
    Ihc,
    If,
    Ish,
    Cytology,
    Other,
}

impl Default for StainCategory {
    fn default() -> Self {
        Self::He
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StainMetadata {
    pub stain_name: String,
    pub stain_category: StainCategory,
    pub antibody_clone: Option<String>,
    pub control_status: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CaseImageAssetRef {
    pub id: String,
    pub filename: String,
    pub original_path: String,
    pub format: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub channels: Option<u16>,
    pub is_pyramidal: bool,
    pub calibration: SpatialCalibration,
    pub sha256: Option<String>,
    pub project_image_id: Option<String>,
    pub added_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Slide {
    pub id: String,
    pub slide_label: String,
    pub stain: StainMetadata,
    pub image_assets: Vec<CaseImageAssetRef>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Block {
    pub id: String,
    pub block_label: String,
    pub fixative: Option<String>,
    pub slides: Vec<Slide>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpecimenPart {
    pub id: String,
    pub part_label: String,
    pub anatomic_site: String,
    pub procedure: Option<String>,
    pub blocks: Vec<Block>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Specimen {
    pub id: String,
    pub specimen_label: String,
    pub specimen_type: String,
    pub received_at: Option<String>,
    pub parts: Vec<SpecimenPart>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AncillaryStatus {
    Requested,
    Ordered,
    Received,
    Reviewed,
    Cancelled,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AncillaryTest {
    pub id: String,
    pub test_name: String,
    pub category: String,
    pub status: AncillaryStatus,
    pub target_specimen_id: Option<String>,
    pub result_summary: Option<String>,
    pub source_reference: Option<String>,
    pub requested_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ContentSourceType {
    Pathologist,
    AiAssisted,
    Imported,
    System,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Observation {
    pub id: String,
    pub author: String,
    pub source_type: ContentSourceType,
    pub category: String,
    pub slide_id: Option<String>,
    pub roi_id: Option<String>,
    pub text: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CaseRoiRef {
    pub id: String,
    pub slide_id: String,
    pub roi_id: String,
    pub label: String,
    pub source_module: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CaseAiRunRef {
    pub id: String,
    pub model_id: String,
    pub model_version: String,
    pub task_type: String,
    pub slide_id: Option<String>,
    pub status: String,
    pub summary: String,
    pub intended_use_note: String,
    pub executed_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ReportStatus {
    Draft,
    InReview,
    Approved,
    SignedOut,
    Amended,
}

impl Default for ReportStatus {
    fn default() -> Self {
        Self::Draft
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReportVersion {
    pub version_number: u32,
    pub status: ReportStatus,
    pub saved_at: String,
    pub saved_by: String,
    pub final_diagnosis: String,
    pub comment: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReportDraft {
    pub id: String,
    pub template_id: String,
    pub template_version: String,
    pub status: ReportStatus,
    pub clinical_info: String,
    pub gross_description: String,
    pub microscopic_description: String,
    pub final_diagnosis: String,
    pub comment: String,
    pub pending_studies: String,
    pub ai_assisted_sections: Vec<String>,
    pub signed_out_by: Option<String>,
    pub signed_out_at: Option<String>,
    pub versions: Vec<ReportVersion>,
    #[serde(default)]
    pub synoptic_fields: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AiOutputQcDecision {
    Pending,
    Accepted,
    Rejected,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiOutputQcReview {
    pub id: String,
    pub ai_run_id: String,
    pub decision: AiOutputQcDecision,
    pub reason: String,
    pub reviewer: String,
    pub reviewed_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IhcBiomarkerAssessment {
    pub id: String,
    pub marker: String,
    pub organ_protocol: String,
    pub rule_version: String,
    pub slide_id: Option<String>,
    pub pixel_positive_pct: Option<f64>,
    pub positive_cell_count: u64,
    pub total_cell_count: u64,
    pub computed_score_label: String,
    pub pathologist_override: Option<String>,
    pub interpretation_note: String,
    pub validation_status: String,
    pub assessed_by: String,
    pub assessed_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MolecularResult {
    pub id: String,
    pub assay_type: String,
    pub gene: String,
    pub transcript: Option<String>,
    pub hgvs_c: Option<String>,
    pub hgvs_p: Option<String>,
    pub vaf_percent: Option<f64>,
    pub classification: String,
    pub source_report_name: String,
    pub imported_or_manual: String,
    pub recorded_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClinicalLabResult {
    pub id: String,
    pub panel: String,
    pub test_name: String,
    pub value: String,
    pub unit: String,
    pub reference_range: String,
    pub abnormal_flag: Option<String>,
    pub source_system: String,
    pub collected_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CytologyAssessment {
    pub id: String,
    pub specimen_site: String,
    pub reporting_system: String,
    pub adequacy: String,
    pub category_label: String,
    pub notes: String,
    pub assessed_by: String,
    pub assessed_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConsultationRecord {
    pub id: String,
    pub reviewer_name: String,
    pub consult_type: String,
    pub status: String,
    pub comments: String,
    pub resolution_note: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuditEvent {
    pub id: String,
    pub timestamp: String,
    pub actor: String,
    pub action: String,
    pub details: String,
    pub source_type: ContentSourceType,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PathologyCase {
    pub schema_version: u32,
    pub id: String,
    pub accession_number: String,
    pub patient: PatientReference,
    pub encounter: Encounter,
    pub title: String,
    pub specialty_domain: String,
    pub status: CaseStatus,
    pub priority: CasePriority,
    pub assigned_to: Option<String>,
    pub clinical_history: String,
    pub previous_case_refs: Vec<String>,
    pub specimens: Vec<Specimen>,
    pub ancillary_tests: Vec<AncillaryTest>,
    pub observations: Vec<Observation>,
    pub roi_refs: Vec<CaseRoiRef>,
    pub ai_runs: Vec<CaseAiRunRef>,
    pub report_drafts: Vec<ReportDraft>,
    pub audit_events: Vec<AuditEvent>,
    #[serde(default)]
    pub qc_reviews: Vec<AiOutputQcReview>,
    #[serde(default)]
    pub ihc_assessments: Vec<IhcBiomarkerAssessment>,
    #[serde(default)]
    pub molecular_results: Vec<MolecularResult>,
    #[serde(default)]
    pub clinical_lab_results: Vec<ClinicalLabResult>,
    #[serde(default)]
    pub cytology_assessments: Vec<CytologyAssessment>,
    #[serde(default)]
    pub consultations: Vec<ConsultationRecord>,
    pub is_archived: bool,
    pub is_synthetic: bool,
    pub created_at: String,
    pub modified_at: String,
    /// Preserves unknown fields from future/external schemas without dropping them.
    #[serde(flatten)]
    pub extra: HashMap<String, serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CaseSummary {
    pub id: String,
    pub accession_number: String,
    pub patient_pseudonym: String,
    pub title: String,
    pub specialty_domain: String,
    pub status: CaseStatus,
    pub priority: CasePriority,
    pub assigned_to: Option<String>,
    pub specimen_count: usize,
    pub slide_count: usize,
    pub image_count: usize,
    pub pending_ancillary_count: usize,
    pub has_report_draft: bool,
    pub is_archived: bool,
    pub is_synthetic: bool,
    pub created_at: String,
    pub modified_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateCaseInput {
    pub accession_number: String,
    pub patient_pseudonym: String,
    pub title: String,
    pub specialty_domain: String,
    pub priority: Option<CasePriority>,
    pub assigned_to: Option<String>,
    pub clinical_history: Option<String>,
    pub clinical_indication: Option<String>,
    pub ordering_department: Option<String>,
    pub is_synthetic: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KnowledgeSourceRecord {
    pub id: String,
    pub organization: String,
    pub title: String,
    pub url: String,
    pub edition_or_version: String,
    pub accessed_date: String,
    pub tags: Vec<String>,
    pub license_note: String,
    pub availability: String,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiApplicationManifest {
    pub model_id: String,
    pub display_name: String,
    pub version: String,
    pub publisher: String,
    pub task_type: String,
    pub status: String,
    pub regulatory_label: String,
    pub intended_use: String,
    pub non_intended_use: String,
    pub supported_organs: Vec<String>,
    pub supported_stains: Vec<String>,
    pub input_format: String,
    pub runtime_requirements: String,
    pub file_path: Option<String>,
    pub sha256: Option<String>,
    pub license: String,
    pub limitations: String,
}

impl PathologyCase {
    pub fn new(input: CreateCaseInput, actor: &str) -> Self {
        let now = chrono::Utc::now().to_rfc3339();
        let patient_id = Uuid::new_v4().to_string();
        let encounter_id = Uuid::new_v4().to_string();
        let case_id = Uuid::new_v4().to_string();
        let is_synthetic = input.is_synthetic.unwrap_or(false);

        let patient = PatientReference {
            id: patient_id.clone(),
            pseudonym_id: input.patient_pseudonym.trim().to_string(),
            external_ref: None,
            notes: if is_synthetic {
                Some("SYNTHETIC DEMO RECORD — NOT A REAL PATIENT".to_string())
            } else {
                None
            },
        };

        let encounter = Encounter {
            id: encounter_id,
            patient_id,
            encounter_number: format!("ENC-{}", &case_id[..8].to_uppercase()),
            ordering_department: input.ordering_department,
            clinical_indication: input.clinical_indication,
            encounter_date: now.clone(),
        };

        let mut case = Self {
            schema_version: CASE_SCHEMA_VERSION,
            id: case_id,
            accession_number: input.accession_number.trim().to_string(),
            patient,
            encounter,
            title: input.title.trim().to_string(),
            specialty_domain: input.specialty_domain.trim().to_string(),
            status: CaseStatus::Received,
            priority: input.priority.unwrap_or(CasePriority::Routine),
            assigned_to: input.assigned_to.filter(|s| !s.trim().is_empty()),
            clinical_history: input.clinical_history.unwrap_or_default(),
            previous_case_refs: Vec::new(),
            specimens: Vec::new(),
            ancillary_tests: Vec::new(),
            observations: Vec::new(),
            roi_refs: Vec::new(),
            ai_runs: Vec::new(),
            report_drafts: Vec::new(),
            audit_events: Vec::new(),
            qc_reviews: Vec::new(),
            ihc_assessments: Vec::new(),
            molecular_results: Vec::new(),
            clinical_lab_results: Vec::new(),
            cytology_assessments: Vec::new(),
            consultations: Vec::new(),
            is_archived: false,
            is_synthetic,
            created_at: now.clone(),
            modified_at: now,
            extra: HashMap::new(),
        };

        case.record_audit(
            actor,
            "case_created",
            &format!("Created case {} ({})", case.accession_number, case.title),
            ContentSourceType::Pathologist,
        );
        case
    }

    pub fn record_audit(
        &mut self,
        actor: &str,
        action: &str,
        details: &str,
        source_type: ContentSourceType,
    ) {
        let now = chrono::Utc::now().to_rfc3339();
        self.audit_events.push(AuditEvent {
            id: Uuid::new_v4().to_string(),
            timestamp: now.clone(),
            actor: actor.to_string(),
            action: action.to_string(),
            details: details.to_string(),
            source_type,
        });
        self.modified_at = now;
    }

    pub fn to_summary(&self) -> CaseSummary {
        let mut slide_count = 0usize;
        let mut image_count = 0usize;
        for spec in &self.specimens {
            for part in &spec.parts {
                for block in &part.blocks {
                    slide_count += block.slides.len();
                    for slide in &block.slides {
                        image_count += slide.image_assets.len();
                    }
                }
            }
        }
        let pending_ancillary_count = self
            .ancillary_tests
            .iter()
            .filter(|t| matches!(t.status, AncillaryStatus::Requested | AncillaryStatus::Ordered))
            .count();

        CaseSummary {
            id: self.id.clone(),
            accession_number: self.accession_number.clone(),
            patient_pseudonym: self.patient.pseudonym_id.clone(),
            title: self.title.clone(),
            specialty_domain: self.specialty_domain.clone(),
            status: self.status.clone(),
            priority: self.priority.clone(),
            assigned_to: self.assigned_to.clone(),
            specimen_count: self.specimens.len(),
            slide_count,
            image_count,
            pending_ancillary_count,
            has_report_draft: !self.report_drafts.is_empty(),
            is_archived: self.is_archived,
            is_synthetic: self.is_synthetic,
            created_at: self.created_at.clone(),
            modified_at: self.modified_at.clone(),
        }
    }
}

pub struct PathologyStore {
    root_dir: PathBuf,
}

impl PathologyStore {
    pub fn new(root_dir: PathBuf) -> Self {
        Self { root_dir }
    }

    pub fn root_dir(&self) -> &Path {
        &self.root_dir
    }

    pub fn default_app_dir() -> PathBuf {
        dirs::data_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("TissueAI")
            .join("pathology")
    }

    fn cases_dir(&self) -> PathBuf {
        self.root_dir.join("cases")
    }

    fn case_file(&self, case_id: &str) -> Result<PathBuf, String> {
        if case_id.is_empty()
            || case_id.contains("..")
            || case_id.contains('/')
            || case_id.contains('\\')
        {
            return Err("Invalid case identifier".to_string());
        }
        Ok(self.cases_dir().join(case_id).join(CASE_FILE_NAME))
    }

    fn index_file(&self) -> PathBuf {
        self.root_dir.join(CASES_INDEX_FILE)
    }

    fn write_atomic_json<T: Serialize>(target: &Path, value: &T) -> Result<(), String> {
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create directory {}: {}", parent.display(), e))?;
        }
        let tmp_path = target.with_extension("json.tmp");
        let bak_path = target.with_extension("json.bak");
        let payload = serde_json::to_string_pretty(value)
            .map_err(|e| format!("Serialization error: {}", e))?;

        {
            let mut f = fs::File::create(&tmp_path)
                .map_err(|e| format!("Failed to create temp file: {}", e))?;
            f.write_all(payload.as_bytes())
                .map_err(|e| format!("Failed to write temp file: {}", e))?;
            f.sync_all()
                .map_err(|e| format!("Failed to sync temp file: {}", e))?;
        }

        if target.exists() {
            let _ = fs::copy(target, &bak_path);
        }
        fs::rename(&tmp_path, target)
            .map_err(|e| format!("Atomic rename failed: {}", e))?;
        Ok(())
    }

    pub fn save_case(&self, case: &PathologyCase) -> Result<(), String> {
        let case_path = self.case_file(&case.id)?;
        Self::write_atomic_json(&case_path, case)?;

        let mut summaries = self.list_cases()?;
        let summary = case.to_summary();
        if let Some(existing) = summaries.iter_mut().find(|s| s.id == summary.id) {
            *existing = summary;
        } else {
            summaries.push(summary);
        }
        summaries.sort_by(|a, b| b.modified_at.cmp(&a.modified_at));
        Self::write_atomic_json(&self.index_file(), &summaries)?;
        Ok(())
    }

    pub fn load_case(&self, case_id: &str) -> Result<PathologyCase, String> {
        let case_path = self.case_file(case_id)?;
        if !case_path.exists() {
            return Err(format!("Case '{}' not found", case_id));
        }
        let raw = fs::read_to_string(&case_path)
            .map_err(|e| format!("Failed to read case file: {}", e))?;
        let case: PathologyCase = serde_json::from_str(&raw)
            .map_err(|e| format!("Corrupt case JSON: {}", e))?;
        if case.schema_version > CASE_SCHEMA_VERSION {
            return Err(format!(
                "Case schema version {} is newer than supported version {}",
                case.schema_version, CASE_SCHEMA_VERSION
            ));
        }
        Ok(case)
    }

    pub fn list_cases(&self) -> Result<Vec<CaseSummary>, String> {
        let index_path = self.index_file();
        if index_path.exists() {
            let raw = fs::read_to_string(&index_path)
                .map_err(|e| format!("Failed to read cases index: {}", e))?;
            let list: Vec<CaseSummary> = serde_json::from_str(&raw)
                .map_err(|e| format!("Corrupt cases index JSON: {}", e))?;
            return Ok(list);
        }
        Ok(Vec::new())
    }
}

pub fn transition_report_status(
    draft: &mut ReportDraft,
    next_status: ReportStatus,
    actor: &str,
    human_confirmed: bool,
) -> Result<(), String> {
    if matches!(next_status, ReportStatus::SignedOut) && !human_confirmed {
        return Err(
            "Explicit human pathologist confirmation is required before signing out a report."
                .to_string(),
        );
    }
    if matches!(next_status, ReportStatus::SignedOut) && draft.final_diagnosis.trim().is_empty() {
        return Err("Cannot sign out a report with an empty Final Diagnosis.".to_string());
    }
    let now = chrono::Utc::now().to_rfc3339();
    draft.status = next_status.clone();
    if matches!(next_status, ReportStatus::SignedOut) {
        draft.signed_out_by = Some(actor.to_string());
        draft.signed_out_at = Some(now.clone());
    }
    let next_ver = draft
        .versions
        .iter()
        .map(|v| v.version_number)
        .max()
        .unwrap_or(0)
        + 1;
    draft.versions.push(ReportVersion {
        version_number: next_ver,
        status: next_status,
        saved_at: now,
        saved_by: actor.to_string(),
        final_diagnosis: draft.final_diagnosis.clone(),
        comment: draft.comment.clone(),
    });
    Ok(())
}

pub fn default_knowledge_sources() -> Vec<KnowledgeSourceRecord> {
    vec![
        KnowledgeSourceRecord {
            id: "who-iarc-tumours".into(),
            organization: "WHO / IARC".into(),
            title: "WHO Classification of Tumours (Blue Books Online)".into(),
            url: "https://tumourclassification.iarc.who.int/".into(),
            edition_or_version: "5th Edition Series".into(),
            accessed_date: "2026-12-01".into(),
            tags: vec!["classification".into(), "anatomic-pathology".into(), "oncology".into()],
            license_note: "Copyright WHO/IARC. Link-only reference; full text requires institutional/personal subscription.".into(),
            availability: "link-only".into(),
            summary: "International standard for tumour classification, diagnostic criteria, and staging references.".into(),
        },
        KnowledgeSourceRecord {
            id: "cap-cancer-protocols".into(),
            organization: "College of American Pathologists (CAP)".into(),
            title: "CAP Current Cancer Protocols & Biomarker Reporting".into(),
            url: "https://www.cap.org/protocols-and-guidelines/cancer-protocols/current-cancer-protocols/".into(),
            edition_or_version: "Current Protocols (Updated 2026-09-16)".into(),
            accessed_date: "2026-12-01".into(),
            tags: vec!["synoptic-reporting".into(), "biomarkers".into(), "cap".into()],
            license_note: "Copyright CAP. Official reference link; do not redistribute protected protocol templates without license.".into(),
            availability: "link-only".into(),
            summary: "Authoritative synoptic reporting checklists and biomarker reporting protocols for surgical pathology.".into(),
        },
        KnowledgeSourceRecord {
            id: "iccr-datasets".into(),
            organization: "International Collaboration on Cancer Reporting (ICCR)".into(),
            title: "ICCR Published Cancer Datasets".into(),
            url: "https://www.iccr-cancer.org/datasets/published-datasets/".into(),
            edition_or_version: "Published Datasets Portal".into(),
            accessed_date: "2026-12-01".into(),
            tags: vec!["synoptic-reporting".into(), "international".into(), "iccr".into()],
            license_note: "ICCR published datasets; refer to official portal for current version and terms of use.".into(),
            availability: "link-only".into(),
            summary: "Evidence-based international cancer reporting datasets across organ systems.".into(),
        },
        KnowledgeSourceRecord {
            id: "dicom-wsi".into(),
            organization: "DICOM Standards Committee (NEMA)".into(),
            title: "DICOM Whole Slide Imaging & VL Whole Slide Microscopy IOD".into(),
            url: "https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_A.32.8.html".into(),
            edition_or_version: "DICOM Standard Current".into(),
            accessed_date: "2026-12-01".into(),
            tags: vec!["dicom".into(), "wsi".into(), "interoperability".into()],
            license_note: "Open standard specification published by NEMA/DICOM.".into(),
            availability: "open-access".into(),
            summary: "Defines tiled, multi-frame pyramidal whole-slide microscopy image objects and optical path metadata.".into(),
        },
        KnowledgeSourceRecord {
            id: "hl7-fhir-diagnostics".into(),
            organization: "HL7 International".into(),
            title: "HL7 FHIR Diagnostics Module (Observation, Specimen, DiagnosticReport)".into(),
            url: "https://fhir.hl7.org/fhir/diagnostics-module.html".into(),
            edition_or_version: "FHIR Current Specification".into(),
            accessed_date: "2026-12-01".into(),
            tags: vec!["fhir".into(), "hl7".into(), "lis-integration".into()],
            license_note: "HL7 FHIR open specification (CC0).".into(),
            availability: "open-access".into(),
            summary: "Resource definitions for Patient, Encounter, Specimen, Observation, DiagnosticReport, and ImagingStudy.".into(),
        },
        KnowledgeSourceRecord {
            id: "ihe-anatomic-pathology".into(),
            organization: "IHE International".into(),
            title: "IHE Anatomic Pathology Technical Framework & Workflow".into(),
            url: "https://www.ihe.net/anatomic_pathology/".into(),
            edition_or_version: "IHE AP Profiles".into(),
            accessed_date: "2026-12-01".into(),
            tags: vec!["ihe".into(), "workflow".into(), "structured-report".into()],
            license_note: "IHE Technical Framework open specification.".into(),
            availability: "open-access".into(),
            summary: "Integration profiles for Anatomic Pathology Workflow (APW) and Structured Reports (APSR).".into(),
        },
        KnowledgeSourceRecord {
            id: "openslide-formats".into(),
            organization: "OpenSlide Project".into(),
            title: "OpenSlide Supported Whole Slide Image Formats".into(),
            url: "https://openslide.org/formats/".into(),
            edition_or_version: "OpenSlide 4.0.1".into(),
            accessed_date: "2026-12-01".into(),
            tags: vec!["openslide".into(), "wsi".into(), "svs".into(), "ndpi".into()],
            license_note: "LGPL-2.1 open-source library documentation.".into(),
            availability: "open-access".into(),
            summary: "Format coverage and technical notes for Aperio SVS, Hamamatsu NDPI, 3DHISTECH MRXS, DICOM, and others.".into(),
        },
        KnowledgeSourceRecord {
            id: "ome-ngff".into(),
            organization: "Open Microscopy Environment (OME)".into(),
            title: "OME Data Model & OME-NGFF Specifications".into(),
            url: "https://www.openmicroscopy.org/".into(),
            edition_or_version: "OME-XML / OME-NGFF".into(),
            accessed_date: "2026-12-01".into(),
            tags: vec!["ome".into(), "ome-xml".into(), "ome-ngff".into(), "roi".into()],
            license_note: "Open Microscopy Environment specification.".into(),
            availability: "open-access".into(),
            summary: "Standardized microscopy metadata, ROI XML schemas, and next-generation chunked file formats.".into(),
        },
    ]
}

pub fn compute_file_sha256(path: &Path) -> Option<String> {
    let bytes = fs::read(path).ok()?;
    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    Some(format!("{:x}", hasher.finalize()))
}

pub fn build_ai_application_registry(models_dir: Option<&Path>) -> Vec<AiApplicationManifest> {
    let mut manifests = Vec::new();

    if let Some(dir) = models_dir {
        if dir.exists() {
            if let Ok(entries) = fs::read_dir(dir) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if path.extension().and_then(|e| e.to_str()) == Some("onnx") {
                        let fname = path
                            .file_name()
                            .and_then(|n| n.to_str())
                            .unwrap_or("unknown.onnx")
                            .to_string();
                        let sha = compute_file_sha256(&path);
                        let is_purkinje = fname == "brain_cerebellum_purkinje_v1.onnx";
                        manifests.push(AiApplicationManifest {
                            model_id: fname.trim_end_matches(".onnx").to_string(),
                            display_name: if is_purkinje {
                                "Cerebellum Purkinje Cell Detector (Bundled)".to_string()
                            } else {
                                fname.clone()
                            },
                            version: if is_purkinje { "1.0.0".into() } else { "local".into() },
                            publisher: if is_purkinje { "TissueAI Bundled".into() } else { "Local User Model".into() },
                            task_type: "detection".into(),
                            status: "Installed".into(),
                            regulatory_label: "Research Use Only (RUO)".into(),
                            intended_use: if is_purkinje {
                                "Research & educational detection of Purkinje cell candidates in cerebellum histology images.".into()
                            } else {
                                "Local ONNX vision model installed in workspace models directory.".into()
                            },
                            non_intended_use: "Not validated or cleared for autonomous clinical diagnosis, cancer screening, or patient management.".into(),
                            supported_organs: if is_purkinje { vec!["Brain / Cerebellum".into()] } else { vec!["Unspecified".into()] },
                            supported_stains: if is_purkinje { vec!["H&E / Histology".into()] } else { vec!["Unspecified".into()] },
                            input_format: "RGB image / tiled WSI".into(),
                            runtime_requirements: "ONNX Runtime (CPU / DirectML)".into(),
                            file_path: Some(path.to_string_lossy().to_string()),
                            sha256: sha,
                            license: "Research & Educational Use".into(),
                            limitations: "Requires pathologist verification of all bounding boxes; performance depends on stain and scanner similarity.".into(),
                        });
                    }
                }
            }
        }
    }

    // Honest roadmap / planned specialist module boundaries (not installed)
    let planned_specialties = [
        ("breast-pathology", "Breast Pathology Suite", "Breast", "H&E, ER/PR/HER2/Ki-67 IHC"),
        ("prostate-pathology", "Prostate Pathology Suite", "Prostate", "H&E, PIN4"),
        ("gi-pathology", "Gastrointestinal Pathology Suite", "GI Tract", "H&E, Special Stains, MMR IHC"),
        ("lung-pathology", "Pulmonary Pathology Suite", "Lung", "H&E, PD-L1, TTF-1"),
        ("skin-pathology", "Dermatopathology Suite", "Skin", "H&E, Melan-A, SOX10"),
        ("lymph-node-metastasis", "Lymph Node Metastasis Review", "Lymph Node", "H&E, Pan-CK"),
        ("neuropathology", "Neuropathology Suite", "CNS / Brain", "H&E, GFAP, IDH1, Ki-67"),
        ("renal-pathology", "Renal Pathology Suite", "Kidney", "H&E, PAS, Jones, IF, EM"),
        ("gynecologic-pathology", "Gynecologic Pathology Suite", "GYN", "H&E, p16, p53"),
        ("hematopathology", "Hematopathology Integrated Workspace", "Blood / Marrow", "Wright-Giemsa, Flow, Cytogenetics"),
        ("cytopathology", "Cytopathology Suite (Bethesda-aware)", "Cytology / FNA", "Pap, Diff-Quik"),
        ("bone-soft-tissue", "Bone & Soft Tissue Pathology", "Bone / Soft Tissue", "H&E, IHC, FISH"),
        ("ihc-biomarker-quant", "IHC & Biomarker Quantification", "Multi-organ", "DAB / Multiplex IHC"),
        ("molecular-pathology", "Molecular Pathology & NGS Viewer", "Molecular", "NGS / PCR / FISH"),
        ("clinical-lab-integration", "Clinical Pathology Lab Context", "Clinical Lab", "CBC, Chemistry, Micro, Coag"),
    ];

    for (id, name, organ, stain) in planned_specialties {
        manifests.push(AiApplicationManifest {
            model_id: format!("planned-{}", id),
            display_name: name.to_string(),
            version: "roadmap".into(),
            publisher: "TissueAI Roadmap".into(),
            task_type: "specialist_module".into(),
            status: "Not Installed".into(),
            regulatory_label: "Planned (No Weights Installed)".into(),
            intended_use: format!("Planned specialist workflow for {}.", organ),
            non_intended_use: "Not implemented for diagnostic use; no model weights are installed.".into(),
            supported_organs: vec![organ.to_string()],
            supported_stains: vec![stain.to_string()],
            input_format: "TBD".into(),
            runtime_requirements: "Requires validated weights & domain adapter".into(),
            file_path: None,
            sha256: None,
            license: "TBD".into(),
            limitations: "Placeholder architecture boundary only; cannot execute inference.".into(),
        });
    }

    manifests
}
