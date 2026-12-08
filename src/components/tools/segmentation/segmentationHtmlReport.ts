import {
  ActiveSegTab,
  CalibrationGridSettings,
  GridData,
  HsvRanges,
  ManualMeasurement,
  ManualPolygonData,
  OverlayMode,
  PlannedTile,
  ScaleCalibrationInfo,
  SegAnalysisResponse,
  SegImageInfo,
  SmartSeed,
  StarDistPolygonItem,
} from "./types";

export interface SegmentationHtmlReportInput {
  imageInfo: SegImageInfo;
  calibration: ScaleCalibrationInfo;
  gridSettings: CalibrationGridSettings;
  gridData: GridData | null;
  analysis: SegAnalysisResponse | null;
  overlayDataUrl: string | null;
  overlayMode: OverlayMode;
  maskOpacity: number;
  activeTab: ActiveSegTab;
  thresholdSubTab: "auto" | "manual" | "morphology";
  autoMethod: "Otsu" | "Mean" | "Li";
  invertMask: boolean;
  minObjectSize: number;
  isGrayscaleMode: boolean;
  grayscaleMin: number;
  grayscaleMax: number;
  hsvRanges: HsvRanges;
  watershedSeedDist: number;
  smartMode: "point" | "box";
  smartTolerance: number;
  smartSmooth: boolean;
  smartSeeds: SmartSeed[];
  manualPolygons: ManualPolygonData[];
  manualMeasurements: ManualMeasurement[];
  plannedTiles: PlannedTile[];
  sdPolygons: StarDistPolygonItem[];
  sdProbThresh: number;
  sdNmsThresh: number;
}

