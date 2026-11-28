import { Point } from "./types";

export function getCanvasCoords(
  e: React.MouseEvent,
  _zoom?: number,
  _panX?: number,
  _panY?: number
): Point {
  const target = e.currentTarget as HTMLElement;
  const rect = target.getBoundingClientRect();
  const mouseX = e.clientX - rect.left;
  const mouseY = e.clientY - rect.top;
  const widthRatio = (target as HTMLCanvasElement).width ? (target as HTMLCanvasElement).width / rect.width : 1 / (_zoom || 1);
  const heightRatio = (target as HTMLCanvasElement).height ? (target as HTMLCanvasElement).height / rect.height : 1 / (_zoom || 1);
  return {
    x: mouseX * widthRatio,
    y: mouseY * heightRatio,
  };
}

export function hexToRgb(hex: string): { r: number; g: number; b: number; a: number } {
  if (hex === "transparent") {
    return { r: 0, g: 0, b: 0, a: 0 };
  }
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (result) {
    return {
      r: parseInt(result[1], 16),
      g: parseInt(result[2], 16),
      b: parseInt(result[3], 16),
      a: 255,
    };
  }
  return { r: 0, g: 0, b: 0, a: 255 };
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

export function colorMatch(
  c1: { r: number; g: number; b: number; a: number },
  c2: { r: number; g: number; b: number; a: number },
  tolerance: number = 0
): boolean {
  return (
    Math.abs(c1.r - c2.r) <= tolerance &&
    Math.abs(c1.g - c2.g) <= tolerance &&
    Math.abs(c1.b - c2.b) <= tolerance &&
    Math.abs(c1.a - c2.a) <= tolerance
  );
}

export function getPixelColor(
  data: Uint8ClampedArray,
  x: number,
  y: number,
  width: number
): { r: number; g: number; b: number; a: number } {
  const idx = (y * width + x) * 4;
  return { r: data[idx], g: data[idx + 1], b: data[idx + 2], a: data[idx + 3] };
}

export function setPixelColor(
  data: Uint8ClampedArray,
  x: number,
  y: number,
  color: { r: number; g: number; b: number; a: number },
  width: number
): void {
  const idx = (y * width + x) * 4;
  data[idx] = color.r;
  data[idx + 1] = color.g;
  data[idx + 2] = color.b;
  data[idx + 3] = color.a;
}

export function floodFill(
  ctx: CanvasRenderingContext2D,
  startX: number,
  startY: number,
  fillColor: string,
  tolerance: number = 0
): void {
  const canvas = ctx.canvas;
  const width = canvas.width;
  const height = canvas.height;
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  const sx = Math.floor(startX);
  const sy = Math.floor(startY);
  if (sx < 0 || sx >= width || sy < 0 || sy >= height) return;

  const targetColor = getPixelColor(data, sx, sy, width);
  const fill = hexToRgb(fillColor);
  if (colorMatch(targetColor, fill, 0)) return;

  // Iterative BFS with head index (O(1) dequeue vs Array.shift O(n)!)
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  queue[tail++] = sy * width + sx;

  const visited = new Uint8Array(width * height);
  visited[sy * width + sx] = 1;

  while (head < tail) {
    const pos = queue[head++];
    const x = pos % width;
    const y = (pos - x) / width;
    const currentColor = getPixelColor(data, x, y, width);

    if (colorMatch(currentColor, targetColor, tolerance)) {
      setPixelColor(data, x, y, fill, width);

      if (x > 0) {
        const n = pos - 1;
        if (!visited[n]) { visited[n] = 1; queue[tail++] = n; }
      }
      if (x + 1 < width) {
        const n = pos + 1;
        if (!visited[n]) { visited[n] = 1; queue[tail++] = n; }
      }
      if (y > 0) {
        const n = pos - width;
        if (!visited[n]) { visited[n] = 1; queue[tail++] = n; }
      }
      if (y + 1 < height) {
        const n = pos + width;
        if (!visited[n]) { visited[n] = 1; queue[tail++] = n; }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

/** Real Magic Wand region growing returning bounding box & pixel count */
export function magicWandSelect(
  ctx: CanvasRenderingContext2D,
  startX: number,
  startY: number,
  tolerance: number
): { x: number; y: number; w: number; h: number; pixelCount: number } | null {
  const width = ctx.canvas.width;
  const height = ctx.canvas.height;
  const sx = Math.floor(startX);
  const sy = Math.floor(startY);
  if (sx < 0 || sx >= width || sy < 0 || sy >= height) return null;

  const data = ctx.getImageData(0, 0, width, height).data;
  const target = getPixelColor(data, sx, sy, width);

  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  const startPos = sy * width + sx;
  visited[startPos] = 1;
  queue[tail++] = startPos;

  let minX = sx;
  let maxX = sx;
  let minY = sy;
  let maxY = sy;
  let pixelCount = 0;

  while (head < tail) {
    const pos = queue[head++];
    const x = pos % width;
    const y = (pos - x) / width;
    const c = getPixelColor(data, x, y, width);
    if (!colorMatch(c, target, tolerance)) continue;

    pixelCount++;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;

    if (x > 0) {
      const n = pos - 1;
      if (!visited[n]) { visited[n] = 1; queue[tail++] = n; }
    }
    if (x + 1 < width) {
      const n = pos + 1;
      if (!visited[n]) { visited[n] = 1; queue[tail++] = n; }
    }
    if (y > 0) {
      const n = pos - width;
      if (!visited[n]) { visited[n] = 1; queue[tail++] = n; }
    }
    if (y + 1 < height) {
      const n = pos + width;
      if (!visited[n]) { visited[n] = 1; queue[tail++] = n; }
    }
  }

  if (pixelCount === 0) return null;
  return {
    x: minX,
    y: minY,
    w: Math.max(2, maxX - minX + 1),
    h: Math.max(2, maxY - minY + 1),
    pixelCount,
  };
}
