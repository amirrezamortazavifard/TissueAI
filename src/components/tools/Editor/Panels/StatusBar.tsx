import { MousePointer2, ZoomIn, ZoomOut, Maximize2, Scaling, Activity } from "lucide-react";
import { Tool } from "../Utils/types";

interface StatusBarProps {
  mouseX: number;
  mouseY: number;
  canvasWidth: number;
  canvasHeight: number;
  zoom: number;
  currentTool: Tool;
  imageLoaded: boolean;
  umPerPx?: number;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onZoomFit?: () => void;
  onZoom100?: () => void;
}

export default function StatusBar({
  mouseX,
  mouseY,
  canvasWidth,
  canvasHeight,
  zoom,
  currentTool,
  imageLoaded,
  umPerPx,
  onZoomIn,
  onZoomOut,
  onZoomFit,
  onZoom100,
}: StatusBarProps) {
  const insideCanvas =
    imageLoaded &&
    mouseX >= 0 &&
    mouseX < canvasWidth &&
    mouseY >= 0 &&
    mouseY < canvasHeight;

  const coordX = insideCanvas ? Math.floor(mouseX) : null;
  const coordY = insideCanvas ? Math.floor(mouseY) : null;

  return (
    <div className="ed-statusbar bg-[#0B1220] border-t border-white/[0.07] px-4 py-1 flex items-center justify-between text-xs text-[#8998AE] select-none">
      <div className="flex items-center gap-4">
        {/* Coordinates */}
        <div className="flex items-center gap-1.5 min-w-[145px]" title="Pointer Image Pixel Coordinates">
          <MousePointer2 size={11} className="text-[#8998AE]" />
          {insideCanvas ? (
            <span className="font-mono text-[11px] text-[#E8EEF8]">
              X: <strong className="text-[#32D5E8]">{coordX}</strong>, Y:{" "}
              <strong className="text-[#32D5E8]">{coordY}</strong> px
            </span>
          ) : (
            <span className="font-mono text-[11px] text-[#8998AE]/60">
              {imageLoaded ? "Outside Canvas" : "— , — px"}
            </span>
          )}
        </div>

        {/* Resolution */}
        <div className="flex items-center gap-1.5 border-l border-white/[0.07] pl-3.5" title="Canvas Resolution">
          <Scaling size={11} className="text-[#8998AE]" />
          <span className="font-mono text-[11px] text-[#E8EEF8]">
            {imageLoaded ? `${canvasWidth} × ${canvasHeight} px` : "No Image"}
          </span>
          {imageLoaded && umPerPx && (
            <span className="text-[10px] text-[#8998AE] font-mono">
              ({(canvasWidth * umPerPx).toFixed(0)}×{(canvasHeight * umPerPx).toFixed(0)} µm)
            </span>
          )}
        </div>

        {/* Active Tool Badge */}
        <div className="flex items-center gap-1.5 border-l border-white/[0.07] pl-3.5" title="Active Tool">
          <Activity size={11} className="text-[#32D5E8]" />
          <span className="px-2 py-0.5 rounded-full bg-[#32D5E8]/10 text-[#32D5E8] border border-[#32D5E8]/25 font-semibold text-[10px] uppercase tracking-wide">
            {currentTool.replace(/([A-Z])/g, " $1").trim()}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2.5">
        {imageLoaded && (
          <div className="hidden md:flex items-center gap-2 text-[#8998AE] text-[10px] font-mono pr-2.5 border-r border-white/[0.07]">
            <span>
              {canvasWidth * canvasHeight > 1000000
                ? `${((canvasWidth * canvasHeight * 4) / 1024 / 1024).toFixed(1)} MB RAM`
                : "Standard Buffer"}
            </span>
          </div>
        )}

        {/* Quick Ergonomic Zoom Controls */}
        <div className="flex items-center gap-1">
          {onZoomOut && (
            <button
              onClick={onZoomOut}
              disabled={!imageLoaded}
              className="p-0.5 rounded hover:bg-white/[0.08] text-[#8998AE] hover:text-[#E8EEF8] disabled:opacity-30 cursor-pointer"
              title="Zoom Out (-)"
            >
              <ZoomOut size={12} />
            </button>
          )}
          <span className="font-mono text-[11px] text-[#32D5E8] font-semibold w-11 text-center">
            {Math.round(zoom * 100)}%
          </span>
          {onZoomIn && (
            <button
              onClick={onZoomIn}
              disabled={!imageLoaded}
              className="p-0.5 rounded hover:bg-white/[0.08] text-[#8998AE] hover:text-[#E8EEF8] disabled:opacity-30 cursor-pointer"
              title="Zoom In (+)"
            >
              <ZoomIn size={12} />
            </button>
          )}
          {onZoomFit && (
            <button
              onClick={onZoomFit}
              disabled={!imageLoaded}
              className="ml-1 px-1.5 py-0.5 rounded bg-white/[0.05] hover:bg-[#32D5E8]/20 text-[10px] font-mono text-[#E8EEF8] hover:text-[#32D5E8] border border-white/[0.08] disabled:opacity-30 cursor-pointer flex items-center gap-1"
              title="Fit Image to Screen (Ctrl+0)"
            >
              <Maximize2 size={10} /> Fit
            </button>
          )}
          {onZoom100 && (
            <button
              onClick={onZoom100}
              disabled={!imageLoaded}
              className="px-1.5 py-0.5 rounded bg-white/[0.05] hover:bg-[#32D5E8]/20 text-[10px] font-mono text-[#E8EEF8] hover:text-[#32D5E8] border border-white/[0.08] disabled:opacity-30 cursor-pointer"
              title="Actual Pixels 100% (Ctrl+1)"
            >
              1:1
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
