export type ToolMode = "select" | "roi" | "eyedropper" | "eraser";

export type ColorReportFormat = "csv" | "json";

export interface DominantColor {
  r: number;
  g: number;
  b: number;
  hex: string;
  percentage: number;
  cluster_index: number;
  pixel_count: number;
  total_image_pct: number;
}

export interface ColorImageInfo {
  file_path: string;
  width: number;
  height: number;
  original_width: number;
  original_height: number;
  preview_data_url: string;
  format: string;
  mpp_x: number;
  mpp_y: number;
  is_calibrated: boolean;
}

export interface ColorRoiEllipse {
  center_x: number;
  center_y: number;
  radius_x: number;
  radius_y: number;
}

export interface ColorClusterAnalysisResult {
  colors: DominantColor[];
  active_pixel_count: number;
  total_pixel_count: number;
  tissue_coverage_pct: number;
  roi_applied: boolean;
  processing_time_ms: number;
  can_undo: boolean;
  can_redo: boolean;
}

export interface ColorDeconvChannelSummary {
  channel_name: string;
  width: number;
  height: number;
  image_data_url: string;
  mean_od: number;
  max_od: number;
  positive_area_pct: number;
  weak_pct: number;
  moderate_pct: number;
  strong_pct: number;
  h_score: number;
}

export interface ColorObjectSummary {
  id: number;
  cluster_index: number;
  area_px: number;
  area_um2: number | null;
  perimeter_px: number;
  circularity: number;
  centroid_x: number;
  centroid_y: number;
  bbox_x: number;
  bbox_y: number;
  bbox_w: number;
  bbox_h: number;
}

export interface ColorObjectCountResponse {
  objects: ColorObjectSummary[];
  contours_overlay_url: string;
  total_area_px: number;
  mean_area_px: number;
  mean_circularity: number;
  processing_time_ms: number;
}

export interface ColorMutationResponse {
  preview_data_url: string;
  can_undo: boolean;
  can_redo: boolean;
  quantitative: { pixel_count: number; percentage: number } | null;
}

export interface ColorPixelInspection {
  x: number;
  y: number;
  r: number;
  g: number;
  b: number;
  hex: string;
  cluster_index: number;
}

export const STAIN_TYPES = [
  "H&E",
  "H-DAB",
  "Masson's Trichrome",
  "PAS",
  "Giemsa",
  "Alcian Blue",
  "Feulgen-Light Green",
  "Methyl Green-DAB",
] as const;

export const REPLACEMENT_COLORS = [
  { name: "White", r: 255, g: 255, b: 255 },
  { name: "Black", r: 0, g: 0, b: 0 },
  { name: "Red", r: 255, g: 0, b: 0 },
  { name: "Green", r: 0, g: 128, b: 0 },
  { name: "Blue", r: 0, g: 0, b: 255 },
  { name: "Yellow", r: 255, g: 255, b: 0 },
  { name: "Purple", r: 128, g: 0, b: 128 },
  { name: "Gray", r: 128, g: 128, b: 128 },
] as const;
