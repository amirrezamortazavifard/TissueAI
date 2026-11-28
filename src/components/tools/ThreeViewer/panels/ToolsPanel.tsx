import { useSceneStore, ClipAxis, MaterialStyle } from "@/stores/sceneStore";
import { Sun, Palette, Grid3x3, Box, Trash2, Scissors, Copy } from "lucide-react";

const COLOR_PRESETS = [
  { name: "Cyan", color: "#32D5E8" },
  { name: "Red", color: "#E57373" },
  { name: "Green", color: "#81C784" },
  { name: "Blue", color: "#64B5F6" },
  { name: "Pink", color: "#F06292" },
  { name: "Orange", color: "#FFB74D" },
  { name: "Purple", color: "#CE93D8" },
  { name: "Yellow", color: "#FFF176" },
];

const BG_PRESETS = [
  { name: "TissueAI Dark", color: "#080D18" },
  { name: "Deep Slate", color: "#0B1220" },
  { name: "Pure Black", color: "#000000" },
  { name: "Charcoal", color: "#1E293B" },
  { name: "Brightfield White", color: "#F8FAFC" },
  { name: "Sky", color: "#CBD5E1" },
];

const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;

export default function ToolsPanel() {
  const selectedId = useSceneStore((s) => s.selectedId);
  const objects = useSceneStore((s) => s.objects);
  const updateObject = useSceneStore((s) => s.updateObject);
  const removeObject = useSceneStore((s) => s.removeObject);
  const duplicateObject = useSceneStore((s) => s.duplicateObject);
  const backgroundColor = useSceneStore((s) => s.backgroundColor);
  const setBackgroundColor = useSceneStore((s) => s.setBackgroundColor);
  const showGrid = useSceneStore((s) => s.showGrid);
  const setShowGrid = useSceneStore((s) => s.setShowGrid);
  const lightIntensity = useSceneStore((s) => s.lightIntensity);
  const setLightIntensity = useSceneStore((s) => s.setLightIntensity);
  const ambientIntensity = useSceneStore((s) => s.ambientIntensity);
  const setAmbientIntensity = useSceneStore((s) => s.setAmbientIntensity);
  const showLabels = useSceneStore((s) => s.showLabels);
  const setShowLabels = useSceneStore((s) => s.setShowLabels);
  const wireframeMode = useSceneStore((s) => s.wireframeMode);
  const setWireframeMode = useSceneStore((s) => s.setWireframeMode);
  const clippingEnabled = useSceneStore((s) => s.clippingEnabled);
  const setClippingEnabled = useSceneStore((s) => s.setClippingEnabled);
  const clipAxis = useSceneStore((s) => s.clipAxis);
  const setClipAxis = useSceneStore((s) => s.setClipAxis);
  const clipOffset = useSceneStore((s) => s.clipOffset);
  const setClipOffset = useSceneStore((s) => s.setClipOffset);

  const selectedObj = objects.find((o) => o.id === selectedId);

  return (
    <div className="space-y-4">
      {/* Selected Object Inspector */}
      <div>
        <div className="flex items-center gap-2 mb-2">
          <Box size={14} className="text-[#32D5E8]" />
          <span className="text-xs font-medium text-white/60 uppercase tracking-wider">
            Object Inspector
          </span>
        </div>

        {selectedObj ? (
          <div className="space-y-3 glass-card-static p-3 rounded-xl">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[#E8EEF8] truncate">
                {selectedObj.name}
              </div>
              <span className="text-[10px] font-mono text-[#32D5E8] shrink-0">
                {selectedObj.modelType}
              </span>
            </div>

            {/* Uniform Scale */}
            <div>
              <label className="text-[11px] text-[#8998AE] mb-1 block">
                Scale: {selectedObj.scale[0].toFixed(2)}×
              </label>
              <input
                type="range"
                min={0.1}
                max={5}
                step={0.05}
                value={selectedObj.scale[0]}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  updateObject(selectedObj.id, { scale: [v, v, v] });
                }}
                className="w-full"
              />
            </div>

            {/* Opacity & Material Style */}
            <div className="space-y-2">
              <div>
                <label className="text-[11px] text-[#8998AE] mb-1 block">
                  Opacity: {Math.round((selectedObj.opacity ?? 0.92) * 100)}%
                </label>
                <input
                  type="range"
                  min={0.15}
                  max={1}
                  step={0.05}
                  value={selectedObj.opacity ?? 0.92}
                  onChange={(e) =>
                    updateObject(selectedObj.id, { opacity: parseFloat(e.target.value) })
                  }
                  className="w-full"
                />
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {(["standard", "membrane"] as MaterialStyle[]).map((style) => {
                  const active = (selectedObj.materialStyle ?? "standard") === style;
                  return (
                    <button
                      key={style}
                      type="button"
                      onClick={() => updateObject(selectedObj.id, { materialStyle: style }, true)}
                      className="py-1 rounded-lg text-[11px] font-semibold capitalize transition-colors"
                      style={{
                        background: active ? "rgba(50, 213, 232, 0.16)" : "rgba(255,255,255,0.04)",
                        border: `1px solid ${active ? "rgba(50,213,232,0.4)" : "rgba(255,255,255,0.08)"}`,
                        color: active ? "#32D5E8" : "#8998AE",
                      }}
                    >
                      {style === "membrane" ? "Membrane" : "Solid"}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Color */}
            <div>
              <label className="text-[11px] text-[#8998AE] mb-1.5 block">Color</label>
              <div className="flex flex-wrap gap-1.5">
                {COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset.color}
                    type="button"
                    onClick={() => updateObject(selectedObj.id, { color: preset.color }, true)}
                    className="w-6 h-6 rounded-md transition-transform hover:scale-110"
                    style={{
                      background: preset.color,
                      border:
                        selectedObj.color === preset.color
                          ? "2px solid white"
                          : "1px solid rgba(255,255,255,0.15)",
                    }}
                    title={preset.name}
                  />
                ))}
                <input
                  type="color"
                  value={selectedObj.color}
                  onChange={(e) => updateObject(selectedObj.id, { color: e.target.value })}
                  className="w-6 h-6 rounded-md cursor-pointer border border-white/10"
                  title="Custom color"
                />
              </div>
            </div>

            {/* Position (µm) */}
            <div>
              <label className="text-[11px] text-[#8998AE] mb-1 block">Position (µm)</label>
              <div className="grid grid-cols-3 gap-1.5">
                {(["X", "Y", "Z"] as const).map((axis, i) => (
                  <div key={axis}>
                    <span className="text-[10px] text-white/40">{axis}</span>
                    <input
                      type="number"
                      step="0.5"
                      value={Number(selectedObj.position[i].toFixed(1))}
                      onChange={(e) => {
                        const pos = [...selectedObj.position] as [number, number, number];
                        pos[i] = parseFloat(e.target.value) || 0;
                        updateObject(selectedObj.id, { position: pos });
                      }}
                      className="input-field w-full text-center text-xs py-1"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Rotation (degrees) */}
            <div>
              <label className="text-[11px] text-[#8998AE] mb-1 block">Rotation (°)</label>
              <div className="grid grid-cols-3 gap-1.5">
                {(["X", "Y", "Z"] as const).map((axis, i) => (
                  <div key={axis}>
                    <span className="text-[10px] text-white/40">{axis}</span>
                    <input
                      type="number"
                      step="5"
                      value={Math.round(selectedObj.rotation[i] * RAD_TO_DEG)}
                      onChange={(e) => {
                        const rot = [...selectedObj.rotation] as [number, number, number];
                        rot[i] = (parseFloat(e.target.value) || 0) * DEG_TO_RAD;
                        updateObject(selectedObj.id, { rotation: rot });
                      }}
                      className="input-field w-full text-center text-xs py-1"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Per-object actions */}
            <div className="flex gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => duplicateObject(selectedObj.id)}
                className="btn-glass flex-1 text-xs py-1.5"
              >
                <Copy size={12} /> Clone
              </button>
              <button
                type="button"
                onClick={() => removeObject(selectedObj.id)}
                className="btn-danger flex-1 text-xs py-1.5"
              >
                <Trash2 size={12} /> Delete
              </button>
            </div>
          </div>
        ) : (
          <div className="text-xs text-[#8998AE] py-3 text-center glass-card-static rounded-xl">
            Select any object in 3D view or Scene tab
          </div>
        )}
      </div>

      {/* Cross-Section Clipping Plane */}
      <div>
        <div className="flex items-center gap-2 mb-2">
          <Scissors size={14} className="text-[#32D5E8]" />
          <span className="text-xs font-medium text-white/60 uppercase tracking-wider">
            Section Cut (Clipping)
          </span>
        </div>
        <div className="space-y-2.5 glass-card-static p-3 rounded-xl">
          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-xs text-[#E8EEF8]">Enable Section Plane</span>
            <button
              type="button"
              onClick={() => setClippingEnabled(!clippingEnabled)}
              className="toggle-track"
              data-state={clippingEnabled ? "on" : "off"}
            >
              <div className="toggle-thumb" />
            </button>
          </label>
          {clippingEnabled && (
            <>
              <div className="grid grid-cols-3 gap-1">
                {(["x", "y", "z"] as ClipAxis[]).map((ax) => (
                  <button
                    key={ax}
                    type="button"
                    onClick={() => setClipAxis(ax)}
                    className="py-1 rounded text-[11px] font-mono uppercase font-semibold"
                    style={{
                      background: clipAxis === ax ? "var(--primary)" : "rgba(255,255,255,0.05)",
                      color: clipAxis === ax ? "var(--primary-foreground, #080D18)" : "#8998AE",
                    }}
                  >
                    {ax}-axis
                  </button>
                ))}
              </div>
              <div>
                <label className="text-[11px] text-[#8998AE] mb-1 block">
                  Cut Depth: {clipOffset.toFixed(1)} µm
                </label>
                <input
                  type="range"
                  min={-25}
                  max={25}
                  step={0.25}
                  value={clipOffset}
                  onChange={(e) => setClipOffset(parseFloat(e.target.value))}
                  className="w-full"
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* Lighting */}
      <div>
        <div className="flex items-center gap-2 mb-2">
          <Sun size={14} className="text-white/50" />
          <span className="text-xs font-medium text-white/60 uppercase tracking-wider">
            Lighting
          </span>
        </div>
        <div className="space-y-2 glass-card-static p-3 rounded-xl">
          <div>
            <label className="text-[11px] text-[#8998AE] mb-1 block">
              Key Light: {lightIntensity.toFixed(1)}
            </label>
            <input
              type="range"
              min={0}
              max={3}
              step={0.1}
              value={lightIntensity}
              onChange={(e) => setLightIntensity(parseFloat(e.target.value))}
              className="w-full"
            />
          </div>
          <div>
            <label className="text-[11px] text-[#8998AE] mb-1 block">
              Ambient Fill: {ambientIntensity.toFixed(1)}
            </label>
            <input
              type="range"
              min={0}
              max={2}
              step={0.1}
              value={ambientIntensity}
              onChange={(e) => setAmbientIntensity(parseFloat(e.target.value))}
              className="w-full"
            />
          </div>
        </div>
      </div>

      {/* Viewport Background */}
      <div>
        <div className="flex items-center gap-2 mb-2">
          <Palette size={14} className="text-white/50" />
          <span className="text-xs font-medium text-white/60 uppercase tracking-wider">
            Viewport Background
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {BG_PRESETS.map((preset) => (
            <button
              key={preset.color}
              type="button"
              onClick={() => setBackgroundColor(preset.color)}
              className="w-7 h-7 rounded-lg transition-transform hover:scale-110"
              style={{
                background: preset.color,
                border:
                  backgroundColor === preset.color
                    ? "2px solid #32D5E8"
                    : "1px solid rgba(255,255,255,0.18)",
              }}
              title={preset.name}
            />
          ))}
        </div>
      </div>

      {/* Display Options */}
      <div>
        <div className="flex items-center gap-2 mb-2">
          <Grid3x3 size={14} className="text-white/50" />
          <span className="text-xs font-medium text-white/60 uppercase tracking-wider">
            Display
          </span>
        </div>
        <div className="space-y-2 glass-card-static p-3 rounded-xl">
          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-xs text-[#E8EEF8]">Reference Grid (µm)</span>
            <button
              type="button"
              onClick={() => setShowGrid(!showGrid)}
              className="toggle-track"
              data-state={showGrid ? "on" : "off"}
            >
              <div className="toggle-thumb" />
            </button>
          </label>
          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-xs text-[#E8EEF8]">Floating Labels</span>
            <button
              type="button"
              onClick={() => setShowLabels(!showLabels)}
              className="toggle-track"
              data-state={showLabels ? "on" : "off"}
            >
              <div className="toggle-thumb" />
            </button>
          </label>
          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-xs text-[#E8EEF8]">Global Wireframe</span>
            <button
              type="button"
              onClick={() => setWireframeMode(!wireframeMode)}
              className="toggle-track"
              data-state={wireframeMode ? "on" : "off"}
            >
              <div className="toggle-thumb" />
            </button>
          </label>
        </div>
      </div>
    </div>
  );
}
