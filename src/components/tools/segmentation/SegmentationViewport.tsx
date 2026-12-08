import {
  useRef,
  useEffect,
  useCallback,
  useState,
  forwardRef,
  useImperativeHandle,
} from "react";
import {
  Scissors,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Eye,
  EyeOff,
  Layers,
  Upload,
  AlertCircle,
} from "lucide-react";
import {
  ActiveSegTab,
  GridData,
  ManualMeasurement,
  ManualPolygonData,
  OverlayMode,
  PlannedTile,
  Point2D,
  ScaleCalibrationInfo,
  SegImageInfo,
  SmartSeed,
  StarDistPolygonItem,
} from "./types";

export interface SegmentationViewportHandle {
  zoomToRect: (x: number, y: number, w: number, h: number) => void;
  resetViewport: () => void;
}

interface SegmentationViewportProps {
  imageInfo: SegImageInfo | null;
  activeTab: ActiveSegTab;
  overlayDataUrl: string | null;
  overlayMode: OverlayMode;
  maskOpacity: number;
  isPeekingOriginal: boolean;
  isProcessing: boolean;
  isDragOver: boolean;
  error: string | null;
  calibration: ScaleCalibrationInfo;
  // Scale
  isDrawingScaleLine: boolean;
  scaleLine: { start: Point2D; end: Point2D } | null;
  gridData: GridData | null;
  gridEnabled: boolean;
  // Threshold
  eyedropperActive: boolean;
  // Smart
  smartInteractionMode: "point" | "box";
  smartSeeds: SmartSeed[];
  // Manual
  manualTool: "none" | "polygon" | "ruler";
  draftPolygonPoints: Point2D[];
  manualPolygons: ManualPolygonData[];
  selectedPolygonId: string | null;
  manualMeasurements: ManualMeasurement[];
  // Overlays for WSI tiles & StarDist polygons
  plannedTiles?: PlannedTile[];
  sdPolygons?: StarDistPolygonItem[];
  // Callbacks
  onChangeOverlayMode: (mode: OverlayMode) => void;
  onChangeMaskOpacity: (opacity: number) => void;
  onTogglePeekOriginal: (peek: boolean) => void;
  onPickImage: () => void;
  onDropFiles: (files: FileList) => void;
  onDismissError: () => void;
  onScaleLineComplete: (start: Point2D, end: Point2D) => void;
  onEyedropperSample: (x: number, y: number) => void;
  onPickObjectAt: (x: number, y: number) => void;
  onAddSmartSeed: (seed: SmartSeed) => void;
  onSmartBoxComplete: (rect: { x: number; y: number; width: number; height: number }) => void;
  onAddPolygonVertex: (pt: Point2D) => void;
  onUndoPolygonVertex: () => void;
  onClosePolygon: () => void;
  onSelectPolygon: (id: string | null) => void;
  onRulerComplete: (start: Point2D, end: Point2D) => void;
}

const PAD = 16;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 12;

function computeScaleBar(
  effScale: number,
  calibration: ScaleCalibrationInfo
): { widthPx: number; label: string } | null {
  if (effScale <= 0) return null;

  const isCalibrated = calibration.unit_name !== "px" && calibration.pixels_per_unit > 0;
  if (isCalibrated) {
    const unitsPerScreenPx = 1 / (calibration.pixels_per_unit * effScale);
    const niceVals = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000];
    let best = niceVals[0];
    let bestDiff = Infinity;
    for (const v of niceVals) {
      const px = v / unitsPerScreenPx;
      const diff = Math.abs(px - 90);
      if (px >= 34 && px <= 165 && diff < bestDiff) {
        best = v;
        bestDiff = diff;
      }
    }
    const widthPx = Math.max(24, Math.min(180, best / unitsPerScreenPx));
    const unitDisplay = calibration.unit_name === "um" ? "µm" : calibration.unit_name;
    return { widthPx, label: `${best} ${unitDisplay}` };
  }

  const nicePixels = [10, 25, 50, 100, 200, 250, 500, 1000];
  let best = nicePixels[0];
  let bestDiff = Infinity;
  for (const p of nicePixels) {
    const px = p * effScale;
    const diff = Math.abs(px - 90);
    if (px >= 34 && px <= 165 && diff < bestDiff) {
      best = p;
      bestDiff = diff;
    }
  }
  return { widthPx: Math.max(24, Math.min(180, best * effScale)), label: `${best} px` };
}

