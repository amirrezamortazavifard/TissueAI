import { useEffect, useRef, useState } from "react";
import { Selection } from "../Utils/types";

interface SelectionOverlayProps {
  selection: Selection | null;
  zoom: number;
  onUpdate?: (sel: Selection | null) => void;
}

type DragKind = "move" | "nw" | "ne" | "sw" | "se";

export default function SelectionOverlay({ selection, zoom, onUpdate }: SelectionOverlayProps) {
  const animFrame = useRef(0);
  const [dashOffset, setDashOffset] = useState(0);
  const dragRef = useRef<{
    kind: DragKind;
    startX: number;
    startY: number;
    origRect: { x: number; y: number; w: number; h: number };
  } | null>(null);

  useEffect(() => {
    if (!selection) return;
    let running = true;
    const animate = () => {
      if (!running) return;
      setDashOffset((p) => (p + 0.5) % 20);
      animFrame.current = requestAnimationFrame(animate);
    };
    animFrame.current = requestAnimationFrame(animate);
    return () => {
      running = false;
      cancelAnimationFrame(animFrame.current);
    };
  }, [selection]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const d = dragRef.current;
      if (!d || !selection || !onUpdate) return;
      const dx = (e.clientX - d.startX) / (zoom || 1);
      const dy = (e.clientY - d.startY) / (zoom || 1);
      let { x, y, w, h } = d.origRect;

      if (d.kind === "move") {
        x = Math.max(0, x + dx);
        y = Math.max(0, y + dy);
      } else if (d.kind === "se") {
        w = Math.max(4, w + dx);
        h = Math.max(4, h + dy);
      } else if (d.kind === "nw") {
        const nx = Math.min(x + w - 4, x + dx);
        const ny = Math.min(y + h - 4, y + dy);
        w = w + (x - nx);
        h = h + (y - ny);
        x = nx;
        y = ny;
      } else if (d.kind === "ne") {
        const ny = Math.min(y + h - 4, y + dy);
        w = Math.max(4, w + dx);
        h = h + (y - ny);
        y = ny;
      } else if (d.kind === "sw") {
        const nx = Math.min(x + w - 4, x + dx);
        w = w + (x - nx);
        h = Math.max(4, h + dy);
        x = nx;
      }

      onUpdate({ ...selection, rect: { x, y, w, h } });
    };

    const onUp = () => {
      dragRef.current = null;
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [selection, zoom, onUpdate]);

  if (!selection) return null;

  const { rect } = selection;

  const beginDrag = (kind: DragKind, e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    dragRef.current = {
      kind,
      startX: e.clientX,
      startY: e.clientY,
      origRect: { ...rect },
    };
  };

  return (
    <div
      className="absolute pointer-events-none"
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.w,
        height: rect.h,
        zIndex: 10000,
      }}
    >
      {/* Crisp SVG marching-ants perimeter (interior stays transparent!) */}
      <svg
        width="100%"
        height="100%"
        className="overflow-visible pointer-events-auto cursor-move"
        onMouseDown={(e) => beginDrag("move", e)}
      >
        <rect
          x={0}
          y={0}
          width="100%"
          height="100%"
          fill="rgba(50, 213, 232, 0.05)"
          stroke="#080D18"
          strokeWidth={2 / zoom}
        />
        <rect
          x={0}
          y={0}
          width="100%"
          height="100%"
          fill="none"
          stroke="#32D5E8"
          strokeWidth={2 / zoom}
          strokeDasharray={`${6 / zoom} ${4 / zoom}`}
          strokeDashoffset={dashOffset / zoom}
        />
      </svg>

      {/* Dimension Tag */}
      <div
        className="absolute left-0 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold whitespace-nowrap pointer-events-none"
        style={{
          top: -20 / zoom,
          transform: `scale(${1 / zoom})`,
          transformOrigin: "bottom left",
          background: "rgba(8, 13, 24, 0.9)",
          color: "#32D5E8",
          border: "1px solid rgba(50, 213, 232, 0.45)",
        }}
      >
        {Math.round(rect.w)} × {Math.round(rect.h)} px
      </div>

      {/* Corner Handles */}
      {(
        [
          { kind: "nw", style: { top: -4 / zoom, left: -4 / zoom, cursor: "nw-resize" } },
          { kind: "ne", style: { top: -4 / zoom, right: -4 / zoom, cursor: "ne-resize" } },
          { kind: "sw", style: { bottom: -4 / zoom, left: -4 / zoom, cursor: "sw-resize" } },
          { kind: "se", style: { bottom: -4 / zoom, right: -4 / zoom, cursor: "se-resize" } },
        ] as const
      ).map(({ kind, style }) => (
        <div
          key={kind}
          onMouseDown={(e) => beginDrag(kind, e)}
          className="absolute bg-white border border-[#32D5E8] rounded-sm pointer-events-auto"
          style={{
            ...style,
            width: 8 / zoom,
            height: 8 / zoom,
          }}
        />
      ))}
    </div>
  );
}
