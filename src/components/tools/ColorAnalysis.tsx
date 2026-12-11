import { useState, useEffect, useRef, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { Eraser, Trash2 } from "lucide-react";
import { useNotification } from "../../contexts/NotificationContext";
import { useAppSettings } from "../../hooks/useAppSettings";
import { useCaseContextStore } from "../../stores/case-context-store";
import { useActiveDocumentSync, type DocumentLoadGuard } from "../../hooks/useActiveDocumentSync";
import { defaultExportPath } from "../../lib/exportPath";
import { getSessionValue, setSessionValue } from "../../lib/workspaceSession";
import ColorAnalysisViewport, { ColorViewportHandle } from "./color-analysis/ColorAnalysisViewport";
import ColorLeftPanel from "./color-analysis/ColorLeftPanel";
import ColorResultsPanel from "./color-analysis/ColorResultsPanel";
import { buildColorHtmlReport } from "./color-analysis/colorHtmlReport";
import {
  ColorAnalysisProfile,
  ColorClusterAnalysisResult,
  ColorDeconvChannelSummary,
  ColorHistogramData,
  ColorImageInfo,
  ColorMutationResponse,
  ColorObjectCountResponse,
  ColorPixelInspection,
  ColorReportFormat,
  ColorRoiComparisonItem,
  ColorRoiEllipse,
  ColorRoiItem,
  ColorSpace,
  CustomStainVectorsInput,
  DominantColor,
  IhcThresholds,
  STAIN_TYPES,
  ToolMode,
} from "./color-analysis/types";

const SUPPORTED_EXTENSIONS = ["jpg", "jpeg", "png", "bmp", "gif", "tif", "tiff", "svs", "ndpi"];

interface ColorAnalysisSessionState {
  imagePath: string | null;
  toolMode: ToolMode;
  colorSpace: ColorSpace;
  clusterCount: number;
  excludeBackground: boolean;
  seedTolerance: number;
  brushRadius: number;
  clusterResult: ColorClusterAnalysisResult | null;
  colors: DominantColor[];
  selectedColors: number[];
  clusterLabels: Record<number, string>;
  rois: ColorRoiItem[];
  roiComparisons: ColorRoiComparisonItem[];
  stainType: string;
  deconvChannels: ColorDeconvChannelSummary[];
  activeChannel: number;
  ihcThresholds: IhcThresholds;
  showIhcOverlay: boolean;
  customStain: CustomStainVectorsInput | null;
  colorThreshold: number;
  objectResult: ColorObjectCountResponse | null;
  selectedObjectId: number | null;
  showContours: boolean;
  heatmapRadius: number;
  heatmapOpacity: number;
  heatmapUrl: string | null;
  showHeatmap: boolean;
  quantResults: { pixel_count: number; percentage: number } | null;
  statusText: string;
  reportFormat: ColorReportFormat;
}

export default function ColorAnalysis() {
  const notif = useNotification();
  const appSettings = useAppSettings((s) => s.settings);
  const viewportRef = useRef<ColorViewportHandle>(null);
  const initialSession = useRef(
    getSessionValue<Partial<ColorAnalysisSessionState>>("tab:color_analysis", {})
  ).current;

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
  const [toolMode, setToolMode] = useState<ToolMode>(() => initialSession.toolMode ?? "select");
  const [colorSpace, setColorSpace] = useState<ColorSpace>(
    () => initialSession.colorSpace ?? "rgb"
  );
  const [clusterCount, setClusterCount] = useState<number>(
    () => initialSession.clusterCount ?? 5
  );
  const [excludeBackground, setExcludeBackground] = useState<boolean>(
    () => initialSession.excludeBackground ?? true
  );
  const [seedTolerance, setSeedTolerance] = useState<number>(
    () => initialSession.seedTolerance ?? 24
  );
  const [brushRadius, setBrushRadius] = useState<number>(() => initialSession.brushRadius ?? 10);
  const [clusterResult, setClusterResult] = useState<ColorClusterAnalysisResult | null>(
    () => initialSession.clusterResult ?? null
  );
  const [colors, setColors] = useState<DominantColor[]>(() => initialSession.colors ?? []);
  const [selectedColors, setSelectedColors] = useState<number[]>(
    () => initialSession.selectedColors ?? []
  );
  const [clusterLabels, setClusterLabels] = useState<Record<number, string>>(
    () => initialSession.clusterLabels ?? {}
  );
  const [hoveredClusterMaskUrl, setHoveredClusterMaskUrl] = useState<string | null>(null);
  const clusterMaskCacheRef = useRef<Map<number, string>>(new Map());

  // Multi-ROI & Comparison
  const [rois, setRois] = useState<ColorRoiItem[]>(() => initialSession.rois ?? []);
  const [roiComparisons, setRoiComparisons] = useState<ColorRoiComparisonItem[]>(
    () => initialSession.roiComparisons ?? []
  );

  // Stain Deconvolution & IHC
  const [stainType, setStainType] = useState<string>(
    () => initialSession.stainType ?? STAIN_TYPES[0]
  );
  const [deconvChannels, setDeconvChannels] = useState<ColorDeconvChannelSummary[]>(
    () => initialSession.deconvChannels ?? []
  );
  const [activeChannel, setActiveChannel] = useState<number>(
    () => initialSession.activeChannel ?? -1
  );
  const [ihcThresholds, setIhcThresholds] = useState<IhcThresholds>(
    () =>
      initialSession.ihcThresholds ?? {
        weak: 0.15,
        moderate: 0.35,
        strong: 0.6,
      }
  );
  const [showIhcOverlay, setShowIhcOverlay] = useState<boolean>(
    () => initialSession.showIhcOverlay ?? false
  );
  const [customStain, setCustomStain] = useState<CustomStainVectorsInput | null>(
    () => initialSession.customStain ?? null
  );
  const [stainPickTarget, setStainPickTarget] = useState<"stain1" | "stain2" | "bg" | null>(null);

  // Histogram & Profiles
  const [histogram, setHistogram] = useState<ColorHistogramData | null>(null);
  const [profiles, setProfiles] = useState<ColorAnalysisProfile[]>(() => {
    try {
      const raw = localStorage.getItem("tissueai_color_profiles_v1");
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // Counting & Heatmap
  const [colorThreshold, setColorThreshold] = useState<number>(
    () => initialSession.colorThreshold ?? 22
  );
  const [minArea] = useState(15);
  const [objectResult, setObjectResult] = useState<ColorObjectCountResponse | null>(
    () => initialSession.objectResult ?? null
  );
  const [selectedObjectId, setSelectedObjectId] = useState<number | null>(
    () => initialSession.selectedObjectId ?? null
  );
  const [showContours, setShowContours] = useState<boolean>(
    () => initialSession.showContours ?? false
  );
  const [heatmapRadius, setHeatmapRadius] = useState<number>(
    () => initialSession.heatmapRadius ?? 30
  );
  const [heatmapOpacity, setHeatmapOpacity] = useState<number>(
    () => initialSession.heatmapOpacity ?? 0.75
  );
  const [heatmapUrl, setHeatmapUrl] = useState<string | null>(
    () => initialSession.heatmapUrl ?? null
  );
  const [showHeatmap, setShowHeatmap] = useState<boolean>(
    () => initialSession.showHeatmap ?? false
  );

  // Manipulation & Quantitative
  const [quantResults, setQuantResults] = useState<{ pixel_count: number; percentage: number } | null>(
    () => initialSession.quantResults ?? null
  );
  const [livePixel, setLivePixel] = useState<ColorPixelInspection | null>(null);

  // UI & Export
  const [isProcessing, setIsProcessing] = useState(false);
  const [statusText, setStatusText] = useState<string>(
    () => initialSession.statusText ?? "Select an image to begin"
  );
  const [reportFormat, setReportFormat] = useState<ColorReportFormat>(
    () => initialSession.reportFormat ?? "csv"
  );
  const [isExporting, setIsExporting] = useState(false);
  const [isSendingRois, setIsSendingRois] = useState(false);

  const loadSeqRef = useRef(0);

  const loadImageByPath = useCallback(
    async (path: string, guard?: DocumentLoadGuard) => {
      const seq = ++loadSeqRef.current;
      const isStillCurrent = () =>
        loadSeqRef.current === seq && (guard ? guard.isCurrent() : true);

      setError(null);
      setStatusText("Loading image...");
      try {
        const info = await invoke<ColorImageInfo>("color_load_image", { path });
        if (!isStillCurrent()) return;
        setImageInfo(info);
        notifyDocumentOpenedRef.current(path);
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
        setRois([]);
        setRoiComparisons([]);
        setClusterLabels({});
        clusterMaskCacheRef.current.clear();
        setHoveredClusterMaskUrl(null);
        setCanUndo(false);
        setCanRedo(false);
        invoke<ColorHistogramData>("color_compute_histogram", { bins: 64 })
          .then((h) => {
            if (isStillCurrent()) setHistogram(h);
          })
          .catch(() => {
            if (isStillCurrent()) setHistogram(null);
          });
        setStatusText(
          `Loaded ${info.width}×${info.height} (${info.format})${info.original_width !== info.width
            ? ` • Scaled from ${info.original_width}×${info.original_height}`
            : ""
          }`
        );
      } catch (e) {
        if (!isStillCurrent()) return;
        const msg = e instanceof Error ? e.message : String(e);
        setError(`Failed to load image: ${msg}`);
        setStatusText(`Error: ${msg}`);
        notif.error(`Failed to load image: ${msg}`);
      }
    },
    [notif]
  );

  const handleClearDocument = useCallback(() => {
    loadSeqRef.current += 1;
    setError(null);
    setImageInfo(null);
    setDisplayUrl(null);
    setOriginalUrl(null);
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
    setRois([]);
    setRoiComparisons([]);
    setClusterLabels({});
    clusterMaskCacheRef.current.clear();
    setHoveredClusterMaskUrl(null);
    setHistogram(null);
    setCanUndo(false);
    setCanRedo(false);
    setStatusText("Ready — Load a tissue image");
  }, []);

  // Restore previously open image & ColorAnalysisState without clearing restored results
  useEffect(() => {
    if (!initialSession.imagePath) return;
    let cancelled = false;
    invoke<ColorImageInfo>("color_load_image", { path: initialSession.imagePath })
      .then((info) => {
        if (cancelled) return;
        setImageInfo(info);
        if (initialSession.imagePath) {
          notifyDocumentOpenedRef.current(initialSession.imagePath);
        }
        setDisplayUrl(info.preview_data_url);
        setOriginalUrl(info.preview_data_url);
        invoke<ColorHistogramData>("color_compute_histogram", { bins: 64 })
          .then((h) => {
            if (!cancelled) setHistogram(h);
          })
          .catch(() => { });
      })
      .catch(() => { });
    return () => {
      cancelled = true;
    };
  }, []);

  // Continuously checkpoint ColorAnalysis tab state for crash/exit recovery
  useEffect(() => {
    setSessionValue<ColorAnalysisSessionState>("tab:color_analysis", {
      imagePath: imageInfo?.file_path ?? initialSession.imagePath ?? null,
      toolMode,
      colorSpace,
      clusterCount,
      excludeBackground,
      seedTolerance,
      brushRadius,
      clusterResult,
      colors,
      selectedColors,
      clusterLabels,
      rois,
      roiComparisons,
      stainType,
      deconvChannels,
      activeChannel,
      ihcThresholds,
      showIhcOverlay,
      customStain,
      colorThreshold,
      objectResult,
      selectedObjectId,
      showContours,
      heatmapRadius,
      heatmapOpacity,
      heatmapUrl,
      showHeatmap,
      quantResults,
      statusText,
      reportFormat,
    });
  }, [
    imageInfo?.file_path,
    toolMode,
    colorSpace,
    clusterCount,
    excludeBackground,
    seedTolerance,
    brushRadius,
    clusterResult,
    colors,
    selectedColors,
    clusterLabels,
    rois,
    roiComparisons,
    stainType,
    deconvChannels,
    activeChannel,
    ihcThresholds,
    showIhcOverlay,
    customStain,
    colorThreshold,
    objectResult,
    selectedObjectId,
    showContours,
    heatmapRadius,
    heatmapOpacity,
    heatmapUrl,
    showHeatmap,
    quantResults,
    statusText,
    reportFormat,
  ]);

  const notifyDocumentOpenedRef = useRef<(path: string) => void>(() => {});
  const activeCaseContext = useCaseContextStore((s) => s.activeContext);
  const { notifyDocumentOpened } = useActiveDocumentSync(
    imageInfo?.file_path ?? null,
    loadImageByPath,
    handleClearDocument
  );
  notifyDocumentOpenedRef.current = notifyDocumentOpened;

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
    clusterMaskCacheRef.current.clear();
    setHoveredClusterMaskUrl(null);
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
    invoke<ColorHistogramData>("color_compute_histogram", { bins: 64 })
      .then(setHistogram)
      .catch(() => { });
    setStatusText(msg);
  };

  const toBackendRois = (items: ColorRoiItem[]) =>
    items.map((r) => ({
      kind: r.kind,
      name: r.name,
      center_x: r.center_x ?? null,
      center_y: r.center_y ?? null,
      radius_x: r.radius_x ?? null,
      radius_y: r.radius_y ?? null,
      points: r.points ?? null,
    }));

  const handleAnalyze = async () => {
    if (!imageInfo) return;
    setIsProcessing(true);
    setError(null);
    setStatusText(`Running K-Means++ (${colorSpace.toUpperCase()}) clustering...`);
    try {
      const res = await invoke<ColorClusterAnalysisResult>("color_analyze_dominant", {
        k: clusterCount,
        excludeBackground,
        bgThreshold: 235,
        region: null,
        rois: rois.length > 0 ? toBackendRois(rois) : null,
        colorSpace,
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
    const newRoi: ColorRoiItem = {
      id: `roi_${Date.now()}`,
      name: `ROI #${rois.length + 1}`,
      kind: "ellipse",
      ...roi,
    };
    const nextRois = [...rois, newRoi];
    setRois(nextRois);
    setIsProcessing(true);
    setError(null);
    setStatusText("Analyzing elliptical ROI...");
    try {
      const res = await invoke<ColorClusterAnalysisResult>("color_analyze_dominant", {
        k: clusterCount,
        excludeBackground,
        bgThreshold: 235,
        region: roi,
        rois: toBackendRois(nextRois),
        colorSpace,
      });
      applyClusterResponse(res, `${newRoi.name}: ${res.colors.length} color clusters extracted`);
    } catch (e) {
      setError(`ROI analysis failed: ${e}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePolygonComplete = async (points: [number, number][]) => {
    if (!imageInfo || points.length < 3) return;
    const newRoi: ColorRoiItem = {
      id: `poly_${Date.now()}`,
      name: `ROI #${rois.length + 1}`,
      kind: "polygon",
      points,
    };
    const nextRois = [...rois, newRoi];
    setRois(nextRois);
    setIsProcessing(true);
    setError(null);
    setStatusText(`Analyzing polygon ${newRoi.name}...`);
    try {
      const res = await invoke<ColorClusterAnalysisResult>("color_analyze_dominant", {
        k: clusterCount,
        excludeBackground,
        bgThreshold: 235,
        region: null,
        rois: toBackendRois(nextRois),
        colorSpace,
      });
      applyClusterResponse(res, `${newRoi.name}: ${res.colors.length} color clusters extracted`);
    } catch (e) {
      setError(`Polygon ROI analysis failed: ${e}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCompareRois = async () => {
    if (!imageInfo || rois.length < 2) return;
    setIsProcessing(true);
    setStatusText(`Comparing ${rois.length} ROIs...`);
    try {
      const comp = await invoke<ColorRoiComparisonItem[]>("color_compare_rois", {
        rois: toBackendRois(rois),
        stainType,
        weakThresh: ihcThresholds.weak,
        moderateThresh: ihcThresholds.moderate,
        strongThresh: ihcThresholds.strong,
        customVectors: customStain,
      });
      setRoiComparisons(comp);
      setStatusText(`Compared ${comp.length} ROIs`);
    } catch (e) {
      setError(`ROI comparison failed: ${e}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleMergeClusters = async () => {
    if (selectedColors.length < 2) return;
    setIsProcessing(true);
    try {
      const res = await invoke<ColorClusterAnalysisResult>("color_merge_clusters", {
        clusterIndices: selectedColors,
      });
      applyClusterResponse(res, `Merged ${selectedColors.length} clusters`);
    } catch (e) {
      setError(`Merge failed: ${e}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleHoverCluster = async (clusterIndex: number | null) => {
    if (clusterIndex === null) {
      setHoveredClusterMaskUrl(null);
      return;
    }
    const cached = clusterMaskCacheRef.current.get(clusterIndex);
    if (cached) {
      setHoveredClusterMaskUrl(cached);
      return;
    }
    try {
      const url = await invoke<string>("color_cluster_mask", { clusterIndex });
      clusterMaskCacheRef.current.set(clusterIndex, url);
      setHoveredClusterMaskUrl(url);
    } catch {
      setHoveredClusterMaskUrl(null);
    }
  };

  const handleStainPickClick = (
    _x: number,
    _y: number,
    rgb: [number, number, number]
  ) => {
    if (!stainPickTarget) return;
    const base: CustomStainVectorsInput = customStain ?? {
      stain1_name: "Custom Stain 1",
      stain1_rgb: [65, 60, 125],
      stain2_name: "Custom Stain 2",
      stain2_rgb: [155, 100, 60],
      bg_rgb: [245, 245, 245],
    };
    const next: CustomStainVectorsInput = {
      ...base,
      ...(stainPickTarget === "stain1" ? { stain1_rgb: rgb } : {}),
      ...(stainPickTarget === "stain2" ? { stain2_rgb: rgb } : {}),
      ...(stainPickTarget === "bg" ? { bg_rgb: rgb } : {}),
    };
    setCustomStain(next);
    if (stainPickTarget === "stain1") setStainPickTarget("stain2");
    else if (stainPickTarget === "stain2") setStainPickTarget("bg");
    else {
      setStainPickTarget(null);
      setToolMode("select");
      notif.success("Custom stain matrix calibrated");
    }
  };

  const handleSaveProfile = (name: string) => {
    const profile: ColorAnalysisProfile = {
      id: `prof_${Date.now()}`,
      name,
      colorSpace,
      clusterCount,
      excludeBackground,
      colorThreshold,
      stainType,
      ihcThresholds,
      heatmapRadius,
      heatmapOpacity,
    };
    const next = [profile, ...profiles];
    setProfiles(next);
    localStorage.setItem("tissueai_color_profiles_v1", JSON.stringify(next));
    notif.success(`Saved preset "${name}"`);
  };

  const handleLoadProfile = (p: ColorAnalysisProfile) => {
    setColorSpace(p.colorSpace);
    setClusterCount(p.clusterCount);
    setExcludeBackground(p.excludeBackground);
    setColorThreshold(p.colorThreshold);
    setStainType(p.stainType);
    setIhcThresholds(p.ihcThresholds);
    setHeatmapRadius(p.heatmapRadius);
    setHeatmapOpacity(p.heatmapOpacity);
    notif.info(`Loaded preset "${p.name}"`);
  };

  const handleDeleteProfile = (id: string) => {
    const next = profiles.filter((p) => p.id !== id);
    setProfiles(next);
    localStorage.setItem("tissueai_color_profiles_v1", JSON.stringify(next));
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
    setStatusText(customStain ? "Deconvolving Custom Stain..." : `Deconvolving ${stainType}...`);
    try {
      const channels = await invoke<ColorDeconvChannelSummary[]>("color_deconvolve_stains", {
        stainType,
        weakThresh: ihcThresholds.weak,
        moderateThresh: ihcThresholds.moderate,
        strongThresh: ihcThresholds.strong,
        customVectors: customStain,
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

  const handleIsolateSelected = async () => {
    if (selectedColors.length === 0) return;
    setIsProcessing(true);
    try {
      const res = await invoke<ColorMutationResponse>("color_apply_isolation", {
        clusterIndices: selectedColors,
        isolationValue: 100,
      });
      applyMutation(res, "Isolated selected clusters");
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

  const handleExportHtmlReport = async () => {
    if (!imageInfo) return;
    const baseName =
      imageInfo.file_path.split("\\").pop()?.split("/").pop()?.replace(/\.[^/.]+$/, "") ||
      "color_analysis";
    try {
      const target = await save({
        defaultPath: defaultExportPath(
          appSettings.reports_dir,
          `${baseName}_color_report.html`
        ),
        filters: [{ name: "HTML Report", extensions: ["html"] }],
      });
      if (!target) return;

      setIsExporting(true);
      const html = buildColorHtmlReport({
        imageInfo,
        originalUrl,
        displayUrl,
        stainType,
        colorSpace,
        clusterCount,
        excludeBackground,
        clusterResult,
        colors,
        clusterLabels,
        deconvChannels,
        objectResult,
        heatmapUrl,
        quantResults,
        roiComparisons,
      });
      await invoke("write_text_file", { path: target, content: html });
      notif.success("Interactive HTML report exported");
    } catch (e) {
      notif.error(`HTML report export failed: ${e}`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportReport = async () => {
    if (!imageInfo) return;
    if (reportFormat === "html") {
      await handleExportHtmlReport();
      return;
    }
    const baseName =
      imageInfo.file_path.split("\\").pop()?.split("/").pop()?.replace(/\.[^/.]+$/, "") ||
      "color_analysis";
    try {
      const target = await save({
        defaultPath: defaultExportPath(
          appSettings.reports_dir,
          `${baseName}_color_report.${reportFormat}`
        ),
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
        defaultPath: defaultExportPath(appSettings.reports_dir, `${baseName}_processed.png`),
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
      if (activeCaseContext?.caseId && count > 0) {
        invoke("case_link_roi_ref", {
          caseId: activeCaseContext.caseId,
          slideId: activeCaseContext.slideId || "unassigned",
          roiId: `color-${Date.now()}`,
          label: `${count} stain/color object ROI(s)`,
          sourceModule: "ColorAnalysis",
        }).catch(() => { });
      }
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

  return (
    <div className="flex h-full gap-3 p-3">
      <ColorLeftPanel
        imageInfo={imageInfo}
        toolMode={toolMode}
        seedTolerance={seedTolerance}
        brushRadius={brushRadius}
        colorSpace={colorSpace}
        clusterCount={clusterCount}
        excludeBackground={excludeBackground}
        colorThreshold={colorThreshold}
        stainType={stainType}
        ihcThresholds={ihcThresholds}
        customStain={customStain}
        stainPickTarget={stainPickTarget}
        rois={rois}
        histogram={histogram}
        profiles={profiles}
        heatmapRadius={heatmapRadius}
        heatmapOpacity={heatmapOpacity}
        canUndo={canUndo}
        canRedo={canRedo}
        isProcessing={isProcessing}
        hasColors={colors.length > 0}
        hasSelectedClusters={selectedColors.length > 0}
        onPickImage={handleSelectImage}
        onChangeToolMode={(m) => {
          setStainPickTarget(null);
          setToolMode(m);
        }}
        onChangeSeedTolerance={setSeedTolerance}
        onChangeBrushRadius={setBrushRadius}
        onChangeColorSpace={setColorSpace}
        onChangeClusterCount={setClusterCount}
        onToggleExcludeBackground={setExcludeBackground}
        onChangeColorThreshold={setColorThreshold}
        onAnalyzeColors={handleAnalyze}
        onChangeStainType={setStainType}
        onChangeIhcThresholds={setIhcThresholds}
        onDeconvolve={handleDeconvolve}
        onStartStainPick={(target) => {
          setStainPickTarget(target);
          setToolMode("stain_pick");
        }}
        onClearCustomStain={() => {
          setCustomStain(null);
          setStainPickTarget(null);
          if (toolMode === "stain_pick") setToolMode("select");
        }}
        onRenameRoi={(id, name) =>
          setRois((prev) => prev.map((r) => (r.id === id ? { ...r, name } : r)))
        }
        onDeleteRoi={(id) => setRois((prev) => prev.filter((r) => r.id !== id))}
        onClearRois={() => {
          setRois([]);
          setRoiComparisons([]);
        }}
        onCompareRois={handleCompareRois}
        onSaveProfile={handleSaveProfile}
        onLoadProfile={handleLoadProfile}
        onDeleteProfile={handleDeleteProfile}
        onCountObjects={handleCountObjects}
        onChangeHeatmapRadius={setHeatmapRadius}
        onChangeHeatmapOpacity={setHeatmapOpacity}
        onGenerateHeatmap={handleGenerateHeatmap}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onResetToOriginal={handleResetOriginal}
      />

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
          hoveredClusterMaskUrl={hoveredClusterMaskUrl}
          ihcOverlayUrl={
            (activeChannel >= 0
              ? deconvChannels[activeChannel]?.ihc_overlay_url
              : deconvChannels[deconvChannels.length - 1]?.ihc_overlay_url) ?? null
          }
          showIhcOverlay={showIhcOverlay}
          rois={rois}
          toolMode={toolMode}
          stainPickStepLabel={
            stainPickTarget === "stain1"
              ? "Click on Stain 1 (e.g. Hematoxylin / Nuclei)"
              : stainPickTarget === "stain2"
                ? "Click on Stain 2 (e.g. DAB / Eosin)"
                : stainPickTarget === "bg"
                  ? "Click on clean white Background"
                  : null
          }
          canUndo={canUndo}
          canRedo={canRedo}
          selectedObjectId={selectedObjectId}
          selectedObject={selectedObject}
          isProcessing={isProcessing}
          isDragOver={isDragOver}
          error={error}
          isPeekingOriginal={isPeekingOriginal}
          originalUrl={originalUrl}
          onChangeToolMode={(m) => {
            setStainPickTarget(null);
            setToolMode(m);
          }}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onTogglePeekOriginal={setIsPeekingOriginal}
          onToggleContours={() => setShowContours((v) => !v)}
          onToggleHeatmap={() => setShowHeatmap((v) => !v)}
          onToggleIhcOverlay={() => setShowIhcOverlay((v) => !v)}
          onPolygonComplete={handlePolygonComplete}
          onStainPickClick={handleStainPickClick}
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
            <div className="flex items-center justify-between mb-2 gap-2">
              <span
                style={{ color: "var(--text-4)" }}
                className="text-[10px] font-bold tracking-widest uppercase"
              >
                Dominant Colors {clusterResult?.roi_applied ? "(ROI)" : ""} • Hover to Highlight
              </span>
              {selectedColors.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {selectedColors.length >= 2 && (
                    <button
                      onClick={handleMergeClusters}
                      className="btn-glass text-[9.5px] px-2 py-0.5 font-semibold text-[#32D5E8]"
                    >
                      Merge ({selectedColors.length})
                    </button>
                  )}
                  <button
                    onClick={handleIsolateSelected}
                    className="btn-glass text-[9.5px] px-2 py-0.5"
                  >
                    Isolate
                  </button>
                  <button
                    onClick={handleRemoveColors}
                    className="btn-glass text-[9.5px] px-2 py-0.5 flex items-center gap-1"
                  >
                    <Trash2 size={10} /> Gray
                  </button>
                  <button
                    onClick={handleInpaintSelected}
                    className="btn-glass text-[9.5px] px-2 py-0.5 flex items-center gap-1"
                  >
                    <Eraser size={10} /> Inpaint
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5 mb-2.5">
              {colors.map((c) => {
                const isSel = selectedColors.includes(c.cluster_index);
                return (
                  <div
                    key={c.cluster_index}
                    onClick={() => toggleColorSelection(c.cluster_index)}
                    onMouseEnter={() => handleHoverCluster(c.cluster_index)}
                    onMouseLeave={() => handleHoverCluster(null)}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl transition-all cursor-pointer"
                    style={{
                      background: isSel ? "rgba(50, 213, 232, 0.16)" : "var(--bg-2)",
                      border: `1px solid ${isSel ? "rgba(50, 213, 232, 0.5)" : "var(--border-1)"}`,
                    }}
                  >
                    <div
                      className="w-5 h-5 rounded-md border shrink-0"
                      style={{ background: c.hex, borderColor: "var(--border-3)" }}
                    />
                    <div className="text-left">
                      <input
                        value={clusterLabels[c.cluster_index] ?? c.hex}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          setClusterLabels((prev) => ({
                            ...prev,
                            [c.cluster_index]: e.target.value,
                          }))
                        }
                        title="Rename biological cluster label"
                        className="bg-transparent border-0 outline-none text-[10.5px] font-semibold font-mono w-[76px]"
                        style={{ color: "var(--text-1)" }}
                      />
                      <p style={{ color: "var(--text-4)" }} className="text-[9px] tabular-nums">
                        {c.percentage.toFixed(1)}%
                      </p>
                    </div>
                  </div>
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
          roiComparisons={roiComparisons}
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
          onExportHtmlReport={handleExportHtmlReport}
          onExportPng={handleExportPng}
          onSendToRois={handleSendToRois}
        />
      )}
    </div>
  );
}
