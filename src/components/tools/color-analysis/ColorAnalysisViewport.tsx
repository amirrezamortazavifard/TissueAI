import {
  useRef,
  useEffect,
  useCallback,
  useState,
  forwardRef,
  useImperativeHandle,
} from "react";
import {
  Palette,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Eye,
  EyeOff,
  Flame,
  Upload,
  AlertCircle,
} from "lucide-react";
import {
  ColorImageInfo,
  ColorObjectSummary,
  ColorRoiEllipse,
  ToolMode,
} from "./types";

export interface ColorViewportHandle {
  zoomToObject: (obj: ColorObjectSummary) => void;
  resetViewport: () => void;
}

interface ColorAnalysisViewportProps {
  imageInfo: ColorImageInfo | null;
  displayUrl: string | null;
  contoursOverlayUrl: string | null;
  showContours: boolean;
  heatmapUrl: string | null;
  heatmapOpacity: number;
  showHeatmap: boolean;
  toolMode: ToolMode;
  selectedObjectId: number | null;
  selectedObject: ColorObjectSummary | null;
  isProcessing: boolean;
  isDragOver: boolean;
  error: string | null;
  isPeekingOriginal: boolean;
  originalUrl: string | null;
  onTogglePeekOriginal: (peek: boolean) => void;
  onToggleContours: () => void;
  onToggleHeatmap: () => void;
  onPickImage: () => void;
  onDropFiles: (files: FileList) => void;
  onDismissError: () => void;
  onRoiComplete: (roi: ColorRoiEllipse) => void;
  onEyedropperClick: (x: number, y: number) => void;
  onEraserClick: (x: number, y: number) => void;
  onHoverPixel: (x: number, y: number) => void;
  onLeaveCanvas: () => void;
}

const PAD = 16;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 12;

