import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { getSessionValue, setSessionValue } from "../../lib/workspaceSession";
import { defaultExportPath } from "../../lib/exportPath";
import { useAppSettings } from "../../hooks/useAppSettings";
import { buildWorklistHtmlReport } from "./worklistHtmlReport";
import {
  ClipboardList,
  Plus,
  Search,
  Archive,
  ArchiveRestore,
  FolderOpen,
  AlertTriangle,
  FlaskConical,
  FileText,
  CheckCircle2,
  Clock,
  Sparkles,
  BookOpen,
  Cpu,
  X,
  FileCode2,
} from "lucide-react";
import { useNotification } from "../../contexts/NotificationContext";
import type {
  CasePriority,
  CaseStatus,
  CaseSummary,
  CreateCaseInput,
} from "../../types/pathology";

type WorklistView =
  | "all"
  | "recent"
  | "received"
  | "in_review"
  | "awaiting_tests"
  | "draft_report"
  | "ready_for_sign_out"
  | "signed_out_archived";

const VIEW_TABS: { id: WorklistView; label: string }[] = [
  { id: "all", label: "All Cases" },
  { id: "recent", label: "My / Recent" },
  { id: "received", label: "Received / Unassigned" },
  { id: "in_review", label: "In Review" },
  { id: "awaiting_tests", label: "Awaiting Tests / Stains" },
  { id: "draft_report", label: "Draft Reports" },
  { id: "ready_for_sign_out", label: "Ready for Sign-out" },
  { id: "signed_out_archived", label: "Signed Out / Archived" },
];

const STATUS_LABELS: Record<CaseStatus, string> = {
  received: "Received",
  in_review: "In Review",
  awaiting_tests: "Awaiting Tests",
  draft_report: "Draft Report",
  ready_for_sign_out: "Ready for Sign-out",
  signed_out: "Signed Out",
  amended: "Amended",
};

const SPECIALTY_DOMAINS = [
  "Surgical Pathology",
  "Breast Pathology",
  "Prostate Pathology",
  "GI Pathology",
  "Lung Pathology",
  "Dermatopathology",
  "Gynecologic Pathology",
  "Hematopathology",
  "Neuropathology",
  "Renal Pathology",
  "Cytopathology",
  "Bone & Soft Tissue",
  "General / Research",
];

interface WorklistSessionState {
  activeView: WorklistView;
  searchQuery: string;
  priorityFilter: "all" | CasePriority;
  sortBy: "modified" | "created" | "accession";
  createOpen: boolean;
  form: CreateCaseInput;
}

