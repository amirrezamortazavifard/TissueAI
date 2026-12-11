import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { workspaceSessionStorage } from "../lib/workspaceSession";

export type WorkspaceType =
  | "overview"
  | "clinical"
  | "slide-lab"
  | "ai-studio"
  | "visualization"
  | "platform";

export type WorkbenchToolId =
  | "detection"
  | "visual-intelligence"
  | "segmentation"
  | "color-analysis"
  | "editor"
  | "spatial-analysis"
  | "morphometry";

export interface AnalysisRunSummary {
  toolId: WorkbenchToolId;
  operation: string;
  imagePath: string | null;
  timestamp: number;
  summary: string;
}

interface WorkbenchContextState {
  activeWorkspace: WorkspaceType;
  activeToolId: WorkbenchToolId;
  activeImagePath: string | null;
  selectedRoiId: string | null;
  activeModelId: string | null;
  lastAnalysisRun: AnalysisRunSummary | null;
  jobsDrawerOpen: boolean;
  roiManagerOpen: boolean;

  setWorkspace: (ws: WorkspaceType) => void;
  setActiveToolId: (tool: WorkbenchToolId) => void;
  setActiveImagePath: (path: string | null) => void;
  setSelectedRoiId: (roiId: string | null) => void;
  setActiveModelId: (modelId: string | null) => void;
  recordAnalysisRun: (run: AnalysisRunSummary) => void;
  setJobsDrawerOpen: (open: boolean) => void;
  setRoiManagerOpen: (open: boolean) => void;
}

export const useWorkbenchContextStore = create<WorkbenchContextState>()(
  persist(
    (set) => ({
      activeWorkspace: "overview",
      activeToolId: "detection",
      activeImagePath: null,
      selectedRoiId: null,
      activeModelId: null,
      lastAnalysisRun: null,
      jobsDrawerOpen: false,
      roiManagerOpen: false,

      setWorkspace: (activeWorkspace) => set({ activeWorkspace }),
      setActiveToolId: (activeToolId) => set({ activeToolId }),
      setActiveImagePath: (activeImagePath) => set({ activeImagePath }),
      setSelectedRoiId: (selectedRoiId) => set({ selectedRoiId }),
      setActiveModelId: (activeModelId) => set({ activeModelId }),
      recordAnalysisRun: (lastAnalysisRun) => set({ lastAnalysisRun }),
      setJobsDrawerOpen: (jobsDrawerOpen) => set({ jobsDrawerOpen }),
      setRoiManagerOpen: (roiManagerOpen) => set({ roiManagerOpen }),
    }),
    {
      name: "tissueai-workbench-context",
      storage: createJSONStorage(() => workspaceSessionStorage),
      partialize: (s) => ({
        activeWorkspace: s.activeWorkspace,
        activeToolId: s.activeToolId,
        activeImagePath: s.activeImagePath,
        selectedRoiId: s.selectedRoiId,
        activeModelId: s.activeModelId,
        lastAnalysisRun: s.lastAnalysisRun,
      }),
    }
  )
);

export function inferWorkspaceFromPath(pathname: string): WorkspaceType {
  if (pathname === "/") return "overview";
  if (pathname.startsWith("/worklist") || pathname.startsWith("/pathologist") || pathname.startsWith("/cases/")) {
    return "clinical";
  }
  if (
    pathname.startsWith("/workbench") ||
    pathname.startsWith("/detection") ||
    pathname.startsWith("/visual-intelligence") ||
    pathname.startsWith("/segmentation") ||
    pathname.startsWith("/color-analysis") ||
    pathname.startsWith("/editor") ||
    pathname.startsWith("/spatial-analysis") ||
    pathname.startsWith("/morphometry") ||
    pathname.startsWith("/multi-slide")
  ) {
    return "slide-lab";
  }
  if (
    pathname.startsWith("/llm") ||
    pathname.startsWith("/ai-apps") ||
    pathname.startsWith("/trainable") ||
    pathname.startsWith("/agent-workspace") ||
    pathname.startsWith("/chat") ||
    pathname.startsWith("/agent-settings") ||
    pathname.startsWith("/mcp-settings") ||
    pathname.startsWith("/project/")
  ) {
    return "ai-studio";
  }
  if (
    pathname.startsWith("/three") ||
    pathname.startsWith("/anatomy") ||
    pathname.startsWith("/knowledge")
  ) {
    return "visualization";
  }
  return "platform";
}
