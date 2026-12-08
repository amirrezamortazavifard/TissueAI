import {
  useRef,
  useEffect,
  useCallback,
  useState,
  forwardRef,
  useImperativeHandle,
} from "react";
import {
  Target,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Eye,
  EyeOff,
  Tag,
  Crosshair,
  Upload,
  AlertCircle,
  Square,
} from "lucide-react";
import {
  BoundingBox,
  DetectionEngineMode,
  DetectionImageInfo,
  DetectionInfo,
  ExemplarBoxInput,
  boxCenterToTopLeft,
  getClassColor,
} from "./types";

export interface DetectionViewportHandle {
  zoomToBox: (box: BoundingBox) => void;
  resetViewport: () => void;
}

interface DetectionViewportProps {
  imageInfo: DetectionImageInfo | null;
  detections: DetectionInfo[];
  visibleDetections: DetectionInfo[];
  selectedDetection: number | null;
  focusMode: boolean;
  focusTarget: BoundingBox | null;
  isProcessing: boolean;
  engineMode: DetectionEngineMode;
  progress?: {
    current: number;
    total: number;
    percentage: number;
    message: string;
  } | null;
  isDragOver: boolean;
  error: string | null;
  animationPhase: "idle" | "detecting" | "revealing";
  revealedCount: number;
  showBoxes: boolean;
  showLabels: boolean;
  exemplarDrawMode?: boolean;
  exemplarNegativeMode?: boolean;
  exemplarBoxes?: ExemplarBoxInput[];
  onAddExemplarBox?: (box: Omit<ExemplarBoxInput, "id">) => void;
  onToggleShowBoxes: () => void;
  onToggleShowLabels: () => void;
  onToggleFocusMode: () => void;
  onCancelProcessing?: () => void;
  onSelectDetection: (det: DetectionInfo | null) => void;
  onPickImage: () => void;
  onDropFiles: (files: FileList) => void;
}

const PAD = 16;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 12;

function computeScaleBar(
  effScale: number,
  isCalibrated: boolean,
  mppX: number
): { widthPx: number; label: string } | null {
  if (effScale <= 0) return null;

  if (isCalibrated && mppX > 0) {
    const umPerScreenPx = mppX / effScale;
    const niceMicrons = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];
    let best = niceMicrons[0];
    let bestDiff = Infinity;
    for (const um of niceMicrons) {
      const px = um / umPerScreenPx;
      const diff = Math.abs(px - 90);
      if (px >= 36 && px <= 160 && diff < bestDiff) {
        best = um;
        bestDiff = diff;
      }
    }
    const widthPx = Math.max(24, Math.min(180, best / umPerScreenPx));
    const label = best >= 1000 ? `${(best / 1000).toFixed(best % 1000 === 0 ? 0 : 1)} mm` : `${best} µm`;
    return { widthPx, label };
  }

  const nicePixels = [10, 25, 50, 100, 200, 250, 500, 1000, 2000];
  let best = nicePixels[0];
  let bestDiff = Infinity;
  for (const p of nicePixels) {
    const screenPx = p * effScale;
    const diff = Math.abs(screenPx - 90);
    if (screenPx >= 36 && screenPx <= 160 && diff < bestDiff) {
      best = p;
      bestDiff = diff;
    }
  }
  const widthPx = Math.max(24, Math.min(180, best * effScale));
  return { widthPx, label: `${best} px` };
}