export default function WorklistPage() {
  const navigate = useNavigate();
  const notif = useNotification();
  const appSettings = useAppSettings((s) => s.settings);
  const initialSession = useRef(
    getSessionValue<Partial<WorklistSessionState>>("page:worklist", {})
  ).current;

  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<WorklistView>(
    () => initialSession.activeView ?? "all"
  );
  const [searchQuery, setSearchQuery] = useState<string>(
    () => initialSession.searchQuery ?? ""
  );
  const [priorityFilter, setPriorityFilter] = useState<"all" | CasePriority>(
    () => initialSession.priorityFilter ?? "all"
  );
  const [sortBy, setSortBy] = useState<"modified" | "created" | "accession">(
    () => initialSession.sortBy ?? "modified"
  );

  const [createOpen, setCreateOpen] = useState<boolean>(
    () => initialSession.createOpen ?? false
  );
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<CreateCaseInput>(
    () =>
      initialSession.form ?? {
        accession_number: "",
        patient_pseudonym: "",
        title: "",
        specialty_domain: "Surgical Pathology",
        priority: "routine",
        assigned_to: "",
        clinical_history: "",
        clinical_indication: "",
        ordering_department: "",
        is_synthetic: false,
      }
  );

  useEffect(() => {
    setSessionValue<WorklistSessionState>("page:worklist", {
      activeView,
      searchQuery,
      priorityFilter,
      sortBy,
      createOpen,
      form,
    });
  }, [activeView, searchQuery, priorityFilter, sortBy, createOpen, form]);

  const loadCases = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await invoke<CaseSummary[]>("case_list", { includeArchived: true });
      setCases(Array.isArray(list) ? list : []);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCases();
  }, [loadCases]);

  const viewCounts = useMemo(() => {
    const active = cases.filter((c) => !c.is_archived);
    return {
      all: active.length,
      recent: active.length,
      received: active.filter((c) => c.status === "received" || !c.assigned_to).length,
      in_review: active.filter((c) => c.status === "in_review").length,
      awaiting_tests: active.filter(
        (c) => c.status === "awaiting_tests" || c.pending_ancillary_count > 0
      ).length,
      draft_report: active.filter((c) => c.status === "draft_report" || c.has_report_draft)
        .length,
      ready_for_sign_out: active.filter((c) => c.status === "ready_for_sign_out").length,
      signed_out_archived: cases.filter(
        (c) => c.is_archived || c.status === "signed_out" || c.status === "amended"
      ).length,
    };
  }, [cases]);

  const filteredCases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = cases.filter((c) => {
      if (activeView === "signed_out_archived") {
        if (!(c.is_archived || c.status === "signed_out" || c.status === "amended")) return false;
      } else {
        if (c.is_archived) return false;
        if (activeView === "received" && !(c.status === "received" || !c.assigned_to)) return false;
        if (activeView === "in_review" && c.status !== "in_review") return false;
        if (
          activeView === "awaiting_tests" &&
          !(c.status === "awaiting_tests" || c.pending_ancillary_count > 0)
        )
          return false;
        if (
          activeView === "draft_report" &&
          !(c.status === "draft_report" || c.has_report_draft)
        )
          return false;
        if (activeView === "ready_for_sign_out" && c.status !== "ready_for_sign_out")
          return false;
      }

      if (priorityFilter !== "all" && c.priority !== priorityFilter) return false;
      if (!q) return true;
      return (
        c.accession_number.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.patient_pseudonym.toLowerCase().includes(q) ||
        c.specialty_domain.toLowerCase().includes(q) ||
        (c.assigned_to || "").toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      if (sortBy === "accession") return a.accession_number.localeCompare(b.accession_number);
      if (sortBy === "created") return b.created_at.localeCompare(a.created_at);
      return b.modified_at.localeCompare(a.modified_at);
    });
    return list;
  }, [cases, activeView, searchQuery, priorityFilter, sortBy]);

  const handleCreateCase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.accession_number.trim() || !form.title.trim()) {
      notif.error("Accession number and case title are required.");
      return;
    }
    setCreating(true);
    try {
      const created = await invoke<{ id: string }>("case_create", {
        input: {
          ...form,
          patient_pseudonym: form.patient_pseudonym.trim() || "PT-LOCAL-ANON",
        },
      });
      notif.success(`Created case ${form.accession_number}`);
      setCreateOpen(false);
      setForm({
        accession_number: "",
        patient_pseudonym: "",
        title: "",
        specialty_domain: "Surgical Pathology",
        priority: "routine",
        assigned_to: "",
        clinical_history: "",
        clinical_indication: "",
        ordering_department: "",
        is_synthetic: false,
      });
      await loadCases();
      navigate(`/cases/${created.id}`);
    } catch (err) {
      notif.error(`Failed to create case: ${String(err)}`);
    } finally {
      setCreating(false);
    }
  };

  const handleCreateSyntheticDemo = () => {
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const rand = Math.floor(100 + Math.random() * 900);
    setForm({
      accession_number: `SYN-${stamp}-${rand}`,
      patient_pseudonym: `PT-SYN-${rand}`,
      title: "Synthetic Demo: Cerebellum / Colon Histology Review",
      specialty_domain: "General / Research",
      priority: "routine",
      assigned_to: "Pathologist (Demo)",
      clinical_history: "SYNTHETIC DEMO RECORD — For workstation verification only.",
      clinical_indication: "Research & education workflow evaluation",
      ordering_department: "Pathology Research",
      is_synthetic: true,
    });
    setCreateOpen(true);
  };

  const handleToggleArchive = async (c: CaseSummary, ev: React.MouseEvent) => {
    ev.stopPropagation();
    try {
      await invoke("case_archive", { caseId: c.id, archived: !c.is_archived });
      notif.info(
        c.is_archived
          ? `Restored case ${c.accession_number}`
          : `Archived case ${c.accession_number} (data preserved)`
      );
      await loadCases();
    } catch (err) {
      notif.error(`Archive action failed: ${String(err)}`);
    }
  };

  const handleExportHtmlDashboard = async () => {
    try {
      const outPath = await save({
        defaultPath: defaultExportPath(appSettings.reports_dir, "worklist_cohort_report.html"),
        filters: [{ name: "Interactive HTML Dashboard", extensions: ["html", "htm"] }],
      });
      if (!outPath) return;
      const html = buildWorklistHtmlReport(cases);
      await invoke("write_text_file", { path: outPath, content: html });
      notif.success("Worklist Cohort HTML dashboard saved.");
    } catch (err) {
      notif.error(`HTML export failed: ${String(err)}`);
    }
  };

  return (
    <div className="h-full w-full overflow-y-auto p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-[#32D5E8]/10 border border-[#32D5E8]/25 text-[#32D5E8]">
            <ClipboardList size={22} />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#E8EEF8] tracking-tight">
              Pathologist Worklist
            </h1>
            <p className="text-xs text-[#8998AE]">
              Offline-first case-centric pathology workstation • Research & Educational Support
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportHtmlDashboard}
            disabled={cases.length === 0}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-[#20C997]/15 hover:bg-[#20C997]/25 text-[#20C997] border border-[#20C997]/30 transition-colors disabled:opacity-40"
            title="Export Interactive HTML Cohort Dashboard"
          >
            <FileCode2 size={14} />
            HTML Dashboard
          </button>
          <button
            type="button"
            onClick={() => navigate("/knowledge")}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-white/[0.04] hover:bg-white/[0.08] text-[#E8EEF8] border border-white/[0.08] transition-colors"
          >
            <BookOpen size={14} className="text-[#32D5E8]" />
            Knowledge Library
          </button>
          <button
            type="button"
            onClick={() => navigate("/ai-apps")}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-white/[0.04] hover:bg-white/[0.08] text-[#E8EEF8] border border-white/[0.08] transition-colors"
          >
            <Cpu size={14} className="text-[#A78BFA]" />
            AI Applications
          </button>
          <button
            type="button"
            onClick={handleCreateSyntheticDemo}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-[#F5B942]/10 hover:bg-[#F5B942]/20 text-[#F5B942] border border-[#F5B942]/30 transition-colors"
          >
            <Sparkles size={14} />
            New Synthetic Demo Case
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#32D5E8] hover:bg-[#52E0F2] text-[#080D18] transition-colors"
          >
            <Plus size={15} />
            Create Case
          </button>
        </div>
      </div>

      {/* View Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1.5 rounded-2xl bg-[#0B1220] border border-white/[0.07]">
        {VIEW_TABS.map((tab) => {
          const active = activeView === tab.id;
          const count = viewCounts[tab.id];
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveView(tab.id)}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                active
                  ? "bg-[#32D5E8]/15 text-[#32D5E8] border border-[#32D5E8]/35"
                  : "text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.04] border border-transparent"
              }`}
            >
              <span>{tab.label}</span>
              <span className="px-1.5 py-0.2 rounded-md text-[10px] font-mono bg-white/[0.06]">
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search, Filter & Sort */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[240px] flex items-center gap-2 px-3 py-2 rounded-xl bg-[#101827] border border-white/[0.08]">
          <Search size={15} className="text-[#8998AE]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search accession, title, patient pseudonym, organ/specialty, assignee..."
            className="flex-1 bg-transparent text-xs text-[#E8EEF8] placeholder:text-[#607085] outline-none"
          />
        </div>

        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value as any)}
          className="px-3 py-2 rounded-xl text-xs bg-[#101827] text-[#E8EEF8] border border-white/[0.08] outline-none"
        >
          <option value="all">All Priorities</option>
          <option value="routine">Routine</option>
          <option value="urgent">Urgent</option>
          <option value="stat">STAT</option>
        </select>

        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as any)}
          className="px-3 py-2 rounded-xl text-xs bg-[#101827] text-[#E8EEF8] border border-white/[0.08] outline-none"
        >
          <option value="modified">Sort: Last Modified</option>
          <option value="created">Sort: Date Created</option>
          <option value="accession">Sort: Accession #</option>
        </select>
      </div>

      {/* Case List */}
      {error && (
        <div className="p-4 rounded-xl bg-[#F16B75]/10 border border-[#F16B75]/30 text-xs text-[#F16B75] flex items-center gap-2">
          <AlertTriangle size={16} />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="py-16 text-center text-xs text-[#8998AE]">Loading local cases...</div>
      ) : filteredCases.length === 0 ? (
        <div className="py-16 px-6 rounded-2xl bg-[#101827]/70 border border-white/[0.07] text-center space-y-3">
          <ClipboardList size={32} className="mx-auto text-[#607085]" />
          <div className="text-sm font-semibold text-[#E8EEF8]">
            No cases in this worklist view
          </div>
          <p className="text-xs text-[#8998AE] max-w-md mx-auto">
            Create a new local case or synthetic demo case to organize specimens, blocks, slides,
            and open images in TissueAI analysis modules.
          </p>
          <div className="pt-2 flex justify-center gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#32D5E8] text-[#080D18]"
            >
              Create Case
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {filteredCases.map((c) => (
            <div
              key={c.id}
              onClick={() => navigate(`/cases/${c.id}`)}
              className="group flex flex-wrap items-center justify-between gap-4 p-4 rounded-2xl bg-[#101827]/90 hover:bg-[#151F30] border border-white/[0.07] hover:border-[#32D5E8]/35 cursor-pointer transition-all"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-[#32D5E8]">
                    {c.accession_number}
                  </span>
                  {c.is_synthetic && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[#F5B942]/15 text-[#F5B942] border border-[#F5B942]/30">
                      SYNTHETIC DEMO
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-white/[0.06] text-[#E8EEF8]">
                    {STATUS_LABELS[c.status] || c.status}
                  </span>
                  {c.priority !== "routine" && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-[#F16B75]/15 text-[#F16B75]">
                      {c.priority}
                    </span>
                  )}
                  {c.is_archived && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] bg-white/[0.05] text-[#8998AE]">
                      Archived
                    </span>
                  )}
                </div>

                <div className="text-sm font-semibold text-[#E8EEF8] truncate">{c.title}</div>

                <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#8998AE]">
                  <span>Patient Ref: {c.patient_pseudonym}</span>
                  <span>• {c.specialty_domain}</span>
                  {c.assigned_to && <span>• Assigned: {c.assigned_to}</span>}
                  <span>• {c.specimen_count} specimen(s)</span>
                  <span>• {c.slide_count} slide(s)</span>
                  <span>• {c.image_count} image(s)</span>
                  {c.pending_ancillary_count > 0 && (
                    <span className="text-[#F5B942] flex items-center gap-1">
                      <FlaskConical size={11} /> {c.pending_ancillary_count} pending test(s)
                    </span>
                  )}
                  {c.has_report_draft && (
                    <span className="text-[#20C997] flex items-center gap-1">
                      <FileText size={11} /> Report Draft
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[11px] font-mono text-[#607085] hidden sm:inline">
                  <Clock size={11} className="inline mr-1" />
                  {new Date(c.modified_at).toLocaleDateString()}
                </span>
                <button
                  type="button"
                  onClick={(ev) => handleToggleArchive(c, ev)}
                  className="p-2 rounded-xl text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.06] transition-colors"
                  title={c.is_archived ? "Restore Case" : "Archive Case (non-destructive)"}
                >
                  {c.is_archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
                </button>
                <button
                  type="button"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    navigate(`/cases/${c.id}`);
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-[#32D5E8]/15 text-[#32D5E8] hover:bg-[#32D5E8]/25 transition-colors"
                >
                  <FolderOpen size={13} />
                  Open
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create Case Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
          onClick={() => setCreateOpen(false)}
        >
          <form
            onSubmit={handleCreateCase}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-[#0B1220] border border-[#32D5E8]/30 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#E8EEF8]">Create New Pathology Case</h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1 rounded-lg text-[#8998AE] hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-[#8998AE] mb-1">
                  Accession Number *
                </label>
                <input
                  required
                  value={form.accession_number}
                  onChange={(e) => setForm({ ...form, accession_number: e.target.value })}
                  placeholder="e.g. SP-2026-0104"
                  className="w-full px-3 py-2 rounded-xl text-xs bg-[#101827] border border-white/[0.1] text-[#E8EEF8] outline-none focus:border-[#32D5E8]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#8998AE] mb-1">
                  Patient Pseudonym / ID
                </label>
                <input
                  value={form.patient_pseudonym}
                  onChange={(e) => setForm({ ...form, patient_pseudonym: e.target.value })}
                  placeholder="e.g. PT-ANON-042 (no PHI)"
                  className="w-full px-3 py-2 rounded-xl text-xs bg-[#101827] border border-white/[0.1] text-[#E8EEF8] outline-none focus:border-[#32D5E8]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-[#8998AE] mb-1">Case Title *</label>
              <input
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="e.g. Sigmoid colon polypectomy"
                className="w-full px-3 py-2 rounded-xl text-xs bg-[#101827] border border-white/[0.1] text-[#E8EEF8] outline-none focus:border-[#32D5E8]"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] text-[#8998AE] mb-1">Specialty Domain</label>
                <select
                  value={form.specialty_domain}
                  onChange={(e) => setForm({ ...form, specialty_domain: e.target.value })}
                  className="w-full px-2.5 py-2 rounded-xl text-xs bg-[#101827] border border-white/[0.1] text-[#E8EEF8] outline-none"
                >
                  {SPECIALTY_DOMAINS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-[#8998AE] mb-1">Priority</label>
                <select
                  value={form.priority}
                  onChange={(e) => setForm({ ...form, priority: e.target.value as CasePriority })}
                  className="w-full px-2.5 py-2 rounded-xl text-xs bg-[#101827] border border-white/[0.1] text-[#E8EEF8] outline-none"
                >
                  <option value="routine">Routine</option>
                  <option value="urgent">Urgent</option>
                  <option value="stat">STAT</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-[#8998AE] mb-1">Assigned To</label>
                <input
                  value={form.assigned_to || ""}
                  onChange={(e) => setForm({ ...form, assigned_to: e.target.value })}
                  placeholder="Optional"
                  className="w-full px-3 py-2 rounded-xl text-xs bg-[#101827] border border-white/[0.1] text-[#E8EEF8] outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-[#8998AE] mb-1">
                Clinical History (if provided)
              </label>
              <textarea
                rows={2}
                value={form.clinical_history || ""}
                onChange={(e) => setForm({ ...form, clinical_history: e.target.value })}
                placeholder="Enter only verified/provided clinical history..."
                className="w-full px-3 py-2 rounded-xl text-xs bg-[#101827] border border-white/[0.1] text-[#E8EEF8] outline-none"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-[#8998AE] cursor-pointer">
              <input
                type="checkbox"
                checked={!!form.is_synthetic}
                onChange={(e) => setForm({ ...form, is_synthetic: e.target.checked })}
                className="rounded"
              />
              <span>Mark as Synthetic / Demo Case (visibly badged)</span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 rounded-xl text-xs text-[#8998AE] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[#32D5E8] text-[#080D18] disabled:opacity-50"
              >
                <CheckCircle2 size={14} />
                {creating ? "Creating..." : "Create Case"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
