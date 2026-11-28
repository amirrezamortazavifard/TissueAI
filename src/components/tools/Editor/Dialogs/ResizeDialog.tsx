import { useState, useEffect } from "react";

interface ResizeDialogProps {
  open: boolean;
  onClose: () => void;
  onResize: (width: number, height: number, resample: boolean) => void;
  currentWidth: number;
  currentHeight: number;
}

export default function ResizeDialog({ open, onClose, onResize, currentWidth, currentHeight }: ResizeDialogProps) {
  const [mode, setMode] = useState<"pixels" | "percent">("pixels");
  const [width, setWidth] = useState(currentWidth);
  const [height, setHeight] = useState(currentHeight);
  const [percent, setPercent] = useState(100);
  const [maintainAspect, setMaintainAspect] = useState(true);
  const [resample, setResample] = useState(true);

  useEffect(() => {
    if (open) {
      setWidth(currentWidth);
      setHeight(currentHeight);
      setPercent(100);
    }
  }, [open, currentWidth, currentHeight]);

  if (!open) return null;

  const aspect = currentWidth / Math.max(1, currentHeight);

  const handleWidthChange = (w: number) => {
    setWidth(w);
    if (maintainAspect) setHeight(Math.max(1, Math.round(w / aspect)));
  };

  const handleHeightChange = (h: number) => {
    setHeight(h);
    if (maintainAspect) setWidth(Math.max(1, Math.round(h * aspect)));
  };

  const handlePercentChange = (p: number) => {
    setPercent(p);
    setWidth(Math.max(1, Math.round((currentWidth * p) / 100)));
    setHeight(Math.max(1, Math.round((currentHeight * p) / 100)));
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="glass-panel rounded-xl p-5 w-[370px] border border-white/[0.1] bg-[#151F30] shadow-2xl">
        <h3 className="text-sm font-bold text-[#E8EEF8] mb-3">Resize Image / Canvas</h3>

        <div className="flex gap-2 mb-3">
          <button
            onClick={() => setMode("pixels")}
            className={`flex-1 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${mode === "pixels" ? "bg-[#32D5E8] text-[#080D18]" : "bg-white/[0.05] text-[#8998AE]"
              }`}
          >
            Pixels
          </button>
          <button
            onClick={() => setMode("percent")}
            className={`flex-1 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${mode === "percent" ? "bg-[#32D5E8] text-[#080D18]" : "bg-white/[0.05] text-[#8998AE]"
              }`}
          >
            Percent
          </button>
        </div>

        <div className="space-y-3">
          {mode === "pixels" ? (
            <div className="flex gap-3">
              <div className="flex-1">
                <label className="text-[11px] text-[#8998AE] mb-1 block">Width (px)</label>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  value={width}
                  onChange={(e) => handleWidthChange(parseInt(e.target.value, 10) || 1)}
                  className="glass-input w-full text-xs"
                />
              </div>
              <div className="flex-1">
                <label className="text-[11px] text-[#8998AE] mb-1 block">Height (px)</label>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  value={height}
                  onChange={(e) => handleHeightChange(parseInt(e.target.value, 10) || 1)}
                  className="glass-input w-full text-xs"
                />
              </div>
            </div>
          ) : (
            <div>
              <label className="text-[11px] text-[#8998AE] mb-1 block">Scale Percentage (%)</label>
              <input
                type="number"
                min={1}
                max={1000}
                value={percent}
                onChange={(e) => handlePercentChange(parseInt(e.target.value, 10) || 1)}
                className="glass-input w-full text-xs"
              />
            </div>
          )}

          <label className="flex items-center gap-2 text-xs text-[#E8EEF8] cursor-pointer">
            <input type="checkbox" checked={maintainAspect} onChange={(e) => setMaintainAspect(e.target.checked)} />
            Maintain Aspect Ratio
          </label>

          <label className="flex items-center gap-2 text-xs text-[#E8EEF8] cursor-pointer">
            <input type="checkbox" checked={resample} onChange={(e) => setResample(e.target.checked)} />
            Resample Image Pixels (unchecked = Canvas Pad/Crop)
          </label>
        </div>

        <div className="flex justify-end gap-2 mt-5">
          <button onClick={onClose} className="btn-glass px-3.5 py-1.5 text-xs">
            Cancel
          </button>
          <button
            onClick={() => {
              onResize(Math.max(1, width), Math.max(1, height), resample);
              onClose();
            }}
            className="btn-accent px-4 py-1.5 rounded-lg text-xs font-bold"
          >
            Apply Resize
          </button>
        </div>
      </div>
    </div>
  );
}
