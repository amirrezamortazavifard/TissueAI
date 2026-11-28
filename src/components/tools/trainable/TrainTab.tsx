import React, { useRef, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import {
  Brain,
  Play,
  Square as StopIcon,
  Loader2,
  Activity,
  Terminal,
  FolderOpen,
  ArrowRight,
} from "lucide-react";
import {
  ImageItem,
  LabelmeShape,
  TrainingClass,
  TrainArch,
  FeatureSettings,
  TrainableModelMetadata,
  UI,
  shapeToPixelBox,
  formatDuration,
} from "./types";

interface TrainTabProps {
  images: ImageItem[];
  selImgIdx: number;
  shapes: LabelmeShape[];
  classes: TrainingClass[];
  dirtyLabels: boolean;
  imgRef: React.MutableRefObject<HTMLImageElement | null>;
  onSaveLabels: () => Promise<void>;
  detectionArch: TrainArch;
  setDetectionArch: (arch: TrainArch) => void;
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
    output_dir: string;
  };
  setYoloxSettings: React.Dispatch<
    React.SetStateAction<{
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
      output_dir: string;
    }>
  >;
  pixelFeatureSettings: FeatureSettings;
  setPixelFeatureSettings: React.Dispatch<React.SetStateAction<FeatureSettings>>;
  isTraining: boolean;
  setIsTraining: (v: boolean) => void;
  trainStatusMsg: string;
  setTrainStatusMsg: (m: string) => void;
  lossHistory: number[];
  setLossHistory: React.Dispatch<React.SetStateAction<number[]>>;
  valLossHistory: number[];
  setValLossHistory: React.Dispatch<React.SetStateAction<number[]>>;
  currentEpoch: number;
  setCurrentEpoch: (v: number) => void;
  totalEpochs: number;
  setTotalEpochs: (v: number) => void;
  latestValMap: number | null;
  setLatestValMap: (v: number | null) => void;
  elapsedMs: number;
  setElapsedMs: (v: number) => void;
  etaMs: number;
  setEtaMs: (v: number) => void;
  bestValLoss: number | null;
  setBestValLoss: (v: number | null) => void;
  trainLogs: string[];
  setTrainLogs: React.Dispatch<React.SetStateAction<string[]>>;
  onModelTrained: (modelPath: string, meta?: TrainableModelMetadata | null) => void;
  onGoToPredict: () => void;
}

