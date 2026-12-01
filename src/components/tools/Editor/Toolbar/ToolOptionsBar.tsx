import { Maximize2, PanelRightOpen, PanelRightClose } from "lucide-react";
import { Tool, BrushType, MeasureUnit, StainPreset } from "../Utils/types";

interface ToolOptionsBarProps {
  tool: Tool;
  penColor: string;
  penThickness: number;
  eraserThickness: number;
  brushType: BrushType;
  fillColor: string;
  strokeColor: string;
  fontSize: number;
  fontFamily: string;
  fontBold: boolean;
  fontItalic: boolean;
  floodFillTolerance: number;
  roundedRectRadius: number;
  
  // New options
  brushHardness: number;
  brushOpacity: number;
  measureUnit: MeasureUnit;
  stainPreset: StainPreset;
  
  onPenColorChange: (c: string) => void;
  onPenThicknessChange: (t: number) => void;
  onEraserThicknessChange: (t: number) => void;
  onBrushTypeChange: (b: BrushType) => void;
  onFillColorChange: (c: string) => void;
  onStrokeColorChange: (c: string) => void;
  onFontSizeChange: (s: number) => void;
  onFontFamilyChange: (f: string) => void;
  onFontBoldChange: (b: boolean) => void;
  onFontItalicChange: (i: boolean) => void;
  onFloodFillToleranceChange: (t: number) => void;
  onRoundedRectRadiusChange: (r: number) => void;
  
  // New option handlers
  onBrushHardnessChange: (h: number) => void;
  onBrushOpacityChange: (o: number) => void;
  onMeasureUnitChange: (u: MeasureUnit) => void;
  onStainPresetChange: (p: StainPreset) => void;
  onConfigureCustomStain?: () => void;

  systemFonts: string[];
  imageLoaded?: boolean;
  onZoomFit?: () => void;
  showRightPanel?: boolean;
  onToggleRightPanel?: () => void;
}

const BRUSH_TYPES: { value: BrushType; label: string }[] = [
  { value: "default", label: "Default Round" },
  { value: "soft", label: "Soft Airbrush" },
  { value: "watercolor", label: "Watercolor" },
  { value: "crayon", label: "Crayon" },
  { value: "marker", label: "Marker" },
  { value: "stipple", label: "Stipple" },
];

