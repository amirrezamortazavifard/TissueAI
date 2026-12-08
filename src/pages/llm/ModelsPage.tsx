import { useState, useEffect, useCallback, useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  HardDrive,
  Cloud,
  Download,
  Settings,
  LayoutGrid,
  Microscope,
  Cpu,
  Bot,
  Square,
  AlertCircle,
  Puzzle,
} from "lucide-react";
import { useModelProvider } from "@/hooks/useModelProvider";
import { useMCPServers } from "@/hooks/useMCPServers";
import { getModelDisplayName } from "@/lib/utils";
import { getSessionValue, setSessionValue } from "@/lib/workspaceSession";
import type {
  ModelInfo,
  HfFile,
  KnownOwner,
  DownloadProgress,
  SystemInfo,
  ServerStatus,
} from "./types";
import { mbToGb, shortGpuName } from "./format";
import LocalTab from "./tabs/LocalTab";
import RemoteTab from "./tabs/RemoteTab";
import InstalledTab from "./tabs/InstalledTab";
import BrowseTab from "./tabs/BrowseTab";
import SettingsTab from "./tabs/SettingsTab";
import PathologyOnnxTab from "./tabs/PathologyOnnxTab";
import McpTab from "./tabs/McpTab";

type Tab = "installed" | "browse" | "remote" | "local" | "pathology" | "mcp" | "settings";

const VALID_TABS: Tab[] = ["installed", "browse", "remote", "local", "pathology", "mcp", "settings"];

