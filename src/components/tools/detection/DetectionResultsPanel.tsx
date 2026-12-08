import { useState, useEffect, useRef, useMemo } from "react";
import {
  Download,
  Image as ImageIcon,
  Search,
  ZoomIn,
  Layers,
  ImageDown,
  FileCode2,
  X,
  PanelRightClose,
} from "lucide-react";
import {
  BoundingBox,
  DetectionExportFormat,
  DetectionImageInfo,
  DetectionInfo,
  DetectionSortKey,
  boxCenterToTopLeft,
  getClassColor,
} from "./types";

interface DetectionResultsPanelProps {
  imageInfo: DetectionImageInfo | null;
  detections: DetectionInfo[];
  visibleDetections: DetectionInfo[];
  selectedDetection: number | null;
  hiddenClasses: Set<number>;
  exportFormat: DetectionExportFormat;
  isExporting: boolean;
  isSendingRois: boolean;
  onChangeExportFormat: (fmt: DetectionExportFormat) => void;
  onSelectDetection: (det: DetectionInfo) => void;
  onZoomToDetection: (det: DetectionInfo) => void;
  onRemoveDetection?: (det: DetectionInfo) => void;
  onToggleClassVisibility: (classId: number) => void;
  onShowAllClasses?: () => void;
  onCollapse?: () => void;
  onExportFormats: () => void;
  onExportHtmlReport: () => void;
  onExportAnnotatedPng: () => void;
  onSendToRois: () => void;
}

const ROW_HEIGHT = 56;
const OVERSCAN_ROWS = 6;
const THUMB_CACHE_LIMIT = 300;

function getBoxStableKey(box: BoundingBox): string {
  return `${Math.round(box.x * 10)}_${Math.round(box.y * 10)}_${Math.round(box.width * 10)}_${box.class_id}`;
}

