import { useState, useEffect, useMemo, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { BookOpen, Search, ExternalLink, ArrowLeft, ShieldAlert, Plus, FileText } from "lucide-react";
import { useNotification } from "../../contexts/NotificationContext";
import { getSessionValue, setSessionValue } from "../../lib/workspaceSession";
import type {
  KnowledgeSearchHit,
  KnowledgeSourceRecord,
  LocalKnowledgeDocument,
} from "../../types/pathology";

interface KnowledgeSessionState {
  query: string;
  availabilityFilter: string;
  showAddDoc: boolean;
  docTitle: string;
  docOrg: string;
  docVer: string;
  docContent: string;
}

export default function KnowledgeLibraryPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const routeState = (location.state as { searchQuery?: string } | null) ?? null;
  const notif = useNotification();
  const initialSession = useRef(
    getSessionValue<Partial<KnowledgeSessionState>>("page:knowledge", {})
  ).current;

  const [sources, setSources] = useState<KnowledgeSourceRecord[]>([]);
  const [localDocs, setLocalDocs] = useState<LocalKnowledgeDocument[]>([]);
  const [searchHits, setSearchHits] = useState<KnowledgeSearchHit[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState<string>(() => routeState?.searchQuery ?? initialSession.query ?? "");
  const [availabilityFilter, setAvailabilityFilter] = useState<string>(
    () => initialSession.availabilityFilter ?? "all"
  );

  const [showAddDoc, setShowAddDoc] = useState<boolean>(
    () => initialSession.showAddDoc ?? false
  );
  const [docTitle, setDocTitle] = useState<string>(() => initialSession.docTitle ?? "");
  const [docOrg, setDocOrg] = useState<string>(
    () => initialSession.docOrg ?? "Institutional SOP"
  );
  const [docVer, setDocVer] = useState<string>(() => initialSession.docVer ?? "v1.0");
  const [docLicense] = useState("Local Licensed / Open Access");
  const [docContent, setDocContent] = useState<string>(() => initialSession.docContent ?? "");

  useEffect(() => {
    setSessionValue<KnowledgeSessionState>("page:knowledge", {
      query,
      availabilityFilter,
      showAddDoc,
      docTitle,
      docOrg,
      docVer,
      docContent,
    });
  }, [query, availabilityFilter, showAddDoc, docTitle, docOrg, docVer, docContent]);

  const loadLibrary = () => {
    Promise.all([
      invoke<KnowledgeSourceRecord[]>("pathology_get_knowledge_sources").catch(() => []),
      invoke<LocalKnowledgeDocument[]>("pathology_list_local_knowledge_docs").catch(() => []),
    ])
      .then(([srcs, docs]) => {
        setSources(Array.isArray(srcs) ? srcs : []);
        setLocalDocs(Array.isArray(docs) ? docs : []);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadLibrary();
    if (routeState?.searchQuery) {
      invoke<KnowledgeSearchHit[]>("pathology_search_knowledge", { query: routeState.searchQuery })
        .then((hits) => setSearchHits(Array.isArray(hits) ? hits : []))
        .catch(() => {});
    }
  }, []);

  const handleRunSearch = async () => {
    if (!query.trim()) {
      setSearchHits(null);
      return;
    }
    try {
      const hits = await invoke<KnowledgeSearchHit[]>("pathology_search_knowledge", { query });
      setSearchHits(Array.isArray(hits) ? hits : []);
    } catch (err) {
      notif.error(String(err));
    }
  };

  const handleAddLocalDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docTitle.trim() || !docContent.trim()) return;
    try {
      await invoke("pathology_add_local_knowledge_doc", {
        title: docTitle,
        organization: docOrg,
        version: docVer,
        licenseNote: docLicense,
        content: docContent,
      });
      setDocTitle("");
      setDocContent("");
      setShowAddDoc(false);
      notif.success("Added local document to Knowledge Library index");
      loadLibrary();
    } catch (err) {
      notif.error(String(err));
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sources.filter((s) => {
      if (availabilityFilter !== "all" && s.availability !== availabilityFilter) return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.organization.toLowerCase().includes(q) ||
        s.summary.toLowerCase().includes(q) ||
        s.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [sources, query, availabilityFilter]);

  const handleOpenLink = async (url: string) => {
    try {
      await openUrl(url);
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <div className="h-full w-full overflow-y-auto p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate("/worklist")}
            className="p-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-[#8998AE] hover:text-white"
            title="Back to Worklist"
          >
            <ArrowLeft size={16} />
          </button>
          <div className="p-2.5 rounded-xl bg-[#32D5E8]/10 border border-[#32D5E8]/25 text-[#32D5E8]">
            <BookOpen size={22} />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#E8EEF8]">Pathology Knowledge Library</h1>
            <p className="text-xs text-[#8998AE]">
              Verified official reference registry & local offline document index (WHO/IARC, CAP, ICCR, DICOM, HL7 FHIR, IHE, OpenSlide, OME)
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowAddDoc((v) => !v)}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-[#32D5E8] text-[#080D18]"
        >
          <Plus size={14} />
          Add Local Document
        </button>
      </div>

      {showAddDoc && (
        <form
          onSubmit={handleAddLocalDoc}
          className="p-4 rounded-2xl bg-[#101827] border border-[#32D5E8]/30 space-y-3"
        >
          <div className="text-xs font-bold text-[#E8EEF8]">
            Index Local Licensed / Open-Access Document (Offline RAG)
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <input
              required
              value={docTitle}
              onChange={(e) => setDocTitle(e.target.value)}
              placeholder="Document Title *"
              className="px-3 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
            />
            <input
              value={docOrg}
              onChange={(e) => setDocOrg(e.target.value)}
              placeholder="Organization / Publisher"
              className="px-3 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
            />
            <input
              value={docVer}
              onChange={(e) => setDocVer(e.target.value)}
              placeholder="Version / Edition"
              className="px-3 py-1.5 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
            />
          </div>
          <textarea
            required
            rows={3}
            value={docContent}
            onChange={(e) => setDocContent(e.target.value)}
            placeholder="Paste permitted open-access or institutional SOP text for local offline retrieval..."
            className="w-full px-3 py-2 rounded-xl text-xs bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8]"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddDoc(false)}
              className="px-3 py-1.5 rounded-xl text-xs text-[#8998AE]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-xl text-xs font-semibold bg-[#32D5E8] text-[#080D18]"
            >
              Save & Index Locally
            </button>
          </div>
        </form>
      )}

      <div className="p-3 rounded-xl bg-[#F5B942]/10 border border-[#F5B942]/25 text-xs text-[#F5B942] flex items-center gap-2">
        <ShieldAlert size={15} className="shrink-0" />
        <span>
          Copyrighted WHO/CAP/ICCR full texts are not bundled or scraped without license. You can
          index your own licensed or open-access institutional SOPs locally above.
        </span>
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="flex-1 min-w-[240px] flex items-center gap-2 px-3 py-2 rounded-xl bg-[#101827] border border-white/[0.08]">
          <Search size={15} className="text-[#8998AE]" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (!e.target.value.trim()) setSearchHits(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleRunSearch();
            }}
            placeholder="Search organization, title, standard, or local indexed SOPs (Enter for RAG search)..."
            className="flex-1 bg-transparent text-xs text-[#E8EEF8] placeholder:text-[#607085] outline-none"
          />
          <button
            type="button"
            onClick={handleRunSearch}
            className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[#32D5E8]/15 text-[#32D5E8]"
          >
            Search Index
          </button>
        </div>
        <select
          value={availabilityFilter}
          onChange={(e) => setAvailabilityFilter(e.target.value)}
          className="px-3 py-2 rounded-xl text-xs bg-[#101827] border border-white/[0.08] text-[#E8EEF8]"
        >
          <option value="all">All Availability</option>
          <option value="open-access">Open Access</option>
          <option value="link-only">Link Only</option>
          <option value="local-licensed">Local Licensed</option>
          <option value="unavailable">Unavailable</option>
        </select>
      </div>

      {searchHits !== null && (
        <div className="p-4 rounded-2xl bg-[#101827] border border-[#32D5E8]/30 space-y-2">
          <div className="text-xs font-bold text-[#32D5E8]">
            Local Index Search Results ({searchHits.length})
          </div>
          {searchHits.length === 0 ? (
            <div className="text-xs text-[#607085]">No matching registry or local documents.</div>
          ) : (
            searchHits.map((hit) => (
              <div
                key={hit.id}
                className="p-3 rounded-xl bg-[#0B1220] border border-white/[0.06] text-xs space-y-1"
              >
                <div className="font-bold text-[#E8EEF8]">
                  {hit.title} <span className="font-mono text-[#32D5E8]">({hit.version})</span>
                </div>
                <div className="text-[10px] text-[#8998AE]">
                  {hit.organization} • {hit.source_kind}
                </div>
                <div className="text-[11px] text-[#8998AE]">{hit.snippet}</div>
              </div>
            ))
          )}
        </div>
      )}

      {localDocs.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-bold text-[#E8EEF8] flex items-center gap-1.5">
            <FileText size={14} className="text-[#20C997]" />
            Locally Indexed Documents ({localDocs.length})
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {localDocs.map((d) => (
              <div
                key={d.id}
                className="p-3 rounded-xl bg-[#101827] border border-[#20C997]/25 text-xs space-y-1"
              >
                <div className="font-bold text-[#E8EEF8]">
                  {d.title} <span className="font-mono text-[#20C997]">({d.version})</span>
                </div>
                <div className="text-[10px] text-[#8998AE]">
                  {d.organization} • {d.license_note}
                </div>
                <div className="text-[11px] text-[#607085] line-clamp-2">{d.content}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <div className="py-12 text-center text-xs text-[#8998AE]">Loading source registry...</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((src) => (
            <div
              key={src.id}
              className="p-4 rounded-2xl bg-[#101827] border border-white/[0.08] flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#32D5E8]">
                    {src.organization}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${
                      src.availability === "open-access"
                        ? "bg-[#20C997]/15 text-[#20C997]"
                        : "bg-white/[0.06] text-[#8998AE]"
                    }`}
                  >
                    {src.availability}
                  </span>
                </div>
                <div className="text-sm font-bold text-[#E8EEF8]">{src.title}</div>
                <p className="text-xs text-[#8998AE]">{src.summary}</p>
                <div className="flex flex-wrap gap-1.5">
                  {src.tags.map((t) => (
                    <span
                      key={t}
                      className="px-2 py-0.5 rounded bg-white/[0.05] text-[10px] font-mono text-[#8998AE]"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-white/[0.06] space-y-2">
                <div className="text-[10px] text-[#607085]">
                  Edition/Version: <span className="text-[#8998AE]">{src.edition_or_version}</span>{" "}
                  • Checked: <span className="text-[#8998AE]">{src.accessed_date}</span>
                </div>
                <div className="text-[10px] text-[#607085]">{src.license_note}</div>
                <button
                  type="button"
                  onClick={() => handleOpenLink(src.url)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#32D5E8] hover:underline"
                >
                  <ExternalLink size={12} />
                  Open Official Reference
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
