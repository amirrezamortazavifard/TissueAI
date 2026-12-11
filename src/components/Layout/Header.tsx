import { useState, useEffect, useRef } from "react";
import { Minus, Square, X, Search, Bell, Trash2, CheckCircle2, AlertCircle, AlertTriangle, Info, Clock, Download, RotateCcw, RefreshCw } from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { useLocation } from "react-router-dom";
import { useNotification } from "../../contexts/NotificationContext";
import { useAppUpdaterStore } from "../../hooks/useAppUpdater";
import { useAppSettings } from "../../hooks/useAppSettings";
import { useWorkbenchContextStore } from "../../stores/workbench-context-store";
import { useJobStore } from "../../stores/job-store";
import { useCaseContextStore } from "../../stores/case-context-store";
import Logo from "../ui/Logo";
import CommandPaletteModal from "./CommandPaletteModal";

const WORKSPACE_LABELS: Record<string, string> = {
  overview: "Overview",
  clinical: "Clinical",
  "slide-lab": "Slide Lab",
  "ai-studio": "AI Studio",
  visualization: "3D & Learning",
  platform: "Platform",
};

const routeLabels: Record<string, string> = {
  "/": "Overview & Projects",
  "/workbench": "Slide Workbench",
  "/detection": "Slide Workbench • Detection",
  "/visual-intelligence": "Slide Workbench • Visual Intelligence",
  "/segmentation": "Slide Workbench • Segmentation",
  "/color-analysis": "Slide Workbench • Stain & Color",
  "/editor": "Slide Workbench • Image Editor",
  "/spatial-analysis": "Slide Workbench • Spatial & Registration",
  "/morphometry": "Slide Workbench • Morphometry",
  "/trainable": "Model Training & Classifier",
  "/multi-slide": "Batch Processing",
  "/three": "3D Cellular Studio",
  "/anatomy": "Anatomy 3D Atlas",
  "/chat": "AI Copilot & WSI Chat",
  "/llm": "Model & MCP Registry",
  "/llm/chat": "AI Copilot & WSI Chat",
  "/agent-workspace": "AI Copilot & WSI Chat",
  "/mcp-settings": "Model & MCP Registry",
  "/settings": "Workstation Settings",
  "/help": "Help & Documentation",
  "/about": "About TissueAI",
  "/worklist": "Pathologist Worklist",
  "/knowledge": "Reference Library",
  "/ai-apps": "AI Application Registry",
};

