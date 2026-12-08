import { AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { ImageItem, LabelmeShape, TrainArch, TrainingClass, UI } from "../types";
import { SectionCard } from "../ui/Primitives";

export interface ClassDistributionRow {
  name: string;
  color: string;
  count: number;
}

export interface PreFlightReport {
  ready: boolean;
  blockingError: string | null;
  warnings: string[];
  classCounts: ClassDistributionRow[];
  annotatedImagesCount: number;
  activeClassCount: number;
  totalObjectsCount: number;
  estimatedTrainCount: number;
  estimatedValCount: number;
}

export function buildPreFlightReport(params: {
  images: ImageItem[];
  selImgIdx: number;
  shapes: LabelmeShape[];
  classes: TrainingClass[];
  arch: TrainArch;
  valSplit: number;
  skipUnannotated: boolean;
  shapeCountsByClass: Record<string, number>;
  batchSize?: number;
  inputSize?: number;
  modelSize?: string;
}): PreFlightReport {
  const {
    images,
    selImgIdx,
    shapes,
    classes,
    arch,
    valSplit,
    skipUnannotated,
    shapeCountsByClass,
    batchSize = 2,
    inputSize = 416,
    modelSize = "yolox-s",
  } = params;

  const annotatedImagesCount = images.filter((im, idx) =>
    idx === selImgIdx ? shapes.length > 0 : (im.label_count ?? 0) > 0 || im.has_labels
  ).length;
  const isPixelArch = arch === "pixel_mlp" || arch === "pixel_rf";
  const classCounts: ClassDistributionRow[] = classes
    .filter((c) => isPixelArch || c.name.trim().toLowerCase() !== "background")
    .map((c) => ({
      name: c.name,
      color: c.color,
      count: shapeCountsByClass[c.name] ?? 0,
    }));
  const countedByClass = classCounts.reduce((sum, c) => sum + c.count, 0);
  const totalObjectsCount =
    countedByClass > 0
      ? countedByClass
      : images.reduce((sum, im, idx) => sum + (idx === selImgIdx ? shapes.length : (im.label_count ?? 0)), 0);
  const effectiveDatasetCount = skipUnannotated ? annotatedImagesCount : images.length;
  const estimatedValCount =
    !isPixelArch && effectiveDatasetCount > 2 && valSplit > 0
      ? Math.max(1, Math.min(effectiveDatasetCount - 1, Math.round(effectiveDatasetCount * valSplit)))
      : 0;
  const estimatedTrainCount = Math.max(0, effectiveDatasetCount - estimatedValCount);

  const activeClassCount = classCounts.filter((c) => c.count > 0).length;
  const warnings: string[] = [];
  if (arch === "yolox") {
    const mult = modelSize.includes("-l") ? 3.2 : modelSize.includes("-m") ? 2.0 : modelSize.includes("-s") ? 1.2 : 0.7;
    const estMb = Math.round(batchSize * (inputSize / 416) ** 2 * mult * 380);
    if (estMb > 2500) {
      warnings.push(`High CPU RAM estimate (~${(estMb / 1024).toFixed(1)} GB). Consider Batch Size <= 2 or 416px.`);
    }
  }
  let blockingError: string | null = null;

  if (images.length === 0) {
    blockingError = "Load at least 1 image in Tab 1 before training.";
  } else if (annotatedImagesCount === 0) {
    blockingError = "No annotations found across loaded images. Label objects/regions in Tab 1.";
  } else if (isPixelArch) {
    if (activeClassCount < 2) {
      blockingError = `Pixel segmentation needs annotations for at least 2 distinct classes (currently ${activeClassCount}).`;
    }
    const emptyCount = classCounts.length - activeClassCount;
    if (emptyCount > 0 && !blockingError) {
      warnings.push(`${emptyCount} unannotated class(es) will be excluded cleanly.`);
    }
  } else {
    if (activeClassCount === 0) {
      blockingError = `No foreground objects annotated (Background class is ignored by ${arch.toUpperCase()}).`;
    }
    if (annotatedImagesCount < 3) {
      warnings.push("Validation split skipped with < 3 annotated images; label 4+ images for generalization metrics.");
    }
  }

  const maxCount = Math.max(0, ...classCounts.map((c) => c.count));
  const minNonZero = Math.min(...classCounts.filter((c) => c.count > 0).map((c) => c.count));
  if (activeClassCount >= 2 && Number.isFinite(minNonZero) && maxCount / Math.max(1, minNonZero) >= 8) {
    warnings.push("Severe class imbalance (>= 8:1). Consider annotating more examples of rare classes.");
  }

  return {
    ready: !blockingError,
    blockingError,
    warnings,
    classCounts,
    annotatedImagesCount,
    activeClassCount,
    totalObjectsCount,
    estimatedTrainCount,
    estimatedValCount,
  };
}

export default function PreFlightPanel({
  report,
  imagesCount,
  arch,
}: {
  report: PreFlightReport;
  imagesCount: number;
  arch: TrainArch;
}) {
  const maxBar = Math.max(1, ...report.classCounts.map((c) => c.count));

  return (
    <SectionCard
      title="Pre-Flight Dataset Check"
      accentBorder={report.blockingError ? UI.danger : report.warnings.length > 0 ? UI.warning : UI.border}
    >
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: UI.text2 }}>
        <span>Annotated Slides:</span>
        <strong style={{ color: report.annotatedImagesCount > 0 ? UI.success : UI.warning }}>
          {report.annotatedImagesCount} / {imagesCount}
        </strong>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: UI.text2 }}>
        <span>Total Labels / Active Classes:</span>
        <strong style={{ color: UI.accent }}>
          {report.totalObjectsCount} ({report.activeClassCount} cls)
        </strong>
      </div>
      {arch !== "pixel_mlp" && arch !== "pixel_rf" && report.annotatedImagesCount > 0 && (
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: UI.text3 }}>
          <span>Split Preview:</span>
          <span>
            Train {report.estimatedTrainCount} • Val {report.estimatedValCount}
          </span>
        </div>
      )}

      {/* Class Distribution Bars */}
      {report.classCounts.some((c) => c.count > 0) && (
        <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 4, paddingTop: 6, borderTop: `1px solid ${UI.border}` }}>
          {report.classCounts
            .filter((c) => c.count > 0)
            .map((c) => (
              <div key={c.name} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11 }}>
                <span style={{ width: 8, height: 8, borderRadius: "50%", background: c.color, flexShrink: 0 }} />
                <span style={{ minWidth: 74, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: UI.text2 }}>
                  {c.name}
                </span>
                <div style={{ flex: 1, height: 5, borderRadius: 3, background: UI.inputBg, overflow: "hidden" }}>
                  <div
                    style={{
                      width: `${Math.round((c.count / maxBar) * 100)}%`,
                      height: "100%",
                      background: c.color,
                    }}
                  />
                </div>
                <strong style={{ minWidth: 22, textAlign: "right", color: UI.text1 }}>{c.count}</strong>
              </div>
            ))}
        </div>
      )}

      {report.blockingError ? (
        <div style={{ display: "flex", alignItems: "flex-start", gap: 6, padding: "7px 8px", borderRadius: 6, background: "rgba(241, 107, 117, 0.14)", color: UI.danger, fontSize: 11 }}>
          <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{report.blockingError}</span>
        </div>
      ) : report.warnings.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {report.warnings.map((w, i) => (
            <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 6, padding: "6px 8px", borderRadius: 6, background: "rgba(245, 185, 66, 0.12)", color: UI.warning, fontSize: 11 }}>
              <Info size={13} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{w}</span>
            </div>
          ))}
        </div>
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: UI.success }}>
          <CheckCircle2 size={13} /> Dataset validated and ready to train.
        </div>
      )}
    </SectionCard>
  );
}
