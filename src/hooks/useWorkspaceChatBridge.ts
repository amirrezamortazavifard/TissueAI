import { create } from "zustand";

export interface WorkspaceSlideContext {
  filePath: string | null;
  fileName: string | null;
  imageWidth?: number;
  imageHeight?: number;
  format?: string;
  mppX?: number;
  isCalibrated?: boolean;
  magnification?: number;
  selectedModel?: string;
  totalDetections: number;
  classBreakdown: string;
  topRoisSummary: string;
  selectedRoiSummary: string | null;
}

interface WorkspaceChatBridgeState {
  activeSlideContext: WorkspaceSlideContext | null;
  setActiveSlideContext: (ctx: WorkspaceSlideContext | null) => void;
}

export const useWorkspaceChatBridge = create<WorkspaceChatBridgeState>((set) => ({
  activeSlideContext: null,
  setActiveSlideContext: (activeSlideContext) => set({ activeSlideContext }),
}));

export function formatSlideContextForSystemPrompt(
  ctx: WorkspaceSlideContext | null
): string | undefined {
  if (!ctx || !ctx.filePath) return undefined;

  const lines: string[] = [
    "[ACTIVE PATHOLOGY WORKSPACE SLIDE]",
    `- Slide File: ${ctx.fileName || ctx.filePath}`,
  ];

  if (ctx.imageWidth && ctx.imageHeight) {
    lines.push(
      `- Dimensions: ${ctx.imageWidth} x ${ctx.imageHeight} px (${ctx.format || "Image"})`
    );
  }
  if (ctx.isCalibrated && ctx.mppX && ctx.mppX > 0) {
    lines.push(
      `- Calibration: ${ctx.mppX.toFixed(4)} um/px (${ctx.magnification || "?"}x)`
    );
  }
  if (ctx.selectedModel) {
    lines.push(`- Active Detection Model: ${ctx.selectedModel}`);
  }
  lines.push(`- Total Detected ROIs: ${ctx.totalDetections}`);
  if (ctx.classBreakdown) {
    lines.push(`- Class Breakdown: ${ctx.classBreakdown}`);
  }
  if (ctx.topRoisSummary) {
    lines.push(`- Top Confidence ROIs: ${ctx.topRoisSummary}`);
  }
  if (ctx.selectedRoiSummary) {
    lines.push(`- Currently Selected ROI: ${ctx.selectedRoiSummary}`);
  }

  return lines.join("\n");
}
