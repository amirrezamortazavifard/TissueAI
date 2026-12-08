import { useMemo } from "react";
import { LayoutGrid, Download, FileSpreadsheet, FileJson, FileCode2, Trophy } from "lucide-react";
import { BatchImageResult, getBatchClassColor, summarizeClasses } from "./types";

interface BatchDashboardModalProps {
  results: BatchImageResult[];
  onClose: () => void;
  onSelectSlidePath?: (filePath: string) => void;
  onSelectSlideIndex: (index: number) => void;
  onExportCsv: (mode: "detailed" | "summary") => void;
  onExportJson: () => void;
  onExportHtml?: () => void;
}

export default function BatchDashboardModal({
  results,
  onClose,
  onSelectSlidePath,
  onSelectSlideIndex,
  onExportCsv,
  onExportJson,
  onExportHtml,
}: BatchDashboardModalProps) {
  const stats = useMemo(() => {
    const counts = results.map((r) => r.detection_count);
    const totalDet = counts.reduce((a, b) => a + b, 0);
    const totalTime = results.reduce((a, b) => a + b.processing_time_ms, 0);
    const completed = results.filter((r) => r.status === "completed").length;
    const failed = results.filter((r) => r.status !== "completed").length;
    const mean = results.length > 0 ? totalDet / results.length : 0;
    const variance =
      results.length > 1
        ? counts.reduce((acc, c) => acc + Math.pow(c - mean, 2), 0) / results.length
        : 0;
    const stdDev = Math.sqrt(variance);

    const allBoxes = results.flatMap((r) => r.detections);
    const cohortClasses = summarizeClasses(allBoxes);
    const maxSlideCount = Math.max(...counts, 1);

    const ranked = results
      .map((r, idx) => ({ r, idx }))
      .sort((a, b) => b.r.detection_count - a.r.detection_count)
      .slice(0, 6);

    return {
      totalDet,
      totalTime,
      completed,
      failed,
      mean,
      stdDev,
      cohortClasses,
      maxSlideCount,
      ranked,
    };
  }, [results]);

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-5">
      <div
        className="w-full max-w-4xl max-h-[86vh] flex flex-col p-5 rounded-xl shadow-2xl overflow-hidden"
        style={{ background: "var(--color-surface-1)", border: "1px solid var(--color-border-default)" }}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3" style={{ borderBottom: "1px solid var(--color-border-subtle)" }}>
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#32D5E8]/15 border border-[#32D5E8]/30 flex items-center justify-center text-[#32D5E8]">
              <LayoutGrid size={17} />
            </div>
            <div>
              <h3 className="text-sm font-bold" style={{ color: "var(--color-text-primary)" }}>
                Cohort Batch Analysis Dashboard
              </h3>
              <p className="text-[11px]" style={{ color: "var(--color-text-secondary)" }}>
                Comparative summary & class statistics across {results.length} slide(s)
              </p>
            </div>
          </div>
          <button onClick={onClose} className="btn-glass px-3 py-1 text-xs">
            Close
          </button>
        </div>

        <div className="flex-1 overflow-y-auto py-4 space-y-4 pr-1">
          {/* Top Cohort KPIs */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-3 rounded-lg" style={{ background: "var(--color-surface-2)", border: "1px solid var(--color-border-subtle)" }}>
              <div className="text-[10px] uppercase tracking-wider font-semibold" style={{ color: "var(--color-text-secondary)" }}>Total Objects</div>
              <div className="text-xl font-bold font-mono text-[#32D5E8] mt-1">{stats.totalDet.toLocaleString()}</div>
              <div className="text-[10px] mt-0.5" style={{ color: "var(--color-text-muted)" }}>
                Mean {stats.mean.toFixed(1)} ± {stats.stdDev.toFixed(1)} / slide
              </div>
            </div>
            <div className="p-3 rounded-lg" style={{ background: "var(--color-surface-2)", border: "1px solid var(--color-border-subtle)" }}>
              <div className="text-[10px] uppercase tracking-wider font-semibold" style={{ color: "var(--color-text-secondary)" }}>Avg Scan Latency</div>
              <div className="text-xl font-bold font-mono text-[#20C997] mt-1">
                {(stats.totalTime / Math.max(results.length, 1)).toFixed(0)} ms
              </div>
              <div className="text-[10px] mt-0.5" style={{ color: "var(--color-text-muted)" }}>
                Total {(stats.totalTime / 1000).toFixed(2)}s
              </div>
            </div>
            <div className="p-3 rounded-lg" style={{ background: "var(--color-surface-2)", border: "1px solid var(--color-border-subtle)" }}>
              <div className="text-[10px] uppercase tracking-wider font-semibold" style={{ color: "var(--color-text-secondary)" }}>Success Rate</div>
              <div className="text-xl font-bold font-mono text-[#579DFF] mt-1">
                {results.length > 0 ? `${Math.round((stats.completed / results.length) * 100)}%` : "0%"}
              </div>
              <div className="text-[10px] mt-0.5" style={{ color: "var(--color-text-muted)" }}>
                {stats.completed} OK • {stats.failed} Failed
              </div>
            </div>
            <div className="p-3 rounded-lg" style={{ background: "var(--color-surface-2)", border: "1px solid var(--color-border-subtle)" }}>
              <div className="text-[10px] uppercase tracking-wider font-semibold" style={{ color: "var(--color-text-secondary)" }}>Classes Detected</div>
              <div className="text-xl font-bold font-mono text-[#A78BFA] mt-1">{stats.cohortClasses.length}</div>
              <div className="text-[10px] mt-0.5" style={{ color: "var(--color-text-muted)" }}>
                Top: {stats.cohortClasses[0]?.class_name || "—"}
              </div>
            </div>
          </div>

          {/* Cross-Slide Stacked Distribution SVG */}
          <div className="p-3.5 rounded-lg" style={{ background: "var(--color-surface-2)", border: "1px solid var(--color-border-subtle)" }}>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: "var(--color-text-primary)" }}>
                Cross-Slide Object Distribution (Click a bar to inspect slide)
              </span>
              <div className="flex flex-wrap gap-3 text-[10px]">
                {stats.cohortClasses.slice(0, 6).map((c) => (
                  <span key={c.class_name} className="flex items-center gap-1" style={{ color: "var(--color-text-secondary)" }}>
                    <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ background: c.color }} />
                    {c.class_name} ({c.count})
                  </span>
                ))}
              </div>
            </div>

            <div className="flex items-end gap-1.5 h-32 pt-3 overflow-x-auto">
              {results.map((r, idx) => {
                const perClass = summarizeClasses(r.detections);
                const hPct = Math.round((r.detection_count / stats.maxSlideCount) * 100);
                return (
                  <button
                    key={r.file_path}
                    onClick={() => {
                      if (onSelectSlidePath) onSelectSlidePath(r.file_path);
                      else onSelectSlideIndex(idx);
                      onClose();
                    }}
                    title={`${r.file_name}: ${r.detection_count} objects`}
                    className="flex-1 min-w-[24px] max-w-[44px] h-full flex flex-col justify-end items-center group cursor-pointer bg-transparent border-0 p-0"
                  >
                    <div
                      className="w-full rounded-t overflow-hidden flex flex-col-reverse transition-opacity group-hover:opacity-85"
                      style={{ height: `${Math.max(r.detection_count > 0 ? 6 : 2, hPct)}%`, background: "var(--color-surface-3)" }}
                    >
                      {perClass.map((c) => (
                        <div
                          key={c.class_name}
                          style={{
                            height: `${(c.count / Math.max(r.detection_count, 1)) * 100}%`,
                            background: getBatchClassColor(c.class_id),
                          }}
                        />
                      ))}
                    </div>
                    <span className="text-[9px] font-mono mt-1" style={{ color: "var(--color-text-muted)" }}>
                      {idx + 1}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Cohort Class Breakdown + Top Hotspots */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-lg space-y-2" style={{ background: "var(--color-surface-2)", border: "1px solid var(--color-border-subtle)" }}>
              <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: "var(--color-text-primary)" }}>
                Cohort Class Proportions
              </div>
              {stats.cohortClasses.length === 0 ? (
                <p className="text-[11px]" style={{ color: "var(--color-text-muted)" }}>No objects detected in cohort.</p>
              ) : (
                stats.cohortClasses.map((cs) => {
                  const pct = (cs.count / Math.max(stats.totalDet, 1)) * 100;
                  return (
                    <div key={cs.class_name} className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full" style={{ background: cs.color }} />
                          <strong>{cs.class_name}</strong>
                        </span>
                        <span className="font-mono" style={{ color: "var(--color-text-secondary)" }}>
                          {cs.count.toLocaleString()} ({pct.toFixed(1)}%)
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--color-surface-3)" }}>
                        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: cs.color }} />
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="p-3.5 rounded-lg space-y-2" style={{ background: "var(--color-surface-2)", border: "1px solid var(--color-border-subtle)" }}>
              <div className="text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5" style={{ color: "var(--color-text-primary)" }}>
                <Trophy size={12} className="text-[#F5B942]" /> Hotspot / Highest Count Slides
              </div>
              <div className="space-y-1">
                {stats.ranked.map(({ r, idx }) => (
                  <button
                    key={r.file_path}
                    onClick={() => {
                      if (onSelectSlidePath) onSelectSlidePath(r.file_path);
                      else onSelectSlideIndex(idx);
                      onClose();
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded text-[11px] cursor-pointer text-left"
                    style={{ background: "var(--color-surface-1)", border: "1px solid var(--color-border-subtle)", color: "var(--color-text-primary)" }}
                  >
                    <span className="truncate max-w-[230px]">#{idx + 1} {r.file_name}</span>
                    <span className="font-mono font-bold text-[#32D5E8]">{r.detection_count}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Footer Export Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-3" style={{ borderTop: "1px solid var(--color-border-subtle)" }}>
          <button
            onClick={() => onExportCsv("summary")}
            className="btn-glass px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 text-[#20C997]"
          >
            <FileSpreadsheet size={13} /> Export Slide Summary CSV
          </button>
          <button
            onClick={() => onExportCsv("detailed")}
            className="btn-glass px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 text-[#32D5E8]"
          >
            <Download size={13} /> Export Full Detections CSV
          </button>
          <button
            onClick={onExportJson}
            className="btn-glass px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5"
          >
            <FileJson size={13} /> Export JSON
          </button>
          {onExportHtml && (
            <button
              onClick={onExportHtml}
              className="btn-accent px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5"
            >
              <FileCode2 size={13} /> Interactive HTML Report
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