export default function ToolOptionsBar(props: ToolOptionsBarProps) {
  const { tool } = props;
  
  const showThickness = ["pencil", "brush", "airbrush", "line", "rect", "roundedRect", "ellipse", "curve", "polygon", "cloneStamp", "eraser", "colorEraser", "measure", "roi"].includes(tool);
  const showBrushType = ["brush", "airbrush"].includes(tool);
  const showBrushAdvanced = ["brush", "airbrush", "cloneStamp", "eraser"].includes(tool);
  const showFillStroke = ["rect", "roundedRect", "ellipse", "polygon", "roi", "gradient"].includes(tool);
  const showText = tool === "text";
  const showTolerance = ["fill", "magicWand", "colorEraser"].includes(tool);
  const showRoundedRadius = tool === "roundedRect";
  const showMeasure = tool === "measure";
  const showStain = tool === "stainAnalysis";

  return (
    <div className="ed-contextbar flex items-center gap-2.5 px-4 overflow-x-auto select-none">
      {/* Dynamic label based on tool */}
      <div className="flex items-center gap-2 pr-3 border-r border-white/[0.08] mr-1 flex-shrink-0">
        <span className="font-bold text-[#E8EEF8] capitalize text-xs tracking-wider">
          {tool.replace(/([A-Z])/g, ' $1').trim()}
        </span>
      </div>

      {showThickness && (
        <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white/[0.03] border border-white/[0.07] flex-shrink-0">
          <span className="text-[#8998AE] text-xs font-medium">Size</span>
          <input
            type="range"
            min={1}
            max={tool === "pencil" ? 10 : 200}
            value={tool === "eraser" || tool === "colorEraser" ? props.eraserThickness : props.penThickness}
            onChange={(e) => {
              const val = parseInt(e.target.value);
              if (tool === "eraser" || tool === "colorEraser") props.onEraserThicknessChange(val);
              else props.onPenThicknessChange(val);
            }}
            className="ed-slider"
            style={{ width: "72px" }}
          />
          <span className="min-w-[36px] text-right font-mono text-[#32D5E8] text-xs font-semibold">
            {tool === "eraser" || tool === "colorEraser" ? props.eraserThickness : props.penThickness}px
          </span>
        </div>
      )}

      {showBrushAdvanced && (
        <>
          <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white/[0.03] border border-white/[0.07] flex-shrink-0">
            <span className="text-[#8998AE] text-xs font-medium">Hardness</span>
            <input
              type="range"
              min={0}
              max={100}
              value={props.brushHardness}
              onChange={(e) => props.onBrushHardnessChange(parseInt(e.target.value))}
              className="ed-slider"
              style={{ width: "72px" }}
            />
            <span className="min-w-[34px] text-right font-mono text-[#32D5E8] text-xs font-semibold">{props.brushHardness}%</span>
          </div>
          <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white/[0.03] border border-white/[0.07] flex-shrink-0">
            <span className="text-[#8998AE] text-xs font-medium">Opacity</span>
            <input
              type="range"
              min={1}
              max={100}
              value={props.brushOpacity}
              onChange={(e) => props.onBrushOpacityChange(parseInt(e.target.value))}
              className="ed-slider"
              style={{ width: "72px" }}
            />
            <span className="min-w-[34px] text-right font-mono text-[#32D5E8] text-xs font-semibold">{props.brushOpacity}%</span>
          </div>
        </>
      )}

      {showBrushType && (
        <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white/[0.03] border border-white/[0.07] flex-shrink-0">
          <span className="text-[#8998AE] text-xs font-medium">Type</span>
          <select
            value={props.brushType}
            onChange={(e) => props.onBrushTypeChange(e.target.value as BrushType)}
            className="ed-select text-xs"
          >
            {BRUSH_TYPES.map((b) => (
              <option key={b.value} value={b.value}>{b.label}</option>
            ))}
          </select>
        </div>
      )}

      {showFillStroke && (
        <div className="flex items-center gap-3 px-2.5 py-1 rounded-lg bg-white/[0.03] border border-white/[0.07] flex-shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-[#8998AE] text-xs font-medium">Fill</span>
            <input
              type="color"
              value={props.fillColor === "transparent" ? "#000000" : props.fillColor}
              onChange={(e) => props.onFillColorChange(e.target.value)}
              className="w-5 h-5 rounded cursor-pointer border-none p-0 bg-transparent"
            />
            <button
              onClick={() => props.onFillColorChange(props.fillColor === "transparent" ? "#000000" : "transparent")}
              className={`ed-tool-btn h-6 px-2 w-auto text-[10px] ${props.fillColor === "transparent" ? "active" : ""}`}
            >
              {props.fillColor === "transparent" ? "No Fill" : "Clear"}
            </button>
          </div>
          <div className="w-px h-3.5 bg-white/[0.08]" />
          <div className="flex items-center gap-2">
            <span className="text-[#8998AE] text-xs font-medium">Stroke</span>
            <input
              type="color"
              value={props.strokeColor}
              onChange={(e) => props.onStrokeColorChange(e.target.value)}
              className="w-5 h-5 rounded cursor-pointer border-none p-0 bg-transparent"
            />
          </div>
        </div>
      )}

      {showText && (
        <div className="flex items-center gap-3 px-2.5 py-1 rounded-lg bg-white/[0.03] border border-white/[0.07] flex-shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-[#8998AE] text-xs font-medium">Font</span>
            <select
              value={props.fontFamily}
              onChange={(e) => props.onFontFamilyChange(e.target.value)}
              className="ed-select w-32 text-xs"
            >
              {props.systemFonts.length > 0
                ? props.systemFonts.map((f) => <option key={f} value={f}>{f}</option>)
                : ["Arial", "Times New Roman", "Courier New", "Inter"].map((f) => <option key={f} value={f}>{f}</option>)
              }
            </select>
          </div>
          <div className="w-px h-3.5 bg-white/[0.08]" />
          <div className="flex items-center gap-2">
            <span className="text-[#8998AE] text-xs font-medium">Size</span>
            <input
              type="number"
              min={6}
              max={200}
              value={props.fontSize}
              onChange={(e) => props.onFontSizeChange(parseInt(e.target.value) || 16)}
              className="ed-input w-16 text-xs"
            />
          </div>
          <div className="w-px h-3.5 bg-white/[0.08]" />
          <div className="flex items-center gap-1">
            <button
              onClick={() => props.onFontBoldChange(!props.fontBold)}
              className={`ed-tool-btn h-6 w-6 font-bold text-xs ${props.fontBold ? "active" : ""}`}
            >
              B
            </button>
            <button
              onClick={() => props.onFontItalicChange(!props.fontItalic)}
              className={`ed-tool-btn h-6 w-6 italic font-serif text-xs ${props.fontItalic ? "active" : ""}`}
            >
              I
            </button>
          </div>
        </div>
      )}

      {showTolerance && (
        <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white/[0.03] border border-white/[0.07] flex-shrink-0">
          <span className="text-[#8998AE] text-xs font-medium">Tolerance</span>
          <input
            type="range"
            min={0}
            max={100}
            value={props.floodFillTolerance}
            onChange={(e) => props.onFloodFillToleranceChange(parseInt(e.target.value))}
            className="ed-slider"
            style={{ width: "72px" }}
          />
          <span className="min-w-[32px] text-right font-mono text-[#32D5E8] text-xs font-semibold">{props.floodFillTolerance}</span>
        </div>
      )}

      {showRoundedRadius && (
        <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white/[0.03] border border-white/[0.07] flex-shrink-0">
          <span className="text-[#8998AE] text-xs font-medium">Radius</span>
          <input
            type="range"
            min={1}
            max={100}
            value={props.roundedRectRadius}
            onChange={(e) => props.onRoundedRectRadiusChange(parseInt(e.target.value))}
            className="ed-slider"
            style={{ width: "72px" }}
          />
          <span className="min-w-[36px] text-right font-mono text-[#32D5E8] text-xs font-semibold">{props.roundedRectRadius}px</span>
        </div>
      )}

      {showMeasure && (
        <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white/[0.03] border border-white/[0.07] flex-shrink-0">
          <span className="text-[#8998AE] text-xs font-medium">Unit</span>
          <select
            value={props.measureUnit}
            onChange={(e) => props.onMeasureUnitChange(e.target.value as MeasureUnit)}
            className="ed-select text-xs"
          >
            <option value="px">Pixels (px)</option>
            <option value="µm">Micrometers (µm)</option>
            <option value="mm">Millimeters (mm)</option>
          </select>
        </div>
      )}

      {showStain && (
        <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white/[0.03] border border-white/[0.07] flex-shrink-0">
          <span className="text-[#8998AE] text-xs font-medium">Stain Preset</span>
          <select
            value={props.stainPreset}
            onChange={(e) => props.onStainPresetChange(e.target.value as StainPreset)}
            className="ed-select text-xs"
          >
            <option value="he">H&E (Hematoxylin & Eosin)</option>
            <option value="dab">DAB (IHC)</option>
            <option value="masson">Masson's Trichrome</option>
            <option value="pas">PAS</option>
            <option value="giemsa">Giemsa</option>
            <option value="custom">Custom Deconvolution...</option>
          </select>
          {props.stainPreset === "custom" && props.onConfigureCustomStain && (
            <button
              type="button"
              onClick={props.onConfigureCustomStain}
              className="px-2 py-0.5 rounded bg-[#32D5E8]/15 border border-[#32D5E8]/35 text-[11px] font-medium text-[#32D5E8] hover:bg-[#32D5E8]/25 transition-colors cursor-pointer"
            >
              Vectors
            </button>
          )}
        </div>
      )}

      {!showThickness && !showBrushType && !showBrushAdvanced && !showFillStroke && !showText && !showTolerance && !showRoundedRadius && !showMeasure && !showStain && (
        <span className="text-[#8998AE]/40 text-xs italic">No advanced options for this tool</span>
      )}

      <div className="flex-1" />

      <div className="flex items-center gap-1.5 flex-shrink-0">
        {props.imageLoaded && props.onZoomFit && (
          <button
            onClick={props.onZoomFit}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-[#32D5E8]/15 border border-white/[0.08] hover:border-[#32D5E8]/40 text-[11px] font-medium text-[#E8EEF8] hover:text-[#32D5E8] transition-all cursor-pointer"
            title="Center & Fit Image on Screen (Ctrl+0)"
          >
            <Maximize2 size={12} /> Fit View
          </button>
        )}
        {props.onToggleRightPanel && (
          <button
            onClick={props.onToggleRightPanel}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-[11px] font-medium text-[#8998AE] hover:text-[#E8EEF8] transition-all cursor-pointer"
            title={props.showRightPanel ? "Hide Inspector Panel" : "Show Inspector Panel"}
          >
            {props.showRightPanel ? <PanelRightClose size={13} /> : <PanelRightOpen size={13} />}
            <span>{props.showRightPanel ? "Hide Panel" : "Inspector"}</span>
          </button>
        )}
      </div>
    </div>
  );
}
