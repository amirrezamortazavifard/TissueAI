import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useNavigate } from "react-router-dom";
import {
  Microscope,
  FolderOpen,
  RefreshCw,
  ScanSearch,
  Cpu,
  Layers,
  AlertCircle,
  Bot,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import { useAppSettings } from "@/hooks/useAppSettings";
import OnnxDynamicCatalogPanel from "@/components/pathology/OnnxDynamicCatalogPanel";
import { formatSize } from "../format";

export interface OnnxModelMetadata {
  model_path: string;
  file_name: string;
  class_count: number;
  class_names: string[];
  input_width: number;
  input_height: number;
  execution_provider: string;
  file_size_bytes: number;
}

interface PathologyOnnxTabProps {
  onCountChange?: (count: number) => void;
}

export default function PathologyOnnxTab({ onCountChange }: PathologyOnnxTabProps) {
  const navigate = useNavigate();
  const { settings, updateSetting, saveSettings } = useAppSettings();

  const [modelsDir, setModelsDir] = useState<string>(settings.default_models_dir || "");
  const [modelFiles, setModelFiles] = useState<string[]>([]);
  const [metadataMap, setMetadataMap] = useState<Record<string, OnnxModelMetadata>>({});
  const [inspectingFile, setInspectingFile] = useState<string | null>(null);
  const [inspectingAll, setInspectingAll] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDirectoryModels = useCallback(
    async (explicitDir?: string) => {
      setLoading(true);
      setError(null);
      try {
        const dir =
          explicitDir ||
          settings.default_models_dir ||
          (await invoke<string>("get_models_directory"));
        setModelsDir(dir);
        const list = await invoke<string[]>("list_models_in_directory", {
          directory: dir,
        }).catch(() => []);
        setModelFiles(list);
        onCountChange?.(list.length);
      } catch (e) {
        setError(String(e));
      } finally {
        setLoading(false);
      }
    },
    [settings.default_models_dir, onCountChange]
  );

  useEffect(() => {
    loadDirectoryModels();
  }, [loadDirectoryModels]);

  const handleBrowseFolder = async () => {
    const selected = await open({
      directory: true,
      title: "Select Pathology ONNX Models Directory",
    });
    const dir = Array.isArray(selected) ? selected[0] : selected;
    if (!dir) return;
    updateSetting("default_models_dir", dir);
    await saveSettings({ default_models_dir: dir });
    setMetadataMap({});
    await loadDirectoryModels(dir);
  };

  const inspectOne = async (filename: string) => {
    setInspectingFile(filename);
    setError(null);
    try {
      const info = await invoke<OnnxModelMetadata>("inspect_detection_model", {
        modelPath: null,
        modelsDir: modelsDir || null,
        modelName: filename,
        executionProvider: settings.execution_provider || "cpu",
      });
      setMetadataMap((prev) => ({ ...prev, [filename]: info }));
    } catch (e) {
      setError(`Failed to inspect ${filename}: ${String(e)}`);
    } finally {
      setInspectingFile(null);
    }
  };

  const inspectAll = async () => {
    if (modelFiles.length === 0) return;
    setInspectingAll(true);
    setError(null);
    for (const file of modelFiles) {
      try {
        const info = await invoke<OnnxModelMetadata>("inspect_detection_model", {
          modelPath: null,
          modelsDir: modelsDir || null,
          modelName: file,
          executionProvider: settings.execution_provider || "cpu",
        });
        setMetadataMap((prev) => ({ ...prev, [file]: info }));
      } catch (e) {
        setError(`Failed to inspect ${file}: ${String(e)}`);
      }
    }
    setInspectingAll(false);
  };

  const toggleExecutionProvider = async (next: "cpu" | "gpu") => {
    updateSetting("execution_provider", next);
    await saveSettings({ execution_provider: next });
  };

  return (
    <div className="space-y-4">
      <OnnxDynamicCatalogPanel onModelInstalled={() => loadDirectoryModels()} />
      {error && (
        <div
          className="glass-card-static p-3.5 flex items-center justify-between gap-3"
          style={{
            background: "rgba(239, 68, 68, 0.08)",
            border: "1px solid rgba(239, 68, 68, 0.25)",
          }}
        >
          <div className="flex items-center gap-2 text-xs text-red-400">
            <AlertCircle size={14} className="shrink-0" />
            <span>{error}</span>
          </div>
          <button
            className="text-xs text-red-300 hover:underline shrink-0"
            onClick={() => setError(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Registry Folder & Execution Provider Header Card */}
      <div className="glass-card-static p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
            style={{
              background: "rgba(50, 213, 232, 0.12)",
              border: "1px solid rgba(50, 213, 232, 0.25)",
              color: "var(--primary)",
            }}
          >
            <Microscope size={18} />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold" style={{ color: "var(--text-1)" }}>
              Pathology ONNX Model Directory
            </p>
            <p
              className="text-xs font-mono truncate mt-0.5"
              style={{ color: "var(--text-4)" }}
              title={modelsDir}
            >
              {modelsDir || "Resolving default directory..."}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div
            className="flex items-center p-0.5 rounded-lg"
            style={{ background: "var(--bg-2)", border: "1px solid var(--border-1)" }}
          >
            {(["cpu", "gpu"] as const).map((ep) => {
              const active = (settings.execution_provider || "cpu") === ep;
              return (
                <button
                  key={ep}
                  type="button"
                  onClick={() => toggleExecutionProvider(ep)}
                  className="px-2.5 py-1 rounded-md text-[11px] font-semibold uppercase transition-colors"
                  style={{
                    background: active ? "var(--primary)" : "transparent",
                    color: active ? "var(--primary-foreground, #080D18)" : "var(--text-4)",
                  }}
                >
                  {ep === "gpu" ? "GPU EP" : "CPU EP"}
                </button>
              );
            })}
          </div>

          <button className="btn-glass !text-xs" onClick={handleBrowseFolder}>
            <FolderOpen size={13} /> Change Folder
          </button>

          <button
            className="btn-glass !text-xs"
            onClick={() => loadDirectoryModels()}
            disabled={loading}
          >
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Rescan
          </button>

          {modelFiles.length > 0 && (
            <button
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-opacity hover:opacity-90"
              style={{
                background: "var(--primary)",
                color: "var(--primary-foreground, #080D18)",
              }}
              onClick={inspectAll}
              disabled={inspectingAll}
            >
              {inspectingAll ? <Loader2 size={13} className="animate-spin" /> : <ScanSearch size={13} />}
              Inspect All
            </button>
          )}
        </div>
      </div>

      {/* Model List */}
      {loading ? (
        <div className="text-center py-14 glass-card-static">
          <Loader2 size={22} className="mx-auto mb-2 animate-spin text-[var(--primary)]" />
          <p className="text-xs" style={{ color: "var(--text-4)" }}>
            Scanning `.onnx` pathology models...
          </p>
        </div>
      ) : modelFiles.length === 0 ? (
        <div className="text-center py-14 glass-card-static px-6">
          <Microscope size={34} className="mx-auto mb-3 text-hint" />
          <p className="text-sm font-medium" style={{ color: "var(--text-2)" }}>
            No `.onnx` pathology weights found in this directory
          </p>
          <p className="text-xs mt-1.5 max-w-md mx-auto" style={{ color: "var(--text-4)" }}>
            Place trained detection or segmentation ONNX weights in this folder, or train a new custom model in the Trainable tab.
          </p>
          <div className="flex items-center justify-center gap-2 mt-4">
            <button className="btn-glass !text-xs" onClick={handleBrowseFolder}>
              <FolderOpen size={13} /> Choose Folder
            </button>
            <button className="btn-glass !text-xs" onClick={() => navigate("/trainable")}>
              Open Trainable
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {modelFiles.map((file) => {
            const meta = metadataMap[file];
            const isInspecting = inspectingFile === file;
            return (
              <div
                key={file}
                className="glass-card-static p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="text-sm font-semibold truncate"
                        style={{ color: "var(--text-1)" }}
                        title={file}
                      >
                        {file}
                      </span>
                      {meta && (
                        <span
                          className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded shrink-0"
                          style={{ background: "rgba(34, 197, 94, 0.14)", color: "#4ade80" }}
                        >
                          <CheckCircle2 size={10} /> Verified
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-mono mt-0.5 truncate" style={{ color: "var(--text-4)" }}>
                      {meta?.model_path || `${modelsDir}/${file}`}
                    </p>
                  </div>

                  <button
                    className="btn-glass !text-[11px] !px-2.5 !py-1 shrink-0"
                    onClick={() => inspectOne(file)}
                    disabled={isInspecting || inspectingAll}
                  >
                    {isInspecting ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <ScanSearch size={12} />
                    )}
                    {meta ? "Re-inspect" : "Inspect"}
                  </button>
                </div>

                {meta ? (
                  <div className="space-y-2.5 pt-2" style={{ borderTop: "1px solid var(--border-1)" }}>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="p-2 rounded-lg" style={{ background: "var(--bg-2)" }}>
                        <span className="text-[10px] block" style={{ color: "var(--text-4)" }}>
                          Input Tile
                        </span>
                        <span className="font-mono font-semibold" style={{ color: "var(--text-1)" }}>
                          {meta.input_width}×{meta.input_height}
                        </span>
                      </div>
                      <div className="p-2 rounded-lg" style={{ background: "var(--bg-2)" }}>
                        <span className="text-[10px] block" style={{ color: "var(--text-4)" }}>
                          Classes
                        </span>
                        <span className="font-mono font-semibold" style={{ color: "var(--text-1)" }}>
                          {meta.class_count}
                        </span>
                      </div>
                      <div className="p-2 rounded-lg" style={{ background: "var(--bg-2)" }}>
                        <span className="text-[10px] block" style={{ color: "var(--text-4)" }}>
                          Weight Size
                        </span>
                        <span className="font-mono font-semibold" style={{ color: "var(--text-1)" }}>
                          {formatSize(meta.file_size_bytes)}
                        </span>
                      </div>
                    </div>

                    {meta.class_names.length > 0 && (
                      <div>
                        <span className="text-[10px] uppercase tracking-wider block mb-1" style={{ color: "var(--text-4)" }}>
                          <Layers size={10} className="inline mr-1" />
                          Target Classes ({meta.execution_provider.toUpperCase()})
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {meta.class_names.slice(0, 10).map((cls) => (
                            <span
                              key={cls}
                              className="text-[10px] px-2 py-0.5 rounded-md"
                              style={{
                                background: "rgba(50, 213, 232, 0.1)",
                                border: "1px solid rgba(50, 213, 232, 0.25)",
                                color: "var(--primary)",
                              }}
                            >
                              {cls}
                            </span>
                          ))}
                          {meta.class_names.length > 10 && (
                            <span className="text-[10px] px-1.5 py-0.5" style={{ color: "var(--text-4)" }}>
                              +{meta.class_names.length - 10} more
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div
                    className="flex items-center justify-between text-[11px] pt-2"
                    style={{ borderTop: "1px solid var(--border-1)", color: "var(--text-4)" }}
                  >
                    <span className="flex items-center gap-1">
                      <Cpu size={11} /> Click Inspect to verify ONNX tensors & classes
                    </span>
                    <button
                      className="text-[11px] font-medium hover:underline flex items-center gap-1"
                      style={{ color: "var(--primary)" }}
                      onClick={() => navigate("/agent-workspace")}
                    >
                      <Bot size={11} /> Use in Agent
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
