import { Point, BrushType } from "../Utils/types";

export interface BrushOptions {
  opacity?: number;  // 1..100
  hardness?: number; // 0..100
}

export function drawBrushStroke(
  ctx: CanvasRenderingContext2D,
  from: Point,
  to: Point,
  color: string,
  thickness: number,
  brushType: BrushType,
  options: BrushOptions = {}
): void {
  const opacity = Math.max(0.02, Math.min(1, (options.opacity ?? 100) / 100));
  const hardness = Math.max(0, Math.min(100, options.hardness ?? 100));

  switch (brushType) {
    case "default":
      drawDefaultBrush(ctx, from, to, color, thickness, opacity, hardness);
      break;
    case "soft":
      drawDefaultBrush(ctx, from, to, color, thickness, opacity * 0.75, Math.min(hardness, 25));
      break;
    case "watercolor":
      drawWatercolorBrush(ctx, from, to, color, thickness, opacity);
      break;
    case "crayon":
      drawCrayonBrush(ctx, from, to, color, thickness, opacity);
      break;
    case "airbrush":
      drawAirbrush(ctx, to, color, thickness, opacity);
      break;
    case "calligraphy":
      drawCalligraphyBrush(ctx, from, to, color, thickness, opacity);
      break;
    case "marker":
      drawMarkerBrush(ctx, from, to, color, thickness, opacity);
      break;
    case "stipple":
      drawStippleBrush(ctx, from, to, color, thickness, opacity);
      break;
  }
}

function drawDefaultBrush(
  ctx: CanvasRenderingContext2D,
  from: Point,
  to: Point,
  color: string,
  thickness: number,
  opacity: number,
  hardness: number
): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.strokeStyle = color;
  ctx.lineWidth = thickness;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.globalAlpha = opacity;
  if (hardness < 90) {
    ctx.shadowColor = color;
    ctx.shadowBlur = ((100 - hardness) / 100) * thickness * 0.65;
  }
  ctx.stroke();
  ctx.restore();
}

function drawWatercolorBrush(
  ctx: CanvasRenderingContext2D,
  from: Point,
  to: Point,
  color: string,
  thickness: number,
  opacity: number
): void {
  const rgb = hexToRgb(color);
  ctx.save();
  for (let i = 0; i < 5; i++) {
    const offsetX = (Math.random() - 0.5) * thickness * 0.45;
    const offsetY = (Math.random() - 0.5) * thickness * 0.45;
    const alpha = (0.06 + Math.random() * 0.1) * opacity;
    const size = thickness * (0.75 + Math.random() * 0.65);

    ctx.beginPath();
    ctx.moveTo(from.x + offsetX, from.y + offsetY);
    ctx.lineTo(to.x + offsetX, to.y + offsetY);
    ctx.strokeStyle = `rgba(${rgb.r},${rgb.g},${rgb.b},${alpha})`;
    ctx.lineWidth = size;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();
  }
  ctx.restore();
}

function drawCrayonBrush(
  ctx: CanvasRenderingContext2D,
  from: Point,
  to: Point,
  color: string,
  thickness: number,
  opacity: number
): void {
  const rgb = hexToRgb(color);
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  const steps = Math.max(1, Math.floor(dist / 2));
  ctx.save();
  for (let i = 0; i < steps; i++) {
    const t = i / steps;
    const x = from.x + (to.x - from.x) * t + (Math.random() - 0.5) * thickness * 0.35;
    const y = from.y + (to.y - from.y) * t + (Math.random() - 0.5) * thickness * 0.35;
    const alpha = (0.25 + Math.random() * 0.45) * opacity;
    const size = thickness * (0.3 + Math.random() * 0.65);

    ctx.beginPath();
    ctx.arc(x, y, size / 2, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${rgb.r},${rgb.g},${rgb.b},${alpha})`;
    ctx.fill();
  }
  ctx.restore();
}

function drawAirbrush(
  ctx: CanvasRenderingContext2D,
  point: Point,
  color: string,
  thickness: number,
  opacity: number
): void {
  const rgb = hexToRgb(color);
  const density = Math.max(8, Math.floor(thickness * 2.2));
  ctx.save();
  for (let i = 0; i < density; i++) {
    const angle = Math.random() * Math.PI * 2;
    const r = Math.random() * thickness;
    const x = point.x + Math.cos(angle) * r;
    const y = point.y + Math.sin(angle) * r;
    const alpha = (0.08 + Math.random() * 0.28) * opacity;

    ctx.beginPath();
    ctx.arc(x, y, 1.1, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${rgb.r},${rgb.g},${rgb.b},${alpha})`;
    ctx.fill();
  }
  ctx.restore();
}

function drawStippleBrush(
  ctx: CanvasRenderingContext2D,
  from: Point,
  to: Point,
  color: string,
  thickness: number,
  opacity: number
): void {
  const rgb = hexToRgb(color);
  const count = Math.max(6, Math.floor(thickness * 1.5));
  const midX = (from.x + to.x) * 0.5;
  const midY = (from.y + to.y) * 0.5;
  ctx.save();
  for (let i = 0; i < count; i++) {
    const rad = Math.random() * thickness * 0.7;
    const a = Math.random() * Math.PI * 2;
    const dotR = 0.7 + Math.random() * Math.max(1.2, thickness * 0.12);
    ctx.beginPath();
    ctx.arc(midX + Math.cos(a) * rad, midY + Math.sin(a) * rad, dotR, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${rgb.r},${rgb.g},${rgb.b},${(0.45 + Math.random() * 0.45) * opacity})`;
    ctx.fill();
  }
  ctx.restore();
}

function drawCalligraphyBrush(
  ctx: CanvasRenderingContext2D,
  from: Point,
  to: Point,
  color: string,
  thickness: number,
  opacity: number
): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.strokeStyle = color;
  ctx.lineWidth = thickness;
  ctx.lineCap = "butt";
  ctx.lineJoin = "miter";
  ctx.globalAlpha = opacity * 0.9;
  ctx.stroke();
  ctx.restore();
}

function drawMarkerBrush(
  ctx: CanvasRenderingContext2D,
  from: Point,
  to: Point,
  color: string,
  thickness: number,
  opacity: number
): void {
  const rgb = hexToRgb(color);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.strokeStyle = `rgba(${rgb.r},${rgb.g},${rgb.b},${0.55 * opacity})`;
  ctx.lineWidth = thickness * 1.4;
  ctx.lineCap = "square";
  ctx.lineJoin = "miter";
  ctx.globalCompositeOperation = "multiply";
  ctx.stroke();
  ctx.restore();
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result
    ? {
        r: parseInt(result[1], 16),
        g: parseInt(result[2], 16),
        b: parseInt(result[3], 16),
      }
    : { r: 0, g: 0, b: 0 };
}

export function drawPencilStroke(
  ctx: CanvasRenderingContext2D,
  from: Point,
  to: Point,
  color: string,
  thickness: number = 1
): void {
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.beginPath();
  ctx.moveTo(Math.round(from.x), Math.round(from.y));
  ctx.lineTo(Math.round(to.x), Math.round(to.y));
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, thickness);
  ctx.lineCap = "square";
  ctx.lineJoin = "miter";
  ctx.stroke();
  ctx.restore();
}
