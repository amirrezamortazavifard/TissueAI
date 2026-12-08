import React, { useState, useRef, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  Target,
  Upload,
  Loader2,
  ZoomIn,
  ZoomOut,
  Maximize,
  Sparkles,
  ArrowUpRight,
  Layers,
  CheckCircle2,
  Trash2,
  Square as StopIcon,
  RefreshCw,
  Download,
  FileCode2,
} from "lucide-react";
import { useNotification } from "../../../contexts/NotificationContext";
import EvalAnalyticsCard, { PixelEvalAnalyticsCard, type EvalSummary } from "./predict/EvalAnalyticsCard";
import { ToggleSwitch } from "./ui/Primitives";
import {
  ImageItem,
  LabelmeShape,
  TrainingClass,
  TrainArch,
  FeatureSettings,
  TrainableModelMetadata,
  TrainableModelListItem,
  DetectionBoxResult,
  PixelOverlayPredictionResult,
  CachedImagePrediction,
  PredictViewPrefs,
  UI,
  getShapeColor,
  contrastTextForHex,
  shapeToPixelBox,
  computeBoxIou,
} from "./types";

interface PredictTabProps {
  isActive?: boolean;
  images: ImageItem[];
  selImgIdx: number;
  shapes: LabelmeShape[];
  classes: TrainingClass[];
  imgRef: React.MutableRefObject<HTMLImageElement | null>;
  imageTick: number;
  defaultOutputBase: string;
  predModelPath: string;
  setPredModelPath: (path: string) => void;
  predMeta: TrainableModelMetadata | null;
  setPredMeta: (meta: TrainableModelMetadata | null) => void;
  yoloxSettings: { model_size: string; image_size: number };
  pixelFeatureSettings: FeatureSettings;
  setPixelFeatureSettings: React.Dispatch<React.SetStateAction<FeatureSettings>>;
  predictPrefs: PredictViewPrefs;
  setPredictPrefs: React.Dispatch<React.SetStateAction<PredictViewPrefs>>;
  detectedBoxes: DetectionBoxResult[];
  setDetectedBoxes: React.Dispatch<React.SetStateAction<DetectionBoxResult[]>>;
  pixelResult: PixelOverlayPredictionResult | null;
  setPixelResult: React.Dispatch<React.SetStateAction<PixelOverlayPredictionResult | null>>;
  predictionsByPath: Record<string, CachedImagePrediction>;
  setPredictionsByPath: React.Dispatch<React.SetStateAction<Record<string, CachedImagePrediction>>>;
  batchSummary: Array<{ name: string; count: number }>;
  setBatchSummary: React.Dispatch<React.SetStateAction<Array<{ name: string; count: number }>>>;
  onPromoteDetectionsToAnnotations: (boxes: DetectionBoxResult[]) => void;
  onSendDetectionsToRois: (boxes: DetectionBoxResult[]) => Promise<void>;
  onSelectImage: (idx: number) => void;
  onSyncModelClasses?: (modelClasses: string[]) => void;
  onExportHtmlReport?: () => void;
}

