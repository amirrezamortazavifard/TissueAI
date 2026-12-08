import { useState, useEffect, useCallback, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { getSessionValue, setSessionValue } from "../../lib/workspaceSession";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  ArrowLeft,
  FileCode2,
  FolderTree,
  Plus,
  Image as ImageIcon,
  Microscope,
  Layers,
  Palette,
  Compass,
  Network,
  Bot,
  FileText,
  FlaskConical,
  History,
  CheckCircle2,
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Sparkles,
  Beaker,
  PenTool,
  Dna,
  ShieldCheck,
  TestTube2,
} from "lucide-react";
import { useNotification } from "../../contexts/NotificationContext";
import { useCaseContextStore } from "../../stores/case-context-store";
import {
  CytologyPanel,
  IhcBiomarkerPanel,
  MolecularAndLabPanel,
  QcAndConsultPanel,
} from "../../components/pathology/CaseSpecialistPanels";
import { defaultExportPath } from "../../lib/exportPath";
import { useAppSettings } from "../../hooks/useAppSettings";
import { buildCaseHtmlReport } from "./caseHtmlReport";
import type {
  AncillaryStatus,
  CaseImageAssetRef,
  CaseStatus,
  PathologyCase,
  ReportDraft,
  ReportStatus,
  Slide,
  Specimen,
  StainCategory,
  SynopticTemplate,
} from "../../types/pathology";

type WorkspaceTab =
  | "specimens"
  | "observations"
  | "ihc"
  | "molecular_lab"
  | "cytology"
  | "qc_consults"
  | "report"
  | "audit";

interface CaseWorkspaceSessionState {
  activeTab: WorkspaceTab;
  specLabel: string;
  specType: string;
  specSite: string;
  showAddSpec: boolean;
  blockLabel: string;
  slideLabel: string;
  stainName: string;
  stainCategory: StainCategory;
  obsCategory: string;
  obsText: string;
  ancName: string;
  ancCategory: string;
  reportDirty: boolean;
  repClinical: string;
  repGross: string;
  repMicro: string;
  repFinal: string;
  repComment: string;
  repPending: string;
  repTemplateId: string;
  repTemplateVer: string;
  synopticFields: Record<string, string>;
}

