import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { AppEvent, events } from "@/lib/app-events";
import { flushWorkspaceSession } from "@/lib/workspaceSession";
import { useAppSettings } from "./useAppSettings";

const RELEASES_PAGE_URL = "https://github.com/amirrezamortazavifard/TissueAI/releases";
const REMIND_LATER_KEY = "tissueai_updater_remind_later_version";

export type UpdaterPhase =
  | "idle"
  | "checking"
  | "available"
  | "up_to_date"
  | "downloading"
  | "paused"
  | "verifying"
  | "ready_to_install"
  | "installing"
  | "error";

export interface UpdaterReleaseInfo {
  version: string;
  tag_name: string;
  name: string;
  published_at: string;
  notes: string;
  html_url: string;
  asset_name: string;
  asset_size: number;
  asset_digest?: string | null;
  checksum_url?: string | null;
  download_url: string;
  is_prerelease: boolean;
  platform_label: string;
}

export interface UpdaterErrorInfo {
  code: string;
  message: string;
  hint: string;
  retryable: boolean;
  fallback_url?: string | null;
}

export interface UpdaterSnapshot {
  phase: UpdaterPhase;
  channel: string;
  current_version: string;
  latest_release: UpdaterReleaseInfo | null;
  downloaded_bytes: number;
  total_bytes: number;
  percentage: number;
  speed_bps: number;
  eta_seconds: number | null;
  downloaded_file_path: string | null;
  verified_sha256: string | null;
  last_checked_at: string | null;
  error: UpdaterErrorInfo | null;
}

export interface UpdateInfo {
  version: string;
  notes?: string;
  pub_date?: string;
  downloadUrl?: string;
}

export interface UpdateState {
  isUpdateAvailable: boolean;
  updateInfo: UpdateInfo | null;
  isDownloading: boolean;
  downloadProgress: number;
  downloadedBytes: number;
  totalBytes: number;
  remindMeLater: boolean;
}

const DEFAULT_SNAPSHOT: UpdaterSnapshot = {
  phase: "idle",
  channel: "stable",
  current_version: "2.0.0",
  latest_release: null,
  downloaded_bytes: 0,
  total_bytes: 0,
  percentage: 0,
  speed_bps: 0,
  eta_seconds: null,
  downloaded_file_path: null,
  verified_sha256: null,
  last_checked_at: null,
  error: null,
};

interface AppUpdaterStore {
  snapshot: UpdaterSnapshot;
  dialogOpen: boolean;
  remindLaterVersion: string;
  listenerInitialized: boolean;
  openDialog: () => void;
  closeDialog: () => void;
  setSnapshot: (snap: UpdaterSnapshot) => void;
  initUpdaterListener: () => () => void;
  checkForUpdate: (force?: boolean) => Promise<boolean>;
  downloadUpdate: () => Promise<void>;
  pauseDownload: () => Promise<void>;
  cancelDownload: () => Promise<void>;
  installAndRelaunch: () => Promise<void>;
  skipVersion: (version?: string) => Promise<void>;
  remindMeLater: () => void;
  openReleasePage: () => Promise<void>;
  openInstallerFolder: () => Promise<void>;
}

let prevEmittedPhase: UpdaterPhase = "idle";