function cropThumbnailFromImage(
  imgEl: HTMLImageElement,
  box: BoundingBox,
  naturalW: number,
  naturalH: number
): string {
  if (!imgEl.complete || imgEl.naturalWidth === 0 || naturalW <= 0 || naturalH <= 0) {
    return "";
  }

  // Note: preview image might be downscaled relative to true naturalW/naturalH
  const previewScaleX = imgEl.naturalWidth / naturalW;
  const previewScaleY = imgEl.naturalHeight / naturalH;

  const rect = boxCenterToTopLeft(box);
  const padX = rect.width * 0.15;
  const padY = rect.height * 0.15;

  const sx = Math.max(0, (rect.x - padX) * previewScaleX);
  const sy = Math.max(0, (rect.y - padY) * previewScaleY);
  const sw = Math.min(imgEl.naturalWidth - sx, (rect.width + padX * 2) * previewScaleX);
  const sh = Math.min(imgEl.naturalHeight - sy, (rect.height + padY * 2) * previewScaleY);

  if (sw <= 1 || sh <= 1) return "";

  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const scale = Math.min(size / sw, size / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  const dx = (size - dw) / 2;
  const dy = (size - dh) / 2;

  ctx.drawImage(imgEl, sx, sy, sw, sh, dx, dy, dw, dh);
  return canvas.toDataURL("image/jpeg", 0.84);
}

interface LazyRoiThumbProps {
  imgElement: HTMLImageElement | null;
  thumbCache: Map<string, string>;
  cacheKey: string;
  box: BoundingBox;
  naturalW: number;
  naturalH: number;
}

function LazyRoiThumb({
  imgElement,
  thumbCache,
  cacheKey,
  box,
  naturalW,
  naturalH,
}: LazyRoiThumbProps) {
  const thumbUrl = useMemo(() => {
    if (!imgElement) return "";
    const existing = thumbCache.get(cacheKey);
    if (existing) return existing;
    const generated = cropThumbnailFromImage(imgElement, box, naturalW, naturalH);
    if (generated) {
      if (thumbCache.size >= THUMB_CACHE_LIMIT) {
        const oldestKey = thumbCache.keys().next().value;
        if (oldestKey !== undefined) thumbCache.delete(oldestKey);
      }
      thumbCache.set(cacheKey, generated);
    }
    return generated;
  }, [imgElement, thumbCache, cacheKey, box, naturalW, naturalH]);

  return (
    <div
      className="w-10 h-10 rounded-lg overflow-hidden shrink-0 flex items-center justify-center"
      style={{ background: "var(--bg-2)", border: "1px solid var(--border-2)" }}
    >
      {thumbUrl ? (
        <img src={thumbUrl} alt="" className="w-full h-full object-cover" />
      ) : (
        <ImageIcon size={12} style={{ color: "var(--text-5)" }} />
      )}
    </div>
  );
}

export default function DetectionResultsPanel({
  imageInfo,
  detections,
  visibleDetections,
  selectedDetection,
  hiddenClasses,
  exportFormat,
  isExporting,
  isSendingRois,
  onChangeExportFormat,
  onSelectDetection,
  onZoomToDetection,
  onRemoveDetection,
  onToggleClassVisibility,
  onShowAllClasses,
  onCollapse,
  onExportFormats,
  onExportHtmlReport,
  onExportAnnotatedPng,
  onSendToRois,
}: DetectionResultsPanelProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<DetectionSortKey>("confidence");
  const [loadedImgEl, setLoadedImgEl] = useState<HTMLImageElement | null>(null);
  const thumbCacheRef = useRef<Map<string, string>>(new Map());
  const listViewportRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [listHeight, setListHeight] = useState(400);

  // Ensure invalid format (like legacy session "html") falls back cleanly
  useEffect(() => {
    if (exportFormat === "html") {
      onChangeExportFormat("csv");
    }
  }, [exportFormat, onChangeExportFormat]);

  // Track list container height for windowed virtualization
  useEffect(() => {
    const el = listViewportRef.current;
    if (!el) return;
    const updateHeight = () => setListHeight(el.clientHeight || 400);
    updateHeight();
    const ro = new ResizeObserver(updateHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Clear cached JPEG thumbnails whenever slide changes
  useEffect(() => {
    thumbCacheRef.current.clear();
  }, [imageInfo?.file_path, imageInfo?.preview_data_url]);

  // Decode preview URL once in a single shared HTMLImageElement for fast lazy thumbnails
  useEffect(() => {
    if (!imageInfo?.preview_data_url) {
      setLoadedImgEl(null);
      return;
    }
    let active = true;
    const img = new window.Image();
    img.onload = () => {
      if (active) setLoadedImgEl(img);
    };
    img.src = imageInfo.preview_data_url;
    return () => {
      active = false;
    };
  }, [imageInfo?.preview_data_url]);

  const classBreakdown = useMemo(() => {
    const map = new Map<number, { name: string; count: number }>();
    for (const d of detections) {
      const existing = map.get(d.original_box.class_id);
      if (existing) existing.count += 1;
      else map.set(d.original_box.class_id, { name: d.label, count: 1 });
    }
    return Array.from(map.entries()).sort((a, b) => b[1].count - a[1].count);
  }, [detections]);

  const displayedDetections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? visibleDetections.filter(
          (d) =>
            d.label.toLowerCase().includes(q) ||
            String(d.index).includes(q) ||
            `#${d.index}`.includes(q)
        )
      : [...visibleDetections];

    filtered.sort((a, b) => {
      switch (sortBy) {
        case "confidence":
          return b.confidence - a.confidence;
        case "index":
          return a.index - b.index;
        case "class":
          return a.label.localeCompare(b.label) || b.confidence - a.confidence;
        case "area":
          return (
            b.original_box.width * b.original_box.height -
            a.original_box.width * a.original_box.height
          );
      }
    });
    return filtered;
  }, [visibleDetections, searchQuery, sortBy]);

  // Auto-scroll virtual list to keep keyboard-selected detection visible
  useEffect(() => {
    if (selectedDetection === null || !listViewportRef.current) return;
    const idx = displayedDetections.findIndex((d) => d.index === selectedDetection);
    if (idx < 0) return;
    const el = listViewportRef.current;
    const top = idx * ROW_HEIGHT;
    const bottom = top + ROW_HEIGHT;
    if (top < el.scrollTop) {
      el.scrollTop = top;
    } else if (bottom > el.scrollTop + el.clientHeight) {
      el.scrollTop = bottom - el.clientHeight;
    }
  }, [selectedDetection, displayedDetections]);

  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN_ROWS);
  const visibleCount = Math.ceil(listHeight / ROW_HEIGHT) + OVERSCAN_ROWS * 2;
  const endIndex = Math.min(displayedDetections.length, startIndex + visibleCount);
  const windowedDetections = displayedDetections.slice(startIndex, endIndex);
  const totalListHeight = displayedDetections.length * ROW_HEIGHT;

  return (
    <div className="w-[300px] shrink-0 glass-panel p-3 flex flex-col overflow-hidden animate-scale-in">
      <div className="flex items-center justify-between mb-2 gap-1.5">
        <h2
          style={{ color: "var(--text-1)" }}
          className="text-[12px] font-bold tracking-wider uppercase truncate"
        >
          Detection Results
        </h2>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full text-[#32D5E8] bg-[#32D5E8]/10 tabular-nums">
            {displayedDetections.length}/{detections.length}
          </span>
          {onCollapse && (
            <button
              onClick={onCollapse}
              className="p-1 rounded-lg transition-colors"
              style={{ color: "var(--text-3)", background: "var(--bg-2)" }}
              title="Collapse Results Panel"
            >
              <PanelRightClose size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Per-class filter & summary pills */}
      {classBreakdown.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 mb-2.5 max-h-[68px] overflow-y-auto pr-0.5">
          {hiddenClasses.size > 0 && onShowAllClasses && (
            <button
              onClick={onShowAllClasses}
              className="px-1.5 py-0.5 rounded-md text-[9px] font-bold transition-all"
              style={{
                background: "rgba(50, 213, 232, 0.14)",
                color: "#32D5E8",
                border: "1px solid rgba(50, 213, 232, 0.35)",
              }}
              title="Show all classes"
            >
              All
            </button>
          )}
          {classBreakdown.map(([cid, info]) => {
            const color = getClassColor(cid);
            const isHidden = hiddenClasses.has(cid);
            return (
              <button
                key={cid}
                onClick={() => onToggleClassVisibility(cid)}
                title={isHidden ? `Show ${info.name}` : `Hide ${info.name}`}
                className="flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-semibold transition-all"
                style={{
                  background: isHidden ? "transparent" : `${color}18`,
                  border: `1px solid ${isHidden ? "var(--border-1)" : `${color}55`}`,
                  color: isHidden ? "var(--text-5)" : "var(--text-1)",
                  opacity: isHidden ? 0.6 : 1,
                }}
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: color }} />
                <span className="truncate max-w-[90px]">{info.name}</span>
                <span className="opacity-70 tabular-nums">({info.count})</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Search & Sort Controls */}
      <div className="flex items-center gap-1.5 mb-2">
        <div className="relative flex-1">
          <Search
            size={11}
            className="absolute left-2 top-1/2 -translate-y-1/2"
            style={{ color: "var(--text-4)" }}
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter class or #ID..."
            className="glass-input w-full pl-6 pr-2 py-1 text-[10px]"
          />
        </div>
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as DetectionSortKey)}
          className="glass-input text-[10px] py-1 px-1.5 w-[86px]"
          title="Sort detections"
        >
          <option value="confidence">Conf ↓</option>
          <option value="index">ID ↑</option>
          <option value="class">Class A-Z</option>
          <option value="area">Area ↓</option>
        </select>
      </div>

      {/* Windowed virtualized results list */}
      <div
        ref={listViewportRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        className="flex-1 overflow-y-auto pr-1 min-h-0 relative"
      >
        {displayedDetections.length > 0 ? (
          <div style={{ height: `${totalListHeight}px`, position: "relative" }}>
            <div
              style={{
                transform: `translateY(${startIndex * ROW_HEIGHT}px)`,
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
              }}
            >
              {windowedDetections.map((det) => {
                const isSelected = selectedDetection === det.index;
                const color = getClassColor(det.original_box.class_id);
                const box = det.original_box;
                const stableKey = getBoxStableKey(box);
                const physAreaUm2 =
                  imageInfo?.is_calibrated && imageInfo.mpp_x > 0 && imageInfo.mpp_y > 0
                    ? box.width * imageInfo.mpp_x * (box.height * imageInfo.mpp_y)
                    : null;

                return (
                  <div
                    key={stableKey}
                    onClick={() => onSelectDetection(det)}
                    style={{
                      height: `${ROW_HEIGHT - 4}px`,
                      marginBottom: "4px",
                      background: isSelected ? `${color}18` : "transparent",
                      border: `1px solid ${isSelected ? `${color}66` : "transparent"}`,
                    }}
                    className="group flex items-center gap-2 px-1.5 rounded-lg cursor-pointer transition-colors duration-150"
                  >
                    {imageInfo ? (
                      <LazyRoiThumb
                        imgElement={loadedImgEl}
                        thumbCache={thumbCacheRef.current}
                        cacheKey={stableKey}
                        box={box}
                        naturalW={imageInfo.width}
                        naturalH={imageInfo.height}
                      />
                    ) : (
                      <div
                        className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
                        style={{ background: "var(--bg-2)", border: "1px solid var(--border-2)" }}
                      >
                        <ImageIcon size={12} style={{ color: "var(--text-5)" }} />
                      </div>
                    )}

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="text-[9px] font-bold px-1 py-0.2 rounded"
                          style={{ background: `${color}22`, color }}
                        >
                          #{det.index}
                        </span>
                        <span
                          className="text-[10px] font-semibold truncate"
                          style={{ color: "var(--text-1)" }}
                        >
                          {det.label}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 tabular-nums">
                        <span className="text-[9px] font-bold" style={{ color }}>
                          {(det.confidence * 100).toFixed(1)}%
                        </span>
                        <span className="text-[9px]" style={{ color: "var(--text-4)" }}>
                          {Math.round(box.width)}×{Math.round(box.height)} px
                        </span>
                        {physAreaUm2 !== null && (
                          <span className="text-[8.5px]" style={{ color: "var(--text-5)" }}>
                            {physAreaUm2.toFixed(0)} µm²
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onZoomToDetection(det);
                        }}
                        className="opacity-0 group-hover:opacity-100 p-1 rounded-md transition-opacity"
                        style={{
                          opacity: isSelected ? 1 : undefined,
                          color: "var(--text-2)",
                        }}
                        title="Zoom to Object"
                      >
                        <ZoomIn size={12} />
                      </button>
                      {onRemoveDetection && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveDetection(det);
                          }}
                          className="opacity-0 group-hover:opacity-100 p-1 rounded-md transition-opacity text-rose-400/75 hover:text-rose-400"
                          title="Dismiss Detection (Delete)"
                        >
                          <X size={11} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="text-center py-8 text-[10px]" style={{ color: "var(--text-4)" }}>
            No detections match the current filters.
          </div>
        )}
      </div>

      {/* Export & Integration Footer */}
      <div className="mt-2.5 pt-2.5 space-y-1.5" style={{ borderTop: "1px solid var(--border-2)" }}>
        <div className="flex gap-1.5">
          <select
            value={exportFormat === "html" ? "csv" : exportFormat}
            onChange={(e) => onChangeExportFormat(e.target.value as DetectionExportFormat)}
            className="glass-input text-[10px] py-1.5 px-2 w-[88px]"
          >
            <option value="csv">CSV</option>
            <option value="json">JSON</option>
            <option value="coco">COCO</option>
            <option value="yolo">YOLO</option>
            <option value="geojson">GeoJSON</option>
          </select>
          <button
            onClick={onExportFormats}
            disabled={visibleDetections.length === 0 || isExporting}
            className="btn-glass flex-1 flex items-center justify-center gap-1.5 text-[10px] font-semibold py-1.5"
          >
            <Download size={12} /> Export {(exportFormat === "html" ? "CSV" : exportFormat.toUpperCase())}
          </button>
        </div>

        <button
          onClick={onExportHtmlReport}
          disabled={visibleDetections.length === 0 || isExporting}
          className="btn-glass w-full flex items-center justify-center gap-1.5 text-[10px] font-semibold py-1.5 text-[#32D5E8] border-[#32D5E8]/30 hover:bg-[#32D5E8]/10 disabled:opacity-40"
          title="Export self-contained interactive HTML report with charts, zoom viewport & live filters"
        >
          <FileCode2 size={12} /> Interactive HTML Report
        </button>

        <div className="flex gap-1.5">
          <button
            onClick={onExportAnnotatedPng}
            disabled={visibleDetections.length === 0 || isExporting}
            className="btn-glass flex-1 flex items-center justify-center gap-1 text-[10px] font-semibold py-1.5"
            title="Save PNG with rendered bounding boxes"
          >
            <ImageDown size={12} /> Annotated PNG
          </button>
          <button
            onClick={onSendToRois}
            disabled={visibleDetections.length === 0 || isSendingRois}
            className="btn-glass flex-1 flex items-center justify-center gap-1 text-[10px] font-semibold py-1.5"
            title="Push visible detections into TissueAI ROI Manager"
          >
            <Layers size={12} /> Send to ROIs
          </button>
        </div>
      </div>
    </div>
  );
}