export default function TrainTab({
  images,
  selImgIdx,
  shapes,
  classes,
  dirtyLabels,
  imgRef,
  onSaveLabels,
  detectionArch,
  setDetectionArch,
  yoloxSettings,
  setYoloxSettings,
  pixelFeatureSettings,
  setPixelFeatureSettings,
  isTraining,
  setIsTraining,
  trainStatusMsg,
  setTrainStatusMsg,
  lossHistory,
  setLossHistory,
  valLossHistory,
  setValLossHistory,
  currentEpoch,
  setCurrentEpoch,
  totalEpochs,
  setTotalEpochs,
  latestValMap,
  setLatestValMap,
  elapsedMs,
  setElapsedMs,
  etaMs,
  setEtaMs,
  bestValLoss,
  setBestValLoss,
  trainLogs,
  setTrainLogs,
  onModelTrained,
  onGoToPredict,
}: TrainTabProps) {
  const [hiddenLayersStr, setHiddenLayersStr] = useState("64, 32");
  const [trainedPathReady, setTrainedPathReady] = useState("");
  const logTerminalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (logTerminalRef.current) {
      logTerminalRef.current.scrollTop = logTerminalRef.current.scrollHeight;
    }
  }, [trainLogs]);

  const inputStyle: React.CSSProperties = {
    padding: "6px 8px",
    background: UI.inputBg,
    border: `1px solid ${UI.borderStrong}`,
    borderRadius: 5,
    color: UI.text1,
    fontSize: 12,
    width: "100%",
  };

  const labelStyle: React.CSSProperties = {
    display: "flex",
    flexDirection: "column",
    gap: 4,
    fontSize: 11,
    color: UI.text2,
  };

  const handleBrowseOutDir = async () => {
    const dir = await open({ directory: true, title: "Select Model Output Directory" });
    if (dir && typeof dir === "string") {
      setYoloxSettings((p) => ({ ...p, output_dir: dir }));
    }
  };

  const collectShapesForImage = async (imgPath: string, idx: number): Promise<LabelmeShape[]> => {
    if (idx === selImgIdx) return shapes;
    try {
      const lblPath = await invoke<string>("get_label_file_path", { imagePath: imgPath });
      const f = await invoke<{ shapes: LabelmeShape[] }>("load_labelme_json", { path: lblPath });
      return f?.shapes || [];
    } catch {
      return [];
    }
  };

  const handleStartTraining = async () => {
    const targetImages = images.length > 0 ? images : [];
    if (targetImages.length === 0) {
      setTrainStatusMsg("Error: Please load at least one annotated image in Tab 1 first.");
      return;
    }

    if (dirtyLabels) {
      await onSaveLabels();
    }

    setIsTraining(true);
    setLossHistory([]);
    setValLossHistory([]);
    setCurrentEpoch(0);
    setTotalEpochs(yoloxSettings.epochs);
    setLatestValMap(null);
    setElapsedMs(0);
    setEtaMs(0);
    setBestValLoss(null);
    setTrainLogs([]);
    setTrainedPathReady("");
    setTrainStatusMsg(`Starting ${detectionArch.toUpperCase()} training on ${targetImages.length} image(s)...`);

    try {
      const image_paths = targetImages.map((img) => img.path);
      const output_dir =
        yoloxSettings.output_dir.trim() ||
        (detectionArch === "pixel_mlp"
          ? "models/pixel_segmentation"
          : detectionArch === "ssd"
            ? "models/ssd"
            : "models/yolox");

      if (detectionArch === "pixel_mlp") {
        const parsedHidden = hiddenLayersStr
          .split(",")
          .map((s) => parseInt(s.trim(), 10))
          .filter((n) => !Number.isNaN(n) && n > 0);

        const annotations = await Promise.all(
          targetImages.map(async (im, idx) => {
            const imgShapes = await collectShapesForImage(im.path, idx);
            return imgShapes.map((s) => {
              const cid = classes.findIndex((c) => c.name === s.label);
              return {
                polygon: s.points.map((pt) => ({ x: pt[0], y: pt[1] })),
                shape_type: s.shape_type,
                stroke_width: s.stroke_width ?? 14,
                class_id: cid >= 0 ? cid : 0,
              };
            });
          })
        );

        const res = await invoke<{
          loss_history: number[];
          accuracy: number;
          model_path: string;
          message: string;
        }>("train_segmentation_model", {
          request: {
            image_paths,
            annotations,
            classes: classes.map((c, idx) => ({ id: idx, name: c.name, color: c.color })),
            settings: {
              hidden_layers: parsedHidden.length > 0 ? parsedHidden : [64, 32],
              learning_rate: yoloxSettings.learning_rate,
              epochs: yoloxSettings.epochs,
              batch_size: yoloxSettings.batch_size,
            },
            feature_settings: pixelFeatureSettings,
            output_dir,
          },
        });

        setTrainStatusMsg(res.message);
        setTrainedPathReady(res.model_path);
        const meta = await invoke<TrainableModelMetadata | null>("inspect_trainable_model", {
          modelPath: res.model_path,
        });
        onModelTrained(res.model_path, meta);
      } else if (detectionArch === "yolox") {
        const annotations = await Promise.all(
          targetImages.map(async (im, idx) => {
            const imgShapes = await collectShapesForImage(im.path, idx);
            let imgW = (idx === selImgIdx ? imgRef.current?.width : im.width) || im.width || 0;
            let imgH = (idx === selImgIdx ? imgRef.current?.height : im.height) || im.height || 0;
            if (imgW === 0 || imgH === 0) {
              try {
                const info = await invoke<{ width: number; height: number }>("load_trainable_image_info", {
                  path: im.path,
                });
                imgW = info.width || 640;
                imgH = info.height || 640;
              } catch {
                imgW = 640;
                imgH = 640;
              }
            }

            return imgShapes
              .map((s) => {
                const box = shapeToPixelBox(s, imgW, imgH);
                if (!box) return null;
                const w = Math.max(1, box.x2 - box.x1);
                const h = Math.max(1, box.y2 - box.y1);
                const cx = box.x1 + w / 2;
                const cy = box.y1 + h / 2;
                const cIdx = classes.findIndex((c) => c.name === s.label);
                return {
                  class_id: cIdx >= 0 ? cIdx : 0,
                  x_center: cx / imgW,
                  y_center: cy / imgH,
                  width: w / imgW,
                  height: h / imgH,
                };
              })
              .filter((x): x is NonNullable<typeof x> => x !== null);
          })
        );

        const classTuples = classes.map((c, idx) => [idx, c.name]);
        const res = await invoke<{
          message: string;
          loss_history: number[];
          model_path: string;
        }>("train_yolox_model", {
          request: {
            image_paths,
            annotations,
            classes: classTuples,
            epochs: yoloxSettings.epochs,
            batch_size: yoloxSettings.batch_size,
            learning_rate: yoloxSettings.learning_rate,
            weight_decay: yoloxSettings.weight_decay,
            optimizer: yoloxSettings.optimizer,
            model_size: yoloxSettings.model_size,
            image_size: yoloxSettings.image_size,
            val_split: yoloxSettings.val_split,
            augment: yoloxSettings.augment,
            patience: yoloxSettings.patience,
            output_dir,
          },
        });

        setTrainStatusMsg(res.message);
        setTrainedPathReady(res.model_path);
        const meta = await invoke<TrainableModelMetadata | null>("inspect_trainable_model", {
          modelPath: res.model_path,
        });
        onModelTrained(res.model_path, meta);
      } else {
        // SSD training with true pixel coordinates (backend reads actual image dims!)
        const annotations = await Promise.all(
          targetImages.map(async (im, idx) => {
            const imgShapes = await collectShapesForImage(im.path, idx);
            let imgW = (idx === selImgIdx ? imgRef.current?.width : im.width) || im.width || 640;
            let imgH = (idx === selImgIdx ? imgRef.current?.height : im.height) || im.height || 640;
            return imgShapes
              .map((s) => {
                const box = shapeToPixelBox(s, imgW, imgH);
                if (!box) return null;
                const cIdx = classes.findIndex((c) => c.name === s.label);
                return {
                  class_id: cIdx >= 0 ? cIdx : 0,
                  x1: box.x1,
                  y1: box.y1,
                  x2: box.x2,
                  y2: box.y2,
                };
              })
              .filter((x): x is NonNullable<typeof x> => x !== null);
          })
        );

        const res = await invoke<{
          message: string;
          loss_history: number[];
          model_path: string;
        }>("train_ssd_model", {
          request: {
            image_paths,
            annotations,
            classes: classes.map((c) => c.name),
            epochs: yoloxSettings.epochs,
            batch_size: yoloxSettings.batch_size,
            learning_rate: yoloxSettings.learning_rate,
            weight_decay: yoloxSettings.weight_decay,
            optimizer: yoloxSettings.optimizer,
            val_split: yoloxSettings.val_split,
            augment: yoloxSettings.augment,
            output_dir,
          },
        });

        setTrainStatusMsg(res.message);
        setTrainedPathReady(res.model_path);
        const meta = await invoke<TrainableModelMetadata | null>("inspect_trainable_model", {
          modelPath: res.model_path,
        });
        onModelTrained(res.model_path, meta);
      }
    } catch (e: unknown) {
      setTrainStatusMsg(`Error: ${String(e)}`);
    } finally {
      setIsTraining(false);
    }
  };

  const handleStopTraining = async () => {
    try {
      await invoke("cancel_trainable_training");
      setTrainStatusMsg("Cancellation requested — finishing current batch/epoch and saving checkpoint...");
    } catch (e: unknown) {
      setTrainStatusMsg(`Cancel failed: ${String(e)}`);
    }
  };

  // SVG chart bounds
  const allLosses = [...lossHistory, ...valLossHistory];
  const chartMax = allLosses.length > 0 ? Math.max(...allLosses, 1e-4) * 1.08 : 1.0;
  const chartMin = allLosses.length > 0 ? Math.max(0, Math.min(...allLosses) * 0.9) : 0.0;
  const toY = (v: number) =>
    chartMax === chartMin ? 50 : 12 + (1 - (v - chartMin) / (chartMax - chartMin)) * 76;

  return (
    <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>
      {/* Left Sidebar: Training Configuration */}
      <div
        style={{
          width: 370,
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
            <Brain size={17} style={{ color: UI.accent }} /> Model Training Configuration
          </h3>
          <p style={{ margin: 0, fontSize: 11, color: UI.text2 }}>
            Choose Pixel Segmentation (fast histology scribbles/polygons) or Deep Object Detection (YOLOX / SSD).
          </p>
        </div>

        {/* Architecture Selector */}
        <label style={labelStyle}>
          Training Task & Architecture
          <select
            value={detectionArch}
            onChange={(e) => setDetectionArch(e.target.value as TrainArch)}
            disabled={isTraining}
            style={inputStyle}
          >
            <option value="pixel_mlp">Pixel Segmentation (Multi-Scale Features + MLP)</option>
            <option value="yolox">YOLOX Object Detection (Darknet + FPN)</option>
            <option value="ssd">SSD300 Object Detection (VGG16 MultiBox)</option>
          </select>
        </label>

        {detectionArch === "yolox" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <label style={labelStyle}>
              YOLOX Scale
              <select
                value={yoloxSettings.model_size}
                onChange={(e) => setYoloxSettings((p) => ({ ...p, model_size: e.target.value }))}
                style={inputStyle}
              >
                <option value="yolox-nano">Nano (Fast CPU)</option>
                <option value="yolox-tiny">Tiny</option>
                <option value="yolox-s">Small (Balanced)</option>
                <option value="yolox-m">Medium</option>
                <option value="yolox-l">Large</option>
              </select>
            </label>
            <label style={labelStyle}>
              Input Resolution
              <select
                value={yoloxSettings.image_size}
                onChange={(e) => setYoloxSettings((p) => ({ ...p, image_size: +e.target.value }))}
                style={inputStyle}
              >
                <option value={320}>320×320 (Fastest)</option>
                <option value={416}>416×416</option>
                <option value={512}>512×512</option>
                <option value={640}>640×640 (Accurate)</option>
              </select>
            </label>
          </div>
        )}

        {detectionArch === "pixel_mlp" && (
          <div
            style={{
              padding: 10,
              background: UI.elevatedBg,
              borderRadius: 6,
              border: `1px solid ${UI.border}`,
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 700, color: UI.text2 }}>
              Histology Pixel Feature Extractors (HSV + Multi-Scale)
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: UI.text1 }}>
              <input
                type="checkbox"
                checked={pixelFeatureSettings.gaussian_enabled}
                onChange={(e) => setPixelFeatureSettings((p) => ({ ...p, gaussian_enabled: e.target.checked }))}
              />
              Gaussian Texture Blur (σ = 1.0, 2.0)
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: UI.text1 }}>
              <input
                type="checkbox"
                checked={pixelFeatureSettings.sobel_enabled}
                onChange={(e) => setPixelFeatureSettings((p) => ({ ...p, sobel_enabled: e.target.checked }))}
              />
              Sobel Edge Magnitude (σ = 1.0, 2.0)
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: UI.text1 }}>
              <input
                type="checkbox"
                checked={pixelFeatureSettings.laplacian_enabled}
                onChange={(e) => setPixelFeatureSettings((p) => ({ ...p, laplacian_enabled: e.target.checked }))}
              />
              Laplacian Membrane/Nuclei Filter (σ = 2.0, 4.0)
            </label>
            <label style={labelStyle}>
              MLP Hidden Layers
              <input
                value={hiddenLayersStr}
                onChange={(e) => setHiddenLayersStr(e.target.value)}
                placeholder="64, 32"
                style={inputStyle}
              />
            </label>
          </div>
        )}

        {/* Shared Hyperparameters */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <label style={labelStyle}>
            Epochs
            <input
              type="number"
              min={1}
              value={yoloxSettings.epochs}
              onChange={(e) => setYoloxSettings((p) => ({ ...p, epochs: Math.max(1, +e.target.value) }))}
              style={inputStyle}
            />
          </label>
          <label style={labelStyle}>
            Batch Size
            <input
              type="number"
              min={1}
              value={yoloxSettings.batch_size}
              onChange={(e) => setYoloxSettings((p) => ({ ...p, batch_size: Math.max(1, +e.target.value) }))}
              style={inputStyle}
            />
          </label>
          <label style={labelStyle}>
            Learning Rate
            <input
              type="number"
              step={0.0001}
              min={0.00001}
              value={yoloxSettings.learning_rate}
              onChange={(e) => setYoloxSettings((p) => ({ ...p, learning_rate: +e.target.value }))}
              style={inputStyle}
            />
          </label>
          {detectionArch !== "pixel_mlp" && (
            <label style={labelStyle}>
              Optimizer
              <select
                value={yoloxSettings.optimizer}
                onChange={(e) => setYoloxSettings((p) => ({ ...p, optimizer: e.target.value }))}
                style={inputStyle}
              >
                <option value="adam">Adam</option>
                <option value="adamw">AdamW</option>
                <option value="sgd">SGD</option>
              </select>
            </label>
          )}
        </div>

        {detectionArch !== "pixel_mlp" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <label style={labelStyle}>
              Validation Split ({Math.round(yoloxSettings.val_split * 100)}%)
              <input
                type="range"
                min={0}
                max={0.4}
                step={0.05}
                value={yoloxSettings.val_split}
                onChange={(e) => setYoloxSettings((p) => ({ ...p, val_split: +e.target.value }))}
              />
            </label>
            <label style={labelStyle}>
              Early Stop Patience
              <input
                type="number"
                min={0}
                value={yoloxSettings.patience}
                onChange={(e) => setYoloxSettings((p) => ({ ...p, patience: Math.max(0, +e.target.value) }))}
                title="0 disables early stopping"
                style={inputStyle}
              />
            </label>
            <label style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: UI.text1 }}>
              <input
                type="checkbox"
                checked={yoloxSettings.augment}
                onChange={(e) => setYoloxSettings((p) => ({ ...p, augment: e.target.checked }))}
              />
              Pathology Data Augmentation (Flips + Stain/Contrast Jitter)
            </label>
          </div>
        )}

        <label style={labelStyle}>
          Output Directory
          <div style={{ display: "flex", gap: 6 }}>
            <input
              value={yoloxSettings.output_dir}
              onChange={(e) => setYoloxSettings((p) => ({ ...p, output_dir: e.target.value }))}
              placeholder={`Auto (models/${detectionArch})`}
              style={inputStyle}
            />
            <button
              onClick={handleBrowseOutDir}
              style={{
                padding: "0 10px",
                background: UI.elevatedBg,
                border: `1px solid ${UI.borderStrong}`,
                borderRadius: 5,
                color: UI.text1,
                cursor: "pointer",
              }}
              title="Browse folder"
            >
              <FolderOpen size={14} />
            </button>
          </div>
        </label>

        {/* Dataset Summary Card */}
        <div style={{ padding: 10, background: UI.elevatedBg, borderRadius: 8, border: `1px solid ${UI.border}` }}>
          <div style={{ fontSize: 10, fontWeight: 700, color: UI.text3, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>
            Dataset Readiness
          </div>
          <div style={{ fontSize: 12, display: "flex", justifyContent: "space-between", marginBottom: 3, color: UI.text2 }}>
            <span>Loaded Images:</span> <strong style={{ color: UI.text1 }}>{images.length}</strong>
          </div>
          <div style={{ fontSize: 12, display: "flex", justifyContent: "space-between", color: UI.text2 }}>
            <span>Active Classes:</span> <strong style={{ color: UI.text1 }}>{classes.length}</strong>
          </div>
        </div>

        {/* Action Buttons */}
        <div style={{ display: "flex", gap: 8 }}>
          <button
            onClick={handleStartTraining}
            disabled={isTraining}
            style={{
              flex: 1,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              padding: "11px 16px",
              background: isTraining ? UI.elevatedBg : UI.accent,
              color: isTraining ? UI.text2 : "#080D18",
              border: "none",
              borderRadius: 6,
              cursor: isTraining ? "not-allowed" : "pointer",
              fontSize: 13,
              fontWeight: 700,
            }}
          >
            {isTraining ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />}
            {isTraining ? "Training Active..." : `Start ${detectionArch.toUpperCase()}`}
          </button>

          {isTraining && (
            <button
              onClick={handleStopTraining}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                padding: "11px 14px",
                background: UI.danger,
                color: "#fff",
                border: "none",
                borderRadius: 6,
                cursor: "pointer",
                fontSize: 12,
                fontWeight: 700,
              }}
              title="Stop training safely and keep best checkpoint"
            >
              <StopIcon size={14} /> Stop
            </button>
          )}
        </div>

        {trainStatusMsg && (
          <div style={{ padding: 10, background: UI.elevatedBg, borderRadius: 6, fontSize: 12, border: `1px solid ${UI.borderStrong}`, color: UI.text1 }}>
            {trainStatusMsg}
          </div>
        )}

        {trainedPathReady && !isTraining && (
          <button
            onClick={onGoToPredict}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              padding: "9px 14px",
              background: "rgba(32, 201, 151, 0.16)",
              color: UI.success,
              border: `1px solid ${UI.success}`,
              borderRadius: 6,
              cursor: "pointer",
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            Evaluate Trained Model in Tab 3 <ArrowRight size={14} />
          </button>
        )}
      </div>

      {/* Right Column: Real-Time Analytics */}
      <div style={{ flex: 1, padding: 20, overflowY: "auto", display: "flex", flexDirection: "column", gap: 14, background: UI.panelBg }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <h3 style={{ margin: "0 0 2px", fontSize: 16, fontWeight: 700, color: UI.text1 }}>
              Real-Time Training Telemetry
            </h3>
            <span style={{ fontSize: 12, color: UI.text2 }}>
              Best-checkpoint auto-save with async non-blocking execution
            </span>
          </div>
          {isTraining && (
            <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "4px 10px", background: "rgba(50, 213, 232, 0.16)", color: UI.accent, borderRadius: 12, fontSize: 12, fontWeight: 700 }}>
              <Loader2 size={14} className="animate-spin" /> Running...
            </div>
          )}
        </div>

        {/* KPI Cards */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 10 }}>
          <div style={{ padding: 10, background: UI.cardBg, borderRadius: 8, border: `1px solid ${UI.border}` }}>
            <div style={{ fontSize: 10, color: UI.text3, textTransform: "uppercase" }}>Epoch</div>
            <div style={{ fontSize: 16, fontWeight: 700, color: UI.text1 }}>
              {currentEpoch} / {totalEpochs || yoloxSettings.epochs}
            </div>
          </div>
          <div style={{ padding: 10, background: UI.cardBg, borderRadius: 8, border: `1px solid ${UI.border}` }}>
            <div style={{ fontSize: 10, color: UI.text3, textTransform: "uppercase" }}>Train / Best Loss</div>
            <div style={{ fontSize: 16, fontWeight: 700, color: UI.accent }}>
              {lossHistory.length > 0 ? lossHistory[lossHistory.length - 1].toFixed(4) : "—"}
              {bestValLoss !== null && Number.isFinite(bestValLoss) && (
                <span style={{ fontSize: 11, color: UI.success, marginLeft: 6 }}>
                  ({bestValLoss.toFixed(4)})
                </span>
              )}
            </div>
          </div>
          <div style={{ padding: 10, background: UI.cardBg, borderRadius: 8, border: `1px solid ${UI.border}` }}>
            <div style={{ fontSize: 10, color: UI.text3, textTransform: "uppercase" }}>
              {detectionArch === "pixel_mlp" ? "Pixel Acc" : "Val F1@0.5"}
            </div>
            <div style={{ fontSize: 16, fontWeight: 700, color: UI.success }}>
              {latestValMap !== null ? `${(latestValMap * 100).toFixed(1)}%` : "—"}
            </div>
          </div>
          <div style={{ padding: 10, background: UI.cardBg, borderRadius: 8, border: `1px solid ${UI.border}` }}>
            <div style={{ fontSize: 10, color: UI.text3, textTransform: "uppercase" }}>Elapsed / ETA</div>
            <div style={{ fontSize: 15, fontWeight: 700, color: UI.text1 }}>
              {formatDuration(elapsedMs)} <span style={{ fontSize: 11, color: UI.text3 }}>/ {formatDuration(etaMs)}</span>
            </div>
          </div>
        </div>

        {/* Progress Bar */}
        {totalEpochs > 0 && (
          <div style={{ padding: 10, background: UI.cardBg, borderRadius: 8, border: `1px solid ${UI.border}` }}>
            <div style={{ width: "100%", height: 7, background: UI.elevatedBg, borderRadius: 4, overflow: "hidden" }}>
              <div
                style={{
                  width: `${Math.min(100, (currentEpoch / totalEpochs) * 100)}%`,
                  height: "100%",
                  background: UI.accent,
                  transition: "width 0.25s ease",
                }}
              />
            </div>
          </div>
        )}

        {/* Dual Loss SVG Graph */}
        <div style={{ padding: 14, background: UI.cardBg, borderRadius: 8, border: `1px solid ${UI.border}` }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
            <span style={{ fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", gap: 6, color: UI.text1 }}>
              <Activity size={15} style={{ color: UI.accent }} /> Train vs Validation Loss
            </span>
            <div style={{ display: "flex", gap: 14, fontSize: 11, color: UI.text2 }}>
              <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
                <span style={{ width: 10, height: 3, background: UI.accent, display: "inline-block" }} /> Train
              </span>
              {valLossHistory.length > 0 && (
                <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <span style={{ width: 10, height: 3, background: UI.success, display: "inline-block" }} /> Val
                </span>
              )}
            </div>
          </div>

          {lossHistory.length > 0 ? (
            <div style={{ display: "flex", alignItems: "stretch", gap: 8 }}>
              <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", fontSize: 10, color: UI.text3, padding: "8px 0", textAlign: "right", minWidth: 42 }}>
                <span>{chartMax.toFixed(3)}</span>
                <span>{((chartMax + chartMin) / 2).toFixed(3)}</span>
                <span>{chartMin.toFixed(3)}</span>
              </div>
              <svg
                width="100%"
                height={170}
                viewBox={`0 0 ${Math.max(10, lossHistory.length - 1)} 100`}
                preserveAspectRatio="none"
                style={{ overflow: "visible", flex: 1 }}
              >
                <line x1="0" y1="12" x2={Math.max(10, lossHistory.length - 1)} y2="12" stroke="rgba(255,255,255,0.08)" strokeDasharray="2" />
                <line x1="0" y1="50" x2={Math.max(10, lossHistory.length - 1)} y2="50" stroke="rgba(255,255,255,0.08)" strokeDasharray="2" />
                <line x1="0" y1="88" x2={Math.max(10, lossHistory.length - 1)} y2="88" stroke="rgba(255,255,255,0.08)" strokeDasharray="2" />

                <polyline
                  fill="none"
                  stroke="#32D5E8"
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                  points={lossHistory.map((l, i) => `${i},${toY(l)}`).join(" ")}
                />
                {valLossHistory.length > 0 && (
                  <polyline
                    fill="none"
                    stroke="#20C997"
                    strokeWidth="2"
                    vectorEffect="non-scaling-stroke"
                    points={valLossHistory.map((l, i) => `${i},${toY(l)}`).join(" ")}
                  />
                )}
              </svg>
            </div>
          ) : (
            <div style={{ height: 170, display: "flex", alignItems: "center", justifyContent: "center", color: UI.text3, fontSize: 12, border: `1px dashed ${UI.borderStrong}`, borderRadius: 6 }}>
              No training telemetry yet. Configure parameters on the left and click Start.
            </div>
          )}
        </div>

        {/* Live Terminal Console */}
        <div
          style={{
            flex: 1,
            padding: 12,
            background: "#060911",
            borderRadius: 8,
            border: `1px solid ${UI.border}`,
            display: "flex",
            flexDirection: "column",
            fontFamily: "Consolas, monospace",
            minHeight: 140,
          }}
        >
          <div style={{ fontSize: 11, color: UI.text3, marginBottom: 6, display: "flex", alignItems: "center", gap: 6 }}>
            <Terminal size={13} /> Training Stream Logs
          </div>
          <div ref={logTerminalRef} style={{ flex: 1, overflowY: "auto", fontSize: 11, color: "#20C997", display: "flex", flexDirection: "column", gap: 2 }}>
            {trainLogs.length > 0 ? (
              trainLogs.map((log, i) => <div key={i}>{log}</div>)
            ) : (
              <div style={{ color: UI.text3 }}>Ready... Waiting for training job.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
