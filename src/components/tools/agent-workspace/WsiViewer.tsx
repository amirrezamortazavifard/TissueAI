import {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
  forwardRef,
  useImperativeHandle,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  FolderOpen,
  ZoomIn,
  ZoomOut,
  Target,
  Search,
  ChevronDown,
  Image as ImageIcon,
  Eye,
  EyeOff,
  Hand,
  RefreshCw,
  MousePointer2,
  Tag,
  Sparkles,
} from "lucide-react";
import {
  BoundingBox,
  DetectionImageInfo,
  DetectionInfo,
  FolderImage,
  WsiZoomPreset,
  boxCenterToTopLeft,
  getClassColor,
} from "./types";
import type { TileRequest, WsiMetadata } from "@/types/wsi";

export interface WsiViewerHandle {
  zoomToBox: (box: BoundingBox) => void;
  resetViewport: () => void;
  captureSnapshot: (targetBox?: BoundingBox | null) => Promise<{
    dataUrl: string;
    label: string;
  } | null>;
}

interface WsiViewerProps {
  selectedImage: string | null;
  imageInfo: DetectionImageInfo | null;
  isLoadingImage: boolean;
  folderImages: FolderImage[];
  onSelectSlide: (path: string) => void;
  detections: DetectionInfo[];
  selectedDetection: number | null;
  onSelectDetection: (index: number | null) => void;
  focusMode: boolean;
  focusTarget: BoundingBox | null;
  onToggleFocusMode: () => void;
  hiddenClasses: Set<number>;
  onOpenFolderModal: () => void;
  onAskAiAboutRegion?: (snapshot: { dataUrl: string; label: string }) => void;
}

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 16;
const PAD = 14;
const MAX_TILE_CACHE = 120;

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
      const diff = Math.abs(px - 88);
      if (px >= 34 && px <= 160 && diff < bestDiff) {
        best = um;
        bestDiff = diff;
      }
    }
    const widthPx = Math.max(24, Math.min(180, best / umPerScreenPx));
    const label =
      best >= 1000 ? `${(best / 1000).toFixed(best % 1000 === 0 ? 0 : 1)} mm` : `${best} µm`;
    return { widthPx, label };
  }

  const nicePixels = [10, 25, 50, 100, 200, 250, 500, 1000, 2000];
  let best = nicePixels[0];
  let bestDiff = Infinity;
  for (const p of nicePixels) {
    const screenPx = p * effScale;
    const diff = Math.abs(screenPx - 88);
    if (screenPx >= 34 && screenPx <= 160 && diff < bestDiff) {
      best = p;
      bestDiff = diff;
    }
  }
  const widthPx = Math.max(24, Math.min(180, best * effScale));
  return { widthPx, label: `${best} px` };
}

