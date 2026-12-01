import { useState, useEffect, useRef, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  Ruler,
  SlidersHorizontal,
  Brain,
  PenTool,
  Upload,
  Play,
  Download,
  Trash2,
  Save,
  Crosshair,
  Eye,
  EyeOff,
  Square,
  CheckCircle2,
  Image as ImageIcon,
  Scissors,
  Magnet,
  Pipette,
  Undo2,
  Redo2,
  Split,
  FolderOpen,
  Layers,
} from "lucide-react";
import { useNotification } from "../../contexts/NotificationContext";
import { useAppSettings } from "../../hooks/useAppSettings";
import { useCaseContextStore } from "../../stores/case-context-store";
import { defaultExportPath } from "../../lib/exportPath";
import SegmentationViewport, { SegmentationViewportHandle } from "./segmentation/SegmentationViewport";
import SegmentationResultsPanel from "./segmentation/SegmentationResultsPanel";
import {
  ActiveSegTab,
  CalibrationGridSettings,
  GridData,
  HsvRanges,
  ManualMeasurement,
  ManualPolygonData,
  OverlayMode,
  Point2D,
  ScaleCalibrationInfo,
  SegAnalysisResponse,
  SegExportFormat,
  SegImageInfo,
  SegSampleInfo,
  SegmentationProjectSummary,
  SmartSeed,
  ThresholdResultItem,
} from "./segmentation/types";

const SUPPORTED_EXTENSIONS = ["jpg", "jpeg", "png", "bmp", "gif", "tif", "tiff", "svs", "ndpi"];

function HistogramChart({
  histogram,
  thresholdMarker,
}: {
  histogram: number[];
  thresholdMarker: number | null;
}) {
  if (!histogram || histogram.length === 0) return null;
  const maxVal = Math.max(1, ...histogram);
  const w = 220;
  const h = 48;
  const barW = w / 256;

  return (
    <div
      className="p-2 rounded-lg"
      style={{ background: "rgba(0,0,0,0.3)", border: "1px solid var(--border-1)" }}
    >
      <div className="flex items-center justify-between mb-1">
        <span className="text-[8.5px] uppercase tracking-wider" style={{ color: "var(--text-4)" }}>
          Intensity Histogram
        </span>
        {thresholdMarker !== null && (
          <span className="text-[9px] font-bold text-[#F5B942] tabular-nums">
            T = {thresholdMarker}
          </span>
        )}
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-12 block">
        {histogram.map((count, i) => {
          const barH = (count / maxVal) * (h - 2);
          return (
            <rect
              key={i}
              x={i * barW}
              y={h - barH}
              width={Math.max(0.8, barW)}
              height={barH}
              fill={
                thresholdMarker !== null && i <= thresholdMarker
                  ? "rgba(91, 168, 245, 0.78)"
                  : "rgba(137, 152, 174, 0.35)"
              }
            />
          );
        })}
        {thresholdMarker !== null && (
          <line
            x1={(thresholdMarker / 255) * w}
            y1={0}
            x2={(thresholdMarker / 255) * w}
            y2={h}
            stroke="#F5B942"
            strokeWidth={1.4}
            strokeDasharray="2,2"
          />
        )}
      </svg>
    </div>
  );
}

