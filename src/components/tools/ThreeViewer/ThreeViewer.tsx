import { useState, useCallback, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { useSceneStore } from "@/stores/sceneStore";
import { useSessionState } from "@/lib/workspaceSession";
import { useAppSettings } from "@/hooks/useAppSettings";
import { useNotification } from "@/contexts/NotificationContext";
import { defaultExportPath } from "@/lib/exportPath";
import SceneViewport from "./SceneViewport";
import ModelLibrary from "./panels/ModelLibrary";
import ToolsPanel from "./panels/ToolsPanel";
import FilePanel, { captureThreeViewportPng } from "./panels/FilePanel";
import SceneHierarchy from "./panels/SceneHierarchy";
import {
  Box,
  Wrench,
  FolderOpen,
  List,
  HelpCircle,
  Move,
  RotateCw,
  Maximize2,
  Ruler,
  Crosshair,
  Undo2,
  Redo2,
  Trash2,
  RefreshCw,
  Camera,
} from "lucide-react";

type TabId = "models" | "tools" | "file" | "scene";

const tabs: { id: TabId; label: string; icon: React.ReactNode }[] = [
  { id: "models", label: "Models", icon: <Box size={14} /> },
  { id: "tools", label: "Tools", icon: <Wrench size={14} /> },
  { id: "file", label: "File", icon: <FolderOpen size={14} /> },
  { id: "scene", label: "Scene", icon: <List size={14} /> },
];

export default function ThreeViewer() {
  const [activeTab, setActiveTab] = useSessionState<TabId>("tab:three_viewer:active_tab", "models");
  const [showHelp, setShowHelp] = useState(false);
  const reportsDir = useAppSettings((s) => s.settings.reports_dir);
  const notif = useNotification();

  const selectedId = useSceneStore((s) => s.selectedId);
  const gizmoMode = useSceneStore((s) => s.gizmoMode);
  const setGizmoMode = useSceneStore((s) => s.setGizmoMode);
  const measureMode = useSceneStore((s) => s.measureMode);
  const setMeasureMode = useSceneStore((s) => s.setMeasureMode);
  const measurePoints = useSceneStore((s) => s.measurePoints);
  const measurements = useSceneStore((s) => s.measurements);
  const clearMeasurePoints = useSceneStore((s) => s.clearMeasurePoints);
  const autoRotate = useSceneStore((s) => s.autoRotate);
  const setAutoRotate = useSceneStore((s) => s.setAutoRotate);
  const requestFocusSelected = useSceneStore((s) => s.requestFocusSelected);
  const requestCameraPreset = useSceneStore((s) => s.requestCameraPreset);
  const duplicateObject = useSceneStore((s) => s.duplicateObject);
  const removeObject = useSceneStore((s) => s.removeObject);
  const undo = useSceneStore((s) => s.undo);
  const redo = useSceneStore((s) => s.redo);
  const canUndo = useSceneStore((s) => s.past.length > 0);
  const canRedo = useSceneStore((s) => s.future.length > 0);

  const handleQuickSnapshot = async () => {
    const dataUrl = captureThreeViewportPng();
    if (!dataUrl) {
      notif.error("Could not capture WebGL viewport.");
      return;
    }
    try {
      const outPath = await save({
        filters: [{ name: "PNG Image", extensions: ["png"] }],
        defaultPath: defaultExportPath(reportsDir, `tissueai-3d-${Date.now()}.png`),
      });
      if (!outPath) return;
      await invoke("save_editor_image", { path: outPath, base64Data: dataUrl });
      notif.success("3D Viewport snapshot saved.");
    } catch (e) {
      notif.error(`Snapshot failed: ${String(e)}`);
    }
  };

  // Global keyboard shortcuts (Gizmo modes W/E/R, Focus F, Undo/Redo, Delete)
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const lower = e.key.toLowerCase();

      if ((e.ctrlKey || e.metaKey) && lower === "z" && !e.shiftKey) {
        e.preventDefault();
        useSceneStore.getState().undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (lower === "y" || (lower === "z" && e.shiftKey))) {
        e.preventDefault();
        useSceneStore.getState().redo();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && lower === "d" && selectedId) {
        e.preventDefault();
        duplicateObject(selectedId);
        return;
      }

      if (lower === "w") setGizmoMode("translate");
      else if (lower === "e") setGizmoMode("rotate");
      else if (lower === "r") setGizmoMode("scale");
      else if (lower === "f") requestFocusSelected();
      else if (e.key === "Escape") {
        setMeasureMode(false);
        useSceneStore.getState().setIsDraggingGizmo(false);
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedId) {
        removeObject(selectedId);
      }
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, [selectedId, setGizmoMode, requestFocusSelected, setMeasureMode, removeObject, duplicateObject]);

  // Arrow keys nudge selected object cleanly
  const handleViewportKeyDown = useCallback((e: React.KeyboardEvent) => {
    const state = useSceneStore.getState();
    if (!state.selectedId) return;
    const obj = state.objects.find((o) => o.id === state.selectedId);
    if (!obj) return;

    const speed = e.shiftKey ? 2.0 : 0.5;
    const pos = [...obj.position] as [number, number, number];
    switch (e.key) {
      case "ArrowUp":
        pos[2] -= speed;
        break;
      case "ArrowDown":
        pos[2] += speed;
        break;
      case "ArrowLeft":
        pos[0] -= speed;
        break;
      case "ArrowRight":
        pos[0] += speed;
        break;
      case "PageUp":
        pos[1] += speed;
        break;
      case "PageDown":
        pos[1] -= speed;
        break;
      default:
        return;
    }
    e.preventDefault();
    state.updateObject(obj.id, { position: pos });
  }, []);

  return (
    <div className="flex h-full w-full gap-0">
      {/* Left: 3D Viewport */}
      <div className="flex-1 relative overflow-hidden">
        <SceneViewport onKeyDown={handleViewportKeyDown} />

        {/* Top-Center Interactive Transform & Tool HUD */}
        <div
          className="absolute top-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1 p-1 rounded-xl"
          style={{
            background: "rgba(8, 13, 24, 0.84)",
            backdropFilter: "blur(12px)",
            border: "1px solid rgba(255, 255, 255, 0.09)",
          }}
        >
          <button
            type="button"
            onClick={undo}
            disabled={!canUndo}
            className="p-1.5 rounded-lg text-[#8998AE] hover:text-[#E8EEF8] disabled:opacity-30 transition-colors"
            title="Undo (Ctrl+Z)"
          >
            <Undo2 size={14} />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={!canRedo}
            className="p-1.5 rounded-lg text-[#8998AE] hover:text-[#E8EEF8] disabled:opacity-30 transition-colors"
            title="Redo (Ctrl+Y)"
          >
            <Redo2 size={14} />
          </button>

          <div className="w-px h-4 bg-white/10 mx-0.5" />

          {(
            [
              { id: "translate", label: "Move (W)", icon: <Move size={13} /> },
              { id: "rotate", label: "Rotate (E)", icon: <RotateCw size={13} /> },
              { id: "scale", label: "Scale (R)", icon: <Maximize2 size={13} /> },
            ] as const
          ).map((mode) => {
            const active = gizmoMode === mode.id && !measureMode;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => {
                  setMeasureMode(false);
                  setGizmoMode(mode.id);
                }}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors"
                style={{
                  background: active ? "var(--primary)" : "transparent",
                  color: active ? "var(--primary-foreground, #080D18)" : "#8998AE",
                }}
                title={mode.label}
              >
                {mode.icon}
                <span className="hidden sm:inline">{mode.label.split(" ")[0]}</span>
              </button>
            );
          })}

          <div className="w-px h-4 bg-white/10 mx-0.5" />

          <button
            type="button"
            onClick={() => setMeasureMode(!measureMode)}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors"
            style={{
              background: measureMode ? "var(--primary)" : "transparent",
              color: measureMode ? "var(--primary-foreground, #080D18)" : "#8998AE",
            }}
            title="3D Distance Ruler (µm) — Click two points in scene"
          >
            <Ruler size={13} />
            <span className="hidden sm:inline">Measure</span>
          </button>

          {(measurePoints.length > 0 || measurements.length > 0) && (
            <button
              type="button"
              onClick={clearMeasurePoints}
              className="px-2 py-1 rounded-lg text-[10px] text-red-300 hover:bg-red-500/15"
              title="Clear all 3D rulers"
            >
              Clear ({measurements.length})
            </button>
          )}

          <div className="w-px h-4 bg-white/10 mx-0.5" />

          {(["iso", "top", "front", "side"] as const).map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => requestCameraPreset(preset)}
              className="px-2 py-1 rounded-lg text-[10px] font-mono uppercase text-[#8998AE] hover:text-[#32D5E8] hover:bg-white/[0.05] transition-colors"
              title={`Camera view: ${preset.toUpperCase()}`}
            >
              {preset}
            </button>
          ))}

          <button
            type="button"
            onClick={() => setAutoRotate(!autoRotate)}
            className="p-1.5 rounded-lg transition-colors"
            style={{
              background: autoRotate ? "rgba(50, 213, 232, 0.16)" : "transparent",
              color: autoRotate ? "#32D5E8" : "#8998AE",
            }}
            title="Toggle 3D Turntable Spin"
          >
            <RefreshCw size={13} className={autoRotate ? "animate-spin" : ""} />
          </button>

          <button
            type="button"
            onClick={handleQuickSnapshot}
            className="p-1.5 rounded-lg text-[#8998AE] hover:text-[#32D5E8] transition-colors"
            title="Capture Viewport PNG"
          >
            <Camera size={13} />
          </button>

          <button
            type="button"
            onClick={requestFocusSelected}
            className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-[#8998AE] hover:text-[#32D5E8] transition-colors"
            title="Frame Selected / Reset Camera (F)"
          >
            <Crosshair size={13} />
          </button>

          {selectedId && (
            <button
              type="button"
              onClick={() => removeObject(selectedId)}
              className="p-1.5 rounded-lg text-[#8998AE] hover:text-red-400 transition-colors"
              title="Delete Selected (Del)"
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>

        {/* Help overlay */}
        <button
          type="button"
          onClick={() => setShowHelp(!showHelp)}
          className="absolute bottom-4 left-4 z-10 p-2 rounded-lg transition-all"
          style={{
            background: "rgba(8, 13, 24, 0.8)",
            backdropFilter: "blur(8px)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            color: "#8998AE",
          }}
          title="Keyboard & Navigation Shortcuts"
        >
          <HelpCircle size={16} />
        </button>

        {showHelp && (
          <div
            className="absolute bottom-14 left-4 z-10 p-4 rounded-xl w-72"
            style={{
              background: "rgba(8, 13, 24, 0.92)",
              backdropFilter: "blur(20px)",
              border: "1px solid rgba(50, 213, 232, 0.25)",
            }}
          >
            <div className="text-xs font-semibold text-[#E8EEF8] mb-2">
              3D Studio Controls
            </div>
            <div className="space-y-1 text-[11px] text-[#8998AE]">
              <div><span className="text-[#32D5E8] font-mono">W / E / R</span> — Move / Rotate / Scale gizmo</div>
              <div><span className="text-[#32D5E8] font-mono">F</span> — Focus selected object</div>
              <div><span className="text-[#32D5E8] font-mono">Ctrl+Z / Ctrl+Y</span> — Undo / Redo</div>
              <div><span className="text-[#32D5E8] font-mono">Ctrl+D</span> — Duplicate selected object</div>
              <div><span className="text-[#32D5E8] font-mono">Arrows / PgUp-Dn</span> — Nudge selected object</div>
              <div><span className="text-[#32D5E8] font-mono">1–6</span> — Orthogonal camera presets</div>
              <div><span className="text-[#32D5E8] font-mono">Del</span> — Delete selected object</div>
              <div><span className="text-[#32D5E8] font-mono">Left / Right drag</span> — Orbit / Pan</div>
            </div>
            <button
              type="button"
              onClick={() => setShowHelp(false)}
              className="mt-2.5 text-[11px] text-[#32D5E8] hover:underline"
            >
              Close
            </button>
          </div>
        )}

        {/* Bottom contextual hint */}
        <div
          className="hidden md:block absolute bottom-4 left-1/2 -translate-x-1/2 z-10 text-[11px] px-4 py-1.5 rounded-lg"
          style={{
            background: "rgba(8, 13, 24, 0.78)",
            backdropFilter: "blur(8px)",
            border: "1px solid rgba(255,255,255,0.06)",
            color: "#8998AE",
          }}
        >
          {measureMode
            ? "Ruler active: click any two points in 3D space to measure distance in µm (Esc to exit)."
            : "Click any object to edit with the 3D gizmo • W/E/R switch transform mode • F frames selection."}
        </div>
      </div>

      {/* Right: Side Panel */}
      <div className="w-[308px] shrink-0 flex flex-col glass-sidebar border-l border-white/[0.07]">
        {/* Tab Bar */}
        <div className="flex gap-1 p-2 border-b border-white/[0.06]">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className="flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold transition-all flex-1 justify-center"
                style={{
                  background: active ? "var(--primary)" : "transparent",
                  color: active ? "var(--primary-foreground, #080D18)" : "#8998AE",
                }}
              >
                {tab.icon}
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-3.5">
          {activeTab === "models" && <ModelLibrary />}
          {activeTab === "tools" && <ToolsPanel />}
          {activeTab === "file" && <FilePanel />}
          {activeTab === "scene" && <SceneHierarchy />}
        </div>
      </div>
    </div>
  );
}
