import React, { useState, useRef, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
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
} from "lucide-react";
import {
  ImageItem,
  LabelmeShape,
  TrainingClass,
  TrainArch,
  FeatureSettings,
  TrainableModelMetadata,
  DetectionBoxResult,
  PixelOverlayPredictionResult,
  UI,
  getShapeColor,
  shapeToPixelBox,
  computeBoxIou,
} from "./types";

interface PredictTabProps {
  images: ImageItem[];
  selImgIdx: number;
  shapes: LabelmeShape[];
  classes: TrainingClass[];
  imgRef: React.MutableRefObject<HTMLImageElement | null>;
  predModelPath: string;
  setPredModelPath: (path: string) => void;
  predMeta: TrainableModelMetadata | null;
  setPredMeta: (meta: TrainableModelMetadata | null) => void;
  detectionArch: TrainArch;
  yoloxSettings: { model_size: string; image_size: number };
  pixelFeatureSettings: FeatureSettings;
  onPromoteDetectionsToAnnotations: (boxes: DetectionBoxResult[]) => void;
  onSendDetectionsToRois: (boxes: DetectionBoxResult[]) => Promise<void>;
  onSelectImage: (idx: number) => void;
}

export default function PredictTab({
  images,
  selImgIdx,
  shapes,
  classes,
  imgRef,
  predModelPath,
  setPredModelPath,
  predMeta,
  setPredMeta,
  detectionArch,
  yoloxSettings,
  pixelFeatureSettings,
  onPromoteDetectionsToAnnotations,
  onSendDetectionsToRois,
  onSelectImage,
}: PredictTabProps) {
  const [inferArch, setInferArch] = useState<TrainArch>(predMeta?.arch || detectionArch);
  const [confThreshold, setConfThreshold] = useState(0.30);
  const [nmsThreshold, setNmsThreshold] = useState(0.45);
  const [tiledInference, setTiledInference] = useState(false);
  const [showGtOverlay, setShowGtOverlay] = useState(true);
  const [maskOpacity, setMaskOpacity] = useState(0.65);

  const [zoom, setZoom] = useState(100);
  const [isInferring, setIsInferring] = useState(false);
  const [detectedBoxes, setDetectedBoxes] = useState<DetectionBoxResult[]>([]);
  const [pixelResult, setPixelResult] = useState<PixelOverlayPredictionResult | null>(null);
  const [inferStatusMsg, setInferStatusMsg] = useState("");
  const [evalMetrics, setEvalMetrics] = useState<{
    tp: number;
    fp: number;
    fn: number;
    precision: number;
    recall: number;
    f1: number;
    meanIou: number;
  } | null>(null);
  const [batchSummary, setBatchSummary] = useState<Array<{ name: string; count: number }>>([]);

  const inferCanvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const overlayImgRef = useRef<HTMLImageElement | null>(null);

  const sel = selImgIdx >= 0 && selImgIdx < images.length ? images[selImgIdx] : null;

  useEffect(() => {
    if (predMeta?.arch) {
      setInferArch(predMeta.arch);
    }
  }, [predMeta]);

  const effectiveClasses = predMeta?.classes?.length ? predMeta.classes : classes.map((c) => c.name);

  // Compute Precision / Recall / F1 against Tab 1 GT annotations on current image
  useEffect(() => {
    const img = imgRef.current;
    if (!img || inferArch === "pixel_mlp" || shapes.length === 0 || detectedBoxes.length === 0) {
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

    for (const p of detectedBoxes) {
      let bestIou = 0;
      let bestGi = -1;
      gtBoxes.forEach((g, gi) => {
        if (matchedGt[gi]) return;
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
      } else {
        fp++;
      }
    }
    const fn = gtBoxes.length - tp;
    const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
    const recall = gtBoxes.length > 0 ? tp / gtBoxes.length : 0;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
    setEvalMetrics({
      tp,
      fp,
      fn,
      precision,
      recall,
      f1,
      meanIou: tp > 0 ? iouSum / tp : 0,
    });
  }, [detectedBoxes, shapes, inferArch, imgRef]);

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
    if (inferArch === "pixel_mlp" && overlayImgRef.current) {
      ctx.save();
      ctx.globalAlpha = maskOpacity;
      ctx.drawImage(overlayImgRef.current, 0, 0, img.width, img.height);
      ctx.restore();
    }

    // Optional dashed Ground Truth overlay for comparison
    if (showGtOverlay && inferArch !== "pixel_mlp") {
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#20C997";
      shapes.forEach((s) => {
        const b = shapeToPixelBox(s, img.width, img.height);
        if (!b) return;
        ctx.strokeRect(b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1);
      });
      ctx.restore();
    }

    // Predicted detection bounding boxes
    if (inferArch !== "pixel_mlp") {
      detectedBoxes.forEach((b) => {
        const color = getShapeColor(b.class_name, classes);
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.5;
        ctx.strokeRect(b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1);

        const labelText = `${b.class_name} ${(b.confidence * 100).toFixed(0)}%`;
        ctx.font = "bold 12px Inter, sans-serif";
        const tw = ctx.measureText(labelText).width;
        const ty = Math.max(0, b.y1 - 20);
        ctx.fillStyle = color;
        ctx.fillRect(b.x1, ty, tw + 10, 20);
        ctx.fillStyle = "#080D18";
        ctx.fillText(labelText, b.x1 + 5, ty + 14);
      });
    }
  }, [detectedBoxes, classes, shapes, showGtOverlay, inferArch, maskOpacity, imgRef]);

  useEffect(() => {
    drawInferenceOverlay();
  }, [drawInferenceOverlay]);

  const handleLoadModelFile = async () => {
    const file = await open({
      filters: [{ name: "Trained Models", extensions: ["gz", "bin", "json"] }],
      title: "Select Trained Model Weights",
    });
    if (file && typeof file === "string") {
      setPredModelPath(file);
      try {
        const meta = await invoke<TrainableModelMetadata | null>("inspect_trainable_model", {
          modelPath: file,
        });
        setPredMeta(meta);
        if (meta) {
          setInferArch(meta.arch);
          setInferStatusMsg(
            `Loaded ${meta.arch.toUpperCase()} (${meta.classes.length} classes, input ${meta.input_size || "auto"})`
          );
        } else {
          if (file.endsWith(".json")) setInferArch("pixel_mlp");
          setInferStatusMsg(`Loaded weight file: ${file.split(/[\\/]/).pop()}`);
        }
      } catch {
        setInferStatusMsg(`Loaded weight file: ${file.split(/[\\/]/).pop()}`);
      }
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
      if (inferArch === "pixel_mlp") {
        const res = await invoke<PixelOverlayPredictionResult>("predict_pixel_segmentation", {
          modelPath: predModelPath,
          imagePath: sel.path,
          classes: classes.map((c, idx) => ({ id: idx, name: c.name, color: c.color })),
          featureSettings: pixelFeatureSettings,
          confidenceThreshold: confThreshold,
        });
        const ovImg = new window.Image();
        ovImg.onload = () => {
          overlayImgRef.current = ovImg;
          drawInferenceOverlay();
        };
        ovImg.src = res.overlay_data_url;
        setPixelResult(res);
        setDetectedBoxes([]);
        setInferStatusMsg(`Pixel segmentation complete in ${res.processing_time_ms} ms.`);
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
        setInferStatusMsg(`YOLOX complete: ${res.length} object(s) detected.`);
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
        setInferStatusMsg(`SSD complete: ${res.length} object(s) detected.`);
      }
    } catch (e: unknown) {
      setInferStatusMsg(`Inference Error: ${String(e)}`);
    } finally {
      setIsInferring(false);
    }
  };

  const handleRunBatch = async () => {
    if (images.length === 0 || !predModelPath || inferArch === "pixel_mlp") return;
    setIsInferring(true);
    setBatchSummary([]);
    try {
      const cmd = inferArch === "yolox" ? "predict_yolox" : "predict_ssd";
      const rows: Array<{ name: string; count: number }> = [];
      for (let i = 0; i < images.length; i++) {
        const im = images[i];
        setInferStatusMsg(`Batch inference (${i + 1}/${images.length}): ${im.name}`);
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
        if (i === selImgIdx) setDetectedBoxes(res);
      }
      setBatchSummary(rows);
      const total = rows.reduce((a, b) => a + b.count, 0);
      setInferStatusMsg(`Batch complete across ${rows.length} image(s): ${total} total object(s).`);
    } catch (e: unknown) {
      setInferStatusMsg(`Batch Error: ${String(e)}`);
    } finally {
      setIsInferring(false);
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
    <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>
      {/* Left Sidebar */}
      <div
        style={{
          width: 340,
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
            Load trained YOLOX, SSD, or Pixel MLP checkpoints and evaluate visually or quantitatively.
          </p>
        </div>

        <button onClick={handleLoadModelFile} style={btnSecondary}>
          <Upload size={14} /> Load Trained Model Weights
        </button>

        {predModelPath && (
          <div style={{ fontSize: 11, padding: 8, background: UI.elevatedBg, borderRadius: 6, border: `1px solid ${UI.border}`, color: UI.text2, wordBreak: "break-all" }}>
            <div style={{ color: UI.text1, fontWeight: 700, marginBottom: 2 }}>
              {predModelPath.split(/[\\/]/).pop()}
            </div>
            {predMeta && (
              <div>
                {predMeta.arch.toUpperCase()} • {predMeta.classes.length} classes • Epochs: {predMeta.epochs_trained}
              </div>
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
            <option value="yolox">YOLOX Object Detector</option>
            <option value="ssd">SSD300 Object Detector</option>
            <option value="pixel_mlp">Pixel Segmentation (MLP)</option>
          </select>
        </label>

        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, color: UI.text2 }}>
          <span>Confidence Threshold: <strong style={{ color: UI.text1 }}>{(confThreshold * 100).toFixed(0)}%</strong></span>
          <input type="range" min={0.05} max={0.95} step={0.05} value={confThreshold} onChange={(e) => setConfThreshold(+e.target.value)} />
        </label>

        {inferArch !== "pixel_mlp" ? (
          <>
            <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, color: UI.text2 }}>
              <span>NMS IoU Threshold: <strong style={{ color: UI.text1 }}>{(nmsThreshold * 100).toFixed(0)}%</strong></span>
              <input type="range" min={0.1} max={0.9} step={0.05} value={nmsThreshold} onChange={(e) => setNmsThreshold(+e.target.value)} />
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: UI.text1 }}>
              <input type="checkbox" checked={tiledInference} onChange={(e) => setTiledInference(e.target.checked)} />
              Tiled Sliding-Window Inference (High-Res)
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: UI.text1 }}>
              <input type="checkbox" checked={showGtOverlay} onChange={(e) => setShowGtOverlay(e.target.checked)} />
              Show Ground Truth (Dashed Green)
            </label>
          </>
        ) : (
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, color: UI.text2 }}>
            <span>Mask Opacity: <strong style={{ color: UI.text1 }}>{(maskOpacity * 100).toFixed(0)}%</strong></span>
            <input type="range" min={0.1} max={1.0} step={0.05} value={maskOpacity} onChange={(e) => setMaskOpacity(+e.target.value)} />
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
            background: UI.accent,
            color: "#080D18",
            border: "none",
            borderRadius: 6,
            cursor: isInferring || !sel || !predModelPath ? "not-allowed" : "pointer",
            opacity: isInferring || !sel || !predModelPath ? 0.55 : 1,
            fontSize: 13,
            fontWeight: 700,
          }}
        >
          {isInferring ? <Loader2 size={15} className="animate-spin" /> : <Target size={15} />}
          {isInferring ? "Running Inference..." : "Run on Current Image"}
        </button>

        {inferArch !== "pixel_mlp" && images.length > 1 && (
          <button onClick={handleRunBatch} disabled={isInferring || !predModelPath} style={{ ...btnSecondary, justifyContent: "center" }}>
            <Layers size={14} /> Batch Detect ({images.length} images)
          </button>
        )}

        {/* Active Learning & ROI Export */}
        {detectedBoxes.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6, paddingTop: 6, borderTop: `1px solid ${UI.border}` }}>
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
          </div>
        )}

        {inferStatusMsg && (
          <div style={{ padding: 10, background: UI.elevatedBg, borderRadius: 6, fontSize: 12, border: `1px solid ${UI.borderStrong}`, color: UI.text1 }}>
            {inferStatusMsg}
          </div>
        )}

        {evalMetrics && (
          <div style={{ padding: 10, background: UI.elevatedBg, borderRadius: 8, border: `1px solid ${UI.border}` }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: UI.text3, textTransform: "uppercase", marginBottom: 6 }}>
              Validation Metrics vs GT (IoU ≥ 0.5)
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, fontSize: 12 }}>
              <div>Precision: <strong style={{ color: UI.accent }}>{(evalMetrics.precision * 100).toFixed(1)}%</strong></div>
              <div>Recall: <strong style={{ color: UI.accent }}>{(evalMetrics.recall * 100).toFixed(1)}%</strong></div>
              <div>F1 Score: <strong style={{ color: UI.success }}>{(evalMetrics.f1 * 100).toFixed(1)}%</strong></div>
              <div>Mean IoU: <strong style={{ color: UI.text1 }}>{(evalMetrics.meanIou * 100).toFixed(1)}%</strong></div>
            </div>
            <div style={{ fontSize: 10, color: UI.text3, marginTop: 4 }}>
              TP: {evalMetrics.tp} • FP: {evalMetrics.fp} • FN: {evalMetrics.fn}
            </div>
          </div>
        )}
      </div>

      {/* Right Column: Interactive Canvas + Results */}
      <div style={{ flex: 1, padding: 18, overflowY: "auto", display: "flex", flexDirection: "column", gap: 14, background: UI.panelBg }}>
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
                  <option key={im.path} value={i}>{im.name}</option>
                ))}
              </select>
            )}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button onClick={() => setZoom((z) => Math.max(15, z - 15))} style={btnSecondary}><ZoomOut size={13} /></button>
            <span style={{ fontSize: 11, color: UI.text2, minWidth: 38, textAlign: "center" }}>{zoom}%</span>
            <button onClick={() => setZoom((z) => Math.min(500, z + 15))} style={btnSecondary}><ZoomIn size={13} /></button>
            <button onClick={fitInferZoom} style={btnSecondary}><Maximize size={13} /> Fit</button>
          </div>
        </div>

        <div
          ref={containerRef}
          onWheel={(e) => {
            if (!sel) return;
            e.preventDefault();
            setZoom((z) => Math.max(15, Math.min(500, Math.round(z * (e.deltaY < 0 ? 1.12 : 1 / 1.12)))));
          }}
          style={{
            position: "relative",
            minHeight: 360,
            maxHeight: 520,
            background: "#060911",
            borderRadius: 8,
            border: `1px solid ${UI.border}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            overflow: "auto",
          }}
        >
          {sel ? (
            <canvas
              ref={inferCanvasRef}
              style={{
                width: imgRef.current?.width ? (imgRef.current.width * zoom) / 100 : "auto",
                height: imgRef.current?.height ? (imgRef.current.height * zoom) / 100 : "auto",
                display: "block",
              }}
            />
          ) : (
            <div style={{ color: UI.text3, fontSize: 12 }}>Load an image in Tab 1 to inspect predictions.</div>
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
          <div style={{ padding: 14, background: UI.cardBg, borderRadius: 8, border: `1px solid ${UI.border}` }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8, color: UI.text1 }}>
              Detected Objects ({detectedBoxes.length})
            </div>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
              <thead>
                <tr style={{ borderBottom: `1px solid ${UI.borderStrong}`, textAlign: "left", color: UI.text3 }}>
                  <th style={{ padding: "6px 8px" }}>#</th>
                  <th style={{ padding: "6px 8px" }}>Class</th>
                  <th style={{ padding: "6px 8px" }}>Confidence</th>
                  <th style={{ padding: "6px 8px" }}>Bounding Box [X1, Y1, X2, Y2]</th>
                </tr>
              </thead>
              <tbody>
                {detectedBoxes.map((b, idx) => (
                  <tr key={idx} style={{ borderBottom: `1px solid ${UI.border}` }}>
                    <td style={{ padding: "5px 8px", color: UI.text2 }}>{idx + 1}</td>
                    <td style={{ padding: "5px 8px", fontWeight: 600, color: getShapeColor(b.class_name, classes) }}>
                      {b.class_name}
                    </td>
                    <td style={{ padding: "5px 8px", color: UI.text1 }}>{(b.confidence * 100).toFixed(1)}%</td>
                    <td style={{ padding: "5px 8px", fontFamily: "monospace", color: UI.text2 }}>
                      [{Math.round(b.x1)}, {Math.round(b.y1)}, {Math.round(b.x2)}, {Math.round(b.y2)}]
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
