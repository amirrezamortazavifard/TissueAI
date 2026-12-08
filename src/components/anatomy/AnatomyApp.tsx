import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import {
  Activity,
  ArrowRight,
  BookOpen,
  Box,
  Download,
  FileText,
  FlaskConical,
  Layers,
  Microscope,
  NotebookPen,
  Search,
  Sparkles,
  SplitSquareHorizontal,
  Star,
  Stethoscope,
  X,
} from "lucide-react";
import {
  categories,
  organById,
  organs,
  type CategoryId,
  type Hotspot,
  type Organ,
  type OrganId,
} from "../../lib/anatomy/anatomy-data";
import {
  getOrganPathologyProfile,
  matchOrganToCaseContext,
} from "../../lib/anatomy/pathology-profiles";
import { useCaseContextStore } from "../../stores/case-context-store";
import { useSceneStore } from "../../stores/sceneStore";
import { buildAnatomyHtmlReport } from "./anatomyHtmlReport";
import { OrganViewer, type OrganViewerHandle } from "./OrganViewer";
import "../../styles/anatomy.css";

type WorkspaceNav = "atlas" | "matrix" | "bookmarks";
type InspectorTab = "histology" | "gross" | "notes";

const PREFS_KEY = "tissueai-anatomy-prefs-v2";

interface AnatomyPrefs {
  bookmarks: OrganId[];
  notes: Partial<Record<OrganId, string>>;
}

function loadPrefs(): AnatomyPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { bookmarks: [], notes: {} };
    const parsed = JSON.parse(raw) as Partial<AnatomyPrefs>;
    return {
      bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
      notes: parsed.notes && typeof parsed.notes === "object" ? parsed.notes : {},
    };
  } catch {
    return { bookmarks: [], notes: {} };
  }
}

function defaultCompareTarget(primary: Organ): OrganId {
  const sameCategory = organs.find((o) => o.categoryId === primary.categoryId && o.id !== primary.id);
  if (sameCategory) return sameCategory.id;
  return primary.id === "liver" ? "pancreas" : "liver";
}

function resolveWorkflowRoute(workflow: string): string {
  if (workflow === "Detection") return "/detection";
  if (workflow === "Color Analysis") return "/color-analysis";
  if (workflow === "Trainable AI") return "/trainable";
  return "/segmentation";
}

