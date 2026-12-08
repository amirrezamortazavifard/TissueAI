import { Eye, EyeOff, Search, Trash2, X } from "lucide-react";
import { LabelmeShape, UI } from "../types";

interface ShapeInspectorListProps {
  shapes: LabelmeShape[];
  selShapeIdx: number;
  shapeFilter: string;
  setShapeFilter: (v: string) => void;
  onSelectShape: (idx: number) => void;
  onToggleVisibility: (idx: number) => void;
  onDeleteShape: (idx: number) => void;
}

export default function ShapeInspectorList({
  shapes,
  selShapeIdx,
  shapeFilter,
  setShapeFilter,
  onSelectShape,
  onToggleVisibility,
  onDeleteShape,
}: ShapeInspectorListProps) {
  return (
    <div className="custom-scrollbar" style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: 12 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8, gap: 6 }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: UI.text2, textTransform: "uppercase", letterSpacing: 0.5 }}>
          Annotations ({shapes.length})
        </span>
      </div>

      {shapes.length > 4 && (
        <div style={{ position: "relative", marginBottom: 8 }}>
          <Search size={12} style={{ position: "absolute", left: 8, top: "50%", transform: "translateY(-50%)", color: UI.text3 }} />
          <input
            value={shapeFilter}
            onChange={(e) => setShapeFilter(e.target.value)}
            placeholder="Filter by class or type..."
            style={{
              width: "100%",
              boxSizing: "border-box",
              padding: "4px 24px 4px 24px",
              fontSize: 11,
              background: UI.inputBg,
              border: `1px solid ${UI.border}`,
              borderRadius: 5,
              color: UI.text1,
            }}
          />
          {shapeFilter && (
            <button
              type="button"
              onClick={() => setShapeFilter("")}
              style={{
                position: "absolute",
                right: 5,
                top: "50%",
                transform: "translateY(-50%)",
                border: "none",
                background: "transparent",
                color: UI.text3,
                cursor: "pointer",
                padding: 2,
              }}
            >
              <X size={11} />
            </button>
          )}
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {shapes.length === 0 ? (
          <div
            style={{
              padding: "18px 12px",
              borderRadius: 8,
              border: `1px dashed ${UI.borderStrong}`,
              textAlign: "center",
              fontSize: 11.5,
              color: UI.text3,
              lineHeight: 1.5,
            }}
          >
            No annotations on this slide yet. Draw on the canvas or click <strong style={{ color: UI.text2 }}>Import ROIs</strong> above.
          </div>
        ) : (
          shapes
          .map((s, idx) => ({ s, idx }))
          .filter(({ s }) => {
            const q = shapeFilter.trim().toLowerCase();
            if (!q) return true;
            return s.label.toLowerCase().includes(q) || s.shape_type.toLowerCase().includes(q);
          })
          .map(({ s, idx }) => {
            const isSel = idx === selShapeIdx;
            return (
              <div
                key={s.id}
                onClick={() => onSelectShape(idx)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "6px 8px",
                  borderRadius: 6,
                  background: isSel ? "rgba(50, 213, 232, 0.16)" : UI.elevatedBg,
                  border: isSel ? `1px solid ${UI.accent}` : `1px solid ${UI.border}`,
                  cursor: "pointer",
                  fontSize: 12,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 6, overflow: "hidden" }}>
                  <span style={{ width: 9, height: 9, borderRadius: "50%", background: s.color, flexShrink: 0 }} />
                  <span style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {s.label}
                  </span>
                  <span style={{ fontSize: 10, color: UI.text3 }}>({s.shape_type})</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleVisibility(idx);
                    }}
                    style={{ border: "none", background: "transparent", color: UI.text2, cursor: "pointer", padding: 2 }}
                    title={s.visible ? "Hide" : "Show"}
                  >
                    {s.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteShape(idx);
                    }}
                    style={{ border: "none", background: "transparent", color: UI.danger, cursor: "pointer", padding: 2 }}
                    title="Delete"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
