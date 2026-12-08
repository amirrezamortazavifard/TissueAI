import {
  MousePointer2,
  Paintbrush,
  Eraser,
  Minus,
  Square,
  Circle,
  Type,
  Pipette,
  PaintBucket,
  Search,
  Spline,
  Undo2,
  Redo2,
  Save,
  Upload,
  Slash,
  Pentagon,
  Eraser as ColorEraserIcon,
  SprayCan,
  Ruler,
  Microscope,
  CheckCircle2,
  MapPin,
  Wand2,
  Hand,
  FileCode2,
} from "lucide-react";
import { Tool } from "../Utils/types";

interface LeftToolbarProps {
  currentTool: Tool;
  onToolChange: (tool: Tool) => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onLoadImage: () => void;
  onSaveImage: () => void;
  onExportHtml: () => void;
  imageLoaded: boolean;
}

const TOOL_GROUPS = [
  {
    group: "navigate",
    tools: [
      { tool: "pan", icon: <Hand size={15} />, label: "Pan (H / Space)" },
      { tool: "magnifier", icon: <Search size={15} />, label: "Zoom (Z)" },
    ],
  },
  {
    group: "select",
    tools: [
      { tool: "select", icon: <Square size={15} style={{ border: "1px dashed currentColor", borderRadius: 2 }} />, label: "Marquee Select (M)" },
      { tool: "freeSelect", icon: <MousePointer2 size={15} />, label: "Freehand Lasso (L)" },
      { tool: "lassoPolygonal", icon: <Pentagon size={15} />, label: "Polygonal Lasso" },
      { tool: "magicWand", icon: <Wand2 size={15} />, label: "Magic Wand (W)" },
    ],
  },
  {
    group: "medical",
    tools: [
      { tool: "measure", icon: <Ruler size={15} />, label: "Measure Distance" },
      { tool: "roi", icon: <Square size={15} style={{ border: "2px solid currentColor", borderRadius: 2 }} />, label: "ROI Rectangle" },
      { tool: "cellCounter", icon: <CheckCircle2 size={15} />, label: "Cell Counter" },
      { tool: "annotationPin", icon: <MapPin size={15} />, label: "Annotation Pin" },
      { tool: "stainAnalysis", icon: <Microscope size={15} />, label: "Stain Region OD Analysis" },
      { tool: "eyedropper", icon: <Pipette size={15} />, label: "Eyedropper (I)" },
    ],
  },
  {
    group: "draw",
    tools: [
      { tool: "brush", icon: <Paintbrush size={15} />, label: "Brush (B)" },
      { tool: "pencil", icon: <Slash size={15} />, label: "Pencil (N)" },
      { tool: "airbrush", icon: <SprayCan size={15} />, label: "Airbrush" },
      { tool: "cloneStamp", icon: <Circle size={15} style={{ border: "2px dotted currentColor" }} />, label: "Clone Stamp (Alt+Click source, S)" },
      { tool: "eraser", icon: <Eraser size={15} />, label: "Eraser (E)" },
      { tool: "colorEraser", icon: <ColorEraserIcon size={15} />, label: "Color Eraser (Alpha Flood)" },
      { tool: "fill", icon: <PaintBucket size={15} />, label: "Flood Fill (G)" },
      { tool: "gradient", icon: <Square size={15} style={{ background: "linear-gradient(45deg, currentColor, transparent)" }} />, label: "Linear Gradient" },
    ],
  },
  {
    group: "shapes",
    tools: [
      { tool: "line", icon: <Minus size={15} />, label: "Line" },
      { tool: "curve", icon: <Spline size={15} />, label: "Bezier Curve" },
      { tool: "rect", icon: <Square size={15} />, label: "Rectangle (U)" },
      { tool: "roundedRect", icon: <Square size={15} style={{ borderRadius: 4 }} />, label: "Rounded Rectangle" },
      { tool: "ellipse", icon: <Circle size={15} />, label: "Ellipse" },
      { tool: "polygon", icon: <Pentagon size={15} />, label: "Polygon (Double-click to close)" },
      { tool: "text", icon: <Type size={15} />, label: "Text Annotation (T)" },
    ],
  },
];

export default function LeftToolbar({
  currentTool,
  onToolChange,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onLoadImage,
  onSaveImage,
  onExportHtml,
  imageLoaded,
}: LeftToolbarProps) {
  return (
    <div className="ed-left-toolbar">
      <div className="grid grid-cols-2 gap-1 w-full">
        <button onClick={onLoadImage} className="ed-tool-btn !w-full" title="Open Image (Ctrl+O)">
          <Upload size={14} />
        </button>
        <button onClick={onSaveImage} className="ed-tool-btn !w-full" title="Save Image (Ctrl+S)" disabled={!imageLoaded}>
          <Save size={14} />
        </button>
        <button
          onClick={onExportHtml}
          className="ed-tool-btn !w-full col-span-2"
          title="Export Interactive HTML Showcase"
          disabled={!imageLoaded}
          style={{ color: imageLoaded ? "#32D5E8" : undefined }}
        >
          <FileCode2 size={14} />
        </button>
      </div>

      <div className="ed-toolbar-divider" />

      <div className="flex-1 min-h-0 flex flex-col gap-1.5 w-full ed-scroll overflow-y-auto pr-0.5">
        {TOOL_GROUPS.map((group, groupIdx) => (
          <div key={group.group} className="flex flex-col gap-1 w-full">
            <div className="grid grid-cols-2 gap-1 w-full">
              {group.tools.map(({ tool, icon, label }) => (
                <button
                  key={tool}
                  onClick={() => onToolChange(tool as Tool)}
                  className={`ed-tool-btn !w-full ${currentTool === tool ? "active" : ""}`}
                  title={label}
                >
                  {icon}
                </button>
              ))}
            </div>
            {groupIdx < TOOL_GROUPS.length - 1 && <div className="ed-toolbar-divider" />}
          </div>
        ))}
      </div>

      <div className="ed-toolbar-divider" />

      <div className="grid grid-cols-2 gap-1 w-full">
        <button onClick={onUndo} className="ed-tool-btn !w-full" title="Undo (Ctrl+Z)" disabled={!canUndo}>
          <Undo2 size={14} />
        </button>
        <button onClick={onRedo} className="ed-tool-btn !w-full" title="Redo (Ctrl+Y)" disabled={!canRedo}>
          <Redo2 size={14} />
        </button>
      </div>
    </div>
  );
}
