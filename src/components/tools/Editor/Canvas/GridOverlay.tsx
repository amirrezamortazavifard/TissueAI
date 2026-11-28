interface GridOverlayProps {
  zoom: number;
  panX?: number;
  panY?: number;
  canvasWidth?: number;
  canvasHeight?: number;
  gridSize: number;
  visible: boolean;
}

/**
 * Pixel-locked grid rendered inside the transformed canvas coordinate space.
 * Since parent wrapper already applies `translate(panX, panY) scale(zoom)`,
 * grid cells stay exact in image pixel units (gridSize px).
 */
export default function GridOverlay({
  zoom,
  gridSize,
  visible,
}: GridOverlayProps) {
  if (!visible || zoom < 0.75) return null;

  return (
    <div
      className="absolute inset-0 pointer-events-none z-[10000]"
      style={{
        backgroundImage: `
          linear-gradient(rgba(50,213,232,0.16) ${1 / zoom}px, transparent ${1 / zoom}px),
          linear-gradient(90deg, rgba(50,213,232,0.16) ${1 / zoom}px, transparent ${1 / zoom}px)
        `,
        backgroundSize: `${gridSize}px ${gridSize}px`,
        backgroundPosition: "0 0",
      }}
    />
  );
}
