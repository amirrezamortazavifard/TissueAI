import { useState, useCallback, useRef } from "react";

interface CanvasTransform {
  zoom: number;
  panX: number;
  panY: number;
}

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 12;
const ZOOM_STEP = 0.15;

export function useCanvasTransform() {
  const [transform, setTransform] = useState<CanvasTransform>({
    zoom: 1,
    panX: 0,
    panY: 0,
  });
  const isPanning = useRef(false);
  const panStart = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  const zoomAroundPoint = useCallback((nextZoomRaw: number, anchorX: number, anchorY: number) => {
    setTransform((prev) => {
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoomRaw));
      const scale = nextZoom / prev.zoom;
      const nextPanX = anchorX - (anchorX - prev.panX) * scale;
      const nextPanY = anchorY - (anchorY - prev.panY) * scale;
      return { zoom: nextZoom, panX: nextPanX, panY: nextPanY };
    });
  }, []);

  const zoomIn = useCallback((containerW?: number, containerH?: number) => {
    setTransform((prev) => {
      const nextZoom = Math.min(MAX_ZOOM, prev.zoom + ZOOM_STEP);
      if (containerW && containerH) {
        const ax = containerW / 2;
        const ay = containerH / 2;
        const scale = nextZoom / prev.zoom;
        return {
          zoom: nextZoom,
          panX: ax - (ax - prev.panX) * scale,
          panY: ay - (ay - prev.panY) * scale,
        };
      }
      return { ...prev, zoom: nextZoom };
    });
  }, []);

  const zoomOut = useCallback((containerW?: number, containerH?: number) => {
    setTransform((prev) => {
      const nextZoom = Math.max(MIN_ZOOM, prev.zoom - ZOOM_STEP);
      if (containerW && containerH) {
        const ax = containerW / 2;
        const ay = containerH / 2;
        const scale = nextZoom / prev.zoom;
        return {
          zoom: nextZoom,
          panX: ax - (ax - prev.panX) * scale,
          panY: ay - (ay - prev.panY) * scale,
        };
      }
      return { ...prev, zoom: nextZoom };
    });
  }, []);

  const zoomTo = useCallback((level: number, containerW?: number, containerH?: number) => {
    setTransform((prev) => {
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, level));
      if (containerW && containerH) {
        const ax = containerW / 2;
        const ay = containerH / 2;
        const scale = nextZoom / prev.zoom;
        return {
          zoom: nextZoom,
          panX: ax - (ax - prev.panX) * scale,
          panY: ay - (ay - prev.panY) * scale,
        };
      }
      return { ...prev, zoom: nextZoom };
    });
  }, []);

  const zoomToFit = useCallback(
    (
      canvasW: number,
      canvasH: number,
      containerW: number,
      containerH: number,
      leftInset = 0,
      topInset = 0
    ) => {
      const padding = 28;
      const visibleW = Math.max(80, containerW - leftInset);
      const visibleH = Math.max(80, containerH - topInset);
      const availW = Math.max(40, visibleW - padding * 2);
      const availH = Math.max(40, visibleH - padding * 2);
      const newZoom = Math.max(
        MIN_ZOOM,
        Math.min(availW / Math.max(1, canvasW), availH / Math.max(1, canvasH), 4)
      );
      const newPanX = leftInset + (visibleW - canvasW * newZoom) / 2;
      const newPanY = topInset + (visibleH - canvasH * newZoom) / 2;
      setTransform({ zoom: newZoom, panX: newPanX, panY: newPanY });
    },
    []
  );

  const zoomTo100 = useCallback(
    (canvasW?: number, canvasH?: number, containerW?: number, containerH?: number, leftInset = 0, topInset = 0) => {
      if (canvasW && canvasH && containerW && containerH) {
        const visibleW = Math.max(80, containerW - leftInset);
        const visibleH = Math.max(80, containerH - topInset);
        setTransform({
          zoom: 1,
          panX: leftInset + (visibleW - canvasW) / 2,
          panY: topInset + (visibleH - canvasH) / 2,
        });
      } else {
        setTransform((prev) => ({
          ...prev,
          zoom: 1,
        }));
      }
    },
    []
  );

  const resetPan = useCallback(() => {
    setTransform((prev) => ({ ...prev, panX: 0, panY: 0 }));
  }, []);

  // True Zoom-to-Cursor: keeps image point under cursor stationary
  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const container = e.currentTarget as HTMLElement;
    const rect = container.getBoundingClientRect();
    const pointerX = e.clientX - rect.left;
    const pointerY = e.clientY - rect.top;
    const zoomFactor = e.deltaY < 0 ? 1.12 : 1 / 1.12;

    setTransform((prev) => {
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prev.zoom * zoomFactor));
      const scale = nextZoom / prev.zoom;
      const nextPanX = pointerX - (pointerX - prev.panX) * scale;
      const nextPanY = pointerY - (pointerY - prev.panY) * scale;
      return { zoom: nextZoom, panX: nextPanX, panY: nextPanY };
    });
  }, []);

  const startPan = useCallback(
    (e: React.MouseEvent) => {
      isPanning.current = true;
      panStart.current = {
        x: e.clientX,
        y: e.clientY,
        panX: transform.panX,
        panY: transform.panY,
      };
    },
    [transform.panX, transform.panY]
  );

  const doPan = useCallback((e: React.MouseEvent) => {
    if (!isPanning.current || !panStart.current) return false;
    const dx = e.clientX - panStart.current.x;
    const dy = e.clientY - panStart.current.y;
    const initialPanX = panStart.current.panX;
    const initialPanY = panStart.current.panY;

    setTransform((prev) => ({
      ...prev,
      panX: initialPanX + dx,
      panY: initialPanY + dy,
    }));
    return true;
  }, []);

  const endPan = useCallback(() => {
    isPanning.current = false;
    panStart.current = null;
  }, []);

  return {
    transform,
    setTransform,
    zoomAroundPoint,
    zoomIn,
    zoomOut,
    zoomTo,
    zoomToFit,
    zoomTo100,
    resetPan,
    handleWheel,
    startPan,
    doPan,
    endPan,
    isPanning,
  };
}
