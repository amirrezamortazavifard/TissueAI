import { useState } from "react";
import {
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Plus,
  Trash2,
  Copy,
  Layers as LayersIcon,
  Palette,
  SlidersHorizontal,
  History as HistoryIcon,
  Image as ImageIcon,
  Undo2,
  Redo2,
  ArrowLeftRight,
  RotateCcw,
  Check,
  Merge,
  PanelRightClose,
} from "lucide-react";
import { Layer, BlendMode, ImageAdjustments, LayerHistoryEntry, BLEND_MODE_LABELS } from "../Utils/types";

interface RightBentoPanelProps {
  layers: Layer[];
  activeLayerId: string;
  onLayerSelect: (id: string) => void;
  onLayerToggleVisibility: (id: string) => void;
  onLayerToggleLock: (id: string) => void;
  onLayerOpacityChange: (id: string, opacity: number) => void;
  onLayerBlendModeChange: (id: string, blendMode: BlendMode) => void;
  onRenameLayer: (id: string, name: string) => void;
  onAddLayer: () => void;
  onDeleteLayer: () => void;
  onDuplicateLayer: () => void;
  onMergeDownLayer: () => void;

  adjustments: ImageAdjustments;
  onAdjustmentChange: (key: keyof ImageAdjustments, value: number) => void;
  onResetAdjustments: () => void;
  onBakeAdjustments: () => void;

  primaryColor: string;
  secondaryColor: string;
  onPrimaryChange: (c: string) => void;
  onSecondaryChange: (c: string) => void;
  onSwapColors: () => void;

  historyEntries: LayerHistoryEntry[];
  historyIndex: number;
  navigatorThumb: string;
  onUndo: () => void;
  onRedo: () => void;
  onCollapse?: () => void;
}

type Tab = "layers" | "adjustments" | "history";

const HISTO_STAIN_SWATCHES = [
  { name: "Hema", color: "#7B1FA2", tooltip: "Hematoxylin (Nuclei Purple)" },
  { name: "Eosin", color: "#E91E63", tooltip: "Eosin (Cytoplasm Pink)" },
  { name: "DAB", color: "#795548", tooltip: "DAB Chromogen (IHC Brown)" },
  { name: "DAPI", color: "#1565C0", tooltip: "DAPI (Fluorescence Blue)" },
  { name: "FITC", color: "#00E676", tooltip: "FITC (Fluorescence Green)" },
  { name: "Cyan", color: "#32D5E8", tooltip: "Workstation Cyan (Annotation)" },
  { name: "Alert", color: "#F16B75", tooltip: "Pathology Alert (Red)" },
  { name: "White", color: "#FFFFFF", tooltip: "White (Clear)" },
];

