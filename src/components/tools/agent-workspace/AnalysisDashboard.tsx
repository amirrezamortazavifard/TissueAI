import { useMemo } from "react";
import { Activity, Cpu, Eye, EyeOff, Layers, Sparkles } from "lucide-react";
import {
  DetectionImageInfo,
  DetectionInfo,
  LastRunSummary,
  SystemMetrics,
  getClassColor,
} from "./types";

interface AnalysisDashboardProps {
  imageInfo: DetectionImageInfo | null;
  detections: DetectionInfo[];
  hiddenClasses: Set<number>;
  onToggleClassVisibility: (classId: number) => void;
  isProcessing: boolean;
  lastRun: LastRunSummary | null;
  sysMetrics: SystemMetrics;
}

export default function AnalysisDashboard({
  imageInfo,
  detections,
  hiddenClasses,
  onToggleClassVisibility,
  isProcessing,
  lastRun,
  sysMetrics,
}: AnalysisDashboardProps) {
  const visibleDetections = useMemo(
    () => detections.filter((d) => !hiddenClasses.has(d.original_box.class_id)),
    [detections, hiddenClasses]
  );

  const stats = useMemo(() => {
    const classMap = new Map<
      number,
      { classId: number; name: string; count: number; totalConf: number }
    >();
    let confSum = 0;
    let confMin = Infinity;
    let confMax = 0;

    for (const det of visibleDetections) {
      const cid = det.original_box.class_id;
      const entry = classMap.get(cid) ?? {
        classId: cid,
        name: det.label,
        count: 0,
        totalConf: 0,
      };
      entry.count += 1;
      entry.totalConf += det.confidence;
      classMap.set(cid, entry);

      confSum += det.confidence;
      if (det.confidence < confMin) confMin = det.confidence;
      if (det.confidence > confMax) confMax = det.confidence;
    }

    const totalVisible = visibleDetections.length;
    const meanConf = totalVisible > 0 ? (confSum / totalVisible) * 100 : null;
    const minConf = totalVisible > 0 && confMin < Infinity ? confMin * 100 : null;
    const maxConf = totalVisible > 0 ? confMax * 100 : null;

    const classes = Array.from(classMap.values()).sort((a, b) => b.count - a.count);

    // Include hidden classes in toggle list too so users can re-enable them
    const allClassIds = new Map<number, string>();
    for (const det of detections) {
      allClassIds.set(det.original_box.class_id, det.label);
    }

    let areaMm2: number | null = null;
    let densityPerMm2: number | null = null;
    if (imageInfo?.is_calibrated && imageInfo.mpp_x > 0 && imageInfo.mpp_y > 0) {
      const wMm = (imageInfo.width * imageInfo.mpp_x) / 1000;
      const hMm = (imageInfo.height * imageInfo.mpp_y) / 1000;
      areaMm2 = wMm * hMm;
      if (areaMm2 > 0) {
        densityPerMm2 = totalVisible / areaMm2;
      }
    }

    return {
      totalVisible,
      totalAll: detections.length,
      meanConf,
      minConf,
      maxConf,
      classes,
      allClasses: Array.from(allClassIds.entries()),
      areaMm2,
      densityPerMm2,
    };
  }, [detections, visibleDetections, imageInfo]);

  const cpuPct = sysMetrics.cpu !== null ? Math.min(100, Math.max(0, sysMetrics.cpu)) : null;
  const ramPct = sysMetrics.ram !== null ? Math.min(100, Math.max(0, sysMetrics.ram)) : null;

  return (
    <div className="aw-analysis aw-fade-in">
      <div className="aw-panel-header">
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <Activity size={14} style={{ color: "var(--primary)" }} />
          <span className="aw-panel-title">Quantitative Telemetry</span>
        </div>
        <span className={`aw-badge ${isProcessing ? "aw-badge-blue" : "aw-badge-green"}`}>
          {isProcessing ? "Running" : detections.length > 0 ? "Active" : "Idle"}
        </span>
      </div>

      {/* Key KPI Cards */}
      <div className="aw-metric-grid">
        <div className="aw-metric-card">
          <div className="aw-metric-label">Visible Objects</div>
          <div className="aw-metric-value">
            {detections.length > 0 ? stats.totalVisible.toLocaleString() : "—"}
          </div>
          <div className="aw-metric-sub">
            {lastRun ? `${lastRun.rawCandidateCount.toLocaleString()} raw candidates` : "Awaiting run"}
          </div>
        </div>

        <div className="aw-metric-card">
          <div className="aw-metric-label">Mean Confidence</div>
          <div className="aw-metric-value">
            {stats.meanConf !== null ? `${stats.meanConf.toFixed(1)}%` : "—"}
          </div>
          <div className="aw-metric-sub">
            {stats.minConf !== null && stats.maxConf !== null
              ? `${stats.minConf.toFixed(0)}% – ${stats.maxConf.toFixed(0)}%`
              : "No detections"}
          </div>
        </div>

        <div className="aw-metric-card">
          <div className="aw-metric-label">Spatial Density</div>
          <div className="aw-metric-value">
            {stats.densityPerMm2 !== null ? `${stats.densityPerMm2.toFixed(1)}` : "—"}
          </div>
          <div className="aw-metric-sub">
            {stats.areaMm2 !== null
              ? `obj/mm² (${stats.areaMm2.toFixed(2)} mm²)`
              : "Uncalibrated pixels"}
          </div>
        </div>

        <div className="aw-metric-card">
          <div className="aw-metric-label">Inference Speed</div>
          <div className="aw-metric-value">
            {lastRun ? `${(lastRun.processingTimeMs / 1000).toFixed(2)}s` : "—"}
          </div>
          <div className="aw-metric-sub">
            {lastRun
              ? `${lastRun.provider.toUpperCase()} • ${lastRun.tiled ? `${lastRun.tilesProcessed} tiles` : "Single pass"
              }`
              : "Idle"}
          </div>
        </div>
      </div>

      {/* Per-Class Real Breakdown */}
      <div className="aw-section-label">
        <Layers size={11} /> Class Distribution ({stats.allClasses.length})
      </div>

      {stats.allClasses.length > 0 ? (
        <div className="aw-class-list">
          {stats.allClasses.map(([classId, name]) => {
            const isHidden = hiddenClasses.has(classId);
            const activeEntry = stats.classes.find((c) => c.classId === classId);
            const count = activeEntry?.count ?? 0;
            const pct = stats.totalVisible > 0 && !isHidden ? (count / stats.totalVisible) * 100 : 0;
            const color = getClassColor(classId);

            return (
              <div
                key={classId}
                className={`aw-class-row ${isHidden ? "is-hidden" : ""}`}
                onClick={() => onToggleClassVisibility(classId)}
                title={isHidden ? "Click to show class" : "Click to hide class"}
              >
                <div className="aw-class-top">
                  <span className="aw-class-name">
                    <span className="aw-donut-dot" style={{ background: color }} />
                    <span>{name}</span>
                  </span>
                  <span className="aw-class-meta">
                    <strong>{isHidden ? "Hidden" : count.toLocaleString()}</strong>
                    {!isHidden && stats.totalVisible > 0 && (
                      <span className="aw-class-pct">({pct.toFixed(1)}%)</span>
                    )}
                    {isHidden ? <EyeOff size={12} /> : <Eye size={12} />}
                  </span>
                </div>
                <div className="aw-progress-track">
                  <div
                    className="aw-progress-fill"
                    style={{ width: `${pct}%`, background: color }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="aw-empty-note">
          <Sparkles size={13} />
          <span>Run Object Detection to inspect class frequencies and spatial densities.</span>
        </div>
      )}

      {/* System Telemetry */}
      <div className="aw-section-label">
        <Cpu size={11} /> Host Telemetry
      </div>
      <div className="aw-sys-grid">
        <div className="aw-sys-item">
          <div className="aw-sys-row">
            <span>CPU Usage</span>
            <span style={{ fontWeight: 600 }}>{cpuPct !== null ? `${cpuPct.toFixed(0)}%` : "—"}</span>
          </div>
          <div className="aw-progress-track">
            <div
              className="aw-progress-fill"
              style={{ width: `${cpuPct ?? 0}%`, background: "var(--primary)" }}
            />
          </div>
        </div>
        <div className="aw-sys-item">
          <div className="aw-sys-row">
            <span>Memory</span>
            <span style={{ fontWeight: 600 }}>
              {ramPct !== null
                ? `${ramPct.toFixed(0)}%${sysMetrics.usedMemoryMb && sysMetrics.totalMemoryMb
                  ? ` (${(sysMetrics.usedMemoryMb / 1024).toFixed(1)}/${(
                    sysMetrics.totalMemoryMb / 1024
                  ).toFixed(0)} GB)`
                  : ""
                }`
                : "—"}
            </span>
          </div>
          <div className="aw-progress-track">
            <div
              className="aw-progress-fill"
              style={{ width: `${ramPct ?? 0}%`, background: "#22c55e" }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