export const useAppUpdaterStore = create<AppUpdaterStore>((set, get) => ({
  snapshot: DEFAULT_SNAPSHOT,
  dialogOpen: false,
  remindLaterVersion:
    (typeof localStorage !== "undefined" && localStorage.getItem(REMIND_LATER_KEY)) || "",
  listenerInitialized: false,

  openDialog: () => set({ dialogOpen: true }),
  closeDialog: () => set({ dialogOpen: false }),

  setSnapshot: (snap) => {
    set({ snapshot: snap });

    // Emit legacy AppEvent bridges for DownloadManagement popover compatibility
    if (snap.phase === "downloading") {
      events.emit(AppEvent.onAppUpdateDownloadUpdate, {
        progress: (snap.percentage || 0) / 100,
        downloadedBytes: snap.downloaded_bytes,
        totalBytes: snap.total_bytes,
      });
    } else if (snap.phase === "ready_to_install" && prevEmittedPhase !== "ready_to_install") {
      events.emit(AppEvent.onAppUpdateDownloadSuccess, snap);
    } else if (snap.phase === "error" && prevEmittedPhase === "downloading") {
      events.emit(AppEvent.onAppUpdateDownloadError, snap.error);
    }
    prevEmittedPhase = snap.phase;
  },

  initUpdaterListener: () => {
    if (get().listenerInitialized) {
      return () => {};
    }
    set({ listenerInitialized: true });

    let unlisten: (() => void) | null = null;
    let mounted = true;

    invoke<UpdaterSnapshot>("updater_get_state")
      .then((snap) => {
        if (mounted && snap) {
          get().setSnapshot(snap);
        }
      })
      .catch(() => {});

    listen<UpdaterSnapshot>("app-updater:state", (ev) => {
      if (mounted && ev.payload) {
        get().setSnapshot(ev.payload);
      }
    })
      .then((fn) => {
        if (mounted) unlisten = fn;
        else fn();
      })
      .catch(() => {});

    return () => {
      mounted = false;
      if (unlisten) unlisten();
      set({ listenerInitialized: false });
    };
  },

  checkForUpdate: async (force = false) => {
    const settingsStore = useAppSettings.getState();
    const channel = settingsStore.settings.update_channel || "stable";
    if (force && typeof localStorage !== "undefined") {
      localStorage.removeItem(REMIND_LATER_KEY);
      set({ remindLaterVersion: "" });
      if (settingsStore.settings.skipped_update_version) {
        await settingsStore.saveSettings({ skipped_update_version: "" });
      }
    }

    try {
      const snap = await invoke<UpdaterSnapshot>("updater_check", {
        channel,
        force,
      });
      get().setSnapshot(snap);

      const rel = snap.latest_release;
      const isNew =
        Boolean(rel) &&
        (snap.phase === "available" ||
          snap.phase === "ready_to_install" ||
          snap.phase === "downloading" ||
          snap.phase === "paused");

      // Telegram Desktop behavior: auto-download quietly in background when enabled
      const freshSettings = useAppSettings.getState().settings;
      if (
        snap.phase === "available" &&
        rel &&
        freshSettings.auto_download_updates &&
        rel.version !== freshSettings.skipped_update_version &&
        !force
      ) {
        await invoke("updater_download").catch(() => {});
      }

      return isNew;
    } catch (e) {
      const fallbackErr: UpdaterSnapshot = {
        ...get().snapshot,
        phase: "error",
        error: {
          code: "unknown",
          message: e instanceof Error ? e.message : String(e),
          hint: "Try again or check GitHub Releases in your browser.",
          retryable: true,
          fallback_url: RELEASES_PAGE_URL,
        },
      };
      get().setSnapshot(fallbackErr);
      return false;
    }
  },

  downloadUpdate: async () => {
    try {
      await invoke("updater_download");
    } catch (e) {
      const snap = get().snapshot;
      get().setSnapshot({
        ...snap,
        phase: "error",
        error: {
          code: "network",
          message: e instanceof Error ? e.message : String(e),
          hint: "Check your connection and click Retry.",
          retryable: true,
          fallback_url: snap.latest_release?.html_url || RELEASES_PAGE_URL,
        },
      });
    }
  },

  pauseDownload: async () => {
    await invoke("updater_pause").catch(() => {});
  },

  cancelDownload: async () => {
    await invoke("updater_cancel").catch(() => {});
  },

  installAndRelaunch: async () => {
    // Preserve full Hot Exit session & any open project before restarting
    await flushWorkspaceSession().catch(() => {});
    await invoke("project_save").catch(() => {});
    await invoke("updater_install_and_relaunch");
  },

  skipVersion: async (version) => {
    const targetVer = version || get().snapshot.latest_release?.version || "";
    if (targetVer) {
      await useAppSettings.getState().saveSettings({ skipped_update_version: targetVer });
    }
    set({ dialogOpen: false });
  },

  remindMeLater: () => {
    const ver = get().snapshot.latest_release?.version || "";
    if (ver && typeof localStorage !== "undefined") {
      localStorage.setItem(REMIND_LATER_KEY, ver);
    }
    set({ remindLaterVersion: ver, dialogOpen: false });
  },

  openReleasePage: async () => {
    const url =
      get().snapshot.error?.fallback_url ||
      get().snapshot.latest_release?.html_url ||
      RELEASES_PAGE_URL;
    await openUrl(url).catch(() => window.open(url, "_blank"));
  },

  openInstallerFolder: async () => {
    await invoke("updater_open_installer_folder").catch(() => {});
  },
}));

export function formatBytesCompact(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatSpeedCompact(bps: number): string {
  if (!bps || bps <= 0) return "";
  return `${formatBytesCompact(bps)}/s`;
}

export function formatEtaCompact(sec: number | null): string {
  if (sec === null || sec < 0 || !Number.isFinite(sec)) return "";
  if (sec < 60) return `${sec}s left`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s left`;
}

/**
 * Compatibility & convenience hook used across Sidebar, Header, Settings, About, and DownloadManagement.
 */
export const useAppUpdater = () => {
  const store = useAppUpdaterStore();
  const snap = store.snapshot;
  const rel = snap.latest_release;

  const isUpdateAvailable =
    Boolean(rel) &&
    (snap.phase === "available" ||
      snap.phase === "downloading" ||
      snap.phase === "paused" ||
      snap.phase === "verifying" ||
      snap.phase === "ready_to_install" ||
      snap.phase === "installing");

  const updateState: UpdateState = {
    isUpdateAvailable,
    updateInfo: rel
      ? {
          version: rel.version,
          notes: rel.notes,
          pub_date: rel.published_at,
          downloadUrl: rel.html_url,
        }
      : null,
    isDownloading: snap.phase === "downloading" || snap.phase === "verifying",
    downloadProgress: (snap.percentage || 0) / 100,
    downloadedBytes: snap.downloaded_bytes,
    totalBytes: snap.total_bytes || rel?.asset_size || 0,
    remindMeLater: Boolean(rel && store.remindLaterVersion === rel.version),
  };

  return {
    ...store,
    updateState,
  };
};