const ColorAnalysisViewport = forwardRef<ColorViewportHandle, ColorAnalysisViewportProps>(
  function ColorAnalysisViewport(
    {
      imageInfo,
      displayUrl,
      contoursOverlayUrl,
      showContours,
      heatmapUrl,
      heatmapOpacity,
      showHeatmap,
      toolMode,
      selectedObject,
      isProcessing,
      isDragOver,
      error,
      isPeekingOriginal,
      originalUrl,
      onTogglePeekOriginal,
      onToggleContours,
      onToggleHeatmap,
      onPickImage,
      onDropFiles,
      onDismissError,
      onRoiComplete,
      onEyedropperClick,
      onEraserClick,
      onHoverPixel,
      onLeaveCanvas,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const rafRef = useRef<number>(0);
    const hoverTimerRef = useRef<number>(0);

    const [zoom, setZoom] = useState(1);
    const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
    const [containerSize, setContainerSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
    const [draftRoi, setDraftRoi] = useState<{
      startX: number;
      startY: number;
      endX: number;
      endY: number;
    } | null>(null);

    const dragRef = useRef<{
      kind: "none" | "pan" | "roi";
      moved: boolean;
      startScreenX: number;
      startScreenY: number;
      startPanX: number;
      startPanY: number;
      startImgX: number;
      startImgY: number;
    }>({
      kind: "none",
      moved: false,
      startScreenX: 0,
      startScreenY: 0,
      startPanX: 0,
      startPanY: 0,
      startImgX: 0,
      startImgY: 0,
    });

    const getBaseScale = useCallback(
      (cw: number, ch: number) => {
        if (!imageInfo || cw <= 0 || ch <= 0) return 1;
        const availW = Math.max(1, cw - PAD * 2);
        const availH = Math.max(1, ch - PAD * 2);
        return Math.min(availW / imageInfo.width, availH / imageInfo.height);
      },
      [imageInfo]
    );

    const getLayout = useCallback(() => {
      const cw = containerSize.w;
      const ch = containerSize.h;
      if (!imageInfo || cw <= 0 || ch <= 0) return null;
      const baseScale = getBaseScale(cw, ch);
      const effScale = baseScale * zoom;
      const displayW = imageInfo.width * effScale;
      const displayH = imageInfo.height * effScale;
      const offsetX = cw / 2 + pan.x - displayW / 2;
      const offsetY = ch / 2 + pan.y - displayH / 2;
      return { cw, ch, baseScale, effScale, displayW, displayH, offsetX, offsetY };
    }, [containerSize, imageInfo, getBaseScale, zoom, pan]);

    const resetViewport = useCallback(() => {
      setZoom(1);
      setPan({ x: 0, y: 0 });
    }, []);

    const zoomToObject = useCallback(
      (obj: ColorObjectSummary) => {
        const container = containerRef.current;
        if (!container || !imageInfo) return;
        const cw = container.clientWidth;
        const ch = container.clientHeight;
        if (cw <= 0 || ch <= 0) return;

        const baseScale = getBaseScale(cw, ch);
        const availW = Math.max(1, cw - PAD * 2);
        const availH = Math.max(1, ch - PAD * 2);
        const targetScale = Math.min(
          (availW * 0.35) / Math.max(obj.bbox_w, 24),
          (availH * 0.35) / Math.max(obj.bbox_h, 24)
        );
        const nextZoom = Math.max(1, Math.min(MAX_ZOOM, targetScale / baseScale));
        const nextEffScale = baseScale * nextZoom;

        setZoom(nextZoom);
        setPan({
          x: (imageInfo.width / 2 - obj.centroid_x) * nextEffScale,
          y: (imageInfo.height / 2 - obj.centroid_y) * nextEffScale,
        });
      },
      [imageInfo, getBaseScale]
    );

    useImperativeHandle(ref, () => ({ zoomToObject, resetViewport }), [
      zoomToObject,
      resetViewport,
    ]);

    useEffect(() => {
      resetViewport();
    }, [imageInfo?.file_path, resetViewport]);

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;
      const update = () => {
        setContainerSize({ w: container.clientWidth, h: container.clientHeight });
      };
      update();
      const observer = new ResizeObserver(() => {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = requestAnimationFrame(update);
      });
      observer.observe(container);
      return () => {
        observer.disconnect();
        cancelAnimationFrame(rafRef.current);
      };
    }, [imageInfo]);

    const drawCanvas = useCallback(() => {
      const canvas = canvasRef.current;
      const layout = getLayout();
      if (!canvas || !layout || !imageInfo) return;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const dpr = window.devicePixelRatio || 1;
      const { cw, ch, effScale, offsetX, offsetY } = layout;

      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
      canvas.style.width = `${cw}px`;
      canvas.style.height = `${ch}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);

      // Selected object highlight box
      if (selectedObject && showContours) {
        const x = selectedObject.bbox_x * effScale + offsetX;
        const y = selectedObject.bbox_y * effScale + offsetY;
        const w = selectedObject.bbox_w * effScale;
        const h = selectedObject.bbox_h * effScale;

        ctx.save();
        ctx.strokeStyle = "#F5B942";
        ctx.lineWidth = 2.2;
        ctx.shadowColor = "#F5B942";
        ctx.shadowBlur = 12;
        ctx.strokeRect(x - 3, y - 3, w + 6, h + 6);
        ctx.restore();
      }

      // Draft ROI ellipse
      if (draftRoi) {
        const x1 = draftRoi.startX * effScale + offsetX;
        const y1 = draftRoi.startY * effScale + offsetY;
        const x2 = draftRoi.endX * effScale + offsetX;
        const y2 = draftRoi.endY * effScale + offsetY;
        const cx = (x1 + x2) / 2;
        const cy = (y1 + y2) / 2;
        const rx = Math.abs(x2 - x1) / 2;
        const ry = Math.abs(y2 - y1) / 2;

        ctx.save();
        ctx.beginPath();
        ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(50, 213, 232, 0.14)";
        ctx.fill();
        ctx.strokeStyle = "#32D5E8";
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.restore();
      }
    }, [getLayout, imageInfo, selectedObject, showContours, draftRoi]);

    useEffect(() => {
      drawCanvas();
    }, [drawCanvas]);

    const screenToImage = useCallback(
      (sx: number, sy: number) => {
        const layout = getLayout();
        if (!layout || !imageInfo) return null;
        const ix = (sx - layout.offsetX) / layout.effScale;
        const iy = (sy - layout.offsetY) / layout.effScale;
        return {
          x: Math.max(0, Math.min(imageInfo.width - 1, ix)),
          y: Math.max(0, Math.min(imageInfo.height - 1, iy)),
        };
      },
      [getLayout, imageInfo]
    );

    const handleWheel = useCallback(
      (e: React.WheelEvent<HTMLDivElement>) => {
        const layout = getLayout();
        const container = containerRef.current;
        if (!layout || !container || !imageInfo) return;

        e.preventDefault();
        const rect = container.getBoundingClientRect();
        const cx = e.clientX - rect.left;
        const cy = e.clientY - rect.top;

        const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
        const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom * factor));
        if (nextZoom === zoom) return;

        const imgX = (cx - layout.offsetX) / layout.effScale;
        const imgY = (cy - layout.offsetY) / layout.effScale;
        const nextEffScale = layout.baseScale * nextZoom;

        setZoom(nextZoom);
        setPan({
          x: cx - imgX * nextEffScale + (imageInfo.width * nextEffScale) / 2 - layout.cw / 2,
          y: cy - imgY * nextEffScale + (imageInfo.height * nextEffScale) / 2 - layout.ch / 2,
        });
      },
      [getLayout, imageInfo, zoom]
    );

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!imageInfo || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const imgPt = screenToImage(e.clientX - rect.left, e.clientY - rect.top);
      if (!imgPt) return;

      if (e.button === 1 || (e.button === 0 && toolMode !== "roi")) {
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = {
          kind: "pan",
          moved: false,
          startScreenX: e.clientX,
          startScreenY: e.clientY,
          startPanX: pan.x,
          startPanY: pan.y,
          startImgX: imgPt.x,
          startImgY: imgPt.y,
        };
      } else if (e.button === 0 && toolMode === "roi") {
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = {
          kind: "roi",
          moved: false,
          startScreenX: e.clientX,
          startScreenY: e.clientY,
          startPanX: pan.x,
          startPanY: pan.y,
          startImgX: imgPt.x,
          startImgY: imgPt.y,
        };
        setDraftRoi({
          startX: imgPt.x,
          startY: imgPt.y,
          endX: imgPt.x,
          endY: imgPt.y,
        });
      }
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!containerRef.current || !imageInfo) return;
      const rect = containerRef.current.getBoundingClientRect();
      const imgPt = screenToImage(e.clientX - rect.left, e.clientY - rect.top);

      if (imgPt && dragRef.current.kind === "none") {
        window.clearTimeout(hoverTimerRef.current);
        const ix = Math.round(imgPt.x);
        const iy = Math.round(imgPt.y);
        hoverTimerRef.current = window.setTimeout(() => {
          onHoverPixel(ix, iy);
        }, 25);
      }

      const d = dragRef.current;
      if (d.kind === "none") return;

      const dx = e.clientX - d.startScreenX;
      const dy = e.clientY - d.startScreenY;
      if (Math.hypot(dx, dy) >= 4) d.moved = true;

      if (d.kind === "pan" && d.moved) {
        setPan({ x: d.startPanX + dx, y: d.startPanY + dy });
      } else if (d.kind === "roi" && imgPt) {
        setDraftRoi({
          startX: d.startImgX,
          startY: d.startImgY,
          endX: imgPt.x,
          endY: imgPt.y,
        });
      }
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      const d = dragRef.current;
      if (d.kind === "none") return;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {}

      const rect = containerRef.current?.getBoundingClientRect();
      const imgPt = rect ? screenToImage(e.clientX - rect.left, e.clientY - rect.top) : null;

      if (d.kind === "roi") {
        if (d.moved && imgPt) {
          const rx = Math.abs(imgPt.x - d.startImgX) / 2;
          const ry = Math.abs(imgPt.y - d.startImgY) / 2;
          if (rx >= 4 && ry >= 4) {
            onRoiComplete({
              center_x: (d.startImgX + imgPt.x) / 2,
              center_y: (d.startImgY + imgPt.y) / 2,
              radius_x: rx,
              radius_y: ry,
            });
          }
        }
        setDraftRoi(null);
        d.kind = "none";
        return;
      }

      const wasMoved = d.moved;
      d.kind = "none";
      if (!wasMoved && imgPt) {
        const ix = Math.round(imgPt.x);
        const iy = Math.round(imgPt.y);
        if (toolMode === "eyedropper") onEyedropperClick(ix, iy);
        else if (toolMode === "eraser") onEraserClick(ix, iy);
      }
    };

    const layout = getLayout();
    const activeSrc = isPeekingOriginal && originalUrl ? originalUrl : displayUrl;

    return (
      <div className="flex-1 glass-panel p-3 flex flex-col min-h-0">
        {error && (
          <div
            className="mb-2 p-2.5 rounded-xl flex items-center gap-2 text-[11px]"
            style={{
              background: "rgba(241, 107, 117, 0.12)",
              border: "1px solid rgba(241, 107, 117, 0.25)",
              color: "#F16B75",
            }}
          >
            <AlertCircle size={13} className="shrink-0" />
            <span className="truncate">{error}</span>
            <button onClick={onDismissError} className="ml-auto opacity-70 hover:opacity-100">
              ×
            </button>
          </div>
        )}

        <div
          ref={containerRef}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={onLeaveCanvas}
          onDoubleClick={resetViewport}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files?.length) onDropFiles(e.dataTransfer.files);
          }}
          className="flex-1 relative rounded-xl overflow-hidden flex items-center justify-center min-h-0 select-none"
          style={{
            background: "rgba(0,0,0,0.36)",
            cursor:
              toolMode === "eyedropper" || toolMode === "roi" || toolMode === "eraser"
                ? "crosshair"
                : imageInfo
                  ? "grab"
                  : "default",
          }}
        >
          {imageInfo && layout && activeSrc ? (
            <>
              <img
                src={activeSrc}
                alt="Tissue color analysis"
                draggable={false}
                style={{
                  position: "absolute",
                  left: layout.offsetX,
                  top: layout.offsetY,
                  width: layout.displayW,
                  height: layout.displayH,
                  maxWidth: "none",
                  maxHeight: "none",
                  pointerEvents: "none",
                  imageRendering: zoom > 2.5 ? "pixelated" : "auto",
                }}
              />
              {showContours && contoursOverlayUrl && !isPeekingOriginal && (
                <img
                  src={contoursOverlayUrl}
                  alt="Object contours"
                  draggable={false}
                  style={{
                    position: "absolute",
                    left: layout.offsetX,
                    top: layout.offsetY,
                    width: layout.displayW,
                    height: layout.displayH,
                    maxWidth: "none",
                    maxHeight: "none",
                    pointerEvents: "none",
                  }}
                />
              )}
              {showHeatmap && heatmapUrl && !isPeekingOriginal && (
                <img
                  src={heatmapUrl}
                  alt="Density heatmap"
                  draggable={false}
                  style={{
                    position: "absolute",
                    left: layout.offsetX,
                    top: layout.offsetY,
                    width: layout.displayW,
                    height: layout.displayH,
                    maxWidth: "none",
                    maxHeight: "none",
                    pointerEvents: "none",
                    opacity: heatmapOpacity,
                    mixBlendMode: "screen",
                  }}
                />
              )}
              <canvas
                ref={canvasRef}
                className="absolute inset-0 w-full h-full pointer-events-none"
              />
            </>
          ) : (
            <div
              onClick={onPickImage}
              className="text-center cursor-pointer px-6 py-8 rounded-2xl transition-all hover:bg-white/[0.03]"
              style={{ color: "var(--text-4)" }}
            >
              <div
                className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-3"
                style={{ background: "var(--bg-2)", border: "1px solid var(--border-2)" }}
              >
                <Palette size={28} className="opacity-30" />
              </div>
              <p className="text-[12px] font-semibold" style={{ color: "var(--text-2)" }}>
                Select or drop an image to begin
              </p>
              <p style={{ color: "var(--text-5)" }} className="text-[10px] mt-1">
                K-Means++ • Beer-Lambert Stain Deconvolution • H-Score & KDE Heatmap
              </p>
            </div>
          )}

          {isDragOver && (
            <div
              className="absolute inset-2 rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-2 pointer-events-none z-20"
              style={{
                borderColor: "#32D5E8",
                background: "rgba(8, 13, 24, 0.78)",
                backdropFilter: "blur(4px)",
              }}
            >
              <Upload size={26} style={{ color: "#32D5E8" }} />
              <p className="text-[12px] font-semibold" style={{ color: "#E8EEF8" }}>
                Drop image to load into Color Analysis
              </p>
            </div>
          )}

          {isProcessing && (
            <div
              className="absolute inset-0 flex flex-col items-center justify-center gap-3 animate-fade-in z-20"
              style={{ background: "rgba(0,0,0,0.55)", backdropFilter: "blur(4px)" }}
            >
              <div className="spinner-lg" />
              <p style={{ color: "var(--text-1)" }} className="text-[12px] font-semibold">
                Analyzing colors...
              </p>
            </div>
          )}

          {/* Floating Viewport Controls */}
          {imageInfo && (
            <div
              className="absolute top-3 left-3 flex items-center gap-1.5 px-2.5 py-1 rounded-xl z-10"
              style={{
                background: "rgba(11, 18, 32, 0.84)",
                border: "1px solid var(--border-2)",
                backdropFilter: "blur(8px)",
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => setZoom((z) => Math.max(MIN_ZOOM, +(z / 1.25).toFixed(2)))}
                className="p-1 rounded hover:bg-white/10"
                style={{ color: "var(--text-2)" }}
                title="Zoom Out"
              >
                <ZoomOut size={13} />
              </button>
              <span className="text-[10px] font-bold min-w-[36px] text-center tabular-nums text-white">
                {Math.round(zoom * 100)}%
              </span>
              <button
                onClick={() => setZoom((z) => Math.min(MAX_ZOOM, +(z * 1.25).toFixed(2)))}
                className="p-1 rounded hover:bg-white/10"
                style={{ color: "var(--text-2)" }}
                title="Zoom In"
              >
                <ZoomIn size={13} />
              </button>
              <button
                onClick={resetViewport}
                className="p-1 rounded hover:bg-white/10"
                style={{ color: "var(--text-2)" }}
                title="Fit View"
              >
                <Maximize2 size={12} />
              </button>

              {contoursOverlayUrl && (
                <button
                  onClick={onToggleContours}
                  className="px-1.5 py-0.5 rounded hover:bg-white/10 text-[9.5px] font-semibold"
                  style={{ color: showContours ? "#32D5E8" : "var(--text-4)" }}
                  title="Toggle Object Contours"
                >
                  Contours
                </button>
              )}

              {heatmapUrl && (
                <button
                  onClick={onToggleHeatmap}
                  className="p-1 rounded hover:bg-white/10"
                  style={{ color: showHeatmap ? "#F5B942" : "var(--text-4)" }}
                  title="Toggle Heatmap Overlay"
                >
                  <Flame size={13} />
                </button>
              )}

              <button
                onPointerDown={() => onTogglePeekOriginal(true)}
                onPointerUp={() => onTogglePeekOriginal(false)}
                onPointerLeave={() => onTogglePeekOriginal(false)}
                className="p-1 rounded hover:bg-white/10"
                style={{ color: isPeekingOriginal ? "#F5B942" : "var(--text-2)" }}
                title="Hold to compare Original Image"
              >
                {isPeekingOriginal ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }
);

export default ColorAnalysisViewport;
