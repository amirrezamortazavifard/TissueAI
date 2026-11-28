import { useEffect, useRef } from "react";
import { Outlet } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import Sidebar from "./Sidebar";
import Header from "./Header";
import BottomStatusJobs from "./BottomStatusJobs";
import { useAppSettings } from "../../hooks/useAppSettings";
import { useNotification } from "../../contexts/NotificationContext";

export default function MainLayout() {
  const settings = useAppSettings((s) => s.settings);
  const notif = useNotification();
  const checkedUpdatesRef = useRef(false);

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
        <main className="app-main page-enter flex-1 min-w-0 min-h-0 overflow-hidden relative">
          <Outlet />
        </main>
      </div>

      {/* Persistent Scientific Status & Background Jobs Bar */}
      <BottomStatusJobs />
    </div>
  );
}