const DetectionViewport = forwardRef<DetectionViewportHandle, DetectionViewportProps>(
  function DetectionViewport(
    {
      imageInfo,
      detections,
      visibleDetections,
      selectedDetection,
      focusMode,
      focusTarget,
      isProcessing,
      engineMode,
      progress = null,
      isDragOver,
      error,
      animationPhase,
      revealedCount,
      showBoxes,
      showLabels,
      exemplarDrawMode = false,
      exemplarNegativeMode = false,
      exemplarBoxes = [],
      onAddExemplarBox,
      onToggleShowBoxes,
      onToggleShowLabels,
      onToggleFocusMode,
      onCancelProcessing,
      onSelectDetection,
      onPickImage,
      onDropFiles,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const cursorReadoutRef = useRef<HTMLDivElement>(null);
    const hoveredRef = useRef<number | null>(null);
    const rafRef = useRef<number>(0);

    const [zoom, setZoom] = useState(1);
    const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
    const [containerSize, setContainerSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
    const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
    const [spacePressed, setSpacePressed] = useState(false);
    const [draftExemplar, setDraftExemplar] = useState<{
      x0: number;
      y0: number;
      x1: number;
      y1: number;
      negative: boolean;
    } | null>(null);

    const dragStateRef = useRef<{
      active: boolean;
      kind: "pan" | "exemplar";
      negative: boolean;
      moved: boolean;
      startX: number;
      startY: number;
      startPanX: number;
      startPanY: number;
      startImgX: number;
      startImgY: number;
    }>({
      active: false,
      kind: "pan",
      negative: false,
      moved: false,
      startX: 0,
      startY: 0,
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

    const zoomToBox = useCallback(
      (box: BoundingBox) => {
        const container = containerRef.current;
        if (!container || !imageInfo) return;
        const cw = container.clientWidth;
        const ch = container.clientHeight;
        if (cw <= 0 || ch <= 0) return;

        const baseScale = getBaseScale(cw, ch);
        const availW = Math.max(1, cw - PAD * 2);
        const availH = Math.max(1, ch - PAD * 2);

        const targetScale = Math.min(
          (availW * 0.32) / Math.max(box.width, 20),
          (availH * 0.32) / Math.max(box.height, 20)
        );
        const nextZoom = Math.max(1, Math.min(MAX_ZOOM, targetScale / baseScale));
        const nextEffScale = baseScale * nextZoom;

        setZoom(nextZoom);
        setPan({
          x: (imageInfo.width / 2 - box.x) * nextEffScale,
          y: (imageInfo.height / 2 - box.y) * nextEffScale,
        });
      },
      [imageInfo, getBaseScale]
    );

    useImperativeHandle(ref, () => ({ zoomToBox, resetViewport }), [zoomToBox, resetViewport]);

    // Reset viewport when a new image is loaded
    useEffect(() => {
      resetViewport();
    }, [imageInfo?.file_path, resetViewport]);

    // Observe container dimensions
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

      if (!showBoxes) return;

      visibleDetections.forEach((det, i) => {
        if (animationPhase === "revealing" && i >= revealedCount) return;

        const box = det.original_box;
        const rect = boxCenterToTopLeft(box);
        const x = rect.x * effScale + offsetX;
        const y = rect.y * effScale + offsetY;
        const w = rect.width * effScale;
        const h = rect.height * effScale;

        // Cull boxes completely outside viewport
        if (x + w < -40 || y + h < -40 || x > cw + 40 || y > ch + 40) return;

        const isSelected = selectedDetection === det.index;
        const isHovered = hoveredIndex === det.index;
        const isFocused =
          focusMode &&
          (isSelected ||
            (focusTarget !== null &&
              Math.abs(focusTarget.x - box.x) < 0.05 &&
              Math.abs(focusTarget.y - box.y) < 0.05 &&
              Math.abs(focusTarget.width - box.width) < 0.05));
        const color = getClassColor(box.class_id);

        let animOffset = 0;
        if (animationPhase === "revealing" && i < revealedCount) {
          const progress = Math.min(1, (revealedCount - i) / 4);
          animOffset = (1 - progress) * 10;
        }

        ctx.save();
        if (focusMode && focusTarget && !isFocused) {
          ctx.globalAlpha = 0.1;
        }

        ctx.strokeStyle = isSelected || isFocused || isHovered ? color : `${color}B8`;
        ctx.lineWidth = isSelected || isFocused ? 2.2 : isHovered ? 1.8 : 1.25;
        ctx.strokeRect(x, y + animOffset, w, h);

        if (isSelected || isFocused || isHovered) {
          ctx.fillStyle = `${color}1A`;
          ctx.fillRect(x, y + animOffset, w, h);
        }

        // Badge or full label pill
        if (showLabels) {
          const text = `#${det.index} ${det.label} ${Math.round(det.confidence * 100)}%`;
          ctx.font = "600 10px Inter, system-ui, sans-serif";
          const metrics = ctx.measureText(text);
          const pillW = Math.ceil(metrics.width) + 10;
          const pillH = 16;
          const pillX = Math.max(2, Math.min(cw - pillW - 2, x));
          const pillY = y + animOffset - pillH - 2 >= 2 ? y + animOffset - pillH - 2 : y + animOffset + 2;

          ctx.fillStyle = isSelected || isFocused ? color : "rgba(11, 18, 32, 0.88)";
          ctx.beginPath();
          ctx.roundRect(pillX, pillY, pillW, pillH, 4);
          ctx.fill();

          ctx.strokeStyle = `${color}CC`;
          ctx.lineWidth = 1;
          ctx.stroke();

          ctx.fillStyle = isSelected || isFocused ? "#080D18" : "#E8EEF8";
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(text, pillX + 5, pillY + pillH / 2 + 0.5);
        } else {
          const badgeR = 8.5;
          const badgeX = x + badgeR + 1;
          const badgeY = y + animOffset - badgeR - 2;
          if (badgeY > badgeR && badgeX > 0 && badgeX < cw) {
            ctx.beginPath();
            ctx.arc(badgeX, badgeY, badgeR, 0, Math.PI * 2);
            ctx.fillStyle = isSelected ? color : "#101827";
            ctx.fill();
            ctx.strokeStyle = `${color}CC`;
            ctx.lineWidth = 1;
            ctx.stroke();

            ctx.fillStyle = isSelected ? "#080D18" : "#FFFFFF";
            ctx.font = "700 8.5px Inter, system-ui, sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(String(det.index), badgeX, badgeY + 0.5);
          }
        }

        ctx.restore();
      });

      // Focus spotlight overlay
      if (focusMode && focusTarget) {
        const rect = boxCenterToTopLeft(focusTarget);
        const x = rect.x * effScale + offsetX;
        const y = rect.y * effScale + offsetY;
        const w = rect.width * effScale;
        const h = rect.height * effScale;
        const pad = 16;
        const color = getClassColor(focusTarget.class_id);

        ctx.save();
        ctx.fillStyle = "rgba(0,0,0,0.68)";
        ctx.beginPath();
        ctx.rect(0, 0, cw, ch);
        ctx.roundRect(x - pad, y - pad, w + pad * 2, h + pad * 2, 8);
        ctx.fill("evenodd");

        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.shadowColor = color;
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.roundRect(x - pad, y - pad, w + pad * 2, h + pad * 2, 8);
        ctx.stroke();
        ctx.restore();
      }

      // Exemplar bounding boxes (positive & negative)
      exemplarBoxes.forEach((ex, i) => {
        const x1 = Math.min(ex.x1, ex.x2) * effScale + offsetX;
        const y1 = Math.min(ex.y1, ex.y2) * effScale + offsetY;
        const w = Math.abs(ex.x2 - ex.x1) * effScale;
        const h = Math.abs(ex.y2 - ex.y1) * effScale;
        const col = ex.negative ? "#F16B75" : "#20C997";

        ctx.save();
        ctx.fillStyle = ex.negative ? "rgba(241, 107, 117, 0.14)" : "rgba(32, 201, 151, 0.14)";
        ctx.fillRect(x1, y1, w, h);
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(x1, y1, w, h);
        ctx.setLineDash([]);

        const tag = ex.negative ? `-NEG #${i + 1}` : `+EXEMPLAR #${i + 1}`;
        ctx.font = "700 9.5px Inter, system-ui, sans-serif";
        const tw = ctx.measureText(tag).width + 10;
        const ty = Math.max(2, y1 - 18);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.roundRect(x1, ty, tw, 16, 4);
        ctx.fill();
        ctx.fillStyle = "#080D18";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(tag, x1 + 5, ty + 8);
        ctx.restore();
      });

      // Draft exemplar box while dragging
      if (draftExemplar) {
        const x1 = Math.min(draftExemplar.x0, draftExemplar.x1) * effScale + offsetX;
        const y1 = Math.min(draftExemplar.y0, draftExemplar.y1) * effScale + offsetY;
        const w = Math.abs(draftExemplar.x1 - draftExemplar.x0) * effScale;
        const h = Math.abs(draftExemplar.y1 - draftExemplar.y0) * effScale;
        const col = draftExemplar.negative ? "#F16B75" : "#32D5E8";

        ctx.save();
        ctx.fillStyle = draftExemplar.negative ? "rgba(241, 107, 117, 0.16)" : "rgba(50, 213, 232, 0.16)";
        ctx.fillRect(x1, y1, w, h);
        ctx.strokeStyle = col;
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(x1, y1, w, h);
        ctx.restore();
      }
    }, [
      getLayout,
      imageInfo,
      showBoxes,
      showLabels,
      visibleDetections,
      selectedDetection,
      hoveredIndex,
      focusMode,
      focusTarget,
      animationPhase,
      revealedCount,
      exemplarBoxes,
      draftExemplar,
    ]);

    useEffect(() => {
      drawCanvas();
    }, [drawCanvas]);

    const findDetectionAtScreenPos = useCallback(
      (sx: number, sy: number): DetectionInfo | null => {
        const layout = getLayout();
        if (!layout || !showBoxes) return null;
        const { effScale, offsetX, offsetY } = layout;

        for (let i = visibleDetections.length - 1; i >= 0; i--) {
          const det = visibleDetections[i];
          const rect = boxCenterToTopLeft(det.original_box);
          const bx = rect.x * effScale + offsetX;
          const by = rect.y * effScale + offsetY;
          const bw = rect.width * effScale;
          const bh = rect.height * effScale;
          if (sx >= bx && sx <= bx + bw && sy >= by && sy <= by + bh) {
            return det;
          }
        }
        return null;
      },
      [getLayout, visibleDetections, showBoxes]
    );

    const handleWheel = useCallback(
      (e: WheelEvent) => {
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
        const nextOffsetX = cx - imgX * nextEffScale;
        const nextOffsetY = cy - imgY * nextEffScale;

        const nextPanX = nextOffsetX + (imageInfo.width * nextEffScale) / 2 - layout.cw / 2;
        const nextPanY = nextOffsetY + (imageInfo.height * nextEffScale) / 2 - layout.ch / 2;

        setZoom(nextZoom);
        setPan({ x: nextPanX, y: nextPanY });
      },
      [getLayout, imageInfo, zoom]
    );

    // Attach non-passive wheel listener so scroll-to-zoom never scrolls parent layout
    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;
      container.addEventListener("wheel", handleWheel, { passive: false });
      return () => container.removeEventListener("wheel", handleWheel);
    }, [handleWheel]);

    // Hold Spacebar for quick Pan while in Exemplar drawing mode
    useEffect(() => {
      const isTextInput = (el: EventTarget | null) =>
        el instanceof HTMLElement &&
        (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);

      const onKeyDown = (e: KeyboardEvent) => {
        if (e.code === "Space" && !isTextInput(e.target)) {
          e.preventDefault();
          setSpacePressed(true);
        }
      };
      const onKeyUp = (e: KeyboardEvent) => {
        if (e.code === "Space") {
          setSpacePressed(false);
        }
      };
      const onBlur = () => setSpacePressed(false);
      window.addEventListener("keydown", onKeyDown);
      window.addEventListener("keyup", onKeyUp);
      window.addEventListener("blur", onBlur);
      return () => {
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
      };
    }, []);

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!imageInfo) return;
      if (e.button !== 0 && e.button !== 1) return;
      e.currentTarget.setPointerCapture(e.pointerId);

      const layout = getLayout();
      const container = containerRef.current;
      let ix = 0;
      let iy = 0;
      if (layout && container) {
        const rect = container.getBoundingClientRect();
        ix = Math.max(0, Math.min(imageInfo.width, (e.clientX - rect.left - layout.offsetX) / layout.effScale));
        iy = Math.max(0, Math.min(imageInfo.height, (e.clientY - rect.top - layout.offsetY) / layout.effScale));
      }

      const isDraw = exemplarDrawMode && e.button === 0 && !spacePressed;
      const isNeg = isDraw && (exemplarNegativeMode || e.shiftKey);

      dragStateRef.current = {
        active: true,
        kind: isDraw ? "exemplar" : "pan",
        negative: isNeg,
        moved: false,
        startX: e.clientX,
        startY: e.clientY,
        startPanX: pan.x,
        startPanY: pan.y,
        startImgX: ix,
        startImgY: iy,
      };
      if (isDraw) {
        setDraftExemplar({ x0: ix, y0: iy, x1: ix, y1: iy, negative: isNeg });
      }
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      const container = containerRef.current;
      const layout = getLayout();
      let imgX = 0;
      let imgY = 0;
      if (container && layout && imageInfo) {
        const rect = container.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const rawIx = (sx - layout.offsetX) / layout.effScale;
        const rawIy = (sy - layout.offsetY) / layout.effScale;
        imgX = Math.max(0, Math.min(imageInfo.width, rawIx));
        imgY = Math.max(0, Math.min(imageInfo.height, rawIy));
        const ix = Math.round(rawIx);
        const iy = Math.round(rawIy);

        if (cursorReadoutRef.current) {
          if (ix >= 0 && iy >= 0 && ix <= imageInfo.width && iy <= imageInfo.height) {
            cursorReadoutRef.current.textContent = `X:${ix} Y:${iy}`;
            cursorReadoutRef.current.style.opacity = "1";
          } else {
            cursorReadoutRef.current.style.opacity = "0";
          }
        }

        if (!dragStateRef.current.active) {
          const hit = findDetectionAtScreenPos(sx, sy);
          const nextIdx = hit ? hit.index : null;
          if (nextIdx !== hoveredRef.current) {
            hoveredRef.current = nextIdx;
            setHoveredIndex(nextIdx);
          }
        }
      }

      if (!dragStateRef.current.active) return;
      const dx = e.clientX - dragStateRef.current.startX;
      const dy = e.clientY - dragStateRef.current.startY;
      if (Math.hypot(dx, dy) >= 4) {
        dragStateRef.current.moved = true;
      }
      if (dragStateRef.current.kind === "exemplar" && imageInfo) {
        setDraftExemplar({
          x0: dragStateRef.current.startImgX,
          y0: dragStateRef.current.startImgY,
          x1: imgX,
          y1: imgY,
          negative: dragStateRef.current.negative,
        });
      } else if (dragStateRef.current.moved) {
        setPan({
          x: dragStateRef.current.startPanX + dx,
          y: dragStateRef.current.startPanY + dy,
        });
      }
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!dragStateRef.current.active) return;
      const wasMoved = dragStateRef.current.moved;
      const kind = dragStateRef.current.kind;
      dragStateRef.current.active = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {}

      if (kind === "exemplar") {
        const finished = draftExemplar;
        setDraftExemplar(null);
        if (wasMoved && finished && onAddExemplarBox) {
          const x1 = Math.min(finished.x0, finished.x1);
          const y1 = Math.min(finished.y0, finished.y1);
          const x2 = Math.max(finished.x0, finished.x1);
          const y2 = Math.max(finished.y0, finished.y1);
          if (x2 - x1 >= 6 && y2 - y1 >= 6) {
            onAddExemplarBox({
              x1,
              y1,
              x2,
              y2,
              negative: finished.negative,
            });
          }
        }
        return;
      }

      if (!wasMoved && containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        const hit = findDetectionAtScreenPos(e.clientX - rect.left, e.clientY - rect.top);
        onSelectDetection(hit);
      }
    };

    const layout = getLayout();
    const scaleBar =
      layout && imageInfo
        ? computeScaleBar(layout.effScale, imageInfo.is_calibrated, imageInfo.mpp_x)
        : null;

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
          </div>
        )}

        <div
          ref={containerRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onDoubleClick={resetViewport}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files?.length) {
              onDropFiles(e.dataTransfer.files);
            }
          }}
          className="flex-1 relative rounded-xl overflow-hidden flex items-center justify-center min-h-0 select-none"
          style={{
            background: "var(--bg-2)",
            border: "1px solid var(--border-1)",
            cursor:
              exemplarDrawMode && !spacePressed
                ? "crosshair"
                : dragStateRef.current.active
                  ? "grabbing"
                  : hoveredIndex !== null && !spacePressed
                    ? "pointer"
                    : imageInfo
                      ? "grab"
                      : "default",
          }}
        >
          {imageInfo && layout ? (
            <>
              <img
                src={imageInfo.preview_data_url}
                alt="Tissue slide"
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
              <canvas
                ref={canvasRef}
                className="absolute inset-0 w-full h-full pointer-events-none"
              />
            </>
          ) : (
            <div
              onClick={onPickImage}
              className="text-center cursor-pointer px-8 py-9 rounded-2xl transition-all glass-card"
              style={{ color: "var(--text-4)" }}
            >
              <div
                className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-3"
                style={{ background: "var(--bg-2)", border: "1px solid var(--border-2)" }}
              >
                <Target size={28} className="opacity-30" />
              </div>
              <p className="text-[12px] font-semibold" style={{ color: "var(--text-2)" }}>
                Select or drop an image to begin
              </p>
              <p style={{ color: "var(--text-5)" }} className="text-[10px] mt-1">
                Supports PNG, JPG, BMP, TIFF, SVS • Scroll to zoom, drag to pan
              </p>
            </div>
          )}

          {/* Drag-over highlight */}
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
                Drop image to load into Detection
              </p>
            </div>
          )}

          {/* Processing overlay */}
          {isProcessing && (
            <div
              className="absolute inset-0 flex flex-col items-center justify-center gap-3.5 animate-fade-in z-20 px-6"
              style={{ background: "rgba(8, 13, 24, 0.72)", backdropFilter: "blur(6px)" }}
            >
              <div className="spinner-lg" />
              <div className="text-center">
                <p className="text-[13px] font-semibold text-[#E8EEF8]">
                  {engineMode === "exemplar"
                    ? "Matching Exemplar Patterns..."
                    : "Running YOLO ONNX Inference..."}
                </p>
                <p className="text-[10.5px] text-[#8998AE] mt-0.5">
                  {progress?.message || "Analyzing tissue region"}
                </p>
              </div>
              {progress && progress.total > 1 && (
                <div className="w-60 space-y-1">
                  <div className="w-full h-1.5 rounded-full overflow-hidden bg-white/10">
                    <div
                      className="h-full rounded-full transition-all duration-200"
                      style={{
                        width: `${Math.min(100, Math.max(4, progress.percentage))}%`,
                        background: "#32D5E8",
                      }}
                    />
                  </div>
                  <p className="text-[9.5px] text-center text-[#8998AE] tabular-nums">
                    {progress.current} / {progress.total} ({Math.round(progress.percentage)}%)
                  </p>
                </div>
              )}
              {onCancelProcessing && (
                <button
                  onClick={onCancelProcessing}
                  className="mt-1 px-3.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition-colors"
                  style={{
                    background: "rgba(241, 107, 117, 0.16)",
                    color: "#F16B75",
                    border: "1px solid rgba(241, 107, 117, 0.35)",
                  }}
                >
                  <Square size={10} fill="currentColor" /> Cancel
                </button>
              )}
            </div>
          )}

          {/* Floating Viewport Controls (Top Left) */}
          {imageInfo && !isProcessing && (
            <div
              className="absolute top-3 left-3 z-10"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <div className="glass-panel flex items-center gap-1 px-2 py-1 rounded-xl">
                <button
                  onClick={() => setZoom((z) => Math.max(MIN_ZOOM, +(z / 1.25).toFixed(2)))}
                  className="p-1 rounded-md transition-colors hover:opacity-80"
                  title="Zoom Out"
                  style={{ color: "var(--text-2)" }}
                >
                  <ZoomOut size={13} />
                </button>
                <span
                  className="text-[10px] font-bold min-w-[38px] text-center tabular-nums"
                  style={{ color: "var(--text-1)" }}
                >
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  onClick={() => setZoom((z) => Math.min(MAX_ZOOM, +(z * 1.25).toFixed(2)))}
                  className="p-1 rounded-md transition-colors hover:opacity-80"
                  title="Zoom In"
                  style={{ color: "var(--text-2)" }}
                >
                  <ZoomIn size={13} />
                </button>
                <button
                  onClick={resetViewport}
                  className="p-1 rounded-md transition-colors hover:opacity-80"
                  title="Fit to Viewport (R or Double-click)"
                  style={{ color: "var(--text-2)" }}
                >
                  <Maximize2 size={12} />
                </button>

                {detections.length > 0 && (
                  <>
                    <div className="w-[1px] h-3.5 mx-0.5" style={{ background: "var(--border-2)" }} />
                    <button
                      onClick={onToggleShowBoxes}
                      className="p-1 rounded-md transition-colors hover:opacity-80"
                      title={showBoxes ? "Hide Boxes (B)" : "Show Boxes (B)"}
                      style={{ color: showBoxes ? "#32D5E8" : "var(--text-3)" }}
                    >
                      {showBoxes ? <Eye size={13} /> : <EyeOff size={13} />}
                    </button>
                    <button
                      onClick={onToggleShowLabels}
                      className="p-1 rounded-md transition-colors hover:opacity-80"
                      title={showLabels ? "Compact Number Badges (L)" : "Full Class Labels (L)"}
                      style={{ color: showLabels ? "#32D5E8" : "var(--text-3)" }}
                    >
                      <Tag size={13} />
                    </button>
                    <button
                      onClick={onToggleFocusMode}
                      disabled={selectedDetection === null}
                      className="p-1 rounded-md transition-colors hover:opacity-80 disabled:opacity-35"
                      title="Toggle Spotlight Focus (F)"
                      style={{ color: focusMode ? "#32D5E8" : "var(--text-3)" }}
                    >
                      <Crosshair size={13} />
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Responsive count pill with radial ring (Top Right) */}
          {detections.length > 0 && !isProcessing && (
            <div className="absolute top-3 right-3 animate-fade-in pointer-events-none z-10">
              <div className="glass-panel flex items-center gap-2 px-2.5 py-1.5 rounded-2xl">
                <div className="relative w-7 h-7 flex items-center justify-center shrink-0">
                  <svg className="w-full h-full" viewBox="0 0 36 36">
                    <circle
                      cx="18"
                      cy="18"
                      r="14"
                      fill="none"
                      stroke="rgba(50, 213, 232, 0.18)"
                      strokeWidth="3"
                    />
                    <circle
                      cx="18"
                      cy="18"
                      r="14"
                      fill="none"
                      stroke="#32D5E8"
                      strokeWidth="3"
                      strokeDasharray={`${(visibleDetections.length / Math.max(detections.length, 1)) * 87.96} 87.96`}
                      strokeLinecap="round"
                      transform="rotate(-90 18 18)"
                      style={{ transition: "stroke-dasharray 0.35s ease" }}
                    />
                  </svg>
                </div>
                <div className="leading-tight">
                  <p className="text-[11.5px] font-bold tabular-nums" style={{ color: "var(--text-1)" }}>
                    {visibleDetections.length.toLocaleString()}
                    <span className="text-[9.5px] font-medium opacity-60">
                      /{detections.length.toLocaleString()}
                    </span>
                  </p>
                  <p className="text-[7.5px] font-semibold tracking-wider uppercase" style={{ color: "var(--text-3)" }}>
                    objects
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Scale Bar + Cursor Coordinates (Bottom Left) */}
          {imageInfo && !isProcessing && (
            <div className="absolute bottom-3 left-3 flex items-center gap-2 pointer-events-none z-10">
              {scaleBar && (
                <div className="glass-panel px-2.5 py-1.5 rounded-lg flex flex-col items-start gap-1">
                  <span className="text-[9.5px] font-semibold leading-none" style={{ color: "var(--text-1)" }}>
                    {scaleBar.label}
                  </span>
                  <div
                    className="h-[3px] rounded-full"
                    style={{
                      width: `${scaleBar.widthPx}px`,
                      background: "#32D5E8",
                    }}
                  />
                </div>
              )}
              <div
                ref={cursorReadoutRef}
                className="glass-panel px-2 py-1.5 rounded-lg text-[9.5px] font-mono tabular-nums transition-opacity duration-100"
                style={{
                  color: "var(--text-1)",
                  opacity: 0,
                }}
              />
            </div>
          )}
        </div>
      </div>
    );
  }
);

export default DetectionViewport;
