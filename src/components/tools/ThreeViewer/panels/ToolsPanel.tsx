import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { useSceneStore, ClipAxis, MaterialStyle, BiologicalModelType } from "@/stores/sceneStore";
import { Sun, Palette, Grid3x3, Box, Trash2, Scissors, Copy, Ruler } from "lucide-react";
import { createBiologicalModel } from "../BiologicalModels";
import { loadCustomThreeAsset } from "../CustomModelLoader";
import { computeAssetMorphometry, MeshMorphometry } from "../meshMetrics";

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
  const showBoundingBoxes = useSceneStore((s) => s.showBoundingBoxes);
  const setShowBoundingBoxes = useSceneStore((s) => s.setShowBoundingBoxes);
  const snapToGrid = useSceneStore((s) => s.snapToGrid);
  const setSnapToGrid = useSceneStore((s) => s.setSnapToGrid);
  const clippingEnabled = useSceneStore((s) => s.clippingEnabled);
  const setClippingEnabled = useSceneStore((s) => s.setClippingEnabled);
  const clipAxis = useSceneStore((s) => s.clipAxis);
  const setClipAxis = useSceneStore((s) => s.setClipAxis);
  const clipOffset = useSceneStore((s) => s.clipOffset);
  const setClipOffset = useSceneStore((s) => s.setClipOffset);
  const measurements = useSceneStore((s) => s.measurements);
  const removeMeasurement = useSceneStore((s) => s.removeMeasurement);
  const clearMeasurePoints = useSceneStore((s) => s.clearMeasurePoints);

  const selectedObj = objects.find((o) => o.id === selectedId);
  const [nonUniformScale, setNonUniformScale] = useState(false);
  const [customMetrics, setCustomMetrics] = useState<MeshMorphometry | null>(null);

  // Sync non-uniform scale toggle cleanly if selected object already has non-uniform scale
  useEffect(() => {
    if (!selectedObj) return;
    const [sx, sy, sz] = selectedObj.scale;
    if (Math.abs(sx - sy) > 0.02 || Math.abs(sx - sz) > 0.02) {
      setNonUniformScale(true);
    }
  }, [selectedObj?.id]);

  // Compute live 3D Morphometry (Volume, Surface Area, Bounds)
  const proceduralMetrics = useMemo<MeshMorphometry | null>(() => {
    if (!selectedObj || selectedObj.modelType === "custom") return null;
    const asset = createBiologicalModel(selectedObj.modelType as BiologicalModelType, selectedObj.id);
    const m = computeAssetMorphometry(asset, selectedObj.scale);
    if (asset instanceof THREE.BufferGeometry) asset.dispose();
    return m;
  }, [selectedObj?.id, selectedObj?.modelType, selectedObj?.scale]);

  useEffect(() => {
    let alive = true;
    if (!selectedObj || selectedObj.modelType !== "custom" || !selectedObj.modelPath) {
      setCustomMetrics(null);
      return;
    }
    loadCustomThreeAsset(selectedObj.modelPath)
      .then((grp) => {
        if (alive) setCustomMetrics(computeAssetMorphometry(grp, selectedObj.scale));
      })
      .catch(() => {
        if (alive) setCustomMetrics(null);
      });
    return () => {
      alive = false;
    };
  }, [selectedObj?.id, selectedObj?.modelType, selectedObj?.modelPath, selectedObj?.scale]);

  const metrics = selectedObj?.modelType === "custom" ? customMetrics : proceduralMetrics;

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
              <input
                type="text"
                value={selectedObj.name}
                onChange={(e) => updateObject(selectedObj.id, { name: e.target.value })}
                className="input-field flex-1 text-xs font-semibold py-1 px-2"
              />
              <span className="text-[10px] font-mono text-[#32D5E8] shrink-0">
                {selectedObj.modelType}
              </span>
            </div>

            {/* Real-time 3D Quantitative Morphometry */}
            {metrics && (
              <div className="grid grid-cols-2 gap-1.5 p-2 rounded-lg bg-black/25 border border-white/[0.06] text-[10px] font-mono">
                <div>
                  <span className="text-[#8998AE] block">Volume</span>
                  <strong className="text-emerald-400">{metrics.volumeUm3.toFixed(2)} µm³</strong>
                </div>
                <div>
                  <span className="text-[#8998AE] block">Surface Area</span>
                  <strong className="text-[#32D5E8]">{metrics.surfaceAreaUm2.toFixed(2)} µm²</strong>
                </div>
                <div className="col-span-2 text-[#8998AE]">
                  Bounds: <span className="text-[#E8EEF8]">{metrics.boundsUm.map((v) => v.toFixed(1)).join(" × ")} µm</span>
                </div>
              </div>
            )}

            {/* Scale (Uniform or Independent XYZ) */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] text-[#8998AE]">
                  Scale: {selectedObj.scale[0].toFixed(2)}×
                </label>
                <button
                  type="button"
                  onClick={() => setNonUniformScale((v) => !v)}
                  className="text-[10px] text-[#32D5E8] hover:underline"
                >
                  {nonUniformScale ? "Lock XYZ" : "Split XYZ"}
                </button>
              </div>
              {!nonUniformScale ? (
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
              ) : (
                <div className="grid grid-cols-3 gap-1.5">
                  {(["X", "Y", "Z"] as const).map((ax, i) => (
                    <div key={ax}>
                      <span className="text-[10px] text-white/40">{ax}</span>
                      <input
                        type="number"
                        step={0.1}
                        min={0.1}
                        value={Number(selectedObj.scale[i].toFixed(2))}
                        onChange={(e) => {
                          const v = Math.max(0.05, parseFloat(e.target.value));
                          if (Number.isNaN(v)) return;
                          const sc = [...selectedObj.scale] as [number, number, number];
                          sc[i] = v;
                          updateObject(selectedObj.id, { scale: sc });
                        }}
                        className="input-field w-full text-center text-xs py-1"
                      />
                    </div>
                  ))}
                </div>
              )}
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

              {selectedObj.modelType === "custom" && (
                <label className="flex items-center justify-between cursor-pointer pt-1">
                  <span className="text-[11px] text-[#E8EEF8]">Preserve Original PBR/Textures</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateObject(
                        selectedObj.id,
                        { preserveOriginalMaterial: !selectedObj.preserveOriginalMaterial },
                        true
                      )
                    }
                    className="toggle-track"
                    data-state={selectedObj.preserveOriginalMaterial ? "on" : "off"}
                  >
                    <div className="toggle-thumb" />
                  </button>
                </label>
              )}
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
                        const raw = e.target.value;
                        if (raw === "" || raw === "-") return;
                        const val = parseFloat(raw);
                        if (Number.isNaN(val)) return;
                        const pos = [...selectedObj.position] as [number, number, number];
                        pos[i] = val;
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
                        const raw = e.target.value;
                        if (raw === "" || raw === "-") return;
                        const deg = parseFloat(raw);
                        if (Number.isNaN(deg)) return;
                        const rot = [...selectedObj.rotation] as [number, number, number];
                        rot[i] = deg * DEG_TO_RAD;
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

      {/* Saved 3D Ruler Measurements */}
      {measurements.length > 0 && (
        <div>
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Ruler size={14} className="text-[#32D5E8]" />
              <span className="text-xs font-medium text-white/60 uppercase tracking-wider">
                3D Rulers ({measurements.length})
              </span>
            </div>
            <button
              type="button"
              onClick={clearMeasurePoints}
              className="text-[10px] text-[#F16B75] hover:underline"
            >
              Clear All
            </button>
          </div>
          <div className="space-y-1 glass-card-static p-2.5 rounded-xl max-h-32 overflow-y-auto">
            {measurements.map((m, i) => (
              <div key={m.id} className="flex items-center justify-between text-[11px] font-mono">
                <span className="text-[#8998AE]">R{i + 1}</span>
                <span className="text-emerald-400 font-semibold">{m.distanceUm.toFixed(2)} µm</span>
                <button
                  type="button"
                  onClick={() => removeMeasurement(m.id)}
                  className="p-0.5 text-[#F16B75] hover:bg-red-500/15 rounded"
                  title="Delete ruler"
                >
                  <Trash2 size={11} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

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

      {/* Display & Precision Options */}
      <div>
        <div className="flex items-center gap-2 mb-2">
          <Grid3x3 size={14} className="text-white/50" />
          <span className="text-xs font-medium text-white/60 uppercase tracking-wider">
            Display & Precision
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
            <span className="text-xs text-[#E8EEF8]">All Bounding Boxes</span>
            <button
              type="button"
              onClick={() => setShowBoundingBoxes(!showBoundingBoxes)}
              className="toggle-track"
              data-state={showBoundingBoxes ? "on" : "off"}
            >
              <div className="toggle-thumb" />
            </button>
          </label>
          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-xs text-[#E8EEF8]">Snap Gizmo (1 µm / 15°)</span>
            <button
              type="button"
              onClick={() => setSnapToGrid(!snapToGrid)}
              className="toggle-track"
              data-state={snapToGrid ? "on" : "off"}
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
