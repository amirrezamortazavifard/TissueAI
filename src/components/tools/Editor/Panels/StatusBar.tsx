import { MousePointer2, ZoomIn, Scaling, Activity } from "lucide-react";
import { Tool } from "../Utils/types";

interface StatusBarProps {
  mouseX: number;
  mouseY: number;
  canvasWidth: number;
  canvasHeight: number;
  zoom: number;
  currentTool: Tool;
  imageLoaded: boolean;
}

export default function StatusBar({
  mouseX,
  mouseY,
  canvasWidth,
  canvasHeight,
  zoom,
  currentTool,
  imageLoaded,
}: StatusBarProps) {
  const formatCoord = (val: number) => {
    if (!imageLoaded) return "0";
    if (val < 0 || val > (canvasWidth > canvasHeight ? canvasWidth : canvasHeight) * 2) return "-";
    return Math.floor(val).toString();
  };

  return (
    <div className="ed-statusbar bg-[#0B1220] border-t border-white/[0.07] px-4 py-1 flex items-center justify-between text-xs text-[#8998AE] select-none">
      <div className="flex items-center gap-4">
        {/* Coordinates */}
        <div className="flex items-center gap-1.5" title="Pointer Coordinates">
          <MousePointer2 size={11} className="text-[#8998AE]" />
          <span className="font-mono text-[11px] text-[#E8EEF8]">
            {formatCoord(mouseX)}, {formatCoord(mouseY)} px
          </span>
        </div>

        {/* Resolution */}
        <div className="flex items-center gap-1.5 border-l border-white/[0.07] pl-3.5" title="Canvas Resolution">
          <Scaling size={11} className="text-[#8998AE]" />
          <span className="font-mono text-[11px] text-[#E8EEF8]">
            {imageLoaded ? `${canvasWidth} × ${canvasHeight} px` : "No Image"}
          </span>
        </div>

        {/* Active Tool Badge */}
        <div className="flex items-center gap-1.5 border-l border-white/[0.07] pl-3.5" title="Active Tool">
          <Activity size={11} className="text-[#32D5E8]" />
          <span className="px-2 py-0.5 rounded-full bg-[#32D5E8]/10 text-[#32D5E8] border border-[#32D5E8]/25 font-semibold text-[10px] uppercase tracking-wide">
            {currentTool.replace(/([A-Z])/g, " $1").trim()}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-4">
        {imageLoaded && (
          <div className="flex items-center gap-2 text-[#8998AE] text-[10px] font-mono pr-2 border-r border-white/[0.07]">
            <span>
              {canvasWidth * canvasHeight > 1000000
                ? `${((canvasWidth * canvasHeight * 4) / 1024 / 1024).toFixed(1)} MB RAM`
                : "Standard Buffer"}
            </span>
          </div>
        )}
        {/* Zoom */}
        <div className="flex items-center gap-1.5" title="Zoom Level">
          <ZoomIn size={11} className="text-[#8998AE]" />
          <span className="font-mono text-[11px] text-[#32D5E8] font-semibold w-12 text-right">
            {Math.round(zoom * 100)}%
          </span>
        </div>
      </div>
    </div>
  );
}
