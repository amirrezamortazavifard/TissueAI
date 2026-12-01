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
  MousePointer,
  Circle,
  Pentagon,
  Pipette,
  Eraser,
  Undo2,
  Redo2,
  Columns2,
  Layers,
} from "lucide-react";
import {
  ColorImageInfo,
  ColorObjectSummary,
  ColorRoiEllipse,
  ColorRoiItem,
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
  hoveredClusterMaskUrl: string | null;
  ihcOverlayUrl: string | null;
  showIhcOverlay: boolean;
  rois: ColorRoiItem[];
  toolMode: ToolMode;
  stainPickStepLabel?: string | null;
  canUndo: boolean;
  canRedo: boolean;
  selectedObjectId: number | null;
  selectedObject: ColorObjectSummary | null;
  isProcessing: boolean;
  isDragOver: boolean;
  error: string | null;
  isPeekingOriginal: boolean;
  originalUrl: string | null;
  onChangeToolMode: (mode: ToolMode) => void;
  onUndo: () => void;
  onRedo: () => void;
  onTogglePeekOriginal: (peek: boolean) => void;
  onToggleContours: () => void;
  onToggleHeatmap: () => void;
  onToggleIhcOverlay: () => void;
  onPickImage: () => void;
  onDropFiles: (files: FileList) => void;
  onDismissError: () => void;
  onRoiComplete: (roi: ColorRoiEllipse) => void;
  onPolygonComplete: (points: [number, number][]) => void;
  onEyedropperClick: (x: number, y: number) => void;
  onEraserClick: (x: number, y: number) => void;
  onStainPickClick: (x: number, y: number, rgb: [number, number, number]) => void;
  onHoverPixel: (x: number, y: number) => void;
  onLeaveCanvas: () => void;
}

const PAD = 16;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 12;

