import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import {
  Camera,
  Eye,
  Focus,
  Layers,
  Minus,
  Plus,
  RotateCcw,
  Scissors,
  SplitSquareHorizontal,
  X,
} from "lucide-react";
import type { Hotspot, Organ } from "../../lib/anatomy/anatomy-data";
import type {
  AnatomicalViewPreset,
  AnatomyViewer,
  ClipAxis,
} from "../../lib/anatomy/viewer";

export interface OrganViewerHandle {
  captureSnapshot: () => string | null;
}

interface OrganViewerProps {
  organ: Organ;
  compareMode: boolean;
  onToggleCompare: () => void;
  onSelectHotspot?: (hotspot: Hotspot | null) => void;
  onSnapshotSaved?: (dataUrl: string) => void;
}

type ToolState = {
  isolate: boolean;
  section: boolean;
  layers: boolean;
  xray: boolean;
};

export const OrganViewer = forwardRef<OrganViewerHandle, OrganViewerProps>(function OrganViewer(
  { organ, compareMode, onToggleCompare, onSelectHotspot, onSnapshotSaved },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<AnatomyViewer | null>(null);
  const calloutRef = useRef<HTMLDivElement>(null);
  const latestOrganRef = useRef(organ);
  const loadedOrganIdRef = useRef<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState(0);
  const [activeHotspot, setActiveHotspot] = useState<Hotspot | null>(null);
  const [autoRotate, setAutoRotate] = useState(true);
  const [clipAxis, setClipAxis] = useState<ClipAxis>("x");
  const [clipOffset, setClipOffset] = useState(0);
  const [tools, setTools] = useState<ToolState>({
    isolate: false,
    section: false,
    layers: false,
    xray: false,
  });

  latestOrganRef.current = organ;

  useImperativeHandle(ref, () => ({
    captureSnapshot: () => viewerRef.current?.captureSnapshot() ?? null,
  }));

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let alive = true;
    let viewer: AnatomyViewer | null = null;

    import("../../lib/anatomy/viewer")
      .then(({ AnatomyViewer }) => {
        if (!alive) return;
        viewer = new AnatomyViewer(host, {
          onLoading: (nextLoading, nextProgress) => {
            setLoading(nextLoading);
            setProgress(nextProgress);
          },
          onSelect: (hotspot) => {
            setActiveHotspot(hotspot);
            onSelectHotspot?.(hotspot);
          },
        });
        viewerRef.current = viewer;
        const current = latestOrganRef.current;
        loadedOrganIdRef.current = current.id;
        viewer.setOrgan(current.model, current.hotspots, current.accent).catch(() => {});
      })
      .catch(() => setLoading(false));

    return () => {
      alive = false;
      viewer?.dispose();
      viewerRef.current = null;
      loadedOrganIdRef.current = null;
    };
  }, []);

  useEffect(() => {
    viewerRef.current?.attachCallout(activeHotspot ? calloutRef.current : null);
  }, [activeHotspot]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    if (loadedOrganIdRef.current === organ.id) return;
    loadedOrganIdRef.current = organ.id;
    setActiveHotspot(null);
    onSelectHotspot?.(null);
    viewer.setOrgan(organ.model, organ.hotspots, organ.accent).catch(() => {});
  }, [organ]);

  useEffect(() => {
    viewerRef.current?.setAutoRotate(autoRotate);
  }, [autoRotate]);

  const handleAction = (action: "zoom-in" | "zoom-out" | "isolate" | "section" | "layers" | "xray" | "compare" | "snapshot" | "reset") => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    if (action === "zoom-in") viewer.zoom(-1);
    if (action === "zoom-out") viewer.zoom(1);
    if (action === "isolate") {
      setTools((s) => ({ ...s, isolate: viewer.toggleIsolate() }));
    }
    if (action === "section") {
      const enabled = viewer.toggleCrossSection();
      setTools((s) => ({ ...s, section: enabled }));
    }
    if (action === "layers") {
      setTools((s) => ({ ...s, layers: viewer.toggleLayers() }));
    }
    if (action === "xray") {
      setTools((s) => ({ ...s, xray: viewer.toggleXRay() }));
    }
    if (action === "compare") {
      onToggleCompare();
    }
    if (action === "snapshot") {
      const dataUrl = viewer.captureSnapshot();
      onSnapshotSaved?.(dataUrl);
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = `tissueai-specimen-${organ.id}.png`;
      a.click();
    }
    if (action === "reset") {
      viewer.reset();
      if (tools.isolate) setTools((s) => ({ ...s, isolate: viewer.toggleIsolate() }));
      if (tools.section) {
        setTools((s) => ({ ...s, section: viewer.toggleCrossSection() }));
        setClipOffset(0);
      }
      if (tools.layers) setTools((s) => ({ ...s, layers: viewer.toggleLayers() }));
      if (tools.xray) setTools((s) => ({ ...s, xray: viewer.toggleXRay() }));
      setActiveHotspot(null);
    }
  };

  const handlePreset = (preset: AnatomicalViewPreset) => {
    viewerRef.current?.setViewPreset(preset);
  };

  const handleAxisChange = (axis: ClipAxis) => {
    setClipAxis(axis);
    viewerRef.current?.setClipAxis(axis);
  };

  const handleOffsetChange = (val: number) => {
    setClipOffset(val);
    viewerRef.current?.setClipOffset(val);
  };

  return (
    <section
      className="anat-viewer-shell"
      aria-label={`${organ.name} 3D specimen viewport`}
      style={{ "--organ-accent": organ.accent } as React.CSSProperties}
    >
      <div className="anat-viewer-glow" aria-hidden="true" />
      <div className="anat-three-mount" ref={hostRef} />

      {/* Top-right anatomical plane presets */}
      <div className="anat-view-presets" role="group" aria-label="Camera orientation presets">
        {(["iso", "anterior", "lateral", "superior"] as AnatomicalViewPreset[]).map((preset) => (
          <button
            key={preset}
            type="button"
            className="anat-preset-btn"
            onClick={() => handlePreset(preset)}
            title={`Snap to ${preset} view`}
          >
            {preset}
          </button>
        ))}
      </div>

      {/* Left vertical clinical toolbar */}
      <div className="anat-viewer-tools" role="toolbar" aria-label="3D Specimen Controls">
        <button type="button" className="anat-tool-button" onClick={() => handleAction("zoom-in")} title="Zoom In">
          <Plus size={15} />
          <span>Zoom +</span>
        </button>
        <button type="button" className="anat-tool-button" onClick={() => handleAction("zoom-out")} title="Zoom Out">
          <Minus size={15} />
          <span>Zoom -</span>
        </button>
        <button
          type="button"
          className={`anat-tool-button ${tools.section ? "active" : ""}`}
          aria-pressed={tools.section}
          onClick={() => handleAction("section")}
          title="Cross-Section Clip Plane"
        >
          <Scissors size={15} />
          <span>Section</span>
        </button>
        <button
          type="button"
          className={`anat-tool-button ${tools.xray ? "active" : ""}`}
          aria-pressed={tools.xray}
          onClick={() => handleAction("xray")}
          title="Translucent X-Ray Tissue View"
        >
          <Eye size={15} />
          <span>X-Ray</span>
        </button>
        <button
          type="button"
          className={`anat-tool-button ${tools.layers ? "active" : ""}`}
          aria-pressed={tools.layers}
          onClick={() => handleAction("layers")}
          title="Mesh Topology Wireframe"
        >
          <Layers size={15} />
          <span>Mesh</span>
        </button>
        <button
          type="button"
          className={`anat-tool-button ${tools.isolate ? "active" : ""}`}
          aria-pressed={tools.isolate}
          onClick={() => handleAction("isolate")}
          title="Hide Stage & Plinth"
        >
          <Focus size={15} />
          <span>Isolate</span>
        </button>
        <button
          type="button"
          className={`anat-tool-button ${compareMode ? "active" : ""}`}
          aria-pressed={compareMode}
          onClick={() => handleAction("compare")}
          title="Compare Specimens Side-by-Side"
        >
          <SplitSquareHorizontal size={15} />
          <span>Compare</span>
        </button>
        <button type="button" className="anat-tool-button" onClick={() => handleAction("snapshot")} title="Save PNG Snapshot">
          <Camera size={15} />
          <span>Snap</span>
        </button>
        <button type="button" className="anat-tool-button" onClick={() => handleAction("reset")} title="Reset Camera & Modes">
          <RotateCcw size={15} />
          <span>Reset</span>
        </button>
      </div>

      {/* Section plane interactive slider when Section mode is active */}
      {tools.section && (
        <div className="anat-section-bar" role="region" aria-label="Cross-section plane control">
          <div className="anat-axis-pills">
            {(["x", "y", "z"] as ClipAxis[]).map((ax) => (
              <button
                key={ax}
                type="button"
                className={clipAxis === ax ? "active" : ""}
                onClick={() => handleAxisChange(ax)}
              >
                {ax.toUpperCase()}
              </button>
            ))}
          </div>
          <input
            type="range"
            min={-1.6}
            max={1.6}
            step={0.05}
            value={clipOffset}
            onChange={(e) => handleOffsetChange(Number(e.target.value))}
            aria-label="Cross-section plane depth"
          />
          <span className="anat-clip-readout">{clipOffset.toFixed(2)}</span>
        </div>
      )}

      {/* Selected hotspot 3D projected callout */}
      {activeHotspot && (
        <div
          className="anat-hotspot-callout"
          ref={calloutRef}
          style={{ "--hotspot-color": activeHotspot.color } as React.CSSProperties}
        >
          <div className="anat-callout-body">
            <b>{activeHotspot.label}</b>
            <small>{activeHotspot.detail}</small>
            <button
              type="button"
              className="anat-callout-close"
              onClick={() => {
                viewerRef.current?.clearSelection();
                setActiveHotspot(null);
              }}
              aria-label="Close landmark detail"
            >
              <X size={12} />
            </button>
          </div>
        </div>
      )}

      {/* Landmark quick-navigator chips at bottom-left */}
      {organ.hotspots.length > 0 && (
        <div className="anat-landmark-strip" role="group" aria-label="Annotated anatomical landmarks">
          {organ.hotspots.map((hotspot) => {
            const active = activeHotspot?.id === hotspot.id;
            return (
              <button
                key={hotspot.id}
                type="button"
                className={`anat-landmark-chip ${active ? "active" : ""}`}
                style={{ "--chip-color": hotspot.color } as React.CSSProperties}
                onClick={() => viewerRef.current?.selectHotspotById(active ? null : hotspot.id)}
                title={hotspot.detail}
              >
                <i aria-hidden="true" />
                <span>{hotspot.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Bottom-right Auto-spin toggle */}
      <button
        type="button"
        className="anat-auto-rotate"
        role="switch"
        aria-checked={autoRotate}
        onClick={() => setAutoRotate((prev) => !prev)}
      >
        <span>Turntable</span>
        <span className={`anat-switch ${autoRotate ? "on" : ""}`}>
          <i />
        </span>
      </button>

      {loading && (
        <div className="anat-model-loader" role="status" aria-live="polite">
          <div className="anat-loader-orbit" />
          <strong>Loading {organ.name} Specimen</strong>
          <span>Preparing 3D mesh · {Math.round(progress * 100)}%</span>
        </div>
      )}
    </section>
  );
});
