import React, { useState, useRef, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import {
  Plus,
  Trash2,
  Undo2,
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
  Eye,
  EyeOff,
  Brush,
  CheckCircle2,
  Sparkles,
  ArrowUpRight,
} from "lucide-react";
import {
  Point,
  LabelmeShape,
  ImageItem,
  TrainingClass,
  Tool,
  DragMode,
  SHAPE_COLORS,
  UI,
  generateId,
  getShapeColor,
  hitTestShape,
  findClosestEdge,
  shapeToPixelBox,
} from "./types";

interface AnnotateTabProps {
  images: ImageItem[];
  selImgIdx: number;
  shapes: LabelmeShape[];
  setShapes: React.Dispatch<React.SetStateAction<LabelmeShape[]>>;
  classes: TrainingClass[];
  setClasses: React.Dispatch<React.SetStateAction<TrainingClass[]>>;
  selLabel: string;
  setSelLabel: (label: string) => void;
  imgRef: React.MutableRefObject<HTMLImageElement | null>;
  dirtyLabels: boolean;
  setDirtyLabels: (dirty: boolean) => void;
  onOpenImages: () => void;
  onOpenDir: () => void;
  onSelectImage: (idx: number) => void;
  onSaveLabels: () => Promise<void>;
  onImportFromRois: () => Promise<void>;
  onSendToRois: () => Promise<void>;
  onStatusMessage: (msg: string) => void;
}

export default function AnnotateTab({
  images,
  selImgIdx,
  shapes,
  setShapes,
  classes,
  setClasses,
  selLabel,
  setSelLabel,
  imgRef,
  dirtyLabels,
  setDirtyLabels,
  onOpenImages,
  onOpenDir,
  onSelectImage,
  onSaveLabels,
  onImportFromRois,
  onSendToRois,
  onStatusMessage,
}: AnnotateTabProps) {
  const [tool, setTool] = useState<Tool>("rectangle");
  const [brushWidth, setBrushWidth] = useState(14);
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

  const [zoom, setZoom] = useState(100);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [showBrightnessDlg, setShowBrightnessDlg] = useState(false);
  const [undoStack, setUndoStack] = useState<LabelmeShape[][]>([]);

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

  const pushUndo = useCallback(() => {
    setUndoStack((prev) => [
      ...prev.slice(-49),
      shapes.map((s) => ({ ...s, points: s.points.map((p) => [...p]) })),
    ]);
  }, [shapes]);

  const undo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = [...prev];
      const last = next.pop()!;
      setShapes(last);
      setDirtyLabels(true);
      setSelShapeIdx(-1);
      return next;
    });
  }, [setShapes, setDirtyLabels]);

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
  }, [imgRef]);

  // Fit whenever a new image loads
  useEffect(() => {
    const t = setTimeout(() => {
      drawCanvas();
    }, 30);
    return () => clearTimeout(t);
  });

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

    shapes.forEach((s, idx) => {
      if (!s.visible) return;
      const isSel = idx === selShapeIdx;
      octx.strokeStyle = isSel ? "#ffffff" : s.color;
      octx.fillStyle = s.color + "38";
      octx.lineWidth = isSel ? lwBase * 1.5 : lwBase;

      if (s.shape_type === "polygon" && s.points.length >= 3) {
        octx.beginPath();
        octx.moveTo(s.points[0][0], s.points[0][1]);
        for (let i = 1; i < s.points.length; i++) {
          octx.lineTo(s.points[i][0], s.points[i][1]);
        }
        octx.closePath();
        octx.fill();
        octx.stroke();
      } else if (s.shape_type === "rectangle" && s.points.length >= 2) {
        const x1 = Math.min(s.points[0][0], s.points[1][0]);
        const y1 = Math.min(s.points[0][1], s.points[1][1]);
        const w = Math.abs(s.points[1][0] - s.points[0][0]);
        const h = Math.abs(s.points[1][1] - s.points[0][1]);
        octx.fillRect(x1, y1, w, h);
        octx.strokeRect(x1, y1, w, h);
      } else if (s.shape_type === "circle" && s.points.length >= 2) {
        const r = Math.hypot(s.points[1][0] - s.points[0][0], s.points[1][1] - s.points[0][1]);
        octx.beginPath();
        octx.arc(s.points[0][0], s.points[0][1], r, 0, Math.PI * 2);
        octx.fill();
        octx.stroke();
      } else if (s.shape_type === "line" && s.points.length >= 2) {
        octx.beginPath();
        octx.moveTo(s.points[0][0], s.points[0][1]);
        octx.lineTo(s.points[1][0], s.points[1][1]);
        octx.stroke();
      } else if (s.shape_type === "linestrip" && s.points.length >= 1) {
        octx.save();
        octx.lineCap = "round";
        octx.lineJoin = "round";
        octx.lineWidth = s.stroke_width || brushWidth;
        octx.strokeStyle = isSel ? "#ffffffcc" : s.color + "aa";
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
        octx.stroke();
      }

      // Label tag at top-left of shape
      if (s.points.length > 0 && s.shape_type !== "linestrip") {
        const lx = s.shape_type === "circle" && s.points.length >= 2
          ? s.points[0][0] - Math.hypot(s.points[1][0] - s.points[0][0], s.points[1][1] - s.points[0][1])
          : Math.min(...s.points.map((p) => p[0]));
        const ly = s.shape_type === "circle" && s.points.length >= 2
          ? s.points[0][1] - Math.hypot(s.points[1][0] - s.points[0][0], s.points[1][1] - s.points[0][1])
          : Math.min(...s.points.map((p) => p[1]));
        const fontSize = Math.round(11 * invScale);
        octx.font = `600 ${fontSize}px Inter, sans-serif`;
        const tw = octx.measureText(s.label).width;
        const pad = 4 * invScale;
        const th = fontSize + 6 * invScale;
        const tagY = Math.max(0, ly - th);
        octx.fillStyle = s.color;
        octx.fillRect(lx, tagY, tw + pad * 2, th);
        octx.fillStyle = "#080D18";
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
  }, [brightness, contrast, shapes, selShapeIdx, selVertexIdx, creatingPoints, hoverPt, tool, zoom, selLabel, classes, brushWidth, imgRef]);

  useEffect(() => {
    drawCanvas();
  }, [drawCanvas]);

  const finishPolygon = useCallback(() => {
    if (creatingPoints.length < 3) return;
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
    setShapes((prev) => [...prev, newShape]);
    setSelShapeIdx(shapes.length);
    setCreatingPoints([]);
    setDirtyLabels(true);
  }, [creatingPoints, selLabel, classes, pushUndo, setShapes, shapes.length, setDirtyLabels]);

  const deleteShape = useCallback(() => {
    if (selShapeIdx >= 0 && selShapeIdx < shapes.length) {
      pushUndo();
      setShapes((prev) => prev.filter((_, idx) => idx !== selShapeIdx));
      setSelShapeIdx(-1);
      setDirtyLabels(true);
    }
  }, [selShapeIdx, shapes.length, pushUndo, setShapes, setDirtyLabels]);

  // Keyboard shortcuts
  useEffect(() => {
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
        onSaveLabels();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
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
      const keyMap: Record<string, Tool> = {
        v: "pointer",
        r: "rectangle",
        p: "polygon",
        c: "circle",
        d: "point",
        l: "line",
        b: "linestrip",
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
  }, [tool, creatingPoints.length, images.length, selImgIdx, onSelectImage, onSaveLabels, undo, deleteShape, finishPolygon]);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!sel) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    setZoom((z) => Math.max(10, Math.min(800, Math.round(z * factor))));
  };

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!sel) return;
    // Middle click or Space+Left click -> Pan
    if (e.button === 1 || (e.button === 0 && spaceDown)) {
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

    const pt = toImageCoords(e.clientX, e.clientY);
    const tol = Math.max(8, 10 / (zoom / 100));

    if (tool === "pointer" || tool === "edit") {
      // 1) Check vertices of currently selected shape first
      if (selShapeIdx >= 0 && selShapeIdx < shapes.length) {
        const s = shapes[selShapeIdx];
        for (let i = 0; i < s.points.length; i++) {
          if (Math.hypot(pt.x - s.points[i][0], pt.y - s.points[i][1]) <= tol) {
            pushUndo();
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
          pushUndo();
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
      setShapes((prev) =>
        prev.map((s, idx) => {
          if (idx !== dragInfo.shapeIdx) return s;
          return {
            ...s,
            points: dragInfo.origPoints!.map((p) => [p[0] + dx, p[1] + dy]),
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
        setShapes((prev) => [...prev, newShape]);
        setSelShapeIdx(shapes.length);
        setCreatingPoints([]);
        setDirtyLabels(true);
      } else if ((tool === "rectangle" || tool === "circle" || tool === "line") && dist > 3) {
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
        setShapes((prev) => [...prev, newShape]);
        setSelShapeIdx(shapes.length);
        setCreatingPoints([]);
        setDirtyLabels(true);
      } else {
        setCreatingPoints([]);
      }
    }
    setDragInfo({ mode: "none", startPt: { x: 0, y: 0 } });
  };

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
          const imgW = (idx === selImgIdx ? imgRef.current?.width : imgItem.width) || 640;
          const imgH = (idx === selImgIdx ? imgRef.current?.height : imgItem.height) || 640;
          const annotations = imgShapes
            .map((s) => {
              const box = shapeToPixelBox(s, imgW, imgH);
              if (!box) return null;
              const bw = Math.max(1, box.x2 - box.x1);
              const bh = Math.max(1, box.y2 - box.y1);
              const cx = box.x1 + bw / 2;
              const cy = box.y1 + bh / 2;
              const cid = classes.findIndex((c) => c.name === s.label);
              return {
                class_id: cid >= 0 ? cid : 0,
                x_center: cx / imgW,
                y_center: cy / imgH,
                width: bw / imgW,
                height: bh / imgH,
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
    <div style={{ display: "flex", flex: 1, flexDirection: "column", overflow: "hidden", position: "relative" }}>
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

        <button onClick={onSaveLabels} disabled={!sel} style={{ ...btnPrimary, opacity: !sel ? 0.5 : 1 }}>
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

        <div style={{ display: "flex", alignItems: "center", gap: 4, marginLeft: "auto" }}>
          <button onClick={() => setZoom((z) => Math.max(10, z - 15))} style={btnSecondary} title="Zoom Out">
            <ZoomOut size={14} />
          </button>
          <span style={{ fontSize: 11, minWidth: 42, textAlign: "center", color: UI.text2 }}>{zoom}%</span>
          <button onClick={() => setZoom((z) => Math.min(800, z + 15))} style={btnSecondary} title="Zoom In">
            <ZoomIn size={14} />
          </button>
          <button onClick={fitToScreen} style={btnSecondary} title="Fit to Screen">
            <Maximize size={14} /> Fit
          </button>
          <button onClick={() => setShowBrightnessDlg(!showBrightnessDlg)} style={btnSecondary} title="Adjust display brightness/contrast">
            <Sun size={14} /> B/C
          </button>
          <button onClick={() => setShowExportModal(true)} disabled={images.length === 0} style={{ ...btnSecondary, borderColor: UI.accent, color: UI.accent }}>
            <Download size={14} /> Export Dataset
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
            <input type="range" min={30} max={200} value={contrast} onChange={(e) => setContrast(+e.target.value)} />
          </label>
          <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
            <button onClick={() => { setBrightness(100); setContrast(100); }} style={{ ...btnSecondary, flex: 1, justifyContent: "center" }}>
              Reset
            </button>
            <button onClick={() => setShowBrightnessDlg(false)} style={{ ...btnPrimary, flex: 1, justifyContent: "center" }}>
              Done
            </button>
          </div>
        </div>
      )}

      {/* Main Workspace Split */}
      <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>
        {/* Left Vertical Drawing Tools */}
        <div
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
          {toolItems.map((t) => (
            <button
              key={t.id}
              onClick={() => {
                setTool(t.id);
                setCreatingPoints([]);
              }}
              title={t.hint}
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
                background: tool === t.id ? "rgba(50, 213, 232, 0.16)" : "transparent",
                color: tool === t.id ? UI.accent : UI.text2,
                fontWeight: tool === t.id ? 700 : 500,
              }}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {/* Left Dataset Image Filmstrip */}
        {images.length > 0 && (
          <div
            style={{
              width: 170,
              borderRight: `1px solid ${UI.border}`,
              background: UI.cardBg,
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
            <div style={{ padding: "8px 10px", borderBottom: `1px solid ${UI.border}`, fontSize: 11, fontWeight: 700, color: UI.text2, textTransform: "uppercase", letterSpacing: 0.5 }}>
              Dataset ({images.filter((i) => (i.label_count ?? 0) > 0 || i.has_labels).length}/{images.length})
            </div>
            <div style={{ flex: 1, overflowY: "auto", padding: 6, display: "flex", flexDirection: "column", gap: 4 }}>
              {images.map((im, idx) => {
                const isActive = idx === selImgIdx;
                const count = idx === selImgIdx ? shapes.length : (im.label_count ?? 0);
                return (
                  <button
                    key={im.path}
                    onClick={() => onSelectImage(idx)}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "flex-start",
                      gap: 2,
                      padding: "6px 8px",
                      borderRadius: 6,
                      border: isActive ? `1px solid ${UI.accent}` : `1px solid ${UI.border}`,
                      background: isActive ? "rgba(50, 213, 232, 0.12)" : UI.panelBg,
                      color: UI.text1,
                      cursor: "pointer",
                      textAlign: "left",
                      width: "100%",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", gap: 4 }}>
                      <span style={{ fontSize: 11, fontWeight: isActive ? 700 : 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {im.name}
                      </span>
                      {count > 0 && (
                        <CheckCircle2 size={12} style={{ color: UI.success, flexShrink: 0 }} />
                      )}
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", width: "100%", fontSize: 10, color: UI.text3 }}>
                      <span>{im.width > 0 ? `${im.width}×${im.height}` : "…"}</span>
                      <span>{count} obj</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Center Canvas Viewport */}
        <div
          ref={containerRef}
          onWheel={handleWheel}
          style={{
            flex: 1,
            overflow: "auto",
            position: "relative",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "#060911",
          }}
        >
          {sel ? (
            <div
              style={{
                position: "relative",
                width: imgRef.current?.width ? (imgRef.current.width * zoom) / 100 : "auto",
                height: imgRef.current?.height ? (imgRef.current.height * zoom) / 100 : "auto",
                boxShadow: "0 8px 32px rgba(0,0,0,0.65)",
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
            <div style={{ textAlign: "center", color: UI.text3, padding: 40 }}>
              <FileImage size={48} style={{ margin: "0 auto 12px", opacity: 0.3 }} />
              <div style={{ fontSize: 14, color: UI.text2, marginBottom: 4 }}>Open an image or folder to start annotating</div>
              <div style={{ fontSize: 11, color: UI.text3 }}>
                Shortcuts: R Box • P Poly • B Brush • C Circle • E Edit • V Select • Space+Drag Pan • Wheel Zoom
              </div>
            </div>
          )}

          {sel && (
            <div
              style={{
                position: "fixed",
                bottom: 16,
                left: "50%",
                transform: "translateX(-50%)",
                pointerEvents: "none",
                padding: "4px 10px",
                borderRadius: 99,
                background: "rgba(11, 18, 32, 0.85)",
                border: `1px solid ${UI.borderStrong}`,
                fontSize: 11,
                color: UI.text2,
                display: "flex",
                gap: 10,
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
            display: "flex",
            flexDirection: "column",
            borderLeft: `1px solid ${UI.border}`,
            background: UI.cardBg,
          }}
        >
          {/* Class Palette */}
          <div style={{ padding: 12, borderBottom: `1px solid ${UI.border}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: UI.text2, textTransform: "uppercase", letterSpacing: 0.5 }}>
                Classes {selShapeIdx >= 0 ? "(Click assigns shape)" : ""}
              </span>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              {classes.map((c) => {
                const active = selLabel === c.name;
                return (
                  <button
                    key={c.id}
                    onClick={() => assignClassToSelected(c.name)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 5,
                      padding: "4px 8px",
                      borderRadius: 12,
                      border: active ? `1.5px solid ${c.color}` : `1px solid ${UI.borderStrong}`,
                      background: active ? `${c.color}28` : UI.panelBg,
                      color: UI.text1,
                      cursor: "pointer",
                      fontSize: 11,
                      fontWeight: active ? 700 : 400,
                    }}
                  >
                    <span style={{ width: 8, height: 8, borderRadius: "50%", background: c.color }} />
                    {c.name}
                  </button>
                );
              })}
              {showNewClass ? (
                <div style={{ display: "flex", gap: 4, marginTop: 4 }}>
                  <input
                    value={newClassName}
                    onChange={(e) => setNewClassName(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && addNewClass()}
                    placeholder="Class name..."
                    style={{
                      width: 100,
                      padding: "3px 6px",
                      fontSize: 11,
                      background: UI.inputBg,
                      border: `1px solid ${UI.borderStrong}`,
                      borderRadius: 4,
                      color: UI.text1,
                    }}
                    autoFocus
                  />
                  <button onClick={addNewClass} style={{ ...btnPrimary, padding: "2px 8px", fontSize: 11 }}>
                    Add
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setShowNewClass(true)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "4px 8px",
                    borderRadius: 12,
                    border: `1px dashed ${UI.borderStrong}`,
                    background: "transparent",
                    color: UI.text2,
                    cursor: "pointer",
                    fontSize: 11,
                  }}
                >
                  <Plus size={12} /> New
                </button>
              )}
            </div>
          </div>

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

          {/* Shapes List */}
          <div style={{ flex: 1, overflowY: "auto", padding: 12 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: UI.text2, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 8 }}>
              Annotations ({shapes.length})
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {shapes.map((s, idx) => {
                const isSel = idx === selShapeIdx;
                return (
                  <div
                    key={s.id}
                    onClick={() => setSelShapeIdx(idx)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "6px 8px",
                      borderRadius: 6,
                      background: isSel ? "rgba(50, 213, 232, 0.16)" : UI.elevatedBg,
                      border: isSel ? `1px solid ${UI.accent}` : `1px solid ${UI.border}`,
                      cursor: "pointer",
                      fontSize: 12,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 6, overflow: "hidden" }}>
                      <span style={{ width: 9, height: 9, borderRadius: "50%", background: s.color, flexShrink: 0 }} />
                      <span style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {s.label}
                      </span>
                      <span style={{ fontSize: 10, color: UI.text3 }}>({s.shape_type})</span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setShapes((prev) =>
                            prev.map((sh, i) => (i === idx ? { ...sh, visible: !sh.visible } : sh))
                          );
                        }}
                        style={{ border: "none", background: "transparent", color: UI.text2, cursor: "pointer", padding: 2 }}
                        title={s.visible ? "Hide" : "Show"}
                      >
                        {s.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          pushUndo();
                          setShapes((prev) => prev.filter((_, i) => i !== idx));
                          setDirtyLabels(true);
                          if (selShapeIdx === idx) setSelShapeIdx(-1);
                        }}
                        style={{ border: "none", background: "transparent", color: UI.danger, cursor: "pointer", padding: 2 }}
                        title="Delete"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Full-Dataset Export Modal */}
      {showExportModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.65)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
          }}
        >
          <div
            style={{
              width: 420,
              padding: 20,
              background: UI.cardBg,
              borderRadius: 10,
              border: `1px solid ${UI.borderStrong}`,
              boxShadow: "0 20px 50px rgba(0,0,0,0.7)",
            }}
          >
            <h3 style={{ margin: "0 0 6px", fontSize: 16, fontWeight: 700, color: UI.text1 }}>
              Export Full Labeled Dataset
            </h3>
            <p style={{ fontSize: 12, color: UI.text2, margin: "0 0 14px" }}>
              Copies source images + formatted annotations across all {images.length} loaded image(s).
            </p>
            <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
              {(["yolo", "coco", "pytorch"] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setExpFormat(f)}
                  style={{
                    flex: 1,
                    padding: "8px 6px",
                    borderRadius: 6,
                    border: expFormat === f ? `1.5px solid ${UI.accent}` : `1px solid ${UI.borderStrong}`,
                    background: expFormat === f ? "rgba(50, 213, 232, 0.14)" : UI.panelBg,
                    color: UI.text1,
                    cursor: "pointer",
                    fontSize: 12,
                    fontWeight: 600,
                  }}
                >
                  {f.toUpperCase()}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 16 }}>
              <label style={{ fontSize: 11, color: UI.text2, display: "flex", flexDirection: "column", gap: 4 }}>
                Project Name
                <input
                  value={expSettings.project_name}
                  onChange={(e) => setExpSettings((p) => ({ ...p, project_name: e.target.value }))}
                  style={{ padding: "6px 8px", background: UI.inputBg, border: `1px solid ${UI.borderStrong}`, borderRadius: 4, color: UI.text1, fontSize: 12 }}
                />
              </label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <label style={{ fontSize: 11, color: UI.text2, display: "flex", flexDirection: "column", gap: 4 }}>
                  Train Ratio
                  <input
                    type="number"
                    step={0.05}
                    min={0.5}
                    max={0.95}
                    value={expSettings.train_ratio}
                    onChange={(e) => setExpSettings((p) => ({ ...p, train_ratio: +e.target.value }))}
                    style={{ padding: "6px 8px", background: UI.inputBg, border: `1px solid ${UI.borderStrong}`, borderRadius: 4, color: UI.text1, fontSize: 12 }}
                  />
                </label>
                <label style={{ fontSize: 11, color: UI.text2, display: "flex", flexDirection: "column", gap: 4 }}>
                  Val Ratio
                  <input
                    type="number"
                    step={0.05}
                    min={0}
                    max={0.45}
                    value={expSettings.val_ratio}
                    onChange={(e) => setExpSettings((p) => ({ ...p, val_ratio: +e.target.value }))}
                    style={{ padding: "6px 8px", background: UI.inputBg, border: `1px solid ${UI.borderStrong}`, borderRadius: 4, color: UI.text1, fontSize: 12 }}
                  />
                </label>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button onClick={() => setShowExportModal(false)} style={btnSecondary}>
                Cancel
              </button>
              <button onClick={handleFullDatasetExport} style={btnPrimary}>
                <Download size={14} /> Export Dataset
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
