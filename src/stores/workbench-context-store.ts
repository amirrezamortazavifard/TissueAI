import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { workspaceSessionStorage } from "../lib/workspaceSession";
import type { CaseContextBridge } from "../types/pathology";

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

export type DocumentSourceType = "standalone" | "clinical" | "research";

export interface ActiveDocumentContext {
  documentId: string;
  imagePath: string | null;
  sourceType: DocumentSourceType;
  clinicalContext: CaseContextBridge | null;
  projectId: string | null;
  projectName: string | null;
  updatedAt: number;
}

export interface AnalysisRunSummary {
  toolId: WorkbenchToolId;
  operation: string;
  imagePath: string | null;
  timestamp: number;
  summary: string;
}

function makeDocumentId(sourceType: DocumentSourceType, path: string | null, caseId?: string): string {
  if (!path && !caseId) return "doc:empty";
  return `${sourceType}:${caseId || ""}:${path || ""}`;
}

function isSameClinicalBridge(
  a: CaseContextBridge | null | undefined,
  b: CaseContextBridge | null | undefined
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.caseId === b.caseId &&
    a.accessionNumber === b.accessionNumber &&
    a.slideId === b.slideId &&
    a.slideLabel === b.slideLabel &&
    a.stainName === b.stainName &&
    a.imagePath === b.imagePath &&
    a.imageFilename === b.imageFilename
  );
}

// Registered listener so restorePreviousClinicalContext can sync case-context-store
// in a single coordinated operation without circular imports or double-firing.
let clinicalSyncListener: ((ctx: CaseContextBridge | null) => void) | null = null;
export function registerClinicalContextSyncListener(
  listener: (ctx: CaseContextBridge | null) => void
) {
  clinicalSyncListener = listener;
}

interface WorkbenchContextState {
  activeWorkspace: WorkspaceType;
  activeToolId: WorkbenchToolId;
  activeDocument: ActiveDocumentContext;
  /** Preserved when user switches from a Clinical Case to a Standalone slide */
  previousClinicalContext: CaseContextBridge | null;
  /** Monotonic version incremented on explicit document changes */
  documentVersion: number;
  /** Convenience mirror of activeDocument.imagePath */
  activeImagePath: string | null;
  selectedRoiId: string | null;
  activeModelId: string | null;
  lastAnalysisRun: AnalysisRunSummary | null;
  jobsDrawerOpen: boolean;
  roiManagerOpen: boolean;
  commandPaletteOpen: boolean;

  setWorkspace: (ws: WorkspaceType) => void;
  setActiveToolId: (tool: WorkbenchToolId) => void;
  openStandaloneDocument: (path: string) => void;
  openClinicalDocument: (bridge: CaseContextBridge) => void;
  openResearchDocument: (path: string, projectId?: string | null, projectName?: string | null) => void;
  restorePreviousClinicalContext: () => boolean;
  clearActiveDocument: () => void;
  /** Backward-compatible setter; preserves clinical origin if path matches active clinical slide */
  setActiveImagePath: (path: string | null) => void;
  setSelectedRoiId: (roiId: string | null) => void;
  setActiveModelId: (modelId: string | null) => void;
  recordAnalysisRun: (run: AnalysisRunSummary) => void;
  setJobsDrawerOpen: (open: boolean) => void;
  setRoiManagerOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
}

const EMPTY_DOCUMENT: ActiveDocumentContext = {
  documentId: "doc:empty",
  imagePath: null,
  sourceType: "standalone",
  clinicalContext: null,
  projectId: null,
  projectName: null,
  updatedAt: 0,
};