export default function PredictTab({
  isActive = true,
  images,
  selImgIdx,
  shapes,
  classes,
  imgRef,
  imageTick,
  predModelPath,
  setPredModelPath,
  predMeta,
  setPredMeta,
  yoloxSettings,
  pixelFeatureSettings,
  setPixelFeatureSettings,
  defaultOutputBase,
  predictPrefs,
  setPredictPrefs,
  detectedBoxes,
  setDetectedBoxes,
  pixelResult,
  setPixelResult,
  predictionsByPath,
  setPredictionsByPath,
  batchSummary,
  setBatchSummary,
  onPromoteDetectionsToAnnotations,
  onSendDetectionsToRois,
  onSelectImage,
  onSyncModelClasses,
  onExportHtmlReport,
}: PredictTabProps) {
  const notify = useNotification();
  const {
    inferArch,
    confThreshold,
    nmsThreshold,
    tiledInference,
    showGtOverlay,
    maskOpacity,
    zoom,
  } = predictPrefs;
  const setInferArch = useCallback(
    (arch: TrainArch) => setPredictPrefs((p) => ({ ...p, inferArch: arch })),
    [setPredictPrefs]
  );
  const setConfThreshold = useCallback(
    (v: number) => setPredictPrefs((p) => ({ ...p, confThreshold: v })),
    [setPredictPrefs]
  );
  const setNmsThreshold = useCallback(
    (v: number) => setPredictPrefs((p) => ({ ...p, nmsThreshold: v })),
    [setPredictPrefs]
  );
  const setTiledInference = useCallback(
    (v: boolean) => setPredictPrefs((p) => ({ ...p, tiledInference: v })),
    [setPredictPrefs]
  );
  const setShowGtOverlay = useCallback(
    (v: boolean) => setPredictPrefs((p) => ({ ...p, showGtOverlay: v })),
    [setPredictPrefs]
  );
  const setMaskOpacity = useCallback(
    (v: number) => setPredictPrefs((p) => ({ ...p, maskOpacity: v })),
    [setPredictPrefs]
  );
  const setZoom = useCallback(
    (next: number | ((prev: number) => number)) =>
      setPredictPrefs((p) => ({ ...p, zoom: typeof next === "function" ? next(p.zoom) : next })),
    [setPredictPrefs]
  );

  const [isInferring, setIsInferring] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(null);
  const batchCancelRef = useRef(false);
  const [hoveredBoxIdx, setHoveredBoxIdx] = useState<number>(-1);
  const [selectedBoxIdx, setSelectedBoxIdx] = useState<number>(-1);
  const [savedModels, setSavedModels] = useState<TrainableModelListItem[]>([]);
  const [isScanningModels, setIsScanningModels] = useState(false);
  const [panState, setPanState] = useState<{
    active: boolean;
    clientX: number;
    clientY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const [inferStatusMsg, setInferStatusMsg] = useState("");
  const [evalMetrics, setEvalMetrics] = useState<EvalSummary | null>(null);

  const inferCanvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const overlayImgRef = useRef<HTMLImageElement | null>(null);

  const sel = selImgIdx >= 0 && selImgIdx < images.length ? images[selImgIdx] : null;

  const refreshSavedModels = useCallback(async () => {
    setIsScanningModels(true);
    try {
      const extras = defaultOutputBase
        ? [
            `${defaultOutputBase}/yolox`,
            `${defaultOutputBase}/ssd`,
            `${defaultOutputBase}/pixel_segmentation`,
            `${defaultOutputBase}/ultralytics`,
          ]
        : null;
      const items = await invoke<TrainableModelListItem[]>("list_trainable_models", {
        extraDirs: extras,
      });
      setSavedModels(items);
    } catch {
      setSavedModels([]);
    } finally {
      setIsScanningModels(false);
    }
  }, [defaultOutputBase]);

  useEffect(() => {
    void refreshSavedModels();
  }, [refreshSavedModels, predModelPath]);

  useEffect(() => {
    if (predMeta?.arch) {
      setInferArch(predMeta.arch);
    }
    if (predMeta?.feature_settings) {
      setPixelFeatureSettings(predMeta.feature_settings);
    }
  }, [predMeta, setInferArch, setPixelFeatureSettings]);

  const effectiveClasses = predMeta?.classes?.length
    ? predMeta.classes
    : classes.filter((c) => c.name.trim().toLowerCase() !== "background").map((c) => c.name);

  const isPixelInfer = inferArch === "pixel_mlp" || inferArch === "pixel_rf";

  // Class-aware Precision / Recall / F1 against Tab 1 GT annotations on current image
  useEffect(() => {
    const img = imgRef.current;
    if (!img || isPixelInfer || shapes.length === 0 || detectedBoxes.length === 0) {
      setEvalMetrics(null);
      return;
    }
    const gtBoxes = shapes
      .map((s) => {
        const b = shapeToPixelBox(s, img.width, img.height);
        return b ? { ...b, label: s.label } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (gtBoxes.length === 0) {
      setEvalMetrics(null);
      return;
    }

    const matchedGt = new Array(gtBoxes.length).fill(false);
    let tp = 0;
    let fp = 0;
    let iouSum = 0;
    const perClassMap: Record<string, { tp: number; fp: number; fn: number }> = {};
    const ensureRow = (name: string) => {
      if (!perClassMap[name]) perClassMap[name] = { tp: 0, fp: 0, fn: 0 };
      return perClassMap[name];
    };

    for (const p of detectedBoxes) {
      let bestIou = 0;
      let bestGi = -1;
      gtBoxes.forEach((g, gi) => {
        if (matchedGt[gi]) return;
        if (g.label.trim().toLowerCase() !== p.class_name.trim().toLowerCase()) return;
        const iou = computeBoxIou(p, g);
        if (iou > bestIou) {
          bestIou = iou;
          bestGi = gi;
        }
      });
      if (bestIou >= 0.5 && bestGi >= 0) {
        matchedGt[bestGi] = true;
        tp++;
        iouSum += bestIou;
        ensureRow(p.class_name).tp++;
      } else {
        fp++;
        ensureRow(p.class_name).fp++;
      }
    }
    gtBoxes.forEach((g, gi) => {
      if (!matchedGt[gi]) {
        ensureRow(g.label).fn++;
      }
    });
    const fn = gtBoxes.length - tp;
    const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
    const recall = gtBoxes.length > 0 ? tp / gtBoxes.length : 0;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
    const perClass = Object.entries(perClassMap).map(([className, c]) => {
      const cp = c.tp + c.fp > 0 ? c.tp / (c.tp + c.fp) : 0;
      const cr = c.tp + c.fn > 0 ? c.tp / (c.tp + c.fn) : 0;
      const cf1 = cp + cr > 0 ? (2 * cp * cr) / (cp + cr) : 0;
      return { className, ...c, precision: cp, recall: cr, f1: cf1 };
    });
    setEvalMetrics({
      tp,
      fp,
      fn,
      precision,
      recall,
      f1,
      meanIou: tp > 0 ? iouSum / tp : 0,
      perClass,
    });
  }, [detectedBoxes, shapes, isPixelInfer, imgRef, imageTick]);

  const drawInferenceOverlay = useCallback(() => {
    const cv = inferCanvasRef.current;
    const img = imgRef.current;
    if (!cv || !img || img.width === 0) return;

    cv.width = img.width;
    cv.height = img.height;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.drawImage(img, 0, 0);

    // Pixel segmentation overlay
    if (isPixelInfer && overlayImgRef.current) {
      ctx.save();
      ctx.globalAlpha = maskOpacity;
      ctx.drawImage(overlayImgRef.current, 0, 0, img.width, img.height);
      ctx.restore();
    }

    const invScale = Math.max(0.55, 100 / Math.max(zoom, 15));
    const lwBase = Math.max(1.5, 2 * invScale);

    // Optional dashed Ground Truth overlay for comparison
    if (showGtOverlay && !isPixelInfer) {
      ctx.save();
      ctx.setLineDash([6 * invScale, 4 * invScale]);
      ctx.lineWidth = lwBase;
      ctx.strokeStyle = "#20C997";
      shapes.forEach((s) => {
        const b = shapeToPixelBox(s, img.width, img.height);
        if (!b) return;
        ctx.strokeRect(b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1);
      });
      ctx.restore();
    }

    // Predicted detection bounding boxes
    if (!isPixelInfer) {
      detectedBoxes.forEach((b, idx) => {
        const isHovered = idx === hoveredBoxIdx || idx === selectedBoxIdx;
        const color = getShapeColor(b.class_name, classes);
        ctx.save();
        if (isHovered) {
          ctx.strokeStyle = "#080D18";
          ctx.lineWidth = lwBase * 2.5;
          ctx.strokeRect(b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1);
        }
        ctx.strokeStyle = isHovered ? "#FFFFFF" : color;
        ctx.lineWidth = isHovered ? lwBase * 1.45 : lwBase;
        ctx.strokeRect(b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1);

        const labelText = `${b.class_name} ${(b.confidence * 100).toFixed(0)}%`;
        const fontSize = Math.round(11 * invScale);
        ctx.font = `700 ${fontSize}px Inter, sans-serif`;
        const padX = 5 * invScale;
        const th = fontSize + 6 * invScale;
        const tw = ctx.measureText(labelText).width + padX * 2;
        const tx = Math.max(0, Math.min(cv.width - tw, b.x1));
        const ty = b.y1 >= th ? b.y1 - th : Math.min(cv.height - th, b.y1);
        ctx.fillStyle = color;
        ctx.fillRect(tx, ty, tw, th);
        ctx.fillStyle = contrastTextForHex(color);
        ctx.fillText(labelText, tx + padX, ty + fontSize + 1 * invScale);
        ctx.restore();
      });
    }
  }, [detectedBoxes, classes, shapes, showGtOverlay, isPixelInfer, maskOpacity, imgRef, hoveredBoxIdx, selectedBoxIdx, imageTick, zoom]);

  // Sync pixel overlay image reference cleanly whenever pixelResult changes (or clears on slide switch!)
  useEffect(() => {
    if (!pixelResult?.overlay_data_url) {
      overlayImgRef.current = null;
      drawInferenceOverlay();
      return;
    }
    const ov = new window.Image();
    ov.onload = () => {
      overlayImgRef.current = ov;
      drawInferenceOverlay();
    };
    ov.src = pixelResult.overlay_data_url;
  }, [pixelResult, drawInferenceOverlay]);

  // Reset box selection and auto-fit newly loaded image on Predict canvas when visible
  const lastAutoFitKeyRef = useRef("");
  useEffect(() => {
    setHoveredBoxIdx(-1);
    setSelectedBoxIdx(-1);
    if (!isActive || selImgIdx < 0 || imageTick === 0) return;
    const fitKey = `${selImgIdx}:${imageTick}`;
    if (lastAutoFitKeyRef.current === fitKey) return;
    const t = window.setTimeout(() => {
      const c = containerRef.current;
      const img = imgRef.current;
      if (!c || !img || img.width === 0 || c.clientWidth < 60 || c.clientHeight < 60) return;
      lastAutoFitKeyRef.current = fitKey;
      const pct = Math.floor(
        Math.min((c.clientWidth - 32) / img.width, (c.clientHeight - 32) / img.height) * 100
      );
      setZoom(Math.max(15, Math.min(400, pct)));
    }, 30);
    return () => window.clearTimeout(t);
  }, [isActive, selImgIdx, imageTick, imgRef, setZoom]);

  useEffect(() => {
    drawInferenceOverlay();
  }, [drawInferenceOverlay, imageTick, selImgIdx]);

  // Passive-safe cursor-centered wheel zoom on Inference viewport
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onNativeWheel = (e: WheelEvent) => {
      if (!sel) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      const cv = inferCanvasRef.current;
      const rect = (cv || el).getBoundingClientRect();
      const offsetX = e.clientX - rect.left;
      const offsetY = e.clientY - rect.top;
      setPredictPrefs((p) => {
        const nextZoom = Math.max(15, Math.min(500, Math.round(p.zoom * factor)));
        const scaleChange = nextZoom / (p.zoom || 100);
        requestAnimationFrame(() => {
          if (cv) {
            const cRect = el.getBoundingClientRect();
            const newLeft = el.scrollLeft + offsetX * (scaleChange - 1);
            const newTop = el.scrollTop + offsetY * (scaleChange - 1);
            if (cv.clientWidth * scaleChange > cRect.width) el.scrollLeft = Math.max(0, newLeft);
            if (cv.clientHeight * scaleChange > cRect.height) el.scrollTop = Math.max(0, newTop);
          }
        });
        return { ...p, zoom: nextZoom };
      });
    };
    el.addEventListener("wheel", onNativeWheel, { passive: false });
    return () => el.removeEventListener("wheel", onNativeWheel);
  }, [sel, setPredictPrefs]);

  const selectModelPath = async (file: string) => {
    setPredModelPath(file);
    try {
      const meta = await invoke<TrainableModelMetadata | null>("inspect_trainable_model", {
        modelPath: file,
      });
      setPredMeta(meta);
      if (meta) {
        setInferArch(meta.arch);
        if (meta.feature_settings) {
          setPixelFeatureSettings(meta.feature_settings);
        }
        setInferStatusMsg(
          `Loaded ${meta.arch.toUpperCase()} (${meta.classes.length} classes, input ${meta.input_size || "auto"})`
        );
      } else {
        if (file.endsWith(".onnx")) setInferArch("ultralytics");
        else if (file.endsWith(".rf.json")) setInferArch("pixel_rf");
        else if (file.endsWith(".json")) setInferArch("pixel_mlp");
        setInferStatusMsg(`Loaded weight file: ${file.split(/[\\/]/).pop()} (no .meta.json found)`);
      }
    } catch (err) {
      setInferStatusMsg(`Metadata inspect warning: ${String(err)}`);
    }
  };

  const handleDeleteSelectedModel = async () => {
    if (!predModelPath) return;
    try {
      const removed = await invoke<boolean>("delete_trainable_model", { modelPath: predModelPath });
      if (removed) {
        notify.success("Deleted checkpoint file.");
        setPredModelPath("");
        setPredMeta(null);
        await refreshSavedModels();
      }
    } catch (e) {
      notify.error(`Delete failed: ${String(e)}`);
    }
  };

  const missingModelClasses = (predMeta?.classes || []).filter(
    (mc) => !classes.some((c) => c.name.toLowerCase() === mc.toLowerCase())
  );

  const handleLoadModelFile = async () => {
    const file = await open({
      filters: [{ name: "Trained Models", extensions: ["onnx", "gz", "bin", "json"] }],
      title: "Select Trained Model Weights",
    });
    if (file && typeof file === "string") {
      await selectModelPath(file);
    }
  };

  const handleRunSingle = async () => {
    if (!sel) {
      setInferStatusMsg("Error: Select an image in Tab 1 first.");
      return;
    }
    if (!predModelPath) {
      setInferStatusMsg("Error: Load or train a model weight file first.");
      return;
    }

    setIsInferring(true);
    setBatchSummary([]);
    setInferStatusMsg(`Running ${inferArch.toUpperCase()} inference...`);
    try {
      if (isPixelInfer) {
        const pixelClassesPayload =
          isPixelInfer && predMeta?.classes?.length
            ? predMeta.classes.map((name, idx) => ({
                id: idx,
                name,
                color: getShapeColor(name, classes),
              }))
            : classes.map((c, idx) => ({ id: idx, name: c.name, color: c.color }));
        const gtClassesPayload = classes.map((c, idx) => ({
          id: idx,
          name: c.name,
          color: c.color,
        }));
        const gtAnnotationsPayload = shapes
          .map((s) => {
            const cid = classes.findIndex((c) => c.name === s.label);
            if (cid < 0) return null;
            return {
              polygon: s.points.map((pt) => ({ x: pt[0], y: pt[1] })),
              shape_type: s.shape_type,
              stroke_width: s.stroke_width ?? 14,
              class_id: cid,
            };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null);
        const res = await invoke<PixelOverlayPredictionResult>("predict_pixel_segmentation", {
          modelPath: predModelPath,
          imagePath: sel.path,
          classes: pixelClassesPayload,
          featureSettings: pixelFeatureSettings,
          confidenceThreshold: confThreshold,
          gtAnnotations: gtAnnotationsPayload.length > 0 ? gtAnnotationsPayload : null,
          gtClasses: gtAnnotationsPayload.length > 0 ? gtClassesPayload : null,
        });
        const ovImg = new window.Image();
        ovImg.onload = () => {
          overlayImgRef.current = ovImg;
          drawInferenceOverlay();
        };
        ovImg.src = res.overlay_data_url;
        setPixelResult(res);
        setDetectedBoxes([]);
        setPredictionsByPath((prev) => ({
          ...prev,
          [sel.path]: {
            pixelResult: res,
            boxes: [],
            count: res.class_stats.filter((c) => c.pixel_count > 0).length,
          },
        }));
        const msg = `Pixel segmentation complete in ${res.processing_time_ms} ms.`;
        setInferStatusMsg(msg);
        notify.success(msg);
      } else if (inferArch === "yolox") {
        const res = await invoke<DetectionBoxResult[]>("predict_yolox", {
          modelPath: predModelPath,
          imagePath: sel.path,
          classes: effectiveClasses,
          modelSize: predMeta?.model_size || yoloxSettings.model_size,
          inputSize: predMeta?.input_size || yoloxSettings.image_size,
          confidenceThreshold: confThreshold,
          nmsThreshold: nmsThreshold,
          tiled: tiledInference,
        });
        overlayImgRef.current = null;
        setPixelResult(null);
        setDetectedBoxes(res);
        setPredictionsByPath((prev) => ({
          ...prev,
          [sel.path]: { boxes: res, pixelResult: null, count: res.length },
        }));
        const msg = `YOLOX complete: ${res.length} object(s) detected.`;
        setInferStatusMsg(msg);
        notify.success(msg);
      } else if (inferArch === "ultralytics") {
        const res = await invoke<DetectionBoxResult[]>("predict_ultralytics_onnx", {
          modelPath: predModelPath,
          imagePath: sel.path,
          classes: effectiveClasses,
          confThreshold,
          nmsThreshold,
          tiled: tiledInference,
        });
        overlayImgRef.current = null;
        setPixelResult(null);
        setDetectedBoxes(res);
        setPredictionsByPath((prev) => ({
          ...prev,
          [sel.path]: { boxes: res, pixelResult: null, count: res.length },
        }));
        const msg = `YOLO ONNX complete: ${res.length} object(s) detected.`;
        setInferStatusMsg(msg);
        notify.success(msg);
      } else {
        const res = await invoke<DetectionBoxResult[]>("predict_ssd", {
          modelPath: predModelPath,
          imagePath: sel.path,
          classes: effectiveClasses,
          confidenceThreshold: confThreshold,
          nmsThreshold: nmsThreshold,
          tiled: tiledInference,
        });
        overlayImgRef.current = null;
        setPixelResult(null);
        setDetectedBoxes(res);
        setPredictionsByPath((prev) => ({
          ...prev,
          [sel.path]: { boxes: res, pixelResult: null, count: res.length },
        }));
        const msg = `SSD complete: ${res.length} object(s) detected.`;
        setInferStatusMsg(msg);
        notify.success(msg);
      }
    } catch (e: unknown) {
      const msg = `Inference Error: ${String(e)}`;
      setInferStatusMsg(msg);
      notify.error(msg);
    } finally {
      setIsInferring(false);
    }
  };

  const handleRunBatch = async () => {
    if (images.length === 0 || !predModelPath) return;
    batchCancelRef.current = false;
    setIsInferring(true);
    setBatchSummary([]);
    setBatchProgress({ current: 0, total: images.length });
    const batchCacheUpdates: Record<string, CachedImagePrediction> = {};
    try {
      const cmd = inferArch === "yolox" ? "predict_yolox" : "predict_ssd";
      const rows: Array<{ name: string; count: number }> = [];
      const pixelClassesPayload =
        predMeta?.arch === "pixel_mlp" && predMeta.classes?.length
          ? predMeta.classes.map((name, idx) => ({
              id: idx,
              name,
              color: getShapeColor(name, classes),
            }))
          : classes.map((c, idx) => ({ id: idx, name: c.name, color: c.color }));

      for (let i = 0; i < images.length; i++) {
        if (batchCancelRef.current) {
          const cancelMsg = `Batch inference cancelled after ${i}/${images.length} image(s).`;
          setInferStatusMsg(cancelMsg);
          notify.warning(cancelMsg);
          setPredictionsByPath((prev) => ({ ...prev, ...batchCacheUpdates }));
          setBatchSummary(rows);
          return;
        }
        const im = images[i];
        setBatchProgress({ current: i + 1, total: images.length });
        setInferStatusMsg(`Batch inference (${i + 1}/${images.length}): ${im.name}`);

        if (isPixelInfer) {
          const res = await invoke<PixelOverlayPredictionResult>("predict_pixel_segmentation", {
            modelPath: predModelPath,
            imagePath: im.path,
            classes: pixelClassesPayload,
            featureSettings: pixelFeatureSettings,
            confidenceThreshold: confThreshold,
          });
          const fgClasses = res.class_stats.filter(
            (s) => s.pixel_count > 0 && s.class_name.toLowerCase() !== "background"
          ).length;
          rows.push({ name: im.name, count: fgClasses });
          batchCacheUpdates[im.path] = { pixelResult: res, boxes: [], count: fgClasses };
          if (i === selImgIdx) {
            setPixelResult(res);
            setDetectedBoxes([]);
          }
        } else if (inferArch === "ultralytics") {
          const res = await invoke<DetectionBoxResult[]>("predict_ultralytics_onnx", {
            modelPath: predModelPath,
            imagePath: im.path,
            classes: effectiveClasses,
            confThreshold,
            nmsThreshold,
            tiled: tiledInference,
          });
          rows.push({ name: im.name, count: res.length });
          batchCacheUpdates[im.path] = { boxes: res, pixelResult: null, count: res.length };
          if (i === selImgIdx) {
            setPixelResult(null);
            setDetectedBoxes(res);
          }
        } else {
          const res = await invoke<DetectionBoxResult[]>(cmd, {
            modelPath: predModelPath,
            imagePath: im.path,
            classes: effectiveClasses,
            ...(inferArch === "yolox"
              ? {
                  modelSize: predMeta?.model_size || yoloxSettings.model_size,
                  inputSize: predMeta?.input_size || yoloxSettings.image_size,
                }
              : {}),
            confidenceThreshold: confThreshold,
            nmsThreshold: nmsThreshold,
            tiled: tiledInference,
          });
          rows.push({ name: im.name, count: res.length });
          batchCacheUpdates[im.path] = { boxes: res, pixelResult: null, count: res.length };
          if (i === selImgIdx) {
            setPixelResult(null);
            setDetectedBoxes(res);
          }
        }
      }
      setPredictionsByPath((prev) => ({ ...prev, ...batchCacheUpdates }));
      setBatchSummary(rows);
      const total = rows.reduce((a, b) => a + b.count, 0);
      const msg =
        isPixelInfer
          ? `Batch pixel segmentation complete across ${rows.length} image(s).`
          : `Batch complete across ${rows.length} image(s): ${total} total object(s).`;
      setInferStatusMsg(msg);
      notify.success(msg);
    } catch (e: unknown) {
      const msg = `Batch Error: ${String(e)}`;
      setInferStatusMsg(msg);
      notify.error(msg);
    } finally {
      setBatchProgress(null);
      setIsInferring(false);
    }
  };

  const handleExportPredictions = async () => {
    if (!sel || (detectedBoxes.length === 0 && !pixelResult)) return;
    try {
      const defaultName =
        isPixelInfer ? `${sel.name}_pixel_coverage.csv` : `${sel.name}_detections.json`;
      const target = await save({
        defaultPath: defaultName,
        filters: [
          { name: isPixelInfer ? "CSV" : "JSON", extensions: [isPixelInfer ? "csv" : "json"] },
        ],
      });
      if (!target) return;
      if (isPixelInfer && pixelResult) {
        const header = "class_id,class_name,pixel_count,percentage\n";
        const body = pixelResult.class_stats
          .map((s) => `${s.class_id},"${s.class_name.replace(/"/g, '""')}",${s.pixel_count},${s.percentage.toFixed(2)}`)
          .join("\n");
        await invoke("write_text_file", { path: target, content: header + body });
      } else {
        const payload = {
          image: sel.name,
          image_path: sel.path,
          arch: inferArch,
          model_path: predModelPath,
          detections: detectedBoxes,
          batch_summary: batchSummary,
        };
        await invoke("write_text_file", { path: target, content: JSON.stringify(payload, null, 2) });
      }
      notify.success(`Exported predictions to ${target.split(/[\\/]/).pop()}`);
    } catch (e) {
      notify.error(`Export failed: ${String(e)}`);
    }
  };

  const fitInferZoom = () => {
    const c = containerRef.current;
    const img = imgRef.current;
    if (!c || !img || img.width === 0) {
      setZoom(100);
      return;
    }
    const pct = Math.floor(Math.min((c.clientWidth - 32) / img.width, (c.clientHeight - 32) / img.height) * 100);
    setZoom(Math.max(15, Math.min(400, pct)));
  };

  const btnSecondary: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "7px 12px",
    background: UI.elevatedBg,
    color: UI.text1,
    border: `1px solid ${UI.borderStrong}`,
    borderRadius: 6,
    cursor: "pointer",
    fontSize: 12,
    fontWeight: 500,
  };

  return (
    <div style={{ display: "flex", flex: 1, minHeight: 0, overflow: "hidden" }}>
      {/* Left Sidebar */}
      <div
        className="custom-scrollbar"
        style={{
          width: 340,
          minHeight: 0,
          padding: 18,
          borderRight: `1px solid ${UI.border}`,
          background: UI.cardBg,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <div>
          <h3 style={{ margin: "0 0 4px", fontSize: 15, fontWeight: 700, display: "flex", alignItems: "center", gap: 8, color: UI.text1 }}>
            <Target size={17} style={{ color: UI.accent }} /> Execution & Evaluation
          </h3>
          <p style={{ margin: 0, fontSize: 11, color: UI.text2 }}>
            Load trained YOLO26/11 (ONNX), YOLOX, SSD, Pixel RF, or Pixel MLP checkpoints and evaluate quantitatively.
          </p>
        </div>

        {/* Saved Checkpoints Picker + Browse */}
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 11, color: UI.text2 }}>
            <span>Saved Checkpoints ({savedModels.length})</span>
            <button
              onClick={refreshSavedModels}
              disabled={isScanningModels}
              style={{ border: "none", background: "transparent", color: UI.accent, cursor: "pointer", display: "flex", alignItems: "center", gap: 4, fontSize: 11 }}
              title="Rescan trained checkpoints folder"
            >
              <RefreshCw size={11} className={isScanningModels ? "animate-spin" : ""} /> Refresh
            </button>
          </div>
        {!predModelPath && savedModels.length === 0 && (
          <div style={{ padding: 10, borderRadius: 8, border: `1px dashed ${UI.borderStrong}`, background: "rgba(17, 28, 48, 0.35)", fontSize: 11, color: UI.text3, lineHeight: 1.45 }}>
            No saved checkpoints found yet. Train a model in <strong style={{ color: UI.text2 }}>Tab 2</strong> or browse an existing weight file above.
          </div>
        )}
        {savedModels.length > 0 && (
            <select
              value={savedModels.some((m) => m.path === predModelPath) ? predModelPath : ""}
              onChange={(e) => {
                if (e.target.value) void selectModelPath(e.target.value);
              }}
              style={{ padding: "6px 8px", background: UI.inputBg, border: `1px solid ${UI.borderStrong}`, borderRadius: 5, color: UI.text1, fontSize: 12 }}
            >
              <option value="">Select saved checkpoint...</option>
              {savedModels.map((m) => (
                <option key={m.path} value={m.path}>
                  [{m.arch.toUpperCase()}] {m.name} {m.metadata ? `(${m.metadata.classes.length} cls, ep ${m.metadata.epochs_trained})` : ""}
                </option>
              ))}
            </select>
          )}
          <button onClick={handleLoadModelFile} style={btnSecondary}>
            <Upload size={14} /> Browse Weight File...
          </button>
        </div>

        {predModelPath && (
          <div style={{ fontSize: 11, padding: 8, background: UI.elevatedBg, borderRadius: 6, border: `1px solid ${UI.border}`, color: UI.text2, wordBreak: "break-all" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 2 }}>
              <span style={{ color: UI.text1, fontWeight: 700 }}>{predModelPath.split(/[\\/]/).pop()}</span>
              <button
                type="button"
                onClick={handleDeleteSelectedModel}
                title="Delete checkpoint from disk"
                style={{ border: "none", background: "transparent", color: UI.danger, cursor: "pointer", padding: 2 }}
              >
                <Trash2 size={12} />
              </button>
            </div>
            {predMeta && (
              <div>
                {predMeta.arch.toUpperCase()} • {predMeta.classes.length} classes • Epochs: {predMeta.epochs_trained}
                {predMeta.val_map50 !== null && predMeta.val_map50 !== undefined && (
                  <> • Val Metric: {(predMeta.val_map50 * 100).toFixed(1)}%</>
                )}
              </div>
            )}
            {missingModelClasses.length > 0 && onSyncModelClasses && (
              <button
                type="button"
                onClick={() => onSyncModelClasses(predMeta?.classes || [])}
                style={{
                  marginTop: 6,
                  width: "100%",
                  padding: "4px 8px",
                  borderRadius: 5,
                  border: `1px solid ${UI.warning}`,
                  background: "rgba(245, 185, 66, 0.14)",
                  color: UI.warning,
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Sync {missingModelClasses.length} missing model class(es) to Palette
              </button>
            )}
          </div>
        )}

        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, color: UI.text2 }}>
          Model Type
          <select
            value={inferArch}
            onChange={(e) => setInferArch(e.target.value as TrainArch)}
            style={{ padding: "6px 8px", background: UI.inputBg, border: `1px solid ${UI.borderStrong}`, borderRadius: 5, color: UI.text1, fontSize: 12 }}
          >
            <option value="ultralytics">Ultralytics ONNX (YOLO11/12/26)</option>
            <option value="pixel_rf">Pixel Random Forest</option>
            <option value="pixel_mlp">Pixel Segmentation (MLP)</option>
            <option value="yolox">YOLOX Object Detector</option>
            <option value="ssd">SSD300 Object Detector</option>
          </select>
        </label>

        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, color: UI.text2 }}>
          <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>Confidence Threshold</span>
            <strong style={{ color: UI.accent }}>{(confThreshold * 100).toFixed(0)}%</strong>
          </span>
          <input type="range" min={0.05} max={0.95} step={0.05} value={confThreshold} onChange={(e) => setConfThreshold(+e.target.value)} style={{ width: "100%", accentColor: UI.accent, cursor: "pointer" }} />
        </label>

        {!isPixelInfer ? (
          <>
            <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, color: UI.text2 }}>
              <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span>NMS IoU Threshold</span>
                <strong style={{ color: UI.accent }}>{(nmsThreshold * 100).toFixed(0)}%</strong>
              </span>
              <input type="range" min={0.1} max={0.9} step={0.05} value={nmsThreshold} onChange={(e) => setNmsThreshold(+e.target.value)} style={{ width: "100%", accentColor: UI.accent, cursor: "pointer" }} />
            </label>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12, color: UI.text1 }}>
              <span>Tiled Sliding-Window (High-Res)</span>
              <ToggleSwitch checked={tiledInference} onChange={setTiledInference} label="Tiled Inference" />
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12, color: UI.text1 }}>
              <span>Show Ground Truth (Dashed Green)</span>
              <ToggleSwitch checked={showGtOverlay} onChange={setShowGtOverlay} label="Show Ground Truth" />
            </div>
          </>
        ) : (
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, color: UI.text2 }}>
            <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span>Mask Opacity</span>
              <strong style={{ color: UI.accent }}>{(maskOpacity * 100).toFixed(0)}%</strong>
            </span>
            <input type="range" min={0.1} max={1.0} step={0.05} value={maskOpacity} onChange={(e) => setMaskOpacity(+e.target.value)} style={{ width: "100%", accentColor: UI.accent, cursor: "pointer" }} />
          </label>
        )}

        <button
          onClick={handleRunSingle}
          disabled={isInferring || !sel || !predModelPath}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            padding: "11px 16px",
            background: isInferring || !sel || !predModelPath ? UI.elevatedBg : UI.accent,
            color: isInferring || !sel || !predModelPath ? UI.text3 : "#080D18",
            border: isInferring || !sel || !predModelPath ? `1px solid ${UI.border}` : "none",
            borderRadius: 6,
            cursor: isInferring || !sel || !predModelPath ? "not-allowed" : "pointer",
            fontSize: 13,
            fontWeight: 700,
          }}
        >
          {isInferring ? <Loader2 size={15} className="animate-spin" /> : <Target size={15} />}
          {isInferring ? "Running Inference..." : "Run on Current Image"}
        </button>

        {images.length > 1 && (
          <div style={{ display: "flex", gap: 6 }}>
            <button onClick={handleRunBatch} disabled={isInferring || !predModelPath} style={{ ...btnSecondary, flex: 1, justifyContent: "center" }}>
              <Layers size={14} />{" "}
              {batchProgress
                ? `Batch ${batchProgress.current}/${batchProgress.total}...`
                : `Batch ${isPixelInfer ? "Segment" : "Detect"} (${images.length})`}
            </button>
            {batchProgress && (
              <button
                onClick={() => {
                  batchCancelRef.current = true;
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 4,
                  padding: "0 10px",
                  background: "rgba(241, 107, 117, 0.16)",
                  color: UI.danger,
                  border: `1px solid ${UI.danger}`,
                  borderRadius: 6,
                  cursor: "pointer",
                  fontSize: 12,
                  fontWeight: 600,
                }}
                title="Cancel Batch Detect"
              >
                <StopIcon size={12} /> Stop
              </button>
            )}
          </div>
        )}

        {/* Active Learning, Export & ROI Export */}
        {(detectedBoxes.length > 0 || pixelResult) && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6, paddingTop: 6, borderTop: `1px solid ${UI.border}` }}>
            {detectedBoxes.length > 0 && (
              <>
                <button
                  onClick={() => onPromoteDetectionsToAnnotations(detectedBoxes)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                    padding: "8px 12px",
                    background: "rgba(32, 201, 151, 0.16)",
                    color: UI.success,
                    border: `1px solid ${UI.success}`,
                    borderRadius: 6,
                    cursor: "pointer",
                    fontSize: 12,
                    fontWeight: 600,
                  }}
                >
                  <Sparkles size={13} /> Send to Tab 1 (Active Learning)
                </button>
                <button
                  onClick={() => onSendDetectionsToRois(detectedBoxes)}
                  style={{ ...btnSecondary, justifyContent: "center" }}
                >
                  <ArrowUpRight size={13} /> Send Detections to ROI Manager
                </button>
              </>
            )}
            <button
              onClick={handleExportPredictions}
              style={{ ...btnSecondary, justifyContent: "center" }}
            >
              <Download size={13} /> Export Predictions ({isPixelInfer ? "CSV" : "JSON"})
            </button>
            {onExportHtmlReport && (
              <button
                onClick={onExportHtmlReport}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                  padding: "8px 12px",
                  background: UI.accent,
                  color: "#080D18",
                  border: "none",
                  borderRadius: 6,
                  cursor: "pointer",
                  fontSize: 12,
                  fontWeight: 700,
                }}
              >
                <FileCode2 size={13} /> Interactive HTML Report
              </button>
            )}
          </div>
        )}

        {inferStatusMsg && (
          <div style={{ padding: 10, background: UI.elevatedBg, borderRadius: 6, fontSize: 12, border: `1px solid ${UI.borderStrong}`, color: UI.text1 }}>
            {inferStatusMsg}
          </div>
        )}

        {evalMetrics && <EvalAnalyticsCard metrics={evalMetrics} />}
        {isPixelInfer && pixelResult?.pixel_eval && (
          <PixelEvalAnalyticsCard evalData={pixelResult.pixel_eval} />
        )}
      </div>

      {/* Right Column: Interactive Canvas + Results */}
      <div className="custom-scrollbar" style={{ flex: 1, minHeight: 0, padding: 18, overflowY: "auto", display: "flex", flexDirection: "column", gap: 14, background: UI.panelBg }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: UI.text1 }}>Inference Canvas</h3>
            {images.length > 1 && (
              <select
                value={selImgIdx}
                onChange={(e) => onSelectImage(+e.target.value)}
                style={{ padding: "4px 8px", background: UI.cardBg, border: `1px solid ${UI.borderStrong}`, borderRadius: 5, color: UI.text1, fontSize: 12 }}
              >
                {images.map((im, i) => (
                  <option key={im.path} value={i}>
                    {im.name} {predictionsByPath[im.path] ? `(${predictionsByPath[im.path].count})` : ""}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <div style={{ display: "flex", alignItems: "center", border: `1px solid ${UI.borderStrong}`, borderRadius: 6, background: UI.elevatedBg, overflow: "hidden" }}>
              <button type="button" onClick={() => setZoom((z) => Math.max(15, z - 15))} style={{ ...btnSecondary, border: "none", borderRadius: 0, padding: "5px 8px" }} title="Zoom Out"><ZoomOut size={13} /></button>
              <span style={{ fontSize: 11, color: UI.text1, fontWeight: 600, minWidth: 40, textAlign: "center" }}>{zoom}%</span>
              <button type="button" onClick={() => setZoom((z) => Math.min(500, z + 15))} style={{ ...btnSecondary, border: "none", borderRadius: 0, padding: "5px 8px" }} title="Zoom In"><ZoomIn size={13} /></button>
            </div>
            <button onClick={fitInferZoom} style={btnSecondary}><Maximize size={13} /> Fit</button>
          </div>
        </div>

        <div
          ref={containerRef}
          className="custom-scrollbar"
          onMouseDown={(e) => {
            if (!sel || !containerRef.current) return;
            setPanState({
              active: true,
              clientX: e.clientX,
              clientY: e.clientY,
              scrollLeft: containerRef.current.scrollLeft,
              scrollTop: containerRef.current.scrollTop,
            });
          }}
          onMouseMove={(e) => {
            if (panState?.active && containerRef.current) {
              containerRef.current.scrollLeft = panState.scrollLeft - (e.clientX - panState.clientX);
              containerRef.current.scrollTop = panState.scrollTop - (e.clientY - panState.clientY);
              return;
            }
            const cv = inferCanvasRef.current;
            if (!cv || isPixelInfer || detectedBoxes.length === 0) return;
            const rect = cv.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return;
            const ix = ((e.clientX - rect.left) / rect.width) * cv.width;
            const iy = ((e.clientY - rect.top) / rect.height) * cv.height;
            let hit = -1;
            for (let i = detectedBoxes.length - 1; i >= 0; i--) {
              const b = detectedBoxes[i];
              if (ix >= b.x1 && ix <= b.x2 && iy >= b.y1 && iy <= b.y2) {
                hit = i;
                break;
              }
            }
            if (hit !== hoveredBoxIdx) setHoveredBoxIdx(hit);
          }}
          onMouseUp={(e) => {
            const wasClick =
              panState?.active &&
              Math.hypot(e.clientX - panState.clientX, e.clientY - panState.clientY) < 4;
            setPanState(null);
            if (wasClick && !isPixelInfer && detectedBoxes.length > 0 && inferCanvasRef.current) {
              const cv = inferCanvasRef.current;
              const rect = cv.getBoundingClientRect();
              if (rect.width > 0 && rect.height > 0) {
                const ix = ((e.clientX - rect.left) / rect.width) * cv.width;
                const iy = ((e.clientY - rect.top) / rect.height) * cv.height;
                let hit = -1;
                for (let i = detectedBoxes.length - 1; i >= 0; i--) {
                  const b = detectedBoxes[i];
                  if (ix >= b.x1 && ix <= b.x2 && iy >= b.y1 && iy <= b.y2) {
                    hit = i;
                    break;
                  }
                }
                setSelectedBoxIdx(hit);
              }
            }
          }}
          onMouseLeave={() => {
            setPanState(null);
            if (hoveredBoxIdx !== -1) setHoveredBoxIdx(-1);
          }}
          style={{
            position: "relative",
            flex: "1 1 400px",
            minHeight: 340,
            background: UI.canvasBg,
            borderRadius: 8,
            border: `1px solid ${UI.border}`,
            display: "flex",
            overflow: "auto",
            cursor: panState?.active ? "grabbing" : hoveredBoxIdx >= 0 ? "pointer" : sel ? "grab" : "default",
          }}
        >
          {sel ? (
            <div
              style={{
                position: "relative",
                flexShrink: 0,
                margin: "auto",
                width: imgRef.current?.width ? (imgRef.current.width * zoom) / 100 : "auto",
                height: imgRef.current?.height ? (imgRef.current.height * zoom) / 100 : "auto",
                boxShadow: "0 8px 32px rgba(0,0,0,0.45)",
              }}
            >
              <canvas
                ref={inferCanvasRef}
                style={{
                  width: "100%",
                  height: "100%",
                  display: "block",
                }}
              />
            </div>
          ) : (
            <div style={{ margin: "auto", textAlign: "center", padding: "28px 32px", borderRadius: 12, border: `1.5px dashed ${UI.borderStrong}`, background: "rgba(17, 28, 48, 0.35)", maxWidth: 420, display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
              <Target size={28} style={{ color: UI.accent, opacity: 0.75 }} />
              <div style={{ fontSize: 14, fontWeight: 700, color: UI.text1 }}>No Image Loaded for Inference</div>
              <div style={{ fontSize: 12, color: UI.text2, lineHeight: 1.5 }}>
                Open pathology tiles in <strong style={{ color: UI.text1 }}>Tab 1</strong>, then select or train a model checkpoint to inspect bounding boxes or tissue segmentation masks.
              </div>
            </div>
          )}
        </div>

        {/* Pixel Segmentation Stats Table */}
        {pixelResult && (
          <div style={{ padding: 14, background: UI.cardBg, borderRadius: 8, border: `1px solid ${UI.border}` }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8, color: UI.text1 }}>
              Tissue Class Coverage ({pixelResult.width}×{pixelResult.height})
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 8 }}>
              {pixelResult.class_stats.map((st) => (
                <div key={st.class_id} style={{ padding: 8, background: UI.elevatedBg, borderRadius: 6, border: `1px solid ${UI.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12 }}>
                  <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={{ width: 9, height: 9, borderRadius: "50%", background: st.color }} />
                    {st.class_name}
                  </span>
                  <strong>{st.percentage.toFixed(1)}%</strong>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Batch Summary */}
        {batchSummary.length > 0 && (
          <div style={{ padding: 14, background: UI.cardBg, borderRadius: 8, border: `1px solid ${UI.border}` }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8, color: UI.text1, display: "flex", alignItems: "center", gap: 6 }}>
              <CheckCircle2 size={14} style={{ color: UI.success }} /> Batch Inference Summary
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {batchSummary.map((row, idx) => (
                <button
                  key={row.name}
                  onClick={() => onSelectImage(idx)}
                  style={{
                    padding: "4px 10px",
                    borderRadius: 6,
                    border: `1px solid ${UI.borderStrong}`,
                    background: UI.elevatedBg,
                    color: UI.text1,
                    fontSize: 11,
                    cursor: "pointer",
                  }}
                >
                  {row.name}: <strong>{row.count}</strong>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Detections Table */}
        {detectedBoxes.length > 0 && (
          <div style={{ padding: 14, background: UI.cardBg, borderRadius: 8, border: `1px solid ${UI.border}`, display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8, color: UI.text1 }}>
              Detected Objects ({detectedBoxes.length})
            </div>
            <div className="custom-scrollbar" style={{ maxHeight: 260, overflowY: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                <thead style={{ position: "sticky", top: 0, background: UI.cardBg, zIndex: 1 }}>
                  <tr style={{ borderBottom: `1px solid ${UI.borderStrong}`, textAlign: "left", color: UI.text3 }}>
                    <th style={{ padding: "6px 8px" }}>#</th>
                    <th style={{ padding: "6px 8px" }}>Class</th>
                    <th style={{ padding: "6px 8px" }}>Confidence</th>
                    <th style={{ padding: "6px 8px" }}>Bounding Box [X1, Y1, X2, Y2]</th>
                    <th style={{ padding: "6px 8px", textAlign: "right" }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {detectedBoxes.map((b, idx) => (
                    <tr
                      key={idx}
                      onMouseEnter={() => setHoveredBoxIdx(idx)}
                      onMouseLeave={() => setHoveredBoxIdx(-1)}
                      onClick={() => {
                        setSelectedBoxIdx(idx);
                        const c = containerRef.current;
                        if (c) {
                          const scale = zoom / 100;
                          const cx = ((b.x1 + b.x2) / 2) * scale;
                          const cy = ((b.y1 + b.y2) / 2) * scale;
                          c.scrollTo({
                            left: Math.max(0, cx - c.clientWidth / 2),
                            top: Math.max(0, cy - c.clientHeight / 2),
                            behavior: "smooth",
                          });
                        }
                      }}
                      style={{
                        borderBottom: `1px solid ${UI.border}`,
                        cursor: "pointer",
                        background:
                          selectedBoxIdx === idx
                            ? "rgba(50, 213, 232, 0.14)"
                            : hoveredBoxIdx === idx
                              ? UI.elevatedBg
                              : "transparent",
                      }}
                    >
                      <td style={{ padding: "5px 8px", color: UI.text2 }}>{idx + 1}</td>
                      <td style={{ padding: "5px 8px", fontWeight: 600, color: getShapeColor(b.class_name, classes) }}>
                        {b.class_name}
                      </td>
                      <td style={{ padding: "5px 8px", color: UI.text1 }}>{(b.confidence * 100).toFixed(1)}%</td>
                      <td style={{ padding: "5px 8px", fontFamily: "monospace", color: UI.text2 }}>
                        [{Math.round(b.x1)}, {Math.round(b.y1)}, {Math.round(b.x2)}, {Math.round(b.y2)}]
                      </td>
                      <td style={{ padding: "5px 8px", textAlign: "right" }}>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setHoveredBoxIdx(-1);
                            setSelectedBoxIdx(-1);
                            setDetectedBoxes((prev) => {
                              const next = prev.filter((_, i) => i !== idx);
                              if (sel) {
                                setPredictionsByPath((cache) => ({
                                  ...cache,
                                  [sel.path]: { boxes: next, pixelResult: null, count: next.length },
                                }));
                              }
                              return next;
                            });
                          }}
                          title="Dismiss false positive detection"
                          style={{
                            border: "none",
                            background: "transparent",
                            color: UI.danger,
                            cursor: "pointer",
                            padding: 2,
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
