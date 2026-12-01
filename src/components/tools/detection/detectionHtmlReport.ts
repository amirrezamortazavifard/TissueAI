import {
  BoundingBox,
  CLASS_PALETTE,
  DetectionImageInfo,
  DetectionInfo,
  ModelMetadataInfo,
} from "./types";

export interface DetectionHtmlReportInput {
  imageInfo: DetectionImageInfo;
  detections: DetectionInfo[];
  rawCandidateCount: number;
  confidenceThresholdPct: number;
  nmsThresholdPct: number;
  processingTimeMs: number;
  modelName: string;
  modelMeta: ModelMetadataInfo | null;
  runMeta: {
    provider: string;
    tiled: boolean;
    tilesProcessed: number;
  } | null;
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

/**
 * Generates a self-contained, offline-capable interactive HTML report
 * for Detection results with embedded CSS variables, pan/zoom viewport,
 * live client-side filtering, SVG/Canvas analytics, and lazy cell cropping.
 */
export function buildDetectionHtmlReport(input: DetectionHtmlReportInput): string {
  const {
    imageInfo,
    detections,
    rawCandidateCount,
    confidenceThresholdPct,
    nmsThresholdPct,
    processingTimeMs,
    modelName,
    modelMeta,
    runMeta,
  } = input;

  const slideName =
    imageInfo.file_path.split("\\").pop()?.split("/").pop() || "Detection_Slide";

  const payload = {
    generatedAt: new Date().toISOString(),
    slideName,
    filePath: imageInfo.file_path,
    width: imageInfo.width,
    height: imageInfo.height,
    format: imageInfo.format,
    isCalibrated: Boolean(imageInfo.is_calibrated && imageInfo.mpp_x > 0 && imageInfo.mpp_y > 0),
    mppX: imageInfo.mpp_x || 0,
    mppY: imageInfo.mpp_y || 0,
    magnification: imageInfo.magnification || 0,
    imageDataUrl: imageInfo.preview_data_url,
    modelName: modelName || modelMeta?.file_name || "ONNX Detector",
    modelInput: modelMeta ? `${modelMeta.input_width}x${modelMeta.input_height}` : "Auto",
    executionProvider: runMeta?.provider || modelMeta?.execution_provider || "CPU",
    tiled: Boolean(runMeta?.tiled),
    tilesProcessed: runMeta?.tilesProcessed || 1,
    processingTimeMs,
    confidenceThresholdPct,
    nmsThresholdPct,
    rawCandidateCount,
    palette: CLASS_PALETTE,
    detections: detections.map((d) => {
      const b: BoundingBox = d.original_box;
      return {
        index: d.index,
        classId: b.class_id,
        className: b.class_name || d.label,
        confidence: Number(b.confidence.toFixed(5)),
        cx: Number(b.x.toFixed(2)),
        cy: Number(b.y.toFixed(2)),
        w: Number(b.width.toFixed(2)),
        h: Number(b.height.toFixed(2)),
      };
    }),
  };

  const safeTitle = escapeHtmlText(`TissueAI Detection Report — ${slideName}`);
  const serializedPayload = escapeJsonForScriptTag(payload);

  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${safeTitle}</title>
<style>
  :root {
    --bg-page: #070b14;
    --bg-panel: #0d1525;
    --bg-card: #111c30;
    --bg-elev: #16233b;
    --border: rgba(255, 255, 255, 0.09);
    --border-strong: rgba(50, 213, 232, 0.35);
    --text-1: #eef4ff;
    --text-2: #b9c6dc;
    --text-3: #7f91ad;
    --accent: #32d5e8;
    --emerald: #20c997;
    --amber: #f5b942;
    --coral: #f16b75;
    --shadow: 0 18px 45px rgba(0, 0, 0, 0.45);
  }
  [data-theme="light"] {
    --bg-page: #f1f5f9;
    --bg-panel: #ffffff;
    --bg-card: #f8fafc;
    --bg-elev: #e2e8f0;
    --border: rgba(15, 23, 42, 0.1);
    --border-strong: rgba(2, 132, 199, 0.45);
    --text-1: #0f172a;
    --text-2: #334155;
    --text-3: #64748b;
    --accent: #0284c7;
    --emerald: #059669;
    --amber: #d97706;
    --coral: #dc2626;
    --shadow: 0 10px 30px rgba(15, 23, 42, 0.08);
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0;
    background: var(--bg-page); color: var(--text-1);
    font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    line-height: 1.45;
  }
  .shell { max-width: 1440px; margin: 0 auto; padding: 20px; display: flex; flex-direction: column; gap: 16px; }
  .panel {
    background: var(--bg-panel); border: 1px solid var(--border);
    border-radius: 16px; box-shadow: var(--shadow); padding: 16px;
  }
  .card {
    background: var(--bg-card); border: 1px solid var(--border);
    border-radius: 12px; padding: 12px;
  }
  .header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px; }
  .brand { display: flex; align-items: center; gap: 12px; }
  .logo-badge {
    width: 40px; height: 40px; border-radius: 11px;
    background: linear-gradient(135deg, rgba(50,213,232,0.22), rgba(32,201,151,0.18));
    border: 1px solid var(--border-strong);
    display: grid; place-items: center; font-weight: 800; color: var(--accent); font-size: 15px;
  }
  .title { margin: 0; font-size: 18px; font-weight: 700; letter-spacing: -0.01em; }
  .subtitle { font-size: 12px; color: var(--text-3); margin-top: 2px; word-break: break-all; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .btn {
    background: var(--bg-card); color: var(--text-1); border: 1px solid var(--border);
    border-radius: 9px; padding: 7px 12px; font-size: 12px; font-weight: 600;
    cursor: pointer; display: inline-flex; align-items: center; gap: 6px; transition: all .15s;
  }
  .btn:hover { border-color: var(--border-strong); color: var(--accent); }
  .btn.active, .btn.primary {
    background: rgba(50, 213, 232, 0.16); color: var(--accent); border-color: var(--border-strong);
  }
  .meta-pills { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
  .pill {
    font-size: 11px; padding: 4px 10px; border-radius: 999px;
    background: var(--bg-card); border: 1px solid var(--border); color: var(--text-2);
  }
  .pill b { color: var(--text-1); font-weight: 600; }

  .controls-bar {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 12px; align-items: end;
  }
  .ctrl label { display: flex; justify-content: space-between; font-size: 11px; color: var(--text-3); margin-bottom: 4px; font-weight: 600; }
  .ctrl label span { color: var(--accent); font-family: ui-monospace, monospace; }
  .input, select.input {
    width: 100%; background: var(--bg-card); color: var(--text-1);
    border: 1px solid var(--border); border-radius: 8px; padding: 7px 10px; font-size: 12px; outline: none;
  }
  .input:focus { border-color: var(--accent); }
  input[type="range"] { width: 100%; accent-color: var(--accent); cursor: pointer; }

  .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 12px; }
  .kpi-label { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-3); font-weight: 700; }
  .kpi-value { font-size: 22px; font-weight: 800; margin-top: 4px; font-variant-numeric: tabular-nums; }
  .kpi-sub { font-size: 11px; color: var(--text-3); margin-top: 2px; }