export const useWorkbenchContextStore = create<WorkbenchContextState>()(
  persist(
    (set, get) => ({
      activeWorkspace: "overview",
      activeToolId: "detection",
      activeDocument: EMPTY_DOCUMENT,
      previousClinicalContext: null,
      documentVersion: 0,
      activeImagePath: null,
      selectedRoiId: null,
      activeModelId: null,
      lastAnalysisRun: null,
      jobsDrawerOpen: false,
      roiManagerOpen: false,
      commandPaletteOpen: false,

      setWorkspace: (activeWorkspace) => set({ activeWorkspace }),
      setActiveToolId: (activeToolId) => set({ activeToolId }),

      openStandaloneDocument: (path) => {
        const state = get();
        const nextDocId = makeDocumentId("standalone", path);
        // Idempotent: if already the exact same standalone document, do not bump version
        if (
          state.activeDocument.sourceType === "standalone" &&
          state.activeDocument.documentId === nextDocId &&
          state.activeDocument.imagePath === path &&
          state.activeImagePath === path
        ) {
          return;
        }
        const prevClinical = state.activeDocument.clinicalContext ?? state.previousClinicalContext;
        if (state.activeDocument.sourceType === "clinical") {
          clinicalSyncListener?.(null);
        }
        set({
          activeDocument: {
            documentId: nextDocId,
            imagePath: path,
            sourceType: "standalone",
            clinicalContext: null,
            projectId: null,
            projectName: null,
            updatedAt: Date.now(),
          },
          previousClinicalContext: prevClinical,
          activeImagePath: path,
          selectedRoiId: state.activeDocument.documentId !== nextDocId ? null : state.selectedRoiId,
          documentVersion: state.documentVersion + 1,
        });
      },

      openClinicalDocument: (bridge) => {
        const state = get();
        const path = bridge.imagePath ?? null;
        const nextDocId = makeDocumentId("clinical", path, bridge.caseId);
        // Idempotent: if already the exact same clinical document & metadata, do not bump version
        if (
          state.activeDocument.sourceType === "clinical" &&
          state.activeDocument.documentId === nextDocId &&
          isSameClinicalBridge(state.activeDocument.clinicalContext, bridge) &&
          state.activeImagePath === path
        ) {
          return;
        }
        set({
          activeDocument: {
            documentId: nextDocId,
            imagePath: path,
            sourceType: "clinical",
            clinicalContext: bridge,
            projectId: null,
            projectName: null,
            updatedAt: Date.now(),
          },
          previousClinicalContext: bridge,
          activeImagePath: path,
          selectedRoiId: state.activeDocument.documentId !== nextDocId ? null : state.selectedRoiId,
          documentVersion: state.documentVersion + 1,
        });
      },

      openResearchDocument: (path, projectId = null, projectName = null) => {
        const state = get();
        const nextDocId = makeDocumentId("research", path, projectId ?? undefined);
        // Idempotent check
        if (
          state.activeDocument.sourceType === "research" &&
          state.activeDocument.documentId === nextDocId &&
          state.activeDocument.projectId === projectId &&
          state.activeDocument.projectName === projectName &&
          state.activeImagePath === path
        ) {
          return;
        }
        const prevClinical = state.activeDocument.clinicalContext ?? state.previousClinicalContext;
        if (state.activeDocument.sourceType === "clinical") {
          clinicalSyncListener?.(null);
        }
        set({
          activeDocument: {
            documentId: nextDocId,
            imagePath: path,
            sourceType: "research",
            clinicalContext: null,
            projectId,
            projectName,
            updatedAt: Date.now(),
          },
          previousClinicalContext: prevClinical,
          activeImagePath: path,
          selectedRoiId: state.activeDocument.documentId !== nextDocId ? null : state.selectedRoiId,
          documentVersion: state.documentVersion + 1,
        });
      },

      restorePreviousClinicalContext: () => {
        const state = get();
        const prev = state.previousClinicalContext;
        if (!prev || !prev.caseId) return false;
        const path = prev.imagePath ?? null;
        const nextDocId = makeDocumentId("clinical", path, prev.caseId);

        clinicalSyncListener?.(prev);
        if (
          state.activeDocument.sourceType === "clinical" &&
          state.activeDocument.documentId === nextDocId &&
          isSameClinicalBridge(state.activeDocument.clinicalContext, prev)
        ) {
          return true;
        }
        set({
          activeDocument: {
            documentId: nextDocId,
            imagePath: path,
            sourceType: "clinical",
            clinicalContext: prev,
            projectId: null,
            projectName: null,
            updatedAt: Date.now(),
          },
          activeImagePath: path,
          selectedRoiId: state.activeDocument.documentId !== nextDocId ? null : state.selectedRoiId,
          documentVersion: state.documentVersion + 1,
        });
        return true;
      },

      clearActiveDocument: () => {
        const state = get();
        // Idempotent: if already empty, do not bump version
        if (
          state.activeDocument.documentId === "doc:empty" &&
          state.activeDocument.imagePath === null &&
          state.activeImagePath === null
        ) {
          return;
        }
        const prevClinical = state.activeDocument.clinicalContext ?? state.previousClinicalContext;
        if (state.activeDocument.sourceType === "clinical") {
          clinicalSyncListener?.(null);
        }
        set({
          activeDocument: EMPTY_DOCUMENT,
          previousClinicalContext: prevClinical,
          activeImagePath: null,
          selectedRoiId: null,
          documentVersion: state.documentVersion + 1,
        });
      },

      setActiveImagePath: (path) => {
        if (!path) {
          get().clearActiveDocument();
          return;
        }
        const state = get();
        if (
          state.activeDocument.sourceType === "clinical" &&
          state.activeDocument.clinicalContext?.imagePath === path
        ) {
          if (state.activeImagePath !== path) {
            set({ activeImagePath: path });
          }
          return;
        }
        get().openStandaloneDocument(path);
      },

      setSelectedRoiId: (selectedRoiId) => set({ selectedRoiId }),
      setActiveModelId: (activeModelId) => set({ activeModelId }),
      recordAnalysisRun: (lastAnalysisRun) => set({ lastAnalysisRun }),
      setJobsDrawerOpen: (jobsDrawerOpen) => set({ jobsDrawerOpen }),
      setRoiManagerOpen: (roiManagerOpen) => set({ roiManagerOpen }),
      setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
    }),
    {
      name: "tissueai-workbench-context",
      storage: createJSONStorage(() => workspaceSessionStorage),
      partialize: (s) => ({
        activeWorkspace: s.activeWorkspace,
        activeToolId: s.activeToolId,
        activeDocument: s.activeDocument,
        previousClinicalContext: s.previousClinicalContext,
        activeImagePath: s.activeImagePath,
        selectedRoiId: s.selectedRoiId,
        activeModelId: s.activeModelId,
        lastAnalysisRun: s.lastAnalysisRun,
      }),
      merge: (persistedState, currentState) => {
        if (!persistedState || typeof persistedState !== "object") {
          return currentState;
        }
        const p = persistedState as Partial<WorkbenchContextState>;
        const rawDoc = p.activeDocument;
        const safeDoc: ActiveDocumentContext =
          rawDoc &&
          typeof rawDoc === "object" &&
          typeof rawDoc.documentId === "string" &&
          (rawDoc.sourceType === "standalone" ||
            rawDoc.sourceType === "clinical" ||
            rawDoc.sourceType === "research")
            ? {
                documentId: rawDoc.documentId,
                imagePath: typeof rawDoc.imagePath === "string" ? rawDoc.imagePath : null,
                sourceType: rawDoc.sourceType,
                clinicalContext: rawDoc.clinicalContext ?? null,
                projectId: typeof rawDoc.projectId === "string" ? rawDoc.projectId : null,
                projectName: typeof rawDoc.projectName === "string" ? rawDoc.projectName : null,
                updatedAt: typeof rawDoc.updatedAt === "number" ? rawDoc.updatedAt : 0,
              }
            : currentState.activeDocument;

        return {
          ...currentState,
          ...p,
          activeDocument: safeDoc,
          activeImagePath: safeDoc.imagePath,
          // Transient UI / polling / version fields are never restored as stale flags
          documentVersion: 0,
          jobsDrawerOpen: false,
          roiManagerOpen: false,
          commandPaletteOpen: false,
        };
      },
    }
  )
);

export function inferWorkspaceFromPath(pathname: string): WorkspaceType {
  if (pathname === "/") return "overview";
  if (
    pathname.startsWith("/worklist") ||
    pathname.startsWith("/pathologist") ||
    pathname.startsWith("/cases/")
  ) {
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
