import { useState } from "react";
import {
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Plus,
  Trash2,
  Copy,
  FolderPlus,
  Palette,
  SlidersHorizontal,
  Layers as LayersIcon,
  History as HistoryIcon,
  Image as ImageIcon,
  Undo2,
  Redo2,
  ArrowLeftRight,
} from "lucide-react";
import { Layer, BlendMode, ImageAdjustments, BLEND_MODE_LABELS } from "../Utils/types";

interface RightBentoPanelProps {
  // Layers
  layers: Layer[];
  activeLayerId: string;
  onLayerSelect: (id: string) => void;
  onLayerToggleVisibility: (id: string) => void;
  onLayerToggleLock: (id: string) => void;
  onLayerOpacityChange: (id: string, opacity: number) => void;
  onLayerBlendModeChange: (id: string, blendMode: BlendMode) => void;
  onAddLayer: () => void;
  onDeleteLayer: () => void;
  onDuplicateLayer: () => void;

  // Adjustments
  adjustments: ImageAdjustments;
  onAdjustmentChange: (key: keyof ImageAdjustments, value: number) => void;

  // Colors
  primaryColor: string;
  secondaryColor: string;
  onPrimaryChange: (c: string) => void;
  onSecondaryChange: (c: string) => void;
  onSwapColors: () => void;

  // History
  historyCount: number;
  historyIndex: number;
  onUndo: () => void;
  onRedo: () => void;
}

type Tab = "layers" | "adjustments" | "history";

const HISTO_STAIN_SWATCHES = [
  { name: "Hematoxylin", color: "#7B1FA2", tooltip: "Hematoxylin (Nuclei Purple)" },
  { name: "Eosin", color: "#E91E63", tooltip: "Eosin (Cytoplasm Pink)" },
  { name: "DAB", color: "#795548", tooltip: "DAB Chromogen (IHC Brown)" },
  { name: "DAPI", color: "#1565C0", tooltip: "DAPI (Fluorescence Blue)" },
  { name: "FITC", color: "#00E676", tooltip: "FITC (Fluorescence Green)" },
  { name: "Cyan", color: "#32D5E8", tooltip: "Workstation Cyan (Annotation)" },
  { name: "Alert", color: "#F16B75", tooltip: "Pathology Alert (Red)" },
  { name: "White", color: "#FFFFFF", tooltip: "White (Eraser / Clear)" },
];

