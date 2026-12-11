import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import { useActiveDocumentSync, type DocumentLoadGuard } from "../../hooks/useActiveDocumentSync";
import {
  Sparkles,
  MousePointer2,
  Square,
  Paintbrush,
  Pentagon,
  Plus,
  Minus,
  Play,
  XCircle,
  Trash2,
  FolderOpen,
  Layers,
  Search,
  Database,
  Compass,
  Cpu,
  HardDrive,
  Eye,
  EyeOff,
  Download,
  Send,
  ZoomIn,
  ZoomOut,
  Maximize2,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Activity,
} from "lucide-react";

type SubTool = "objects" | "regions" | "wsi" | "retrieval" | "explorer";
type PromptTool = "point" | "box" | "brush" | "polygon";

interface DinoV3ModelInfo {
  id: string;
  variant: "full" | "q4" | "quantized" | "custom";
  display_name: string;
  file_name: string;
  onnx_path: string;
  external_data_path?: string | null;
  external_data_present: boolean;
  onnx_size_bytes: number;
  external_data_size_bytes: number;
  valid: boolean;
  validation_error?: string | null;
  loaded: boolean;
  execution_provider?: string | null;
  last_load_ms?: number | null;
}

interface DinoV3ModelsDirInfo {
  configured_dir?: string | null;
  resolved_dir?: string | null;
  exists: boolean;
}

type DinoV3Prompt =
  | { kind: "point"; x: number; y: number; positive: boolean }
  | { kind: "box"; x1: number; y1: number; x2: number; y2: number; positive: boolean }
  | { kind: "polygon"; points: [number, number][]; positive: boolean }
  | { kind: "brush"; points: [number, number][]; radius: number; positive: boolean };

interface SimilarityCandidate {
  id: string;
  rank: number;
  score: number;
  bbox: [number, number, number, number];
  area_px: number;
  center: [number, number];
  patch_count: number;
}

interface SimilaritySearchResult {
  model_id: string;
  model_variant: string;
  execution_provider: string;
  orig_width: number;
  orig_height: number;
  grid_w: number;
  grid_h: number;
  patch_size: number;
  min_score: number;
  max_score: number;
  patch_scores: number[];
  heatmap_data_url: string;
  candidates: SimilarityCandidate[];
  inference_time_ms: number;
  search_time_ms: number;
  from_cache: boolean;
}

interface HoverSimilarityResponse {
  grid_w: number;
  grid_h: number;
  query_patch_x: number;
  query_patch_y: number;
  min_score: number;
  max_score: number;
  heatmap_data_url: string;
}

interface RegionDiscoveryItem {
  rank: number;
  score: number;
  bbox: [number, number, number, number];
  center: [number, number];
  preview_data_url?: string | null;
}

interface RetrievalResultItem {
  rank: number;
  entry_id: string;
  image_id: string;
  image_path: string;
  score: number;
  bbox: [number, number, number, number];
  orig_width: number;
  orig_height: number;
  thumbnail_data_url?: string | null;
}

interface FeatureExplorerResult {
  grid_w: number;
  grid_h: number;
  orig_width: number;
  orig_height: number;
  k_clusters: number;
  pca_rgb_data_url: string;
  cluster_map_data_url: string;
  cluster_assignments: number[];
  cluster_counts: number[];
  cluster_colors: string[];
  explained_variance_ratio: [number, number, number];
  computation_time_ms: number;
}

interface CacheStats {
  entries: number;
  max_entries: number;
  approx_memory_bytes: number;
  indexed_patches: number;
}

interface WsiMetadata {
  slide_id: string;
  file_name: string;
  file_path: string;
  level_0_width: number;
  level_0_height: number;
  levels: { level: number; width: number; height: number; downsample: number }[];
}

interface WsiSimilarityResult {
  slide_id: string;
  pyramid_level: number;
  tiles_processed: number;
  total_tiles: number;
  candidates: SimilarityCandidate[];
  elapsed_ms: number;
}

interface DinoV3ImagePreview {
  data_url: string;
  orig_width: number;
  orig_height: number;
}

