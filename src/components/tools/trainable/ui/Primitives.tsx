import React from "react";
import { UI } from "../types";

export function ToggleSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      style={{
        position: "relative",
        display: "inline-flex",
        alignItems: "center",
        width: 32,
        height: 18,
        borderRadius: 99,
        padding: 0,
        cursor: "pointer",
        flexShrink: 0,
        background: checked ? UI.accent : UI.inputBg,
        border: `1px solid ${checked ? UI.accent : UI.borderStrong}`,
        transition: "all 0.15s ease",
      }}
    >
      <span
        style={{
          width: 12,
          height: 12,
          borderRadius: "50%",
          background: checked ? "#080D18" : UI.text3,
          transform: checked ? "translateX(16px)" : "translateX(2px)",
          transition: "transform 0.15s ease",
        }}
      />
    </button>
  );
}

export function SectionCard({
  title,
  children,
  accentBorder,
}: {
  title?: string;
  children: React.ReactNode;
  accentBorder?: string;
}) {
  return (
    <div
      style={{
        padding: 12,
        background: UI.elevatedBg,
        borderRadius: 8,
        border: `1px solid ${accentBorder || UI.border}`,
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      {title && (
        <div
          style={{
            fontSize: 10.5,
            fontWeight: 700,
            color: UI.text3,
            textTransform: "uppercase",
            letterSpacing: 0.5,
          }}
        >
          {title}
        </div>
      )}
      {children}
    </div>
  );
}
