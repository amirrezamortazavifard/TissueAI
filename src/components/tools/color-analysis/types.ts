export type ToolMode = "select" | "roi" | "polygon" | "eyedropper" | "eraser" | "stain_pick";

export type ColorSpace = "rgb" | "lab" | "hsv";

export type ColorReportFormat = "csv" | "json" | "html";

export interface ColorRoiItem {
  id: string;
  name: string;
  kind: "ellipse" | "polygon";
  center_x?: number;
  center_y?: number;
  radius_x?: number;
  radius_y?: number;
  points?: [number, number][];
}

export interface IhcThresholds {
  weak: number;
  moderate: number;
  strong: number;
}

export interface CustomStainVectorsInput {
  stain1_name: string;
  stain1_rgb: [number, number, number];
  stain2_name: string;
  stain2_rgb: [number, number, number];
  bg_rgb: [number, number, number];
}

export interface ColorHistogramData {
  r: number[];
  g: number[];
  b: number[];
  od: number[];
  bins: number;
}

export interface ColorRoiComparisonItem {
  name: string;
  area_px: number;
  area_um2: number | null;
  tissue_coverage_pct: number;
  dominant_hex: string;
  dominant_pct: number;
  positive_area_pct: number | null;
  h_score: number | null;
  allred_total: number | null;
}

export interface ColorAnalysisProfile {
  id: string;
  name: string;
  colorSpace: ColorSpace;
  clusterCount: number;
  excludeBackground: boolean;
  colorThreshold: number;
  stainType: string;
  ihcThresholds: IhcThresholds;
  heatmapRadius: number;
  heatmapOpacity: number;
}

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
  allred_proportion?: number;
  allred_intensity?: number;
  allred_total?: number;
  ihc_overlay_url?: string | null;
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