const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export default function VisualIntelligence() {
  const [subTool, setSubTool] = useState<SubTool>("objects");
  const [modelsDir, setModelsDir] = useState<DinoV3ModelsDirInfo | null>(null);
  const [models, setModels] = useState<DinoV3ModelInfo[]>([]);
  const [activeModel, setActiveModel] = useState<DinoV3ModelInfo | null>(null);
  const [provider, setProvider] = useState<"cpu" | "gpu">("cpu");
  const [loadingModelId, setLoadingModelId] = useState<string | null>(null);

  const [imagePath, setImagePath] = useState<string>("");
  const [imageDataUrl, setImageDataUrl] = useState<string>("");
  const [imageDims, setImageDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [featuresReady, setFeaturesReady] = useState(false);
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);

  // Prompts & interactive drawing
  const [promptTool, setPromptTool] = useState<PromptTool>("point");
  const [isPositive, setIsPositive] = useState(true);
  const [prompts, setPrompts] = useState<DinoV3Prompt[]>([]);
  const [draftBox, setDraftBox] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [draftBrush, setDraftBrush] = useState<[number, number][]>([]);
  const [draftPoly, setDraftPoly] = useState<[number, number][]>([]);
  const [brushRadius, setBrushRadius] = useState(18);

  // Search settings
  const [threshold, setThreshold] = useState(0.55);
  const [minAreaPx, setMinAreaPx] = useState(120);
  const [maxResults, setMaxResults] = useState(150);
  const [negWeight] = useState(0.6);
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [heatmapOpacity, setHeatmapOpacity] = useState(0.75);
  const [showBoundaries, setShowBoundaries] = useState(true);
  const [liveHoverMode, setLiveHoverMode] = useState(false);

  // Results
  const [searchResult, setSearchResult] = useState<SimilaritySearchResult | null>(null);
  const [hoverHeatmapUrl, setHoverHeatmapUrl] = useState<string | null>(null);
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null);
  const [excludedIds, setExcludedIds] = useState<Set<string>>(new Set());

  // Regions, Retrieval, Explorer, WSI
  const [regionResults, setRegionResults] = useState<RegionDiscoveryItem[]>([]);
  const [regionWindowPatches, setRegionWindowPatches] = useState(4);
  const [retrievalResults, setRetrievalResults] = useState<RetrievalResultItem[]>([]);
  const [explorerResult, setExplorerResult] = useState<FeatureExplorerResult | null>(null);
  const [explorerMode, setExplorerMode] = useState<"pca" | "clusters">("pca");
  const [explorerOpacity, setExplorerOpacity] = useState(0.85);
  const [kClusters, setKClusters] = useState(5);
  const [selectedRegionRank, setSelectedRegionRank] = useState<number | null>(null);

  const [wsiMeta, setWsiMeta] = useState<WsiMetadata | null>(null);
  const [wsiLevel, setWsiLevel] = useState(1);
  const [wsiTileSize, setWsiTileSize] = useState(448);
  const [wsiOverlap, setWsiOverlap] = useState(64);
  const [wsiResult, setWsiResult] = useState<WsiSimilarityResult | null>(null);

  // Status, progress, zoom/pan
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState("Select a DINOv3 model and open a histology image to begin.");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ pct: number; message: string; jobId?: string } | null>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const isPanningRef = useRef(false);
  const panStartRef = useRef<{ x: number; y: number; px: number; py: number }>({ x: 0, y: 0, px: 0, py: 0 });
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const hoverThrottleRef = useRef<number>(0);

  const refreshModelsAndCache = useCallback(async () => {
    try {
      const [dirInfo, modelList, active, stats] = await Promise.all([
        invoke<DinoV3ModelsDirInfo>("dinov3_get_models_dir"),
        invoke<DinoV3ModelInfo[]>("dinov3_list_models"),
        invoke<DinoV3ModelInfo | null>("dinov3_get_active_model"),
        invoke<CacheStats>("dinov3_cache_stats"),
      ]);
      setModelsDir(dirInfo);
      setModels(modelList);
      setActiveModel(active);
      setCacheStats(stats);
    } catch (e) {
      setErrorMsg(String(e));
    }
  }, []);

  useEffect(() => {
    refreshModelsAndCache();
    const unlisten = listen<{ job_id: string; percentage: number; message: string }>(
      "dinov3-progress",
      (ev) => {
        setProgress({
          jobId: ev.payload.job_id,
          pct: ev.payload.percentage,
          message: ev.payload.message,
        });
      }
    );
    return () => {
      unlisten.then((fn) => fn());
    };
  }, [refreshModelsAndCache]);

  const handleLoadModel = async (modelId: string) => {
    setErrorMsg(null);
    setLoadingModelId(modelId);
    setStatusMsg(`Loading ${modelId} (${provider.toUpperCase()})...`);
    try {
      const info = await invoke<DinoV3ModelInfo>("dinov3_load_model", {
        modelId,
        provider,
      });
      setActiveModel(info);
      setFeaturesReady(false);
      setSearchResult(null);
      setHoverHeatmapUrl(null);
      await refreshModelsAndCache();
      setStatusMsg(
        `Loaded ${info.display_name} (${info.execution_provider}) in ${info.last_load_ms?.toFixed(0)} ms`
      );
    } catch (e) {
      setErrorMsg(String(e));
      setStatusMsg("Failed to load DINOv3 model.");
    } finally {
      setLoadingModelId(null);
    }
  };

  const handleUnloadModel = async () => {
    await invoke("dinov3_unload_model");
    setActiveModel(null);
    setFeaturesReady(false);
    await refreshModelsAndCache();
    setStatusMsg("DINOv3 model unloaded from memory.");
  };

  const handleChooseModelsDir = async () => {
    const selected = await open({ directory: true, multiple: false });
    if (!selected || Array.isArray(selected)) return;
    await invoke("dinov3_set_models_dir", { dir: selected });
    await refreshModelsAndCache();
  };

  const loadSeqRef = useRef(0);

  const loadImageFromPath = useCallback(async (selected: string, guard?: DocumentLoadGuard) => {
    const seq = ++loadSeqRef.current;
    const isStillCurrent = () =>
      loadSeqRef.current === seq && (guard ? guard.isCurrent() : true);

    setErrorMsg(null);
    setStatusMsg(`Loading ${selected.split(/[\\/]/).pop()}...`);
    try {
      const preview = await invoke<DinoV3ImagePreview>("dinov3_load_image_preview", {
        imagePath: selected,
        maxDim: 1800,
      });
      if (!isStillCurrent()) return;
      setImagePath(selected);
      notifyDocumentOpenedRef.current(selected);
      setImageDataUrl(preview.data_url);
      setImageDims({ w: preview.orig_width, h: preview.orig_height });
      setPrompts([]);
      setSearchResult(null);
      setHoverHeatmapUrl(null);
      setRegionResults([]);
      setSelectedRegionRank(null);
      setExplorerResult(null);
      setFeaturesReady(false);
      setExcludedIds(new Set());
      setZoom(1);
      setPan({ x: 0, y: 0 });
      setStatusMsg(
        `Opened ${selected.split(/[\\/]/).pop()} (${preview.orig_width}×${preview.orig_height} px).`
      );
    } catch (e) {
      if (!isStillCurrent()) return;
      setErrorMsg(String(e));
      setStatusMsg("Failed to open image.");
    }
  }, []);

  const handleClearDocument = useCallback(() => {
    loadSeqRef.current += 1;
    setBusy(false);
    setErrorMsg(null);
    setImagePath("");
    setImageDataUrl("");
    setImageDims({ w: 0, h: 0 });
    setPrompts([]);
    setSearchResult(null);
    setHoverHeatmapUrl(null);
    setRegionResults([]);
    setSelectedRegionRank(null);
    setExplorerResult(null);
    setFeaturesReady(false);
    setExcludedIds(new Set());
    setStatusMsg("No active slide loaded.");
  }, []);

  const handleOpenImage = async () => {
    const selected = await open({
      filters: [{ name: "Histology Images", extensions: ["png", "jpg", "jpeg", "bmp", "tif", "tiff"] }],
      multiple: false,
    });
    if (!selected || Array.isArray(selected)) return;
    await loadImageFromPath(selected);
  };

  const notifyDocumentOpenedRef = useRef<(path: string) => void>(() => {});
  const { notifyDocumentOpened } = useActiveDocumentSync(
    imagePath || null,
    loadImageFromPath,
    handleClearDocument
  );
  notifyDocumentOpenedRef.current = notifyDocumentOpened;

  const handleExtractFeatures = async () => {
    if (!imagePath || !activeModel) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg("Extracting DINOv3 spatial patch embeddings...");
    try {
      const summary = await invoke<{
        grid_w: number;
        grid_h: number;
        inference_time_ms: number;
        from_cache: boolean;
      }>("dinov3_extract_features", { imagePath, scale: 1.0, forceRecompute: false });
      setFeaturesReady(true);
      await refreshModelsAndCache();
      setStatusMsg(
        `Extracted ${summary.grid_w}×${summary.grid_h} patch grid (${summary.inference_time_ms.toFixed(0)} ms${
          summary.from_cache ? ", cached" : ""
        }). Move mouse with Live Hover or draw prompts!`
      );
    } catch (e) {
      setErrorMsg(String(e));
    } finally {
      setBusy(false);
    }
  };

  const clientToImageCoords = (clientX: number, clientY: number): [number, number] | null => {
    const imgEl = imgRef.current;
    if (!imgEl || imageDims.w === 0 || imageDims.h === 0) return null;
    const rect = imgEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return null;
    }
    const ix = ((clientX - rect.left) / rect.width) * imageDims.w;
    const iy = ((clientY - rect.top) / rect.height) * imageDims.h;
    return [ix, iy];
  };

  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      isPanningRef.current = true;
      panStartRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
      return;
    }
    if (e.button !== 0 || !imagePath) return;
    const pt = clientToImageCoords(e.clientX, e.clientY);
    if (!pt) return;

    if (promptTool === "point") {
      setPrompts((prev) => [...prev, { kind: "point", x: pt[0], y: pt[1], positive: isPositive }]);
    } else if (promptTool === "box") {
      setDraftBox({ x1: pt[0], y1: pt[1], x2: pt[0], y2: pt[1] });
    } else if (promptTool === "brush") {
      setDraftBrush([pt]);
    } else if (promptTool === "polygon") {
      setDraftPoly((prev) => [...prev, pt]);
    }
  };

  const handleCanvasMouseMove = async (e: React.MouseEvent) => {
    if (isPanningRef.current) {
      setPan({
        x: panStartRef.current.px + (e.clientX - panStartRef.current.x),
        y: panStartRef.current.py + (e.clientY - panStartRef.current.y),
      });
      return;
    }

    const pt = clientToImageCoords(e.clientX, e.clientY);
    if (!pt) return;

    if (draftBox) {
      setDraftBox({ ...draftBox, x2: pt[0], y2: pt[1] });
      return;
    }
    if (draftBrush.length > 0) {
      setDraftBrush((prev) => [...prev, pt]);
      return;
    }

    if (liveHoverMode && featuresReady && activeModel && imagePath) {
      const now = performance.now();
      if (now - hoverThrottleRef.current < 45) return;
      hoverThrottleRef.current = now;
      try {
        const res = await invoke<HoverSimilarityResponse>("dinov3_hover_similarity", {
          imagePath,
          x: pt[0],
          y: pt[1],
          threshold: Math.max(0.2, threshold - 0.15),
          heatmapOpacity,
          scale: 1.0,
        });
        setHoverHeatmapUrl(res.heatmap_data_url);
      } catch {
        // Ignore transient hover errors
      }
    }
  };

  const handleCanvasMouseUp = () => {
    if (isPanningRef.current) {
      isPanningRef.current = false;
      return;
    }
    if (draftBox) {
      if (Math.abs(draftBox.x2 - draftBox.x1) > 4 && Math.abs(draftBox.y2 - draftBox.y1) > 4) {
        setPrompts((prev) => [
          ...prev,
          { kind: "box", ...draftBox, positive: isPositive },
        ]);
      }
      setDraftBox(null);
    }
    if (draftBrush.length > 0) {
      setPrompts((prev) => [
        ...prev,
        { kind: "brush", points: draftBrush, radius: brushRadius, positive: isPositive },
      ]);
      setDraftBrush([]);
    }
  };

  const finishPolygon = () => {
    if (draftPoly.length >= 3) {
      setPrompts((prev) => [...prev, { kind: "polygon", points: draftPoly, positive: isPositive }]);
    }
    setDraftPoly([]);
  };

  const handleRunSimilaritySearch = async () => {
    if (!imagePath || !activeModel || prompts.length === 0) return;
    setBusy(true);
    setErrorMsg(null);
    setHoverHeatmapUrl(null);
    setStatusMsg("Running DINOv3 similarity search...");
    try {
      const res = await invoke<SimilaritySearchResult>("dinov3_similarity_search", {
        imagePath,
        prompts,
        threshold,
        minAreaPx,
        maxResults,
        negWeight,
        heatmapOpacity,
        scale: 1.0,
      });
      setSearchResult(res);
      setFeaturesReady(true);
      setExcludedIds(new Set());
      await refreshModelsAndCache();
      setStatusMsg(
        `Found ${res.candidates.length} similar object(s) in ${res.search_time_ms.toFixed(1)} ms (inference: ${res.inference_time_ms.toFixed(0)} ms${
          res.from_cache ? ", cached" : ""
        }).`
      );
    } catch (e) {
      setErrorMsg(String(e));
    } finally {
      setBusy(false);
    }
  };

  // Live debounced re-filtering when threshold / opacity / minArea / maxResults change after search
  useEffect(() => {
    if (!searchResult || !imagePath || !activeModel || prompts.length === 0 || busy) return;
    const timer = window.setTimeout(async () => {
      try {
        const res = await invoke<SimilaritySearchResult>("dinov3_similarity_search", {
          imagePath,
          prompts,
          threshold,
          minAreaPx,
          maxResults,
          negWeight,
          heatmapOpacity,
          scale: 1.0,
        });
        setSearchResult(res);
      } catch {
        // Ignore transient debounced update errors
      }
    }, 120);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threshold, heatmapOpacity, minAreaPx, maxResults]);

  const handleDiscoverRegions = async () => {
    if (!imagePath || !activeModel || prompts.length === 0) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await invoke<RegionDiscoveryItem[]>("dinov3_discover_tissue_regions", {
        imagePath,
        prompts,
        windowPatches: regionWindowPatches,
        topK: 12,
        minScore: threshold,
      });
      setRegionResults(res);
      setFeaturesReady(true);
      setStatusMsg(`Discovered ${res.length} similar tissue region(s).`);
    } catch (e) {
      setErrorMsg(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleIndexImages = async () => {
    if (!activeModel) return;
    const selected = await open({
      filters: [{ name: "Histology Images", extensions: ["png", "jpg", "jpeg", "bmp", "tif", "tiff"] }],
      multiple: true,
    });
    if (!selected) return;
    const list = Array.isArray(selected) ? selected : [selected];
    setBusy(true);
    setErrorMsg(null);
    try {
      let total = 0;
      for (const p of list) {
        total += await invoke<number>("dinov3_index_image", { imagePath: p, blockPatches: 4 });
      }
      await refreshModelsAndCache();
      setStatusMsg(`Indexed ${total} patch regions from ${list.length} image(s).`);
    } catch (e) {
      setErrorMsg(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleRetrieveSimilar = async () => {
    if (!imagePath || !activeModel || prompts.length === 0) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await invoke<RetrievalResultItem[]>("dinov3_retrieve_similar", {
        imagePath,
        prompts,
        topK: 15,
        minScore: Math.max(0.2, threshold - 0.15),
      });
      setRetrievalResults(res);
      setStatusMsg(`Retrieved ${res.length} matching patch(es) from index.`);
    } catch (e) {
      setErrorMsg(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleExploreFeatures = async () => {
    if (!imagePath || !activeModel) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await invoke<FeatureExplorerResult>("dinov3_explore_features", {
        imagePath,
        kClusters,
      });
      setExplorerResult(res);
      setFeaturesReady(true);
      setStatusMsg(
        `PCA + K-Means (k=${res.k_clusters}) computed in ${res.computation_time_ms.toFixed(1)} ms.`
      );
    } catch (e) {
      setErrorMsg(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleOpenWsi = async () => {
    const selected = await open({
      filters: [{ name: "WSI / TIFF Slides", extensions: ["svs", "tif", "tiff", "png", "jpg"] }],
      multiple: false,
    });
    if (!selected || Array.isArray(selected)) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const meta = await invoke<WsiMetadata>("wsi_open_slide", { path: selected, tileSize: 256 });
      setWsiMeta(meta);
      setWsiLevel(Math.min(1, Math.max(0, meta.levels.length - 1)));
      setStatusMsg(`Opened WSI ${meta.file_name} (${meta.level_0_width}×${meta.level_0_height}, ${meta.levels.length} levels).`);
    } catch (e) {
      setErrorMsg(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleRunWsiSearch = async () => {
    if (!wsiMeta || !imagePath || !activeModel || prompts.length === 0) return;
    setBusy(true);
    setErrorMsg(null);
    setProgress({ pct: 0, message: "Starting WSI DINOv3 tile scan..." });
    try {
      const res = await invoke<WsiSimilarityResult>("dinov3_wsi_similarity_search", {
        slideId: wsiMeta.slide_id,
        queryImagePath: imagePath,
        prompts,
        pyramidLevel: wsiLevel,
        tileSize: wsiTileSize,
        overlap: wsiOverlap,
        threshold,
        minAreaPx,
        maxResults,
        negWeight,
      });
      setWsiResult(res);
      setStatusMsg(
        `WSI scan complete: ${res.candidates.length} matches across ${res.tiles_processed} tiles in ${(res.elapsed_ms / 1000).toFixed(1)}s.`
      );
    } catch (e) {
      setErrorMsg(String(e));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const handleCancelJob = async () => {
    if (progress?.jobId) {
      await invoke("job_cancel", { id: progress.jobId });
      setStatusMsg("Cancellation requested...");
    }
  };

  const activeCandidates = useMemo(
    () => (searchResult?.candidates ?? []).filter((c) => !excludedIds.has(c.id)),
    [searchResult, excludedIds]
  );

  const handleSendToRoi = async () => {
    if (activeCandidates.length === 0) return;
    try {
      const count = await invoke<number>("dinov3_send_candidates_to_roi", {
        candidates: activeCandidates,
        className: "DINOv3 Match",
        slideId: null,
      });
      setStatusMsg(`Sent ${count} DINOv3 candidate(s) to ROI Manager.`);
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  const handleExportJson = async () => {
    const payload =
      subTool === "explorer" && explorerResult
        ? explorerResult
        : subTool === "wsi" && wsiResult
          ? wsiResult
          : { ...searchResult, candidates: activeCandidates };
    const path = await save({
      filters: [{ name: "JSON", extensions: ["json"] }],
      defaultPath: `dinov3_${subTool}_results.json`,
    });
    if (!path) return;
    await invoke("write_text_file", { path, content: JSON.stringify(payload, null, 2) });
    setStatusMsg(`Exported results to ${path}`);
  };

  const activeOverlayUrl =
    subTool === "explorer" && explorerResult
      ? explorerMode === "pca"
        ? explorerResult.pca_rgb_data_url
        : explorerResult.cluster_map_data_url
      : liveHoverMode && hoverHeatmapUrl
        ? hoverHeatmapUrl
        : showHeatmap && searchResult?.heatmap_data_url
          ? searchResult.heatmap_data_url
          : null;

  return (
    <div className="h-full w-full flex flex-col bg-[#080D18] text-[#E8EEF8] overflow-hidden select-none">
      {/* Top Header */}
      <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#0B1220]/90 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#32D5E8]/15 border border-[#32D5E8]/30 flex items-center justify-center text-[#32D5E8]">
            <Sparkles size={17} />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight flex items-center gap-2">
              Visual Intelligence Studio
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#20C997]/15 text-[#20C997] border border-[#20C997]/30">
                DINOv3 ViT-S/16 • Offline ONNX
              </span>
            </div>
            <div className="text-[11px] text-[#8998AE] truncate max-w-xl">{statusMsg}</div>
          </div>
        </div>

        {/* Sub-tool Switcher */}
        <div className="flex items-center gap-1 bg-[#101827] p-1 rounded-xl border border-white/[0.08] shrink-0">
          {[
            { id: "objects" as SubTool, label: "Similar Objects", icon: <Search size={13} /> },
            { id: "regions" as SubTool, label: "Tissue Regions", icon: <Layers size={13} /> },
            { id: "wsi" as SubTool, label: "WSI Search", icon: <Activity size={13} /> },
            { id: "retrieval" as SubTool, label: "Retrieval", icon: <Database size={13} /> },
            { id: "explorer" as SubTool, label: "Explorer", icon: <Compass size={13} /> },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setSubTool(tab.id)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1.5 whitespace-nowrap transition-all ${
                subTool === tab.id
                  ? "bg-[#32D5E8]/20 text-[#32D5E8] border border-[#32D5E8]/40"
                  : "text-[#8998AE] hover:text-white hover:bg-white/[0.04]"
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main 3-column Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Sidebar: Model Manager + Search Parameters */}
        <aside className="w-72 border-r border-white/[0.08] bg-[#0B1220]/70 p-3 overflow-y-auto flex flex-col gap-3">
          {/* Model Manager */}
          <div className="rounded-xl bg-[#101827]/80 border border-white/[0.07] p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold flex items-center gap-1.5 text-[#32D5E8]">
                <Cpu size={13} /> DINOv3 Model Manager
              </span>
              <button
                onClick={handleChooseModelsDir}
                className="text-[10px] text-[#8998AE] hover:text-white underline"
                title={modelsDir?.resolved_dir ?? "Choose DINOv3 models folder"}
              >
                Folder
              </button>
            </div>
            <div className="text-[10px] font-mono text-[#6F809B] truncate" title={modelsDir?.resolved_dir ?? ""}>
              {modelsDir?.resolved_dir || "No models/DinoV3 folder found"}
            </div>

            <div className="flex items-center gap-1 text-[11px]">
              <span className="text-[#8998AE]">Provider:</span>
              {(["cpu", "gpu"] as const).map((p) => (
                <button
                  key={p}
                  onClick={() => setProvider(p)}
                  className={`px-2 py-0.5 rounded border text-[10px] uppercase font-mono ${
                    provider === p
                      ? "bg-[#32D5E8]/20 border-[#32D5E8]/50 text-[#32D5E8]"
                      : "border-white/10 text-[#8998AE]"
                  }`}
                >
                  {p}
                </button>
              ))}
              {activeModel && (
                <button
                  onClick={handleUnloadModel}
                  className="ml-auto text-[10px] text-amber-400 hover:underline"
                >
                  Unload
                </button>
              )}
            </div>

            <div className="flex flex-col gap-1.5 mt-1">
              {models.length === 0 && (
                <div className="text-[11px] text-amber-400/90 bg-amber-500/10 border border-amber-500/20 rounded-lg p-2">
                  Place <code>model.onnx</code> + <code>.onnx_data</code> inside <code>models/DinoV3</code>.
                </div>
              )}
              {models.map((m) => {
                const shortLabel =
                  m.variant === "quantized"
                    ? "Quantized (INT8)"
                    : m.variant === "q4"
                      ? "Q4 (4-bit)"
                      : m.variant === "full"
                        ? "Full (FP32)"
                        : m.file_name;
                return (
                <div
                  key={m.id}
                  className={`p-2 rounded-lg border text-[11px] transition-all ${
                    m.loaded
                      ? "bg-[#20C997]/10 border-[#20C997]/40"
                      : "bg-[#080D18]/70 border-white/[0.06]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#E8EEF8]">{shortLabel}</span>
                    {m.loaded ? (
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#20C997]/20 text-[#20C997] font-mono shrink-0">
                        LOADED
                      </span>
                    ) : (
                      <button
                        disabled={!m.valid || loadingModelId === m.id}
                        onClick={() => handleLoadModel(m.id)}
                        className="text-[10px] px-2.5 py-0.5 rounded bg-[#32D5E8]/15 text-[#32D5E8] hover:bg-[#32D5E8]/25 disabled:opacity-40 shrink-0"
                      >
                        {loadingModelId === m.id ? "..." : "Load"}
                      </button>
                    )}
                  </div>
                  <div className="text-[10px] text-[#6F809B] font-mono mt-1 flex items-center justify-between">
                    <span className="truncate">{m.file_name}</span>
                    <span className="shrink-0 ml-2">{formatBytes(m.onnx_size_bytes + m.external_data_size_bytes)}</span>
                  </div>
                  {!m.valid && m.validation_error && (
                    <div className="text-[10px] text-red-400 mt-1 flex items-center gap-1">
                      <AlertTriangle size={10} /> {m.validation_error}
                    </div>
                  )}
                </div>
                );
              })}
            </div>
          </div>

          {/* Search & Overlay Controls */}
          <div className="rounded-xl bg-[#101827]/80 border border-white/[0.07] p-3 flex flex-col gap-2.5 text-xs">
            <div className="font-semibold text-[#E8EEF8] flex items-center justify-between">
              <span>Similarity Controls</span>
              <span className="text-[10px] font-mono text-[#8998AE]">Cosine [-1, 1]</span>
            </div>

            <label className="flex flex-col gap-1">
              <div className="flex justify-between text-[11px] text-[#8998AE]">
                <span>Similarity Threshold</span>
                <span className="font-mono text-[#32D5E8]">{threshold.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.15}
                max={0.95}
                step={0.01}
                value={threshold}
                onChange={(e) => setThreshold(parseFloat(e.target.value))}
                className="accent-[#32D5E8]"
              />
            </label>

            <label className="flex flex-col gap-1">
              <div className="flex justify-between text-[11px] text-[#8998AE]">
                <span>Heatmap Opacity</span>
                <span className="font-mono text-[#32D5E8]">{Math.round(heatmapOpacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1.0}
                step={0.05}
                value={heatmapOpacity}
                onChange={(e) => setHeatmapOpacity(parseFloat(e.target.value))}
                className="accent-[#32D5E8]"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-[11px] text-[#8998AE]">
                <span>Min Area (px²)</span>
                <input
                  type="number"
                  value={minAreaPx}
                  min={16}
                  step={32}
                  onChange={(e) => setMinAreaPx(Number(e.target.value))}
                  className="bg-[#080D18] border border-white/10 rounded px-2 py-1 text-white font-mono text-[11px]"
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px] text-[#8998AE]">
                <span>Max Results</span>
                <input
                  type="number"
                  value={maxResults}
                  min={5}
                  max={500}
                  onChange={(e) => setMaxResults(Number(e.target.value))}
                  className="bg-[#080D18] border border-white/10 rounded px-2 py-1 text-white font-mono text-[11px]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
              <button
                onClick={() => setShowHeatmap((v) => !v)}
                className={`px-2 py-1 rounded-lg border flex items-center justify-center gap-1 transition-all ${
                  showHeatmap
                    ? "bg-[#32D5E8]/15 border-[#32D5E8]/45 text-[#32D5E8]"
                    : "border-white/10 text-[#8998AE] hover:text-white"
                }`}
              >
                {showHeatmap ? <Eye size={12} /> : <EyeOff size={12} />} Heatmap
              </button>
              <button
                onClick={() => setShowBoundaries((v) => !v)}
                className={`px-2 py-1 rounded-lg border flex items-center justify-center gap-1 transition-all ${
                  showBoundaries
                    ? "bg-[#20C997]/15 border-[#20C997]/45 text-[#20C997]"
                    : "border-white/10 text-[#8998AE] hover:text-white"
                }`}
              >
                {showBoundaries ? <Eye size={12} /> : <EyeOff size={12} />} Boxes
              </button>
            </div>

            <label className="flex items-center gap-2 text-[11px] text-[#B8C4D8] cursor-pointer">
              <input
                type="checkbox"
                checked={liveHoverMode}
                onChange={(e) => setLiveHoverMode(e.target.checked)}
                className="accent-[#20C997]"
              />
              Live Mouse Hover Similarity (Cached)
            </label>
          </div>

          {/* Cache Info */}
          {cacheStats && (
            <div className="rounded-xl bg-[#101827]/60 border border-white/[0.06] p-2.5 text-[11px] text-[#8998AE] flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1 font-medium text-[#E8EEF8]">
                  <HardDrive size={12} /> Feature Cache
                </span>
                <button
                  onClick={async () => {
                    await invoke("dinov3_clear_cache");
                    setFeaturesReady(false);
                    refreshModelsAndCache();
                  }}
                  className="text-[10px] text-red-400 hover:underline"
                >
                  Clear
                </button>
              </div>
              <div className="font-mono text-[10px] flex justify-between">
                <span>Maps: {cacheStats.entries}/{cacheStats.max_entries}</span>
                <span>{formatBytes(cacheStats.approx_memory_bytes)}</span>
              </div>
              <div className="font-mono text-[10px]">
                Indexed Patches: {cacheStats.indexed_patches}
              </div>
            </div>
          )}
        </aside>

        {/* Center Canvas */}
        <main className="flex-1 flex flex-col min-w-0 bg-[#060A12]">
          {/* Interactive Prompt Toolbar */}
          <div className="px-3 py-2 border-b border-white/[0.07] bg-[#0B1220]/70 flex flex-wrap items-center gap-1.5">
            <button onClick={handleOpenImage} className="btn-glass !px-2.5 !py-1 !text-[11px] flex items-center gap-1">
              <FolderOpen size={13} /> Open Image
            </button>
            <button
              onClick={handleExtractFeatures}
              disabled={!imagePath || !activeModel || busy}
              className="btn-glass !px-2.5 !py-1 !text-[11px] flex items-center gap-1 text-[#20C997] disabled:opacity-40"
            >
              <RefreshCw size={12} /> Extract Features
            </button>

            <div className="h-4 w-px bg-white/10 mx-1" />

            {[
              { id: "point" as PromptTool, label: "Point", icon: <MousePointer2 size={12} /> },
              { id: "box" as PromptTool, label: "Box", icon: <Square size={12} /> },
              { id: "brush" as PromptTool, label: "Brush", icon: <Paintbrush size={12} /> },
              { id: "polygon" as PromptTool, label: "Polygon", icon: <Pentagon size={12} /> },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setPromptTool(t.id)}
                className={`px-2 py-1 rounded-lg text-[11px] flex items-center gap-1 border ${
                  promptTool === t.id
                    ? "bg-[#32D5E8]/20 border-[#32D5E8]/50 text-[#32D5E8]"
                    : "border-white/10 text-[#8998AE] hover:text-white"
                }`}
              >
                {t.icon} {t.label}
              </button>
            ))}

            {promptTool === "polygon" && draftPoly.length >= 3 && (
              <button
                onClick={finishPolygon}
                className="px-2 py-1 rounded-lg text-[11px] bg-[#20C997]/20 text-[#20C997] border border-[#20C997]/40"
              >
                Close Polygon ({draftPoly.length})
              </button>
            )}

            {promptTool === "brush" && (
              <input
                type="number"
                value={brushRadius}
                min={4}
                max={80}
                onChange={(e) => setBrushRadius(Number(e.target.value))}
                className="w-12 bg-[#080D18] border border-white/10 rounded px-1.5 py-0.5 text-[11px] font-mono"
                title="Brush radius (px)"
              />
            )}

            <div className="h-4 w-px bg-white/10 mx-1" />

            <button
              onClick={() => setIsPositive(true)}
              className={`px-2 py-1 rounded-lg text-[11px] flex items-center gap-1 border ${
                isPositive ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300" : "border-white/10 text-[#8998AE]"
              }`}
            >
              <Plus size={12} /> Positive
            </button>
            <button
              onClick={() => setIsPositive(false)}
              className={`px-2 py-1 rounded-lg text-[11px] flex items-center gap-1 border ${
                !isPositive ? "bg-rose-500/20 border-rose-500/50 text-rose-300" : "border-white/10 text-[#8998AE]"
              }`}
            >
              <Minus size={12} /> Negative
            </button>

            <div className="flex-1" />

            {subTool === "objects" && (
              <button
                onClick={handleRunSimilaritySearch}
                disabled={!imagePath || !activeModel || prompts.length === 0 || busy}
                className="btn-accent !px-3 !py-1 !text-[11px] flex items-center gap-1 disabled:opacity-40"
              >
                <Play size={12} /> Run Search
              </button>
            )}
            {subTool === "regions" && (
              <button
                onClick={handleDiscoverRegions}
                disabled={!imagePath || !activeModel || prompts.length === 0 || busy}
                className="btn-accent !px-3 !py-1 !text-[11px] flex items-center gap-1 disabled:opacity-40"
              >
                <Play size={12} /> Discover Regions
              </button>
            )}
            {subTool === "explorer" && (
              <button
                onClick={handleExploreFeatures}
                disabled={!imagePath || !activeModel || busy}
                className="btn-accent !px-3 !py-1 !text-[11px] flex items-center gap-1 disabled:opacity-40"
              >
                <Play size={12} /> Run PCA + K-Means
              </button>
            )}

            <button
              onClick={() => {
                setPrompts([]);
                setDraftBox(null);
                setDraftBrush([]);
                setDraftPoly([]);
                setSearchResult(null);
                setHoverHeatmapUrl(null);
              }}
              className="btn-glass !px-2 py-1 !text-[11px] text-rose-400"
              title="Clear prompts & results"
            >
              <Trash2 size={12} />
            </button>

            <div className="flex items-center gap-1 ml-1">
              <button onClick={() => setZoom((z) => Math.max(0.25, z / 1.2))} className="btn-glass !p-1">
                <ZoomOut size={12} />
              </button>
              <span className="text-[10px] font-mono w-10 text-center">{Math.round(zoom * 100)}%</span>
              <button onClick={() => setZoom((z) => Math.min(8, z * 1.2))} className="btn-glass !p-1">
                <ZoomIn size={12} />
              </button>
              <button
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
                className="btn-glass !p-1"
                title="Reset View"
              >
                <Maximize2 size={12} />
              </button>
            </div>
          </div>

          {errorMsg && (
            <div className="px-3 py-1.5 bg-red-500/15 border-b border-red-500/30 text-red-300 text-xs flex items-center justify-between">
              <span>{errorMsg}</span>
              <button onClick={() => setErrorMsg(null)} className="text-red-200 underline text-[11px]">
                Dismiss
              </button>
            </div>
          )}

          {progress && (
            <div className="px-3 py-1.5 bg-[#101827] border-b border-[#32D5E8]/30 flex items-center gap-3 text-xs">
              <div className="flex-1 h-2 bg-white/10 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#32D5E8] to-[#20C997] transition-all"
                  style={{ width: `${progress.pct}%` }}
                />
              </div>
              <span className="font-mono text-[11px] text-[#32D5E8]">{progress.pct}%</span>
              <span className="text-[11px] text-[#8998AE] truncate max-w-xs">{progress.message}</span>
              <button
                onClick={handleCancelJob}
                className="text-[11px] text-rose-400 flex items-center gap-1 hover:underline"
              >
                <XCircle size={12} /> Cancel
              </button>
            </div>
          )}

          {/* Canvas Viewport */}
          <div
            ref={containerRef}
            onMouseDown={handleCanvasMouseDown}
            onMouseMove={handleCanvasMouseMove}
            onMouseUp={handleCanvasMouseUp}
            onWheel={(e) => {
              e.preventDefault();
              setZoom((z) => Math.min(8, Math.max(0.25, z * (e.deltaY < 0 ? 1.12 : 0.89))));
            }}
            className="flex-1 relative overflow-hidden flex items-center justify-center cursor-crosshair"
          >
            {!imagePath ? (
              <div className="text-center text-[#6F809B] flex flex-col items-center gap-2">
                <Sparkles size={32} className="text-[#32D5E8]/40" />
                <p className="text-sm font-medium text-[#B8C4D8]">Open a Histology Image to Start</p>
                <p className="text-xs max-w-md">
                  Load a DINOv3 ONNX model on the left, open an image, click or draw around any cell/structure, and TissueAI will find all similar structures locally.
                </p>
              </div>
            ) : (
              <div
                className="relative"
                style={{
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                  transformOrigin: "center center",
                }}
              >
                <img
                  ref={imgRef}
                  src={imageDataUrl}
                  alt="DINOv3 Target"
                  draggable={false}
                  className="max-w-[760px] max-h-[580px] object-contain block rounded shadow-2xl"
                />

                {activeOverlayUrl && (
                  <img
                    src={activeOverlayUrl}
                    alt="DINOv3 Overlay"
                    draggable={false}
                    className="absolute inset-0 w-full h-full pointer-events-none"
                    style={{
                      imageRendering: "auto",
                      opacity: subTool === "explorer" ? explorerOpacity : 1,
                    }}
                  />
                )}

                {imageDims.w > 0 && (
                  <svg
                    viewBox={`0 0 ${imageDims.w} ${imageDims.h}`}
                    className="absolute inset-0 w-full h-full pointer-events-none"
                  >
                    {/* Prompts */}
                    {prompts.map((p, idx) => {
                      const col = p.positive ? "#20C997" : "#EF4444";
                      if (p.kind === "point") {
                        return (
                          <circle
                            key={idx}
                            cx={p.x}
                            cy={p.y}
                            r={Math.max(5, imageDims.w * 0.008)}
                            fill={col}
                            stroke="#fff"
                            strokeWidth={2}
                          />
                        );
                      }
                      if (p.kind === "box") {
                        const x = Math.min(p.x1, p.x2);
                        const y = Math.min(p.y1, p.y2);
                        return (
                          <rect
                            key={idx}
                            x={x}
                            y={y}
                            width={Math.abs(p.x2 - p.x1)}
                            height={Math.abs(p.y2 - p.y1)}
                            fill={`${col}22`}
                            stroke={col}
                            strokeWidth={2}
                          />
                        );
                      }
                      if (p.kind === "polygon") {
                        return (
                          <polygon
                            key={idx}
                            points={p.points.map((pt) => pt.join(",")).join(" ")}
                            fill={`${col}22`}
                            stroke={col}
                            strokeWidth={2}
                          />
                        );
                      }
                      return (
                        <polyline
                          key={idx}
                          points={p.points.map((pt) => pt.join(",")).join(" ")}
                          fill="none"
                          stroke={col}
                          strokeWidth={p.radius * 2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          opacity={0.45}
                        />
                      );
                    })}

                    {/* Draft drawings */}
                    {draftBox && (
                      <rect
                        x={Math.min(draftBox.x1, draftBox.x2)}
                        y={Math.min(draftBox.y1, draftBox.y2)}
                        width={Math.abs(draftBox.x2 - draftBox.x1)}
                        height={Math.abs(draftBox.y2 - draftBox.y1)}
                        fill="rgba(50,213,232,0.18)"
                        stroke="#32D5E8"
                        strokeDasharray="4 3"
                        strokeWidth={2}
                      />
                    )}
                    {draftPoly.length > 0 && (
                      <polyline
                        points={draftPoly.map((p) => p.join(",")).join(" ")}
                        fill="none"
                        stroke="#32D5E8"
                        strokeWidth={2}
                      />
                    )}

                    {/* Selected Tissue Region Highlight */}
                    {subTool === "regions" &&
                      regionResults.map((r) => {
                        const isSel = selectedRegionRank === r.rank;
                        return (
                          <rect
                            key={`reg-${r.rank}`}
                            x={r.bbox[0]}
                            y={r.bbox[1]}
                            width={r.bbox[2] - r.bbox[0]}
                            height={r.bbox[3] - r.bbox[1]}
                            fill={isSel ? "rgba(32,201,151,0.22)" : "none"}
                            stroke={isSel ? "#FFFFFF" : "#20C997"}
                            strokeWidth={isSel ? 3 : 1.75}
                          />
                        );
                      })}

                    {/* Candidate Bounding Boxes */}
                    {showBoundaries &&
                      activeCandidates.map((c) => {
                        const isSel = selectedCandidateId === c.id;
                        return (
                          <g key={c.id}>
                            <rect
                              x={c.bbox[0]}
                              y={c.bbox[1]}
                              width={c.bbox[2] - c.bbox[0]}
                              height={c.bbox[3] - c.bbox[1]}
                              fill={isSel ? "rgba(50,213,232,0.22)" : "none"}
                              stroke={isSel ? "#FFFFFF" : "#32D5E8"}
                              strokeWidth={isSel ? 3 : 1.75}
                            />
                          </g>
                        );
                      })}
                  </svg>
                )}
              </div>
            )}
          </div>
        </main>

        {/* Right Panel: Context-specific Results & Actions */}
        <aside className="w-80 border-l border-white/[0.08] bg-[#0B1220]/70 p-3 overflow-y-auto flex flex-col gap-3">
          {subTool === "objects" && (
            <>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">
                  Candidates ({activeCandidates.length})
                </span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={handleSendToRoi}
                    disabled={activeCandidates.length === 0}
                    className="btn-glass !px-2 !py-1 !text-[10px] text-[#20C997] flex items-center gap-1 disabled:opacity-40"
                  >
                    <Send size={11} /> ROI
                  </button>
                  <button
                    onClick={handleExportJson}
                    disabled={activeCandidates.length === 0}
                    className="btn-glass !px-2 !py-1 !text-[10px] flex items-center gap-1 disabled:opacity-40"
                  >
                    <Download size={11} /> JSON
                  </button>
                </div>
              </div>
              <div className="text-[10px] text-[#6F809B]">
                Ranked by DINOv3 Cosine Similarity (visual feature match, not diagnostic probability).
              </div>
              <div className="flex flex-col gap-1.5">
                {activeCandidates.map((c) => (
                  <div
                    key={c.id}
                    onClick={() => setSelectedCandidateId(c.id)}
                    className={`p-2 rounded-lg border text-[11px] cursor-pointer transition-all ${
                      selectedCandidateId === c.id
                        ? "bg-[#32D5E8]/15 border-[#32D5E8]/50"
                        : "bg-[#101827]/70 border-white/[0.06] hover:border-white/20"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold text-[#32D5E8]">
                        #{c.rank} • sim {c.score.toFixed(3)}
                      </span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setExcludedIds((prev) => new Set(prev).add(c.id));
                        }}
                        className="text-rose-400 hover:text-rose-300"
                        title="Exclude candidate"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                    <div className="text-[10px] text-[#8998AE] font-mono mt-0.5 flex justify-between">
                      <span>Area: {Math.round(c.area_px)} px²</span>
                      <span>
                        ({Math.round(c.center[0])}, {Math.round(c.center[1])})
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {subTool === "regions" && (
            <>
              <div className="text-xs font-semibold">Similar Tissue Regions ({regionResults.length})</div>
              <label className="flex flex-col gap-1 text-[11px] text-[#8998AE]">
                <span>Window Size (patches × 16px): {regionWindowPatches}</span>
                <input
                  type="range"
                  min={2}
                  max={10}
                  value={regionWindowPatches}
                  onChange={(e) => setRegionWindowPatches(Number(e.target.value))}
                  className="accent-[#32D5E8]"
                />
              </label>
              <div className="flex flex-col gap-2">
                {regionResults.map((r) => (
                  <div
                    key={r.rank}
                    onClick={() => setSelectedRegionRank(r.rank)}
                    className={`p-2 rounded-lg border flex gap-2 cursor-pointer transition-all ${
                      selectedRegionRank === r.rank
                        ? "bg-[#20C997]/15 border-[#20C997]/50"
                        : "bg-[#101827] border-white/[0.07] hover:border-white/20"
                    }`}
                  >
                    {r.preview_data_url && (
                      <img src={r.preview_data_url} alt="" className="w-12 h-12 rounded object-cover" />
                    )}
                    <div className="text-[11px] flex-1">
                      <div className="font-mono text-[#32D5E8]">#{r.rank} • sim {r.score.toFixed(3)}</div>
                      <div className="text-[10px] text-[#8998AE] font-mono">
                        [{r.bbox.map((v) => Math.round(v)).join(", ")}]
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {subTool === "wsi" && (
            <>
              <div className="text-xs font-semibold">WSI Similarity Pipeline</div>
              <button onClick={handleOpenWsi} className="btn-glass !py-1.5 !text-xs flex items-center justify-center gap-1.5">
                <FolderOpen size={13} /> Open WSI (.svs / .tiff)
              </button>
              {wsiMeta && (
                <div className="p-2 rounded-lg bg-[#101827] border border-white/10 text-[11px] font-mono">
                  <div className="text-white truncate">{wsiMeta.file_name}</div>
                  <div className="text-[#8998AE]">
                    {wsiMeta.level_0_width}×{wsiMeta.level_0_height} • {wsiMeta.levels.length} levels
                  </div>
                </div>
              )}
              <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                <label className="flex flex-col gap-0.5 text-[#8998AE]">
                  <span>Level</span>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(0, (wsiMeta?.levels.length ?? 1) - 1)}
                    value={wsiLevel}
                    onChange={(e) => setWsiLevel(Number(e.target.value))}
                    className="bg-[#080D18] border border-white/10 rounded px-1.5 py-1 text-white font-mono"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[#8998AE]">
                  <span>Tile</span>
                  <input
                    type="number"
                    min={128}
                    max={1024}
                    step={64}
                    value={wsiTileSize}
                    onChange={(e) => setWsiTileSize(Number(e.target.value))}
                    className="bg-[#080D18] border border-white/10 rounded px-1.5 py-1 text-white font-mono"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[#8998AE]">
                  <span>Overlap</span>
                  <input
                    type="number"
                    min={0}
                    max={256}
                    step={16}
                    value={wsiOverlap}
                    onChange={(e) => setWsiOverlap(Number(e.target.value))}
                    className="bg-[#080D18] border border-white/10 rounded px-1.5 py-1 text-white font-mono"
                  />
                </label>
              </div>
              <button
                onClick={handleRunWsiSearch}
                disabled={!wsiMeta || !imagePath || !activeModel || prompts.length === 0 || busy}
                className="btn-accent !py-1.5 !text-xs flex items-center justify-center gap-1.5 disabled:opacity-40"
              >
                <Play size={13} /> Search Whole Slide
              </button>
              {wsiResult && (
                <div className="flex flex-col gap-1.5">
                  <div className="text-[11px] text-[#20C997] font-mono">
                    {wsiResult.candidates.length} hits ({wsiResult.tiles_processed} tiles)
                  </div>
                  {wsiResult.candidates.slice(0, 30).map((c) => (
                    <div key={c.id} className="p-2 rounded bg-[#101827] border border-white/[0.06] text-[10px] font-mono">
                      <span className="text-[#32D5E8]">#{c.rank} sim {c.score.toFixed(3)}</span> • L0 ({Math.round(c.center[0])}, {Math.round(c.center[1])})
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {subTool === "retrieval" && (
            <>
              <div className="text-xs font-semibold">Histology Image Retrieval</div>
              <div className="flex gap-1.5">
                <button
                  onClick={handleIndexImages}
                  disabled={!activeModel || busy}
                  className="btn-glass flex-1 !py-1.5 !text-[11px] disabled:opacity-40"
                >
                  + Index Images
                </button>
                <button
                  onClick={handleRetrieveSimilar}
                  disabled={!imagePath || !activeModel || prompts.length === 0 || busy}
                  className="btn-accent flex-1 !py-1.5 !text-[11px] disabled:opacity-40"
                >
                  Search Index
                </button>
              </div>
              <div className="flex flex-col gap-2">
                {retrievalResults.map((r) => (
                  <div
                    key={r.entry_id}
                    onClick={() => loadImageFromPath(r.image_path)}
                    className="p-2 rounded-lg bg-[#101827] border border-white/[0.07] hover:border-[#32D5E8]/40 cursor-pointer flex gap-2"
                  >
                    {r.thumbnail_data_url && (
                      <img src={r.thumbnail_data_url} alt="" className="w-12 h-12 rounded object-cover" />
                    )}
                    <div className="text-[10px] flex-1 min-w-0">
                      <div className="font-mono text-[#32D5E8]">#{r.rank} • sim {r.score.toFixed(3)}</div>
                      <div className="truncate text-[#E8EEF8]">{r.image_path.split(/[\\/]/).pop()}</div>
                      <div className="text-[#8998AE] font-mono">
                        [{r.bbox.map((v) => Math.round(v)).join(", ")}]
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {subTool === "explorer" && (
            <>
              <div className="text-xs font-semibold flex items-center justify-between">
                <span>AI Feature Explorer</span>
                {explorerResult && (
                  <button onClick={handleExportJson} className="btn-glass !px-2 !py-0.5 !text-[10px]">
                    <Download size={10} /> Export
                  </button>
                )}
              </div>
              <div className="flex gap-1">
                <button
                  onClick={() => setExplorerMode("pca")}
                  className={`flex-1 py-1 rounded text-[11px] border ${
                    explorerMode === "pca"
                      ? "bg-[#32D5E8]/20 border-[#32D5E8]/50 text-[#32D5E8]"
                      : "border-white/10 text-[#8998AE]"
                  }`}
                >
                  PCA RGB
                </button>
                <button
                  onClick={() => setExplorerMode("clusters")}
                  className={`flex-1 py-1 rounded text-[11px] border ${
                    explorerMode === "clusters"
                      ? "bg-[#20C997]/20 border-[#20C997]/50 text-[#20C997]"
                      : "border-white/10 text-[#8998AE]"
                  }`}
                >
                  K-Means Clusters
                </button>
              </div>
              <label className="flex flex-col gap-1 text-[11px] text-[#8998AE]">
                <span>K-Means Clusters (k={kClusters})</span>
                <input
                  type="range"
                  min={2}
                  max={8}
                  value={kClusters}
                  onChange={(e) => setKClusters(Number(e.target.value))}
                  className="accent-[#20C997]"
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px] text-[#8998AE]">
                <span>Overlay Opacity ({Math.round(explorerOpacity * 100)}%)</span>
                <input
                  type="range"
                  min={0.15}
                  max={1}
                  step={0.05}
                  value={explorerOpacity}
                  onChange={(e) => setExplorerOpacity(Number(e.target.value))}
                  className="accent-[#32D5E8]"
                />
              </label>
              {explorerResult && (
                <div className="flex flex-col gap-2 text-[11px]">
                  <div className="p-2 rounded-lg bg-[#101827] border border-white/[0.06]">
                    <div className="text-[10px] text-[#8998AE] mb-1">PCA Explained Variance</div>
                    <div className="font-mono text-[10px] text-[#32D5E8]">
                      PC1: {(explorerResult.explained_variance_ratio[0] * 100).toFixed(1)}% • PC2:{" "}
                      {(explorerResult.explained_variance_ratio[1] * 100).toFixed(1)}% • PC3:{" "}
                      {(explorerResult.explained_variance_ratio[2] * 100).toFixed(1)}%
                    </div>
                  </div>
                  <div className="flex flex-col gap-1">
                    {explorerResult.cluster_counts.map((cnt, idx) => (
                      <div key={idx} className="flex items-center gap-2 text-[10px] font-mono">
                        <span
                          className="w-3 h-3 rounded-sm inline-block"
                          style={{ background: explorerResult.cluster_colors[idx] }}
                        />
                        <span>Cluster {idx + 1}</span>
                        <span className="ml-auto text-[#8998AE]">{cnt} patches</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {!explorerResult && (
                <div className="text-[11px] text-[#6F809B] flex items-center gap-1.5">
                  <CheckCircle2 size={12} /> Click "Run PCA + K-Means" to visualize DINOv3 patch clusters.
                </div>
              )}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
