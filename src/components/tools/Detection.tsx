import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  Microscope,
  Play,
  Square,
  RotateCcw,
  Crosshair,
  RefreshCw,
  FolderOpen,
  ExternalLink,
  Cpu,
  Grid,
  Sparkles,
  Image as ImageIcon,
  SquareDashedMousePointer,
  Trash2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightOpen,
} from "lucide-react";
import { useNotification } from "../../contexts/NotificationContext";
import { useAppSettings } from "../../hooks/useAppSettings";
import { useCaseContextStore } from "../../stores/case-context-store";
import { useWorkbenchContextStore } from "../../stores/workbench-context-store";
import { defaultExportPath } from "../../lib/exportPath";
import { getSessionValue, setSessionValue } from "../../lib/workspaceSession";
import DetectionViewport, { DetectionViewportHandle } from "./detection/DetectionViewport";
import DetectionResultsPanel from "./detection/DetectionResultsPanel";
import { buildDetectionHtmlReport } from "./detection/detectionHtmlReport";
import {
  AdvancedDetectionResult,
  BoundingBox,
  DetectionEngineMode,
  DetectionExportFormat,
  DetectionImageInfo,
  DetectionInfo,
  ExemplarBoxInput,
  ModelMetadataInfo,
  RefilterResult,
  getClassColor,
} from "./detection/types";

const SUPPORTED_IMAGE_EXTENSIONS = [
  "jpg",
  "jpeg",
  "png",
  "gif",
  "bmp",
  "tif",
  "tiff",
  "svs",
  "ndpi",
];

function toDetectionInfoList(boxes: BoundingBox[]): DetectionInfo[] {
  return [...boxes]
    .sort((a, b) => b.confidence - a.confidence)
    .map((det, idx) => ({
      index: idx + 1,
      label: det.class_name,
      confidence: det.confidence,
      original_box: det,
    }));
}

interface DetectionSessionState {
  imagePath: string | null;
  engineMode: DetectionEngineMode;
  modelsDir: string;
  selectedModel: string;
  exemplarBoxes: ExemplarBoxInput[];
  exemplarDrawMode: boolean;
  exemplarNegativeMode: boolean;
  exemplarLabel: string;
  rotationInvariant: boolean;
  scaleInvariant: boolean;
  confidenceThreshold: number;
  nmsThreshold: number;
  tiledEnabled: boolean;
  tileSize: number;
  tileOverlap: number;
  detections: DetectionInfo[];
  rawCandidateCount: number;
  hasRunAnalysis: boolean;
  processingTime: number;
  lastRunMeta: { provider: string; tiled: boolean; tilesProcessed: number } | null;
  selectedDetection: number | null;
  focusMode: boolean;
  focusTarget: BoundingBox | null;
  hiddenClasses: number[];
  leftCollapsed?: boolean;
  rightCollapsed?: boolean;
  showBoxes: boolean;
  showLabels: boolean;
  exportFormat: DetectionExportFormat;
}

