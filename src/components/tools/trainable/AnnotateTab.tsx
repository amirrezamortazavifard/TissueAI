import React, { useState, useRef, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import {
  Trash2,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  Maximize,
  FileImage,
  FolderOpen,
  Save,
  ChevronLeft,
  ChevronRight,
  MousePointer2,
  Circle,
  Minus,
  Square,
  Dot,
  PenLine,
  Sun,
  Download,
  Layers,
  Brush,
  Sparkles,
  ArrowUpRight,
  Wand2,
  Eye,
  EyeOff,
} from "lucide-react";
import ClassManagerPanel from "./annotate/ClassManagerPanel";
import DatasetExportModal from "./annotate/DatasetExportModal";
import DatasetFilmstrip from "./annotate/DatasetFilmstrip";
import ShapeInspectorList from "./annotate/ShapeInspectorList";
import {
  Point,
  LabelmeShape,
  ImageItem,
  TrainingClass,
  TrainArch,
  Tool,
  DragMode,
  AnnotateViewPrefs,
  SHAPE_COLORS,
  UI,
  generateId,
  getShapeColor,
  contrastTextForHex,
  hitTestShape,
  findClosestEdge,
  shapeToPixelBox,
} from "./types";

interface AnnotateTabProps {
  isActive: boolean;
  images: ImageItem[];
  setImages: React.Dispatch<React.SetStateAction<ImageItem[]>>;
  selImgIdx: number;
  shapes: LabelmeShape[];
  setShapes: React.Dispatch<React.SetStateAction<LabelmeShape[]>>;
  classes: TrainingClass[];
  setClasses: React.Dispatch<React.SetStateAction<TrainingClass[]>>;
  selLabel: string;
  setSelLabel: (label: string) => void;
  detectionArch: TrainArch;
  imgRef: React.MutableRefObject<HTMLImageElement | null>;
  imageTick: number;
  dirtyLabels: boolean;
  setDirtyLabels: (dirty: boolean) => void;
  viewPrefs: AnnotateViewPrefs;
  setViewPrefs: React.Dispatch<React.SetStateAction<AnnotateViewPrefs>>;
  onOpenImages: () => void;
  onOpenDir: () => void;
  onImportDataset?: () => void;
  onSelectImage: (idx: number) => void;
  onSaveLabels: () => Promise<boolean>;
  onImportFromRois: () => Promise<void>;
  onSendToRois: () => Promise<void>;
  onStatusMessage: (msg: string) => void;
}

export default function AnnotateTab({
  isActive,
  images,
  setImages,
  selImgIdx,
  shapes,
  setShapes,
  classes,
  setClasses,
  selLabel,
  setSelLabel,
  detectionArch,
  imgRef,
  imageTick,
  dirtyLabels,
  setDirtyLabels,
  viewPrefs,
  setViewPrefs,
  onOpenImages,
  onOpenDir,
  onImportDataset,
  onSelectImage,
  onSaveLabels,
  onImportFromRois,
  onSendToRois,
  onStatusMessage,
}: AnnotateTabProps) {
  const { tool, brushWidth, zoom, brightness, contrast } = viewPrefs;
  const setTool = useCallback(
    (next: Tool | ((prev: Tool) => Tool)) =>
      setViewPrefs((p) => ({ ...p, tool: typeof next === "function" ? next(p.tool) : next })),
    [setViewPrefs]
  );
  const setBrushWidth = useCallback(
    (next: number) => setViewPrefs((p) => ({ ...p, brushWidth: next })),
    [setViewPrefs]
  );
  const setZoom = useCallback(
    (next: number | ((prev: number) => number)) =>
      setViewPrefs((p) => ({ ...p, zoom: typeof next === "function" ? next(p.zoom) : next })),
    [setViewPrefs]
  );
  const setBrightness = useCallback(
    (next: number) => setViewPrefs((p) => ({ ...p, brightness: next })),
    [setViewPrefs]
  );
  const setContrast = useCallback(
    (next: number) => setViewPrefs((p) => ({ ...p, contrast: next })),
    [setViewPrefs]
  );
  const [selShapeIdx, setSelShapeIdx] = useState(-1);
  const [selVertexIdx, setSelVertexIdx] = useState(-1);
  const [creatingPoints, setCreatingPoints] = useState<Point[]>([]);
  const [hoverPt, setHoverPt] = useState<Point | null>(null);
  const [dragInfo, setDragInfo] = useState<{
    mode: DragMode;
    startPt: Point;
    startScroll?: { left: number; top: number; clientX: number; clientY: number };
    shapeIdx?: number;
    vertexIdx?: number;
    origPoints?: number[][];
  }>({ mode: "none", startPt: { x: 0, y: 0 } });
  const [spaceDown, setSpaceDown] = useState(false);

  const [newClassName, setNewClassName] = useState("");
  const [showNewClass, setShowNewClass] = useState(false);
  const [shapeFilter, setShapeFilter] = useState("");
  const [showBrightnessDlg, setShowBrightnessDlg] = useState(false);
  const [undoStack, setUndoStack] = useState<LabelmeShape[][]>([]);
  const [redoStack, setRedoStack] = useState<LabelmeShape[][]>([]);
  const [maskOpacity, setMaskOpacity] = useState(0.22);
  const [hideOverlay, setHideOverlay] = useState(false);
  const [wandTolerance, setWandTolerance] = useState(26);
  const clipboardShapeRef = useRef<LabelmeShape | null>(null);
  const dragUndoPushedRef = useRef(false);

  const [showExportModal, setShowExportModal] = useState(false);
  const [expFormat, setExpFormat] = useState<"yolo" | "coco" | "pytorch">("yolo");
  const [expSettings, setExpSettings] = useState({
    project_name: "tissue_dataset",
    epochs: 50,
    batch_size: 8,
    image_size: 640,
    train_ratio: 0.7,
    val_ratio: 0.2,
  });

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const sel = selImgIdx >= 0 && selImgIdx < images.length ? images[selImgIdx] : null;

  const cloneShapes = useCallback(
    (list: LabelmeShape[]) =>
      list.map((s) => ({
        ...s,
        points: s.points.map((p) => [...p]),
        flags: { ...(s.flags || {}) },
      })),
    []
  );

  const pushUndo = useCallback(() => {
    setUndoStack((prev) => [...prev.slice(-49), cloneShapes(shapes)]);
    setRedoStack([]);
  }, [shapes, cloneShapes]);

  const undo = useCallback(() => {
    if (undoStack.length === 0) return;
    const nextUndo = undoStack.slice(0, -1);
    const last = undoStack[undoStack.length - 1];
    setUndoStack(nextUndo);
    setRedoStack((rPrev) => [...rPrev.slice(-49), cloneShapes(shapes)]);
    setShapes(last);
    setDirtyLabels(true);
    setSelShapeIdx(-1);
    setSelVertexIdx(-1);
  }, [undoStack, shapes, cloneShapes, setShapes, setDirtyLabels]);

  const redo = useCallback(() => {
    if (redoStack.length === 0) return;
    const nextRedo = redoStack.slice(0, -1);
    const restored = redoStack[redoStack.length - 1];
    setRedoStack(nextRedo);
    setUndoStack((uPrev) => [...uPrev.slice(-49), cloneShapes(shapes)]);
    setShapes(restored);
    setDirtyLabels(true);
    setSelShapeIdx(-1);
    setSelVertexIdx(-1);
  }, [redoStack, shapes, cloneShapes, setShapes, setDirtyLabels]);

  // Clear per-image edit history whenever switching images so Undo cannot overwrite another slide
  useEffect(() => {
    setUndoStack([]);
    setRedoStack([]);
    setSelShapeIdx(-1);
    setSelVertexIdx(-1);
    setCreatingPoints([]);
  }, [selImgIdx]);

  const fitToScreen = useCallback(() => {
    const container = containerRef.current;
    const img = imgRef.current;
    if (!container || !img || img.width === 0 || img.height === 0) {
      setZoom(100);
      return;
    }
    const padW = Math.max(200, container.clientWidth - 40);
    const padH = Math.max(200, container.clientHeight - 40);
    const pct = Math.floor(Math.min(padW / img.width, padH / img.height) * 100);
    setZoom(Math.max(10, Math.min(400, pct)));
  }, [imgRef, setZoom]);

  // Fit canvas once when a newly decoded image finishes loading
  const lastFittedTickRef = useRef(-1);
  useEffect(() => {
    if (selImgIdx < 0 || imageTick === 0 || lastFittedTickRef.current === imageTick) return;
    lastFittedTickRef.current = imageTick;
    setSelShapeIdx(-1);
    setSelVertexIdx(-1);
    setCreatingPoints([]);
    const t = setTimeout(() => {
      fitToScreen();
    }, 20);
    return () => clearTimeout(t);
  }, [selImgIdx, imageTick, fitToScreen]);

  const toImageCoords = useCallback(
    (clientX: number, clientY: number): Point => {
      const cv = canvasRef.current;
      if (!cv) return { x: 0, y: 0 };
      const rect = cv.getBoundingClientRect();
      const scaleX = rect.width / (cv.width || 1);
      const scaleY = rect.height / (cv.height || 1);
      return {
        x: Math.max(0, Math.min(cv.width, (clientX - rect.left) / (scaleX || 1))),
        y: Math.max(0, Math.min(cv.height, (clientY - rect.top) / (scaleY || 1))),
      };
    },
    []
  );

  const drawCanvas = useCallback(() => {
    const cv = canvasRef.current;
    const ov = overlayRef.current;
    const img = imgRef.current;
    if (!cv || !ov || !img || img.width === 0) return;

    if (cv.width !== img.width || cv.height !== img.height) {
      cv.width = img.width;
      cv.height = img.height;
      ov.width = img.width;
      ov.height = img.height;
    }

    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.filter = `brightness(${brightness}%) contrast(${contrast}%)`;
    ctx.drawImage(img, 0, 0);
    ctx.filter = "none";

    const octx = ov.getContext("2d");
    if (!octx) return;
    octx.clearRect(0, 0, ov.width, ov.height);

    const invScale = Math.max(0.5, 100 / Math.max(zoom, 15));
    const lwBase = Math.max(1.5, 2 * invScale);

    const alphaHex = Math.round(Math.max(0.02, Math.min(0.85, maskOpacity)) * 255)
      .toString(16)
      .padStart(2, "0");

    if (!hideOverlay) {
    shapes.forEach((s, idx) => {
      if (!s.visible) return;
      const isSel = idx === selShapeIdx;
      const drawStrokeWithHalo = (strokeAction: () => void) => {
        if (isSel) {
          octx.save();
          octx.strokeStyle = "#080D18";
          octx.lineWidth = lwBase * 2.5;
          strokeAction();
          octx.restore();
        }
        octx.strokeStyle = isSel ? "#32D5E8" : s.color;
        octx.lineWidth = isSel ? lwBase * 1.45 : lwBase;
        strokeAction();
      };
      octx.fillStyle = s.color + alphaHex;

      if (s.shape_type === "polygon" && s.points.length >= 3) {
        octx.beginPath();
        octx.moveTo(s.points[0][0], s.points[0][1]);
        for (let i = 1; i < s.points.length; i++) {
          octx.lineTo(s.points[i][0], s.points[i][1]);
        }
        octx.closePath();
        octx.fill();
        drawStrokeWithHalo(() => octx.stroke());
      } else if (s.shape_type === "rectangle" && s.points.length >= 2) {
        const x1 = Math.min(s.points[0][0], s.points[1][0]);
        const y1 = Math.min(s.points[0][1], s.points[1][1]);
        const w = Math.abs(s.points[1][0] - s.points[0][0]);
        const h = Math.abs(s.points[1][1] - s.points[0][1]);
        octx.fillRect(x1, y1, w, h);
        drawStrokeWithHalo(() => octx.strokeRect(x1, y1, w, h));
      } else if (s.shape_type === "circle" && s.points.length >= 2) {
        const r = Math.hypot(s.points[1][0] - s.points[0][0], s.points[1][1] - s.points[0][1]);
        octx.beginPath();
        octx.arc(s.points[0][0], s.points[0][1], r, 0, Math.PI * 2);
        octx.fill();
        drawStrokeWithHalo(() => octx.stroke());
      } else if (s.shape_type === "line" && s.points.length >= 2) {
        octx.beginPath();
        octx.moveTo(s.points[0][0], s.points[0][1]);
        octx.lineTo(s.points[1][0], s.points[1][1]);
        drawStrokeWithHalo(() => octx.stroke());
      } else if (s.shape_type === "linestrip" && s.points.length >= 1) {
        octx.save();
        octx.lineCap = "round";
        octx.lineJoin = "round";
        octx.lineWidth = s.stroke_width || brushWidth;
        octx.strokeStyle = isSel ? "#32D5E8cc" : s.color + "aa";
        octx.beginPath();
        octx.moveTo(s.points[0][0], s.points[0][1]);
        for (let i = 1; i < s.points.length; i++) {
          octx.lineTo(s.points[i][0], s.points[i][1]);
        }
        if (s.points.length === 1) {
          octx.lineTo(s.points[0][0] + 0.1, s.points[0][1] + 0.1);
        }
        octx.stroke();
        octx.restore();
      } else if (s.shape_type === "point" && s.points.length >= 1) {
        const r = 5 * invScale;
        octx.beginPath();
        octx.arc(s.points[0][0], s.points[0][1], r, 0, Math.PI * 2);
        octx.fillStyle = s.color;
        octx.fill();
        drawStrokeWithHalo(() => octx.stroke());
      }

      // Label tag at top-left of shape
      if (s.points.length > 0 && s.shape_type !== "linestrip") {
        let minX = Infinity;
        let minY = Infinity;
        for (const p of s.points) {
          if (p[0] < minX) minX = p[0];
          if (p[1] < minY) minY = p[1];
        }
        const lx = s.shape_type === "circle" && s.points.length >= 2
          ? s.points[0][0] - Math.hypot(s.points[1][0] - s.points[0][0], s.points[1][1] - s.points[0][1])
          : minX;
        const ly = s.shape_type === "circle" && s.points.length >= 2
          ? s.points[0][1] - Math.hypot(s.points[1][0] - s.points[0][0], s.points[1][1] - s.points[0][1])
          : minY;
        const fontSize = Math.round(11 * invScale);
        octx.font = `600 ${fontSize}px Inter, sans-serif`;
        const tw = octx.measureText(s.label).width;
        const pad = 4 * invScale;
        const th = fontSize + 6 * invScale;
        const tagY = Math.max(0, ly - th);
        octx.fillStyle = s.color;
        octx.fillRect(lx, tagY, tw + pad * 2, th);
        octx.fillStyle = contrastTextForHex(s.color);
        octx.fillText(s.label, lx + pad, tagY + fontSize + 1 * invScale);
      }

      if (isSel && s.shape_type !== "linestrip") {
        const hs = Math.max(4, 4.5 * invScale);
        s.points.forEach((p, vIdx) => {
          octx.fillStyle = vIdx === selVertexIdx ? "#F5B942" : "#ffffff";
          octx.strokeStyle = "#080D18";
          octx.lineWidth = Math.max(1, invScale);
          octx.fillRect(p[0] - hs, p[1] - hs, hs * 2, hs * 2);
          octx.strokeRect(p[0] - hs, p[1] - hs, hs * 2, hs * 2);
        });
      }
    });
    }

    // Render live preview while drawing
    if (creatingPoints.length > 0) {
      const color = getShapeColor(selLabel, classes);
      octx.strokeStyle = color;
      octx.fillStyle = color + "33";
      octx.lineWidth = lwBase;

      if (tool === "rectangle" && hoverPt) {
        const p0 = creatingPoints[0];
        const x1 = Math.min(p0.x, hoverPt.x);
        const y1 = Math.min(p0.y, hoverPt.y);
        const w = Math.abs(hoverPt.x - p0.x);
        const h = Math.abs(hoverPt.y - p0.y);
        octx.fillRect(x1, y1, w, h);
        octx.strokeRect(x1, y1, w, h);
      } else if (tool === "circle" && hoverPt) {
        const p0 = creatingPoints[0];
        const r = Math.hypot(hoverPt.x - p0.x, hoverPt.y - p0.y);
        octx.beginPath();
        octx.arc(p0.x, p0.y, r, 0, Math.PI * 2);
        octx.fill();
        octx.stroke();
      } else if (tool === "line" && hoverPt) {
        const p0 = creatingPoints[0];
        octx.beginPath();
        octx.moveTo(p0.x, p0.y);
        octx.lineTo(hoverPt.x, hoverPt.y);
        octx.stroke();
      } else if (tool === "linestrip") {
        octx.save();
        octx.lineCap = "round";
        octx.lineJoin = "round";
        octx.lineWidth = brushWidth;
        octx.strokeStyle = color + "bb";
        octx.beginPath();
        octx.moveTo(creatingPoints[0].x, creatingPoints[0].y);
        for (let i = 1; i < creatingPoints.length; i++) {
          octx.lineTo(creatingPoints[i].x, creatingPoints[i].y);
        }
        octx.stroke();
        octx.restore();
      } else {
        octx.beginPath();
        octx.moveTo(creatingPoints[0].x, creatingPoints[0].y);
        for (let i = 1; i < creatingPoints.length; i++) {
          octx.lineTo(creatingPoints[i].x, creatingPoints[i].y);
        }
        if (hoverPt && tool === "polygon") {
          octx.lineTo(hoverPt.x, hoverPt.y);
        }
        octx.stroke();
        const hs = Math.max(3, 3.5 * invScale);
        creatingPoints.forEach((p, i) => {
          octx.fillStyle = i === 0 ? "#20C997" : "#ffffff";
          octx.fillRect(p.x - hs, p.y - hs, hs * 2, hs * 2);
        });
      }
    }
  }, [brightness, contrast, shapes, selShapeIdx, selVertexIdx, creatingPoints, hoverPt, tool, zoom, selLabel, classes, brushWidth, imgRef, maskOpacity, hideOverlay]);

  useEffect(() => {
    drawCanvas();
  }, [drawCanvas]);

  const finishPolygon = useCallback(() => {
    if (creatingPoints.length < 3) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of creatingPoints) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    if (maxX - minX < 2 || maxY - minY < 2) {
      setCreatingPoints([]);
      return;
    }
    pushUndo();
    const newShape: LabelmeShape = {
      label: selLabel,
      points: creatingPoints.map((p) => [p.x, p.y]),
      group_id: null,
      description: "",
      shape_type: "polygon",
      flags: {},
      mask: null,
      id: generateId(),
      color: getShapeColor(selLabel, classes),
      visible: true,
    };
    const nextIdx = shapes.length;
    setShapes((prev) => [...prev, newShape]);
    setSelShapeIdx(nextIdx);
    setCreatingPoints([]);
    setDirtyLabels(true);
  }, [creatingPoints, selLabel, classes, pushUndo, setShapes, shapes.length, setDirtyLabels]);

  const deleteShape = useCallback(() => {
    if (
      tool === "edit" &&
      selShapeIdx >= 0 &&
      selShapeIdx < shapes.length &&
      selVertexIdx >= 0
    ) {
      const s = shapes[selShapeIdx];
      const minPts = s.shape_type === "polygon" ? 3 : 2;
      if ((s.shape_type === "polygon" || s.shape_type === "linestrip") && s.points.length > minPts) {
        pushUndo();
        setShapes((prev) =>
          prev.map((sh, i) =>
            i === selShapeIdx ? { ...sh, points: sh.points.filter((_, vi) => vi !== selVertexIdx) } : sh
          )
        );
        setSelVertexIdx(-1);
        setDirtyLabels(true);
        return;
      }
    }
    if (selShapeIdx >= 0 && selShapeIdx < shapes.length) {
      pushUndo();
      setShapes((prev) => prev.filter((_, idx) => idx !== selShapeIdx));
      setSelShapeIdx(-1);
      setSelVertexIdx(-1);
      setDirtyLabels(true);
    }
  }, [tool, selShapeIdx, selVertexIdx, shapes, pushUndo, setShapes, setDirtyLabels]);

  // Keyboard shortcuts (strictly scoped to active Annotate tab & no open modal)
  useEffect(() => {
    if (!isActive || showExportModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      if (e.code === "Space") {
        setSpaceDown(true);
        e.preventDefault();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void onSaveLabels();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) {
        e.preventDefault();
        redo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
        if (selShapeIdx >= 0 && selShapeIdx < shapes.length) {
          e.preventDefault();
          const s = shapes[selShapeIdx];
          clipboardShapeRef.current = {
            ...s,
            points: s.points.map((p) => [...p]),
            flags: { ...(s.flags || {}) },
          };
          onStatusMessage(`Copied "${s.label}" shape to clipboard.`);
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "v" || e.key.toLowerCase() === "d")) {
        const src =
          e.key.toLowerCase() === "d" && selShapeIdx >= 0 && selShapeIdx < shapes.length
            ? shapes[selShapeIdx]
            : clipboardShapeRef.current;
        if (src && sel) {
          e.preventDefault();
          pushUndo();
          const dup: LabelmeShape = {
            ...src,
            id: generateId(),
            points: src.points.map((p) => [p[0] + 12, p[1] + 12]),
            flags: { ...(src.flags || {}) },
          };
          const nextIdx = shapes.length;
          setShapes((prev) => [...prev, dup]);
          setSelShapeIdx(nextIdx);
          setDirtyLabels(true);
        }
        return;
      }
      if (e.key === "Backspace" && tool === "polygon" && creatingPoints.length > 0) {
        e.preventDefault();
        setCreatingPoints((prev) => prev.slice(0, -1));
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        deleteShape();
        return;
      }
      if (e.key === "Enter" && tool === "polygon" && creatingPoints.length >= 3) {
        finishPolygon();
        return;
      }
      if (e.key === "Escape") {
        setCreatingPoints([]);
        setDragInfo({ mode: "none", startPt: { x: 0, y: 0 } });
        setSelShapeIdx(-1);
        setSelVertexIdx(-1);
        return;
      }
      if (e.key === "ArrowLeft" && images.length > 0) {
        onSelectImage((selImgIdx - 1 + images.length) % images.length);
        return;
      }
      if (e.key === "ArrowRight" && images.length > 0) {
        onSelectImage((selImgIdx + 1) % images.length);
        return;
      }
      if (e.key.toLowerCase() === "h") {
        setHideOverlay((v) => !v);
        return;
      }
      if (e.key === "+" || e.key === "=") {
        setZoom((z) => Math.min(800, z + 25));
        return;
      }
      if (e.key === "-") {
        setZoom((z) => Math.max(15, z - 25));
        return;
      }
      if (e.key === "0") {
        setZoom(100);
        return;
      }
      // Number keys 1..9 quick-select class
      if (/^[1-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const idx = parseInt(e.key, 10) - 1;
        if (idx >= 0 && idx < classes.length) {
          const targetClass = classes[idx];
          setSelLabel(targetClass.name);
          if (selShapeIdx >= 0 && selShapeIdx < shapes.length) {
            pushUndo();
            setShapes((prev) =>
              prev.map((sh, i) =>
                i === selShapeIdx ? { ...sh, label: targetClass.name, color: targetClass.color } : sh
              )
            );
            setDirtyLabels(true);
          }
        }
        return;
      }
      const keyMap: Record<string, Tool> = {
        v: "pointer",
        r: "rectangle",
        p: "polygon",
        c: "circle",
        d: "point",
        l: "line",
        b: "linestrip",
        w: "wand",
        e: "edit",
      };
      const mapped = keyMap[e.key.toLowerCase()];
      if (mapped) setTool(mapped);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpaceDown(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [isActive, showExportModal, tool, creatingPoints.length, images.length, selImgIdx, sel, selShapeIdx, shapes, classes, onSelectImage, onSaveLabels, undo, redo, deleteShape, finishPolygon, pushUndo, setShapes, setDirtyLabels, setSelLabel, setZoom, setTool, onStatusMessage]);

  // Passive-safe native wheel zoom centered toward cursor position
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onNativeWheel = (e: WheelEvent) => {
      if (!sel) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      const rect = el.getBoundingClientRect();
      const offsetX = e.clientX - rect.left;
      const offsetY = e.clientY - rect.top;
      const contentX = el.scrollLeft + offsetX;
      const contentY = el.scrollTop + offsetY;
      setViewPrefs((p) => {
        const nextZoom = Math.max(10, Math.min(800, Math.round(p.zoom * factor)));
        const scaleChange = nextZoom / (p.zoom || 100);
        requestAnimationFrame(() => {
          el.scrollLeft = contentX * scaleChange - offsetX;
          el.scrollTop = contentY * scaleChange - offsetY;
        });
        return { ...p, zoom: nextZoom };
      });
    };
    el.addEventListener("wheel", onNativeWheel, { passive: false });
    return () => el.removeEventListener("wheel", onNativeWheel);
  }, [sel, setViewPrefs]);

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!sel) return;
    // Middle click or Space+Left click -> Pan
    if (e.button === 1 || (e.button === 0 && spaceDown)) {
      e.preventDefault();
      const c = containerRef.current;
      if (c) {
        setDragInfo({
          mode: "pan",
          startPt: { x: e.clientX, y: e.clientY },
          startScroll: { left: c.scrollLeft, top: c.scrollTop, clientX: e.clientX, clientY: e.clientY },
        });
      }
      return;
    }
    if (e.button !== 0) return;

    const pt = toImageCoords(e.clientX, e.clientY);
    const tol = Math.max(8, 10 / (zoom / 100));

    if (tool === "wand") {
      onStatusMessage(`Running Magic Wand at (${Math.round(pt.x)}, ${Math.round(pt.y)})...`);
      void invoke<number[][]>("magic_wand_polygon", {
        imagePath: sel.path,
        seedX: pt.x,
        seedY: pt.y,
        tolerance: wandTolerance,
      })
        .then((polyPts) => {
          if (polyPts.length < 3) return;
          pushUndo();
          const newShape: LabelmeShape = {
            label: selLabel,
            points: polyPts,
            group_id: null,
            description: "Magic Wand",
            shape_type: "polygon",
            flags: {},
            mask: null,
            id: generateId(),
            color: getShapeColor(selLabel, classes),
            visible: true,
          };
          const nextIdx = shapes.length;
          setShapes((prev) => [...prev, newShape]);
          setSelShapeIdx(nextIdx);
          setDirtyLabels(true);
          onStatusMessage(`Magic Wand created "${selLabel}" polygon (${polyPts.length} vertices).`);
        })
        .catch((err) => {
          onStatusMessage(`Magic Wand: ${String(err)}`);
        });
      return;
    }

    if (tool === "pointer" || tool === "edit") {
      // 1) Check vertices of currently selected shape first
      if (selShapeIdx >= 0 && selShapeIdx < shapes.length) {
        const s = shapes[selShapeIdx];
        for (let i = 0; i < s.points.length; i++) {
          if (Math.hypot(pt.x - s.points[i][0], pt.y - s.points[i][1]) <= tol) {
            dragUndoPushedRef.current = false;
            setSelVertexIdx(i);
            setDragInfo({ mode: "vertex", startPt: pt, shapeIdx: selShapeIdx, vertexIdx: i });
            return;
          }
        }
        // 2) In edit mode, clicking near a polygon/linestrip edge inserts a vertex!
        if (tool === "edit") {
          const edgeIdx = findClosestEdge(s, pt, tol);
          if (edgeIdx >= 0) {
            pushUndo();
            const insertAt = edgeIdx + 1;
            setShapes((prev) =>
              prev.map((sh, i) => {
                if (i !== selShapeIdx) return sh;
                const nextPts = [...sh.points];
                nextPts.splice(insertAt, 0, [pt.x, pt.y]);
                return { ...sh, points: nextPts };
              })
            );
            setSelVertexIdx(insertAt);
            setDragInfo({ mode: "vertex", startPt: pt, shapeIdx: selShapeIdx, vertexIdx: insertAt });
            setDirtyLabels(true);
            return;
          }
        }
      }

      // 3) Check shape body hit-test (top-most first)
      for (let idx = shapes.length - 1; idx >= 0; idx--) {
        if (hitTestShape(shapes[idx], pt, tol)) {
          dragUndoPushedRef.current = false;
          setSelShapeIdx(idx);
          setSelVertexIdx(-1);
          setDragInfo({
            mode: "body",
            startPt: pt,
            shapeIdx: idx,
            origPoints: shapes[idx].points.map((p) => [...p]),
          });
          return;
        }
      }

      setSelShapeIdx(-1);
      setSelVertexIdx(-1);
      return;
    }

    if (tool === "point") {
      pushUndo();
      const newShape: LabelmeShape = {
        label: selLabel,
        points: [[pt.x, pt.y]],
        group_id: null,
        description: "",
        shape_type: "point",
        flags: {},
        mask: null,
        id: generateId(),
        color: getShapeColor(selLabel, classes),
        visible: true,
      };
      setShapes((prev) => [...prev, newShape]);
      setSelShapeIdx(shapes.length);
      setDirtyLabels(true);
      return;
    }

    if (tool === "rectangle" || tool === "circle" || tool === "line" || tool === "linestrip") {
      setCreatingPoints([pt]);
      setHoverPt(pt);
      setDragInfo({ mode: "create", startPt: pt });
      return;
    }

    if (tool === "polygon") {
      // Clicking close to first vertex closes the polygon automatically
      if (creatingPoints.length >= 3) {
        const first = creatingPoints[0];
        if (Math.hypot(pt.x - first.x, pt.y - first.y) <= tol) {
          finishPolygon();
          return;
        }
      }
      setCreatingPoints((prev) => [...prev, pt]);
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (dragInfo.mode === "pan" && dragInfo.startScroll && containerRef.current) {
      const dx = e.clientX - dragInfo.startScroll.clientX;
      const dy = e.clientY - dragInfo.startScroll.clientY;
      containerRef.current.scrollLeft = dragInfo.startScroll.left - dx;
      containerRef.current.scrollTop = dragInfo.startScroll.top - dy;
      return;
    }

    const pt = toImageCoords(e.clientX, e.clientY);
    setHoverPt(pt);

    if (dragInfo.mode === "vertex" && dragInfo.shapeIdx !== undefined && dragInfo.vertexIdx !== undefined) {
      if (!dragUndoPushedRef.current && Math.hypot(pt.x - dragInfo.startPt.x, pt.y - dragInfo.startPt.y) > 0.25) {
        pushUndo();
        dragUndoPushedRef.current = true;
      }
      setShapes((prev) =>
        prev.map((s, idx) => {
          if (idx !== dragInfo.shapeIdx) return s;
          const pts = s.points.map((p, vi) => (vi === dragInfo.vertexIdx ? [pt.x, pt.y] : p));
          return { ...s, points: pts };
        })
      );
      setDirtyLabels(true);
    } else if (dragInfo.mode === "body" && dragInfo.shapeIdx !== undefined && dragInfo.origPoints) {
      const dx = pt.x - dragInfo.startPt.x;
      const dy = pt.y - dragInfo.startPt.y;
      if (!dragUndoPushedRef.current && Math.hypot(dx, dy) > 0.25) {
        pushUndo();
        dragUndoPushedRef.current = true;
      }
      const cvW = canvasRef.current?.width || sel?.width || 1e6;
      const cvH = canvasRef.current?.height || sel?.height || 1e6;
      setShapes((prev) =>
        prev.map((s, idx) => {
          if (idx !== dragInfo.shapeIdx) return s;
          let minDx = -Infinity, maxDx = Infinity, minDy = -Infinity, maxDy = Infinity;
          for (const p of dragInfo.origPoints!) {
            minDx = Math.max(minDx, -p[0]);
            maxDx = Math.min(maxDx, cvW - p[0]);
            minDy = Math.max(minDy, -p[1]);
            maxDy = Math.min(maxDy, cvH - p[1]);
          }
          const cdx = Math.max(minDx, Math.min(maxDx, dx));
          const cdy = Math.max(minDy, Math.min(maxDy, dy));
          return {
            ...s,
            points: dragInfo.origPoints!.map((p) => [p[0] + cdx, p[1] + cdy]),
          };
        })
      );
      setDirtyLabels(true);
    } else if (dragInfo.mode === "create" && tool === "linestrip") {
      setCreatingPoints((prev) => {
        const last = prev[prev.length - 1];
        if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 3) {
          return [...prev, pt];
        }
        return prev;
      });
    }
  };

  const handleCanvasMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (dragInfo.mode === "pan") {
      setDragInfo({ mode: "none", startPt: { x: 0, y: 0 } });
      return;
    }

    const pt = toImageCoords(e.clientX, e.clientY);
    if (dragInfo.mode === "create") {
      const dist = Math.hypot(pt.x - dragInfo.startPt.x, pt.y - dragInfo.startPt.y);
      if (tool === "linestrip" && creatingPoints.length >= 1) {
        pushUndo();
        const newShape: LabelmeShape = {
          label: selLabel,
          points: creatingPoints.map((p) => [p.x, p.y]),
          group_id: null,
          description: "",
          shape_type: "linestrip",
          flags: {},
          mask: null,
          id: generateId(),
          color: getShapeColor(selLabel, classes),
          visible: true,
          stroke_width: brushWidth,
        };
        const nextIdx = shapes.length;
        setShapes((prev) => [...prev, newShape]);
        setSelShapeIdx(nextIdx);
        setCreatingPoints([]);
        setDirtyLabels(true);
      } else if (
        (tool === "rectangle" && Math.abs(pt.x - dragInfo.startPt.x) > 3 && Math.abs(pt.y - dragInfo.startPt.y) > 3) ||
        ((tool === "circle" || tool === "line") && dist > 3)
      ) {
        pushUndo();
        const newShape: LabelmeShape = {
          label: selLabel,
          points: [
            [dragInfo.startPt.x, dragInfo.startPt.y],
            [pt.x, pt.y],
          ],
          group_id: null,
          description: "",
          shape_type: tool,
          flags: {},
          mask: null,
          id: generateId(),
          color: getShapeColor(selLabel, classes),
          visible: true,
        };
        const nextIdx = shapes.length;
        setShapes((prev) => [...prev, newShape]);
        setSelShapeIdx(nextIdx);
        setCreatingPoints([]);
        setDirtyLabels(true);
      } else {
        setCreatingPoints([]);
      }
    }
    setDragInfo({ mode: "none", startPt: { x: 0, y: 0 } });
  };

  useEffect(() => {
    if (dragInfo.mode === "none") return;
    const onWindowMouseUp = () => {
      setDragInfo({ mode: "none", startPt: { x: 0, y: 0 } });
      setCreatingPoints([]);
    };
    window.addEventListener("mouseup", onWindowMouseUp);
    return () => window.removeEventListener("mouseup", onWindowMouseUp);
  }, [dragInfo.mode]);

  const addNewClass = () => {
    const trimmed = newClassName.trim();
    if (!trimmed) return;
    if (classes.some((c) => c.name.toLowerCase() === trimmed.toLowerCase())) {
      setSelLabel(trimmed);
      setNewClassName("");
      setShowNewClass(false);
      return;
    }
    const newId = classes.length;
    const color = SHAPE_COLORS[newId % SHAPE_COLORS.length];
    setClasses((prev) => [...prev, { id: newId, name: trimmed, color }]);
    setSelLabel(trimmed);
    setNewClassName("");
    setShowNewClass(false);
  };

  const assignClassToSelected = (className: string) => {
    setSelLabel(className);
    if (selShapeIdx >= 0 && selShapeIdx < shapes.length) {
      pushUndo();
      const newColor = getShapeColor(className, classes);
      setShapes((prev) =>
        prev.map((s, i) => (i === selShapeIdx ? { ...s, label: className, color: newColor } : s))
      );
      setDirtyLabels(true);
    }
  };

  const handleFullDatasetExport = async () => {
    const list = images.length > 0 ? images : sel ? [sel] : [];
    if (list.length === 0) return;

    try {
      const dir = await open({ directory: true, title: "Select Dataset Export Destination" });
      if (!dir || typeof dir !== "string") return;

      // Save current shapes first so disk JSON matches latest edits
      if (dirtyLabels && sel) {
        await onSaveLabels();
      }

      const datasetImages = await Promise.all(
        list.map(async (imgItem, idx) => {
          let imgShapes = idx === selImgIdx ? shapes : [];
          if (idx !== selImgIdx) {
            try {
              const lblPath = await invoke<string>("get_label_file_path", { imagePath: imgItem.path });
              const f = await invoke<{ shapes: LabelmeShape[] }>("load_labelme_json", { path: lblPath });
              imgShapes = f?.shapes || [];
            } catch {
              imgShapes = [];
            }
          }
          let imgW = (idx === selImgIdx ? imgRef.current?.width : imgItem.width) || imgItem.width || 0;
          let imgH = (idx === selImgIdx ? imgRef.current?.height : imgItem.height) || imgItem.height || 0;
          if (imgW === 0 || imgH === 0) {
            try {
              const info = await invoke<{ width: number; height: number }>("load_trainable_image_info", {
                path: imgItem.path,
              });
              imgW = info.width || 640;
              imgH = info.height || 640;
            } catch {
              imgW = 640;
              imgH = 640;
            }
          }
          const annotations = imgShapes
            .map((s) => {
              const box = shapeToPixelBox(s, imgW, imgH);
              if (!box) return null;
              const bw = Math.max(1, box.x2 - box.x1);
              const bh = Math.max(1, box.y2 - box.y1);
              const cx = box.x1 + bw / 2;
              const cy = box.y1 + bh / 2;
              const cid = classes.findIndex((c) => c.name === s.label);
              const seg =
                expFormat === "coco" && s.shape_type === "polygon" && s.points.length >= 3
                  ? [s.points.flatMap((p) => [p[0], p[1]])]
                  : undefined;
              return {
                class_id: cid >= 0 ? cid : 0,
                x_center: cx / imgW,
                y_center: cy / imgH,
                width: bw / imgW,
                height: bh / imgH,
                segmentation: seg,
              };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null);

          return {
            file_name: imgItem.name,
            source_path: imgItem.path,
            image_width: imgW,
            image_height: imgH,
            annotations,
          };
        })
      );

      const classList = classes.map((c, i) => ({ id: i, name: c.name }));
      const cmd =
        expFormat === "yolo" ? "export_yolo" : expFormat === "coco" ? "export_coco" : "export_pytorch";

      const exportedPath = await invoke<string>(cmd, {
        images: datasetImages,
        classes: classList,
        settings: {
          format: expFormat,
          project_name: expSettings.project_name || "tissue_dataset",
          output_dir: dir,
          epochs: expSettings.epochs,
          batch_size: expSettings.batch_size,
          image_size: expSettings.image_size,
          learning_rate: 0.001,
          model_type: "yolov8n",
          train_ratio: expSettings.train_ratio,
          val_ratio: expSettings.val_ratio,
        },
      });

      onStatusMessage(`Dataset exported (${expFormat.toUpperCase()}) to: ${exportedPath}`);
      setShowExportModal(false);
    } catch (e: unknown) {
      onStatusMessage(`Export Error: ${String(e)}`);
    }
  };

  const toolItems: Array<{ id: Tool; label: string; hint: string; icon: React.ReactNode }> = [
    { id: "pointer", label: "Select", hint: "Select / Move (V)", icon: <MousePointer2 size={15} /> },
    { id: "rectangle", label: "Box", hint: "Bounding Box (R)", icon: <Square size={15} /> },
    { id: "polygon", label: "Poly", hint: "Polygon (P)", icon: <PenLine size={15} /> },
    { id: "wand", label: "Wand", hint: "Magic Wand Smart Polygon (W)", icon: <Wand2 size={15} /> },
    { id: "circle", label: "Circle", hint: "Circle (C)", icon: <Circle size={15} /> },
    { id: "linestrip", label: "Brush", hint: "Freehand Brush (B)", icon: <Brush size={15} /> },
    { id: "point", label: "Point", hint: "Point Marker (D)", icon: <Dot size={15} /> },
    { id: "line", label: "Line", hint: "Line Segment (L)", icon: <Minus size={15} /> },
    { id: "edit", label: "Edit", hint: "Vertex & Edge Edit (E)", icon: <Layers size={15} /> },
  ];

  const btnSecondary: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: 5,
    padding: "5px 10px",
    background: UI.elevatedBg,
    color: UI.text1,
    border: `1px solid ${UI.borderStrong}`,
    borderRadius: 6,
    cursor: "pointer",
    fontSize: 12,
    fontWeight: 500,
  };

  const btnPrimary: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: 5,
    padding: "5px 12px",
    background: UI.accent,
    color: "#080D18",
    border: "none",
    borderRadius: 6,
    cursor: "pointer",
    fontSize: 12,
    fontWeight: 700,
  };

  return (
    <div style={{ display: "flex", flex: 1, minHeight: 0, flexDirection: "column", overflow: "hidden", position: "relative" }}>
      {/* Top Annotation Action Bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "6px 12px",
          borderBottom: `1px solid ${UI.border}`,
          background: UI.cardBg,
          flexWrap: "wrap",
        }}
      >
        <button onClick={onOpenImages} style={btnSecondary} title="Open individual images">
          <FileImage size={14} /> Open Images
        </button>
        <button onClick={onOpenDir} style={btnSecondary} title="Open image directory">
          <FolderOpen size={14} /> Open Folder
        </button>
        {onImportDataset && (
          <button
            onClick={onImportDataset}
            style={btnSecondary}
            title="Import external YOLO (data.yaml), COCO (.json), or PNG Mask dataset"
          >
            <Download size={14} /> Import YOLO/COCO
          </button>
        )}
        <div style={{ width: 1, height: 18, background: UI.borderStrong }} />

        <button
          onClick={() => images.length > 0 && onSelectImage((selImgIdx - 1 + images.length) % images.length)}
          disabled={images.length <= 1}
          style={{ ...btnSecondary, opacity: images.length <= 1 ? 0.5 : 1 }}
        >
          <ChevronLeft size={14} /> Prev
        </button>
        <span style={{ fontSize: 11, color: UI.text2, minWidth: 50, textAlign: "center" }}>
          {images.length > 0 ? `${selImgIdx + 1} / ${images.length}` : "0 / 0"}
        </span>
        <button
          onClick={() => images.length > 0 && onSelectImage((selImgIdx + 1) % images.length)}
          disabled={images.length <= 1}
          style={{ ...btnSecondary, opacity: images.length <= 1 ? 0.5 : 1 }}
        >
          Next <ChevronRight size={14} />
        </button>
        <div style={{ width: 1, height: 18, background: UI.borderStrong }} />

        <button
          type="button"
          onClick={onSaveLabels}
          disabled={!sel}
          style={{
            ...(dirtyLabels && sel ? btnPrimary : btnSecondary),
            opacity: !sel ? 0.5 : 1,
            cursor: !sel ? "not-allowed" : "pointer",
          }}
        >
          <Save size={14} /> {dirtyLabels ? "Save *" : "Saved"}
        </button>
        <button
          onClick={deleteShape}
          disabled={selShapeIdx < 0}
          style={{ ...btnSecondary, opacity: selShapeIdx < 0 ? 0.45 : 1 }}
          title="Delete selected shape (Del)"
        >
          <Trash2 size={14} /> Delete
        </button>
        <button
          onClick={undo}
          disabled={undoStack.length === 0}
          style={{ ...btnSecondary, opacity: undoStack.length === 0 ? 0.45 : 1 }}
          title="Undo (Ctrl+Z)"
        >
          <Undo2 size={14} /> Undo
        </button>
        <button
          onClick={redo}
          disabled={redoStack.length === 0}
          style={{ ...btnSecondary, opacity: redoStack.length === 0 ? 0.45 : 1 }}
          title="Redo (Ctrl+Y / Ctrl+Shift+Z)"
        >
          <Redo2 size={14} /> Redo
        </button>

        {tool === "linestrip" && (
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginLeft: 4, padding: "2px 8px", borderRadius: 6, background: UI.inputBg }}>
            <span style={{ fontSize: 11, color: UI.text2 }}>Brush:</span>
            <input
              type="range"
              min={4}
              max={48}
              value={brushWidth}
              onChange={(e) => setBrushWidth(+e.target.value)}
              style={{ width: 70 }}
            />
            <span style={{ fontSize: 11, color: UI.text1, minWidth: 26 }}>{brushWidth}px</span>
          </div>
        )}

        <div style={{ display: "flex", alignItems: "center", gap: 6, marginLeft: "auto" }}>
          <div style={{ display: "flex", alignItems: "center", border: `1px solid ${UI.borderStrong}`, borderRadius: 6, background: UI.elevatedBg, overflow: "hidden" }}>
            <button type="button" onClick={() => setZoom((z) => Math.max(10, z - 15))} style={{ ...btnSecondary, border: "none", borderRadius: 0, padding: "5px 8px" }} title="Zoom Out">
              <ZoomOut size={13} />
            </button>
            <span style={{ fontSize: 11, minWidth: 42, textAlign: "center", color: UI.text1, fontWeight: 600 }}>{zoom}%</span>
            <button type="button" onClick={() => setZoom((z) => Math.min(800, z + 15))} style={{ ...btnSecondary, border: "none", borderRadius: 0, padding: "5px 8px" }} title="Zoom In">
              <ZoomIn size={13} />
            </button>
          </div>
          <button onClick={fitToScreen} style={btnSecondary} title="Fit to Screen">
            <Maximize size={13} /> Fit
          </button>
          <button onClick={() => setShowBrightnessDlg(!showBrightnessDlg)} style={btnSecondary} title="Adjust display brightness/contrast">
            <Sun size={13} /> B/C
          </button>
          <button
            onClick={() => setShowExportModal(true)}
            disabled={images.length === 0}
            style={{
              ...btnSecondary,
              borderColor: images.length === 0 ? UI.border : UI.accent,
              color: images.length === 0 ? UI.text3 : UI.accent,
              opacity: images.length === 0 ? 0.5 : 1,
              cursor: images.length === 0 ? "not-allowed" : "pointer",
            }}
          >
            <Download size={13} /> Export Dataset
          </button>
        </div>
      </div>

      {/* Brightness / Contrast Popover */}
      {showBrightnessDlg && (
        <div
          style={{
            position: "absolute",
            top: 46,
            right: 140,
            zIndex: 100,
            padding: 12,
            background: UI.elevatedBg,
            border: `1px solid ${UI.borderStrong}`,
            borderRadius: 8,
            width: 220,
            display: "flex",
            flexDirection: "column",
            gap: 8,
            boxShadow: "0 10px 30px rgba(0,0,0,0.5)",
          }}
        >
          <div style={{ fontSize: 11, fontWeight: 700, color: UI.text1 }}>Display Brightness & Contrast</div>
          <label style={{ fontSize: 11, color: UI.text2, display: "flex", flexDirection: "column", gap: 4 }}>
            <span>Brightness: <strong>{brightness}%</strong></span>
            <input type="range" min={30} max={200} value={brightness} onChange={(e) => setBrightness(+e.target.value)} />
          </label>
          <label style={{ fontSize: 11, color: UI.text2, display: "flex", flexDirection: "column", gap: 4 }}>
            <span>Contrast: <strong>{contrast}%</strong></span>
            <input type="range" min={30} max={200} value={contrast} onChange={(e) => setContrast(+e.target.value)} style={{ accentColor: UI.accent }} />
          </label>
          <label style={{ fontSize: 11, color: UI.text2, display: "flex", flexDirection: "column", gap: 4 }}>
            <span>Fill Opacity: <strong>{Math.round(maskOpacity * 100)}%</strong></span>
            <input type="range" min={5} max={80} value={Math.round(maskOpacity * 100)} onChange={(e) => setMaskOpacity(+e.target.value / 100)} style={{ accentColor: UI.accent }} />
          </label>
          <label style={{ fontSize: 11, color: UI.text2, display: "flex", flexDirection: "column", gap: 4 }}>
            <span>Magic Wand Tol: <strong>{wandTolerance}</strong></span>
            <input type="range" min={6} max={80} value={wandTolerance} onChange={(e) => setWandTolerance(+e.target.value)} style={{ accentColor: UI.accent }} />
          </label>
          <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
            <button onClick={() => { setBrightness(100); setContrast(100); setMaskOpacity(0.22); }} style={{ ...btnSecondary, flex: 1, justifyContent: "center" }}>
              Reset
            </button>
            <button onClick={() => setHideOverlay((v) => !v)} style={{ ...btnSecondary, justifyContent: "center" }} title="Toggle overlay (H)">
              {hideOverlay ? <Eye size={13} /> : <EyeOff size={13} />}
            </button>
            <button onClick={() => setShowBrightnessDlg(false)} style={{ ...btnPrimary, flex: 1, justifyContent: "center" }}>
              Done
            </button>
          </div>
        </div>
      )}

      {/* Main Workspace Split */}
      <div style={{ display: "flex", flex: 1, minHeight: 0, overflow: "hidden" }}>
        {/* Left Vertical Drawing Tools */}
        <div
          className="custom-scrollbar"
          style={{
            width: 58,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 4,
            padding: "8px 4px",
            borderRight: `1px solid ${UI.border}`,
            background: UI.panelBg,
            overflowY: "auto",
          }}
        >
          {toolItems.map((t) => {
            const isPixelMode = detectionArch === "pixel_mlp" || detectionArch === "pixel_rf";
            const recommended =
              t.id === "pointer" ||
              t.id === "edit" ||
              (isPixelMode
                ? t.id === "linestrip" || t.id === "polygon" || t.id === "circle"
                : t.id === "rectangle" || t.id === "circle" || t.id === "point");
            return (
              <button
                key={t.id}
                onClick={() => {
                  setTool(t.id);
                  setCreatingPoints([]);
                }}
                title={`${t.hint}${recommended ? " • Recommended for current task" : " • Secondary for current task"}`}
                style={{
                  width: 46,
                  height: 44,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 6,
                  border: tool === t.id ? `1px solid ${UI.accent}` : "1px solid transparent",
                  cursor: "pointer",
                  fontSize: 9,
                  gap: 2,
                  opacity: recommended || tool === t.id ? 1 : 0.52,
                  background: tool === t.id ? "rgba(50, 213, 232, 0.16)" : "transparent",
                  color: tool === t.id ? UI.accent : UI.text2,
                  fontWeight: tool === t.id ? 700 : 500,
                }}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Left Dataset Image Filmstrip */}
        <DatasetFilmstrip
          images={images}
          selImgIdx={selImgIdx}
          currentShapesCount={shapes.length}
          onSelectImage={onSelectImage}
          onToggleVerifiedNegative={(idx) =>
            setImages((prev) =>
              prev.map((im, i) => (i === idx ? { ...im, verified_negative: !im.verified_negative } : im))
            )
          }
        />

        {/* Center Canvas Viewport (relative wrapper keeps status pill pinned inside viewport bounds) */}
        <div style={{ flex: 1, position: "relative", display: "flex", minWidth: 0, minHeight: 0, overflow: "hidden" }}>
        <div
          ref={containerRef}
          className="custom-scrollbar"
          style={{
            flex: 1,
            overflow: "auto",
            position: "relative",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: UI.canvasBg,
          }}
        >
          {sel ? (
            <div
              style={{
                position: "relative",
                width: imgRef.current?.width ? (imgRef.current.width * zoom) / 100 : "auto",
                height: imgRef.current?.height ? (imgRef.current.height * zoom) / 100 : "auto",
                boxShadow: "0 8px 32px rgba(0,0,0,0.45)",
              }}
            >
              <canvas
                ref={canvasRef}
                style={{ width: "100%", height: "100%", display: "block" }}
              />
              <canvas
                ref={overlayRef}
                style={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  cursor: spaceDown || dragInfo.mode === "pan" ? "grab" : tool === "pointer" ? "default" : "crosshair",
                }}
                onMouseDown={handleCanvasMouseDown}
                onMouseMove={handleCanvasMouseMove}
                onMouseUp={handleCanvasMouseUp}
                onDoubleClick={finishPolygon}
              />
            </div>
          ) : (
            <div
              style={{
                textAlign: "center",
                color: UI.text3,
                padding: "32px 36px",
                borderRadius: 14,
                border: `1.5px dashed ${UI.borderStrong}`,
                background: "rgba(17, 28, 48, 0.35)",
                maxWidth: 480,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 12,
              }}
            >
              <div
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: 14,
                  background: "rgba(50, 213, 232, 0.12)",
                  border: "1px solid rgba(50, 213, 232, 0.28)",
                  display: "grid",
                  placeItems: "center",
                  color: UI.accent,
                }}
              >
                <FileImage size={24} />
              </div>
              <div>
                <div style={{ fontSize: 15, fontWeight: 700, color: UI.text1, marginBottom: 4 }}>
                  Drop Pathology Tiles or Open a Dataset
                </div>
                <div style={{ fontSize: 12, color: UI.text2 }}>
                  Supports PNG, JPEG, TIFF, BMP &amp; WebP with LabelMe JSON auto-sync.
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 4, flexWrap: "wrap", justifyContent: "center" }}>
                <button type="button" onClick={onOpenImages} style={btnPrimary}>
                  <FileImage size={14} /> Open Images
                </button>
                <button type="button" onClick={onOpenDir} style={btnSecondary}>
                  <FolderOpen size={14} /> Open Folder
                </button>
                {onImportDataset && (
                  <button type="button" onClick={onImportDataset} style={btnSecondary}>
                    <Download size={14} /> Import YOLO / COCO
                  </button>
                )}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 6, marginTop: 4 }}>
                {["R Box", "P Poly", "B Brush", "C Circle", "E Edit", "Space+Drag Pan"].map((sc) => (
                  <span
                    key={sc}
                    style={{
                      fontSize: 10.5,
                      padding: "2px 7px",
                      borderRadius: 5,
                      background: UI.elevatedBg,
                      border: `1px solid ${UI.border}`,
                      color: UI.text2,
                    }}
                  >
                    {sc}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {sel && (
          <div
            style={{
              position: "absolute",
              bottom: 14,
              left: "50%",
              transform: "translateX(-50%)",
              pointerEvents: "none",
              padding: "5px 12px",
              borderRadius: 99,
              background: UI.cardBg,
              backdropFilter: "blur(12px)",
              border: `1px solid ${UI.borderStrong}`,
              fontSize: 11,
              color: UI.text2,
              display: "flex",
              alignItems: "center",
              gap: 10,
              boxShadow: "0 4px 16px rgba(0,0,0,0.22)",
              zIndex: 5,
            }}
          >
            <span>{sel.name}</span>
            <span>•</span>
            <span>{imgRef.current?.width || sel.width}×{imgRef.current?.height || sel.height} px</span>
            {hoverPt && (
              <>
                <span>•</span>
                <span>({Math.round(hoverPt.x)}, {Math.round(hoverPt.y)})</span>
              </>
            )}
            {tool === "polygon" && creatingPoints.length > 0 && (
              <>
                <span>•</span>
                <span style={{ color: UI.accent }}>Double-click or Enter to close polygon</span>
              </>
            )}
          </div>
        )}
        </div>

        {/* Right Sidebar: Classes, Shapes & ROI Sync */}
        <div
          style={{
            width: 280,
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
            borderLeft: `1px solid ${UI.border}`,
            background: UI.cardBg,
          }}
        >
          <ClassManagerPanel
            classes={classes}
            selLabel={selLabel}
            selShapeIdx={selShapeIdx}
            classCounts={shapes.reduce<Record<string, number>>((acc, s) => {
              acc[s.label] = (acc[s.label] || 0) + 1;
              return acc;
            }, {})}
            showNewClass={showNewClass}
            setShowNewClass={setShowNewClass}
            newClassName={newClassName}
            setNewClassName={setNewClassName}
            onAssignClass={assignClassToSelected}
            onAddNewClass={addNewClass}
            onRenameClass={(oldName, newName) => {
              if (classes.some((c) => c.name.toLowerCase() === newName.toLowerCase())) {
                onStatusMessage(`Class "${newName}" already exists.`);
                return;
              }
              setClasses((prev) => prev.map((c) => (c.name === oldName ? { ...c, name: newName } : c)));
              if (selLabel === oldName) setSelLabel(newName);
              if (shapes.some((sh) => sh.label === oldName)) {
                pushUndo();
                setShapes((prev) => prev.map((sh) => (sh.label === oldName ? { ...sh, label: newName } : sh)));
                setDirtyLabels(true);
              }
              if (images.length > 0) {
                void invoke<number>("batch_update_labelme_class", {
                  imagePaths: images.map((im) => im.path),
                  oldClass: oldName,
                  newClass: newName,
                }).then((cnt) => {
                  onStatusMessage(`Renamed "${oldName}" -> "${newName}" across ${cnt} saved file(s).`);
                });
              }
            }}
            onRecolorClass={(className, color) => {
              setClasses((prev) => prev.map((c) => (c.name === className ? { ...c, color } : c)));
              if (shapes.some((sh) => sh.label === className)) {
                setShapes((prev) => prev.map((sh) => (sh.label === className ? { ...sh, color } : sh)));
              }
            }}
            onDeleteClass={(className) => {
              const next = classes
                .filter((item) => item.name !== className)
                .map((item, idx) => ({ ...item, id: idx }));
              if (next.length === 0) return;
              const fallback = next[next.length - 1];
              setClasses(next);
              if (selLabel === className) {
                setSelLabel(fallback.name);
              }
              if (shapes.some((sh) => sh.label === className)) {
                pushUndo();
                setShapes((prev) =>
                  prev.map((sh) =>
                    sh.label === className
                      ? { ...sh, label: fallback.name, color: fallback.color }
                      : sh
                  )
                );
                setDirtyLabels(true);
              }
              if (images.length > 0) {
                void invoke<number>("batch_update_labelme_class", {
                  imagePaths: images.map((im) => im.path),
                  oldClass: className,
                  newClass: fallback.name,
                }).then((cnt) => {
                  onStatusMessage(`Reassigned "${className}" -> "${fallback.name}" across ${cnt} saved file(s).`);
                });
              }
            }}
            btnPrimary={btnPrimary}
          />

          {/* Workspace ROI Integration */}
          <div style={{ padding: "8px 12px", borderBottom: `1px solid ${UI.border}`, display: "flex", gap: 6 }}>
            <button onClick={onImportFromRois} style={{ ...btnSecondary, flex: 1, justifyContent: "center", fontSize: 11 }} title="Import existing ROIs from Workspace ROI Manager as pre-labels">
              <Sparkles size={12} /> Import ROIs
            </button>
            <button
              onClick={onSendToRois}
              disabled={shapes.length === 0 || !sel}
              style={{ ...btnSecondary, flex: 1, justifyContent: "center", fontSize: 11, opacity: shapes.length === 0 || !sel ? 0.5 : 1 }}
              title="Send annotations to ROI Manager for morphometric measurement"
            >
              <ArrowUpRight size={12} /> Send ROIs
            </button>
          </div>

          <ShapeInspectorList
            shapes={shapes}
            selShapeIdx={selShapeIdx}
            shapeFilter={shapeFilter}
            setShapeFilter={setShapeFilter}
            onSelectShape={setSelShapeIdx}
            onToggleVisibility={(idx) =>
              setShapes((prev) => prev.map((sh, i) => (i === idx ? { ...sh, visible: !sh.visible } : sh)))
            }
            onDeleteShape={(idx) => {
              pushUndo();
              setShapes((prev) => prev.filter((_, i) => i !== idx));
              setDirtyLabels(true);
              setSelShapeIdx((cur) => (cur === idx ? -1 : cur > idx ? cur - 1 : cur));
            }}
          />
        </div>
      </div>

      <DatasetExportModal
        open={showExportModal}
        imagesCount={images.length}
        annotatedCount={images.filter((im, i) => (i === selImgIdx ? shapes.length > 0 : (im.label_count ?? 0) > 0 || im.has_labels)).length}
        expFormat={expFormat}
        setExpFormat={setExpFormat}
        expSettings={expSettings}
        setExpSettings={setExpSettings}
        onClose={() => setShowExportModal(false)}
        onExport={handleFullDatasetExport}
        btnPrimary={btnPrimary}
        btnSecondary={btnSecondary}
      />
    </div>
  );
}
