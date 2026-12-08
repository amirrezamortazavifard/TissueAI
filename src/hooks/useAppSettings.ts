import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";

export interface AppSettings {
  theme: "dark" | "light" | "system";
  accent_color: string;
  font_size: string;
  language: "en" | "fa";
  execution_provider: "cpu" | "gpu";
  confidence_threshold: number;
  nms_threshold: number;
  default_models_dir: string;
  check_updates_on_startup: boolean;
  wsi_cache_size_mb: number;
  auto_save_interval_sec: number;
  default_um_per_px: number;
  reports_dir: string;
  auto_download_updates: boolean;
  update_channel: "stable" | "beta";
  skipped_update_version: string;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: "dark",
  accent_color: "cyan",
  font_size: "14px",
  language: "en",
  execution_provider: "cpu",
  confidence_threshold: 0.50,
  nms_threshold: 0.45,
  default_models_dir: "",
  check_updates_on_startup: true,
  wsi_cache_size_mb: 512,
  auto_save_interval_sec: 60,
  default_um_per_px: 0.5,
  reports_dir: "",
  auto_download_updates: true,
  update_channel: "stable",
  skipped_update_version: "",
};

const ACCENT_HEX_MAP: Record<string, { hex: string; hover: string; border: string; tint: string }> = {
  cyan: { hex: "#32D5E8", hover: "#52E0F2", border: "rgba(50, 213, 232, 0.35)", tint: "rgba(50, 213, 232, 0.12)" },
  blue: { hex: "#3B82F6", hover: "#60A5FA", border: "rgba(59, 130, 246, 0.38)", tint: "rgba(59, 130, 246, 0.14)" },
  emerald: { hex: "#10B981", hover: "#34D399", border: "rgba(16, 185, 129, 0.38)", tint: "rgba(16, 185, 129, 0.14)" },
  purple: { hex: "#8B5CF6", hover: "#A78BFA", border: "rgba(139, 92, 246, 0.38)", tint: "rgba(139, 92, 246, 0.14)" },
  pink: { hex: "#EC4899", hover: "#F472B6", border: "rgba(236, 72, 153, 0.38)", tint: "rgba(236, 72, 153, 0.14)" },
  orange: { hex: "#F97316", hover: "#FB923C", border: "rgba(249, 115, 22, 0.38)", tint: "rgba(249, 115, 22, 0.14)" },
  gray: { hex: "#6B7280", hover: "#9CA3AF", border: "rgba(107, 114, 128, 0.42)", tint: "rgba(107, 114, 128, 0.16)" },
};

function applyThemeToDOM(theme: "dark" | "light" | "system") {
  if (typeof document === "undefined") return;
  const isDark =
    theme === "dark" ||
    (theme === "system" &&
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);

  const root = document.documentElement;
  root.setAttribute("data-theme", isDark ? "dark" : "light");
  if (isDark) {
    root.classList.add("dark");
  } else {
    root.classList.remove("dark");
  }
}

export function applySettingsToDOM(settings: AppSettings) {
  if (typeof document === "undefined") return;
  applyThemeToDOM(settings.theme);

  const root = document.documentElement;
  const accent = ACCENT_HEX_MAP[settings.accent_color] || ACCENT_HEX_MAP.cyan;
  const targetProps = [root.style, document.body?.style].filter(Boolean) as CSSStyleDeclaration[];
  for (const style of targetProps) {
    style.setProperty("--color-primary", accent.hex);
    style.setProperty("--color-primary-hover", accent.hover);
    style.setProperty("--color-accent-cyan", accent.hex);
    style.setProperty("--color-focus", accent.hex);
    style.setProperty("--color-border-strong", accent.border);
    style.setProperty("--primary", accent.hex);
    style.setProperty("--accent", accent.hex);
    style.setProperty("--ring", accent.hex);
    style.setProperty("--secondary", accent.tint);
    style.setProperty("--sidebar-primary", accent.hex);
    style.setProperty("--sidebar-accent", accent.tint);
    style.setProperty("--sidebar-accent-foreground", accent.hex);
    style.setProperty("--sidebar-ring", accent.hex);
    style.setProperty("--border-3", accent.border);
  }

  if (settings.font_size) {
    root.style.fontSize = settings.font_size;
  }
  root.lang = settings.language || "en";
}

interface AppSettingsStore {
  settings: AppSettings;
  isLoading: boolean;
  isSaving: boolean;
  loadSettings: () => Promise<AppSettings>;
  updateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void;
  saveSettings: (override?: Partial<AppSettings>) => Promise<boolean>;
}

export const useAppSettings = create<AppSettingsStore>((set, get) => {
  const initialSettings = (() => {
    try {
      const cached = localStorage.getItem("tissueai_settings");
      if (cached) return { ...DEFAULT_APP_SETTINGS, ...JSON.parse(cached) };
    } catch {}
    return DEFAULT_APP_SETTINGS;
  })();
  applySettingsToDOM(initialSettings);

  return {
    settings: initialSettings,
    isLoading: false,
    isSaving: false,

    loadSettings: async () => {
      set({ isLoading: true });
      try {
        const remote = await invoke<AppSettings>("app_settings_get");
        if (remote) {
          const merged = { ...DEFAULT_APP_SETTINGS, ...remote };
          localStorage.setItem("tissueai_settings", JSON.stringify(merged));
          applySettingsToDOM(merged);
          set({ settings: merged, isLoading: false });
          return merged;
        }
      } catch (e) {
        console.warn("[TissueAI] Could not load backend app_settings, using cache:", e);
      }
      set({ isLoading: false });
      return get().settings;
    },

    updateSetting: (key, value) => {
      const next = { ...get().settings, [key]: value };
      if (key === "theme" || key === "accent_color" || key === "font_size" || key === "language") {
        applySettingsToDOM(next);
      }
      set({ settings: next });
    },

    saveSettings: async (override) => {
      set({ isSaving: true });
      const target = { ...get().settings, ...(override || {}) };
      try {
        await invoke("app_settings_set", { settings: target });
        localStorage.setItem("tissueai_settings", JSON.stringify(target));
        applySettingsToDOM(target);
        window.dispatchEvent(new CustomEvent("app:settings-updated", { detail: target }));
        set({ settings: target, isSaving: false });
        return true;
      } catch (e) {
        console.error("[TissueAI] Failed to save app_settings to backend:", e);
        localStorage.setItem("tissueai_settings", JSON.stringify(target));
        applySettingsToDOM(target);
        window.dispatchEvent(new CustomEvent("app:settings-updated", { detail: target }));
        set({ settings: target, isSaving: false });
        return false;
      }
    },
  };
});