export default function ModelsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTabParam = searchParams.get("tab") as Tab | null;
  const [tab, setTabState] = useState<Tab>(() => {
    if (initialTabParam && VALID_TABS.includes(initialTabParam)) return initialTabParam;
    const savedTab = getSessionValue<Tab>("page:models:tab", "remote");
    return VALID_TABS.includes(savedTab) ? savedTab : "remote";
  });

  useEffect(() => {
    setSessionValue("page:models:tab", tab, 200);
  }, [tab]);

  useEffect(() => {
    const param = searchParams.get("tab") as Tab | null;
    if (param && VALID_TABS.includes(param) && param !== tab) {
      setTabState(param);
    }
  }, [searchParams]);

  const setTab = useCallback(
    (nextTab: Tab) => {
      setTabState(nextTab);
      setSearchParams(
        (prev) => {
          const updated = new URLSearchParams(prev);
          updated.set("tab", nextTab);
          return updated;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  const { selectedProvider, selectedModel, providers } = useModelProvider();
  const { mcpServers } = useMCPServers();
  const mcpActiveCount = useMemo(
    () => Object.values(mcpServers).filter((s) => s.active).length,
    [mcpServers]
  );

  const [installed, setInstalled] = useState<ModelInfo[]>([]);
  const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);
  const [serverStatus, setServerStatus] = useState<ServerStatus>({ type: "stopped" });
  const [serverModelPath, setServerModelPath] = useState<string | null>(null);
  const [onnxCount, setOnnxCount] = useState<number>(0);
  const [owners, setOwners] = useState<KnownOwner[]>([]);
  const [preferredOwners, setPreferredOwnersState] = useState<string[]>([]);
  const [modelDirs, setModelDirs] = useState<string[]>([]);
  const [downloadDir, setDownloadDirState] = useState<string>("");
  const [favorites, setFavorites] = useState<string[]>([]);
  const [downloads, setDownloads] = useState<Record<string, DownloadProgress>>({});
  const [bannerError, setBannerError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [mdls, cfg, dirs, ownersList, prefOwners, sys, srv] = await Promise.all([
        invoke<ModelInfo[]>("llm_list_installed_models").catch(() => []),
        invoke<{ favorite_models?: string[]; selected_model?: string | null }>("llm_get_config").catch(
          () => ({ favorite_models: [] as string[], selected_model: null as string | null })
        ),
        invoke<{ dirs: string[]; download_dir: string }>("llm_get_model_dirs").catch(() => ({
          dirs: [] as string[],
          download_dir: "",
        })),
        invoke<KnownOwner[]>("llm_get_known_owners").catch(() => []),
        invoke<string[]>("llm_get_preferred_owners").catch(() => []),
        invoke<SystemInfo>("llm_get_system_info").catch(() => null),
        invoke<ServerStatus>("llm_get_server_status").catch(() => ({ type: "stopped" as const })),
      ]);
      setInstalled(mdls);
      setFavorites(cfg.favorite_models ?? []);
      setServerModelPath(cfg.selected_model ?? null);
      setModelDirs(dirs.dirs);
      setDownloadDirState(dirs.download_dir);
      setOwners(ownersList);
      setPreferredOwnersState(prefOwners);
      setSystemInfo(sys);
      setServerStatus(srv);
    } catch {
      /* ignored */
    }
  }, []);

  useEffect(() => {
    loadData();
    const timer = window.setInterval(async () => {
      const srv = await invoke<ServerStatus>("llm_get_server_status").catch(() => null);
      if (srv) setServerStatus(srv);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [loadData]);

  useEffect(() => {
    const param = searchParams.get("tab") as Tab | null;
    if (param && VALID_TABS.includes(param) && param !== tab) {
      setTabState(param);
    }
  }, [searchParams, tab]);

  useEffect(() => {
    const unlisten = listen<{
      filename: string;
      percent: number;
      bytes_downloaded: number;
      total_bytes: number;
      status: string;
    }>("download_progress", (ev) => {
      const p = ev.payload;
      setDownloads((prev) => {
        if (p.status === "finished" || p.status === "failed") {
          const next: Record<string, DownloadProgress> = { ...prev };
          delete next[p.filename];
          if (p.status === "finished") {
            loadData();
          } else if (p.status === "failed") {
            setBannerError(`Download failed: ${p.filename}`);
          }
          return next;
        }
        return {
          ...prev,
          [p.filename]: {
            id: p.filename,
            percent: p.percent,
            bytes_downloaded: p.bytes_downloaded,
            total_bytes: p.total_bytes,
            status: p.status,
          },
        };
      });
    });
    return () => {
      unlisten.then((fn) => fn());
    };
  }, [loadData]);

  const handleToggleFavorite = useCallback(async (modelId: string) => {
    await invoke("llm_toggle_favorite_model", { modelId });
    const cfg = await invoke<{ favorite_models?: string[] }>("llm_get_config").catch(
      () => ({ favorite_models: [] as string[] })
    );
    setFavorites(cfg.favorite_models ?? []);
  }, []);

  const handleModelDeleted = useCallback(
    async (_path: string) => {
      await loadData();
    },
    [loadData]
  );

  const handleLoadInServer = useCallback(
    async (model: ModelInfo) => {
      setBannerError(null);
      try {
        await invoke("llm_set_selected_model", { modelPath: model.path });
        const suggested = await invoke<Record<string, unknown>>("llm_suggest_server_config", {
          modelPath: model.path,
          modelSizeMb: Math.round(model.size_bytes / (1024 * 1024)),
        });
        if (serverStatus.type === "running" || serverStatus.type === "starting") {
          await invoke("llm_stop_server").catch(() => { });
        }
        await invoke("llm_start_server", { config: suggested });
        setServerModelPath(model.path);
        const srv = await invoke<ServerStatus>("llm_get_server_status").catch(() => ({
          type: "stopped" as const,
        }));
        setServerStatus(srv);
      } catch (e) {
        setBannerError(`Failed to start server for ${model.name}: ${String(e)}`);
      }
    },
    [serverStatus.type]
  );

  const handleStopServer = useCallback(async () => {
    await invoke("llm_stop_server").catch(() => { });
    const srv = await invoke<ServerStatus>("llm_get_server_status").catch(() => ({
      type: "stopped" as const,
    }));
    setServerStatus(srv);
  }, []);

  const handleStartDownload = useCallback(async (repoId: string, file: HfFile) => {
    try {
      await invoke("llm_download_model", {
        repoId,
        filename: file.filename,
        downloadUrl: file.download_url,
        sizeBytes: file.size_bytes,
        isSplit: file.is_split,
        splitParts: file.split_parts,
      });
    } catch (e) {
      setBannerError(`Download failed: ${String(e)}`);
    }
  }, []);

  const handleResumeDownload = useCallback(async (filename: string) => {
    setDownloads((prev) => {
      const d = prev[filename];
      if (!d) return prev;
      return { ...prev, [filename]: { ...d, status: "downloading" } };
    });
  }, []);

  const handleAbortDownload = useCallback(async (filename: string) => {
    await invoke("llm_abort_download", { filename });
    setDownloads((prev) => {
      const next = { ...prev };
      delete next[filename];
      return next;
    });
  }, []);

  const handleAddModelDir = useCallback(async () => {
    await loadData();
  }, [loadData]);

  const handleRemoveModelDir = useCallback(async () => {
    await loadData();
  }, [loadData]);

  const handleSetDownloadDir = useCallback(async (dir: string) => {
    await invoke("llm_set_download_dir", { dir });
    setDownloadDirState(dir);
  }, []);

  const handlePreferredOwnersChange = useCallback(async (nextOwners: string[]) => {
    setPreferredOwnersState(nextOwners);
    await invoke("llm_set_preferred_owners", { owners: nextOwners });
  }, []);

  const activeDownloads = Object.entries(downloads);
  const totalVramMb = useMemo(
    () => systemInfo?.gpus.reduce((sum, g) => sum + (g.vram_mb || 0), 0) ?? 0,
    [systemInfo]
  );
  const primaryGpu = systemInfo?.gpus[0]?.name ? shortGpuName(systemInfo.gpus[0].name) : null;
  const activeProvidersCount = useMemo(
    () => providers.filter((p) => p.active !== false && (p.models?.length ?? 0) > 0).length,
    [providers]
  );

  const tabs: {
    id: Tab;
    label: string;
    icon: React.ComponentType<{ size?: number }>;
    badge?: string | number;
  }[] = [
      { id: "remote", label: "Cloud Providers", icon: Cloud, badge: activeProvidersCount || undefined },
      { id: "installed", label: "Local Models", icon: LayoutGrid, badge: installed.length || undefined },
      {
        id: "browse",
        label: "Browse HF",
        icon: Download,
        badge: activeDownloads.length > 0 ? `${activeDownloads.length}↓` : undefined,
      },
      { id: "local", label: "Local Engine", icon: HardDrive },
      { id: "pathology", label: "Pathology ONNX", icon: Microscope, badge: onnxCount || undefined },
      { id: "mcp", label: "MCP Servers", icon: Puzzle, badge: mcpActiveCount || undefined },
      { id: "settings", label: "Storage & Sources", icon: Settings },
    ];

  return (
    <div className="h-full flex flex-col relative overflow-hidden page-enter">
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "radial-gradient(ellipse 80% 45% at 25% -15%, rgba(50,213,232,0.08), transparent), radial-gradient(ellipse 60% 40% at 85% 100%, rgba(91,168,245,0.06), transparent)",
        }}
      />

      <div className="relative z-10 flex flex-col h-full min-h-0">
        {/* Top Header & Quick Navigation */}
        <div className="px-6 pt-5 pb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight" style={{ color: "var(--text-1)" }}>
              Model Manager
            </h1>
            <p className="text-xs mt-0.5" style={{ color: "var(--text-3)" }}>
              Unified hub for cloud LLM providers, local GGUF engines, and pathology ONNX weights
            </p>
          </div>

          <button
            type="button"
            onClick={() => navigate("/agent-workspace")}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-opacity hover:opacity-90 shrink-0"
            style={{
              background: "var(--primary)",
              color: "var(--primary-foreground, #080D18)",
            }}
          >
            <Bot size={14} /> Open Agent & AI Chat
          </button>
        </div>

        {/* Global Status Strip: Active Model + Local Server + Hardware VRAM Budget */}
        <div className="px-6 pb-3 grid grid-cols-1 md:grid-cols-3 gap-2.5">
          <div
            className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl"
            style={{ background: "var(--bg-2)", border: "1px solid var(--border-1)" }}
          >
            <div className="min-w-0">
              <span className="text-[10px] uppercase tracking-wider block" style={{ color: "var(--text-4)" }}>
                Active Chat Model
              </span>
              <span className="text-xs font-semibold truncate block" style={{ color: "var(--text-1)" }}>
                {selectedModel ? getModelDisplayName(selectedModel) : "None selected"}
              </span>
            </div>
            <span
              className="text-[10px] px-2 py-0.5 rounded-md font-mono shrink-0"
              style={{
                background: "rgba(50, 213, 232, 0.12)",
                color: "var(--primary)",
              }}
            >
              {selectedProvider || "—"}
            </span>
          </div>

          <div
            className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl"
            style={{ background: "var(--bg-2)", border: "1px solid var(--border-1)" }}
          >
            <div className="min-w-0 flex items-center gap-2">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{
                  background:
                    serverStatus.type === "running"
                      ? "#4ade80"
                      : serverStatus.type === "starting"
                        ? "#fbbf24"
                        : "var(--text-4)",
                }}
              />
              <div className="min-w-0">
                <span className="text-[10px] uppercase tracking-wider block" style={{ color: "var(--text-4)" }}>
                  Local llama.cpp Engine
                </span>
                <span className="text-xs font-semibold truncate block" style={{ color: "var(--text-1)" }}>
                  {serverStatus.type === "running"
                    ? `Running :${serverStatus.port}`
                    : serverStatus.type === "starting"
                      ? "Starting..."
                      : serverStatus.type === "error"
                        ? "Server Error"
                        : "Standby (Stopped)"}
                </span>
              </div>
            </div>
            {(serverStatus.type === "running" || serverStatus.type === "starting") ? (
              <button
                type="button"
                onClick={handleStopServer}
                className="flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold bg-red-500/15 text-red-400 hover:bg-red-500/25 shrink-0"
              >
                <Square size={10} /> Stop
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setTab("local")}
                className="text-[10px] font-semibold px-2 py-1 rounded-md shrink-0"
                style={{ background: "var(--bg-3)", color: "var(--text-2)" }}
              >
                Configure
              </button>
            )}
          </div>

          <div
            className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl"
            style={{ background: "var(--bg-2)", border: "1px solid var(--border-1)" }}
          >
            <div className="min-w-0">
              <span className="text-[10px] uppercase tracking-wider block" style={{ color: "var(--text-4)" }}>
                Hardware Memory Budget
              </span>
              <span className="text-xs font-semibold truncate block" style={{ color: "var(--text-1)" }}>
                {systemInfo
                  ? `${totalVramMb > 0 ? `${mbToGb(totalVramMb)} VRAM` : "CPU Only"} • ${mbToGb(
                    systemInfo.available_ram_mb
                  )} Free RAM`
                  : "Detecting hardware..."}
              </span>
            </div>
            {primaryGpu && (
              <span
                className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-md shrink-0"
                style={{ background: "var(--bg-3)", color: "var(--text-3)" }}
              >
                <Cpu size={10} /> {primaryGpu}
              </span>
            )}
          </div>
        </div>

        {/* Global Error Banner */}
        {bannerError && (
          <div className="px-6 pb-2">
            <div
              className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl text-xs"
              style={{
                background: "rgba(239, 68, 68, 0.1)",
                border: "1px solid rgba(239, 68, 68, 0.25)",
                color: "#fca5a5",
              }}
            >
              <span className="flex items-center gap-2">
                <AlertCircle size={13} className="shrink-0" />
                {bannerError}
              </span>
              <button className="hover:underline shrink-0" onClick={() => setBannerError(null)}>
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Live Global Download Tray across all tabs */}
        {activeDownloads.length > 0 && (
          <div className="px-6 pb-2">
            <div
              className="px-3.5 py-2 rounded-xl flex items-center gap-4 overflow-x-auto"
              style={{
                background: "rgba(50, 213, 232, 0.08)",
                border: "1px solid rgba(50, 213, 232, 0.22)",
              }}
            >
              <span className="text-[11px] font-semibold text-[var(--primary)] shrink-0">
                Active Downloads ({activeDownloads.length})
              </span>
              <div className="flex-1 flex items-center gap-4 min-w-0">
                {activeDownloads.map(([filename, dl]) => (
                  <div key={filename} className="flex items-center gap-2 min-w-[180px] flex-1">
                    <span className="text-[11px] font-mono truncate max-w-[160px]" style={{ color: "var(--text-1)" }}>
                      {filename}
                    </span>
                    <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: "var(--bg-3)" }}>
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{ width: `${dl.percent}%`, background: "var(--primary)" }}
                      />
                    </div>
                    <span className="text-[10px] font-mono shrink-0" style={{ color: "var(--text-3)" }}>
                      {dl.percent.toFixed(0)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => handleAbortDownload(filename)}
                      className="text-[10px] text-red-400 hover:underline shrink-0"
                    >
                      Abort
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Segmented Navigation Bar */}
        <div className="px-6">
          <div
            className="flex flex-wrap gap-1 p-1 rounded-xl"
            style={{ background: "var(--bg-2)", border: "1px solid var(--border-1)" }}
          >
            {tabs.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className="flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all duration-150"
                  style={{
                    background: active ? "var(--primary)" : "transparent",
                    color: active ? "var(--primary-foreground, #080D18)" : "var(--text-3)",
                  }}
                >
                  <Icon size={14} />
                  <span>{t.label}</span>
                  {t.badge !== undefined && (
                    <span
                      className="text-[10px] px-1.5 py-0.2 rounded-full font-mono"
                      style={{
                        background: active ? "rgba(8, 13, 24, 0.2)" : "var(--bg-3)",
                        color: active ? "var(--primary-foreground, #080D18)" : "var(--text-2)",
                      }}
                    >
                      {t.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Tab Viewport */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4">
          {tab === "remote" && (
            <RemoteTab
              serverStatus={serverStatus}
              onSwitchTab={(nextTab) => setTab(nextTab)}
            />
          )}
          {tab === "installed" && (
            <InstalledTab
              installed={installed}
              favorites={favorites}
              downloads={downloads}
              systemInfo={systemInfo}
              serverStatus={serverStatus}
              selectedServerModel={serverModelPath}
              onToggleFavorite={handleToggleFavorite}
              onDeleteModel={handleModelDeleted}
              onSelectForServer={handleLoadInServer}
              onNavigateToBrowse={() => setTab("browse")}
            />
          )}
          {tab === "browse" && (
            <BrowseTab
              installed={installed}
              downloads={downloads}
              favorites={favorites}
              owners={owners}
              preferredOwners={preferredOwners}
              systemInfo={systemInfo}
              onStartDownload={handleStartDownload}
              onResumeDownload={handleResumeDownload}
              onAbortDownload={handleAbortDownload}
              onNavigateToInstalled={() => setTab("installed")}
            />
          )}
          {tab === "local" && <LocalTab onNavigateToBrowse={() => setTab("browse")} />}
          {tab === "pathology" && <PathologyOnnxTab onCountChange={setOnnxCount} />}
          {tab === "mcp" && <McpTab />}
          {tab === "settings" && (
            <SettingsTab
              modelDirs={modelDirs}
              downloadDir={downloadDir}
              preferredOwners={preferredOwners}
              installed={installed}
              onRescanModels={loadData}
              onAddModelDir={handleAddModelDir}
              onRemoveModelDir={handleRemoveModelDir}
              onSetDownloadDir={handleSetDownloadDir}
              onPreferredOwnersChange={handlePreferredOwnersChange}
            />
          )}
        </div>
      </div>
    </div>
  );
}