  .workspace-grid { display: grid; grid-template-columns: 1.65fr 1fr; gap: 16px; }
  @media (max-width: 1040px) { .workspace-grid { grid-template-columns: 1fr; } }

  .viewport-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
  .viewport-stage {
    position: relative; width: 100%; height: 500px; overflow: hidden;
    background: #04070e; border: 1px solid var(--border); border-radius: 12px;
    cursor: grab; user-select: none;
  }
  .viewport-stage:active { cursor: grabbing; }
  .viewport-layer {
    position: absolute; top: 0; left: 0; transform-origin: 0 0; will-change: transform;
  }
  .viewport-layer img { display: block; max-width: none; pointer-events: none; }
  .viewport-layer canvas, .viewport-layer svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  .viewport-layer canvas { pointer-events: none; }
  .bbox-rect { cursor: pointer; transition: stroke-width .12s, fill-opacity .12s; }
  .bbox-rect:hover { fill-opacity: 0.25 !important; }
  .zoom-badge {
    position: absolute; bottom: 10px; right: 10px; padding: 4px 9px; border-radius: 7px;
    background: rgba(7, 11, 20, 0.78); color: #eef4ff; font-size: 11px; font-family: ui-monospace, monospace;
    border: 1px solid rgba(255,255,255,0.14); pointer-events: none;
  }

  .inspector-box { display: flex; flex-direction: column; gap: 10px; }
  .legend-list { display: flex; flex-wrap: wrap; gap: 6px; }
  .legend-chip {
    display: inline-flex; align-items: center; gap: 6px; padding: 5px 9px;
    border-radius: 999px; font-size: 11px; font-weight: 600; cursor: pointer;
    background: var(--bg-card); border: 1px solid var(--border); transition: opacity .15s;
  }
  .legend-chip.muted { opacity: 0.38; text-decoration: line-through; }
  .dot { width: 9px; height: 9px; border-radius: 50%; display: inline-block; }

