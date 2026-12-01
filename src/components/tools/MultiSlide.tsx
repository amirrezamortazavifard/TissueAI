import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { useNavigate } from "react-router-dom";
import {
  Layers,
  Plus,
  Trash2,
  ChevronUp,
  ChevronDown,
  Play,
  Square as StopIcon,
  CheckCircle,
  AlertCircle,
  Loader2,
  Image as ImageIcon,
  Clock,
  FolderOpen,
  Download,
  LayoutGrid,
  Table as TableIcon,
  Search,
  RefreshCw,
  Grid,
  Cpu,
  UploadCloud,
  FileCode2,
} from "lucide-react";
import { useAppSettings } from "../../hooks/useAppSettings";
import { useNotification } from "../../contexts/NotificationContext";
import { defaultExportPath } from "../../lib/exportPath";
import SlideInspector from "./multi-slide/SlideInspector";
import BatchDashboardModal from "./multi-slide/BatchDashboardModal";
import { buildMultiSlideHtmlReport } from "./multi-slide/multiSlideHtmlReport";
import {
  BatchDetectionResult,
  BatchImageResult,
  BatchSlidePreviewInfo,
  BatchSlideProgressPayload,
  BoundingBox,
  FilterMode,
  ImageItem,
  SortKey,
  ViewMode,
  formatDurationMs,
  summarizeClasses,
} from "./multi-slide/types";

const SUPPORTED_EXT = ["jpg", "jpeg", "png", "bmp", "tif", "tiff", "webp", "gif"];

function CircularProgress({
  value,
  max,
  size = 50,
  strokeWidth = 4,
  color = "#32D5E8",
}: {
  value: number;
  max: number;
  size?: number;
  strokeWidth?: number;
  color?: string;
}) {
  const r = (size - strokeWidth) / 2;
  const circ = 2 * Math.PI * r;
  const pct = max > 0 ? Math.min(value / max, 1) : 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg className="w-full h-full -rotate-90" viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color + "22"} strokeWidth={strokeWidth} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeDasharray={`${pct * circ} ${circ}`}
          strokeLinecap="round"
          style={{ transition: "stroke-dasharray 0.35s ease" }}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="text-[11px] font-bold font-mono" style={{ color }}>
          {Math.round(pct * 100)}%
        </span>
      </div>
    </div>
  );
}

