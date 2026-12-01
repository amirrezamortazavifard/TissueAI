use std::fs;
use std::path::PathBuf;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{KnowledgeSourceRecord, PathologyCase};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SynopticFieldDef {
    pub key: String,
    pub label: String,
    pub field_type: String,
    pub options: Vec<String>,
    pub required: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SynopticTemplate {
    pub template_id: String,
    pub name: String,
    pub version: String,
    pub specialty: String,
    pub source_note: String,
    pub fields: Vec<SynopticFieldDef>,
}

pub fn get_synoptic_templates() -> Vec<SynopticTemplate> {
    vec![
        SynopticTemplate {
            template_id: "generic-surgical-biopsy".into(),
            name: "Generic Surgical Biopsy (Extensible)".into(),
            version: "1.0.0".into(),
            specialty: "Surgical Pathology".into(),
            source_note: "Generic extensible template; refer to official CAP/ICCR protocols for organ-specific clinical reporting.".into(),
            fields: vec![
                SynopticFieldDef { key: "specimen_adequacy".into(), label: "Specimen Adequacy".into(), field_type: "select".into(), options: vec!["Adequate".into(), "Suboptimal".into(), "Inadequate".into()], required: true },
                SynopticFieldDef { key: "histologic_type".into(), label: "Histologic Type / Pattern".into(), field_type: "text".into(), options: vec![], required: false },
                SynopticFieldDef { key: "histologic_grade".into(), label: "Histologic Grade".into(), field_type: "text".into(), options: vec![], required: false },
                SynopticFieldDef { key: "margins_involved".into(), label: "Margins (if applicable)".into(), field_type: "text".into(), options: vec![], required: false },
            ],
        },
        SynopticTemplate {
            template_id: "generic-surgical-resection".into(),
            name: "Generic Surgical Resection (Extensible)".into(),
            version: "1.0.0".into(),
            specialty: "Surgical Pathology".into(),
            source_note: "Generic extensible resection template; verify against current CAP/ICCR datasets.".into(),
            fields: vec![
                SynopticFieldDef { key: "procedure".into(), label: "Procedure".into(), field_type: "text".into(), options: vec![], required: true },
                SynopticFieldDef { key: "tumor_site".into(), label: "Tumor Site".into(), field_type: "text".into(), options: vec![], required: true },
                SynopticFieldDef { key: "tumor_size_mm".into(), label: "Tumor Size (mm)".into(), field_type: "text".into(), options: vec![], required: false },
                SynopticFieldDef { key: "histologic_type".into(), label: "Histologic Type".into(), field_type: "text".into(), options: vec![], required: false },
                SynopticFieldDef { key: "histologic_grade".into(), label: "Histologic Grade".into(), field_type: "text".into(), options: vec![], required: false },
                SynopticFieldDef { key: "lvi".into(), label: "Lymphovascular Invasion (LVI)".into(), field_type: "select".into(), options: vec!["Not identified".into(), "Present".into(), "Indeterminate".into()], required: false },
                SynopticFieldDef { key: "pni".into(), label: "Perineural Invasion (PNI)".into(), field_type: "select".into(), options: vec!["Not identified".into(), "Present".into(), "Indeterminate".into()], required: false },
                SynopticFieldDef { key: "margins".into(), label: "Margin Status".into(), field_type: "text".into(), options: vec![], required: false },
                SynopticFieldDef { key: "lymph_nodes".into(), label: "Regional Lymph Nodes (Positive / Examined)".into(), field_type: "text".into(), options: vec![], required: false },
                SynopticFieldDef { key: "pathologic_stage".into(), label: "Pathologic Stage Notes".into(), field_type: "text".into(), options: vec![], required: false },
            ],
        },
        SynopticTemplate {
            template_id: "cytology-specimen-specific".into(),
            name: "Cytopathology Specimen-Specific Template".into(),
            version: "1.0.0".into(),
            specialty: "Cytopathology".into(),
            source_note: "Requires specimen-specific reporting system (e.g. Bethesda Thyroid, Bethesda Cervical, Paris Urine).".into(),
            fields: vec![
                SynopticFieldDef { key: "reporting_system".into(), label: "Reporting System".into(), field_type: "select".into(), options: vec!["Bethesda Thyroid 2023".into(), "Bethesda Cervical".into(), "Paris Urine".into(), "International System Serous Fluid".into(), "Descriptive / Other".into()], required: true },
                SynopticFieldDef { key: "adequacy".into(), label: "Specimen Adequacy".into(), field_type: "select".into(), options: vec!["Satisfactory for evaluation".into(), "Unsatisfactory / Nondiagnostic".into(), "Limited".into()], required: true },
                SynopticFieldDef { key: "diagnostic_category".into(), label: "Diagnostic Category".into(), field_type: "text".into(), options: vec![], required: true },
                SynopticFieldDef { key: "cellularity_notes".into(), label: "Cellularity & Background".into(), field_type: "text".into(), options: vec![], required: false },
            ],
        },
        SynopticTemplate {
            template_id: "hematopathology-integrated".into(),
            name: "Hematopathology Integrated Evidence Template".into(),
            version: "1.0.0".into(),
            specialty: "Hematopathology".into(),
            source_note: "Keeps morphology, CBC, flow cytometry, cytogenetics, and molecular evidence distinct.".into(),
            fields: vec![
                SynopticFieldDef { key: "morphology_summary".into(), label: "Peripheral Blood / Marrow Morphology".into(), field_type: "text".into(), options: vec![], required: true },
                SynopticFieldDef { key: "cbc_correlation".into(), label: "CBC & Differential Correlation".into(), field_type: "text".into(), options: vec![], required: false },
                SynopticFieldDef { key: "flow_cytometry".into(), label: "Flow Cytometry Immunophenotype".into(), field_type: "text".into(), options: vec![], required: false },
                SynopticFieldDef { key: "cytogenetics_fish".into(), label: "Cytogenetics / FISH".into(), field_type: "text".into(), options: vec![], required: false },
                SynopticFieldDef { key: "molecular_findings".into(), label: "Molecular Findings".into(), field_type: "text".into(), options: vec![], required: false },
            ],
        },
    ]
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IhcScoringResult {
    pub marker: String,
    pub organ_protocol: String,
    pub rule_version: String,
    pub positive_cell_pct: f64,
    pub computed_score_label: String,
    pub interpretation_guidance: String,
    pub validation_status: String,
}

/// Marker-specific, versioned IHC scoring rules (Phase 3).
/// Never uses one universal threshold across markers or organs.
pub fn evaluate_ihc_rule(
    marker: &str,
    organ_protocol: &str,
    positive_cells: u64,
    total_cells: u64,
    mean_dab_od: Option<f64>,
) -> Result<IhcScoringResult, String> {
    if total_cells == 0 {
        return Err("Total cell denominator must be greater than 0.".to_string());
    }
    if positive_cells > total_cells {
        return Err("Positive cell count cannot exceed total cell count.".to_string());
    }
    let pct = (positive_cells as f64 / total_cells as f64) * 100.0;
    let m_upper = marker.trim().to_uppercase();

    let (label, guidance, rule_ver) = match m_upper.as_str() {
        "ER" | "PR" => {
            let lbl = if pct >= 10.0 {
                format!("Nuclear positivity >=10% ({:.1}%) — Research Rule", pct)
            } else if pct >= 1.0 {
                format!("Low Positive 1-9% ({:.1}%) — Research Rule", pct)
            } else {
                format!("Negative <1% ({:.1}%) — Research Rule", pct)
            };
            (
                lbl,
                "ASCO/CAP ER/PR guidelines distinguish <1%, 1-10% (Low Positive), and >10% nuclear staining with internal control verification. Requires pathologist confirmation.",
                "ihc-er-pr-v1.0",
            )
        }
        "KI-67" | "KI67" => {
            let lbl = format!("Ki-67 Proliferation Index: {:.1}% ({}/{})", pct, positive_cells, total_cells);
            (
                lbl,
                "Ki-67 cutoffs vary by organ and clinical context (e.g., breast vs. neuroendocrine WHO grading). Report exact percentage and hotspot/global method.",
                "ihc-ki67-v1.0",
            )
        }
        "HER2" => {
            let od_note = mean_dab_od
                .map(|od| format!("; mean membrane OD={:.3}", od))
                .unwrap_or_default();
            let lbl = format!("HER2 Membrane Candidate: {:.1}% stained{}", pct, od_note);
            (
                lbl,
                "HER2 IHC scoring (0, 1+, 2+ equivocal, 3+ positive) depends on membrane completeness, intensity, and >10% cutoff per ASCO/CAP protocol; 2+ requires ISH reflex.",
                "ihc-her2-v1.0",
            )
        }
        "PD-L1" | "PDL1" => {
            let lbl = format!("PD-L1 Positive Fraction: {:.1}% ({}/{})", pct, positive_cells, total_cells);
            (
                lbl,
                "PD-L1 scoring (TPS vs. CPS vs. IC) is clone-specific (e.g., 22C3, SP142, SP263) and indication-specific. Verify numerator/denominator definition.",
                "ihc-pdl1-v1.0",
            )
        }
        _ => {
            let lbl = format!("{} Positive Cell Fraction: {:.1}% ({}/{})", marker, pct, positive_cells, total_cells);
            (
                lbl,
                "No universal threshold applies across markers. Interpret percentage alongside intensity, subcellular localization, and controls.",
                "ihc-generic-quant-v1.0",
            )
        }
    };

    Ok(IhcScoringResult {
        marker: marker.trim().to_string(),
        organ_protocol: organ_protocol.trim().to_string(),
        rule_version: rule_ver.to_string(),
        positive_cell_pct: (pct * 10.0).round() / 10.0,
        computed_score_label: label,
        interpretation_guidance: guidance.to_string(),
        validation_status: "Research Use Only (Not Clinically Validated)".to_string(),
    })
}

/// Export HL7 FHIR Bundle JSON (Phase 6 interoperability).
pub fn export_case_fhir_bundle(case: &PathologyCase) -> serde_json::Value {
    let mut entries: Vec<serde_json::Value> = Vec::new();

    // Patient (pseudonymous)
    entries.push(serde_json::json!({
        "fullUrl": format!("urn:uuid:{}", case.patient.id),
        "resource": {
            "resourceType": "Patient",
            "id": case.patient.id,
            "identifier": [{
                "system": "urn:tissueai:pseudonym",
                "value": case.patient.pseudonym_id
            }]
        }
    }));

    // Encounter
    entries.push(serde_json::json!({
        "fullUrl": format!("urn:uuid:{}", case.encounter.id),
        "resource": {
            "resourceType": "Encounter",
            "id": case.encounter.id,
            "status": "finished",
            "subject": { "reference": format!("urn:uuid:{}", case.patient.id) },
            "identifier": [{ "value": case.encounter.encounter_number }]
        }
    }));

    // Specimens
    for spec in &case.specimens {
        entries.push(serde_json::json!({
            "fullUrl": format!("urn:uuid:{}", spec.id),
            "resource": {
                "resourceType": "Specimen",
                "id": spec.id,
                "accessionIdentifier": { "value": case.accession_number },
                "type": { "text": spec.specimen_type },
                "subject": { "reference": format!("urn:uuid:{}", case.patient.id) },
                "collection": {
                    "bodySite": { "text": spec.parts.first().map(|p| p.anatomic_site.as_str()).unwrap_or("Unspecified") }
                }
            }
        }));
    }

    // Observations
    for obs in &case.observations {
        entries.push(serde_json::json!({
            "fullUrl": format!("urn:uuid:{}", obs.id),
            "resource": {
                "resourceType": "Observation",
                "id": obs.id,
                "status": "final",
                "code": { "text": obs.category },
                "subject": { "reference": format!("urn:uuid:{}", case.patient.id) },
                "effectiveDateTime": obs.created_at,
                "valueString": obs.text
            }
        }));
    }

    // DiagnosticReport
    for draft in &case.report_drafts {
        entries.push(serde_json::json!({
            "fullUrl": format!("urn:uuid:{}", draft.id),
            "resource": {
                "resourceType": "DiagnosticReport",
                "id": draft.id,
                "status": match draft.status {
                    super::ReportStatus::SignedOut => "final",
                    super::ReportStatus::Amended => "amended",
                    _ => "preliminary",
                },
                "code": { "text": format!("Pathology Report ({})", case.specialty_domain) },
                "subject": { "reference": format!("urn:uuid:{}", case.patient.id) },
                "encounter": { "reference": format!("urn:uuid:{}", case.encounter.id) },
                "conclusion": draft.final_diagnosis
            }
        }));
    }

    serde_json::json!({
        "resourceType": "Bundle",
        "id": Uuid::new_v4().to_string(),
        "type": "collection",
        "timestamp": chrono::Utc::now().to_rfc3339(),
        "meta": {
            "source": "TissueAI Pathologist Workstation (Research Use Only)"
        },
        "entry": entries
    })
}

pub fn export_report_markdown(case: &PathologyCase, draft_id: &str) -> Result<String, String> {
    let draft = case
        .report_drafts
        .iter()
        .find(|d| d.id == draft_id)
        .ok_or_else(|| "Report draft not found".to_string())?;

    let mut md = String::new();
    md.push_str(&format!("# Pathology Report — {}\n\n", case.accession_number));
    if case.is_synthetic {
        md.push_str("> **SYNTHETIC DEMO RECORD — NOT FOR CLINICAL USE**\n\n");
    }
    md.push_str(&format!(
        "- **Patient Ref:** {}\n- **Title:** {}\n- **Specialty:** {}\n- **Template:** {} v{}\n- **Status:** {:?}\n",
        case.patient.pseudonym_id, case.title, case.specialty_domain, draft.template_id, draft.template_version, draft.status
    ));
    if let Some(by) = &draft.signed_out_by {
        md.push_str(&format!(
            "- **Signed Out By:** {} ({})\n",
            by,
            draft.signed_out_at.as_deref().unwrap_or("")
        ));
    }
    md.push_str("\n## Clinical Information\n");
    md.push_str(if draft.clinical_info.trim().is_empty() { "_Not provided_\n" } else { &draft.clinical_info });
    md.push_str("\n\n## Gross Description\n");
    md.push_str(if draft.gross_description.trim().is_empty() { "_Not provided_\n" } else { &draft.gross_description });
    md.push_str("\n\n## Microscopic Description\n");
    md.push_str(if draft.microscopic_description.trim().is_empty() { "_Not provided_\n" } else { &draft.microscopic_description });
    md.push_str("\n\n## Final Diagnosis\n");
    md.push_str(if draft.final_diagnosis.trim().is_empty() { "_Pending_\n" } else { &draft.final_diagnosis });
    if !draft.comment.trim().is_empty() {
        md.push_str(&format!("\n\n## Comment\n{}\n", draft.comment));
    }
    if !draft.synoptic_fields.is_empty() {
        md.push_str("\n\n## Synoptic Fields\n");
        let mut keys: Vec<&String> = draft.synoptic_fields.keys().collect();
        keys.sort();
        for k in keys {
            if let Some(v) = draft.synoptic_fields.get(k) {
                if !v.trim().is_empty() {
                    md.push_str(&format!("- **{}:** {}\n", k, v));
                }
            }
        }
    }
    Ok(md)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalKnowledgeDocument {
    pub id: String,
    pub title: String,
    pub organization: String,
    pub version: String,
    pub license_note: String,
    pub content: String,
    pub added_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KnowledgeSearchHit {
    pub id: String,
    pub title: String,
    pub organization: String,
    pub version: String,
    pub source_kind: String,
    pub snippet: String,
    pub score: usize,
}

pub fn load_local_knowledge_docs(root_dir: &PathBuf) -> Vec<LocalKnowledgeDocument> {
    let path = root_dir.join("knowledge_docs.json");
    if !path.exists() {
        return Vec::new();
    }
    fs::read_to_string(&path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn save_local_knowledge_doc(
    root_dir: &PathBuf,
    title: String,
    organization: String,
    version: String,
    license_note: String,
    content: String,
) -> Result<LocalKnowledgeDocument, String> {
    if title.trim().is_empty() || content.trim().is_empty() {
        return Err("Document title and content are required.".to_string());
    }
    fs::create_dir_all(root_dir)
        .map_err(|e| format!("Failed to create directory: {}", e))?;
    let mut docs = load_local_knowledge_docs(root_dir);
    let doc = LocalKnowledgeDocument {
        id: Uuid::new_v4().to_string(),
        title: title.trim().to_string(),
        organization: organization.trim().to_string(),
        version: version.trim().to_string(),
        license_note: license_note.trim().to_string(),
        content,
        added_at: chrono::Utc::now().to_rfc3339(),
    };
    docs.push(doc.clone());
    let path = root_dir.join("knowledge_docs.json");
    let json = serde_json::to_string_pretty(&docs).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())?;
    Ok(doc)
}

pub fn search_knowledge(
    registry: &[KnowledgeSourceRecord],
    local_docs: &[LocalKnowledgeDocument],
    query: &str,
) -> Vec<KnowledgeSearchHit> {
    let terms: Vec<String> = query
        .to_lowercase()
        .split_whitespace()
        .map(|s| s.trim_matches(|c: char| !c.is_alphanumeric()).to_string())
        .filter(|s| s.len() >= 2)
        .collect();
    if terms.is_empty() {
        return Vec::new();
    }

    let mut hits = Vec::new();
    for src in registry {
        let hay = format!(
            "{} {} {} {}",
            src.title,
            src.organization,
            src.summary,
            src.tags.join(" ")
        )
        .to_lowercase();
        let score: usize = terms.iter().map(|t| hay.matches(t.as_str()).count()).sum();
        if score > 0 {
            hits.push(KnowledgeSearchHit {
                id: src.id.clone(),
                title: src.title.clone(),
                organization: src.organization.clone(),
                version: src.edition_or_version.clone(),
                source_kind: format!("Registry ({})", src.availability),
                snippet: src.summary.clone(),
                score,
            });
        }
    }

    for doc in local_docs {
        let hay = format!("{} {} {}", doc.title, doc.organization, doc.content).to_lowercase();
        let score: usize = terms.iter().map(|t| hay.matches(t.as_str()).count()).sum();
        if score > 0 {
            let preview: String = doc.content.chars().take(240).collect();
            hits.push(KnowledgeSearchHit {
                id: doc.id.clone(),
                title: doc.title.clone(),
                organization: doc.organization.clone(),
                version: doc.version.clone(),
                source_kind: "Local Licensed / Open Document".to_string(),
                snippet: preview,
                score: score * 2,
            });
        }
    }

    hits.sort_by(|a, b| b.score.cmp(&a.score));
    hits
}

pub fn serialize_consultation_package(case: &PathologyCase) -> serde_json::Value {
    serde_json::json!({
        "package_type": "TissueAI_Consultation_Package",
        "schema_version": case.schema_version,
        "exported_at": chrono::Utc::now().to_rfc3339(),
        "note": "Image files are referenced by path/metadata; raw multi-GB WSI buffers are not embedded.",
        "case": case
    })
}
