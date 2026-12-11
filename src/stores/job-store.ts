import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";

export interface BackendJobItem {
  id: string;
  name?: string;
  job_type?: string;
  status: string;
  created_at?: string;
  updated_at?: string;
  error?: string | null;
  progress?: {
    current?: number;
    total?: number;
    percentage?: number;
    message?: string;
  } | null;
}

interface JobStoreState {
  jobs: BackendJobItem[];
  loading: boolean;
  lastError: string | null;
  refreshJobs: () => Promise<void>;
  cancelJob: (jobId: string) => Promise<void>;
}

export const useJobStore = create<JobStoreState>((set, get) => ({
  jobs: [],
  loading: false,
  lastError: null,

  refreshJobs: async () => {
    try {
      const list = await invoke<BackendJobItem[]>("job_list");
      set({
        jobs: Array.isArray(list) ? list : [],
        lastError: null,
      });
    } catch (err) {
      set({ lastError: String(err) });
    }
  },

  cancelJob: async (jobId: string) => {
    try {
      await invoke("job_cancel", { id: jobId });
      await get().refreshJobs();
    } catch (err) {
      set({ lastError: String(err) });
    }
  },
}));
