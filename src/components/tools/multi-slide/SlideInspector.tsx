import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import {
  X,
  ZoomIn,
  ZoomOut,
  Maximize,
  Eye,
  ArrowUpRight,
  Download,
  Microscope,
  SlidersHorizontal,
  Tag,
} from "lucide-react";
import { useAppSettings } from "../../../hooks/useAppSettings";
import { defaultExportPath } from "../../../lib/exportPath";
import {
  BatchImageResult,
  BatchSlidePreviewInfo,
  BoundingBox,
  ImageItem,
  getBatchClassColor,
  summarizeClasses,
  formatBytes,
} from "./types";

interface SlideInspectorProps {
  slide: ImageItem;
  result?: BatchImageResult;
  onClose: () => void;
  onUpdateResultBoxes: (filePath: string, nextBoxes: BoundingBox[]) => void;
  onOpenInDetection: (filePath: string) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export default function SlideInspector({
  slide,
  result,
  onClose,
  onUpdateResultBoxes,
  onOpenInDetection,
  onNotify,
}: SlideInspectorProps) {
  const reportsDir = useAppSettings((s) => s.settings.reports_dir);
  const [displayDataUrl, setDisplayDataUrl] = useState<string>(slide.preview || "");
  const [imgDims, setImgDims] = useState<{ w: number; h: number }>({
    w: result?.image_width || slide.width || 0,
    h: result?.image_height || slide.height || 0,
  });
  const [zoom, setZoom] = useState(100);
  const [showLabels, setShowLabels] = useState(true);
  const [showConfidence, setShowConfidence] = useState(true);
  const [hoveredBoxIdx, setHoveredBoxIdx] = useState<number | null>(null);
  const [localConf, setLocalConf] = useState<number | null>(null);
  const [localNms, setLocalNms] = useState<number | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const previewCacheRef = useRef<Map<string, BatchSlidePreviewInfo>>(new Map());

  // Reset per-slide sliders when switching slide
  useEffect(() => {
    setLocalConf(null);
    setLocalNms(null);
    setHoveredBoxIdx(null);
  }, [slide.path]);

  // Load crisp preview for inspector
  useEffect(() => {
    let active = true;
    const cached = previewCacheRef.current.get(slide.path);
    if (cached) {
      setDisplayDataUrl(cached.preview_data_url);
      setImgDims({ w: cached.width, h: cached.height });
      return;
    }

    setDisplayDataUrl(slide.preview || "");
    invoke<BatchSlidePreviewInfo>("get_batch_slide_info", {
      imagePath: slide.path,
      maxSize: 1200,
    })
      .then((info) => {
        if (!active) return;
        previewCacheRef.current.set(slide.path, info);
        setDisplayDataUrl(info.preview_data_url);
        setImgDims({ w: info.width, h: info.height });
      })
      .catch(() => {
        /* keep thumbnail fallback */
      });

    return () => {
      active = false;
    };
  }, [slide.path, slide.preview]);

  // Live re-filter when raw_candidates exist and user adjusts local sliders
  const applyLocalRefilter = async (nextConf: number, nextNms: number) => {
    if (!result || !result.raw_candidates || result.raw_candidates.length === 0) return;
    try {
      const next = await invoke<BoundingBox[]>("refilter_batch_slide", {
        rawCandidates: result.raw_candidates,
        confidenceThreshold: nextConf / 100,
        nmsThreshold: nextNms / 100,
      });
      onUpdateResultBoxes(slide.path, next);
    } catch {
      /* ignore transient error */
    }
  };

  const boxes = result?.detections || [];
  const classSummary = useMemo(() => summarizeClasses(boxes), [boxes]);

  const drawCanvas = useCallback(() => {
    const cv = canvasRef.current;
    const img = imgRef.current;
    if (!cv || !img || img.width === 0) return;

    cv.width = img.width;
    cv.height = img.height;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.drawImage(img, 0, 0);

    if (boxes.length === 0) return;

    // Map original pixel coordinates to inspector preview canvas coordinates
    const origW = (result?.image_width || imgDims.w || img.width) || 1;
    const origH = (result?.image_height || imgDims.h || img.height) || 1;
    const scaleX = img.width / origW;
    const scaleY = img.height / origH;

    boxes.forEach((b, idx) => {
      const color = getBatchClassColor(b.class_id);
      const isHovered = hoveredBoxIdx === idx;
      const x1 = (b.x - b.width / 2) * scaleX;
      const y1 = (b.y - b.height / 2) * scaleY;
      const w = b.width * scaleX;
      const h = b.height * scaleY;

      ctx.strokeStyle = isHovered ? "#FFFFFF" : color;
      ctx.lineWidth = isHovered ? 3.5 : Math.max(2, img.width / 420);
      ctx.strokeRect(x1, y1, w, h);

      if (isHovered) {
        ctx.fillStyle = `${color}30`;
        ctx.fillRect(x1, y1, w, h);
      }

      if (showLabels) {
        const text = showConfidence
          ? `${b.class_name} ${(b.confidence * 100).toFixed(0)}%`
          : b.class_name;
        const fontSize = Math.max(11, Math.round(img.width / 65));
        ctx.font = `700 ${fontSize}px Inter, sans-serif`;
        const tw = ctx.measureText(text).width;
        const th = fontSize + 6;
        const tagY = Math.max(0, y1 - th);
        ctx.fillStyle = isHovered ? "#FFFFFF" : color;
        ctx.fillRect(x1, tagY, tw + 8, th);
        ctx.fillStyle = "#080D18";
        ctx.fillText(text, x1 + 4, tagY + fontSize + 1);
      }
    });
  }, [boxes, result?.image_width, imgDims.w, imgDims.h, hoveredBoxIdx, showLabels, showConfidence]);

  useEffect(() => {
    if (!displayDataUrl) return;
    const img = new window.Image();
    img.onload = () => {
      imgRef.current = img;
      // Auto fit on initial image load
      const c = containerRef.current;
      if (c && img.width > 0) {
        const fitPct = Math.floor(Math.min((c.clientWidth - 20) / img.width, (c.clientHeight - 20) / img.height) * 100);
        setZoom(Math.max(20, Math.min(200, fitPct || 100)));
      }
      drawCanvas();
    };
    img.src = displayDataUrl;
  }, [displayDataUrl, drawCanvas]);

  useEffect(() => {
    drawCanvas();
  }, [drawCanvas]);

  const handleSendToRois = async () => {
    if (!result || boxes.length === 0) return;
    try {
      const added = await invoke<number>("batch_send_slide_to_rois", {
        imagePath: slide.path,
        detections: boxes,
      });
      onNotify(`Sent ${added} detection(s) from ${slide.name} to ROI Manager.`);
    } catch (e) {
      onNotify(`Failed sending to ROI Manager: ${String(e)}`, true);
    }
  };

  const handleExportAnnotatedImage = async () => {
    const cv = canvasRef.current;
    if (!cv) return;
    try {
      const savePath = await save({
        defaultPath: defaultExportPath(
          reportsDir,
          `${slide.name.replace(/\.[^.]+$/, "")}_annotated.png`
        ),
        filters: [{ name: "PNG Image", extensions: ["png"] }],
      });
      if (!savePath) return;
      await invoke("export_annotated_image", {
        imagePath: slide.path,
        boxes,
        savePath,
        showLabels,
        showConfidence,
      });
      onNotify(`Annotated image saved to ${savePath}`);
    } catch (e) {
      onNotify(`Export failed: ${String(e)}`, true);
    }
  };

  const canRefilter = Boolean(result && result.raw_candidates && result.raw_candidates.length > 0);
  const avgConf =
    boxes.length > 0
      ? (boxes.reduce((s, b) => s + b.confidence, 0) / boxes.length) * 100
      : 0;

  return (
    <div
      className="w-[390px] shrink-0 flex flex-col glass-panel overflow-hidden"
      style={{ borderColor: "var(--color-border-default)" }}
    >
      {/* Inspector Header */}
      <div
        className="px-3.5 py-2.5 flex items-center justify-between gap-2 shrink-0"
        style={{ borderBottom: "1px solid var(--color-border-subtle)", background: "var(--color-surface-2)" }}
      >
        <div className="min-w-0">
          <div className="text-[12px] font-bold truncate" style={{ color: "var(--color-text-primary)" }} title={slide.name}>
            {slide.name}
          </div>
          <div className="text-[10px] flex items-center gap-2" style={{ color: "var(--color-text-muted)" }}>
            <span>{imgDims.w > 0 ? `${imgDims.w}×${imgDims.h}` : "…"} px</span>
            {slide.format && <span>• {slide.format}</span>}
            {slide.fileSizeBytes && <span>• {formatBytes(slide.fileSizeBytes)}</span>}
          </div>
        </div>
        <button
          onClick={onClose}
          className="btn-glass p-1.5"
          title="Close Inspector"
        >
          <X size={14} />
        </button>
      </div>

      {/* Annotated Image Viewport */}
      <div className="p-2.5 flex flex-col gap-2" style={{ borderBottom: "1px solid var(--color-border-subtle)" }}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1">
            <button onClick={() => setZoom((z) => Math.max(15, z - 15))} className="btn-glass p-1" title="Zoom out">
              <ZoomOut size={12} />
            </button>
            <span className="text-[10px] font-mono w-10 text-center" style={{ color: "var(--color-text-secondary)" }}>
              {zoom}%
            </span>
            <button onClick={() => setZoom((z) => Math.min(400, z + 15))} className="btn-glass p-1" title="Zoom in">
              <ZoomIn size={12} />
            </button>
            <button
              onClick={() => {
                const c = containerRef.current;
                const img = imgRef.current;
                if (c && img && img.width > 0) {
                  setZoom(Math.max(20, Math.floor(Math.min((c.clientWidth - 16) / img.width, (c.clientHeight - 16) / img.height) * 100)));
                } else {
                  setZoom(100);
                }
              }}
              className="btn-glass px-1.5 py-1 text-[10px] flex items-center gap-1"
            >
              <Maximize size={10} /> Fit
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setShowLabels((v) => !v)}
              className="btn-glass px-2 py-1 text-[10px] flex items-center gap-1"
              style={{ color: showLabels ? "#32D5E8" : "var(--color-text-muted)" }}
            >
              <Tag size={10} /> Labels
            </button>
            <button
              onClick={() => setShowConfidence((v) => !v)}
              className="btn-glass px-2 py-1 text-[10px] flex items-center gap-1"
              style={{ color: showConfidence ? "#32D5E8" : "var(--color-text-muted)" }}
            >
              <Eye size={10} /> %
            </button>
          </div>
        </div>

        <div
          ref={containerRef}
          onWheel={(e) => {
            e.preventDefault();
            setZoom((z) => Math.max(15, Math.min(400, Math.round(z * (e.deltaY < 0 ? 1.12 : 1 / 1.12)))));
          }}
          className="rounded-lg overflow-auto flex items-center justify-center"
          style={{
            height: 230,
            background: "#060911",
            border: "1px solid var(--color-border-subtle)",
          }}
        >
          {displayDataUrl ? (
            <canvas
              ref={canvasRef}
              style={{
                width: imgRef.current?.width ? (imgRef.current.width * zoom) / 100 : "auto",
                height: imgRef.current?.height ? (imgRef.current.height * zoom) / 100 : "auto",
                display: "block",
              }}
            />
          ) : (
            <span className="text-[11px]" style={{ color: "var(--color-text-muted)" }}>
              Loading slide preview...
            </span>
          )}
        </div>

        {slide.status === "error" && slide.errorMessage && (
          <div
            className="p-2 rounded-md text-[11px]"
            style={{ background: "rgba(241, 107, 117, 0.12)", border: "1px solid rgba(241, 107, 117, 0.35)", color: "#F16B75" }}
          >
            {slide.errorMessage}
          </div>
        )}
      </div>

      {/* Live Threshold Re-filtering & Class Breakdown */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 min-h-0">
        {result && (
          <>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-2 rounded-lg" style={{ background: "var(--color-surface-2)" }}>
                <div className="text-[9px] uppercase" style={{ color: "var(--color-text-muted)" }}>Objects</div>
                <div className="text-[14px] font-bold font-mono text-[#32D5E8]">{boxes.length}</div>
              </div>
              <div className="p-2 rounded-lg" style={{ background: "var(--color-surface-2)" }}>
                <div className="text-[9px] uppercase" style={{ color: "var(--color-text-muted)" }}>Mean Conf</div>
                <div className="text-[14px] font-bold font-mono text-[#20C997]">
                  {boxes.length > 0 ? `${avgConf.toFixed(0)}%` : "—"}
                </div>
              </div>
              <div className="p-2 rounded-lg" style={{ background: "var(--color-surface-2)" }}>
                <div className="text-[9px] uppercase" style={{ color: "var(--color-text-muted)" }}>Time</div>
                <div className="text-[14px] font-bold font-mono" style={{ color: "var(--color-text-primary)" }}>
                  {result.processing_time_ms.toFixed(0)}ms
                </div>
              </div>
            </div>

            {canRefilter && (
              <div className="p-2.5 rounded-lg space-y-2" style={{ background: "var(--color-surface-2)", border: "1px solid var(--color-border-subtle)" }}>
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider" style={{ color: "var(--color-text-secondary)" }}>
                  <SlidersHorizontal size={11} className="text-[#32D5E8]" /> Instant Slide Re-Filter
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[10px]" style={{ color: "var(--color-text-muted)" }}>
                    Conf: <strong className="text-[#32D5E8]">{localConf ?? 50}%</strong>
                    <input
                      type="range"
                      min={5}
                      max={95}
                      value={localConf ?? 50}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setLocalConf(val);
                        applyLocalRefilter(val, localNms ?? 45);
                      }}
                      className="w-full"
                    />
                  </label>
                  <label className="text-[10px]" style={{ color: "var(--color-text-muted)" }}>
                    NMS: <strong className="text-[#32D5E8]">{localNms ?? 45}%</strong>
                    <input
                      type="range"
                      min={10}
                      max={90}
                      value={localNms ?? 45}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setLocalNms(val);
                        applyLocalRefilter(localConf ?? 50, val);
                      }}
                      className="w-full"
                    />
                  </label>
                </div>
              </div>
            )}

