export interface Point {
  x: number;
  y: number;
}

export interface LabelmeShape {
  label: string;
  points: number[][];
  group_id: number | null;
  description: string;
  shape_type: string;
  flags: Record<string, boolean>;
  mask: string | null;
  id: string;
  color: string;
  visible: boolean;
  stroke_width?: number;
}

export interface ImageItem {
  path: string;
  name: string;
  width: number;
  height: number;
  has_labels?: boolean;
  label_count?: number;
  verified_negative?: boolean;
}

export interface TrainingClass {
  id: number;
  name: string;
  color: string;
}

export type Tool =
  | "pointer"
  | "rectangle"
  | "polygon"
  | "circle"
  | "point"
  | "line"
  | "linestrip"
  | "wand"
  | "edit";

export type DragMode = "none" | "vertex" | "edge" | "body" | "create" | "pan";
export type Tab = "annotate" | "train" | "predict";
export type TrainArch = "pixel_mlp" | "pixel_rf" | "yolox" | "ssd" | "ultralytics";

export interface PackageStatus {
  name: string;
  installed: boolean;
  version: string | null;
  est_size_mb?: number;
  est_size_cuda_mb?: number | null;
}

export interface PythonMlEnvStatus {
  runtime_dir: string;
  uv_installed: boolean;
  uv_path: string | null;
  python_installed: boolean;
  python_path: string | null;
  python_version: string | null;
  venv_ready: boolean;
  has_nvidia_gpu: boolean;
  gpu_name: string | null;
  torch_cuda_available: boolean;
  packages: PackageStatus[];
  ready: boolean;
}

export interface PythonEnvProgressPayload {
  step: number;
  total_steps: number;
  progress_pct: number;
  phase: "checking" | "downloading" | "extracting" | "installing" | "verifying" | "done" | "error" | "cancelled";
  active_item: string;
  message: string;
  log_line: string | null;
  downloaded_bytes?: number | null;
  total_bytes?: number | null;
  speed_bps?: number | null;
  eta_secs?: number | null;
  status: "running" | "done" | "error" | "cancelled";
}

export interface ImportedDatasetSummary {
  format: string;
  image_paths: string[];
  classes: string[];
  total_images: number;
  labeled_images: number;
  total_annotations: number;
}

export interface FeatureSettings {
  gaussian_enabled: boolean;
  gaussian_sigmas: number[];
  sobel_enabled: boolean;
  sobel_sigmas: number[];
  laplacian_enabled: boolean;
  laplacian_sigmas: number[];
  stain_od_enabled?: boolean;
  structure_tensor_enabled?: boolean;
}

export interface ClassMetric {
  class_name: string;
  precision: number;
  recall: number;
  f1: number;
  support: number;
}

export interface TrainingProgressPayload {
  epoch: number;
  total_epochs: number;
  loss: number;
  val_loss: number | null;
  val_map: number | null;
  lr: number;
  elapsed_ms: number;
  eta_ms: number;
  best_val_loss: number | null;
  per_class_metrics?: ClassMetric[];
  confusion_matrix?: number[][];
  message: string;
}

export interface TrainableModelMetadata {
  arch: TrainArch;
  model_size: string;
  input_size: number;
  classes: string[];
  model_path: string;
  epochs_trained: number;
  best_loss: number;
  val_loss: number | null;
  val_map50: number | null;
  created_at: string;
  feature_settings?: FeatureSettings | null;
  per_class_metrics?: ClassMetric[];
  confusion_matrix?: number[][];
  seed?: number | null;
  val_images?: string[];
}

export interface TrainableModelListItem {
  path: string;
  name: string;
  arch: TrainArch | string;
  size_bytes: number;
  modified_ms?: number;
  metadata?: TrainableModelMetadata | null;
}

export interface CachedImagePrediction {
  boxes?: DetectionBoxResult[];
  pixelResult?: PixelOverlayPredictionResult | null;
  count: number;
}