export default function RightBentoPanel(props: RightBentoPanelProps) {
  const [activeTab, setActiveTab] = useState<Tab>("layers");

  return (
    <div className="ed-right-panel">
      {/* Colors Bento Card */}
      <div className="ed-bento-card ed-glass-panel flex-shrink-0" style={{ padding: "14px" }}>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#E8EEF8]">
            <Palette size={13} className="text-[#32D5E8]" />
            <span>Colors & Stains</span>
          </div>
          <button
            onClick={props.onSwapColors}
            className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] text-[#8998AE] hover:text-[#32D5E8] hover:bg-white/[0.05] border border-white/[0.07] transition-all"
            title="Swap Colors (X)"
          >
            <ArrowLeftRight size={11} />
            <span className="font-mono text-[10px]">X</span>
          </button>
        </div>

        {/* Dual Color Swatch Display */}
        <div className="flex items-center gap-3 mb-3">
          <div className="relative" style={{ width: 44, height: 44 }}>
            {/* Secondary Color (Back) */}
            <div
              className="absolute bottom-0 right-0 w-7 h-7 rounded-md border border-white/20 shadow-md transition-transform hover:scale-105"
              style={{ backgroundColor: props.secondaryColor, zIndex: 1 }}
              title={`Secondary: ${props.secondaryColor}`}
            />
            {/* Primary Color (Front) */}
            <div
              className="absolute top-0 left-0 w-7 h-7 rounded-md border-2 border-[#32D5E8] shadow-[0_0_10px_rgba(50,213,232,0.35)] transition-transform hover:scale-105"
              style={{ backgroundColor: props.primaryColor, zIndex: 2 }}
              title={`Primary: ${props.primaryColor}`}
            />
          </div>

          <div className="flex flex-col gap-1.5 flex-1">
            {/* Primary Row */}
            <div className="flex items-center justify-between bg-white/[0.03] border border-white/[0.07] rounded-md px-2 py-1">
              <span className="text-[11px] text-[#8998AE] font-medium">Primary</span>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono text-[#E8EEF8] uppercase">{props.primaryColor}</span>
                <input
                  type="color"
                  value={props.primaryColor}
                  onChange={(e) => props.onPrimaryChange(e.target.value)}
                  className="w-5 h-5 rounded cursor-pointer border border-white/20 p-0 bg-transparent"
                  title="Pick Primary Color"
                />
              </div>
            </div>

            {/* Secondary Row */}
            <div className="flex items-center justify-between bg-white/[0.03] border border-white/[0.07] rounded-md px-2 py-1">
              <span className="text-[11px] text-[#8998AE] font-medium">Secondary</span>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono text-[#8998AE] uppercase">{props.secondaryColor}</span>
                <input
                  type="color"
                  value={props.secondaryColor}
                  onChange={(e) => props.onSecondaryChange(e.target.value)}
                  className="w-5 h-5 rounded cursor-pointer border border-white/20 p-0 bg-transparent"
                  title="Pick Secondary Color"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Histopathology Quick Presets */}
        <div className="border-t border-white/[0.07] pt-2.5">
          <div className="text-[10px] font-semibold text-[#8998AE] uppercase tracking-wider mb-1.5 flex items-center justify-between">
            <span>Stain Presets</span>
            <span className="text-[9px] text-white/30 font-normal">Click to apply</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {HISTO_STAIN_SWATCHES.map((stain) => (
              <button
                key={stain.name}
                onClick={() => props.onPrimaryChange(stain.color)}
                className="flex items-center gap-1.5 px-1.5 py-1 rounded bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.06] hover:border-[#32D5E8]/40 transition-all text-left group"
                title={stain.tooltip}
              >
                <span
                  className="w-3 h-3 rounded-sm flex-shrink-0 border border-white/20 group-hover:scale-110 transition-transform"
                  style={{ backgroundColor: stain.color }}
                />
                <span className="text-[10px] text-[#8998AE] group-hover:text-[#E8EEF8] truncate leading-tight">
                  {stain.name}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Tools Bento Card */}
      <div className="ed-bento-card ed-glass-panel flex-1 min-h-0 flex flex-col p-0 overflow-hidden">
        {/* Tabs */}
        <div className="flex border-b border-white/[0.07] bg-black/20 flex-shrink-0">
          <button
            onClick={() => setActiveTab("layers")}
            className={`flex-1 py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
              activeTab === "layers"
                ? "text-[#32D5E8] border-b-2 border-[#32D5E8] bg-[#32D5E8]/10"
                : "text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.03]"
            }`}
          >
            <LayersIcon size={13} /> Layers
          </button>
          <button
            onClick={() => setActiveTab("adjustments")}
            className={`flex-1 py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
              activeTab === "adjustments"
                ? "text-[#32D5E8] border-b-2 border-[#32D5E8] bg-[#32D5E8]/10"
                : "text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.03]"
            }`}
          >
            <SlidersHorizontal size={13} /> Adjust
          </button>
          <button
            onClick={() => setActiveTab("history")}
            className={`flex-1 py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
              activeTab === "history"
                ? "text-[#32D5E8] border-b-2 border-[#32D5E8] bg-[#32D5E8]/10"
                : "text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.03]"
            }`}
          >
            <HistoryIcon size={13} /> History
          </button>
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-hidden flex flex-col p-3">
          {/* LAYERS TAB */}
          {activeTab === "layers" && (
            <div className="flex flex-col h-full">
              {/* Layer Blend/Opacity Controls */}
              <div className="flex items-center gap-2 mb-3">
                <select
                  value={props.layers.find((l) => l.id === props.activeLayerId)?.blendMode || "normal"}
                  onChange={(e) => props.onLayerBlendModeChange(props.activeLayerId, e.target.value as BlendMode)}
                  className="ed-select flex-1"
                >
                  {Object.entries(BLEND_MODE_LABELS).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
                <div className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-white/[0.03] border border-white/[0.07]">
                  <span className="text-[10px] font-semibold text-[#8998AE]">Op</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={props.layers.find((l) => l.id === props.activeLayerId)?.opacity ?? 100}
                    onChange={(e) => props.onLayerOpacityChange(props.activeLayerId, parseInt(e.target.value) || 100)}
                    className="w-10 bg-transparent text-right font-mono text-xs text-[#32D5E8] font-semibold focus:outline-none"
                  />
                  <span className="text-[10px] text-white/30">%</span>
                </div>
              </div>

              {/* Layer List */}
              <div className="flex-1 overflow-y-auto ed-scroll flex flex-col gap-1 pr-1">
                {[...props.layers].reverse().map((layer) => {
                  const isActive = layer.id === props.activeLayerId;
                  return (
                    <div
                      key={layer.id}
                      onClick={() => props.onLayerSelect(layer.id)}
                      className={`ed-layer-item group ${
                        isActive
                          ? "bg-[#32D5E8]/10 border-[#32D5E8]/30 shadow-[0_0_12px_rgba(50,213,232,0.15)]"
                          : "hover:bg-white/[0.04]"
                      }`}
                    >
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          props.onLayerToggleVisibility(layer.id);
                        }}
                        className={`transition-colors ${
                          layer.visible ? "text-[#8998AE] hover:text-[#E8EEF8]" : "text-white/20 hover:text-white/40"
                        }`}
                        title={layer.visible ? "Hide Layer" : "Show Layer"}
                      >
                        {layer.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                      </button>
                      <div
                        className="ed-layer-thumb"
                        style={{
                          backgroundImage: layer.thumbnail ? `url(${layer.thumbnail})` : undefined,
                          backgroundSize: "cover",
                        }}
                      >
                        {!layer.thumbnail && <ImageIcon size={10} className="m-auto mt-1 opacity-20" />}
                      </div>
                      <span className={`ed-layer-name font-medium ${isActive ? "text-[#E8EEF8]" : "text-[#8998AE]"}`}>
                        {layer.name}
                      </span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          props.onLayerToggleLock(layer.id);
                        }}
                        className={`transition-colors ${
                          layer.locked
                            ? "text-[#F5B942]"
                            : "text-white/20 opacity-0 group-hover:opacity-100 hover:text-white"
                        }`}
                        title={layer.locked ? "Unlock Layer" : "Lock Layer"}
                      >
                        {layer.locked ? <Lock size={12} /> : <Unlock size={12} />}
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Layer Actions */}
              <div className="flex justify-between mt-3 pt-2.5 border-t border-white/[0.07]">
                <button
                  className="ed-tool-btn hover:text-[#32D5E8]"
                  title="Add Layer Mask"
                >
                  <div className="w-3 h-3 rounded-sm border border-current bg-white/20" />
                </button>
                <button
                  className="ed-tool-btn hover:text-[#32D5E8]"
                  onClick={props.onAddLayer}
                  title="New Layer"
                >
                  <Plus size={14} />
                </button>
                <button
                  className="ed-tool-btn hover:text-[#32D5E8]"
                  onClick={props.onDuplicateLayer}
                  title="Duplicate Layer"
                >
                  <Copy size={14} />
                </button>
                <button
                  className="ed-tool-btn hover:text-[#32D5E8]"
                  title="New Group"
                >
                  <FolderPlus size={14} />
                </button>
                <button
                  className="ed-tool-btn hover:text-[#F16B75]"
                  onClick={props.onDeleteLayer}
                  title="Delete Layer"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          )}

          {/* ADJUSTMENTS TAB */}
          {activeTab === "adjustments" && (
            <div className="flex flex-col h-full overflow-y-auto ed-scroll pr-1 gap-3.5 pb-3">
              <div className="text-[10px] font-semibold text-[#8998AE] uppercase tracking-wider">
                Basic Tone
              </div>
              <AdjustmentSlider
                label="Brightness"
                min={-100}
                max={100}
                value={props.adjustments.brightness}
                onChange={(v) => props.onAdjustmentChange("brightness", v)}
              />
              <AdjustmentSlider
                label="Contrast"
                min={-100}
                max={100}
                value={props.adjustments.contrast}
                onChange={(v) => props.onAdjustmentChange("contrast", v)}
              />
              <AdjustmentSlider
                label="Exposure"
                min={-100}
                max={100}
                value={props.adjustments.exposure}
                onChange={(v) => props.onAdjustmentChange("exposure", v)}
              />

              <div className="text-[10px] font-semibold text-[#8998AE] uppercase tracking-wider pt-2 border-t border-white/[0.07]">
                Color Balance
              </div>
              <AdjustmentSlider
                label="Hue"
                min={-180}
                max={180}
                value={props.adjustments.hue}
                onChange={(v) => props.onAdjustmentChange("hue", v)}
              />
              <AdjustmentSlider
                label="Saturation"
                min={-100}
                max={100}
                value={props.adjustments.saturation}
                onChange={(v) => props.onAdjustmentChange("saturation", v)}
              />
              <AdjustmentSlider
                label="Lightness"
                min={-100}
                max={100}
                value={props.adjustments.lightness}
                onChange={(v) => props.onAdjustmentChange("lightness", v)}
              />

              <div className="text-[10px] font-semibold text-[#32D5E8] uppercase tracking-wider pt-2 border-t border-white/[0.07] flex items-center justify-between">
                <span>Digital Pathology Stains</span>
                <span className="text-[9px] text-[#32D5E8]/60 font-mono">H&E / IHC</span>
              </div>
              <AdjustmentSlider
                label="Gamma Correction"
                min={1}
                max={40}
                value={props.adjustments.gamma * 10}
                formatter={(v) => (v / 10).toFixed(1)}
                onChange={(v) => props.onAdjustmentChange("gamma", v / 10)}
              />
              <AdjustmentSlider
                label="H&E Stain Intensity"
                min={0}
                max={100}
                value={props.adjustments.stainIntensity}
                onChange={(v) => props.onAdjustmentChange("stainIntensity", v)}
              />
            </div>
          )}

          {/* HISTORY TAB */}
          {activeTab === "history" && (
            <div className="flex flex-col h-full">
              <div className="ed-bento-header mb-2">
                <span className="text-[11px] font-semibold text-[#E8EEF8]">Navigator Preview</span>
              </div>
              <div className="w-full aspect-video bg-[#080D18]/80 rounded-lg border border-white/[0.08] mb-3 flex items-center justify-center overflow-hidden relative shadow-inner">
                <ImageIcon size={24} className="opacity-20 text-[#8998AE]" />
                <div className="absolute top-1/4 left-1/4 w-1/2 h-1/2 border border-[#32D5E8]/60 bg-[#32D5E8]/10 pointer-events-none rounded-sm" />
              </div>

              <div className="ed-bento-header flex justify-between items-center mb-2">
                <span className="text-[11px] font-semibold text-[#E8EEF8]">Action History</span>
                <span className="text-[10px] font-mono text-[#32D5E8] bg-[#32D5E8]/10 border border-[#32D5E8]/20 px-1.5 py-0.5 rounded">
                  Step {props.historyIndex} / {props.historyCount}
                </span>
              </div>

              <div className="flex-1 overflow-y-auto ed-scroll flex flex-col gap-1 pr-1">
                <div className="ed-layer-item text-[#8998AE] text-xs">
                  <span className="w-2 h-2 rounded-full bg-[#32D5E8]" />
                  <span>State history active in canvas</span>
                </div>
              </div>

              <div className="flex gap-2 mt-3 pt-2.5 border-t border-white/[0.07]">
                <button
                  className="ed-tool-btn flex-1 flex items-center justify-center gap-1.5 text-xs text-[#E8EEF8] hover:text-[#32D5E8]"
                  onClick={props.onUndo}
                >
                  <Undo2 size={13} /> Undo
                </button>
                <button
                  className="ed-tool-btn flex-1 flex items-center justify-center gap-1.5 text-xs text-[#E8EEF8] hover:text-[#32D5E8]"
                  onClick={props.onRedo}
                >
                  <Redo2 size={13} /> Redo
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function AdjustmentSlider({
  label,
  min,
  max,
  value,
  onChange,
  formatter,
}: {
  label: string;
  min: number;
  max: number;
  value: number;
  onChange: (v: number) => void;
  formatter?: (v: number) => string;
}) {
  return (
    <div className="flex flex-col gap-1.5 bg-white/[0.02] border border-white/[0.05] rounded-lg p-2 hover:border-white/[0.08] transition-colors">
      <div className="flex justify-between items-center">
        <label className="text-[11px] font-medium text-[#E8EEF8]">{label}</label>
        <span className="text-[10px] font-mono text-[#32D5E8] font-semibold">
          {formatter ? formatter(value) : value}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(parseInt(e.target.value))}
        className="w-full h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-[#32D5E8]"
      />
    </div>
  );
}