            {/* Class Distribution */}
            {classSummary.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: "var(--color-text-muted)" }}>
                  Class Breakdown
                </div>
                {classSummary.map((cs) => {
                  const pct = Math.round((cs.count / Math.max(boxes.length, 1)) * 100);
                  return (
                    <div key={cs.class_name} className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="flex items-center gap-1.5 font-medium" style={{ color: "var(--color-text-primary)" }}>
                          <span className="w-2 h-2 rounded-full" style={{ background: cs.color }} />
                          {cs.class_name}
                        </span>
                        <span className="font-mono" style={{ color: "var(--color-text-secondary)" }}>
                          {cs.count} ({pct}%)
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--color-surface-3)" }}>
                        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: cs.color }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Detected Objects List */}
            {boxes.length > 0 && (
              <div className="space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: "var(--color-text-muted)" }}>
                  Detections ({boxes.length})
                </div>
                <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                  {boxes.slice(0, 80).map((b, idx) => (
                    <div
                      key={idx}
                      onMouseEnter={() => setHoveredBoxIdx(idx)}
                      onMouseLeave={() => setHoveredBoxIdx(null)}
                      className="flex items-center justify-between px-2 py-1 rounded text-[11px] cursor-pointer"
                      style={{
                        background: hoveredBoxIdx === idx ? "rgba(50, 213, 232, 0.14)" : "var(--color-surface-2)",
                      }}
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: getBatchClassColor(b.class_id) }} />
                        <span className="font-semibold truncate">{b.class_name}</span>
                      </span>
                      <span className="font-mono text-[10px]" style={{ color: "var(--color-text-secondary)" }}>
                        {(b.confidence * 100).toFixed(0)}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {!result && (
          <div className="py-6 text-center text-[11px]" style={{ color: "var(--color-text-muted)" }}>
            Run batch detection to inspect objects and class metrics for this slide.
          </div>
        )}
      </div>

      {/* Bottom Action Footer */}
      <div
        className="p-2.5 flex flex-col gap-1.5 shrink-0"
        style={{ borderTop: "1px solid var(--color-border-subtle)", background: "var(--color-surface-2)" }}
      >
        <div className="flex gap-1.5">
          <button
            onClick={handleSendToRois}
            disabled={!result || boxes.length === 0}
            className="btn-glass flex-1 py-1.5 text-[11px] font-semibold flex items-center justify-center gap-1 disabled:opacity-40"
          >
            <ArrowUpRight size={12} /> Send to ROIs
          </button>
          <button
            onClick={handleExportAnnotatedImage}
            disabled={!result}
            className="btn-glass flex-1 py-1.5 text-[11px] font-semibold flex items-center justify-center gap-1 disabled:opacity-40"
          >
            <Download size={12} /> Save PNG
          </button>
        </div>
        <button
          onClick={() => onOpenInDetection(slide.path)}
          className="btn-glass w-full py-1.5 text-[11px] font-semibold text-[#32D5E8] flex items-center justify-center gap-1.5"
        >
          <Microscope size={12} /> Open Slide in Detection Workspace
        </button>
      </div>
    </div>
  );
}
