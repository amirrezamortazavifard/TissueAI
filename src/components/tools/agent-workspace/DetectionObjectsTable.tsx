import { useState, useMemo, useRef, useEffect } from "react";
import {
  Crosshair,
  Download,
  RotateCcw,
  Target,
  X,
  Move,
  Search,
  Eye,
  EyeOff,
  Sparkles,
} from "lucide-react";
import { DetectionInfo, getClassColor } from "./types";

interface DetectionObjectsTableProps {
  isOpen: boolean;
  onClose: () => void;
  detections: DetectionInfo[];
  selectedDetection: number | null;
  onSelectDetection: (index: number | null) => void;
  onJumpToDetection: (det: DetectionInfo) => void;
  onAskAiAboutRoi?: (det: DetectionInfo) => void;
  focusMode: boolean;
  onToggleFocusMode: () => void;
  hiddenClasses: Set<number>;
  onToggleClassVisibility: (classId: number) => void;
  confidenceThreshold: number;
  setConfidenceThreshold: (val: number) => void;
  nmsThreshold: number;
  setNmsThreshold: (val: number) => void;
  onExportCsv: () => void;
  onResetView: () => void;
  thumbnails: Map<number, string>;
}

type SortKey = "confidence" | "index" | "class" | "area";

export default function DetectionObjectsTable({
  isOpen,
  onClose,
  detections,
  selectedDetection,
  onSelectDetection,
  onJumpToDetection,
  onAskAiAboutRoi,
  focusMode,
  onToggleFocusMode,
  hiddenClasses,
  onToggleClassVisibility,
  confidenceThreshold,
  setConfidenceThreshold,
  nmsThreshold,
  setNmsThreshold,
  onExportCsv,
  onResetView,
  thumbnails,
}: DetectionObjectsTableProps) {
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("confidence");
  const [position, setPosition] = useState<{ x: number; y: number }>({ x: 80, y: 120 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const modalRef = useRef<HTMLDivElement>(null);

  const uniqueClasses = useMemo(() => {
    const map = new Map<number, { name: string; count: number }>();
    detections.forEach((d) => {
      const cid = d.original_box.class_id;
      const cur = map.get(cid) ?? { name: d.original_box.class_name, count: 0 };
      cur.count += 1;
      map.set(cid, cur);
    });
    return Array.from(map.entries());
  }, [detections]);

  const filteredDetections = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = detections.filter((d) => {
      if (hiddenClasses.has(d.original_box.class_id)) return false;
      if (q && !d.label.toLowerCase().includes(q) && !String(d.index).includes(q)) return false;
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === "index") return a.index - b.index;
      if (sortBy === "class") return a.label.localeCompare(b.label) || b.confidence - a.confidence;
      if (sortBy === "area") {
        const areaA = a.original_box.width * a.original_box.height;
        const areaB = b.original_box.width * b.original_box.height;
        return areaB - areaA;
      }
      return b.confidence - a.confidence;
    });
    return list;
  }, [detections, hiddenClasses, search, sortBy]);

  // Reliable window-level drag listeners so pointer never sticks outside modal bounds
  useEffect(() => {
    if (!isDragging) return;
    const handleWinMove = (e: MouseEvent) => {
      const w = modalRef.current?.offsetWidth ?? 700;
      const h = modalRef.current?.offsetHeight ?? 440;
      const maxX = Math.max(12, window.innerWidth - w - 12);
      const maxY = Math.max(12, window.innerHeight - h - 12);
      setPosition({
        x: Math.max(12, Math.min(maxX, e.clientX - dragStartRef.current.x)),
        y: Math.max(12, Math.min(maxY, e.clientY - dragStartRef.current.y)),
      });
    };
    const handleWinUp = () => setIsDragging(false);

    window.addEventListener("mousemove", handleWinMove);
    window.addEventListener("mouseup", handleWinUp);
    return () => {
      window.removeEventListener("mousemove", handleWinMove);
      window.removeEventListener("mouseup", handleWinUp);
    };
  }, [isDragging]);

  if (!isOpen) return null;

  const handleHeaderMouseDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("button")) return;
    setIsDragging(true);
    dragStartRef.current = {
      x: e.clientX - position.x,
      y: e.clientY - position.y,
    };
  };

  return (
    <div
      ref={modalRef}
      className="aw-draggable-modal aw-fade-in"
      style={{ left: position.x, top: position.y, width: 710, height: 460 }}
    >
      {/* Draggable Header bar */}
      <div className="aw-draggable-header" onMouseDown={handleHeaderMouseDown}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <Move size={14} style={{ color: "var(--text-3)" }} />
          <Target size={15} style={{ color: "var(--primary)" }} />
          <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--text-1)" }}>
            Detected Objects & ROIs ({filteredDetections.length}/{detections.length})
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <button
            className="aw-footer-btn"
            style={{ padding: "3px 8px", fontSize: "10px" }}
            onClick={onResetView}
            title="Reset filters & viewport"
          >
            <RotateCcw size={11} /> Reset View
          </button>
          <button className="aw-icon-btn" onClick={onClose} title="Close Modal">
            <X size={15} />
          </button>
        </div>
      </div>

      {/* Live Thresholds & Search Bar */}
      <div
        style={{
          padding: "8px 12px",
          borderBottom: "1px solid var(--border-2)",
          background: "var(--bg-2)",
          display: "flex",
          alignItems: "center",
          gap: "10px",
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "10px", color: "var(--text-2)" }}>
          <span>Conf:</span>
          <input
            type="range"
            min="10"
            max="95"
            value={confidenceThreshold}
            onChange={(e) => setConfidenceThreshold(Number(e.target.value))}
            className="aw-slider"
            style={{ width: 58 }}
          />
          <span style={{ fontWeight: 700, minWidth: 28 }}>{confidenceThreshold}%</span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "10px", color: "var(--text-2)" }}>
          <span>NMS:</span>
          <input
            type="range"
            min="10"
            max="90"
            value={nmsThreshold}
            onChange={(e) => setNmsThreshold(Number(e.target.value))}
            className="aw-slider"
            style={{ width: 52 }}
          />
          <span style={{ fontWeight: 700, minWidth: 28 }}>{nmsThreshold}%</span>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "5px",
            background: "var(--bg-3)",
            border: "1px solid var(--border-2)",
            borderRadius: "6px",
            padding: "2px 7px",
            flex: 1,
            minWidth: 110,
          }}
        >
          <Search size={11} style={{ color: "var(--text-3)" }} />
          <input
            type="text"
            placeholder="Filter ROI # or class..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{
              background: "transparent",
              border: "none",
              outline: "none",
              fontSize: "10px",
              color: "var(--text-1)",
              width: "100%",
            }}
          />
        </div>

        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as SortKey)}
          className="aw-select-box"
          title="Sort detections"
        >
          <option value="confidence">Sort: Conf</option>
          <option value="index">Sort: #Idx</option>
          <option value="class">Sort: Class</option>
          <option value="area">Sort: Area</option>
        </select>

        <button
          className={`aw-footer-btn ${focusMode ? "primary" : ""}`}
          style={{ padding: "3px 8px", fontSize: "10px" }}
          onClick={onToggleFocusMode}
          disabled={selectedDetection === null}
          title="Spotlight selected object"
        >
          <Crosshair size={12} /> Spotlight
        </button>

        <button
          className="aw-footer-btn primary"
          style={{ padding: "3px 8px", fontSize: "10px" }}
          onClick={onExportCsv}
          disabled={detections.length === 0}
          title="Export visible detections to CSV"
        >
          <Download size={12} /> CSV
        </button>
      </div>

      {/* Class Visibility Chips */}
      {uniqueClasses.length > 0 && (
        <div
          style={{
            padding: "6px 12px",
            borderBottom: "1px solid var(--border-2)",
            background: "var(--bg-1)",
            display: "flex",
            gap: "6px",
            overflowX: "auto",
            flexShrink: 0,
          }}
        >
          {uniqueClasses.map(([classId, meta]) => {
            const hidden = hiddenClasses.has(classId);
            const color = getClassColor(classId);
            return (
              <button
                key={classId}
                type="button"
                onClick={() => onToggleClassVisibility(classId)}
                className={`aw-header-pill ${hidden ? "" : "active"}`}
                style={{
                  fontSize: "10px",
                  padding: "2px 8px",
                  opacity: hidden ? 0.45 : 1,
                }}
                title={hidden ? `Show ${meta.name}` : `Hide ${meta.name}`}
              >
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: "50%",
                    background: color,
                    flexShrink: 0,
                  }}
                />
                <span>
                  {meta.name} ({meta.count})
                </span>
                {hidden ? <EyeOff size={10} /> : <Eye size={10} />}
              </button>
            );
          })}
        </div>
      )}

      {/* Table Body */}
      <div className="aw-det-table-body" style={{ flex: 1, padding: "8px" }}>
        {filteredDetections.length > 0 ? (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(305px, 1fr))",
              gap: "8px",
            }}
          >
            {filteredDetections.map((det) => {
              const isSelected = selectedDetection === det.index;
              const thumb = thumbnails.get(det.index);
              const box = det.original_box;
              const color = getClassColor(box.class_id);

              return (
                <div
                  key={det.index}
                  className={`aw-det-row-item ${isSelected ? "selected" : ""}`}
                  onClick={() => onSelectDetection(det.index)}
                  onDoubleClick={() => onJumpToDetection(det)}
                  title="Click to select, double-click to zoom"
                >
                  <div
                    className="aw-det-badge-idx"
                    style={{ borderColor: color, color: isSelected ? "var(--primary)" : "var(--text-1)" }}
                  >
                    {det.index}
                  </div>

                  {thumb ? (
                    <img src={thumb} alt="ROI" className="aw-det-thumb" />
                  ) : (
                    <div
                      className="aw-det-thumb"
                      style={{ display: "flex", alignItems: "center", justifyContent: "center" }}
                    >
                      <Target size={14} style={{ color }} />
                    </div>
                  )}

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                      <span
                        style={{
                          fontSize: "11px",
                          fontWeight: 700,
                          color: "var(--text-1)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {det.label}
                      </span>
                      <span className="aw-badge aw-badge-green">
                        {(det.confidence * 100).toFixed(1)}%
                      </span>
                    </div>

                    <div
                      style={{
                        fontSize: "9px",
                        color: "var(--text-3)",
                        marginTop: "3px",
                        fontFamily: "monospace",
                      }}
                    >
                      X:{Math.round(box.x)} Y:{Math.round(box.y)} • {Math.round(box.width)}×
                      {Math.round(box.height)}
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: "3px", flexShrink: 0 }}>
                    <button
                      className="aw-icon-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        onJumpToDetection(det);
                      }}
                      title="Zoom Viewport to ROI"
                    >
                      <Crosshair size={12} />
                    </button>
                    {onAskAiAboutRoi && (
                      <button
                        className="aw-icon-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAskAiAboutRoi(det);
                        }}
                        title="Send ROI Crop to AI Pathologist"
                      >
                        <Sparkles size={12} style={{ color: "var(--primary)" }} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              height: "100%",
              color: "var(--text-3)",
              fontSize: "11px",
            }}
          >
            {detections.length === 0
              ? "No objects detected yet. Load a slide and run detection."
              : "No matching objects for the active class or search filters."}
          </div>
        )}
      </div>
    </div>
  );
}
