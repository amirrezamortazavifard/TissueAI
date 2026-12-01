import { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Droplets,
  Eraser,
  Flame,
  Image as ImageIcon,
  MousePointer,
  Pentagon,
  Pipette,
  Play,
  RotateCcw,
  Save,
  Target,
  Trash2,
  Undo2,
  Redo2,
  Circle,
  GitCompare,
  Sparkles,
} from "lucide-react";
import {
  ColorAnalysisProfile,
  ColorHistogramData,
  ColorImageInfo,
  ColorRoiItem,
  ColorSpace,
  CustomStainVectorsInput,
  IhcThresholds,
  STAIN_TYPES,
  ToolMode,
} from "./types";

interface ColorLeftPanelProps {
  imageInfo: ColorImageInfo | null;
  toolMode: ToolMode;
  seedTolerance: number;
  brushRadius: number;
  colorSpace: ColorSpace;
  clusterCount: number;
  excludeBackground: boolean;
  colorThreshold: number;
  stainType: string;
  ihcThresholds: IhcThresholds;
  customStain: CustomStainVectorsInput | null;
  stainPickTarget: "stain1" | "stain2" | "bg" | null;
  rois: ColorRoiItem[];
  histogram: ColorHistogramData | null;
  profiles: ColorAnalysisProfile[];
  heatmapRadius: number;
  heatmapOpacity: number;
  canUndo: boolean;
  canRedo: boolean;
  isProcessing: boolean;
  hasColors: boolean;
  hasSelectedClusters: boolean;
  onPickImage: () => void;
  onChangeToolMode: (m: ToolMode) => void;
  onChangeSeedTolerance: (v: number) => void;
  onChangeBrushRadius: (v: number) => void;
  onChangeColorSpace: (s: ColorSpace) => void;
  onChangeClusterCount: (v: number) => void;
  onToggleExcludeBackground: (v: boolean) => void;
  onChangeColorThreshold: (v: number) => void;
  onAnalyzeColors: () => void;
  onChangeStainType: (s: string) => void;
  onChangeIhcThresholds: (t: IhcThresholds) => void;
  onDeconvolve: () => void;
  onStartStainPick: (target: "stain1" | "stain2" | "bg") => void;
  onClearCustomStain: () => void;
  onRenameRoi: (id: string, name: string) => void;
  onDeleteRoi: (id: string) => void;
  onClearRois: () => void;
  onCompareRois: () => void;
  onSaveProfile: (name: string) => void;
  onLoadProfile: (p: ColorAnalysisProfile) => void;
  onDeleteProfile: (id: string) => void;
  onCountObjects: () => void;
  onChangeHeatmapRadius: (v: number) => void;
  onChangeHeatmapOpacity: (v: number) => void;
  onGenerateHeatmap: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onResetToOriginal: () => void;
}