const OVERLAY_CYCLE: { mode: OverlayMode; label: string }[] = [
  { mode: "fill_outline", label: "Fill + Edge" },
  { mode: "outline", label: "Outline" },
  { mode: "fill", label: "Fill Only" },
  { mode: "hidden", label: "Hidden" },
];

const SegmentationViewport = forwardRef<SegmentationViewportHandle, SegmentationViewportProps>(
  function SegmentationViewport(
    {
      imageInfo,
      activeTab,
      overlayDataUrl,
      overlayMode,
      maskOpacity,
      isPeekingOriginal,
      isProcessing,
      isDragOver,
      error,
      calibration,
      isDrawingScaleLine,
      scaleLine,
      gridData,
      gridEnabled,
      eyedropperActive,
      smartInteractionMode,
      smartSeeds,
      manualTool,
      draftPolygonPoints,
      manualPolygons,
      selectedPolygonId,
      manualMeasurements,
      plannedTiles,
      sdPolygons,
      onChangeOverlayMode,
      onChangeMaskOpacity,
      onTogglePeekOriginal,
      onPickImage,
      onDropFiles,
      onDismissError,
      onScaleLineComplete,
      onEyedropperSample,
      onPickObjectAt,
      onAddSmartSeed,
      onSmartBoxComplete,
      onAddPolygonVertex,
      onUndoPolygonVertex,
      onClosePolygon,
      onSelectPolygon,
      onRulerComplete,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const rafRef = useRef<number>(0);

    const [zoom, setZoom] = useState(1);
    const [pan, setPan] = useState<Point2D>({ x: 0, y: 0 });
    const [containerSize, setContainerSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
    const [cursorImgCoords, setCursorImgCoords] = useState<Point2D | null>(null);

    // Interactive drag helpers (box / scale ruler / manual ruler / pan)
    const [draftLine, setDraftLine] = useState<{ start: Point2D; end: Point2D } | null>(null);
    const [draftBox, setDraftBox] = useState<{ start: Point2D; end: Point2D } | null>(null);

    const dragRef = useRef<{
      kind: "none" | "pan" | "scale_line" | "smart_box" | "manual_ruler";
      moved: boolean;
      startScreenX: number;
      startScreenY: number;
      startPanX: number;
      startPanY: number;
      startImg: Point2D;
    }>({
      kind: "none",
      moved: false,
      startScreenX: 0,
      startScreenY: 0,
      startPanX: 0,
      startPanY: 0,
      startImg: { x: 0, y: 0 },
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

    const zoomToRect = useCallback(
      (x: number, y: number, w: number, h: number) => {
        const container = containerRef.current;
        if (!container || !imageInfo) return;
        const cw = container.clientWidth;
        const ch = container.clientHeight;
        if (cw <= 0 || ch <= 0) return;

        const baseScale = getBaseScale(cw, ch);
        const availW = Math.max(1, cw - PAD * 2);
        const availH = Math.max(1, ch - PAD * 2);
        const targetScale = Math.min(
          (availW * 0.35) / Math.max(w, 24),
          (availH * 0.35) / Math.max(h, 24)
        );
        const nextZoom = Math.max(1, Math.min(MAX_ZOOM, targetScale / baseScale));
        const nextEffScale = baseScale * nextZoom;
        const cx = x + w / 2;
        const cy = y + h / 2;

        setZoom(nextZoom);
        setPan({
          x: (imageInfo.width / 2 - cx) * nextEffScale,
          y: (imageInfo.height / 2 - cy) * nextEffScale,
        });
      },
      [imageInfo, getBaseScale]
    );

    useImperativeHandle(ref, () => ({ zoomToRect, resetViewport }), [zoomToRect, resetViewport]);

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

    // Draw interactive overlays (grid, scale ruler, smart seeds/box, manual polygons/rulers)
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

      const toScreen = (pt: Point2D) => ({
        x: pt.x * effScale + offsetX,
        y: pt.y * effScale + offsetY,
      });

      // 1. Calibration Grid
      if (gridEnabled && gridData) {
        ctx.save();
        ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
        ctx.lineWidth = 1;
        for (const line of gridData.lines) {
          const p1 = toScreen({ x: line.x1, y: line.y1 });
          const p2 = toScreen({ x: line.x2, y: line.y2 });
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.stroke();
        }
        for (const mk of gridData.markers) {
          const p = toScreen({ x: mk.x, y: mk.y });
          ctx.strokeStyle = mk.color.toLowerCase();
          ctx.fillStyle = mk.color.toLowerCase();
          ctx.lineWidth = 1.25;
          if (mk.marker_type === "+") {
            ctx.beginPath();
            ctx.moveTo(p.x - 4, p.y);
            ctx.lineTo(p.x + 4, p.y);
            ctx.moveTo(p.x, p.y - 4);
            ctx.lineTo(p.x, p.y + 4);
            ctx.stroke();
          } else if (mk.marker_type === "x") {
            ctx.beginPath();
            ctx.moveTo(p.x - 3, p.y - 3);
            ctx.lineTo(p.x + 3, p.y + 3);
            ctx.moveTo(p.x + 3, p.y - 3);
            ctx.lineTo(p.x - 3, p.y + 3);
            ctx.stroke();
          } else {
            ctx.beginPath();
            ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }

      // 2. Scale Calibration Line
      const activeScaleLine =
        dragRef.current.kind === "scale_line" && draftLine ? draftLine : scaleLine;
      if (activeScaleLine) {
        const p1 = toScreen(activeScaleLine.start);
        const p2 = toScreen(activeScaleLine.end);
        const pxLen = Math.hypot(
          activeScaleLine.end.x - activeScaleLine.start.x,
          activeScaleLine.end.y - activeScaleLine.start.y
        );

        ctx.save();
        ctx.strokeStyle = "#F5B942";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();

        for (const ep of [p1, p2]) {
          ctx.fillStyle = "#F5B942";
          ctx.beginPath();
          ctx.arc(ep.x, ep.y, 4.5, 0, Math.PI * 2);
          ctx.fill();
        }

        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2 - 12;
        const label = `${pxLen.toFixed(1)} px`;
        ctx.font = "600 10px Inter, sans-serif";
        const tw = ctx.measureText(label).width + 10;
        ctx.fillStyle = "rgba(8, 13, 24, 0.88)";
        ctx.beginPath();
        ctx.roundRect(midX - tw / 2, midY - 8, tw, 16, 4);
        ctx.fill();
        ctx.fillStyle = "#F5B942";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, midX, midY);
        ctx.restore();
      }

      // 3. Smart AI Seeds & Draft Box
      if (activeTab === "smart") {
        ctx.save();
        for (const seed of smartSeeds) {
          const p = toScreen(seed);
          const color = seed.is_positive ? "#20C997" : "#F16B75";
          ctx.fillStyle = color;
          ctx.strokeStyle = "#080D18";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 5.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = "#080D18";
          ctx.font = "700 9px Inter, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(seed.is_positive ? "+" : "−", p.x, p.y + 0.5);
        }

        if (draftBox) {
          const p1 = toScreen(draftBox.start);
          const p2 = toScreen(draftBox.end);
          const bx = Math.min(p1.x, p2.x);
          const by = Math.min(p1.y, p2.y);
          const bw = Math.abs(p2.x - p1.x);
          const bh = Math.abs(p2.y - p1.y);
          ctx.strokeStyle = "#32D5E8";
          ctx.lineWidth = 1.8;
          ctx.setLineDash([6, 4]);
          ctx.strokeRect(bx, by, bw, bh);
          ctx.fillStyle = "rgba(50, 213, 232, 0.1)";
          ctx.fillRect(bx, by, bw, bh);
        }
        ctx.restore();
      }

      // 4. Manual Polygons & Measurements
      if (manualPolygons.length > 0 || draftPolygonPoints.length > 0 || manualMeasurements.length > 0 || (dragRef.current.kind === "manual_ruler" && draftLine)) {
        ctx.save();
        for (const poly of manualPolygons) {
          if (poly.points.length < 2) continue;
          const isSel = poly.id === selectedPolygonId;
          ctx.beginPath();
          const first = toScreen(poly.points[0]);
          ctx.moveTo(first.x, first.y);
          for (let i = 1; i < poly.points.length; i++) {
            const p = toScreen(poly.points[i]);
            ctx.lineTo(p.x, p.y);
          }
          ctx.closePath();
          ctx.fillStyle = isSel ? "rgba(50, 213, 232, 0.24)" : "rgba(91, 168, 245, 0.16)";
          ctx.fill();
          ctx.strokeStyle = isSel ? "#32D5E8" : "#5BA8F5";
          ctx.lineWidth = isSel ? 2.2 : 1.5;
          ctx.stroke();

          // Vertices & centroid label
          let cx = 0;
          let cy = 0;
          for (const pt of poly.points) {
            const sp = toScreen(pt);
            cx += sp.x;
            cy += sp.y;
            ctx.fillStyle = isSel ? "#32D5E8" : "#FFFFFF";
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, isSel ? 3.5 : 2.5, 0, Math.PI * 2);
            ctx.fill();
          }
          cx /= poly.points.length;
          cy /= poly.points.length;
          const lbl = `${poly.name} (${poly.calculated_area_with_unit})`;
          ctx.font = "600 9.5px Inter, sans-serif";
          const tw = ctx.measureText(lbl).width + 10;
          ctx.fillStyle = "rgba(8, 13, 24, 0.84)";
          ctx.beginPath();
          ctx.roundRect(cx - tw / 2, cy - 8, tw, 16, 4);
          ctx.fill();
          ctx.fillStyle = "#E8EEF8";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(lbl, cx, cy);
        }

        // Draft polygon in progress
        if (draftPolygonPoints.length > 0) {
          ctx.beginPath();
          const f = toScreen(draftPolygonPoints[0]);
          ctx.moveTo(f.x, f.y);
          for (let i = 1; i < draftPolygonPoints.length; i++) {
            const p = toScreen(draftPolygonPoints[i]);
            ctx.lineTo(p.x, p.y);
          }
          if (cursorImgCoords) {
            const cp = toScreen(cursorImgCoords);
            ctx.lineTo(cp.x, cp.y);
          }
          ctx.strokeStyle = "#20C997";
          ctx.lineWidth = 1.8;
          ctx.stroke();

          for (let i = 0; i < draftPolygonPoints.length; i++) {
            const p = toScreen(draftPolygonPoints[i]);
            ctx.fillStyle = i === 0 ? "#F5B942" : "#20C997";
            ctx.beginPath();
            ctx.arc(p.x, p.y, i === 0 ? 5 : 3.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Saved & draft rulers
        for (const m of manualMeasurements) {
          const p1 = toScreen(m.start);
          const p2 = toScreen(m.end);
          ctx.strokeStyle = "#A78BFA";
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.stroke();

          const midX = (p1.x + p2.x) / 2;
          const midY = (p1.y + p2.y) / 2 - 11;
          ctx.font = "600 9.5px Inter, sans-serif";
          const tw = ctx.measureText(m.distanceText).width + 10;
          ctx.fillStyle = "rgba(8, 13, 24, 0.88)";
          ctx.beginPath();
          ctx.roundRect(midX - tw / 2, midY - 8, tw, 16, 4);
          ctx.fill();
          ctx.fillStyle = "#C4B5FD";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(m.distanceText, midX, midY);
        }

        if (dragRef.current.kind === "manual_ruler" && draftLine) {
          const p1 = toScreen(draftLine.start);
          const p2 = toScreen(draftLine.end);
          ctx.strokeStyle = "#A78BFA";
          ctx.setLineDash([4, 3]);
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
      }

      // 2b. Planned WSI Tiles Overlay
      if (plannedTiles && plannedTiles.length > 0) {
        const sxScale =
          imageInfo.original_width && imageInfo.original_width > 0
            ? imageInfo.width / imageInfo.original_width
            : 1;
        const syScale =
          imageInfo.original_height && imageInfo.original_height > 0
            ? imageInfo.height / imageInfo.original_height
            : 1;
        ctx.save();
        ctx.strokeStyle = "rgba(167, 139, 250, 0.65)";
        ctx.fillStyle = "rgba(167, 139, 250, 0.06)";
        ctx.lineWidth = 1;
        for (let i = 0; i < Math.min(plannedTiles.length, 400); i++) {
          const t = plannedTiles[i];
          const tl = toScreen({ x: t.x * sxScale, y: t.y * syScale });
          const br = toScreen({ x: (t.x + t.width) * sxScale, y: (t.y + t.height) * syScale });
          const rw = br.x - tl.x;
          const rh = br.y - tl.y;
          ctx.fillRect(tl.x, tl.y, rw, rh);
          ctx.strokeRect(tl.x, tl.y, rw, rh);
        }
        ctx.restore();
      }

      // 2c. StarDist Nuclei Contours Overlay
      if (sdPolygons && sdPolygons.length > 0) {
        ctx.save();
        ctx.strokeStyle = "#32D5E8";
        ctx.fillStyle = "rgba(50, 213, 232, 0.16)";
        ctx.lineWidth = 1.25;
        for (const poly of sdPolygons) {
          if (!poly.vertices || poly.vertices.length < 3) continue;
          ctx.beginPath();
          const first = toScreen(poly.vertices[0]);
          ctx.moveTo(first.x, first.y);
          for (let i = 1; i < poly.vertices.length; i++) {
            const sp = toScreen(poly.vertices[i]);
            ctx.lineTo(sp.x, sp.y);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }
    }, [
      getLayout,
      imageInfo,
      gridEnabled,
      gridData,
      scaleLine,
      draftLine,
      activeTab,
      smartSeeds,
      draftBox,
      manualPolygons,
      selectedPolygonId,
      draftPolygonPoints,
      cursorImgCoords,
      manualMeasurements,
      plannedTiles,
      sdPolygons,
    ]);

    useEffect(() => {
      drawCanvas();
    }, [drawCanvas]);

    const screenToImage = useCallback(
      (sx: number, sy: number): Point2D | null => {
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

    const wheelHandlerRef = useRef<(e: WheelEvent) => void>(() => {});
    wheelHandlerRef.current = (e: WheelEvent) => {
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
    };

    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const listener = (e: WheelEvent) => wheelHandlerRef.current(e);
      el.addEventListener("wheel", listener, { passive: false });
      return () => el.removeEventListener("wheel", listener);
    }, []);

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!imageInfo || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const imgPt = screenToImage(sx, sy);
      if (!imgPt) return;

      // Right click in Manual polygon -> undo last vertex
      if (e.button === 2 && activeTab === "manual" && manualTool === "polygon") {
        e.preventDefault();
        onUndoPolygonVertex();
        return;
      }

      // Middle click or Pan
      if (e.button === 1) {
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = {
          kind: "pan",
          moved: false,
          startScreenX: e.clientX,
          startScreenY: e.clientY,
          startPanX: pan.x,
          startPanY: pan.y,
          startImg: imgPt,
        };
        return;
      }

      if (e.button === 0) {
        if (activeTab === "scale" && isDrawingScaleLine) {
          e.currentTarget.setPointerCapture(e.pointerId);
          dragRef.current = {
            kind: "scale_line",
            moved: false,
            startScreenX: e.clientX,
            startScreenY: e.clientY,
            startPanX: pan.x,
            startPanY: pan.y,
            startImg: imgPt,
          };
          setDraftLine({ start: imgPt, end: imgPt });
          return;
        }

        if (activeTab === "smart" && smartInteractionMode === "box") {
          e.currentTarget.setPointerCapture(e.pointerId);
          dragRef.current = {
            kind: "smart_box",
            moved: false,
            startScreenX: e.clientX,
            startScreenY: e.clientY,
            startPanX: pan.x,
            startPanY: pan.y,
            startImg: imgPt,
          };
          setDraftBox({ start: imgPt, end: imgPt });
          return;
        }

        if (activeTab === "manual" && manualTool === "ruler") {
          e.currentTarget.setPointerCapture(e.pointerId);
          dragRef.current = {
            kind: "manual_ruler",
            moved: false,
            startScreenX: e.clientX,
            startScreenY: e.clientY,
            startPanX: pan.x,
            startPanY: pan.y,
            startImg: imgPt,
          };
          setDraftLine({ start: imgPt, end: imgPt });
          return;
        }

        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = {
          kind: "pan",
          moved: false,
          startScreenX: e.clientX,
          startScreenY: e.clientY,
          startPanX: pan.x,
          startPanY: pan.y,
          startImg: imgPt,
        };
      }
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!containerRef.current || !imageInfo) return;
      const rect = containerRef.current.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const imgPt = screenToImage(sx, sy);
      if (imgPt) {
        setCursorImgCoords({ x: Math.round(imgPt.x), y: Math.round(imgPt.y) });
      }

      const d = dragRef.current;
      if (d.kind === "none") return;

      const dx = e.clientX - d.startScreenX;
      const dy = e.clientY - d.startScreenY;
      if (Math.hypot(dx, dy) >= 4) d.moved = true;

      if (d.kind === "pan" && d.moved) {
        setPan({ x: d.startPanX + dx, y: d.startPanY + dy });
      } else if ((d.kind === "scale_line" || d.kind === "manual_ruler") && imgPt) {
        setDraftLine({ start: d.startImg, end: imgPt });
      } else if (d.kind === "smart_box" && imgPt) {
        setDraftBox({ start: d.startImg, end: imgPt });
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

      if (d.kind === "scale_line") {
        if (d.moved && imgPt) {
          onScaleLineComplete(d.startImg, imgPt);
        }
        setDraftLine(null);
        d.kind = "none";
        return;
      }

      if (d.kind === "manual_ruler") {
        if (d.moved && imgPt) {
          onRulerComplete(d.startImg, imgPt);
        }
        setDraftLine(null);
        d.kind = "none";
        return;
      }

      if (d.kind === "smart_box") {
        if (d.moved && imgPt) {
          const bx = Math.round(Math.min(d.startImg.x, imgPt.x));
          const by = Math.round(Math.min(d.startImg.y, imgPt.y));
          const bw = Math.round(Math.abs(imgPt.x - d.startImg.x));
          const bh = Math.round(Math.abs(imgPt.y - d.startImg.y));
          if (bw >= 4 && bh >= 4) {
            onSmartBoxComplete({ x: bx, y: by, width: bw, height: bh });
          }
        }
        setDraftBox(null);
        d.kind = "none";
        return;
      }

      // Click (not dragged)
      const wasMoved = d.moved;
      d.kind = "none";
      if (!wasMoved && imgPt) {
        if (activeTab === "threshold") {
          if (eyedropperActive) {
            onEyedropperSample(Math.round(imgPt.x), Math.round(imgPt.y));
          } else {
            onPickObjectAt(Math.round(imgPt.x), Math.round(imgPt.y));
          }
        } else if (activeTab === "smart" && smartInteractionMode === "point") {
          onAddSmartSeed({
            x: Math.round(imgPt.x),
            y: Math.round(imgPt.y),
            is_positive: !e.shiftKey && e.button !== 2,
          });
        } else if (activeTab === "manual") {
          if (manualTool === "polygon") {
            const layout = getLayout();
            if (draftPolygonPoints.length >= 3 && layout) {
              const first = draftPolygonPoints[0];
              const screenDist = Math.hypot(
                (imgPt.x - first.x) * layout.effScale,
                (imgPt.y - first.y) * layout.effScale
              );
              if (screenDist <= 12) {
                onClosePolygon();
                return;
              }
            }
            onAddPolygonVertex(imgPt);
          } else {
            // Hit-test existing manual polygons
            const hit = manualPolygons.find((poly) => pointInPolygon(imgPt, poly.points));
            onSelectPolygon(hit ? hit.id : null);
          }
        }
      }
    };

    const layout = getLayout();
    const scaleBar = layout ? computeScaleBar(layout.effScale, calibration) : null;

    const cycleOverlayMode = () => {
      const idx = OVERLAY_CYCLE.findIndex((o) => o.mode === overlayMode);
      const next = OVERLAY_CYCLE[(idx + 1) % OVERLAY_CYCLE.length];
      onChangeOverlayMode(next.mode);
    };

    const cursorClass =
      eyedropperActive ||
      (activeTab === "scale" && isDrawingScaleLine) ||
      (activeTab === "smart") ||
      (activeTab === "manual" && manualTool !== "none")
        ? "crosshair"
        : imageInfo
          ? "grab"
          : "default";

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
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onContextMenu={(e) => {
            if (activeTab === "smart" && smartInteractionMode === "point" && imageInfo && containerRef.current) {
              e.preventDefault();
              const rect = containerRef.current.getBoundingClientRect();
              const imgPt = screenToImage(e.clientX - rect.left, e.clientY - rect.top);
              if (imgPt) {
                onAddSmartSeed({
                  x: Math.round(imgPt.x),
                  y: Math.round(imgPt.y),
                  is_positive: false,
                });
              }
            }
          }}
          onDoubleClick={() => {
            if (activeTab === "manual" && manualTool === "polygon" && draftPolygonPoints.length >= 3) {
              onClosePolygon();
            } else {
              resetViewport();
            }
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files?.length) onDropFiles(e.dataTransfer.files);
          }}
          className="flex-1 relative rounded-xl overflow-hidden flex items-center justify-center min-h-0 select-none"
          style={{ background: "var(--color-bg-0)", border: "1px solid var(--border-1)", cursor: cursorClass }}
        >
          {imageInfo && layout ? (
            <>
              <img
                src={imageInfo.preview_data_url}
                alt="Segmentation target"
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
              {overlayDataUrl && overlayMode !== "hidden" && !isPeekingOriginal && (
                <img
                  src={overlayDataUrl}
                  alt="Segmentation mask"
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
                    opacity: maskOpacity,
                    imageRendering: zoom > 2 ? "pixelated" : "auto",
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
                <Scissors size={28} className="opacity-30" />
              </div>
              <p className="text-[12px] font-semibold" style={{ color: "var(--text-2)" }}>
                Select or drop an image to begin
              </p>
              <p style={{ color: "var(--text-5)" }} className="text-[10px] mt-1">
                Scale • Threshold + Watershed • Smart AI • Manual Edge Snap
              </p>
            </div>
          )}

          {isDragOver && (
            <div
              className="absolute inset-2 rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-2 pointer-events-none z-20"
              style={{
                borderColor: "#32D5E8",
                background: "color-mix(in srgb, var(--color-bg-0) 88%, transparent)",
                backdropFilter: "blur(6px)",
              }}
            >
              <Upload size={26} style={{ color: "#32D5E8" }} />
              <p className="text-[12px] font-semibold" style={{ color: "var(--text-1)" }}>
                Drop image to load into Segmentation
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
                Processing segmentation...
              </p>
            </div>
          )}

          {/* Floating Viewport Toolbar */}
          {imageInfo && (
            <div
              className="absolute top-3 left-3 flex items-center gap-1.5 px-2.5 py-1 rounded-xl z-10 shadow-md"
              style={{
                background: "color-mix(in srgb, var(--color-bg-0) 90%, transparent)",
                border: "1px solid var(--border-2)",
                backdropFilter: "blur(10px)",
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => setZoom((z) => Math.max(MIN_ZOOM, +(z / 1.25).toFixed(2)))}
                className="p-1 rounded hover:bg-[var(--bg-2)]"
                style={{ color: "var(--text-2)" }}
                title="Zoom Out"
              >
                <ZoomOut size={13} />
              </button>
              <span className="text-[10px] font-bold min-w-[36px] text-center tabular-nums" style={{ color: "var(--text-1)" }}>
                {Math.round(zoom * 100)}%
              </span>
              <button
                onClick={() => setZoom((z) => Math.min(MAX_ZOOM, +(z * 1.25).toFixed(2)))}
                className="p-1 rounded hover:bg-[var(--bg-2)]"
                style={{ color: "var(--text-2)" }}
                title="Zoom In"
              >
                <ZoomIn size={13} />
              </button>
              <button
                onClick={resetViewport}
                className="p-1 rounded hover:bg-[var(--bg-2)]"
                style={{ color: "var(--text-2)" }}
                title="Fit View"
              >
                <Maximize2 size={12} />
              </button>

              {overlayDataUrl && (
                <>
                  <div className="w-[1px] h-3.5 mx-0.5" style={{ background: "var(--border-2)" }} />
                  <button
                    onClick={cycleOverlayMode}
                    className="px-1.5 py-0.5 rounded hover:bg-[var(--bg-2)] text-[9.5px] font-semibold flex items-center gap-1"
                    style={{ color: overlayMode === "hidden" ? "var(--text-4)" : "#32D5E8" }}
                    title="Cycle Mask Overlay Mode"
                  >
                    <Layers size={11} />
                    {OVERLAY_CYCLE.find((o) => o.mode === overlayMode)?.label}
                  </button>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={Math.round(maskOpacity * 100)}
                    onChange={(e) => onChangeMaskOpacity(Number(e.target.value) / 100)}
                    className="w-14"
                    title={`Mask Opacity: ${Math.round(maskOpacity * 100)}%`}
                  />
                  <button
                    onPointerDown={() => onTogglePeekOriginal(true)}
                    onPointerUp={() => onTogglePeekOriginal(false)}
                    onPointerLeave={() => onTogglePeekOriginal(false)}
                    className="p-1 rounded hover:bg-[var(--bg-2)]"
                    style={{ color: isPeekingOriginal ? "#F5B942" : "var(--text-2)" }}
                    title="Hold (or press Space) to compare Original Image"
                  >
                    {isPeekingOriginal ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                </>
              )}
            </div>
          )}

          {/* Bottom-Left Scale Bar + Coordinates */}
          {imageInfo && (
            <div className="absolute bottom-3 left-3 flex items-center gap-3 pointer-events-none z-10">
              {scaleBar && (
                <div
                  className="px-2.5 py-1.5 rounded-lg flex flex-col items-start gap-1 shadow-md"
                  style={{
                    background: "color-mix(in srgb, var(--color-bg-0) 92%, transparent)",
                    border: "1px solid var(--border-2)",
                    backdropFilter: "blur(10px)",
                  }}
                >
                  <span className="text-[9.5px] font-semibold leading-none tabular-nums" style={{ color: "var(--text-1)" }}>
                    {scaleBar.label}
                  </span>
                  <div className="h-[3px] rounded-full" style={{ width: `${scaleBar.widthPx}px`, background: "#32D5E8" }} />
                </div>
              )}
              {cursorImgCoords && (
                <div
                  className="px-2.5 py-1.5 rounded-lg text-[9.5px] font-mono font-medium tabular-nums shadow-md"
                  style={{
                    background: "color-mix(in srgb, var(--color-bg-0) 92%, transparent)",
                    border: "1px solid var(--border-2)",
                    backdropFilter: "blur(10px)",
                    color: "var(--text-1)",
                  }}
                >
                  X:{cursorImgCoords.x} Y:{cursorImgCoords.y}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }
);

function pointInPolygon(pt: Point2D, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export default SegmentationViewport;
