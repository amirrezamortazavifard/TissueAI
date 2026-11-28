import { Point2D } from './roi';

export enum PixelType {
  Background = 0,
  Endpoint = 1,
  Slab = 2,
  Junction = 3,
}

export interface SkeletonBranch {
  id: number;
  start: Point2D;
  end: Point2D;
  length_pixels: number;
  length_um: number;
  euclidean_length_um: number;
  tortuosity: number;
  pixel_count: number;
  is_closed_loop: boolean;
  points: Point2D[];
}

export interface SkeletonStats {
  endpoint_count: number;
  junction_count: number;
  slab_count: number;
  branch_count: number;
  total_length_pixels: number;
  total_length_um: number;
  mean_branch_length_um: number;
  mean_tortuosity: number;
  junction_to_endpoint_ratio: number;
  branches: SkeletonBranch[];
}

export interface SkeletonFileResponse {
  stats: SkeletonStats;
  width: number;
  height: number;
  threshold_used: number;
  execution_ms: number;
  overlay_base64: string;
  skeleton_only_base64: string;
}

export interface CellMorphometryItem {
  cell_id: number;
  area_px: number;
  area_um2: number;
  perimeter_um: number;
  circularity: number;
  equiv_diameter_um: number;
  centroid_x: number;
  centroid_y: number;
  mean_intensity: number;
}

export interface MorphometrySummary {
  cell_count: number;
  filtered_noise_count: number;
  threshold_used: number;
  width: number;
  height: number;
  mean_area_um2: number;
  std_area_um2: number;
  median_area_um2: number;
  mean_circularity: number;
  mean_intensity: number;
  density_per_mm2: number;
  area_hist_labels: string[];
  area_hist_counts: number[];
}

export interface WatershedMorphometryResponse {
  summary: MorphometrySummary;
  cells: CellMorphometryItem[];
  execution_ms: number;
  labels_overlay_base64: string;
  edt_heatmap_base64: string;
}

export interface ThinningParams {
  mask: boolean[];
  width: number;
  height: number;
}

export interface SkeletonAnalysisParams {
  skeleton: boolean[];
  width: number;
  height: number;
  pixel_size_um: number;
}
