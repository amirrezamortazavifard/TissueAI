import { useEffect, useRef, type ReactElement } from "react";
import { useLocation, useOutlet } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import Sidebar from "./Sidebar";
import Header from "./Header";
import BottomStatusJobs from "./BottomStatusJobs";
import { useAppSettings } from "../../hooks/useAppSettings";
import { useNotification } from "../../contexts/NotificationContext";
import CaseContextBanner from "../pathology/CaseContextBanner";

export default function MainLayout() {
  const location = useLocation();
  const outlet = useOutlet();
  const cachedOutletsRef = useRef<Map<string, ReactElement>>(new Map());
  const routeKey = location.pathname.startsWith("/agent-workspace")
    ? "/agent-workspace"
    : location.pathname.startsWith("/cases/")
      ? "/cases/:caseId"
      : location.pathname;

  const isDynamicRoute = routeKey === "/agent-workspace" || routeKey === "/cases/:caseId";
  if (outlet && (isDynamicRoute || !cachedOutletsRef.current.has(routeKey))) {
    cachedOutletsRef.current.set(routeKey, outlet);
  }

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      window.dispatchEvent(new Event("resize"));
    });
    return () => cancelAnimationFrame(id);
  }, [routeKey]);

  const settings = useAppSettings((s) => s.settings);
  const notif = useNotification();
  const checkedUpdatesRef = useRef(false);
  const showCaseBanner =
    !location.pathname.startsWith("/cases/") &&
    location.pathname !== "/worklist" &&
    location.pathname !== "/knowledge" &&
    location.pathname !== "/ai-apps";

  // Project auto-save timer honoring settings.auto_save_interval_sec
  useEffect(() => {
    const intervalSec = Math.max(15, settings.auto_save_interval_sec || 60);
    const runAutoSave = async () => {
      try {
        const proj: { dir_path?: string; name?: string } | null = await invoke("project_get_current");
        if (proj?.dir_path) {
          await invoke("project_save");
          window.dispatchEvent(new CustomEvent("app:auto-saved", { detail: proj }));
        }
      } catch {
        // Silent when no active project is open
      }
    };
    const timer = window.setInterval(runAutoSave, intervalSec * 1000);
    window.addEventListener("app:save-shortcut", runAutoSave);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("app:save-shortcut", runAutoSave);
    };
  }, [settings.auto_save_interval_sec]);

  // Startup runtime update check honoring settings.check_updates_on_startup
  useEffect(() => {
    if (!settings.check_updates_on_startup || checkedUpdatesRef.current) return;
    checkedUpdatesRef.current = true;
    (async () => {
      try {
        const [rt, rel] = await Promise.all([
          invoke<{ installed: boolean; runtime_type?: string; build?: number | null }>("llm_get_runtime_info"),
          invoke<{ build_number: number }>("llm_check_latest_release"),
        ]);
        if (rt?.installed && rt.runtime_type === "managed" && rt.build && rel?.build_number > rt.build) {
          notif.info(
            `llama.cpp runtime update available: b${rel.build_number} (current b${rt.build}). Update in Model Manager -> Local Engine.`,
            6000
          );
        }
      } catch {
        // Offline or skipped silently
      }
    })();
  }, [settings.check_updates_on_startup, notif]);
  return (
    <div className="app-layout">
      <div className="app-bg-orb app-bg-orb-1" />
      <div className="app-bg-orb app-bg-orb-2" />
      <div className="app-bg-orb app-bg-orb-3" />

      {/* Top Header / App Titlebar */}
      <Header />

      {/* Workstation Inner Stage with Docked Sidebar & Workspace Canvas */}
      <div className="app-layout-inner flex flex-1 min-h-0 overflow-hidden">
        <Sidebar />
        <main className="app-main page-enter flex-1 min-w-0 min-h-0 overflow-hidden relative flex flex-col">
          {showCaseBanner && <CaseContextBanner moduleName="TissueAI" />}
          <div className="flex-1 min-h-0 overflow-hidden relative">
            {Array.from(cachedOutletsRef.current.entries()).map(([key, element]) => {
              const isActive = key === routeKey;
              return (
                <div
                  key={key}
                  className={isActive ? "h-full w-full" : "hidden"}
                  aria-hidden={!isActive}
                >
                  {element}
                </div>
              );
            })}
          </div>
        </main>
      </div>

      {/* Persistent Scientific Status & Background Jobs Bar */}
      <BottomStatusJobs />
    </div>
  );
}
