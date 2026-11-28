import type {
  BoundingBox,
  DetectionInfo,
  DetectionImageInfo,
  AdvancedDetectionResult,
  RefilterResult,
} from "../detection/types";
import { boxCenterToTopLeft, getClassColor } from "../detection/types";

export type {
  BoundingBox,
  DetectionInfo,
  DetectionImageInfo,
  AdvancedDetectionResult,
  RefilterResult,
};
export { boxCenterToTopLeft, getClassColor };

export interface DetectionResult {
  file_path: string;
  detections: BoundingBox[];
  processing_time_ms: number;
}

export type WsiZoomPreset = "fit" | "1:1" | "10x" | "20x" | "40x" | "100x";

export interface SystemMetrics {
  cpu: number | null;
  ram: number | null;
  totalMemoryMb?: number;
  usedMemoryMb?: number;
}

export interface AgentAction {
  id: string;
  label: string;
  kind:
    | "jump_to_roi"
    | "spotlight_roi"
    | "run_detection"
    | "toggle_class"
    | "export_csv"
    | "open_provider_settings";
  targetIndex?: number;
  classId?: number;
}

export interface ChatMessage {
  id: string;
  role: "agent" | "user";
  content: string;
  timestamp: string;
  attachmentPreview?: string;
  attachmentLabel?: string;
  streaming?: boolean;
  isError?: boolean;
  actions?: AgentAction[];
}

export interface FolderImage {
  name: string;
  path: string;
  size: number;
}

export interface LastRunSummary {
  provider: string;
  tiled: boolean;
  tilesProcessed: number;
  processingTimeMs: number;
  rawCandidateCount: number;
}
