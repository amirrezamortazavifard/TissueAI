import { create } from "zustand";
import type { CaseContextBridge } from "../types/pathology";

interface CaseContextState {
  activeContext: CaseContextBridge | null;
  setCaseContext: (ctx: CaseContextBridge) => void;
  clearCaseContext: () => void;
}

export const useCaseContextStore = create<CaseContextState>((set) => ({
  activeContext: null,
  setCaseContext: (ctx) => set({ activeContext: ctx }),
  clearCaseContext: () => set({ activeContext: null }),
}));
