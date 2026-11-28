import { useRef, forwardRef, useImperativeHandle, useState } from "react";
import { Layer, ImageAdjustments, CANVAS_BLEND_MODE_MAP } from "../Utils/types";

interface DrawingCanvasProps {
  width: number;
  height: number;
  zoom: number;
  visible: boolean;
  layers: Layer[];
  activeLayerId: string;
  adjustments?: ImageAdjustments;
}

export interface DrawingCanvasHandle {
  getOverlayCtx: () => CanvasRenderingContext2D | null;
  clearOverlay: () => void;
  commitToActiveLayer: () => void;
  getActiveCanvas: () => HTMLCanvasElement | null;
  getOverlayCanvas: () => HTMLCanvasElement | null;
  getCompositeCanvas: () => HTMLCanvasElement | null;
  loadMainImage: (base64: string, targetLayerId?: string) => Promise<void>;
  copyLayerPixels: (srcLayerId: string, destLayerId: string) => void;
  mergeLayerDown: (upperId: string, lowerId: string) => void;
  flattenLayers: (targetId: string) => void;
  bakeAdjustmentsToActiveLayer: (adj: ImageAdjustments) => void;
  captureThumbnails: () => { layerThumbs: Record<string, string>; compositeThumb: string };
  resizeAll: (w: number, h: number) => void;
  getLayerCanvas: (id: string) => HTMLCanvasElement | null;
  forceRender: () => void;
}

export function buildAdjustmentCssFilter(adj?: ImageAdjustments): string {
  if (!adj) return "none";
  const stainDelta = (adj.stainIntensity - 50) * 0.6;
  const bright = Math.max(5, 100 + adj.brightness + adj.exposure * 0.6 + adj.lightness * 0.4 + (adj.gamma - 1) * 18);
  const cont = Math.max(5, 100 + adj.contrast + stainDelta * 0.5);
  const sat = Math.max(0, 100 + adj.saturation + stainDelta);
  return `brightness(${bright / 100}) contrast(${cont / 100}) hue-rotate(${adj.hue}deg) saturate(${sat / 100})`;
}

