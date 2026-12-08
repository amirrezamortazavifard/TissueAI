import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { CaseContextBridge } from "../types/pathology";
import { workspaceSessionStorage } from "../lib/workspaceSession";

interface CaseContextState {
  activeContext: CaseContextBridge | null;
  setCaseContext: (ctx: CaseContextBridge) => void;
  clearCaseContext: () => void;
}

export const useCaseContextStore = create<CaseContextState>()(
  persist(
    (set) => ({
      activeContext: null,
      setCaseContext: (ctx) => set({ activeContext: ctx }),
      clearCaseContext: () => set({ activeContext: null }),
    }),
    {
      name: "tissueai-case-context",
      storage: createJSONStorage(() => workspaceSessionStorage),
      partialize: (s) => ({ activeContext: s.activeContext }),
    }
  )
);
