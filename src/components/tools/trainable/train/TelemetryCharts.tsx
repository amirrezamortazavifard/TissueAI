import React from "react";
import { Activity, Copy, Terminal } from "lucide-react";
import { ClassMetric, TrainArch, UI, formatDuration } from "../types";

interface TelemetryChartsProps {
  arch: TrainArch;
  isTraining: boolean;
  currentEpoch: number;
  totalEpochs: number;
  lossHistory: number[];
  valLossHistory: number[];
  valMetricHistory: number[];
  lrHistory?: number[];
  perClassMetrics?: ClassMetric[];
  confusionMatrix?: number[][];
  latestValMap: number | null;
  bestValLoss: number | null;
  elapsedMs: number;
  etaMs: number;
  trainLogs: string[];
  logTerminalRef: React.RefObject<HTMLDivElement | null>;
}

export default function TelemetryCharts({
  arch,
  isTraining,
  currentEpoch,
  totalEpochs,
  lossHistory,
  valLossHistory,
  valMetricHistory,
  lrHistory = [],
  perClassMetrics = [],
  confusionMatrix = [],
  latestValMap,
  bestValLoss,
  elapsedMs,
  etaMs,
  trainLogs,
  logTerminalRef,
}: TelemetryChartsProps) {
  const safeLosses = lossHistory.filter((v) => Number.isFinite(v));
  const safeValLosses = valLossHistory.filter((v) => Number.isFinite(v));
  const safeMetrics = valMetricHistory.filter((v) => Number.isFinite(v));

  const allLosses = [...safeLosses, ...safeValLosses];
  const chartMax = allLosses.length > 0 ? Math.max(...allLosses, 1e-4) * 1.08 : 1.0;
  const chartMin = allLosses.length > 0 ? Math.max(0, Math.min(...allLosses) * 0.9) : 0.0;
  const span = Math.max(1e-6, chartMax - chartMin);
  const toY = (v: number) => 12 + (1 - (v - chartMin) / span) * 76;

  const metricLabel = arch === "pixel_mlp" || arch === "pixel_rf" ? "Val Pixel Acc" : "Val F1@0.5";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, flex: 1 }}>
      {/* KPI Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 10 }}>
        <div style={{ padding: 10, background: UI.cardBg, borderRadius: 8, border: `1px solid ${UI.border}` }}>
          <div style={{ fontSize: 10, color: UI.text3, textTransform: "uppercase" }}>Epoch</div>
          <div style={{ fontSize: 16, fontWeight: 700, color: UI.text1 }}>
            {currentEpoch} / {totalEpochs || "—"}
          </div>
        </div>
        <div style={{ padding: 10, background: UI.cardBg, borderRadius: 8, border: `1px solid ${UI.border}` }}>
          <div style={{ fontSize: 10, color: UI.text3, textTransform: "uppercase" }}>Train / Best Loss</div>
          <div style={{ fontSize: 16, fontWeight: 700, color: UI.accent }}>
            {safeLosses.length > 0 ? safeLosses[safeLosses.length - 1].toFixed(4) : "—"}
            {bestValLoss !== null && Number.isFinite(bestValLoss) && (
              <span style={{ fontSize: 11, color: UI.success, marginLeft: 6 }}>
                ({bestValLoss.toFixed(4)})
              </span>
            )}
          </div>
        </div>
        <div style={{ padding: 10, background: UI.cardBg, borderRadius: 8, border: `1px solid ${UI.border}` }}>
          <div style={{ fontSize: 10, color: UI.text3, textTransform: "uppercase" }}>{metricLabel}</div>
          <div style={{ fontSize: 16, fontWeight: 700, color: UI.success }}>
            {latestValMap !== null && Number.isFinite(latestValMap)
              ? `${(latestValMap * 100).toFixed(1)}%`
              : "—"}
          </div>
        </div>
        <div style={{ padding: 10, background: UI.cardBg, borderRadius: 8, border: `1px solid ${UI.border}` }}>
          <div style={{ fontSize: 10, color: UI.text3, textTransform: "uppercase" }}>Elapsed / ETA</div>
          <div style={{ fontSize: 15, fontWeight: 700, color: UI.text1 }}>
            {formatDuration(elapsedMs)}{" "}
            <span style={{ fontSize: 11, color: UI.text3 }}>/ {formatDuration(etaMs)}</span>
          </div>
        </div>
      </div>

      {/* Progress Bar */}
      {totalEpochs > 0 && (
        <div style={{ padding: 10, background: UI.cardBg, borderRadius: 8, border: `1px solid ${UI.border}` }}>
          <div style={{ width: "100%", height: 7, background: UI.elevatedBg, borderRadius: 4, overflow: "hidden" }}>
            <div
              style={{
                width: `${Math.min(100, (currentEpoch / totalEpochs) * 100)}%`,
                height: "100%",
                background: isTraining ? UI.accent : UI.success,
                transition: "width 0.25s ease",
              }}
            />
          </div>
        </div>
      )}

      {/* Dual Chart Grid: Loss + Validation Accuracy/F1 */}
      <div style={{ display: "grid", gridTemplateColumns: safeMetrics.length > 0 ? "1.2fr 1fr" : "1fr", gap: 12 }}>
        <div style={{ padding: 14, background: UI.cardBg, borderRadius: 8, border: `1px solid ${UI.border}` }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
            <span style={{ fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", gap: 6, color: UI.text1 }}>
              <Activity size={15} style={{ color: UI.accent }} /> Train vs Validation Loss
            </span>
            <div style={{ display: "flex", gap: 12, fontSize: 11, color: UI.text2 }}>
              <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
                <span style={{ width: 10, height: 3, background: UI.accent, display: "inline-block" }} /> Train
              </span>
              {safeValLosses.length > 0 && (
                <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <span style={{ width: 10, height: 3, background: UI.success, display: "inline-block" }} /> Val
                </span>
              )}
            </div>
          </div>

          {safeLosses.length > 0 ? (
            <div style={{ display: "flex", alignItems: "stretch", gap: 8 }}>
              <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", fontSize: 10, color: UI.text3, padding: "8px 0", textAlign: "right", minWidth: 42 }}>
                <span>{chartMax.toFixed(3)}</span>
                <span>{((chartMax + chartMin) / 2).toFixed(3)}</span>
                <span>{chartMin.toFixed(3)}</span>
              </div>
              <svg
                width="100%"
                height={156}
                viewBox={`0 0 ${Math.max(10, safeLosses.length - 1)} 100`}
                preserveAspectRatio="none"
                style={{ overflow: "visible", flex: 1 }}
              >
                <line x1="0" y1="12" x2={Math.max(10, safeLosses.length - 1)} y2="12" stroke="var(--color-border-subtle)" strokeDasharray="2" />
                <line x1="0" y1="50" x2={Math.max(10, safeLosses.length - 1)} y2="50" stroke="var(--color-border-subtle)" strokeDasharray="2" />
                <line x1="0" y1="88" x2={Math.max(10, safeLosses.length - 1)} y2="88" stroke="var(--color-border-subtle)" strokeDasharray="2" />
                <polyline
                  fill="none"
                  stroke="#32D5E8"
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                  points={safeLosses.map((l, i) => `${i},${toY(l)}`).join(" ")}
                />
                {safeValLosses.length > 0 && (
                  <polyline
                    fill="none"
                    stroke="#20C997"
                    strokeWidth="2"
                    vectorEffect="non-scaling-stroke"
                    points={safeValLosses.map((l, i) => `${i},${toY(l)}`).join(" ")}
                  />
                )}
              </svg>
            </div>
          ) : (
            <div style={{ height: 156, display: "flex", alignItems: "center", justifyContent: "center", color: UI.text3, fontSize: 12, border: `1px dashed ${UI.borderStrong}`, borderRadius: 6 }}>
              No telemetry yet. Select a preset and click Start.
            </div>
          )}
        </div>

        {safeMetrics.length > 0 && (
          <div style={{ padding: 14, background: UI.cardBg, borderRadius: 8, border: `1px solid ${UI.border}` }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: UI.text1 }}>{metricLabel}</span>
              <span style={{ fontSize: 12, fontWeight: 700, color: UI.success }}>
                {(safeMetrics[safeMetrics.length - 1] * 100).toFixed(1)}%
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "stretch", gap: 8 }}>
              <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", fontSize: 10, color: UI.text3, padding: "8px 0", textAlign: "right", minWidth: 32 }}>
                <span>100%</span>
                <span>50%</span>
                <span>0%</span>
              </div>
              <svg
                width="100%"
                height={156}
                viewBox={`0 0 ${Math.max(10, safeMetrics.length - 1)} 100`}
                preserveAspectRatio="none"
                style={{ overflow: "visible", flex: 1 }}
              >
                <line x1="0" y1="12" x2={Math.max(10, safeMetrics.length - 1)} y2="12" stroke="var(--color-border-subtle)" strokeDasharray="2" />
                <line x1="0" y1="50" x2={Math.max(10, safeMetrics.length - 1)} y2="50" stroke="var(--color-border-subtle)" strokeDasharray="2" />
                <line x1="0" y1="88" x2={Math.max(10, safeMetrics.length - 1)} y2="88" stroke="var(--color-border-subtle)" strokeDasharray="2" />
                <polyline
                  fill="none"
                  stroke="#F5B942"
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                  points={safeMetrics.map((m, i) => `${i},${88 - m * 76}`).join(" ")}
                />
              </svg>
            </div>
          </div>
        )}
      </div>

      {/* Per-Class Metrics & Confusion Matrix */}
      {(perClassMetrics.length > 0 || confusionMatrix.length > 0 || lrHistory.length > 0) && (
        <div style={{ display: "grid", gridTemplateColumns: perClassMetrics.length > 0 && confusionMatrix.length > 0 ? "1.1fr 1fr" : "1fr", gap: 12 }}>
          {perClassMetrics.length > 0 && (
            <div style={{ padding: 12, background: UI.cardBg, borderRadius: 8, border: `1px solid ${UI.border}` }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: UI.text1 }}>Per-Class Validation Metrics</span>
                {lrHistory.length > 0 && lrHistory[lrHistory.length - 1] > 0 && (
                  <span style={{ fontSize: 10.5, color: UI.text3, fontFamily: "monospace" }}>
                    LR: {lrHistory[lrHistory.length - 1].toExponential(2)}
                  </span>
                )}
              </div>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
                <thead>
                  <tr style={{ color: UI.text3, borderBottom: `1px solid ${UI.border}`, textAlign: "left" }}>
                    <th style={{ padding: "4px 6px" }}>Class</th>
                    <th style={{ padding: "4px 6px" }}>Prec</th>
                    <th style={{ padding: "4px 6px" }}>Recall</th>
                    <th style={{ padding: "4px 6px" }}>F1</th>
                    <th style={{ padding: "4px 6px", textAlign: "right" }}>Support</th>
                  </tr>
                </thead>
                <tbody>
                  {perClassMetrics.map((m) => (
                    <tr key={m.class_name} style={{ borderBottom: `1px solid ${UI.border}`, color: UI.text2 }}>
                      <td style={{ padding: "5px 6px", color: UI.text1, fontWeight: 600 }}>{m.class_name}</td>
                      <td style={{ padding: "5px 6px", fontFamily: "monospace" }}>{(m.precision * 100).toFixed(1)}%</td>
                      <td style={{ padding: "5px 6px", fontFamily: "monospace" }}>{(m.recall * 100).toFixed(1)}%</td>
                      <td style={{ padding: "5px 6px", fontFamily: "monospace", color: m.f1 >= 0.7 ? UI.success : UI.accent, fontWeight: 700 }}>
                        {(m.f1 * 100).toFixed(1)}%
                      </td>
                      <td style={{ padding: "5px 6px", textAlign: "right", fontFamily: "monospace" }}>{m.support}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {confusionMatrix.length > 0 && (
            <div style={{ padding: 12, background: UI.cardBg, borderRadius: 8, border: `1px solid ${UI.border}`, overflowX: "auto" }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: UI.text1, marginBottom: 8 }}>
                Confusion Matrix <span style={{ fontSize: 10, color: UI.text3, fontWeight: 400 }}>(rows=GT, cols=Pred)</span>
              </div>
              {(() => {
                const maxVal = Math.max(1, ...confusionMatrix.flat());
                const labels = perClassMetrics.map((m) => m.class_name);
                return (
                  <div style={{ display: "inline-grid", gridTemplateColumns: `auto repeat(${confusionMatrix[0].length}, minmax(34px, 1fr))`, gap: 3, fontSize: 10 }}>
                    <div />
                    {confusionMatrix[0].map((_, cIdx) => (
                      <div key={cIdx} style={{ textAlign: "center", color: UI.text3, fontWeight: 600, padding: "2px 4px", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 64 }}>
                        {labels[cIdx] ?? (cIdx === labels.length ? "BG" : `C${cIdx}`)}
                      </div>
                    ))}
                    {confusionMatrix.map((row, rIdx) => (
                      <React.Fragment key={rIdx}>
                        <div style={{ color: UI.text3, fontWeight: 600, display: "flex", alignItems: "center", paddingRight: 6 }}>
                          {labels[rIdx] ?? (rIdx === labels.length ? "BG" : `C${rIdx}`)}
                        </div>
                        {row.map((val, cIdx) => {
                          const intensity = val / maxVal;
                          const isDiag = rIdx === cIdx;
                          const bg = isDiag
                            ? `rgba(32, 201, 151, ${(0.12 + intensity * 0.55).toFixed(2)})`
                            : val > 0
                            ? `rgba(240, 82, 82, ${(0.10 + intensity * 0.45).toFixed(2)})`
                            : "rgba(255,255,255,0.03)";
                          return (
                            <div
                              key={cIdx}
                              style={{
                                background: bg,
                                border: `1px solid ${UI.border}`,
                                borderRadius: 4,
                                padding: "5px 4px",
                                textAlign: "center",
                                color: val > 0 ? UI.text1 : UI.text3,
                                fontFamily: "monospace",
                                fontWeight: isDiag ? 700 : 400,
                              }}
                            >
                              {val}
                            </div>
                          );
                        })}
                      </React.Fragment>
                    ))}
                  </div>
                );
              })()}
            </div>
          )}
        </div>
      )}

      {/* Live Terminal Console */}
      <div
        style={{
          flex: 1,
          padding: 12,
          background: UI.canvasBg,
          borderRadius: 8,
          border: `1px solid ${UI.border}`,
          display: "flex",
          flexDirection: "column",
          fontFamily: "Consolas, monospace",
          minHeight: 150,
        }}
      >
        <div style={{ fontSize: 11, color: UI.text3, marginBottom: 6, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Terminal size={13} /> Training Stream Logs
          </span>
          {trainLogs.length > 0 && (
            <button
              type="button"
              onClick={() => navigator.clipboard?.writeText(trainLogs.join("\n"))}
              style={{ border: "none", background: "transparent", color: UI.text3, cursor: "pointer", display: "flex", alignItems: "center", gap: 4, fontSize: 10.5 }}
              title="Copy logs to clipboard"
            >
              <Copy size={11} /> Copy
            </button>
          )}
        </div>
        <div ref={logTerminalRef} className="custom-scrollbar" style={{ flex: 1, overflowY: "auto", fontSize: 11, color: UI.success, display: "flex", flexDirection: "column", gap: 2 }}>
          {trainLogs.length > 0 ? (
            trainLogs.map((log, i) => <div key={i}>{log}</div>)
          ) : (
            <div style={{ color: UI.text3 }}>Ready... Waiting for training job.</div>
          )}
        </div>
      </div>
    </div>
  );
}
