export type CaseStatus =
  | "received"
  | "in_review"
  | "awaiting_tests"
  | "draft_report"
  | "ready_for_sign_out"
  | "signed_out"
  | "amended";

export type CasePriority = "routine" | "urgent" | "stat";

export type StainCategory =
  | "he"
  | "special_stain"
  | "ihc"
  | "if"
  | "ish"
  | "cytology"
  | "other";

export type AncillaryStatus =
  | "requested"
  | "ordered"
  | "received"
  | "reviewed"
  | "cancelled";

export type ContentSourceType =
  | "pathologist"
  | "ai_assisted"
  | "imported"
  | "system";

export type ReportStatus =
  | "draft"
  | "in_review"
  | "approved"
  | "signed_out"
  | "amended";

export interface PatientReference {
  id: string;
  pseudonym_id: string;
  external_ref?: string | null;
  notes?: string | null;
}

export interface Encounter {
  id: string;
  patient_id: string;
  encounter_number: string;
  ordering_department?: string | null;
  clinical_indication?: string | null;
  encounter_date: string;
}

export interface StainMetadata {
  stain_name: string;
  stain_category: StainCategory;
  antibody_clone?: string | null;
  control_status?: string | null;
}

export interface CaseImageAssetRef {
  id: string;
  filename: string;
  original_path: string;
  format: string;
  width?: number | null;
  height?: number | null;
  channels?: number | null;
  is_pyramidal: boolean;
  calibration: Record<string, any>;
  sha256?: string | null;
  project_image_id?: string | null;
  added_at: string;
}

export interface Slide {
  id: string;
  slide_label: string;
  stain: StainMetadata;
  image_assets: CaseImageAssetRef[];
  notes?: string | null;
}

export interface Block {
  id: string;
  block_label: string;
  fixative?: string | null;
  slides: Slide[];
}

export interface SpecimenPart {
  id: string;
  part_label: string;
  anatomic_site: string;
  procedure?: string | null;
  blocks: Block[];
}

export interface Specimen {
  id: string;
  specimen_label: string;
  specimen_type: string;
  received_at?: string | null;
  parts: SpecimenPart[];
  notes?: string | null;
}

export interface AncillaryTest {
  id: string;
  test_name: string;
  category: string;
  status: AncillaryStatus;
  target_specimen_id?: string | null;
  result_summary?: string | null;
  source_reference?: string | null;
  requested_at: string;
  updated_at: string;
}

export interface Observation {
  id: string;
  author: string;
  source_type: ContentSourceType;
  category: string;
  slide_id?: string | null;
  roi_id?: string | null;
  text: string;
  created_at: string;
}

export interface CaseRoiRef {
  id: string;
  slide_id: string;
  roi_id: string;
  label: string;
  source_module: string;
  created_at: string;
}

export interface CaseAiRunRef {
  id: string;
  model_id: string;
  model_version: string;
  task_type: string;
  slide_id?: string | null;
  status: string;
  summary: string;
  intended_use_note: string;
  executed_at: string;
}

export interface ReportVersion {
  version_number: number;
  status: ReportStatus;
  saved_at: string;
  saved_by: string;
  final_diagnosis: string;
  comment: string;
}

export interface ReportDraft {
  id: string;
  template_id: string;
  template_version: string;
  status: ReportStatus;
  clinical_info: string;
  gross_description: string;
  microscopic_description: string;
  final_diagnosis: string;
  comment: string;
  pending_studies: string;
  ai_assisted_sections: string[];
  signed_out_by?: string | null;
  signed_out_at?: string | null;
  versions: ReportVersion[];
  synoptic_fields?: Record<string, string>;
}

export type AiOutputQcDecision = "pending" | "accepted" | "rejected";

export interface AiOutputQcReview {
  id: string;
  ai_run_id: string;
  decision: AiOutputQcDecision;
  reason: string;
  reviewer: string;
  reviewed_at: string;
}

export interface IhcBiomarkerAssessment {
  id: string;
  marker: string;
  organ_protocol: string;
  rule_version: string;
  slide_id?: string | null;
  pixel_positive_pct?: number | null;
  positive_cell_count: number;
  total_cell_count: number;
  computed_score_label: string;
  pathologist_override?: string | null;
  interpretation_note: string;
  validation_status: string;
  assessed_by: string;
  assessed_at: string;
}

export interface MolecularResult {
  id: string;
  assay_type: string;
  gene: string;
  transcript?: string | null;
  hgvs_c?: string | null;
  hgvs_p?: string | null;
  vaf_percent?: number | null;
  classification: string;
  source_report_name: string;
  imported_or_manual: string;
  recorded_at: string;
}

