import { useState, useRef, useCallback, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { Upload, Scale, Trash2, ArrowUpRight, Sparkles } from "lucide-react";

import { useNotification } from "../../contexts/NotificationContext";
import { useAppSettings } from "../../hooks/useAppSettings";
import { defaultExportPath } from "../../lib/exportPath";
import { useActiveDocumentSync, type DocumentLoadGuard } from "../../hooks/useActiveDocumentSync";
import {
  getSessionValue,
  setSessionValue,
  registerBeforeSessionFlush,
} from "../../lib/workspaceSession";
import {
  Tool,
  BrushType,
  Point,
  Selection,
  Layer,
  ImageAdjustments,
  DEFAULT_ADJUSTMENTS,
  MeasureUnit,
  StainPreset,
  CustomStainVector,
  BlendMode,
  LayerHistoryEntry,
} from "./Editor/Utils/types";
import {
  floodFill as jsFloodFill,
  magicWandSelect,
  getCanvasCoords,
} from "./Editor/Utils/canvasUtils";
import { drawBrushStroke, drawPencilStroke } from "./Editor/Brushes/BrushEngine";
import {
  drawLineShape,
  drawRectShape,
  drawRoundedRectShape,
  drawEllipseShape,
  drawPolygonShape,
  drawCurvePreview,
} from "./Editor/Shapes/ShapeRenderer";
import {
  HistoryManager,
  saveMultiLayerToHistory,
  restoreMultiLayerFromHistory,
} from "./Editor/History/HistoryManager";
import { useCanvasTransform } from "./Editor/Canvas/CanvasManager";
import DrawingCanvas, { DrawingCanvasHandle } from "./Editor/Canvas/DrawingCanvas";
import GridOverlay from "./Editor/Canvas/GridOverlay";
import Rulers from "./Editor/Canvas/Rulers";
import LeftToolbar from "./Editor/Toolbar/LeftToolbar";
import ToolOptionsBar from "./Editor/Toolbar/ToolOptionsBar";
import TopMenuBar from "./Editor/TopBar/TopMenuBar";
import RightBentoPanel from "./Editor/Panels/RightBentoPanel";
import StatusBar from "./Editor/Panels/StatusBar";
import SelectionOverlay from "./Editor/Selection/SelectionOverlay";
import NewCanvasDialog from "./Editor/Dialogs/NewCanvasDialog";
import ResizeDialog from "./Editor/Dialogs/ResizeDialog";
import { buildEditorHtmlReport } from "./Editor/editorHtmlReport";

const SUPPORTED_EXT = ["png", "jpg", "jpeg", "bmp", "gif", "tif", "tiff", "webp"];

interface EditorPrefsSession {
  adjustments: ImageAdjustments;
  tool: Tool;
  primaryColor: string;
  secondaryColor: string;
  penThickness: number;
  eraserThickness: number;
  brushType: BrushType;
  brushHardness: number;
  brushOpacity: number;
  fillColor: string;
  strokeColor: string;
  fontSize: number;
  fontFamily: string;
  fontBold: boolean;
  fontItalic: boolean;
  floodFillTolerance: number;
  roundedRectRadius: number;
  measureUnit: MeasureUnit;
  umPerPx: number;
  stainPreset: StainPreset;
  customStains: CustomStainVector[];
  recordedRois: Array<{
    name: string;
    shape_type: "rectangle" | "point";
    x: number;
    y: number;
    width?: number;
    height?: number;
    color: string;
    notes?: string;
  }>;
  showRulers: boolean;
  showGrid: boolean;
  showStatusBar: boolean;
  showRightPanel: boolean;
}

interface EditorCanvasSession {
  imageLoaded: boolean;
  canvasWidth: number;
  canvasHeight: number;
  layers: Layer[];
  activeLayerId: string;
  layerDataUrls: Record<string, string>;
}

export default function Editor() {
  const notif = useNotification();
  const canvasRef = useRef<DrawingCanvasHandle>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const initialPrefs = useRef(
    getSessionValue<Partial<EditorPrefsSession>>("tab:editor", {})
  ).current;
  const initialCanvas = useRef(
    getSessionValue<Partial<EditorCanvasSession>>("tab:editor_canvas", {})
  ).current;
  const pendingRestoreLayersRef = useRef<Record<string, string> | null>(
    initialCanvas.imageLoaded && initialCanvas.layerDataUrls
      ? initialCanvas.layerDataUrls
      : null
  );

  const [imageLoaded, setImageLoaded] = useState<boolean>(
    () => Boolean(initialCanvas.imageLoaded && initialCanvas.layerDataUrls)
  );
  const [canvasWidth, setCanvasWidth] = useState<number>(() => initialCanvas.canvasWidth ?? 800);
  const [canvasHeight, setCanvasHeight] = useState<number>(
    () => initialCanvas.canvasHeight ?? 600
  );
  const [mousePos, setMousePos] = useState<Point>({ x: 0, y: 0 });
  const pendingImage = useRef<{ base64: string; w: number; h: number; fitOnLoad?: boolean } | null>(null);

  const historyManager = useRef(new HistoryManager(40));
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [historyEntries, setHistoryEntries] = useState<LayerHistoryEntry[]>([]);
  const [navigatorThumb, setNavigatorThumb] = useState("");

  // Multi-layer State
  const [layers, setLayers] = useState<Layer[]>(
    () =>
      initialCanvas.layers && initialCanvas.layers.length > 0
        ? initialCanvas.layers
        : [{ id: "layer-1", name: "Background", visible: true, locked: false, opacity: 100, blendMode: "normal" }]
  );
  const [activeLayerId, setActiveLayerId] = useState<string>(
    () => initialCanvas.activeLayerId ?? "layer-1"
  );
  const [adjustments, setAdjustments] = useState<ImageAdjustments>(
    () => initialPrefs.adjustments ?? DEFAULT_ADJUSTMENTS
  );

  // Tool & Style State
  const [tool, setTool] = useState<Tool>(() => initialPrefs.tool ?? "brush");
  const [primaryColor, setPrimaryColor] = useState<string>(
    () => initialPrefs.primaryColor ?? "#32D5E8"
  );
  const [secondaryColor, setSecondaryColor] = useState<string>(
    () => initialPrefs.secondaryColor ?? "#080D18"
  );
  const [penThickness, setPenThickness] = useState<number>(() => initialPrefs.penThickness ?? 6);
  const [eraserThickness, setEraserThickness] = useState<number>(
    () => initialPrefs.eraserThickness ?? 20
  );
  const [brushType, setBrushType] = useState<BrushType>(
    () => initialPrefs.brushType ?? "default"
  );
  const [brushHardness, setBrushHardness] = useState<number>(
    () => initialPrefs.brushHardness ?? 85
  );
  const [brushOpacity, setBrushOpacity] = useState<number>(
    () => initialPrefs.brushOpacity ?? 100
  );
  const [fillColor, setFillColor] = useState<string>(
    () => initialPrefs.fillColor ?? "transparent"
  );
  const [strokeColor, setStrokeColor] = useState<string>(
    () => initialPrefs.strokeColor ?? "#32D5E8"
  );
  const [fontSize, setFontSize] = useState<number>(() => initialPrefs.fontSize ?? 24);
  const [fontFamily, setFontFamily] = useState<string>(() => initialPrefs.fontFamily ?? "Inter");
  const [fontBold, setFontBold] = useState<boolean>(() => initialPrefs.fontBold ?? false);
  const [fontItalic, setFontItalic] = useState<boolean>(() => initialPrefs.fontItalic ?? false);
  const [floodFillTolerance, setFloodFillTolerance] = useState<number>(
    () => initialPrefs.floodFillTolerance ?? 28
  );
  const [roundedRectRadius, setRoundedRectRadius] = useState<number>(
    () => initialPrefs.roundedRectRadius ?? 10
  );
  const appSettings = useAppSettings((s) => s.settings);
  const [measureUnit, setMeasureUnit] = useState<MeasureUnit>(
    () => initialPrefs.measureUnit ?? "px"
  );
  const [umPerPx, setUmPerPx] = useState<number>(
    () => initialPrefs.umPerPx ?? (appSettings.default_um_per_px || 0.5)
  );
  const [stainPreset, setStainPreset] = useState<StainPreset>(
    () => initialPrefs.stainPreset ?? "he"
  );
  const [customStains, setCustomStains] = useState<CustomStainVector[]>(
    () =>
      initialPrefs.customStains ?? [
        { name: "Stain 1 (Nuclei)", r: 0.644, g: 0.716, b: 0.267 },
        { name: "Stain 2 (Marker)", r: 0.268, g: 0.570, b: 0.776 },
      ]
  );
  const [showCustomStainDialog, setShowCustomStainDialog] = useState(false);

  // Interactive Drawing / Shape / Selection State
  const [isDrawing, setIsDrawing] = useState(false);
  const [startPos, setStartPos] = useState<Point | null>(null);
  const lastPos = useRef<Point | null>(null);
  const lassoPointsRef = useRef<Point[]>([]);
  const [polyPoints, setPolyPoints] = useState<Point[]>([]);
  const [curvePhase, setCurvePhase] = useState<{
    step: 0 | 1;
    start: Point;
    end: Point;
  } | null>(null);
  const cloneSourceRef = useRef<{ src: Point; dstStart: Point } | null>(null);
  const [cloneSourceAnchor, setCloneSourceAnchor] = useState<Point | null>(null);

  const [shiftHeld, setShiftHeld] = useState(false);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [altHeld, setAltHeld] = useState(false);
  const [ctrlHeld, setCtrlHeld] = useState(false);

  const [selection, setSelection] = useState<Selection | null>(null);
  const clipboardRef = useRef<ImageData | null>(null);
  const [hasClipboard, setHasClipboard] = useState(false);

  // Inline Popovers (Text, Pin, Scale Calibration) — replaces window.prompt!
  const [inlineInput, setInlineInput] = useState<{
    kind: "text" | "pin";
    x: number;
    y: number;
    value: string;
  } | null>(null);
  const [showCalibrateDialog, setShowCalibrateDialog] = useState(false);
  const [calibInput, setCalibInput] = useState("0.5");

  // Pathology ROI & Cell Counter Tracking
  const [recordedRois, setRecordedRois] = useState<
    Array<{ name: string; shape_type: "rectangle" | "point"; x: number; y: number; width?: number; height?: number; color: string; notes?: string }>
  >(() => initialPrefs.recordedRois ?? []);
  const cellCountRef = useRef(0);

  // View & Dialogs
  const [showNewDialog, setShowNewDialog] = useState(false);
  const [showResizeDialog, setShowResizeDialog] = useState(false);
  const [showRulers, setShowRulers] = useState<boolean>(() => initialPrefs.showRulers ?? true);
  const [showGrid, setShowGrid] = useState<boolean>(() => initialPrefs.showGrid ?? false);
  const [showStatusBar, setShowStatusBar] = useState<boolean>(
    () => initialPrefs.showStatusBar ?? true
  );
  const [showRightPanel, setShowRightPanel] = useState<boolean>(
    () => initialPrefs.showRightPanel ?? true
  );
  const [viewportSize, setViewportSize] = useState({ width: 800, height: 600 });
  const [gridSize] = useState(25);
  const [isDragOver, setIsDragOver] = useState(false);

  const [systemFonts, setSystemFonts] = useState<string[]>([]);
  const transform = useCanvasTransform();

  useEffect(() => {
    invoke<string[]>("get_system_fonts").then(setSystemFonts).catch(() => {});
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const syncSize = () => {
      setViewportSize({ width: el.clientWidth, height: el.clientHeight });
    };
    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { zoomToFit, zoomTo100 } = transform;

  const fitCanvasToViewport = useCallback(
    (w: number, h: number) => {
      const el = containerRef.current;
      if (!el) return;
      const inset = showRulers ? 20 : 0;
      zoomToFit(w, h, el.clientWidth, el.clientHeight, inset, inset);
    },
    [showRulers, zoomToFit]
  );

  const refreshThumbnails = useCallback(() => {
    if (!canvasRef.current) return;
    const { layerThumbs, compositeThumb } = canvasRef.current.captureThumbnails();
    setNavigatorThumb(compositeThumb);
    setLayers((prev) =>
      prev.map((l) => (layerThumbs[l.id] ? { ...l, thumbnail: layerThumbs[l.id] } : l))
    );
  }, []);

  const updateHistoryState = useCallback(() => {
    setCanUndo(historyManager.current.canUndo());
    setCanRedo(historyManager.current.canRedo());
    setHistoryIndex(historyManager.current.getHistoryIndex());
    setHistoryEntries([...historyManager.current.getEntries()]);
  }, []);

  const snapshotCanvasSession = useCallback(
    (
      overrideLayers?: Layer[],
      overrideActiveId?: string,
      wOverride?: number,
      hOverride?: number
    ) => {
      if (!imageLoaded) {
        setSessionValue<EditorCanvasSession>(
          "tab:editor_canvas",
          {
            imageLoaded: false,
            canvasWidth: wOverride || canvasWidth,
            canvasHeight: hOverride || canvasHeight,
            layers: overrideLayers || layers,
            activeLayerId: overrideActiveId || activeLayerId,
            layerDataUrls: {},
          },
          400
        );
        return;
      }
      if (!canvasRef.current) return;
      const targetLayers = overrideLayers || layers;
      const layerDataUrls: Record<string, string> = {};
      for (const layer of targetLayers) {
        const c = canvasRef.current.getLayerCanvas(layer.id);
        if (c && c.width > 0 && c.height > 0) {
          try {
            layerDataUrls[layer.id] = c.toDataURL("image/png");
          } catch {
            // Ignore tainted/unreadable canvas
          }
        }
      }
      setSessionValue<EditorCanvasSession>(
        "tab:editor_canvas",
        {
          imageLoaded: true,
          canvasWidth: wOverride || canvasWidth,
          canvasHeight: hOverride || canvasHeight,
          layers: targetLayers.map((l) => ({ ...l, thumbnail: undefined })),
          activeLayerId: overrideActiveId || activeLayerId,
          layerDataUrls,
        },
        700
      );
    },
    [imageLoaded, canvasWidth, canvasHeight, layers, activeLayerId]
  );

  // Flush latest Editor canvas pixels before app exit / visibility hide
  useEffect(() => {
    return registerBeforeSessionFlush(() => {
      snapshotCanvasSession();
    });
  }, [snapshotCanvasSession]);

  // Continuously checkpoint Editor preferences & tools
  useEffect(() => {
    setSessionValue<EditorPrefsSession>("tab:editor", {
      adjustments,
      tool,
      primaryColor,
      secondaryColor,
      penThickness,
      eraserThickness,
      brushType,
      brushHardness,
      brushOpacity,
      fillColor,
      strokeColor,
      fontSize,
      fontFamily,
      fontBold,
      fontItalic,
      floodFillTolerance,
      roundedRectRadius,
      measureUnit,
      umPerPx,
      stainPreset,
      customStains,
      recordedRois,
      showRulers,
      showGrid,
      showStatusBar,
      showRightPanel,
    });
  }, [
    adjustments,
    tool,
    primaryColor,
    secondaryColor,
    penThickness,
    eraserThickness,
    brushType,
    brushHardness,
    brushOpacity,
    fillColor,
    strokeColor,
    fontSize,
    fontFamily,
    fontBold,
    fontItalic,
    floodFillTolerance,
    roundedRectRadius,
    measureUnit,
    umPerPx,
    stainPreset,
    customStains,
    recordedRois,
    showRulers,
    showGrid,
    showStatusBar,
    showRightPanel,
  ]);

  // Persist canvas metadata changes (layer visibility, order, rename, opacity, etc.)
  useEffect(() => {
    if (pendingRestoreLayersRef.current) return;
    snapshotCanvasSession();
  }, [layers, activeLayerId, canvasWidth, canvasHeight, imageLoaded, snapshotCanvasSession]);

  const commitToHistory = useCallback(
    (label: string = "Canvas edit", overrideLayers?: Layer[], overrideActiveId?: string, wOverride?: number, hOverride?: number) => {
      if (!canvasRef.current) return;
      const targetLayers = overrideLayers || layers;
      const targetActive = overrideActiveId || activeLayerId;
      saveMultiLayerToHistory(
        targetLayers,
        targetActive,
        wOverride || canvasWidth,
        hOverride || canvasHeight,
        canvasRef.current.getLayerCanvas,
        historyManager.current,
        label
      );
      updateHistoryState();
      requestAnimationFrame(() => refreshThumbnails());
      snapshotCanvasSession(targetLayers, targetActive, wOverride, hOverride);
    },
    [layers, activeLayerId, canvasWidth, canvasHeight, updateHistoryState, refreshThumbnails, snapshotCanvasSession]
  );

  const handleUndo = useCallback(() => {
    const entry = historyManager.current.popForUndo();
    if (!entry || !canvasRef.current) return;
    if (entry.width > 0 && entry.height > 0) {
      setCanvasWidth(entry.width);
      setCanvasHeight(entry.height);
    }
    if (entry.layerMeta && entry.layerMeta.length > 0) {
      setLayers(entry.layerMeta.map((l) => ({ ...l })));
    }
    setActiveLayerId(entry.activeLayerId);
    requestAnimationFrame(() => {
      if (!canvasRef.current) return;
      restoreMultiLayerFromHistory(entry, canvasRef.current.getLayerCanvas);
      canvasRef.current.forceRender();
      refreshThumbnails();
    });
    updateHistoryState();
  }, [updateHistoryState, refreshThumbnails]);

  const handleRedo = useCallback(() => {
    const entry = historyManager.current.redo();
    if (!entry || !canvasRef.current) return;
    if (entry.width > 0 && entry.height > 0) {
      setCanvasWidth(entry.width);
      setCanvasHeight(entry.height);
    }
    if (entry.layerMeta && entry.layerMeta.length > 0) {
      setLayers(entry.layerMeta.map((l) => ({ ...l })));
    }
    setActiveLayerId(entry.activeLayerId);
    requestAnimationFrame(() => {
      if (!canvasRef.current) return;
      restoreMultiLayerFromHistory(entry, canvasRef.current.getLayerCanvas);
      canvasRef.current.forceRender();
      refreshThumbnails();
    });
    updateHistoryState();
  }, [updateHistoryState, refreshThumbnails]);

  const loadNewImage = useCallback(async (base64: string, w: number, h: number, fitOnLoad = true) => {
    setCanvasWidth(w);
    setCanvasHeight(h);
    pendingImage.current = { base64, w, h, fitOnLoad };
    setImageLoaded(true);
    setSelection(null);
    setRecordedRois([]);
    cellCountRef.current = 0;
  }, []);

  // Restore saved multi-layer canvas pixels after mount
  useEffect(() => {
    if (!imageLoaded || !pendingRestoreLayersRef.current) return;
    const savedLayerUrls = pendingRestoreLayersRef.current;
    let cancelled = false;
    let retries = 0;

    const attemptRestore = () => {
      if (cancelled) return;
      if (!canvasRef.current) {
        if (retries < 25) {
          retries++;
          requestAnimationFrame(attemptRestore);
        }
        return;
      }

      const missing = layers.some((l) => savedLayerUrls[l.id] && !canvasRef.current?.getLayerCanvas(l.id));
      if (missing && retries < 25) {
        retries++;
        requestAnimationFrame(attemptRestore);
        return;
      }

      pendingRestoreLayersRef.current = null;
      Promise.all(
        layers.map(
          (layer) =>
            new Promise<void>((resolve) => {
              const url = savedLayerUrls[layer.id];
              const c = canvasRef.current?.getLayerCanvas(layer.id);
              if (!url || !c) {
                resolve();
                return;
              }
              const img = new Image();
              img.onload = () => {
                if (!cancelled) {
                  c.width = canvasWidth;
                  c.height = canvasHeight;
                  const ctx = c.getContext("2d");
                  if (ctx) {
                    ctx.clearRect(0, 0, canvasWidth, canvasHeight);
                    ctx.drawImage(img, 0, 0);
                  }
                }
                resolve();
              };
              img.onerror = () => resolve();
              img.src = url;
            })
        )
      ).then(() => {
        if (cancelled || !canvasRef.current) return;
        canvasRef.current.forceRender();
        historyManager.current.clear();
        commitToHistory("Restored session", layers, activeLayerId, canvasWidth, canvasHeight);
        requestAnimationFrame(() => fitCanvasToViewport(canvasWidth, canvasHeight));
      });
    };

    requestAnimationFrame(attemptRestore);
    return () => {
      cancelled = true;
    };
  }, [imageLoaded]);

  useEffect(() => {
    if (imageLoaded && pendingImage.current && canvasRef.current) {
      const { base64, w, h, fitOnLoad } = pendingImage.current;
      pendingImage.current = null;
      const targetId = activeLayerId || layers[0]?.id || "layer-1";
      canvasRef.current.loadMainImage(base64, targetId).then(() => {
        historyManager.current.clear();
        commitToHistory("Load image", undefined, targetId, w, h);
        if (fitOnLoad) {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => fitCanvasToViewport(w, h));
          });
        }
      });
    }
  }, [imageLoaded, commitToHistory, activeLayerId, layers, fitCanvasToViewport]);

  const [currentFilePath, setCurrentFilePath] = useState<string | null>(null);
  const loadSeqRef = useRef(0);
  const openFilePath = useCallback(
    async (filePath: string, guard?: DocumentLoadGuard) => {
      const seq = ++loadSeqRef.current;
      const isStillCurrent = () =>
        loadSeqRef.current === seq && (guard ? guard.isCurrent() : true);
      try {
        const result = await invoke<{ width: number; height: number; base64: string }>("load_editor_image", {
          path: filePath,
        });
        if (!isStillCurrent()) return;
        setCurrentFilePath(filePath);
        notifyDocumentOpenedRef.current(filePath);
        await loadNewImage(result.base64, result.width, result.height, true);
        notif.success(`Opened (${result.width}×${result.height})`);
      } catch (err) {
        if (!isStillCurrent()) return;
        notif.error(`Failed to open image: ${String(err)}`);
      }
    },
    [loadNewImage, notif]
  );

  const handleClearDocument = useCallback(() => {
    loadSeqRef.current += 1;
    setCurrentFilePath(null);
    setImageLoaded(false);
    pendingImage.current = null;
  }, []);

  const notifyDocumentOpenedRef = useRef<(path: string) => void>(() => {});
  const { notifyDocumentOpened } = useActiveDocumentSync(
    currentFilePath,
    openFilePath,
    handleClearDocument
  );
  notifyDocumentOpenedRef.current = notifyDocumentOpened;

  const handleLoadImage = useCallback(async () => {
    const selected = await open({
      multiple: false,
      filters: [{ name: "Images", extensions: SUPPORTED_EXT }],
    });
    if (selected && typeof selected === "string") {
      await openFilePath(selected);
    }
  }, [openFilePath]);

  // Desktop file drag & drop onto Editor
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    getCurrentWebviewWindow()
      .onDragDropEvent(async (event) => {
        if (event.payload.type === "over") setIsDragOver(true);
        else if (event.payload.type === "leave") setIsDragOver(false);
        else if (event.payload.type === "drop") {
          setIsDragOver(false);
          const p = event.payload.paths?.[0];
          if (p) {
            const ext = p.split(".").pop()?.toLowerCase() || "";
            if (SUPPORTED_EXT.includes(ext)) {
              await openFilePath(p);
            }
          }
        }
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      if (unlisten) unlisten();
    };
  }, [openFilePath]);

  const handleSaveImage = useCallback(async () => {
    const compositeCanvas = canvasRef.current?.getCompositeCanvas();
    if (!compositeCanvas) return;

    const path = await save({
      filters: [
        { name: "PNG Image", extensions: ["png"] },
        { name: "JPEG Image", extensions: ["jpg", "jpeg"] },
      ],
      defaultPath: defaultExportPath(appSettings.reports_dir, "tissue_editor_export.png"),
    });
    if (!path) return;

    try {
      const base64 = compositeCanvas.toDataURL("image/png");
      await invoke("save_editor_image", { path, base64Data: base64 });
      notif.success(`Saved image to ${path}`);
    } catch (err) {
      notif.error(`Save failed: ${String(err)}`);
    }
  }, [appSettings.reports_dir, notif]);

  const handleExportHtmlReport = useCallback(async () => {
    const compositeCanvas = canvasRef.current?.getCompositeCanvas();
    if (!compositeCanvas || !imageLoaded) return;

    const outPath = await save({
      filters: [{ name: "Interactive HTML Showcase", extensions: ["html", "htm"] }],
      defaultPath: defaultExportPath(appSettings.reports_dir, "tissue_editor_showcase.html"),
    });
    if (!outPath) return;

    try {
      const afterDataUrl = compositeCanvas.toDataURL("image/png");
      const baseLayerId = layers[layers.length - 1]?.id || activeLayerId;
      const baseCanvas = canvasRef.current?.getLayerCanvas(baseLayerId);
      const beforeDataUrl = baseCanvas ? baseCanvas.toDataURL("image/png") : afterDataUrl;

      const html = buildEditorHtmlReport({
        width: canvasWidth,
        height: canvasHeight,
        umPerPx,
        beforeDataUrl,
        afterDataUrl,
        layers: layers.map((l) => ({
          id: l.id,
          name: l.name,
          visible: l.visible,
          opacity: l.opacity,
          blendMode: l.blendMode,
        })),
        adjustments,
        stainPreset,
        customStains,
        recordedRois,
      });

      await invoke("write_text_file", { path: outPath, content: html });
      notif.success("Interactive Editor HTML showcase saved.");
    } catch (err) {
      notif.error(`HTML export failed: ${String(err)}`);
    }
  }, [
    imageLoaded,
    appSettings.reports_dir,
    layers,
    activeLayerId,
    canvasWidth,
    canvasHeight,
    umPerPx,
    adjustments,
    stainPreset,
    customStains,
    recordedRois,
    notif,
  ]);

  const handleNewCanvas = useCallback(
    async (w: number, h: number, bg: string) => {
      try {
        const result = await invoke<{ width: number; height: number; base64: string }>("create_new_canvas", {
          width: w,
          height: h,
          bgHex: bg,
        });
        await loadNewImage(result.base64, result.width, result.height, true);
      } catch (err) {
        notif.error(`Failed to create canvas: ${String(err)}`);
      }
    },
    [loadNewImage, notif]
  );

  const handleResize = useCallback(
    async (newW: number, newH: number, resample: boolean) => {
      try {
        const composite = canvasRef.current?.getCompositeCanvas();
        if (!composite) return;
        const base64In = composite.toDataURL("image/png");
        const result = await invoke<{ width: number; height: number; base64: string }>(
          "resize_canvas_base64",
          {
            base64Data: base64In,
            newWidth: newW,
            newHeight: newH,
            mode: resample ? "stretch" : "canvas",
            bgR: 255,
            bgG: 255,
            bgB: 255,
            bgA: 255,
          }
        );
        const bgLayer: Layer[] = [
          { id: "layer-1", name: "Background", visible: true, locked: false, opacity: 100, blendMode: "normal" },
        ];
        setLayers(bgLayer);
        setActiveLayerId("layer-1");
        await loadNewImage(result.base64, result.width, result.height, true);
        notif.success(`Resized to ${result.width}×${result.height} px`);
      } catch (err) {
        notif.error(`Resize failed: ${String(err)}`);
      }
    },
    [loadNewImage, notif]
  );

  // Selection Operations (Copy, Cut, Paste, Fill, Delete)
  const handleCopySelection = useCallback(() => {
    const active = canvasRef.current?.getActiveCanvas();
    if (!active || !selection) return;
    const ctx = active.getContext("2d");
    if (!ctx) return;
    const { x, y, w, h } = selection.rect;
    clipboardRef.current = ctx.getImageData(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
    setHasClipboard(true);
    notif.info(`Copied ${Math.round(w)}×${Math.round(h)} selection.`);
  }, [selection, notif]);

  const handleDeleteSelection = useCallback(() => {
    const activeLayer = layers.find((l) => l.id === activeLayerId);
    if (activeLayer?.locked) {
      notif.info("Active layer is locked.");
      return;
    }
    const active = canvasRef.current?.getActiveCanvas();
    if (!active || !selection) return;
    const ctx = active.getContext("2d");
    if (!ctx) return;
    const { x, y, w, h } = selection.rect;
    ctx.clearRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    commitToHistory("Delete selection");
  }, [layers, activeLayerId, selection, commitToHistory, notif]);

  const handleCutSelection = useCallback(() => {
    handleCopySelection();
    handleDeleteSelection();
  }, [handleCopySelection, handleDeleteSelection]);

  const handlePasteSelection = useCallback(() => {
    if (!clipboardRef.current || !canvasRef.current) return;
    const newId = "layer-" + Date.now();
    const pasted = clipboardRef.current;
    const nextLayer: Layer = {
      id: newId,
      name: `Pasted Layer`,
      visible: true,
      locked: false,
      opacity: 100,
      blendMode: "normal",
    };
    const nextLayers = [nextLayer, ...layers];
    setLayers(nextLayers);
    setActiveLayerId(newId);
    requestAnimationFrame(() => {
      const c = canvasRef.current?.getLayerCanvas(newId);
      if (c) {
        c.width = canvasWidth;
        c.height = canvasHeight;
        const ctx = c.getContext("2d");
        if (ctx) {
          const px = selection ? Math.round(selection.rect.x) : Math.max(0, Math.round((canvasWidth - pasted.width) / 2));
          const py = selection ? Math.round(selection.rect.y) : Math.max(0, Math.round((canvasHeight - pasted.height) / 2));
          ctx.putImageData(pasted, px, py);
          commitToHistory("Paste selection", nextLayers, newId);
        }
      }
    });
  }, [layers, canvasWidth, canvasHeight, selection, commitToHistory]);

  const handleFillSelection = useCallback(() => {
    const activeLayer = layers.find((l) => l.id === activeLayerId);
    if (activeLayer?.locked) {
      notif.info("Active layer is locked.");
      return;
    }
    const active = canvasRef.current?.getActiveCanvas();
    if (!active || !selection) return;
    const ctx = active.getContext("2d");
    if (!ctx) return;
    ctx.save();
    ctx.fillStyle = primaryColor;
    ctx.fillRect(selection.rect.x, selection.rect.y, selection.rect.w, selection.rect.h);
    ctx.restore();
    commitToHistory("Fill selection");
  }, [layers, activeLayerId, selection, primaryColor, commitToHistory, notif]);

  // Filter application on active layer via Rust
  const applyRustFilter = useCallback(
    async (filterType: "gaussian" | "sharpen" | "sobel" | "median" | "grayscale" | "invert", param?: number) => {
      const activeLayer = layers.find((l) => l.id === activeLayerId);
      if (activeLayer?.locked) {
        notif.info("Unlock active layer before applying filter.");
        return;
      }
      const active = canvasRef.current?.getActiveCanvas();
      if (!active) return;
      try {
        const res = await invoke<{ width: number; height: number; base64: string }>("editor_apply_filter", {
          base64Data: active.toDataURL("image/png"),
          filterType,
          param,
        });
        await canvasRef.current?.loadMainImage(res.base64, activeLayerId);
        commitToHistory(`Filter: ${filterType}`);
        notif.success(`Applied ${filterType} filter.`);
      } catch (e) {
        notif.error(`Filter failed: ${String(e)}`);
      }
    },
    [layers, activeLayerId, commitToHistory, notif]
  );

  // Real Stain Analysis (region or full canvas)
  const runStainAnalysis = useCallback(
    async (rx: number, ry: number, rw: number, rh: number) => {
      const comp = canvasRef.current?.getCompositeCanvas();
      if (!comp) return;
      try {
        const res = await invoke<{
          area_px: number;
          stain_1_name: string;
          stain_1_pct: number;
          stain_1_mean_od: number;
          stain_2_name: string;
          stain_2_pct: number;
          stain_2_mean_od: number;
          mean_optical_density: number;
        }>("editor_analyze_stain_region", {
          base64Data: comp.toDataURL("image/png"),
          x: Math.max(0, Math.round(rx)),
          y: Math.max(0, Math.round(ry)),
          width: Math.max(2, Math.round(rw)),
          height: Math.max(2, Math.round(rh)),
          preset: stainPreset,
          customStains: stainPreset === "custom" ? customStains : null,
        });
        notif.success(
          `${res.stain_1_name}: ${res.stain_1_pct.toFixed(1)}% (OD ${res.stain_1_mean_od.toFixed(2)}) • ${res.stain_2_name}: ${res.stain_2_pct.toFixed(1)}% (OD ${res.stain_2_mean_od.toFixed(2)}) • Area ${res.area_px.toLocaleString()} px²`
        );
      } catch (e) {
        notif.error(`Stain analysis failed: ${String(e)}`);
      }
    },
    [stainPreset, customStains, notif]
  );

  const handleApplyScaleBar = useCallback(async () => {
    const active = canvasRef.current?.getActiveCanvas();
    if (!active) return;
    const pixelsPerUm = 1 / Math.max(0.01, umPerPx);
    const barUm = Math.max(10, Math.round((canvasWidth * umPerPx * 0.15) / 10) * 10 || 50);
    try {
      const res = await invoke<{ base64: string }>("editor_apply_scale_bar_base64", {
        base64Data: active.toDataURL("image/png"),
        lengthUm: barUm,
        pixelsPerUm,
        position: "bottom-right",
      });
      await canvasRef.current?.loadMainImage(res.base64, activeLayerId);
      const ctx = active.getContext("2d");
      if (ctx) {
        ctx.save();
        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 12px Inter, sans-serif";
        ctx.textAlign = "right";
        ctx.fillText(`${barUm} µm`, canvasWidth - 26, canvasHeight - 40);
        ctx.restore();
      }
      commitToHistory(`Scale bar (${barUm} µm)`);
      notif.success(`Added ${barUm} µm scale bar.`);
    } catch (e) {
      notif.error(`Scale bar failed: ${String(e)}`);
    }
  }, [umPerPx, canvasWidth, canvasHeight, activeLayerId, commitToHistory, notif]);

  const handleSendToRoiManager = useCallback(async () => {
    const items = [...recordedRois];
    if (selection) {
      items.push({
        name: `Selection ${Math.round(selection.rect.w)}×${Math.round(selection.rect.h)}`,
        shape_type: "rectangle",
        x: selection.rect.x,
        y: selection.rect.y,
        width: selection.rect.w,
        height: selection.rect.h,
        color: "#32D5E8",
      });
    }
    if (items.length === 0) {
      notif.info("Draw an ROI, Selection, or Cell Counter mark first.");
      return;
    }
    try {
      const count = await invoke<number>("editor_send_roi_to_manager", { rois: items });
      notif.success(`Sent ${count} annotation(s) to Workspace ROI Manager.`);
    } catch (e) {
      notif.error(`Failed sending to ROI Manager: ${String(e)}`);
    }
  }, [recordedRois, selection, notif]);

  // Keyboard Shortcuts (always uses fresh handlers via refs/deps, skips inputs!)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }

      if (e.key === "Shift") setShiftHeld(true);
      if (e.key === "Control" || e.ctrlKey) setCtrlHeld(true);
      if (e.key === "Alt") setAltHeld(true);
      if (e.code === "Space") {
        setSpaceHeld(true);
        e.preventDefault();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        handleSaveImage();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "0") {
        e.preventDefault();
        if (imageLoaded) fitCanvasToViewport(canvasWidth, canvasHeight);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "1") {
        e.preventDefault();
        if (imageLoaded) {
          const inset = showRulers ? 20 : 0;
          zoomTo100(canvasWidth, canvasHeight, viewportSize.width, viewportSize.height, inset, inset);
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        if (imageLoaded) {
          setSelection({ type: "rect", rect: { x: 0, y: 0, w: canvasWidth, h: canvasHeight }, transparent: false, moving: false, resizing: false });
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        setSelection(null);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
        e.preventDefault();
        handleCopySelection();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "x") {
        e.preventDefault();
        handleCutSelection();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
        e.preventDefault();
        handlePasteSelection();
        return;
      }
      if (e.key === "Delete" && selection) {
        handleDeleteSelection();
        return;
      }

      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const keyMap: Record<string, Tool> = {
          h: "pan",
          z: "magnifier",
          m: "select",
          l: "freeSelect",
          w: "magicWand",
          b: "brush",
          n: "pencil",
          e: "eraser",
          g: "fill",
          i: "eyedropper",
          t: "text",
          u: "rect",
          s: "cloneStamp",
        };
        if (e.key.toLowerCase() === "x") {
          setPrimaryColor(secondaryColor);
          setSecondaryColor(primaryColor);
          return;
        }
        const t = keyMap[e.key.toLowerCase()];
        if (t) {
          setTool(t);
          setPolyPoints([]);
          setCurvePhase(null);
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Shift") setShiftHeld(false);
      if (e.key === "Control" || !e.ctrlKey) setCtrlHeld(false);
      if (e.key === "Alt") setAltHeld(false);
      if (e.code === "Space") setSpaceHeld(false);
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [
    handleUndo,
    handleRedo,
    handleSaveImage,
    handleCopySelection,
    handleCutSelection,
    handlePasteSelection,
    handleDeleteSelection,
    imageLoaded,
    canvasWidth,
    canvasHeight,
    selection,
    primaryColor,
    secondaryColor,
    fitCanvasToViewport,
    zoomTo100,
    viewportSize.width,
    viewportSize.height,
    showRulers,
  ]);

  const getCoords = useCallback(
    (e: React.MouseEvent): Point => {
      const overlay = canvasRef.current?.getOverlayCanvas();
      if (overlay) {
        const rect = overlay.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          return {
            x: (e.clientX - rect.left) * (canvasWidth / rect.width),
            y: (e.clientY - rect.top) * (canvasHeight / rect.height),
          };
        }
      }
      return getCanvasCoords(e, transform.transform.zoom, transform.transform.panX, transform.transform.panY);
    },
    [canvasWidth, canvasHeight, transform.transform.zoom, transform.transform.panX, transform.transform.panY]
  );

  const isActiveLayerLocked = () => {
    const active = layers.find((l) => l.id === activeLayerId);
    if (active?.locked) {
      notif.info(`Layer "${active.name}" is locked.`);
      return true;
    }
    return false;
  };

  const commitInlineTextOrPin = () => {
    if (!inlineInput) return;
    const text = inlineInput.value.trim();
    const activeCanvas = canvasRef.current?.getActiveCanvas();
    if (text && activeCanvas) {
      const ctx = activeCanvas.getContext("2d");
      if (ctx) {
        ctx.save();
        if (inlineInput.kind === "text") {
          let fontStyle = "";
          if (fontItalic) fontStyle += "italic ";
          if (fontBold) fontStyle += "bold ";
          ctx.font = `${fontStyle}${fontSize}px ${fontFamily}`;
          ctx.fillStyle = primaryColor;
          ctx.fillText(text, inlineInput.x, inlineInput.y);
          commitToHistory("Text annotation");
        } else {
          ctx.beginPath();
          ctx.arc(inlineInput.x, inlineInput.y - 12, 8, 0, Math.PI * 2);
          ctx.fillStyle = "#ec4899";
          ctx.fill();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 2;
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(inlineInput.x, inlineInput.y - 4);
          ctx.lineTo(inlineInput.x, inlineInput.y);
          ctx.strokeStyle = "#ec4899";
          ctx.lineWidth = 3;
          ctx.stroke();

          ctx.font = "11px Inter, sans-serif";
          const tw = Math.max(60, ctx.measureText(text).width + 14);
          ctx.fillStyle = "rgba(11, 18, 32, 0.92)";
          ctx.fillRect(inlineInput.x + 10, inlineInput.y - 22, tw, 22);
          ctx.strokeStyle = "#ec4899";
          ctx.lineWidth = 1;
          ctx.strokeRect(inlineInput.x + 10, inlineInput.y - 22, tw, 22);

          ctx.fillStyle = "#ffffff";
          ctx.textBaseline = "middle";
          ctx.fillText(text, inlineInput.x + 16, inlineInput.y - 11);
          commitToHistory("Annotation pin");
        }
        ctx.restore();
      }
    }
    setInlineInput(null);
  };

  // Mouse Down
  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (!imageLoaded) return;
      if (e.button === 1 || (e.button === 0 && (ctrlHeld || spaceHeld || tool === "pan"))) {
        transform.startPan(e);
        return;
      }

      const coords = getCoords(e);

      if (tool === "magnifier") {
        if (e.button === 2) transform.zoomOut();
        else transform.zoomIn();
        return;
      }

      const activeCanvas = canvasRef.current?.getActiveCanvas();
      if (!activeCanvas) return;
      const ctx = activeCanvas.getContext("2d");
      if (!ctx) return;

      if (tool === "eyedropper") {
        const compCanvas = canvasRef.current?.getCompositeCanvas() || activeCanvas;
        const cCtx = compCanvas.getContext("2d");
        if (cCtx) {
          const px = Math.max(0, Math.min(canvasWidth - 1, Math.floor(coords.x)));
          const py = Math.max(0, Math.min(canvasHeight - 1, Math.floor(coords.y)));
          const pixel = cCtx.getImageData(px, py, 1, 1).data;
          const hex = `#${pixel[0].toString(16).padStart(2, "0")}${pixel[1].toString(16).padStart(2, "0")}${pixel[2].toString(16).padStart(2, "0")}`;
          if (e.button === 2) setSecondaryColor(hex);
          else setPrimaryColor(hex);
        }
        return;
      }

      // Guard pixel-mutating tools against locked layer
      const nonMutatingTools: Tool[] = ["select", "freeSelect", "lassoPolygonal", "magicWand", "stainAnalysis", "pan", "magnifier", "eyedropper"];
      if (!nonMutatingTools.includes(tool) && isActiveLayerLocked()) return;

      if (tool === "cloneStamp") {
        if (altHeld || !cloneSourceAnchor) {
          setCloneSourceAnchor(coords);
          notif.info(`Clone source set at (${Math.round(coords.x)}, ${Math.round(coords.y)})`);
          return;
        }
        cloneSourceRef.current = { src: cloneSourceAnchor, dstStart: coords };
        setIsDrawing(true);
        setStartPos(coords);
        lastPos.current = coords;
        return;
      }

      if (tool === "cellCounter") {
        cellCountRef.current += 1;
        const count = cellCountRef.current;
        ctx.save();
        ctx.beginPath();
        ctx.arc(coords.x, coords.y, 10, 0, Math.PI * 2);
        ctx.fillStyle = primaryColor;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();

        ctx.fillStyle = "#080D18";
        ctx.font = "bold 10px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(count.toString(), coords.x, coords.y);
        ctx.restore();
        setRecordedRois((prev) => [
          ...prev,
          { name: `Cell #${count}`, shape_type: "point", x: coords.x, y: coords.y, color: primaryColor },
        ]);
        commitToHistory(`Cell #${count}`);
        return;
      }

      if (tool === "annotationPin" || tool === "text") {
        setInlineInput({
          kind: tool === "text" ? "text" : "pin",
          x: coords.x,
          y: coords.y,
          value: "",
        });
        return;
      }

      if (tool === "magicWand") {
        const res = magicWandSelect(ctx, coords.x, coords.y, floodFillTolerance);
        if (res) {
          setSelection({
            type: "rect",
            rect: { x: res.x, y: res.y, w: res.w, h: res.h },
            transparent: false,
            moving: false,
            resizing: false,
          });
          notif.info(`Magic Wand selected ${res.pixelCount.toLocaleString()} px`);
        }
        return;
      }

      if (tool === "polygon" || tool === "lassoPolygonal") {
        if (polyPoints.length >= 3) {
          const first = polyPoints[0];
          if (Math.hypot(coords.x - first.x, coords.y - first.y) <= 10) {
            if (tool === "polygon") {
              drawPolygonShape(ctx, polyPoints, fillColor, strokeColor, penThickness, true);
              commitToHistory("Polygon shape");
            } else {
              const xs = polyPoints.map((p) => p.x);
              const ys = polyPoints.map((p) => p.y);
              const x1 = Math.min(...xs);
              const y1 = Math.min(...ys);
              setSelection({
                type: "freeform",
                path: polyPoints,
                rect: { x: x1, y: y1, w: Math.max(2, Math.max(...xs) - x1), h: Math.max(2, Math.max(...ys) - y1) },
                transparent: false,
                moving: false,
                resizing: false,
              });
            }
            setPolyPoints([]);
            canvasRef.current?.clearOverlay();
            return;
          }
        }
        setPolyPoints((prev) => [...prev, coords]);
        return;
      }

      if (tool === "curve" && curvePhase) {
        // Second click sets Bezier control point and commits
        drawCurvePreview(ctx, curvePhase.start, curvePhase.end, coords, primaryColor, penThickness);
        canvasRef.current?.clearOverlay();
        setCurvePhase(null);
        commitToHistory("Bezier curve");
        return;
      }

      setIsDrawing(true);
      setStartPos(coords);
      lastPos.current = coords;

      if (tool === "freeSelect") {
        lassoPointsRef.current = [coords];
        return;
      }

      if (tool === "fill") {
        jsFloodFill(ctx, coords.x, coords.y, primaryColor, floodFillTolerance);
        commitToHistory("Flood fill");
        setIsDrawing(false);
        return;
      }

      if (tool === "colorEraser") {
        jsFloodFill(ctx, coords.x, coords.y, "transparent", floodFillTolerance);
        commitToHistory("Color erase");
        setIsDrawing(false);
        return;
      }
    },
    [
      imageLoaded,
      ctrlHeld,
      spaceHeld,
      altHeld,
      tool,
      transform,
      getCoords,
      canvasWidth,
      canvasHeight,
      cloneSourceAnchor,
      primaryColor,
      floodFillTolerance,
      polyPoints,
      fillColor,
      strokeColor,
      penThickness,
      curvePhase,
      commitToHistory,
      notif,
    ]
  );

  // Mouse Move
  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (!imageLoaded) return;
      const coords = getCoords(e);
      setMousePos(coords);

      if (transform.isPanning.current) {
        transform.doPan(e);
        return;
      }

      const overlayCtx = canvasRef.current?.getOverlayCtx();
      if (!overlayCtx) return;

      // Preview interactive multi-step polygon / curve even between drags
      if ((tool === "polygon" || tool === "lassoPolygonal") && polyPoints.length > 0) {
        canvasRef.current?.clearOverlay();
        drawPolygonShape(overlayCtx, [...polyPoints, coords], "transparent", tool === "polygon" ? strokeColor : "#32D5E8", tool === "polygon" ? penThickness : 1.5, false);
        return;
      }
      if (tool === "curve" && curvePhase) {
        canvasRef.current?.clearOverlay();
        drawCurvePreview(overlayCtx, curvePhase.start, curvePhase.end, coords, primaryColor, penThickness);
        return;
      }

      if (!isDrawing || !startPos || !lastPos.current) return;

      if (["pencil", "brush", "airbrush", "eraser"].includes(tool)) {
        const activeCanvas = canvasRef.current?.getActiveCanvas();
        const ctx = activeCanvas?.getContext("2d");
        if (!ctx) return;

        if (tool === "pencil") {
          drawPencilStroke(ctx, lastPos.current, coords, primaryColor, penThickness);
        } else if (tool === "brush" || tool === "airbrush") {
          drawBrushStroke(
            ctx,
            lastPos.current,
            coords,
            primaryColor,
            penThickness,
            tool === "airbrush" ? "airbrush" : brushType,
            { opacity: brushOpacity, hardness: brushHardness }
          );
        } else if (tool === "eraser") {
          ctx.save();
          ctx.globalCompositeOperation = "destination-out";
          drawBrushStroke(ctx, lastPos.current, coords, "#000000", eraserThickness, "default", {
            opacity: brushOpacity,
            hardness: brushHardness,
          });
          ctx.restore();
        }
        lastPos.current = coords;
        return;
      }

      if (tool === "cloneStamp" && cloneSourceRef.current) {
        const activeCanvas = canvasRef.current?.getActiveCanvas();
        const ctx = activeCanvas?.getContext("2d");
        if (ctx && activeCanvas) {
          const { src, dstStart } = cloneSourceRef.current;
          const r = Math.max(4, Math.round(penThickness / 2));
          const sampleX = Math.round(src.x + (coords.x - dstStart.x)) - r;
          const sampleY = Math.round(src.y + (coords.y - dstStart.y)) - r;
          if (sampleX >= 0 && sampleY >= 0 && sampleX + r * 2 <= activeCanvas.width && sampleY + r * 2 <= activeCanvas.height) {
            ctx.save();
            ctx.beginPath();
            ctx.arc(coords.x, coords.y, r, 0, Math.PI * 2);
            ctx.clip();
            ctx.globalAlpha = brushOpacity / 100;
            ctx.drawImage(activeCanvas, sampleX, sampleY, r * 2, r * 2, coords.x - r, coords.y - r, r * 2, r * 2);
            ctx.restore();
          }
        }
        lastPos.current = coords;
        return;
      }

      canvasRef.current?.clearOverlay();
      if (tool === "line" || tool === "curve") {
        drawLineShape(overlayCtx, startPos, coords, primaryColor, penThickness, shiftHeld);
      } else if (tool === "rect") {
        drawRectShape(overlayCtx, startPos, coords, fillColor, strokeColor, penThickness, shiftHeld);
      } else if (tool === "roundedRect") {
        drawRoundedRectShape(overlayCtx, startPos, coords, fillColor, strokeColor, penThickness, roundedRectRadius, shiftHeld);
      } else if (tool === "ellipse") {
        drawEllipseShape(overlayCtx, startPos, coords, fillColor, strokeColor, penThickness, shiftHeld);
      } else if (tool === "measure") {
        overlayCtx.save();
        overlayCtx.beginPath();
        overlayCtx.moveTo(startPos.x, startPos.y);
        overlayCtx.lineTo(coords.x, coords.y);
        overlayCtx.strokeStyle = "#32D5E8";
        overlayCtx.lineWidth = 2;
        overlayCtx.setLineDash([5, 4]);
        overlayCtx.stroke();

        const distPx = Math.hypot(coords.x - startPos.x, coords.y - startPos.y);
        let label = `${distPx.toFixed(1)} px`;
        if (measureUnit === "µm") label = `${(distPx * umPerPx).toFixed(1)} µm`;
        if (measureUnit === "mm") label = `${((distPx * umPerPx) / 1000).toFixed(3)} mm`;

        const midX = (startPos.x + coords.x) / 2;
        const midY = (startPos.y + coords.y) / 2;
        overlayCtx.fillStyle = "rgba(8, 13, 24, 0.9)";
        overlayCtx.fillRect(midX - 42, midY - 14, 84, 20);
        overlayCtx.fillStyle = "#32D5E8";
        overlayCtx.font = "bold 11px monospace";
        overlayCtx.textAlign = "center";
        overlayCtx.fillText(label, midX, midY);
        overlayCtx.restore();
      } else if (tool === "roi" || tool === "stainAnalysis" || tool === "select") {
        const x = Math.min(startPos.x, coords.x);
        const y = Math.min(startPos.y, coords.y);
        const w = Math.abs(coords.x - startPos.x);
        const h = Math.abs(coords.y - startPos.y);
        const color = tool === "roi" ? "#20C997" : tool === "stainAnalysis" ? "#A78BFA" : "#32D5E8";
        overlayCtx.save();
        overlayCtx.strokeStyle = color;
        overlayCtx.lineWidth = 1.8;
        overlayCtx.setLineDash([6, 4]);
        overlayCtx.strokeRect(x, y, w, h);
        overlayCtx.fillStyle = `${color}1a`;
        overlayCtx.fillRect(x, y, w, h);
        overlayCtx.restore();
      } else if (tool === "freeSelect") {
        lassoPointsRef.current.push(coords);
        drawPolygonShape(overlayCtx, lassoPointsRef.current, "rgba(50,213,232,0.1)", "#32D5E8", 1.5, false);
      } else if (tool === "gradient") {
        overlayCtx.save();
        overlayCtx.beginPath();
        overlayCtx.moveTo(startPos.x, startPos.y);
        overlayCtx.lineTo(coords.x, coords.y);
        overlayCtx.strokeStyle = primaryColor;
        overlayCtx.lineWidth = 2;
        overlayCtx.stroke();
        overlayCtx.restore();
      }
      lastPos.current = coords;
    },
    [
      imageLoaded,
      getCoords,
      transform,
      tool,
      polyPoints,
      curvePhase,
      isDrawing,
      startPos,
      primaryColor,
      penThickness,
      brushType,
      brushOpacity,
      brushHardness,
      eraserThickness,
      shiftHeld,
      fillColor,
      strokeColor,
      roundedRectRadius,
      measureUnit,
      umPerPx,
    ]
  );

  // Mouse Up
  const handleMouseUp = useCallback(() => {
    if (!imageLoaded) return;
    if (transform.isPanning.current) {
      transform.endPan();
      return;
    }
    if (!isDrawing) return;
    setIsDrawing(false);

    const activeCanvas = canvasRef.current?.getActiveCanvas();
    const endPos = lastPos.current;

    if (tool === "curve" && startPos && endPos) {
      setCurvePhase({ step: 1, start: startPos, end: endPos });
      lastPos.current = null;
      setStartPos(null);
      return;
    }

    if (["line", "rect", "roundedRect", "ellipse"].includes(tool)) {
      canvasRef.current?.commitToActiveLayer();
      commitToHistory(`Shape: ${tool}`);
    } else if (tool === "measure" && activeCanvas && startPos && endPos) {
      const ctx = activeCanvas.getContext("2d");
      if (ctx) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(startPos.x, startPos.y);
        ctx.lineTo(endPos.x, endPos.y);
        ctx.strokeStyle = "#32D5E8";
        ctx.lineWidth = 2;
        ctx.stroke();

        const distPx = Math.hypot(endPos.x - startPos.x, endPos.y - startPos.y);
        let label = `${distPx.toFixed(1)} px`;
        if (measureUnit === "µm") label = `${(distPx * umPerPx).toFixed(1)} µm`;
        if (measureUnit === "mm") label = `${((distPx * umPerPx) / 1000).toFixed(3)} mm`;

        const midX = (startPos.x + endPos.x) / 2;
        const midY = (startPos.y + endPos.y) / 2;
        ctx.fillStyle = "rgba(8, 13, 24, 0.92)";
        ctx.fillRect(midX - 42, midY - 14, 84, 20);
        ctx.fillStyle = "#32D5E8";
        ctx.font = "bold 11px monospace";
        ctx.textAlign = "center";
        ctx.fillText(label, midX, midY);
        ctx.restore();
        commitToHistory(`Measure ${label}`);
      }
    } else if (tool === "roi" && activeCanvas && startPos && endPos) {
      const x = Math.min(startPos.x, endPos.x);
      const y = Math.min(startPos.y, endPos.y);
      const w = Math.abs(endPos.x - startPos.x);
      const h = Math.abs(endPos.y - startPos.y);
      const ctx = activeCanvas.getContext("2d");
      if (ctx && w > 3 && h > 3) {
        ctx.save();
        ctx.strokeStyle = "#20C997";
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 3]);
        ctx.strokeRect(x, y, w, h);
        ctx.fillStyle = "rgba(32, 201, 151, 0.08)";
        ctx.fillRect(x, y, w, h);
        ctx.fillStyle = "#20C997";
        ctx.font = "bold 11px Inter, sans-serif";
        ctx.fillText(`ROI ${Math.round(w)}×${Math.round(h)}`, x + 4, Math.max(14, y - 4));
        ctx.restore();
        setRecordedRois((prev) => [
          ...prev,
          { name: `Editor ROI #${prev.length + 1}`, shape_type: "rectangle", x, y, width: w, height: h, color: "#20C997" },
        ]);
        commitToHistory("ROI rectangle");
      }
    } else if (tool === "stainAnalysis" && startPos && endPos) {
      const x = Math.min(startPos.x, endPos.x);
      const y = Math.min(startPos.y, endPos.y);
      const w = Math.abs(endPos.x - startPos.x);
      const h = Math.abs(endPos.y - startPos.y);
      if (w > 4 && h > 4) {
        runStainAnalysis(x, y, w, h);
      }
    } else if (tool === "gradient" && activeCanvas && startPos && endPos) {
      const ctx = activeCanvas.getContext("2d");
      if (ctx) {
        const grad = ctx.createLinearGradient(startPos.x, startPos.y, endPos.x, endPos.y);
        grad.addColorStop(0, primaryColor);
        grad.addColorStop(1, secondaryColor);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, canvasWidth, canvasHeight);
        commitToHistory("Linear gradient");
      }
    } else if (tool === "freeSelect") {
      const pts = lassoPointsRef.current;
      if (pts.length >= 3) {
        const xs = pts.map((p) => p.x);
        const ys = pts.map((p) => p.y);
        const x1 = Math.min(...xs);
        const y1 = Math.min(...ys);
        setSelection({
          type: "freeform",
          path: [...pts],
          rect: { x: x1, y: y1, w: Math.max(2, Math.max(...xs) - x1), h: Math.max(2, Math.max(...ys) - y1) },
          transparent: false,
          moving: false,
          resizing: false,
        });
      }
      lassoPointsRef.current = [];
    } else if (tool === "select" && startPos && endPos) {
      const x = Math.min(startPos.x, endPos.x);
      const y = Math.min(startPos.y, endPos.y);
      const w = Math.abs(endPos.x - startPos.x);
      const h = Math.abs(endPos.y - startPos.y);
      if (w > 4 && h > 4) {
        setSelection({ type: "rect", rect: { x, y, w, h }, transparent: false, moving: false, resizing: false });
      }
    } else if (["pencil", "brush", "airbrush", "eraser", "cloneStamp"].includes(tool)) {
      commitToHistory(`${tool} stroke`);
    }

    canvasRef.current?.clearOverlay();
    lastPos.current = null;
    setStartPos(null);
  }, [
    imageLoaded,
    transform,
    isDrawing,
    tool,
    startPos,
    commitToHistory,
    measureUnit,
    umPerPx,
    runStainAnalysis,
    primaryColor,
    secondaryColor,
    canvasWidth,
    canvasHeight,
  ]);

  const handleDoubleClick = () => {
    if ((tool === "polygon" || tool === "lassoPolygonal") && polyPoints.length >= 3) {
      const activeCanvas = canvasRef.current?.getActiveCanvas();
      const ctx = activeCanvas?.getContext("2d");
      if (tool === "polygon" && ctx) {
        drawPolygonShape(ctx, polyPoints, fillColor, strokeColor, penThickness, true);
        commitToHistory("Polygon shape");
      } else {
        const xs = polyPoints.map((p) => p.x);
        const ys = polyPoints.map((p) => p.y);
        const x1 = Math.min(...xs);
        const y1 = Math.min(...ys);
        setSelection({
          type: "freeform",
          path: [...polyPoints],
          rect: { x: x1, y: y1, w: Math.max(2, Math.max(...xs) - x1), h: Math.max(2, Math.max(...ys) - y1) },
          transparent: false,
          moving: false,
          resizing: false,
        });
      }
      setPolyPoints([]);
      canvasRef.current?.clearOverlay();
    }
  };

  // Layer Handlers
  const addLayer = () => {
    const id = "layer-" + Date.now();
    const newLayer: Layer = {
      id,
      name: `Layer ${layers.length + 1}`,
      visible: true,
      locked: false,
      opacity: 100,
      blendMode: "normal",
    };
    const next = [newLayer, ...layers];
    setLayers(next);
    setActiveLayerId(id);
    requestAnimationFrame(() => commitToHistory(`New ${newLayer.name}`, next, id));
  };

  const duplicateLayer = () => {
    const src = layers.find((l) => l.id === activeLayerId);
    if (!src) return;
    const newId = "layer-" + Date.now();
    const copy: Layer = {
      ...src,
      id: newId,
      name: `${src.name} Copy`,
      locked: false,
    };
    const next = [copy, ...layers];
    setLayers(next);
    setActiveLayerId(newId);
    canvasRef.current?.copyLayerPixels(src.id, newId);
    setTimeout(() => commitToHistory(`Duplicate ${src.name}`, next, newId), 40);
  };

  const deleteLayer = () => {
    if (layers.length <= 1) return;
    const next = layers.filter((l) => l.id !== activeLayerId);
    const nextActive = next[0].id;
    setLayers(next);
    setActiveLayerId(nextActive);
    commitToHistory("Delete layer", next, nextActive);
  };

  const mergeDownLayer = () => {
    const idx = layers.findIndex((l) => l.id === activeLayerId);
    if (idx < 0 || idx + 1 >= layers.length) return;
    const upper = layers[idx];
    const lower = layers[idx + 1];
    canvasRef.current?.mergeLayerDown(upper.id, lower.id);
    const next = layers.filter((l) => l.id !== upper.id);
    setLayers(next);
    setActiveLayerId(lower.id);
    commitToHistory(`Merge "${upper.name}" down`, next, lower.id);
  };

  const flattenImage = () => {
    if (layers.length <= 1) return;
    const base = layers[layers.length - 1];
    canvasRef.current?.flattenLayers(base.id);
    const next: Layer[] = [{ ...base, name: "Flattened", visible: true, opacity: 100, blendMode: "normal" }];
    setLayers(next);
    setActiveLayerId(base.id);
    commitToHistory("Flatten image", next, base.id);
  };

  // Geometric Transforms (across all layers cleanly)
  const applyLayerTransform = (label: string, fn: (ctx: CanvasRenderingContext2D, tmp: HTMLCanvasElement, w: number, h: number) => void) => {
    layers.forEach((layer) => {
      const c = canvasRef.current?.getLayerCanvas(layer.id);
      const ctx = c?.getContext("2d");
      if (!c || !ctx) return;
      const tmp = document.createElement("canvas");
      tmp.width = c.width;
      tmp.height = c.height;
      tmp.getContext("2d")?.drawImage(c, 0, 0);
      ctx.clearRect(0, 0, c.width, c.height);
      fn(ctx, tmp, c.width, c.height);
    });
    canvasRef.current?.forceRender();
    commitToHistory(label);
  };

  const handleFlipH = () =>
    applyLayerTransform("Flip horizontal", (ctx, tmp, w) => {
      ctx.save();
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(tmp, 0, 0);
      ctx.restore();
    });

  const handleFlipV = () =>
    applyLayerTransform("Flip vertical", (ctx, tmp, _w, h) => {
      ctx.save();
      ctx.translate(0, h);
      ctx.scale(1, -1);
      ctx.drawImage(tmp, 0, 0);
      ctx.restore();
    });

  const handleRotate180 = () =>
    applyLayerTransform("Rotate 180°", (ctx, tmp, w, h) => {
      ctx.save();
      ctx.translate(w, h);
      ctx.rotate(Math.PI);
      ctx.drawImage(tmp, 0, 0);
      ctx.restore();
    });

  const handleRotate90 = (clockwise: boolean) => {
    const oldW = canvasWidth;
    const oldH = canvasHeight;
    const newW = oldH;
    const newH = oldW;

    layers.forEach((layer) => {
      const c = canvasRef.current?.getLayerCanvas(layer.id);
      const ctx = c?.getContext("2d");
      if (!c || !ctx) return;
      const temp = document.createElement("canvas");
      temp.width = oldW;
      temp.height = oldH;
      temp.getContext("2d")?.drawImage(c, 0, 0);
      c.width = newW;
      c.height = newH;
      ctx.save();
      if (clockwise) {
        ctx.translate(newW, 0);
        ctx.rotate(Math.PI / 2);
      } else {
        ctx.translate(0, newH);
        ctx.rotate(-Math.PI / 2);
      }
      ctx.drawImage(temp, 0, 0);
      ctx.restore();
    });

    setCanvasWidth(newW);
    setCanvasHeight(newH);
    setSelection(null);
    commitToHistory(clockwise ? "Rotate 90° CW" : "Rotate 90° CCW", undefined, undefined, newW, newH);
    requestAnimationFrame(() => fitCanvasToViewport(newW, newH));
  };

  const handleCropToSelection = () => {
    if (!selection || selection.rect.w < 2 || selection.rect.h < 2) return;
    const cropX = Math.max(0, Math.round(selection.rect.x));
    const cropY = Math.max(0, Math.round(selection.rect.y));
    const cropW = Math.min(canvasWidth - cropX, Math.round(selection.rect.w));
    const cropH = Math.min(canvasHeight - cropY, Math.round(selection.rect.h));
    if (cropW < 2 || cropH < 2) return;

    layers.forEach((layer) => {
      const c = canvasRef.current?.getLayerCanvas(layer.id);
      const ctx = c?.getContext("2d");
      if (!c || !ctx) return;
      const temp = document.createElement("canvas");
      temp.width = canvasWidth;
      temp.height = canvasHeight;
      temp.getContext("2d")?.drawImage(c, 0, 0);
      c.width = cropW;
      c.height = cropH;
      ctx.clearRect(0, 0, cropW, cropH);
      ctx.drawImage(temp, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
    });

    setCanvasWidth(cropW);
    setCanvasHeight(cropH);
    setSelection(null);
    commitToHistory(`Crop ${cropW}×${cropH}`, undefined, undefined, cropW, cropH);
  };

  const activeLayerIdx = layers.findIndex((l) => l.id === activeLayerId);

  return (
    <div className="ed-container">
      <TopMenuBar
        onNew={() => setShowNewDialog(true)}
        onOpen={handleLoadImage}
        onSave={handleSaveImage}
        onSaveAs={handleSaveImage}
        onExportHtml={handleExportHtmlReport}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onCutSelection={handleCutSelection}
        onCopySelection={handleCopySelection}
        onPasteSelection={handlePasteSelection}
        onFillSelection={handleFillSelection}
        onDeleteSelection={handleDeleteSelection}
        onSelectAll={() =>
          imageLoaded &&
          setSelection({
            type: "rect",
            rect: { x: 0, y: 0, w: canvasWidth, h: canvasHeight },
            transparent: false,
            moving: false,
            resizing: false,
          })
        }
        onDeselect={() => setSelection(null)}
        onZoomIn={() => transform.zoomTo(transform.transform.zoom + 0.25, viewportSize.width, viewportSize.height)}
        onZoomOut={() => transform.zoomTo(transform.transform.zoom - 0.25, viewportSize.width, viewportSize.height)}
        onZoomFit={() => fitCanvasToViewport(canvasWidth, canvasHeight)}
        onZoom100={() => {
          const inset = showRulers ? 20 : 0;
          transform.zoomTo100(canvasWidth, canvasHeight, viewportSize.width, viewportSize.height, inset, inset);
        }}
        onToggleRulers={() => setShowRulers((r) => !r)}
        onToggleGrid={() => setShowGrid((g) => !g)}
        onToggleStatusBar={() => setShowStatusBar((s) => !s)}
        onResize={() => setShowResizeDialog(true)}
        onFlipH={handleFlipH}
        onFlipV={handleFlipV}
        onRotateLeft={() => handleRotate90(false)}
        onRotateRight={() => handleRotate90(true)}
        onRotate180={handleRotate180}
        onCropToSelection={handleCropToSelection}
        onAddLayer={addLayer}
        onDuplicateLayer={duplicateLayer}
        onDeleteLayer={deleteLayer}
        onMergeDown={mergeDownLayer}
        onFlattenImage={flattenImage}
        onBakeAdjustments={() => {
          canvasRef.current?.bakeAdjustmentsToActiveLayer(adjustments);
          setAdjustments(DEFAULT_ADJUSTMENTS);
          commitToHistory("Bake adjustments");
        }}
        onFilterBlur={() => applyRustFilter("gaussian", 1.8)}
        onFilterSharpen={() => applyRustFilter("sharpen", 1.6)}
        onFilterEdge={() => applyRustFilter("sobel")}
        onFilterMedian={() => applyRustFilter("median", 1)}
        onFilterGrayscale={() => applyRustFilter("grayscale")}
        onFilterInvert={() => applyRustFilter("invert")}
        onAnalysisStainFull={() => runStainAnalysis(0, 0, canvasWidth, canvasHeight)}
        onApplyScaleBar={handleApplyScaleBar}
        onSendToRoiManager={handleSendToRoiManager}
        onCalibrateUmPerPx={() => {
          setCalibInput(umPerPx.toString());
          setShowCalibrateDialog(true);
        }}
        showRulers={showRulers}
        showGrid={showGrid}
        showStatusBar={showStatusBar}
        canUndo={canUndo}
        canRedo={canRedo}
        hasSelection={Boolean(selection)}
        hasClipboard={hasClipboard}
        canMergeDown={activeLayerIdx >= 0 && activeLayerIdx + 1 < layers.length}
        canDeleteLayer={layers.length > 1}
        imageLoaded={imageLoaded}
      />

      <ToolOptionsBar
        tool={tool}
        penColor={primaryColor}
        penThickness={penThickness}
        eraserThickness={eraserThickness}
        brushType={brushType}
        fillColor={fillColor}
        strokeColor={strokeColor}
        fontSize={fontSize}
        fontFamily={fontFamily}
        fontBold={fontBold}
        fontItalic={fontItalic}
        floodFillTolerance={floodFillTolerance}
        roundedRectRadius={roundedRectRadius}
        brushHardness={brushHardness}
        brushOpacity={brushOpacity}
        measureUnit={measureUnit}
        stainPreset={stainPreset}
        onPenColorChange={setPrimaryColor}
        onPenThicknessChange={setPenThickness}
        onEraserThicknessChange={setEraserThickness}
        onBrushTypeChange={setBrushType}
        onFillColorChange={setFillColor}
        onStrokeColorChange={setStrokeColor}
        onFontSizeChange={setFontSize}
        onFontFamilyChange={setFontFamily}
        onFontBoldChange={setFontBold}
        onFontItalicChange={setFontItalic}
        onFloodFillToleranceChange={setFloodFillTolerance}
        onRoundedRectRadiusChange={setRoundedRectRadius}
        onBrushHardnessChange={setBrushHardness}
        onBrushOpacityChange={setBrushOpacity}
        onMeasureUnitChange={setMeasureUnit}
        onStainPresetChange={(next) => {
          setStainPreset(next);
          if (next === "custom") setShowCustomStainDialog(true);
        }}
        onConfigureCustomStain={() => setShowCustomStainDialog(true)}
        systemFonts={systemFonts}
        imageLoaded={imageLoaded}
        onZoomFit={() => fitCanvasToViewport(canvasWidth, canvasHeight)}
        showRightPanel={showRightPanel}
        onToggleRightPanel={() => setShowRightPanel((p) => !p)}
      />

      <div className="flex-1 min-h-0 relative overflow-hidden flex">
        <LeftToolbar
          currentTool={tool}
          onToolChange={(t) => {
            setTool(t);
            setPolyPoints([]);
            setCurvePhase(null);
          }}
          onUndo={handleUndo}
          onRedo={handleRedo}
          canUndo={canUndo}
          canRedo={canRedo}
          onLoadImage={handleLoadImage}
          onSaveImage={handleSaveImage}
          onExportHtml={handleExportHtmlReport}
          imageLoaded={imageLoaded}
        />

        <div
          ref={containerRef}
          className="ed-canvas-wrapper"
          style={{ outline: isDragOver ? "2px dashed #32D5E8" : undefined }}
          onWheel={(e) => {
            e.preventDefault();
            transform.handleWheel(e);
          }}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onDoubleClick={handleDoubleClick}
          onMouseLeave={() => {
            transform.endPan();
            setMousePos({ x: -1, y: -1 });
          }}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div className="ed-aurora-bg"></div>

          {imageLoaded ? (
            <div
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: canvasWidth,
                height: canvasHeight,
                transform: `translate(${transform.transform.panX}px, ${transform.transform.panY}px) scale(${transform.transform.zoom})`,
                transformOrigin: "0 0",
                cursor: spaceHeld || tool === "pan" ? "grab" : undefined,
              }}
            >
              <DrawingCanvas
                ref={canvasRef}
                width={canvasWidth}
                height={canvasHeight}
                zoom={transform.transform.zoom}
                visible={true}
                layers={layers}
                activeLayerId={activeLayerId}
                adjustments={adjustments}
              />
              {selection && (
                <SelectionOverlay selection={selection} zoom={transform.transform.zoom} onUpdate={setSelection} />
              )}
              <GridOverlay
                zoom={transform.transform.zoom}
                panX={transform.transform.panX}
                panY={transform.transform.panY}
                canvasWidth={canvasWidth}
                canvasHeight={canvasHeight}
                gridSize={gridSize}
                visible={showGrid}
              />

              {/* Clone Stamp Source Crosshair */}
              {tool === "cloneStamp" && cloneSourceAnchor && (
                <div
                  className="absolute pointer-events-none rounded-full border-2 border-[#32D5E8]"
                  style={{
                    left: cloneSourceAnchor.x - 6 / transform.transform.zoom,
                    top: cloneSourceAnchor.y - 6 / transform.transform.zoom,
                    width: 12 / transform.transform.zoom,
                    height: 12 / transform.transform.zoom,
                    zIndex: 10001,
                  }}
                />
              )}

              {/* Inline Text / Pin Popover directly on canvas */}
              {inlineInput && (
                <div
                  className="absolute z-[10002] flex items-center gap-1 p-1.5 rounded-lg bg-[#151F30] border border-[#32D5E8] shadow-xl"
                  style={{
                    left: inlineInput.x,
                    top: Math.max(0, inlineInput.y - 36 / transform.transform.zoom),
                    transform: `scale(${1 / transform.transform.zoom})`,
                    transformOrigin: "top left",
                  }}
                  onMouseDown={(e) => e.stopPropagation()}
                >
                  <input
                    value={inlineInput.value}
                    onChange={(e) => setInlineInput((p) => (p ? { ...p, value: e.target.value } : null))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitInlineTextOrPin();
                      else if (e.key === "Escape") setInlineInput(null);
                    }}
                    placeholder={inlineInput.kind === "text" ? "Enter text..." : "Pin note..."}
                    className="bg-[#0B1220] text-[#E8EEF8] text-xs px-2 py-1 rounded border border-white/15 focus:outline-none w-44"
                    autoFocus
                  />
                  <button onClick={commitInlineTextOrPin} className="px-2 py-1 rounded bg-[#32D5E8] text-[#080D18] text-[11px] font-bold">
                    OK
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="absolute inset-0 z-10 flex items-center justify-center p-6 pointer-events-none">
              <div className="pointer-events-auto text-center text-white/50 p-10 ed-glass-panel rounded-2xl flex flex-col items-center max-w-md border border-white/[0.08] shadow-2xl">
                <div className="w-16 h-16 rounded-2xl bg-[#32D5E8]/10 border border-[#32D5E8]/20 flex items-center justify-center mb-5 shadow-[0_0_24px_rgba(50,213,232,0.15)]">
                  <Upload size={28} className="text-[#32D5E8]" />
                </div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/[0.04] border border-white/[0.08] text-[10px] uppercase tracking-wider text-[#32D5E8] font-semibold mb-2">
                  Digital Pathology Studio
                </div>
                <h2 className="text-xl font-bold text-[#E8EEF8] mb-1.5">Medical Image Editor</h2>
                <p className="text-xs text-[#8998AE] mb-6 leading-relaxed max-w-xs">
                  Drop an image here or open a slide to inspect, annotate layers, run deconvolution/filters, and sync ROIs.
                </p>
                <div className="flex items-center gap-3 w-full">
                  <button
                    onClick={handleLoadImage}
                    className="flex-1 py-2.5 px-4 rounded-xl font-semibold text-xs text-[#080D18] bg-[#32D5E8] hover:bg-[#32D5E8]/90 shadow-[0_0_20px_rgba(50,213,232,0.3)] transition-all cursor-pointer"
                  >
                    Open Image
                  </button>
                  <button
                    onClick={() => setShowNewDialog(true)}
                    className="flex-1 py-2.5 px-4 rounded-xl font-medium text-xs text-[#E8EEF8] bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] transition-all cursor-pointer"
                  >
                    New Canvas
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Pixel-accurate X / Y Rulers rendered cleanly above canvas */}
          {imageLoaded && (
            <Rulers
              zoom={transform.transform.zoom}
              panX={transform.transform.panX}
              panY={transform.transform.panY}
              canvasWidth={canvasWidth}
              canvasHeight={canvasHeight}
              viewportWidth={viewportSize.width}
              viewportHeight={viewportSize.height}
              mouseX={mousePos.x >= 0 ? mousePos.x : undefined}
              mouseY={mousePos.y >= 0 ? mousePos.y : undefined}
              showRulers={showRulers}
            />
          )}

          {/* Floating Cell Counter / Recorded ROI Pill */}
          {imageLoaded && (recordedRois.length > 0 || cellCountRef.current > 0) && (
            <div className="absolute bottom-3 left-7 z-20 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0B1220]/90 border border-white/10 text-[11px] text-[#E8EEF8] shadow-lg">
              <Sparkles size={12} className="text-[#20C997]" />
              <span>Cells: <strong>{cellCountRef.current}</strong> • ROIs: <strong>{recordedRois.length}</strong></span>
              <button
                onClick={handleSendToRoiManager}
                className="px-2 py-0.5 rounded bg-[#20C997]/20 text-[#20C997] border border-[#20C997]/40 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
              >
                <ArrowUpRight size={10} /> Send ROIs
              </button>
              <button
                onClick={() => {
                  cellCountRef.current = 0;
                  setRecordedRois([]);
                }}
                className="p-0.5 text-[#F16B75] hover:opacity-80 cursor-pointer"
                title="Clear counters"
              >
                <Trash2 size={11} />
              </button>
            </div>
          )}
        </div>

        {showRightPanel && (
          <RightBentoPanel
            layers={layers}
            activeLayerId={activeLayerId}
            onLayerSelect={setActiveLayerId}
            onLayerToggleVisibility={(id) =>
              setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, visible: !l.visible } : l)))
            }
            onLayerToggleLock={(id) =>
              setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, locked: !l.locked } : l)))
            }
            onLayerOpacityChange={(id, opacity) =>
              setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, opacity } : l)))
            }
            onLayerBlendModeChange={(id, blendMode: BlendMode) =>
              setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, blendMode } : l)))
            }
            onRenameLayer={(id, name) =>
              setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, name } : l)))
            }
            onAddLayer={addLayer}
            onDeleteLayer={deleteLayer}
            onDuplicateLayer={duplicateLayer}
            onMergeDownLayer={mergeDownLayer}
            adjustments={adjustments}
            onAdjustmentChange={(k, v) => setAdjustments((prev) => ({ ...prev, [k]: v }))}
            onResetAdjustments={() => setAdjustments(DEFAULT_ADJUSTMENTS)}
            onBakeAdjustments={() => {
              if (isActiveLayerLocked()) return;
              canvasRef.current?.bakeAdjustmentsToActiveLayer(adjustments);
              setAdjustments(DEFAULT_ADJUSTMENTS);
              commitToHistory("Bake tone adjustments");
              notif.success("Applied tone adjustments permanently to active layer.");
            }}
            primaryColor={primaryColor}
            secondaryColor={secondaryColor}
            onPrimaryChange={setPrimaryColor}
            onSecondaryChange={setSecondaryColor}
            onSwapColors={() => {
              setPrimaryColor(secondaryColor);
              setSecondaryColor(primaryColor);
            }}
            historyEntries={historyEntries}
            historyIndex={historyIndex}
            navigatorThumb={navigatorThumb}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onCollapse={() => setShowRightPanel(false)}
          />
        )}
      </div>

      {showStatusBar && (
        <StatusBar
          mouseX={mousePos.x}
          mouseY={mousePos.y}
          canvasWidth={canvasWidth}
          canvasHeight={canvasHeight}
          zoom={transform.transform.zoom}
          currentTool={tool}
          imageLoaded={imageLoaded}
          umPerPx={umPerPx}
          onZoomIn={() => transform.zoomIn(viewportSize.width, viewportSize.height)}
          onZoomOut={() => transform.zoomOut(viewportSize.width, viewportSize.height)}
          onZoomFit={() => fitCanvasToViewport(canvasWidth, canvasHeight)}
          onZoom100={() => {
            const inset = showRulers ? 20 : 0;
            transform.zoomTo100(canvasWidth, canvasHeight, viewportSize.width, viewportSize.height, inset, inset);
          }}
        />
      )}

      <NewCanvasDialog open={showNewDialog} onClose={() => setShowNewDialog(false)} onCreate={handleNewCanvas} />
      <ResizeDialog
        open={showResizeDialog}
        onClose={() => setShowResizeDialog(false)}
        onResize={handleResize}
        currentWidth={canvasWidth}
        currentHeight={canvasHeight}
      />

      {showCalibrateDialog && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="glass-panel rounded-xl p-5 w-[320px] border border-white/10 bg-[#151F30] space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-[#E8EEF8]">
              <Scale size={15} className="text-[#32D5E8]" /> Calibration (µm / pixel)
            </div>
            <input
              type="number"
              step={0.01}
              min={0.01}
              value={calibInput}
              onChange={(e) => setCalibInput(e.target.value)}
              className="glass-input w-full text-xs"
            />
            <div className="flex gap-1.5 text-[10px]">
              {[0.25, 0.5, 1.0].map((v) => (
                <button key={v} onClick={() => setCalibInput(v.toString())} className="btn-glass px-2 py-1">
                  {v === 0.25 ? "40× (0.25)" : v === 0.5 ? "20× (0.5)" : "10× (1.0)"}
                </button>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setShowCalibrateDialog(false)} className="btn-glass px-3 py-1.5 text-xs">
                Cancel
              </button>
              <button
                onClick={() => {
                  const parsed = parseFloat(calibInput);
                  if (parsed > 0) setUmPerPx(parsed);
                  setShowCalibrateDialog(false);
                }}
                className="btn-accent px-3 py-1.5 rounded-lg text-xs font-bold"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {showCustomStainDialog && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="glass-panel rounded-xl p-5 w-[420px] border border-white/10 bg-[#151F30] space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-[#E8EEF8]">
                <Sparkles size={15} className="text-[#32D5E8]" /> Custom Stain Deconvolution Vectors
              </div>
              <span className="text-[10px] text-[#8998AE]">Beer-Lambert OD</span>
            </div>
            <div className="space-y-2.5">
              {customStains.map((stain, idx) => (
                <div key={idx} className="p-2.5 rounded-lg bg-white/[0.03] border border-white/[0.08] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={stain.name}
                      onChange={(e) =>
                        setCustomStains((prev) =>
                          prev.map((s, i) => (i === idx ? { ...s, name: e.target.value } : s))
                        )
                      }
                      className="glass-input text-xs flex-1 py-1"
                      placeholder={`Stain ${idx + 1} name`}
                    />
                    <input
                      type="color"
                      title="Derive optical density vector from picked stain color"
                      onChange={(e) => {
                        const hex = e.target.value.replace("#", "");
                        const rr = parseInt(hex.slice(0, 2), 16);
                        const gg = parseInt(hex.slice(2, 4), 16);
                        const bb = parseInt(hex.slice(4, 6), 16);
                        const odr = -Math.log((Math.max(1, rr) + 1) / 256);
                        const odg = -Math.log((Math.max(1, gg) + 1) / 256);
                        const odb = -Math.log((Math.max(1, bb) + 1) / 256);
                        const norm = Math.hypot(odr, odg, odb) || 1;
                        setCustomStains((prev) =>
                          prev.map((s, i) =>
                            i === idx
                              ? {
                                  ...s,
                                  r: Number((odr / norm).toFixed(3)),
                                  g: Number((odg / norm).toFixed(3)),
                                  b: Number((odb / norm).toFixed(3)),
                                }
                              : s
                          )
                        );
                      }}
                      className="w-7 h-7 rounded border border-white/15 bg-transparent cursor-pointer"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-[11px]">
                    {(["r", "g", "b"] as const).map((ch) => (
                      <label key={ch} className="flex items-center gap-1 text-[#8998AE]">
                        <span className="uppercase font-mono">{ch}</span>
                        <input
                          type="number"
                          step={0.01}
                          value={stain[ch]}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value) || 0;
                            setCustomStains((prev) =>
                              prev.map((s, i) => (i === idx ? { ...s, [ch]: val } : s))
                            );
                          }}
                          className="glass-input w-full text-xs py-1 font-mono"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button onClick={() => setShowCustomStainDialog(false)} className="btn-accent px-3 py-1.5 rounded-lg text-xs font-bold">
                Apply Vectors
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