const DrawingCanvas = forwardRef<DrawingCanvasHandle, DrawingCanvasProps>(
  ({ width, height, zoom, visible, layers, activeLayerId, adjustments }, ref) => {
    const layerCanvasesRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
    const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
    const compositeCanvasRef = useRef<HTMLCanvasElement>(null);
    const [, setTick] = useState(0);

    const filterString = buildAdjustmentCssFilter(adjustments);

    useImperativeHandle(ref, () => ({
      getOverlayCtx: () => overlayCanvasRef.current?.getContext("2d") || null,

      clearOverlay: () => {
        const canvas = overlayCanvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      },

      commitToActiveLayer: () => {
        const activeCanvas = layerCanvasesRef.current.get(activeLayerId);
        const overlay = overlayCanvasRef.current;
        if (!activeCanvas || !overlay) return;
        const activeCtx = activeCanvas.getContext("2d");
        if (activeCtx) {
          activeCtx.drawImage(overlay, 0, 0);
        }
        const overlayCtx = overlay.getContext("2d");
        if (overlayCtx) overlayCtx.clearRect(0, 0, overlay.width, overlay.height);
      },

      getActiveCanvas: () => layerCanvasesRef.current.get(activeLayerId) || null,

      getOverlayCanvas: () => overlayCanvasRef.current,

      getCompositeCanvas: () => {
        if (!compositeCanvasRef.current) {
          compositeCanvasRef.current = document.createElement("canvas");
        }
        const c = compositeCanvasRef.current;
        c.width = width;
        c.height = height;
        const ctx = c.getContext("2d");
        if (!ctx) return null;

        ctx.clearRect(0, 0, width, height);

        const layersBottomToTop = [...layers].reverse();
        layersBottomToTop.forEach((layer) => {
          if (!layer.visible) return;
          const layerCanvas = layerCanvasesRef.current.get(layer.id);
          if (layerCanvas && layerCanvas.width > 0 && layerCanvas.height > 0) {
            ctx.save();
            ctx.globalAlpha = layer.opacity / 100;
            ctx.globalCompositeOperation =
              CANVAS_BLEND_MODE_MAP[layer.blendMode as keyof typeof CANVAS_BLEND_MODE_MAP] || "source-over";
            ctx.filter = filterString;
            ctx.drawImage(layerCanvas, 0, 0);
            ctx.restore();
          }
        });

        ctx.globalAlpha = 1.0;
        ctx.globalCompositeOperation = "source-over";
        ctx.filter = "none";
        return c;
      },

      loadMainImage: (base64: string, targetLayerId?: string) => {
        return new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            let retries = 0;
            const draw = () => {
              const idToUse = targetLayerId || activeLayerId || (layers.length > 0 ? layers[0].id : null);
              const canvas = idToUse ? layerCanvasesRef.current.get(idToUse) : null;

              if (!canvas && retries < 20) {
                retries++;
                requestAnimationFrame(draw);
                return;
              }

              layerCanvasesRef.current.forEach((c) => {
                if (c.width !== img.width) c.width = img.width;
                if (c.height !== img.height) c.height = img.height;
              });
              if (overlayCanvasRef.current) {
                if (overlayCanvasRef.current.width !== img.width) overlayCanvasRef.current.width = img.width;
                if (overlayCanvasRef.current.height !== img.height) overlayCanvasRef.current.height = img.height;
              }

              const targetCanvas =
                canvas ||
                (layerCanvasesRef.current.size > 0
                  ? Array.from(layerCanvasesRef.current.values())[0]
                  : null);
              if (targetCanvas) {
                const ctx = targetCanvas.getContext("2d");
                if (ctx) {
                  ctx.clearRect(0, 0, img.width, img.height);
                  ctx.drawImage(img, 0, 0);
                }
              }
              resolve();
            };
            requestAnimationFrame(draw);
          };
          img.src = base64;
        });
      },

      copyLayerPixels: (srcLayerId: string, destLayerId: string) => {
        let retries = 0;
        const attempt = () => {
          const src = layerCanvasesRef.current.get(srcLayerId);
          const dst = layerCanvasesRef.current.get(destLayerId);
          if ((!src || !dst) && retries < 15) {
            retries++;
            requestAnimationFrame(attempt);
            return;
          }
          if (src && dst) {
            dst.width = src.width;
            dst.height = src.height;
            const dctx = dst.getContext("2d");
            if (dctx) {
              dctx.clearRect(0, 0, dst.width, dst.height);
              dctx.drawImage(src, 0, 0);
            }
          }
        };
        requestAnimationFrame(attempt);
      },

      mergeLayerDown: (upperId: string, lowerId: string) => {
        const upper = layerCanvasesRef.current.get(upperId);
        const lower = layerCanvasesRef.current.get(lowerId);
        const upperMeta = layers.find((l) => l.id === upperId);
        if (!upper || !lower) return;
        const lctx = lower.getContext("2d");
        if (!lctx) return;
        lctx.save();
        if (upperMeta) {
          lctx.globalAlpha = upperMeta.opacity / 100;
          lctx.globalCompositeOperation =
            CANVAS_BLEND_MODE_MAP[upperMeta.blendMode as keyof typeof CANVAS_BLEND_MODE_MAP] || "source-over";
        }
        lctx.drawImage(upper, 0, 0);
        lctx.restore();
      },

      flattenLayers: (targetId: string) => {
        if (!compositeCanvasRef.current) {
          compositeCanvasRef.current = document.createElement("canvas");
        }
        const comp = compositeCanvasRef.current;
        comp.width = width;
        comp.height = height;
        const cctx = comp.getContext("2d");
        if (!cctx) return;
        cctx.clearRect(0, 0, width, height);
        [...layers].reverse().forEach((layer) => {
          if (!layer.visible) return;
          const lc = layerCanvasesRef.current.get(layer.id);
          if (lc) {
            cctx.save();
            cctx.globalAlpha = layer.opacity / 100;
            cctx.globalCompositeOperation =
              CANVAS_BLEND_MODE_MAP[layer.blendMode as keyof typeof CANVAS_BLEND_MODE_MAP] || "source-over";
            cctx.drawImage(lc, 0, 0);
            cctx.restore();
          }
        });

        const target = layerCanvasesRef.current.get(targetId);
        if (target) {
          target.width = width;
          target.height = height;
          const tctx = target.getContext("2d");
          if (tctx) {
            tctx.clearRect(0, 0, width, height);
            tctx.drawImage(comp, 0, 0);
          }
        }
      },

      bakeAdjustmentsToActiveLayer: (adj: ImageAdjustments) => {
        const active = layerCanvasesRef.current.get(activeLayerId);
        if (!active || active.width === 0 || active.height === 0) return;
        const ctx = active.getContext("2d");
        if (!ctx) return;

        // First apply CSS filter via temp canvas
        const tmp = document.createElement("canvas");
        tmp.width = active.width;
        tmp.height = active.height;
        const tctx = tmp.getContext("2d");
        if (!tctx) return;
        tctx.filter = buildAdjustmentCssFilter(adj);
        tctx.drawImage(active, 0, 0);

        // Apply exact non-linear gamma LUT if gamma !== 1.0
        if (Math.abs(adj.gamma - 1.0) > 0.01) {
          const imgData = tctx.getImageData(0, 0, tmp.width, tmp.height);
          const d = imgData.data;
          const invG = 1 / Math.max(0.1, adj.gamma);
          const lut = new Uint8ClampedArray(256);
          for (let i = 0; i < 256; i++) {
            lut[i] = Math.round(Math.pow(i / 255, invG) * 255);
          }
          for (let i = 0; i < d.length; i += 4) {
            d[i] = lut[d[i]];
            d[i + 1] = lut[d[i + 1]];
            d[i + 2] = lut[d[i + 2]];
          }
          tctx.putImageData(imgData, 0, 0);
        }

        ctx.clearRect(0, 0, active.width, active.height);
        ctx.drawImage(tmp, 0, 0);
      },

      captureThumbnails: () => {
        const layerThumbs: Record<string, string> = {};
        const thumbW = 48;
        const thumbH = Math.max(24, Math.round((height / Math.max(1, width)) * thumbW));
        const tCanvas = document.createElement("canvas");
        tCanvas.width = thumbW;
        tCanvas.height = thumbH;
        const tctx = tCanvas.getContext("2d");

        if (tctx) {
          layerCanvasesRef.current.forEach((lc, id) => {
            if (lc.width > 0 && lc.height > 0) {
              tctx.clearRect(0, 0, thumbW, thumbH);
              tctx.drawImage(lc, 0, 0, thumbW, thumbH);
              try {
                layerThumbs[id] = tCanvas.toDataURL("image/png");
              } catch {
                /* ignore */
              }
            }
          });
        }

        let compositeThumb = "";
        const navW = 240;
        const navH = Math.max(80, Math.round((height / Math.max(1, width)) * navW));
        const navCanvas = document.createElement("canvas");
        navCanvas.width = navW;
        navCanvas.height = navH;
        const nctx = navCanvas.getContext("2d");
        if (nctx) {
          [...layers].reverse().forEach((layer) => {
            if (!layer.visible) return;
            const lc = layerCanvasesRef.current.get(layer.id);
            if (lc && lc.width > 0) {
              nctx.save();
              nctx.globalAlpha = layer.opacity / 100;
              nctx.filter = filterString;
              nctx.drawImage(lc, 0, 0, navW, navH);
              nctx.restore();
            }
          });
          try {
            compositeThumb = navCanvas.toDataURL("image/jpeg", 0.75);
          } catch {
            /* ignore */
          }
        }
        return { layerThumbs, compositeThumb };
      },

      resizeAll: (w: number, h: number) => {
        layerCanvasesRef.current.forEach((c) => {
          const ctx = c.getContext("2d");
          if (ctx && c.width > 0 && c.height > 0) {
            const imageData = ctx.getImageData(0, 0, c.width, c.height);
            c.width = w;
            c.height = h;
            ctx.putImageData(imageData, 0, 0);
          } else {
            c.width = w;
            c.height = h;
          }
        });
        const overlay = overlayCanvasRef.current;
        if (overlay) {
          overlay.width = w;
          overlay.height = h;
        }
      },

      getLayerCanvas: (id: string) => layerCanvasesRef.current.get(id) || null,

      forceRender: () => setTick((t) => t + 1),
    }));

    return (
      <div
        className="ed-canvas-checker"
        style={{
          width,
          height,
          position: "relative",
          display: visible ? "block" : "none",
        }}
      >
        {[...layers].reverse().map((layer) => (
          <canvas
            key={layer.id}
            ref={(el) => {
              if (el) {
                if (el.width !== width) el.width = width;
                if (el.height !== height) el.height = height;
                layerCanvasesRef.current.set(layer.id, el);
              } else {
                layerCanvasesRef.current.delete(layer.id);
              }
            }}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: `${width}px`,
              height: `${height}px`,
              opacity: layer.opacity / 100,
              mixBlendMode:
                (CANVAS_BLEND_MODE_MAP[layer.blendMode as keyof typeof CANVAS_BLEND_MODE_MAP] ||
                  "normal") as React.CSSProperties["mixBlendMode"],
              display: layer.visible ? "block" : "none",
              imageRendering: zoom > 2 ? "pixelated" : "auto",
              filter: filterString,
              pointerEvents: "none",
            }}
          />
        ))}

        <canvas
          ref={(el) => {
            if (el) {
              if (el.width !== width) el.width = width;
              if (el.height !== height) el.height = height;
              (overlayCanvasRef as React.MutableRefObject<HTMLCanvasElement | null>).current = el;
            }
          }}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: `${width}px`,
            height: `${height}px`,
            pointerEvents: "none",
            imageRendering: zoom > 2 ? "pixelated" : "auto",
            zIndex: 9999,
          }}
        />
      </div>
    );
  }
);

DrawingCanvas.displayName = "DrawingCanvas";
export default DrawingCanvas;
