interface RulersProps {
  zoom: number;
  panX: number;
  panY: number;
  canvasWidth: number;
  canvasHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  mouseX?: number;
  mouseY?: number;
  showRulers: boolean;
}

const RULER_SIZE = 20;

function pickNiceStep(zoom: number): { major: number; minorDiv: number } {
  const minPxBetweenMajors = 58;
  const candidates = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000];
  for (const step of candidates) {
    if (step * zoom >= minPxBetweenMajors) {
      return { major: step, minorDiv: step >= 50 ? 5 : 2 };
    }
  }
  return { major: 2000, minorDiv: 4 };
}

export default function Rulers({
  zoom,
  panX,
  panY,
  canvasWidth,
  canvasHeight,
  viewportWidth,
  viewportHeight,
  mouseX,
  mouseY,
  showRulers,
}: RulersProps) {
  if (!showRulers) return null;

  const { major, minorDiv } = pickNiceStep(zoom);
  const minor = major / minorDiv;

  const horizWidth = Math.max(0, viewportWidth - RULER_SIZE);
  const vertHeight = Math.max(0, viewportHeight - RULER_SIZE);

  // Convert ruler SVG local x -> image pixel ix: ix = (localX + RULER_SIZE - panX) / zoom
  const hMinCoord = Math.floor(((RULER_SIZE - panX) / zoom) / minor) * minor;
  const hMaxCoord = Math.ceil(((viewportWidth - panX) / zoom) / minor) * minor;
  const horizontalTicks: { pos: number; label?: number; isMajor: boolean; inCanvas: boolean }[] = [];
  for (let x = hMinCoord; x <= hMaxCoord; x = Math.round((x + minor) * 1000) / 1000) {
    const pos = x * zoom + panX - RULER_SIZE;
    if (pos < -40 || pos > horizWidth + 40) continue;
    const isMajor = Math.abs(Math.round(x / major) * major - x) < 0.001;
    horizontalTicks.push({
      pos,
      label: isMajor ? Math.round(x) : undefined,
      isMajor,
      inCanvas: x >= 0 && x <= canvasWidth,
    });
  }

  // Convert ruler SVG local y -> image pixel iy: iy = (localY + RULER_SIZE - panY) / zoom
  const vMinCoord = Math.floor(((RULER_SIZE - panY) / zoom) / minor) * minor;
  const vMaxCoord = Math.ceil(((viewportHeight - panY) / zoom) / minor) * minor;
  const verticalTicks: { pos: number; label?: number; isMajor: boolean; inCanvas: boolean }[] = [];
  for (let y = vMinCoord; y <= vMaxCoord; y = Math.round((y + minor) * 1000) / 1000) {
    const pos = y * zoom + panY - RULER_SIZE;
    if (pos < -40 || pos > vertHeight + 40) continue;
    const isMajor = Math.abs(Math.round(y / major) * major - y) < 0.001;
    verticalTicks.push({
      pos,
      label: isMajor ? Math.round(y) : undefined,
      isMajor,
      inCanvas: y >= 0 && y <= canvasHeight,
    });
  }

  // Canvas extent indicator bars on the rulers
  const canvasSpanX0 = Math.max(0, 0 * zoom + panX - RULER_SIZE);
  const canvasSpanX1 = Math.min(horizWidth, canvasWidth * zoom + panX - RULER_SIZE);
  const canvasSpanY0 = Math.max(0, 0 * zoom + panY - RULER_SIZE);
  const canvasSpanY1 = Math.min(vertHeight, canvasHeight * zoom + panY - RULER_SIZE);

  // Live cursor indicator position inside rulers
  const cursorRulerX = mouseX !== undefined ? mouseX * zoom + panX - RULER_SIZE : null;
  const cursorRulerY = mouseY !== undefined ? mouseY * zoom + panY - RULER_SIZE : null;

  return (
    <>
      {/* Top-Left Corner Box */}
      <div
        className="absolute top-0 left-0 bg-[#0B1220]/95 border-r border-b border-white/10 z-20 flex items-center justify-center select-none pointer-events-none"
        style={{ width: RULER_SIZE, height: RULER_SIZE }}
        title="Ruler Origin (px)"
      >
        <span className="text-[8px] font-mono text-[#8998AE] leading-none">px</span>
      </div>

      {/* Horizontal Ruler */}
      <div
        className="absolute top-0 right-0 bg-[#0B1220]/90 border-b border-white/10 z-10 overflow-hidden select-none pointer-events-none"
        style={{ left: RULER_SIZE, height: RULER_SIZE }}
      >
        <svg width="100%" height={RULER_SIZE}>
          {canvasSpanX1 > canvasSpanX0 && (
            <rect
              x={canvasSpanX0}
              y={RULER_SIZE - 2}
              width={canvasSpanX1 - canvasSpanX0}
              height={2}
              fill="rgba(50,213,232,0.45)"
            />
          )}
          {horizontalTicks.map((m, i) => (
            <g key={i}>
              <line
                x1={m.pos}
                y1={RULER_SIZE}
                x2={m.pos}
                y2={m.isMajor ? RULER_SIZE - 9 : RULER_SIZE - 4}
                stroke={m.inCanvas ? "rgba(232,238,248,0.42)" : "rgba(255,255,255,0.16)"}
                strokeWidth={m.isMajor ? 1 : 0.6}
              />
              {m.label !== undefined && (
                <text
                  x={m.pos + 3}
                  y={9}
                  fill={m.inCanvas ? "rgba(232,238,248,0.68)" : "rgba(255,255,255,0.28)"}
                  fontSize={8.5}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {m.label}
                </text>
              )}
            </g>
          ))}
          {cursorRulerX !== null && cursorRulerX >= 0 && cursorRulerX <= horizWidth && (
            <line
              x1={cursorRulerX}
              y1={0}
              x2={cursorRulerX}
              y2={RULER_SIZE}
              stroke="#32D5E8"
              strokeWidth={1.2}
            />
          )}
        </svg>
      </div>

      {/* Vertical Ruler */}
      <div
        className="absolute left-0 bottom-0 bg-[#0B1220]/90 border-r border-white/10 z-10 overflow-hidden select-none pointer-events-none"
        style={{ top: RULER_SIZE, width: RULER_SIZE }}
      >
        <svg width={RULER_SIZE} height="100%">
          {canvasSpanY1 > canvasSpanY0 && (
            <rect
              x={RULER_SIZE - 2}
              y={canvasSpanY0}
              width={2}
              height={canvasSpanY1 - canvasSpanY0}
              fill="rgba(50,213,232,0.45)"
            />
          )}
          {verticalTicks.map((m, i) => (
            <g key={i}>
              <line
                x1={RULER_SIZE}
                y1={m.pos}
                x2={m.isMajor ? RULER_SIZE - 9 : RULER_SIZE - 4}
                y2={m.pos}
                stroke={m.inCanvas ? "rgba(232,238,248,0.42)" : "rgba(255,255,255,0.16)"}
                strokeWidth={m.isMajor ? 1 : 0.6}
              />
              {m.label !== undefined && (
                <text
                  x={9}
                  y={m.pos - 3}
                  fill={m.inCanvas ? "rgba(232,238,248,0.68)" : "rgba(255,255,255,0.28)"}
                  fontSize={8.5}
                  fontFamily="JetBrains Mono, monospace"
                  transform={`rotate(-90, 9, ${m.pos - 3})`}
                >
                  {m.label}
                </text>
              )}
            </g>
          ))}
          {cursorRulerY !== null && cursorRulerY >= 0 && cursorRulerY <= vertHeight && (
            <line
              x1={0}
              y1={cursorRulerY}
              x2={RULER_SIZE}
              y2={cursorRulerY}
              stroke="#32D5E8"
              strokeWidth={1.2}
            />
          )}
        </svg>
      </div>
    </>
  );
}
