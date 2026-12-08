import { useState, useMemo, useEffect, useRef } from "react";
import { Download, FileCode2, Layers, Search, Trash2, X, ZoomIn } from "lucide-react";
import {
  SegAnalysisResponse,
  SegExportFormat,
  SegSortKey,
  ThresholdResultItem,
} from "./types";

interface SegmentationResultsPanelProps {
  analysis: SegAnalysisResponse | null;
  highlightLabel: number | null;
  exportFormat: SegExportFormat;
  isExporting: boolean;
  isSendingRois: boolean;
  onChangeExportFormat: (fmt: SegExportFormat) => void;
  onSelectObject: (item: ThresholdResultItem) => void;
  onZoomToObject: (item: ThresholdResultItem) => void;
  onRemoveObject: (label: number) => void;
  onExport: () => void;
  onExportHtml?: () => void;
  onSendToRois: () => void;
}

export default function SegmentationResultsPanel({
  analysis,
  highlightLabel,
  exportFormat,
  isExporting,
  isSendingRois,
  onChangeExportFormat,
  onSelectObject,
  onZoomToObject,
  onRemoveObject,
  onExport,
  onExportHtml,
  onSendToRois,
}: SegmentationResultsPanelProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [sortKey, setSortKey] = useState<SegSortKey>("area");
  const [minCircularity, setMinCircularity] = useState(0);
  const [displayLimit, setDisplayLimit] = useState(150);
  const rowRefs = useRef<Record<number, HTMLDivElement | null>>({});

  const results = analysis?.results || [];

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = results.filter((r) => {
      if (r.circularity < minCircularity) return false;
      if (q && !String(r.display_index).includes(q) && !`#${r.display_index}`.includes(q)) {
        return false;
      }
      return true;
    });

    list.sort((a, b) => {
      switch (sortKey) {
        case "area":
          return b.area - a.area;
        case "index":
          return a.display_index - b.display_index;
        case "circularity":
          return b.circularity - a.circularity;
        case "perimeter":
          return b.perimeter - a.perimeter;
      }
    });
    return list;
  }, [results, searchQuery, sortKey, minCircularity]);

  useEffect(() => {
    setDisplayLimit(150);
  }, [results, searchQuery, sortKey, minCircularity]);

  useEffect(() => {
    if (highlightLabel == null) return;
    const idx = filtered.findIndex((item) => item.label === highlightLabel);
    if (idx >= displayLimit) {
      setDisplayLimit(idx + 50);
    }
    const timer = window.setTimeout(() => {
      const el = rowRefs.current[highlightLabel];
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }, 30);
    return () => window.clearTimeout(timer);
  }, [highlightLabel, filtered, displayLimit]);

  const visibleItems = useMemo(() => filtered.slice(0, displayLimit), [filtered, displayLimit]);

  if (!analysis) return null;

  const unitLabel = analysis.unit_name === "um" ? "µm²" : analysis.unit_name === "px" ? "px²" : `${analysis.unit_name}²`;

  return (
    <div className="w-[300px] shrink-0 h-full min-h-0 glass-panel p-3 flex flex-col overflow-hidden animate-scale-in">
      <div className="flex items-center justify-between mb-2">
        <h2
          style={{ color: "var(--text-1)" }}
          className="text-[12px] font-bold tracking-wider uppercase"
        >
          Segmented Objects
        </h2>
        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full text-[#32D5E8] bg-[#32D5E8]/12 tabular-nums">
          {filtered.length}/{results.length}
        </span>
      </div>

      {/* Summary metrics cards */}
      <div className="grid grid-cols-2 gap-1.5 mb-2.5">
        <div
          className="p-2 rounded-lg"
          style={{ background: "var(--bg-2)", border: "1px solid var(--border-1)" }}
        >
          <span className="text-[8.5px] uppercase block" style={{ color: "var(--text-4)" }}>
            Area Fraction
          </span>
          <span className="text-[12px] font-bold text-[#32D5E8] tabular-nums">
            {analysis.area_fraction_pct.toFixed(2)}%
          </span>
        </div>
        <div
          className="p-2 rounded-lg"
          style={{ background: "var(--bg-2)", border: "1px solid var(--border-1)" }}
        >
          <span className="text-[8.5px] uppercase block" style={{ color: "var(--text-4)" }}>
            Total Area
          </span>
          <span className="text-[11px] font-bold tabular-nums" style={{ color: "var(--text-1)" }}>
            {analysis.total_area_calibrated.toFixed(1)} {unitLabel}
          </span>
        </div>
      </div>

      {/* Search, Sort & Circularity filter */}
      <div className="space-y-1.5 mb-2">
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Search
              size={11}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: "var(--text-4)" }}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter #ID..."
              style={{ paddingLeft: 26, paddingRight: searchQuery ? 24 : 10, minWidth: 0 }}
              className="glass-input w-full py-1 text-[10px]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded hover:bg-[var(--bg-2)]"
                style={{ color: "var(--text-4)" }}
                title="Clear Filter"
              >
                <X size={10} />
              </button>
            )}
          </div>
          <select
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as SegSortKey)}
            style={{ width: 92, flexShrink: 0, padding: "5px 24px 5px 8px" }}
            className="glass-input text-[10px]"
          >
            <option value="area">Area ↓</option>
            <option value="index">ID ↑</option>
            <option value="circularity">Circ ↓</option>
            <option value="perimeter">Perim ↓</option>
          </select>
        </div>

        <div className="flex items-center justify-between gap-2 px-1">
          <span className="text-[9px]" style={{ color: "var(--text-4)" }}>
            Min Circularity
          </span>
          <input
            type="range"
            min={0}
            max={95}
            value={Math.round(minCircularity * 100)}
            onChange={(e) => setMinCircularity(Number(e.target.value) / 100)}
            className="flex-1"
          />
          <span className="text-[9.5px] font-semibold text-[#32D5E8] w-8 text-right tabular-nums">
            {minCircularity.toFixed(2)}
          </span>
        </div>
      </div>

      {/* Objects List */}
      <div className="flex-1 overflow-y-auto custom-scrollbar space-y-1 pr-1 min-h-0">
        {visibleItems.map((item) => {
          const isSelected = highlightLabel === item.label;
          return (
            <div
              key={`${item.label}-${item.display_index}`}
              ref={(el) => {
                rowRefs.current[item.label] = el;
              }}
              onClick={() => onSelectObject(item)}
              className="group flex items-center gap-2 p-2 rounded-lg cursor-pointer transition-all"
              style={{
                background: isSelected ? "rgba(50, 213, 232, 0.14)" : "var(--bg-1)",
                border: `1px solid ${isSelected ? "rgba(50, 213, 232, 0.45)" : "transparent"}`,
              }}
            >
              <span
                className="text-[9.5px] font-bold px-1.5 py-0.5 rounded tabular-nums"
                style={{
                  background: isSelected ? "#32D5E8" : "rgba(50, 213, 232, 0.14)",
                  color: isSelected ? "#080D18" : "#32D5E8",
                }}
              >
                #{item.display_index}
              </span>

              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between">
                  <span
                    className="text-[10.5px] font-semibold truncate tabular-nums"
                    style={{ color: "var(--text-1)" }}
                  >
                    {item.calculated_area_with_unit}
                  </span>
                  <span className="text-[9px] tabular-nums" style={{ color: "var(--text-4)" }}>
                    Circ: {item.circularity.toFixed(2)}
                  </span>
                </div>
                <div className="flex items-center gap-2 mt-0.5 text-[9px] tabular-nums" style={{ color: "var(--text-5)" }}>
                  <span>{Math.round(item.area)} px²</span>
                  <span>•</span>
                  <span>P: {item.perimeter.toFixed(0)}</span>
                  <span>•</span>
                  <span>{item.bounding_width}×{item.bounding_height}</span>
                </div>
              </div>

              <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity" style={{ opacity: isSelected ? 1 : undefined }}>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onZoomToObject(item);
                  }}
                  className="p-1 rounded hover:bg-[var(--bg-2)]"
                  style={{ color: "var(--text-2)" }}
                  title="Zoom to Object"
                >
                  <ZoomIn size={11} />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveObject(item.label);
                  }}
                  className="p-1 rounded hover:bg-red-500/20"
                  style={{ color: "#F16B75" }}
                  title="Remove Object from Mask"
                >
                  <Trash2 size={11} />
                </button>
              </div>
            </div>
          );
        })}

        {filtered.length > displayLimit && (
          <button
            type="button"
            onClick={() => setDisplayLimit((prev) => prev + 200)}
            className="w-full py-1.5 rounded-lg text-[10px] font-semibold transition-all hover:bg-[var(--bg-2)]"
            style={{
              background: "var(--bg-1)",
              color: "#32D5E8",
              border: "1px solid var(--border-1)",
            }}
          >
            Show {Math.min(200, filtered.length - displayLimit)} more ({filtered.length - displayLimit} remaining)
          </button>
        )}

        {filtered.length === 0 && (
          <div className="text-center py-8 text-[10px]" style={{ color: "var(--text-4)" }}>
            No segmented objects match the current filter.
          </div>
        )}
      </div>

      {/* Footer Export & ROI Integration */}
      <div className="mt-2.5 pt-2.5 space-y-1.5" style={{ borderTop: "1px solid var(--border-2)" }}>
        <div className="flex gap-1.5">
          <select
            value={exportFormat}
            onChange={(e) => onChangeExportFormat(e.target.value as SegExportFormat)}
            style={{ width: 108, flexShrink: 0, padding: "6px 24px 6px 8px" }}
            className="glass-input text-[10px]"
          >
            <option value="csv">CSV</option>
            <option value="json">JSON</option>
            <option value="geojson">GeoJSON</option>
            <option value="html">HTML Report</option>
            <option value="overlay_png">Overlay PNG</option>
            <option value="binary_mask_png">Binary Mask</option>
            <option value="labeled_mask_png">Labeled 16-bit</option>
          </select>
          <button
            onClick={onExport}
            disabled={(exportFormat !== "html" && results.length === 0) || isExporting}
            className="btn-glass flex-1 flex items-center justify-center gap-1.5 text-[10px] font-semibold py-1.5"
          >
            <Download size={12} /> Export
          </button>
        </div>

        {onExportHtml && (
          <button
            onClick={onExportHtml}
            disabled={isExporting}
            className="btn-accent w-full flex items-center justify-center gap-1.5 text-[10px] font-semibold py-1.5"
          >
            <FileCode2 size={12} /> Interactive HTML Report
          </button>
        )}

        <button
          onClick={onSendToRois}
          disabled={results.length === 0 || isSendingRois}
          className="btn-glass w-full flex items-center justify-center gap-1.5 text-[10px] font-semibold py-1.5"
        >
          <Layers size={12} /> Send {results.length} Objects to ROI Manager
        </button>
      </div>
    </div>
  );
}
