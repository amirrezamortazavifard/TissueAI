import { useState, useRef, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { Brain, PenLine, Activity, Target } from "lucide-react";
import AnnotateTab from "./trainable/AnnotateTab";
import TrainTab from "./trainable/TrainTab";
import PredictTab from "./trainable/PredictTab";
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
  DirectoryImageEntry,
  DetectionBoxResult,
  DEFAULT_CLASSES,
  UI,
  generateId,
  getShapeColor,
} from "./trainable/types";

export default function Trainable() {
  const [tab, setTab] = useState<Tab>("annotate");

  const [images, setImages] = useState<ImageItem[]>([]);
  const [selImgIdx, setSelImgIdx] = useState(-1);
  const [shapes, setShapes] = useState<LabelmeShape[]>([]);
  const [dirtyLabels, setDirtyLabels] = useState(false);

  const [classes, setClasses] = useState<TrainingClass[]>(DEFAULT_CLASSES);
  const [selLabel, setSelLabel] = useState("Nucleus");

  // Training State
  const [detectionArch, setDetectionArch] = useState<TrainArch>("yolox");
  const [yoloxSettings, setYoloxSettings] = useState({
    model_size: "yolox-nano",
    epochs: 30,
    batch_size: 4,
    learning_rate: 0.001,
    optimizer: "adam",
    weight_decay: 0.0001,
    image_size: 416,
    val_split: 0.2,
    augment: true,
    patience: 0,
    output_dir: "",
  });
  const [pixelFeatureSettings, setPixelFeatureSettings] = useState<FeatureSettings>({
    gaussian_enabled: true,
    gaussian_sigmas: [1.0, 2.0],
    sobel_enabled: true,
    sobel_sigmas: [1.0, 2.0],
    laplacian_enabled: true,
    laplacian_sigmas: [2.0, 4.0],
  });

  const [isTraining, setIsTraining] = useState(false);
  const [trainStatusMsg, setTrainStatusMsg] = useState("");
  const [lossHistory, setLossHistory] = useState<number[]>([]);
  const [valLossHistory, setValLossHistory] = useState<number[]>([]);
  const [currentEpoch, setCurrentEpoch] = useState(0);
  const [totalEpochs, setTotalEpochs] = useState(0);
  const [latestValMap, setLatestValMap] = useState<number | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [etaMs, setEtaMs] = useState(0);
  const [bestValLoss, setBestValLoss] = useState<number | null>(null);
  const [trainLogs, setTrainLogs] = useState<string[]>([]);

  // Predict State
  const [predModelPath, setPredModelPath] = useState("");
  const [predMeta, setPredMeta] = useState<TrainableModelMetadata | null>(null);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const [, setImageTick] = useState(0);

  const sel = selImgIdx >= 0 && selImgIdx < images.length ? images[selImgIdx] : null;

  useEffect(() => {
    let unlistenFn: (() => void) | null = null;
    listen<TrainingProgressPayload>("training-progress", (event) => {
      const p = event.payload;
      setCurrentEpoch(p.epoch);
      setTotalEpochs(p.total_epochs);
      setLossHistory((prev) => [...prev, p.loss]);
      if (p.val_loss !== null && p.val_loss !== undefined) {
        setValLossHistory((prev) => [...prev, p.val_loss as number]);
      }
      if (p.val_map !== null && p.val_map !== undefined) setLatestValMap(p.val_map);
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

  const loadImg = useCallback(async (path: string, idxToUpdate: number) => {
    try {
      const info = await invoke<TrainableImagePayload>("load_trainable_image_info", { path });
      const img = new window.Image();
      img.onload = () => {
        imgRef.current = img;
        setImages((prev) =>
          prev.map((item, idx) =>
            idx === idxToUpdate
              ? { ...item, width: img.width || info.width, height: img.height || info.height }
              : item
          )
        );
        setImageTick((t) => t + 1);
      };
      img.src = info.data_url;
    } catch (e) {
      console.error("Failed to load image:", e);
    }
  }, []);

  const loadLabelsForImage = useCallback(
    async (imagePath: string) => {
      try {
        const labelPath = await invoke<string>("get_label_file_path", { imagePath });
        const exists = await invoke<boolean>("check_label_exists", { imagePath });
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
          }>;
        }>("load_labelme_json", { path: labelPath });

        const loaded: LabelmeShape[] = (file.shapes || []).map((s) => ({
          label: s.label,
          points: s.points,
          group_id: s.group_id,
          description: s.description || "",
          shape_type: s.shape_type,
          flags: s.flags || {},
          mask: s.mask,
          id: generateId(),
          color: getShapeColor(s.label, classes),
          visible: true,
        }));
        setShapes(loaded);
        setDirtyLabels(false);
      } catch {
        setShapes([]);
        setDirtyLabels(false);
      }
    },
    [classes]
  );

  const saveLabelsForCurrent = useCallback(async () => {
    if (!sel) return;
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
      setTrainStatusMsg(`Saved ${shapes.length} annotation(s) for ${sel.name}.`);
    } catch (e: unknown) {
      setTrainStatusMsg(`Save failed: ${String(e)}`);
    }
  }, [sel, selImgIdx, shapes]);

  const selectImage = useCallback(
    async (newIdx: number) => {
      if (newIdx < 0 || newIdx >= images.length) return;
      if (dirtyLabels && sel) {
        await saveLabelsForCurrent();
      }
      setSelImgIdx(newIdx);
      const target = images[newIdx];
      await Promise.all([loadImg(target.path, newIdx), loadLabelsForImage(target.path)]);
    },
    [images, dirtyLabels, sel, saveLabelsForCurrent, loadImg, loadLabelsForImage]
  );

  const openImages = async () => {
    const selected = await open({
      multiple: true,
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "bmp", "tif", "tiff", "webp"] }],
    });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    try {
      const inspected = await invoke<DirectoryImageEntry[]>("inspect_trainable_directory", { paths });
      setImages(inspected);
      if (inspected.length > 0) {
        setSelImgIdx(0);
        await Promise.all([loadImg(inspected[0].path, 0), loadLabelsForImage(inspected[0].path)]);
      }
    } catch (e) {
      console.error("Error inspecting images:", e);
    }
  };

  const openDir = async () => {
    const dir = await open({ directory: true });
    if (!dir || typeof dir !== "string") return;
    try {
      const paths = await invoke<string[]>("open_directory", { path: dir });
      const inspected = await invoke<DirectoryImageEntry[]>("inspect_trainable_directory", { paths });
      setImages(inspected);
      if (inspected.length > 0) {
        setSelImgIdx(0);
        await Promise.all([loadImg(inspected[0].path, 0), loadLabelsForImage(inspected[0].path)]);
      }
    } catch (e) {
      console.error("Error opening directory:", e);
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
      setShapes((prev) => [...prev, ...mapped]);
      setDirtyLabels(true);
      setTrainStatusMsg(`Imported ${mapped.length} ROI(s) into current annotations.`);
    } catch (e: unknown) {
      setTrainStatusMsg(`ROI Import error: ${String(e)}`);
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
      setTrainStatusMsg(`Sent ${count} annotation(s) to Workspace ROI Manager.`);
    } catch (e: unknown) {
      setTrainStatusMsg(`Send to ROI error: ${String(e)}`);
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
    setShapes((prev) => [...prev, ...promoted]);
    setDirtyLabels(true);
    setTab("annotate");
    setTrainStatusMsg(`Promoted ${promoted.length} detected box(es) to Tab 1 for Active Learning review.`);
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
      setTrainStatusMsg(`Sent ${count} detected box(es) to Workspace ROI Manager.`);
    } catch (e: unknown) {
      setTrainStatusMsg(`Send detections to ROI error: ${String(e)}`);
    }
  };

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        background: UI.panelBg,
        color: UI.text1,
        fontFamily: "Inter, system-ui, sans-serif",
      }}
    >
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
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Brain size={20} style={{ color: UI.accent }} />
          <span style={{ fontWeight: 700, fontSize: 14, letterSpacing: 0.3 }}>
            TissueAI Deep Vision Studio
          </span>
          <span
            style={{
              fontSize: 10,
              padding: "2px 7px",
              borderRadius: 4,
              background: "rgba(50, 213, 232, 0.14)",
              color: UI.accent,
              fontWeight: 700,
            }}
          >
            Burn + Pixel MLP Engine
          </span>
        </div>

        {/* Main 3 Tabs */}
        <div style={{ display: "flex", background: UI.elevatedBg, padding: 3, borderRadius: 8, gap: 2, border: `1px solid ${UI.border}` }}>
          {(
            [
              { id: "annotate", label: "1. Annotate & Label", icon: <PenLine size={14} /> },
              { id: "train", label: "2. Train & Analytics", icon: <Activity size={14} /> },
              { id: "predict", label: "3. Predict & Evaluate", icon: <Target size={14} /> },
            ] as const
          ).map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "6px 14px",
                  borderRadius: 6,
                  border: "none",
                  cursor: "pointer",
                  fontSize: 12,
                  fontWeight: active ? 700 : 500,
                  background: active ? UI.accent : "transparent",
                  color: active ? "#080D18" : UI.text2,
                  transition: "all 0.15s ease",
                }}
              >
                {t.icon}
                {t.label}
              </button>
            );
          })}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 11, color: UI.text2 }}>
          {trainStatusMsg && (
            <span
              style={{
                maxWidth: 260,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                padding: "3px 8px",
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
          <span>{images.length > 0 ? `${images.length} Image(s) Loaded` : "No Dataset Loaded"}</span>
        </div>
      </div>

      {tab === "annotate" && (
        <AnnotateTab
          images={images}
          selImgIdx={selImgIdx}
          shapes={shapes}
          setShapes={setShapes}
          classes={classes}
          setClasses={setClasses}
          selLabel={selLabel}
          setSelLabel={setSelLabel}
          imgRef={imgRef}
          dirtyLabels={dirtyLabels}
          setDirtyLabels={setDirtyLabels}
          onOpenImages={openImages}
          onOpenDir={openDir}
          onSelectImage={selectImage}
          onSaveLabels={saveLabelsForCurrent}
          onImportFromRois={handleImportFromRois}
          onSendToRois={handleSendAnnotationsToRois}
          onStatusMessage={setTrainStatusMsg}
        />
      )}

      {tab === "train" && (
        <TrainTab
          images={images}
          selImgIdx={selImgIdx}
          shapes={shapes}
          classes={classes}
          dirtyLabels={dirtyLabels}
          imgRef={imgRef}
          onSaveLabels={saveLabelsForCurrent}
          detectionArch={detectionArch}
          setDetectionArch={setDetectionArch}
          yoloxSettings={yoloxSettings}
          setYoloxSettings={setYoloxSettings}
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
          onModelTrained={(path, meta) => {
            setPredModelPath(path);
            setPredMeta(meta || null);
          }}
          onGoToPredict={() => setTab("predict")}
        />
      )}

      {tab === "predict" && (
        <PredictTab
          images={images}
          selImgIdx={selImgIdx}
          shapes={shapes}
          classes={classes}
          imgRef={imgRef}
          predModelPath={predModelPath}
          setPredModelPath={setPredModelPath}
          predMeta={predMeta}
          setPredMeta={setPredMeta}
          detectionArch={detectionArch}
          yoloxSettings={yoloxSettings}
          pixelFeatureSettings={pixelFeatureSettings}
          onPromoteDetectionsToAnnotations={handlePromoteDetectionsToAnnotations}
          onSendDetectionsToRois={handleSendDetectionsToRois}
          onSelectImage={selectImage}
        />
      )}
    </div>
  );
}
