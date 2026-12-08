export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
  class_id: number;
  class_name: string;
}

export interface BatchImageResult {
  file_path: string;
  file_name: string;
  image_width: number;
  image_height: number;
  detections: BoundingBox[];
  raw_candidates: BoundingBox[];
  detection_count: number;
  processing_time_ms: number;
  tiles_processed: number;
  execution_provider: string;
  status: string;
}

export interface BatchDetectionResult {
  results: BatchImageResult[];
  total_images: number;
  total_detections: number;
  total_time_ms: number;
  class_names: string[];
  cancelled: boolean;
}

export interface BatchSlideProgressPayload {
  current: number;
  total: number;
  slide_index: number;
  file_path: string;
  file_name: string;
  elapsed_ms: number;
  eta_ms: number;
  result: BatchImageResult | null;
  message: string;
}

export interface BatchSlidePreviewInfo {
  file_path: string;
  width: number;
  height: number;
  format: string;
  file_size_bytes: number;
  preview_data_url: string;
  mpp_x?: number;
  mpp_y?: number;
  is_calibrated?: boolean;
}

export interface ImageItem {
  path: string;
  name: string;
  preview?: string;
  width?: number;
  height?: number;
  format?: string;
  fileSizeBytes?: number;
  mpp_x?: number;
  mpp_y?: number;
  is_calibrated?: boolean;
  status: "queued" | "scanning" | "completed" | "error";
  detectionCount?: number;
  scanTimeMs?: number;
  errorMessage?: string;
}

export type FilterMode = "all" | "detected" | "empty" | "error";
export type SortKey = "queue" | "name" | "detections" | "time";
export type ViewMode = "table" | "grid";

export const BATCH_CLASS_PALETTE: readonly string[] = [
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
];

export function getBatchClassColor(classId: number): string {
  const len = BATCH_CLASS_PALETTE.length;
  return BATCH_CLASS_PALETTE[((classId % len) + len) % len];
}

export interface ClassSummaryItem {
  class_id: number;
  class_name: string;
  count: number;
  color: string;
}

export function summarizeClasses(detections: BoundingBox[]): ClassSummaryItem[] {
  const map = new Map<string, ClassSummaryItem>();
  for (const d of detections) {
    const existing = map.get(d.class_name);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(d.class_name, {
        class_id: d.class_id,
        class_name: d.class_name,
        count: 1,
        color: getBatchClassColor(d.class_id),
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => b.count - a.count);
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDurationMs(ms: number): string {
  if (ms <= 0) return "0s";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${s % 60}s`;
}
