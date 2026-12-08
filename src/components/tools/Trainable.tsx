import { useState, useRef, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { Brain, PenLine, Activity, Target, Upload, FileCode2, FolderInput } from "lucide-react";
import { getSessionValue, setSessionValue } from "../../lib/workspaceSession";
import { defaultExportPath } from "../../lib/exportPath";
import { useNotification } from "../../contexts/NotificationContext";
import { useAppSettings } from "../../hooks/useAppSettings";
import { useCaseContextStore } from "../../stores/case-context-store";
import AnnotateTab from "./trainable/AnnotateTab";
import TrainTab from "./trainable/TrainTab";
import PredictTab from "./trainable/PredictTab";
import { buildTrainableHtmlReport } from "./trainable/trainableHtmlReport";
import {
  LabelmeShape,
  ImageItem,
  TrainingClass,
  Tab,
  TrainArch,
  FeatureSettings,
  TrainingProgressPayload,
  TrainableModelMetadata,
  TrainableImagePayload,
  ClassMetric,
  DirectoryImageEntry,
  ImportedDatasetSummary,
  DetectionBoxResult,
  PixelOverlayPredictionResult,
  CachedImagePrediction,
  AnnotateViewPrefs,
  PredictViewPrefs,
  DEFAULT_CLASSES,
  SHAPE_COLORS,
  UI,
  generateId,
  getShapeColor,
} from "./trainable/types";

interface TrainableSessionState {
  tab: Tab;
  images: ImageItem[];
  selImgIdx: number;
  shapes: LabelmeShape[];
  dirtyLabels: boolean;
  classes: TrainingClass[];
  selLabel: string;
  detectionArch: TrainArch;
  yoloxSettings: {
    model_size: string;
    epochs: number;
    batch_size: number;
    learning_rate: number;
    optimizer: string;
    weight_decay: number;
    image_size: number;
    val_split: number;
    augment: boolean;
    patience: number;
    skip_unannotated?: boolean;
    output_dir: string;
  };
  hiddenLayersStr?: string;
  pixelFeatureSettings: FeatureSettings;
  trainStatusMsg: string;
  lossHistory: number[];
  valLossHistory: number[];
  valMetricHistory?: number[];
  runName?: string;
  currentEpoch: number;
  totalEpochs: number;
  latestValMap: number | null;
  elapsedMs: number;
  etaMs: number;
  bestValLoss: number | null;
  trainLogs: string[];
  predModelPath: string;
  predMeta: TrainableModelMetadata | null;
  annotatePrefs?: AnnotateViewPrefs;
  predictPrefs?: PredictViewPrefs;
  detectedBoxes?: DetectionBoxResult[];
  batchSummary?: Array<{ name: string; count: number }>;
}

export default function Trainable() {
  const notify = useNotification();
  const { settings } = useAppSettings();
  const activeCaseContext = useCaseContextStore((s) => s.activeContext);
  const initialSession = useRef(
    getSessionValue<Partial<TrainableSessionState>>("tab:trainable", {})
  ).current;

  const [tab, setTab] = useState<Tab>(() => initialSession.tab ?? "annotate");

  const [images, setImages] = useState<ImageItem[]>(() => initialSession.images ?? []);
  const [selImgIdx, setSelImgIdx] = useState<number>(() => initialSession.selImgIdx ?? -1);
  const [shapes, setShapes] = useState<LabelmeShape[]>(() => initialSession.shapes ?? []);
  const [dirtyLabels, setDirtyLabels] = useState<boolean>(
    () => initialSession.dirtyLabels ?? false
  );

  const [classes, setClasses] = useState<TrainingClass[]>(
    () => initialSession.classes ?? DEFAULT_CLASSES
  );
  const [selLabel, setSelLabel] = useState<string>(() => initialSession.selLabel ?? "Nucleus");

  // Training State
  const [detectionArch, setDetectionArch] = useState<TrainArch>(
    () => initialSession.detectionArch ?? "yolox"
  );
  const [yoloxSettings, setYoloxSettings] = useState(
    () =>
      initialSession.yoloxSettings ?? {
        model_size: "yolox-nano",
        epochs: 30,
        batch_size: 4,
        learning_rate: 0.001,
        optimizer: "adamw",
        weight_decay: 0.0001,
        image_size: 416,
        val_split: 0.2,
        augment: true,
        patience: 8,
        skip_unannotated: true,
        output_dir: "",
      }
  );
  const [runName, setRunName] = useState<string>(() => initialSession.runName ?? "");
  const [hiddenLayersStr, setHiddenLayersStr] = useState<string>(
    () => initialSession.hiddenLayersStr ?? "64, 32"
  );
  const [pixelFeatureSettings, setPixelFeatureSettings] = useState<FeatureSettings>(
    () =>
      initialSession.pixelFeatureSettings ?? {
        gaussian_enabled: true,
        gaussian_sigmas: [1.0, 2.0],
        sobel_enabled: true,
        sobel_sigmas: [1.0, 2.0],
        laplacian_enabled: true,
        laplacian_sigmas: [2.0, 4.0],
        stain_od_enabled: true,
        structure_tensor_enabled: false,
      }
  );

  const [isTraining, setIsTraining] = useState(false);
  const [trainStatusMsg, setTrainStatusMsg] = useState<string>(
    () => initialSession.trainStatusMsg ?? ""
  );
  const [lossHistory, setLossHistory] = useState<number[]>(
    () => initialSession.lossHistory ?? []
  );
  const [valLossHistory, setValLossHistory] = useState<number[]>(
    () => initialSession.valLossHistory ?? []
  );
  const [valMetricHistory, setValMetricHistory] = useState<number[]>(
    () => initialSession.valMetricHistory ?? []
  );
  const [currentEpoch, setCurrentEpoch] = useState<number>(
    () => initialSession.currentEpoch ?? 0
  );
  const [totalEpochs, setTotalEpochs] = useState<number>(() => initialSession.totalEpochs ?? 0);
  const [latestValMap, setLatestValMap] = useState<number | null>(
    () => initialSession.latestValMap ?? null
  );
  const [elapsedMs, setElapsedMs] = useState<number>(() => initialSession.elapsedMs ?? 0);
  const [etaMs, setEtaMs] = useState<number>(() => initialSession.etaMs ?? 0);
  const [bestValLoss, setBestValLoss] = useState<number | null>(
    () => initialSession.bestValLoss ?? null
  );
  const [trainLogs, setTrainLogs] = useState<string[]>(() => initialSession.trainLogs ?? []);
  const [lrHistory, setLrHistory] = useState<number[]>([]);
  const [perClassMetrics, setPerClassMetrics] = useState<ClassMetric[]>([]);
  const [confusionMatrix, setConfusionMatrix] = useState<number[][]>([]);
  const [backendTrainingActive, setBackendTrainingActive] = useState(false);

  // Predict State & View Preferences (persisted across tab switches & restarts)
  const [predModelPath, setPredModelPath] = useState<string>(
    () => initialSession.predModelPath ?? ""
  );
  const [predMeta, setPredMeta] = useState<TrainableModelMetadata | null>(
    () => initialSession.predMeta ?? null
  );
  const [annotatePrefs, setAnnotatePrefs] = useState<AnnotateViewPrefs>(
    () =>
      initialSession.annotatePrefs ?? {
        tool: "rectangle",
        brushWidth: 14,
        zoom: 100,
        brightness: 100,
        contrast: 100,
      }
  );
  const [predictPrefs, setPredictPrefs] = useState<PredictViewPrefs>(
    () =>
      initialSession.predictPrefs ?? {
        inferArch: initialSession.predMeta?.arch || initialSession.detectionArch || "yolox",
        confThreshold: 0.30,
        nmsThreshold: 0.45,
        tiledInference: false,
        showGtOverlay: true,
        maskOpacity: 0.65,
        zoom: 100,
      }
  );
  const [detectedBoxes, setDetectedBoxes] = useState<DetectionBoxResult[]>(
    () => initialSession.detectedBoxes ?? []
  );
  const [pixelResult, setPixelResult] = useState<PixelOverlayPredictionResult | null>(null);
  const [predictionsByPath, setPredictionsByPath] = useState<Record<string, CachedImagePrediction>>({});
  const [isDragOver, setIsDragOver] = useState(false);
  const [batchSummary, setBatchSummary] = useState<Array<{ name: string; count: number }>>(
    () => initialSession.batchSummary ?? []
  );

  const imgRef = useRef<HTMLImageElement | null>(null);
  const [imageTick, setImageTick] = useState(0);
  const loadSeqRef = useRef(0);
  const labelLoadSeqRef = useRef(0);
  const selectLockRef = useRef(false);

  const sel = selImgIdx >= 0 && selImgIdx < images.length ? images[selImgIdx] : null;

  useEffect(() => {
    let active = true;
    invoke<boolean>("get_trainable_training_status")
      .then((running) => {
        if (active) setBackendTrainingActive(running);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let unlistenFn: (() => void) | null = null;
    listen<TrainingProgressPayload>("training-progress", (event) => {
      const p = event.payload;
      setBackendTrainingActive(true);
      setCurrentEpoch(p.epoch);
      setTotalEpochs(p.total_epochs);
      setLossHistory((prev) => [...prev, p.loss]);
      setLrHistory((prev) => [...prev, p.lr ?? 0]);
      if (p.val_loss !== null && p.val_loss !== undefined) {
        setValLossHistory((prev) => [...prev, p.val_loss as number]);
      }
      if (p.val_map !== null && p.val_map !== undefined) {
        setLatestValMap(p.val_map);
        setValMetricHistory((prev) => [...prev, p.val_map as number]);
      }
      if (p.per_class_metrics && p.per_class_metrics.length > 0) {
        setPerClassMetrics(p.per_class_metrics);
      }
      if (p.confusion_matrix && p.confusion_matrix.length > 0) {
        setConfusionMatrix(p.confusion_matrix);
      }
      if (p.best_val_loss !== null && p.best_val_loss !== undefined) setBestValLoss(p.best_val_loss);
      setElapsedMs(p.elapsed_ms || 0);
      setEtaMs(p.eta_ms || 0);
      setTrainLogs((prev) => [...prev.slice(-149), `[${new Date().toLocaleTimeString()}] ${p.message}`]);
    })
      .then((unlisten) => {
        unlistenFn = unlisten;
      })
      .catch((err) => console.error("Event listener error:", err));

    return () => {
      if (unlistenFn) unlistenFn();
    };
  }, []);

  // Restore selected image preview on mount without wiping unsaved labels/shapes
  useEffect(() => {
    if (
      initialSession.selImgIdx !== undefined &&
      initialSession.selImgIdx >= 0 &&
      initialSession.images &&
      initialSession.images[initialSession.selImgIdx]?.path
    ) {
      void loadImg(initialSession.images[initialSession.selImgIdx].path, initialSession.selImgIdx);
    }
  }, []);

  // Derive a per-architecture default models directory rooted in AppData/settings
  const defaultOutputBase = settings.default_models_dir
    ? settings.default_models_dir.replace(/[\\/]detect$/i, "")
    : "";

  // Debounced quota-safe checkpoint of Trainable tab state for crash/exit recovery
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const compactShapes = shapes.map((s) => ({ ...s, mask: null }));
        setSessionValue<TrainableSessionState>("tab:trainable", {
          tab,
          images,
          selImgIdx,
          shapes: compactShapes,
          dirtyLabels,
          classes,
          selLabel,
          detectionArch,
          yoloxSettings,
          runName,
          hiddenLayersStr,
          pixelFeatureSettings,
          trainStatusMsg,
          lossHistory: lossHistory.slice(-200),
          valLossHistory: valLossHistory.slice(-200),
          valMetricHistory: valMetricHistory.slice(-200),
          currentEpoch,
          totalEpochs,
          latestValMap,
          elapsedMs,
          etaMs,
          bestValLoss,
          trainLogs: trainLogs.slice(-40),
          predModelPath,
          predMeta,
          annotatePrefs,
          predictPrefs,
          detectedBoxes: detectedBoxes.slice(0, 300),
          batchSummary: batchSummary.slice(0, 100),
        });
      } catch {
        // Ignore storage quota overflow without breaking UI
      }
    }, 450);
    return () => window.clearTimeout(timer);
  }, [
    tab,
    images,
    selImgIdx,
    shapes,
    dirtyLabels,
    classes,
    selLabel,
    detectionArch,
    yoloxSettings,
    runName,
    hiddenLayersStr,
    pixelFeatureSettings,
    trainStatusMsg,
    lossHistory,
    valLossHistory,
    valMetricHistory,
    currentEpoch,
    totalEpochs,
    latestValMap,
    elapsedMs,
    etaMs,
    bestValLoss,
    trainLogs,
    predModelPath,
    predMeta,
    annotatePrefs,
    predictPrefs,
    detectedBoxes,
    batchSummary,
  ]);

  const ensureClassesRegistered = useCallback((labels: string[]) => {
    const clean = labels.map((l) => l.trim()).filter(Boolean);
    if (clean.length === 0) return;
    setClasses((prev) => {
      const existing = new Set(prev.map((c) => c.name));
      const additions: TrainingClass[] = [];
      for (const lbl of clean) {
        if (!existing.has(lbl)) {
          existing.add(lbl);
          const nextId = prev.length + additions.length;
          additions.push({
            id: nextId,
            name: lbl,
            color: SHAPE_COLORS[nextId % SHAPE_COLORS.length],
          });
        }
      }
      return additions.length > 0 ? [...prev, ...additions] : prev;
    });
  }, []);

  const loadImg = useCallback(async (path: string, idxToUpdate: number): Promise<boolean> => {
    const seq = ++loadSeqRef.current;
    try {
      const info = await invoke<TrainableImagePayload>("load_trainable_image_info", { path });
      if (seq !== loadSeqRef.current) return false;
      return await new Promise<boolean>((resolve) => {
        const img = new window.Image();
        img.onload = () => {
          if (seq !== loadSeqRef.current) {
            resolve(false);
            return;
          }
          imgRef.current = img;
          setImages((prev) =>
            prev.map((item, idx) =>
              idx === idxToUpdate
                ? { ...item, width: img.width || info.width, height: img.height || info.height }
                : item
            )
          );
          setImageTick((t) => t + 1);
          resolve(true);
        };
        img.onerror = () => {
          if (seq === loadSeqRef.current) {
            imgRef.current = null;
            setImageTick((t) => t + 1);
            setTrainStatusMsg(`Failed to decode image preview: ${path.split(/[\\/]/).pop()}`);
            notify.error(`Failed to decode image preview: ${path.split(/[\\/]/).pop()}`);
          }
          resolve(false);
        };
        img.src = info.data_url;
      });
    } catch (e) {
      if (seq === loadSeqRef.current) {
        imgRef.current = null;
        setImageTick((t) => t + 1);
        const msg = String(e);
        setTrainStatusMsg(msg);
        notify.error(msg);
      }
      return false;
    }
  }, [notify]);

  const loadLabelsForImage = useCallback(
    async (imagePath: string) => {
      const seq = ++labelLoadSeqRef.current;
      try {
        const labelPath = await invoke<string>("get_label_file_path", { imagePath });
        if (seq !== labelLoadSeqRef.current) return;
        const exists = await invoke<boolean>("check_label_exists", { imagePath });
        if (seq !== labelLoadSeqRef.current) return;
        if (!exists) {
          setShapes([]);
          setDirtyLabels(false);
          return;
        }
        const file = await invoke<{
          shapes: Array<{
            label: string;
            points: number[][];
            group_id: number | null;
            description: string | null;
            shape_type: string;
            flags: Record<string, boolean> | null;
            mask: string | null;
            stroke_width?: number | null;
          }>;
        }>("load_labelme_json", { path: labelPath });
        if (seq !== labelLoadSeqRef.current) return;

        const loaded: LabelmeShape[] = (file.shapes || []).map((s) => ({
          label: s.label,
          points: s.points,
          group_id: s.group_id,
          description: s.description || "",
          shape_type: s.shape_type,
          flags: s.flags || {},
          mask: s.mask,
          stroke_width: typeof s.stroke_width === "number" ? s.stroke_width : undefined,
          id: generateId(),
          color: getShapeColor(s.label, classes),
          visible: true,
        }));
        ensureClassesRegistered(loaded.map((s) => s.label));
        setShapes(loaded);
        setDirtyLabels(false);
      } catch {
        if (seq === labelLoadSeqRef.current) {
          setShapes([]);
          setDirtyLabels(false);
        }
      }
    },
    [classes, ensureClassesRegistered]
  );

  const saveLabelsForCurrent = useCallback(async (): Promise<boolean> => {
    if (!sel) return true;
    try {
      const labelPath = await invoke<string>("get_label_file_path", { imagePath: sel.path });
      const exportShapes = shapes.map((s) => ({
        label: s.label,
        points: s.points,
        group_id: s.group_id,
        description: s.description || null,
        shape_type: s.shape_type,
        flags: s.flags,
        mask: s.mask,
        stroke_width: s.stroke_width ?? null,
      }));
      const w = imgRef.current?.width || sel.width || 640;
      const h = imgRef.current?.height || sel.height || 640;
      await invoke("save_labelme_json", {
        path: labelPath,
        shapes: exportShapes,
        imagePath: sel.name,
        imageWidth: w,
        imageHeight: h,
      });
      setDirtyLabels(false);
      setImages((prev) =>
        prev.map((im, i) =>
          i === selImgIdx
            ? { ...im, width: w, height: h, has_labels: shapes.length > 0, label_count: shapes.length }
            : im
        )
      );
      const msg = `Saved ${shapes.length} annotation(s) for ${sel.name}.`;
      setTrainStatusMsg(msg);
      notify.success(msg);
      return true;
    } catch (e: unknown) {
      const msg = `Save failed: ${String(e)}`;
      setTrainStatusMsg(msg);
      notify.error(msg);
      return false;
    }
  }, [sel, selImgIdx, shapes, notify]);

  const predictionsRef = useRef(predictionsByPath);
  predictionsRef.current = predictionsByPath;

  const selectImage = useCallback(
    async (newIdx: number) => {
      if (newIdx < 0 || newIdx >= images.length || selectLockRef.current) return;
      selectLockRef.current = true;
      try {
        if (dirtyLabels && sel) {
          const ok = await saveLabelsForCurrent();
          if (!ok) return;
        }
        setSelImgIdx(newIdx);
        const target = images[newIdx];
        const cached = predictionsRef.current[target.path];
        if (cached) {
          setDetectedBoxes(cached.boxes ?? []);
          setPixelResult(cached.pixelResult ?? null);
        } else {
          setDetectedBoxes([]);
          setPixelResult(null);
        }
        await Promise.all([loadImg(target.path, newIdx), loadLabelsForImage(target.path)]);
      } finally {
        selectLockRef.current = false;
      }
    },
    [images, dirtyLabels, sel, saveLabelsForCurrent, loadImg, loadLabelsForImage]
  );

  const dirtyRef = useRef({ dirtyLabels, sel, saveLabelsForCurrent });
  dirtyRef.current = { dirtyLabels, sel, saveLabelsForCurrent };

  const loadDatasetPaths = useCallback(
    async (paths: string[], toastLabel?: string) => {
      if (dirtyRef.current.dirtyLabels && dirtyRef.current.sel) {
        const ok = await dirtyRef.current.saveLabelsForCurrent();
        if (!ok) return;
      }
      const inspected = await invoke<DirectoryImageEntry[]>("inspect_trainable_directory", {
        paths,
      });
      setImages(inspected);
      setPredictionsByPath({});
      setDetectedBoxes([]);
      setPixelResult(null);
      setBatchSummary([]);
      if (inspected.length > 0) {
        setSelImgIdx(0);
        await Promise.all([
          loadImg(inspected[0].path, 0),
          loadLabelsForImage(inspected[0].path),
        ]);
        if (toastLabel) notify.success(`${toastLabel} (${inspected.length} image(s))`);
      } else {
        setSelImgIdx(-1);
        setShapes([]);
        setDirtyLabels(false);
        imgRef.current = null;
        setImageTick((t) => t + 1);
      }
    },
    [loadImg, loadLabelsForImage, notify]
  );

  // Tauri native drag & drop for image files or folders into Trainable Studio
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let mounted = true;
    getCurrentWebviewWindow()
      .onDragDropEvent(async (event) => {
        if (!mounted) return;
        if (event.payload.type === "over") setIsDragOver(true);
        else if (event.payload.type === "leave") setIsDragOver(false);
        else if (event.payload.type === "drop") {
          setIsDragOver(false);
          const paths = event.payload.paths || [];
          if (paths.length === 0) return;
          const imgExts = ["png", "jpg", "jpeg", "bmp", "tif", "tiff", "webp"];
          let resolvedPaths: string[] = paths.filter((p) => {
            const ext = p.split(".").pop()?.toLowerCase() || "";
            return imgExts.includes(ext);
          });
          if (resolvedPaths.length === 0 && paths.length === 1) {
            try {
              resolvedPaths = await invoke<string[]>("open_directory", { path: paths[0] });
            } catch {
              resolvedPaths = [];
            }
          }
          if (resolvedPaths.length === 0) {
            notify.warning("No supported images (PNG/JPG/TIFF/BMP/WebP) found in dropped item.");
            return;
          }
          try {
            await loadDatasetPaths(resolvedPaths, "Loaded dropped images");
          } catch (e) {
            notify.error(`Drop failed: ${String(e)}`);
          }
        }
      })
      .then((fn) => {
        if (mounted) unlisten = fn;
        else fn();
      })
      .catch(() => {});
    return () => {
      mounted = false;
      if (unlisten) unlisten();
    };
  }, [loadDatasetPaths, notify]);

  const openImages = async () => {
    const selected = await open({
      multiple: true,
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "bmp", "tif", "tiff", "webp"] }],
    });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    try {
      await loadDatasetPaths(paths, "Loaded image set");
    } catch (e) {
      notify.error(`Error opening images: ${String(e)}`);
    }
  };

  const openDir = async () => {
    const dir = await open({ directory: true });
    if (!dir || typeof dir !== "string") return;
    try {
      const paths = await invoke<string[]>("open_directory", { path: dir });
      await loadDatasetPaths(paths, "Loaded directory");
    } catch (e) {
      notify.error(`Error opening directory: ${String(e)}`);
    }
  };

  const importExternalDataset = async () => {
    const dir = await open({ directory: true, title: "Select YOLO, COCO, or Mask Dataset Folder" });
    if (!dir || typeof dir !== "string") return;
    try {
      setTrainStatusMsg("Scanning & importing external dataset (YOLO / COCO / Masks)...");
      const summary = await invoke<ImportedDatasetSummary>("import_external_dataset", { sourceDir: dir });
      if (summary.classes.length > 0) {
        ensureClassesRegistered(summary.classes);
        setSelLabel(summary.classes[0]);
      }
      await loadDatasetPaths(
        summary.image_paths,
        `Imported ${summary.format.toUpperCase()} dataset (${summary.labeled_images} labeled, ${summary.total_annotations} annotations)`
      );
    } catch (e) {
      notify.error(`Dataset import failed: ${String(e)}`);
    }
  };

  const handleImportFromRois = async () => {
    try {
      const imported = await invoke<Array<{ label: string; shape_type: string; points: number[][]; color: string }>>(
        "trainable_import_from_rois"
      );
      if (imported.length === 0) {
        setTrainStatusMsg("ROI Manager is currently empty.");
        return;
      }
      const mapped: LabelmeShape[] = imported.map((r) => ({
        label: r.label,
        points: r.points,
        group_id: null,
        description: "Imported from ROI Manager",
        shape_type: r.shape_type,
        flags: {},
        mask: null,
        id: generateId(),
        color: r.color || getShapeColor(r.label, classes),
        visible: true,
      }));
      ensureClassesRegistered(mapped.map((m) => m.label));
      setShapes((prev) => [...prev, ...mapped]);
      setDirtyLabels(true);
      const msg = `Imported ${mapped.length} ROI(s) into current annotations.`;
      setTrainStatusMsg(msg);
      notify.success(msg);
    } catch (e: unknown) {
      const msg = `ROI Import error: ${String(e)}`;
      setTrainStatusMsg(msg);
      notify.error(msg);
    }
  };

  const handleSendAnnotationsToRois = async () => {
    if (!sel || shapes.length === 0) return;
    try {
      const count = await invoke<number>("trainable_send_to_rois", {
        imagePath: sel.path,
        shapes: shapes.map((s) => ({
          label: s.label,
          shape_type: s.shape_type,
          points: s.points,
          color: s.color,
        })),
      });
      const msg = `Sent ${count} annotation(s) to Workspace ROI Manager.`;
      setTrainStatusMsg(msg);
      notify.success(msg);
    } catch (e: unknown) {
      const msg = `Send to ROI error: ${String(e)}`;
      setTrainStatusMsg(msg);
      notify.error(msg);
    }
  };

  const handlePromoteDetectionsToAnnotations = (boxes: DetectionBoxResult[]) => {
    if (boxes.length === 0) return;
    const promoted: LabelmeShape[] = boxes.map((b) => ({
      label: b.class_name,
      points: [
        [b.x1, b.y1],
        [b.x2, b.y2],
      ],
      group_id: null,
      description: `Predicted (${(b.confidence * 100).toFixed(1)}%)`,
      shape_type: "rectangle",
      flags: {},
      mask: null,
      id: generateId(),
      color: getShapeColor(b.class_name, classes),
      visible: true,
    }));
    ensureClassesRegistered(promoted.map((p) => p.label));
    setShapes((prev) => [...prev, ...promoted]);
    setDirtyLabels(true);
    setTab("annotate");
    const msg = `Promoted ${promoted.length} detected box(es) to Tab 1 for Active Learning review.`;
    setTrainStatusMsg(msg);
    notify.info(msg);
  };

  const handleSendDetectionsToRois = async (boxes: DetectionBoxResult[]) => {
    if (!sel || boxes.length === 0) return;
    try {
      const count = await invoke<number>("trainable_send_to_rois", {
        imagePath: sel.path,
        shapes: boxes.map((b) => ({
          label: b.class_name,
          shape_type: "rectangle",
          points: [
            [b.x1, b.y1],
            [b.x2, b.y2],
          ],
          color: getShapeColor(b.class_name, classes),
        })),
      });
      const msg = `Sent ${count} detected box(es) to Workspace ROI Manager.`;
      setTrainStatusMsg(msg);
      notify.success(msg);
    } catch (e: unknown) {
      const msg = `Send detections to ROI error: ${String(e)}`;
      setTrainStatusMsg(msg);
      notify.error(msg);
    }
  };

  const handleExportHtmlReport = async () => {
    try {
      const base = (sel?.name || "trainable_session").replace(/\.[^/.]+$/, "");
      const outPath = await save({
        defaultPath: defaultExportPath(settings.reports_dir, `${base}_trainable_report.html`),
        filters: [{ name: "Interactive HTML Report", extensions: ["html", "htm"] }],
      });
      if (!outPath) return;
      const html = buildTrainableHtmlReport({
        activeTab: tab,
        images,
        activeImage: sel ?? null,
        activeImageDataUrl: imgRef.current?.src || "",
        classes,
        gtShapes: shapes,
        detectionArch,
        yoloxSettings,
        lossHistory,
        valLossHistory,
        currentEpoch,
        totalEpochs,
        latestValMap,
        bestValLoss,
        elapsedMs,
        trainLogs,
        inferArch: predictPrefs.inferArch,
        predModelPath,
        predMeta,
        confThreshold: predictPrefs.confThreshold,
        nmsThreshold: predictPrefs.nmsThreshold,
        detectedBoxes,
        pixelResult,
        batchSummary,
      });
      await invoke("write_text_file", { path: outPath, content: html });
      notify.success("Interactive Trainable HTML report saved.");
    } catch (e) {
      notify.error(`HTML report export failed: ${String(e)}`);
    }
  };

  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        height: "100%",
        width: "100%",
        minHeight: 0,
        overflow: "hidden",
        background: UI.panelBg,
        color: UI.text1,
        fontFamily: "Inter, system-ui, sans-serif",
      }}
    >
      {isDragOver && (
        <div
          style={{
            position: "absolute",
            inset: 10,
            zIndex: 2000,
            borderRadius: 12,
            border: `2px dashed ${UI.accent}`,
            background: "color-mix(in srgb, var(--color-bg-0) 85%, transparent)",
            backdropFilter: "blur(6px)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            pointerEvents: "none",
          }}
        >
          <Upload size={28} style={{ color: UI.accent }} />
          <div style={{ fontSize: 13, fontWeight: 700, color: UI.text1 }}>
            Drop images or folder to load into Trainable Studio
          </div>
        </div>
      )}
      {/* Top Studio Header Bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "8px 16px",
          background: UI.cardBg,
          borderBottom: `1px solid ${UI.border}`,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flexShrink: 0 }}>
          <Brain size={18} style={{ color: UI.accent, flexShrink: 0 }} />
          <span style={{ fontWeight: 700, fontSize: 13.5, letterSpacing: 0.2, whiteSpace: "nowrap" }}>
            Deep Vision Studio
          </span>
          <span
            style={{
              fontSize: 10,
              padding: "2px 7px",
              borderRadius: 99,
              background: "rgba(50, 213, 232, 0.12)",
              border: "1px solid rgba(50, 213, 232, 0.3)",
              color: UI.accent,
              fontWeight: 700,
              whiteSpace: "nowrap",
            }}
          >
            Burn + YOLO26
          </span>
        </div>

        {/* Main 3 Tabs */}
        <div style={{ display: "flex", background: UI.elevatedBg, padding: 3, borderRadius: 8, gap: 2, border: `1px solid ${UI.border}`, flexShrink: 0 }}>
          {(
            [
              { id: "annotate", label: "1. Annotate & Label", icon: <PenLine size={13} /> },
              { id: "train", label: "2. Train & Analytics", icon: <Activity size={13} /> },
              { id: "predict", label: "3. Predict & Evaluate", icon: <Target size={13} /> },
            ] as const
          ).map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  if (dirtyLabels && sel) void saveLabelsForCurrent();
                  setTab(t.id);
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "5px 11px",
                  borderRadius: 6,
                  border: active ? `1px solid ${UI.accent}` : "1px solid transparent",
                  outline: "none",
                  cursor: "pointer",
                  fontSize: 11.5,
                  fontWeight: active ? 700 : 500,
                  whiteSpace: "nowrap",
                  background: active ? "rgba(50, 213, 232, 0.16)" : "transparent",
                  color: active ? UI.accent : UI.text2,
                  transition: "all 0.15s ease",
                }}
              >
                {t.icon}
                {t.label}
              </button>
            );
          })}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11, color: UI.text2, flexShrink: 0 }}>
          {activeCaseContext?.imagePath && (
            <button
              type="button"
              onClick={() => void loadDatasetPaths([activeCaseContext.imagePath!], "Loaded active case slide")}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 5,
                padding: "4px 8px",
                borderRadius: 6,
                border: `1px solid ${UI.success}`,
                background: "rgba(32, 201, 151, 0.14)",
                color: UI.success,
                fontSize: 11,
                fontWeight: 600,
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
              title={`Load slide from Case ${activeCaseContext.accessionNumber}`}
            >
              <FolderInput size={12} /> Case {activeCaseContext.accessionNumber}
            </button>
          )}
          {trainStatusMsg && (
            <span
              style={{
                maxWidth: 165,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                padding: "3px 7px",
                borderRadius: 6,
                background: UI.elevatedBg,
                border: `1px solid ${UI.borderStrong}`,
                color: UI.text1,
              }}
              title={trainStatusMsg}
            >
              {trainStatusMsg}
            </span>
          )}
          <span style={{ whiteSpace: "nowrap" }}>{images.length > 0 ? `${images.length} Image(s)` : "No Dataset"}</span>
          <button
            type="button"
            onClick={handleExportHtmlReport}
            disabled={images.length === 0 && lossHistory.length === 0 && detectedBoxes.length === 0 && !pixelResult}
            title="Export Interactive HTML Report"
            style={{
              display: "flex",
              alignItems: "center",
              gap: 5,
              padding: "5px 10px",
              borderRadius: 6,
              whiteSpace: "nowrap",
              border:
                images.length === 0 && lossHistory.length === 0 && detectedBoxes.length === 0 && !pixelResult
                  ? `1px solid ${UI.border}`
                  : "none",
              background:
                images.length === 0 && lossHistory.length === 0 && detectedBoxes.length === 0 && !pixelResult
                  ? UI.elevatedBg
                  : UI.accent,
              color:
                images.length === 0 && lossHistory.length === 0 && detectedBoxes.length === 0 && !pixelResult
                  ? UI.text3
                  : "#080D18",
              fontSize: 11,
              fontWeight: 700,
              cursor:
                images.length === 0 && lossHistory.length === 0 && detectedBoxes.length === 0 && !pixelResult
                  ? "not-allowed"
                  : "pointer",
            }}
          >
            <FileCode2 size={13} /> HTML Report
          </button>
        </div>
      </div>

      <div style={{ display: tab === "annotate" ? "flex" : "none", flex: 1, minHeight: 0, overflow: "hidden" }}>
        <AnnotateTab
          isActive={tab === "annotate"}
          images={images}
          setImages={setImages}
          selImgIdx={selImgIdx}
          shapes={shapes}
          setShapes={setShapes}
          classes={classes}
          setClasses={setClasses}
          selLabel={selLabel}
          setSelLabel={setSelLabel}
          detectionArch={detectionArch}
          imgRef={imgRef}
          imageTick={imageTick}
          dirtyLabels={dirtyLabels}
          setDirtyLabels={setDirtyLabels}
          viewPrefs={annotatePrefs}
          setViewPrefs={setAnnotatePrefs}
          onOpenImages={openImages}
          onOpenDir={openDir}
          onImportDataset={importExternalDataset}
          onSelectImage={selectImage}
          onSaveLabels={saveLabelsForCurrent}
          onImportFromRois={handleImportFromRois}
          onSendToRois={handleSendAnnotationsToRois}
          onStatusMessage={(m) => setTrainStatusMsg(m)}
        />
      </div>

      <div style={{ display: tab === "train" ? "flex" : "none", flex: 1, minHeight: 0, overflow: "hidden" }}>
        <TrainTab
          images={images}
          selImgIdx={selImgIdx}
          shapes={shapes}
          classes={classes}
          dirtyLabels={dirtyLabels}
          imgRef={imgRef}
          defaultOutputBase={defaultOutputBase}
          onSaveLabels={saveLabelsForCurrent}
          detectionArch={detectionArch}
          setDetectionArch={setDetectionArch}
          yoloxSettings={yoloxSettings}
          setYoloxSettings={setYoloxSettings}
          runName={runName}
          setRunName={setRunName}
          hiddenLayersStr={hiddenLayersStr}
          setHiddenLayersStr={setHiddenLayersStr}
          pixelFeatureSettings={pixelFeatureSettings}
          setPixelFeatureSettings={setPixelFeatureSettings}
          isTraining={isTraining}
          setIsTraining={setIsTraining}
          trainStatusMsg={trainStatusMsg}
          setTrainStatusMsg={setTrainStatusMsg}
          lossHistory={lossHistory}
          setLossHistory={setLossHistory}
          valLossHistory={valLossHistory}
          setValLossHistory={setValLossHistory}
          valMetricHistory={valMetricHistory}
          setValMetricHistory={setValMetricHistory}
          currentEpoch={currentEpoch}
          setCurrentEpoch={setCurrentEpoch}
          totalEpochs={totalEpochs}
          setTotalEpochs={setTotalEpochs}
          latestValMap={latestValMap}
          setLatestValMap={setLatestValMap}
          elapsedMs={elapsedMs}
          setElapsedMs={setElapsedMs}
          etaMs={etaMs}
          setEtaMs={setEtaMs}
          bestValLoss={bestValLoss}
          setBestValLoss={setBestValLoss}
          trainLogs={trainLogs}
          setTrainLogs={setTrainLogs}
          lrHistory={lrHistory}
          setLrHistory={setLrHistory}
          perClassMetrics={perClassMetrics}
          setPerClassMetrics={setPerClassMetrics}
          confusionMatrix={confusionMatrix}
          setConfusionMatrix={setConfusionMatrix}
          backendTrainingActive={backendTrainingActive}
          setBackendTrainingActive={setBackendTrainingActive}
          onModelTrained={(path, meta) => {
            setPredModelPath(path);
            setPredMeta(meta || null);
            if (meta?.arch) {
              setPredictPrefs((p) => ({ ...p, inferArch: meta.arch }));
            }
            if (meta?.feature_settings) {
              setPixelFeatureSettings(meta.feature_settings);
            }
          }}
          onGoToPredict={() => setTab("predict")}
        />
      </div>

      <div style={{ display: tab === "predict" ? "flex" : "none", flex: 1, minHeight: 0, overflow: "hidden" }}>
        <PredictTab
          isActive={tab === "predict"}
          images={images}
          selImgIdx={selImgIdx}
          shapes={shapes}
          classes={classes}
          imgRef={imgRef}
          imageTick={imageTick}
          defaultOutputBase={defaultOutputBase}
          predModelPath={predModelPath}
          setPredModelPath={setPredModelPath}
          predMeta={predMeta}
          setPredMeta={setPredMeta}
          yoloxSettings={yoloxSettings}
          pixelFeatureSettings={pixelFeatureSettings}
          setPixelFeatureSettings={setPixelFeatureSettings}
          predictPrefs={predictPrefs}
          setPredictPrefs={setPredictPrefs}
          detectedBoxes={detectedBoxes}
          setDetectedBoxes={setDetectedBoxes}
          pixelResult={pixelResult}
          setPixelResult={setPixelResult}
          predictionsByPath={predictionsByPath}
          setPredictionsByPath={setPredictionsByPath}
          batchSummary={batchSummary}
          setBatchSummary={setBatchSummary}
          onPromoteDetectionsToAnnotations={handlePromoteDetectionsToAnnotations}
          onSendDetectionsToRois={handleSendDetectionsToRois}
          onSelectImage={selectImage}
          onSyncModelClasses={(modelClasses) => {
            ensureClassesRegistered(modelClasses);
            notify.success("Synced model classes to annotation palette.");
          }}
          onExportHtmlReport={handleExportHtmlReport}
        />
      </div>
    </div>
  );
}