  .charts-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 14px; }
  .chart-title { font-size: 12px; font-weight: 700; margin: 0 0 8px; display: flex; justify-content: space-between; align-items: center; }
  .chart-title span { font-size: 10.5px; color: var(--text-3); font-weight: 500; }

  .table-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { padding: 8px 10px; border-bottom: 1px solid var(--border); text-align: left; white-space: nowrap; }
  th {
    background: var(--bg-card); color: var(--text-3); font-size: 11px;
    text-transform: uppercase; letter-spacing: 0.04em; cursor: pointer; user-select: none;
  }
  th:hover { color: var(--accent); }
  tr.det-row { cursor: pointer; transition: background .12s; }
  tr.det-row:hover { background: rgba(50, 213, 232, 0.07); }
  tr.det-row.selected { background: rgba(50, 213, 232, 0.16); }
  .thumb-canvas { width: 42px; height: 42px; border-radius: 7px; border: 1px solid var(--border); background: #090f1d; display: block; }
  .conf-bar { width: 70px; height: 6px; border-radius: 999px; background: var(--bg-elev); overflow: hidden; display: inline-block; vertical-align: middle; margin-right: 6px; }
  .conf-fill { height: 100%; border-radius: 999px; }
  .pagination { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin-top: 12px; font-size: 12px; color: var(--text-3); }

  .modal-backdrop {
    position: fixed; inset: 0; background: rgba(4, 7, 14, 0.78); backdrop-filter: blur(5px);
    display: none; align-items: center; justify-content: center; padding: 20px; z-index: 999;
  }
  .modal-backdrop.open { display: flex; }
  .modal-card {
    background: var(--bg-panel); border: 1px solid var(--border-strong); border-radius: 16px;
    max-width: 560px; width: 100%; padding: 18px; box-shadow: var(--shadow);
  }
  .modal-crop { width: 100%; max-height: 320px; object-fit: contain; background: #04070e; border-radius: 10px; border: 1px solid var(--border); }

  .tooltip-float {
    position: fixed; pointer-events: none; z-index: 998; display: none;
    background: rgba(7, 11, 20, 0.94); color: #eef4ff; border: 1px solid var(--border-strong);
    border-radius: 8px; padding: 6px 9px; font-size: 11px; box-shadow: 0 8px 24px rgba(0,0,0,0.45);
  }

  @media print {
    body { background: #ffffff !important; color: #0f172a !important; }
    .no-print { display: none !important; }
    .panel, .card { box-shadow: none !important; border-color: #cbd5e1 !important; background: #ffffff !important; break-inside: avoid; }
    .viewport-stage { height: 360px !important; }
  }
</style>
</head>
<body>
<div class="shell">
  <!-- Header -->
  <section class="panel">
    <div class="header">
      <div class="brand">
        <div class="logo-badge">TA</div>
        <div>
          <h1 class="title" id="hdr-title">TissueAI Detection Report</h1>
          <div class="subtitle" id="hdr-subtitle"></div>
        </div>
      </div>
      <div class="actions no-print">
        <button class="btn" id="btn-theme">Theme: Dark</button>
        <button class="btn" id="btn-export-csv">Export Filtered CSV</button>
        <button class="btn" id="btn-export-json">Export Filtered JSON</button>
        <button class="btn primary" id="btn-print">Print / Save PDF</button>
      </div>
    </div>
    <div class="meta-pills" id="meta-pills"></div>
  </section>

  <!-- Dynamic Client-Side Filter Controls -->
  <section class="panel no-print">
    <div class="controls-bar">
      <div class="ctrl">
        <label>Live Confidence Filter <span id="lbl-conf"></span></label>
        <input type="range" id="inp-conf" min="0" max="99" step="1" />
      </div>
      <div class="ctrl">
        <label>Min Box Area (px²) <span id="lbl-min-area">0</span></label>
        <input type="range" id="inp-min-area" min="0" max="5000" step="25" value="0" />
      </div>
      <div class="ctrl">
        <label>Search ID or Class</label>
        <input type="text" class="input" id="inp-search" placeholder="e.g. #14 or purkinje..." />
      </div>
      <div class="ctrl">
        <label>Sort Detections</label>
        <select class="input" id="sel-sort">
          <option value="confidence:desc">Confidence (High → Low)</option>
          <option value="confidence:asc">Confidence (Low → High)</option>
          <option value="area:desc">Area (Large → Small)</option>
          <option value="area:asc">Area (Small → Large)</option>
          <option value="class:asc">Class Name (A → Z)</option>
          <option value="index:asc">Object #ID (Ascending)</option>
        </select>
      </div>
    </div>
  </section>

  <!-- KPI Summary -->
  <section class="kpi-grid" id="kpi-grid"></section>

  <!-- Interactive Slide Viewport + Inspector -->
  <section class="workspace-grid">
    <div class="panel">
      <div class="viewport-header">
        <div style="font-size:13px;font-weight:700;">Interactive Slide Viewport</div>
        <div class="actions no-print">
          <button class="btn active" id="btn-boxes">Boxes</button>
          <button class="btn" id="btn-labels">Labels</button>
          <button class="btn" id="btn-heat">Heatmap Overlay</button>
          <button class="btn" id="btn-fit">Fit</button>
          <button class="btn" id="btn-1to1">1:1</button>
        </div>
      </div>
      <div class="viewport-stage" id="stage">
        <div class="viewport-layer" id="stage-layer">
          <img id="slide-img" alt="Pathology Slide" />
          <canvas id="heat-canvas"></canvas>
          <svg id="overlay-svg"></svg>
        </div>
        <div class="zoom-badge" id="zoom-badge">100%</div>
      </div>
    </div>

    <div class="panel inspector-box">
      <div style="font-size:13px;font-weight:700;">Classes & Object Inspector</div>
      <div style="font-size:11px;color:var(--text-3);">Click any class chip to toggle visibility across map, charts &amp; table:</div>
      <div class="legend-list" id="legend-list"></div>
      <div class="card" id="selected-inspector" style="margin-top:auto;">
        <div style="font-size:12px;color:var(--text-3);">Click any bounding box on the slide or row in the table below to inspect object coordinates, physical size &amp; zoom crop.</div>
      </div>
    </div>
  </section>

  <!-- Interactive Charts -->
  <section class="charts-grid">
    <div class="panel">
      <h3 class="chart-title">Class Distribution <span>Click slice/bar to filter</span></h3>
      <div id="chart-classes"></div>
    </div>
    <div class="panel">
      <h3 class="chart-title">Confidence Histogram <span>Filtered detections</span></h3>
      <div id="chart-conf"></div>
    </div>
    <div class="panel">
      <h3 class="chart-title">Size vs Confidence <span>Click point to locate</span></h3>
      <div id="chart-scatter"></div>
    </div>
    <div class="panel">
      <h3 class="chart-title">Spatial Density Hotspots <span>16×16 grid</span></h3>
      <canvas id="chart-density" width="320" height="200" style="width:100%;height:190px;border-radius:10px;border:1px solid var(--border);background:#060b14;"></canvas>
    </div>
  </section>

  <!-- Searchable Paginated Gallery Table -->
  <section class="panel">
    <div class="viewport-header">
      <div style="font-size:13px;font-weight:700;">Detected Objects Table <span id="tbl-count" style="color:var(--accent);font-weight:600;margin-left:6px;"></span></div>
      <div class="actions no-print">
        <select class="input" id="sel-page-size" style="width:auto;padding:5px 8px;">
          <option value="25">25 / page</option>
          <option value="50">50 / page</option>
          <option value="100">100 / page</option>
          <option value="500">500 / page</option>
        </select>
      </div>
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Crop</th>
            <th data-sort="index">#ID</th>
            <th data-sort="class">Class</th>
            <th data-sort="confidence">Confidence</th>
            <th>Center (X, Y)</th>
            <th data-sort="area">Size &amp; Area</th>
            <th class="no-print">Actions</th>
          </tr>
        </thead>
        <tbody id="det-tbody"></tbody>
      </table>
    </div>
    <div class="pagination no-print" id="pagination"></div>
  </section>
</div>

<!-- Lightbox Object Modal -->
<div class="modal-backdrop no-print" id="crop-modal">
  <div class="modal-card">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <strong id="modal-title" style="font-size:14px;">Object Inspector</strong>
      <div style="display:flex;gap:6px;">
        <button class="btn" id="modal-prev">← Prev</button>
        <button class="btn" id="modal-next">Next →</button>
        <button class="btn" id="modal-close">✕</button>
      </div>
    </div>
    <canvas id="modal-canvas" class="modal-crop" width="480" height="320"></canvas>
    <div id="modal-meta" style="margin-top:10px;font-size:12px;color:var(--text-2);display:grid;grid-template-columns:1fr 1fr;gap:6px;"></div>
  </div>
</div>

<div class="tooltip-float" id="tooltip"></div>

<script>
(() => {
  const REPORT_DATA = ${serializedPayload};

  const state = {
    minConf: 0,
    minArea: 0,
    search: "",
    sortKey: "confidence",
    sortDir: "desc",
    page: 1,
    pageSize: 25,
    hiddenClasses: new Set(),
    selectedIndex: null,
    showBoxes: true,
    showLabels: false,
    showHeatmap: false,
    zoom: 1,
    panX: 0,
    panY: 0,
    dragging: false,
    dragStartX: 0,
    dragStartY: 0,
    dragOriginX: 0,
    dragOriginY: 0,
  };

  // Precompute max box area + initial confidence floor
  const maxBoxArea = REPORT_DATA.detections.reduce((m, d) => Math.max(m, d.w * d.h), 100);
  const minDetConfPct = REPORT_DATA.detections.length
    ? Math.floor(Math.min(...REPORT_DATA.detections.map((d) => d.confidence * 100)))
    : REPORT_DATA.confidenceThresholdPct;
  state.minConf = Math.min(REPORT_DATA.confidenceThresholdPct, minDetConfPct);

  const $ = (id) => document.getElementById(id);
  const classColor = (cid) => {
    const p = REPORT_DATA.palette;
    return p[((cid % p.length) + p.length) % p.length];
  };
  const esc = (s) =>
    String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // DOM refs
  const slideImg = $("slide-img");
  const stage = $("stage");
  const stageLayer = $("stage-layer");
  const heatCanvas = $("heat-canvas");
  const overlaySvg = $("overlay-svg");
  const zoomBadge = $("zoom-badge");
  const tooltip = $("tooltip");

  // Header & metadata setup
  $("hdr-title").textContent = "TissueAI Detection Report — " + REPORT_DATA.slideName;
  $("hdr-subtitle").textContent = REPORT_DATA.filePath + " • Generated " + new Date(REPORT_DATA.generatedAt).toLocaleString();

  const pills = [
    ["Dimensions", REPORT_DATA.width + " × " + REPORT_DATA.height + " px (" + REPORT_DATA.format + ")"],
    ["Model", REPORT_DATA.modelName + " (" + REPORT_DATA.modelInput + ")"],
    ["Compute", REPORT_DATA.executionProvider + (REPORT_DATA.tiled ? " • Tiled (" + REPORT_DATA.tilesProcessed + ")" : " • Full-Frame")],
    ["Thresholds", "Conf ≥ " + REPORT_DATA.confidenceThresholdPct + "% • NMS " + REPORT_DATA.nmsThresholdPct + "%"],
    ["Calibration", REPORT_DATA.isCalibrated ? REPORT_DATA.mppX.toFixed(3) + " µm/px" + (REPORT_DATA.magnification ? " (" + REPORT_DATA.magnification + "×)" : "") : "Uncalibrated (px)"],
    ["Runtime", (REPORT_DATA.processingTimeMs / 1000).toFixed(2) + "s"],
  ];
  $("meta-pills").innerHTML = pills.map(([k, v]) => '<div class="pill">' + esc(k) + ': <b>' + esc(v) + '</b></div>').join("");

  const inpConf = $("inp-conf");
  inpConf.value = String(state.minConf);
  $("lbl-conf").textContent = "≥ " + state.minConf + "%";
  const inpArea = $("inp-min-area");
  inpArea.max = String(Math.max(500, Math.ceil(maxBoxArea)));

  // Unique classes
  const allClasses = [];
  const seenCid = new Set();
  for (const d of REPORT_DATA.detections) {
    if (!seenCid.has(d.classId)) {
      seenCid.add(d.classId);
      allClasses.push({ classId: d.classId, className: d.className });
    }
  }
  allClasses.sort((a, b) => a.classId - b.classId);

  function getFiltered() {
    const q = state.search.trim().toLowerCase();
    const minC = state.minConf / 100;
    const list = REPORT_DATA.detections.filter((d) => {
      if (state.hiddenClasses.has(d.classId)) return false;
      if (d.confidence < minC) return false;
      if (d.w * d.h < state.minArea) return false;
      if (q) {
        const hitId = ("#" + d.index).includes(q) || String(d.index).includes(q);
        const hitCls = d.className.toLowerCase().includes(q);
        if (!hitId && !hitCls) return false;
      }
      return true;
    });

    const mult = state.sortDir === "asc" ? 1 : -1;
    list.sort((a, b) => {
      switch (state.sortKey) {
        case "area": return ((a.w * a.h) - (b.w * b.h)) * mult;
        case "class": return a.className.localeCompare(b.className) * mult;
        case "index": return (a.index - b.index) * mult;
        default: return (a.confidence - b.confidence) * mult;
      }
    });
    return list;
  }

  function applyTransform() {
    stageLayer.style.transform = "translate(" + state.panX + "px, " + state.panY + "px) scale(" + state.zoom + ")";
    zoomBadge.textContent = Math.round(state.zoom * 100) + "%";
  }

  function fitViewport() {
    const sw = stage.clientWidth || 800;
    const sh = stage.clientHeight || 500;
    const iw = slideImg.naturalWidth || REPORT_DATA.width || 1;
    const ih = slideImg.naturalHeight || REPORT_DATA.height || 1;
    const s = Math.min(sw / iw, sh / ih) * 0.96;
    state.zoom = Math.max(0.05, Math.min(12, s));
    state.panX = (sw - iw * state.zoom) / 2;
    state.panY = (sh - ih * state.zoom) / 2;
    applyTransform();
  }

  function zoomToDet(det) {
    const sw = stage.clientWidth || 800;
    const sh = stage.clientHeight || 500;
    const iw = slideImg.naturalWidth || REPORT_DATA.width;
    const ih = slideImg.naturalHeight || REPORT_DATA.height;
    const sx = iw / Math.max(1, REPORT_DATA.width);
    const sy = ih / Math.max(1, REPORT_DATA.height);
    const targetZoom = Math.min(6, Math.max(1.2, Math.min(sw / Math.max(40, det.w * sx * 4), sh / Math.max(40, det.h * sy * 4))));
    state.zoom = targetZoom;
    state.panX = sw / 2 - det.cx * sx * state.zoom;
    state.panY = sh / 2 - det.cy * sy * state.zoom;
    applyTransform();
  }

  // Lazy canvas thumbnail rendering via IntersectionObserver
  const thumbObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const cv = entry.target;
      const idx = Number(cv.getAttribute("data-idx"));
      const det = REPORT_DATA.detections.find((x) => x.index === idx);
      if (det) drawThumbCanvas(cv, det, 42);
      thumbObserver.unobserve(cv);
    }
  }, { rootMargin: "120px" });

  function drawThumbCanvas(cv, det, boxPx) {
    if (!slideImg.complete || !slideImg.naturalWidth) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const scaleX = slideImg.naturalWidth / Math.max(1, REPORT_DATA.width);
    const scaleY = slideImg.naturalHeight / Math.max(1, REPORT_DATA.height);
    const padX = det.w * 0.25;
    const padY = det.h * 0.25;
    const sx = Math.max(0, (det.cx - det.w / 2 - padX) * scaleX);
    const sy = Math.max(0, (det.cy - det.h / 2 - padY) * scaleY);
    const sw = Math.min(slideImg.naturalWidth - sx, (det.w + padX * 2) * scaleX);
    const sh = Math.min(slideImg.naturalHeight - sy, (det.h + padY * 2) * scaleY);
    if (sw <= 1 || sh <= 1) return;
    const cw = cv.width, ch = cv.height;
    ctx.clearRect(0, 0, cw, ch);
    const scale = Math.min(cw / sw, ch / sh);
    const dw = sw * scale, dh = sh * scale;
    const dx = (cw - dw) / 2, dy = (ch - dh) / 2;
    ctx.drawImage(slideImg, sx, sy, sw, sh, dx, dy, dw, dh);
    if (cw > 100) {
      // Draw exact detection box on modal crop
      const rx = ((det.cx - det.w / 2) * scaleX - sx) * scale + dx;
      const ry = ((det.cy - det.h / 2) * scaleY - sy) * scale + dy;
      ctx.strokeStyle = classColor(det.classId);
      ctx.lineWidth = 2.5;
      ctx.strokeRect(rx, ry, det.w * scaleX * scale, det.h * scaleY * scale);
    }
  }

  function renderKpis(filtered) {
    const n = filtered.length;
    const avgConf = n ? (filtered.reduce((s, d) => s + d.confidence, 0) / n) * 100 : 0;
    const areasPx = filtered.map((d) => d.w * d.h);
    const meanAreaPx = n ? areasPx.reduce((a, b) => a + b, 0) / n : 0;
    const sortedAreas = [...areasPx].sort((a, b) => a - b);
    const medAreaPx = n ? sortedAreas[Math.floor(n / 2)] : 0;
    const areaFactor = REPORT_DATA.isCalibrated ? REPORT_DATA.mppX * REPORT_DATA.mppY : 1;
    const density = REPORT_DATA.isCalibrated
      ? n / (((REPORT_DATA.width * REPORT_DATA.mppX) / 1000) * ((REPORT_DATA.height * REPORT_DATA.mppY) / 1000))
      : null;
    const activeClsCount = new Set(filtered.map((d) => d.classId)).size;

    const kpis = [
      ["Detected Objects", String(n), "Raw candidates: " + REPORT_DATA.rawCandidateCount, "var(--accent)"],
      ["Mean Confidence", avgConf.toFixed(1) + "%", "Filter ≥ " + state.minConf + "%", "var(--emerald)"],
      ["Active Classes", activeClsCount + " / " + allClasses.length, "Click legend to toggle", "var(--amber)"],
      [
        REPORT_DATA.isCalibrated ? "Cellular Density" : "Slide Area",
        REPORT_DATA.isCalibrated ? density.toFixed(1) + " /mm²" : ((REPORT_DATA.width * REPORT_DATA.height) / 1e6).toFixed(2) + " MP",
        REPORT_DATA.isCalibrated ? "Calibrated physical field" : "Uncalibrated pixel field",
        "var(--emerald)",
      ],
      [
        "Mean Object Area",
        REPORT_DATA.isCalibrated ? (meanAreaPx * areaFactor).toFixed(1) + " µm²" : Math.round(meanAreaPx) + " px²",
        "Median: " + (REPORT_DATA.isCalibrated ? (medAreaPx * areaFactor).toFixed(1) + " µm²" : Math.round(medAreaPx) + " px²"),
        "var(--text-1)",
      ],
    ];
    $("kpi-grid").innerHTML = kpis
      .map(([lbl, val, sub, clr]) =>
        '<div class="panel" style="padding:14px;">' +
        '<div class="kpi-label">' + esc(lbl) + '</div>' +
        '<div class="kpi-value" style="color:' + clr + ';">' + esc(val) + '</div>' +
        '<div class="kpi-sub">' + esc(sub) + '</div></div>'
      )
      .join("");
  }

  function renderLegend(filtered) {
    const counts = new Map();
    for (const d of filtered) counts.set(d.classId, (counts.get(d.classId) || 0) + 1);
    $("legend-list").innerHTML = allClasses
      .map((c) => {
        const muted = state.hiddenClasses.has(c.classId);
        const col = classColor(c.classId);
        return (
          '<button class="legend-chip ' + (muted ? "muted" : "") + '" data-cid="' + c.classId + '">' +
          '<span class="dot" style="background:' + col + ';"></span>' +
          '<span>' + esc(c.className) + '</span>' +
          '<span style="color:var(--text-3);font-family:monospace;">(' + (counts.get(c.classId) || 0) + ')</span>' +
          '</button>'
        );
      })
      .join("");
    $("legend-list").querySelectorAll(".legend-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cid = Number(btn.getAttribute("data-cid"));
        if (state.hiddenClasses.has(cid)) state.hiddenClasses.delete(cid);
        else state.hiddenClasses.add(cid);
        state.page = 1;
        renderAll();
      });
    });
  }

  function renderOverlay(filtered) {
    const iw = slideImg.naturalWidth || REPORT_DATA.width;
    const ih = slideImg.naturalHeight || REPORT_DATA.height;
    overlaySvg.setAttribute("viewBox", "0 0 " + iw + " " + ih);
    const sx = iw / Math.max(1, REPORT_DATA.width);
    const sy = ih / Math.max(1, REPORT_DATA.height);
    const strokeW = Math.max(1.2, Math.min(iw, ih) / 550);
    const fontSize = Math.max(10, Math.min(iw, ih) / 70);

    if (!state.showBoxes) {
      overlaySvg.innerHTML = "";
    } else {
      overlaySvg.innerHTML = filtered
        .map((d) => {
          const x = (d.cx - d.w / 2) * sx;
          const y = (d.cy - d.h / 2) * sy;
          const w = d.w * sx;
          const h = d.h * sy;
          const col = classColor(d.classId);
          const isSel = state.selectedIndex === d.index;
          const label = state.showLabels
            ? '<rect x="' + x + '" y="' + Math.max(0, y - fontSize * 1.35) + '" width="' + (fontSize * 6.5) + '" height="' + (fontSize * 1.3) + '" rx="3" fill="' + col + '" fill-opacity="0.9"></rect>' +
              '<text x="' + (x + 4) + '" y="' + Math.max(fontSize, y - fontSize * 0.3) + '" fill="#050912" font-size="' + fontSize + '" font-weight="700" font-family="monospace">#' + d.index + ' ' + Math.round(d.confidence * 100) + '%</text>'
            : "";
          return (
            '<rect class="bbox-rect" data-idx="' + d.index + '" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" ' +
            'fill="' + col + '" fill-opacity="' + (isSel ? 0.28 : 0.06) + '" ' +
            'stroke="' + col + '" stroke-width="' + (isSel ? strokeW * 2.2 : strokeW) + '"></rect>' +
            label
          );
        })
        .join("");

      overlaySvg.querySelectorAll(".bbox-rect").forEach((rect) => {
        rect.addEventListener("click", (ev) => {
          ev.stopPropagation();
          selectObject(Number(rect.getAttribute("data-idx")), false);
        });
        rect.addEventListener("mousemove", (ev) => {
          const det = REPORT_DATA.detections.find((x) => x.index === Number(rect.getAttribute("data-idx")));
          if (!det) return;
          tooltip.style.display = "block";
          tooltip.style.left = ev.clientX + 12 + "px";
          tooltip.style.top = ev.clientY + 12 + "px";
          tooltip.innerHTML = "<b>#" + det.index + " " + esc(det.className) + "</b><br>Conf: " + (det.confidence * 100).toFixed(1) + "% • " + Math.round(det.w) + "×" + Math.round(det.h) + " px";
        });
        rect.addEventListener("mouseleave", () => { tooltip.style.display = "none"; });
      });
    }

    // Heatmap overlay canvas
    heatCanvas.width = iw;
    heatCanvas.height = ih;
    const hctx = heatCanvas.getContext("2d");
    hctx.clearRect(0, 0, iw, ih);
    if (state.showHeatmap && filtered.length > 0) {
      const cols = 16, rows = 16;
      const grid = new Array(cols * rows).fill(0);
      for (const d of filtered) {
        const gx = Math.min(cols - 1, Math.max(0, Math.floor((d.cx / Math.max(1, REPORT_DATA.width)) * cols)));
        const gy = Math.min(rows - 1, Math.max(0, Math.floor((d.cy / Math.max(1, REPORT_DATA.height)) * rows)));
        grid[gy * cols + gx]++;
      }
      const peak = Math.max(1, ...grid);
      const cw = iw / cols, ch = ih / rows;
      for (let gy = 0; gy < rows; gy++) {
        for (let gx = 0; gx < cols; gx++) {
          const v = grid[gy * cols + gx] / peak;
          if (v <= 0) continue;
          const hue = (1 - v) * 210;
          hctx.fillStyle = "hsla(" + hue + ", 92%, 55%, " + (0.15 + v * 0.48) + ")";
          hctx.fillRect(gx * cw, gy * ch, cw, ch);
        }
      }
    }
  }

  function renderCharts(filtered) {
    // 1. Class distribution horizontal bars
    const counts = new Map();
    for (const d of filtered) counts.set(d.classId, (counts.get(d.classId) || 0) + 1);
    const total = Math.max(1, filtered.length);
    $("chart-classes").innerHTML = allClasses.length
      ? allClasses
          .map((c) => {
            const cnt = counts.get(c.classId) || 0;
            const pct = (cnt / total) * 100;
            const col = classColor(c.classId);
            return (
              '<div class="cls-bar-row" data-cid="' + c.classId + '" style="margin-bottom:8px;cursor:pointer;">' +
              '<div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:3px;">' +
              '<span><span class="dot" style="background:' + col + ';margin-right:6px;"></span>' + esc(c.className) + '</span>' +
              '<span style="font-family:monospace;color:var(--text-3);">' + cnt + ' (' + pct.toFixed(1) + '%)</span></div>' +
              '<div style="height:8px;border-radius:999px;background:var(--bg-elev);overflow:hidden;">' +
              '<div style="height:100%;width:' + pct.toFixed(1) + '%;background:' + col + ';border-radius:999px;"></div></div></div>'
            );
          })
          .join("")
      : '<div style="font-size:12px;color:var(--text-3);">No classes detected.</div>';

    $("chart-classes").querySelectorAll(".cls-bar-row").forEach((el) => {
      el.addEventListener("click", () => {
        const cid = Number(el.getAttribute("data-cid"));
        if (state.hiddenClasses.has(cid)) state.hiddenClasses.delete(cid);
        else state.hiddenClasses.add(cid);
        renderAll();
      });
    });

    // 2. Confidence Histogram SVG (10 bins: 0..100%)
    const bins = new Array(10).fill(0);
    for (const d of filtered) {
      const b = Math.min(9, Math.max(0, Math.floor(d.confidence * 10)));
      bins[b]++;
    }
    const maxBin = Math.max(1, ...bins);
    const svgH = 175, svgW = 320;
    const bw = 24;
    $("chart-conf").innerHTML =
      '<svg viewBox="0 0 ' + svgW + ' ' + svgH + '" style="width:100%;height:185px;">' +
      bins
        .map((val, i) => {
          const barH = (val / maxBin) * 125;
          const x = 14 + i * 30;
          const y = 145 - barH;
          return (
            '<rect x="' + x + '" y="' + y + '" width="' + bw + '" height="' + barH + '" rx="4" fill="#32d5e8" fill-opacity="0.8">' +
            '<title>' + i * 10 + '–' + (i + 1) * 10 + '%: ' + val + ' objects</title></rect>' +
            '<text x="' + (x + bw / 2) + '" y="162" text-anchor="middle" fill="#7f91ad" font-size="9" font-family="monospace">' + i * 10 + '%</text>' +
            (val > 0 ? '<text x="' + (x + bw / 2) + '" y="' + Math.max(12, y - 4) + '" text-anchor="middle" fill="#eef4ff" font-size="9" font-family="monospace">' + val + '</text>' : "")
          );
        })
        .join("") +
      "</svg>";

    // 3. Area vs Confidence Scatter SVG
    const sample = filtered.slice(0, 600);
    const areaMax = Math.max(10, ...sample.map((d) => d.w * d.h));
    $("chart-scatter").innerHTML =
      '<svg viewBox="0 0 320 175" style="width:100%;height:185px;background:rgba(0,0,0,0.18);border-radius:10px;">' +
      '<line x1="28" y1="150" x2="310" y2="150" stroke="rgba(255,255,255,0.14)"/>' +
      '<line x1="28" y1="12" x2="28" y2="150" stroke="rgba(255,255,255,0.14)"/>' +
      sample
        .map((d) => {
          const cx = 32 + ((d.w * d.h) / areaMax) * 270;
          const cy = 146 - d.confidence * 128;
          const col = classColor(d.classId);
          return '<circle class="scat-pt" data-idx="' + d.index + '" cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="3.2" fill="' + col + '" fill-opacity="0.82" style="cursor:pointer;"><title>#' + d.index + ' ' + esc(d.className) + ' (' + (d.confidence * 100).toFixed(1) + '%)</title></circle>';
        })
        .join("") +
      '<text x="170" y="167" text-anchor="middle" fill="#7f91ad" font-size="9">Area (px²) →</text>' +
      '<text x="12" y="84" text-anchor="middle" fill="#7f91ad" font-size="9" transform="rotate(-90 12 84)">Conf →</text>' +
      "</svg>";

    $("chart-scatter").querySelectorAll(".scat-pt").forEach((pt) => {
      pt.addEventListener("click", () => selectObject(Number(pt.getAttribute("data-idx")), true));
    });

    // 4. Spatial Density Mini Heatmap Canvas
    const dcv = $("chart-density");
    const dctx = dcv.getContext("2d");
    const cols = 16, rows = 16;
    const grid = new Array(cols * rows).fill(0);
    for (const d of filtered) {
      const gx = Math.min(cols - 1, Math.max(0, Math.floor((d.cx / Math.max(1, REPORT_DATA.width)) * cols)));
      const gy = Math.min(rows - 1, Math.max(0, Math.floor((d.cy / Math.max(1, REPORT_DATA.height)) * rows)));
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
        dctx.fillStyle = cnt ? "hsl(" + hue + ", 85%, " + (24 + v * 36) + "%)" : "rgba(255,255,255,0.02)";
        dctx.fillRect(gx * cw + 1, gy * ch + 1, cw - 2, ch - 2);
      }
    }
  }

  function renderTable(filtered) {
    $("tbl-count").textContent = "(" + filtered.length + " visible)";
    const totalPages = Math.max(1, Math.ceil(filtered.length / state.pageSize));
    if (state.page > totalPages) state.page = totalPages;
    const start = (state.page - 1) * state.pageSize;
    const slice = filtered.slice(start, start + state.pageSize);
    const areaFactor = REPORT_DATA.isCalibrated ? REPORT_DATA.mppX * REPORT_DATA.mppY : 1;

    $("det-tbody").innerHTML = slice.length
      ? slice
          .map((d) => {
            const col = classColor(d.classId);
            const pct = (d.confidence * 100).toFixed(1);
            const areaPx = Math.round(d.w * d.h);
            const physText = REPORT_DATA.isCalibrated ? " (" + (areaPx * areaFactor).toFixed(1) + " µm²)" : "";
            return (
              '<tr class="det-row ' + (state.selectedIndex === d.index ? "selected" : "") + '" data-idx="' + d.index + '">' +
              '<td><canvas class="thumb-canvas" width="42" height="42" data-idx="' + d.index + '"></canvas></td>' +
              '<td style="font-family:monospace;font-weight:700;color:' + col + ';">#' + d.index + '</td>' +
              '<td><span class="dot" style="background:' + col + ';margin-right:6px;"></span>' + esc(d.className) + '</td>' +
              '<td><span class="conf-bar"><span class="conf-fill" style="width:' + pct + '%;background:' + col + ';"></span></span><b style="font-family:monospace;">' + pct + '%</b></td>' +
              '<td style="font-family:monospace;color:var(--text-3);">(' + Math.round(d.cx) + ', ' + Math.round(d.cy) + ')</td>' +
              '<td style="font-family:monospace;">' + Math.round(d.w) + '×' + Math.round(d.h) + ' px' + physText + '</td>' +
              '<td class="no-print"><button class="btn open-modal-btn" data-idx="' + d.index + '" style="padding:4px 8px;font-size:11px;">Inspect</button></td>' +
              "</tr>"
            );
          })
          .join("")
      : '<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--text-3);">No detections match current filters.</td></tr>';

    $("det-tbody").querySelectorAll(".thumb-canvas").forEach((cv) => thumbObserver.observe(cv));
    $("det-tbody").querySelectorAll(".det-row").forEach((tr) => {
      tr.addEventListener("click", () => selectObject(Number(tr.getAttribute("data-idx")), true));
    });
    $("det-tbody").querySelectorAll(".open-modal-btn").forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        openModalForIndex(Number(btn.getAttribute("data-idx")));
      });
    });

    $("pagination").innerHTML =
      "<div>Showing " + (filtered.length ? start + 1 : 0) + "–" + Math.min(filtered.length, start + slice.length) + " of " + filtered.length + "</div>" +
      '<div style="display:flex;gap:6px;align-items:center;">' +
      '<button class="btn" id="pg-prev" ' + (state.page <= 1 ? "disabled" : "") + ">← Prev</button>" +
      '<span>Page ' + state.page + " / " + totalPages + "</span>" +
      '<button class="btn" id="pg-next" ' + (state.page >= totalPages ? "disabled" : "") + ">Next →</button>" +
      "</div>";
    $("pg-prev").addEventListener("click", () => { if (state.page > 1) { state.page--; renderTable(filtered); } });
    $("pg-next").addEventListener("click", () => { if (state.page < totalPages) { state.page++; renderTable(filtered); } });
  }

  function renderSelectedInspector() {
    const det = REPORT_DATA.detections.find((x) => x.index === state.selectedIndex);
    const box = $("selected-inspector");
    if (!det) {
      box.innerHTML = '<div style="font-size:12px;color:var(--text-3);">Click any bounding box on the slide or row in the table below to inspect object coordinates, physical size &amp; zoom crop.</div>';
      return;
    }
    const col = classColor(det.classId);
    const areaPx = Math.round(det.w * det.h);
    const phys = REPORT_DATA.isCalibrated ? (areaPx * REPORT_DATA.mppX * REPORT_DATA.mppY).toFixed(2) + " µm²" : "N/A";
    box.innerHTML =
      '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">' +
      '<strong style="color:' + col + ';font-size:13px;">#' + det.index + " • " + esc(det.className) + "</strong>" +
      '<button class="btn" id="btn-inspect-modal" style="padding:4px 8px;font-size:11px;">Zoom Crop</button></div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:11.5px;color:var(--text-2);font-family:monospace;">' +
      "<div>Confidence: <b>" + (det.confidence * 100).toFixed(2) + "%</b></div>" +
      "<div>Center: <b>(" + Math.round(det.cx) + ", " + Math.round(det.cy) + ")</b></div>" +
      "<div>Size: <b>" + Math.round(det.w) + "×" + Math.round(det.h) + " px</b></div>" +
      "<div>Area: <b>" + areaPx + " px² (" + phys + ")</b></div></div>";
    $("btn-inspect-modal").addEventListener("click", () => openModalForIndex(det.index));
  }

  function selectObject(idx, shouldZoom) {
    state.selectedIndex = idx;
    const det = REPORT_DATA.detections.find((x) => x.index === idx);
    if (det && shouldZoom) zoomToDet(det);
    renderSelectedInspector();
    renderAll();
  }

  function openModalForIndex(idx) {
    const filtered = getFiltered();
    const det = REPORT_DATA.detections.find((x) => x.index === idx);
    if (!det) return;
    state.selectedIndex = idx;
    $("modal-title").textContent = "Object #" + det.index + " — " + det.className + " (" + (det.confidence * 100).toFixed(1) + "%)";
    drawThumbCanvas($("modal-canvas"), det, 320);
    const areaPx = Math.round(det.w * det.h);
    const phys = REPORT_DATA.isCalibrated ? (areaPx * REPORT_DATA.mppX * REPORT_DATA.mppY).toFixed(2) + " µm²" : "Uncalibrated";
    $("modal-meta").innerHTML =
      "<div><b>Class:</b> " + esc(det.className) + "</div>" +
      "<div><b>Confidence:</b> " + (det.confidence * 100).toFixed(2) + "%</div>" +
      "<div><b>Center:</b> (" + det.cx.toFixed(1) + ", " + det.cy.toFixed(1) + ") px</div>" +
      "<div><b>Size / Area:</b> " + det.w.toFixed(1) + "×" + det.h.toFixed(1) + " px (" + phys + ")</div>";
    $("crop-modal").classList.add("open");
    const pos = filtered.findIndex((x) => x.index === idx);
    $("modal-prev").onclick = () => { if (pos > 0) openModalForIndex(filtered[pos - 1].index); };
    $("modal-next").onclick = () => { if (pos >= 0 && pos < filtered.length - 1) openModalForIndex(filtered[pos + 1].index); };
  }

  function renderAll() {
    const filtered = getFiltered();
    renderKpis(filtered);
    renderLegend(filtered);
    renderOverlay(filtered);
    renderCharts(filtered);
    renderTable(filtered);
    renderSelectedInspector();
  }

  // Controls wiring
  inpConf.addEventListener("input", () => {
    state.minConf = Number(inpConf.value);
    $("lbl-conf").textContent = "≥ " + state.minConf + "%";
    state.page = 1;
    renderAll();
  });
  inpArea.addEventListener("input", () => {
    state.minArea = Number(inpArea.value);
    $("lbl-min-area").textContent = String(state.minArea);
    state.page = 1;
    renderAll();
  });
  $("inp-search").addEventListener("input", (e) => {
    state.search = e.target.value;
    state.page = 1;
    renderAll();
  });
  $("sel-sort").addEventListener("change", (e) => {
    const [k, d] = e.target.value.split(":");
    state.sortKey = k;
    state.sortDir = d;
    state.page = 1;
    renderAll();
  });
  $("sel-page-size").addEventListener("change", (e) => {
    state.pageSize = Number(e.target.value);
    state.page = 1;
    renderAll();
  });

  document.querySelectorAll("th[data-sort]").forEach((th) => {
    th.addEventListener("click", () => {
      const k = th.getAttribute("data-sort");
      if (state.sortKey === k) state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
      else { state.sortKey = k; state.sortDir = "desc"; }
      $("sel-sort").value = state.sortKey + ":" + state.sortDir;
      renderAll();
    });
  });

  $("btn-boxes").addEventListener("click", (e) => {
    state.showBoxes = !state.showBoxes;
    e.currentTarget.classList.toggle("active", state.showBoxes);
    renderOverlay(getFiltered());
  });
  $("btn-labels").addEventListener("click", (e) => {
    state.showLabels = !state.showLabels;
    e.currentTarget.classList.toggle("active", state.showLabels);
    renderOverlay(getFiltered());
  });
  $("btn-heat").addEventListener("click", (e) => {
    state.showHeatmap = !state.showHeatmap;
    e.currentTarget.classList.toggle("active", state.showHeatmap);
    renderOverlay(getFiltered());
  });
  $("btn-fit").addEventListener("click", fitViewport);
  $("btn-1to1").addEventListener("click", () => {
    const sw = stage.clientWidth, sh = stage.clientHeight;
    const iw = slideImg.naturalWidth || REPORT_DATA.width;
    const ih = slideImg.naturalHeight || REPORT_DATA.height;
    state.zoom = 1;
    state.panX = (sw - iw) / 2;
    state.panY = (sh - ih) / 2;
    applyTransform();
  });

  // Stage Pan & Wheel Zoom
  stage.addEventListener("wheel", (e) => {
    e.preventDefault();
    const rect = stage.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const nextZ = Math.max(0.05, Math.min(14, state.zoom * factor));
    const ratio = nextZ / state.zoom;
    state.panX = mx - (mx - state.panX) * ratio;
    state.panY = my - (my - state.panY) * ratio;
    state.zoom = nextZ;
    applyTransform();
  }, { passive: false });

  stage.addEventListener("mousedown", (e) => {
    state.dragging = true;
    state.dragStartX = e.clientX;
    state.dragStartY = e.clientY;
    state.dragOriginX = state.panX;
    state.dragOriginY = state.panY;
  });
  window.addEventListener("mousemove", (e) => {
    if (!state.dragging) return;
    state.panX = state.dragOriginX + (e.clientX - state.dragStartX);
    state.panY = state.dragOriginY + (e.clientY - state.dragStartY);
    applyTransform();
  });
  window.addEventListener("mouseup", () => { state.dragging = false; });

  // Theme, Print, Client-Side Exports & Modal Close
  $("btn-theme").addEventListener("click", (e) => {
    const root = document.documentElement;
    const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", next);
    e.currentTarget.textContent = "Theme: " + (next === "dark" ? "Dark" : "Light");
  });
  $("btn-print").addEventListener("click", () => window.print());

  function downloadText(filename, mime, content) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  $("btn-export-csv").addEventListener("click", () => {
    const rows = getFiltered();
    const header = "id,class_id,class_name,confidence,center_x,center_y,width_px,height_px,area_px\\n";
    const body = rows.map((d) => [d.index, d.classId, '"' + String(d.className).replace(/"/g, '""') + '"', d.confidence.toFixed(4), d.cx, d.cy, d.w, d.h, Math.round(d.w * d.h)].join(",")).join("\\n");
    downloadText(REPORT_DATA.slideName.replace(/\\.[^.]+$/, "") + "_filtered.csv", "text/csv", header + body);
  });

  $("btn-export-json").addEventListener("click", () => {
    const rows = getFiltered();
    downloadText(
      REPORT_DATA.slideName.replace(/\\.[^.]+$/, "") + "_filtered.json",
      "application/json",
      JSON.stringify({ slideName: REPORT_DATA.slideName, minConfPct: state.minConf, count: rows.length, detections: rows }, null, 2)
    );
  });

  $("modal-close").addEventListener("click", () => $("crop-modal").classList.remove("open"));
  $("crop-modal").addEventListener("click", (e) => { if (e.target === $("crop-modal")) $("crop-modal").classList.remove("open"); });

  // Initialize when image finishes loading
  slideImg.onload = () => {
    fitViewport();
    renderAll();
  };
  slideImg.src = REPORT_DATA.imageDataUrl;
  if (slideImg.complete && slideImg.naturalWidth) {
    fitViewport();
    renderAll();
  }
})();
</script>
</body>
</html>`;
}
