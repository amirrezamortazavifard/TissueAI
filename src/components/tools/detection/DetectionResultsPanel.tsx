import { useState, useEffect, useRef, useMemo } from "react";
import {
  Download,
  Image as ImageIcon,
  Search,
  ZoomIn,
  Layers,
  ImageDown,
  FileCode2,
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
  onToggleClassVisibility: (classId: number) => void;
  onExportFormats: () => void;
  onExportHtmlReport: () => void;
  onExportAnnotatedPng: () => void;
  onSendToRois: () => void;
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
  box: BoundingBox;
  naturalW: number;
  naturalH: number;
}

function LazyRoiThumb({ imgElement, box, naturalW, naturalH }: LazyRoiThumbProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "120px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const thumbUrl = useMemo(() => {
    if (!isVisible || !imgElement) return "";
    return cropThumbnailFromImage(imgElement, box, naturalW, naturalH);
  }, [isVisible, imgElement, box, naturalW, naturalH]);

  return (
    <div
      ref={hostRef}
      className="w-10 h-10 rounded-lg overflow-hidden shrink-0 border border-white/[0.08] bg-[#101827] flex items-center justify-center"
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
  onToggleClassVisibility,
  onExportFormats,
  onExportHtmlReport,
  onExportAnnotatedPng,
  onSendToRois,
}: DetectionResultsPanelProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<DetectionSortKey>("confidence");
  const [loadedImgEl, setLoadedImgEl] = useState<HTMLImageElement | null>(null);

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

  return (
    <div className="w-[300px] shrink-0 glass-panel p-3 flex flex-col overflow-hidden animate-scale-in">
      <div className="flex items-center justify-between mb-2">
        <h2
          style={{ color: "var(--text-1)" }}
          className="text-[12px] font-bold tracking-wider uppercase"
        >
          Detection Results
        </h2>
        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full text-[#32D5E8] bg-[#32D5E8]/10 tabular-nums">
          {displayedDetections.length}/{detections.length}
        </span>
      </div>

      {/* Per-class summary pills */}
      {classBreakdown.length > 0 && (
        <div className="flex flex-wrap gap-1 mb-2.5 max-h-[64px] overflow-y-auto pr-0.5">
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

      {/* Scrollable results list */}
      <div className="flex-1 overflow-y-auto space-y-1 pr-1 min-h-0">
        {displayedDetections.map((det) => {
          const isSelected = selectedDetection === det.index;
          const color = getClassColor(det.original_box.class_id);
          const box = det.original_box;
          const physAreaUm2 =
            imageInfo?.is_calibrated && imageInfo.mpp_x > 0 && imageInfo.mpp_y > 0
              ? box.width * imageInfo.mpp_x * (box.height * imageInfo.mpp_y)
              : null;

          return (
            <div
              key={det.index}
              onClick={() => onSelectDetection(det)}
              className="group flex items-center gap-2 p-1.5 rounded-lg cursor-pointer transition-all duration-150"
              style={{
                background: isSelected ? `${color}18` : "transparent",
                border: `1px solid ${isSelected ? `${color}66` : "transparent"}`,
              }}
            >
              {imageInfo ? (
                <LazyRoiThumb
                  imgElement={loadedImgEl}
                  box={box}
                  naturalW={imageInfo.width}
                  naturalH={imageInfo.height}
                />
              ) : (
                <div className="w-10 h-10 rounded-lg border border-white/[0.08] bg-[#101827] flex items-center justify-center shrink-0">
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

              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onZoomToDetection(det);
                }}
                className="opacity-0 group-hover:opacity-100 p-1 rounded-md hover:bg-white/10 transition-opacity"
                style={{
                  opacity: isSelected ? 1 : undefined,
                  color: "var(--text-2)",
                }}
                title="Zoom to Object"
              >
                <ZoomIn size={12} />
              </button>
            </div>
          );
        })}

        {displayedDetections.length === 0 && (
          <div className="text-center py-8 text-[10px]" style={{ color: "var(--text-4)" }}>
            No detections match the current filters.
          </div>
        )}
      </div>

      {/* Export & Integration Footer */}
      <div className="mt-2.5 pt-2.5 space-y-1.5" style={{ borderTop: "1px solid var(--border-2)" }}>
        <div className="flex gap-1.5">
          <select
            value={exportFormat}
            onChange={(e) => onChangeExportFormat(e.target.value as DetectionExportFormat)}
            className="glass-input text-[10px] py-1.5 px-2 w-[88px]"
          >
            <option value="csv">CSV</option>
            <option value="json">JSON</option>
            <option value="coco">COCO</option>
            <option value="yolo">YOLO</option>
            <option value="geojson">GeoJSON</option>
            <option value="html">HTML Report</option>
          </select>
          <button
            onClick={onExportFormats}
            disabled={visibleDetections.length === 0 || isExporting}
            className="btn-glass flex-1 flex items-center justify-center gap-1.5 text-[10px] font-semibold py-1.5"
          >
            <Download size={12} /> Export {exportFormat.toUpperCase()}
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
