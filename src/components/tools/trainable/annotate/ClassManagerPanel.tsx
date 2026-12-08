import React, { useState } from "react";
import { Plus, X, Pencil, Check } from "lucide-react";
import { TrainingClass, UI } from "../types";

interface ClassManagerPanelProps {
  classes: TrainingClass[];
  selLabel: string;
  selShapeIdx: number;
  classCounts?: Record<string, number>;
  showNewClass: boolean;
  setShowNewClass: (v: boolean) => void;
  newClassName: string;
  setNewClassName: (v: string) => void;
  onAssignClass: (name: string) => void;
  onAddNewClass: () => void;
  onDeleteClass: (className: string) => void;
  onRenameClass?: (oldName: string, newName: string) => void;
  onRecolorClass?: (className: string, color: string) => void;
  btnPrimary: React.CSSProperties;
}

export default function ClassManagerPanel({
  classes,
  selLabel,
  selShapeIdx,
  classCounts = {},
  showNewClass,
  setShowNewClass,
  newClassName,
  setNewClassName,
  onAssignClass,
  onAddNewClass,
  onDeleteClass,
  onRenameClass,
  onRecolorClass,
  btnPrimary,
}: ClassManagerPanelProps) {
  const [editingName, setEditingName] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");

  const commitRename = (oldName: string) => {
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== oldName && onRenameClass) {
      onRenameClass(oldName, trimmed);
    }
    setEditingName(null);
  };

  return (
    <div style={{ padding: 12, borderBottom: `1px solid ${UI.border}` }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: UI.text2, textTransform: "uppercase", letterSpacing: 0.5 }}>
          Classes {selShapeIdx >= 0 ? "(Click assigns shape)" : "(Keys 1–9)"}
        </span>
      </div>
      <div
        className="custom-scrollbar"
        style={{ display: "flex", flexWrap: "wrap", gap: 4, maxHeight: 150, overflowY: "auto", paddingRight: 2 }}
      >
        {classes.map((c, idx) => {
          const active = selLabel === c.name;
          const isBg = c.name.toLowerCase() === "background";
          const canDelete = classes.length > 2 && !isBg;
          const cnt = classCounts[c.name] ?? 0;
          const isEditing = editingName === c.name;

          if (isEditing) {
            return (
              <div
                key={c.id}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 3,
                  padding: "2px 6px",
                  borderRadius: 12,
                  border: `1px solid ${UI.accent}`,
                  background: UI.inputBg,
                }}
              >
                <input
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitRename(c.name);
                    if (e.key === "Escape") setEditingName(null);
                  }}
                  style={{
                    width: 78,
                    fontSize: 11,
                    background: "transparent",
                    border: "none",
                    outline: "none",
                    color: UI.text1,
                  }}
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => commitRename(c.name)}
                  style={{ border: "none", background: "transparent", color: UI.accent, cursor: "pointer", padding: 0 }}
                >
                  <Check size={11} />
                </button>
              </div>
            );
          }

          return (
            <div
              key={c.id}
              style={{
                display: "inline-flex",
                alignItems: "center",
                borderRadius: 12,
                border: active ? `1.5px solid ${c.color}` : `1px solid ${UI.borderStrong}`,
                background: active ? `${c.color}28` : UI.panelBg,
              }}
            >
              {onRecolorClass ? (
                <label
                  title="Change class color"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    paddingLeft: 7,
                    cursor: "pointer",
                  }}
                >
                  <span style={{ width: 8, height: 8, borderRadius: "50%", background: c.color }} />
                  <input
                    type="color"
                    value={c.color}
                    onChange={(e) => onRecolorClass(c.name, e.target.value)}
                    style={{ position: "absolute", opacity: 0, width: 0, height: 0, pointerEvents: "none" }}
                  />
                </label>
              ) : (
                <span style={{ width: 8, height: 8, borderRadius: "50%", background: c.color, marginLeft: 7 }} />
              )}
              <button
                type="button"
                onClick={() => onAssignClass(c.name)}
                title={idx < 9 ? `Shortcut: ${idx + 1}` : undefined}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                  padding: "4px 5px",
                  border: "none",
                  background: "transparent",
                  color: UI.text1,
                  cursor: "pointer",
                  fontSize: 11,
                  fontWeight: active ? 700 : 400,
                }}
              >
                {idx < 9 && (
                  <span style={{ fontSize: 9, color: UI.text3, fontFamily: "monospace" }}>{idx + 1}</span>
                )}
                <span>{c.name}</span>
                {cnt > 0 && (
                  <span
                    style={{
                      fontSize: 9,
                      padding: "0 4px",
                      borderRadius: 8,
                      background: "rgba(255,255,255,0.08)",
                      color: UI.text2,
                      fontFamily: "monospace",
                    }}
                  >
                    {cnt}
                  </span>
                )}
              </button>
              {onRenameClass && !isBg && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditingName(c.name);
                    setDraftName(c.name);
                  }}
                  title={`Rename class ${c.name}`}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    padding: "2px 2px",
                    border: "none",
                    background: "transparent",
                    color: UI.text3,
                    cursor: "pointer",
                  }}
                >
                  <Pencil size={9} />
                </button>
              )}
              {canDelete && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteClass(c.name);
                  }}
                  title={`Remove class ${c.name}`}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    padding: "2px 6px 2px 2px",
                    border: "none",
                    background: "transparent",
                    color: UI.text3,
                    cursor: "pointer",
                  }}
                >
                  <X size={10} />
                </button>
              )}
            </div>
          );
        })}

        {showNewClass ? (
          <div style={{ display: "flex", gap: 4, marginTop: 4 }}>
            <input
              value={newClassName}
              onChange={(e) => setNewClassName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && onAddNewClass()}
              placeholder="Class name..."
              style={{
                width: 100,
                padding: "3px 6px",
                fontSize: 11,
                background: UI.inputBg,
                border: `1px solid ${UI.borderStrong}`,
                borderRadius: 4,
                color: UI.text1,
              }}
              autoFocus
            />
            <button type="button" onClick={onAddNewClass} style={{ ...btnPrimary, padding: "2px 8px", fontSize: 11 }}>
              Add
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setShowNewClass(true)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 4,
              padding: "4px 8px",
              borderRadius: 12,
              border: `1px dashed ${UI.borderStrong}`,
              background: "transparent",
              color: UI.text2,
              cursor: "pointer",
              fontSize: 11,
            }}
          >
            <Plus size={12} /> New
          </button>
        )}
      </div>
    </div>
  );
}
