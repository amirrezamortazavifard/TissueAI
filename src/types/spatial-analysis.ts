export interface ColocalizationResult {
  pearson_r: number;
  manders_m1: number;
  manders_m2: number;
  manders_overlap_r: number;
  li_icq: number;
  costes_threshold_ch1: number;
  costes_threshold_ch2: number;
  costes_slope: number;
  costes_intercept: number;
  colocalized_fraction: number;
  sample_count: number;
}

export interface SpatialImageInfo {
  width: number;
  height: number;
  preview_base64: string;
}

export interface ColocFullResponse {
  result: ColocalizationResult;
  width: number;
  height: number;
  resized_ch2: boolean;
  pdm_base64: string;
  overlay_base64: string;
  cytofluorogram: number[];
  cyto_bins: number;
}

export interface DirectionalityResult {
  dominant_direction_deg: number;
  dispersion_deg: number;
  anisotropy_index: number;
  coherency: number;
  bin_centers: number[];
  bin_counts: number[];
  gaussian_fit: number[];
}

export interface DirectionalityFullResponse {
  result: DirectionalityResult;
  width: number;
  height: number;
  overlay_base64: string;
}

export interface ColocParams {
  ch1: number[];
  ch2: number[];
}

export interface DirectionalityParams {
  image: number[];
  width: number;
  height: number;
  num_bins: number;
}