export default function Segmentation() {
  const notif = useNotification();
  const appSettings = useAppSettings((s) => s.settings);
  const viewportRef = useRef<SegmentationViewportHandle>(null);

  const [activeTab, setActiveTab] = useState<ActiveSegTab>("threshold");
  const [imageInfo, setImageInfo] = useState<SegImageInfo | null>(null);
  const [isLoadingImage, setIsLoadingImage] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Calibration & Grid
  const [calibration, setCalibration] = useState<ScaleCalibrationInfo>({
    pixels_per_unit: 1,
    unit_name: "px",
  });
  const [isDrawingScaleLine, setIsDrawingScaleLine] = useState(false);
  const [scaleLine, setScaleLine] = useState<{ start: Point2D; end: Point2D } | null>(null);
  const [gridSettings, setGridSettings] = useState<CalibrationGridSettings>({
    is_enabled: false,
    rows: 10,
    columns: 10,
    marker_color: "Yellow",
    marker_type: "+",
  });
  const [gridData, setGridData] = useState<GridData | null>(null);

  // Threshold & Morphology state
  const [thresholdSubTab, setThresholdSubTab] = useState<"auto" | "manual" | "morphology">("auto");
  const [autoMethod, setAutoMethod] = useState<"Otsu" | "Mean" | "Li">("Otsu");
  const [invertMask, setInvertMask] = useState(false);
  const [minObjectSize, setMinObjectSize] = useState(40);
  const [isGrayscaleMode, setIsGrayscaleMode] = useState(false);
  const [grayscaleMin, setGrayscaleMin] = useState(0);
  const [grayscaleMax, setGrayscaleMax] = useState(140);
  const [hsvRanges, setHsvRanges] = useState<HsvRanges>({
    h_min: 0,
    h_max: 179,
    s_min: 0,
    s_max: 255,
    v_min: 0,
    v_max: 255,
  });
  const [livePreview, setLivePreview] = useState(false);
  const [eyedropperActive, setEyedropperActive] = useState(false);
  const [lastSample, setLastSample] = useState<SegSampleInfo | null>(null);
  const [watershedSeedDist, setWatershedSeedDist] = useState(4);

  // Smart AI state
  const [smartMode, setSmartMode] = useState<"point" | "box">("point");
  const [smartTolerance, setSmartTolerance] = useState(26);
  const [smartSmooth, setSmartSmooth] = useState(true);
  const [smartSeeds, setSmartSeeds] = useState<SmartSeed[]>([]);

  // Manual state
  const [manualTool, setManualTool] = useState<"none" | "polygon" | "ruler">("none");
  const [magneticSnap, setMagneticSnap] = useState(false);
  const [snapRadius, setSnapRadius] = useState(10);
  const [draftPolygonPoints, setDraftPolygonPoints] = useState<Point2D[]>([]);
  const [manualPolygons, setManualPolygons] = useState<ManualPolygonData[]>([]);
  const [selectedPolygonId, setSelectedPolygonId] = useState<string | null>(null);
  const [manualMeasurements, setManualMeasurements] = useState<ManualMeasurement[]>([]);

  // AI StarDist & WSI Tiling state
  const [tileWidth, setTileWidth] = useState(512);
  const [tileHeight, setTileHeight] = useState(512);
  const [tileOverlap, setTileOverlap] = useState(64);
  const [plannedTiles, setPlannedTiles] = useState<
    Array<{ tile_x: number; tile_y: number; x: number; y: number; width: number; height: number }>
  >([]);
  const [sdProbThresh, setSdProbThresh] = useState(0.5);
  const [sdNmsThresh, setSdNmsThresh] = useState(0.4);
  const [sdPolygons, setSdPolygons] = useState<
    Array<{ id: number; center_x: number; center_y: number; prob: number; vertices: Point2D[] }>
  >([]);

  // Shared Analysis / Overlay / Export state
  const [isProcessing, setIsProcessing] = useState(false);
  const [analysis, setAnalysis] = useState<SegAnalysisResponse | null>(null);
  const [overlayDataUrl, setOverlayDataUrl] = useState<string | null>(null);
  const [overlayMode, setOverlayMode] = useState<OverlayMode>("fill_outline");
  const [maskOpacity, setMaskOpacity] = useState(0.75);
  const [isPeekingOriginal, setIsPeekingOriginal] = useState(false);
  const [highlightLabel, setHighlightLabel] = useState<number | null>(null);
  const [exportFormat, setExportFormat] = useState<SegExportFormat>("csv");
  const [isExporting, setIsExporting] = useState(false);
  const [isSendingRois, setIsSendingRois] = useState(false);

  // Projects integration
  const [projectsReady, setProjectsReady] = useState(false);
  const [savedProjects, setSavedProjects] = useState<SegmentationProjectSummary[]>([]);
  const [showProjectsModal, setShowProjectsModal] = useState(false);

  useEffect(() => {
    invoke<ScaleCalibrationInfo>("get_current_calibration")
      .then(setCalibration)
      .catch(() => { });

    invoke<string>("get_segmentation_data_path")
      .then((p) => invoke("init_segmentation_projects", { dataPath: p }))
      .then(() => {
        setProjectsReady(true);
        return invoke<SegmentationProjectSummary[]>("list_segmentation_projects");
      })
      .then(setSavedProjects)
      .catch(() => { });
  }, []);

  // Recompute grid lines whenever grid settings or image dimensions change
  useEffect(() => {
    if (!imageInfo || !gridSettings.is_enabled) {
      setGridData(null);
      return;
    }
    invoke<GridData>("get_calibration_grid_data", {
      settings: gridSettings,
      imageWidth: imageInfo.width,
      imageHeight: imageInfo.height,
    })
      .then(setGridData)
      .catch(() => { });
  }, [imageInfo, gridSettings]);

  const applyResponse = useCallback((res: SegAnalysisResponse) => {
    setAnalysis(res);
    setOverlayDataUrl(res.overlay_data_url);
    setHighlightLabel(null);
  }, []);

  const loadImageByPath = useCallback(
    async (path: string) => {
      setError(null);
      setIsLoadingImage(true);
      try {
        const info = await invoke<SegImageInfo>("seg_load_image", {
          imagePath: path,
          maxPreviewDim: 4096,
        });
        setImageInfo(info);
        setAnalysis(null);
        setOverlayDataUrl(null);
        setHighlightLabel(null);
        setSmartSeeds([]);
        setScaleLine(null);
        setDraftPolygonPoints([]);
        setManualPolygons([]);
        setManualMeasurements([]);
        setLastSample(null);

        if (info.is_calibrated && info.mpp_x > 0) {
          setCalibration({
            pixels_per_unit: 1 / info.mpp_x,
            unit_name: "um",
          });
        } else if (appSettings.default_um_per_px > 0) {
          const fallbackScale = {
            pixels_per_unit: 1 / appSettings.default_um_per_px,
            unit_name: "um",
          };
          setCalibration(fallbackScale);
          invoke("calibrate_scale", {
            pixelsPerUnit: fallbackScale.pixels_per_unit,
            unitName: "um",
          }).catch(() => {});
        } else {
          const curCal = await invoke<ScaleCalibrationInfo>("get_current_calibration").catch(
            () => ({ pixels_per_unit: 1, unit_name: "px" })
          );
          setCalibration(curCal);
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        setError(`Failed to load image: ${msg}`);
        notif.error(`Failed to load image: ${msg}`);
      } finally {
        setIsLoadingImage(false);
      }
    },
    [notif]
  );

  const activeCaseContext = useCaseContextStore((s) => s.activeContext);
  const lastLoadedCaseImageRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      activeCaseContext?.imagePath &&
      lastLoadedCaseImageRef.current !== activeCaseContext.imagePath
    ) {
      lastLoadedCaseImageRef.current = activeCaseContext.imagePath;
      loadImageByPath(activeCaseContext.imagePath);
    }
  }, [activeCaseContext?.imagePath, loadImageByPath]);

  // Tauri Drag & Drop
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
      setError(null);
      const selected = await open({
        multiple: false,
        filters: [{ name: "Pathology & Standard Images", extensions: SUPPORTED_EXTENSIONS }],
      });
      if (selected && typeof selected === "string") {
        await loadImageByPath(selected);
      }
    } catch (e) {
      setError(`Failed to open file: ${e}`);
    }
  };

  // Re-render overlay PNG when highlight or overlay mode changes
  useEffect(() => {
    if (!analysis || overlayMode === "hidden") return;
    invoke<string>("seg_render_overlay", {
      highlightLabel,
      overlayMode,
    })
      .then(setOverlayDataUrl)
      .catch(() => { });
  }, [highlightLabel, overlayMode]);

  // Live preview for Manual Threshold sliders
  useEffect(() => {
    if (!imageInfo || !livePreview || activeTab !== "threshold" || thresholdSubTab !== "manual") {
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await invoke<SegAnalysisResponse>("seg_apply_manual_threshold", {
          hsvRanges,
          isGrayscaleMode,
          grayscaleMin,
          grayscaleMax,
          invert: invertMask,
          minObjectSize,
          overlayMode,
          pushHistory: false,
        });
        if (!cancelled) applyResponse(res);
      } catch { }
    }, 90);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    imageInfo,
    livePreview,
    activeTab,
    thresholdSubTab,
    hsvRanges,
    isGrayscaleMode,
    grayscaleMin,
    grayscaleMax,
    invertMask,
    minObjectSize,
    overlayMode,
    applyResponse,
  ]);

  // ===================== ACTION HANDLERS =====================

  const handleAutoThreshold = async () => {
    if (!imageInfo) {
      setError("Load an image first");
      return;
    }
    setIsProcessing(true);
    setError(null);
    try {
      const res = await invoke<SegAnalysisResponse>("seg_apply_auto_threshold", {
        method: autoMethod,
        invert: invertMask,
        minObjectSize,
        overlayMode,
      });
      applyResponse(res);
      notif.success(`Auto (${autoMethod}): ${res.results.length} objects found`);
    } catch (e) {
      setError(`Auto threshold failed: ${e}`);
      notif.error(`Auto threshold failed: ${e}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleManualThreshold = async () => {
    if (!imageInfo) {
      setError("Load an image first");
      return;
    }
    setIsProcessing(true);
    setError(null);
    try {
      const res = await invoke<SegAnalysisResponse>("seg_apply_manual_threshold", {
        hsvRanges,
        isGrayscaleMode,
        grayscaleMin,
        grayscaleMax,
        invert: invertMask,
        minObjectSize,
        overlayMode,
        pushHistory: true,
      });
      applyResponse(res);
      notif.success(`Threshold complete: ${res.results.length} objects`);
    } catch (e) {
      setError(`Threshold failed: ${e}`);
      notif.error(`Threshold failed: ${e}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleMorphology = async (operation: string) => {
    if (!imageInfo) return;
    setIsProcessing(true);
    setError(null);
    try {
      const res = await invoke<SegAnalysisResponse>("seg_apply_morphology", {
        operation,
        minObjectSize,
        seedDistance: watershedSeedDist,
        overlayMode,
      });
      applyResponse(res);
      notif.success(`${operation}: ${res.results.length} objects`);
    } catch (e) {
      setError(`Operation failed: ${e}`);
      notif.error(`Operation failed: ${e}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleUndo = async () => {
    try {
      const res = await invoke<SegAnalysisResponse>("seg_undo_mask", {
        minObjectSize,
        overlayMode,
      });
      applyResponse(res);
    } catch (e) {
      notif.error(`Undo failed: ${e}`);
    }
  };

  const handleRedo = async () => {
    try {
      const res = await invoke<SegAnalysisResponse>("seg_redo_mask", {
        minObjectSize,
        overlayMode,
      });
      applyResponse(res);
    } catch (e) {
      notif.error(`Redo failed: ${e}`);
    }
  };

  const handleEyedropperSample = async (x: number, y: number) => {
    try {
      const sample = await invoke<SegSampleInfo>("seg_sample_hsv_at", { x, y, radius: 2 });
      setLastSample(sample);
      setHsvRanges(sample.suggested_hsv);
      setIsGrayscaleMode(false);
      setEyedropperActive(false);
      notif.success(`Sampled HSV (${sample.h}, ${sample.s}, ${sample.v}) at (${x}, ${y})`);
    } catch (e) {
      notif.error(`Eyedropper failed: ${e}`);
    }
  };

  const handlePickObjectAt = async (x: number, y: number) => {
    if (!analysis) return;
    try {
      const lbl = await invoke<number | null>("seg_pick_object_at", { x, y });
      setHighlightLabel(lbl);
    } catch { }
  };

  const handleRemoveObject = async (label: number) => {
    try {
      const res = await invoke<SegAnalysisResponse>("seg_remove_object", {
        label,
        minObjectSize,
        overlayMode,
      });
      applyResponse(res);
    } catch (e) {
      notif.error(`Remove object failed: ${e}`);
    }
  };

  // Smart AI Handlers
  const runSmartSeeds = useCallback(
    async (seeds: SmartSeed[]) => {
      if (!imageInfo || seeds.length === 0) return;
      setIsProcessing(true);
      try {
        const res = await invoke<SegAnalysisResponse>("seg_smart_segment", {
          mode: "point",
          seeds,
          boxRect: null,
          tolerance: smartTolerance,
          smooth: smartSmooth,
          minObjectSize,
          overlayMode,
        });
        applyResponse(res);
      } catch (e) {
        setError(`Smart segmentation failed: ${e}`);
      } finally {
        setIsProcessing(false);
      }
    },
    [imageInfo, smartTolerance, smartSmooth, minObjectSize, overlayMode, applyResponse]
  );

  const handleAddSmartSeed = (seed: SmartSeed) => {
    const next = [...smartSeeds, seed];
    setSmartSeeds(next);
    runSmartSeeds(next);
  };

  const handleSmartBoxComplete = async (rect: {
    x: number;
    y: number;
    width: number;
    height: number;
  }) => {
    if (!imageInfo) return;
    setIsProcessing(true);
    try {
      const res = await invoke<SegAnalysisResponse>("seg_smart_segment", {
        mode: "box",
        seeds: [],
        boxRect: rect,
        tolerance: smartTolerance,
        smooth: smartSmooth,
        minObjectSize,
        overlayMode,
      });
      applyResponse(res);
      notif.success(`Box segmented: ${res.results.length} object(s)`);
    } catch (e) {
      setError(`Box segmentation failed: ${e}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleClearMask = async () => {
    await invoke("seg_clear_mask").catch(() => { });
    setSmartSeeds([]);
    setAnalysis(null);
    setOverlayDataUrl(null);
    setHighlightLabel(null);
  };

  // Manual Polygon & Ruler Handlers
  const handleAddPolygonVertex = async (pt: Point2D) => {
    let finalPt = pt;
    if (magneticSnap && imageInfo) {
      try {
        finalPt = await invoke<Point2D>("seg_find_edge_near_cached", {
          centerX: pt.x,
          centerY: pt.y,
          radius: snapRadius,
        });
      } catch { }
    }
    setDraftPolygonPoints((prev) => [...prev, finalPt]);
  };

  const handleClosePolygon = async () => {
    if (draftPolygonPoints.length < 3) return;
    try {
      const areaStr = await invoke<string>("calculate_polygon_area", {
        points: draftPolygonPoints,
      });
      const poly: ManualPolygonData = {
        id: `${Date.now()}`,
        name: `Region ${manualPolygons.length + 1}`,
        points: draftPolygonPoints,
        calculated_area_with_unit: areaStr,
      };
      setManualPolygons((prev) => [...prev, poly]);
      setSelectedPolygonId(poly.id);
      setDraftPolygonPoints([]);
      notif.success(`Added ${poly.name} (${areaStr})`);
    } catch (e) {
      notif.error(`Failed to compute polygon area: ${e}`);
    }
  };

  const handleRulerComplete = async (start: Point2D, end: Point2D) => {
    try {
      const distText = await invoke<string>("calculate_measurement_distance", {
        startX: start.x,
        startY: start.y,
        endX: end.x,
        endY: end.y,
      });
      setManualMeasurements((prev) => [
        ...prev,
        { id: `${Date.now()}`, start, end, distanceText: distText },
      ]);
      notif.success(`Distance: ${distText}`);
    } catch (e) {
      notif.error(`Measurement failed: ${e}`);
    }
  };

  // Export & ROI Handlers
  const handleExport = async () => {
    if (!imageInfo || !analysis) return;
    const extMap: Record<SegExportFormat, string> = {
      csv: "csv",
      json: "json",
      geojson: "geojson",
      overlay_png: "png",
      binary_mask_png: "png",
      labeled_mask_png: "png",
    };
    const ext = extMap[exportFormat];
    const baseName =
      imageInfo.file_path.split("\\").pop()?.split("/").pop()?.replace(/\.[^/.]+$/, "") ||
      "segmentation";

    try {
      const targetPath = await save({
        defaultPath: defaultExportPath(appSettings.reports_dir, `${baseName}_${exportFormat}.${ext}`),
        filters: [{ name: exportFormat.toUpperCase(), extensions: [ext] }],
      });
      if (!targetPath) return;

      setIsExporting(true);
      await invoke("seg_export_results", {
        format: exportFormat,
        savePath: targetPath,
        imageName: baseName,
        overlayMode,
      });
      notif.success(`Exported ${exportFormat.toUpperCase()} successfully`);
    } catch (e) {
      notif.error(`Export failed: ${e}`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleSendToRois = async (modeOverride?: string) => {
    setIsSendingRois(true);
    try {
      const mode = modeOverride || activeTab;
      const count = await invoke<number>("seg_send_to_rois", {
        mode,
        manualPolygons:
          mode === "manual"
            ? manualPolygons.map((p) => ({
              name: p.name,
              points: p.points,
              area_text: p.calculated_area_with_unit,
            }))
            : null,
        slideId: null,
      });
      notif.success(`Sent ${count} ROI(s) to ROI Manager`);
      if (activeCaseContext?.caseId && count > 0) {
        invoke("case_link_roi_ref", {
          caseId: activeCaseContext.caseId,
          slideId: activeCaseContext.slideId || "unassigned",
          roiId: `seg-${Date.now()}`,
          label: `${count} ${mode} segmentation ROI(s)`,
          sourceModule: "Segmentation",
        }).catch(() => {});
      }
    } catch (e) {
      notif.error(`Failed to send to ROI Manager: ${e}`);
    } finally {
      setIsSendingRois(false);
    }
  };

  const handleSaveProject = async () => {
    if (!imageInfo || !projectsReady) return;
    try {
      const proj: any = await invoke("create_segmentation_project", {
        imagePath: imageInfo.file_path,
      });
      if (analysis) {
        proj.threshold_results = {
          results: analysis.results,
          binary_mask: [],
          labeled_mask: [],
          width: analysis.width,
          height: analysis.height,
        };
      }
      if (manualPolygons.length > 0) {
        proj.manual_polygons = manualPolygons.map((p) => ({
          name: p.name,
          points: p.points,
          calculated_area_with_unit: p.calculated_area_with_unit,
        }));
      }
      proj.display_data = {
        mode: activeTab,
        object_count: analysis?.results.length ?? manualPolygons.length,
        summary: `${analysis?.results.length ?? manualPolygons.length} objects`,
        processing_duration_ms: Math.round(analysis?.processing_time_ms ?? 0),
      };
      await invoke("save_segmentation_project", { project: proj });
      const list = await invoke<SegmentationProjectSummary[]>("list_segmentation_projects");
      setSavedProjects(list);
      notif.success(`Project "${proj.name}" saved`);
    } catch (e) {
      notif.error(`Project save failed: ${e}`);
    }
  };

  const tabs: { id: ActiveSegTab; label: string; icon: React.ReactNode }[] = [
    { id: "scale", label: "Scale", icon: <Ruler size={16} /> },
    { id: "threshold", label: "Threshold", icon: <SlidersHorizontal size={16} /> },
    { id: "smart", label: "Smart AI", icon: <Brain size={16} /> },
    { id: "manual", label: "Manual", icon: <PenTool size={16} /> },
    { id: "ai", label: "StarDist & WSI Tiles", icon: <Layers size={16} /> },
  ];

  const fileName = imageInfo
    ? imageInfo.file_path.split("\\").pop()?.split("/").pop()
    : null;

  return (
    <div className="flex h-full gap-3 p-3">
      {/* Vertical Mode Navigation */}
      <div className="w-[52px] shrink-0 glass-panel flex flex-col items-center py-3 gap-1">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => {
              setActiveTab(tab.id);
              setEyedropperActive(false);
              setIsDrawingScaleLine(false);
              if (tab.id !== "manual") setManualTool("none");
            }}
            title={tab.label}
            className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-200 ${activeTab === tab.id
              ? "bg-[rgba(91,168,245,0.16)] text-[#5BA8F5] shadow-[0_0_16px_rgba(91,168,245,0.2)]"
              : "text-[var(--text-4)] hover:text-[var(--text-2)] hover:bg-white/[0.05]"
              }`}
          >
            {tab.icon}
          </button>
        ))}

        <div className="mt-auto flex flex-col gap-1">
          <button
            onClick={handleSaveProject}
            disabled={!imageInfo || !projectsReady}
            title="Save Segmentation Project"
            className="w-10 h-10 rounded-xl flex items-center justify-center text-[var(--text-4)] hover:text-[#5BA8F5] hover:bg-white/[0.05] disabled:opacity-35"
          >
            <Save size={15} />
          </button>
          <button
            onClick={() => setShowProjectsModal((v) => !v)}
            disabled={!projectsReady}
            title={`Saved Projects (${savedProjects.length})`}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-[var(--text-4)] hover:text-[#5BA8F5] hover:bg-white/[0.05] disabled:opacity-35"
          >
            <FolderOpen size={15} />
          </button>
        </div>
      </div>

      {/* Left Sidebar Controls */}
      <div className="w-[272px] shrink-0 glass-panel p-3.5 flex flex-col gap-3 overflow-y-auto">
        <div className="flex items-center justify-between">
          <div>
            <h2 style={{ color: "var(--text-1)" }} className="text-[13px] font-bold tracking-wider uppercase">
              Segmentation
            </h2>
            <p style={{ color: "var(--text-4)" }} className="text-[10.5px] mt-0.5">
              {tabs.find((t) => t.id === activeTab)?.label} Mode
            </p>
          </div>
          {analysis && (
            <div className="flex items-center gap-1">
              <button
                onClick={handleUndo}
                disabled={!analysis.can_undo}
                className="p-1.5 rounded-lg hover:bg-white/10 disabled:opacity-30"
                style={{ color: "var(--text-2)" }}
                title="Undo Mask Step"
              >
                <Undo2 size={13} />
              </button>
              <button
                onClick={handleRedo}
                disabled={!analysis.can_redo}
                className="p-1.5 rounded-lg hover:bg-white/10 disabled:opacity-30"
                style={{ color: "var(--text-2)" }}
                title="Redo Mask Step"
              >
                <Redo2 size={13} />
              </button>
            </div>
          )}
        </div>

        {/* Image Card */}
        <div className="glass-card p-2.5">
          <div className="flex items-center gap-2.5">
            {imageInfo ? (
              <img
                src={imageInfo.preview_data_url}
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
                {isLoadingImage ? "Loading..." : fileName || "No image"}
              </p>
              <p style={{ color: "var(--text-4)" }} className="text-[9px] truncate tabular-nums">
                {imageInfo
                  ? `${imageInfo.width}×${imageInfo.height} • ${imageInfo.format}`
                  : "Drop or select image"}
              </p>
              <button
                onClick={handleSelectImage}
                className="mt-1 text-[9px] font-semibold px-2 py-0.5 rounded flex items-center gap-1"
                style={{
                  color: "#5BA8F5",
                  background: "rgba(91,168,245,0.12)",
                  border: "1px solid rgba(91,168,245,0.28)",
                }}
              >
                <Upload size={9} /> {imageInfo ? "Change" : "Select Image"}
              </button>
            </div>
          </div>
        </div>

        {showProjectsModal && savedProjects.length > 0 && (
          <div
            className="p-2 rounded-xl space-y-1 max-h-36 overflow-y-auto"
            style={{ background: "var(--bg-2)", border: "1px solid var(--border-2)" }}
          >
            <span className="text-[9px] uppercase font-bold block" style={{ color: "var(--text-4)" }}>
              Saved Projects
            </span>
            {savedProjects.map((p) => (
              <button
                key={p.id}
                onClick={async () => {
                  await loadImageByPath(p.source_image_path);
                  setShowProjectsModal(false);
                }}
                className="w-full text-left p-1.5 rounded-lg hover:bg-white/10 text-[10px]"
              >
                <div className="font-semibold truncate" style={{ color: "var(--text-1)" }}>
                  {p.name}
                </div>
                <div className="text-[9px]" style={{ color: "var(--text-4)" }}>
                  {p.display_data.mode} • {p.display_data.summary}
                </div>
              </button>
            ))}
          </div>
        )}

        <div className="h-[1px]" style={{ background: "var(--border-2)" }} />

        {/* ===================== SCALE CONTROLS ===================== */}
        {activeTab === "scale" && (
          <ScaleTabPanel
            imageInfo={imageInfo}
            calibration={calibration}
            isDrawingScaleLine={isDrawingScaleLine}
            scaleLine={scaleLine}
            gridSettings={gridSettings}
            onToggleDrawScaleLine={() => setIsDrawingScaleLine((v) => !v)}
            onUpdateGridSettings={(next) => {
              setGridSettings(next);
              invoke("update_grid_settings", { settings: next }).catch(() => { });
            }}
            onSaveScale={async (knownValue, unit) => {
              const p1 = scaleLine?.start || { x: 0, y: 0 };
              const p2 = scaleLine?.end || { x: 100, y: 0 };
              const cal = await invoke<ScaleCalibrationInfo>("calculate_scale_calibration", {
                startX: p1.x,
                startY: p1.y,
                endX: p2.x,
                endY: p2.y,
                knownValue,
                unit,
              });
              setCalibration(cal);
              setIsDrawingScaleLine(false);
              notif.success(`Calibrated: ${cal.pixels_per_unit.toFixed(2)} px/${cal.unit_name}`);
            }}
          />
        )}

        {/* ===================== THRESHOLD CONTROLS ===================== */}
        {activeTab === "threshold" && (
          <>
            {imageInfo && (
              <HistogramChart
                histogram={imageInfo.histogram}
                thresholdMarker={
                  thresholdSubTab === "auto"
                    ? (analysis?.computed_threshold ?? null)
                    : isGrayscaleMode
                      ? grayscaleMax
                      : null
                }
              />
            )}

            <div className="flex gap-1 p-0.5 rounded-xl" style={{ background: "var(--bg-1)" }}>
              {(["auto", "manual", "morphology"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => {
                    setThresholdSubTab(t);
                    setEyedropperActive(false);
                  }}
                  className={`flex-1 py-1.5 rounded-lg text-[10px] font-semibold transition-all capitalize ${thresholdSubTab === t
                    ? "bg-[rgba(91,168,245,0.16)] text-[#5BA8F5]"
                    : "text-[var(--text-4)] hover:text-[var(--text-2)]"
                    }`}
                >
                  {t}
                </button>
              ))}
            </div>

            {thresholdSubTab === "auto" && (
              <div className="space-y-2.5">
                <select
                  value={autoMethod}
                  onChange={(e) => setAutoMethod(e.target.value as "Otsu" | "Mean" | "Li")}
                  className="glass-input text-[11px] w-full"
                >
                  <option value="Otsu">Otsu (Bimodal)</option>
                  <option value="Mean">Mean</option>
                  <option value="Li">Li (Cross-Entropy)</option>
                </select>

                <label className="flex items-center justify-between glass-card px-2.5 py-2 cursor-pointer">
                  <span className="text-[10.5px]" style={{ color: "var(--text-2)" }}>
                    Invert (Bright on Dark)
                  </span>
                  <input
                    type="checkbox"
                    checked={invertMask}
                    onChange={(e) => setInvertMask(e.target.checked)}
                    className="accent-[#5BA8F5]"
                  />
                </label>

                <div>
                  <label style={{ color: "var(--text-4)" }} className="text-[9px] uppercase mb-1 block">
                    Min Object Size (px)
                  </label>
                  <input
                    type="number"
                    value={minObjectSize}
                    min={1}
                    onChange={(e) => setMinObjectSize(Math.max(1, parseInt(e.target.value) || 1))}
                    className="glass-input text-[11px] w-full"
                  />
                </div>

                <button
                  onClick={handleAutoThreshold}
                  disabled={!imageInfo || isProcessing}
                  className="btn-accent flex items-center justify-center gap-2 text-[11px] py-2.5 w-full"
                >
                  {isProcessing ? (
                    <>
                      <div className="spinner" /> Processing...
                    </>
                  ) : (
                    <>
                      <Play size={13} fill="currentColor" /> Apply Auto Threshold
                    </>
                  )}
                </button>
              </div>
            )}

            {thresholdSubTab === "manual" && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isGrayscaleMode}
                      onChange={(e) => setIsGrayscaleMode(e.target.checked)}
                      className="accent-[#5BA8F5]"
                    />
                    <span style={{ color: "var(--text-2)" }} className="text-[10.5px]">
                      Grayscale
                    </span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={livePreview}
                      onChange={(e) => setLivePreview(e.target.checked)}
                      className="accent-[#20C997]"
                    />
                    <span style={{ color: "var(--text-2)" }} className="text-[10.5px]">
                      Live
                    </span>
                  </label>
                  <button
                    onClick={() => setEyedropperActive((v) => !v)}
                    disabled={!imageInfo}
                    className="px-2 py-1 rounded-md text-[10px] font-semibold flex items-center gap-1 transition-all"
                    style={{
                      background: eyedropperActive ? "#5BA8F5" : "var(--bg-2)",
                      color: eyedropperActive ? "#080D18" : "var(--text-2)",
                    }}
                    title="Click on tissue to sample HSV color"
                  >
                    <Pipette size={11} /> Pick
                  </button>
                </div>

                {lastSample && (
                  <div className="flex items-center gap-2 text-[9.5px] px-2 py-1 rounded-lg" style={{ background: "var(--bg-2)" }}>
                    <span
                      className="w-3.5 h-3.5 rounded border border-white/20 shrink-0"
                      style={{ background: `rgb(${lastSample.r},${lastSample.g},${lastSample.b})` }}
                    />
                    <span style={{ color: "var(--text-3)" }}>
                      HSV: {lastSample.h}, {lastSample.s}, {lastSample.v}
                    </span>
                  </div>
                )}

                {!isGrayscaleMode ? (
                  (["h", "s", "v"] as const).map((ch) => {
                    const max = ch === "h" ? 179 : 255;
                    const minVal = hsvRanges[`${ch}_min` as keyof HsvRanges];
                    const maxVal = hsvRanges[`${ch}_max` as keyof HsvRanges];
                    return (
                      <div key={ch} className="space-y-1">
                        <div className="flex justify-between">
                          <span style={{ color: "var(--text-4)" }} className="text-[9px] uppercase">
                            {ch === "h" ? "Hue" : ch === "s" ? "Saturation" : "Value"}
                          </span>
                          <span style={{ color: "#5BA8F5" }} className="text-[10px] tabular-nums">
                            {minVal} – {maxVal}
                          </span>
                        </div>
                        <div className="flex gap-1.5">
                          <input
                            type="range"
                            min={0}
                            max={max}
                            value={minVal}
                            onChange={(e) =>
                              setHsvRanges({ ...hsvRanges, [`${ch}_min`]: Number(e.target.value) })
                            }
                            className="flex-1"
                          />
                          <input
                            type="range"
                            min={0}
                            max={max}
                            value={maxVal}
                            onChange={(e) =>
                              setHsvRanges({ ...hsvRanges, [`${ch}_max`]: Number(e.target.value) })
                            }
                            className="flex-1"
                          />
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="space-y-1">
                    <div className="flex justify-between">
                      <span style={{ color: "var(--text-4)" }} className="text-[9px] uppercase">
                        Grayscale Range
                      </span>
                      <span style={{ color: "#5BA8F5" }} className="text-[10px] tabular-nums">
                        {grayscaleMin} – {grayscaleMax}
                      </span>
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        type="range"
                        min={0}
                        max={255}
                        value={grayscaleMin}
                        onChange={(e) => setGrayscaleMin(Number(e.target.value))}
                        className="flex-1"
                      />
                      <input
                        type="range"
                        min={0}
                        max={255}
                        value={grayscaleMax}
                        onChange={(e) => setGrayscaleMax(Number(e.target.value))}
                        className="flex-1"
                      />
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <div className="flex-1">
                    <label style={{ color: "var(--text-4)" }} className="text-[9px] uppercase mb-1 block">
                      Min Size (px)
                    </label>
                    <input
                      type="number"
                      value={minObjectSize}
                      min={1}
                      onChange={(e) => setMinObjectSize(Math.max(1, parseInt(e.target.value) || 1))}
                      className="glass-input text-[10.5px] w-full"
                    />
                  </div>
                  <label className="flex items-center gap-1.5 pt-4 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={invertMask}
                      onChange={(e) => setInvertMask(e.target.checked)}
                      className="accent-[#5BA8F5]"
                    />
                    <span className="text-[10px]" style={{ color: "var(--text-2)" }}>
                      Invert
                    </span>
                  </label>
                </div>

                <button
                  onClick={handleManualThreshold}
                  disabled={!imageInfo || isProcessing}
                  className="btn-accent flex items-center justify-center gap-2 text-[11px] py-2.5 w-full"
                >
                  <Play size={13} fill="currentColor" /> Apply & Analyze
                </button>
              </div>
            )}

            {thresholdSubTab === "morphology" && (
              <div className="space-y-2">
                <p style={{ color: "var(--text-4)" }} className="text-[10px]">
                  Refine active binary mask
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    { op: "Erode", label: "Erode" },
                    { op: "Dilate", label: "Dilate" },
                    { op: "Open", label: "Open" },
                    { op: "Close", label: "Close" },
                    { op: "FillHoles", label: "Fill Holes" },
                    { op: "ClearBorder", label: "Clear Border" },
                  ].map(({ op, label }) => (
                    <button
                      key={op}
                      onClick={() => handleMorphology(op)}
                      disabled={!analysis || isProcessing}
                      className="btn-glass flex items-center justify-center gap-1.5 text-[10.5px] py-1.5"
                    >
                      <Scissors size={11} />
                      {label}
                    </button>
                  ))}
                </div>

                <div className="h-[1px] my-1" style={{ background: "var(--border-2)" }} />

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[9.5px] uppercase" style={{ color: "var(--text-4)" }}>
                      Watershed Seed Dist
                    </span>
                    <span className="text-[10px] font-bold text-[#5BA8F5]">{watershedSeedDist} px</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={25}
                    value={watershedSeedDist}
                    onChange={(e) => setWatershedSeedDist(Number(e.target.value))}
                  />
                  <button
                    onClick={() => handleMorphology("WatershedSplit")}
                    disabled={!analysis || isProcessing}
                    className="btn-accent flex items-center justify-center gap-2 text-[11px] py-2 w-full"
                  >
                    <Split size={13} /> Watershed Split Clumps
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {/* ===================== SMART AI CONTROLS ===================== */}
        {activeTab === "smart" && (
          <div className="space-y-3">
            <div>
              <span style={{ color: "var(--text-4)" }} className="text-[10px] font-semibold tracking-widest uppercase mb-1.5 block">
                Interaction Mode
              </span>
              <div className="flex gap-1 p-0.5 rounded-xl" style={{ background: "var(--bg-1)" }}>
                {[
                  { mode: "point" as const, label: "Point Seeds", icon: <Crosshair size={12} /> },
                  { mode: "box" as const, label: "Box Region", icon: <Square size={12} /> },
                ].map(({ mode, label, icon }) => (
                  <button
                    key={mode}
                    onClick={() => setSmartMode(mode)}
                    className={`flex-1 py-1.5 rounded-lg text-[10px] font-semibold flex items-center justify-center gap-1 transition-all ${smartMode === mode
                      ? "bg-[rgba(91,168,245,0.16)] text-[#5BA8F5]"
                      : "text-[var(--text-4)] hover:text-[var(--text-2)]"
                      }`}
                  >
                    {icon} {label}
                  </button>
                ))}
              </div>
              <p className="text-[9.5px] mt-1.5" style={{ color: "var(--text-4)" }}>
                {smartMode === "point"
                  ? "Left-click: add (+) seed • Right-click or Shift+click: exclude (−) seed"
                  : "Drag a box around target structure to segment foreground"}
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <span style={{ color: "var(--text-4)" }} className="text-[9.5px] uppercase">
                  Color Tolerance
                </span>
                <span style={{ color: "#5BA8F5" }} className="text-[10.5px] font-bold">
                  {smartTolerance}
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={85}
                value={smartTolerance}
                onChange={(e) => setSmartTolerance(Number(e.target.value))}
              />
            </div>

            <label className="flex items-center justify-between glass-card px-2.5 py-2 cursor-pointer">
              <span className="text-[10.5px]" style={{ color: "var(--text-2)" }}>
                Smooth Edges (Median)
              </span>
              <input
                type="checkbox"
                checked={smartSmooth}
                onChange={(e) => setSmartSmooth(e.target.checked)}
                className="accent-[#5BA8F5]"
              />
            </label>

            {smartSeeds.length > 0 && (
              <div className="flex gap-1.5">
                <button
                  onClick={() => {
                    const next = smartSeeds.slice(0, -1);
                    setSmartSeeds(next);
                    if (next.length > 0) runSmartSeeds(next);
                    else handleClearMask();
                  }}
                  className="btn-glass flex-1 text-[10px] py-1.5"
                >
                  Undo Seed ({smartSeeds.length})
                </button>
                <button
                  onClick={() => runSmartSeeds(smartSeeds)}
                  className="btn-accent flex-1 text-[10px] py-1.5"
                >
                  Re-run
                </button>
              </div>
            )}

            <button
              onClick={handleClearMask}
              disabled={!analysis && smartSeeds.length === 0}
              className="btn-glass flex items-center justify-center gap-2 text-[11px] py-2 w-full"
            >
              <Trash2 size={12} /> Clear Smart Mask
            </button>
          </div>
        )}

        {/* ===================== MANUAL CONTROLS ===================== */}
        {activeTab === "manual" && (
          <div className="space-y-3">
            <div>
              <span style={{ color: "var(--text-4)" }} className="text-[10px] font-semibold tracking-widest uppercase mb-1.5 block">
                Drawing & Measurement
              </span>
              <div className="space-y-2">
                <button
                  onClick={() => {
                    if (manualTool === "polygon" && draftPolygonPoints.length >= 3) {
                      handleClosePolygon();
                    }
                    setManualTool((t) => (t === "polygon" ? "none" : "polygon"));
                  }}
                  disabled={!imageInfo}
                  className={`${manualTool === "polygon" ? "btn-accent" : "btn-glass"
                    } flex items-center justify-center gap-2 text-[11px] py-2 w-full`}
                >
                  <PenTool size={13} />
                  {manualTool === "polygon"
                    ? draftPolygonPoints.length >= 3
                      ? `Finish Polygon (${draftPolygonPoints.length} pts)`
                      : "Click Canvas (Dbl-click finish)"
                    : "New Polygon"}
                </button>

                <button
                  onClick={() => setManualTool((t) => (t === "ruler" ? "none" : "ruler"))}
                  disabled={!imageInfo}
                  className={`${manualTool === "ruler" ? "btn-accent" : "btn-glass"
                    } flex items-center justify-center gap-2 text-[11px] py-2 w-full`}
                >
                  <Ruler size={13} />
                  {manualTool === "ruler" ? "Drag on Canvas to Measure" : "Measure Distance"}
                </button>

                <div className="flex items-center gap-2 glass-card p-2">
                  <Magnet
                    size={13}
                    style={{ color: magneticSnap ? "#5BA8F5" : "var(--text-4)" }}
                  />
                  <label style={{ color: "var(--text-2)" }} className="text-[10.5px] flex-1">
                    Magnetic Edge Snap (Sobel)
                  </label>
                  <input
                    type="checkbox"
                    checked={magneticSnap}
                    onChange={(e) => setMagneticSnap(e.target.checked)}
                    className="accent-[#5BA8F5]"
                  />
                </div>

                {magneticSnap && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span style={{ color: "var(--text-4)" }} className="text-[9px] uppercase">
                        Snap Radius
                      </span>
                      <span style={{ color: "#5BA8F5" }} className="text-[10px]">
                        {snapRadius} px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={3}
                      max={25}
                      value={snapRadius}
                      onChange={(e) => setSnapRadius(Number(e.target.value))}
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="h-[1px]" style={{ background: "var(--border-2)" }} />

            <div>
              <span style={{ color: "var(--text-4)" }} className="text-[10px] font-semibold tracking-widest uppercase mb-1.5 block">
                Manual Regions ({manualPolygons.length})
              </span>
              <div className="overflow-auto max-h-36 rounded-xl space-y-1">
                {manualPolygons.map((p, i) => (
                  <div
                    key={p.id}
                    className="glass-card p-2 flex items-center gap-2 cursor-pointer"
                    style={{
                      border:
                        selectedPolygonId === p.id
                          ? "1px solid rgba(91,168,245,0.5)"
                          : undefined,
                    }}
                    onClick={() => setSelectedPolygonId(p.id)}
                  >
                    <span style={{ color: "var(--text-4)" }} className="text-[10px] w-4">
                      {i + 1}
                    </span>
                    <span style={{ color: "var(--text-1)" }} className="text-[10.5px] flex-1 truncate">
                      {p.name}
                    </span>
                    <span style={{ color: "#5BA8F5" }} className="text-[9.5px] font-semibold">
                      {p.calculated_area_with_unit}
                    </span>
                  </div>
                ))}
                {manualPolygons.length === 0 && (
                  <p style={{ color: "var(--text-5)" }} className="text-[10px] text-center py-2">
                    No polygons drawn
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <button
                onClick={() => {
                  if (!selectedPolygonId) return;
                  setManualPolygons((prev) => prev.filter((p) => p.id !== selectedPolygonId));
                  setSelectedPolygonId(null);
                }}
                disabled={!selectedPolygonId}
                className="btn-glass flex items-center justify-center gap-2 text-[10.5px] py-1.5 w-full"
              >
                <Trash2 size={12} /> Delete Selected
              </button>
              <button
                onClick={() => handleSendToRois("manual")}
                disabled={manualPolygons.length === 0 || isSendingRois}
                className="btn-glass flex items-center justify-center gap-2 text-[10.5px] py-1.5 w-full"
              >
                <Layers size={12} /> Send Polygons to ROIs
              </button>
              <button
                onClick={async () => {
                  if (manualPolygons.length === 0) return;
                  try {
                    const target = await save({
                      defaultPath: defaultExportPath(appSettings.reports_dir, "manual_polygons.csv"),
                      filters: [{ name: "CSV", extensions: ["csv"] }],
                    });
                    if (!target) return;
                    await invoke("seg_export_manual_csv", {
                      polygons: manualPolygons.map((p) => ({
                        name: p.name,
                        points: p.points,
                        area_text: p.calculated_area_with_unit,
                      })),
                      savePath: target,
                    });
                    notif.success("Manual polygons CSV saved");
                  } catch (e) {
                    notif.error(`Export failed: ${e}`);
                  }
                }}
                disabled={manualPolygons.length === 0}
                className="btn-glass flex items-center justify-center gap-2 text-[10.5px] py-1.5 w-full"
              >
                <Download size={12} /> Export Manual CSV
              </button>
            </div>
          </div>
        )}

        {/* ===================== AI STARDIST & WSI TILING ===================== */}
        {activeTab === "ai" && (
          <div className="space-y-3">
            <div className="glass-card p-2.5 space-y-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#5BA8F5]">
                WSI Tiling Planner
              </span>
              <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                <label>
                  <span style={{ color: "var(--text-4)" }}>Tile W</span>
                  <input
                    type="number"
                    value={tileWidth}
                    onChange={(e) => setTileWidth(Math.max(64, Number(e.target.value)))}
                    className="glass-input w-full text-[11px] mt-0.5"
                  />
                </label>
                <label>
                  <span style={{ color: "var(--text-4)" }}>Tile H</span>
                  <input
                    type="number"
                    value={tileHeight}
                    onChange={(e) => setTileHeight(Math.max(64, Number(e.target.value)))}
                    className="glass-input w-full text-[11px] mt-0.5"
                  />
                </label>
                <label>
                  <span style={{ color: "var(--text-4)" }}>Overlap</span>
                  <input
                    type="number"
                    value={tileOverlap}
                    onChange={(e) => setTileOverlap(Math.max(0, Number(e.target.value)))}
                    className="glass-input w-full text-[11px] mt-0.5"
                  />
                </label>
              </div>
              <button
                onClick={async () => {
                  const w = imageInfo?.width ?? 4096;
                  const h = imageInfo?.height ?? 4096;
                  try {
                    const tiles = await invoke<
                      Array<{ tile_x: number; tile_y: number; x: number; y: number; width: number; height: number }>
                    >("ai_wsi_plan_tiles", {
                      params: {
                        image_width: w,
                        image_height: h,
                        tile_width: tileWidth,
                        tile_height: tileHeight,
                        overlap: tileOverlap,
                      },
                    });
                    setPlannedTiles(tiles);
                    notif.success(`Planned ${tiles.length} overlapping WSI tiles (${w}×${h}).`);
                  } catch (e) {
                    notif.error(`Tile planning failed: ${e}`);
                  }
                }}
                className="btn-glass w-full py-1.5 text-[11px] font-semibold"
              >
                Plan WSI Tiles ({imageInfo ? `${imageInfo.width}×${imageInfo.height}` : "4096×4096"})
              </button>
              {plannedTiles.length > 0 && (
                <div className="max-h-24 overflow-y-auto text-[10px] font-mono p-1.5 rounded bg-black/30 text-[var(--text-3)] space-y-0.5">
                  <div>Total tiles: {plannedTiles.length}</div>
                  {plannedTiles.slice(0, 6).map((t, i) => (
                    <div key={i}>
                      [{t.tile_x},{t.tile_y}] ({t.x},{t.y}) {t.width}×{t.height}
                    </div>
                  ))}
                  {plannedTiles.length > 6 && <div>… +{plannedTiles.length - 6} more</div>}
                </div>
              )}
            </div>

            <div className="glass-card p-2.5 space-y-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#20C997]">
                StarDist Polygonal Nuclei
              </span>
              <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                <label>
                  <span style={{ color: "var(--text-4)" }}>Prob Thr</span>
                  <input
                    type="number"
                    step={0.05}
                    min={0.05}
                    max={0.99}
                    value={sdProbThresh}
                    onChange={(e) => setSdProbThresh(Number(e.target.value))}
                    className="glass-input w-full text-[11px] mt-0.5"
                  />
                </label>
                <label>
                  <span style={{ color: "var(--text-4)" }}>NMS Thr</span>
                  <input
                    type="number"
                    step={0.05}
                    min={0.05}
                    max={0.99}
                    value={sdNmsThresh}
                    onChange={(e) => setSdNmsThresh(Number(e.target.value))}
                    className="glass-input w-full text-[11px] mt-0.5"
                  />
                </label>
              </div>
              <button
                onClick={async () => {
                  try {
                    const sel = await open({
                      multiple: false,
                      filters: [{ name: "StarDist Tensor JSON", extensions: ["json"] }],
                    });
                    if (!sel || typeof sel !== "string") return;
                    const raw = await invoke<string>("read_text_file", { path: sel });
                    const parsed = JSON.parse(raw) as {
                      prob: number[];
                      distances: number[];
                      width: number;
                      height: number;
                      n_rays?: number;
                    };
                    const polys = await invoke<
                      Array<{ id: number; center_x: number; center_y: number; prob: number; vertices: Point2D[] }>
                    >("ai_stardist_decode", {
                      params: {
                        prob: parsed.prob,
                        distances: parsed.distances,
                        width: parsed.width,
                        height: parsed.height,
                        n_rays: parsed.n_rays ?? 32,
                        prob_threshold: sdProbThresh,
                        nms_threshold: sdNmsThresh,
                      },
                    });
                    setSdPolygons(polys);
                    notif.success(`Decoded ${polys.length} StarDist nuclei polygons.`);
                  } catch (e) {
                    notif.error(`StarDist decode failed: ${e}`);
                  }
                }}
                className="btn-accent w-full py-1.5 text-[11px] font-semibold"
              >
                Import & Decode StarDist Tensor (.json)
              </button>
              <button
                onClick={async () => {
                  if (sdPolygons.length === 0) return;
                  try {
                    const pxUm =
                      calibration.unit_name === "um" && calibration.pixels_per_unit > 0
                        ? 1 / calibration.pixels_per_unit
                        : appSettings.default_um_per_px || 0.5;
                    const rois = await invoke<unknown[]>("ai_stardist_to_rois", {
                      params: {
                        polygons: sdPolygons,
                        slide_id: imageInfo?.file_path || "stardist_slide",
                        pixel_size_um: pxUm,
                      },
                    });
                    for (const item of rois) {
                      await invoke("roi_add", { item, calibration: null });
                    }
                    notif.success(`Added ${rois.length} StarDist nuclei to ROI Manager.`);
                  } catch (e) {
                    notif.error(`Convert to ROIs failed: ${e}`);
                  }
                }}
                disabled={sdPolygons.length === 0}
                className="btn-glass w-full py-1.5 text-[11px] disabled:opacity-40"
              >
                Convert {sdPolygons.length} Polygons → ROIs
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Center Viewport + Status Bar */}
      <div className="flex-1 flex flex-col gap-3 min-w-0">
        <SegmentationViewport
          ref={viewportRef}
          imageInfo={imageInfo}
          activeTab={activeTab}
          overlayDataUrl={overlayDataUrl}
          overlayMode={overlayMode}
          maskOpacity={maskOpacity}
          isPeekingOriginal={isPeekingOriginal}
          isProcessing={isProcessing}
          isDragOver={isDragOver}
          error={error}
          calibration={calibration}
          isDrawingScaleLine={isDrawingScaleLine}
          scaleLine={scaleLine}
          gridData={gridData}
          gridEnabled={gridSettings.is_enabled}
          eyedropperActive={eyedropperActive}
          smartInteractionMode={smartMode}
          smartSeeds={smartSeeds}
          manualTool={manualTool}
          draftPolygonPoints={draftPolygonPoints}
          manualPolygons={manualPolygons}
          selectedPolygonId={selectedPolygonId}
          manualMeasurements={manualMeasurements}
          onChangeOverlayMode={setOverlayMode}
          onChangeMaskOpacity={setMaskOpacity}
          onTogglePeekOriginal={setIsPeekingOriginal}
          onPickImage={handleSelectImage}
          onDropFiles={(files) => {
            setIsDragOver(false);
            const f = files[0] as File & { path?: string };
            if (f?.path) loadImageByPath(f.path);
          }}
          onDismissError={() => setError(null)}
          onScaleLineComplete={(start, end) => setScaleLine({ start, end })}
          onEyedropperSample={handleEyedropperSample}
          onPickObjectAt={handlePickObjectAt}
          onAddSmartSeed={handleAddSmartSeed}
          onSmartBoxComplete={handleSmartBoxComplete}
          onAddPolygonVertex={handleAddPolygonVertex}
          onUndoPolygonVertex={() => setDraftPolygonPoints((prev) => prev.slice(0, -1))}
          onClosePolygon={handleClosePolygon}
          onSelectPolygon={setSelectedPolygonId}
          onRulerComplete={handleRulerComplete}
        />

        {analysis && (
          <div className="glass-panel px-4 py-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] animate-slide-up">
            <span style={{ color: "var(--text-3)" }}>
              Time:{" "}
              <span className="font-semibold tabular-nums" style={{ color: "var(--text-1)" }}>
                {analysis.processing_time_ms.toFixed(1)}ms
              </span>
            </span>
            <span style={{ color: "var(--text-5)" }}>|</span>
            <span style={{ color: "var(--text-3)" }}>
              Objects:{" "}
              <span className="font-semibold text-[#5BA8F5] tabular-nums">
                {analysis.results.length}
              </span>
            </span>
            <span style={{ color: "var(--text-5)" }}>|</span>
            <span style={{ color: "var(--text-3)" }}>
              Coverage:{" "}
              <span className="font-semibold text-[#20C997] tabular-nums">
                {analysis.area_fraction_pct.toFixed(2)}%
              </span>
            </span>
            <span style={{ color: "var(--text-5)" }}>|</span>
            <span style={{ color: "var(--text-3)" }}>
              Scale:{" "}
              <span className="font-semibold tabular-nums" style={{ color: "var(--text-1)" }}>
                {calibration.pixels_per_unit.toFixed(2)} px/{calibration.unit_name}
              </span>
            </span>
          </div>
        )}
      </div>

      {/* Right Results Panel */}
      {analysis && (
        <SegmentationResultsPanel
          analysis={analysis}
          highlightLabel={highlightLabel}
          exportFormat={exportFormat}
          isExporting={isExporting}
          isSendingRois={isSendingRois}
          onChangeExportFormat={setExportFormat}
          onSelectObject={(item: ThresholdResultItem) =>
            setHighlightLabel((prev) => (prev === item.label ? null : item.label))
          }
          onZoomToObject={(item: ThresholdResultItem) => {
            setHighlightLabel(item.label);
            viewportRef.current?.zoomToRect(
              item.bounding_x,
              item.bounding_y,
              item.bounding_width,
              item.bounding_height
            );
          }}
          onRemoveObject={handleRemoveObject}
          onExport={handleExport}
          onSendToRois={() => handleSendToRois()}
        />
      )}
    </div>
  );
}

// ===================== SCALE TAB SUBPANEL =====================

function ScaleTabPanel({
  imageInfo,
  calibration,
  isDrawingScaleLine,
  scaleLine,
  gridSettings,
  onToggleDrawScaleLine,
  onUpdateGridSettings,
  onSaveScale,
}: {
  imageInfo: SegImageInfo | null;
  calibration: ScaleCalibrationInfo;
  isDrawingScaleLine: boolean;
  scaleLine: { start: Point2D; end: Point2D } | null;
  gridSettings: CalibrationGridSettings;
  onToggleDrawScaleLine: () => void;
  onUpdateGridSettings: (s: CalibrationGridSettings) => void;
  onSaveScale: (knownValue: number, unit: string) => Promise<void>;
}) {
  const [knownValue, setKnownValue] = useState("100");
  const [unit, setUnit] = useState("um");

  const lineLengthPx = scaleLine
    ? Math.hypot(scaleLine.end.x - scaleLine.start.x, scaleLine.end.y - scaleLine.start.y)
    : null;

  return (
    <>
      <div>
        <span
          style={{ color: "var(--text-4)" }}
          className="text-[10px] font-semibold tracking-widest uppercase mb-2 block"
        >
          Calibration Grid
        </span>
        <div className="space-y-2">
          <div className="flex gap-2">
            <div className="flex-1">
              <label style={{ color: "var(--text-4)" }} className="text-[9px] uppercase mb-1 block">
                Rows
              </label>
              <input
                type="number"
                value={gridSettings.rows}
                min={1}
                max={100}
                onChange={(e) =>
                  onUpdateGridSettings({ ...gridSettings, rows: parseInt(e.target.value) || 10 })
                }
                className="glass-input text-[11px] w-full"
              />
            </div>
            <div className="flex-1">
              <label style={{ color: "var(--text-4)" }} className="text-[9px] uppercase mb-1 block">
                Columns
              </label>
              <input
                type="number"
                value={gridSettings.columns}
                min={1}
                max={100}
                onChange={(e) =>
                  onUpdateGridSettings({ ...gridSettings, columns: parseInt(e.target.value) || 10 })
                }
                className="glass-input text-[11px] w-full"
              />
            </div>
          </div>

          <div className="flex gap-2">
            <div className="flex-1">
              <label style={{ color: "var(--text-4)" }} className="text-[9px] uppercase mb-1 block">
                Marker
              </label>
              <select
                value={gridSettings.marker_type}
                onChange={(e) =>
                  onUpdateGridSettings({ ...gridSettings, marker_type: e.target.value })
                }
                className="glass-input text-[11px] w-full"
              >
                <option value="+">+</option>
                <option value="x">x</option>
                <option value="dot">dot</option>
              </select>
            </div>
            <div className="flex-1">
              <label style={{ color: "var(--text-4)" }} className="text-[9px] uppercase mb-1 block">
                Color
              </label>
              <select
                value={gridSettings.marker_color}
                onChange={(e) =>
                  onUpdateGridSettings({ ...gridSettings, marker_color: e.target.value })
                }
                className="glass-input text-[11px] w-full"
              >
                <option value="Yellow">Yellow</option>
                <option value="Cyan">Cyan</option>
                <option value="Red">Red</option>
                <option value="White">White</option>
              </select>
            </div>
          </div>

          <button
            onClick={() =>
              onUpdateGridSettings({ ...gridSettings, is_enabled: !gridSettings.is_enabled })
            }
            className={`btn-glass flex items-center justify-center gap-2 text-[11px] w-full ${gridSettings.is_enabled ? "text-[#5BA8F5]" : ""
              }`}
          >
            {gridSettings.is_enabled ? <EyeOff size={13} /> : <Eye size={13} />}
            {gridSettings.is_enabled ? "Hide Grid" : "Show Grid"}
          </button>
        </div>
      </div>

      <div className="h-[1px]" style={{ background: "var(--border-2)" }} />

      <div>
        <span
          style={{ color: "var(--text-4)" }}
          className="text-[10px] font-semibold tracking-widest uppercase mb-2 block"
        >
          Interactive Scale Bar
        </span>
        <div className="space-y-2">
          <button
            onClick={onToggleDrawScaleLine}
            disabled={!imageInfo}
            className={`${isDrawingScaleLine ? "btn-accent" : "btn-glass"
              } flex items-center justify-center gap-2 text-[11px] py-2 w-full`}
          >
            <Ruler size={13} />
            {isDrawingScaleLine ? "Drag Line on Image..." : "Draw Reference Line"}
          </button>

          {lineLengthPx !== null && (
            <p className="text-[10px] font-semibold text-[#F5B942] tabular-nums">
              Measured span: {lineLengthPx.toFixed(1)} px
            </p>
          )}

          <div className="flex gap-1.5">
            <input
              type="number"
              value={knownValue}
              placeholder="Known length"
              onChange={(e) => setKnownValue(e.target.value)}
              className="glass-input text-[11px] flex-1"
            />
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              className="glass-input text-[11px] w-20"
            >
              <option value="um">µm</option>
              <option value="mm">mm</option>
              <option value="cm">cm</option>
              <option value="px">px</option>
            </select>
          </div>

          <button
            onClick={() => {
              const v = parseFloat(knownValue);
              if (!isNaN(v) && v > 0) onSaveScale(v, unit);
            }}
            className="btn-accent flex items-center justify-center gap-2 text-[11px] py-2 w-full"
          >
            <Save size={13} />
            Save Scale
          </button>
        </div>
      </div>

      <div className="glass-card p-2.5 mt-auto">
        <div className="flex items-center gap-2">
          <CheckCircle2 size={13} className="text-[#20C997]" />
          <div>
            <p style={{ color: "var(--text-1)" }} className="text-[11px] font-medium">
              Active Calibration
            </p>
            <p style={{ color: "var(--text-4)" }} className="text-[10px] tabular-nums">
              {calibration.pixels_per_unit.toFixed(2)} px/{calibration.unit_name}
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
