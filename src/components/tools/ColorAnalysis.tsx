import { useState, useEffect, useRef, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  Palette,
  MousePointer,
  Pencil,
  Pipette,
  Eraser,
  Play,
  Undo2,
  Redo2,
  RotateCcw,
  Trash2,
  Target,
  Droplets,
  Image as ImageIcon,
  Eye,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { useNotification } from "../../contexts/NotificationContext";
import ColorAnalysisViewport, { ColorViewportHandle } from "./color-analysis/ColorAnalysisViewport";
import ColorResultsPanel from "./color-analysis/ColorResultsPanel";
import {
  ColorClusterAnalysisResult,
  ColorDeconvChannelSummary,
  ColorImageInfo,
  ColorMutationResponse,
  ColorObjectCountResponse,
  ColorPixelInspection,
  ColorReportFormat,
  ColorRoiEllipse,
  DominantColor,
  REPLACEMENT_COLORS,
  STAIN_TYPES,
  ToolMode,
} from "./color-analysis/types";

const SUPPORTED_EXTENSIONS = ["jpg", "jpeg", "png", "bmp", "gif", "tif", "tiff", "svs", "ndpi"];

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace("#", "");
  return {
    r: parseInt(clean.slice(0, 2), 16) || 0,
    g: parseInt(clean.slice(2, 4), 16) || 0,
    b: parseInt(clean.slice(4, 6), 16) || 0,
  };
}

