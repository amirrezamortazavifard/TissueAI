import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { CaseContextBridge } from "../types/pathology";
import { workspaceSessionStorage } from "../lib/workspaceSession";
import {
  registerClinicalContextSyncListener,
  useWorkbenchContextStore,
} from "./workbench-context-store";

interface CaseContextState {
  activeContext: CaseContextBridge | null;
  setCaseContext: (ctx: CaseContextBridge) => void;
  clearCaseContext: () => void;
}

export const useCaseContextStore = create<CaseContextState>()(
  persist(
    (set) => ({
      activeContext: null,
      setCaseContext: (ctx) => {
        set({ activeContext: ctx });
        useWorkbenchContextStore.getState().openClinicalDocument(ctx);
      },
      clearCaseContext: () => {
        set({ activeContext: null });
        const wb = useWorkbenchContextStore.getState();
        if (wb.activeDocument.sourceType === "clinical") {
          wb.clearActiveDocument();
        }
      },
    }),
    {
      name: "tissueai-case-context",
      storage: createJSONStorage(() => workspaceSessionStorage),
      partialize: (s) => ({ activeContext: s.activeContext }),
    }
  )
);

// Keep case-context-store in sync when workbench-context-store restores or clears clinical context
registerClinicalContextSyncListener((ctx) => {
  useCaseContextStore.setState({ activeContext: ctx });
});
