export type ActiveSegTab = "scale" | "threshold" | "smart" | "manual" | "ai";

export type OverlayMode = "fill_outline" | "outline" | "fill" | "hidden";

export type SegSortKey = "area" | "index" | "circularity" | "perimeter";

export type SegExportFormat =
  | "csv"
  | "json"
  | "geojson"
  | "html"
  | "overlay_png"
  | "binary_mask_png"
  | "labeled_mask_png";

export interface Point2D {
  x: number;
  y: number;
}

export interface ScaleCalibrationInfo {
  pixels_per_unit: number;
  unit_name: string;
}

export interface CalibrationGridSettings {
  is_enabled: boolean;
  rows: number;
  columns: number;
  marker_color: string;
  marker_type: string;
}

export interface GridLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface GridMarker {
  x: number;
  y: number;
  marker_type: string;
  color: string;
}

export interface GridData {
  lines: GridLine[];
  markers: GridMarker[];
}

export interface HsvRanges {
  h_min: number;
  h_max: number;
  s_min: number;
  s_max: number;
  v_min: number;
  v_max: number;
}

export interface ThresholdResultItem {
  display_index: number;
  label: number;
  area: number;
  perimeter: number;
  circularity: number;
  centroid_x: number;
  centroid_y: number;
  bounding_x: number;
  bounding_y: number;
  bounding_width: number;
  bounding_height: number;
  calculated_area_with_unit: string;
}

export interface SegImageInfo {
  file_path: string;
  width: number;
  height: number;
  original_width?: number;
  original_height?: number;
  preview_data_url: string;
  format: string;
  histogram: number[];
  mpp_x: number;
  mpp_y: number;
  is_calibrated: boolean;
}

export interface MaskRleSnapshot {
  width: number;
  height: number;
  runs: number[];
}

export interface PlannedTile {
  tile_x?: number;
  tile_y?: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface StarDistPolygonItem {
  id: number;
  center_x: number;
  center_y: number;
  prob: number;
  vertices: Point2D[];
}

export interface SegSampleInfo {
  x: number;
  y: number;
  r: number;
  g: number;
  b: number;
  gray: number;
  h: number;
  s: number;
  v: number;
  suggested_hsv: HsvRanges;
}

export interface SegAnalysisResponse {
  results: ThresholdResultItem[];
  overlay_data_url: string;
  width: number;
  height: number;
  foreground_pixels: number;
  area_fraction_pct: number;
  total_area_calibrated: number;
  unit_name: string;
  computed_threshold: number | null;
  processing_time_ms: number;
  can_undo: boolean;
  can_redo: boolean;
}

export interface SmartSeed {
  x: number;
  y: number;
  is_positive: boolean;
}

export interface ManualPolygonData {
  id: string;
  name: string;
  points: Point2D[];
  calculated_area_with_unit: string;
}

export interface ManualMeasurement {
  id: string;
  start: Point2D;
  end: Point2D;
  distanceText: string;
}

export interface SegmentationProjectSummary {
  id: string;
  name: string;
  source_image_path: string;
  display_data: {
    mode: string;
    object_count: number;
    summary: string;
  };
  modified_at: string;
}