export default function CaseWorkspacePage() {
  const { caseId } = useParams<{ caseId: string }>();
  const navigate = useNavigate();
  const notif = useNotification();
  const appSettings = useAppSettings((s) => s.settings);
  const setCaseContext = useCaseContextStore((s) => s.setCaseContext);
  const sessionKey = `page:case_workspace:${caseId || "default"}`;
  const initialSession = useRef(
    getSessionValue<Partial<CaseWorkspaceSessionState>>(sessionKey, {})
  ).current;
  const preserveUnsavedDraftRef = useRef(Boolean(initialSession.reportDirty));
  const savedReportSigRef = useRef<string | null>(null);

  const [caseData, setCaseData] = useState<PathologyCase | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(
    () => initialSession.activeTab ?? "specimens"
  );

  // Add Specimen form
  const [specLabel, setSpecLabel] = useState<string>(() => initialSession.specLabel ?? "");
  const [specType, setSpecType] = useState<string>(() => initialSession.specType ?? "Biopsy");
  const [specSite, setSpecSite] = useState<string>(() => initialSession.specSite ?? "");
  const [showAddSpec, setShowAddSpec] = useState<boolean>(
    () => initialSession.showAddSpec ?? false
  );

  // Add Block/Slide inline state
  const [blockLabel, setBlockLabel] = useState<string>(() => initialSession.blockLabel ?? "");
  const [slideLabel, setSlideLabel] = useState<string>(() => initialSession.slideLabel ?? "");
  const [stainName, setStainName] = useState<string>(() => initialSession.stainName ?? "H&E");
  const [stainCategory, setStainCategory] = useState<StainCategory>(
    () => initialSession.stainCategory ?? "he"
  );

  // Observations & Ancillary
  const [obsCategory, setObsCategory] = useState<string>(
    () => initialSession.obsCategory ?? "Microscopic"
  );
  const [obsText, setObsText] = useState<string>(() => initialSession.obsText ?? "");
  const [ancName, setAncName] = useState<string>(() => initialSession.ancName ?? "");
  const [ancCategory, setAncCategory] = useState<string>(
    () => initialSession.ancCategory ?? "IHC"
  );

  // Report Draft state
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [repClinical, setRepClinical] = useState<string>(
    () => initialSession.repClinical ?? ""
  );
  const [repGross, setRepGross] = useState<string>(() => initialSession.repGross ?? "");
  const [repMicro, setRepMicro] = useState<string>(() => initialSession.repMicro ?? "");
  const [repFinal, setRepFinal] = useState<string>(() => initialSession.repFinal ?? "");
  const [repComment, setRepComment] = useState<string>(() => initialSession.repComment ?? "");
  const [repPending, setRepPending] = useState<string>(() => initialSession.repPending ?? "");
  const [repTemplateId, setRepTemplateId] = useState<string>(
    () => initialSession.repTemplateId ?? "generic-surgical-biopsy"
  );
  const [repTemplateVer, setRepTemplateVer] = useState<string>(
    () => initialSession.repTemplateVer ?? "1.0.0"
  );
  const [synopticTemplates, setSynopticTemplates] = useState<SynopticTemplate[]>([]);
  const [synopticFields, setSynopticFields] = useState<Record<string, string>>(
    () => initialSession.synopticFields ?? {}
  );
  const [signOutModalOpen, setSignOutModalOpen] = useState(false);
  const [signOutActor, setSignOutActor] = useState("");
  const [signOutConfirmed, setSignOutConfirmed] = useState(false);

  const syncDraftFields = (draft: ReportDraft | undefined, c: PathologyCase, force = false) => {
    const baselineSig = JSON.stringify({
      repTemplateId: draft?.template_id ?? "generic-surgical-biopsy",
      repTemplateVer: draft?.template_version ?? "1.0.0",
      repClinical: draft?.clinical_info ?? (c.clinical_history || ""),
      repGross: draft?.gross_description ?? "",
      repMicro: draft?.microscopic_description ?? "",
      repFinal: draft?.final_diagnosis ?? "",
      repComment: draft?.comment ?? "",
      repPending: draft?.pending_studies ?? "",
      synopticFields: draft?.synoptic_fields ?? {},
    });
    savedReportSigRef.current = baselineSig;
    if (!force && preserveUnsavedDraftRef.current) {
      if (draft) setActiveDraftId(draft.id);
      preserveUnsavedDraftRef.current = false;
      return;
    }
    if (draft) {
      setActiveDraftId(draft.id);
      setRepTemplateId(draft.template_id);
      setRepTemplateVer(draft.template_version);
      setRepClinical(draft.clinical_info);
      setRepGross(draft.gross_description);
      setRepMicro(draft.microscopic_description);
      setRepFinal(draft.final_diagnosis);
      setRepComment(draft.comment);
      setRepPending(draft.pending_studies);
      setSynopticFields(draft.synoptic_fields || {});
    } else {
      setActiveDraftId(null);
      setRepClinical(c.clinical_history || "");
      setRepGross("");
      setRepMicro("");
      setRepFinal("");
      setRepComment("");
      setRepPending("");
      setSynopticFields({});
    }
  };

  // Continuously checkpoint CaseWorkspace form drafts & active tab
  useEffect(() => {
    const curSig = JSON.stringify({
      repTemplateId,
      repTemplateVer,
      repClinical,
      repGross,
      repMicro,
      repFinal,
      repComment,
      repPending,
      synopticFields,
    });
    const reportDirty =
      savedReportSigRef.current !== null && curSig !== savedReportSigRef.current;

    setSessionValue<CaseWorkspaceSessionState>(sessionKey, {
      activeTab,
      specLabel,
      specType,
      specSite,
      showAddSpec,
      blockLabel,
      slideLabel,
      stainName,
      stainCategory,
      obsCategory,
      obsText,
      ancName,
      ancCategory,
      reportDirty,
      repClinical,
      repGross,
      repMicro,
      repFinal,
      repComment,
      repPending,
      repTemplateId,
      repTemplateVer,
      synopticFields,
    });
  }, [
    sessionKey,
    activeTab,
    specLabel,
    specType,
    specSite,
    showAddSpec,
    blockLabel,
    slideLabel,
    stainName,
    stainCategory,
    obsCategory,
    obsText,
    ancName,
    ancCategory,
    repClinical,
    repGross,
    repMicro,
    repFinal,
    repComment,
    repPending,
    repTemplateId,
    repTemplateVer,
    synopticFields,
  ]);

  const loadCase = useCallback(async () => {
    if (!caseId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await invoke<PathologyCase>("case_get", { caseId });
      setCaseData(data);
      syncDraftFields(data.report_drafts[0], data);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, [caseId]);

  useEffect(() => {
    loadCase();
    invoke<SynopticTemplate[]>("pathology_get_synoptic_templates")
      .then((list) => setSynopticTemplates(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, [loadCase]);

  const openInModule = (
    route: string,
    specimen?: Specimen,
    blockId?: string,
    blockLabel?: string,
    slide?: Slide,
    asset?: CaseImageAssetRef
  ) => {
    if (!caseData) return;
    setCaseContext({
      caseId: caseData.id,
      accessionNumber: caseData.accession_number,
      caseTitle: caseData.title,
      patientPseudonym: caseData.patient.pseudonym_id,
      specialtyDomain: caseData.specialty_domain,
      specimenId: specimen?.id,
      specimenLabel: specimen?.specimen_label,
      blockId,
      blockLabel,
      slideId: slide?.id,
      slideLabel: slide?.slide_label,
      stainName: slide?.stain.stain_name,
      imageAssetId: asset?.id,
      imagePath: asset?.original_path,
      imageFilename: asset?.filename,
      calibration: asset?.calibration,
      isSynthetic: caseData.is_synthetic,
    });
    navigate(route);
  };

  const handleStatusChange = async (status: CaseStatus) => {
    if (!caseData) return;
    try {
      const updated = await invoke<PathologyCase>("case_update_meta", {
        caseId: caseData.id,
        status,
      });
      setCaseData(updated);
      notif.success("Case status updated");
    } catch (e) {
      notif.error(String(e));
    }
  };

  const handleToggleArchive = async () => {
    if (!caseData) return;
    try {
      const updated = await invoke<PathologyCase>("case_archive", {
        caseId: caseData.id,
        archived: !caseData.is_archived,
      });
      setCaseData(updated);
      notif.info(updated.is_archived ? "Case archived (non-destructive)" : "Case restored");
    } catch (e) {
      notif.error(String(e));
    }
  };

  const handleAddSpecimen = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!caseData || !specLabel.trim() || !specSite.trim()) return;
    try {
      const updated = await invoke<PathologyCase>("case_add_specimen", {
        caseId: caseData.id,
        specimenLabel: specLabel,
        specimenType: specType,
        anatomicSite: specSite,
      });
      setCaseData(updated);
      setSpecLabel("");
      setSpecSite("");
      setShowAddSpec(false);
      notif.success("Specimen added");
    } catch (err) {
      notif.error(String(err));
    }
  };

  const handleAddBlock = async (specimenId: string, partId: string) => {
    if (!caseData) return;
    const label = blockLabel.trim() || `B${Date.now().toString().slice(-3)}`;
    try {
      const updated = await invoke<PathologyCase>("case_add_block", {
        caseId: caseData.id,
        specimenId,
        partId,
        blockLabel: label,
        fixative: "10% NBF",
      });
      setCaseData(updated);
      setBlockLabel("");
      notif.success(`Added block ${label}`);
    } catch (err) {
      notif.error(String(err));
    }
  };

  const handleAddSlide = async (specimenId: string, partId: string, blockId: string) => {
    if (!caseData) return;
    const label = slideLabel.trim() || `S${Date.now().toString().slice(-3)}`;
    try {
      const updated = await invoke<PathologyCase>("case_add_slide", {
        caseId: caseData.id,
        specimenId,
        partId,
        blockId,
        slideLabel: label,
        stain: {
          stain_name: stainName.trim() || "H&E",
          stain_category: stainCategory,
          antibody_clone: null,
          control_status: null,
        },
      });
      setCaseData(updated);
      setSlideLabel("");
      notif.success(`Added slide ${label}`);
    } catch (err) {
      notif.error(String(err));
    }
  };

  const handleAttachImage = async (slideId: string) => {
    if (!caseData) return;
    const selected = await open({
      multiple: false,
      title: "Attach Slide / Pathology Image Reference",
      filters: [
        {
          name: "Pathology & Microscopy Images",
          extensions: ["svs", "ndpi", "mrxs", "tif", "tiff", "png", "jpg", "jpeg", "bmp", "webp"],
        },
      ],
    });
    const filePath = Array.isArray(selected) ? selected[0] : selected;
    if (!filePath) return;

    try {
      const updated = await invoke<PathologyCase>("case_attach_image_ref", {
        caseId: caseData.id,
        slideId,
        filePath,
      });
      setCaseData(updated);
      notif.success("Image linked by reference (no buffer duplicated)");
    } catch (err) {
      notif.error(String(err));
    }
  };

  const handleAddObservation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!caseData || !obsText.trim()) return;
    try {
      const updated = await invoke<PathologyCase>("case_add_observation", {
        caseId: caseData.id,
        category: obsCategory,
        text: obsText,
      });
      setCaseData(updated);
      setObsText("");
      notif.success("Observation recorded");
    } catch (err) {
      notif.error(String(err));
    }
  };

  const handleAddAncillary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!caseData || !ancName.trim()) return;
    try {
      const updated = await invoke<PathologyCase>("case_add_ancillary_test", {
        caseId: caseData.id,
        testName: ancName,
        category: ancCategory,
      });
      setCaseData(updated);
      setAncName("");
      notif.success("Ancillary study request recorded");
    } catch (err) {
      notif.error(String(err));
    }
  };

  const handleUpdateAncillary = async (testId: string, status: AncillaryStatus) => {
    if (!caseData) return;
    try {
      const updated = await invoke<PathologyCase>("case_update_ancillary_status", {
        caseId: caseData.id,
        testId,
        status,
      });
      setCaseData(updated);
    } catch (err) {
      notif.error(String(err));
    }
  };

  const handleSaveReportDraft = async () => {
    if (!caseData) return;
    try {
      const updated = await invoke<PathologyCase>("case_save_report_draft", {
        caseId: caseData.id,
        draftId: activeDraftId,
        templateId: repTemplateId,
        templateVersion: repTemplateVer,
        clinicalInfo: repClinical,
        grossDescription: repGross,
        microscopicDescription: repMicro,
        finalDiagnosis: repFinal,
        comment: repComment,
        pendingStudies: repPending,
        aiAssistedSections: [],
        synopticFields,
      });
      setCaseData(updated);
      syncDraftFields(updated.report_drafts[0], updated, true);
      notif.success("Report draft saved with version snapshot");
    } catch (err) {
      notif.error(String(err));
    }
  };

  const handleTransitionReport = async (nextStatus: ReportStatus, humanConfirmed: boolean) => {
    if (!caseData || !activeDraftId) {
      notif.error("Save the report draft first before changing its status.");
      return;
    }
    try {
      const updated = await invoke<PathologyCase>("case_transition_report_status", {
        caseId: caseData.id,
        draftId: activeDraftId,
        nextStatus,
        humanConfirmed,
        actor: signOutActor.trim() || "Pathologist",
      });
      setCaseData(updated);
      syncDraftFields(updated.report_drafts[0], updated, true);
      setSignOutModalOpen(false);
      setSignOutConfirmed(false);
      notif.success(`Report status updated to ${nextStatus}`);
    } catch (err) {
      notif.error(String(err));
    }
  };

  const handleExportHtmlDossier = async () => {
    if (!caseData) return;
    try {
      const outPath = await save({
        defaultPath: defaultExportPath(
          appSettings.reports_dir,
          `${caseData.accession_number}_case_dossier.html`
        ),
        filters: [{ name: "Interactive HTML Dossier", extensions: ["html", "htm"] }],
      });
      if (!outPath) return;
      const html = buildCaseHtmlReport(caseData, synopticTemplates);
      await invoke("write_text_file", { path: outPath, content: html });
      notif.success("Interactive Case HTML Dossier saved.");
    } catch (err) {
      notif.error(`HTML Dossier export failed: ${String(err)}`);
    }
  };

  if (loading) {
    return <div className="p-8 text-xs text-[#8998AE]">Loading case workspace...</div>;
  }

  if (error || !caseData) {
    return (
      <div className="p-8 space-y-3">
        <div className="p-4 rounded-xl bg-[#F16B75]/10 border border-[#F16B75]/30 text-xs text-[#F16B75] flex items-center gap-2">
          <AlertTriangle size={16} />
          <span>{error || "Case not found"}</span>
        </div>
        <button
          type="button"
          onClick={() => navigate("/worklist")}
          className="px-3 py-1.5 rounded-xl text-xs bg-white/[0.06] text-[#E8EEF8]"
        >
          Back to Worklist
        </button>
      </div>
    );
  }

  const currentDraft = caseData.report_drafts[0];

  return (
    <div className="h-full w-full overflow-y-auto p-6 space-y-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate("/worklist")}
              className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[#8998AE] hover:text-white"
              title="Back to Worklist"
            >
              <ArrowLeft size={15} />
            </button>
            <span className="font-mono text-sm font-bold text-[#32D5E8]">
              {caseData.accession_number}
            </span>
            {caseData.is_synthetic && (
              <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#F5B942]/15 text-[#F5B942] border border-[#F5B942]/30">
                SYNTHETIC DEMO
              </span>
            )}
            <span className="px-2 py-0.5 rounded-full text-[10px] bg-white/[0.06] text-[#8998AE]">
              {caseData.specialty_domain}
            </span>
            <span className="text-xs text-[#8998AE]">
              Patient Ref: <strong className="text-[#E8EEF8]">{caseData.patient.pseudonym_id}</strong>
            </span>
          </div>
          <h1 className="text-xl font-bold text-[#E8EEF8]">{caseData.title}</h1>
          {caseData.clinical_history && (
            <p className="text-xs text-[#8998AE] max-w-3xl">
              Clinical History: {caseData.clinical_history}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={caseData.status}
            onChange={(e) => handleStatusChange(e.target.value as CaseStatus)}
            className="px-3 py-1.5 rounded-xl text-xs bg-[#101827] border border-white/[0.1] text-[#E8EEF8] outline-none"
          >
            <option value="received">Received</option>
            <option value="in_review">In Review</option>
            <option value="awaiting_tests">Awaiting Tests</option>
            <option value="draft_report">Draft Report</option>
            <option value="ready_for_sign_out">Ready for Sign-out</option>
            <option value="signed_out">Signed Out</option>
            <option value="amended">Amended</option>
          </select>

          <button
            type="button"
            onClick={handleExportHtmlDossier}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#32D5E8]/15 text-[#32D5E8] border border-[#32D5E8]/30 hover:bg-[#32D5E8]/25 transition-colors"
            title="Export Interactive HTML Clinical/Research Case Dossier"
          >
            <FileCode2 size={14} />
            HTML Dossier
          </button>

          <button
            type="button"
            onClick={() => openInModule("/agent-workspace")}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#A78BFA]/15 text-[#A78BFA] border border-[#A78BFA]/30 hover:bg-[#A78BFA]/25 transition-colors"
          >
            <Bot size={14} />
            Ask Pathology Copilot
          </button>

          <button
            type="button"
            onClick={handleToggleArchive}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs bg-white/[0.05] hover:bg-white/[0.1] text-[#8998AE] hover:text-white"
          >
            {caseData.is_archived ? <ArchiveRestore size={14} /> : <Archive size={14} />}
            {caseData.is_archived ? "Restore" : "Archive"}
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1.5 rounded-2xl bg-[#0B1220] border border-white/[0.07]">
        {[
          { id: "specimens", label: `Specimens & Slides (${caseData.specimens.length})`, icon: <FolderTree size={14} /> },
          { id: "observations", label: `Observations & Ancillary (${caseData.observations.length + caseData.ancillary_tests.length})`, icon: <FlaskConical size={14} /> },
          { id: "ihc", label: `IHC & Biomarkers (${(caseData.ihc_assessments || []).length})`, icon: <TestTube2 size={14} /> },
          { id: "molecular_lab", label: `Molecular & Lab (${(caseData.molecular_results || []).length + (caseData.clinical_lab_results || []).length})`, icon: <Dna size={14} /> },
          { id: "cytology", label: `Cytology (${(caseData.cytology_assessments || []).length})`, icon: <Microscope size={14} /> },
          { id: "qc_consults", label: `AI QC, Consults & FHIR`, icon: <ShieldCheck size={14} /> },
          { id: "report", label: "Report Draft", icon: <FileText size={14} /> },
          { id: "audit", label: `Audit Trail (${caseData.audit_events.length})`, icon: <History size={14} /> },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id as WorkspaceTab)}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-medium transition-colors ${
              activeTab === t.id
                ? "bg-[#32D5E8]/15 text-[#32D5E8] border border-[#32D5E8]/35"
                : "text-[#8998AE] hover:text-[#E8EEF8] border border-transparent"
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Specimens & Slides */}
      {activeTab === "specimens" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#E8EEF8]">
              Specimen → Part → Block → Slide → Image Hierarchy
            </h2>
            <button
              type="button"
              onClick={() => setShowAddSpec((v) => !v)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#32D5E8] text-[#080D18]"
            >
              <Plus size={14} />
              Add Specimen
            </button>
          </div>

          {showAddSpec && (
            <form
              onSubmit={handleAddSpecimen}
              className="p-4 rounded-2xl bg-[#101827] border border-[#32D5E8]/30 grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
            >
              <div>
                <label className="block text-[11px] text-[#8998AE] mb-1">Specimen Label *</label>
                <input
                  required
                  value={specLabel}
                  onChange={(e) => setSpecLabel(e.target.value)}
                  placeholder="e.g. A"
                  className="w-full px-3 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#8998AE] mb-1">Specimen Type</label>
                <input
                  value={specType}
                  onChange={(e) => setSpecType(e.target.value)}
                  placeholder="Biopsy / Resection / FNA"
                  className="w-full px-3 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#8998AE] mb-1">Anatomic Site *</label>
                <input
                  required
                  value={specSite}
                  onChange={(e) => setSpecSite(e.target.value)}
                  placeholder="e.g. Sigmoid colon"
                  className="w-full px-3 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-xl text-xs font-semibold bg-[#32D5E8] text-[#080D18]"
              >
                Save Specimen
              </button>
            </form>
          )}

          {caseData.specimens.length === 0 ? (
            <div className="p-10 rounded-2xl bg-[#101827]/70 border border-white/[0.07] text-center text-xs text-[#8998AE]">
              No specimens recorded yet. Click <strong>Add Specimen</strong> to build the specimen
              hierarchy and attach slides by reference.
            </div>
          ) : (
            caseData.specimens.map((spec) => (
              <div
                key={spec.id}
                className="p-4 rounded-2xl bg-[#101827] border border-white/[0.08] space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-bold text-[#E8EEF8]">
                    Specimen {spec.specimen_label} — {spec.specimen_type}
                  </div>
                  <div className="text-xs text-[#8998AE]">
                    {spec.parts[0]?.anatomic_site}
                  </div>
                </div>

                {spec.parts.map((part) => (
                  <div key={part.id} className="pl-3 border-l-2 border-[#32D5E8]/30 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#32D5E8]">
                        {part.part_label} ({part.anatomic_site})
                      </span>
                      <div className="flex items-center gap-1.5">
                        <input
                          value={blockLabel}
                          onChange={(e) => setBlockLabel(e.target.value)}
                          placeholder="Block label (e.g. A1)"
                          className="px-2.5 py-1 rounded-lg text-[11px] bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8] w-36"
                        />
                        <button
                          type="button"
                          onClick={() => handleAddBlock(spec.id, part.id)}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-white/[0.06] hover:bg-white/[0.12] text-[#E8EEF8]"
                        >
                          + Block
                        </button>
                      </div>
                    </div>

                    {part.blocks.map((block) => (
                      <div
                        key={block.id}
                        className="p-3 rounded-xl bg-[#0B1220] border border-white/[0.06] space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-mono font-semibold text-[#E8EEF8]">
                            Block {block.block_label}
                            {block.fixative ? ` (${block.fixative})` : ""}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <input
                              value={slideLabel}
                              onChange={(e) => setSlideLabel(e.target.value)}
                              placeholder="Slide (e.g. A1-1)"
                              className="px-2 py-1 rounded-lg text-[11px] bg-[#101827] border border-white/[0.1] text-[#E8EEF8] w-28"
                            />
                            <input
                              value={stainName}
                              onChange={(e) => setStainName(e.target.value)}
                              placeholder="Stain (H&E)"
                              className="px-2 py-1 rounded-lg text-[11px] bg-[#101827] border border-white/[0.1] text-[#E8EEF8] w-24"
                            />
                            <select
                              value={stainCategory}
                              onChange={(e) => setStainCategory(e.target.value as StainCategory)}
                              className="px-2 py-1 rounded-lg text-[11px] bg-[#101827] border border-white/[0.1] text-[#E8EEF8]"
                            >
                              <option value="he">H&E</option>
                              <option value="ihc">IHC</option>
                              <option value="special_stain">Special Stain</option>
                              <option value="if">IF</option>
                              <option value="ish">ISH</option>
                              <option value="cytology">Cytology</option>
                              <option value="other">Other</option>
                            </select>
                            <button
                              type="button"
                              onClick={() => handleAddSlide(spec.id, part.id, block.id)}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[#32D5E8]/15 text-[#32D5E8] hover:bg-[#32D5E8]/25"
                            >
                              + Slide
                            </button>
                          </div>
                        </div>

                        {block.slides.map((slide) => (
                          <div
                            key={slide.id}
                            className="p-3 rounded-xl bg-[#101827]/80 border border-white/[0.06] space-y-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 text-xs">
                                <span className="font-semibold text-[#E8EEF8]">
                                  Slide {slide.slide_label}
                                </span>
                                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#A78BFA]/15 text-[#A78BFA]">
                                  {slide.stain.stain_name}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleAttachImage(slide.id)}
                                className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-white/[0.06] hover:bg-white/[0.12] text-[#E8EEF8]"
                              >
                                <ImageIcon size={12} />
                                Attach Image Ref
                              </button>
                            </div>

                            {slide.image_assets.length === 0 ? (
                              <div className="text-[11px] text-[#607085]">
                                No image asset linked yet.
                              </div>
                            ) : (
                              slide.image_assets.map((asset) => (
                                <div
                                  key={asset.id}
                                  className="p-2.5 rounded-lg bg-[#080D18] border border-white/[0.06] flex flex-wrap items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <div className="text-xs font-mono text-[#E8EEF8] truncate">
                                      {asset.filename}
                                    </div>
                                    <div className="text-[10px] text-[#607085] truncate">
                                      {asset.original_path} • {asset.format.toUpperCase()}
                                      {asset.is_pyramidal ? " • Pyramidal" : ""}
                                    </div>
                                  </div>
                                  <div className="flex flex-wrap gap-1">
                                    {[
                                      { label: "Agent / WSI", route: "/agent-workspace", icon: <Bot size={11} /> },
                                      { label: "Detection", route: "/detection", icon: <Microscope size={11} /> },
                                      { label: "Segmentation", route: "/segmentation", icon: <Layers size={11} /> },
                                      { label: "Color / Stain", route: "/color-analysis", icon: <Palette size={11} /> },
                                      { label: "Editor", route: "/editor", icon: <PenTool size={11} /> },
                                      { label: "Morphometry", route: "/morphometry", icon: <Network size={11} /> },
                                      { label: "Spatial", route: "/spatial-analysis", icon: <Compass size={11} /> },
                                      { label: "Batch", route: "/multi-slide", icon: <Beaker size={11} /> },
                                    ].map((m) => (
                                      <button
                                        key={m.route}
                                        type="button"
                                        onClick={() =>
                                          openInModule(
                                            m.route,
                                            spec,
                                            block.id,
                                            block.block_label,
                                            slide,
                                            asset
                                          )
                                        }
                                        className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium bg-white/[0.05] hover:bg-[#32D5E8]/20 hover:text-[#32D5E8] text-[#8998AE] transition-colors"
                                      >
                                        {m.icon}
                                        {m.label}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 2: Observations & Ancillary */}
      {activeTab === "observations" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Observations */}
          <div className="p-4 rounded-2xl bg-[#101827] border border-white/[0.08] space-y-4">
            <h2 className="text-sm font-bold text-[#E8EEF8]">Pathologist Observations</h2>
            <form onSubmit={handleAddObservation} className="space-y-2">
              <div className="flex gap-2">
                <select
                  value={obsCategory}
                  onChange={(e) => setObsCategory(e.target.value)}
                  className="px-2.5 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
                >
                  <option value="Microscopic">Microscopic</option>
                  <option value="Gross">Gross</option>
                  <option value="Cytology">Cytology</option>
                  <option value="Correlation">Clinical Correlation</option>
                </select>
                <input
                  value={obsText}
                  onChange={(e) => setObsText(e.target.value)}
                  placeholder="Enter verified observation..."
                  className="flex-1 px-3 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#32D5E8] text-[#080D18]"
                >
                  Add
                </button>
              </div>
            </form>
            <div className="space-y-2 max-h-[360px] overflow-y-auto">
              {caseData.observations.length === 0 ? (
                <div className="text-xs text-[#607085]">No observations recorded.</div>
              ) : (
                caseData.observations.map((o) => (
                  <div
                    key={o.id}
                    className="p-3 rounded-xl bg-[#0B1220] border border-white/[0.06] space-y-1"
                  >
                    <div className="flex items-center justify-between text-[10px] text-[#8998AE]">
                      <span className="font-semibold text-[#32D5E8]">{o.category}</span>
                      <span>
                        {o.author} • {o.source_type} • {new Date(o.created_at).toLocaleString()}
                      </span>
                    </div>
                    <div className="text-xs text-[#E8EEF8]">{o.text}</div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Ancillary Tests */}
          <div className="p-4 rounded-2xl bg-[#101827] border border-white/[0.08] space-y-4">
            <h2 className="text-sm font-bold text-[#E8EEF8]">Ancillary Studies & Stains</h2>
            <form onSubmit={handleAddAncillary} className="flex gap-2">
              <select
                value={ancCategory}
                onChange={(e) => setAncCategory(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
              >
                <option value="IHC">IHC</option>
                <option value="Special Stain">Special Stain</option>
                <option value="FISH/ISH">FISH/ISH</option>
                <option value="Molecular">Molecular</option>
              </select>
              <input
                value={ancName}
                onChange={(e) => setAncName(e.target.value)}
                placeholder="e.g. Ki-67, PAS, BRAF V600E..."
                className="flex-1 px-3 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#32D5E8] text-[#080D18]"
              >
                Record
              </button>
            </form>
            <div className="space-y-2 max-h-[360px] overflow-y-auto">
              {caseData.ancillary_tests.length === 0 ? (
                <div className="text-xs text-[#607085]">No ancillary tests tracked.</div>
              ) : (
                caseData.ancillary_tests.map((t) => (
                  <div
                    key={t.id}
                    className="p-3 rounded-xl bg-[#0B1220] border border-white/[0.06] flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="text-xs font-semibold text-[#E8EEF8]">
                        {t.test_name}{" "}
                        <span className="text-[10px] font-mono text-[#8998AE]">({t.category})</span>
                      </div>
                      <div className="text-[10px] text-[#607085]">
                        Updated {new Date(t.updated_at).toLocaleString()}
                      </div>
                    </div>
                    <select
                      value={t.status}
                      onChange={(e) =>
                        handleUpdateAncillary(t.id, e.target.value as AncillaryStatus)
                      }
                      className="px-2 py-1 rounded-lg text-[11px] bg-[#101827] border border-white/[0.1] text-[#E8EEF8]"
                    >
                      <option value="requested">Requested</option>
                      <option value="ordered">Ordered</option>
                      <option value="received">Received</option>
                      <option value="reviewed">Reviewed</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2B: IHC & Biomarkers (Phase 3) */}
      {activeTab === "ihc" && (
        <IhcBiomarkerPanel caseData={caseData} onCaseUpdated={setCaseData} />
      )}

      {/* TAB 2C: Molecular & Clinical Lab (Phase 5/6) */}
      {activeTab === "molecular_lab" && (
        <MolecularAndLabPanel caseData={caseData} onCaseUpdated={setCaseData} />
      )}

      {/* TAB 2D: Cytology (Phase 5) */}
      {activeTab === "cytology" && (
        <CytologyPanel caseData={caseData} onCaseUpdated={setCaseData} />
      )}

      {/* TAB 2E: AI QC, Consults & Interop Exports (Phase 2 & 6) */}
      {activeTab === "qc_consults" && (
        <QcAndConsultPanel caseData={caseData} onCaseUpdated={setCaseData} />
      )}

      {/* TAB 3: Report Draft */}
      {activeTab === "report" && (
        <div className="p-5 rounded-2xl bg-[#101827] border border-white/[0.08] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[#E8EEF8]">
                Pathology Report Draft (Research / Educational Template)
              </h2>
              <p className="text-[11px] text-[#8998AE]">
                Template:{" "}
                <select
                  value={repTemplateId}
                  onChange={(e) => {
                    const tpl = synopticTemplates.find((t) => t.template_id === e.target.value);
                    setRepTemplateId(e.target.value);
                    if (tpl) setRepTemplateVer(tpl.version);
                  }}
                  className="px-2 py-0.5 rounded bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8] text-[11px] mx-1"
                >
                  {synopticTemplates.length === 0 ? (
                    <option value={repTemplateId}>{repTemplateId}</option>
                  ) : (
                    synopticTemplates.map((t) => (
                      <option key={t.template_id} value={t.template_id}>
                        {t.name} (v{t.version})
                      </option>
                    ))
                  )}
                </select>
                • Status:{" "}
                <strong className="text-[#32D5E8]">
                  {currentDraft?.status || "unsaved_draft"}
                </strong>
                {currentDraft?.signed_out_by &&
                  ` • Signed out by ${currentDraft.signed_out_by} at ${new Date(
                    currentDraft.signed_out_at || ""
                  ).toLocaleString()}`}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleSaveReportDraft}
                className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-[#32D5E8] text-[#080D18]"
              >
                Save Draft Version
              </button>
              <button
                type="button"
                onClick={handleExportHtmlDossier}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/[0.06] text-[#32D5E8] border border-[#32D5E8]/30"
              >
                <FileCode2 size={13} /> Export HTML Dossier
              </button>
              {activeDraftId && currentDraft?.status !== "signed_out" && (
                <>
                  <button
                    type="button"
                    onClick={() => handleTransitionReport("in_review", false)}
                    className="px-3 py-1.5 rounded-xl text-xs bg-white/[0.06] text-[#E8EEF8]"
                  >
                    Mark In Review
                  </button>
                  <button
                    type="button"
                    onClick={() => setSignOutModalOpen(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#20C997]/20 text-[#20C997] border border-[#20C997]/35"
                  >
                    <CheckCircle2 size={13} />
                    Sign Out (Human Confirmation)
                  </button>
                </>
              )}
            </div>
          </div>

          {currentDraft && currentDraft.ai_assisted_sections.length > 0 && (
            <div className="p-2.5 rounded-xl bg-[#A78BFA]/10 border border-[#A78BFA]/30 text-[11px] text-[#A78BFA] flex items-center gap-2">
              <Sparkles size={13} />
              <span>
                AI-assisted sections require pathologist verification:{" "}
                {currentDraft.ai_assisted_sections.join(", ")}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(() => {
              const activeTpl = synopticTemplates.find((t) => t.template_id === repTemplateId);
              if (!activeTpl || activeTpl.fields.length === 0) return null;
              return (
                <div className="md:col-span-2 p-3.5 rounded-xl bg-[#0B1220] border border-[#32D5E8]/25 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#32D5E8]">
                      Synoptic Fields — {activeTpl.name}
                    </span>
                    <span className="text-[10px] text-[#607085]">{activeTpl.source_note}</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {activeTpl.fields.map((f) => (
                      <div key={f.key}>
                        <label className="block text-[11px] text-[#8998AE] mb-1">
                          {f.label}
                          {f.required ? " *" : ""}
                        </label>
                        {f.field_type === "select" ? (
                          <select
                            value={synopticFields[f.key] || ""}
                            onChange={(e) =>
                              setSynopticFields({ ...synopticFields, [f.key]: e.target.value })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-[#101827] border border-white/[0.1] text-[#E8EEF8]"
                          >
                            <option value="">Select...</option>
                            {f.options.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            value={synopticFields[f.key] || ""}
                            onChange={(e) =>
                              setSynopticFields({ ...synopticFields, [f.key]: e.target.value })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-[#101827] border border-white/[0.1] text-[#E8EEF8]"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}
            <div>
              <label className="block text-[11px] text-[#8998AE] mb-1">
                Clinical Information (only entered/imported)
              </label>
              <textarea
                rows={3}
                value={repClinical}
                onChange={(e) => setRepClinical(e.target.value)}
                className="w-full p-2.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#8998AE] mb-1">Gross Description</label>
              <textarea
                rows={3}
                value={repGross}
                onChange={(e) => setRepGross(e.target.value)}
                className="w-full p-2.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#8998AE] mb-1">
                Microscopic Description
              </label>
              <textarea
                rows={4}
                value={repMicro}
                onChange={(e) => setRepMicro(e.target.value)}
                className="w-full p-2.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#8998AE] mb-1">
                Final Diagnosis Draft
              </label>
              <textarea
                rows={4}
                value={repFinal}
                onChange={(e) => setRepFinal(e.target.value)}
                className="w-full p-2.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#8998AE] mb-1">Comment</label>
              <textarea
                rows={2}
                value={repComment}
                onChange={(e) => setRepComment(e.target.value)}
                className="w-full p-2.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#8998AE] mb-1">
                Ancillary Tests / Pending Studies
              </label>
              <textarea
                rows={2}
                value={repPending}
                onChange={(e) => setRepPending(e.target.value)}
                className="w-full p-2.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
              />
            </div>
          </div>

          {currentDraft && currentDraft.versions.length > 0 && (
            <div className="pt-3 border-t border-white/[0.07]">
              <div className="text-xs font-semibold text-[#8998AE] mb-2">
                Report Version History ({currentDraft.versions.length})
              </div>
              <div className="space-y-1 max-h-40 overflow-y-auto">
                {currentDraft.versions.map((v) => (
                  <div
                    key={v.version_number}
                    className="flex items-center justify-between text-[11px] px-3 py-1.5 rounded-lg bg-[#0B1220] text-[#8998AE]"
                  >
                    <span>
                      v{v.version_number} • <strong className="text-[#E8EEF8]">{v.status}</strong> by{" "}
                      {v.saved_by}
                    </span>
                    <span className="font-mono">{new Date(v.saved_at).toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: Audit Trail */}
      {activeTab === "audit" && (
        <div className="p-4 rounded-2xl bg-[#101827] border border-white/[0.08] space-y-2">
          <h2 className="text-sm font-bold text-[#E8EEF8] mb-3">Case Audit & Provenance Log</h2>
          {caseData.audit_events.map((ev) => (
            <div
              key={ev.id}
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#0B1220] border border-white/[0.05] text-xs"
            >
              <div>
                <span className="font-mono text-[#32D5E8] mr-2">{ev.action}</span>
                <span className="text-[#E8EEF8]">{ev.details}</span>
              </div>
              <div className="text-[10px] font-mono text-[#607085]">
                {ev.actor} ({ev.source_type}) • {new Date(ev.timestamp).toLocaleString()}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Explicit Human Sign-Out Confirmation Modal */}
      {signOutModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
          onClick={() => setSignOutModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#0B1220] border border-[#20C997]/40 p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-[#E8EEF8]">Confirm Report Sign-Out</h3>
            <p className="text-xs text-[#8998AE]">
              AI tools in TissueAI are research/decision-support only. Signing out requires explicit
              human pathologist review and confirmation.
            </p>
            <div>
              <label className="block text-[11px] text-[#8998AE] mb-1">
                Signing Pathologist Name *
              </label>
              <input
                value={signOutActor}
                onChange={(e) => setSignOutActor(e.target.value)}
                placeholder="e.g. Dr. Jane Doe, MD"
                className="w-full px-3 py-2 rounded-xl text-xs bg-[#101827] border border-white/[0.1] text-[#E8EEF8]"
              />
            </div>
            <label className="flex items-start gap-2 text-xs text-[#E8EEF8] cursor-pointer">
              <input
                type="checkbox"
                checked={signOutConfirmed}
                onChange={(e) => setSignOutConfirmed(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                I confirm I have personally reviewed the slides, observations, and final diagnosis
                draft.
              </span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSignOutModalOpen(false)}
                className="px-3 py-1.5 rounded-xl text-xs text-[#8998AE]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!signOutConfirmed || !signOutActor.trim()}
                onClick={() => handleTransitionReport("signed_out", true)}
                className="px-4 py-1.5 rounded-xl text-xs font-semibold bg-[#20C997] text-[#080D18] disabled:opacity-40"
              >
                Confirm Sign-Out
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
