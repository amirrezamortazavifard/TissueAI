import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Download,
  Trash2,
  HardDrive,
  Star,
  ArrowUp,
  ArrowDown,
  Filter,
  Play,
  Eye,
  AlertTriangle,
  Info,
  Copy,
  Check,
  X,
} from "lucide-react";
import type { ModelInfo, DownloadProgress, SystemInfo, ServerStatus } from "../types";
import {
  formatSize,
  quantSortKey,
  isImatrixFile,
  estimateModelFit,
  FIT_BADGE_META,
} from "../format";

function QuantBadge({ quant }: { quant: string }) {
  return (
    <span className="badge-blue text-[10px] font-medium px-1.5 py-0.5 rounded">
      {quant}
    </span>
  );
}

type SortCol = "name" | "params" | "quant" | "size" | "ctx";
type SortDir = "asc" | "desc";

interface InstalledTabProps {
  installed: ModelInfo[];
  favorites: string[];
  downloads: Record<string, DownloadProgress>;
  systemInfo?: SystemInfo | null;
  serverStatus?: ServerStatus;
  selectedServerModel?: string | null;
  onToggleFavorite: (id: string) => void;
  onDeleteModel: (path: string) => void;
  onSelectForServer?: (model: ModelInfo) => void;
  onNavigateToBrowse?: () => void;
}

