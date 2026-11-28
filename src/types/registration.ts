import { Point2D } from './roi';

export interface AffineTransform {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

export interface TransformDecomposition {
  tx: number;
  ty: number;
  rotation_deg: number;
  scale_x: number;
  scale_y: number;
  shear: number;
}

export interface LandmarkPair {
  source: Point2D;
  target: Point2D;
}

export interface LandmarkResiduals {
  per_pair_errors: number[];
  rms_error: number;
  max_error: number;
}

export interface RegistrationMetrics {
  mse: number;
  ncc: number;
  mutual_samples: number;
}

export interface RegistrationFullResponse {
  transform: AffineTransform;
  decomposition: TransformDecomposition;
  metrics: RegistrationMetrics;
  residuals: LandmarkResiduals;
  fixed_width: number;
  fixed_height: number;
  aligned_base64: string;
  difference_base64: string;
  checkerboard_base64: string;
  anaglyph_base64: string;
}

export interface ResampleParams {
  src_bytes: number[];
  src_width: number;
  src_height: number;
  dst_width: number;
  dst_height: number;
  transform: AffineTransform;
}
