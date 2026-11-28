import { Download, ImageDown, Layers, ZoomIn } from "lucide-react";
import {
  ColorDeconvChannelSummary,
  ColorObjectCountResponse,
  ColorObjectSummary,
  ColorReportFormat,
} from "./types";

interface ColorResultsPanelProps {
  deconvChannels: ColorDeconvChannelSummary[];
  activeChannel: number;
  objectResult: ColorObjectCountResponse | null;
  selectedObjectId: number | null;
  quantResults: { pixel_count: number; percentage: number } | null;
  reportFormat: ColorReportFormat;
  isExporting: boolean;
  isSendingRois: boolean;
  hasColors: boolean;
  onSelectChannel: (index: number) => void;
  onSelectObject: (obj: ColorObjectSummary) => void;
  onZoomToObject: (obj: ColorObjectSummary) => void;
  onChangeReportFormat: (fmt: ColorReportFormat) => void;
  onExportReport: () => void;
  onExportPng: () => void;
  onSendToRois: () => void;
}

export default function ColorResultsPanel({
  deconvChannels,
  activeChannel,
  objectResult,
  selectedObjectId,
  quantResults,
  reportFormat,
  isExporting,
  isSendingRois,
  hasColors,
  onSelectChannel,
  onSelectObject,
  onZoomToObject,
  onChangeReportFormat,
  onExportReport,
  onExportPng,
  onSendToRois,
}: ColorResultsPanelProps) {
  const hasContent =
    deconvChannels.length > 0 || objectResult !== null || quantResults !== null || hasColors;
  if (!hasContent) return null;

  return (
    <div className="w-[295px] shrink-0 glass-panel p-3 flex flex-col gap-3 overflow-hidden animate-scale-in">
      <div className="flex items-center justify-between">
        <h2
          style={{ color: "var(--text-1)" }}
          className="text-[12px] font-bold tracking-wider uppercase"
        >
          Quantitative Results
        </h2>
      </div>

      {/* Isolation / Cluster Quantitative */}
      {quantResults && (
        <div className="grid grid-cols-2 gap-1.5">
          <div
            className="p-2 rounded-lg"
            style={{ background: "var(--bg-2)", border: "1px solid var(--border-1)" }}
          >
            <span className="text-[8.5px] uppercase block" style={{ color: "var(--text-4)" }}>
              Cluster Pixels
            </span>
            <span className="text-[12px] font-bold text-[#32D5E8] tabular-nums">
              {quantResults.pixel_count.toLocaleString()}
            </span>
          </div>
          <div
            className="p-2 rounded-lg"
            style={{ background: "var(--bg-2)", border: "1px solid var(--border-1)" }}
          >
            <span className="text-[8.5px] uppercase block" style={{ color: "var(--text-4)" }}>
              Active Share
            </span>
            <span className="text-[12px] font-bold text-[#20C997] tabular-nums">
              {quantResults.percentage.toFixed(2)}%
            </span>
          </div>
        </div>
      )}

      {/* Stain Deconvolution & H-Score Quantification */}
      {deconvChannels.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span
              style={{ color: "var(--text-4)" }}
              className="text-[9.5px] font-bold tracking-widest uppercase"
            >
              Stain Channels & H-Score
            </span>
            <button
              onClick={() => onSelectChannel(-1)}
              className="text-[9px] px-1.5 py-0.5 rounded"
              style={{
                background: activeChannel === -1 ? "rgba(50,213,232,0.18)" : "var(--bg-2)",
                color: activeChannel === -1 ? "#32D5E8" : "var(--text-3)",
              }}
            >
              Composite
            </button>
          </div>
          <div className="space-y-1.5 max-h-[210px] overflow-y-auto pr-0.5">
            {deconvChannels.map((ch, idx) => {
              const isAct = activeChannel === idx;
              return (
                <div
                  key={ch.channel_name}
                  onClick={() => onSelectChannel(idx)}
                  className="p-2 rounded-lg cursor-pointer transition-all"
                  style={{
                    background: isAct ? "rgba(50, 213, 232, 0.12)" : "var(--bg-2)",
                    border: `1px solid ${isAct ? "rgba(50, 213, 232, 0.45)" : "var(--border-1)"}`,
                  }}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[11px] font-semibold" style={{ color: "var(--text-1)" }}>
                      {ch.channel_name}
                    </span>
                    <span className="text-[10px] font-bold text-[#F5B942] tabular-nums">
                      H-Score: {ch.h_score.toFixed(1)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[9px] tabular-nums" style={{ color: "var(--text-3)" }}>
                    <span>Pos: {ch.positive_area_pct.toFixed(1)}%</span>
                    <span>Mean OD: {ch.mean_od.toFixed(3)}</span>
                    <span>Max: {ch.max_od.toFixed(2)}</span>
                  </div>
                  <div className="h-1.5 rounded-full overflow-hidden flex mt-1.5 bg-black/30">
                    <div
                      style={{ width: `${ch.weak_pct}%`, background: "#F5B942" }}
                      title={`Weak: ${ch.weak_pct.toFixed(1)}%`}
                    />
                    <div
                      style={{ width: `${ch.moderate_pct}%`, background: "#FB923C" }}
                      title={`Moderate: ${ch.moderate_pct.toFixed(1)}%`}
                    />
                    <div
                      style={{ width: `${ch.strong_pct}%`, background: "#F16B75" }}
                      title={`Strong: ${ch.strong_pct.toFixed(1)}%`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Counted Objects Table */}
      {objectResult && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="flex items-center justify-between mb-1.5">
            <span
              style={{ color: "var(--text-4)" }}
              className="text-[9.5px] font-bold tracking-widest uppercase"
            >
              Counted Objects ({objectResult.objects.length})
            </span>
            <span className="text-[9px] tabular-nums" style={{ color: "var(--text-3)" }}>
              Avg Circ: {objectResult.mean_circularity.toFixed(2)}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto space-y-1 pr-1 min-h-0">
            {objectResult.objects.map((obj) => {
              const isSel = selectedObjectId === obj.id;
              return (
                <div
                  key={obj.id}
                  onClick={() => onSelectObject(obj)}
                  className="group flex items-center gap-2 p-1.5 rounded-lg cursor-pointer transition-all"
                  style={{
                    background: isSel ? "rgba(50, 213, 232, 0.14)" : "var(--bg-1)",
                    border: `1px solid ${isSel ? "rgba(50, 213, 232, 0.45)" : "transparent"}`,
                  }}
                >
                  <span
                    className="text-[9px] font-bold px-1.5 py-0.5 rounded tabular-nums"
                    style={{
                      background: isSel ? "#32D5E8" : "rgba(50, 213, 232, 0.15)",
                      color: isSel ? "#080D18" : "#32D5E8",
                    }}
                  >
                    #{obj.id}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between text-[10px] tabular-nums">
                      <span className="font-semibold" style={{ color: "var(--text-1)" }}>
                        {Math.round(obj.area_px)} px
                        {obj.area_um2 !== null ? ` (${obj.area_um2.toFixed(1)} µm²)` : ""}
                      </span>
                      <span style={{ color: "var(--text-4)" }}>
                        C:{obj.circularity.toFixed(2)}
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onZoomToObject(obj);
                    }}
                    className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-white/10"
                    style={{ opacity: isSel ? 1 : undefined, color: "var(--text-2)" }}
                    title="Zoom to Object"
                  >
                    <ZoomIn size={11} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Export & ROI Footer */}
      <div className="mt-auto pt-2.5 space-y-1.5" style={{ borderTop: "1px solid var(--border-2)" }}>
        <div className="flex gap-1.5">
          <select
            value={reportFormat}
            onChange={(e) => onChangeReportFormat(e.target.value as ColorReportFormat)}
            className="glass-input text-[10px] py-1.5 px-2 w-[82px]"
          >
            <option value="csv">CSV</option>
            <option value="json">JSON</option>
          </select>
          <button
            onClick={onExportReport}
            disabled={(!hasColors && deconvChannels.length === 0 && !objectResult) || isExporting}
            className="btn-glass flex-1 flex items-center justify-center gap-1.5 text-[10px] font-semibold py-1.5"
          >
            <Download size={12} /> Export Report
          </button>
        </div>

        <div className="flex gap-1.5">
          <button
            onClick={onExportPng}
            disabled={isExporting}
            className="btn-glass flex-1 flex items-center justify-center gap-1 text-[10px] font-semibold py-1.5"
          >
            <ImageDown size={12} /> Save PNG
          </button>
          <button
            onClick={onSendToRois}
            disabled={!objectResult || objectResult.objects.length === 0 || isSendingRois}
            className="btn-glass flex-1 flex items-center justify-center gap-1 text-[10px] font-semibold py-1.5"
          >
            <Layers size={12} /> Send ROIs
          </button>
        </div>
      </div>
    </div>
  );
}
