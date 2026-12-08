import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { Link } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { getVersion, getTauriVersion } from "@tauri-apps/api/app";
import { open, save } from "@tauri-apps/plugin-dialog";
import { openPath } from "@tauri-apps/plugin-opener";
import {
  Palette,
  Cpu,
  Gauge,
  Save,
  Moon,
  Sun,
  Laptop,
  FolderOpen,
  RotateCcw,
  ShieldCheck,
  Zap,
  HardDrive,
  BrainCircuit,
  Puzzle,
  ExternalLink,
  Bot,
  Activity,
  Layers,
  Sliders,
  Search,
  RefreshCw,
  Trash2,
  Download,
  Upload,
  Copy,
  CheckCircle2,
  AlertTriangle,
  Ruler,
  FileSpreadsheet,
  X,
  Undo2,
  Server,
} from "lucide-react";
import { useAppSettings, DEFAULT_APP_SETTINGS, AppSettings } from "../../hooks/useAppSettings";
import { useAppUpdaterStore, formatBytesCompact } from "../../hooks/useAppUpdater";
import { useNotification } from "../../contexts/NotificationContext";
import { NotificationPositionSwitcher } from "../../containers/NotificationPositionSwitcher";
import { getSessionValue, setSessionValue } from "../../lib/workspaceSession";

const tabs = [
  { id: "appearance", label: "Appearance & UI", icon: Palette },
  { id: "detection", label: "Vision AI & Models", icon: Cpu },
  { id: "llm", label: "LLM & Providers", icon: Bot },
  { id: "mcp", label: "MCP Tools", icon: Puzzle },
  { id: "hardware", label: "Hardware & WSI", icon: Activity },
  { id: "diagnostics", label: "System Diagnostics", icon: ShieldCheck },
] as const;

type TabId = (typeof tabs)[number]["id"];

const SEARCH_INDEX: Array<{ label: string; keywords: string; tab: TabId }> = [
  { label: "Theme Mode (Dark / Light / System)", keywords: "theme dark light system mode", tab: "appearance" },
  { label: "Accent Color", keywords: "accent color cyan blue emerald purple pink orange", tab: "appearance" },
  { label: "Base Font Size", keywords: "font size text scale zoom", tab: "appearance" },
  { label: "Interface Language (EN / FA)", keywords: "language persian english farsi", tab: "appearance" },
  { label: "Notification Position", keywords: "notification toast position corner placement", tab: "appearance" },
  { label: "ONNX Execution Provider (CPU / GPU)", keywords: "onnx gpu directml cpu execution provider", tab: "detection" },
  { label: "Default Confidence & NMS Thresholds", keywords: "confidence nms iou threshold detection", tab: "detection" },
  { label: "Default Slide Calibration (µm/px)", keywords: "calibration micron pixel um scale bar morphometry", tab: "detection" },
  { label: "ONNX Models & Reports Directories", keywords: "models folder directory onnx reports export", tab: "detection" },
  { label: "Cloud API Providers & Keys", keywords: "openai gemini anthropic api key provider llm", tab: "llm" },
  { label: "Local llama.cpp & Open WebUI Runtime", keywords: "local llm server llama python open webui", tab: "llm" },
  { label: "Connected MCP Servers", keywords: "mcp model context protocol tools servers", tab: "mcp" },
  { label: "WSI Pyramidal Tile Cache & Hit Rate", keywords: "wsi cache tile ram memory clear", tab: "hardware" },
  { label: "Project Auto-Save Interval", keywords: "autosave interval save project", tab: "hardware" },
  { label: "Software Updates, Auto-Download & Release Channel", keywords: "updates startup auto download channel beta stable version", tab: "hardware" },
  { label: "Health Checks, Import/Export & Factory Reset", keywords: "diagnostics keyring health export import reset bundle", tab: "diagnostics" },
];

const ACCENT_COLORS = [
  { name: "Cyan", value: "cyan", hex: "#32D5E8" },
  { name: "Blue", value: "blue", hex: "#3B82F6" },
  { name: "Emerald", value: "emerald", hex: "#10B981" },
  { name: "Purple", value: "purple", hex: "#8B5CF6" },
  { name: "Pink", value: "pink", hex: "#EC4899" },
  { name: "Orange", value: "orange", hex: "#F97316" },
  { name: "Gray", value: "gray", hex: "#6B7280" },
];

interface OnnxModelEntry {
  name: string;
  path: string;
  size_bytes: number;
}

interface DiagnosticsSummary {
  os: string;
  arch: string;
  app_version: string;
  settings_path: string;
  settings_exists: boolean;
  llm_config_path: string;
  llm_config_exists: boolean;
  models_dir: string;
  models_dir_exists: boolean;
  reports_dir: string;
  onnx_models: OnnxModelEntry[];
  keyring_available: boolean;
}

interface TileCacheStats {
  current_bytes: number;
  max_bytes: number;
  entry_count: number;
  hit_count: number;
  miss_count: number;
}

interface McpSummary {
  name: string;
  transport: string;
  status: string;
  enabled: boolean;
  tool_count: number;
}

interface ApiProviderItem {
  id: string;
  name: string;
  provider_id: string;
  api_key: string;
  selected_model: string;
}

function formatBytes(bytes: number): string {
  if (!bytes) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      className="toggle-track"
      data-state={checked ? "on" : "off"}
      onClick={() => onChange(!checked)}
    >
      <div className="toggle-thumb" />
    </button>
  );
}

interface SettingsSessionState {
  activeTab: TabId;
  searchQuery: string;
  isDirty: boolean;
  draftSettings?: AppSettings;
}