export default function ColorAnalysis() {
  const notif = useNotification();
  const viewportRef = useRef<ColorViewportHandle>(null);

  // Image & History state
  const [imageInfo, setImageInfo] = useState<ColorImageInfo | null>(null);
  const [displayUrl, setDisplayUrl] = useState<string | null>(null);
  const [originalUrl, setOriginalUrl] = useState<string | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [isPeekingOriginal, setIsPeekingOriginal] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Tool & Clustering settings
  const [toolMode, setToolMode] = useState<ToolMode>("select");
  const [clusterCount, setClusterCount] = useState(5);
  const [excludeBackground, setExcludeBackground] = useState(true);
  const [seedTolerance, setSeedTolerance] = useState(24);
  const [brushRadius, setBrushRadius] = useState(10);
  const [clusterResult, setClusterResult] = useState<ColorClusterAnalysisResult | null>(null);
  const [colors, setColors] = useState<DominantColor[]>([]);
  const [selectedColors, setSelectedColors] = useState<number[]>([]);

  // Stain Deconvolution
  const [stainType, setStainType] = useState<string>(STAIN_TYPES[0]);
  const [deconvChannels, setDeconvChannels] = useState<ColorDeconvChannelSummary[]>([]);
  const [activeChannel, setActiveChannel] = useState<number>(-1);

  // Counting & Heatmap
  const [colorThreshold, setColorThreshold] = useState(22);
  const [minArea, setMinArea] = useState(15);
  const [objectResult, setObjectResult] = useState<ColorObjectCountResponse | null>(null);
  const [selectedObjectId, setSelectedObjectId] = useState<number | null>(null);
  const [showContours, setShowContours] = useState(false);
  const [heatmapRadius, setHeatmapRadius] = useState(30);
  const [heatmapOpacity, setHeatmapOpacity] = useState(0.75);
  const [heatmapUrl, setHeatmapUrl] = useState<string | null>(null);
  const [showHeatmap, setShowHeatmap] = useState(false);

  // Manipulation & Quantitative
  const [isolationValue, setIsolationValue] = useState(0);
  const [customReplaceHex, setCustomReplaceHex] = useState("#32D5E8");
  const [quantResults, setQuantResults] = useState<{ pixel_count: number; percentage: number } | null>(null);
  const [livePixel, setLivePixel] = useState<ColorPixelInspection | null>(null);

  // UI & Export
  const [isProcessing, setIsProcessing] = useState(false);
  const [statusText, setStatusText] = useState("Select an image to begin");
  const [countingPanelOpen, setCountingPanelOpen] = useState(true);
  const [heatmapPanelOpen, setHeatmapPanelOpen] = useState(true);
  const [replacementPanelOpen, setReplacementPanelOpen] = useState(true);
  const [reportFormat, setReportFormat] = useState<ColorReportFormat>("csv");
  const [isExporting, setIsExporting] = useState(false);
  const [isSendingRois, setIsSendingRois] = useState(false);

  const loadImageByPath = useCallback(
    async (path: string) => {
      setError(null);
      setStatusText("Loading image...");
      try {
        const info = await invoke<ColorImageInfo>("color_load_image", { path });
        setImageInfo(info);
        setDisplayUrl(info.preview_data_url);
        setOriginalUrl(info.preview_data_url);
        setClusterResult(null);
        setColors([]);
        setSelectedColors([]);
        setDeconvChannels([]);
        setActiveChannel(-1);
        setObjectResult(null);
        setSelectedObjectId(null);
        setShowContours(false);
        setHeatmapUrl(null);
        setShowHeatmap(false);
        setQuantResults(null);
        setCanUndo(false);
        setCanRedo(false);
        setStatusText(
          `Loaded ${info.width}×${info.height} (${info.format})${info.original_width !== info.width
            ? ` • Scaled from ${info.original_width}×${info.original_height}`
            : ""
          }`
        );
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        setError(`Failed to load image: ${msg}`);
        setStatusText(`Error: ${msg}`);
        notif.error(`Failed to load image: ${msg}`);
      }
    },
    [notif]
  );

  // Tauri native drag & drop
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let mounted = true;
    getCurrentWebviewWindow()
      .onDragDropEvent((event) => {
        if (!mounted) return;
        if (event.payload.type === "over") setIsDragOver(true);
        else if (event.payload.type === "leave") setIsDragOver(false);
        else if (event.payload.type === "drop") {
          setIsDragOver(false);
          const first = event.payload.paths?.[0];
          if (first) {
            const ext = first.split(".").pop()?.toLowerCase() || "";
            if (SUPPORTED_EXTENSIONS.includes(ext)) loadImageByPath(first);
            else notif.error(`Unsupported file ".${ext}"`);
          }
        }
      })
      .then((fn) => {
        if (mounted) unlisten = fn;
        else fn();
      })
      .catch(() => { });
    return () => {
      mounted = false;
      if (unlisten) unlisten();
    };
  }, [loadImageByPath, notif]);

  const handleSelectImage = async () => {
    try {
      const selected = await open({
        multiple: false,
        filters: [{ name: "Pathology & Standard Images", extensions: SUPPORTED_EXTENSIONS }],
      });
      if (selected && typeof selected === "string") {
        await loadImageByPath(selected);
      }
    } catch (e) {
      setError(`Failed to open file dialog: ${e}`);
    }
  };

  const applyClusterResponse = (res: ColorClusterAnalysisResult, msg: string) => {
    setClusterResult(res);
    setColors(res.colors);
    setSelectedColors([]);
    setCanUndo(res.can_undo);
    setCanRedo(res.can_redo);
    setStatusText(msg);
  };

  const applyMutation = (res: ColorMutationResponse, msg: string) => {
    setDisplayUrl(res.preview_data_url);
    setActiveChannel(-1);
    setCanUndo(res.can_undo);
    setCanRedo(res.can_redo);
    if (res.quantitative) setQuantResults(res.quantitative);
    setStatusText(msg);
  };

  const handleAnalyze = async () => {
    if (!imageInfo) return;
    setIsProcessing(true);
    setError(null);
    setStatusText("Running K-Means++ clustering...");
    try {
      const res = await invoke<ColorClusterAnalysisResult>("color_analyze_dominant", {
        k: clusterCount,
        excludeBackground,
        bgThreshold: 235,
        region: null,
      });
      applyClusterResponse(
        res,
        `Found ${res.colors.length} clusters (${res.tissue_coverage_pct.toFixed(1)}% tissue) in ${res.processing_time_ms.toFixed(0)}ms`
      );
    } catch (e) {
      setError(`Clustering failed: ${e}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRoiComplete = async (roi: ColorRoiEllipse) => {
    if (!imageInfo) return;
    setIsProcessing(true);
    setError(null);
    setStatusText("Analyzing elliptical ROI...");
    try {
      const res = await invoke<ColorClusterAnalysisResult>("color_analyze_dominant", {
        k: clusterCount,
        excludeBackground,
        bgThreshold: 235,
        region: roi,
      });
      applyClusterResponse(res, `ROI: ${res.colors.length} color clusters extracted`);
    } catch (e) {
      setError(`ROI analysis failed: ${e}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleEyedropperClick = async (x: number, y: number) => {
    if (!imageInfo) return;
    setIsProcessing(true);
    try {
      const px = await invoke<ColorPixelInspection>("color_inspect_pixel", { x, y });
      const res = await invoke<ColorClusterAnalysisResult>("color_analyze_seed", {
        seedR: px.r,
        seedG: px.g,
        seedB: px.b,
        tolerance: seedTolerance,
      });
      setClusterResult(res);
      setColors(res.colors);
      setSelectedColors(res.colors.length > 0 ? [res.colors[0].cluster_index] : []);
      setCanUndo(res.can_undo);
      setCanRedo(res.can_redo);
      setStatusText(
        `Seed ${px.hex}: ${res.colors[0]?.percentage.toFixed(2) ?? 0}% match`
      );
    } catch (e) {
      setError(`Eyedropper failed: ${e}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleEraserClick = async (x: number, y: number) => {
    if (!imageInfo) return;
    setIsProcessing(true);
    try {
      const res = await invoke<ColorMutationResponse>("color_inpaint_at_point", {
        x,
        y,
        brushRadius,
      });
      applyMutation(res, `Inpainted at (${x}, ${y})`);
    } catch (e) {
      setError(`Erase/Inpaint failed: ${e}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleHoverPixel = useCallback(async (x: number, y: number) => {
    try {
      const px = await invoke<ColorPixelInspection>("color_inspect_pixel", { x, y });
      setLivePixel(px);
    } catch { }
  }, []);

  const handleDeconvolve = async () => {
    if (!imageInfo) return;
    setIsProcessing(true);
    setError(null);
    setStatusText(`Deconvolving ${stainType}...`);
    try {
      const channels = await invoke<ColorDeconvChannelSummary[]>("color_deconvolve_stains", {
        stainType,
      });
      setDeconvChannels(channels);
      setActiveChannel(0);
      if (channels[0]) {
        setDisplayUrl(channels[0].image_data_url);
      }
      setStatusText(`Deconvolution complete (${channels.length} channels)`);
    } catch (e) {
      setError(`Deconvolution failed: ${e}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSelectChannel = async (idx: number) => {
    setActiveChannel(idx);
    if (idx === -1) {
      const base64 = await invoke<string>("get_image_as_base64").catch(() => originalUrl);
      if (base64) setDisplayUrl(base64);
    } else if (deconvChannels[idx]) {
      setDisplayUrl(deconvChannels[idx].image_data_url);
    }
  };

  const handleReplaceColor = async (r: number, g: number, b: number) => {
    if (selectedColors.length === 0) return;
    setIsProcessing(true);
    try {
      const res = await invoke<ColorMutationResponse>("color_replace_clusters", {
        clusterIndices: selectedColors,
        newR: r,
        newG: g,
        newB: b,
      });
      applyMutation(res, `Replaced ${selectedColors.length} cluster(s)`);
    } catch (e) {
      setError(`Replace failed: ${e}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRemoveColors = async () => {
    await handleReplaceColor(128, 128, 128);
  };

  const handleIsolation = async () => {
    if (selectedColors.length === 0 || isolationValue === 0) return;
    setIsProcessing(true);
    try {
      const res = await invoke<ColorMutationResponse>("color_apply_isolation", {
        clusterIndices: selectedColors,
        isolationValue,
      });
      applyMutation(res, `Isolation (${isolationValue}%) applied`);
    } catch (e) {
      setError(`Isolation failed: ${e}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleInpaintSelected = async () => {
    if (selectedColors.length === 0) return;
    setIsProcessing(true);
    try {
      const res = await invoke<ColorMutationResponse>("color_inpaint_clusters", {
        clusterIndices: selectedColors,
        radius: 5,
      });
      applyMutation(res, "Selected cluster(s) inpainted");
    } catch (e) {
      setError(`Inpaint failed: ${e}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCountObjects = async () => {
    if (selectedColors.length === 0) return;
    setIsProcessing(true);
    setStatusText("Counting color-matched objects...");
    try {
      const res = await invoke<ColorObjectCountResponse>("color_count_objects", {
        clusterIndices: selectedColors,
        threshold: colorThreshold,
        minArea,
      });
      setObjectResult(res);
      setSelectedObjectId(null);
      setShowContours(true);
      setStatusText(
        `Counted ${res.objects.length} objects in ${res.processing_time_ms.toFixed(0)}ms`
      );
    } catch (e) {
      setError(`Object counting failed: ${e}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleGenerateHeatmap = async () => {
    if (!objectResult || objectResult.objects.length === 0) return;
    setIsProcessing(true);
    setStatusText("Generating spatial density heatmap...");
    try {
      const url = await invoke<string>("color_generate_heatmap", {
        radius: heatmapRadius,
        opacity: heatmapOpacity,
      });
      setHeatmapUrl(url);
      setShowHeatmap(true);
      setStatusText("Density heatmap generated");
    } catch (e) {
      setError(`Heatmap failed: ${e}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleUndo = async () => {
    try {
      const res = await invoke<ColorMutationResponse>("color_undo");
      applyMutation(res, "Undone");
    } catch (e) {
      notif.error(`${e}`);
    }
  };

  const handleRedo = async () => {
    try {
      const res = await invoke<ColorMutationResponse>("color_redo");
      applyMutation(res, "Redone");
    } catch (e) {
      notif.error(`${e}`);
    }
  };

  const handleResetOriginal = async () => {
    try {
      const res = await invoke<ColorMutationResponse>("color_reset_to_original");
      applyMutation(res, "Reset to original image");
    } catch (e) {
      notif.error(`${e}`);
    }
  };

  const handleExportReport = async () => {
    if (!imageInfo) return;
    const baseName =
      imageInfo.file_path.split("\\").pop()?.split("/").pop()?.replace(/\.[^/.]+$/, "") ||
      "color_analysis";
    try {
      const target = await save({
        defaultPath: `${baseName}_color_report.${reportFormat}`,
        filters: [{ name: reportFormat.toUpperCase(), extensions: [reportFormat] }],
      });
      if (!target) return;

      setIsExporting(true);
      await invoke("color_export_report", {
        format: reportFormat,
        savePath: target,
        colors,
        deconvStats: deconvChannels,
      });
      notif.success(`Exported ${reportFormat.toUpperCase()} report`);
    } catch (e) {
      notif.error(`Export failed: ${e}`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportPng = async () => {
    if (!imageInfo) return;
    const baseName =
      imageInfo.file_path.split("\\").pop()?.split("/").pop()?.replace(/\.[^/.]+$/, "") ||
      "color_image";
    try {
      const target = await save({
        defaultPath: `${baseName}_processed.png`,
        filters: [{ name: "PNG Image", extensions: ["png"] }],
      });
      if (!target) return;
      setIsExporting(true);
      await invoke("color_export_image", { savePath: target });
      notif.success("Processed PNG saved");
    } catch (e) {
      notif.error(`Save PNG failed: ${e}`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleSendToRois = async () => {
    setIsSendingRois(true);
    try {
      const count = await invoke<number>("color_send_to_rois", { slideId: null });
      notif.success(`Sent ${count} object(s) to ROI Manager`);
    } catch (e) {
      notif.error(`Send to ROIs failed: ${e}`);
    } finally {
      setIsSendingRois(false);
    }
  };

  const toggleColorSelection = (clusterIndex: number) => {
    setSelectedColors((prev) =>
      prev.includes(clusterIndex)
        ? prev.filter((i) => i !== clusterIndex)
        : [...prev, clusterIndex]
    );
  };

  const selectedObject =
    objectResult?.objects.find((o) => o.id === selectedObjectId) || null;
  const fileName = imageInfo
    ? imageInfo.file_path.split("\\").pop()?.split("/").pop()
    : null;

  return (
    <div className="flex h-full gap-3 p-3">
      {/* Left Sidebar - TOOLS & CLUSTERING */}
      <div className="w-[276px] shrink-0 glass-panel p-3.5 flex flex-col gap-3 overflow-y-auto">
        <div className="flex items-center justify-between">
          <div>
            <h2 style={{ color: "var(--text-1)" }} className="text-[13px] font-bold tracking-wider uppercase">
              Color Analysis
            </h2>
            <p style={{ color: "var(--text-4)" }} className="text-[10.5px] mt-0.5">
              K-Means++ & Beer-Lambert Unmixing
            </p>
          </div>
          {imageInfo && (
            <div className="flex items-center gap-0.5">
              <button
                onClick={handleUndo}
                disabled={!canUndo}
                className="p-1.5 rounded-lg hover:bg-white/10 disabled:opacity-30"
                style={{ color: "var(--text-2)" }}
                title="Undo"
              >
                <Undo2 size={13} />
              </button>
              <button
                onClick={handleRedo}
                disabled={!canRedo}
                className="p-1.5 rounded-lg hover:bg-white/10 disabled:opacity-30"
                style={{ color: "var(--text-2)" }}
                title="Redo"
              >
                <Redo2 size={13} />
              </button>
              <button
                onClick={handleResetOriginal}
                disabled={!canUndo}
                className="p-1.5 rounded-lg hover:bg-white/10 disabled:opacity-30"
                style={{ color: "var(--text-2)" }}
                title="Reset to Original Image"
              >
                <RotateCcw size={13} />
              </button>
            </div>
          )}
        </div>

        {/* Image card */}
        <div className="glass-card p-2.5">
          <div className="flex items-center gap-2.5">
            {originalUrl ? (
              <img
                src={originalUrl}
                alt=""
                className="w-11 h-11 rounded-lg object-cover shrink-0"
                style={{ border: "1px solid var(--border-2)" }}
              />
            ) : (
              <div
                style={{ background: "var(--bg-2)" }}
                className="w-11 h-11 rounded-lg flex items-center justify-center shrink-0"
              >
                <ImageIcon size={15} style={{ color: "var(--text-4)" }} />
              </div>
            )}
            <div className="flex-1 min-w-0">
              <p style={{ color: "var(--text-1)" }} className="text-[11px] font-semibold truncate">
                {fileName || "No image"}
              </p>
              <p style={{ color: "var(--text-4)" }} className="text-[9px] truncate tabular-nums">
                {imageInfo ? `${imageInfo.width}×${imageInfo.height} • ${imageInfo.format}` : "Drop or select"}
              </p>
              <button
                onClick={handleSelectImage}
                className="mt-1 text-[9px] font-semibold px-2 py-0.5 rounded"
                style={{
                  color: "#32D5E8",
                  background: "rgba(50,213,232,0.1)",
                  border: "1px solid rgba(50,213,232,0.28)",
                }}
              >
                {imageInfo ? "Change Image" : "Select Image"}
              </button>
            </div>
          </div>
        </div>

        {/* Canvas Tools */}
        <div>
          <span
            style={{ color: "var(--text-4)" }}
            className="text-[10px] font-semibold tracking-widest uppercase mb-1.5 block"
          >
            Canvas Tool
          </span>
          <div
            className="flex gap-1 p-1 rounded-xl"
            style={{ background: "var(--bg-1)", border: "1px solid var(--border-1)" }}
          >
            {(
              [
                { mode: "select" as ToolMode, icon: <MousePointer size={13} />, label: "Pan" },
                { mode: "roi" as ToolMode, icon: <Pencil size={13} />, label: "ROI" },
                { mode: "eyedropper" as ToolMode, icon: <Pipette size={13} />, label: "Pick" },
                { mode: "eraser" as ToolMode, icon: <Eraser size={13} />, label: "Erase" },
              ]
            ).map((t) => (
              <button
                key={t.mode}
                onClick={() => setToolMode(t.mode)}
                className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg text-[10px] font-semibold transition-all"
                style={{
                  background: toolMode === t.mode ? "rgba(50,213,232,0.16)" : "transparent",
                  color: toolMode === t.mode ? "#32D5E8" : "var(--text-4)",
                }}
              >
                {t.icon} {t.label}
              </button>
            ))}
          </div>

          {toolMode === "eyedropper" && (
            <div className="mt-2">
              <div className="flex justify-between text-[9.5px] mb-1">
                <span style={{ color: "var(--text-4)" }}>Seed Tolerance</span>
                <span className="text-[#32D5E8] font-bold">{seedTolerance}</span>
              </div>
              <input
                type="range"
                min={5}
                max={80}
                value={seedTolerance}
                onChange={(e) => setSeedTolerance(Number(e.target.value))}
              />
            </div>
          )}

          {toolMode === "eraser" && (
            <div className="mt-2">
              <div className="flex justify-between text-[9.5px] mb-1">
                <span style={{ color: "var(--text-4)" }}>Erase Brush Radius</span>
                <span className="text-[#32D5E8] font-bold">{brushRadius} px</span>
              </div>
              <input
                type="range"
                min={3}
                max={35}
                value={brushRadius}
                onChange={(e) => setBrushRadius(Number(e.target.value))}
              />
            </div>
          )}
        </div>

        <div className="h-[1px]" style={{ background: "var(--border-2)" }} />

        {/* K-Means++ Clustering & Stain Deconvolution */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span style={{ color: "var(--text-4)" }} className="text-[10px] font-semibold uppercase">
              Clusters (k)
            </span>
            <span className="text-[11px] font-bold text-[#32D5E8] tabular-nums">{clusterCount}</span>
          </div>
          <input
            type="range"
            min={2}
            max={12}
            value={clusterCount}
            onChange={(e) => setClusterCount(Number(e.target.value))}
          />

          <label className="flex items-center justify-between glass-card px-2.5 py-1.5 cursor-pointer">
            <span className="text-[10px]" style={{ color: "var(--text-2)" }}>
              Exclude Glass Background
            </span>
            <input
              type="checkbox"
              checked={excludeBackground}
              onChange={(e) => setExcludeBackground(e.target.checked)}
              className="accent-[#32D5E8]"
            />
          </label>

          <button
            onClick={handleAnalyze}
            disabled={!imageInfo || isProcessing}
            className="btn-accent w-full flex items-center justify-center gap-2 text-[11px] py-2"
          >
            <Play size={13} fill="currentColor" /> Analyze Dominant Colors
          </button>

          <div className="flex gap-1.5 pt-1">
            <select
              value={stainType}
              onChange={(e) => setStainType(e.target.value)}
              className="glass-input text-[10.5px] flex-1"
            >
              {STAIN_TYPES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <button
              onClick={handleDeconvolve}
              disabled={!imageInfo || isProcessing}
              className="btn-glass px-2.5 text-[10.5px] font-semibold"
            >
              Unmix
            </button>
          </div>
        </div>

        {/* Selected Cluster Manipulation Tools */}
        {selectedColors.length > 0 && (
          <>
            <div className="h-[1px]" style={{ background: "var(--border-2)" }} />

            {/* Counting */}
            <div>
              <button
                onClick={() => setCountingPanelOpen(!countingPanelOpen)}
                className="flex items-center justify-between w-full py-0.5"
              >
                <span style={{ color: "var(--text-2)" }} className="text-[11px] font-semibold flex items-center gap-1.5">
                  <Target size={12} /> Object Counting
                </span>
                {countingPanelOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </button>
              {countingPanelOpen && (
                <div className="space-y-2 mt-2">
                  <div>
                    <div className="flex justify-between text-[9.5px]">
                      <span style={{ color: "var(--text-4)" }}>Tolerance</span>
                      <span className="text-[#32D5E8] font-bold">{colorThreshold}</span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={100}
                      value={colorThreshold}
                      onChange={(e) => setColorThreshold(Number(e.target.value))}
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[9.5px]">
                      <span style={{ color: "var(--text-4)" }}>Min Size</span>
                      <span className="text-[#32D5E8] font-bold">{minArea} px</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={400}
                      step={5}
                      value={minArea}
                      onChange={(e) => setMinArea(Number(e.target.value))}
                    />
                  </div>
                  <button
                    onClick={handleCountObjects}
                    disabled={isProcessing}
                    className="btn-glass w-full text-[10.5px] py-1.5 font-semibold"
                  >
                    Count Objects ({selectedColors.length} cluster)
                  </button>
                </div>
              )}
            </div>

            {/* Heatmap */}
            <div>
              <button
                onClick={() => setHeatmapPanelOpen(!heatmapPanelOpen)}
                className="flex items-center justify-between w-full py-0.5"
              >
                <span style={{ color: "var(--text-2)" }} className="text-[11px] font-semibold flex items-center gap-1.5">
                  <Droplets size={12} /> Spatial Heatmap
                </span>
                {heatmapPanelOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </button>
              {heatmapPanelOpen && (
                <div className="space-y-2 mt-2">
                  <div className="flex justify-between text-[9.5px]">
                    <span style={{ color: "var(--text-4)" }}>KDE Radius: {heatmapRadius}</span>
                    <span style={{ color: "var(--text-4)" }}>Alpha: {heatmapOpacity.toFixed(1)}</span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="range"
                      min={5}
                      max={100}
                      step={5}
                      value={heatmapRadius}
                      onChange={(e) => setHeatmapRadius(Number(e.target.value))}
                      className="flex-1"
                    />
                    <input
                      type="range"
                      min={0.1}
                      max={1.0}
                      step={0.1}
                      value={heatmapOpacity}
                      onChange={(e) => setHeatmapOpacity(Number(e.target.value))}
                      className="flex-1"
                    />
                  </div>
                  <button
                    onClick={handleGenerateHeatmap}
                    disabled={!objectResult || objectResult.objects.length === 0 || isProcessing}
                    className="btn-glass w-full text-[10.5px] py-1.5 font-semibold"
                  >
                    Generate Heatmap
                  </button>
                </div>
              )}
            </div>

            {/* Isolation & Replacement */}
            <div>
              <span style={{ color: "var(--text-2)" }} className="text-[11px] font-semibold flex items-center gap-1.5 mb-1.5">
                <Eye size={12} /> Isolate ({isolationValue}%)
              </span>
              <div className="flex gap-1.5 items-center">
                <input
                  type="range"
                  min={-100}
                  max={100}
                  value={isolationValue}
                  onChange={(e) => setIsolationValue(Number(e.target.value))}
                  className="flex-1"
                />
                <button
                  onClick={handleIsolation}
                  disabled={isolationValue === 0 || isProcessing}
                  className="btn-glass text-[10px] px-2 py-1"
                >
                  Apply
                </button>
              </div>
            </div>

            <div>
              <button
                onClick={() => setReplacementPanelOpen(!replacementPanelOpen)}
                className="flex items-center justify-between w-full py-0.5"
              >
                <span style={{ color: "var(--text-2)" }} className="text-[11px] font-semibold flex items-center gap-1.5">
                  <Palette size={12} /> Replace / Remove
                </span>
                {replacementPanelOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </button>
              {replacementPanelOpen && (
                <div className="space-y-2 mt-2">
                  <div className="flex flex-wrap gap-1.5 items-center">
                    {REPLACEMENT_COLORS.map((c) => (
                      <button
                        key={c.name}
                        onClick={() => handleReplaceColor(c.r, c.g, c.b)}
                        className="w-6 h-6 rounded-md border hover:scale-110 transition-transform"
                        style={{
                          background: `rgb(${c.r},${c.g},${c.b})`,
                          borderColor: "var(--border-3)",
                        }}
                        title={c.name}
                      />
                    ))}
                    <input
                      type="color"
                      value={customReplaceHex}
                      onChange={(e) => setCustomReplaceHex(e.target.value)}
                      className="w-6 h-6 rounded cursor-pointer bg-transparent border-0 p-0"
                      title="Custom replacement color"
                    />
                    <button
                      onClick={() => {
                        const { r, g, b } = hexToRgb(customReplaceHex);
                        handleReplaceColor(r, g, b);
                      }}
                      className="btn-glass text-[9.5px] px-2 py-1"
                    >
                      Fill
                    </button>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      onClick={handleRemoveColors}
                      className="btn-glass flex-1 flex items-center justify-center gap-1 text-[10px] py-1.5"
                    >
                      <Trash2 size={11} /> Gray Out
                    </button>
                    <button
                      onClick={handleInpaintSelected}
                      className="btn-glass flex-1 flex items-center justify-center gap-1 text-[10px] py-1.5"
                    >
                      <Eraser size={11} /> Inpaint
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Center Viewport + Status + Palette */}
      <div className="flex-1 flex flex-col gap-3 min-w-0">
        <ColorAnalysisViewport
          ref={viewportRef}
          imageInfo={imageInfo}
          displayUrl={displayUrl}
          contoursOverlayUrl={objectResult?.contours_overlay_url ?? null}
          showContours={showContours}
          heatmapUrl={heatmapUrl}
          heatmapOpacity={heatmapOpacity}
          showHeatmap={showHeatmap}
          toolMode={toolMode}
          selectedObjectId={selectedObjectId}
          selectedObject={selectedObject}
          isProcessing={isProcessing}
          isDragOver={isDragOver}
          error={error}
          isPeekingOriginal={isPeekingOriginal}
          originalUrl={originalUrl}
          onTogglePeekOriginal={setIsPeekingOriginal}
          onToggleContours={() => setShowContours((v) => !v)}
          onToggleHeatmap={() => setShowHeatmap((v) => !v)}
          onPickImage={handleSelectImage}
          onDropFiles={(files) => {
            setIsDragOver(false);
            const f = files[0] as File & { path?: string };
            if (f?.path) loadImageByPath(f.path);
          }}
          onDismissError={() => setError(null)}
          onRoiComplete={handleRoiComplete}
          onEyedropperClick={handleEyedropperClick}
          onEraserClick={handleEraserClick}
          onHoverPixel={handleHoverPixel}
          onLeaveCanvas={() => setLivePixel(null)}
        />

        {/* Live Status & Pixel Readout Bar */}
        <div
          className="glass-panel px-4 py-2 flex items-center justify-between text-[11px]"
        >
          <span style={{ color: "var(--text-3)" }} className="truncate">
            {statusText}
          </span>
          {livePixel && (
            <div className="flex items-center gap-2 shrink-0 ml-3">
              <div
                className="w-4 h-4 rounded border"
                style={{ background: livePixel.hex, borderColor: "var(--border-3)" }}
              />
              <span className="font-mono text-[10px]" style={{ color: "var(--text-1)" }}>
                ({livePixel.x},{livePixel.y}) {livePixel.hex} RGB({livePixel.r},{livePixel.g},{livePixel.b})
                {livePixel.cluster_index >= 0 ? ` • C${livePixel.cluster_index + 1}` : ""}
              </span>
            </div>
          )}
        </div>

        {/* Dominant Colors Palette Bar */}
        {colors.length > 0 && (
          <div className="glass-panel p-3 animate-slide-up">
            <div className="flex items-center justify-between mb-2">
              <span
                style={{ color: "var(--text-4)" }}
                className="text-[10px] font-bold tracking-widest uppercase"
              >
                Dominant Colors {clusterResult?.roi_applied ? "(ROI)" : ""}
              </span>
              <span className="text-[10px] tabular-nums" style={{ color: "var(--text-4)" }}>
                {colors.length} clusters • Click to select for Counting / Isolation / Inpaint
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5 mb-2.5">
              {colors.map((c) => {
                const isSel = selectedColors.includes(c.cluster_index);
                return (
                  <button
                    key={c.cluster_index}
                    onClick={() => toggleColorSelection(c.cluster_index)}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl transition-all"
                    style={{
                      background: isSel ? "rgba(50, 213, 232, 0.16)" : "var(--bg-2)",
                      border: `1px solid ${isSel ? "rgba(50, 213, 232, 0.5)" : "var(--border-1)"}`,
                    }}
                  >
                    <div
                      className="w-5 h-5 rounded-md border"
                      style={{ background: c.hex, borderColor: "var(--border-3)" }}
                    />
                    <div className="text-left">
                      <p style={{ color: "var(--text-1)" }} className="text-[10.5px] font-semibold font-mono">
                        {c.hex}
                      </p>
                      <p style={{ color: "var(--text-4)" }} className="text-[9px] tabular-nums">
                        {c.percentage.toFixed(1)}%
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="h-2.5 rounded-full overflow-hidden flex" style={{ background: "var(--bg-2)" }}>
              {colors.map((c) => (
                <div
                  key={c.cluster_index}
                  className="h-full transition-all"
                  style={{ width: `${c.percentage}%`, background: c.hex }}
                  title={`${c.hex}: ${c.percentage.toFixed(1)}%`}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Right Quantitative & Objects Panel */}
      {imageInfo && (
        <ColorResultsPanel
          deconvChannels={deconvChannels}
          activeChannel={activeChannel}
          objectResult={objectResult}
          selectedObjectId={selectedObjectId}
          quantResults={quantResults}
          reportFormat={reportFormat}
          isExporting={isExporting}
          isSendingRois={isSendingRois}
          hasColors={colors.length > 0}
          onSelectChannel={handleSelectChannel}
          onSelectObject={(obj) =>
            setSelectedObjectId((prev) => (prev === obj.id ? null : obj.id))
          }
          onZoomToObject={(obj) => {
            setSelectedObjectId(obj.id);
            viewportRef.current?.zoomToObject(obj);
          }}
          onChangeReportFormat={setReportFormat}
          onExportReport={handleExportReport}
          onExportPng={handleExportPng}
          onSendToRois={handleSendToRois}
        />
      )}
    </div>
  );
}
