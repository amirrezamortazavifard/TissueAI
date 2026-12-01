export type DetectionEngineMode = "onnx" | "exemplar";

export interface ExemplarBoxInput {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  negative: boolean;
  label?: string;
}

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
  class_id: number;
  class_name: string;
}

export interface DetectionInfo {
  index: number;
  label: string;
  confidence: number;
  original_box: BoundingBox;
}

export interface ModelMetadataInfo {
  model_path: string;
  file_name: string;
  class_names: string[];
  class_count: number;
  input_width: number;
  input_height: number;
  execution_provider: string;
  file_size_bytes: number;
}

export interface AdvancedDetectionResult {
  file_path: string;
  /** Detections in original image pixel coordinates (center x, y, width, height) */
  detections: BoundingBox[];
  raw_candidate_count: number;
  image_width: number;
  image_height: number;
  model_input_width: number;
  model_input_height: number;
  processing_time_ms: number;
  execution_provider: string;
  tiled: boolean;
  tiles_processed: number;
  class_names: string[];
}

export interface RefilterResult {
  detections: BoundingBox[];
  raw_candidate_count: number;
  filter_time_ms: number;
}

export interface DetectionImageInfo {
  file_path: string;
  width: number;
  height: number;
  preview_data_url: string;
  format: string;
  mpp_x: number;
  mpp_y: number;
  magnification: number;
  is_calibrated: boolean;
}

export type DetectionSortKey = "confidence" | "index" | "class" | "area";
export type DetectionExportFormat = "csv" | "json" | "coco" | "yolo" | "geojson" | "html";

export const CLASS_PALETTE: readonly string[] = [
  "#32D5E8", // Cyan
  "#20C997", // Emerald
  "#F5B942", // Amber
  "#F16B75", // Coral
  "#A78BFA", // Violet
  "#579DFF", // Blue
  "#F472B6", // Pink
  "#A3E635", // Lime
  "#FB923C", // Orange
  "#2DD4BF", // Teal
];

export function getClassColor(classId: number): string {
  const len = CLASS_PALETTE.length;
  return CLASS_PALETTE[((classId % len) + len) % len];
}

export function boxCenterToTopLeft(box: BoundingBox): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  return {
    x: box.x - box.width / 2,
    y: box.y - box.height / 2,
    width: box.width,
    height: box.height,
  };
}
