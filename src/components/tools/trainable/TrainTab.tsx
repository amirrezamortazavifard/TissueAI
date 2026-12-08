import React, { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import {
  ArrowRight,
  Brain,
  FolderOpen,
  Loader2,
  Lock,
  Play,
  Sparkles,
  Square as StopIcon,
} from "lucide-react";
import { useNotification } from "../../../contexts/NotificationContext";
import { TRAINING_PRESETS, type TrainingPreset } from "./presets";
import PreFlightPanel, { buildPreFlightReport } from "./train/PreFlightPanel";
import PythonEnvWizard from "./train/PythonEnvWizard";
import TelemetryCharts from "./train/TelemetryCharts";
import { SectionCard, ToggleSwitch } from "./ui/Primitives";
import {
  ClassMetric,
  FeatureSettings,
  ImageItem,
  LabelmeShape,
  TrainArch,
  TrainableModelListItem,
  TrainableModelMetadata,
  TrainingClass,
  UI,
  shapeToPixelBox,
} from "./types";

interface TrainTabProps {
  images: ImageItem[];
  selImgIdx: number;
  shapes: LabelmeShape[];
  classes: TrainingClass[];
  dirtyLabels: boolean;
  imgRef: React.MutableRefObject<HTMLImageElement | null>;
  defaultOutputBase: string;
  onSaveLabels: () => Promise<boolean>;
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
    skip_unannotated?: boolean;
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
      skip_unannotated?: boolean;
      output_dir: string;
    }>
  >;
  runName: string;
  setRunName: (v: string) => void;
  hiddenLayersStr: string;
  setHiddenLayersStr: (v: string) => void;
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
  valMetricHistory: number[];
  setValMetricHistory: React.Dispatch<React.SetStateAction<number[]>>;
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
  lrHistory: number[];
  setLrHistory: React.Dispatch<React.SetStateAction<number[]>>;
  perClassMetrics: ClassMetric[];
  setPerClassMetrics: React.Dispatch<React.SetStateAction<ClassMetric[]>>;
  confusionMatrix: number[][];
  setConfusionMatrix: React.Dispatch<React.SetStateAction<number[][]>>;
  backendTrainingActive: boolean;
  setBackendTrainingActive: (v: boolean) => void;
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
  defaultOutputBase,
  onSaveLabels,
  detectionArch,
  setDetectionArch,
  yoloxSettings,
  setYoloxSettings,
  runName,
  setRunName,
  hiddenLayersStr,
  setHiddenLayersStr,
  pixelFeatureSettings,
  setPixelFeatureSettings,
  isTraining,
  setIsTraining,
  trainStatusMsg: _trainStatusMsg,
  setTrainStatusMsg,
  lossHistory,
  setLossHistory,
  valLossHistory,
  setValLossHistory,
  valMetricHistory,
  setValMetricHistory,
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
  lrHistory,
  setLrHistory,
  perClassMetrics,
  setPerClassMetrics,
  confusionMatrix,
  setConfusionMatrix,
  backendTrainingActive,
  setBackendTrainingActive,
  onModelTrained,
  onGoToPredict,
}: TrainTabProps) {
  const notify = useNotification();
  const [trainedPathReady, setTrainedPathReady] = useState("");
  const [activePresetId, setActivePresetId] = useState<string>("nuclei-yolox-nano");
  const [numTrees, setNumTrees] = useState<number>(28);
  const [maxDepth, setMaxDepth] = useState<number>(10);
  const [seed, setSeed] = useState<number>(42);
  const [resumeFrom, setResumeFrom] = useState<string>("");
  const [pythonEnvReady, setPythonEnvReady] = useState<boolean>(false);
  const [modelCached, setModelCached] = useState<boolean>(true);
  const [savedCheckpoints, setSavedCheckpoints] = useState<TrainableModelListItem[]>([]);
  const [diskClassCounts, setDiskClassCounts] = useState<Record<string, number>>({});
  const startingRef = useRef(false);

  useEffect(() => {
    invoke<TrainableModelListItem[]>("list_trainable_models", { customDir: defaultOutputBase || null })
      .then((items) => setSavedCheckpoints(items))
      .catch(() => {});
  }, [defaultOutputBase, trainedPathReady]);
  const logTerminalRef = useRef<HTMLDivElement>(null);
  const isPixelArch = detectionArch === "pixel_mlp" || detectionArch === "pixel_rf";

  const skipUnannotated = yoloxSettings.skip_unannotated ?? true;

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

  // Compute class distribution across ALL loaded images cleanly whenever dataset/shapes change
  useEffect(() => {
    let alive = true;
    const scan = async () => {
      const counts: Record<string, number> = {};
      for (let i = 0; i < images.length; i++) {
        const list = i === selImgIdx
          ? shapes
          : await collectShapesForImage(images[i].path, i);
        for (const s of list) {
          counts[s.label] = (counts[s.label] ?? 0) + 1;
        }
      }
      if (alive) setDiskClassCounts(counts);
    };
    void scan();
    return () => {
      alive = false;
    };
  }, [images, selImgIdx, shapes]);

  const preFlight = useMemo(
    () =>
      buildPreFlightReport({
        images,
        selImgIdx,
        shapes,
        classes,
        arch: detectionArch,
        valSplit: yoloxSettings.val_split,
        skipUnannotated,
        shapeCountsByClass: diskClassCounts,
        batchSize: yoloxSettings.batch_size,
        inputSize: yoloxSettings.image_size,
        modelSize: yoloxSettings.model_size,
      }),
    [images, selImgIdx, shapes, classes, detectionArch, yoloxSettings.val_split, yoloxSettings.batch_size, yoloxSettings.image_size, yoloxSettings.model_size, skipUnannotated, diskClassCounts]
  );

  useEffect(() => {
    if (logTerminalRef.current) {
      logTerminalRef.current.scrollTop = logTerminalRef.current.scrollHeight;
    }
  }, [trainLogs]);

  const applyPreset = (preset: TrainingPreset) => {
    setActivePresetId(preset.id);
    setDetectionArch(preset.arch);
    setYoloxSettings((p) => ({
      ...p,
      ...preset.yolox,
    }));
    setHiddenLayersStr(preset.pixel.hiddenLayersStr);
    setPixelFeatureSettings(preset.pixel.features);
    notify.info(`Applied preset: ${preset.title}`);
  };

  const handleBrowseOutDir = async () => {
    const dir = await open({ directory: true, title: "Select Model Output Directory" });
    if (dir && typeof dir === "string") {
      setYoloxSettings((p) => ({ ...p, output_dir: dir }));
    }
  };

  const handleStartTraining = async () => {
    if (startingRef.current || isTraining || backendTrainingActive) return;
    if (!preFlight.ready && preFlight.blockingError) {
      setTrainStatusMsg(`Blocked: ${preFlight.blockingError}`);
      notify.error(preFlight.blockingError);
      return;
    }
    if (!Number.isFinite(yoloxSettings.epochs) || yoloxSettings.epochs < 1) {
      notify.error("Epochs must be at least 1.");
      return;
    }
    if (!Number.isFinite(yoloxSettings.batch_size) || yoloxSettings.batch_size < 1) {
      notify.error("Batch size must be at least 1.");
      return;
    }
    if (!Number.isFinite(yoloxSettings.learning_rate) || yoloxSettings.learning_rate <= 0) {
      notify.error("Learning rate must be greater than 0.");
      return;
    }

    startingRef.current = true;
    try {
      if (dirtyLabels) {
        const ok = await onSaveLabels();
        if (!ok) {
          startingRef.current = false;
          return;
        }
      }

      const targetImages = images;
      setIsTraining(true);
      setBackendTrainingActive(true);
      setLossHistory([]);
      setValLossHistory([]);
      setValMetricHistory([]);
      setLrHistory([]);
      setPerClassMetrics([]);
      setConfusionMatrix([]);
      setCurrentEpoch(0);
      setTotalEpochs(yoloxSettings.epochs);
      setLatestValMap(null);
      setElapsedMs(0);
      setEtaMs(0);
      setBestValLoss(null);
      setTrainLogs([]);
      setTrainedPathReady("");
      setTrainStatusMsg(`Starting ${detectionArch.toUpperCase()} training on ${targetImages.length} image(s)...`);

      const image_paths = targetImages.map((img) => img.path);
      const archSub = isPixelArch
        ? "pixel_segmentation"
        : detectionArch === "ssd"
          ? "ssd"
          : detectionArch === "ultralytics"
            ? "ultralytics"
            : "yolox";
      const trimmedOut = yoloxSettings.output_dir.trim();
      const output_dir = trimmedOut
        ? trimmedOut
        : defaultOutputBase
          ? `${defaultOutputBase}/${archSub}`
          : "";

      if (isPixelArch) {
        const parsedHidden = hiddenLayersStr
          .split(",")
          .map((s) => parseInt(s.trim(), 10))
          .filter((n) => !Number.isNaN(n) && n > 0);
        if (parsedHidden.length === 0) {
          notify.warning("Invalid hidden layers format; using default [64, 32].");
        }

        const annotations = await Promise.all(
          targetImages.map(async (im, idx) => {
            const imgShapes = await collectShapesForImage(im.path, idx);
            return imgShapes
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
          })
        );

        const res = await invoke<{
          loss_history: number[];
          accuracy: number;
          model_path: string;
          cancelled?: boolean;
          message: string;
          per_class_metrics?: ClassMetric[];
          confusion_matrix?: number[][];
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
            feature_settings: {
              ...pixelFeatureSettings,
              stain_od_enabled: pixelFeatureSettings.stain_od_enabled ?? true,
              structure_tensor_enabled: pixelFeatureSettings.structure_tensor_enabled ?? false,
            },
            output_dir,
            run_name: runName.trim() || undefined,
            val_split: yoloxSettings.val_split,
            arch: detectionArch,
            num_trees: numTrees,
            max_depth: maxDepth,
            seed: Number.isFinite(seed) ? Math.max(0, Math.floor(seed)) : 42,
          },
        });

        setTrainStatusMsg(res.message);
        if (res.per_class_metrics) setPerClassMetrics(res.per_class_metrics);
        if (res.confusion_matrix) setConfusionMatrix(res.confusion_matrix);
        if (res.model_path) {
          setTrainedPathReady(res.model_path);
          const meta = await invoke<TrainableModelMetadata | null>("inspect_trainable_model", {
            modelPath: res.model_path,
          });
          onModelTrained(res.model_path, meta);
        }
        if (res.cancelled) notify.warning(res.message);
        else notify.success(res.message);
      } else if (detectionArch === "yolox") {
        const detectionClasses = classes.filter(
          (c) => c.name.trim().toLowerCase() !== "background"
        );
        if (detectionClasses.length === 0) {
          throw new Error("Define at least 1 foreground object class for YOLOX training.");
        }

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
                const cIdx = detectionClasses.findIndex((c) => c.name === s.label);
                if (cIdx < 0) return null;
                const w = Math.max(1, box.x2 - box.x1);
                const h = Math.max(1, box.y2 - box.y1);
                const cx = box.x1 + w / 2;
                const cy = box.y1 + h / 2;
                return {
                  class_id: cIdx,
                  x_center: cx / imgW,
                  y_center: cy / imgH,
                  width: w / imgW,
                  height: h / imgH,
                };
              })
              .filter((x): x is NonNullable<typeof x> => x !== null);
          })
        );

        const classTuples = detectionClasses.map((c, idx) => [idx, c.name]);
        const res = await invoke<{
          message: string;
          loss_history: number[];
          model_path: string;
          cancelled?: boolean;
          per_class_metrics?: ClassMetric[];
          confusion_matrix?: number[][];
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
            skip_unannotated: skipUnannotated,
            output_dir,
            run_name: runName.trim() || undefined,
            seed: Number.isFinite(seed) ? Math.max(0, Math.floor(seed)) : 42,
            resume_from: resumeFrom || undefined,
          },
        });

        setTrainStatusMsg(res.message);
        if (res.per_class_metrics) setPerClassMetrics(res.per_class_metrics);
        if (res.confusion_matrix) setConfusionMatrix(res.confusion_matrix);
        if (res.model_path) {
          setTrainedPathReady(res.model_path);
          const meta = await invoke<TrainableModelMetadata | null>("inspect_trainable_model", {
            modelPath: res.model_path,
          });
          onModelTrained(res.model_path, meta);
        }
        if (res.cancelled) notify.warning(res.message);
        else notify.success(res.message);
      } else if (detectionArch === "ultralytics") {
        if (!pythonEnvReady) {
          throw new Error("Ultralytics Python Engine is not ready. Click 'Install / Setup AI Engine' above.");
        }
        const detectionClasses = classes.filter(
          (c) => c.name.trim().toLowerCase() !== "background"
        );
        if (detectionClasses.length === 0) {
          throw new Error("Define at least 1 foreground object class for Ultralytics YOLO training.");
        }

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
                const cIdx = detectionClasses.findIndex((c) => c.name === s.label);
                if (cIdx < 0) return null;
                return {
                  class_id: cIdx,
                  x_center: cx / imgW,
                  y_center: cy / imgH,
                  width: w / imgW,
                  height: h / imgH,
                };
              })
              .filter((x): x is NonNullable<typeof x> => x !== null);
          })
        );

        const weights = yoloxSettings.model_size.endsWith(".pt")
          ? yoloxSettings.model_size
          : "yolo26n.pt";

        if (!modelCached) {
          setTrainStatusMsg(`Downloading pretrained ${weights} weights...`);
          await invoke<string>("download_ultralytics_model", { modelWeights: weights });
          setModelCached(true);
        }

        const res = await invoke<{
          message: string;
          loss_history: number[];
          model_path: string;
          cancelled?: boolean;
          per_class_metrics?: ClassMetric[];
          confusion_matrix?: number[][];
        }>("train_ultralytics_model", {
          request: {
            image_paths,
            annotations,
            classes: detectionClasses.map((c) => c.name),
            model_weights: weights,
            epochs: yoloxSettings.epochs,
            batch_size: yoloxSettings.batch_size,
            learning_rate: yoloxSettings.learning_rate,
            optimizer: yoloxSettings.optimizer,
            image_size: yoloxSettings.image_size,
            val_split: yoloxSettings.val_split,
            augment: yoloxSettings.augment,
            patience: yoloxSettings.patience,
            skip_unannotated: skipUnannotated,
            output_dir,
            run_name: runName.trim() || undefined,
            seed: Number.isFinite(seed) ? Math.max(0, Math.floor(seed)) : 42,
            resume_from: resumeFrom || undefined,
          },
        });

        setTrainStatusMsg(res.message);
        if (res.per_class_metrics) setPerClassMetrics(res.per_class_metrics);
        if (res.confusion_matrix) setConfusionMatrix(res.confusion_matrix);
        if (res.model_path) {
          setTrainedPathReady(res.model_path);
          const meta = await invoke<TrainableModelMetadata | null>("inspect_trainable_model", {
            modelPath: res.model_path,
          });
          onModelTrained(res.model_path, meta);
        }
        if (res.cancelled) notify.warning(res.message);
        else notify.success(res.message);
      } else {
        const detectionClasses = classes.filter(
          (c) => c.name.trim().toLowerCase() !== "background"
        );
        if (detectionClasses.length === 0) {
          throw new Error("Define at least 1 foreground object class for SSD training.");
        }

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
                const cIdx = detectionClasses.findIndex((c) => c.name === s.label);
                if (cIdx < 0) return null;
                return {
                  class_id: cIdx,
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
          cancelled?: boolean;
          per_class_metrics?: ClassMetric[];
          confusion_matrix?: number[][];
        }>("train_ssd_model", {
          request: {
            image_paths,
            annotations,
            classes: detectionClasses.map((c) => c.name),
            epochs: yoloxSettings.epochs,
            batch_size: yoloxSettings.batch_size,
            learning_rate: yoloxSettings.learning_rate,
            weight_decay: yoloxSettings.weight_decay,
            optimizer: yoloxSettings.optimizer,
            val_split: yoloxSettings.val_split,
            augment: yoloxSettings.augment,
            patience: yoloxSettings.patience,
            skip_unannotated: skipUnannotated,
            output_dir,
            run_name: runName.trim() || undefined,
            seed: Number.isFinite(seed) ? Math.max(0, Math.floor(seed)) : 42,
            resume_from: resumeFrom || undefined,
          },
        });

        setTrainStatusMsg(res.message);
        if (res.per_class_metrics) setPerClassMetrics(res.per_class_metrics);
        if (res.confusion_matrix) setConfusionMatrix(res.confusion_matrix);
        if (res.model_path) {
          setTrainedPathReady(res.model_path);
          const meta = await invoke<TrainableModelMetadata | null>("inspect_trainable_model", {
            modelPath: res.model_path,
          });
          onModelTrained(res.model_path, meta);
        }
        if (res.cancelled) notify.warning(res.message);
        else notify.success(res.message);
      }
    } catch (e: unknown) {
      const msg = `Error: ${String(e)}`;
      setTrainStatusMsg(msg);
      notify.error(msg);
    } finally {
      startingRef.current = false;
      setIsTraining(false);
      setBackendTrainingActive(false);
    }
  };

  const handleStopTraining = async () => {
    try {
      await invoke("cancel_trainable_training");
      setTrainStatusMsg("Cancellation requested — finishing current step and saving checkpoint...");
    } catch (e: unknown) {
      setTrainStatusMsg(`Cancel failed: ${String(e)}`);
    }
  };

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

  return (
    <div style={{ display: "flex", flex: 1, minHeight: 0, overflow: "hidden" }}>
      {/* Left Sidebar: Scrollable Config + Sticky Train Footer */}
      <div
        style={{
          width: 392,
          minHeight: 0,
          borderRight: `1px solid ${UI.border}`,
          background: UI.cardBg,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        <div
          className="custom-scrollbar"
          style={{
            flex: 1,
            minHeight: 0,
            padding: 16,
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 12,
          }}
        >
        <div>
          <h3 style={{ margin: "0 0 3px", fontSize: 15, fontWeight: 700, display: "flex", alignItems: "center", gap: 8, color: UI.text1 }}>
            <Brain size={17} style={{ color: UI.accent }} /> Model Training Setup
          </h3>
          <p style={{ margin: 0, fontSize: 11, color: UI.text2 }}>
            Pick a workflow preset or tune parameters. Every run saves a versioned checkpoint.
          </p>
        </div>

        {/* Always-visible Environment & Pretrained Model Readiness Card */}
        <PythonEnvWizard
          selectedModel={
            detectionArch === "ultralytics"
              ? yoloxSettings.model_size.endsWith(".pt")
                ? yoloxSettings.model_size
                : "yolo26n.pt"
              : undefined
          }
          onReadyChange={setPythonEnvReady}
          onModelCachedChange={setModelCached}
        />

        {detectionArch === "ultralytics" && !pythonEnvReady && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "8px 10px",
              borderRadius: 6,
              border: `1px solid ${UI.warning}`,
              background: "rgba(245, 185, 66, 0.1)",
              color: UI.warning,
              fontSize: 11,
              fontWeight: 600,
            }}
          >
            <Lock size={14} style={{ flexShrink: 0 }} />
            <span>YOLO11/12/26 training is locked until Python ML Engine setup above completes.</span>
          </div>
        )}

        {/* Presets Picker */}
        <SectionCard title="Quick Clinical Presets">
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 6 }}>
            {TRAINING_PRESETS.map((preset, idx) => {
              const active = preset.arch === detectionArch && activePresetId === preset.id;
              const isOrphanLast =
                idx === TRAINING_PRESETS.length - 1 && TRAINING_PRESETS.length % 2 === 1;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={isTraining}
                  onClick={() => applyPreset(preset)}
                  title={`${preset.title} — ${preset.subtitle}`}
                  style={{
                    minWidth: 0,
                    overflow: "hidden",
                    gridColumn: isOrphanLast ? "1 / -1" : undefined,
                    textAlign: "left",
                    padding: "7px 9px",
                    borderRadius: 6,
                    border: active ? `1px solid ${UI.accent}` : `1px solid ${UI.border}`,
                    background: active ? "rgba(50, 213, 232, 0.14)" : UI.cardBg,
                    color: UI.text1,
                    cursor: isTraining ? "not-allowed" : "pointer",
                  }}
                >
                  <div style={{ fontSize: 11, fontWeight: 700, display: "flex", alignItems: "center", gap: 4, minWidth: 0 }}>
                    <Sparkles size={11} style={{ color: UI.accent, flexShrink: 0 }} />
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {preset.title.split("(")[0].trim()}
                    </span>
                  </div>
                  <div style={{ fontSize: 10, color: UI.text3, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {preset.speedHint}
                  </div>
                </button>
              );
            })}
          </div>
        </SectionCard>

        {/* Architecture + Version Tag */}
        <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: 8 }}>
          <label style={labelStyle}>
            Architecture
            <select
              value={detectionArch}
              onChange={(e) => setDetectionArch(e.target.value as TrainArch)}
              disabled={isTraining}
              style={inputStyle}
            >
              <option value="ultralytics">Ultralytics (YOLO11 / YOLO12 / YOLO26)</option>
              <option value="pixel_rf">Pixel Random Forest (Fast &amp; Robust)</option>
              <option value="pixel_mlp">Pixel MLP (Region/Stain)</option>
              <option value="yolox">YOLOX (Darknet + FPN)</option>
              <option value="ssd">SSD300 (VGG16 MultiBox)</option>
            </select>
          </label>
          <label style={labelStyle}>
            Checkpoint Run Name
            <input
              value={runName}
              onChange={(e) => setRunName(e.target.value)}
              disabled={isTraining}
              placeholder="e.g. glomeruli_v1"
              style={inputStyle}
            />
          </label>
        </div>

        {detectionArch === "ultralytics" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, opacity: pythonEnvReady ? 1 : 0.55, pointerEvents: pythonEnvReady ? "auto" : "none" }}>
            <label style={labelStyle}>
              YOLO Pretrained Model
              <select
                value={yoloxSettings.model_size.endsWith(".pt") ? yoloxSettings.model_size : "yolo26n.pt"}
                onChange={(e) => setYoloxSettings((p) => ({ ...p, model_size: e.target.value }))}
                style={inputStyle}
              >
                <option value="yolo26n.pt">YOLO26 Nano (2026 Fastest)</option>
                <option value="yolo26s.pt">YOLO26 Small (2026 Best)</option>
                <option value="yolo26m.pt">YOLO26 Medium (2026 High)</option>
                <option value="yolo11n.pt">YOLO11 Nano</option>
                <option value="yolo11s.pt">YOLO11 Small</option>
                <option value="yolo12n.pt">YOLO12 Nano (Attention)</option>
                <option value="yolo12s.pt">YOLO12 Small (Attention)</option>
              </select>
            </label>
            <label style={labelStyle}>
              Input Resolution
              <select
                value={yoloxSettings.image_size}
                onChange={(e) => setYoloxSettings((p) => ({ ...p, image_size: +e.target.value }))}
                style={inputStyle}
              >
                <option value={416}>416×416</option>
                <option value={512}>512×512</option>
                <option value={640}>640×640 (Standard)</option>
                <option value={800}>800×800 (High-Res)</option>
              </select>
            </label>
          </div>
        )}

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

        {isPixelArch && (
          <SectionCard title="Histology Feature Extractors (Z-Score Normalized)">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12, color: UI.text1 }}>
              <span>H&amp;E Stain Optical Density (Ruifrok OD)</span>
              <ToggleSwitch
                checked={pixelFeatureSettings.stain_od_enabled ?? true}
                onChange={(v) => setPixelFeatureSettings((p) => ({ ...p, stain_od_enabled: v }))}
                label="H&E Stain Optical Density"
              />
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12, color: UI.text1 }}>
              <span>Gaussian Multi-Scale Texture (σ = 1, 2)</span>
              <ToggleSwitch
                checked={pixelFeatureSettings.gaussian_enabled}
                onChange={(v) => setPixelFeatureSettings((p) => ({ ...p, gaussian_enabled: v }))}
                label="Gaussian Texture Blur"
              />
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12, color: UI.text1 }}>
              <span>Sobel Edge Magnitude (σ = 1, 2)</span>
              <ToggleSwitch
                checked={pixelFeatureSettings.sobel_enabled}
                onChange={(v) => setPixelFeatureSettings((p) => ({ ...p, sobel_enabled: v }))}
                label="Sobel Edge Magnitude"
              />
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12, color: UI.text1 }}>
              <span>Laplacian Nuclei/Membrane (σ = 2, 4)</span>
              <ToggleSwitch
                checked={pixelFeatureSettings.laplacian_enabled}
                onChange={(v) => setPixelFeatureSettings((p) => ({ ...p, laplacian_enabled: v }))}
                label="Laplacian Filter"
              />
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12, color: UI.text1 }}>
              <span>Local Variance / Structure Texture</span>
              <ToggleSwitch
                checked={pixelFeatureSettings.structure_tensor_enabled ?? false}
                onChange={(v) => setPixelFeatureSettings((p) => ({ ...p, structure_tensor_enabled: v }))}
                label="Local Variance Texture"
              />
            </div>
            {detectionArch === "pixel_rf" ? (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <label style={labelStyle}>
                  Trees (Forest Size)
                  <input
                    type="number"
                    min={4}
                    max={120}
                    value={numTrees}
                    onChange={(e) => setNumTrees(Math.max(4, Math.min(120, +e.target.value || 28)))}
                    style={inputStyle}
                  />
                </label>
                <label style={labelStyle}>
                  Max Tree Depth
                  <input
                    type="number"
                    min={4}
                    max={16}
                    value={maxDepth}
                    onChange={(e) => setMaxDepth(Math.max(4, Math.min(16, +e.target.value || 10)))}
                    style={inputStyle}
                  />
                </label>
              </div>
            ) : (
              <label style={labelStyle}>
                MLP Hidden Layers
                <input
                  value={hiddenLayersStr}
                  onChange={(e) => setHiddenLayersStr(e.target.value)}
                  placeholder="64, 32"
                  style={inputStyle}
                />
              </label>
            )}
          </SectionCard>
        )}

        {/* Shared Hyperparameters */}
        {detectionArch !== "pixel_rf" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <label style={labelStyle}>
            Epochs
            <input
              type="number"
              min={1}
              value={yoloxSettings.epochs}
              onChange={(e) => {
                const v = +e.target.value;
                setYoloxSettings((p) => ({ ...p, epochs: Number.isFinite(v) ? Math.max(1, Math.floor(v)) : 1 }));
              }}
              style={inputStyle}
            />
          </label>
          <label style={labelStyle}>
            Batch Size
            <input
              type="number"
              min={1}
              max={32}
              value={yoloxSettings.batch_size}
              onChange={(e) => {
                const v = +e.target.value;
                setYoloxSettings((p) => ({ ...p, batch_size: Number.isFinite(v) ? Math.max(1, Math.min(32, Math.floor(v))) : 1 }));
              }}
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
              onChange={(e) => {
                const v = +e.target.value;
                setYoloxSettings((p) => ({ ...p, learning_rate: Number.isFinite(v) && v > 0 ? v : 0.0001 }));
              }}
              style={inputStyle}
            />
          </label>
          <label style={labelStyle}>
            Val Split ({Math.round(yoloxSettings.val_split * 100)}%)
            <input
              type="range"
              min={0}
              max={0.4}
              step={0.05}
              value={yoloxSettings.val_split}
              onChange={(e) => setYoloxSettings((p) => ({ ...p, val_split: +e.target.value }))}
              style={{ width: "100%", accentColor: UI.accent, cursor: "pointer", marginTop: 4 }}
            />
          </label>
        </div>
        )}

        {detectionArch === "pixel_rf" && (
          <label style={labelStyle}>
            Validation Split ({Math.round(yoloxSettings.val_split * 100)}%)
            <input
              type="range"
              min={0}
              max={0.4}
              step={0.05}
              value={yoloxSettings.val_split}
              onChange={(e) => setYoloxSettings((p) => ({ ...p, val_split: +e.target.value }))}
              style={{ width: "100%", accentColor: UI.accent, cursor: "pointer" }}
            />
          </label>
        )}

        <details style={{ border: `1px solid ${UI.border}`, borderRadius: 8, padding: "8px 10px", background: UI.elevatedBg }}>
          <summary style={{ cursor: "pointer", fontSize: 11, fontWeight: 700, color: UI.text2, userSelect: "none" }}>
            Advanced Hyperparameters &amp; Output Path
          </summary>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 10 }}>
            {!isPixelArch && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <label style={labelStyle}>
                  Optimizer
                  <select
                    value={yoloxSettings.optimizer}
                    onChange={(e) => setYoloxSettings((p) => ({ ...p, optimizer: e.target.value }))}
                    style={inputStyle}
                  >
                    <option value="adamw">AdamW (Best)</option>
                    <option value="adam">Adam</option>
                    <option value="sgd">SGD</option>
                  </select>
                </label>
                <label style={labelStyle}>
                  Early Stop Patience
                  <input
                    type="number"
                    min={0}
                    value={yoloxSettings.patience}
                    onChange={(e) => {
                      const v = +e.target.value;
                      setYoloxSettings((p) => ({ ...p, patience: Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0 }));
                    }}
                    style={inputStyle}
                  />
                </label>
                <label style={labelStyle}>
                  Random Seed
                  <input
                    type="number"
                    min={0}
                    value={seed}
                    onChange={(e) => {
                      const v = +e.target.value;
                      setSeed(Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 42);
                    }}
                    style={inputStyle}
                  />
                </label>
                <label style={labelStyle}>
                  Resume / Fine-tune
                  <select
                    value={resumeFrom}
                    onChange={(e) => setResumeFrom(e.target.value)}
                    style={inputStyle}
                  >
                    <option value="">Fresh Weights (Random)</option>
                    {savedCheckpoints
                      .filter((m) => m.arch === detectionArch)
                      .map((m) => (
                        <option key={m.path} value={m.path}>
                          {m.name}
                        </option>
                      ))}
                  </select>
                </label>
                <div style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12, color: UI.text1 }}>
                  <span>Data Augmentation (Flips + Stain Jitter)</span>
                  <ToggleSwitch
                    checked={yoloxSettings.augment}
                    onChange={(v) => setYoloxSettings((p) => ({ ...p, augment: v }))}
                    label="Data Augmentation"
                  />
                </div>
                <div style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12, color: UI.text1 }}>
                  <span>Skip Unannotated Slides</span>
                  <ToggleSwitch
                    checked={skipUnannotated}
                    onChange={(v) => setYoloxSettings((p) => ({ ...p, skip_unannotated: v }))}
                    label="Skip Unannotated Slides"
                  />
                </div>
              </div>
            )}

            <label style={labelStyle}>
              Output Directory
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  value={yoloxSettings.output_dir}
                  onChange={(e) => setYoloxSettings((p) => ({ ...p, output_dir: e.target.value }))}
                  placeholder={defaultOutputBase ? `Auto (${defaultOutputBase}/...)` : "Auto AppData/TissueAI/models"}
                  style={inputStyle}
                />
                <button
                  type="button"
                  onClick={handleBrowseOutDir}
                  style={{
                    padding: "0 10px",
                    background: UI.cardBg,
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
          </div>
        </details>
        </div>

        {/* Sticky Readiness & Primary Train CTA Footer */}
        <div
          style={{
            flexShrink: 0,
            padding: "8px 12px",
            borderTop: `1px solid ${UI.border}`,
            background: UI.cardBg,
            display: "flex",
            flexDirection: "column",
            gap: 6,
          }}
        >
        <PreFlightPanel report={preFlight} imagesCount={images.length} arch={detectionArch} />

        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            onClick={handleStartTraining}
            disabled={isTraining || backendTrainingActive || !preFlight.ready || (detectionArch === "ultralytics" && !pythonEnvReady)}
            style={{
              flex: 1,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              padding: "9px 14px",
              background:
                isTraining || backendTrainingActive || !preFlight.ready || (detectionArch === "ultralytics" && !pythonEnvReady)
                  ? UI.elevatedBg
                  : UI.accent,
              color:
                isTraining || backendTrainingActive || !preFlight.ready || (detectionArch === "ultralytics" && !pythonEnvReady)
                  ? UI.text3
                  : "#080D18",
              border:
                isTraining || backendTrainingActive || !preFlight.ready || (detectionArch === "ultralytics" && !pythonEnvReady)
                  ? `1px solid ${UI.border}`
                  : "none",
              borderRadius: 6,
              cursor:
                isTraining || backendTrainingActive || !preFlight.ready || (detectionArch === "ultralytics" && !pythonEnvReady)
                  ? "not-allowed"
                  : "pointer",
              fontSize: 12.5,
              fontWeight: 700,
            }}
          >
            {isTraining || backendTrainingActive ? <Loader2 size={14} className="animate-spin" /> : detectionArch === "ultralytics" && !pythonEnvReady ? <Lock size={14} /> : <Play size={14} />}
            {isTraining || backendTrainingActive
              ? "Training Active..."
              : detectionArch === "ultralytics" && !pythonEnvReady
              ? "Setup Python Engine First"
              : `Train ${detectionArch.toUpperCase()}`}
          </button>

          {(isTraining || backendTrainingActive) && (
            <button
              type="button"
              onClick={handleStopTraining}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                padding: "9px 12px",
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
              <StopIcon size={13} /> Stop
            </button>
          )}
        </div>

        {trainedPathReady && !isTraining && (
          <button
            type="button"
            onClick={onGoToPredict}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              padding: "8px 14px",
              background: "rgba(32, 201, 151, 0.16)",
              color: UI.success,
              border: `1px solid ${UI.success}`,
              borderRadius: 6,
              cursor: "pointer",
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            Evaluate Checkpoint in Tab 3 <ArrowRight size={14} />
          </button>
        )}
        </div>
      </div>

      {/* Right Column: Telemetry Charts */}
      <div className="custom-scrollbar" style={{ flex: 1, minHeight: 0, padding: 20, overflowY: "auto", display: "flex", flexDirection: "column", gap: 14, background: UI.panelBg }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <h3 style={{ margin: "0 0 2px", fontSize: 16, fontWeight: 700, color: UI.text1 }}>
              Real-Time Training Telemetry
            </h3>
            <span style={{ fontSize: 12, color: UI.text2 }}>
              Versioned checkpoint auto-save with non-blocking Rust worker threads
            </span>
          </div>
          {isTraining && (
            <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "4px 10px", background: "rgba(50, 213, 232, 0.16)", color: UI.accent, borderRadius: 12, fontSize: 12, fontWeight: 700 }}>
              <Loader2 size={14} className="animate-spin" /> Running...
            </div>
          )}
        </div>

        <TelemetryCharts
          arch={detectionArch}
          isTraining={isTraining}
          currentEpoch={currentEpoch}
          totalEpochs={totalEpochs || yoloxSettings.epochs}
          lossHistory={lossHistory}
          valLossHistory={valLossHistory}
          valMetricHistory={valMetricHistory}
          lrHistory={lrHistory}
          perClassMetrics={perClassMetrics}
          confusionMatrix={confusionMatrix}
          latestValMap={latestValMap}
          bestValLoss={bestValLoss}
          elapsedMs={elapsedMs}
          etaMs={etaMs}
          trainLogs={trainLogs}
          logTerminalRef={logTerminalRef}
        />
      </div>
    </div>
  );
}
