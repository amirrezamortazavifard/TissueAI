import React from "react";
import { Download } from "lucide-react";
import { UI } from "../types";

interface DatasetExportModalProps {
  open: boolean;
  imagesCount: number;
  annotatedCount?: number;
  expFormat: "yolo" | "coco" | "pytorch";
  setExpFormat: (f: "yolo" | "coco" | "pytorch") => void;
  expSettings: {
    project_name: string;
    epochs: number;
    batch_size: number;
    image_size: number;
    train_ratio: number;
    val_ratio: number;
  };
  setExpSettings: React.Dispatch<
    React.SetStateAction<{
      project_name: string;
      epochs: number;
      batch_size: number;
      image_size: number;
      train_ratio: number;
      val_ratio: number;
    }>
  >;
  onClose: () => void;
  onExport: () => void;
  btnPrimary: React.CSSProperties;
  btnSecondary: React.CSSProperties;
}

export default function DatasetExportModal({
  open,
  imagesCount,
  annotatedCount,
  expFormat,
  setExpFormat,
  expSettings,
  setExpSettings,
  onClose,
  onExport,
  btnPrimary,
  btnSecondary,
}: DatasetExportModalProps) {
  if (!open) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.65)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000,
      }}
    >
      <div
        style={{
          width: 420,
          padding: 20,
          background: UI.cardBg,
          borderRadius: 10,
          border: `1px solid ${UI.borderStrong}`,
          boxShadow: "0 20px 50px rgba(0,0,0,0.7)",
        }}
      >
        <h3 style={{ margin: "0 0 6px", fontSize: 16, fontWeight: 700, color: UI.text1 }}>
          Export Full Labeled Dataset
        </h3>
        <p style={{ fontSize: 12, color: UI.text2, margin: "0 0 14px" }}>
          Copies source images + formatted annotations across all {imagesCount} loaded image(s).
        </p>
        <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
          {(["yolo", "coco", "pytorch"] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setExpFormat(f)}
              style={{
                flex: 1,
                padding: "8px 6px",
                borderRadius: 6,
                border: expFormat === f ? `1.5px solid ${UI.accent}` : `1px solid ${UI.borderStrong}`,
                background: expFormat === f ? "rgba(50, 213, 232, 0.14)" : UI.panelBg,
                color: UI.text1,
                cursor: "pointer",
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              {f.toUpperCase()}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 16 }}>
          <label style={{ fontSize: 11, color: UI.text2, display: "flex", flexDirection: "column", gap: 4 }}>
            Project Name
            <input
              value={expSettings.project_name}
              onChange={(e) => setExpSettings((p) => ({ ...p, project_name: e.target.value }))}
              style={{ padding: "6px 8px", background: UI.inputBg, border: `1px solid ${UI.borderStrong}`, borderRadius: 4, color: UI.text1, fontSize: 12 }}
            />
          </label>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <label style={{ fontSize: 11, color: UI.text2, display: "flex", flexDirection: "column", gap: 4 }}>
              Train Ratio
              <input
                type="number"
                step={0.05}
                min={0.1}
                max={0.95}
                value={expSettings.train_ratio}
                onChange={(e) => {
                  const val = Number.isFinite(+e.target.value) ? Math.min(0.95, Math.max(0.1, +e.target.value)) : 0.7;
                  setExpSettings((p) => ({
                    ...p,
                    train_ratio: val,
                    val_ratio: Math.min(p.val_ratio, +(1 - val).toFixed(2)),
                  }));
                }}
                style={{ padding: "6px 8px", background: UI.inputBg, border: `1px solid ${UI.borderStrong}`, borderRadius: 4, color: UI.text1, fontSize: 12 }}
              />
            </label>
            <label style={{ fontSize: 11, color: UI.text2, display: "flex", flexDirection: "column", gap: 4 }}>
              Val Ratio
              <input
                type="number"
                step={0.05}
                min={0}
                max={0.85}
                value={expSettings.val_ratio}
                onChange={(e) => {
                  const raw = Number.isFinite(+e.target.value) ? Math.max(0, +e.target.value) : 0.2;
                  setExpSettings((p) => ({
                    ...p,
                    val_ratio: Math.min(raw, +(1 - p.train_ratio).toFixed(2)),
                  }));
                }}
                style={{ padding: "6px 8px", background: UI.inputBg, border: `1px solid ${UI.borderStrong}`, borderRadius: 4, color: UI.text1, fontSize: 12 }}
              />
            </label>
          </div>
          {(() => {
            const n = annotatedCount ?? imagesCount;
            const tr = Math.round(n * expSettings.train_ratio);
            const va = Math.min(n - tr, Math.round(n * expSettings.val_ratio));
            const te = Math.max(0, n - tr - va);
            return (
              <div style={{ fontSize: 10.5, color: UI.text3, background: UI.panelBg, borderRadius: 6, padding: "6px 10px", border: `1px solid ${UI.border}`, display: "flex", justifyContent: "space-between" }}>
                <span>Split Preview ({n} labeled):</span>
                <span style={{ color: UI.text2, fontFamily: "monospace" }}>
                  Train {tr} · Val {va} · Test {te}
                </span>
              </div>
            );
          })()}
        </div>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button type="button" onClick={onClose} style={btnSecondary}>
            Cancel
          </button>
          <button type="button" onClick={onExport} style={btnPrimary}>
            <Download size={14} /> Export Dataset
          </button>
        </div>
      </div>
    </div>
  );
}