export default function RightBentoPanel(props: RightBentoPanelProps) {
  const [activeTab, setActiveTab] = useState<Tab>("layers");
  const [editingLayerId, setEditingLayerId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");

  const activeIdx = props.layers.findIndex((l) => l.id === props.activeLayerId);
  const canMergeDown = activeIdx >= 0 && activeIdx + 1 < props.layers.length;

  return (
    <div className="ed-right-panel">
      {/* Colors Bento Card */}
      <div className="ed-bento-card ed-glass-panel flex-shrink-0" style={{ padding: "12px 14px" }}>
        <div className="flex items-center justify-between mb-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#E8EEF8]">
            <Palette size={13} className="text-[#32D5E8]" />
            <span>Colors & Stains</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={props.onSwapColors}
              className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] text-[#8998AE] hover:text-[#32D5E8] hover:bg-white/[0.05] border border-white/[0.07] transition-all cursor-pointer"
              title="Swap Primary/Secondary Colors (X)"
            >
              <ArrowLeftRight size={11} />
              <span className="font-mono text-[10px]">X</span>
            </button>
            {props.onCollapse && (
              <button
                onClick={props.onCollapse}
                className="p-1 rounded text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.06] border border-white/[0.07] transition-all cursor-pointer"
                title="Hide Inspector Panel"
              >
                <PanelRightClose size={12} />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3 mb-2.5">
          <div className="relative" style={{ width: 42, height: 42 }}>
            <div
              className="absolute bottom-0 right-0 w-7 h-7 rounded-md border border-white/20 shadow-md"
              style={{ backgroundColor: props.secondaryColor, zIndex: 1 }}
              title={`Secondary: ${props.secondaryColor}`}
            />
            <div
              className="absolute top-0 left-0 w-7 h-7 rounded-md border-2 border-[#32D5E8] shadow-[0_0_10px_rgba(50,213,232,0.35)]"
              style={{ backgroundColor: props.primaryColor, zIndex: 2 }}
              title={`Primary: ${props.primaryColor}`}
            />
          </div>

          <div className="flex flex-col gap-1.5 flex-1">
            <div className="flex items-center justify-between bg-white/[0.03] border border-white/[0.07] rounded-md px-2 py-1">
              <span className="text-[11px] text-[#8998AE] font-medium">Primary</span>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono text-[#E8EEF8] uppercase">{props.primaryColor}</span>
                <input
                  type="color"
                  value={props.primaryColor}
                  onChange={(e) => props.onPrimaryChange(e.target.value)}
                  className="w-5 h-5 rounded cursor-pointer border border-white/20 p-0 bg-transparent"
                />
              </div>
            </div>

            <div className="flex items-center justify-between bg-white/[0.03] border border-white/[0.07] rounded-md px-2 py-1">
              <span className="text-[11px] text-[#8998AE] font-medium">Secondary</span>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono text-[#8998AE] uppercase">{props.secondaryColor}</span>
                <input
                  type="color"
                  value={props.secondaryColor}
                  onChange={(e) => props.onSecondaryChange(e.target.value)}
                  className="w-5 h-5 rounded cursor-pointer border border-white/20 p-0 bg-transparent"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="border-t border-white/[0.07] pt-2">
          <div className="grid grid-cols-4 gap-1.5">
            {HISTO_STAIN_SWATCHES.map((stain) => (
              <button
                key={stain.name}
                onClick={() => props.onPrimaryChange(stain.color)}
                className="flex items-center gap-1.5 px-1.5 py-1 rounded bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.06] hover:border-[#32D5E8]/40 transition-all text-left group"
                title={stain.tooltip}
              >
                <span
                  className="w-2.5 h-2.5 rounded-sm flex-shrink-0 border border-white/20"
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
        <div className="flex border-b border-white/[0.07] bg-black/20 flex-shrink-0">
          {(
            [
              { id: "layers", label: "Layers", icon: <LayersIcon size={13} /> },
              { id: "adjustments", label: "Adjust", icon: <SlidersHorizontal size={13} /> },
              { id: "history", label: "History", icon: <HistoryIcon size={13} /> },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={`flex-1 py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${activeTab === t.id
                ? "text-[#32D5E8] border-b-2 border-[#32D5E8] bg-[#32D5E8]/10"
                : "text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.03]"
                }`}
            >
              {t.icon} {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-hidden flex flex-col p-3">
          {activeTab === "layers" && (
            <div className="flex flex-col h-full">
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
                <div className="flex items-center gap-1 px-2 py-1 rounded-md bg-white/[0.03] border border-white/[0.07]">
                  <span className="text-[10px] font-semibold text-[#8998AE]">Op</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={props.layers.find((l) => l.id === props.activeLayerId)?.opacity ?? 100}
                    onChange={(e) => props.onLayerOpacityChange(props.activeLayerId, Math.max(0, Math.min(100, parseInt(e.target.value) || 0)))}
                    className="w-9 bg-transparent text-right font-mono text-xs text-[#32D5E8] font-semibold focus:outline-none"
                  />
                  <span className="text-[10px] text-white/30">%</span>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto ed-scroll flex flex-col gap-1 pr-1">
                {props.layers.map((layer) => {
                  const isActive = layer.id === props.activeLayerId;
                  return (
                    <div
                      key={layer.id}
                      onClick={() => props.onLayerSelect(layer.id)}
                      onDoubleClick={() => {
                        setEditingLayerId(layer.id);
                        setEditName(layer.name);
                      }}
                      className={`ed-layer-item group ${isActive
                        ? "bg-[#32D5E8]/10 border-[#32D5E8]/30 shadow-[0_0_12px_rgba(50,213,232,0.15)]"
                        : "hover:bg-white/[0.04]"
                        }`}
                    >
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          props.onLayerToggleVisibility(layer.id);
                        }}
                        className={`transition-colors ${layer.visible ? "text-[#8998AE] hover:text-[#E8EEF8]" : "text-white/20 hover:text-white/40"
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
                          backgroundPosition: "center",
                        }}
                      >
                        {!layer.thumbnail && <ImageIcon size={10} className="m-auto mt-1 opacity-20" />}
                      </div>

                      {editingLayerId === layer.id ? (
                        <input
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          onBlur={() => {
                            if (editName.trim()) props.onRenameLayer(layer.id, editName.trim());
                            setEditingLayerId(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              if (editName.trim()) props.onRenameLayer(layer.id, editName.trim());
                              setEditingLayerId(null);
                            } else if (e.key === "Escape") {
                              setEditingLayerId(null);
                            }
                          }}
                          onClick={(e) => e.stopPropagation()}
                          className="flex-1 bg-black/40 border border-[#32D5E8] rounded px-1.5 py-0.5 text-xs text-[#E8EEF8]"
                          autoFocus
                        />
                      ) : (
                        <span className={`ed-layer-name font-medium ${isActive ? "text-[#E8EEF8]" : "text-[#8998AE]"}`} title="Double-click to rename">
                          {layer.name}
                        </span>
                      )}

                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          props.onLayerToggleLock(layer.id);
                        }}
                        className={`transition-colors ${layer.locked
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

              <div className="flex justify-between mt-3 pt-2.5 border-t border-white/[0.07]">
                <button className="ed-tool-btn hover:text-[#32D5E8]" onClick={props.onAddLayer} title="New Layer (Ctrl+Shift+N)">
                  <Plus size={14} />
                </button>
                <button className="ed-tool-btn hover:text-[#32D5E8]" onClick={props.onDuplicateLayer} title="Duplicate Layer (Ctrl+J)">
                  <Copy size={14} />
                </button>
                <button
                  className="ed-tool-btn hover:text-[#32D5E8] disabled:opacity-30"
                  onClick={props.onMergeDownLayer}
                  disabled={!canMergeDown}
                  title="Merge Down (Ctrl+E)"
                >
                  <Merge size={14} />
                </button>
                <button
                  className="ed-tool-btn hover:text-[#F16B75] disabled:opacity-30"
                  onClick={props.onDeleteLayer}
                  disabled={props.layers.length <= 1}
                  title="Delete Layer"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          )}

          {activeTab === "adjustments" && (
            <div className="flex flex-col h-full overflow-y-auto ed-scroll pr-1 gap-2.5 pb-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold text-[#8998AE] uppercase tracking-wider">Tone & Pathology</span>
                <button
                  onClick={props.onResetAdjustments}
                  className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] text-[#8998AE] hover:text-[#32D5E8] bg-white/[0.03] border border-white/[0.07]"
                >
                  <RotateCcw size={10} /> Reset
                </button>
              </div>

              <AdjustmentSlider label="Brightness" min={-100} max={100} value={props.adjustments.brightness} onChange={(v) => props.onAdjustmentChange("brightness", v)} />
              <AdjustmentSlider label="Contrast" min={-100} max={100} value={props.adjustments.contrast} onChange={(v) => props.onAdjustmentChange("contrast", v)} />
              <AdjustmentSlider label="Exposure" min={-100} max={100} value={props.adjustments.exposure} onChange={(v) => props.onAdjustmentChange("exposure", v)} />
              <AdjustmentSlider label="Hue" min={-180} max={180} value={props.adjustments.hue} onChange={(v) => props.onAdjustmentChange("hue", v)} />
              <AdjustmentSlider label="Saturation" min={-100} max={100} value={props.adjustments.saturation} onChange={(v) => props.onAdjustmentChange("saturation", v)} />
              <AdjustmentSlider label="Lightness" min={-100} max={100} value={props.adjustments.lightness} onChange={(v) => props.onAdjustmentChange("lightness", v)} />
              <AdjustmentSlider
                label="Gamma"
                min={2}
                max={30}
                value={Math.round(props.adjustments.gamma * 10)}
                formatter={(v) => (v / 10).toFixed(1)}
                onChange={(v) => props.onAdjustmentChange("gamma", v / 10)}
              />
              <AdjustmentSlider label="H&E Stain Boost" min={0} max={100} value={props.adjustments.stainIntensity} onChange={(v) => props.onAdjustmentChange("stainIntensity", v)} />

              <button
                onClick={props.onBakeAdjustments}
                className="mt-1 py-2 px-3 rounded-lg bg-[#32D5E8]/15 border border-[#32D5E8]/40 text-[#32D5E8] text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-[#32D5E8]/25 cursor-pointer"
              >
                <Check size={13} /> Apply Permanently to Layer
              </button>
            </div>
          )}

          {activeTab === "history" && (
            <div className="flex flex-col h-full">
              <div className="ed-bento-header mb-1.5">
                <span className="text-[11px] font-semibold text-[#E8EEF8]">Navigator Preview</span>
              </div>
              <div className="w-full h-24 bg-[#080D18]/80 rounded-lg border border-white/[0.08] mb-3 flex items-center justify-center overflow-hidden relative shadow-inner">
                {props.navigatorThumb ? (
                  <img src={props.navigatorThumb} alt="" className="max-w-full max-h-full object-contain" />
                ) : (
                  <ImageIcon size={22} className="opacity-20 text-[#8998AE]" />
                )}
              </div>

              <div className="ed-bento-header flex justify-between items-center mb-2">
                <span className="text-[11px] font-semibold text-[#E8EEF8]">Action History</span>
                <span className="text-[10px] font-mono text-[#32D5E8] bg-[#32D5E8]/10 border border-[#32D5E8]/20 px-1.5 py-0.5 rounded">
                  Step {props.historyIndex} / {props.historyEntries.length}
                </span>
              </div>

              <div className="flex-1 overflow-y-auto ed-scroll flex flex-col gap-1 pr-1">
                {props.historyEntries.length === 0 ? (
                  <div className="text-[11px] text-[#8998AE]/50 text-center py-4">No edits recorded yet</div>
                ) : (
                  props.historyEntries.map((entry, idx) => {
                    const isLatest = idx === props.historyEntries.length - 1;
                    return (
                      <div
                        key={idx}
                        className={`ed-layer-item text-xs justify-between ${isLatest ? "bg-[#32D5E8]/10 border-[#32D5E8]/30 text-[#E8EEF8]" : "text-[#8998AE]"
                          }`}
                      >
                        <span className="flex items-center gap-2 truncate">
                          <span className={`w-1.5 h-1.5 rounded-full ${isLatest ? "bg-[#32D5E8]" : "bg-white/25"}`} />
                          <span className="truncate">{entry.label}</span>
                        </span>
                        <span className="text-[9px] font-mono opacity-50">{entry.timestamp}</span>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="flex gap-2 mt-3 pt-2.5 border-t border-white/[0.07]">
                <button className="ed-tool-btn flex-1 flex items-center justify-center gap-1.5 text-xs text-[#E8EEF8] hover:text-[#32D5E8]" onClick={props.onUndo}>
                  <Undo2 size={13} /> Undo
                </button>
                <button className="ed-tool-btn flex-1 flex items-center justify-center gap-1.5 text-xs text-[#E8EEF8] hover:text-[#32D5E8]" onClick={props.onRedo}>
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
    <div className="flex flex-col gap-1 bg-white/[0.02] border border-white/[0.05] rounded-lg p-2">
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
        onChange={(e) => onChange(parseInt(e.target.value, 10))}
        className="w-full h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-[#32D5E8]"
      />
    </div>
  );
}