export function AnatomyApp() {
  const navigate = useNavigate();
  const activeCaseContext = useCaseContextStore((s) => s.activeContext);
  const addSceneObject = useSceneStore((s) => s.addObject);
  const requestFocusSelected = useSceneStore((s) => s.requestFocusSelected);

  const viewerHandleRef = useRef<OrganViewerHandle>(null);

  const matchedCaseOrgan = useMemo(
    () => matchOrganToCaseContext(organs, activeCaseContext),
    [activeCaseContext],
  );

  const [selectedId, setSelectedId] = useState<OrganId>(() => matchedCaseOrgan?.id ?? "liver");
  const [compareMode, setCompareMode] = useState(false);
  const [compareId, setCompareId] = useState<OrganId>(() =>
    defaultCompareTarget(organById[matchedCaseOrgan?.id ?? "liver"]),
  );
  const [navMode, setNavMode] = useState<WorkspaceNav>("atlas");
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("histology");
  const [categoryFilter, setCategoryFilter] = useState<"all" | CategoryId>("all");
  const [query, setQuery] = useState("");
  const [activeHotspot, setActiveHotspot] = useState<Hotspot | null>(null);
  const [lastSnapshot, setLastSnapshot] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [exportingHtml, setExportingHtml] = useState(false);

  const [prefs, setPrefs] = useState<AnatomyPrefs>(loadPrefs);

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage quota errors
    }
  }, [prefs]);

  useEffect(() => {
    if (!statusNotice) return;
    const t = setTimeout(() => setStatusNotice(null), 4000);
    return () => clearTimeout(t);
  }, [statusNotice]);

  const organ = organById[selectedId] ?? organs[0];
  const profile = useMemo(() => getOrganPathologyProfile(organ), [organ]);
  const compareOrgan = compareMode ? organById[compareId] ?? null : null;
  const compareProfile = useMemo(
    () => (compareOrgan ? getOrganPathologyProfile(compareOrgan) : null),
    [compareOrgan],
  );

  const isBookmarked = prefs.bookmarks.includes(organ.id);
  const currentNote = prefs.notes[organ.id] ?? "";

  const toggleBookmark = (id: OrganId) => {
    setPrefs((prev) => {
      const exists = prev.bookmarks.includes(id);
      return {
        ...prev,
        bookmarks: exists ? prev.bookmarks.filter((item) => item !== id) : [...prev.bookmarks, id],
      };
    });
  };

  const updateNote = (id: OrganId, text: string) => {
    setPrefs((prev) => ({
      ...prev,
      notes: { ...prev.notes, [id]: text },
    }));
  };

  const selectOrgan = (id: OrganId) => {
    setSelectedId(id);
    setActiveHotspot(null);
    if (compareId === id) {
      setCompareId(defaultCompareTarget(organById[id]));
    }
    if (navMode === "matrix") {
      setNavMode("atlas");
    }
  };

  const filteredOrgans = useMemo(() => {
    const q = query.trim().toLowerCase();
    return organs.filter((item) => {
      if (navMode === "bookmarks" && !prefs.bookmarks.includes(item.id)) return false;
      if (categoryFilter !== "all" && item.categoryId !== categoryFilter) return false;
      if (!q) return true;

      const prof = getOrganPathologyProfile(item);
      return (
        item.name.toLowerCase().includes(q) ||
        item.scientificName.toLowerCase().includes(q) ||
        item.system.toLowerCase().includes(q) ||
        prof.specialty.toLowerCase().includes(q) ||
        prof.ihcPanels.some((m) => m.toLowerCase().includes(q)) ||
        prof.keyStains.some((s) => s.toLowerCase().includes(q)) ||
        prof.diagnosticEntities.some((d) => d.toLowerCase().includes(q)) ||
        item.hotspots.some((h) => h.label.toLowerCase().includes(q) || h.detail.toLowerCase().includes(q))
      );
    });
  }, [navMode, categoryFilter, query, prefs.bookmarks]);

  const handleSendTo3DStudio = () => {
    addSceneObject({
      name: `${organ.name} (Gross Specimen)`,
      modelType: "custom",
      modelPath: organ.model,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      color: organ.accent,
      visible: true,
      wireframe: false,
      opacity: 0.96,
      materialStyle: "standard",
      preserveOriginalMaterial: true,
    });
    requestFocusSelected();
    navigate("/three");
  };

  const handleOpenWorkflow = () => {
    navigate(resolveWorkflowRoute(profile.recommendedWorkflow));
  };

  const handleOpenKnowledge = () => {
    navigate("/knowledge", {
      state: { searchQuery: profile.knowledgeQuery, specialty: profile.specialty },
    });
  };

  const handleExportHtmlReport = async () => {
    if (exportingHtml) return;
    setExportingHtml(true);
    try {
      const freshSnap = viewerHandleRef.current?.captureSnapshot() ?? lastSnapshot;
      if (freshSnap) setLastSnapshot(freshSnap);

      const caseLabel = activeCaseContext
        ? `${activeCaseContext.accessionNumber} · ${activeCaseContext.specialtyDomain}`
        : undefined;

      const html = buildAnatomyHtmlReport({
        generatedAt: new Date().toLocaleString(),
        organ,
        profile,
        compareOrgan,
        compareProfile,
        snapshotDataUrl: freshSnap,
        notes: currentNote,
        caseLabel,
      });

      const defaultName = `tissueai-specimen-${organ.id}-reference.html`;
      const targetPath = await save({
        title: "Export Interactive Specimen Reference Sheet",
        defaultPath: defaultName,
        filters: [{ name: "Interactive HTML", extensions: ["html"] }],
      });
      if (!targetPath) return;

      await invoke("write_text_file", { path: targetPath, content: html });
      setStatusNotice(`Exported interactive HTML reference sheet for ${organ.name}.`);
    } catch (err) {
      setStatusNotice(`HTML export failed: ${String(err)}`);
    } finally {
      setExportingHtml(false);
    }
  };

  return (
    <div className="anat-app-shell">
      {/* Top Clinical Toolbar */}
      <header className="anat-topbar">
        <div className="anat-brand">
          <div className="anat-brand-icon">
            <Stethoscope size={18} />
          </div>
          <div>
            <div className="anat-brand-title">
              <strong>Specimen &amp; Pathology Atlas</strong>
              <span className="anat-count-pill">{organs.length} 3D Specimens</span>
            </div>
            <p className="anat-brand-sub">Gross-to-histology reference, IHC panels &amp; CAP sampling protocols</p>
          </div>
        </div>

        <nav className="anat-main-nav" aria-label="Atlas workspace views">
          <button
            type="button"
            className={navMode === "atlas" ? "active" : ""}
            onClick={() => setNavMode("atlas")}
          >
            <Box size={14} />
            <span>3D Workstation</span>
          </button>
          <button
            type="button"
            className={navMode === "matrix" ? "active" : ""}
            onClick={() => setNavMode("matrix")}
          >
            <Layers size={14} />
            <span>Systems &amp; IHC Index</span>
          </button>
          <button
            type="button"
            className={navMode === "bookmarks" ? "active" : ""}
            onClick={() => setNavMode("bookmarks")}
          >
            <Star size={14} />
            <span>Pinned ({prefs.bookmarks.length})</span>
          </button>
        </nav>

        <div className="anat-topbar-right">
          <label className="anat-search-box">
            <Search size={14} />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search organ, IHC (TTF-1, PAX8), stain, lesion..."
            />
            {query && (
              <button
                type="button"
                className="anat-clear-search"
                onClick={() => setQuery("")}
                aria-label="Clear filter"
              >
                <X size={12} />
              </button>
            )}
          </label>

          <button
            type="button"
            className="anat-export-btn"
            onClick={handleExportHtmlReport}
            disabled={exportingHtml}
            title="Export Interactive HTML Specimen Reference Sheet"
          >
            <Download size={14} />
            <span>{exportingHtml ? "Exporting..." : "HTML Report"}</span>
          </button>
        </div>
      </header>

      {/* Active Case Context Correlation Bar */}
      {activeCaseContext && (
        <div className="anat-case-bar">
          <div className="anat-case-meta">
            <Activity size={14} />
            <span>
              Active Case <strong>{activeCaseContext.accessionNumber}</strong> ·{" "}
              {activeCaseContext.specialtyDomain}
              {activeCaseContext.specimenLabel ? ` (${activeCaseContext.specimenLabel})` : ""}
            </span>
          </div>
          {matchedCaseOrgan ? (
            matchedCaseOrgan.id === organ.id ? (
              <span className="anat-case-badge matched">Viewing Matched Reference Specimen</span>
            ) : (
              <button
                type="button"
                className="anat-case-jump"
                onClick={() => selectOrgan(matchedCaseOrgan.id)}
              >
                <Sparkles size={13} />
                <span>Jump to {matchedCaseOrgan.name}</span>
                <ArrowRight size={13} />
              </button>
            )
          ) : (
            <span className="anat-case-badge">Use filter bar to select target organ</span>
          )}
        </div>
      )}

      {statusNotice && (
        <div className="anat-status-toast" role="status">
          <span>{statusNotice}</span>
        </div>
      )}

      {/* Main Content View */}
      {navMode === "matrix" ? (
        <section className="anat-matrix-shell" aria-label="Systems and IHC Reference Table">
          <div className="anat-matrix-header">
            <div>
              <h2>Organ Systems &amp; Diagnostic IHC Reference Index</h2>
              <p>Click any row to open the interactive 3D specimen, section cut viewer, and CAP sampling checklist.</p>
            </div>
            <div className="anat-filter-pills">
              <button
                type="button"
                className={categoryFilter === "all" ? "active" : ""}
                onClick={() => setCategoryFilter("all")}
              >
                All ({organs.length})
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  className={categoryFilter === cat.id ? "active" : ""}
                  onClick={() => setCategoryFilter(cat.id)}
                >
                  {cat.label.replace(" System", "")}
                </button>
              ))}
            </div>
          </div>

          <div className="anat-matrix-table-wrap">
            <table className="anat-matrix-table">
              <thead>
                <tr>
                  <th>Specimen</th>
                  <th>Pathology Specialty</th>
                  <th>Core IHC Panels</th>
                  <th>Special Stains</th>
                  <th>Recommended Module</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredOrgans.map((item) => {
                  const prof = getOrganPathologyProfile(item);
                  const active = item.id === organ.id;
                  return (
                    <tr
                      key={item.id}
                      className={active ? "selected" : ""}
                      onClick={() => selectOrgan(item.id)}
                    >
                      <td>
                        <div className="anat-table-organ">
                          <span className="anat-swatch" style={{ background: item.accent }} />
                          <div>
                            <strong>{item.name}</strong>
                            <small>{item.scientificName}</small>
                          </div>
                        </div>
                      </td>
                      <td>{prof.specialty}</td>
                      <td>
                        <div className="anat-mini-tags">
                          {prof.ihcPanels.slice(0, 3).map((p) => (
                            <span key={p}>{p}</span>
                          ))}
                        </div>
                      </td>
                      <td>
                        <div className="anat-mini-tags stains">
                          {prof.keyStains.slice(0, 2).map((s) => (
                            <span key={s}>{s}</span>
                          ))}
                        </div>
                      </td>
                      <td>
                        <span className="anat-workflow-badge">{prof.recommendedWorkflow}</span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="anat-open-row-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            selectOrgan(item.id);
                          }}
                        >
                          Inspect 3D
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <main className="anat-workspace">
          {/* Left Specimen Library */}
          <aside className="anat-organ-library" aria-label="Specimen Library">
            <div className="anat-panel-heading">
              <div>
                <h3>Specimen Library</h3>
                <span>{filteredOrgans.length} of {organs.length} models</span>
              </div>
              <select
                className="anat-category-select"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as "all" | CategoryId)}
                aria-label="Filter by anatomical system"
              >
                <option value="all">All Organ Systems</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="anat-organ-list">
              {filteredOrgans.length === 0 ? (
                <div className="anat-empty-list">
                  <p>No specimen matches "{query}"</p>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery("");
                      setCategoryFilter("all");
                      setNavMode("atlas");
                    }}
                  >
                    Reset Filters
                  </button>
                </div>
              ) : (
                filteredOrgans.map((item) => {
                  const prof = getOrganPathologyProfile(item);
                  const active = item.id === organ.id;
                  const starred = prefs.bookmarks.includes(item.id);
                  const isCaseMatch = matchedCaseOrgan?.id === item.id;
                  return (
                    <div
                      key={item.id}
                      className={`anat-organ-item ${active ? "active" : ""} ${isCaseMatch ? "case-match" : ""}`}
                      style={{ "--item-accent": item.accent } as React.CSSProperties}
                    >
                      <button
                        type="button"
                        className="anat-organ-select-btn"
                        onClick={() => selectOrgan(item.id)}
                      >
                        <span className="anat-organ-dot" style={{ background: item.accent }} />
                        <span className="anat-organ-meta">
                          <strong>{item.name}</strong>
                          <small>{prof.specialty}</small>
                        </span>
                        <span className="anat-organ-badges">
                          {isCaseMatch && <i className="anat-case-dot" title="Matches Active Case" />}
                          <span className="anat-hotspot-count">{item.hotspots.length}</span>
                        </span>
                      </button>
                      <button
                        type="button"
                        className={`anat-star-btn ${starred ? "active" : ""}`}
                        onClick={() => toggleBookmark(item.id)}
                        title={starred ? "Remove bookmark" : "Bookmark specimen"}
                        aria-label={`Bookmark ${item.name}`}
                      >
                        <Star size={13} fill={starred ? "currentColor" : "none"} />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </aside>

          {/* Center Interactive 3D Specimen Viewport */}
          <OrganViewer
            ref={viewerHandleRef}
            organ={organ}
            compareMode={compareMode}
            onToggleCompare={() => setCompareMode((v) => !v)}
            onSelectHotspot={setActiveHotspot}
            onSnapshotSaved={(url) => {
              setLastSnapshot(url);
              setStatusNotice(`Saved PNG snapshot of ${organ.name}.`);
            }}
          />

          {/* Right Pathology & Clinical Dossier */}
          <aside className="anat-info-panel" aria-label="Pathology Specimen Details">
            <div className="anat-dossier-header">
              <div>
                <span className="anat-specialty-badge">{profile.specialty}</span>
                <h1>{organ.name}</h1>
                <p className="anat-latin-sub">{organ.scientificName} · {organ.system}</p>
              </div>
              <button
                type="button"
                className={`anat-bookmark-btn ${isBookmarked ? "active" : ""}`}
                onClick={() => toggleBookmark(organ.id)}
                title="Pin specimen"
              >
                <Star size={15} fill={isBookmarked ? "currentColor" : "none"} />
              </button>
            </div>

            {activeHotspot && (
              <div
                className="anat-active-landmark-card"
                style={{ "--hotspot-accent": activeHotspot.color } as React.CSSProperties}
              >
                <div className="anat-landmark-title">
                  <span style={{ background: activeHotspot.color }} />
                  <strong>Landmark: {activeHotspot.label}</strong>
                </div>
                <p>{activeHotspot.detail}</p>
              </div>
            )}

            <div className="anat-inspector-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === "histology"}
                className={inspectorTab === "histology" ? "active" : ""}
                onClick={() => setInspectorTab("histology")}
              >
                <Microscope size={13} />
                <span>Histology &amp; IHC</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === "gross"}
                className={inspectorTab === "gross" ? "active" : ""}
                onClick={() => setInspectorTab("gross")}
              >
                <FlaskConical size={13} />
                <span>Gross &amp; CAP</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === "notes"}
                className={inspectorTab === "notes" ? "active" : ""}
                onClick={() => setInspectorTab("notes")}
              >
                <NotebookPen size={13} />
                <span>Notes</span>
              </button>
            </div>

            {inspectorTab === "histology" && (
              <div className="anat-dossier-body">
                <div className="anat-clinical-card">
                  <h4>Normal Baseline Histology</h4>
                  <p>{profile.normalHistology}</p>
                </div>

                <div className="anat-clinical-card">
                  <h4>Core IHC Antibody Panel</h4>
                  <div className="anat-chip-cloud ihc">
                    {profile.ihcPanels.map((marker) => (
                      <span key={marker}>{marker}</span>
                    ))}
                  </div>
                </div>

                <div className="anat-clinical-card">
                  <h4>Special &amp; Histochemical Stains</h4>
                  <div className="anat-chip-cloud stains">
                    {profile.keyStains.map((stain) => (
                      <span key={stain}>{stain}</span>
                    ))}
                  </div>
                </div>

                <div className="anat-clinical-card">
                  <h4>Key Diagnostic Entities (WHO)</h4>
                  <ul className="anat-dx-list">
                    {profile.diagnosticEntities.map((entity) => (
                      <li key={entity}>{entity}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {inspectorTab === "gross" && (
              <div className="anat-dossier-body">
                <dl className="anat-key-facts">
                  <div>
                    <dt>Gross Size</dt>
                    <dd>{organ.size}</dd>
                  </div>
                  <div>
                    <dt>Reference Mass</dt>
                    <dd>{organ.weight}</dd>
                  </div>
                  <div>
                    <dt>Anatomic Location</dt>
                    <dd>{organ.location}</dd>
                  </div>
                  <div>
                    <dt>Histologic Composition</dt>
                    <dd>{organ.tissue}</dd>
                  </div>
                  <div>
                    <dt>Vascular Supply</dt>
                    <dd>{organ.bloodSupply}</dd>
                  </div>
                </dl>

                <div className="anat-clinical-card">
                  <h4>Gross Dissection &amp; CAP Margin Protocol</h4>
                  <p>{profile.grossSampling}</p>
                </div>

                <div className="anat-clinical-card">
                  <h4>Anatomical Summary &amp; Clinical Relevance</h4>
                  <p>{organ.description}</p>
                  <p className="anat-medical-highlight">{organ.medical}</p>
                </div>
              </div>
            )}

            {inspectorTab === "notes" && (
              <div className="anat-dossier-body">
                <div className="anat-clinical-card">
                  <h4>Pathologist Bench Notes — {organ.name}</h4>
                  <textarea
                    className="anat-notes-textarea"
                    rows={7}
                    value={currentNote}
                    onChange={(e) => updateNote(organ.id, e.target.value)}
                    placeholder={`Record specimen grossing notes, stain reminders, or case correlation observations for ${organ.name}...`}
                  />
                  <small className="anat-notes-hint">
                    Saved automatically locally and embedded in exported Interactive HTML Reference Sheets.
                  </small>
                </div>
              </div>
            )}

            {/* TissueAI Bridge Actions */}
            <div className="anat-bridge-actions">
              <button
                type="button"
                className="anat-bridge-btn primary"
                onClick={handleSendTo3DStudio}
                title="Import this 3D specimen mesh into 3D Tissue Studio for µm measurement and combined scene inspection"
              >
                <Box size={14} />
                <span>Send to 3D Studio</span>
              </button>
              <button
                type="button"
                className="anat-bridge-btn"
                onClick={handleOpenWorkflow}
                title={`Launch recommended TissueAI analysis module: ${profile.recommendedWorkflow}`}
              >
                <FileText size={14} />
                <span>Run {profile.recommendedWorkflow}</span>
              </button>
              <button
                type="button"
                className="anat-bridge-btn"
                onClick={handleOpenKnowledge}
                title="Search WHO / CAP / ICCR guidelines in Pathology Knowledge Library"
              >
                <BookOpen size={14} />
                <span>WHO / CAP Docs</span>
              </button>
            </div>
          </aside>
        </main>
      )}

      {/* Side-by-Side Clinical Specimen Comparison Panel */}
      {compareOrgan && compareProfile && navMode !== "matrix" && (
        <section className="anat-compare-strip" aria-label="Comparative Organ Pathology">
          <div className="anat-compare-head">
            <div className="anat-compare-title">
              <SplitSquareHorizontal size={15} />
              <strong>Comparative Reference: {organ.name}</strong>
              <span>vs</span>
              <select
                value={compareId}
                onChange={(e) => setCompareId(e.target.value as OrganId)}
                aria-label="Select reference organ for comparison"
              >
                {organs
                  .filter((item) => item.id !== organ.id)
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} ({getOrganPathologyProfile(item).specialty})
                    </option>
                  ))}
              </select>
            </div>
            <button
              type="button"
              className="anat-compare-close"
              onClick={() => setCompareMode(false)}
              aria-label="Close comparison panel"
            >
              <X size={14} />
            </button>
          </div>

          <div className="anat-compare-grid">
            <div className="anat-compare-col">
              <h4>{organ.name} · {profile.specialty}</h4>
              <p><strong>Baseline:</strong> {profile.normalHistology}</p>
              <p><strong>IHC:</strong> {profile.ihcPanels.join(", ")}</p>
              <p><strong>Stains:</strong> {profile.keyStains.join(", ")}</p>
              <p><strong>Vascular:</strong> {organ.bloodSupply}</p>
            </div>
            <div className="anat-compare-col">
              <h4>{compareOrgan.name} · {compareProfile.specialty}</h4>
              <p><strong>Baseline:</strong> {compareProfile.normalHistology}</p>
              <p><strong>IHC:</strong> {compareProfile.ihcPanels.join(", ")}</p>
              <p><strong>Stains:</strong> {compareProfile.keyStains.join(", ")}</p>
              <p><strong>Vascular:</strong> {compareOrgan.bloodSupply}</p>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