export default function Settings() {
  const { settings, updateSetting, saveSettings, loadSettings, isSaving } = useAppSettings();
  const {
    snapshot: updaterSnap,
    checkForUpdate,
    openDialog: openUpdateDialog,
    installAndRelaunch,
  } = useAppUpdaterStore();
  const initialSession = useRef(
    getSessionValue<Partial<SettingsSessionState>>("page:settings", {})
  ).current;
  const [activeTab, setActiveTab] = useState<TabId>(
    () => initialSession.activeTab ?? "appearance"
  );
  const [searchQuery, setSearchQuery] = useState<string>(
    () => initialSession.searchQuery ?? ""
  );
  const [savedToast, setSavedToast] = useState(false);
  const [savedSnapshot, setSavedSnapshot] = useState<string>(() => JSON.stringify(settings));
  const [showResetModal, setShowResetModal] = useState(false);

  // Live telemetry & diagnostics state
  const [diagnostics, setDiagnostics] = useState<DiagnosticsSummary | null>(null);
  const [cacheStats, setCacheStats] = useState<TileCacheStats | null>(null);
  const [systemInfo, setSystemInfo] = useState<{ cpu_name?: string; total_ram_mb?: number; gpus?: Array<{ name: string; vram_mb: number }>; recommended_backend?: string } | null>(null);
  const [apiProviders, setApiProviders] = useState<ApiProviderItem[]>([]);
  const [mcpServers, setMcpServers] = useState<McpSummary[]>([]);
  const [localServerStatus, setLocalServerStatus] = useState<{ type?: string; port?: number }>({ type: "stopped" });
  const [appVersion, setAppVersion] = useState("1.0.0");
  const [tauriVersion, setTauriVersion] = useState("2.x");
  const [refreshing, setRefreshing] = useState(false);
  const notif = useNotification();

  const refreshTelemetry = useCallback(async () => {
    setRefreshing(true);
    try {
      const [diag, cache, sys, provCfg, mcp, srv, av, tv] = await Promise.all([
        invoke<DiagnosticsSummary>("app_get_diagnostics").catch(() => null),
        invoke<TileCacheStats>("wsi_get_cache_stats").catch(() => null),
        invoke<any>("llm_get_system_info").catch(() => null),
        invoke<{ providers?: ApiProviderItem[] }>("llm_get_api_providers").catch(() => ({ providers: [] })),
        invoke<McpSummary[]>("mcp_get_server_summaries").catch(() => []),
        invoke<{ type?: string; port?: number }>("llm_get_server_status").catch(() => ({ type: "stopped" })),
        getVersion().catch(() => "1.0.0"),
        getTauriVersion().catch(() => "2.x"),
      ]);
      if (diag) setDiagnostics(diag);
      if (cache) setCacheStats(cache);
      if (sys) setSystemInfo(sys);
      setApiProviders(provCfg?.providers ?? []);
      setMcpServers(Array.isArray(mcp) ? mcp : []);
      setLocalServerStatus(srv || { type: "stopped" });
      setAppVersion(av);
      setTauriVersion(tv);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadSettings().then((loaded) => {
      setSavedSnapshot(JSON.stringify(loaded));
      if (initialSession.isDirty && initialSession.draftSettings) {
        useAppSettings.setState({ settings: initialSession.draftSettings });
      } else if (!loaded.default_models_dir) {
        invoke<string>("get_models_directory")
          .then((dir) => {
            if (dir) updateSetting("default_models_dir", dir);
          })
          .catch(() => {});
      }
    });
    refreshTelemetry();
  }, [loadSettings, updateSetting, refreshTelemetry]);

  const isDirty = useMemo(() => JSON.stringify(settings) !== savedSnapshot, [settings, savedSnapshot]);

  useEffect(() => {
    setSessionValue<SettingsSessionState>("page:settings", {
      activeTab,
      searchQuery,
      isDirty,
      draftSettings: isDirty ? settings : undefined,
    });
  }, [activeTab, searchQuery, isDirty, settings]);

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return SEARCH_INDEX.filter(
      (item) => item.label.toLowerCase().includes(q) || item.keywords.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const webgl2Supported = useMemo(() => {
    try {
      const canvas = document.createElement("canvas");
      return Boolean(canvas.getContext("webgl2"));
    } catch {
      return false;
    }
  }, []);

  const handleSave = async () => {
    const ok = await saveSettings();
    if (ok) {
      setSavedSnapshot(JSON.stringify(useAppSettings.getState().settings));
      setSavedToast(true);
      notif.success("Settings saved and synced across all TissueAI modules.");
      refreshTelemetry();
      setTimeout(() => setSavedToast(false), 2500);
    } else {
      notif.error("Failed to persist settings to backend.");
    }
  };

  const handleDiscard = () => {
    try {
      const prev = JSON.parse(savedSnapshot) as AppSettings;
      (Object.keys(prev) as Array<keyof AppSettings>).forEach((k) => {
        updateSetting(k, prev[k]);
      });
      notif.info("Reverted unsaved changes.");
    } catch {}
  };

  const handlePickDirectory = async (target: "default_models_dir" | "reports_dir", title: string) => {
    try {
      const selected = await open({ directory: true, multiple: false, title });
      if (selected && typeof selected === "string") {
        updateSetting(target, selected);
        notif.info(`Updated path: ${selected}. Click Save Settings to persist.`);
      }
    } catch (e) {
      notif.error(`Error opening folder picker: ${e}`);
    }
  };

  const handleOpenFolder = async (path: string) => {
    if (!path) return;
    try {
      await openPath(path);
    } catch (e) {
      notif.error(`Could not open folder: ${String(e)}`);
    }
  };

  const handleClearWsiCache = async () => {
    try {
      const next = await invoke<TileCacheStats>("wsi_clear_cache");
      setCacheStats(next);
      notif.success("Cleared WSI pyramidal tile cache.");
    } catch (e) {
      notif.error(`Failed to clear WSI cache: ${String(e)}`);
    }
  };

  const handleExportSettings = async () => {
    try {
      const outPath = await save({
        filters: [{ name: "TissueAI Settings JSON", extensions: ["json"] }],
        defaultPath: "tissueai_settings_backup.json",
      });
      if (!outPath) return;
      await invoke("write_text_file", {
        path: outPath,
        content: JSON.stringify(settings, null, 2),
      });
      notif.success("Exported settings backup JSON.");
    } catch (e) {
      notif.error(`Export failed: ${String(e)}`);
    }
  };

  const handleImportSettings = async () => {
    try {
      const selected = await open({
        filters: [{ name: "JSON Settings", extensions: ["json"] }],
        multiple: false,
        title: "Import TissueAI Settings JSON",
      });
      if (!selected || typeof selected !== "string") return;
      const bytes = await invoke<number[]>("read_file_bytes", { path: selected });
      const text = new TextDecoder().decode(new Uint8Array(bytes));
      const parsed = JSON.parse(text) as Partial<AppSettings>;
      const merged: AppSettings = { ...DEFAULT_APP_SETTINGS, ...settings, ...parsed };
      const ok = await saveSettings(merged);
      if (ok) {
        setSavedSnapshot(JSON.stringify(merged));
        notif.success("Imported and applied settings successfully.");
        refreshTelemetry();
      }
    } catch (e) {
      notif.error(`Import failed: ${String(e)}`);
    }
  };

  const handleCopyDiagnosticBundle = async () => {
    const bundle = {
      app_version: appVersion,
      tauri_version: tauriVersion,
      settings: { ...settings },
      diagnostics,
      wsi_cache: cacheStats,
      system: systemInfo,
      providers_configured: apiProviders.filter((p) => Boolean(p.api_key)).map((p) => p.name),
      mcp_servers: mcpServers,
      webgl2: webgl2Supported,
      captured_at: new Date().toISOString(),
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(bundle, null, 2));
      notif.success("Diagnostic bundle copied to clipboard.");
    } catch {
      notif.error("Failed to copy diagnostic bundle.");
    }
  };

  const handleConfirmReset = async () => {
    setShowResetModal(false);
    const defaultDir = await invoke<string>("get_models_directory").catch(() => "");
    const resetTarget: AppSettings = {
      ...DEFAULT_APP_SETTINGS,
      default_models_dir: defaultDir || diagnostics?.models_dir || "",
      reports_dir: diagnostics?.reports_dir || "",
    };
    await saveSettings(resetTarget);
    setSavedSnapshot(JSON.stringify(resetTarget));
    refreshTelemetry();
    notif.info("Settings have been reset to factory defaults.");
  };

  const configuredProviders = apiProviders.filter((p) => Boolean(p.api_key));
  const onnxModels = diagnostics?.onnx_models ?? [];
  const totalCacheHits = (cacheStats?.hit_count ?? 0) + (cacheStats?.miss_count ?? 0);
  const cacheHitRate = totalCacheHits > 0 ? Math.round(((cacheStats?.hit_count ?? 0) / totalCacheHits) * 100) : 0;

  return (
    <div className="flex-1 overflow-y-auto relative page-enter bg-[#0B1220]/40">
      <div className="max-w-[920px] mx-auto px-6 py-8 space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
          <div>
            <div className="flex items-center gap-2">
              <span className="badge badge-blue text-[10px] font-mono uppercase tracking-wider">
                System Hub
              </span>
              <span className="text-[11px] text-[#8998AE] font-mono">v{appVersion}</span>
              {isDirty && (
                <span className="badge badge-yellow text-[10px] font-mono">Unsaved changes</span>
              )}
            </div>
            <h1 style={{ color: "var(--text-1)" }} className="text-[26px] font-bold leading-tight tracking-tight mt-1">
              Unified Settings & Diagnostics
            </h1>
            <p style={{ color: "var(--text-3)" }} className="text-[13px] mt-1">
              Workstation appearance, inference thresholds, WSI cache telemetry, AI runtimes, and system health
            </p>
          </div>
          <div className="flex items-center gap-2">
            {isDirty && (
              <button
                onClick={handleDiscard}
                className="btn-glass flex items-center gap-1.5 text-xs py-2 px-3 text-white/75 hover:text-white"
              >
                <Undo2 size={14} />
                Discard
              </button>
            )}
            <button
              onClick={handleSave}
              disabled={isSaving}
              className="btn-accent flex items-center gap-2 text-[13px] py-2 px-4 shadow-lg shadow-[#32D5E8]/10"
            >
              <Save size={15} />
              {savedToast ? "Saved!" : isSaving ? "Saving..." : isDirty ? "Save Changes" : "Save Settings"}
            </button>
          </div>
        </div>

        {/* Search Settings */}
        <div className="relative">
          <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.08] focus-within:border-[#32D5E8]/40 transition-colors">
            <Search size={14} className="text-[#8998AE]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search settings (e.g. GPU, accent, cache, ONNX, calibration, keyring)..."
              className="flex-1 bg-transparent text-xs text-white placeholder:text-white/35 outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="text-white/40 hover:text-white"
                title="Clear search"
              >
                <X size={13} />
              </button>
            )}
          </div>
          {searchMatches.length > 0 && (
            <div className="mt-2 p-2 rounded-xl bg-[#101827]/95 border border-white/[0.1] flex flex-wrap gap-1.5">
              {searchMatches.map((m) => (
                <button
                  key={m.label}
                  onClick={() => {
                    setActiveTab(m.tab);
                    setSearchQuery("");
                  }}
                  className="px-2.5 py-1 rounded-lg text-[11px] bg-white/[0.04] hover:bg-[#32D5E8]/15 hover:text-[#32D5E8] text-white/80 border border-white/[0.06] transition-colors flex items-center gap-1.5"
                >
                  <span>{m.label}</span>
                  <span className="text-[9px] uppercase font-mono text-white/40">[{m.tab}]</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center gap-1.5 p-1 bg-white/[0.03] border border-white/[0.06] rounded-xl overflow-x-auto scrollbar-none">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-all duration-200 ${
                activeTab === id
                  ? "bg-[#32D5E8]/15 text-[#32D5E8] border border-[#32D5E8]/30 shadow-sm"
                  : "text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.04]"
              }`}
            >
              <Icon size={14} />
              {label}
            </button>
          ))}
        </div>

        {/* Tab Content */}
        <div className="space-y-4">
          {/* ═══ 1. APPEARANCE & UI ═══ */}
          {activeTab === "appearance" && (
            <div className="space-y-4 animate-fade-in">
              <div className="glass-card-static p-5">
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-[#5BA8F5]/10 text-[#5BA8F5]">
                      <Palette size={18} />
                    </div>
                    <div>
                      <p style={{ color: "var(--text-1)" }} className="text-[14px] font-semibold">Theme Mode</p>
                      <p style={{ color: "var(--text-4)" }} className="text-[12px] mt-0.5">Application visual palette</p>
                    </div>
                  </div>
                  <div className="tab-bar">
                    <button
                      onClick={() => updateSetting("theme", "dark")}
                      className={`tab-item flex items-center gap-1.5 ${settings.theme === "dark" ? "active" : ""}`}
                    >
                      <Moon size={13} />
                      Dark
                    </button>
                    <button
                      onClick={() => updateSetting("theme", "light")}
                      className={`tab-item flex items-center gap-1.5 ${settings.theme === "light" ? "active" : ""}`}
                    >
                      <Sun size={13} />
                      Light
                    </button>
                    <button
                      onClick={() => updateSetting("theme", "system")}
                      className={`tab-item flex items-center gap-1.5 ${settings.theme === "system" ? "active" : ""}`}
                    >
                      <Laptop size={13} />
                      System
                    </button>
                  </div>
                </div>
              </div>

              <div className="glass-card-static p-5">
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-[#32D5E8]/10 text-[#32D5E8]">
                      <Sliders size={18} />
                    </div>
                    <div>
                      <p style={{ color: "var(--text-1)" }} className="text-[14px] font-semibold">Accent Color</p>
                      <p style={{ color: "var(--text-4)" }} className="text-[12px] mt-0.5">Live CSS primary highlight applied across UI</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {ACCENT_COLORS.map((col) => (
                      <button
                        key={col.value}
                        onClick={() => updateSetting("accent_color", col.value)}
                        className={`w-7 h-7 rounded-full flex items-center justify-center transition-all ${
                          settings.accent_color === col.value
                            ? "ring-2 ring-white ring-offset-2 ring-offset-[#0B1220] scale-110"
                            : "opacity-70 hover:opacity-100"
                        }`}
                        style={{ backgroundColor: col.hex }}
                        title={col.name}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="glass-card-static p-5">
                  <p style={{ color: "var(--text-1)" }} className="text-[13px] font-semibold mb-1">Base Font Size</p>
                  <p style={{ color: "var(--text-4)" }} className="text-[11px] mb-3">Adjust root interface typography scale</p>
                  <div className="flex gap-2">
                    {["13px", "14px", "15px", "16px"].map((sz) => (
                      <button
                        key={sz}
                        onClick={() => updateSetting("font_size", sz)}
                        className={`flex-1 py-1.5 rounded-lg text-xs font-mono border transition-all ${
                          settings.font_size === sz
                            ? "border-[#32D5E8] bg-[#32D5E8]/10 text-[#32D5E8] font-bold"
                            : "border-white/10 text-white/60 hover:border-white/20"
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="glass-card-static p-5">
                  <p style={{ color: "var(--text-1)" }} className="text-[13px] font-semibold mb-1">Interface Language</p>
                  <p style={{ color: "var(--text-4)" }} className="text-[11px] mb-3">Synced across Help, About & UI strings</p>
                  <div className="flex gap-2">
                    <button
                      onClick={() => updateSetting("language", "en")}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                        settings.language === "en"
                          ? "border-[#32D5E8] bg-[#32D5E8]/10 text-[#32D5E8] font-bold"
                          : "border-white/10 text-white/60 hover:border-white/20"
                      }`}
                    >
                      English (US)
                    </button>
                    <button
                      onClick={() => updateSetting("language", "fa")}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                        settings.language === "fa"
                          ? "border-[#32D5E8] bg-[#32D5E8]/10 text-[#32D5E8] font-bold"
                          : "border-white/10 text-white/60 hover:border-white/20"
                      }`}
                    >
                      فارسی (Persian)
                    </button>
                  </div>
                </div>
              </div>

              <div className="glass-card-static p-5">
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <div>
                    <p style={{ color: "var(--text-1)" }} className="text-[13px] font-semibold">
                      Notification Position
                    </p>
                    <p style={{ color: "var(--text-4)" }} className="text-[11px] mt-0.5">
                      Corner where toast notifications appear across all modules
                    </p>
                  </div>
                  <div className="w-44">
                    <NotificationPositionSwitcher />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ═══ 2. VISION AI & DETECTION ═══ */}
          {activeTab === "detection" && (
            <div className="space-y-4 animate-fade-in">
              <div className="glass-card-static p-5">
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-[#22c55e]/10 text-[#22c55e]">
                      <Zap size={18} />
                    </div>
                    <div>
                      <p style={{ color: "var(--text-1)" }} className="text-[14px] font-semibold">
                        ONNX Runtime Execution Provider
                      </p>
                      <p style={{ color: "var(--text-4)" }} className="text-[12px] mt-0.5">
                        Synced across Detection, Multi-Slide & Pathology ONNX Manager
                      </p>
                    </div>
                  </div>
                  <div className="tab-bar">
                    <button
                      onClick={() => updateSetting("execution_provider", "cpu")}
                      className={`tab-item flex items-center gap-1.5 ${
                        settings.execution_provider === "cpu" ? "active" : ""
                      }`}
                    >
                      <Cpu size={13} />
                      CPU (Universal)
                    </button>
                    <button
                      onClick={() => updateSetting("execution_provider", "gpu")}
                      className={`tab-item flex items-center gap-1.5 ${
                        settings.execution_provider === "gpu" ? "active" : ""
                      }`}
                    >
                      <Zap size={13} />
                      GPU / DirectML
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="glass-card-static p-5">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2.5">
                      <Gauge size={16} className="text-[#F59E0B]" />
                      <span className="text-[13px] font-semibold text-white">Default Confidence</span>
                    </div>
                    <span className="text-sm font-mono font-bold text-[#32D5E8]">
                      {Math.round((settings.confidence_threshold ?? 0.5) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={95}
                    value={Math.round((settings.confidence_threshold ?? 0.5) * 100)}
                    onChange={(e) => updateSetting("confidence_threshold", Number(e.target.value) / 100)}
                    className="w-full"
                  />
                  <p className="text-[11px] text-white/45 mt-2">Initial threshold for Detection & Batch tools</p>
                </div>

                <div className="glass-card-static p-5">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2.5">
                      <Layers size={16} className="text-[#8B5CF6]" />
                      <span className="text-[13px] font-semibold text-white">Default NMS IoU</span>
                    </div>
                    <span className="text-sm font-mono font-bold text-[#32D5E8]">
                      {Math.round((settings.nms_threshold ?? 0.45) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={90}
                    value={Math.round((settings.nms_threshold ?? 0.45) * 100)}
                    onChange={(e) => updateSetting("nms_threshold", Number(e.target.value) / 100)}
                    className="w-full"
                  />
                  <p className="text-[11px] text-white/45 mt-2">Overlap suppression threshold for overlapping cells</p>
                </div>
              </div>

              {/* Default Slide Calibration (µm/px) */}
              <div className="glass-card-static p-5">
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-[#06b6d4]/10 text-[#06b6d4]">
                      <Ruler size={18} />
                    </div>
                    <div>
                      <p className="text-[14px] font-semibold text-white">Default Slide Calibration (µm / px)</p>
                      <p className="text-[12px] text-white/50 mt-0.5">
                        Baseline spatial scale used when slide lacks embedded MPP metadata
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {[0.25, 0.5, 1.0].map((v) => (
                      <button
                        key={v}
                        onClick={() => updateSetting("default_um_per_px", v)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-mono border transition-all ${
                          Math.abs((settings.default_um_per_px ?? 0.5) - v) < 0.001
                            ? "border-[#32D5E8] bg-[#32D5E8]/10 text-[#32D5E8] font-bold"
                            : "border-white/10 text-white/60 hover:border-white/20"
                        }`}
                      >
                        {v} µm
                      </button>
                    ))}
                    <input
                      type="number"
                      step={0.01}
                      min={0.01}
                      max={50}
                      value={settings.default_um_per_px ?? 0.5}
                      onChange={(e) => {
                        const num = parseFloat(e.target.value);
                        if (!isNaN(num) && num > 0) updateSetting("default_um_per_px", num);
                      }}
                      className="glass-input w-20 text-xs font-mono text-center py-1.5"
                    />
                  </div>
                </div>
              </div>

              {/* ONNX Models Directory */}
              <div className="glass-card-static p-5 space-y-4">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-[#32D5E8]/10 text-[#32D5E8]">
                      <FolderOpen size={18} />
                    </div>
                    <div>
                      <p className="text-[14px] font-semibold text-white">ONNX Models Directory</p>
                      <p className="text-[12px] text-white/50 mt-0.5">Active path scanned for .onnx vision models</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => refreshTelemetry()}
                      className="btn-glass p-2 text-xs"
                      title="Rescan directory"
                    >
                      <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} />
                    </button>
                    <button
                      onClick={() => handleOpenFolder(settings.default_models_dir || diagnostics?.models_dir || "")}
                      className="btn-glass flex items-center gap-1.5 text-xs py-2 px-3"
                    >
                      <ExternalLink size={13} />
                      Open
                    </button>
                    <button
                      onClick={() => handlePickDirectory("default_models_dir", "Select ONNX Models Folder")}
                      className="btn-glass flex items-center gap-1.5 text-xs py-2 px-3 hover:border-[#32D5E8]/40"
                    >
                      <FolderOpen size={13} />
                      Browse
                    </button>
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-black/30 border border-white/5 font-mono text-xs text-white/75 truncate">
                  {settings.default_models_dir || diagnostics?.models_dir || "Loading models path..."}
                </div>

                <div className="pt-2 border-t border-white/5">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#8998AE]">
                      Detected ONNX Models ({onnxModels.length})
                    </span>
                    <Link to="/llm?tab=pathology" className="text-[11px] text-[#32D5E8] hover:underline flex items-center gap-1">
                      Inspect Weights & Classes &rarr;
                    </Link>
                  </div>
                  {onnxModels.length === 0 ? (
                    <p className="text-xs text-white/40 italic py-2">No .onnx models found in this folder.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-44 overflow-y-auto">
                      {onnxModels.map((m) => (
                        <div
                          key={m.path}
                          className="flex items-center justify-between p-2.5 rounded-lg bg-white/[0.02] border border-white/[0.04] text-xs font-mono"
                        >
                          <span className="text-[#E8EEF8] truncate">{m.name}</span>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[11px] text-white/45">{formatBytes(m.size_bytes)}</span>
                            <span className="badge badge-blue text-[9px]">ONNX</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Pathology Reports Export Directory */}
              <div className="glass-card-static p-5 space-y-3">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-[#10B981]/10 text-[#10B981]">
                      <FileSpreadsheet size={18} />
                    </div>
                    <div>
                      <p className="text-[14px] font-semibold text-white">Default Reports & Exports Directory</p>
                      <p className="text-[12px] text-white/50 mt-0.5">Preferred output location for CSV, OME-XML & Markdown reports</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleOpenFolder(settings.reports_dir || diagnostics?.reports_dir || "")}
                      className="btn-glass flex items-center gap-1.5 text-xs py-2 px-3"
                    >
                      <ExternalLink size={13} />
                      Open
                    </button>
                    <button
                      onClick={() => handlePickDirectory("reports_dir", "Select Reports Export Folder")}
                      className="btn-glass flex items-center gap-1.5 text-xs py-2 px-3"
                    >
                      <FolderOpen size={13} />
                      Browse
                    </button>
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-black/30 border border-white/5 font-mono text-xs text-white/75 truncate">
                  {settings.reports_dir || diagnostics?.reports_dir || "Default AppData/Roaming/TissueAI/reports"}
                </div>
              </div>
            </div>
          )}

          {/* ═══ 3. LLM & PROVIDERS (LIVE) ═══ */}
          {activeTab === "llm" && (
            <div className="space-y-4 animate-fade-in">
              <div className="glass-card-static p-5 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-3">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-[#8B5CF6]/10 text-[#8B5CF6]">
                      <Bot size={18} />
                    </div>
                    <div>
                      <p className="text-[14px] font-semibold text-white">
                        Cloud & Remote AI Providers ({configuredProviders.length} Keyed / {apiProviders.length} Total)
                      </p>
                      <p className="text-[12px] text-white/50 mt-0.5">
                        Manage API keys in OS Keyring, test endpoints, and sync remote models in the unified manager
                      </p>
                    </div>
                  </div>
                  <Link to="/llm?tab=remote" className="btn-accent flex items-center gap-2 text-xs py-2 px-3">
                    Manage All Providers &rarr;
                  </Link>
                </div>

                {apiProviders.length === 0 ? (
                  <p className="text-xs text-white/45 italic">
                    No remote providers registered yet. Add OpenAI, Google Gemini, Anthropic, or custom endpoints in Model Manager.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {apiProviders.slice(0, 6).map((p) => (
                      <Link
                        key={p.id}
                        to="/llm?tab=remote"
                        className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.06] hover:border-[#32D5E8]/35 transition-all flex items-center justify-between"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white truncate">{p.name}</p>
                          <p className="text-[10px] font-mono text-white/45 truncate mt-0.5">
                            {p.selected_model || p.provider_id}
                          </p>
                        </div>
                        <span className={`badge text-[9px] ${p.api_key ? "badge-green" : "badge-yellow"}`}>
                          {p.api_key ? "Key Stored" : "Needs Key"}
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>

              {/* Local Server Live Status */}
              <div className="glass-card-static p-5">
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-[#5BA8F5]/10 text-[#5BA8F5]">
                      <BrainCircuit size={18} />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-[14px] font-semibold text-white">Local llama.cpp Inference Engine</p>
                        <span className={`badge text-[9px] ${localServerStatus.type === "running" ? "badge-green" : "badge-gray"}`}>
                          {localServerStatus.type === "running"
                            ? `Running :${localServerStatus.port ?? 8080}`
                            : "Stopped"}
                        </span>
                      </div>
                      <p className="text-[12px] text-white/50 mt-0.5">
                        Configure GPU layer offloading, KV cache quantization, context size, and presets
                      </p>
                    </div>
                  </div>
                  <Link to="/llm?tab=local" className="btn-glass text-xs py-2 px-3 text-[#32D5E8]">
                    Configure Engine &rarr;
                  </Link>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="glass-card-static p-5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-[#F97316]/10 text-[#F97316]">
                      <HardDrive size={16} />
                    </div>
                    <div>
                      <p className="text-[13px] font-semibold text-white">Open WebUI & Python</p>
                      <p className="text-[11px] text-white/45">Embedded runtime & web UI installer</p>
                    </div>
                  </div>
                  <Link to="/llm/settings" className="btn-glass text-xs py-1.5 px-3 text-[#32D5E8]">
                    Open &rarr;
                  </Link>
                </div>

                <div className="glass-card-static p-5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-[#10B981]/10 text-[#10B981]">
                      <Activity size={16} />
                    </div>
                    <div>
                      <p className="text-[13px] font-semibold text-white">LAN & Usage Monitoring</p>
                      <p className="text-[11px] text-white/45">Sessions, tokens, activity & error logs</p>
                    </div>
                  </div>
                  <Link to="/llm/monitoring" className="btn-glass text-xs py-1.5 px-3 text-[#32D5E8]">
                    Monitor &rarr;
                  </Link>
                </div>
              </div>
            </div>
          )}

          {/* ═══ 4. MCP TOOLS (LIVE) ═══ */}
          {activeTab === "mcp" && (
            <div className="space-y-4 animate-fade-in">
              <div className="glass-card-static p-5 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-3">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-[#32D5E8]/10 text-[#32D5E8]">
                      <Puzzle size={18} />
                    </div>
                    <div>
                      <p className="text-[14px] font-semibold text-white">
                        Model Context Protocol (MCP) ({mcpServers.length} Registered)
                      </p>
                      <p className="text-[12px] text-white/50 mt-0.5">
                        Live tool servers connected to Agent Chat & AI Pathologist
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button onClick={() => refreshTelemetry()} className="btn-glass p-2" title="Refresh MCP status">
                      <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} />
                    </button>
                    <Link to="/llm?tab=mcp" className="btn-accent flex items-center gap-2 text-xs py-2 px-3">
                      Open MCP Tab &rarr;
                    </Link>
                  </div>
                </div>

                {mcpServers.length === 0 ? (
                  <div className="p-4 rounded-xl bg-white/[0.02] border border-white/[0.05] text-xs text-white/50 flex items-center justify-between">
                    <span>No MCP servers configured yet. Add presets or custom servers in the MCP tab.</span>
                    <Link to="/llm?tab=mcp" className="text-[#32D5E8] hover:underline shrink-0 ml-3">
                      Add Server &rarr;
                    </Link>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {mcpServers.map((s) => (
                      <div key={s.name} className="p-3.5 rounded-xl bg-white/[0.02] border border-white/[0.06] flex items-center justify-between">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`w-2 h-2 rounded-full ${
                                s.status === "connected"
                                  ? "bg-emerald-400"
                                  : s.enabled
                                  ? "bg-amber-400"
                                  : "bg-slate-500"
                              }`}
                            />
                            <span className="text-xs font-semibold text-white truncate">{s.name}</span>
                          </div>
                          <p className="text-[10px] font-mono text-white/45 mt-1">
                            {s.transport.toUpperCase()} • {s.tool_count} tools • {s.status}
                          </p>
                        </div>
                        <span className={`badge text-[9px] ${s.enabled ? "badge-blue" : "badge-gray"}`}>
                          {s.enabled ? "Enabled" : "Disabled"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ═══ 5. HARDWARE & WSI ═══ */}
          {activeTab === "hardware" && (
            <div className="space-y-4 animate-fade-in">
              <div className="glass-card-static p-5 space-y-4">
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-[#10B981]/10 text-[#10B981]">
                      <Activity size={18} />
                    </div>
                    <div>
                      <p className="text-[14px] font-semibold text-white">WSI Pyramidal Tile Cache Budget</p>
                      <p className="text-[12px] text-white/50 mt-0.5">
                        Dynamically applied to the Rust LRU tile cache on save
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    {[256, 512, 1024, 2048].map((mb) => (
                      <button
                        key={mb}
                        onClick={() => updateSetting("wsi_cache_size_mb", mb)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-mono border transition-all ${
                          settings.wsi_cache_size_mb === mb
                            ? "border-[#32D5E8] bg-[#32D5E8]/10 text-[#32D5E8] font-bold"
                            : "border-white/10 text-white/60 hover:border-white/20"
                        }`}
                      >
                        {mb} MB
                      </button>
                    ))}
                  </div>
                </div>

                {/* Live Cache Telemetry */}
                <div className="p-3.5 rounded-xl bg-black/25 border border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-3 text-xs">
                      <span className="text-white/70">
                        Used: <strong className="font-mono text-white">{formatBytes(cacheStats?.current_bytes ?? 0)}</strong>
                        {" / "}
                        <span className="font-mono text-white/50">{formatBytes(cacheStats?.max_bytes ?? settings.wsi_cache_size_mb * 1024 * 1024)}</span>
                      </span>
                      <span className="text-white/50">•</span>
                      <span className="text-white/70">
                        Tiles: <strong className="font-mono text-white">{cacheStats?.entry_count ?? 0}</strong>
                      </span>
                      <span className="text-white/50">•</span>
                      <span className="text-white/70">
                        Hit Rate: <strong className="font-mono text-[#32D5E8]">{cacheHitRate}%</strong>
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button onClick={() => refreshTelemetry()} className="btn-glass p-1.5 text-xs" title="Refresh cache telemetry">
                      <RefreshCw size={12} />
                    </button>
                    <button
                      onClick={handleClearWsiCache}
                      className="btn-glass text-xs py-1.5 px-2.5 flex items-center gap-1.5 text-rose-300 hover:border-rose-400/40"
                    >
                      <Trash2 size={12} />
                      Clear Cache
                    </button>
                  </div>
                </div>
              </div>

              <div className="glass-card-static p-5">
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-[#3B82F6]/10 text-[#3B82F6]">
                      <Save size={18} />
                    </div>
                    <div>
                      <p className="text-[14px] font-semibold text-white">Project Auto-Save Interval</p>
                      <p className="text-[12px] text-white/50 mt-0.5">
                        Background timer automatically persisting open cases & ROIs
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    {[30, 60, 120, 300].map((sec) => (
                      <button
                        key={sec}
                        onClick={() => updateSetting("auto_save_interval_sec", sec)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-mono border transition-all ${
                          settings.auto_save_interval_sec === sec
                            ? "border-[#32D5E8] bg-[#32D5E8]/10 text-[#32D5E8] font-bold"
                            : "border-white/10 text-white/60 hover:border-white/20"
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="glass-card-static p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-[#32D5E8]/10 text-[#32D5E8]">
                      <RefreshCw
                        size={18}
                        className={updaterSnap.phase === "checking" || updaterSnap.phase === "downloading" ? "animate-spin" : ""}
                      />
                    </div>
                    <div>
                      <p className="text-[14px] font-semibold text-white">
                        TissueAI Desktop &amp; Runtime Updates
                      </p>
                      <p className="text-[12px] text-white/55 mt-0.5">
                        {updaterSnap.phase === "ready_to_install" && updaterSnap.latest_release
                          ? `Verified v${updaterSnap.latest_release.version} ready to install & restart`
                          : updaterSnap.phase === "downloading"
                            ? `Downloading v${updaterSnap.latest_release?.version || ""} (${Math.round(updaterSnap.percentage)}% • ${formatBytesCompact(updaterSnap.downloaded_bytes)})`
                            : updaterSnap.phase === "available" && updaterSnap.latest_release
                              ? `New release v${updaterSnap.latest_release.version} is available`
                              : updaterSnap.phase === "up_to_date"
                                ? `Up to date on v${updaterSnap.current_version}`
                                : updaterSnap.phase === "error" && updaterSnap.error
                                  ? updaterSnap.error.message
                                  : `Current version v${appVersion} • Checks GitHub Releases`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {updaterSnap.phase === "ready_to_install" ? (
                      <button
                        type="button"
                        onClick={() => void installAndRelaunch()}
                        className="btn-accent text-xs py-1.5 px-3 flex items-center gap-1.5"
                      >
                        <RotateCcw size={12} />
                        Restart &amp; Update
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          void checkForUpdate(true);
                          openUpdateDialog();
                        }}
                        disabled={updaterSnap.phase === "checking"}
                        className="btn-accent text-xs py-1.5 px-3 flex items-center gap-1.5"
                      >
                        <RefreshCw size={12} className={updaterSnap.phase === "checking" ? "animate-spin" : ""} />
                        Check for Updates
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={openUpdateDialog}
                      className="btn-glass text-xs py-1.5 px-3"
                    >
                      Updater Window
                    </button>
                  </div>
                </div>

                <div className="space-y-3 pt-3 border-t border-white/[0.06]">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-[13px] font-medium text-white">Check Updates on Startup</p>
                      <p className="text-[11px] text-white/45">
                        Silently check GitHub Releases and llama.cpp runtime when TissueAI starts
                      </p>
                    </div>
                    <Toggle
                      checked={settings.check_updates_on_startup}
                      onChange={(v) => updateSetting("check_updates_on_startup", v)}
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-[13px] font-medium text-white">Auto-Download Updates in Background</p>
                      <p className="text-[11px] text-white/45">
                        Like Telegram Desktop: download &amp; verify releases silently so restarting is instant
                      </p>
                    </div>
                    <Toggle
                      checked={settings.auto_download_updates}
                      onChange={(v) => updateSetting("auto_download_updates", v)}
                    />
                  </div>

                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <p className="text-[13px] font-medium text-white">Release Channel</p>
                      <p className="text-[11px] text-white/45">
                        Stable builds are recommended; Beta includes pre-release snapshots
                      </p>
                    </div>
                    <div className="flex gap-2">
                      {(["stable", "beta"] as const).map((ch) => (
                        <button
                          key={ch}
                          type="button"
                          onClick={() => updateSetting("update_channel", ch)}
                          className={`px-3 py-1.5 rounded-lg text-xs capitalize border transition-all ${
                            settings.update_channel === ch
                              ? "border-[#32D5E8] bg-[#32D5E8]/10 text-[#32D5E8] font-bold"
                              : "border-white/10 text-white/60 hover:border-white/20"
                          }`}
                        >
                          {ch}
                        </button>
                      ))}
                    </div>
                  </div>

                  {settings.skipped_update_version && (
                    <div className="flex items-center justify-between text-xs text-white/60 pt-1">
                      <span>
                        Skipped version: <code className="font-mono text-white">v{settings.skipped_update_version}</code>
                      </span>
                      <button
                        type="button"
                        onClick={() => updateSetting("skipped_update_version", "")}
                        className="text-[#32D5E8] hover:underline"
                      >
                        Reset skipped version
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ═══ 6. SYSTEM DIAGNOSTICS ═══ */}
          {activeTab === "diagnostics" && (
            <div className="space-y-4 animate-fade-in">
              <div className="glass-card-static p-5 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-[#32D5E8]/10 text-[#32D5E8]">
                      <Server size={18} />
                    </div>
                    <div>
                      <p className="text-[14px] font-semibold text-white">Subsystem Health Checks</p>
                      <p className="text-[12px] text-white/50">
                        TissueAI v{appVersion} • Tauri v{tauriVersion} • {diagnostics?.os ?? "windows"} ({diagnostics?.arch ?? "x86_64"})
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button onClick={refreshTelemetry} className="btn-glass text-xs py-1.5 px-3 flex items-center gap-1.5">
                      <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} />
                      Re-check
                    </button>
                    <button onClick={handleCopyDiagnosticBundle} className="btn-accent text-xs py-1.5 px-3 flex items-center gap-1.5">
                      <Copy size={12} />
                      Copy Bundle
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {[
                    {
                      label: "Unified App Settings",
                      ok: Boolean(diagnostics?.settings_exists),
                      detail: diagnostics?.settings_path ?? "Not written yet (using defaults)",
                      openTarget: diagnostics?.settings_path,
                    },
                    {
                      label: "LLM Config Store",
                      ok: Boolean(diagnostics?.llm_config_exists),
                      detail: diagnostics?.llm_config_path ?? "Pending first LLM config save",
                      openTarget: diagnostics?.llm_config_path,
                    },
                    {
                      label: "OS Keyring Vault",
                      ok: Boolean(diagnostics?.keyring_available),
                      detail: diagnostics?.keyring_available ? "Secure credential store reachable" : "Keyring probe unavailable",
                    },
                    {
                      label: "ONNX Models Directory",
                      ok: Boolean(diagnostics?.models_dir_exists),
                      detail: `${onnxModels.length} model(s) in ${diagnostics?.models_dir ?? "N/A"}`,
                      openTarget: diagnostics?.models_dir,
                    },
                    {
                      label: "3D WebGL2 Viewport",
                      ok: webgl2Supported,
                      detail: webgl2Supported ? "WebGL2 context active for ThreeViewer & Atlas" : "WebGL2 unavailable",
                    },
                    {
                      label: "Detected Hardware",
                      ok: Boolean(systemInfo?.cpu_name),
                      detail: systemInfo
                        ? `${systemInfo.cpu_name} • ${systemInfo.gpus?.[0]?.name || "Integrated / CPU"}`
                        : "Hardware probe unavailable",
                    },
                  ].map((item) => (
                    <div key={item.label} className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.05] flex items-start gap-2.5">
                      {item.ok ? (
                        <CheckCircle2 size={15} className="text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle size={15} className="text-amber-400 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white">{item.label}</span>
                          {item.openTarget && (
                            <button
                              onClick={() => handleOpenFolder(item.openTarget!)}
                              className="text-[10px] text-[#32D5E8] hover:underline shrink-0"
                            >
                              Open
                            </button>
                          )}
                        </div>
                        <p className="text-[11px] font-mono text-white/45 truncate mt-0.5" title={item.detail}>
                          {item.detail}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Backup & Restore */}
              <div className="glass-card-static p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-white">Backup & Transfer Configuration</p>
                  <p className="text-xs text-white/45 mt-0.5">
                    Export your thresholds, appearance, and paths as JSON or import on another workstation
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={handleExportSettings} className="btn-glass text-xs py-2 px-3 flex items-center gap-1.5">
                    <Download size={13} />
                    Export JSON
                  </button>
                  <button onClick={handleImportSettings} className="btn-glass text-xs py-2 px-3 flex items-center gap-1.5">
                    <Upload size={13} />
                    Import JSON
                  </button>
                </div>
              </div>

              {/* Factory Reset */}
              <div className="glass-card-static p-5 flex items-center justify-between border border-red-500/20">
                <div>
                  <p className="text-sm font-semibold text-red-400">Reset to Factory Defaults</p>
                  <p className="text-xs text-white/45 mt-0.5">
                    Restore default appearance, thresholds, cache size, and paths (API keys in Keyring remain intact)
                  </p>
                </div>
                <button
                  onClick={() => setShowResetModal(true)}
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold text-red-400 bg-red-500/10 border border-red-500/30 hover:bg-red-500/20 transition-all"
                >
                  Reset All Settings
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Custom Glass Confirmation Modal */}
      {showResetModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setShowResetModal(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#101827] border border-white/[0.12] p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/15 text-red-400 flex items-center justify-center">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">Reset TissueAI Settings?</h3>
                <p className="text-xs text-white/50">All custom preferences will revert to defaults.</p>
              </div>
            </div>
            <p className="text-xs text-white/70 leading-relaxed">
              Appearance, confidence/NMS thresholds, WSI tile cache budget, and auto-save interval will be restored to factory defaults. Your saved API keys in OS Keyring and projects will not be deleted.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button onClick={() => setShowResetModal(false)} className="btn-glass text-xs py-2 px-3">
                Cancel
              </button>
              <button
                onClick={handleConfirmReset}
                className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-red-500 text-white hover:bg-red-600 transition-colors"
              >
                Confirm Reset
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