export default function MultiSlide() {
  const navigate = useNavigate();
  const notif = useNotification();
  const { settings } = useAppSettings();

  const [images, setImages] = useState<ImageItem[]>([]);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [resultsMap, setResultsMap] = useState<Record<string, BatchImageResult>>({});

  // Model & Execution Settings
  const [modelsDir, setModelsDir] = useState(settings.default_models_dir || "");
  const [models, setModels] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState("");
  const [provider, setProvider] = useState<"cpu" | "gpu">((settings.execution_provider as "cpu" | "gpu") || "cpu");
  const [confidence, setConfidence] = useState(Math.round((settings.confidence_threshold ?? 0.5) * 100));
  const [nms, setNms] = useState(Math.round((settings.nms_threshold ?? 0.45) * 100));
  const [tiled, setTiled] = useState(false);
  const [tileSize, setTileSize] = useState(640);

  // Run & Progress State
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState({
    current: 0,
    total: 0,
    elapsedMs: 0,
    etaMs: 0,
    status: "",
  });

  // Workspace View / Filter / Sort State
  const [viewMode, setViewMode] = useState<ViewMode>("table");
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [sortKey, setSortKey] = useState<SortKey>("queue");
  const [searchQuery, setSearchQuery] = useState("");
  const [isDragOver, setIsDragOver] = useState(false);
  const [showDashboardModal, setShowDashboardModal] = useState(false);

  const modelsDirRef = useRef(modelsDir);
  modelsDirRef.current = modelsDir;

  const loadModels = useCallback(async (overrideDir?: string) => {
    try {
      const dir = overrideDir || modelsDirRef.current || (await invoke<string>("get_models_directory"));
      setModelsDir(dir);
      modelsDirRef.current = dir;
      const list = await invoke<string[]>("list_models_in_directory", { directory: dir });
      setModels(list);
      if (list.length > 0 && (!selectedModel || !list.includes(selectedModel))) {
        setSelectedModel(list[0]);
      } else if (list.length === 0) {
        setSelectedModel("");
      }
    } catch (e) {
      console.error("Failed to load models:", e);
    }
  }, [selectedModel]);

  useEffect(() => {
    loadModels();
  }, []);

  useEffect(() => {
    if (settings.execution_provider === "gpu" || settings.execution_provider === "cpu") {
      setProvider(settings.execution_provider);
    }
  }, [settings.execution_provider]);

  // Live Batch Progress Event Stream (per slide)
  useEffect(() => {
    let unlistenFn: (() => void) | null = null;
    listen<BatchSlideProgressPayload>("batch-slide-progress", (event) => {
      const p = event.payload;
      setProgress({
        current: p.current,
        total: p.total,
        elapsedMs: p.elapsed_ms,
        etaMs: p.eta_ms,
        status: p.message,
      });

      if (!p.result) {
        // Mark this slide as currently scanning
        setImages((prev) =>
          prev.map((im) => (im.path === p.file_path ? { ...im, status: "scanning" } : im))
        );
      } else {
        const res = p.result;
        const ok = res.status === "completed";
        setResultsMap((prev) => ({ ...prev, [res.file_path]: res }));
        setImages((prev) =>
          prev.map((im) =>
            im.path === res.file_path
              ? {
                  ...im,
                  width: res.image_width || im.width,
                  height: res.image_height || im.height,
                  status: ok ? "completed" : "error",
                  detectionCount: res.detection_count,
                  scanTimeMs: res.processing_time_ms,
                  errorMessage: ok ? undefined : res.status,
                }
              : im
          )
        );
      }
    })
      .then((fn) => {
        unlistenFn = fn;
      })
      .catch(() => {});

    return () => {
      if (unlistenFn) unlistenFn();
    };
  }, []);

  const ingestImagePaths = useCallback(async (paths: string[]) => {
    const uniquePaths: string[] = [];
    setImages((prev) => {
      const existing = new Set(prev.map((p) => p.path));
      const toAdd: ImageItem[] = [];
      for (const p of paths) {
        const ext = p.split(".").pop()?.toLowerCase() || "";
        if (!SUPPORTED_EXT.includes(ext)) continue;
        if (!existing.has(p)) {
          existing.add(p);
          uniquePaths.push(p);
          toAdd.push({
            path: p,
            name: p.split(/[\\/]/).pop() || p,
            status: "queued",
          });
        }
      }
      return toAdd.length > 0 ? [...prev, ...toAdd] : prev;
    });

    // Hydrate fast 200px JPEG previews + true dims asynchronously in small batches
    const batchSize = 4;
    for (let i = 0; i < uniquePaths.length; i += batchSize) {
      const slice = uniquePaths.slice(i, i + batchSize);
      const infos = await Promise.all(
        slice.map((p) =>
          invoke<BatchSlidePreviewInfo>("get_batch_slide_info", { imagePath: p, maxSize: 200 }).catch(
            () => null
          )
        )
      );
      setImages((prev) =>
        prev.map((im) => {
          const hit = infos.find((x) => x && x.file_path === im.path);
          if (!hit) return im;
          return {
            ...im,
            preview: hit.preview_data_url,
            width: hit.width,
            height: hit.height,
            format: hit.format,
            fileSizeBytes: hit.file_size_bytes,
          };
        })
      );
    }
  }, []);

  // Desktop File Drag & Drop via Tauri WebviewWindow
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    getCurrentWebviewWindow()
      .onDragDropEvent(async (event) => {
        if (event.payload.type === "over") {
          setIsDragOver(true);
        } else if (event.payload.type === "leave") {
          setIsDragOver(false);
        } else if (event.payload.type === "drop") {
          setIsDragOver(false);
          const dropped = event.payload.paths || [];
          const expanded: string[] = [];
          for (const p of dropped) {
            const ext = p.split(".").pop()?.toLowerCase() || "";
            if (SUPPORTED_EXT.includes(ext)) {
              expanded.push(p);
            } else {
              // Check if dropped item is a directory
              try {
                const sub = await invoke<string[]>("scan_batch_folder", { directory: p });
                expanded.push(...sub);
              } catch {
                /* ignore non-image file */
              }
            }
          }
          if (expanded.length > 0) ingestImagePaths(expanded);
        }
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      if (unlisten) unlisten();
    };
  }, [ingestImagePaths]);

  const addImages = async () => {
    try {
      const selected = await open({
        multiple: true,
        filters: [{ name: "Slides & Images", extensions: SUPPORTED_EXT }],
      });
      if (!selected) return;
      const paths = Array.isArray(selected) ? selected : [selected];
      await ingestImagePaths(paths);
    } catch (e) {
      notif.error(`Failed to open images: ${String(e)}`);
    }
  };

  const addFolder = async () => {
    try {
      const dir = await open({ directory: true, title: "Select Folder of Slides" });
      if (!dir || typeof dir !== "string") return;
      const found = await invoke<string[]>("scan_batch_folder", { directory: dir });
      if (found.length === 0) {
        notif.info("No supported image files found in folder.");
        return;
      }
      await ingestImagePaths(found);
      notif.success(`Added ${found.length} slide(s) from folder.`);
    } catch (e) {
      notif.error(`Folder scan failed: ${String(e)}`);
    }
  };

  const browseModelsDir = async () => {
    const dir = await open({ directory: true, title: "Select ONNX Models Directory" });
    if (dir && typeof dir === "string") {
      await loadModels(dir);
    }
  };

  const moveSlide = (path: string, dir: -1 | 1) => {
    setImages((prev) => {
      const idx = prev.findIndex((i) => i.path === path);
      if (idx < 0) return prev;
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      [copy[idx], copy[target]] = [copy[target], copy[idx]];
      return copy;
    });
  };

  const removeSlide = (path: string) => {
    setImages((prev) => prev.filter((i) => i.path !== path));
    if (selectedPath === path) setSelectedPath(null);
  };

  const clearQueue = () => {
    if (isRunning) return;
    setImages([]);
    setResultsMap({});
    setSelectedPath(null);
    setProgress({ current: 0, total: 0, elapsedMs: 0, etaMs: 0, status: "" });
  };

  const startBatchDetection = async () => {
    if (images.length === 0 || !selectedModel) return;
    setIsRunning(true);
    setResultsMap({});
    setImages((prev) =>
      prev.map((img) => ({
        ...img,
        status: "queued",
        detectionCount: undefined,
        scanTimeMs: undefined,
        errorMessage: undefined,
      }))
    );
    setProgress({
      current: 0,
      total: images.length,
      elapsedMs: 0,
      etaMs: 0,
      status: "Loading ONNX model...",
    });

    try {
      const cleanDir = modelsDirRef.current.replace(/[\\/]+$/, "");
      const modelPath = cleanDir ? `${cleanDir}/${selectedModel}` : selectedModel;
      const imagePaths = images.map((img) => img.path);

      const res = await invoke<BatchDetectionResult>("run_batch_detection", {
        imagePaths,
        modelPath,
        confidenceThreshold: confidence / 100,
        nmsThreshold: nms / 100,
        tiled,
        tileSize,
        tileOverlap: Math.round(tileSize * 0.15),
        preferredProvider: provider,
      });

      const nextMap: Record<string, BatchImageResult> = {};
      for (const r of res.results) {
        nextMap[r.file_path] = r;
      }
      setResultsMap(nextMap);

      setProgress((prev) => ({
        ...prev,
        current: res.total_images,
        total: images.length,
        status: res.cancelled
          ? `Stopped early (${res.total_images}/${images.length} processed)`
          : `Completed: ${res.total_detections.toLocaleString()} objects in ${(res.total_time_ms / 1000).toFixed(1)}s`,
      }));

      if (!selectedPath && images.length > 0) {
        setSelectedPath(images[0].path);
      }
      if (res.cancelled) {
        notif.info("Batch analysis stopped safely.");
      } else {
        notif.success(`Batch complete: ${res.total_detections.toLocaleString()} detections across ${res.total_images} slides.`);
      }
    } catch (e) {
      setProgress({ current: 0, total: 0, elapsedMs: 0, etaMs: 0, status: `Error: ${String(e)}` });
      setImages((prev) => prev.map((img) => ({ ...img, status: "error", errorMessage: String(e) })));
      notif.error(`Batch detection error: ${String(e)}`);
    } finally {
      setIsRunning(false);
    }
  };

  const stopBatchDetection = async () => {
    try {
      await invoke("cancel_batch_detection");
      setProgress((p) => ({ ...p, status: "Stopping after current slide..." }));
    } catch {
      /* ignore */
    }
  };

  const handleUpdateResultBoxes = (filePath: string, nextBoxes: BoundingBox[]) => {
    setResultsMap((prev) => {
      const existing = prev[filePath];
      if (!existing) return prev;
      return {
        ...prev,
        [filePath]: {
          ...existing,
          detections: nextBoxes,
          detection_count: nextBoxes.length,
        },
      };
    });
    setImages((prev) =>
      prev.map((im) =>
        im.path === filePath ? { ...im, detectionCount: nextBoxes.length } : im
      )
    );
  };

  const resultsList = useMemo(
    () => images.map((im) => resultsMap[im.path]).filter((r): r is BatchImageResult => Boolean(r)),
    [images, resultsMap]
  );

  const exportCsv = async (mode: "detailed" | "summary" = "detailed") => {
    if (resultsList.length === 0) return;
    try {
      const savePath = await save({
        defaultPath: defaultExportPath(
          settings.reports_dir,
          mode === "summary" ? "multislide_summary.csv" : "multislide_detections.csv"
        ),
        filters: [{ name: "CSV File", extensions: ["csv"] }],
      });
      if (!savePath) return;
      const csv = await invoke<string>("export_batch_csv", { results: resultsList, mode });
      await invoke("save_batch_export_file", { savePath, content: csv });
      notif.success(`Saved CSV report to ${savePath}`);
    } catch (e) {
      notif.error(`CSV export failed: ${String(e)}`);
    }
  };

  const exportJson = async () => {
    if (resultsList.length === 0) return;
    try {
      const savePath = await save({
        defaultPath: defaultExportPath(settings.reports_dir, "multislide_report.json"),
        filters: [{ name: "JSON File", extensions: ["json"] }],
      });
      if (!savePath) return;
      const payload = JSON.stringify(
        {
          exported_at: new Date().toISOString(),
          model: selectedModel,
          confidence_threshold: confidence / 100,
          nms_threshold: nms / 100,
          tiled,
          slides: resultsList.map(({ raw_candidates: _raw, ...rest }) => rest),
        },
        null,
        2
      );
      await invoke("save_batch_export_file", { savePath, content: payload });
      notif.success(`Saved JSON report to ${savePath}`);
    } catch (e) {
      notif.error(`JSON export failed: ${String(e)}`);
    }
  };

  const exportHtml = async () => {
    if (resultsList.length === 0) return;
    try {
      const savePath = await save({
        defaultPath: defaultExportPath(settings.reports_dir, "multislide_cohort_report.html"),
        filters: [{ name: "Interactive HTML Report", extensions: ["html", "htm"] }],
      });
      if (!savePath) return;

      notif.info(`Embedding ${resultsList.length} slide image(s) into self-contained HTML...`);
      const previewOverrides: Record<string, string> = {};
      const batchSize = 6;
      for (let i = 0; i < resultsList.length; i += batchSize) {
        const chunk = resultsList.slice(i, i + batchSize);
        const fetched = await Promise.all(
          chunk.map((r) =>
            invoke<BatchSlidePreviewInfo>("get_batch_slide_info", {
              imagePath: r.file_path,
              maxSize: 800,
            }).catch(() => null)
          )
        );
        for (let j = 0; j < chunk.length; j++) {
          const hit = fetched[j];
          const path = chunk[j].file_path;
          if (hit?.preview_data_url) {
            previewOverrides[path] = hit.preview_data_url;
          } else {
            const existing = images.find((im) => im.path === path)?.preview;
            if (existing) previewOverrides[path] = existing;
          }
        }
      }

      const html = buildMultiSlideHtmlReport({
        images,
        results: resultsList,
        previewOverrides,
        modelName: selectedModel,
        confidencePct: confidence,
        nmsPct: nms,
        tiled,
        tileSize,
        tileOverlap: 96,
        provider,
      });
      await invoke("save_batch_export_file", { savePath, content: html });
      notif.success(`Saved interactive HTML cohort report (${resultsList.length} slides)`);
    } catch (e) {
      notif.error(`HTML export failed: ${String(e)}`);
    }
  };

  // Filtered + Sorted list for Center Workspace
  const displayedImages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = images.filter((im) => {
      if (q && !im.name.toLowerCase().includes(q)) return false;
      if (filterMode === "detected") return im.status === "completed" && (im.detectionCount || 0) > 0;
      if (filterMode === "empty") return im.status === "completed" && (im.detectionCount || 0) === 0;
      if (filterMode === "error") return im.status === "error";
      return true;
    });

    if (sortKey === "queue") return filtered;
    return [...filtered].sort((a, b) => {
      if (sortKey === "name") return a.name.localeCompare(b.name);
      if (sortKey === "detections") return (b.detectionCount ?? -1) - (a.detectionCount ?? -1);
      if (sortKey === "time") return (b.scanTimeMs ?? -1) - (a.scanTimeMs ?? -1);
      return 0;
    });
  }, [images, searchQuery, filterMode, sortKey]);

  // ArrowUp / ArrowDown keyboard navigation across slides
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        displayedImages.length === 0
      ) {
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const cur = displayedImages.findIndex((i) => i.path === selectedPath);
        const next =
          e.key === "ArrowDown"
            ? Math.min(displayedImages.length - 1, cur + 1)
            : Math.max(0, cur <= 0 ? 0 : cur - 1);
        setSelectedPath(displayedImages[next].path);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [displayedImages, selectedPath]);

  const completedCount = resultsList.filter((r) => r.status === "completed").length;
  const errorCount = images.filter((i) => i.status === "error").length;
  const totalDetections = resultsList.reduce((s, r) => s + r.detection_count, 0);
  const totalTimeMs = resultsList.reduce((s, r) => s + r.processing_time_ms, 0);
  const cohortClassCount = useMemo(
    () => new Set(resultsList.flatMap((r) => r.detections.map((d) => d.class_name))).size,
    [resultsList]
  );

  const selectedSlide = useMemo(
    () => images.find((i) => i.path === selectedPath) || null,
    [images, selectedPath]
  );
  const selectedSlideIdx = useMemo(
    () => images.findIndex((i) => i.path === selectedPath),
    [images, selectedPath]
  );

  const progressPct = progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;

  const statusBadge = (img: ImageItem) => {
    switch (img.status) {
      case "completed":
        return (
          <span
            className="text-[10px] font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1"
            style={{ color: "#20C997", background: "rgba(32, 201, 151, 0.14)" }}
          >
            <CheckCircle size={10} /> Done
          </span>
        );
      case "scanning":
        return (
          <span
            className="text-[10px] font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1"
            style={{ color: "#32D5E8", background: "rgba(50, 213, 232, 0.14)" }}
          >
            <Loader2 size={10} className="animate-spin" /> Scanning
          </span>
        );
      case "error":
        return (
          <span
            title={img.errorMessage || "Scan failed"}
            className="text-[10px] font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1 cursor-help"
            style={{ color: "#F16B75", background: "rgba(241, 107, 117, 0.16)" }}
          >
            <AlertCircle size={10} /> Failed
          </span>
        );
      default:
        return (
          <span
            className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
            style={{ color: "var(--color-text-muted)", background: "var(--color-surface-2)" }}
          >
            Queued
          </span>
        );
    }
  };

  return (
    <div className="flex-1 overflow-hidden page-enter">
      <div className="h-full flex flex-col gap-3 p-4">
        {/* Top Truthful KPI Bar */}
        <div className="grid grid-cols-4 gap-3 shrink-0">
          {/* Card 1: Real Progress Ring */}
          <div className="glass-panel px-4 py-2.5 flex items-center gap-3">
            <CircularProgress
              value={isRunning ? progress.current : completedCount}
              max={Math.max(images.length, 1)}
              color="#32D5E8"
            />
            <div>
              <p className="text-[16px] font-bold leading-none font-mono" style={{ color: "#32D5E8" }}>
                {isRunning ? progress.current : completedCount} / {images.length}
              </p>
              <p className="text-[9px] font-bold tracking-wider uppercase mt-1" style={{ color: "var(--color-text-secondary)" }}>
                Batch Progress
              </p>
              <p className="text-[10px] mt-0.5" style={{ color: "var(--color-text-muted)" }}>
                {isRunning && progress.etaMs > 0 ? `ETA ${formatDurationMs(progress.etaMs)}` : `${errorCount} failed`}
              </p>
            </div>
          </div>

          {/* Card 2: Total Slides */}
          <div className="glass-panel px-4 py-2.5 flex flex-col justify-center">
            <p className="text-[9px] font-bold tracking-wider uppercase" style={{ color: "var(--color-text-secondary)" }}>
              Slides in Cohort
            </p>
            <p className="text-[20px] font-bold leading-tight font-mono mt-0.5" style={{ color: "var(--color-text-primary)" }}>
              {images.length}
            </p>
            <p className="text-[10px]" style={{ color: "var(--color-text-muted)" }}>
              {images.filter((i) => (i.detectionCount || 0) > 0).length} positive slides
            </p>
          </div>

          {/* Card 3: Total Objects */}
          <div className="glass-panel px-4 py-2.5 flex flex-col justify-center">
            <p className="text-[9px] font-bold tracking-wider uppercase" style={{ color: "var(--color-text-secondary)" }}>
              Total Objects Detected
            </p>
            <p className="text-[20px] font-bold leading-tight font-mono mt-0.5" style={{ color: "#F5B942" }}>
              {totalDetections.toLocaleString()}
            </p>
            <p className="text-[10px]" style={{ color: "var(--color-text-muted)" }}>
              Avg {completedCount > 0 ? (totalDetections / completedCount).toFixed(1) : "0.0"}/slide • {cohortClassCount} class(es)
            </p>
          </div>

          {/* Card 4: Throughput & Time */}
          <div className="glass-panel px-4 py-2.5 flex flex-col justify-center">
            <p className="text-[9px] font-bold tracking-wider uppercase" style={{ color: "var(--color-text-secondary)" }}>
              Total Processing Time
            </p>
            <p className="text-[20px] font-bold leading-tight font-mono mt-0.5" style={{ color: "#A78BFA" }}>
              {(totalTimeMs / 1000).toFixed(1)}s
            </p>
            <p className="text-[10px]" style={{ color: "var(--color-text-muted)" }}>
              {completedCount > 0 ? `${(totalTimeMs / completedCount).toFixed(0)} ms / slide` : "Waiting to run"}
            </p>
          </div>
        </div>

        {/* 3-Column Master-Detail Body */}
        <div className="flex-1 flex gap-3 min-h-0">
          {/* Left Rail: Model, Thresholds, Tiling & Queue Input */}
          <div className="w-[270px] shrink-0 flex flex-col gap-3 min-h-0 overflow-y-auto pr-0.5">
            {/* Model & Execution Card */}
            <div className="glass-panel p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold tracking-widest uppercase" style={{ color: "var(--color-text-secondary)" }}>
                  Detection Model
                </span>
                <div className="flex items-center gap-1">
                  <button onClick={browseModelsDir} className="btn-glass p-1" title="Browse models folder">
                    <FolderOpen size={11} />
                  </button>
                  <button onClick={() => loadModels()} className="btn-glass p-1" title="Refresh models">
                    <RefreshCw size={11} />
                  </button>
                </div>
              </div>

              <select
                className="glass-input text-[11px] w-full"
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                disabled={isRunning}
              >
                {models.length === 0 && <option value="">No ONNX models found</option>}
                {models.map((m) => (
                  <option key={m} value={m}>
                    {m.replace(/_/g, " ").replace(/\.onnx$/i, "")}
                  </option>
                ))}
              </select>

              <div className="flex items-center justify-between text-[11px]" style={{ color: "var(--color-text-secondary)" }}>
                <span className="flex items-center gap-1.5">
                  <Cpu size={12} className="text-[#32D5E8]" /> Provider
                </span>
                <div className="flex rounded-md overflow-hidden" style={{ border: "1px solid var(--color-border-default)" }}>
                  {(["cpu", "gpu"] as const).map((p) => (
                    <button
                      key={p}
                      onClick={() => setProvider(p)}
                      className="px-2.5 py-0.5 text-[10px] font-bold uppercase border-0 cursor-pointer"
                      style={{
                        background: provider === p ? "#32D5E8" : "transparent",
                        color: provider === p ? "#080D18" : "var(--color-text-secondary)",
                      }}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[9px] font-bold uppercase" style={{ color: "var(--color-text-muted)" }}>Conf</span>
                    <span className="text-[11px] font-bold font-mono text-[#32D5E8]">{confidence}%</span>
                  </div>
                  <input type="range" min={10} max={95} value={confidence} onChange={(e) => setConfidence(+e.target.value)} className="w-full" />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[9px] font-bold uppercase" style={{ color: "var(--color-text-muted)" }}>NMS</span>
                    <span className="text-[11px] font-bold font-mono text-[#32D5E8]">{nms}%</span>
                  </div>
                  <input type="range" min={10} max={90} value={nms} onChange={(e) => setNms(+e.target.value)} className="w-full" />
                </div>
              </div>

              {/* Tiling Toggle */}
              <div className="pt-1 space-y-1.5" style={{ borderTop: "1px solid var(--color-border-subtle)" }}>
                <label className="flex items-center justify-between text-[11px] cursor-pointer" style={{ color: "var(--color-text-primary)" }}>
                  <span className="flex items-center gap-1.5">
                    <Grid size={12} className="text-[#32D5E8]" /> Tiled High-Res Scan
                  </span>
                  <input type="checkbox" checked={tiled} onChange={(e) => setTiled(e.target.checked)} />
                </label>
                {tiled && (
                  <div className="flex items-center justify-between text-[10px]" style={{ color: "var(--color-text-secondary)" }}>
                    <span>Tile Window</span>
                    <select
                      value={tileSize}
                      onChange={(e) => setTileSize(+e.target.value)}
                      className="glass-input text-[10px] py-0.5 px-1.5"
                    >
                      <option value={512}>512×512</option>
                      <option value={640}>640×640</option>
                      <option value={1024}>1024×1024</option>
                    </select>
                  </div>
                )}
              </div>
            </div>

            {/* Dropzone & Queue Actions */}
            <div
              className="glass-panel p-3 space-y-2 transition-all"
              style={{
                borderColor: isDragOver ? "#32D5E8" : undefined,
                background: isDragOver ? "rgba(50, 213, 232, 0.08)" : undefined,
              }}
            >
              <div className="text-[10px] font-bold tracking-widest uppercase" style={{ color: "var(--color-text-secondary)" }}>
                Load Slide Cohort
              </div>
              <div
                onClick={addImages}
                className="rounded-lg p-3 text-center cursor-pointer transition-colors"
                style={{
                  border: "1px dashed var(--color-border-default)",
                  background: "var(--color-surface-2)",
                }}
              >
                <UploadCloud size={20} className="mx-auto mb-1 text-[#32D5E8] opacity-80" />
                <div className="text-[11px] font-semibold" style={{ color: "var(--color-text-primary)" }}>
                  Drop slides or folders here
                </div>
                <div className="text-[9px]" style={{ color: "var(--color-text-muted)" }}>
                  PNG, JPG, TIFF, BMP, WebP
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button onClick={addImages} className="btn-glass py-1.5 text-[10px] font-semibold flex items-center justify-center gap-1">
                  <Plus size={11} /> Add Files
                </button>
                <button onClick={addFolder} className="btn-glass py-1.5 text-[10px] font-semibold flex items-center justify-center gap-1">
                  <FolderOpen size={11} /> Add Folder
                </button>
              </div>
              {images.length > 0 && (
                <button
                  onClick={clearQueue}
                  disabled={isRunning}
                  className="btn-glass w-full py-1 text-[10px] text-[#F16B75] flex items-center justify-center gap-1 disabled:opacity-40"
                >
                  <Trash2 size={11} /> Clear Cohort ({images.length})
                </button>
              )}
            </div>

            {/* Run / Stop Button */}
            <div className="flex gap-2">
              <button
                onClick={startBatchDetection}
                disabled={isRunning || images.length === 0 || !selectedModel}
                className="btn-accent flex-1 flex items-center justify-center gap-2 text-[12px] font-bold py-3 rounded-xl disabled:opacity-45"
              >
                {isRunning ? (
                  <>
                    <Loader2 size={15} className="animate-spin" /> Running {progressPct}%
                  </>
                ) : (
                  <>
                    <Play size={15} fill="currentColor" /> Start Batch Scan
                  </>
                )}
              </button>
              {isRunning && (
                <button
                  onClick={stopBatchDetection}
                  className="px-3 rounded-xl bg-[#F16B75] text-white font-bold text-[11px] border-0 cursor-pointer flex items-center gap-1"
                  title="Stop after current slide"
                >
                  <StopIcon size={13} /> Stop
                </button>
              )}
            </div>

            {/* Live Progress Detail Card */}
            {(isRunning || progress.status) && (
              <div className="glass-panel p-3 space-y-1.5">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-bold uppercase tracking-wider" style={{ color: "var(--color-text-secondary)" }}>
                    Execution Status
                  </span>
                  <span className="font-mono font-bold text-[#32D5E8]">{progressPct}%</span>
                </div>
                <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--color-surface-3)" }}>
                  <div className="h-full rounded-full bg-[#32D5E8] transition-all duration-300" style={{ width: `${progressPct}%` }} />
                </div>
                <p className="text-[10px] truncate" style={{ color: "var(--color-text-muted)" }} title={progress.status}>
                  {progress.status}
                </p>
              </div>
            )}
          </div>

          {/* Center Main Workspace: Unified Queue + Results (Table or Contact Sheet Grid) */}
          <div className="flex-1 glass-panel p-3 flex flex-col min-w-0 min-h-0">
            {/* Toolbar */}
            <div className="flex items-center justify-between gap-2 pb-2.5 flex-wrap" style={{ borderBottom: "1px solid var(--color-border-subtle)" }}>
              <div className="flex items-center gap-2 flex-wrap">
                {/* Search */}
                <div className="relative">
                  <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2" style={{ color: "var(--color-text-muted)" }} />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter slides..."
                    className="glass-input pl-7 pr-2.5 py-1 text-[11px] w-40"
                  />
                </div>

                {/* Filter Pills */}
                <div className="flex rounded-lg p-0.5 gap-0.5" style={{ background: "var(--color-surface-2)" }}>
                  {(
                    [
                      { id: "all", label: `All (${images.length})` },
                      { id: "detected", label: "Detected" },
                      { id: "empty", label: "Empty" },
                      { id: "error", label: "Failed" },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      onClick={() => setFilterMode(f.id)}
                      className="px-2 py-1 rounded-md text-[10px] font-semibold border-0 cursor-pointer"
                      style={{
                        background: filterMode === f.id ? "rgba(50, 213, 232, 0.16)" : "transparent",
                        color: filterMode === f.id ? "#32D5E8" : "var(--color-text-secondary)",
                      }}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {/* Sort */}
                <select
                  value={sortKey}
                  onChange={(e) => setSortKey(e.target.value as SortKey)}
                  className="glass-input py-1 px-2 text-[10px]"
                  title="Sort slides"
                >
                  <option value="queue">Order: Queue</option>
                  <option value="detections">Order: Most Objects</option>
                  <option value="time">Order: Scan Time</option>
                  <option value="name">Order: Name</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                {/* View Toggle */}
                <div className="flex rounded-lg p-0.5" style={{ background: "var(--color-surface-2)", border: "1px solid var(--color-border-subtle)" }}>
                  <button
                    onClick={() => setViewMode("table")}
                    className="p-1.5 rounded border-0 cursor-pointer"
                    style={{
                      background: viewMode === "table" ? "#32D5E8" : "transparent",
                      color: viewMode === "table" ? "#080D18" : "var(--color-text-secondary)",
                    }}
                    title="Table View"
                  >
                    <TableIcon size={12} />
                  </button>
                  <button
                    onClick={() => setViewMode("grid")}
                    className="p-1.5 rounded border-0 cursor-pointer"
                    style={{
                      background: viewMode === "grid" ? "#32D5E8" : "transparent",
                      color: viewMode === "grid" ? "#080D18" : "var(--color-text-secondary)",
                    }}
                    title="Visual Contact Sheet Grid"
                  >
                    <LayoutGrid size={12} />
                  </button>
                </div>

                <button
                  onClick={() => exportCsv("detailed")}
                  disabled={resultsList.length === 0}
                  className="btn-glass flex items-center gap-1 text-[10px] font-semibold px-2.5 py-1.5 disabled:opacity-40"
                >
                  <Download size={11} /> CSV
                </button>
                <button
                  onClick={exportHtml}
                  disabled={resultsList.length === 0}
                  className="btn-glass flex items-center gap-1 text-[10px] font-semibold px-2.5 py-1.5 text-[#20C997] border-[#20C997]/30 disabled:opacity-40"
                  title="Export interactive cohort HTML report with live confidence slider, stacked charts & slide inspector"
                >
                  <FileCode2 size={11} /> HTML Report
                </button>
                <button
                  onClick={() => setShowDashboardModal(true)}
                  disabled={resultsList.length === 0}
                  className="btn-glass flex items-center gap-1 text-[10px] font-semibold px-2.5 py-1.5 text-[#32D5E8] disabled:opacity-40"
                >
                  <LayoutGrid size={11} /> Cohort Dashboard
                </button>
              </div>
            </div>

            {/* Content Area */}
            {images.length === 0 ? (
              <div className="flex-1 flex items-center justify-center">
                <div className="text-center max-w-sm">
                  <Layers size={42} className="mx-auto mb-3 opacity-20" style={{ color: "var(--color-text-muted)" }} />
                  <p className="text-[13px] font-semibold mb-1" style={{ color: "var(--color-text-primary)" }}>
                    Multi-Slide Cohort Workspace Ready
                  </p>
                  <p className="text-[11px]" style={{ color: "var(--color-text-muted)" }}>
                    Add slides or a folder on the left to scan with ONNX, inspect each slide visually with bounding boxes, and compare class counts across your cohort.
                  </p>
                </div>
              </div>
            ) : viewMode === "table" ? (
              <div className="flex-1 overflow-y-auto min-h-0 mt-2">
                <table className="w-full border-collapse">
                  <thead>
                    <tr style={{ borderBottom: "1px solid var(--color-border-default)" }}>
                      <th className="text-left px-2.5 py-2 text-[9px] font-bold uppercase tracking-wider" style={{ color: "var(--color-text-muted)", width: 34 }}>#</th>
                      <th className="text-left px-2.5 py-2 text-[9px] font-bold uppercase tracking-wider" style={{ color: "var(--color-text-muted)" }}>Slide</th>
                      <th className="text-left px-2.5 py-2 text-[9px] font-bold uppercase tracking-wider" style={{ color: "var(--color-text-muted)" }}>Detections & Classes</th>
                      <th className="text-center px-2.5 py-2 text-[9px] font-bold uppercase tracking-wider" style={{ color: "var(--color-text-muted)" }}>Time</th>
                      <th className="text-center px-2.5 py-2 text-[9px] font-bold uppercase tracking-wider" style={{ color: "var(--color-text-muted)" }}>Status</th>
                      <th className="text-right px-2 py-2 text-[9px] font-bold uppercase tracking-wider" style={{ color: "var(--color-text-muted)", width: 84 }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedImages.map((img) => {
                      const res = resultsMap[img.path];
                      const isSel = selectedPath === img.path;
                      const queueIdx = images.findIndex((x) => x.path === img.path);
                      const clsSummary = res ? summarizeClasses(res.detections) : [];
                      return (
                        <tr
                          key={img.path}
                          onClick={() => setSelectedPath(img.path)}
                          className="cursor-pointer transition-colors"
                          style={{
                            borderBottom: "1px solid var(--color-border-subtle)",
                            background: isSel ? "rgba(50, 213, 232, 0.08)" : "transparent",
                          }}
                        >
                          <td className="px-2.5 py-2 text-[11px] font-mono" style={{ color: "var(--color-text-muted)" }}>
                            {queueIdx + 1}
                          </td>
                          <td className="px-2.5 py-2">
                            <div className="flex items-center gap-2.5">
                              {img.preview ? (
                                <img
                                  src={img.preview}
                                  alt=""
                                  className="w-10 h-10 rounded-md object-cover shrink-0"
                                  style={{ border: "1px solid var(--color-border-default)" }}
                                />
                              ) : (
                                <div
                                  className="w-10 h-10 rounded-md flex items-center justify-center shrink-0"
                                  style={{ background: "var(--color-surface-2)", border: "1px solid var(--color-border-subtle)" }}
                                >
                                  <ImageIcon size={14} style={{ color: "var(--color-text-muted)" }} />
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="text-[11px] font-semibold truncate max-w-[190px]" style={{ color: "var(--color-text-primary)" }}>
                                  {img.name}
                                </div>
                                <div className="text-[9px] font-mono" style={{ color: "var(--color-text-muted)" }}>
                                  {img.width ? `${img.width}×${img.height}` : "…"}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-2.5 py-2">
                            {res ? (
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span
                                  className="text-[11px] font-bold font-mono px-2 py-0.5 rounded-full"
                                  style={{
                                    color: res.detection_count > 0 ? "#32D5E8" : "var(--color-text-muted)",
                                    background: res.detection_count > 0 ? "rgba(50, 213, 232, 0.14)" : "var(--color-surface-2)",
                                  }}
                                >
                                  {res.detection_count}
                                </span>
                                {clsSummary.slice(0, 3).map((cs) => (
                                  <span
                                    key={cs.class_name}
                                    className="text-[9px] px-1.5 py-0.5 rounded font-medium"
                                    style={{ background: `${cs.color}20`, color: cs.color }}
                                  >
                                    {cs.class_name}: {cs.count}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-[11px]" style={{ color: "var(--color-text-muted)" }}>—</span>
                            )}
                          </td>
                          <td className="px-2.5 py-2 text-center font-mono text-[11px]" style={{ color: "var(--color-text-secondary)" }}>
                            {res ? (
                              <span className="inline-flex items-center gap-1">
                                <Clock size={10} style={{ color: "var(--color-text-muted)" }} />
                                {res.processing_time_ms.toFixed(0)}ms
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-2.5 py-2 text-center">{statusBadge(img)}</td>
                          <td className="px-2 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                            <div className="inline-flex items-center gap-0.5">
                              <button
                                onClick={() => moveSlide(img.path, -1)}
                                disabled={queueIdx === 0 || isRunning}
                                className="btn-glass p-1 disabled:opacity-30"
                                title="Move up"
                              >
                                <ChevronUp size={11} />
                              </button>
                              <button
                                onClick={() => moveSlide(img.path, 1)}
                                disabled={queueIdx === images.length - 1 || isRunning}
                                className="btn-glass p-1 disabled:opacity-30"
                                title="Move down"
                              >
                                <ChevronDown size={11} />
                              </button>
                              <button
                                onClick={() => removeSlide(img.path)}
                                disabled={isRunning}
                                className="btn-glass p-1 text-[#F16B75] disabled:opacity-30"
                                title="Remove slide"
                              >
                                <Trash2 size={11} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              /* Visual Contact Sheet Grid */
              <div className="flex-1 overflow-y-auto min-h-0 mt-2.5 grid grid-cols-[repeat(auto-fill,minmax(175px,1fr))] gap-2.5 content-start pr-1">
                {displayedImages.map((img) => {
                  const res = resultsMap[img.path];
                  const isSel = selectedPath === img.path;
                  const clsSummary = res ? summarizeClasses(res.detections) : [];
                  return (
                    <div
                      key={img.path}
                      onClick={() => setSelectedPath(img.path)}
                      className="rounded-lg overflow-hidden cursor-pointer transition-all flex flex-col"
                      style={{
                        background: isSel ? "rgba(50, 213, 232, 0.1)" : "var(--color-surface-2)",
                        border: isSel ? "1.5px solid #32D5E8" : "1px solid var(--color-border-subtle)",
                      }}
                    >
                      <div className="relative h-28 bg-[#060911] flex items-center justify-center overflow-hidden">
                        {img.preview ? (
                          <img src={img.preview} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <ImageIcon size={24} style={{ color: "var(--color-text-muted)" }} />
                        )}
                        {res && (
                          <span
                            className="absolute top-1.5 right-1.5 text-[10px] font-bold font-mono px-2 py-0.5 rounded-full"
                            style={{ background: "rgba(8, 13, 24, 0.85)", color: res.detection_count > 0 ? "#32D5E8" : "#8998AE", border: "1px solid rgba(255,255,255,0.12)" }}
                          >
                            {res.detection_count} obj
                          </span>
                        )}
                      </div>
                      <div className="p-2 space-y-1.5">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-semibold truncate" style={{ color: "var(--color-text-primary)" }}>
                            {img.name}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-[9px] font-mono" style={{ color: "var(--color-text-muted)" }}>
                            {img.width ? `${img.width}×${img.height}` : "…"}
                          </span>
                          {statusBadge(img)}
                        </div>
                        {clsSummary.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {clsSummary.slice(0, 2).map((cs) => (
                              <span
                                key={cs.class_name}
                                className="text-[9px] px-1.5 py-0.5 rounded"
                                style={{ background: `${cs.color}20`, color: cs.color }}
                              >
                                {cs.class_name}: {cs.count}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Slide Inspector (Opens when any slide is selected) */}
          {selectedSlide && (
            <SlideInspector
              slide={selectedSlide}
              result={resultsMap[selectedSlide.path]}
              onClose={() => setSelectedPath(null)}
              onUpdateResultBoxes={handleUpdateResultBoxes}
              onOpenInDetection={() => navigate("/detection")}
              onNotify={(msg, isErr) => (isErr ? notif.error(msg) : notif.success(msg))}
            />
          )}
        </div>
      </div>

      {showDashboardModal && (
        <BatchDashboardModal
          results={resultsList}
          onClose={() => setShowDashboardModal(false)}
          onSelectSlideIndex={(idx) => {
            if (idx >= 0 && idx < resultsList.length) {
              setSelectedPath(resultsList[idx].file_path);
            } else if (selectedSlideIdx >= 0) {
              setSelectedPath(images[selectedSlideIdx].path);
            }
          }}
          onExportCsv={(mode) => exportCsv(mode)}
          onExportJson={exportJson}
          onExportHtml={exportHtml}
        />
      )}
    </div>
  );
}