export default function ColorLeftPanel({
  imageInfo,
  toolMode,
  seedTolerance,
  brushRadius,
  colorSpace,
  clusterCount,
  excludeBackground,
  colorThreshold,
  stainType,
  ihcThresholds,
  customStain,
  stainPickTarget,
  rois,
  histogram,
  profiles,
  heatmapRadius,
  heatmapOpacity,
  canUndo,
  canRedo,
  isProcessing,
  hasColors,
  hasSelectedClusters,
  onPickImage,
  onChangeToolMode,
  onChangeSeedTolerance,
  onChangeBrushRadius,
  onChangeColorSpace,
  onChangeClusterCount,
  onToggleExcludeBackground,
  onChangeColorThreshold,
  onAnalyzeColors,
  onChangeStainType,
  onChangeIhcThresholds,
  onDeconvolve,
  onStartStainPick,
  onClearCustomStain,
  onRenameRoi,
  onDeleteRoi,
  onClearRois,
  onCompareRois,
  onSaveProfile,
  onLoadProfile,
  onDeleteProfile,
  onCountObjects,
  onChangeHeatmapRadius,
  onChangeHeatmapOpacity,
  onGenerateHeatmap,
  onUndo,
  onRedo,
  onResetToOriginal,
}: ColorLeftPanelProps) {
  const [openStep, setOpenStep] = useState<1 | 2 | 3>(2);
  const [histMode, setHistMode] = useState<"rgb" | "od">("rgb");
  const [profileName, setProfileName] = useState("");

  const renderHistSvg = () => {
    if (!histogram || histogram.bins === 0) return null;
    const W = 236;
    const H = 64;
    const toPath = (arr: number[], maxVal: number) => {
      if (arr.length === 0 || maxVal <= 0) return "";
      return arr
        .map((v, i) => {
          const x = (i / (arr.length - 1)) * W;
          const y = H - (v / maxVal) * (H - 6) - 2;
          return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(" ");
    };
    if (histMode === "od") {
      const maxOd = Math.max(1, ...histogram.od);
      return (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-16 rounded-lg bg-black/30">
          <path d={toPath(histogram.od, maxOd)} fill="none" stroke="#32D5E8" strokeWidth="1.6" />
        </svg>
      );
    }
    const maxRgb = Math.max(1, ...histogram.r, ...histogram.g, ...histogram.b);
    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-16 rounded-lg bg-black/30">
        <path d={toPath(histogram.r, maxRgb)} fill="none" stroke="#EF4444" strokeWidth="1.3" opacity="0.85" />
        <path d={toPath(histogram.g, maxRgb)} fill="none" stroke="#22C55E" strokeWidth="1.3" opacity="0.85" />
        <path d={toPath(histogram.b, maxRgb)} fill="none" stroke="#3B82F6" strokeWidth="1.3" opacity="0.85" />
      </svg>
    );
  };

  return (
    <div className="w-[295px] shrink-0 glass-panel p-3.5 flex flex-col gap-2.5 overflow-y-auto">
      {/* Header + Image Card */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-bold truncate" style={{ color: "var(--text-1)" }}>
            {imageInfo
              ? imageInfo.file_path.split("\\").pop()?.split("/").pop()
              : "No slide loaded"}
          </p>
          <p className="text-[9.5px]" style={{ color: "var(--text-4)" }}>
            {imageInfo
              ? `${imageInfo.width}×${imageInfo.height}px${imageInfo.is_calibrated ? ` • ${imageInfo.mpp_x.toFixed(3)} µm/px` : ""}`
              : "Load image or drop on canvas"}
          </p>
        </div>
        <button
          onClick={onPickImage}
          className="px-2.5 py-1.5 rounded-lg text-[10px] font-semibold shrink-0 flex items-center gap-1"
          style={{
            color: "#32D5E8",
            background: "rgba(50,213,232,0.12)",
            border: "1px solid rgba(50,213,232,0.28)",
          }}
        >
          <ImageIcon size={12} /> {imageInfo ? "Change" : "Open"}
        </button>
      </div>

      {/* Step 1: Setup, Canvas Tools & Multi-ROI */}
      <div className="rounded-xl overflow-hidden" style={{ border: "1px solid var(--border-1)", background: "var(--bg-1)" }}>
        <button
          onClick={() => setOpenStep(1)}
          className="w-full px-3 py-2 flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider"
          style={{ color: openStep === 1 ? "#32D5E8" : "var(--text-3)" }}
        >
          <span>1. Setup, Tools & ROI ({rois.length})</span>
          {openStep === 1 ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
        {openStep === 1 && (
          <div className="px-3 pb-3 space-y-2.5">
            <div className="grid grid-cols-5 gap-1">
              {(
                [
                  { mode: "select" as ToolMode, icon: <MousePointer size={12} />, label: "Pan" },
                  { mode: "roi" as ToolMode, icon: <Circle size={12} />, label: "Oval" },
                  { mode: "polygon" as ToolMode, icon: <Pentagon size={12} />, label: "Poly" },
                  { mode: "eyedropper" as ToolMode, icon: <Pipette size={12} />, label: "Pick" },
                  { mode: "eraser" as ToolMode, icon: <Eraser size={12} />, label: "Erase" },
                ]
              ).map((t) => (
                <button
                  key={t.mode}
                  onClick={() => onChangeToolMode(t.mode)}
                  className="flex flex-col items-center justify-center py-1.5 rounded-lg text-[9.5px] font-semibold"
                  style={{
                    background: toolMode === t.mode ? "rgba(50,213,232,0.16)" : "transparent",
                    color: toolMode === t.mode ? "#32D5E8" : "var(--text-4)",
                  }}
                >
                  {t.icon}
                  <span className="mt-0.5">{t.label}</span>
                </button>
              ))}
            </div>

            {toolMode === "eyedropper" && (
              <div>
                <div className="flex justify-between text-[9.5px] mb-1">
                  <span style={{ color: "var(--text-4)" }}>Seed Tolerance</span>
                  <span className="text-[#32D5E8] font-bold">{seedTolerance}</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={80}
                  value={seedTolerance}
                  onChange={(e) => onChangeSeedTolerance(Number(e.target.value))}
                />
              </div>
            )}

            {toolMode === "eraser" && (
              <div>
                <div className="flex justify-between text-[9.5px] mb-1">
                  <span style={{ color: "var(--text-4)" }}>Erase Brush Radius</span>
                  <span className="text-[#32D5E8] font-bold">{brushRadius} px</span>
                </div>
                <input
                  type="range"
                  min={3}
                  max={35}
                  value={brushRadius}
                  onChange={(e) => onChangeBrushRadius(Number(e.target.value))}
                />
              </div>
            )}

            {/* Multi-ROI Manager */}
            <div className="pt-1.5 space-y-1.5" style={{ borderTop: "1px solid var(--border-2)" }}>
              <div className="flex items-center justify-between">
                <span className="text-[9.5px] font-semibold uppercase" style={{ color: "var(--text-4)" }}>
                  Active ROIs ({rois.length})
                </span>
                {rois.length > 0 && (
                  <button onClick={onClearRois} className="text-[9.5px] text-rose-400 hover:underline">
                    Clear All
                  </button>
                )}
              </div>
              {rois.length === 0 ? (
                <p className="text-[9.5px]" style={{ color: "var(--text-5)" }}>
                  Use Oval or Poly tool on canvas to define regions.
                </p>
              ) : (
                <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
                  {rois.map((r) => (
                    <div key={r.id} className="flex items-center gap-1.5 text-[10px]">
                      <span className="px-1 py-0.5 rounded bg-white/5 text-[8.5px] uppercase text-[#32D5E8]">
                        {r.kind === "polygon" ? "Poly" : "Oval"}
                      </span>
                      <input
                        value={r.name}
                        onChange={(e) => onRenameRoi(r.id, e.target.value)}
                        className="glass-input flex-1 text-[10px] py-0.5 px-1.5"
                      />
                      <button
                        onClick={() => onDeleteRoi(r.id)}
                        className="p-1 text-rose-400/70 hover:text-rose-400"
                        title="Remove ROI"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {rois.length >= 2 && (
                <button
                  onClick={onCompareRois}
                  disabled={!imageInfo || isProcessing}
                  className="btn-glass w-full py-1.5 text-[10px] font-semibold flex items-center justify-center gap-1.5"
                >
                  <GitCompare size={12} /> Compare {rois.length} ROIs
                </button>
              )}
            </div>

            {/* Custom Stain 3-Point Calibration */}
            <div className="pt-1.5 space-y-1.5" style={{ borderTop: "1px solid var(--border-2)" }}>
              <div className="flex items-center justify-between">
                <span className="text-[9.5px] font-semibold uppercase" style={{ color: "var(--text-4)" }}>
                  Custom Stain Matrix
                </span>
                {customStain && (
                  <button onClick={onClearCustomStain} className="text-[9.5px] text-amber-400 hover:underline">
                    Reset
                  </button>
                )}
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { key: "stain1" as const, label: "Stain 1", rgb: customStain?.stain1_rgb },
                    { key: "stain2" as const, label: "Stain 2", rgb: customStain?.stain2_rgb },
                    { key: "bg" as const, label: "BG", rgb: customStain?.bg_rgb },
                  ]
                ).map((item) => (
                  <button
                    key={item.key}
                    disabled={!imageInfo}
                    onClick={() => onStartStainPick(item.key)}
                    className="py-1 px-1.5 rounded-lg text-[9.5px] font-semibold flex items-center justify-center gap-1 border"
                    style={{
                      borderColor:
                        stainPickTarget === item.key ? "#32D5E8" : "var(--border-2)",
                      background:
                        stainPickTarget === item.key ? "rgba(50,213,232,0.14)" : "transparent",
                      color: "var(--text-2)",
                    }}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-white/25 shrink-0"
                      style={{
                        background: item.rgb
                          ? `rgb(${item.rgb[0]},${item.rgb[1]},${item.rgb[2]})`
                          : "transparent",
                      }}
                    />
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Step 2: Color Clustering, Histogram & Stain Deconvolution */}
      <div className="rounded-xl overflow-hidden" style={{ border: "1px solid var(--border-1)", background: "var(--bg-1)" }}>
        <button
          onClick={() => setOpenStep(2)}
          className="w-full px-3 py-2 flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider"
          style={{ color: openStep === 2 ? "#32D5E8" : "var(--text-3)" }}
        >
          <span>2. Color & Stain</span>
          {openStep === 2 ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
        {openStep === 2 && (
          <div className="px-3 pb-3 space-y-2.5">
            {/* Color Space Selector */}
            <div>
              <span className="text-[9.5px] font-semibold uppercase block mb-1" style={{ color: "var(--text-4)" }}>
                Clustering Color Space
              </span>
              <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg" style={{ background: "var(--bg-2)" }}>
                {(["rgb", "lab", "hsv"] as ColorSpace[]).map((sp) => (
                  <button
                    key={sp}
                    onClick={() => onChangeColorSpace(sp)}
                    className="py-1 rounded-md text-[10px] font-bold uppercase transition-all"
                    style={{
                      background: colorSpace === sp ? "rgba(50,213,232,0.2)" : "transparent",
                      color: colorSpace === sp ? "#32D5E8" : "var(--text-4)",
                    }}
                  >
                    {sp === "lab" ? "CIELAB" : sp.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <span style={{ color: "var(--text-4)" }} className="text-[10px] font-semibold uppercase">
                  Clusters (k)
                </span>
                <span className="text-[11px] font-bold text-[#32D5E8] tabular-nums">{clusterCount}</span>
              </div>
              <input
                type="range"
                min={2}
                max={12}
                value={clusterCount}
                onChange={(e) => onChangeClusterCount(Number(e.target.value))}
              />
            </div>

            <label className="flex items-center justify-between text-[10.5px] cursor-pointer">
              <span style={{ color: "var(--text-3)" }}>Exclude Bright Background</span>
              <input
                type="checkbox"
                checked={excludeBackground}
                onChange={(e) => onToggleExcludeBackground(e.target.checked)}
              />
            </label>

            <div>
              <div className="flex justify-between text-[9.5px] mb-1">
                <span style={{ color: "var(--text-4)" }}>BG / Match Threshold</span>
                <span className="text-[#32D5E8] font-bold tabular-nums">{colorThreshold}</span>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                value={colorThreshold}
                onChange={(e) => onChangeColorThreshold(Number(e.target.value))}
              />
            </div>

            <button
              onClick={onAnalyzeColors}
              disabled={!imageInfo || isProcessing}
              className="btn-primary w-full py-2 text-[11px] flex items-center justify-center gap-1.5"
            >
              <Play size={13} /> Analyze Colors ({colorSpace.toUpperCase()})
            </button>

            {/* Live RGB / OD Histogram */}
            {histogram && (
              <div className="pt-1.5 space-y-1" style={{ borderTop: "1px solid var(--border-2)" }}>
                <div className="flex items-center justify-between">
                  <span className="text-[9.5px] font-semibold uppercase" style={{ color: "var(--text-4)" }}>
                    Histogram
                  </span>
                  <div className="flex gap-1">
                    {(["rgb", "od"] as const).map((m) => (
                      <button
                        key={m}
                        onClick={() => setHistMode(m)}
                        className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase"
                        style={{
                          background: histMode === m ? "rgba(50,213,232,0.18)" : "transparent",
                          color: histMode === m ? "#32D5E8" : "var(--text-4)",
                        }}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>
                {renderHistSvg()}
              </div>
            )}

            {/* Stain Deconvolution + Live IHC Thresholds */}
            <div className="pt-1.5 space-y-2" style={{ borderTop: "1px solid var(--border-2)" }}>
              <span className="text-[9.5px] font-semibold uppercase block" style={{ color: "var(--text-4)" }}>
                Stain Deconvolution & IHC
              </span>
              <select
                value={stainType}
                onChange={(e) => onChangeStainType(e.target.value)}
                disabled={Boolean(customStain)}
                className="glass-input w-full text-[10.5px] py-1.5 px-2.5"
              >
                {STAIN_TYPES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              <div className="space-y-1.5 text-[9.5px]">
                <div className="flex justify-between">
                  <span className="text-yellow-400">+1 Weak OD</span>
                  <span className="font-mono">{ihcThresholds.weak.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={0.50}
                  step={0.01}
                  value={ihcThresholds.weak}
                  onChange={(e) => {
                    const weak = Number(e.target.value);
                    onChangeIhcThresholds({
                      weak,
                      moderate: Math.max(ihcThresholds.moderate, +(weak + 0.05).toFixed(2)),
                      strong: Math.max(ihcThresholds.strong, +(weak + 0.15).toFixed(2)),
                    });
                  }}
                />
                <div className="flex justify-between">
                  <span className="text-orange-400">+2 Moderate OD</span>
                  <span className="font-mono">{ihcThresholds.moderate.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.15}
                  max={0.90}
                  step={0.01}
                  value={ihcThresholds.moderate}
                  onChange={(e) => {
                    const moderate = Number(e.target.value);
                    onChangeIhcThresholds({
                      weak: Math.min(ihcThresholds.weak, +(moderate - 0.05).toFixed(2)),
                      moderate,
                      strong: Math.max(ihcThresholds.strong, +(moderate + 0.05).toFixed(2)),
                    });
                  }}
                />
                <div className="flex justify-between">
                  <span className="text-red-400">+3 Strong OD</span>
                  <span className="font-mono">{ihcThresholds.strong.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.30}
                  max={1.40}
                  step={0.01}
                  value={ihcThresholds.strong}
                  onChange={(e) => {
                    const strong = Number(e.target.value);
                    onChangeIhcThresholds({
                      ...ihcThresholds,
                      strong: Math.max(strong, +(ihcThresholds.moderate + 0.05).toFixed(2)),
                    });
                  }}
                />
              </div>

              <button
                onClick={onDeconvolve}
                disabled={!imageInfo || isProcessing}
                className="btn-glass w-full py-1.5 text-[10.5px] font-semibold flex items-center justify-center gap-1.5"
              >
                <Droplets size={13} /> {customStain ? "Deconvolve (Custom)" : "Deconvolve Stains"}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Step 3: Objects, Heatmap & Analysis Profiles */}
      <div className="rounded-xl overflow-hidden" style={{ border: "1px solid var(--border-1)", background: "var(--bg-1)" }}>
        <button
          onClick={() => setOpenStep(3)}
          className="w-full px-3 py-2 flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider"
          style={{ color: openStep === 3 ? "#32D5E8" : "var(--text-3)" }}
        >
          <span>3. Objects, Heatmap & Presets</span>
          {openStep === 3 ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
        {openStep === 3 && (
          <div className="px-3 pb-3 space-y-2.5">
            <button
              onClick={onCountObjects}
              disabled={!imageInfo || !hasColors || !hasSelectedClusters || isProcessing}
              className="btn-glass w-full py-1.5 text-[10.5px] font-semibold flex items-center justify-center gap-1.5"
            >
              <Target size={13} /> Count Selected Objects
            </button>

            <div className="space-y-1.5">
              <div className="flex justify-between text-[9.5px]">
                <span style={{ color: "var(--text-4)" }}>KDE Radius: {heatmapRadius}</span>
                <span style={{ color: "var(--text-4)" }}>Alpha: {heatmapOpacity.toFixed(1)}</span>
              </div>
              <input
                type="range"
                min={10}
                max={80}
                value={heatmapRadius}
                onChange={(e) => onChangeHeatmapRadius(Number(e.target.value))}
              />
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.1}
                value={heatmapOpacity}
                onChange={(e) => onChangeHeatmapOpacity(Number(e.target.value))}
              />
              <button
                onClick={onGenerateHeatmap}
                disabled={!imageInfo || !hasColors || !hasSelectedClusters || isProcessing}
                className="btn-glass w-full py-1.5 text-[10.5px] font-semibold flex items-center justify-center gap-1.5"
              >
                <Flame size={13} /> Generate Density Heatmap
              </button>
            </div>

            {/* Presets / Profiles */}
            <div className="pt-1.5 space-y-1.5" style={{ borderTop: "1px solid var(--border-2)" }}>
              <span className="text-[9.5px] font-semibold uppercase flex items-center gap-1" style={{ color: "var(--text-4)" }}>
                <Sparkles size={11} /> Analysis Presets
              </span>
              <div className="flex gap-1">
                <input
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  placeholder="Preset name..."
                  className="glass-input flex-1 text-[10px] py-1 px-2"
                />
                <button
                  onClick={() => {
                    if (!profileName.trim()) return;
                    onSaveProfile(profileName.trim());
                    setProfileName("");
                  }}
                  className="btn-glass px-2 py-1 text-[10px] font-semibold flex items-center gap-1"
                >
                  <Save size={11} /> Save
                </button>
              </div>
              {profiles.length > 0 && (
                <div className="space-y-1 max-h-24 overflow-y-auto">
                  {profiles.map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-1 text-[10px] px-1.5 py-1 rounded bg-white/[0.03]">
                      <button
                        onClick={() => onLoadProfile(p)}
                        className="truncate text-left flex-1 hover:text-[#32D5E8]"
                      >
                        {p.name} ({p.colorSpace.toUpperCase()}, k={p.clusterCount})
                      </button>
                      <button
                        onClick={() => onDeleteProfile(p.id)}
                        className="text-rose-400/70 hover:text-rose-400"
                      >
                        <Trash2 size={10} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* History Actions */}
      <div className="flex gap-1.5 pt-1 mt-auto">
        <button
          onClick={onUndo}
          disabled={!canUndo || isProcessing}
          className="btn-glass flex-1 py-1.5 text-[10px] font-semibold flex items-center justify-center gap-1"
        >
          <Undo2 size={12} /> Undo
        </button>
        <button
          onClick={onRedo}
          disabled={!canRedo || isProcessing}
          className="btn-glass flex-1 py-1.5 text-[10px] font-semibold flex items-center justify-center gap-1"
        >
          <Redo2 size={12} /> Redo
        </button>
        <button
          onClick={onResetToOriginal}
          disabled={!imageInfo || isProcessing}
          className="btn-glass px-2.5 py-1.5 text-[10px] font-semibold flex items-center justify-center gap-1"
          title="Reset to Original"
        >
          <RotateCcw size={12} />
        </button>
      </div>
    </div>
  );
}