export default function InstalledTab({
  installed,
  favorites,
  downloads,
  systemInfo,
  serverStatus,
  selectedServerModel,
  onToggleFavorite,
  onDeleteModel,
  onSelectForServer,
  onNavigateToBrowse,
}: InstalledTabProps) {
  const [sortCol, setSortCol] = useState<SortCol>("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [explicitSort, setExplicitSort] = useState(false);
  const [nameFilter, setNameFilter] = useState("");
  const [quantFilter, setQuantFilter] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ModelInfo | null>(null);
  const [inspectingModel, setInspectingModel] = useState<ModelInfo | null>(null);
  const [copiedPath, setCopiedPath] = useState(false);

  const performDelete = async (m: ModelInfo) => {
    setDeletingId(m.id);
    setConfirmDelete(null);
    try {
      await invoke("llm_delete_model", { path: m.path });
      onDeleteModel(m.path);
    } catch (e) {
      console.error("Failed to delete model:", e);
    } finally {
      setDeletingId(null);
    }
  };

  const handleCopyPath = (path: string) => {
    navigator.clipboard.writeText(path);
    setCopiedPath(true);
    setTimeout(() => setCopiedPath(false), 1800);
  };

  const filtered = installed
    .filter((m) => !isImatrixFile(m.filename))
    .filter(
      (m) =>
        !nameFilter ||
        m.name.toLowerCase().includes(nameFilter.toLowerCase()) ||
        m.filename.toLowerCase().includes(nameFilter.toLowerCase())
    )
    .filter(
      (m) =>
        !quantFilter ||
        (m.quant ?? "").toLowerCase().includes(quantFilter.toLowerCase())
    );

  const sorted = [...filtered].sort((a, b) => {
    if (!explicitSort) {
      const aFav = favorites.includes(a.id) ? 0 : 1;
      const bFav = favorites.includes(b.id) ? 0 : 1;
      if (aFav !== bFav) return aFav - bFav;
    }
    let cmp = 0;
    switch (sortCol) {
      case "name":
        cmp = a.name.localeCompare(b.name);
        break;
      case "params":
        cmp = parseFloat(a.params_b ?? "0") - parseFloat(b.params_b ?? "0");
        break;
      case "quant":
        cmp = quantSortKey(a.quant) - quantSortKey(b.quant);
        break;
      case "size":
        cmp = a.size_bytes - b.size_bytes;
        break;
      case "ctx":
        cmp = (a.context_length ?? 0) - (b.context_length ?? 0);
        break;
    }
    return sortDir === "asc" ? cmp : -cmp;
  });

  const toggleSort = (col: SortCol) => {
    if (sortCol === col) {
      setSortDir(sortDir === "asc" ? "desc" : "asc");
    } else {
      setSortCol(col);
      setSortDir("asc");
    }
    setExplicitSort(true);
  };

  const SortIcon = ({ col }: { col: SortCol }) =>
    sortCol === col ? (
      sortDir === "asc" ? <ArrowUp size={10} /> : <ArrowDown size={10} />
    ) : (
      <ArrowUp size={10} className="opacity-0 group-hover:opacity-30" />
    );

  const runningModelPath =
    serverStatus?.type === "running" || serverStatus?.type === "starting"
      ? selectedServerModel
      : null;

  return (
    <div>
      {Object.keys(downloads).length > 0 && (
        <div className="mb-4 glass-card-static p-4">
          <div className="flex items-center gap-2 mb-2.5">
            <Download size={14} className="text-[var(--primary)]" />
            <span className="text-xs font-semibold" style={{ color: "var(--text-1)" }}>
              Downloading GGUF Files
            </span>
          </div>
          <div className="space-y-2.5">
            {Object.entries(downloads).map(([filename, dl]) => (
              <div key={filename}>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-mono truncate mr-3" style={{ color: "var(--text-2)" }}>
                    {filename}
                  </span>
                  <span className="text-[10px] font-mono shrink-0" style={{ color: "var(--text-4)" }}>
                    {dl.percent.toFixed(1)}% ({formatSize(dl.bytes_downloaded)} / {formatSize(dl.total_bytes)})
                  </span>
                </div>
                <div className="h-1 rounded-full overflow-hidden" style={{ background: "var(--bg-3)" }}>
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${dl.percent}%`, background: "var(--primary)" }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {installed.length === 0 ? (
        <div className="text-center py-16 glass-card-static">
          <HardDrive size={36} className="mx-auto mb-4 text-hint" />
          <p className="text-sm" style={{ color: "var(--text-2)" }}>
            No local GGUF models installed yet.
          </p>
          {onNavigateToBrowse && (
            <button
              className="mt-3 px-4 py-1.5 rounded-lg text-xs font-semibold"
              style={{
                background: "var(--primary)",
                color: "var(--primary-foreground, #080D18)",
              }}
              onClick={onNavigateToBrowse}
            >
              Browse HuggingFace Hub →
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Filter row */}
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <div className="flex items-center gap-2 flex-1 min-w-[200px]">
              <Filter size={12} className="text-hint" />
              <input
                className="glass-input text-xs !py-1.5 !px-3 flex-1"
                placeholder="Filter by model or filename…"
                value={nameFilter}
                onChange={(e) => setNameFilter(e.target.value)}
              />
            </div>
            <input
              className="glass-input text-xs !py-1.5 !px-3 w-28"
              placeholder="Quant (Q4)…"
              value={quantFilter}
              onChange={(e) => setQuantFilter(e.target.value)}
            />
            <span className="text-xs font-mono" style={{ color: "var(--text-4)" }}>
              {sorted.length} model{sorted.length !== 1 ? "s" : ""} •{" "}
              {formatSize(sorted.reduce((sum, m) => sum + m.size_bytes, 0))}
            </span>
          </div>

          {/* Table header */}
          <div
            className="flex items-center gap-2 px-4 py-2.5 select-none"
            style={{ borderBottom: "1px solid var(--border-2)" }}
          >
            <button
              className="w-6 flex justify-center"
              title="Reset to favorites-first"
              onClick={() => {
                setSortCol("name");
                setSortDir("asc");
                setExplicitSort(false);
              }}
            >
              <Star
                size={10}
                style={{
                  color: explicitSort ? "var(--text-4)" : "rgba(245,158,11,0.85)",
                }}
              />
            </button>
            <button
              className="flex-1 flex items-center gap-1 group text-left text-[10px] font-semibold uppercase tracking-wider"
              style={{ color: "var(--text-4)" }}
              onClick={() => toggleSort("name")}
            >
              Model <SortIcon col="name" />
            </button>
            <span
              className="hidden md:block w-24 text-center text-[10px] font-semibold uppercase tracking-wider"
              style={{ color: "var(--text-4)" }}
            >
              HW Fit
            </span>
            <button
              className="w-14 flex items-center gap-1 group justify-end text-[10px] font-semibold uppercase tracking-wider"
              style={{ color: "var(--text-4)" }}
              onClick={() => toggleSort("params")}
            >
              Params <SortIcon col="params" />
            </button>
            <button
              className="w-20 flex items-center gap-1 group justify-end text-[10px] font-semibold uppercase tracking-wider"
              style={{ color: "var(--text-4)" }}
              onClick={() => toggleSort("quant")}
            >
              Quant <SortIcon col="quant" />
            </button>
            <button
              className="hidden sm:flex w-14 items-center gap-1 group justify-end text-[10px] font-semibold uppercase tracking-wider"
              style={{ color: "var(--text-4)" }}
              onClick={() => toggleSort("ctx")}
            >
              Ctx <SortIcon col="ctx" />
            </button>
            <button
              className="w-20 flex items-center gap-1 group justify-end text-[10px] font-semibold uppercase tracking-wider"
              style={{ color: "var(--text-4)" }}
              onClick={() => toggleSort("size")}
            >
              Size <SortIcon col="size" />
            </button>
            <span className="w-28 text-right text-[10px] font-semibold uppercase tracking-wider" style={{ color: "var(--text-4)" }}>
              Actions
            </span>
          </div>

          {/* Table rows */}
          <div>
            {sorted.map((m) => {
              const isFav = favorites.includes(m.id);
              const fit = estimateModelFit(m.size_bytes, systemInfo);
              const fitMeta = fit !== "unknown" ? FIT_BADGE_META[fit] : null;
              const isLoaded = runningModelPath === m.path || runningModelPath === m.filename;

              return (
                <div
                  key={m.id}
                  className="flex items-center gap-2 px-4 py-2.5 transition-colors hover:bg-white/[0.03]"
                  style={{ borderBottom: "1px solid var(--border-1)" }}
                >
                  <button
                    className="w-6 flex justify-center shrink-0 transition-transform hover:scale-110"
                    onClick={() => onToggleFavorite(m.id)}
                    title={isFav ? "Remove from favorites" : "Add to favorites"}
                  >
                    <Star
                      size={13}
                      className={isFav ? "fill-amber-400" : ""}
                      style={{
                        color: isFav ? "#fbbf24" : "var(--text-4)",
                      }}
                    />
                  </button>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="text-sm font-medium truncate" style={{ color: "var(--text-1)" }}>
                        {m.name}
                      </p>
                      {m.is_vision && m.mmproj_path && (
                        <span
                          className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded shrink-0"
                          style={{ background: "rgba(50, 213, 232, 0.14)", color: "var(--primary)" }}
                          title={`Vision encoder paired: ${m.mmproj_path}`}
                        >
                          <Eye size={10} /> Vision
                        </span>
                      )}
                      {m.is_vision && !m.mmproj_path && (
                        <span
                          className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded shrink-0"
                          style={{ background: "rgba(245, 158, 11, 0.14)", color: "#fbbf24" }}
                          title="Vision model is missing paired mmproj GGUF file"
                        >
                          <AlertTriangle size={10} /> No mmproj
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] truncate font-mono" style={{ color: "var(--text-4)" }}>
                      {m.filename}
                    </p>
                  </div>

                  <div className="hidden md:flex w-24 justify-center">
                    {fitMeta ? (
                      <span
                        className="text-[10px] font-medium px-1.5 py-0.5 rounded shrink-0"
                        style={{ background: fitMeta.bg, color: fitMeta.color }}
                        title={fitMeta.title}
                      >
                        {fitMeta.label}
                      </span>
                    ) : (
                      <span className="text-[10px]" style={{ color: "var(--text-4)" }}>
                        —
                      </span>
                    )}
                  </div>

                  <span className="w-14 text-right text-xs" style={{ color: "var(--text-3)" }}>
                    {m.params_b ?? "—"}
                  </span>
                  <span className="w-20 text-right">
                    {m.quant ? (
                      <QuantBadge quant={m.quant} />
                    ) : (
                      <span className="text-xs" style={{ color: "var(--text-4)" }}>
                        —
                      </span>
                    )}
                  </span>
                  <span className="hidden sm:block w-14 text-right text-xs" style={{ color: "var(--text-3)" }}>
                    {m.context_length ? `${(m.context_length / 1024).toFixed(0)}K` : "—"}
                  </span>
                  <span className="w-20 text-right text-xs font-mono" style={{ color: "var(--text-3)" }}>
                    {formatSize(m.size_bytes)}
                  </span>

                  <div className="w-28 flex items-center justify-end gap-1 shrink-0">
                    {onSelectForServer && (
                      <button
                        type="button"
                        onClick={() => onSelectForServer(m)}
                        disabled={isLoaded}
                        className="px-2 py-1 rounded-md text-[10px] font-semibold flex items-center gap-1 transition-colors"
                        style={{
                          background: isLoaded
                            ? "rgba(34, 197, 94, 0.16)"
                            : "rgba(50, 213, 232, 0.14)",
                          color: isLoaded ? "#4ade80" : "var(--primary)",
                        }}
                        title={isLoaded ? "Currently loaded on local server" : "Load & start in local server"}
                      >
                        <Play size={10} />
                        {isLoaded ? "Active" : "Run"}
                      </button>
                    )}
                    <button
                      type="button"
                      className="p-1.5 rounded-md hover:bg-white/10"
                      style={{ color: "var(--text-4)" }}
                      onClick={() => setInspectingModel(m)}
                      title="Inspect model metadata & path"
                    >
                      <Info size={13} />
                    </button>
                    <button
                      type="button"
                      className="p-1.5 rounded-md hover:bg-red-500/15 text-[var(--text-4)] hover:text-red-400"
                      onClick={() => setConfirmDelete(m)}
                      disabled={deletingId === m.id}
                      title="Delete model file"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              );
            })}

            {sorted.length === 0 && filtered.length === 0 && installed.length > 0 && (
              <p className="text-sm py-8 text-center" style={{ color: "var(--text-4)" }}>
                No models match the filter.
              </p>
            )}
          </div>
        </>
      )}

      {/* Safe Delete Confirmation Modal */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(0, 0, 0, 0.65)", backdropFilter: "blur(6px)" }}
          onClick={() => setConfirmDelete(null)}
        >
          <div
            className="max-w-md w-full rounded-2xl p-5 space-y-4"
            style={{
              background: "var(--surface-elevated, #151F30)",
              border: "1px solid var(--border-2)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-red-500/15 text-red-400 shrink-0">
                <AlertTriangle size={18} />
              </div>
              <div>
                <h3 className="text-sm font-bold" style={{ color: "var(--text-1)" }}>
                  Delete Local Model?
                </h3>
                <p className="text-xs mt-1" style={{ color: "var(--text-3)" }}>
                  This permanently deletes <strong className="font-mono">{confirmDelete.filename}</strong>{" "}
                  and frees <strong>{formatSize(confirmDelete.size_bytes)}</strong> from disk.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="btn-glass !text-xs"
                onClick={() => setConfirmDelete(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-red-500 text-white hover:bg-red-600"
                onClick={() => performDelete(confirmDelete)}
              >
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GGUF Metadata Inspector Modal */}
      {inspectingModel && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(0, 0, 0, 0.65)", backdropFilter: "blur(6px)" }}
          onClick={() => setInspectingModel(null)}
        >
          <div
            className="max-w-lg w-full rounded-2xl p-5 space-y-4"
            style={{
              background: "var(--surface-elevated, #151F30)",
              border: "1px solid var(--border-2)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold truncate" style={{ color: "var(--text-1)" }}>
                {inspectingModel.name}
              </h3>
              <button
                type="button"
                className="p-1 rounded-lg hover:bg-white/10 text-[var(--text-4)]"
                onClick={() => setInspectingModel(null)}
              >
                <X size={15} />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <div className="p-2.5 rounded-lg" style={{ background: "var(--bg-2)" }}>
                <span className="text-[10px] uppercase block mb-1" style={{ color: "var(--text-4)" }}>
                  File Path
                </span>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] break-all" style={{ color: "var(--text-2)" }}>
                    {inspectingModel.path}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyPath(inspectingModel.path)}
                    className="p-1 rounded hover:bg-white/10 shrink-0 text-[var(--text-3)]"
                    title="Copy path"
                  >
                    {copiedPath ? <Check size={13} className="text-green-400" /> : <Copy size={13} />}
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded-lg" style={{ background: "var(--bg-2)" }}>
                  <span className="text-[10px] uppercase block" style={{ color: "var(--text-4)" }}>
                    Quantization / Params
                  </span>
                  <span className="font-semibold" style={{ color: "var(--text-1)" }}>
                    {inspectingModel.quant || "—"} • {inspectingModel.params_b || "—"}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg" style={{ background: "var(--bg-2)" }}>
                  <span className="text-[10px] uppercase block" style={{ color: "var(--text-4)" }}>
                    Disk Size / Split Parts
                  </span>
                  <span className="font-semibold" style={{ color: "var(--text-1)" }}>
                    {formatSize(inspectingModel.size_bytes)} • {inspectingModel.split_files.length || 1} file(s)
                  </span>
                </div>
              </div>
              {inspectingModel.mmproj_path && (
                <div className="p-2.5 rounded-lg" style={{ background: "var(--bg-2)" }}>
                  <span className="text-[10px] uppercase block" style={{ color: "var(--text-4)" }}>
                    Paired Vision Projector (mmproj)
                  </span>
                  <span className="font-mono text-[11px] break-all" style={{ color: "var(--primary)" }}>
                    {inspectingModel.mmproj_path}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