export default function Detection() {
  const location = useLocation();
  const navigate = useNavigate();
  const notif = useNotification();
  const { settings } = useAppSettings();
  const viewportRef = useRef<DetectionViewportHandle>(null);
  const initialSession = useRef(
    getSessionValue<Partial<DetectionSessionState>>("tab:detection", {})
  ).current;

  // Image & Metadata state
  const [imageInfo, setImageInfo] = useState<DetectionImageInfo | null>(null);
  const [isLoadingImage, setIsLoadingImage] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  // Model & Engine state
  const [engineMode, setEngineMode] = useState<DetectionEngineMode>(
    () => initialSession.engineMode ?? "onnx"
  );
  const [modelsDir, setModelsDir] = useState<string>(
    () => initialSession.modelsDir || settings.default_models_dir || ""
  );
  const [models, setModels] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState<string>(
    () => initialSession.selectedModel ?? ""
  );
  const [modelMeta, setModelMeta] = useState<ModelMetadataInfo | null>(null);
  const [isInspectingModel, setIsInspectingModel] = useState(false);

  // Exemplar (Default) Cell/Object Finder state
  const [exemplarBoxes, setExemplarBoxes] = useState<ExemplarBoxInput[]>(
    () => initialSession.exemplarBoxes ?? []
  );
  const [exemplarDrawMode, setExemplarDrawMode] = useState<boolean>(
    () => initialSession.exemplarDrawMode ?? true
  );
  const [exemplarNegativeMode, setExemplarNegativeMode] = useState<boolean>(
    () => initialSession.exemplarNegativeMode ?? false
  );
  const [exemplarLabel, setExemplarLabel] = useState<string>(
    () => initialSession.exemplarLabel ?? "Exemplar Cell"
  );
  const [rotationInvariant, setRotationInvariant] = useState<boolean>(
    () => initialSession.rotationInvariant ?? true
  );
  const [scaleInvariant, setScaleInvariant] = useState<boolean>(
    () => initialSession.scaleInvariant ?? true
  );

  // Inference & Tiling options
  const [confidenceThreshold, setConfidenceThreshold] = useState(
    () => initialSession.confidenceThreshold ?? Math.round((settings.confidence_threshold ?? 0.5) * 100)
  );
  const [nmsThreshold, setNmsThreshold] = useState(
    () => initialSession.nmsThreshold ?? Math.round((settings.nms_threshold ?? 0.45) * 100)
  );
  const [tiledEnabled, setTiledEnabled] = useState<boolean>(
    () => initialSession.tiledEnabled ?? false
  );
  const [tileSize, setTileSize] = useState<number>(() => initialSession.tileSize ?? 640);
  const [tileOverlap, setTileOverlap] = useState<number>(() => initialSession.tileOverlap ?? 96);
  const settingsTouchedRef = useRef(
    initialSession.confidenceThreshold !== undefined || initialSession.nmsThreshold !== undefined
  );

  // Detection results & live re-filtering state
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState<{
    current: number;
    total: number;
    percentage: number;
    message: string;
  } | null>(null);
  const [detections, setDetections] = useState<DetectionInfo[]>(
    () => initialSession.detections ?? []
  );
  const [rawCandidateCount, setRawCandidateCount] = useState<number>(
    () => initialSession.rawCandidateCount ?? 0
  );
  const [hasRunAnalysis, setHasRunAnalysis] = useState<boolean>(
    () => initialSession.hasRunAnalysis ?? false
  );
  const [processingTime, setProcessingTime] = useState<number>(
    () => initialSession.processingTime ?? 0
  );
  const [lastRunMeta, setLastRunMeta] = useState<{
    provider: string;
    tiled: boolean;
    tilesProcessed: number;
  } | null>(() => initialSession.lastRunMeta ?? null);

  // Selection, Focus & Overlay state
  const [selectedDetection, setSelectedDetection] = useState<number | null>(
    () => initialSession.selectedDetection ?? null
  );
  const [focusMode, setFocusMode] = useState<boolean>(() => initialSession.focusMode ?? false);
  const [focusTarget, setFocusTarget] = useState<BoundingBox | null>(
    () => initialSession.focusTarget ?? null
  );
  const [hiddenClasses, setHiddenClasses] = useState<Set<number>>(
    () => new Set(initialSession.hiddenClasses ?? [])
  );
  const [leftCollapsed, setLeftCollapsed] = useState<boolean>(
    () => initialSession.leftCollapsed ?? false
  );
  const [rightCollapsed, setRightCollapsed] = useState<boolean>(
    () => initialSession.rightCollapsed ?? false
  );
  const [showBoxes, setShowBoxes] = useState<boolean>(() => initialSession.showBoxes ?? true);
  const [showLabels, setShowLabels] = useState<boolean>(() => initialSession.showLabels ?? false);
  const [animationPhase, setAnimationPhase] = useState<"idle" | "detecting" | "revealing">("idle");
  const [revealedCount, setRevealedCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const tiledEnabledRef = useRef(tiledEnabled);
  tiledEnabledRef.current = tiledEnabled;
  const customModelsDirRef = useRef(Boolean(initialSession.modelsDir));
  const selectedDetectionRef = useRef(selectedDetection);
  selectedDetectionRef.current = selectedDetection;
  const detectionsRef = useRef(detections);
  detectionsRef.current = detections;

  // Export & ROI state
  const [exportFormat, setExportFormat] = useState<DetectionExportFormat>(
    () => initialSession.exportFormat ?? "csv"
  );
  const [isExporting, setIsExporting] = useState(false);
  const [isSendingRois, setIsSendingRois] = useState(false);

  // Sync defaults if async settings hydrate before user touches sliders or models folder
  useEffect(() => {
    if (!settingsTouchedRef.current) {
      setConfidenceThreshold(Math.round((settings.confidence_threshold ?? 0.5) * 100));
      setNmsThreshold(Math.round((settings.nms_threshold ?? 0.45) * 100));
    }
    if (!customModelsDirRef.current && settings.default_models_dir && settings.default_models_dir !== modelsDir) {
      setModelsDir(settings.default_models_dir);
    }
  }, [settings.confidence_threshold, settings.nms_threshold, settings.default_models_dir, modelsDir]);

  const loadModels = useCallback(
    async (explicitDir?: string) => {
      try {
        let dir =
          explicitDir ||
          modelsDir ||
          settings.default_models_dir ||
          (await invoke<string>("get_models_directory"));
        let result = await invoke<string[]>("list_models_in_directory", { directory: dir });
        if (!explicitDir && result.length === 0) {
          const autoDir = await invoke<string>("get_models_directory").catch(() => "");
          if (autoDir && autoDir !== dir) {
            const autoList = await invoke<string[]>("list_models_in_directory", {
              directory: autoDir,
            }).catch(() => [] as string[]);
            if (autoList.length > 0) {
              dir = autoDir;
              result = autoList;
              customModelsDirRef.current = false;
            }
          }
        }
        setModelsDir(dir);
        setModels(result);
        setSelectedModel((prev) => (prev && result.includes(prev) ? prev : result[0] || ""));
      } catch (e) {
        console.error("Failed to load models:", e);
        setModels([]);
      }
    },
    [modelsDir, settings.default_models_dir]
  );

  const handleBrowseModelsDir = useCallback(async () => {
    try {
      const picked = await open({
        directory: true,
        multiple: false,
        defaultPath: modelsDir || undefined,
      });
      if (picked && typeof picked === "string") {
        customModelsDirRef.current = true;
        await loadModels(picked);
      }
    } catch (e) {
      notif.error(`Failed to open models directory: ${e}`);
    }
  }, [modelsDir, loadModels, notif]);

  useEffect(() => {
    loadModels();
  }, [loadModels]);

  // Inspect & warm-cache selected model whenever model or execution provider changes
  useEffect(() => {
    if (!selectedModel || !modelsDir) {
      setModelMeta(null);
      return;
    }
    let cancelled = false;
    setIsInspectingModel(true);
    invoke<ModelMetadataInfo>("inspect_detection_model", {
      modelsDir,
      modelName: selectedModel,
      executionProvider: settings.execution_provider || "cpu",
    })
      .then((meta) => {
        if (!cancelled) {
          setModelMeta(meta);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setModelMeta(null);
          console.warn("Model inspection failed:", err);
        }
      })
      .finally(() => {
        if (!cancelled) setIsInspectingModel(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedModel, modelsDir, settings.execution_provider]);

  const loadImageByPath = useCallback(
    async (path: string) => {
      setError(null);
      setIsLoadingImage(true);
      try {
        const info = await invoke<DetectionImageInfo>("load_detection_image_info", {
          imagePath: path,
          maxPreviewDim: 4096,
        });
        const fallbackUm = settings.default_um_per_px || 0;
        const normalizedInfo: DetectionImageInfo =
          (!info.is_calibrated || info.mpp_x <= 0) && fallbackUm > 0
            ? { ...info, mpp_x: fallbackUm, mpp_y: fallbackUm, is_calibrated: true }
            : info;
        setImageInfo(normalizedInfo);
        useWorkbenchContextStore.getState().setActiveImagePath(path);
        setDetections([]);
        setRawCandidateCount(0);
        setHasRunAnalysis(false);
        setSelectedDetection(null);
        setFocusMode(false);
        setFocusTarget(null);
        setHiddenClasses(new Set());
        setLastRunMeta(null);
        setAnimationPhase("idle");
        setRevealedCount(0);

        // Auto-suggest tiled inference for large high-res tissue fields (> 1600px)
        if (Math.max(info.width, info.height) > 1600 && !tiledEnabledRef.current) {
          setTiledEnabled(true);
        }
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        setError(`Failed to load image: ${msg}`);
        notif.error(`Failed to load image: ${msg}`);
      } finally {
        setIsLoadingImage(false);
      }
    },
    [notif, settings.default_um_per_px]
  );

  // Restore previously open image & backend DetectionState on startup without wiping restored results
  useEffect(() => {
    const state = location.state as { slidePath?: string } | null;
    if (state?.slidePath || !initialSession.imagePath) return;
    let cancelled = false;
    setIsLoadingImage(true);
    invoke<DetectionImageInfo>("load_detection_image_info", {
      imagePath: initialSession.imagePath,
      maxPreviewDim: 4096,
    })
      .then((info) => {
        if (cancelled) return;
        const fallbackUm = settings.default_um_per_px || 0;
        const normalizedInfo: DetectionImageInfo =
          (!info.is_calibrated || info.mpp_x <= 0) && fallbackUm > 0
            ? { ...info, mpp_x: fallbackUm, mpp_y: fallbackUm, is_calibrated: true }
            : info;
        setImageInfo(normalizedInfo);
        useWorkbenchContextStore.getState().setActiveImagePath(initialSession.imagePath ?? null);
      })
      .catch(() => { })
      .finally(() => {
        if (!cancelled) setIsLoadingImage(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Continuously checkpoint Detection tab state for crash/exit recovery
  useEffect(() => {
    setSessionValue<DetectionSessionState>("tab:detection", {
      imagePath: imageInfo?.file_path ?? initialSession.imagePath ?? null,
      engineMode,
      modelsDir,
      selectedModel,
      exemplarBoxes,
      exemplarDrawMode,
      exemplarNegativeMode,
      exemplarLabel,
      rotationInvariant,
      scaleInvariant,
      confidenceThreshold,
      nmsThreshold,
      tiledEnabled,
      tileSize,
      tileOverlap,
      detections,
      rawCandidateCount,
      hasRunAnalysis,
      processingTime,
      lastRunMeta,
      selectedDetection,
      focusMode,
      focusTarget,
      hiddenClasses: Array.from(hiddenClasses),
      leftCollapsed,
      rightCollapsed,
      showBoxes,
      showLabels,
      exportFormat,
    });
  }, [
    imageInfo?.file_path,
    engineMode,
    modelsDir,
    selectedModel,
    exemplarBoxes,
    exemplarDrawMode,
    exemplarNegativeMode,
    exemplarLabel,
    rotationInvariant,
    scaleInvariant,
    confidenceThreshold,
    nmsThreshold,
    tiledEnabled,
    tileSize,
    tileOverlap,
    detections,
    rawCandidateCount,
    hasRunAnalysis,
    processingTime,
    lastRunMeta,
    selectedDetection,
    focusMode,
    focusTarget,
    hiddenClasses,
    leftCollapsed,
    rightCollapsed,
    showBoxes,
    showLabels,
    exportFormat,
  ]);

  // Auto-load slide when navigated from Home quick-slide launcher or Case Workspace
  const activeCaseContext = useCaseContextStore((s) => s.activeContext);
  const workbenchImagePath = useWorkbenchContextStore((s) => s.activeImagePath);
  const lastLoadedCaseImageRef = useRef<string | null>(initialSession.imagePath ?? null);
  const lastNavSlideRef = useRef<string | null>(null);
  useEffect(() => {
    const state = location.state as { slidePath?: string } | null;
    if (state?.slidePath && lastNavSlideRef.current !== state.slidePath) {
      lastNavSlideRef.current = state.slidePath;
      loadImageByPath(state.slidePath);
    } else if (
      !state?.slidePath &&
      activeCaseContext?.imagePath &&
      lastLoadedCaseImageRef.current !== activeCaseContext.imagePath
    ) {
      lastLoadedCaseImageRef.current = activeCaseContext.imagePath;
      loadImageByPath(activeCaseContext.imagePath);
    } else if (
      !state?.slidePath &&
      !activeCaseContext?.imagePath &&
      workbenchImagePath &&
      lastLoadedCaseImageRef.current !== workbenchImagePath
    ) {
      lastLoadedCaseImageRef.current = workbenchImagePath;
      loadImageByPath(workbenchImagePath);
    }
  }, [location.state, activeCaseContext?.imagePath, workbenchImagePath, loadImageByPath]);

  useEffect(() => {
    const onWorkbenchLoad = (ev: Event) => {
      const p = (ev as CustomEvent<{ path?: string }>).detail?.path;
      if (p) {
        lastLoadedCaseImageRef.current = p;
        loadImageByPath(p);
      }
    };
    window.addEventListener("workbench:load-image", onWorkbenchLoad);
    return () => window.removeEventListener("workbench:load-image", onWorkbenchLoad);
  }, [loadImageByPath]);

  // Subscribe to backend detection tile/template progress events
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let mounted = true;
    listen<{ current: number; total: number; percentage: number; message: string }>(
      "detection-progress",
      (ev) => {
        if (mounted) setProgress(ev.payload);
      }
    )
      .then((fn) => {
        if (mounted) unlisten = fn;
        else fn();
      })
      .catch(() => { });
    return () => {
      mounted = false;
      if (unlisten) unlisten();
    };
  }, []);

  // Tauri native drag-and-drop file handler
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let mounted = true;

    getCurrentWebviewWindow()
      .onDragDropEvent((event) => {
        if (!mounted) return;
        if (event.payload.type === "over") {
          setIsDragOver(true);
        } else if (event.payload.type === "leave") {
          setIsDragOver(false);
        } else if (event.payload.type === "drop") {
          setIsDragOver(false);
          const firstPath = event.payload.paths?.[0];
          if (firstPath) {
            const ext = firstPath.split(".").pop()?.toLowerCase() || "";
            if (SUPPORTED_IMAGE_EXTENSIONS.includes(ext)) {
              loadImageByPath(firstPath);
            } else {
              notif.error(`Unsupported file type ".${ext}" for Detection`);
            }
          }
        }
      })
      .then((fn) => {
        if (mounted) unlisten = fn;
        else fn();
      })
      .catch(() => {
        // Ignore if running outside full Tauri webview context
      });

    return () => {
      mounted = false;
      if (unlisten) unlisten();
    };
  }, [loadImageByPath, notif]);

  const handleSelectImage = async () => {
    try {
      setError(null);
      const selected = await open({
        multiple: false,
        filters: [
          {
            name: "Pathology & Standard Images",
            extensions: SUPPORTED_IMAGE_EXTENSIONS,
          },
        ],
      });
      if (selected && typeof selected === "string") {
        await loadImageByPath(selected);
      }
    } catch (e) {
      setError(`Failed to open file dialog: ${e}`);
      notif.error(`Failed to open file dialog: ${e}`);
    }
  };

  const handleDropFilesFallback = (files: FileList) => {
    setIsDragOver(false);
    const file = files[0] as File & { path?: string };
    if (file?.path) {
      loadImageByPath(file.path);
    } else if (files.length > 0) {
      notif.info("Use the Select Image button or drag a file directly from Explorer.");
    }
  };

  const handleCancelDetection = useCallback(async () => {
    try {
      await invoke("cancel_detection");
    } catch {
      // ignore if already finished
    }
  }, []);

  const handleStartDetection = async () => {
    if (!imageInfo) {
      setError("Please select an image first");
      return;
    }
    if (engineMode === "onnx" && !selectedModel) {
      setError("Please select an ONNX model or switch to Default Exemplar mode");
      return;
    }
    if (engineMode === "exemplar" && !exemplarBoxes.some((b) => !b.negative)) {
      setError("Draw at least one positive (+) example bounding box around a target cell");
      return;
    }

    setIsProcessing(true);
    setProgress({ current: 0, total: 1, percentage: 0, message: "Preparing inference..." });
    setError(null);
    setAnimationPhase("detecting");
    setRevealedCount(0);
    setSelectedDetection(null);
    setFocusMode(false);
    setFocusTarget(null);

    try {
      const result =
        engineMode === "exemplar"
          ? await invoke<AdvancedDetectionResult>("run_exemplar_detection", {
            params: {
              imagePath: imageInfo.file_path,
              exemplars: exemplarBoxes.map((b) => ({
                x1: b.x1,
                y1: b.y1,
                x2: b.x2,
                y2: b.y2,
                negative: b.negative,
                label: b.label ?? exemplarLabel,
              })),
              confidenceThreshold: confidenceThreshold / 100,
              nmsThreshold: nmsThreshold / 100,
              rotationInvariant,
              scaleInvariant,
              className: exemplarLabel,
            },
          })
          : await invoke<AdvancedDetectionResult>("run_detection_advanced", {
            params: {
              imagePath: imageInfo.file_path,
              modelsDir,
              modelName: selectedModel,
              confidenceThreshold: confidenceThreshold / 100,
              nmsThreshold: nmsThreshold / 100,
              executionProvider: settings.execution_provider || "cpu",
              tiledEnabled,
              tileSize,
              tileOverlap,
            },
          });

      const infoList = toDetectionInfoList(result.detections);
      setDetections(infoList);
      setRawCandidateCount(result.raw_candidate_count);
      setHasRunAnalysis(true);
      setRightCollapsed(false);
      setProcessingTime(result.processing_time_ms);
      setLastRunMeta({
        provider: result.execution_provider,
        tiled: result.tiled,
        tilesProcessed: result.tiles_processed,
      });
      setAnimationPhase("revealing");
      setRevealedCount(0);

      notif.success(
        `Detected ${infoList.length} objects (${(result.processing_time_ms / 1000).toFixed(2)}s${result.tiled ? `, ${result.tiles_processed} tiles` : ""
        })`
      );

      if (activeCaseContext?.caseId) {
        invoke("case_record_ai_run", {
          caseId: activeCaseContext.caseId,
          modelId: engineMode === "exemplar" ? "exemplar-cell-finder" : selectedModel || "onnx-detector",
          modelVersion: "local",
          taskType: "detection",
          slideId: activeCaseContext.slideId || null,
          status: "completed",
          summary: `Detected ${infoList.length} candidate object(s) via ${result.execution_provider}`,
          intendedUseNote: "Research Use Only (RUO) — requires pathologist verification.",
        }).catch(() => { });
      }
    } catch (e) {
      const msg = String(e);
      if (msg.toLowerCase().includes("cancelled")) {
        notif.info("Detection cancelled");
      } else {
        setError(`Detection failed: ${msg}`);
        notif.error(`Detection failed: ${msg}`);
      }
      setAnimationPhase("idle");
    } finally {
      setIsProcessing(false);
      setProgress(null);
    }
  };

  // Instant live re-filtering when Confidence / NMS sliders move after an analysis run
  useEffect(() => {
    if (!hasRunAnalysis || isProcessing) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await invoke<RefilterResult>("refilter_detection_results", {
          confidenceThreshold: confidenceThreshold / 100,
          nmsThreshold: nmsThreshold / 100,
        });
        if (!cancelled) {
          const nextList = toDetectionInfoList(res.detections);
          const prevBox =
            selectedDetectionRef.current !== null
              ? detectionsRef.current.find((d) => d.index === selectedDetectionRef.current)?.original_box
              : null;
          const matching = prevBox
            ? nextList.find(
              (d) =>
                d.original_box.class_id === prevBox.class_id &&
                Math.abs(d.original_box.x - prevBox.x) < 1 &&
                Math.abs(d.original_box.y - prevBox.y) < 1
            )
            : null;
          setDetections(nextList);
          setRawCandidateCount(res.raw_candidate_count);
          if (matching) {
            setSelectedDetection(matching.index);
            setFocusTarget(matching.original_box);
          } else {
            setSelectedDetection(null);
            setFocusMode(false);
            setFocusTarget(null);
          }
          setAnimationPhase("idle");
        }
      } catch {
        // Ignore if session not cached yet
      }
    }, 35);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [confidenceThreshold, nmsThreshold, hasRunAnalysis, isProcessing]);

  const visibleDetections = useMemo(
    () => detections.filter((d) => !hiddenClasses.has(d.original_box.class_id)),
    [detections, hiddenClasses]
  );

  const handleRemoveDetection = useCallback((det: DetectionInfo) => {
    setDetections((prev) => prev.filter((d) => d.index !== det.index));
    if (selectedDetectionRef.current === det.index) {
      setSelectedDetection(null);
      setFocusMode(false);
      setFocusTarget(null);
    }
  }, []);

  // Keyboard shortcuts for fast slide review
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "SELECT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === "Escape") {
        if (isProcessing) {
          handleCancelDetection();
        } else if (focusMode) {
          setFocusMode(false);
          setFocusTarget(null);
        } else if (selectedDetection !== null) {
          setSelectedDetection(null);
          setFocusTarget(null);
        }
        return;
      }

      if (!imageInfo) return;

      if (e.key === "b" || e.key === "B") {
        setShowBoxes((v) => !v);
      } else if (e.key === "l" || e.key === "L") {
        setShowLabels((v) => !v);
      } else if (e.key === "r" || e.key === "R") {
        viewportRef.current?.resetViewport();
      } else if ((e.key === "f" || e.key === "F") && selectedDetection !== null) {
        setFocusMode((v) => !v);
      } else if (
        (e.key === "Delete" || e.key === "Backspace") &&
        selectedDetection !== null &&
        !isProcessing
      ) {
        const cur = visibleDetections.find((d) => d.index === selectedDetection);
        if (cur) {
          e.preventDefault();
          handleRemoveDetection(cur);
        }
      } else if (
        (e.key === "ArrowDown" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowLeft") &&
        visibleDetections.length > 0
      ) {
        e.preventDefault();
        const dir = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1;
        const curIdx = visibleDetections.findIndex((d) => d.index === selectedDetection);
        const nextIdx =
          curIdx === -1
            ? dir > 0
              ? 0
              : visibleDetections.length - 1
            : (curIdx + dir + visibleDetections.length) % visibleDetections.length;
        const targetDet = visibleDetections[nextIdx];
        if (targetDet) {
          setSelectedDetection(targetDet.index);
          setFocusTarget(targetDet.original_box);
          viewportRef.current?.zoomToBox(targetDet.original_box);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    imageInfo,
    isProcessing,
    focusMode,
    selectedDetection,
    visibleDetections,
    handleCancelDetection,
    handleRemoveDetection,
  ]);

  const avgConfidence = useMemo(() => {
    if (visibleDetections.length === 0) return 0;
    return (
      (visibleDetections.reduce((s, d) => s + d.confidence, 0) / visibleDetections.length) * 100
    );
  }, [visibleDetections]);

  const densityPerMm2 = useMemo(() => {
    if (!imageInfo?.is_calibrated || imageInfo.mpp_x <= 0 || imageInfo.mpp_y <= 0) return null;
    const areaMm2 =
      ((imageInfo.width * imageInfo.mpp_x) / 1000) * ((imageInfo.height * imageInfo.mpp_y) / 1000);
    if (areaMm2 <= 0) return null;
    return visibleDetections.length / areaMm2;
  }, [imageInfo, visibleDetections.length]);

  // Staggered reveal animation (capped step speed for large detection counts)
  useEffect(() => {
    if (animationPhase === "revealing" && revealedCount < visibleDetections.length) {
      const step = Math.max(1, Math.ceil(visibleDetections.length / 25));
      const t = setTimeout(() => setRevealedCount((c) => Math.min(visibleDetections.length, c + step)), 35);
      return () => clearTimeout(t);
    }
    if (animationPhase === "revealing" && revealedCount >= visibleDetections.length) {
      const t = setTimeout(() => setAnimationPhase("idle"), 150);
      return () => clearTimeout(t);
    }
  }, [animationPhase, revealedCount, visibleDetections.length]);

  const handleSelectDetection = useCallback((det: DetectionInfo | null) => {
    if (!det) {
      setSelectedDetection(null);
      setFocusTarget(null);
      setFocusMode(false);
      return;
    }
    setSelectedDetection(det.index);
    setFocusTarget(det.original_box);
  }, []);

  const handleZoomToDetection = useCallback((det: DetectionInfo) => {
    setSelectedDetection(det.index);
    setFocusTarget(det.original_box);
    viewportRef.current?.zoomToBox(det.original_box);
  }, []);

  const handleFocusToggle = () => {
    if (focusMode) {
      setFocusMode(false);
      setFocusTarget(null);
    } else if (selectedDetection !== null) {
      const det = visibleDetections.find((d) => d.index === selectedDetection);
      if (det) {
        setFocusMode(true);
        setFocusTarget(det.original_box);
      }
    }
  };

  const handleResetView = () => {
    setSelectedDetection(null);
    setFocusMode(false);
    setFocusTarget(null);
    setHiddenClasses(new Set());
    viewportRef.current?.resetViewport();
  };

  const toggleClassVisibility = (classId: number) => {
    setHiddenClasses((prev) => {
      const next = new Set(prev);
      if (next.has(classId)) next.delete(classId);
      else next.add(classId);
      return next;
    });
  };

  const saveHtmlReport = useCallback(async () => {
    if (!imageInfo || visibleDetections.length === 0) return;
    const baseName =
      imageInfo.file_path.split("\\").pop()?.split("/").pop()?.replace(/\.[^/.]+$/, "") ||
      "detections";
    try {
      const targetPath = await save({
        defaultPath: defaultExportPath(settings.reports_dir, `${baseName}_report.html`),
        filters: [{ name: "Interactive HTML Report", extensions: ["html", "htm"] }],
      });
      if (!targetPath) return;

      setIsExporting(true);
      const html = buildDetectionHtmlReport({
        imageInfo,
        detections: visibleDetections,
        rawCandidateCount,
        confidenceThresholdPct: confidenceThreshold,
        nmsThresholdPct: nmsThreshold,
        processingTimeMs: processingTime,
        modelName: selectedModel,
        modelMeta,
        runMeta: lastRunMeta,
      });
      await invoke("write_text_file", { path: targetPath, content: html });
      notif.success(`Interactive HTML report saved (${visibleDetections.length} detections)`);
    } catch (e) {
      notif.error(`HTML report export failed: ${e}`);
    } finally {
      setIsExporting(false);
    }
  }, [
    imageInfo,
    visibleDetections,
    settings.reports_dir,
    rawCandidateCount,
    confidenceThreshold,
    nmsThreshold,
    processingTime,
    selectedModel,
    modelMeta,
    lastRunMeta,
    notif,
  ]);

  const handleExportFormats = async () => {
    if (!imageInfo || visibleDetections.length === 0) return;
    if (exportFormat === "html") {
      await saveHtmlReport();
      return;
    }
    const extMap: Record<Exclude<DetectionExportFormat, "html">, string> = {
      csv: "csv",
      json: "json",
      coco: "json",
      yolo: "txt",
      geojson: "geojson",
    };
    const ext = extMap[exportFormat];
    const baseName =
      imageInfo.file_path.split("\\").pop()?.split("/").pop()?.replace(/\.[^/.]+$/, "") ||
      "detections";

    try {
      const targetPath = await save({
        defaultPath: defaultExportPath(settings.reports_dir, `${baseName}_${exportFormat}.${ext}`),
        filters: [{ name: exportFormat.toUpperCase(), extensions: [ext] }],
      });
      if (!targetPath) return;

      setIsExporting(true);
      await invoke<string>("export_detection_formats", {
        imagePath: imageInfo.file_path,
        detections: visibleDetections.map((d) => d.original_box),
        imageWidth: imageInfo.width,
        imageHeight: imageInfo.height,
        processingTimeMs: processingTime,
        format: exportFormat,
        savePath: targetPath,
        mppX: imageInfo.is_calibrated ? imageInfo.mpp_x : null,
        mppY: imageInfo.is_calibrated ? imageInfo.mpp_y : null,
      });
      notif.success(`Exported ${visibleDetections.length} detections as ${exportFormat.toUpperCase()}`);
    } catch (e) {
      notif.error(`Export failed: ${e}`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportAnnotatedPng = async () => {
    if (!imageInfo || visibleDetections.length === 0) return;
    const baseName =
      imageInfo.file_path.split("\\").pop()?.split("/").pop()?.replace(/\.[^/.]+$/, "") ||
      "annotated";

    try {
      const targetPath = await save({
        defaultPath: defaultExportPath(settings.reports_dir, `${baseName}_annotated.png`),
        filters: [{ name: "PNG Image", extensions: ["png"] }],
      });
      if (!targetPath) return;

      setIsExporting(true);
      await invoke<string>("export_annotated_image", {
        imagePath: imageInfo.file_path,
        boxes: visibleDetections.map((d) => d.original_box),
        savePath: targetPath,
        showLabels: true,
        showConfidence: true,
      });
      notif.success("Annotated PNG saved successfully");
    } catch (e) {
      notif.error(`Failed to export annotated PNG: ${e}`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleSendToRois = async () => {
    if (!imageInfo || visibleDetections.length === 0) return;
    setIsSendingRois(true);
    try {
      const count = await invoke<number>("send_detections_to_rois", {
        imagePath: imageInfo.file_path,
        detections: visibleDetections.map((d) => d.original_box),
        slideId: null,
        mppX: imageInfo.is_calibrated ? imageInfo.mpp_x : null,
        mppY: imageInfo.is_calibrated ? imageInfo.mpp_y : null,
        groupName: engineMode === "exemplar" ? "Exemplar Detections" : "YOLO Detections",
      });
      notif.success(`Added ${count} detections to ROI Manager`);
    } catch (e) {
      notif.error(`Failed to send to ROI Manager: ${e}`);
    } finally {
      setIsSendingRois(false);
    }
  };

  const fileName = imageInfo
    ? imageInfo.file_path.split("\\").pop()?.split("/").pop()
    : null;
  const isLargeImage = imageInfo ? Math.max(imageInfo.width, imageInfo.height) > 1600 : false;

  return (
    <div className="flex h-full gap-3 p-3">
      {/* Left Panel - IMAGE INPUT & MODEL CONFIGURATION */}
      {!leftCollapsed && (
        <div className="w-[272px] shrink-0 glass-panel p-4 flex flex-col gap-3.5 overflow-y-auto">
          <div className="flex items-center justify-between gap-2">
            <h2
              style={{ color: "var(--text-1)" }}
              className="text-[13px] font-bold tracking-wider uppercase truncate"
            >
              Object Detection
            </h2>
            <div className="flex items-center gap-1 shrink-0">
              {modelMeta && engineMode === "onnx" && (
                <span
                  className="text-[9px] font-semibold px-2 py-0.5 rounded-full flex items-center gap-1"
                  style={{
                    background: "rgba(50, 213, 232, 0.12)",
                    color: "#32D5E8",
                    border: "1px solid rgba(50, 213, 232, 0.25)",
                  }}
                  title="Active ONNX Runtime Execution Provider"
                >
                  <Cpu size={10} />
                  {modelMeta.execution_provider}
                </span>
              )}
              <button
                onClick={() => setLeftCollapsed(true)}
                className="p-1 rounded-lg transition-colors"
                style={{ color: "var(--text-3)", background: "var(--bg-2)" }}
                title="Collapse Controls Panel"
              >
                <PanelLeftClose size={13} />
              </button>
            </div>
          </div>

          {/* Image preview card */}
          <div className="glass-card p-2.5">
            <div className="flex items-center gap-3">
              {imageInfo ? (
                <img
                  src={imageInfo.preview_data_url}
                  alt=""
                  className="w-14 h-14 rounded-lg object-cover shrink-0"
                  style={{ border: "1px solid var(--border-2)" }}
                />
              ) : (
                <div
                  className="w-14 h-14 rounded-lg flex items-center justify-center shrink-0"
                  style={{ background: "var(--bg-2)", border: "1px solid var(--border-2)" }}
                >
                  <ImageIcon size={18} style={{ color: "var(--text-5)" }} />
                </div>
              )}
              <div className="flex-1 min-w-0">
                <p style={{ color: "var(--text-1)" }} className="text-[11px] font-semibold truncate">
                  {isLoadingImage ? "Loading image..." : fileName || "No image"}
                </p>
                {imageInfo && (
                  <p style={{ color: "var(--text-4)" }} className="text-[9px] mt-0.5 tabular-nums">
                    {imageInfo.width} × {imageInfo.height} • {imageInfo.format}
                    {imageInfo.is_calibrated && imageInfo.mpp_x > 0
                      ? ` • ${imageInfo.mpp_x.toFixed(2)} µm/px`
                      : ""}
                  </p>
                )}
                <button
                  onClick={handleSelectImage}
                  className="mt-1.5 text-[9px] font-semibold px-2.5 py-1 rounded-md transition-all flex items-center gap-1"
                  style={{
                    color: "#32D5E8",
                    background: "rgba(50, 213, 232, 0.1)",
                    border: "1px solid rgba(50, 213, 232, 0.25)",
                  }}
                >
                  <Microscope size={10} />
                  {imageInfo ? "Change Image" : "Select Image"}
                </button>
              </div>
            </div>
          </div>

          {/* Model Selection & Inspection */}
          {/* Detection Engine Selector */}
          <div>
            <span
              style={{ color: "var(--text-4)" }}
              className="text-[10px] font-bold tracking-widest uppercase block mb-1.5"
            >
              Detection Engine
            </span>
            <div
              className="grid grid-cols-2 gap-1 p-1 rounded-xl mb-2.5"
              style={{ background: "var(--bg-1)", border: "1px solid var(--border-1)" }}
            >
              <button
                onClick={() => setEngineMode("onnx")}
                className="py-1.5 px-2 rounded-lg text-[10px] font-bold transition-all"
                style={{
                  background: engineMode === "onnx" ? "rgba(50, 213, 232, 0.16)" : "transparent",
                  color: engineMode === "onnx" ? "#32D5E8" : "var(--text-4)",
                }}
              >
                ONNX / AI Model
              </button>
              <button
                onClick={() => setEngineMode("exemplar")}
                className="py-1.5 px-2 rounded-lg text-[10px] font-bold transition-all"
                style={{
                  background: engineMode === "exemplar" ? "rgba(32, 201, 151, 0.16)" : "transparent",
                  color: engineMode === "exemplar" ? "#20C997" : "var(--text-4)",
                }}
              >
                Default (Exemplar)
              </button>
            </div>

            {engineMode === "exemplar" ? (
              <div
                className="p-2.5 rounded-xl space-y-2.5"
                style={{ background: "var(--bg-2)", border: "1px solid var(--border-1)" }}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase text-[#20C997] flex items-center gap-1">
                    <SquareDashedMousePointer size={12} /> Exemplar Box Mode
                  </span>
                  <button
                    onClick={() => setExemplarDrawMode((v) => !v)}
                    className="text-[9.5px] font-semibold px-2 py-0.5 rounded-md"
                    style={{
                      background: exemplarDrawMode ? "rgba(32,201,151,0.18)" : "var(--bg-1)",
                      color: exemplarDrawMode ? "#20C997" : "var(--text-3)",
                    }}
                  >
                    {exemplarDrawMode ? "Draw: ON" : "Pan Mode"}
                  </button>
                </div>

                <p className="text-[9.5px] leading-relaxed" style={{ color: "var(--text-3)" }}>
                  Drag a box around one example cell on the image. Hold{" "}
                  <strong style={{ color: "var(--text-1)" }}>Shift+Drag</strong> to mark negative areas or{" "}
                  <strong style={{ color: "var(--text-1)" }}>Space+Drag</strong> to pan.
                </p>

                <div className="grid grid-cols-2 gap-1">
                  <button
                    onClick={() => {
                      setExemplarDrawMode(true);
                      setExemplarNegativeMode(false);
                    }}
                    className="py-1 rounded-lg text-[9.5px] font-bold border"
                    style={{
                      borderColor: !exemplarNegativeMode ? "#20C997" : "var(--border-2)",
                      background: !exemplarNegativeMode ? "rgba(32,201,151,0.14)" : "transparent",
                      color: !exemplarNegativeMode ? "#20C997" : "var(--text-4)",
                    }}
                  >
                    + Example Cell
                  </button>
                  <button
                    onClick={() => {
                      setExemplarDrawMode(true);
                      setExemplarNegativeMode(true);
                    }}
                    className="py-1 rounded-lg text-[9.5px] font-bold border"
                    style={{
                      borderColor: exemplarNegativeMode ? "#F16B75" : "var(--border-2)",
                      background: exemplarNegativeMode ? "rgba(241,107,117,0.14)" : "transparent",
                      color: exemplarNegativeMode ? "#F16B75" : "var(--text-4)",
                    }}
                  >
                    - Exclude Box
                  </button>
                </div>

                <div>
                  <span className="text-[9px] uppercase block mb-1" style={{ color: "var(--text-4)" }}>
                    Object Label
                  </span>
                  <input
                    value={exemplarLabel}
                    onChange={(e) => setExemplarLabel(e.target.value)}
                    placeholder="Exemplar Cell"
                    className="glass-input w-full text-[10.5px] py-1 px-2"
                  />
                </div>

                <div className="flex items-center justify-between text-[10px]">
                  <label className="flex items-center gap-1.5 cursor-pointer" style={{ color: "var(--text-3)" }}>
                    <input
                      type="checkbox"
                      checked={rotationInvariant}
                      onChange={(e) => setRotationInvariant(e.target.checked)}
                    />
                    Rotation (0/90/180/270)
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer" style={{ color: "var(--text-3)" }}>
                    <input
                      type="checkbox"
                      checked={scaleInvariant}
                      onChange={(e) => setScaleInvariant(e.target.checked)}
                    />
                    Multi-Scale
                  </label>
                </div>

                <div className="pt-1 space-y-1" style={{ borderTop: "1px solid var(--border-2)" }}>
                  <div className="flex items-center justify-between text-[9.5px]">
                    <span style={{ color: "var(--text-4)" }}>
                      Boxes ({exemplarBoxes.length})
                    </span>
                    {exemplarBoxes.length > 0 && (
                      <button
                        onClick={() => setExemplarBoxes([])}
                        className="text-rose-400 hover:underline"
                      >
                        Clear All
                      </button>
                    )}
                  </div>
                  {exemplarBoxes.length > 0 && (
                    <div className="space-y-1 max-h-24 overflow-y-auto pr-0.5">
                      {exemplarBoxes.map((bx, idx) => (
                        <div
                          key={bx.id}
                          className="flex items-center justify-between text-[9.5px] px-1.5 py-1 rounded bg-black/25"
                        >
                          <span style={{ color: bx.negative ? "#F16B75" : "#20C997" }} className="font-semibold">
                            {bx.negative ? `-Neg #${idx + 1}` : `+Ex #${idx + 1}`} (
                            {Math.round(Math.abs(bx.x2 - bx.x1))}×{Math.round(Math.abs(bx.y2 - bx.y1))}px)
                          </span>
                          <button
                            onClick={() =>
                              setExemplarBoxes((prev) => prev.filter((item) => item.id !== bx.id))
                            }
                            className="text-rose-400/75 hover:text-rose-400"
                            title="Remove box"
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span
                    style={{ color: "var(--text-4)" }}
                    className="text-[10px] font-bold tracking-widest uppercase"
                  >
                    ONNX Model
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={handleBrowseModelsDir}
                      className="p-1 rounded transition-colors"
                      style={{ color: "var(--text-3)", background: "var(--bg-2)" }}
                      title={`Select models folder (${modelsDir || "default"})`}
                    >
                      <FolderOpen size={11} />
                    </button>
                    <button
                      onClick={() => loadModels()}
                      className="p-1 rounded transition-colors"
                      style={{ color: "var(--text-3)", background: "var(--bg-2)" }}
                      title="Refresh models folder"
                    >
                      <RefreshCw size={11} />
                    </button>
                  </div>
                </div>
                <select
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  className="glass-input text-[11px] w-full"
                >
                  <option value="">{models.length === 0 ? "No ONNX models found" : "Select model..."}</option>
                  {models.map((m) => (
                    <option key={m} value={m}>
                      {m.replace(/_/g, " ").replace(/-/g, " ").replace(/\.[^/.]+$/, "")}
                    </option>
                  ))}
                </select>

                {models.length === 0 && (
                  <div
                    className="mt-2 p-2.5 rounded-lg text-[10px] space-y-1.5"
                    style={{ background: "var(--bg-2)", border: "1px solid var(--border-1)", color: "var(--text-3)" }}
                  >
                    <p className="leading-snug">
                      No <code className="font-mono">.onnx</code> detector models found in this directory. Place weights in the folder or use Exemplar mode.
                    </p>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => navigate("/llm?tab=pathology")}
                        className="flex-1 py-1 px-2 rounded-md text-[9.5px] font-semibold flex items-center justify-center gap-1 transition-colors"
                        style={{
                          background: "rgba(50, 213, 232, 0.14)",
                          color: "#32D5E8",
                          border: "1px solid rgba(50, 213, 232, 0.25)",
                        }}
                      >
                        <ExternalLink size={10} /> Browse AI Models
                      </button>
                      <button
                        onClick={() => setEngineMode("exemplar")}
                        className="py-1 px-2 rounded-md text-[9.5px] font-semibold transition-colors"
                        style={{
                          background: "rgba(32, 201, 151, 0.14)",
                          color: "#20C997",
                          border: "1px solid rgba(32, 201, 151, 0.25)",
                        }}
                      >
                        Exemplar
                      </button>
                    </div>
                  </div>
                )}

                {isInspectingModel && (
                  <p className="text-[9px] mt-1.5" style={{ color: "var(--text-4)" }}>
                    Inspecting model metadata...
                  </p>
                )}
                {modelMeta && !isInspectingModel && (
                  <div
                    className="mt-2 p-2 rounded-lg text-[9.5px] space-y-1"
                    style={{ background: "var(--bg-2)", border: "1px solid var(--border-1)" }}
                  >
                    <div className="flex items-center justify-between" style={{ color: "var(--text-3)" }}>
                      <span>
                        Input: <strong style={{ color: "var(--text-1)" }}>{modelMeta.input_width}×{modelMeta.input_height}</strong>
                      </span>
                      <span>
                        Classes: <strong style={{ color: "#32D5E8" }}>{modelMeta.class_count}</strong>
                      </span>
                      <span>
                        {(modelMeta.file_size_bytes / (1024 * 1024)).toFixed(1)} MB
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {modelMeta.class_names.slice(0, 6).map((cname, idx) => (
                        <span
                          key={`${cname}-${idx}`}
                          className="px-1.5 py-0.5 rounded text-[8.5px] font-medium"
                          style={{
                            background: `${getClassColor(idx)}1A`,
                            color: getClassColor(idx),
                          }}
                        >
                          {cname}
                        </span>
                      ))}
                      {modelMeta.class_names.length > 6 && (
                        <span className="text-[8.5px]" style={{ color: "var(--text-4)" }}>
                          +{modelMeta.class_names.length - 6} more
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="h-[1px]" style={{ background: "var(--border-2)" }} />

          {/* Live Threshold Sliders */}
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <span
                  style={{ color: "var(--text-4)" }}
                  className="text-[10px] font-bold tracking-widest uppercase flex items-center gap-1"
                >
                  Confidence
                  {hasRunAnalysis && (
                    <span className="text-[8px] font-semibold text-[#20C997] normal-case tracking-normal">
                      (Live)
                    </span>
                  )}
                </span>
                <span style={{ color: "#32D5E8" }} className="text-[11px] font-bold tabular-nums">
                  {confidenceThreshold}%
                </span>
              </div>
              <input
                type="range"
                min="5"
                max="95"
                value={confidenceThreshold}
                onChange={(e) => {
                  settingsTouchedRef.current = true;
                  setConfidenceThreshold(Number(e.target.value));
                }}
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <span
                  style={{ color: "var(--text-4)" }}
                  className="text-[10px] font-bold tracking-widest uppercase flex items-center gap-1"
                >
                  NMS IoU
                  {hasRunAnalysis && (
                    <span className="text-[8px] font-semibold text-[#20C997] normal-case tracking-normal">
                      (Live)
                    </span>
                  )}
                </span>
                <span style={{ color: "#32D5E8" }} className="text-[11px] font-bold tabular-nums">
                  {nmsThreshold}%
                </span>
              </div>
              <input
                type="range"
                min="5"
                max="95"
                value={nmsThreshold}
                onChange={(e) => {
                  settingsTouchedRef.current = true;
                  setNmsThreshold(Number(e.target.value));
                }}
              />
            </div>
          </div>

          {/* Tiled Inference Configuration (ONNX mode only) */}
          {engineMode === "onnx" && (
            <>
              <div className="h-[1px]" style={{ background: "var(--border-2)" }} />
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tiledEnabled}
                      onChange={(e) => setTiledEnabled(e.target.checked)}
                      className="accent-[#32D5E8]"
                    />
                    <span
                      style={{ color: "var(--text-2)" }}
                      className="text-[10.5px] font-semibold flex items-center gap-1"
                    >
                      <Grid size={11} style={{ color: "#32D5E8" }} />
                      Tiled Inference
                    </span>
                  </label>
                  {isLargeImage && (
                    <span
                      className="text-[8px] font-semibold px-1.5 py-0.5 rounded flex items-center gap-0.5"
                      style={{ background: "rgba(32, 201, 151, 0.14)", color: "#20C997" }}
                      title="High-resolution slide detected — tiling preserves small cell features"
                    >
                      <Sparkles size={8} /> Hi-Res
                    </span>
                  )}
                </div>

                {tiledEnabled && (
                  <div className="grid grid-cols-2 gap-2 pt-0.5">
                    <div>
                      <span className="text-[9px] block mb-1" style={{ color: "var(--text-4)" }}>
                        Tile Size
                      </span>
                      <select
                        value={tileSize}
                        onChange={(e) => setTileSize(Number(e.target.value))}
                        className="glass-input text-[10px] py-1 w-full"
                      >
                        <option value={512}>512 px</option>
                        <option value={640}>640 px</option>
                        <option value={1024}>1024 px</option>
                        <option value={1280}>1280 px</option>
                      </select>
                    </div>
                    <div>
                      <span className="text-[9px] block mb-1" style={{ color: "var(--text-4)" }}>
                        Overlap
                      </span>
                      <select
                        value={tileOverlap}
                        onChange={(e) => setTileOverlap(Number(e.target.value))}
                        className="glass-input text-[10px] py-1 w-full"
                      >
                        <option value={64}>64 px</option>
                        <option value={96}>96 px</option>
                        <option value={128}>128 px</option>
                        <option value={192}>192 px</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {/* Action buttons */}
          <div className="mt-auto space-y-2 pt-2">
            {isProcessing ? (
              <button
                onClick={handleCancelDetection}
                className="btn-glass w-full flex items-center justify-center gap-2 text-[12px] font-bold py-2.5 rounded-xl"
                style={{
                  color: "#F16B75",
                  borderColor: "rgba(241, 107, 117, 0.45)",
                  background: "rgba(241, 107, 117, 0.12)",
                }}
              >
                <Square size={12} fill="currentColor" /> CANCEL ANALYSIS
              </button>
            ) : (
              <button
                onClick={handleStartDetection}
                disabled={
                  !imageInfo ||
                  (engineMode === "onnx" && !selectedModel) ||
                  (engineMode === "exemplar" && !exemplarBoxes.some((b) => !b.negative))
                }
                className="btn-accent w-full flex items-center justify-center gap-2 text-[12px] font-bold py-2.5 rounded-xl"
                style={{ letterSpacing: "0.04em" }}
              >
                <Play size={14} fill="currentColor" /> START ANALYSIS
              </button>
            )}
            <div className="flex gap-2">
              <button
                onClick={handleResetView}
                className="btn-glass flex-1 flex items-center justify-center gap-1.5 text-[11px] font-semibold py-2"
                title="Reset view & filters (R)"
              >
                <RotateCcw size={12} /> RESET
              </button>
              <button
                onClick={handleFocusToggle}
                disabled={selectedDetection === null}
                className="btn-glass flex-1 flex items-center justify-center gap-1.5 text-[11px] font-semibold py-2"
                title="Toggle Spotlight Focus (F)"
              >
                <Crosshair size={12} /> FOCUS
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Center Viewport + Status Bar */}
      <div className="flex-1 flex flex-col gap-3 min-w-0">
        {(leftCollapsed || (hasRunAnalysis && rightCollapsed)) && (
          <div className="flex items-center justify-between gap-2 shrink-0">
            {leftCollapsed ? (
              <button
                onClick={() => setLeftCollapsed(false)}
                className="glass-panel px-2.5 py-1.5 rounded-xl text-[10.5px] font-semibold flex items-center gap-1.5"
                style={{ color: "var(--text-1)" }}
                title="Expand Controls Panel"
              >
                <PanelLeftOpen size={13} style={{ color: "#32D5E8" }} /> Controls
              </button>
            ) : (
              <span />
            )}
            {hasRunAnalysis && rightCollapsed && (
              <button
                onClick={() => setRightCollapsed(false)}
                className="glass-panel px-2.5 py-1.5 rounded-xl text-[10.5px] font-semibold flex items-center gap-1.5"
                style={{ color: "var(--text-1)" }}
                title="Expand Results Panel"
              >
                <PanelRightOpen size={13} style={{ color: "#32D5E8" }} /> Results ({visibleDetections.length})
              </button>
            )}
          </div>
        )}
        <DetectionViewport
          ref={viewportRef}
          imageInfo={imageInfo}
          detections={detections}
          visibleDetections={visibleDetections}
          selectedDetection={selectedDetection}
          focusMode={focusMode}
          focusTarget={focusTarget}
          isProcessing={isProcessing}
          engineMode={engineMode}
          progress={progress}
          isDragOver={isDragOver}
          error={error}
          animationPhase={animationPhase}
          revealedCount={revealedCount}
          showBoxes={showBoxes}
          showLabels={showLabels}
          exemplarDrawMode={engineMode === "exemplar" && exemplarDrawMode}
          exemplarNegativeMode={exemplarNegativeMode}
          exemplarBoxes={engineMode === "exemplar" ? exemplarBoxes : []}
          onAddExemplarBox={(box) =>
            setExemplarBoxes((prev) => [
              ...prev,
              {
                ...box,
                id: `ex_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                label: exemplarLabel,
              },
            ])
          }
          onToggleShowBoxes={() => setShowBoxes((v) => !v)}
          onToggleShowLabels={() => setShowLabels((v) => !v)}
          onToggleFocusMode={handleFocusToggle}
          onCancelProcessing={handleCancelDetection}
          onSelectDetection={handleSelectDetection}
          onPickImage={handleSelectImage}
          onDropFiles={handleDropFilesFallback}
        />

        {/* Bottom Status Bar */}
        {hasRunAnalysis && (
          <div className="glass-panel px-4 py-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] animate-slide-up">
            <span style={{ color: "var(--text-3)" }}>
              Time:{" "}
              <span className="font-semibold tabular-nums" style={{ color: "var(--text-1)" }}>
                {(processingTime / 1000).toFixed(2)}s
              </span>
            </span>
            <span style={{ color: "var(--text-5)" }}>|</span>
            <span style={{ color: "var(--text-3)" }}>
              Shown:{" "}
              <span className="font-semibold tabular-nums" style={{ color: "var(--text-1)" }}>
                {visibleDetections.length}/{detections.length}
              </span>
              {rawCandidateCount > detections.length && (
                <span className="text-[9.5px] ml-1" style={{ color: "var(--text-4)" }}>
                  ({rawCandidateCount} raw)
                </span>
              )}
            </span>
            <span style={{ color: "var(--text-5)" }}>|</span>
            <span style={{ color: "var(--text-3)" }}>
              Avg Conf:{" "}
              <span className="font-semibold text-[#32D5E8] tabular-nums">
                {avgConfidence.toFixed(1)}%
              </span>
            </span>
            {densityPerMm2 !== null && (
              <>
                <span style={{ color: "var(--text-5)" }}>|</span>
                <span style={{ color: "var(--text-3)" }}>
                  Density:{" "}
                  <span className="font-semibold text-[#20C997] tabular-nums">
                    {densityPerMm2.toFixed(1)} obj/mm²
                  </span>
                </span>
              </>
            )}
            {lastRunMeta && (
              <>
                <span style={{ color: "var(--text-5)" }}>|</span>
                <span style={{ color: "var(--text-3)" }}>
                  Mode:{" "}
                  <span className="font-semibold" style={{ color: "var(--text-1)" }}>
                    {lastRunMeta.tiled ? `Tiled (${lastRunMeta.tilesProcessed})` : "Full-Frame"} •{" "}
                    {lastRunMeta.provider}
                  </span>
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Right Panel - RESULTS & EXPORT */}
      {hasRunAnalysis && !rightCollapsed && (
        <DetectionResultsPanel
          imageInfo={imageInfo}
          detections={detections}
          visibleDetections={visibleDetections}
          selectedDetection={selectedDetection}
          hiddenClasses={hiddenClasses}
          exportFormat={exportFormat}
          isExporting={isExporting}
          isSendingRois={isSendingRois}
          onChangeExportFormat={setExportFormat}
          onSelectDetection={handleSelectDetection}
          onZoomToDetection={handleZoomToDetection}
          onRemoveDetection={handleRemoveDetection}
          onToggleClassVisibility={toggleClassVisibility}
          onShowAllClasses={() => setHiddenClasses(new Set())}
          onCollapse={() => setRightCollapsed(true)}
          onExportFormats={handleExportFormats}
          onExportHtmlReport={saveHtmlReport}
          onExportAnnotatedPng={handleExportAnnotatedPng}
          onSendToRois={handleSendToRois}
        />
      )}
    </div>
  );
}