function escapeJsonForScriptTag(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function polygonAreaPx(points: { x: number; y: number }[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) * 0.5;
}

export function buildSegmentationHtmlReport(input: SegmentationHtmlReportInput): string {
  const {
    imageInfo,
    calibration,
    gridSettings,
    gridData,
    analysis,
    overlayDataUrl,
    overlayMode,
    maskOpacity,
    activeTab,
    thresholdSubTab,
    autoMethod,
    invertMask,
    minObjectSize,
    isGrayscaleMode,
    grayscaleMin,
    grayscaleMax,
    hsvRanges,
    watershedSeedDist,
    smartMode,
    smartTolerance,
    smartSmooth,
    smartSeeds,
    manualPolygons,
    manualMeasurements,
    plannedTiles,
    sdPolygons,
    sdProbThresh,
    sdNmsThresh,
  } = input;

  const fileName =
    imageInfo.file_path.split("\\").pop()?.split("/").pop() || "segmentation_slide";
  const generatedAt = new Date().toLocaleString();
  const isCalibrated =
    (calibration.unit_name !== "px" && calibration.pixels_per_unit > 0) ||
    imageInfo.is_calibrated;
  const pxPerUnit =
    calibration.pixels_per_unit > 0
      ? calibration.pixels_per_unit
      : imageInfo.mpp_x > 0
      ? 1 / imageInfo.mpp_x
      : 1;
  const unitName =
    calibration.unit_name && calibration.unit_name !== "px"
      ? calibration.unit_name
      : analysis?.unit_name || (imageInfo.is_calibrated ? "µm" : "px");
  const umPerPx =
    unitName === "um" || unitName === "µm"
      ? 1 / Math.max(1e-9, pxPerUnit)
      : imageInfo.mpp_x > 0
      ? imageInfo.mpp_x
      : 0;

  const objects = (analysis?.results ?? []).map((o) => ({
    index: o.display_index,
    label: o.label,
    areaPx: o.area,
    perimeterPx: o.perimeter,
    circularity: o.circularity,
    cx: o.centroid_x,
    cy: o.centroid_y,
    bx: o.bounding_x,
    by: o.bounding_y,
    bw: o.bounding_width,
    bh: o.bounding_height,
    areaText: o.calculated_area_with_unit,
  }));

  const normalizedManualPolys = manualPolygons.map((p, idx) => ({
    index: idx + 1,
    id: p.id,
    name: p.name,
    points: p.points,
    areaPx: polygonAreaPx(p.points),
    areaText: p.calculated_area_with_unit,
  }));

  const normalizedRulers = manualMeasurements.map((m, idx) => ({
    index: idx + 1,
    id: m.id,
    x1: m.start.x,
    y1: m.start.y,
    x2: m.end.x,
    y2: m.end.y,
    distPx: Math.hypot(m.end.x - m.start.x, m.end.y - m.start.y),
    distanceText: m.distanceText,
  }));

  const normalizedStarDist = sdPolygons.map((s) => ({
    id: s.id,
    cx: s.center_x,
    cy: s.center_y,
    prob: s.prob,
    vertices: s.vertices,
    areaPx: polygonAreaPx(s.vertices),
  }));

  const nativeW = imageInfo.original_width ?? imageInfo.width;
  const nativeH = imageInfo.original_height ?? imageInfo.height;
  const sxTileScale = nativeW > 0 ? imageInfo.width / nativeW : 1;
  const syTileScale = nativeH > 0 ? imageInfo.height / nativeH : 1;

  const modeSummary =
    activeTab === "threshold"
      ? thresholdSubTab === "auto"
        ? `Threshold • ${autoMethod}${invertMask ? " (Inverted)" : ""}`
        : thresholdSubTab === "manual"
        ? isGrayscaleMode
          ? `Manual Grayscale [${grayscaleMin}..${grayscaleMax}]`
          : `HSV Range [${hsvRanges.h_min}..${hsvRanges.h_max}]`
        : `Morphology • Watershed d=${watershedSeedDist}`
      : activeTab === "smart"
      ? `Smart AI • ${smartMode} (tol ${smartTolerance}, ${smartSeeds.length} seeds)`
      : activeTab === "manual"
      ? `Manual Annotation (${normalizedManualPolys.length} regions, ${normalizedRulers.length} rulers)`
      : activeTab === "ai"
      ? `StarDist & WSI (${normalizedStarDist.length} nuclei, ${plannedTiles.length} tiles)`
      : `Scale Calibration`;

  const payload = {
    slideName: fileName,
    filePath: imageInfo.file_path,
    format: imageInfo.format,
    generatedAt,
    previewWidth: imageInfo.width,
    previewHeight: imageInfo.height,
    nativeWidth: nativeW,
    nativeHeight: nativeH,
    imageDataUrl: imageInfo.preview_data_url,
    overlayDataUrl: overlayDataUrl ?? analysis?.overlay_data_url ?? null,
    overlayMode,
    maskOpacity,
    histogram: imageInfo.histogram ?? [],
    calibration: {
      isCalibrated,
      pxPerUnit,
      unitName,
      umPerPx,
    },
    grid: {
      enabled: gridSettings.is_enabled,
      rows: gridSettings.rows,
      columns: gridSettings.columns,
      markerType: gridSettings.marker_type,
      markerColor: gridSettings.marker_color,
      lines: gridData?.lines ?? [],
      markers: gridData?.markers ?? [],
    },
    method: {
      activeTab,
      modeSummary,
      thresholdSubTab,
      autoMethod,
      invertMask,
      minObjectSize,
      isGrayscaleMode,
      grayscaleMin,
      grayscaleMax,
      computedThreshold: analysis?.computed_threshold ?? null,
      processingTimeMs: analysis?.processing_time_ms ?? null,
      foregroundPixels: analysis?.foreground_pixels ?? 0,
      areaFractionPct: analysis?.area_fraction_pct ?? 0,
      totalAreaCalibrated: analysis?.total_area_calibrated ?? 0,
      smartMode,
      smartTolerance,
      smartSmooth,
      smartSeeds,
      sdProbThresh,
      sdNmsThresh,
    },
    objects,
    manualPolygons: normalizedManualPolys,
    rulers: normalizedRulers,
    starDist: normalizedStarDist,
    tiles: plannedTiles.slice(0, 1200).map((t, idx) => ({
      idx: idx + 1,
      tx: t.tile_x ?? 0,
      ty: t.tile_y ?? 0,
      x: t.x,
      y: t.y,
      w: t.width,
      h: t.height,
      pxX: t.x * sxTileScale,
      pxY: t.y * syTileScale,
      pxW: t.width * sxTileScale,
      pxH: t.height * syTileScale,
    })),
    totalTileCount: plannedTiles.length,
  };

  const payloadJson = escapeJsonForScriptTag(payload);
  const maxAreaSeed = Math.max(
    500,
    ...objects.map((o) => Math.ceil(o.areaPx))
  );

  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>TissueAI Segmentation Report — ${escapeHtmlText(fileName)}</title>
<style>
  :root {
    --bg-page: #070b14;
    --bg-panel: #0d1424;
    --bg-card: #121c30;
    --bg-elev: #18253d;
    --border: rgba(255,255,255,0.09);
    --text-1: #eef4ff;
    --text-2: #b9c7df;
    --text-3: #7f91ad;
    --accent: #32d5e8;
    --emerald: #20c997;
    --amber: #f5b942;
    --violet: #a78bfa;
    --danger: #f16b75;
    --shadow: 0 18px 45px rgba(0,0,0,0.45);
  }
  [data-theme="light"] {
    --bg-page: #f3f6fb;
    --bg-panel: #ffffff;
    --bg-card: #f8fafd;
    --bg-elev: #edf2f8;
    --border: rgba(15,23,42,0.12);
    --text-1: #0f172a;
    --text-2: #334155;
    --text-3: #64748b;
    --accent: #0891b2;
    --emerald: #059669;
    --amber: #d97706;
    --violet: #7c3aed;
    --danger: #e11d48;
    --shadow: 0 12px 30px rgba(15,23,42,0.08);
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0;
    background: var(--bg-page);
    color: var(--text-1);
    font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    line-height: 1.45;
  }
  button, input, select { font-family: inherit; }
  button:focus-visible, input:focus-visible, select:focus-visible, [tabindex="0"]:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .shell { max-width: 1520px; margin: 0 auto; padding: 20px; display: flex; flex-direction: column; gap: 16px; }
  .panel { background: var(--bg-panel); border: 1px solid var(--border); border-radius: 14px; box-shadow: var(--shadow); }
  .topbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 16px 20px; }
  .brand { display: flex; align-items: center; gap: 12px; }
  .brand-badge {
    width: 38px; height: 38px; border-radius: 11px;
    background: linear-gradient(135deg, rgba(50,213,232,0.25), rgba(32,201,151,0.22));
    border: 1px solid rgba(50,213,232,0.35);
    display: grid; place-items: center; font-weight: 800; color: var(--accent); font-size: 13px;
  }
  .meta-pills { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }
  .pill {
    font-size: 11px; padding: 3px 9px; border-radius: 999px;
    background: var(--bg-elev); border: 1px solid var(--border); color: var(--text-2);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .btn {
    border: 1px solid var(--border); background: var(--bg-card); color: var(--text-1);
    padding: 7px 12px; border-radius: 9px; font-size: 12px; font-weight: 600;
    cursor: pointer; display: inline-flex; align-items: center; gap: 6px; transition: 0.15s;
  }
  .btn:hover:not(:disabled) { border-color: var(--accent); color: var(--accent); }
  .btn:disabled { opacity: 0.4; cursor: not-allowed; }
  .btn.active { background: rgba(50,213,232,0.16); border-color: var(--accent); color: var(--accent); }
  .btn-primary { background: linear-gradient(135deg, #22b8cf, #20c997); color: #05131c; border: none; }
  .btn-primary:hover:not(:disabled) { filter: brightness(1.06); color: #05131c; }

  .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; }
  .kpi-card { padding: 14px 16px; }
  .kpi-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--text-3); font-weight: 700; }
  .kpi-value { font-size: 24px; font-weight: 800; margin-top: 4px; font-variant-numeric: tabular-nums; }
  .kpi-sub { font-size: 11.5px; color: var(--text-3); margin-top: 2px; }

  .controls-bar { padding: 14px 18px; display: flex; flex-wrap: wrap; align-items: flex-end; gap: 16px; }
  .ctrl-group { display: flex; flex-direction: column; gap: 5px; font-size: 11px; color: var(--text-3); font-weight: 600; }
  .ctrl-row { display: flex; align-items: center; gap: 8px; }
  input[type="range"] { accent-color: var(--accent); width: 130px; cursor: pointer; }
  input[type="text"], input[type="search"], select {
    background: var(--bg-card); color: var(--text-1); border: 1px solid var(--border);
    border-radius: 8px; padding: 6px 10px; font-size: 12px; outline: none;
  }
  input[type="search"]:focus, select:focus { border-color: var(--accent); }

  .workspace { display: grid; grid-template-columns: 1.55fr 1fr; gap: 16px; align-items: stretch; }
  @media (max-width: 1120px) { .workspace { grid-template-columns: 1fr; } }

  .viewport-panel { display: flex; flex-direction: column; overflow: hidden; }
  .viewport-head {
    padding: 10px 14px; border-bottom: 1px solid var(--border);
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
  }
  .stage-wrap {
    position: relative; height: 550px; background: #04070d; overflow: hidden;
    cursor: grab; user-select: none;
  }
  [data-theme="light"] .stage-wrap { background: #dbe3ef; }
  .stage-wrap:active { cursor: grabbing; }
  .stage-transform { position: absolute; left: 0; top: 0; transform-origin: 0 0; will-change: transform; }
  .stage-transform img.slide-base { display: block; pointer-events: none; max-width: none; }
  .stage-transform img.slide-mask {
    position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; transition: opacity 0.1s ease;
  }
  .stage-transform canvas.heat-layer { position: absolute; inset: 0; pointer-events: none; }
  .stage-transform svg.overlay-svg { position: absolute; inset: 0; overflow: visible; }
  .hud-pill {
    position: absolute; z-index: 6; font-size: 11px; padding: 4px 9px; border-radius: 7px;
    background: rgba(7,11,20,0.84); color: #eef4ff; border: 1px solid rgba(255,255,255,0.14);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace; pointer-events: none;
  }
  .hud-zoom { top: 10px; left: 10px; }
  .hud-coords { top: 10px; right: 10px; }
  .scale-bar-hud {
    position: absolute; left: 12px; bottom: 12px; z-index: 6; pointer-events: none;
    background: rgba(7,11,20,0.86); color: #eef4ff; border: 1px solid rgba(255,255,255,0.16);
    border-radius: 7px; padding: 5px 9px; font-size: 10.5px; font-family: ui-monospace, monospace;
    display: flex; flex-direction: column; align-items: center; gap: 3px;
  }
  .scale-bar-line { height: 3px; background: #32d5e8; border-left: 2px solid #fff; border-right: 2px solid #fff; border-radius: 2px; }
  .tooltip {
    position: fixed; z-index: 50; pointer-events: none; display: none;
    background: rgba(6,10,18,0.95); color: #fff; border: 1px solid rgba(50,213,232,0.45);
    border-radius: 8px; padding: 7px 10px; font-size: 11.5px; box-shadow: var(--shadow); max-width: 260px;
  }

  .inspector-panel { padding: 16px; display: flex; flex-direction: column; gap: 14px; }
  .section-title { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: var(--text-3); margin: 0 0 8px 0; }
  .card-box { background: var(--bg-card); border: 1px solid var(--border); border-radius: 11px; padding: 12px; }

  .charts-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 14px; }
  .chart-card { padding: 14px 16px; }
  .chart-title { font-size: 12px; font-weight: 700; color: var(--text-2); margin: 0 0 10px 0; display: flex; justify-content: space-between; align-items: center; }

  .table-panel { padding: 16px; }
  .tab-bar { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
  .tab-btn {
    border: 1px solid var(--border); background: var(--bg-card); color: var(--text-2);
    border-radius: 8px; padding: 6px 11px; font-size: 11.5px; font-weight: 600; cursor: pointer;
    display: inline-flex; align-items: center; gap: 6px;
  }
  .tab-btn.active { background: rgba(50,213,232,0.16); color: var(--accent); border-color: var(--accent); }
  .table-scroll { overflow-x: auto; border-radius: 10px; border: 1px solid var(--border); }
  table { width: 100%; min-width: 680px; border-collapse: collapse; font-size: 12.5px; }
  caption { text-align: left; font-size: 11.5px; color: var(--text-3); padding: 0 0 8px 2px; }
  th {
    text-align: left; padding: 9px 10px; background: var(--bg-card);
    color: var(--text-3); font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em;
    border-bottom: 1px solid var(--border); user-select: none; white-space: nowrap;
  }
  th:has(> button) { padding: 0; }
  th > button.sort-btn {
    width: 100%; min-height: 34px; padding: 8px 10px; background: transparent; border: none;
    color: inherit; font: inherit; text-transform: inherit; letter-spacing: inherit;
    text-align: left; cursor: pointer; display: flex; align-items: center; gap: 5px;
  }
  th > button.sort-btn:hover { color: var(--accent); }
  th[aria-sort="ascending"] .sort-ind::after { content: "▲"; color: var(--accent); font-size: 9px; }
  th[aria-sort="descending"] .sort-ind::after { content: "▼"; color: var(--accent); font-size: 9px; }
  th:not([aria-sort]) .sort-ind::after { content: "⇅"; opacity: 0.35; font-size: 10px; }

  td { padding: 8px 10px; border-bottom: 1px solid var(--border); vertical-align: middle; }
  tr.data-row { cursor: pointer; transition: background 0.12s; }
  tr.data-row:hover { background: var(--bg-elev); }
  tr.data-row.selected { background: rgba(50,213,232,0.12); }
  .thumb-canvas { width: 42px; height: 42px; border-radius: 6px; border: 1px solid var(--border); background: #000; display: block; }
  .metric-bar { width: 64px; height: 6px; border-radius: 999px; background: var(--bg-elev); display: inline-block; overflow: hidden; vertical-align: middle; margin-right: 6px; }
  .metric-fill { display: block; height: 100%; border-radius: 999px; }
  .pagination { display: flex; align-items: center; justify-content: space-between; margin-top: 12px; font-size: 12px; color: var(--text-3); }
  .sr-only { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); overflow: hidden; white-space: nowrap; }

  dialog#crop-dialog {
    padding: 0; border: 1px solid var(--border); border-radius: 16px;
    background: var(--bg-panel); color: var(--text-1); width: min(560px, 94vw);
    box-shadow: var(--shadow); margin: auto;
  }
  dialog#crop-dialog:modal { overscroll-behavior: contain; }
  dialog#crop-dialog::backdrop {
    background: rgba(0,0,0,0.74); backdrop-filter: blur(4px);
    overflow: hidden; overscroll-behavior: contain;
  }
  .modal-body { padding: 18px; display: flex; flex-direction: column; gap: 12px; }
  #modal-canvas { width: 100%; max-height: 330px; border-radius: 10px; border: 1px solid var(--border); background: #05080f; object-fit: contain; }

  @media print {
    .controls-bar, .actions, .viewport-head .btn, .pagination, .no-print { display: none !important; }
    .stage-wrap { height: 400px; }
    body { background: #fff; color: #000; }
    .panel { box-shadow: none; break-inside: avoid; }
  }
</style>
</head>
<body>
<div class="shell">
  <header class="panel topbar">
    <div class="brand">
      <div class="brand-badge" aria-hidden="true">SG</div>
      <div>
        <h1 style="margin:0;font-size:17px;font-weight:800;">TissueAI Interactive Segmentation Report</h1>
        <div class="meta-pills">
          <span class="pill" id="pill-slide"></span>
          <span class="pill" id="pill-dim"></span>
          <span class="pill" id="pill-calib"></span>
          <span class="pill" id="pill-mode"></span>
          <span class="pill" id="pill-date"></span>
        </div>
      </div>
    </div>
    <div class="actions">
      <button type="button" class="btn" id="btn-theme">Theme: Dark</button>
      <button type="button" class="btn" id="btn-export-csv">Export Filtered CSV</button>
      <button type="button" class="btn" id="btn-export-json">Export Filtered JSON</button>
      <button type="button" class="btn btn-primary" id="btn-print">Print / Save PDF</button>
    </div>
  </header>

  <section class="kpi-grid" id="kpi-grid" aria-label="Segmentation Key Metrics"></section>

  <section class="panel controls-bar" aria-label="Dynamic filters and viewport layers">
    <search class="ctrl-group">
      <label for="inp-search">Search Object / Name / #ID</label>
      <input type="search" id="inp-search" placeholder="#12 or Region 1..." />
    </search>

    <div class="ctrl-group" id="grp-min-area">
      <label for="rng-min-area">Min Area: <span id="lbl-min-area">0</span> px²</label>
      <div class="ctrl-row">
        <input type="range" id="rng-min-area" min="0" max="${Math.max(100, Math.min(50000, maxAreaSeed))}" step="5" value="0" />
      </div>
    </div>

    <div class="ctrl-group" id="grp-min-circ">
      <label for="rng-min-circ">Min Circularity: <span id="lbl-min-circ">0.00</span></label>
      <div class="ctrl-row">
        <input type="range" id="rng-min-circ" min="0" max="1" step="0.02" value="0" />
      </div>
    </div>

    <div class="ctrl-group" id="grp-mask-opacity" style="display:none;">
      <label for="rng-mask-opacity">Mask Opacity: <span id="lbl-mask-opacity">55%</span></label>
      <div class="ctrl-row">
        <input type="range" id="rng-mask-opacity" min="0" max="100" step="1" value="55" />
      </div>
    </div>

    <div class="ctrl-group" id="grp-sd-prob" style="display:none;">
      <label for="rng-sd-prob">StarDist Prob: <span id="lbl-sd-prob">≥ 0%</span></label>
      <div class="ctrl-row">
        <input type="range" id="rng-sd-prob" min="0" max="95" step="5" value="0" />
      </div>
    </div>

    <div class="ctrl-group">
      <label for="sel-sort">Sort Objects</label>
      <select id="sel-sort">
        <option value="areaPx:desc">Area ↓</option>
        <option value="areaPx:asc">Area ↑</option>
        <option value="circularity:desc">Circularity ↓</option>
        <option value="circularity:asc">Circularity ↑</option>
        <option value="perimeterPx:desc">Perimeter ↓</option>
        <option value="index:asc">#ID ↑</option>
      </select>
    </div>

    <div class="ctrl-group" style="margin-left:auto;">
      <span>Active Viewport Layers</span>
      <div class="ctrl-row" style="flex-wrap:wrap;" id="layer-toggles"></div>
    </div>
  </section>

  <main class="workspace">
    <section class="panel viewport-panel" aria-label="Interactive slide viewport">
      <div class="viewport-head">
        <strong style="font-size:13px;">Interactive Slide &amp; Mask Explorer</strong>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn" id="btn-peek" title="Hold or press Space to compare raw slide">Peek Original (Space)</button>
          <button type="button" class="btn" id="btn-fit">Fit</button>
          <button type="button" class="btn" id="btn-1to1">1:1</button>
        </div>
      </div>
      <div class="stage-wrap" id="stage" tabindex="0" aria-label="Zoomable slide canvas, drag to pan, wheel to zoom">
        <div class="hud-pill hud-zoom" id="zoom-readout">100%</div>
        <div class="hud-pill hud-coords" id="coord-readout">X: 0, Y: 0</div>
        <div class="scale-bar-hud" id="scale-bar-hud" style="display:none;">
          <span id="scale-bar-label">100 px</span>
          <div class="scale-bar-line" id="scale-bar-line" style="width:80px;"></div>
        </div>
        <div class="stage-transform" id="stage-xform">
          <img class="slide-base" id="slide-img" alt="Segmentation Slide" />
          <img class="slide-mask" id="mask-img" alt="" style="display:none;" />
          <canvas class="heat-layer" id="heat-canvas"></canvas>
          <svg class="overlay-svg" id="overlay-svg" aria-hidden="true"></svg>
        </div>
      </div>
    </section>

    <aside class="panel inspector-panel" aria-label="Object inspector and intensity profile">
      <div>
        <h2 class="section-title">Selected Item Inspector</h2>
        <div class="card-box" id="selected-inspector">
          <div style="font-size:12px;color:var(--text-3);">
            Click any bounding box, manual polygon, ruler, StarDist nucleus, or table row to inspect coordinates, calibrated dimensions &amp; zoomed crop.
          </div>
        </div>
      </div>

      <div>
        <h2 class="section-title">Segmentation Parameters &amp; Summary</h2>
        <div class="card-box" id="method-summary"></div>
      </div>

      <div style="margin-top:auto;">
        <h2 class="section-title">Grayscale Intensity Histogram</h2>
        <div class="card-box" id="chart-intensity"></div>
      </div>
    </aside>
  </main>

  <section class="charts-grid" aria-label="Morphometry charts">
    <div class="panel chart-card">
      <h2 class="chart-title"><span>Area Distribution (Filtered)</span><span style="font-size:10.5px;color:var(--text-3);" id="area-chart-unit">px²</span></h2>
      <div id="chart-area-hist"></div>
    </div>
    <div class="panel chart-card">
      <h2 class="chart-title"><span>Circularity Distribution</span><span style="font-size:10.5px;color:var(--text-3);">4πA / P²</span></h2>
      <div id="chart-circ-hist"></div>
    </div>
    <div class="panel chart-card">
      <h2 class="chart-title"><span>Area vs Circularity Scatter</span><span style="font-size:10.5px;color:var(--text-3);">Click point to locate</span></h2>
      <div id="chart-scatter"></div>
    </div>
    <div class="panel chart-card">
      <h2 class="chart-title"><span>Spatial Centroid Density (16×16)</span><span style="font-size:10.5px;color:var(--text-3);">Blue → Amber peak</span></h2>
      <canvas id="chart-density" width="320" height="190" style="width:100%;height:190px;border-radius:8px;background:var(--bg-card);"></canvas>
    </div>
  </section>

  <section class="panel table-panel" aria-label="Segmentation tables">
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px;">
      <div class="tab-bar" id="data-tabs" role="tablist"></div>
      <div style="display:flex;align-items:center;gap:8px;font-size:12px;color:var(--text-3);">
        <span id="tbl-count"></span>
        <label for="sel-page-size">Rows:</label>
        <select id="sel-page-size">
          <option value="25" selected>25</option>
          <option value="50">50</option>
          <option value="100">100</option>
          <option value="250">250</option>
        </select>
      </div>
    </div>

    <div class="sr-only" role="status" id="sort-status"></div>
    <div class="table-scroll" role="region" aria-labelledby="tbl-caption" tabindex="0">
      <table id="data-table">
        <caption id="tbl-caption">Segmentation objects and annotations</caption>
        <thead id="tbl-head"></thead>
        <tbody id="tbl-body"></tbody>
      </table>
    </div>
    <div class="pagination" id="pagination"></div>
  </section>
</div>

<div class="tooltip" id="tooltip"></div>

<dialog id="crop-dialog" closedby="any" aria-labelledby="modal-title">
  <div class="modal-body">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
      <h1 id="modal-title" style="margin:0;font-size:15px;font-weight:700;">Object Crop Inspector</h1>
      <div style="display:flex;gap:6px;">
        <button type="button" class="btn" id="modal-prev">← Prev</button>
        <button type="button" class="btn" id="modal-next">Next →</button>
        <button type="button" class="btn" id="modal-close">Close</button>
      </div>
    </div>
    <canvas id="modal-canvas" width="380" height="320"></canvas>
    <div id="modal-meta" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:12px;color:var(--text-2);background:var(--bg-card);padding:10px 12px;border-radius:10px;border:1px solid var(--border);"></div>
  </div>
</dialog>

<script id="report-data" type="application/json">${payloadJson}</script>
<script>
(() => {
  const DATA = JSON.parse(document.getElementById("report-data").textContent);
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

  // Light-dismiss polyfill for closedby="any"
  if (!("closedBy" in HTMLDialogElement.prototype)) {
    const dlg = $("crop-dialog");
    const isOutside = (e) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let downOut = false;
    dlg.addEventListener("pointerdown", (e) => { downOut = isOutside(e); });
    dlg.addEventListener("pointerup", (e) => { if (downOut && isOutside(e)) dlg.close(); });
  }

  // Decide default active data tab based on populated modules
  const availableTabs = [];
  if (DATA.objects.length > 0) availableTabs.push({ key: "objects", label: "Segmented Objects", count: DATA.objects.length });
  if (DATA.manualPolygons.length > 0) availableTabs.push({ key: "manual", label: "Manual Polygons", count: DATA.manualPolygons.length });
  if (DATA.rulers.length > 0) availableTabs.push({ key: "rulers", label: "Ruler Measurements", count: DATA.rulers.length });
  if (DATA.starDist.length > 0) availableTabs.push({ key: "stardist", label: "StarDist Nuclei", count: DATA.starDist.length });
  if (DATA.tiles.length > 0) availableTabs.push({ key: "tiles", label: "WSI Tiles", count: DATA.totalTileCount });
  if (availableTabs.length === 0) availableTabs.push({ key: "objects", label: "Segmented Objects", count: 0 });

  const state = {
    search: "",
    minArea: 0,
    minCirc: 0,
    minSdProb: 0,
    maskOpacity: DATA.overlayDataUrl ? Math.round((DATA.maskOpacity ?? 0.55) * 100) : 0,
    sortKey: "areaPx",
    sortDir: "desc",
    page: 1,
    pageSize: 25,
    activeDataTab: availableTabs[0].key,
    selectedItem: null, // { kind: "object"|"manual"|"ruler"|"stardist"|"tile", id: number|string }
    zoom: 1,
    panX: 0,
    panY: 0,
    dragging: false,
    dragStartX: 0,
    dragStartY: 0,
    dragOriginX: 0,
    dragOriginY: 0,
    peeking: false,
    layers: {
      mask: Boolean(DATA.overlayDataUrl),
      bboxes: DATA.objects.length > 0,
      manual: DATA.manualPolygons.length > 0,
      rulers: DATA.rulers.length > 0,
      stardist: DATA.starDist.length > 0,
      tiles: DATA.tiles.length > 0,
      grid: Boolean(DATA.grid.enabled && DATA.grid.lines.length > 0),
      heatmap: false,
    },
  };

  // Populate header metadata pills
  $("pill-slide").textContent = DATA.slideName;
  $("pill-dim").textContent = DATA.nativeWidth + "×" + DATA.nativeHeight + " px" +
    ((DATA.nativeWidth !== DATA.previewWidth || DATA.nativeHeight !== DATA.previewHeight)
      ? " (preview " + DATA.previewWidth + "×" + DATA.previewHeight + ")"
      : "");
  $("pill-calib").textContent = DATA.calibration.isCalibrated
    ? DATA.calibration.pxPerUnit.toFixed(2) + " px/" + DATA.calibration.unitName +
      (DATA.calibration.umPerPx > 0 ? " • " + DATA.calibration.umPerPx.toFixed(3) + " µm/px" : "")
    : "Uncalibrated (px)";
  $("pill-mode").textContent = DATA.method.modeSummary;
  $("pill-date").textContent = DATA.generatedAt;
  $("area-chart-unit").textContent = DATA.calibration.isCalibrated ? DATA.calibration.unitName + "²" : "px²";

  const slideImg = $("slide-img");
  const maskImg = $("mask-img");
  const stage = $("stage");
  const stageXform = $("stage-xform");
  const overlaySvg = $("overlay-svg");
  const heatCanvas = $("heat-canvas");
  const tooltip = $("tooltip");

  if (DATA.overlayDataUrl) {
    $("grp-mask-opacity").style.display = "";
    $("rng-mask-opacity").value = String(state.maskOpacity);
    $("lbl-mask-opacity").textContent = state.maskOpacity + "%";
    maskImg.src = DATA.overlayDataUrl;
    maskImg.style.display = state.layers.mask ? "block" : "none";
    maskImg.style.opacity = String(state.maskOpacity / 100);
  }
  if (DATA.starDist.length > 0) {
    $("grp-sd-prob").style.display = "";
  }
  if (DATA.objects.length === 0) {
    $("grp-min-area").style.display = "none";
    $("grp-min-circ").style.display = "none";
  }

  // Calibration conversion helpers
  function areaInUnit(areaPx) {
    if (!DATA.calibration.isCalibrated || DATA.calibration.pxPerUnit <= 0) return areaPx;
    return areaPx / (DATA.calibration.pxPerUnit * DATA.calibration.pxPerUnit);
  }
  function formatArea(areaPx) {
    if (!DATA.calibration.isCalibrated) return Math.round(areaPx).toLocaleString() + " px²";
    const v = areaInUnit(areaPx);
    return (v >= 100 ? v.toFixed(1) : v.toFixed(2)) + " " + DATA.calibration.unitName + "²";
  }
  function formatLength(lenPx) {
    if (!DATA.calibration.isCalibrated) return lenPx.toFixed(1) + " px";
    return (lenPx / DATA.calibration.pxPerUnit).toFixed(2) + " " + DATA.calibration.unitName;
  }

  // Layer switches
  const layerMeta = [
    ["mask", "Mask Overlay", Boolean(DATA.overlayDataUrl)],
    ["bboxes", "BBoxes (" + DATA.objects.length + ")", DATA.objects.length > 0],
    ["manual", "Manual (" + DATA.manualPolygons.length + ")", DATA.manualPolygons.length > 0],
    ["rulers", "Rulers (" + DATA.rulers.length + ")", DATA.rulers.length > 0],
    ["stardist", "StarDist (" + DATA.starDist.length + ")", DATA.starDist.length > 0],
    ["tiles", "WSI Tiles (" + DATA.totalTileCount + ")", DATA.tiles.length > 0],
    ["grid", "Calib Grid", DATA.grid.lines.length > 0],
    ["heatmap", "Density Heat", DATA.objects.length > 0 || DATA.starDist.length > 0],
  ];
  function renderLayerButtons() {
    $("layer-toggles").innerHTML = layerMeta
      .filter((m) => m[2])
      .map(([k, lbl]) => '<button type="button" class="btn ' + (state.layers[k] ? "active" : "") + '" data-layer="' + k + '">' + esc(lbl) + '</button>')
      .join("");
    $("layer-toggles").querySelectorAll("button[data-layer]").forEach((b) => {
      b.addEventListener("click", () => {
        const k = b.getAttribute("data-layer");
        state.layers[k] = !state.layers[k];
        renderLayerButtons();
        renderOverlay();
      });
    });
  }
  renderLayerButtons();

  // Filtered datasets
  function getFilteredObjects() {
    const q = state.search.trim().toLowerCase();
    const arr = DATA.objects.filter((o) => {
      if (o.areaPx < state.minArea) return false;
      if (o.circularity < state.minCirc) return false;
      if (q && !("#" + o.index).includes(q) && !String(o.label).includes(q) && !o.areaText.toLowerCase().includes(q)) return false;
      return true;
    });
    const dir = state.sortDir === "asc" ? 1 : -1;
    arr.sort((a, b) => (a[state.sortKey] - b[state.sortKey]) * dir);
    return arr;
  }

  function getFilteredManual() {
    const q = state.search.trim().toLowerCase();
    return DATA.manualPolygons.filter((p) => {
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || ("#" + p.index).includes(q) || p.areaText.toLowerCase().includes(q);
    });
  }

  function getFilteredRulers() {
    const q = state.search.trim().toLowerCase();
    return DATA.rulers.filter((r) => !q || ("#" + r.index).includes(q) || r.distanceText.toLowerCase().includes(q));
  }

  function getFilteredStarDist() {
    const q = state.search.trim().toLowerCase();
    return DATA.starDist.filter((s) => {
      if (s.prob * 100 < state.minSdProb) return false;
      if (q && !("#" + s.id).includes(q)) return false;
      return true;
    });
  }

  // Transform & Scale Bar
  function updateScaleBar() {
    const hud = $("scale-bar-hud");
    if (!DATA.previewWidth) { hud.style.display = "none"; return; }
    hud.style.display = "";
    const niceSteps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];
    if (DATA.calibration.isCalibrated && DATA.calibration.pxPerUnit > 0) {
      const unitsPerScreenPx = 1 / (DATA.calibration.pxPerUnit * state.zoom);
      const targetUnits = 110 * unitsPerScreenPx;
      let chosen = niceSteps[0];
      for (const s of niceSteps) { if (s <= targetUnits * 1.35) chosen = s; }
      const barPx = chosen / unitsPerScreenPx;
      if (barPx >= 18 && barPx <= 240) {
        $("scale-bar-line").style.width = Math.round(barPx) + "px";
        $("scale-bar-label").textContent = chosen + " " + DATA.calibration.unitName;
        return;
      }
    }
    const targetPx = 110 / Math.max(0.05, state.zoom);
    let chosenPx = niceSteps[0];
    for (const s of niceSteps) { if (s <= targetPx * 1.35) chosenPx = s; }
    const wPx = Math.max(20, Math.min(240, Math.round(chosenPx * state.zoom)));
    $("scale-bar-line").style.width = wPx + "px";
    $("scale-bar-label").textContent = chosenPx + " px";
  }

  function applyTransform() {
    stageXform.style.transform = "translate(" + state.panX + "px," + state.panY + "px) scale(" + state.zoom + ")";
    $("zoom-readout").textContent = Math.round(state.zoom * 100) + "%";
    updateScaleBar();
  }

  function fitViewport() {
    const sw = stage.clientWidth || 720;
    const sh = stage.clientHeight || 520;
    const iw = slideImg.naturalWidth || DATA.previewWidth || 1;
    const ih = slideImg.naturalHeight || DATA.previewHeight || 1;
    const z = Math.min((sw - 28) / iw, (sh - 28) / ih, 3);
    state.zoom = Math.max(0.08, z);
    state.panX = (sw - iw * state.zoom) / 2;
    state.panY = (sh - ih * state.zoom) / 2;
    applyTransform();
  }

  function zoomToBox(cx, cy, w, h) {
    const sw = stage.clientWidth || 720;
    const sh = stage.clientHeight || 520;
    const targetZ = Math.max(0.35, Math.min(10, Math.min(sw / Math.max(40, w * 4.2), sh / Math.max(40, h * 4.2))));
    state.zoom = targetZ;
    state.panX = sw / 2 - cx * targetZ;
    state.panY = sh / 2 - cy * targetZ;
    applyTransform();
  }

  // Lazy cropped thumbnails with vector highlights
  function drawCropCanvas(cv, itemKind, item, sizePx) {
    if (!slideImg.naturalWidth || !item) return;
    const ctx = cv.getContext("2d");
    const iw = slideImg.naturalWidth;
    const ih = slideImg.naturalHeight;
    let rx = 0, ry = 0, rw = 40, rh = 40;
    if (itemKind === "object") {
      rx = item.bx; ry = item.by; rw = Math.max(6, item.bw); rh = Math.max(6, item.bh);
    } else if (itemKind === "manual" || itemKind === "stardist") {
      const pts = itemKind === "manual" ? item.points : item.vertices;
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      const minX = Math.min(...xs), maxX = Math.max(...xs);
      const minY = Math.min(...ys), maxY = Math.max(...ys);
      rx = minX; ry = minY; rw = Math.max(6, maxX - minX); rh = Math.max(6, maxY - minY);
    } else if (itemKind === "ruler") {
      rx = Math.min(item.x1, item.x2); ry = Math.min(item.y1, item.y2);
      rw = Math.max(12, Math.abs(item.x2 - item.x1)); rh = Math.max(12, Math.abs(item.y2 - item.y1));
    } else if (itemKind === "tile") {
      rx = item.pxX; ry = item.pxY; rw = item.pxW; rh = item.pxH;
    }

    const padX = Math.max(12, rw * 0.45);
    const padY = Math.max(12, rh * 0.45);
    const sx = Math.max(0, rx - padX);
    const sy = Math.max(0, ry - padY);
    const sw = Math.min(iw - sx, rw + padX * 2);
    const sh = Math.min(ih - sy, rh + padY * 2);
    if (sw <= 1 || sh <= 1) return;

    const cw = cv.width, ch = cv.height;
    ctx.clearRect(0, 0, cw, ch);
    const sc = Math.min(cw / sw, ch / sh);
    const dw = sw * sc, dh = sh * sc;
    const dx = (cw - dw) / 2, dy = (ch - dh) / 2;
    ctx.drawImage(slideImg, sx, sy, sw, sh, dx, dy, dw, dh);

    if (cw > 90) {
      ctx.save();
      if (itemKind === "object") {
        ctx.strokeStyle = "#32d5e8";
        ctx.lineWidth = 2;
        ctx.strokeRect((rx - sx) * sc + dx, (ry - sy) * sc + dy, rw * sc, rh * sc);
      } else if (itemKind === "manual" || itemKind === "stardist") {
        const pts = itemKind === "manual" ? item.points : item.vertices;
        if (pts && pts.length > 2) {
          ctx.beginPath();
          ctx.moveTo((pts[0].x - sx) * sc + dx, (pts[0].y - sy) * sc + dy);
          for (let i = 1; i < pts.length; i++) {
            ctx.lineTo((pts[i].x - sx) * sc + dx, (pts[i].y - sy) * sc + dy);
          }
          ctx.closePath();
          ctx.fillStyle = itemKind === "manual" ? "rgba(32,201,151,0.2)" : "rgba(50,213,232,0.22)";
          ctx.fill();
          ctx.strokeStyle = itemKind === "manual" ? "#20c997" : "#32d5e8";
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      } else if (itemKind === "ruler") {
        ctx.strokeStyle = "#a78bfa";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo((item.x1 - sx) * sc + dx, (item.y1 - sy) * sc + dy);
        ctx.lineTo((item.x2 - sx) * sc + dx, (item.y2 - sy) * sc + dy);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  const thumbObserver = new IntersectionObserver((entries) => {
    for (const ent of entries) {
      if (!ent.isIntersecting) continue;
      const cv = ent.target;
      const kind = cv.getAttribute("data-kind");
      const key = cv.getAttribute("data-key");
      let item = null;
      if (kind === "object") item = DATA.objects.find((x) => String(x.index) === key);
      else if (kind === "manual") item = DATA.manualPolygons.find((x) => String(x.id) === key);
      else if (kind === "ruler") item = DATA.rulers.find((x) => String(x.id) === key);
      else if (kind === "stardist") item = DATA.starDist.find((x) => String(x.id) === key);
      else if (kind === "tile") item = DATA.tiles.find((x) => String(x.idx) === key);
      if (item) drawCropCanvas(cv, kind, item, 42);
      thumbObserver.unobserve(cv);
    }
  }, { threshold: 0.05 });

  function renderKpis(filteredObjs, filteredManual, filteredRulers, filteredSd) {
    const imgPx = Math.max(1, DATA.previewWidth * DATA.previewHeight);
    const totalFilteredPx = filteredObjs.reduce((s, o) => s + o.areaPx, 0);
    const coveragePct = DATA.objects.length > 0
      ? (filteredObjs.length === DATA.objects.length && DATA.method.areaFractionPct > 0
        ? DATA.method.areaFractionPct
        : (totalFilteredPx / imgPx) * 100)
      : 0;
    const meanAreaPx = filteredObjs.length ? totalFilteredPx / filteredObjs.length : 0;
    const meanCirc = filteredObjs.length
      ? filteredObjs.reduce((s, o) => s + o.circularity, 0) / filteredObjs.length
      : 0;

    const kpis = [
      [
        "Segmented Objects",
        String(filteredObjs.length),
        DATA.objects.length ? ("Filtered from " + DATA.objects.length + " total") : "No raster mask objects",
        "var(--accent)",
      ],
      [
        "Tissue / Mask Coverage",
        coveragePct.toFixed(2) + "%",
        formatArea(totalFilteredPx) + " segmented area",
        "var(--emerald)",
      ],
      [
        "Mean Area & Circularity",
        filteredObjs.length ? formatArea(meanAreaPx) : "—",
        filteredObjs.length ? ("Mean circularity: " + meanCirc.toFixed(3)) : "Awaiting mask analysis",
        "var(--amber)",
      ],
      [
        "Manual & Ruler Layers",
        String(filteredManual.length + filteredRulers.length),
        filteredManual.length + " polygon(s) • " + filteredRulers.length + " ruler(s)",
        "var(--violet)",
      ],
      [
        "StarDist & WSI Plan",
        filteredSd.length ? (filteredSd.length + " nuclei") : (DATA.totalTileCount + " tiles"),
        filteredSd.length
          ? (DATA.totalTileCount + " planned WSI tile(s)")
          : (DATA.calibration.isCalibrated ? "Calibrated (" + DATA.calibration.unitName + ")" : "Pixel space"),
        "var(--accent)",
      ],
    ];
    $("kpi-grid").innerHTML = kpis.map(([lbl, val, sub, clr]) =>
      '<div class="panel kpi-card">' +
      '<div class="kpi-label">' + esc(lbl) + '</div>' +
      '<div class="kpi-value" style="color:' + clr + ';">' + esc(val) + '</div>' +
      '<div class="kpi-sub">' + esc(sub) + '</div></div>'
    ).join("");
  }

  function renderMethodSummary() {
    const m = DATA.method;
    const rows = [
      ["Mode", m.modeSummary],
      ["Min Object Filter", m.minObjectSize + " px²"],
      ["Threshold Cut", m.computedThreshold != null ? String(m.computedThreshold) : (m.isGrayscaleMode ? m.grayscaleMin + "–" + m.grayscaleMax : "HSV / Seed")],
      ["Overlay Style", DATA.overlayMode + " (" + state.maskOpacity + "%)"],
      ["Processing Time", m.processingTimeMs != null ? m.processingTimeMs.toFixed(1) + " ms" : "N/A"],
      ["Grid", DATA.grid.enabled ? DATA.grid.rows + "×" + DATA.grid.columns + " (" + DATA.grid.markerType + ")" : "Disabled"],
    ];
    $("method-summary").innerHTML =
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px 10px;font-size:11.5px;">' +
      rows.map(([k, v]) => '<div><span style="color:var(--text-3);">' + esc(k) + ':</span> <b>' + esc(v) + '</b></div>').join("") +
      "</div>";
  }

  function renderIntensityHistogram() {
    const hist = DATA.histogram;
    if (!hist || !hist.length) {
      $("chart-intensity").innerHTML = '<div style="font-size:11.5px;color:var(--text-3);">Intensity histogram unavailable.</div>';
      return;
    }
    const buckets = 32;
    const binned = new Array(buckets).fill(0);
    for (let i = 0; i < Math.min(256, hist.length); i++) {
      binned[Math.floor((i / 256) * buckets)] += hist[i];
    }
    const maxV = Math.max(1, ...binned);
    const svgW = 320, svgH = 110;
    const thrX = DATA.method.computedThreshold != null ? (DATA.method.computedThreshold / 255) * svgW : null;
    $("chart-intensity").innerHTML =
      '<svg viewBox="0 0 ' + svgW + ' ' + svgH + '" style="width:100%;height:115px;">' +
      binned.map((v, i) => {
        const h = (v / maxV) * 86;
        const x = i * (svgW / buckets);
        return '<rect x="' + (x + 1).toFixed(1) + '" y="' + (96 - h).toFixed(1) + '" width="' + (svgW / buckets - 2).toFixed(1) + '" height="' + h.toFixed(1) + '" rx="1.5" fill="var(--accent)" fill-opacity="0.72"><title>Bin ' + (i * 8) + '–' + ((i + 1) * 8 - 1) + ': ' + v + '</title></rect>';
      }).join("") +
      (thrX != null ? '<line x1="' + thrX.toFixed(1) + '" y1="4" x2="' + thrX.toFixed(1) + '" y2="96" stroke="#f5b942" stroke-width="2" stroke-dasharray="3,2"/><text x="' + Math.min(svgW - 44, Math.max(4, thrX + 4)) + '" y="14" fill="#f5b942" font-size="9.5" font-family="monospace">Thr ' + DATA.method.computedThreshold + '</text>' : "") +
      '<text x="2" y="108" fill="var(--text-3)" font-size="9" font-family="monospace">0 (Dark)</text>' +
      '<text x="' + (svgW - 58) + '" y="108" fill="var(--text-3)" font-size="9" font-family="monospace">255 (Bright)</text>' +
      "</svg>";
  }

  function renderOverlay() {
    const iw = slideImg.naturalWidth || DATA.previewWidth || 1;
    const ih = slideImg.naturalHeight || DATA.previewHeight || 1;
    overlaySvg.setAttribute("viewBox", "0 0 " + iw + " " + ih);
    const sw = Math.max(1.2, Math.min(iw, ih) / 520);
    const fs = Math.max(10, Math.min(iw, ih) / 68);

    maskImg.style.display = DATA.overlayDataUrl && state.layers.mask && !state.peeking ? "block" : "none";
    maskImg.style.opacity = String(state.maskOpacity / 100);

    if (state.peeking) {
      overlaySvg.innerHTML = "";
      heatCanvas.width = iw; heatCanvas.height = ih;
      heatCanvas.getContext("2d").clearRect(0, 0, iw, ih);
      return;
    }

    const parts = [];
    // 1. Calibration Grid
    if (state.layers.grid && DATA.grid.lines.length) {
      for (const l of DATA.grid.lines) {
        parts.push('<line x1="' + l.x1 + '" y1="' + l.y1 + '" x2="' + l.x2 + '" y2="' + l.y2 + '" stroke="rgba(255,255,255,0.24)" stroke-width="' + (sw * 0.7) + '" pointer-events="none"/>');
      }
      for (const mk of DATA.grid.markers.slice(0, 600)) {
        parts.push('<circle cx="' + mk.x + '" cy="' + mk.y + '" r="' + (sw * 1.4) + '" fill="' + esc(mk.color || "#32d5e8") + '" pointer-events="none"/>');
      }
    }

    // 2. WSI Tile Grid
    if (state.layers.tiles && DATA.tiles.length) {
      for (const t of DATA.tiles.slice(0, 500)) {
        const isSel = state.selectedItem?.kind === "tile" && state.selectedItem.id === t.idx;
        parts.push(
          '<rect class="ov-item" data-kind="tile" data-key="' + t.idx + '" x="' + t.pxX + '" y="' + t.pxY + '" width="' + t.pxW + '" height="' + t.pxH + '" ' +
          'fill="rgba(167,139,250,' + (isSel ? "0.22" : "0.04") + ')" stroke="#a78bfa" stroke-opacity="0.65" stroke-width="' + (isSel ? sw * 2 : sw * 0.85) + '" style="cursor:pointer;"/>'
        );
      }
    }

    // 3. Segmented Object BBoxes
    const filteredObjs = getFilteredObjects();
    if (state.layers.bboxes && filteredObjs.length) {
      for (const o of filteredObjs.slice(0, 1200)) {
        const isSel = state.selectedItem?.kind === "object" && state.selectedItem.id === o.index;
        const col = isSel ? "#f5b942" : "#32d5e8";
        parts.push(
          '<rect class="ov-item" data-kind="object" data-key="' + o.index + '" x="' + o.bx + '" y="' + o.by + '" width="' + o.bw + '" height="' + o.bh + '" ' +
          'fill="' + col + '" fill-opacity="' + (isSel ? "0.26" : "0.05") + '" stroke="' + col + '" stroke-width="' + (isSel ? sw * 2.2 : sw) + '" style="cursor:pointer;"/>'
        );
        if (isSel || filteredObjs.length <= 80) {
          parts.push('<text x="' + (o.bx + 2) + '" y="' + Math.max(fs, o.by - 3) + '" fill="' + col + '" font-size="' + fs + '" font-weight="700" font-family="monospace" pointer-events="none">#' + o.index + '</text>');
        }
      }
    }

    // 4. StarDist Contours
    const filteredSd = getFilteredStarDist();
    if (state.layers.stardist && filteredSd.length) {
      for (const s of filteredSd.slice(0, 1500)) {
        if (!s.vertices || s.vertices.length < 3) continue;
        const isSel = state.selectedItem?.kind === "stardist" && state.selectedItem.id === s.id;
        const ptsStr = s.vertices.map((v) => v.x.toFixed(1) + "," + v.y.toFixed(1)).join(" ");
        parts.push(
          '<polygon class="ov-item" data-kind="stardist" data-key="' + s.id + '" points="' + ptsStr + '" ' +
          'fill="' + (isSel ? "rgba(245,185,66,0.34)" : "rgba(50,213,232,0.18)") + '" stroke="' + (isSel ? "#f5b942" : "#32d5e8") + '" stroke-width="' + (isSel ? sw * 2.1 : sw * 0.95) + '" style="cursor:pointer;"/>'
        );
      }
    }

    // 5. Manual Polygons
    const filteredManual = getFilteredManual();
    if (state.layers.manual && filteredManual.length) {
      for (const p of filteredManual) {
        if (!p.points || p.points.length < 3) continue;
        const isSel = state.selectedItem?.kind === "manual" && String(state.selectedItem.id) === String(p.id);
        const ptsStr = p.points.map((pt) => pt.x.toFixed(1) + "," + pt.y.toFixed(1)).join(" ");
        const cx = p.points.reduce((a, b) => a + b.x, 0) / p.points.length;
        const cy = p.points.reduce((a, b) => a + b.y, 0) / p.points.length;
        parts.push(
          '<polygon class="ov-item" data-kind="manual" data-key="' + esc(p.id) + '" points="' + ptsStr + '" ' +
          'fill="rgba(32,201,151,' + (isSel ? "0.32" : "0.18") + ')" stroke="' + (isSel ? "#f5b942" : "#20c997") + '" stroke-width="' + (isSel ? sw * 2.3 : sw * 1.4) + '" style="cursor:pointer;"/>' +
          '<text x="' + cx.toFixed(1) + '" y="' + cy.toFixed(1) + '" text-anchor="middle" fill="#eef4ff" font-size="' + fs + '" font-weight="700" pointer-events="none">' + esc(p.name) + ' (' + esc(p.areaText) + ')</text>'
        );
      }
    }

    // 6. Ruler Measurements
    const filteredRulers = getFilteredRulers();
    if (state.layers.rulers && filteredRulers.length) {
      for (const r of filteredRulers) {
        const isSel = state.selectedItem?.kind === "ruler" && String(state.selectedItem.id) === String(r.id);
        const mx = (r.x1 + r.x2) / 2, my = (r.y1 + r.y2) / 2;
        const stroke = isSel ? "#f5b942" : "#a78bfa";
        parts.push(
          '<line class="ov-item" data-kind="ruler" data-key="' + esc(r.id) + '" x1="' + r.x1 + '" y1="' + r.y1 + '" x2="' + r.x2 + '" y2="' + r.y2 + '" stroke="' + stroke + '" stroke-width="' + (sw * 2.1) + '" style="cursor:pointer;"/>' +
          '<circle cx="' + r.x1 + '" cy="' + r.y1 + '" r="' + (sw * 2.2) + '" fill="' + stroke + '" pointer-events="none"/>' +
          '<circle cx="' + r.x2 + '" cy="' + r.y2 + '" r="' + (sw * 2.2) + '" fill="' + stroke + '" pointer-events="none"/>' +
          '<text x="' + mx.toFixed(1) + '" y="' + Math.max(fs, my - 6).toFixed(1) + '" text-anchor="middle" fill="' + stroke + '" font-size="' + fs + '" font-weight="700" pointer-events="none">' + esc(r.distanceText) + '</text>'
        );
      }
    }

    overlaySvg.innerHTML = parts.join("");

    overlaySvg.querySelectorAll(".ov-item").forEach((el) => {
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const kind = el.getAttribute("data-kind");
        const key = el.getAttribute("data-key");
        selectEntity(kind, kind === "object" || kind === "stardist" || kind === "tile" ? Number(key) : key, false);
      });
      el.addEventListener("mousemove", (ev) => {
        const kind = el.getAttribute("data-kind");
        const key = el.getAttribute("data-key");
        tooltip.style.display = "block";
        tooltip.style.left = ev.clientX + 12 + "px";
        tooltip.style.top = ev.clientY + 12 + "px";
        if (kind === "object") {
          const o = DATA.objects.find((x) => String(x.index) === key);
          if (o) tooltip.innerHTML = "<b>Object #" + o.index + "</b><br>Area: " + esc(o.areaText) + " (" + Math.round(o.areaPx) + " px²)<br>Circularity: " + o.circularity.toFixed(3);
        } else if (kind === "manual") {
          const p = DATA.manualPolygons.find((x) => String(x.id) === key);
          if (p) tooltip.innerHTML = "<b>" + esc(p.name) + "</b><br>Area: " + esc(p.areaText) + " • " + p.points.length + " vertices";
        } else if (kind === "ruler") {
          const r = DATA.rulers.find((x) => String(x.id) === key);
          if (r) tooltip.innerHTML = "<b>Ruler #" + r.index + "</b><br>Length: " + esc(r.distanceText) + " (" + r.distPx.toFixed(1) + " px)";
        } else if (kind === "stardist") {
          const s = DATA.starDist.find((x) => String(x.id) === key);
          if (s) tooltip.innerHTML = "<b>StarDist Nucleus #" + s.id + "</b><br>Prob: " + (s.prob * 100).toFixed(1) + "% • Area: " + formatArea(s.areaPx);
        } else if (kind === "tile") {
          const t = DATA.tiles.find((x) => String(x.idx) === key);
          if (t) tooltip.innerHTML = "<b>WSI Tile [" + t.tx + ", " + t.ty + "]</b><br>Origin: (" + t.x + ", " + t.y + ") • " + t.w + "×" + t.h;
        }
      });
      el.addEventListener("mouseleave", () => { tooltip.style.display = "none"; });
    });

    // Density heatmap overlay on slide
    heatCanvas.width = iw; heatCanvas.height = ih;
    const hctx = heatCanvas.getContext("2d");
    hctx.clearRect(0, 0, iw, ih);
    const pts = filteredObjs.length ? filteredObjs : filteredSd;
    if (state.layers.heatmap && pts.length > 0) {
      const cols = 16, rows = 16;
      const grid = new Array(cols * rows).fill(0);
      for (const p of pts) {
        const gx = Math.min(cols - 1, Math.max(0, Math.floor((p.cx / iw) * cols)));
        const gy = Math.min(rows - 1, Math.max(0, Math.floor((p.cy / ih) * rows)));
        grid[gy * cols + gx]++;
      }
      const peak = Math.max(1, ...grid);
      const cw = iw / cols, ch = ih / rows;
      for (let gy = 0; gy < rows; gy++) {
        for (let gx = 0; gx < cols; gx++) {
          const v = grid[gy * cols + gx] / peak;
          if (v <= 0) continue;
          const hue = (1 - v) * 210;
          hctx.fillStyle = "hsla(" + hue + ", 92%, 55%, " + (0.14 + v * 0.48) + ")";
          hctx.fillRect(gx * cw, gy * ch, cw, ch);
        }
      }
    }
  }

  function renderCharts(filteredObjs, filteredSd) {
    const src = filteredObjs.length ? filteredObjs : filteredSd;
    // 1. Area Distribution Histogram SVG
    if (!src.length) {
      $("chart-area-hist").innerHTML = '<div style="font-size:12px;color:var(--text-3);padding:30px 0;text-align:center;">No objects or nuclei to plot.</div>';
    } else {
      const vals = src.map((x) => areaInUnit(x.areaPx));
      const minV = Math.min(...vals), maxV = Math.max(minV + 1e-6, Math.max(...vals));
      const bins = new Array(8).fill(0);
      for (const v of vals) {
        const b = Math.min(7, Math.floor(((v - minV) / (maxV - minV)) * 8));
        bins[b]++;
      }
      const maxBin = Math.max(1, ...bins);
      const step = (maxV - minV) / 8;
      $("chart-area-hist").innerHTML =
        '<svg viewBox="0 0 320 175" style="width:100%;height:185px;">' +
        bins.map((cnt, i) => {
          const h = (cnt / maxBin) * 124;
          const x = 14 + i * 37;
          const y = 144 - h;
          const b0 = minV + i * step;
          return '<rect x="' + x + '" y="' + y.toFixed(1) + '" width="30" height="' + h.toFixed(1) + '" rx="4" fill="#32d5e8" fill-opacity="0.8"><title>' + b0.toFixed(1) + '–' + (b0 + step).toFixed(1) + ': ' + cnt + '</title></rect>' +
            '<text x="' + (x + 15) + '" y="162" text-anchor="middle" fill="#7f91ad" font-size="8.5" font-family="monospace">' + (b0 >= 100 ? Math.round(b0) : b0.toFixed(1)) + '</text>' +
            (cnt > 0 ? '<text x="' + (x + 15) + '" y="' + Math.max(12, y - 4).toFixed(1) + '" text-anchor="middle" fill="var(--text-1)" font-size="9" font-family="monospace">' + cnt + '</text>' : "");
        }).join("") +
        "</svg>";
    }

    // 2. Circularity Histogram SVG
    if (!filteredObjs.length) {
      $("chart-circ-hist").innerHTML = '<div style="font-size:12px;color:var(--text-3);padding:30px 0;text-align:center;">Run Threshold or Smart AI segmentation to inspect object circularity.</div>';
    } else {
      const bins = new Array(10).fill(0);
      for (const o of filteredObjs) {
        bins[Math.min(9, Math.max(0, Math.floor(o.circularity * 10)))]++;
      }
      const maxBin = Math.max(1, ...bins);
      $("chart-circ-hist").innerHTML =
        '<svg viewBox="0 0 320 175" style="width:100%;height:185px;">' +
        bins.map((cnt, i) => {
          const h = (cnt / maxBin) * 124;
          const x = 14 + i * 30;
          const y = 144 - h;
          return '<rect x="' + x + '" y="' + y.toFixed(1) + '" width="24" height="' + h.toFixed(1) + '" rx="4" fill="#20c997" fill-opacity="0.82"><title>' + (i / 10).toFixed(1) + '–' + ((i + 1) / 10).toFixed(1) + ': ' + cnt + '</title></rect>' +
            '<text x="' + (x + 12) + '" y="162" text-anchor="middle" fill="#7f91ad" font-size="9" font-family="monospace">' + (i / 10).toFixed(1) + '</text>' +
            (cnt > 0 ? '<text x="' + (x + 12) + '" y="' + Math.max(12, y - 4).toFixed(1) + '" text-anchor="middle" fill="var(--text-1)" font-size="9" font-family="monospace">' + cnt + '</text>' : "");
        }).join("") +
        "</svg>";
    }

    // 3. Area vs Circularity Scatter Plot
    if (!filteredObjs.length) {
      $("chart-scatter").innerHTML = '<div style="font-size:12px;color:var(--text-3);padding:30px 0;text-align:center;">No segmented objects for scatter plot.</div>';
    } else {
      const sample = filteredObjs.slice(0, 600);
      const maxA = Math.max(10, ...sample.map((o) => o.areaPx));
      $("chart-scatter").innerHTML =
        '<svg viewBox="0 0 320 175" style="width:100%;height:185px;background:rgba(0,0,0,0.16);border-radius:10px;">' +
        '<line x1="28" y1="150" x2="310" y2="150" stroke="rgba(255,255,255,0.14)"/>' +
        '<line x1="28" y1="12" x2="28" y2="150" stroke="rgba(255,255,255,0.14)"/>' +
        sample.map((o) => {
          const cx = 32 + (o.areaPx / maxA) * 268;
          const cy = 146 - Math.min(1, Math.max(0, o.circularity)) * 128;
          const isSel = state.selectedItem?.kind === "object" && state.selectedItem.id === o.index;
          return '<circle class="scat-pt" data-idx="' + o.index + '" cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + (isSel ? 5 : 3.2) + '" fill="' + (isSel ? "#f5b942" : "#32d5e8") + '" fill-opacity="0.84" style="cursor:pointer;"><title>#' + o.index + ' (' + esc(o.areaText) + ', circ ' + o.circularity.toFixed(2) + ')</title></circle>';
        }).join("") +
        '<text x="170" y="167" text-anchor="middle" fill="#7f91ad" font-size="9">Area (px²) →</text>' +
        '<text x="12" y="84" text-anchor="middle" fill="#7f91ad" font-size="9" transform="rotate(-90 12 84)">Circularity →</text>' +
        "</svg>";
      $("chart-scatter").querySelectorAll(".scat-pt").forEach((pt) => {
        pt.addEventListener("click", () => selectEntity("object", Number(pt.getAttribute("data-idx")), true));
      });
    }

    // 4. Spatial Density Mini Heatmap Canvas
    const dcv = $("chart-density");
    const dctx = dcv.getContext("2d");
    const cols = 16, rows = 16;
    const grid = new Array(cols * rows).fill(0);
    for (const p of src) {
      const gx = Math.min(cols - 1, Math.max(0, Math.floor((p.cx / Math.max(1, DATA.previewWidth)) * cols)));
      const gy = Math.min(rows - 1, Math.max(0, Math.floor((p.cy / Math.max(1, DATA.previewHeight)) * rows)));
      grid[gy * cols + gx]++;
    }
    const peak = Math.max(1, ...grid);
    const cw = dcv.width / cols, ch = dcv.height / rows;
    dctx.clearRect(0, 0, dcv.width, dcv.height);
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const cnt = grid[gy * cols + gx];
        const v = cnt / peak;
        const hue = (1 - v) * 215;
        dctx.fillStyle = cnt ? "hsl(" + hue + ", 85%, " + (24 + v * 36) + "%)" : "rgba(255,255,255,0.03)";
        dctx.fillRect(gx * cw + 1, gy * ch + 1, cw - 2, ch - 2);
      }
    }
  }

  function renderSelectedInspector() {
    const sel = state.selectedItem;
    const box = $("selected-inspector");
    if (!sel) {
      box.innerHTML = '<div style="font-size:12px;color:var(--text-3);">Click any bounding box, manual polygon, ruler, StarDist nucleus, or table row to inspect coordinates, calibrated dimensions &amp; zoomed crop.</div>';
      return;
    }
    let html = "";
    if (sel.kind === "object") {
      const o = DATA.objects.find((x) => x.index === sel.id);
      if (o) {
        html =
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
          '<strong style="color:var(--accent);font-size:13px;">Object #' + o.index + '</strong>' +
          '<button type="button" class="btn" id="btn-inspect-modal" style="padding:4px 8px;font-size:11px;">Zoom Crop</button></div>' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:11.5px;font-family:monospace;">' +
          '<div>Area: <b>' + esc(o.areaText) + '</b></div>' +
          '<div>Raw px²: <b>' + Math.round(o.areaPx) + ' px²</b></div>' +
          '<div>Circularity: <b>' + o.circularity.toFixed(3) + '</b></div>' +
          '<div>Perimeter: <b>' + formatLength(o.perimeterPx) + '</b></div>' +
          '<div>Centroid: <b>(' + Math.round(o.cx) + ', ' + Math.round(o.cy) + ')</b></div>' +
          '<div>Box: <b>' + o.bw + '×' + o.bh + ' px</b></div></div>';
      }
    } else if (sel.kind === "manual") {
      const p = DATA.manualPolygons.find((x) => String(x.id) === String(sel.id));
      if (p) {
        html =
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
          '<strong style="color:var(--emerald);font-size:13px;">' + esc(p.name) + '</strong>' +
          '<button type="button" class="btn" id="btn-inspect-modal" style="padding:4px 8px;font-size:11px;">Zoom Crop</button></div>' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:11.5px;font-family:monospace;">' +
          '<div>Area: <b>' + esc(p.areaText) + '</b></div>' +
          '<div>Raw px²: <b>' + Math.round(p.areaPx) + ' px²</b></div>' +
          '<div>Vertices: <b>' + p.points.length + '</b></div></div>';
      }
    } else if (sel.kind === "ruler") {
      const r = DATA.rulers.find((x) => String(x.id) === String(sel.id));
      if (r) {
        html =
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
          '<strong style="color:var(--violet);font-size:13px;">Ruler #' + r.index + '</strong>' +
          '<button type="button" class="btn" id="btn-inspect-modal" style="padding:4px 8px;font-size:11px;">Zoom Crop</button></div>' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:11.5px;font-family:monospace;">' +
          '<div>Distance: <b>' + esc(r.distanceText) + '</b></div>' +
          '<div>Raw px: <b>' + r.distPx.toFixed(1) + ' px</b></div>' +
          '<div>Start: <b>(' + Math.round(r.x1) + ', ' + Math.round(r.y1) + ')</b></div>' +
          '<div>End: <b>(' + Math.round(r.x2) + ', ' + Math.round(r.y2) + ')</b></div></div>';
      }
    } else if (sel.kind === "stardist") {
      const s = DATA.starDist.find((x) => x.id === sel.id);
      if (s) {
        html =
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
          '<strong style="color:var(--accent);font-size:13px;">StarDist Nucleus #' + s.id + '</strong>' +
          '<button type="button" class="btn" id="btn-inspect-modal" style="padding:4px 8px;font-size:11px;">Zoom Crop</button></div>' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:11.5px;font-family:monospace;">' +
          '<div>Probability: <b>' + (s.prob * 100).toFixed(1) + '%</b></div>' +
          '<div>Area: <b>' + formatArea(s.areaPx) + '</b></div>' +
          '<div>Center: <b>(' + Math.round(s.cx) + ', ' + Math.round(s.cy) + ')</b></div>' +
          '<div>Contour Rays: <b>' + s.vertices.length + '</b></div></div>';
      }
    } else if (sel.kind === "tile") {
      const t = DATA.tiles.find((x) => x.idx === sel.id);
      if (t) {
        html =
          '<div style="font-size:12px;font-family:monospace;">' +
          '<strong style="color:var(--violet);">WSI Tile [' + t.tx + ', ' + t.ty + ']</strong>' +
          '<div style="margin-top:6px;">Native Region: (' + t.x + ', ' + t.y + ') • ' + t.w + '×' + t.h + ' px</div></div>';
      }
    }
    box.innerHTML = html || '<div style="font-size:12px;color:var(--text-3);">Item unavailable.</div>';
    const modalBtn = $("btn-inspect-modal");
    if (modalBtn) modalBtn.addEventListener("click", () => openModal(sel.kind, sel.id));
  }

  function renderTabsAndTable(filteredObjs, filteredManual, filteredRulers, filteredSd) {
    $("data-tabs").innerHTML = availableTabs.map((t) => {
      const count = t.key === "objects" ? filteredObjs.length
        : t.key === "manual" ? filteredManual.length
        : t.key === "rulers" ? filteredRulers.length
        : t.key === "stardist" ? filteredSd.length
        : DATA.totalTileCount;
      return '<button type="button" role="tab" aria-selected="' + (state.activeDataTab === t.key) + '" class="tab-btn ' + (state.activeDataTab === t.key ? "active" : "") + '" data-dtab="' + t.key + '">' + esc(t.label) + ' <span class="pill">' + count + '</span></button>';
    }).join("");

    $("data-tabs").querySelectorAll("button[data-dtab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeDataTab = btn.getAttribute("data-dtab");
        state.page = 1;
        renderAll();
      });
    });

    const head = $("tbl-head");
    const body = $("tbl-body");
    const pg = $("pagination");

    if (state.activeDataTab === "objects") {
      $("tbl-caption").textContent = "Segmented raster objects";
      $("tbl-count").textContent = filteredObjs.length + " visible";
      const totalPages = Math.max(1, Math.ceil(filteredObjs.length / state.pageSize));
      if (state.page > totalPages) state.page = totalPages;
      const start = (state.page - 1) * state.pageSize;
      const slice = filteredObjs.slice(start, start + state.pageSize);

      const cols = [
        { k: null, label: "Crop" },
        { k: "index", label: "ID" },
        { k: "areaPx", label: "Area" },
        { k: "circularity", label: "Circularity" },
        { k: "perimeterPx", label: "Perimeter" },
        { k: null, label: "Centroid" },
        { k: null, label: "Inspect" },
      ];
      head.innerHTML = "<tr>" + cols.map((c) => {
        if (!c.k) return '<th scope="col">' + esc(c.label) + '</th>';
        const sortAttr = state.sortKey === c.k ? (' aria-sort="' + (state.sortDir === "asc" ? "ascending" : "descending") + '"') : "";
        return '<th scope="col"' + sortAttr + '><button type="button" class="sort-btn" data-sort="' + c.k + '" aria-description="Sortable"><span>' + esc(c.label) + '</span><span class="sort-ind" aria-hidden="true"></span></button></th>';
      }).join("") + "</tr>";

      head.querySelectorAll("button.sort-btn").forEach((b) => {
        b.addEventListener("click", () => {
          const k = b.getAttribute("data-sort");
          if (state.sortKey === k) state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
          else { state.sortKey = k; state.sortDir = "desc"; }
          $("sel-sort").value = state.sortKey + ":" + state.sortDir;
          $("sort-status").textContent = "Sorted by " + b.textContent.trim() + ", " + state.sortDir;
          renderAll();
        });
      });

      body.innerHTML = slice.length ? slice.map((o) => {
        const isSel = state.selectedItem?.kind === "object" && state.selectedItem.id === o.index;
        const pct = Math.min(100, Math.round(o.circularity * 100));
        return (
          '<tr class="data-row ' + (isSel ? "selected" : "") + '" data-kind="object" data-key="' + o.index + '">' +
          '<td><canvas class="thumb-canvas" width="42" height="42" data-kind="object" data-key="' + o.index + '"></canvas></td>' +
          '<td style="font-family:monospace;font-weight:700;color:var(--accent);">#' + o.index + '</td>' +
          '<td style="font-family:monospace;"><b>' + esc(o.areaText) + '</b> <span style="color:var(--text-3);font-size:11px;">(' + Math.round(o.areaPx) + ' px²)</span></td>' +
          '<td><span class="metric-bar"><span class="metric-fill" style="width:' + pct + '%;background:var(--emerald);"></span></span><b style="font-family:monospace;">' + o.circularity.toFixed(3) + '</b></td>' +
          '<td style="font-family:monospace;">' + formatLength(o.perimeterPx) + '</td>' +
          '<td style="font-family:monospace;color:var(--text-3);">(' + Math.round(o.cx) + ', ' + Math.round(o.cy) + ')</td>' +
          '<td class="no-print"><button type="button" class="btn open-modal-btn" data-kind="object" data-key="' + o.index + '" style="padding:4px 8px;font-size:11px;">Inspect</button></td>' +
          "</tr>"
        );
      }).join("") : '<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--text-3);">No segmented objects match the current filters.</td></tr>';

      renderPagination(filteredObjs.length, start, slice.length, totalPages);
    } else if (state.activeDataTab === "manual") {
      $("tbl-caption").textContent = "Manual polygon regions";
      $("tbl-count").textContent = filteredManual.length + " visible";
      head.innerHTML = '<tr><th scope="col">Crop</th><th scope="col">Region Name</th><th scope="col">Calibrated Area</th><th scope="col">Pixel Area</th><th scope="col">Vertices</th><th scope="col">Inspect</th></tr>';
      body.innerHTML = filteredManual.length ? filteredManual.map((p) => {
        const isSel = state.selectedItem?.kind === "manual" && String(state.selectedItem.id) === String(p.id);
        return (
          '<tr class="data-row ' + (isSel ? "selected" : "") + '" data-kind="manual" data-key="' + esc(p.id) + '">' +
          '<td><canvas class="thumb-canvas" width="42" height="42" data-kind="manual" data-key="' + esc(p.id) + '"></canvas></td>' +
          '<td style="font-weight:700;color:var(--emerald);">' + esc(p.name) + '</td>' +
          '<td style="font-family:monospace;font-weight:600;">' + esc(p.areaText) + '</td>' +
          '<td style="font-family:monospace;color:var(--text-3);">' + Math.round(p.areaPx) + ' px²</td>' +
          '<td style="font-family:monospace;">' + p.points.length + ' pts</td>' +
          '<td class="no-print"><button type="button" class="btn open-modal-btn" data-kind="manual" data-key="' + esc(p.id) + '" style="padding:4px 8px;font-size:11px;">Inspect</button></td>' +
          "</tr>"
        );
      }).join("") : '<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--text-3);">No manual polygons match search.</td></tr>';
      pg.innerHTML = "";
    } else if (state.activeDataTab === "rulers") {
      $("tbl-caption").textContent = "Ruler distance measurements";
      $("tbl-count").textContent = filteredRulers.length + " visible";
      head.innerHTML = '<tr><th scope="col">Crop</th><th scope="col">#</th><th scope="col">Measured Distance</th><th scope="col">Span (px)</th><th scope="col">Endpoints</th><th scope="col">Inspect</th></tr>';
      body.innerHTML = filteredRulers.length ? filteredRulers.map((r) => {
        const isSel = state.selectedItem?.kind === "ruler" && String(state.selectedItem.id) === String(r.id);
        return (
          '<tr class="data-row ' + (isSel ? "selected" : "") + '" data-kind="ruler" data-key="' + esc(r.id) + '">' +
          '<td><canvas class="thumb-canvas" width="42" height="42" data-kind="ruler" data-key="' + esc(r.id) + '"></canvas></td>' +
          '<td style="font-family:monospace;font-weight:700;color:var(--violet);">#' + r.index + '</td>' +
          '<td style="font-family:monospace;font-weight:700;">' + esc(r.distanceText) + '</td>' +
          '<td style="font-family:monospace;color:var(--text-3);">' + r.distPx.toFixed(1) + ' px</td>' +
          '<td style="font-family:monospace;">(' + Math.round(r.x1) + ',' + Math.round(r.y1) + ') → (' + Math.round(r.x2) + ',' + Math.round(r.y2) + ')</td>' +
          '<td class="no-print"><button type="button" class="btn open-modal-btn" data-kind="ruler" data-key="' + esc(r.id) + '" style="padding:4px 8px;font-size:11px;">Inspect</button></td>' +
          "</tr>"
        );
      }).join("") : '<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--text-3);">No rulers match search.</td></tr>';
      pg.innerHTML = "";
    } else if (state.activeDataTab === "stardist") {
      $("tbl-caption").textContent = "Decoded StarDist nuclei contours";
      $("tbl-count").textContent = filteredSd.length + " visible";
      const totalPages = Math.max(1, Math.ceil(filteredSd.length / state.pageSize));
      if (state.page > totalPages) state.page = totalPages;
      const start = (state.page - 1) * state.pageSize;
      const slice = filteredSd.slice(start, start + state.pageSize);
      head.innerHTML = '<tr><th scope="col">Crop</th><th scope="col">Nucleus ID</th><th scope="col">Probability</th><th scope="col">Area</th><th scope="col">Center</th><th scope="col">Inspect</th></tr>';
      body.innerHTML = slice.length ? slice.map((s) => {
        const isSel = state.selectedItem?.kind === "stardist" && state.selectedItem.id === s.id;
        const pct = Math.round(s.prob * 100);
        return (
          '<tr class="data-row ' + (isSel ? "selected" : "") + '" data-kind="stardist" data-key="' + s.id + '">' +
          '<td><canvas class="thumb-canvas" width="42" height="42" data-kind="stardist" data-key="' + s.id + '"></canvas></td>' +
          '<td style="font-family:monospace;font-weight:700;color:var(--accent);">#' + s.id + '</td>' +
          '<td><span class="metric-bar"><span class="metric-fill" style="width:' + pct + '%;background:var(--accent);"></span></span><b style="font-family:monospace;">' + (s.prob * 100).toFixed(1) + '%</b></td>' +
          '<td style="font-family:monospace;">' + formatArea(s.areaPx) + '</td>' +
          '<td style="font-family:monospace;color:var(--text-3);">(' + Math.round(s.cx) + ', ' + Math.round(s.cy) + ')</td>' +
          '<td class="no-print"><button type="button" class="btn open-modal-btn" data-kind="stardist" data-key="' + s.id + '" style="padding:4px 8px;font-size:11px;">Inspect</button></td>' +
          "</tr>"
        );
      }).join("") : '<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--text-3);">No StarDist nuclei match filters.</td></tr>';
      renderPagination(filteredSd.length, start, slice.length, totalPages);
    } else if (state.activeDataTab === "tiles") {
      $("tbl-caption").textContent = "WSI tile plan";
      $("tbl-count").textContent = DATA.tiles.length + " listed" + (DATA.totalTileCount > DATA.tiles.length ? " (of " + DATA.totalTileCount + ")" : "");
      const totalPages = Math.max(1, Math.ceil(DATA.tiles.length / state.pageSize));
      if (state.page > totalPages) state.page = totalPages;
      const start = (state.page - 1) * state.pageSize;
      const slice = DATA.tiles.slice(start, start + state.pageSize);
      head.innerHTML = '<tr><th scope="col">Crop</th><th scope="col">Grid [X, Y]</th><th scope="col">Native Origin</th><th scope="col">Tile Size</th><th scope="col">Action</th></tr>';
      body.innerHTML = slice.map((t) => {
        const isSel = state.selectedItem?.kind === "tile" && state.selectedItem.id === t.idx;
        return (
          '<tr class="data-row ' + (isSel ? "selected" : "") + '" data-kind="tile" data-key="' + t.idx + '">' +
          '<td><canvas class="thumb-canvas" width="42" height="42" data-kind="tile" data-key="' + t.idx + '"></canvas></td>' +
          '<td style="font-family:monospace;font-weight:700;color:var(--violet);">[' + t.tx + ', ' + t.ty + ']</td>' +
          '<td style="font-family:monospace;">(' + t.x + ', ' + t.y + ') px</td>' +
          '<td style="font-family:monospace;">' + t.w + '×' + t.h + ' px</td>' +
          '<td style="font-family:monospace;color:var(--accent);">Click row to locate</td>' +
          "</tr>"
        );
      }).join("");
      renderPagination(DATA.tiles.length, start, slice.length, totalPages);
    }

    body.querySelectorAll(".thumb-canvas").forEach((cv) => thumbObserver.observe(cv));
    body.querySelectorAll("tr.data-row").forEach((tr) => {
      tr.addEventListener("click", () => {
        const kind = tr.getAttribute("data-kind");
        const key = tr.getAttribute("data-key");
        selectEntity(kind, kind === "object" || kind === "stardist" || kind === "tile" ? Number(key) : key, true);
      });
    });
    body.querySelectorAll(".open-modal-btn").forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const kind = btn.getAttribute("data-kind");
        const key = btn.getAttribute("data-key");
        openModal(kind, kind === "object" || kind === "stardist" ? Number(key) : key);
      });
    });
  }

  function renderPagination(total, start, count, totalPages) {
    $("pagination").innerHTML =
      "<div>Showing " + (total ? start + 1 : 0) + "–" + (start + count) + " of " + total + "</div>" +
      '<div style="display:flex;gap:6px;align-items:center;">' +
      '<button type="button" class="btn" id="pg-prev" ' + (state.page <= 1 ? "disabled" : "") + ">← Prev</button>" +
      "<span>Page " + state.page + " / " + totalPages + "</span>" +
      '<button type="button" class="btn" id="pg-next" ' + (state.page >= totalPages ? "disabled" : "") + ">Next →</button></div>";
    const prev = $("pg-prev"), next = $("pg-next");
    if (prev) prev.addEventListener("click", () => { if (state.page > 1) { state.page--; renderAll(); } });
    if (next) next.addEventListener("click", () => { if (state.page < totalPages) { state.page++; renderAll(); } });
  }

  function selectEntity(kind, id, shouldZoom) {
    state.selectedItem = { kind, id };
    if (shouldZoom) {
      if (kind === "object") {
        const o = DATA.objects.find((x) => x.index === id);
        if (o) zoomToBox(o.cx, o.cy, o.bw, o.bh);
      } else if (kind === "manual") {
        const p = DATA.manualPolygons.find((x) => String(x.id) === String(id));
        if (p && p.points.length) {
          const xs = p.points.map((pt) => pt.x), ys = p.points.map((pt) => pt.y);
          const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
          zoomToBox(cx, cy, Math.max(40, Math.max(...xs) - Math.min(...xs)), Math.max(40, Math.max(...ys) - Math.min(...ys)));
        }
      } else if (kind === "ruler") {
        const r = DATA.rulers.find((x) => String(x.id) === String(id));
        if (r) zoomToBox((r.x1 + r.x2) / 2, (r.y1 + r.y2) / 2, Math.abs(r.x2 - r.x1) + 40, Math.abs(r.y2 - r.y1) + 40);
      } else if (kind === "stardist") {
        const s = DATA.starDist.find((x) => x.id === id);
        if (s) zoomToBox(s.cx, s.cy, 60, 60);
      } else if (kind === "tile") {
        const t = DATA.tiles.find((x) => x.idx === id);
        if (t) zoomToBox(t.pxX + t.pxW / 2, t.pxY + t.pxH / 2, t.pxW, t.pxH);
      }
    }
    renderAll();
  }

  function openModal(kind, id) {
    let list = [], item = null, title = "", metaHtml = "";
    if (kind === "object") {
      list = getFilteredObjects();
      item = list.find((x) => x.index === id) || DATA.objects.find((x) => x.index === id);
      if (item) {
        title = "Segmented Object #" + item.index;
        metaHtml = "<div><b>Calibrated Area:</b> " + esc(item.areaText) + "</div>" +
          "<div><b>Raw Area:</b> " + Math.round(item.areaPx) + " px²</div>" +
          "<div><b>Circularity:</b> " + item.circularity.toFixed(4) + "</div>" +
          "<div><b>Perimeter:</b> " + formatLength(item.perimeterPx) + "</div>" +
          "<div><b>Centroid:</b> (" + item.cx.toFixed(1) + ", " + item.cy.toFixed(1) + ")</div>" +
          "<div><b>Bounding Box:</b> " + item.bw + "×" + item.bh + " px</div>";
      }
    } else if (kind === "manual") {
      list = getFilteredManual();
      item = list.find((x) => String(x.id) === String(id));
      if (item) {
        title = item.name;
        metaHtml = "<div><b>Calibrated Area:</b> " + esc(item.areaText) + "</div>" +
          "<div><b>Pixel Area:</b> " + Math.round(item.areaPx) + " px²</div>" +
          "<div><b>Vertices:</b> " + item.points.length + "</div>";
      }
    } else if (kind === "ruler") {
      list = getFilteredRulers();
      item = list.find((x) => String(x.id) === String(id));
      if (item) {
        title = "Ruler #" + item.index;
        metaHtml = "<div><b>Distance:</b> " + esc(item.distanceText) + "</div>" +
          "<div><b>Pixel Span:</b> " + item.distPx.toFixed(2) + " px</div>" +
          "<div><b>Start → End:</b> (" + Math.round(item.x1) + "," + Math.round(item.y1) + ") → (" + Math.round(item.x2) + "," + Math.round(item.y2) + ")</div>";
      }
    } else if (kind === "stardist") {
      list = getFilteredStarDist();
      item = list.find((x) => x.id === id);
      if (item) {
        title = "StarDist Nucleus #" + item.id;
        metaHtml = "<div><b>Probability:</b> " + (item.prob * 100).toFixed(2) + "%</div>" +
          "<div><b>Area:</b> " + formatArea(item.areaPx) + "</div>" +
          "<div><b>Center:</b> (" + item.cx.toFixed(1) + ", " + item.cy.toFixed(1) + ")</div>" +
          "<div><b>Vertices:</b> " + item.vertices.length + "</div>";
      }
    }
    if (!item) return;

    state.selectedItem = { kind, id };
    $("modal-title").textContent = title;
    $("modal-meta").innerHTML = metaHtml;
    drawCropCanvas($("modal-canvas"), kind, item, 320);

    const keyFn = (x) => kind === "object" ? x.index : (kind === "stardist" ? x.id : String(x.id));
    const pos = list.findIndex((x) => String(keyFn(x)) === String(id));
    $("modal-prev").disabled = pos <= 0;
    $("modal-next").disabled = pos < 0 || pos >= list.length - 1;
    $("modal-prev").onclick = () => { if (pos > 0) openModal(kind, keyFn(list[pos - 1])); };
    $("modal-next").onclick = () => { if (pos >= 0 && pos < list.length - 1) openModal(kind, keyFn(list[pos + 1])); };

    const dlg = $("crop-dialog");
    if (!dlg.open) dlg.showModal();
  }

  function renderAll() {
    const filteredObjs = getFilteredObjects();
    const filteredManual = getFilteredManual();
    const filteredRulers = getFilteredRulers();
    const filteredSd = getFilteredStarDist();
    renderKpis(filteredObjs, filteredManual, filteredRulers, filteredSd);
    renderMethodSummary();
    renderOverlay();
    renderCharts(filteredObjs, filteredSd);
    renderTabsAndTable(filteredObjs, filteredManual, filteredRulers, filteredSd);
    renderSelectedInspector();
  }

  // Filter & Sort Event Wiring
  $("inp-search").addEventListener("input", (e) => { state.search = e.target.value; state.page = 1; renderAll(); });
  $("rng-min-area").addEventListener("input", (e) => {
    state.minArea = Number(e.target.value);
    $("lbl-min-area").textContent = String(state.minArea);
    state.page = 1;
    renderAll();
  });
  $("rng-min-circ").addEventListener("input", (e) => {
    state.minCirc = Number(e.target.value);
    $("lbl-min-circ").textContent = state.minCirc.toFixed(2);
    state.page = 1;
    renderAll();
  });
  $("rng-mask-opacity").addEventListener("input", (e) => {
    state.maskOpacity = Number(e.target.value);
    $("lbl-mask-opacity").textContent = state.maskOpacity + "%";
    renderOverlay();
    renderMethodSummary();
  });
  $("rng-sd-prob").addEventListener("input", (e) => {
    state.minSdProb = Number(e.target.value);
    $("lbl-sd-prob").textContent = "≥ " + state.minSdProb + "%";
    state.page = 1;
    renderAll();
  });
  $("sel-sort").addEventListener("change", (e) => {
    const [k, d] = e.target.value.split(":");
    state.sortKey = k; state.sortDir = d; state.page = 1; renderAll();
  });
  $("sel-page-size").addEventListener("change", (e) => {
    state.pageSize = Number(e.target.value); state.page = 1; renderAll();
  });

  // Peek Original hold & Spacebar
  const startPeek = () => { state.peeking = true; $("btn-peek").classList.add("active"); renderOverlay(); };
  const stopPeek = () => { if (state.peeking) { state.peeking = false; $("btn-peek").classList.remove("active"); renderOverlay(); } };
  $("btn-peek").addEventListener("mousedown", startPeek);
  $("btn-peek").addEventListener("touchstart", startPeek, { passive: true });
  window.addEventListener("mouseup", stopPeek);
  window.addEventListener("touchend", stopPeek);
  window.addEventListener("keydown", (e) => {
    if (e.code === "Space" && document.activeElement?.tagName !== "INPUT" && document.activeElement?.tagName !== "SELECT") {
      e.preventDefault(); startPeek();
    }
  });
  window.addEventListener("keyup", (e) => { if (e.code === "Space") stopPeek(); });

  // Viewport Zoom / Pan / Coordinate Readout
  $("btn-fit").addEventListener("click", fitViewport);
  $("btn-1to1").addEventListener("click", () => {
    const sw = stage.clientWidth, sh = stage.clientHeight;
    const iw = slideImg.naturalWidth || DATA.previewWidth;
    const ih = slideImg.naturalHeight || DATA.previewHeight;
    state.zoom = 1;
    state.panX = (sw - iw) / 2;
    state.panY = (sh - ih) / 2;
    applyTransform();
  });

  stage.addEventListener("wheel", (e) => {
    e.preventDefault();
    const rect = stage.getBoundingClientRect();
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.16 : 1 / 1.16;
    const nextZ = Math.max(0.08, Math.min(16, state.zoom * factor));
    const ratio = nextZ / state.zoom;
    state.panX = mx - (mx - state.panX) * ratio;
    state.panY = my - (my - state.panY) * ratio;
    state.zoom = nextZ;
    applyTransform();
  }, { passive: false });

  stage.addEventListener("mousedown", (e) => {
    state.dragging = true;
    state.dragStartX = e.clientX; state.dragStartY = e.clientY;
    state.dragOriginX = state.panX; state.dragOriginY = state.panY;
  });
  stage.addEventListener("mousemove", (e) => {
    const rect = stage.getBoundingClientRect();
    const ix = Math.round((e.clientX - rect.left - state.panX) / Math.max(0.01, state.zoom));
    const iy = Math.round((e.clientY - rect.top - state.panY) / Math.max(0.01, state.zoom));
    $("coord-readout").textContent = "X: " + ix + ", Y: " + iy;
    if (state.dragging) {
      state.panX = state.dragOriginX + (e.clientX - state.dragStartX);
      state.panY = state.dragOriginY + (e.clientY - state.dragStartY);
      applyTransform();
    }
  });
  window.addEventListener("mouseup", () => { state.dragging = false; });

  // Theme, Print, Modal Close & Client-side Downloads
  $("btn-theme").addEventListener("click", (e) => {
    const root = document.documentElement;
    const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", next);
    e.currentTarget.textContent = "Theme: " + (next === "dark" ? "Dark" : "Light");
  });
  $("btn-print").addEventListener("click", () => window.print());
  $("modal-close").addEventListener("click", () => $("crop-dialog").close());

  function downloadText(filename, mime, content) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  $("btn-export-csv").addEventListener("click", () => {
    const base = DATA.slideName.replace(/\\.[^.]+$/, "");
    if (state.activeDataTab === "manual") {
      const rows = getFilteredManual();
      const hdr = "id,name,vertices,area_px2,area_calibrated\\n";
      const body = rows.map((p) => [p.id, '"' + String(p.name).replace(/"/g, '""') + '"', p.points.length, p.areaPx.toFixed(2), '"' + p.areaText + '"'].join(",")).join("\\n");
      downloadText(base + "_manual_filtered.csv", "text/csv", hdr + body);
    } else if (state.activeDataTab === "rulers") {
      const rows = getFilteredRulers();
      const hdr = "index,x1,y1,x2,y2,distance_px,distance_calibrated\\n";
      const body = rows.map((r) => [r.index, r.x1.toFixed(1), r.y1.toFixed(1), r.x2.toFixed(1), r.y2.toFixed(1), r.distPx.toFixed(2), '"' + r.distanceText + '"'].join(",")).join("\\n");
      downloadText(base + "_rulers_filtered.csv", "text/csv", hdr + body);
    } else if (state.activeDataTab === "stardist") {
      const rows = getFilteredStarDist();
      const hdr = "id,prob,center_x,center_y,area_px2,vertices\\n";
      const body = rows.map((s) => [s.id, s.prob.toFixed(4), s.cx.toFixed(1), s.cy.toFixed(1), s.areaPx.toFixed(2), s.vertices.length].join(",")).join("\\n");
      downloadText(base + "_stardist_filtered.csv", "text/csv", hdr + body);
    } else {
      const rows = getFilteredObjects();
      const hdr = "display_index,label,area_px2,area_calibrated,perimeter_px,circularity,centroid_x,centroid_y,bbox_x,bbox_y,bbox_w,bbox_h\\n";
      const body = rows.map((o) => [o.index, o.label, o.areaPx.toFixed(2), '"' + o.areaText + '"', o.perimeterPx.toFixed(2), o.circularity.toFixed(4), o.cx.toFixed(1), o.cy.toFixed(1), o.bx, o.by, o.bw, o.bh].join(",")).join("\\n");
      downloadText(base + "_segmentation_filtered.csv", "text/csv", hdr + body);
    }
  });

  $("btn-export-json").addEventListener("click", () => {
    const base = DATA.slideName.replace(/\\.[^.]+$/, "");
    downloadText(
      base + "_segmentation_filtered.json",
      "application/json",
      JSON.stringify({
        slideName: DATA.slideName,
        calibration: DATA.calibration,
        filters: { search: state.search, minAreaPx: state.minArea, minCircularity: state.minCirc, minSdProbPct: state.minSdProb },
        objects: getFilteredObjects(),
        manualPolygons: getFilteredManual(),
        rulers: getFilteredRulers(),
        starDist: getFilteredStarDist(),
      }, null, 2)
    );
  });

  // Boot
  renderIntensityHistogram();
  slideImg.onload = () => { fitViewport(); renderAll(); };
  slideImg.src = DATA.imageDataUrl;
  if (slideImg.complete && slideImg.naturalWidth) { fitViewport(); renderAll(); }
})();
</script>
</body>
</html>`;
}