const WsiViewer = forwardRef<WsiViewerHandle, WsiViewerProps>(function WsiViewer(
  {
    selectedImage,
    imageInfo,
    isLoadingImage,
    folderImages,
    onSelectSlide,
    detections,
    selectedDetection,
    onSelectDetection,
    focusMode,
    focusTarget,
    onToggleFocusMode,
    hiddenClasses,
    onOpenFolderModal,
    onAskAiAboutRegion,
  },
  ref
) {
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [showZoomMenu, setShowZoomMenu] = useState(false);
  const [activeTool, setActiveTool] = useState<"select" | "pan">("pan");
  const [showBoxes, setShowBoxes] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [cursorSlideCoords, setCursorSlideCoords] = useState<{ x: number; y: number } | null>(
    null
  );
  const [containerSize, setContainerSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [isPanning, setIsPanning] = useState(false);

  const [slideThumbs, setSlideThumbs] = useState<Map<string, string>>(new Map());
  const [wsiMeta, setWsiMeta] = useState<WsiMetadata | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const minimapRef = useRef<HTMLCanvasElement>(null);
  const previewImgRef = useRef<HTMLImageElement | null>(null);
  const [previewReady, setPreviewReady] = useState(false);

  // Bounded LRU tile image cache: key = `${slideId}:${level}:${tx}:${ty}`
  const tileCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const visibleTileKeysRef = useRef<TileRequest[]>([]);
  const activeTileLevelRef = useRef<number>(0);
  const [tileTick, setTileTick] = useState(0);

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
  }>({ active: false, moved: false, startX: 0, startY: 0, startPanX: 0, startPanY: 0 });

  // Track container dimensions cleanly via ResizeObserver state (avoids render lag)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setContainerSize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Load HTMLImageElement for preview_data_url
  useEffect(() => {
    setPreviewReady(false);
    previewImgRef.current = null;
    if (!imageInfo?.preview_data_url) return;

    let cancelled = false;
    const img = new window.Image();
    img.onload = () => {
      if (!cancelled) {
        previewImgRef.current = img;
        setPreviewReady(true);
      }
    };
    img.src = imageInfo.preview_data_url;
    return () => {
      cancelled = true;
    };
  }, [imageInfo?.preview_data_url]);

  // Open WSI slide session & close previous slide cleanly
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    tileCacheRef.current.clear();
    visibleTileKeysRef.current = [];

    if (!selectedImage) {
      setWsiMeta(null);
      return;
    }

    let cancelled = false;
    let openedSlideId: string | null = null;

    invoke<WsiMetadata>("wsi_open_slide", { path: selectedImage, tileSize: 256 })
      .then((meta) => {
        if (cancelled) {
          void invoke("wsi_close_slide", { slideId: meta.slide_id }).catch(() => {});
          return;
        }
        openedSlideId = meta.slide_id;
        setWsiMeta(meta);
      })
      .catch(() => {
        if (!cancelled) setWsiMeta(null);
      });

    return () => {
      cancelled = true;
      if (openedSlideId) {
        void invoke("wsi_close_slide", { slideId: openedSlideId }).catch(() => {});
      }
    };
  }, [selectedImage]);

  // Lightweight concurrency-limited thumbnails via Rust `read_image_base64`
  useEffect(() => {
    if (folderImages.length === 0) {
      setSlideThumbs(new Map());
      return;
    }

    let cancelled = false;
    const queue = folderImages.slice(0, 18);
    const localMap = new Map<string, string>();
    let idx = 0;

    const worker = async () => {
      while (!cancelled && idx < queue.length) {
        const item = queue[idx++];
        try {
          const res = await invoke<{ base64: string; mime_type: string }>("read_image_base64", {
            path: item.path,
            maxDim: 96,
          });
          if (!cancelled) {
            localMap.set(item.path, `data:${res.mime_type};base64,${res.base64}`);
            setSlideThumbs(new Map(localMap));
          }
        } catch {
          // Ignore unreadable items cleanly
        }
      }
    };

    void Promise.all([worker(), worker(), worker()]);
    return () => {
      cancelled = true;
    };
  }, [folderImages]);

  const imageDims = useMemo(() => {
    if (imageInfo) return { w: imageInfo.width, h: imageInfo.height };
    if (wsiMeta) return { w: wsiMeta.level_0_width, h: wsiMeta.level_0_height };
    return null;
  }, [imageInfo, wsiMeta]);

  const layout = useMemo(() => {
    if (!imageDims || containerSize.w === 0 || containerSize.h === 0) return null;
    const fitScale = Math.min(
      Math.max(1, containerSize.w - PAD * 2) / imageDims.w,
      Math.max(1, containerSize.h - PAD * 2) / imageDims.h
    );
    const effScale = fitScale * zoom;
    const displayW = imageDims.w * effScale;
    const displayH = imageDims.h * effScale;
    const offsetX = (containerSize.w - displayW) / 2 + pan.x;
    const offsetY = (containerSize.h - displayH) / 2 + pan.y;
    return { fitScale, effScale, displayW, displayH, offsetX, offsetY };
  }, [imageDims, containerSize, zoom, pan]);

  // Progressive pyramidal tile loading when zoomed past native preview or on pyramidal slides
  useEffect(() => {
    if (!wsiMeta || !layout || !imageDims) return;
    if (zoom <= 1.2 && !wsiMeta.is_pyramidal) {
      visibleTileKeysRef.current = [];
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const centerX = (containerSize.w / 2 - layout.offsetX) / layout.effScale;
        const centerY = (containerSize.h / 2 - layout.offsetY) / layout.effScale;

        const requests = await invoke<TileRequest[]>("wsi_compute_visible_tiles", {
          slideId: wsiMeta.slide_id,
          viewport: {
            center_x: centerX,
            center_y: centerY,
            zoom_level: layout.effScale,
            viewport_width: containerSize.w,
            viewport_height: containerSize.h,
          },
        });
        if (cancelled || !requests || requests.length === 0) return;

        const level = requests[0].level;
        activeTileLevelRef.current = level;
        visibleTileKeysRef.current = requests.slice(0, 36);

        const missing = visibleTileKeysRef.current.filter(
          (t) => !tileCacheRef.current.has(`${wsiMeta.slide_id}:${t.level}:${t.tile_x}:${t.tile_y}`)
        );
        if (missing.length === 0) return;

        await Promise.all(
          missing.slice(0, 16).map(async (t) => {
            const key = `${wsiMeta.slide_id}:${t.level}:${t.tile_x}:${t.tile_y}`;
            try {
              const dataUrl = await invoke<string>("wsi_get_tile", {
                slideId: wsiMeta.slide_id,
                level: t.level,
                tileX: t.tile_x,
                tileY: t.tile_y,
              });
              if (cancelled) return;
              const tileImg = new window.Image();
              tileImg.onload = () => {
                if (cancelled) return;
                if (tileCacheRef.current.size >= MAX_TILE_CACHE) {
                  const oldest = tileCacheRef.current.keys().next().value;
                  if (oldest) tileCacheRef.current.delete(oldest);
                }
                tileCacheRef.current.set(key, tileImg);
                setTileTick((n) => n + 1);
              };
              tileImg.src = dataUrl;
            } catch {
              // Ignore individual tile error
            }
          })
        );
      } catch {
        // Ignore if WSI session unavailable
      }
    }, 65);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [wsiMeta, layout, imageDims, zoom, containerSize]);

  const zoomAtPoint = useCallback(
    (newZoomRaw: number, anchorX: number, anchorY: number) => {
      if (!imageDims || containerSize.w === 0 || containerSize.h === 0) return;
      const clampedZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, newZoomRaw));
      const fitScale = Math.min(
        Math.max(1, containerSize.w - PAD * 2) / imageDims.w,
        Math.max(1, containerSize.h - PAD * 2) / imageDims.h
      );

      const oldScale = fitScale * zoom;
      const newScale = fitScale * clampedZoom;

      const oldDisplayW = imageDims.w * oldScale;
      const oldDisplayH = imageDims.h * oldScale;
      const oldOffsetX = (containerSize.w - oldDisplayW) / 2 + pan.x;
      const oldOffsetY = (containerSize.h - oldDisplayH) / 2 + pan.y;

      // Slide coordinate under anchor
      const slideX = (anchorX - oldOffsetX) / oldScale;
      const slideY = (anchorY - oldOffsetY) / oldScale;

      const newDisplayW = imageDims.w * newScale;
      const newDisplayH = imageDims.h * newScale;
      const newBaseOffsetX = (containerSize.w - newDisplayW) / 2;
      const newBaseOffsetY = (containerSize.h - newDisplayH) / 2;

      setZoom(clampedZoom);
      setPan({
        x: anchorX - newBaseOffsetX - slideX * newScale,
        y: anchorY - newBaseOffsetY - slideY * newScale,
      });
    },
    [imageDims, containerSize, zoom, pan]
  );

  const resetViewport = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const zoomToBox = useCallback(
    (box: BoundingBox) => {
      if (!imageDims || containerSize.w === 0 || containerSize.h === 0) return;
      const fitScale = Math.min(
        Math.max(1, containerSize.w - PAD * 2) / imageDims.w,
        Math.max(1, containerSize.h - PAD * 2) / imageDims.h
      );
      const targetBoxDim = Math.max(box.width, box.height, 40);
      const targetEffScale = Math.min(
        Math.min(containerSize.w, containerSize.h) * 0.38 / targetBoxDim,
        fitScale * MAX_ZOOM
      );
      const targetZoom = Math.min(MAX_ZOOM, Math.max(1.5, targetEffScale / fitScale));
      const newScale = fitScale * targetZoom;

      const newDisplayW = imageDims.w * newScale;
      const newDisplayH = imageDims.h * newScale;
      const baseOffsetX = (containerSize.w - newDisplayW) / 2;
      const baseOffsetY = (containerSize.h - newDisplayH) / 2;

      setZoom(targetZoom);
      setPan({
        x: containerSize.w / 2 - baseOffsetX - box.x * newScale,
        y: containerSize.h / 2 - baseOffsetY - box.y * newScale,
      });
    },
    [imageDims, containerSize]
  );

  const captureSnapshot = useCallback(
    async (targetBox?: BoundingBox | null): Promise<{ dataUrl: string; label: string } | null> => {
      if (!imageDims) return null;

      // Prefer native WSI backend crop for calibrated / high-res target box
      if (targetBox && wsiMeta) {
        const tl = boxCenterToTopLeft(targetBox);
        const pad = Math.max(32, Math.round(Math.max(tl.width, tl.height) * 0.6));
        const rx = Math.max(0, Math.round(tl.x - pad));
        const ry = Math.max(0, Math.round(tl.y - pad));
        const rw = Math.min(imageDims.w - rx, Math.max(64, Math.round(tl.width + pad * 2)));
        const rh = Math.min(imageDims.h - ry, Math.max(64, Math.round(tl.height + pad * 2)));
        try {
          const dataUrl = await invoke<string>("wsi_read_region", {
            slideId: wsiMeta.slide_id,
            level: 0,
            x: rx,
            y: ry,
            width: rw,
            height: rh,
          });
          return {
            dataUrl,
            label: `ROI: ${targetBox.class_name} (${(targetBox.confidence * 100).toFixed(0)}%)`,
          };
        } catch {
          // Fall through to canvas snapshot
        }
      }

      // Render active viewport (image + overlays) to compact JPEG snapshot
      const off = document.createElement("canvas");
      const maxEdge = 1024;
      const srcImg = previewImgRef.current;
      if (!srcImg) return null;

      if (targetBox) {
        const tl = boxCenterToTopLeft(targetBox);
        const pad = Math.max(40, Math.round(Math.max(tl.width, tl.height) * 0.6));
        const scalePrevX = srcImg.naturalWidth / imageDims.w;
        const scalePrevY = srcImg.naturalHeight / imageDims.h;
        const sx = Math.max(0, (tl.x - pad) * scalePrevX);
        const sy = Math.max(0, (tl.y - pad) * scalePrevY);
        const sw = Math.min(srcImg.naturalWidth - sx, Math.max(48, (tl.width + pad * 2) * scalePrevX));
        const sh = Math.min(srcImg.naturalHeight - sy, Math.max(48, (tl.height + pad * 2) * scalePrevY));
        const outScale = Math.min(1, maxEdge / Math.max(sw, sh));
        off.width = Math.max(1, Math.round(sw * outScale));
        off.height = Math.max(1, Math.round(sh * outScale));
        const ctx = off.getContext("2d");
        if (!ctx) return null;
        ctx.drawImage(srcImg, sx, sy, sw, sh, 0, 0, off.width, off.height);
        return {
          dataUrl: off.toDataURL("image/jpeg", 0.9),
          label: `ROI: ${targetBox.class_name} (${(targetBox.confidence * 100).toFixed(0)}%)`,
        };
      }

      if (containerSize.w > 0 && containerSize.h > 0 && layout) {
        const outScale = Math.min(1, maxEdge / Math.max(containerSize.w, containerSize.h));
        off.width = Math.max(1, Math.round(containerSize.w * outScale));
        off.height = Math.max(1, Math.round(containerSize.h * outScale));
        const ctx = off.getContext("2d");
        if (!ctx) return null;
        ctx.fillStyle = "#0b0f17";
        ctx.fillRect(0, 0, off.width, off.height);
        ctx.scale(outScale, outScale);
        ctx.drawImage(srcImg, layout.offsetX, layout.offsetY, layout.displayW, layout.displayH);
        return {
          dataUrl: off.toDataURL("image/jpeg", 0.88),
          label: `Viewport (${Math.round(zoom * 100)}%)`,
        };
      }

      return null;
    },
    [imageDims, wsiMeta, containerSize, layout, zoom]
  );

  useImperativeHandle(
    ref,
    () => ({
      zoomToBox,
      resetViewport,
      captureSnapshot,
    }),
    [zoomToBox, resetViewport, captureSnapshot]
  );

  const visibleDetections = useMemo(
    () => detections.filter((d) => !hiddenClasses.has(d.original_box.class_id)),
    [detections, hiddenClasses]
  );

  const applyPresetZoom = (preset: WsiZoomPreset) => {
    setShowZoomMenu(false);
    if (!imageDims || !layout) return;
    const cx = containerSize.w / 2;
    const cy = containerSize.h / 2;
    if (preset === "fit") {
      resetViewport();
      return;
    }
    if (preset === "1:1") {
      zoomAtPoint(1 / layout.fitScale, cx, cy);
      return;
    }
    const targetMag = preset === "10x" ? 10 : preset === "20x" ? 20 : preset === "40x" ? 40 : 100;
    const baseMag = wsiMeta?.magnification && wsiMeta.magnification > 0 ? wsiMeta.magnification : 40;
    const rel = targetMag / baseMag;
    zoomAtPoint((1 / layout.fitScale) * rel, cx, cy);
  };

  // Main render pass: base preview + sharp WSI tiles + exact detection boxes + spotlight mask
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || containerSize.w === 0 || containerSize.h === 0) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = containerSize.w * dpr;
    canvas.height = containerSize.h * dpr;
    canvas.style.width = `${containerSize.w}px`;
    canvas.style.height = `${containerSize.h}px`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, containerSize.w, containerSize.h);

    if (!layout || !imageDims || !previewImgRef.current || !previewReady) return;

    // 1. Base preview layer
    ctx.imageSmoothingEnabled = zoom < 4;
    ctx.drawImage(
      previewImgRef.current,
      layout.offsetX,
      layout.offsetY,
      layout.displayW,
      layout.displayH
    );

    // 2. High-res pyramidal tiles layer (when zoomed / pyramidal)
    if (wsiMeta && (zoom > 1.2 || wsiMeta.is_pyramidal)) {
      const levelIdx = activeTileLevelRef.current;
      const lvlInfo = wsiMeta.levels.find((l) => l.level === levelIdx);
      if (lvlInfo) {
        for (const req of visibleTileKeysRef.current) {
          const key = `${wsiMeta.slide_id}:${req.level}:${req.tile_x}:${req.tile_y}`;
          const tileImg = tileCacheRef.current.get(key);
          if (!tileImg) continue;
          const xL0 = req.tile_x * lvlInfo.tile_width * lvlInfo.downsample;
          const yL0 = req.tile_y * lvlInfo.tile_height * lvlInfo.downsample;
          const wL0 = Math.min(
            lvlInfo.tile_width * lvlInfo.downsample,
            Math.max(0, imageDims.w - xL0)
          );
          const hL0 = Math.min(
            lvlInfo.tile_height * lvlInfo.downsample,
            Math.max(0, imageDims.h - yL0)
          );
          if (wL0 <= 0 || hL0 <= 0) continue;

          ctx.drawImage(
            tileImg,
            layout.offsetX + xL0 * layout.effScale,
            layout.offsetY + yL0 * layout.effScale,
            wL0 * layout.effScale,
            hL0 * layout.effScale
          );
        }
      }
    }

    // 3. Bounding boxes layer (detect_objects_advanced original-pixel coords)
    if (showBoxes && visibleDetections.length > 0) {
      for (const det of visibleDetections) {
        const box = det.original_box;
        const tl = boxCenterToTopLeft(box);
        const sx = tl.x * layout.effScale + layout.offsetX;
        const sy = tl.y * layout.effScale + layout.offsetY;
        const sw = tl.width * layout.effScale;
        const sh = tl.height * layout.effScale;

        // Viewport frustum cull
        if (sx + sw < -20 || sy + sh < -20 || sx > containerSize.w + 20 || sy > containerSize.h + 20) {
          continue;
        }

        const isSelected = selectedDetection === det.index;
        const isHovered = hoveredIndex === det.index;
        const isFocused = focusMode && focusTarget === box;
        const color = getClassColor(box.class_id);

        ctx.save();
        if (focusMode && focusTarget && !isFocused) {
          ctx.globalAlpha = 0.14;
        }

        ctx.strokeStyle = isSelected || isFocused || isHovered ? color : `${color}CC`;
        ctx.lineWidth = isSelected || isFocused ? 2.4 : isHovered ? 2.0 : 1.3;
        ctx.strokeRect(sx, sy, sw, sh);

        if (isSelected || isFocused || isHovered) {
          ctx.fillStyle = `${color}26`;
          ctx.fillRect(sx, sy, sw, sh);
        }

        if (showLabels || isSelected || isHovered) {
          const badgeR = 8;
          const bx = sx + badgeR + 2;
          const by = sy > badgeR * 2 + 4 ? sy - badgeR - 3 : sy + badgeR + 3;

          ctx.beginPath();
          ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
          ctx.fillStyle = isSelected ? color : "#111827";
          ctx.fill();
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.2;
          ctx.stroke();

          ctx.fillStyle = isSelected ? "#0b0f17" : "#ffffff";
          ctx.font = "700 9px Inter, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(String(det.index), bx, by + 0.5);

          if (isHovered || isSelected) {
            const pill = `${det.label} ${(det.confidence * 100).toFixed(0)}%`;
            ctx.font = "600 10px Inter, sans-serif";
            const tw = ctx.measureText(pill).width + 10;
            const px = bx + badgeR + 4;
            const py = by - 9;
            ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
            ctx.beginPath();
            ctx.roundRect(px, py, tw, 18, 4);
            ctx.fill();
            ctx.strokeStyle = color;
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.fillStyle = "#f8fafc";
            ctx.textAlign = "left";
            ctx.fillText(pill, px + 5, py + 9.5);
          }
        }

        ctx.restore();
      }
    }

    // 4. Spotlight vignette focus mask
    if (focusMode && focusTarget) {
      const tl = boxCenterToTopLeft(focusTarget);
      const sx = tl.x * layout.effScale + layout.offsetX;
      const sy = tl.y * layout.effScale + layout.offsetY;
      const sw = tl.width * layout.effScale;
      const sh = tl.height * layout.effScale;
      const pad = 16;

      ctx.save();
      ctx.fillStyle = "rgba(0, 0, 0, 0.62)";
      ctx.beginPath();
      ctx.rect(0, 0, containerSize.w, containerSize.h);
      ctx.roundRect(sx - pad, sy - pad, sw + pad * 2, sh + pad * 2, 8);
      ctx.fill("evenodd");

      ctx.strokeStyle = "#32D5E8";
      ctx.lineWidth = 2.4;
      ctx.shadowColor = "#32D5E8";
      ctx.shadowBlur = 18;
      ctx.beginPath();
      ctx.roundRect(sx - pad, sy - pad, sw + pad * 2, sh + pad * 2, 8);
      ctx.stroke();
      ctx.restore();
    }
  }, [
    containerSize,
    layout,
    imageDims,
    previewReady,
    zoom,
    wsiMeta,
    tileTick,
    showBoxes,
    showLabels,
    visibleDetections,
    selectedDetection,
    hoveredIndex,
    focusMode,
    focusTarget,
  ]);

  // Minimap Navigator rendering when zoomed > 1.1x
  useEffect(() => {
    const mini = minimapRef.current;
    const srcImg = previewImgRef.current;
    if (!mini || !srcImg || !layout || !imageDims || zoom <= 1.1) return;

    const mw = 118;
    const mh = Math.max(48, Math.min(92, Math.round((mw * imageDims.h) / imageDims.w)));
    mini.width = mw;
    mini.height = mh;
    const ctx = mini.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, mw, mh);
    ctx.drawImage(srcImg, 0, 0, mw, mh);

    // Viewport rectangle inside normalized slide coords
    const vx = (-layout.offsetX / layout.displayW) * mw;
    const vy = (-layout.offsetY / layout.displayH) * mh;
    const vw = (containerSize.w / layout.displayW) * mw;
    const vh = (containerSize.h / layout.displayH) * mh;

    ctx.strokeStyle = "#32D5E8";
    ctx.lineWidth = 1.6;
    ctx.fillStyle = "rgba(50, 213, 232, 0.14)";
    ctx.fillRect(vx, vy, vw, vh);
    ctx.strokeRect(vx, vy, vw, vh);
  }, [zoom, layout, imageDims, containerSize, previewReady]);

  const hitTestDetection = useCallback(
    (clientX: number, clientY: number): DetectionInfo | null => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect || !layout) return null;
      const mx = clientX - rect.left;
      const my = clientY - rect.top;

      for (let i = visibleDetections.length - 1; i >= 0; i--) {
        const det = visibleDetections[i];
        const tl = boxCenterToTopLeft(det.original_box);
        const bx = tl.x * layout.effScale + layout.offsetX;
        const by = tl.y * layout.effScale + layout.offsetY;
        const bw = tl.width * layout.effScale;
        const bh = tl.height * layout.effScale;
        if (mx >= bx && mx <= bx + bw && my >= by && my <= by + bh) {
          return det;
        }
      }
      return null;
    },
    [layout, visibleDetections]
  );

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if (activeTool === "select") {
      const hit = hitTestDetection(e.clientX, e.clientY);
      onSelectDetection(hit ? hit.index : null);
      return;
    }
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
    };
    setIsPanning(true);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (rect && layout && imageDims) {
      const sx = (e.clientX - rect.left - layout.offsetX) / layout.effScale;
      const sy = (e.clientY - rect.top - layout.offsetY) / layout.effScale;
      if (sx >= 0 && sy >= 0 && sx <= imageDims.w && sy <= imageDims.h) {
        setCursorSlideCoords({ x: Math.round(sx), y: Math.round(sy) });
      } else {
        setCursorSlideCoords(null);
      }

      if (!dragRef.current.active) {
        const hit = showBoxes ? hitTestDetection(e.clientX, e.clientY) : null;
        setHoveredIndex(hit ? hit.index : null);
      }
    }

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragRef.current.moved = true;
      setPan({ x: dragRef.current.startPanX + dx, y: dragRef.current.startPanY + dy });
    }
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLDivElement>) => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    setIsPanning(false);
    if (!wasMoved && activeTool === "pan") {
      const hit = hitTestDetection(e.clientX, e.clientY);
      if (hit) onSelectDetection(hit.index);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!imageDims) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const factor = e.deltaY < 0 ? 1.16 : 1 / 1.16;
    zoomAtPoint(zoom * factor, e.clientX - rect.left, e.clientY - rect.top);
  };

  const scaleBar = layout
    ? computeScaleBar(
        layout.effScale,
        Boolean(imageInfo?.is_calibrated ?? wsiMeta?.is_calibrated),
        imageInfo?.mpp_x || wsiMeta?.mpp_x || 0
      )
    : null;

  const isCalibrated = Boolean(imageInfo?.is_calibrated ?? wsiMeta?.is_calibrated);
  const mppX = imageInfo?.mpp_x || wsiMeta?.mpp_x || 0;
  const activeDetObj =
    selectedDetection !== null ? detections.find((d) => d.index === selectedDetection) ?? null : null;

  return (
    <div className="aw-wsi">
      {/* Top bar */}
      <div className="aw-wsi-topbar">
        <span className="aw-badge aw-badge-purple">
          {imageInfo?.format || wsiMeta?.vendor_format || "SLIDE"}
        </span>
        <span
          style={{
            fontSize: "11px",
            fontFamily: "monospace",
            color: "var(--text-1)",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {selectedImage ? selectedImage.split("\\").pop()?.split("/").pop() : "No Slide Loaded"}
        </span>

        {imageDims && (
          <span className="aw-badge aw-badge-gray" style={{ fontSize: "10px" }}>
            {imageDims.w.toLocaleString()}×{imageDims.h.toLocaleString()} px
            {isCalibrated && mppX > 0 ? ` • ${mppX.toFixed(3)} µm/px` : ""}
          </span>
        )}

        <div style={{ flex: 1 }} />

        {selectedImage && onAskAiAboutRegion && (
          <button
            className="aw-header-pill"
            onClick={async () => {
              const snap = await captureSnapshot(activeDetObj?.original_box ?? null);
              if (snap) onAskAiAboutRegion(snap);
            }}
            title={
              activeDetObj
                ? `Attach ROI #${activeDetObj.index} crop to AI Pathologist`
                : "Attach current viewport to AI Pathologist"
            }
          >
            <Sparkles size={11} style={{ color: "var(--primary)" }} />
            <span>{activeDetObj ? `Inspect ROI #${activeDetObj.index}` : "Send View to AI"}</span>
          </button>
        )}

        {focusMode && (
          <span
            className="aw-badge aw-badge-blue"
            style={{ display: "flex", alignItems: "center", gap: "4px", cursor: "pointer" }}
            onClick={onToggleFocusMode}
            title="Click to exit Spotlight mode"
          >
            <Eye size={11} /> Spotlight
          </span>
        )}

        <Search size={13} style={{ color: "var(--text-3)" }} />

        {/* Magnification Dropdown */}
        <div className="aw-zoom-dropdown">
          <button className="aw-zoom-trigger" onClick={() => setShowZoomMenu((v) => !v)}>
            <span>{Math.round(zoom * 100)}%</span>
            <ChevronDown size={13} />
          </button>

          {showZoomMenu && (
            <div className="aw-zoom-menu aw-fade-in">
              {(["fit", "1:1", "10x", "20x", "40x", "100x"] as WsiZoomPreset[]).map((z) => (
                <div
                  key={z}
                  className="aw-zoom-item"
                  onClick={() => applyPresetZoom(z)}
                >
                  <span>{z.toUpperCase()}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Folder Slides Gallery Strip */}
      {folderImages.length > 0 && (
        <div className="aw-slides-strip">
          <div
            style={{
              fontSize: "10px",
              fontWeight: 700,
              color: "var(--text-3)",
              textTransform: "uppercase",
              flexShrink: 0,
            }}
          >
            Slides ({folderImages.length}):
          </div>
          {folderImages.map((img) => {
            const isCurrent = selectedImage === img.path;
            const thumbSrc = slideThumbs.get(img.path);
            return (
              <div
                key={img.path}
                className={`aw-slide-chip ${isCurrent ? "active" : ""}`}
                onClick={() => onSelectSlide(img.path)}
              >
                {thumbSrc ? (
                  <img src={thumbSrc} alt="" className="aw-slide-mini-thumb" />
                ) : (
                  <ImageIcon
                    size={14}
                    style={{ color: isCurrent ? "var(--primary)" : "var(--text-3)" }}
                  />
                )}
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: isCurrent ? 700 : 500,
                    color: "var(--text-1)",
                  }}
                >
                  {img.name}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Main Canvas Area */}
      <div
        className={`aw-wsi-canvas-area ${activeTool === "pan" ? "tool-pan" : "tool-select"} ${
          isPanning ? "panning" : ""
        }`}
        ref={containerRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          dragRef.current.active = false;
          setIsPanning(false);
          setHoveredIndex(null);
          setCursorSlideCoords(null);
        }}
        onWheel={handleWheel}
        onDoubleClick={(e) => {
          const rect = containerRef.current?.getBoundingClientRect();
          if (rect) zoomAtPoint(zoom * 1.8, e.clientX - rect.left, e.clientY - rect.top);
        }}
      >
        {/* Left Floating Tool Rail */}
        <div className="aw-wsi-toolbar" onMouseDown={(e) => e.stopPropagation()}>
          <button className="aw-tool-btn" onClick={onOpenFolderModal} title="Browse Workspace Folder">
            <FolderOpen size={15} />
          </button>
          <button
            className={`aw-tool-btn ${activeTool === "pan" ? "active" : ""}`}
            onClick={() => setActiveTool("pan")}
            title="Pan Tool (Drag)"
          >
            <Hand size={15} />
          </button>
          <button
            className={`aw-tool-btn ${activeTool === "select" ? "active" : ""}`}
            onClick={() => setActiveTool("select")}
            title="Inspect / Select ROI Tool"
          >
            <MousePointer2 size={15} />
          </button>
          <button
            className="aw-tool-btn"
            title="Zoom In"
            onClick={() => zoomAtPoint(zoom * 1.35, containerSize.w / 2, containerSize.h / 2)}
          >
            <ZoomIn size={15} />
          </button>
          <button
            className="aw-tool-btn"
            title="Zoom Out"
            onClick={() => zoomAtPoint(zoom / 1.35, containerSize.w / 2, containerSize.h / 2)}
          >
            <ZoomOut size={15} />
          </button>
          <button className="aw-tool-btn" title="Fit Slide to Screen" onClick={resetViewport}>
            <Target size={15} />
          </button>
          <button
            className={`aw-tool-btn ${showBoxes ? "toggle-active" : ""}`}
            title={showBoxes ? "Hide Detection Boxes" : "Show Detection Boxes"}
            onClick={() => setShowBoxes((v) => !v)}
          >
            {showBoxes ? <Eye size={15} /> : <EyeOff size={15} />}
          </button>
          <button
            className={`aw-tool-btn ${showLabels ? "toggle-active" : ""}`}
            title={showLabels ? "Hide Index Badges" : "Show Index Badges"}
            onClick={() => setShowLabels((v) => !v)}
          >
            <Tag size={14} />
          </button>
          <button
            className={`aw-tool-btn ${focusMode ? "toggle-active" : ""}`}
            title="Spotlight Selected ROI"
            disabled={selectedDetection === null}
            onClick={onToggleFocusMode}
          >
            <RefreshCw size={14} />
          </button>
        </div>

        {selectedImage ? (
          <>
            <canvas ref={canvasRef} className="aw-wsi-canvas aw-fade-in" />
            {isLoadingImage && (
              <div className="aw-wsi-loading">Decoding slide image...</div>
            )}
            {zoom > 1.1 && previewReady && (
              <div className="aw-wsi-minimap" onMouseDown={(e) => e.stopPropagation()}>
                <canvas ref={minimapRef} />
              </div>
            )}
          </>
        ) : (
          <div className="aw-wsi-empty">
            <ImageIcon size={36} style={{ opacity: 0.4 }} />
            <span style={{ fontSize: "12px" }}>
              No slide loaded. Choose a slide via Folder Scanner or Open Image.
            </span>
          </div>
        )}

        {/* Bottom Scalebar & Coords */}
        <div className="aw-wsi-bottombar">
          {scaleBar && (
            <div className="aw-wsi-scalebar" style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span
                style={{
                  display: "inline-block",
                  width: scaleBar.widthPx,
                  height: 3,
                  background: "var(--primary)",
                  borderRadius: 2,
                }}
              />
              <span>{scaleBar.label}</span>
            </div>
          )}
          <div className="aw-wsi-coords">
            {cursorSlideCoords
              ? isCalibrated && mppX > 0
                ? `X: ${Math.round(cursorSlideCoords.x * mppX).toLocaleString()} µm • Y: ${Math.round(
                    cursorSlideCoords.y * (imageInfo?.mpp_y || wsiMeta?.mpp_y || mppX)
                  ).toLocaleString()} µm`
                : `X: ${cursorSlideCoords.x.toLocaleString()} px • Y: ${cursorSlideCoords.y.toLocaleString()} px`
              : "Hover slide for coordinates"}
          </div>
        </div>
      </div>
    </div>
  );
});

export default WsiViewer;