const TOOL_HINTS: Record<ToolMode, string> = {
  select: "Drag to pan • Scroll to zoom • Double-click to fit",
  roi: "Click and drag to draw an elliptical ROI",
  polygon: "Click to add vertices • Double-click or click start point to close • Esc cancels",
  eyedropper: "Click any pixel to isolate matching color region",
  eraser: "Click on tissue/stain artifacts to inpaint & remove",
  stain_pick: "Click on the image to sample stain/background RGB vector",
};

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
      hoveredClusterMaskUrl,
      ihcOverlayUrl,
      showIhcOverlay,
      rois,
      toolMode,
      stainPickStepLabel,
      canUndo,
      canRedo,
      selectedObject,
      isProcessing,
      isDragOver,
      error,
      isPeekingOriginal,
      originalUrl,
      onChangeToolMode,
      onUndo,
      onRedo,
      onTogglePeekOriginal,
      onToggleContours,
      onToggleHeatmap,
      onToggleIhcOverlay,
      onPickImage,
      onDropFiles,
      onDismissError,
      onRoiComplete,
      onPolygonComplete,
      onEyedropperClick,
      onEraserClick,
      onStainPickClick,
      onHoverPixel,
      onLeaveCanvas,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const samplerCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const rafRef = useRef<number>(0);
    const hoverTimerRef = useRef<number>(0);

    const [zoom, setZoom] = useState(1);
    const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
    const [containerSize, setContainerSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
    const [splitMode, setSplitMode] = useState(false);
    const [splitPct, setSplitPct] = useState(50);
    const [draggingSplit, setDraggingSplit] = useState(false);

    const [draftRoi, setDraftRoi] = useState<{
      startX: number;
      startY: number;
      endX: number;
      endY: number;
    } | null>(null);
    const [polyPoints, setPolyPoints] = useState<[number, number][]>([]);
    const [polyHoverPt, setPolyHoverPt] = useState<[number, number] | null>(null);

    const [liveProbe, setLiveProbe] = useState<{
      x: number;
      y: number;
      r: number;
      g: number;
      b: number;
      hex: string;
      od: number;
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

    const getLayout = useCallback(() => {
      if (!imageInfo || containerSize.w === 0 || containerSize.h === 0) return null;
      const cw = containerSize.w;
      const ch = containerSize.h;
      const availW = Math.max(100, cw - PAD * 2);
      const availH = Math.max(100, ch - PAD * 2);
      const baseScale = Math.min(availW / imageInfo.width, availH / imageInfo.height);
      const effScale = baseScale * zoom;
      const displayW = imageInfo.width * effScale;
      const displayH = imageInfo.height * effScale;
      const offsetX = (cw - displayW) / 2 + pan.x;
      const offsetY = (ch - displayH) / 2 + pan.y;
      return { cw, ch, baseScale, effScale, displayW, displayH, offsetX, offsetY };
    }, [imageInfo, containerSize, zoom, pan]);

    const resetViewport = useCallback(() => {
      setZoom(1);
      setPan({ x: 0, y: 0 });
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        resetViewport,
        zoomToObject: (obj: ColorObjectSummary) => {
          const layout = getLayout();
          if (!layout || !imageInfo) return;
          const { baseScale } = layout;
          const targetSpan = Math.max(obj.bbox_w, obj.bbox_h, 40);
          const desiredW = Math.min(layout.cw, layout.ch) * 0.35;
          const targetScale = desiredW / targetSpan;
          const nextZoom = Math.max(1, Math.min(MAX_ZOOM, targetScale / baseScale));
          const nextEffScale = baseScale * nextZoom;

          setZoom(nextZoom);
          setPan({
            x: (imageInfo.width / 2 - obj.centroid_x) * nextEffScale,
            y: (imageInfo.height / 2 - obj.centroid_y) * nextEffScale,
          });
        },
      }),
      [getLayout, imageInfo, resetViewport]
    );

    useEffect(() => {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      setPolyPoints([]);
    }, [imageInfo?.file_path]);

    // Reset draft polygon when switching away from polygon tool
    useEffect(() => {
      if (toolMode !== "polygon") {
        setPolyPoints([]);
        setPolyHoverPt(null);
      }
    }, [toolMode]);

    // Keyboard shortcuts (V, R, P, I, E, Escape, Enter, Ctrl+Z, Ctrl+Y)
    useEffect(() => {
      const onKeyDown = (e: KeyboardEvent) => {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
          e.preventDefault();
          if (e.shiftKey) {
            if (canRedo) onRedo();
          } else if (canUndo) {
            onUndo();
          }
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
          e.preventDefault();
          if (canRedo) onRedo();
          return;
        }

        if (e.key === "Escape" && polyPoints.length > 0) {
          setPolyPoints([]);
          setPolyHoverPt(null);
          return;
        }
        if (e.key === "Enter" && toolMode === "polygon" && polyPoints.length >= 3) {
          onPolygonComplete(polyPoints);
          setPolyPoints([]);
          setPolyHoverPt(null);
          return;
        }

        switch (e.key.toLowerCase()) {
          case "v":
            onChangeToolMode("select");
            break;
          case "r":
            onChangeToolMode("roi");
            break;
          case "p":
            onChangeToolMode("polygon");
            break;
          case "i":
            onChangeToolMode("eyedropper");
            break;
          case "e":
            onChangeToolMode("eraser");
            break;
        }
      };
      window.addEventListener("keydown", onKeyDown);
      return () => window.removeEventListener("keydown", onKeyDown);
    }, [canUndo, canRedo, onUndo, onRedo, onChangeToolMode, toolMode, polyPoints, onPolygonComplete]);

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;
      const update = () => {
        const rect = container.getBoundingClientRect();
        setContainerSize({ w: rect.width, h: rect.height });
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

    const activeSrc = isPeekingOriginal && originalUrl ? originalUrl : displayUrl;

    // Keep offscreen sampler canvas synced with active image for instant RGB/OD probing
    useEffect(() => {
      if (!activeSrc || !imageInfo) {
        samplerCanvasRef.current = null;
        return;
      }
      let cancelled = false;
      const img = new Image();
      img.onload = () => {
        if (cancelled) return;
        const c = document.createElement("canvas");
        c.width = imageInfo.width;
        c.height = imageInfo.height;
        const ctx = c.getContext("2d", { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(img, 0, 0, imageInfo.width, imageInfo.height);
          samplerCanvasRef.current = c;
        }
      };
      img.src = activeSrc;
      return () => {
        cancelled = true;
      };
    }, [activeSrc, imageInfo]);

    const sampleRgbAt = useCallback((ix: number, iy: number): [number, number, number] | null => {
      const c = samplerCanvasRef.current;
      if (!c) return null;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      if (!ctx) return null;
      const cx = Math.max(0, Math.min(c.width - 1, ix));
      const cy = Math.max(0, Math.min(c.height - 1, iy));
      const d = ctx.getImageData(cx, cy, 1, 1).data;
      return [d[0], d[1], d[2]];
    }, []);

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

      // Saved ROIs
      rois.forEach((roi) => {
        ctx.save();
        ctx.strokeStyle = "#32D5E8";
        ctx.fillStyle = "rgba(50, 213, 232, 0.09)";
        ctx.lineWidth = 1.6;
        if (roi.kind === "ellipse" && roi.radius_x && roi.radius_y) {
          const cx = (roi.center_x ?? 0) * effScale + offsetX;
          const cy = (roi.center_y ?? 0) * effScale + offsetY;
          const rx = roi.radius_x * effScale;
          const ry = roi.radius_y * effScale;
          ctx.beginPath();
          ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = "#32D5E8";
          ctx.font = "600 10px Inter, sans-serif";
          ctx.fillText(roi.name, cx - rx + 4, cy - ry - 4);
        } else if (roi.kind === "polygon" && roi.points && roi.points.length >= 3) {
          ctx.beginPath();
          roi.points.forEach(([px, py], i) => {
            const sx = px * effScale + offsetX;
            const sy = py * effScale + offsetY;
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          });
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          const first = roi.points[0];
          ctx.fillStyle = "#32D5E8";
          ctx.font = "600 10px Inter, sans-serif";
          ctx.fillText(roi.name, first[0] * effScale + offsetX, first[1] * effScale + offsetY - 6);
        }
        ctx.restore();
      });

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

      // Draft Polygon ROI
      if (polyPoints.length > 0) {
        ctx.save();
        ctx.beginPath();
        polyPoints.forEach(([px, py], i) => {
          const sx = px * effScale + offsetX;
          const sy = py * effScale + offsetY;
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        if (polyHoverPt) {
          ctx.lineTo(polyHoverPt[0] * effScale + offsetX, polyHoverPt[1] * effScale + offsetY);
        }
        ctx.strokeStyle = "#F5B942";
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.stroke();

        polyPoints.forEach(([px, py], i) => {
          const sx = px * effScale + offsetX;
          const sy = py * effScale + offsetY;
          ctx.beginPath();
          ctx.arc(sx, sy, i === 0 ? 5 : 3.5, 0, Math.PI * 2);
          ctx.fillStyle = i === 0 ? "#32D5E8" : "#F5B942";
          ctx.fill();
        });
        ctx.restore();
      }
    }, [getLayout, imageInfo, rois, selectedObject, showContours, draftRoi, polyPoints, polyHoverPt]);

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
        if (!imageInfo) return;
        e.preventDefault();
        const container = containerRef.current;
        const layout = getLayout();
        if (!container || !layout) return;

        const rect = container.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
        const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom * factor));
        if (nextZoom === zoom) return;

        const ix = (sx - layout.offsetX) / layout.effScale;
        const iy = (sy - layout.offsetY) / layout.effScale;
        const nextEffScale = layout.baseScale * nextZoom;
        const nextDisplayW = imageInfo.width * nextEffScale;
        const nextDisplayH = imageInfo.height * nextEffScale;
        const nextPanX = sx - (layout.cw - nextDisplayW) / 2 - ix * nextEffScale;
        const nextPanY = sy - (layout.ch - nextDisplayH) / 2 - iy * nextEffScale;

        setZoom(nextZoom);
        setPan({ x: nextPanX, y: nextPanY });
      },
      [imageInfo, getLayout, zoom]
    );

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!imageInfo) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const imgPt = screenToImage(sx, sy);

      if (e.button === 0 && toolMode === "polygon" && imgPt) {
        if (polyPoints.length >= 3) {
          const layout = getLayout();
          if (layout) {
            const firstSx = polyPoints[0][0] * layout.effScale + layout.offsetX;
            const firstSy = polyPoints[0][1] * layout.effScale + layout.offsetY;
            if (Math.hypot(sx - firstSx, sy - firstSy) <= 10) {
              onPolygonComplete(polyPoints);
              setPolyPoints([]);
              setPolyHoverPt(null);
              return;
            }
          }
        }
        setPolyPoints((prev) => [...prev, [imgPt.x, imgPt.y]]);
        return;
      }

      if (e.button === 1 || (e.button === 0 && toolMode !== "roi")) {
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = {
          kind: "pan",
          moved: false,
          startScreenX: sx,
          startScreenY: sy,
          startPanX: pan.x,
          startPanY: pan.y,
          startImgX: imgPt?.x ?? 0,
          startImgY: imgPt?.y ?? 0,
        };
      } else if (e.button === 0 && toolMode === "roi" && imgPt) {
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = {
          kind: "roi",
          moved: false,
          startScreenX: sx,
          startScreenY: sy,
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
      if (!imageInfo) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (draggingSplit) {
        const pct = Math.max(5, Math.min(95, (sx / rect.width) * 100));
        setSplitPct(pct);
        return;
      }

      const d = dragRef.current;
      const imgPt = screenToImage(sx, sy);

      if (imgPt) {
        const ix = Math.round(imgPt.x);
        const iy = Math.round(imgPt.y);
        const rgb = sampleRgbAt(ix, iy);
        if (rgb) {
          const [r, g, b] = rgb;
          const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
          const luma = Math.max(1, 0.299 * r + 0.587 * g + 0.114 * b);
          const od = Math.log10(255 / luma);
          setLiveProbe({ x: ix, y: iy, r, g, b, hex, od });
        }
        if (toolMode === "polygon" && polyPoints.length > 0) {
          setPolyHoverPt([imgPt.x, imgPt.y]);
        }
      }

      if (d.kind === "pan") {
        const dx = sx - d.startScreenX;
        const dy = sy - d.startScreenY;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) d.moved = true;
        if (d.moved) {
          setPan({ x: d.startPanX + dx, y: d.startPanY + dy });
        }
      } else if (d.kind === "roi" && imgPt) {
        const dx = sx - d.startScreenX;
        const dy = sy - d.startScreenY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) d.moved = true;
        setDraftRoi({
          startX: d.startImgX,
          startY: d.startImgY,
          endX: imgPt.x,
          endY: imgPt.y,
        });
      } else if (imgPt && d.kind === "none") {
        window.clearTimeout(hoverTimerRef.current);
        const ix = Math.round(imgPt.x);
        const iy = Math.round(imgPt.y);
        hoverTimerRef.current = window.setTimeout(() => {
          onHoverPixel(ix, iy);
        }, 45);
      }
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      if (draggingSplit) {
        setDraggingSplit(false);
        return;
      }
      const d = dragRef.current;
      dragRef.current.kind = "none";

      if (d.kind === "roi") {
        const finished = draftRoi;
        setDraftRoi(null);
        if (d.moved && finished) {
          const rx = Math.abs(finished.endX - finished.startX) / 2;
          const ry = Math.abs(finished.endY - finished.startY) / 2;
          if (rx > 4 && ry > 4) {
            onRoiComplete({
              center_x: (finished.startX + finished.endX) / 2,
              center_y: (finished.startY + finished.endY) / 2,
              radius_x: rx,
              radius_y: ry,
            });
          }
        }
        return;
      }

      if (d.kind === "pan" && !d.moved && imageInfo) {
        const rect = e.currentTarget.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const imgPt = screenToImage(sx, sy);
        if (!imgPt) return;
        const ix = Math.round(imgPt.x);
        const iy = Math.round(imgPt.y);
        if (toolMode === "eyedropper") onEyedropperClick(ix, iy);
        else if (toolMode === "eraser") onEraserClick(ix, iy);
        else if (toolMode === "stain_pick") {
          const rgb = sampleRgbAt(ix, iy);
          if (rgb) onStainPickClick(ix, iy, rgb);
        }
      }
    };

    const layout = getLayout();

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
          onPointerLeave={() => {
            setLiveProbe(null);
            onLeaveCanvas();
          }}
          onDoubleClick={() => {
            if (toolMode === "polygon" && polyPoints.length >= 3) {
              onPolygonComplete(polyPoints);
              setPolyPoints([]);
              setPolyHoverPt(null);
            } else if (toolMode !== "polygon") {
              resetViewport();
            }
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files?.length) onDropFiles(e.dataTransfer.files);
          }}
          className="flex-1 relative rounded-xl overflow-hidden flex items-center justify-center min-h-0 select-none"
          style={{
            background: "rgba(0,0,0,0.36)",
            cursor:
              toolMode === "eyedropper" ||
              toolMode === "roi" ||
              toolMode === "polygon" ||
              toolMode === "eraser" ||
              toolMode === "stain_pick"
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

              {/* Split-view Original comparison on left side */}
              {splitMode && originalUrl && (
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
                >
                  <img
                    src={originalUrl}
                    alt="Original split comparison"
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
                </div>
              )}

              {showIhcOverlay && ihcOverlayUrl && !isPeekingOriginal && (
                <img
                  src={ihcOverlayUrl}
                  alt="IHC intensity overlay"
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

              {hoveredClusterMaskUrl && !isPeekingOriginal && (
                <img
                  src={hoveredClusterMaskUrl}
                  alt="Hovered cluster highlight"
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

              {/* Split divider handle */}
              {splitMode && originalUrl && (
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDraggingSplit(true);
                  }}
                  className="absolute top-0 bottom-0 z-10 cursor-ew-resize"
                  style={{ left: `${splitPct}%`, width: 2, background: "#32D5E8" }}
                >
                  <div
                    className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-8 rounded-lg flex items-center justify-center text-[10px] font-bold"
                    style={{
                      background: "rgba(11,18,32,0.92)",
                      border: "1px solid #32D5E8",
                      color: "#32D5E8",
                    }}
                  >
                    ⇄
                  </div>
                </div>
              )}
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
                K-Means++ (RGB/LAB/HSV) • Beer-Lambert Deconvolution • H-Score, Allred & KDE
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

          {/* Top-Left Zoom & Layer Controls */}
          {imageInfo && (
            <div
              className="absolute top-3 left-3 flex items-center gap-1 px-2 py-1 rounded-xl z-10"
              style={{
                background: "rgba(11, 18, 32, 0.86)",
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
              <span className="text-[10px] font-bold min-w-[34px] text-center tabular-nums text-white">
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

              {originalUrl && (
                <button
                  onClick={() => setSplitMode((v) => !v)}
                  className="p-1 rounded hover:bg-white/10"
                  style={{ color: splitMode ? "#32D5E8" : "var(--text-3)" }}
                  title="Split-View Before/After Slider"
                >
                  <Columns2 size={13} />
                </button>
              )}

              {ihcOverlayUrl && (
                <button
                  onClick={onToggleIhcOverlay}
                  className="px-1.5 py-0.5 rounded hover:bg-white/10 text-[9.5px] font-semibold flex items-center gap-1"
                  style={{ color: showIhcOverlay ? "#F59E0B" : "var(--text-4)" }}
                  title="Toggle IHC +1/+2/+3 Overlay"
                >
                  <Layers size={11} /> IHC
                </button>
              )}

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

          {/* Top-Right Floating Mini-Toolbar */}
          {imageInfo && (
            <div
              className="absolute top-3 right-3 flex items-center gap-0.5 px-1.5 py-1 rounded-xl z-10"
              style={{
                background: "rgba(11, 18, 32, 0.86)",
                border: "1px solid var(--border-2)",
                backdropFilter: "blur(8px)",
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {(
                [
                  { mode: "select" as ToolMode, icon: <MousePointer size={13} />, title: "Pan (V)" },
                  { mode: "roi" as ToolMode, icon: <Circle size={13} />, title: "Ellipse ROI (R)" },
                  { mode: "polygon" as ToolMode, icon: <Pentagon size={13} />, title: "Polygon ROI (P)" },
                  { mode: "eyedropper" as ToolMode, icon: <Pipette size={13} />, title: "Eyedropper (I)" },
                  { mode: "eraser" as ToolMode, icon: <Eraser size={13} />, title: "Eraser (E)" },
                ]
              ).map((t) => (
                <button
                  key={t.mode}
                  onClick={() => onChangeToolMode(t.mode)}
                  title={t.title}
                  className="p-1.5 rounded-lg transition-all"
                  style={{
                    background: toolMode === t.mode ? "rgba(50,213,232,0.22)" : "transparent",
                    color: toolMode === t.mode ? "#32D5E8" : "var(--text-3)",
                  }}
                >
                  {t.icon}
                </button>
              ))}
              <div className="w-[1px] h-4 mx-1" style={{ background: "var(--border-2)" }} />
              <button
                onClick={onUndo}
                disabled={!canUndo}
                title="Undo (Ctrl+Z)"
                className="p-1.5 rounded-lg hover:bg-white/10 disabled:opacity-30"
                style={{ color: "var(--text-2)" }}
              >
                <Undo2 size={13} />
              </button>
              <button
                onClick={onRedo}
                disabled={!canRedo}
                title="Redo (Ctrl+Y)"
                className="p-1.5 rounded-lg hover:bg-white/10 disabled:opacity-30"
                style={{ color: "var(--text-2)" }}
              >
                <Redo2 size={13} />
              </button>
            </div>
          )}

          {/* Bottom Live Inspector & Tool Hint Bar */}
          {imageInfo && (
            <div
              className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl z-10 text-[10px] pointer-events-none"
              style={{
                background: "rgba(11, 18, 32, 0.84)",
                border: "1px solid var(--border-2)",
                backdropFilter: "blur(8px)",
                color: "var(--text-3)",
              }}
            >
              <span className="truncate">
                {toolMode === "stain_pick" && stainPickStepLabel
                  ? stainPickStepLabel
                  : TOOL_HINTS[toolMode]}
              </span>
              {liveProbe ? (
                <div className="flex items-center gap-2.5 shrink-0 font-mono tabular-nums text-[10px]">
                  <span>
                    ({liveProbe.x}, {liveProbe.y})
                    {imageInfo.is_calibrated && imageInfo.mpp_x > 0
                      ? ` • ${(liveProbe.x * imageInfo.mpp_x).toFixed(1)}µm`
                      : ""}
                  </span>
                  <span className="flex items-center gap-1">
                    <span
                      className="w-2.5 h-2.5 rounded-sm inline-block border border-white/25"
                      style={{ background: liveProbe.hex }}
                    />
                    {liveProbe.hex}
                  </span>
                  <span>
                    RGB({liveProbe.r},{liveProbe.g},{liveProbe.b})
                  </span>
                  <span style={{ color: "#32D5E8" }}>OD {liveProbe.od.toFixed(2)}</span>
                </div>
              ) : (
                <span className="shrink-0 opacity-60">
                  {imageInfo.width}×{imageInfo.height}px
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }
);

export default ColorAnalysisViewport;