export default function Header() {
  const location = useLocation();
  const pageLabel =
    location.pathname.startsWith("/agent-workspace")
      ? "Agent Workspace & AI Chat"
      : location.pathname.startsWith("/cases/")
        ? "Case Workspace"
        : routeLabels[location.pathname] || "Dashboard";
  const { history, unreadCount, markAllAsRead, removeFromHistory, clearHistory } = useNotification();
  const notifCount = history.length;

  const formatRelativeTime = (ts: number) => {
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return "just now";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    return `${Math.floor(diffHr / 24)}d ago`;
  };

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const jobs = useJobStore((s) => s.jobs);
  const refreshJobs = useJobStore((s) => s.refreshJobs);
  const cancelJob = useJobStore((s) => s.cancelJob);
  const activeWorkspace = useWorkbenchContextStore((s) => s.activeWorkspace);
  const activeCaseContext = useCaseContextStore((s) => s.activeContext);
  const notifRef = useRef<HTMLDivElement>(null);
  const { snapshot: updateSnap, openDialog: openUpdateDialog } = useAppUpdaterStore();
  const skippedVersion = useAppSettings((s) => s.settings.skipped_update_version);
  const relUpdate = updateSnap.latest_release;
  const hasVisibleUpdate =
    Boolean(relUpdate) &&
    !(relUpdate?.version === skippedVersion && updateSnap.phase === "available") &&
    ["available", "downloading", "paused", "verifying", "ready_to_install", "installing"].includes(
      updateSnap.phase
    );

  // Global shortcut: Ctrl+P everywhere, or Ctrl+K outside /agent-workspace
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const lower = e.key.toLowerCase();
      if (lower === "p") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (lower === "k" && !location.pathname.startsWith("/agent-workspace")) {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [location.pathname]);

  // Poll jobs via shared useJobStore while popover is open or background jobs are running
  useEffect(() => {
    void refreshJobs();
    const timer = setInterval(() => void refreshJobs(), notifOpen ? 1500 : 5000);

    if (!notifOpen) {
      return () => clearInterval(timer);
    }

    const onOutsideClick = (ev: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(ev.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutsideClick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("mousedown", onOutsideClick);
    };
  }, [notifOpen, refreshJobs]);

  const handleMinimize = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const win = getCurrentWindow();
      await win.minimize();
    } catch {
      try {
        await invoke("app_window_minimize");
      } catch (err) {
        console.error("Failed to minimize window:", err);
      }
    }
  };

  const handleMaximize = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const win = getCurrentWindow();
      await win.toggleMaximize();
    } catch {
      try {
        await invoke("app_window_toggle_maximize");
      } catch (err) {
        console.error("Failed to toggle maximize window:", err);
      }
    }
  };

  const handleClose = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const win = getCurrentWindow();
      await win.close();
    } catch {
      try {
        await invoke("app_window_close");
      } catch (err) {
        console.error("Failed to close window:", err);
      }
    }
  };

  const activeJobs = jobs.filter((j) => {
    const st = (j.status || "").toLowerCase();
    return st === "running" || st === "queued";
  });

  return (
    <>
      <header
        data-tauri-drag-region
        className="h-12 flex items-center justify-between px-5 border-b border-white/[0.07] bg-[#0B1220]/90 backdrop-blur-xl select-none shrink-0 z-20 relative"
      >
        <div data-tauri-drag-region className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-2 px-2.5 py-1 rounded-xl bg-white/[0.03] border border-white/[0.07] shadow-sm shrink-0">
            <Logo size={22} variant="full" animated />
          </div>
          <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.08] text-[10px] font-semibold uppercase tracking-wider text-[#32D5E8] shrink-0">
            {WORKSPACE_LABELS[activeWorkspace] || "Workspace"}
          </span>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-[#8998AE] opacity-40 shrink-0">
            <path d="m9 18 6-6-6-6" />
          </svg>
          <span className="text-[12px] text-[#E8EEF8] font-medium tracking-wide truncate">{pageLabel}</span>
          {activeCaseContext && (
            <span className="hidden lg:inline-flex items-center px-2 py-0.5 rounded-md bg-[#32D5E8]/10 border border-[#32D5E8]/25 text-[10px] font-mono text-[#32D5E8] shrink-0">
              Case {activeCaseContext.accessionNumber}
            </span>
          )}
        </div>

        <div data-tauri-drag-region="false" className="flex items-center gap-1.5 z-30 relative pointer-events-auto">
          {hasVisibleUpdate && relUpdate && (
            <button
              type="button"
              data-tauri-drag-region="false"
              onClick={openUpdateDialog}
              className="h-7 px-2.5 rounded-lg flex items-center gap-1.5 text-[10.5px] font-bold transition-all duration-200 cursor-pointer pointer-events-auto"
              style={{
                background:
                  updateSnap.phase === "ready_to_install"
                    ? "linear-gradient(135deg, rgba(32,201,151,0.22), rgba(50,213,232,0.18))"
                    : "rgba(50, 213, 232, 0.14)",
                color: updateSnap.phase === "ready_to_install" ? "#20C997" : "#32D5E8",
                border: `1px solid ${
                  updateSnap.phase === "ready_to_install"
                    ? "rgba(32,201,151,0.45)"
                    : "rgba(50,213,232,0.32)"
                }`,
              }}
              title={`TissueAI v${relUpdate.version} — Click to open Updater`}
            >
              {updateSnap.phase === "ready_to_install" || updateSnap.phase === "installing" ? (
                <RotateCcw size={12} />
              ) : updateSnap.phase === "downloading" || updateSnap.phase === "verifying" ? (
                <RefreshCw size={12} className="animate-spin" />
              ) : (
                <Download size={12} />
              )}
              <span className="hidden sm:inline tabular-nums">
                {updateSnap.phase === "ready_to_install"
                  ? "Restart & Update"
                  : updateSnap.phase === "downloading"
                    ? `${Math.round(updateSnap.percentage)}%`
                    : `v${relUpdate.version}`}
              </span>
            </button>
          )}
          <button
            type="button"
            data-tauri-drag-region="false"
            onClick={() => setPaletteOpen(true)}
            className="h-8 px-2.5 rounded-lg flex items-center gap-1.5 text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.05] transition-all duration-200 cursor-pointer pointer-events-auto"
            title="Quick Command Palette (Ctrl+P)"
          >
            <Search size={14} />
            <span className="hidden md:inline text-[11px] font-mono opacity-75">Jump • Ctrl+P</span>
          </button>

          <div ref={notifRef} className="relative">
            <button
              type="button"
              data-tauri-drag-region="false"
              onClick={() => {
                setNotifOpen((v) => {
                  const next = !v;
                  if (next && unreadCount > 0) markAllAsRead();
                  return next;
                });
              }}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.05] transition-all duration-200 relative cursor-pointer pointer-events-auto"
              title="Notifications & Background Jobs"
              aria-label="Notifications & Background Jobs"
            >
              <Bell size={15} />
              {(unreadCount > 0 || activeJobs.length > 0) && (
                <span className="absolute top-1 right-1 min-w-[14px] h-[14px] flex items-center justify-center bg-[#32D5E8] rounded-full text-[8px] font-bold text-[#080D18] px-1 shadow-[0_0_6px_rgba(50,213,232,0.4)]">
                  {unreadCount + activeJobs.length > 9 ? "9+" : unreadCount + activeJobs.length}
                </span>
              )}
            </button>

            {notifOpen && (
              <div
                className="absolute right-0 mt-2 w-80 rounded-2xl p-3 space-y-2.5 shadow-2xl z-50"
                style={{
                  background: "#0B1220",
                  border: "1px solid rgba(255, 255, 255, 0.12)",
                }}
              >
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-semibold text-[#E8EEF8]">
                    Notifications & Jobs
                  </span>
                  {notifCount > 0 && (
                    <button
                      type="button"
                      onClick={clearHistory}
                      className="text-[10px] text-[#8998AE] hover:text-[#32D5E8] inline-flex items-center gap-1"
                    >
                      <Trash2 size={10} /> Clear
                    </button>
                  )}
                </div>

                {activeJobs.length > 0 && (
                  <div className="space-y-1">
                    {activeJobs.map((j, idx) => (
                      <div
                        key={j.id || idx}
                        className="px-2.5 py-2 rounded-lg bg-[#32D5E8]/10 border border-[#32D5E8]/25 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5 text-[#E8EEF8] truncate">
                            <Clock size={12} className="text-[#32D5E8] animate-spin shrink-0" />
                            {j.name || j.job_type || "Processing task"}
                          </span>
                          {j.progress?.message && (
                            <span className="text-[10px] text-[#8998AE] block truncate pl-4">
                              {j.progress.message} ({Math.round(j.progress.percentage || 0)}%)
                            </span>
                          )}
                        </div>
                        {j.id && (
                          <button
                            type="button"
                            onClick={() => void cancelJob(j.id!)}
                            className="px-1.5 py-0.5 rounded bg-red-500/15 hover:bg-red-500/25 text-[10px] text-red-400 shrink-0"
                            title="Cancel job"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {history.length === 0 && activeJobs.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[#607085]">
                    All clear — no active notifications or queued tasks.
                  </div>
                ) : (
                  <div className="max-h-56 overflow-y-auto space-y-1.5">
                    {history.map((n) => (
                      <div
                        key={n.id}
                        className="px-2.5 py-2 rounded-lg bg-white/[0.03] border border-white/[0.06] flex items-start justify-between gap-2 text-xs"
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          {n.type === "success" ? (
                            <CheckCircle2 size={13} className="text-emerald-400 shrink-0 mt-0.5" />
                          ) : n.type === "error" ? (
                            <AlertCircle size={13} className="text-red-400 shrink-0 mt-0.5" />
                          ) : n.type === "warning" ? (
                            <AlertTriangle size={13} className="text-amber-400 shrink-0 mt-0.5" />
                          ) : (
                            <Info size={13} className="text-[#32D5E8] shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0">
                            {n.title && (
                              <span className="block text-[#E8EEF8] font-semibold text-[11px] leading-snug break-words">
                                {n.title}
                              </span>
                            )}
                            <span className="text-[#E8EEF8] text-[11px] leading-snug break-words">
                              {n.message}
                            </span>
                            <span className="block text-[9px] text-[#607085] mt-0.5">
                              {formatRelativeTime(n.timestamp)}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label="Remove notification"
                          onClick={() => removeFromHistory(n.id)}
                          className="text-[#607085] hover:text-white shrink-0"
                        >
                          <X size={11} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="w-px h-4 bg-white/[0.07] mx-1.5" />

          {/* Titlebar Window Control Buttons */}
          <button
            type="button"
            tabIndex={-1}
            data-tauri-drag-region="false"
            onClick={(e) => {
              e.currentTarget.blur();
              handleMinimize(e);
            }}
            className="w-7 h-7 rounded-md flex items-center justify-center text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.06] transition-all duration-150 cursor-pointer pointer-events-auto active:scale-95 focus:outline-none focus-visible:!outline-none focus-visible:!shadow-none"
            title="Minimize"
          >
            <Minus size={13} />
          </button>
          <button
            type="button"
            tabIndex={-1}
            data-tauri-drag-region="false"
            onClick={(e) => {
              e.currentTarget.blur();
              handleMaximize(e);
            }}
            className="w-7 h-7 rounded-md flex items-center justify-center text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.06] transition-all duration-150 cursor-pointer pointer-events-auto active:scale-95 focus:outline-none focus-visible:!outline-none focus-visible:!shadow-none"
            title="Maximize / Restore"
          >
            <Square size={10} />
          </button>
          <button
            type="button"
            tabIndex={-1}
            data-tauri-drag-region="false"
            onClick={handleClose}
            className="w-7 h-7 rounded-md flex items-center justify-center text-[#8998AE] hover:text-white hover:bg-[#F16B75] transition-all duration-150 cursor-pointer pointer-events-auto active:scale-95 focus:outline-none focus-visible:!outline-none focus-visible:!shadow-none"
            title="Close"
          >
            <X size={13} />
          </button>
        </div>
      </header>

      <CommandPaletteModal open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </>
  );
}
