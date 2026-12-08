import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import {
  Dna,
  TestTube2,
  ShieldCheck,
  Download,
  CheckCircle2,
  XCircle,
  MessageSquarePlus,
  AlertTriangle,
} from "lucide-react";
import { useNotification } from "../../contexts/NotificationContext";
import { useAppSettings } from "../../hooks/useAppSettings";
import { defaultExportPath } from "../../lib/exportPath";
import { buildCaseHtmlReport } from "../../pages/pathology/caseHtmlReport";
import type { AiOutputQcDecision, PathologyCase } from "../../types/pathology";

interface PanelProps {
  caseData: PathologyCase;
  onCaseUpdated: (updated: PathologyCase) => void;
}

export function IhcBiomarkerPanel({ caseData, onCaseUpdated }: PanelProps) {
  const notif = useNotification();
  const [marker, setMarker] = useState("Ki-67");
  const [organProtocol, setOrganProtocol] = useState("Breast / General");
  const [pixelPct, setPixelPct] = useState("");
  const [posCells, setPosCells] = useState("25");
  const [totCells, setTotCells] = useState("100");
  const [meanOd, setMeanOd] = useState("");
  const [overrideText, setOverrideText] = useState("");
  const [note] = useState("");

  const handleEvaluate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const updated = await invoke<PathologyCase>("case_evaluate_and_save_ihc", {
        caseId: caseData.id,
        marker,
        organProtocol,
        slideId: null,
        pixelPositivePct: pixelPct ? Number(pixelPct) : null,
        positiveCellCount: Number(posCells),
        totalCellCount: Number(totCells),
        meanDabOd: meanOd ? Number(meanOd) : null,
        pathologistOverride: overrideText || null,
        interpretationNote: note || null,
      });
      onCaseUpdated(updated);
      notif.success(`Saved ${marker} IHC assessment (Research Use Only)`);
    } catch (err) {
      notif.error(String(err));
    }
  };

  const list = caseData.ihc_assessments || [];

  return (
    <div className="space-y-4">
      <div className="p-3 rounded-xl bg-[#F5B942]/10 border border-[#F5B942]/30 text-xs text-[#F5B942] flex items-center gap-2">
        <AlertTriangle size={14} className="shrink-0" />
        <span>
          Marker-specific, versioned scoring rules (ER, PR, HER2, Ki-67, PD-L1). Pixel-level DAB
          quantification is kept separate from cell-level counts and pathologist interpretation.
          <strong> Research Use Only — Not Clinically Validated.</strong>
        </span>
      </div>

      <form
        onSubmit={handleEvaluate}
        className="p-4 rounded-2xl bg-[#101827] border border-white/[0.08] grid grid-cols-1 md:grid-cols-3 gap-3"
      >
        <div>
          <label className="block text-[11px] text-[#8998AE] mb-1">Marker</label>
          <select
            value={marker}
            onChange={(e) => setMarker(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          >
            <option value="Ki-67">Ki-67</option>
            <option value="ER">ER (Estrogen Receptor)</option>
            <option value="PR">PR (Progesterone Receptor)</option>
            <option value="HER2">HER2</option>
            <option value="PD-L1">PD-L1</option>
          </select>
        </div>
        <div>
          <label className="block text-[11px] text-[#8998AE] mb-1">Organ / Protocol</label>
          <input
            value={organProtocol}
            onChange={(e) => setOrganProtocol(e.target.value)}
            className="w-full px-3 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          />
        </div>
        <div>
          <label className="block text-[11px] text-[#8998AE] mb-1">
            Pixel-Level DAB+ % (optional)
          </label>
          <input
            type="number"
            step="0.1"
            value={pixelPct}
            onChange={(e) => setPixelPct(e.target.value)}
            placeholder="e.g. 18.4"
            className="w-full px-3 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          />
        </div>
        <div>
          <label className="block text-[11px] text-[#8998AE] mb-1">Positive Cells</label>
          <input
            type="number"
            min="0"
            value={posCells}
            onChange={(e) => setPosCells(e.target.value)}
            className="w-full px-3 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          />
        </div>
        <div>
          <label className="block text-[11px] text-[#8998AE] mb-1">Total Tumor Cells</label>
          <input
            type="number"
            min="1"
            value={totCells}
            onChange={(e) => setTotCells(e.target.value)}
            className="w-full px-3 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          />
        </div>
        <div>
          <label className="block text-[11px] text-[#8998AE] mb-1">Mean Stain OD (optional)</label>
          <input
            type="number"
            step="0.001"
            value={meanOd}
            onChange={(e) => setMeanOd(e.target.value)}
            placeholder="e.g. 0.420"
            className="w-full px-3 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          />
        </div>
        <div className="md:col-span-2">
          <label className="block text-[11px] text-[#8998AE] mb-1">
            Pathologist Override / Interpretation (optional)
          </label>
          <input
            value={overrideText}
            onChange={(e) => setOverrideText(e.target.value)}
            placeholder="Enter pathologist final IHC interpretation if overriding..."
            className="w-full px-3 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          />
        </div>
        <div className="flex items-end">
          <button
            type="submit"
            className="w-full px-4 py-1.5 rounded-xl text-xs font-semibold bg-[#32D5E8] text-[#080D18]"
          >
            Evaluate & Save IHC Rule
          </button>
        </div>
      </form>

      <div className="space-y-2">
        {list.length === 0 ? (
          <div className="p-8 rounded-2xl bg-[#101827]/70 border border-white/[0.07] text-center text-xs text-[#607085]">
            No IHC biomarker assessments recorded for this case.
          </div>
        ) : (
          list.map((item) => (
            <div
              key={item.id}
              className="p-4 rounded-2xl bg-[#101827] border border-white/[0.08] space-y-1.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-[#E8EEF8]">
                  {item.marker} ({item.organ_protocol}) —{" "}
                  <span className="text-[#32D5E8]">{item.computed_score_label}</span>
                </div>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#F5B942]/15 text-[#F5B942]">
                  {item.rule_version} • {item.validation_status}
                </span>
              </div>
              <div className="text-[11px] text-[#8998AE]">
                Cells: {item.positive_cell_count}/{item.total_cell_count}
                {item.pixel_positive_pct != null && ` • Pixel DAB+: ${item.pixel_positive_pct}%`}
                {item.pathologist_override && (
                  <span className="text-[#20C997] ml-2">
                    • Pathologist Override: {item.pathologist_override}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-[#607085]">{item.interpretation_note}</div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function MolecularAndLabPanel({ caseData, onCaseUpdated }: PanelProps) {
  const notif = useNotification();
  // Molecular
  const [assayType, setAssayType] = useState("NGS");
  const [gene, setGene] = useState("");
  const [hgvsC, setHgvsC] = useState("");
  const [hgvsP, setHgvsP] = useState("");
  const [vaf, setVaf] = useState("");
  const [molClass] = useState("Pathogenic / Tier I");
  const [molSource, setMolSource] = useState("External Molecular PDF");

  // Clinical Lab / Hematopathology evidence streams
  const [panel, setPanel] = useState("CBC");
  const [testName, setTestName] = useState("");
  const [val, setVal] = useState("");
  const [unit, setUnit] = useState("");
  const [refRange, setRefRange] = useState("");
  const [flag, setFlag] = useState("");
  const [labSource] = useState("External LIS");

  const handleAddMol = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gene.trim()) return;
    try {
      const updated = await invoke<PathologyCase>("case_add_molecular_result", {
        caseId: caseData.id,
        assayType,
        gene,
        transcript: null,
        hgvsC: hgvsC || null,
        hgvsP: hgvsP || null,
        vafPercent: vaf ? Number(vaf) : null,
        classification: molClass,
        sourceReportName: molSource,
        importedOrManual: "manual",
      });
      onCaseUpdated(updated);
      setGene("");
      setHgvsC("");
      setHgvsP("");
      setVaf("");
      notif.success("Molecular result recorded");
    } catch (err) {
      notif.error(String(err));
    }
  };

  const handleAddLab = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testName.trim() || !val.trim()) return;
    try {
      const updated = await invoke<PathologyCase>("case_add_clinical_lab_result", {
        caseId: caseData.id,
        panel,
        testName,
        value: val,
        unit,
        referenceRange: refRange,
        abnormalFlag: flag || null,
        sourceSystem: labSource,
      });
      onCaseUpdated(updated);
      setTestName("");
      setVal("");
      notif.success("Clinical lab result recorded");
    } catch (err) {
      notif.error(String(err));
    }
  };

  const molList = caseData.molecular_results || [];
  const labList = caseData.clinical_lab_results || [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      {/* Molecular Pathology */}
      <div className="p-4 rounded-2xl bg-[#101827] border border-white/[0.08] space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-[#E8EEF8]">
          <Dna size={16} className="text-[#A78BFA]" />
          Molecular Pathology (NGS / PCR / FISH)
        </div>
        <form onSubmit={handleAddMol} className="grid grid-cols-2 gap-2">
          <select
            value={assayType}
            onChange={(e) => setAssayType(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          >
            <option value="NGS">NGS</option>
            <option value="PCR">PCR</option>
            <option value="FISH">FISH</option>
            <option value="ISH">ISH</option>
          </select>
          <input
            required
            value={gene}
            onChange={(e) => setGene(e.target.value)}
            placeholder="Gene (e.g. BRAF, EGFR)"
            className="px-2.5 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          />
          <input
            value={hgvsC}
            onChange={(e) => setHgvsC(e.target.value)}
            placeholder="HGVS c. (e.g. c.1799T>A)"
            className="px-2.5 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          />
          <input
            value={hgvsP}
            onChange={(e) => setHgvsP(e.target.value)}
            placeholder="HGVS p. (e.g. p.Val600Glu)"
            className="px-2.5 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          />
          <input
            type="number"
            step="0.1"
            value={vaf}
            onChange={(e) => setVaf(e.target.value)}
            placeholder="VAF % (optional)"
            className="px-2.5 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          />
          <input
            value={molSource}
            onChange={(e) => setMolSource(e.target.value)}
            placeholder="Source report name"
            className="px-2.5 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          />
          <button
            type="submit"
            className="col-span-2 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#A78BFA] text-[#080D18]"
          >
            Add Molecular Variant / Assay
          </button>
        </form>
        <div className="space-y-2 max-h-64 overflow-y-auto">
          {molList.map((m) => (
            <div key={m.id} className="p-2.5 rounded-xl bg-[#0B1220] border border-white/[0.06] text-xs">
              <div className="font-bold text-[#E8EEF8]">
                {m.gene} <span className="font-mono text-[#A78BFA]">({m.assay_type})</span>
                {m.vaf_percent != null && <span className="ml-2 text-[#8998AE]">VAF {m.vaf_percent}%</span>}
              </div>
              <div className="text-[11px] font-mono text-[#8998AE]">
                {[m.hgvs_c, m.hgvs_p].filter(Boolean).join(" • ") || m.classification}
              </div>
              <div className="text-[10px] text-[#607085]">
                Source: {m.source_report_name} ({m.imported_or_manual})
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Clinical Lab & Hematopathology Streams */}
      <div className="p-4 rounded-2xl bg-[#101827] border border-white/[0.08] space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-[#E8EEF8]">
          <TestTube2 size={16} className="text-[#20C997]" />
          Clinical Lab & Hematopathology Streams
        </div>
        <form onSubmit={handleAddLab} className="grid grid-cols-2 gap-2">
          <select
            value={panel}
            onChange={(e) => setPanel(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          >
            <option value="CBC">CBC</option>
            <option value="FlowCytometry">Flow Cytometry</option>
            <option value="Cytogenetics">Cytogenetics</option>
            <option value="Chemistry">Chemistry</option>
            <option value="Coagulation">Coagulation</option>
            <option value="Microbiology">Microbiology</option>
          </select>
          <input
            required
            value={testName}
            onChange={(e) => setTestName(e.target.value)}
            placeholder="Test (e.g. WBC, CD20+)"
            className="px-2.5 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          />
          <input
            required
            value={val}
            onChange={(e) => setVal(e.target.value)}
            placeholder="Value (e.g. 14.2)"
            className="px-2.5 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          />
          <input
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            placeholder="Unit (e.g. 10^9/L)"
            className="px-2.5 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          />
          <input
            value={refRange}
            onChange={(e) => setRefRange(e.target.value)}
            placeholder="Ref range (e.g. 4.0-11.0)"
            className="px-2.5 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          />
          <input
            value={flag}
            onChange={(e) => setFlag(e.target.value)}
            placeholder="Flag (H / L / Normal)"
            className="px-2.5 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          />
          <button
            type="submit"
            className="col-span-2 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#20C997] text-[#080D18]"
          >
            Add Lab Result (Preserves Original Units)
          </button>
        </form>
        <div className="space-y-2 max-h-64 overflow-y-auto">
          {labList.map((l) => (
            <div key={l.id} className="p-2.5 rounded-xl bg-[#0B1220] border border-white/[0.06] text-xs flex justify-between">
              <div>
                <div className="font-bold text-[#E8EEF8]">
                  [{l.panel}] {l.test_name}: <span className="text-[#20C997]">{l.value} {l.unit}</span>
                </div>
                <div className="text-[10px] text-[#607085]">
                  Ref: {l.reference_range || "N/A"} • Source: {l.source_system}
                </div>
              </div>
              {l.abnormal_flag && (
                <span className="px-2 py-0.5 h-fit rounded text-[10px] font-mono bg-[#F16B75]/15 text-[#F16B75]">
                  {l.abnormal_flag}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function CytologyPanel({ caseData, onCaseUpdated }: PanelProps) {
  const notif = useNotification();
  const [site, setSite] = useState("Thyroid FNA");
  const [system, setSystem] = useState("Bethesda Thyroid 2023");
  const [adequacy, setAdequacy] = useState("Satisfactory for evaluation");
  const [category, setCategory] = useState("");
  const [notes, setNotes] = useState("");

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!category.trim()) return;
    try {
      const updated = await invoke<PathologyCase>("case_add_cytology_assessment", {
        caseId: caseData.id,
        specimenSite: site,
        reportingSystem: system,
        adequacy,
        categoryLabel: category,
        notes,
      });
      onCaseUpdated(updated);
      setCategory("");
      setNotes("");
      notif.success("Cytology assessment saved");
    } catch (err) {
      notif.error(String(err));
    }
  };

  const list = caseData.cytology_assessments || [];

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleAdd}
        className="p-4 rounded-2xl bg-[#101827] border border-white/[0.08] grid grid-cols-1 md:grid-cols-2 gap-3"
      >
        <div>
          <label className="block text-[11px] text-[#8998AE] mb-1">Cytology Specimen Site</label>
          <input
            value={site}
            onChange={(e) => setSite(e.target.value)}
            className="w-full px-3 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          />
        </div>
        <div>
          <label className="block text-[11px] text-[#8998AE] mb-1">
            Specimen-Specific Reporting System
          </label>
          <select
            value={system}
            onChange={(e) => setSystem(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          >
            <option value="Bethesda Thyroid 2023">Bethesda Thyroid 2023</option>
            <option value="Bethesda Cervical">Bethesda Cervical (Pap)</option>
            <option value="Paris Urine">The Paris System (Urine)</option>
            <option value="International System Serous Fluid">International System (Effusion)</option>
            <option value="Descriptive / Other">Descriptive / Other FNA</option>
          </select>
        </div>
        <div>
          <label className="block text-[11px] text-[#8998AE] mb-1">Adequacy</label>
          <input
            value={adequacy}
            onChange={(e) => setAdequacy(e.target.value)}
            className="w-full px-3 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          />
        </div>
        <div>
          <label className="block text-[11px] text-[#8998AE] mb-1">Category *</label>
          <input
            required
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="e.g. Category II - Benign"
            className="w-full px-3 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          />
        </div>
        <div className="md:col-span-2 flex gap-2">
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Cellularity, colloid, background, cell cluster notes..."
            className="flex-1 px-3 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          />
          <button
            type="submit"
            className="px-4 py-1.5 rounded-xl text-xs font-semibold bg-[#32D5E8] text-[#080D18]"
          >
            Save Cytology Assessment
          </button>
        </div>
      </form>

      <div className="space-y-2">
        {list.map((c) => (
          <div key={c.id} className="p-3 rounded-xl bg-[#101827] border border-white/[0.08] text-xs">
            <div className="font-bold text-[#E8EEF8]">
              {c.specimen_site} • <span className="text-[#32D5E8]">{c.reporting_system}</span> →{" "}
              {c.category_label}
            </div>
            <div className="text-[11px] text-[#8998AE]">
              Adequacy: {c.adequacy} {c.notes ? `• ${c.notes}` : ""}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function QcAndConsultPanel({ caseData, onCaseUpdated }: PanelProps) {
  const notif = useNotification();
  const appSettings = useAppSettings((s) => s.settings);
  const [reviewer, setReviewer] = useState("");
  const [consultType, setConsultType] = useState("SecondOpinion");
  const [consultComment, setConsultComment] = useState("");
  const [qcReason, setQcReason] = useState("");

  const handleQc = async (aiRunId: string, decision: AiOutputQcDecision) => {
    try {
      const updated = await invoke<PathologyCase>("case_add_qc_review", {
        caseId: caseData.id,
        aiRunId,
        decision,
        reason: qcReason || `Marked ${decision} by pathologist`,
      });
      onCaseUpdated(updated);
      setQcReason("");
      notif.success(`Recorded AI QC decision: ${decision}`);
    } catch (err) {
      notif.error(String(err));
    }
  };

  const handleAddConsult = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewer.trim()) return;
    try {
      const updated = await invoke<PathologyCase>("case_add_consultation", {
        caseId: caseData.id,
        reviewerName: reviewer,
        consultType,
        status: "Requested",
        comments: consultComment,
        resolutionNote: null,
      });
      onCaseUpdated(updated);
      setReviewer("");
      setConsultComment("");
      notif.success("Consultation recorded");
    } catch (err) {
      notif.error(String(err));
    }
  };

  const handleExport = async (kind: "fhir" | "consult" | "markdown" | "html") => {
    try {
      let content = "";
      let defaultName = defaultExportPath(appSettings.reports_dir, `${caseData.accession_number}_${kind}.json`);
      if (kind === "fhir") {
        content = await invoke<string>("case_export_fhir_bundle", { caseId: caseData.id });
      } else if (kind === "consult") {
        content = await invoke<string>("case_export_consultation_package", { caseId: caseData.id });
      } else if (kind === "html") {
        content = buildCaseHtmlReport(caseData);
        defaultName = defaultExportPath(appSettings.reports_dir, `${caseData.accession_number}_case_dossier.html`);
      } else {
        const draftId = caseData.report_drafts[0]?.id;
        if (!draftId) {
          notif.error("Save a report draft first before exporting Markdown.");
          return;
        }
        content = await invoke<string>("case_export_report_markdown", {
          caseId: caseData.id,
          draftId,
        });
        defaultName = defaultExportPath(appSettings.reports_dir, `${caseData.accession_number}_report.md`);
      }
      const outPath = await save({ defaultPath: defaultName });
      if (!outPath) return;
      await invoke("write_text_file", { path: outPath, content });
      notif.success(`Exported ${kind.toUpperCase()} to ${outPath}`);
    } catch (err) {
      notif.error(`Export failed: ${String(err)}`);
    }
  };

  const qcReviews = caseData.qc_reviews || [];
  const consults = caseData.consultations || [];

  return (
    <div className="space-y-5">
      {/* Interoperability & Package Exports */}
      <div className="p-4 rounded-2xl bg-[#101827] border border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-bold text-[#E8EEF8]">
            Standards Interoperability & Consultation Exports
          </div>
          <div className="text-[11px] text-[#8998AE]">
            Export HL7 FHIR Bundle, controlled Consultation Package, or Markdown Report
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => handleExport("html")}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#20C997]/15 text-[#20C997] border border-[#20C997]/30"
          >
            <Download size={13} />
            Interactive HTML Dossier
          </button>
          <button
            type="button"
            onClick={() => handleExport("fhir")}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-[#32D5E8]/15 text-[#32D5E8] border border-[#32D5E8]/30"
          >
            <Download size={13} />
            Export HL7 FHIR Bundle
          </button>
          <button
            type="button"
            onClick={() => handleExport("consult")}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-white/[0.06] text-[#E8EEF8]"
          >
            <Download size={13} />
            Export Consult Package
          </button>
          <button
            type="button"
            onClick={() => handleExport("markdown")}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-white/[0.06] text-[#E8EEF8]"
          >
            <Download size={13} />
            Export Report (.md)
          </button>
        </div>
      </div>

      {/* AI Run Provenance & Manual QC */}
      <div className="p-4 rounded-2xl bg-[#101827] border border-white/[0.08] space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-[#E8EEF8]">
            <ShieldCheck size={16} className="text-[#32D5E8]" />
            AI Run Provenance & Manual QC Review ({caseData.ai_runs.length})
          </div>
          <input
            value={qcReason}
            onChange={(e) => setQcReason(e.target.value)}
            placeholder="Optional QC note / rejection reason..."
            className="px-3 py-1 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8] w-64"
          />
        </div>
        {caseData.ai_runs.length === 0 ? (
          <div className="text-xs text-[#607085]">
            No AI runs recorded for this case yet. Run Detection on an attached slide to record
            provenance automatically.
          </div>
        ) : (
          caseData.ai_runs.map((run) => {
            const reviews = qcReviews.filter((r) => r.ai_run_id === run.id);
            return (
              <div
                key={run.id}
                className="p-3 rounded-xl bg-[#0B1220] border border-white/[0.06] flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-[#E8EEF8]">
                    {run.model_id} ({run.task_type}) — {run.summary}
                  </div>
                  <div className="text-[10px] text-[#8998AE]">
                    {run.intended_use_note} • {new Date(run.executed_at).toLocaleString()}
                  </div>
                  {reviews.map((r) => (
                    <div key={r.id} className="text-[10px] text-[#32D5E8]">
                      QC: <strong>{r.decision.toUpperCase()}</strong> by {r.reviewer} ({r.reason})
                    </div>
                  ))}
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleQc(run.id, "accepted")}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] bg-[#20C997]/15 text-[#20C997]"
                  >
                    <CheckCircle2 size={12} /> Accept
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQc(run.id, "rejected")}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] bg-[#F16B75]/15 text-[#F16B75]"
                  >
                    <XCircle size={12} /> Reject
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Consultations / Peer Review */}
      <div className="p-4 rounded-2xl bg-[#101827] border border-white/[0.08] space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-[#E8EEF8]">
          <MessageSquarePlus size={16} className="text-[#A78BFA]" />
          Second Opinion, Peer Review & Tumor Board
        </div>
        <form onSubmit={handleAddConsult} className="flex flex-wrap gap-2">
          <select
            value={consultType}
            onChange={(e) => setConsultType(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          >
            <option value="SecondOpinion">Second Opinion</option>
            <option value="PeerReview">Peer Review</option>
            <option value="TumorBoard">Tumor Board</option>
          </select>
          <input
            required
            value={reviewer}
            onChange={(e) => setReviewer(e.target.value)}
            placeholder="Reviewer / Consultant Name"
            className="px-3 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          />
          <input
            value={consultComment}
            onChange={(e) => setConsultComment(e.target.value)}
            placeholder="Question or review comment..."
            className="flex-1 min-w-[200px] px-3 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          />
          <button
            type="submit"
            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-[#A78BFA] text-[#080D18]"
          >
            Add Consult
          </button>
        </form>
        <div className="space-y-2">
          {consults.map((c) => (
            <div key={c.id} className="p-2.5 rounded-xl bg-[#0B1220] border border-white/[0.06] text-xs">
              <div className="font-bold text-[#E8EEF8]">
                [{c.consult_type}] {c.reviewer_name} •{" "}
                <span className="text-[#32D5E8]">{c.status}</span>
              </div>
              <div className="text-[11px] text-[#8998AE]">{c.comments}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
