import { useState } from "react";
import { CheckCircle2, ShieldCheck } from "lucide-react";
import { ImageItem, UI } from "../types";

interface DatasetFilmstripProps {
  images: ImageItem[];
  selImgIdx: number;
  currentShapesCount: number;
  onSelectImage: (idx: number) => void;
  onToggleVerifiedNegative?: (idx: number) => void;
}

export default function DatasetFilmstrip({
  images,
  selImgIdx,
  currentShapesCount,
  onSelectImage,
  onToggleVerifiedNegative,
}: DatasetFilmstripProps) {
  const [filter, setFilter] = useState<"all" | "labeled" | "unlabeled">("all");
  if (images.length === 0) return null;

  const annotatedCount = images.filter(
    (im, idx) => (idx === selImgIdx ? currentShapesCount > 0 : (im.label_count ?? 0) > 0 || im.has_labels)
  ).length;

  const filtered = images
    .map((im, idx) => ({ im, idx }))
    .filter(({ im, idx }) => {
      const count = idx === selImgIdx ? currentShapesCount : (im.label_count ?? 0);
      const has = count > 0 || !!im.has_labels || !!im.verified_negative;
      if (filter === "labeled") return has;
      if (filter === "unlabeled") return !has;
      return true;
    });

  return (
    <div
      style={{
        width: 184,
        borderRight: `1px solid ${UI.border}`,
        background: UI.cardBg,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          padding: "8px 10px 6px",
          borderBottom: `1px solid ${UI.border}`,
          display: "flex",
          flexDirection: "column",
          gap: 6,
        }}
      >
        <div
          style={{
            fontSize: 11,
            fontWeight: 700,
            color: UI.text2,
            textTransform: "uppercase",
            letterSpacing: 0.5,
          }}
        >
          Dataset ({annotatedCount}/{images.length})
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 2, background: UI.panelBg, padding: 2, borderRadius: 6 }}>
          {(["all", "unlabeled", "labeled"] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              style={{
                border: "none",
                borderRadius: 4,
                padding: "2px 4px",
                fontSize: 9.5,
                fontWeight: filter === f ? 700 : 500,
                cursor: "pointer",
                background: filter === f ? "rgba(50,213,232,0.16)" : "transparent",
                color: filter === f ? UI.accent : UI.text3,
                textTransform: "capitalize",
              }}
            >
              {f === "unlabeled" ? "Todo" : f === "labeled" ? "Done" : "All"}
            </button>
          ))}
        </div>
      </div>
      <div
        className="custom-scrollbar"
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          padding: 6,
          display: "flex",
          flexDirection: "column",
          gap: 4,
        }}
      >
        {filtered.map(({ im, idx }) => {
          const isActive = idx === selImgIdx;
          const count = isActive ? currentShapesCount : (im.label_count ?? 0);
          return (
            <button
              key={im.path}
              type="button"
              onClick={() => onSelectImage(idx)}
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "flex-start",
                gap: 2,
                padding: "6px 8px",
                borderRadius: 6,
                border: isActive ? `1px solid ${UI.accent}` : `1px solid ${UI.border}`,
                background: isActive ? "rgba(50, 213, 232, 0.12)" : UI.panelBg,
                color: UI.text1,
                cursor: "pointer",
                textAlign: "left",
                width: "100%",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", gap: 4 }}>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: isActive ? 700 : 500,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {im.name}
                </span>
                <div style={{ display: "flex", alignItems: "center", gap: 3, flexShrink: 0 }}>
                  {count === 0 && onToggleVerifiedNegative && (
                    <span
                      role="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleVerifiedNegative(idx);
                      }}
                      title={im.verified_negative ? "Verified Negative (Background)" : "Mark as Verified Negative"}
                      style={{
                        display: "inline-flex",
                        color: im.verified_negative ? UI.accent : UI.text3,
                        opacity: im.verified_negative ? 1 : 0.45,
                      }}
                    >
                      <ShieldCheck size={12} />
                    </span>
                  )}
                  {count > 0 && <CheckCircle2 size={12} style={{ color: UI.success, flexShrink: 0 }} />}
                </div>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", width: "100%", fontSize: 10, color: UI.text3 }}>
                <span>{im.width > 0 ? `${im.width}×${im.height}` : "…"}</span>
                <span>{count > 0 ? `${count} obj` : im.verified_negative ? "Neg ✓" : "0 obj"}</span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
