import { Minus, Square, X, Search, Bell } from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { useLocation } from "react-router-dom";
import { useNotification } from "../../contexts/NotificationContext";
import Logo from "../ui/Logo";

const routeLabels: Record<string, string> = {
  "/": "Overview & Projects",
  "/detection": "Cell Object Detection",
  "/segmentation": "Tissue Segmentation",
  "/color-analysis": "Stain & Color Deconvolution",
  "/trainable": "Trainable Classifier",
  "/multi-slide": "Multi-Slide Batch Processing",
  "/editor": "Medical Image Editor",
  "/spatial-analysis": "Spatial Analysis & Registration",
  "/morphometry": "Morphometry & Branch Graph",
  "/three": "3D Cellular Viewer",
  "/anatomy": "Anatomy 3D Atlas",
  "/chat": "AI Pathology Assistant",
  "/llm": "AI Model Manager",
  "/llm/chat": "AI Pathology Assistant",
  "/agent-workspace": "Unified Pathologist Workspace",
  "/mcp-settings": "Model Context Protocol (MCP)",
  "/settings": "Workstation Settings",
  "/help": "Help & Documentation",
  "/about": "About TissueAI",
};

export default function Header() {
  const location = useLocation();
  const pageLabel = routeLabels[location.pathname] || "Dashboard";
  const { notifications } = useNotification();
  const notifCount = notifications.length;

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

  return (
    <header
      data-tauri-drag-region
      className="h-12 flex items-center justify-between px-5 border-b border-white/[0.07] bg-[#0B1220]/90 backdrop-blur-xl select-none shrink-0 z-20 relative"
    >
      <div data-tauri-drag-region className="flex items-center gap-3">
        <div className="flex items-center gap-2 px-2.5 py-1 rounded-xl bg-white/[0.03] border border-white/[0.07] shadow-sm">
          <Logo size={22} variant="full" animated />
        </div>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-[#8998AE] opacity-40">
          <path d="m9 18 6-6-6-6" />
        </svg>
        <span className="text-[12px] text-[#8998AE] font-medium tracking-wide">{pageLabel}</span>
      </div>

      <div data-tauri-drag-region="false" className="flex items-center gap-1.5 z-30 relative pointer-events-auto">
        <button
          type="button"
          data-tauri-drag-region="false"
          className="w-8 h-8 rounded-lg flex items-center justify-center text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.04] transition-all duration-200 cursor-pointer pointer-events-auto"
        >
          <Search size={15} />
        </button>
        <button
          type="button"
          data-tauri-drag-region="false"
          className="w-8 h-8 rounded-lg flex items-center justify-center text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.04] transition-all duration-200 relative cursor-pointer pointer-events-auto"
        >
          <Bell size={15} />
          {notifCount > 0 && (
            <span className="absolute top-1 right-1 min-w-[14px] h-[14px] flex items-center justify-center bg-[#32D5E8] rounded-full text-[8px] font-bold text-[#080D18] px-1 shadow-[0_0_6px_rgba(50,213,232,0.4)]">
              {notifCount > 9 ? "9+" : notifCount}
            </span>
          )}
        </button>
        <div className="w-px h-4 bg-white/[0.07] mx-1.5" />
        
        {/* Titlebar Window Control Buttons */}
        <button
          type="button"
          data-tauri-drag-region="false"
          onClick={handleMinimize}
          className="w-7 h-7 rounded-md flex items-center justify-center text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.06] transition-all duration-150 cursor-pointer pointer-events-auto active:scale-95"
          title="Minimize"
        >
          <Minus size={13} />
        </button>
        <button
          type="button"
          data-tauri-drag-region="false"
          onClick={handleMaximize}
          className="w-7 h-7 rounded-md flex items-center justify-center text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.06] transition-all duration-150 cursor-pointer pointer-events-auto active:scale-95"
          title="Maximize / Restore"
        >
          <Square size={10} />
        </button>
        <button
          type="button"
          data-tauri-drag-region="false"
          onClick={handleClose}
          className="w-7 h-7 rounded-md flex items-center justify-center text-[#8998AE] hover:text-white hover:bg-[#F16B75] transition-all duration-150 cursor-pointer pointer-events-auto active:scale-95"
          title="Close"
        >
          <X size={13} />
        </button>
      </div>
    </header>
  );
}
