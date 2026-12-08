import { type PixelEvalSummary, UI } from "../types";

export interface PerClassEvalRow {
  className: string;
  tp: number;
  fp: number;
  fn: number;
  precision: number;
  recall: number;
  f1: number;
}

export interface EvalSummary {
  tp: number;
  fp: number;
  fn: number;
  precision: number;
  recall: number;
  f1: number;
  meanIou: number;
  perClass: PerClassEvalRow[];
}

export function PixelEvalAnalyticsCard({ evalData }: { evalData: PixelEvalSummary }) {
  return (
    <div style={{ padding: 10, background: UI.elevatedBg, borderRadius: 8, border: `1px solid ${UI.border}`, display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ fontSize: 10, fontWeight: 700, color: UI.text3, textTransform: "uppercase" }}>
        Pixel Segmentation Eval vs GT
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, fontSize: 12 }}>
        <div>Pixel Acc: <strong style={{ color: UI.accent }}>{(evalData.pixel_accuracy * 100).toFixed(1)}%</strong></div>
        <div>Mean Dice: <strong style={{ color: UI.success }}>{(evalData.mean_dice * 100).toFixed(1)}%</strong></div>
        <div>Mean IoU: <strong style={{ color: UI.accent }}>{(evalData.mean_iou * 100).toFixed(1)}%</strong></div>
        <div>GT Pixels: <strong style={{ color: UI.text1 }}>{evalData.evaluated_pixels.toLocaleString()}</strong></div>
      </div>

      {evalData.per_class.length > 0 && (
        <div style={{ borderTop: `1px solid ${UI.border}`, paddingTop: 6, display: "flex", flexDirection: "column", gap: 3 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr auto auto", gap: 10, fontSize: 10, color: UI.text3 }}>
            <span>Class</span>
            <span>Dice</span>
            <span>IoU</span>
          </div>
          {evalData.per_class.map((row) => (
            <div key={row.class_name} style={{ display: "grid", gridTemplateColumns: "1fr auto auto", gap: 10, fontSize: 11, color: UI.text2, alignItems: "center" }}>
              <span style={{ display: "flex", alignItems: "center", gap: 5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                <span style={{ width: 7, height: 7, borderRadius: "50%", background: row.color, flexShrink: 0 }} />
                {row.class_name}
              </span>
              <strong style={{ color: row.dice >= 0.6 ? UI.success : UI.warning }}>{(row.dice * 100).toFixed(1)}%</strong>
              <span>{(row.iou * 100).toFixed(1)}%</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function EvalAnalyticsCard({ metrics }: { metrics: EvalSummary }) {
  return (
    <div style={{ padding: 10, background: UI.elevatedBg, borderRadius: 8, border: `1px solid ${UI.border}`, display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ fontSize: 10, fontWeight: 700, color: UI.text3, textTransform: "uppercase" }}>
        Validation Metrics vs GT (IoU ≥ 0.5)
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, fontSize: 12 }}>
        <div>Precision: <strong style={{ color: UI.accent }}>{(metrics.precision * 100).toFixed(1)}%</strong></div>
        <div>Recall: <strong style={{ color: UI.accent }}>{(metrics.recall * 100).toFixed(1)}%</strong></div>
        <div>F1 Score: <strong style={{ color: UI.success }}>{(metrics.f1 * 100).toFixed(1)}%</strong></div>
        <div>Mean IoU: <strong style={{ color: UI.text1 }}>{(metrics.meanIou * 100).toFixed(1)}%</strong></div>
      </div>
      <div style={{ fontSize: 10, color: UI.text3 }}>
        TP: {metrics.tp} • FP: {metrics.fp} • FN: {metrics.fn}
      </div>

      {metrics.perClass.length > 0 && (
        <div style={{ borderTop: `1px solid ${UI.border}`, paddingTop: 6, display: "flex", flexDirection: "column", gap: 3 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr auto auto auto", gap: 8, fontSize: 10, color: UI.text3 }}>
            <span>Class</span>
            <span>P</span>
            <span>R</span>
            <span>F1</span>
          </div>
          {metrics.perClass.map((row) => (
            <div key={row.className} style={{ display: "grid", gridTemplateColumns: "1fr auto auto auto", gap: 8, fontSize: 11, color: UI.text2 }}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.className}</span>
              <span>{(row.precision * 100).toFixed(0)}%</span>
              <span>{(row.recall * 100).toFixed(0)}%</span>
              <strong style={{ color: row.f1 >= 0.5 ? UI.success : UI.warning }}>{(row.f1 * 100).toFixed(0)}%</strong>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
