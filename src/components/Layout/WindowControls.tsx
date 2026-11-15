import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import { Minus, Square, X } from "lucide-react";

export function WindowControls() {
  const [maximized, setMaximized] = useState(false);

  const handleMinimize = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const win = getCurrentWindow();
      await win.minimize();
    } catch {
      try {
        await invoke("app_window_minimize");
      } catch (err) {
        console.error("Minimize error:", err);
      }
    }
  };

  const handleMaximize = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const win = getCurrentWindow();
      await win.toggleMaximize();
      const isMax = await win.isMaximized();
      setMaximized(isMax);
    } catch {
      try {
        await invoke("app_window_toggle_maximize");
        setMaximized((prev) => !prev);
      } catch (err) {
        console.error("Maximize error:", err);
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
        console.error("Close error:", err);
      }
    }
  };

  return (
    <div data-tauri-drag-region="false" className="flex items-center gap-1.5 z-30 relative pointer-events-auto">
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
        title={maximized ? "Restore" : "Maximize"}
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
  );
}
export default WindowControls;