export interface DetectionBoxResult {
  class_id: number;
  class_name: string;
  confidence: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface PixelClassStat {
  class_id: number;
  class_name: string;
  color: string;
  pixel_count: number;
  percentage: number;
}

export interface PixelEvalClassRow {
  class_name: string;
  color: string;
  gt_pixels: number;
  pred_pixels: number;
  intersection: number;
  dice: number;
  iou: number;
}

export interface PixelEvalSummary {
  evaluated_pixels: number;
  pixel_accuracy: number;
  mean_dice: number;
  mean_iou: number;
  per_class: PixelEvalClassRow[];
}

export interface PixelOverlayPredictionResult {
  width: number;
  height: number;
  overlay_data_url: string;
  class_stats: PixelClassStat[];
  processing_time_ms: number;
  pixel_eval?: PixelEvalSummary | null;
}

export interface TrainableImagePayload {
  data_url: string;
  width: number;
  height: number;
  format: string;
}

export interface DirectoryImageEntry {
  path: string;
  name: string;
  width: number;
  height: number;
  has_labels: boolean;
  label_count: number;
}

export const SHAPE_COLORS: readonly string[] = [
  "#32D5E8",
  "#20C997",
  "#F5B942",
  "#F16B75",
  "#A78BFA",
  "#579DFF",
  "#F472B6",
  "#A3E635",
  "#FB923C",
  "#2DD4BF",
  "#E6194B",
  "#3CB44B",
];

export const DEFAULT_CLASSES: TrainingClass[] = [
  { id: 0, name: "Background", color: "#64748b" },
  { id: 1, name: "Tissue", color: "#32D5E8" },
  { id: 2, name: "Tumor", color: "#F16B75" },
  { id: 3, name: "Stroma", color: "#20C997" },
  { id: 4, name: "Nucleus", color: "#A78BFA" },
  { id: 5, name: "Immune Cell", color: "#F5B942" },
  { id: 6, name: "Necrosis", color: "#F472B6" },
  { id: 7, name: "Blood Vessel", color: "#579DFF" },
];

export function generateId(): string {
  return Math.random().toString(36).substring(2, 11);
}

export function getShapeColor(label: string, classes: TrainingClass[]): string {
  const cls = classes.find((c) => c.name === label);
  if (cls && cls.color !== "transparent") return cls.color;
  let hash = 0;
  for (let i = 0; i < label.length; i++) {
    hash = ((hash << 5) - hash + label.charCodeAt(i)) | 0;
  }
  return SHAPE_COLORS[Math.abs(hash) % SHAPE_COLORS.length];
}

export function shapeToPixelBox(
  s: Pick<LabelmeShape, "shape_type" | "points">,
  imgW: number,
  imgH: number
): { x1: number; y1: number; x2: number; y2: number } | null {
  if (!s.points || s.points.length === 0) return null;

  if (s.shape_type === "circle" && s.points.length >= 2) {
    const cx = s.points[0][0];
    const cy = s.points[0][1];
    const r = Math.max(2, Math.hypot(s.points[1][0] - cx, s.points[1][1] - cy));
    return {
      x1: Math.max(0, cx - r),
      y1: Math.max(0, cy - r),
      x2: Math.min(imgW, cx + r),
      y2: Math.min(imgH, cy + r),
    };
  }

  if (s.shape_type === "point") {
    const px = s.points[0][0];
    const py = s.points[0][1];
    const r = 8;
    return {
      x1: Math.max(0, px - r),
      y1: Math.max(0, py - r),
      x2: Math.min(imgW, px + r),
      y2: Math.min(imgH, py + r),
    };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of s.points) {
    if (pt.length < 2 || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) continue;
    if (pt[0] < minX) minX = pt[0];
    if (pt[1] < minY) minY = pt[1];
    if (pt[0] > maxX) maxX = pt[0];
    if (pt[1] > maxY) maxY = pt[1];
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
  const x1 = Math.max(0, minX);
  const y1 = Math.max(0, minY);
  const x2 = Math.min(imgW, maxX);
  const y2 = Math.min(imgH, maxY);
  if (x2 <= x1 + 0.5 || y2 <= y1 + 0.5) {
    return {
      x1,
      y1,
      x2: Math.min(imgW, x1 + 4),
      y2: Math.min(imgH, y1 + 4),
    };
  }
  return { x1, y1, x2, y2 };
}

function pointToSegmentDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function pointInPolygon(px: number, py: number, pts: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const yi = pts[i][1];
    const xj = pts[j][0];
    const yj = pts[j][1];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function hitTestShape(s: LabelmeShape, pt: Point, tol = 8): boolean {
  if (!s.visible || s.points.length === 0) return false;
  if (s.shape_type === "rectangle" && s.points.length >= 2) {
    const x1 = Math.min(s.points[0][0], s.points[1][0]) - tol;
    const x2 = Math.max(s.points[0][0], s.points[1][0]) + tol;
    const y1 = Math.min(s.points[0][1], s.points[1][1]) - tol;
    const y2 = Math.max(s.points[0][1], s.points[1][1]) + tol;
    return pt.x >= x1 && pt.x <= x2 && pt.y >= y1 && pt.y <= y2;
  }
  if (s.shape_type === "circle" && s.points.length >= 2) {
    const r = Math.hypot(s.points[1][0] - s.points[0][0], s.points[1][1] - s.points[0][1]);
    return Math.hypot(pt.x - s.points[0][0], pt.y - s.points[0][1]) <= r + tol;
  }
  if (s.shape_type === "point") {
    return Math.hypot(pt.x - s.points[0][0], pt.y - s.points[0][1]) <= tol + 6;
  }
  if ((s.shape_type === "line" || s.shape_type === "linestrip") && s.points.length >= 2) {
    const widthTol = Math.max(tol, (s.stroke_width || 8) / 2);
    for (let i = 0; i + 1 < s.points.length; i++) {
      if (pointToSegmentDist(pt.x, pt.y, s.points[i][0], s.points[i][1], s.points[i + 1][0], s.points[i + 1][1]) <= widthTol) {
        return true;
      }
    }
    return false;
  }
  if (s.shape_type === "polygon" && s.points.length >= 3) {
    if (pointInPolygon(pt.x, pt.y, s.points)) return true;
    for (let i = 0; i < s.points.length; i++) {
      const j = (i + 1) % s.points.length;
      if (pointToSegmentDist(pt.x, pt.y, s.points[i][0], s.points[i][1], s.points[j][0], s.points[j][1]) <= tol) {
        return true;
      }
    }
  }
  return false;
}

export function findClosestEdge(s: LabelmeShape, pt: Point, tol = 8): number {
  if (s.shape_type !== "polygon" && s.shape_type !== "linestrip") return -1;
  const n = s.points.length;
  const maxSeg = s.shape_type === "polygon" ? n : n - 1;
  for (let i = 0; i < maxSeg; i++) {
    const j = (i + 1) % n;
    if (pointToSegmentDist(pt.x, pt.y, s.points[i][0], s.points[i][1], s.points[j][0], s.points[j][1]) <= tol) {
      return i;
    }
  }
  return -1;
}

export function computeBoxIou(
  a: { x1: number; y1: number; x2: number; y2: number },
  b: { x1: number; y1: number; x2: number; y2: number }
): number {
  const x1 = Math.max(a.x1, b.x1);
  const y1 = Math.max(a.y1, b.y1);
  const x2 = Math.min(a.x2, b.x2);
  const y2 = Math.min(a.y2, b.y2);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const areaA = Math.max(0, a.x2 - a.x1) * Math.max(0, a.y2 - a.y1);
  const areaB = Math.max(0, b.x2 - b.x1) * Math.max(0, b.y2 - b.y1);
  const union = areaA + areaB - inter;
  return union <= 1e-6 ? 0 : inter / union;
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export function contrastTextForHex(hex: string): string {
  const clean = hex.trim().replace("#", "");
  if (clean.length !== 6) return "#080D18";
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return "#080D18";
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum < 0.52 ? "#F8FAFC" : "#080D18";
}

export interface AnnotateViewPrefs {
  tool: Tool;
  brushWidth: number;
  zoom: number;
  brightness: number;
  contrast: number;
}

export interface PredictViewPrefs {
  inferArch: TrainArch;
  confThreshold: number;
  nmsThreshold: number;
  tiledInference: boolean;
  showGtOverlay: boolean;
  maskOpacity: number;
  zoom: number;
}

export const UI = {
  canvasBg: "var(--color-bg-0)",
  panelBg: "var(--color-bg-1)",
  cardBg: "var(--color-surface-1)",
  elevatedBg: "var(--color-surface-2)",
  inputBg: "var(--color-surface-3)",
  border: "var(--color-border-subtle)",
  borderStrong: "var(--color-border-default)",
  accent: "var(--color-primary)",
  success: "var(--color-success)",
  warning: "var(--color-warning)",
  danger: "var(--color-danger)",
  text1: "var(--color-text-primary)",
  text2: "var(--color-text-secondary)",
  text3: "var(--color-text-muted)",
};