export interface ClinicalLabResult {
  id: string;
  panel: string;
  test_name: string;
  value: string;
  unit: string;
  reference_range: string;
  abnormal_flag?: string | null;
  source_system: string;
  collected_at: string;
}

export interface CytologyAssessment {
  id: string;
  specimen_site: string;
  reporting_system: string;
  adequacy: string;
  category_label: string;
  notes: string;
  assessed_by: string;
  assessed_at: string;
}

export interface ConsultationRecord {
  id: string;
  reviewer_name: string;
  consult_type: string;
  status: string;
  comments: string;
  resolution_note?: string | null;
  created_at: string;
  updated_at: string;
}

export interface SynopticFieldDef {
  key: string;
  label: string;
  field_type: string;
  options: string[];
  required: boolean;
}

export interface SynopticTemplate {
  template_id: string;
  name: string;
  version: string;
  specialty: string;
  source_note: string;
  fields: SynopticFieldDef[];
}

export interface LocalKnowledgeDocument {
  id: string;
  title: string;
  organization: string;
  version: string;
  license_note: string;
  content: string;
  added_at: string;
}

export interface KnowledgeSearchHit {
  id: string;
  title: string;
  organization: string;
  version: string;
  source_kind: string;
  snippet: string;
  score: number;
}

export interface AuditEvent {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  details: string;
  source_type: ContentSourceType;
}

export interface PathologyCase {
  schema_version: number;
  id: string;
  accession_number: string;
  patient: PatientReference;
  encounter: Encounter;
  title: string;
  specialty_domain: string;
  status: CaseStatus;
  priority: CasePriority;
  assigned_to?: string | null;
  clinical_history: string;
  previous_case_refs: string[];
  specimens: Specimen[];
  ancillary_tests: AncillaryTest[];
  observations: Observation[];
  roi_refs: CaseRoiRef[];
  ai_runs: CaseAiRunRef[];
  report_drafts: ReportDraft[];
  audit_events: AuditEvent[];
  qc_reviews?: AiOutputQcReview[];
  ihc_assessments?: IhcBiomarkerAssessment[];
  molecular_results?: MolecularResult[];
  clinical_lab_results?: ClinicalLabResult[];
  cytology_assessments?: CytologyAssessment[];
  consultations?: ConsultationRecord[];
  is_archived: boolean;
  is_synthetic: boolean;
  created_at: string;
  modified_at: string;
}

export interface CaseSummary {
  id: string;
  accession_number: string;
  patient_pseudonym: string;
  title: string;
  specialty_domain: string;
  status: CaseStatus;
  priority: CasePriority;
  assigned_to?: string | null;
  specimen_count: number;
  slide_count: number;
  image_count: number;
  pending_ancillary_count: number;
  has_report_draft: boolean;
  is_archived: boolean;
  is_synthetic: boolean;
  created_at: string;
  modified_at: string;
}

export interface CreateCaseInput {
  accession_number: string;
  patient_pseudonym: string;
  title: string;
  specialty_domain: string;
  priority?: CasePriority;
  assigned_to?: string | null;
  clinical_history?: string;
  clinical_indication?: string;
  ordering_department?: string;
  is_synthetic?: boolean;
}

export interface KnowledgeSourceRecord {
  id: string;
  organization: string;
  title: string;
  url: string;
  edition_or_version: string;
  accessed_date: string;
  tags: string[];
  license_note: string;
  availability: "link-only" | "local-licensed" | "open-access" | "unavailable" | string;
  summary: string;
}

export interface AiApplicationManifest {
  model_id: string;
  display_name: string;
  version: string;
  publisher: string;
  task_type: string;
  status: string;
  regulatory_label: string;
  intended_use: string;
  non_intended_use: string;
  supported_organs: string[];
  supported_stains: string[];
  input_format: string;
  runtime_requirements: string;
  file_path?: string | null;
  sha256?: string | null;
  license: string;
  limitations: string;
}

export interface CaseContextBridge {
  caseId: string;
  accessionNumber: string;
  caseTitle: string;
  patientPseudonym: string;
  specialtyDomain: string;
  specimenId?: string;
  specimenLabel?: string;
  blockId?: string;
  blockLabel?: string;
  slideId?: string;
  slideLabel?: string;
  stainName?: string;
  imageAssetId?: string;
  imagePath?: string;
  imageFilename?: string;
  calibration?: Record<string, any>;
  isSynthetic?: boolean;
}
