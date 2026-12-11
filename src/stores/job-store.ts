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
  lastUpdatedAt: number | null;
  refreshJobs: () => Promise<void>;
  cancelJob: (jobId: string) => Promise<void>;
  registerPollingConsumer: (consumerId: string) => () => void;
  setFastPolling: (consumerId: string, fast: boolean) => void;
}

// Singleton polling coordinator (shared across Header, BottomStatusJobs, etc.)
let pollTimer: number | null = null;
let inFlightPromise: Promise<void> | null = null;
const activeConsumers = new Set<string>();
const fastConsumers = new Set<string>();

function computePollIntervalMs(jobs: BackendJobItem[]): number {
  const hasRunning = jobs.some((j) => {
    const st = (j.status || "").toLowerCase();
    return st === "running" || st === "queued";
  });
  if (fastConsumers.size > 0 || hasRunning) return 2000;
  return 6000;
}

function reschedulePolling(get: () => JobStoreState) {
  if (pollTimer !== null) {
    window.clearInterval(pollTimer);
    pollTimer = null;
  }
  if (activeConsumers.size === 0) return;

  const intervalMs = computePollIntervalMs(get().jobs);
  pollTimer = window.setInterval(() => {
    void get().refreshJobs();
  }, intervalMs);
}

export const useJobStore = create<JobStoreState>((set, get) => ({
  jobs: [],
  loading: false,
  lastError: null,
  lastUpdatedAt: null,

  refreshJobs: async () => {
    // Prevent overlapping concurrent requests
    if (inFlightPromise) {
      return inFlightPromise;
    }

    inFlightPromise = (async () => {
      set({ loading: true });
      try {
        const list = await invoke<BackendJobItem[]>("job_list");
        const nextJobs = Array.isArray(list) ? list : [];
        const prevHadRunning = get().jobs.some((j) => {
          const st = (j.status || "").toLowerCase();
          return st === "running" || st === "queued";
        });
        const nextHasRunning = nextJobs.some((j) => {
          const st = (j.status || "").toLowerCase();
          return st === "running" || st === "queued";
        });

        set({
          jobs: nextJobs,
          loading: false,
          lastError: null,
          lastUpdatedAt: Date.now(),
        });

        if (prevHadRunning !== nextHasRunning && activeConsumers.size > 0) {
          reschedulePolling(get);
        }
      } catch (err) {
        set({
          loading: false,
          lastError: String(err),
        });
      } finally {
        inFlightPromise = null;
      }
    })();

    return inFlightPromise;
  },

  cancelJob: async (jobId: string) => {
    try {
      await invoke("job_cancel", { id: jobId });
      await get().refreshJobs();
    } catch (err) {
      set({ lastError: String(err) });
    }
  },

  registerPollingConsumer: (consumerId: string) => {
    const wasEmpty = activeConsumers.size === 0;
    activeConsumers.add(consumerId);
    if (wasEmpty) {
      void get().refreshJobs();
      reschedulePolling(get);
    }
    return () => {
      activeConsumers.delete(consumerId);
      fastConsumers.delete(consumerId);
      reschedulePolling(get);
    };
  },

  setFastPolling: (consumerId: string, fast: boolean) => {
    const had = fastConsumers.has(consumerId);
    if (fast && !had) {
      fastConsumers.add(consumerId);
      reschedulePolling(get);
    } else if (!fast && had) {
      fastConsumers.delete(consumerId);
      reschedulePolling(get);
    }
  },
}));
