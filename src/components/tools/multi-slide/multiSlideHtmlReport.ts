import {
  BATCH_CLASS_PALETTE,
  BatchImageResult,
  ImageItem,
} from "./types";

export interface MultiSlideHtmlReportInput {
  images: ImageItem[];
  results: BatchImageResult[];
  previewOverrides?: Record<string, string>;
  modelName: string;
  confidencePct: number;
  nmsPct: number;
  tiled: boolean;
  tileSize: number;
  tileOverlap: number;
  provider: string;
}

function escapeJsonForScriptTag(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * Builds a self-contained, offline-capable interactive Cohort HTML Report
 * for Multi-Slide Batch Detection with real-time client-side filtering,
 * cohort stacked-bar & outlier analytics, contact sheet / matrix views,
 * and an interactive Pan/Zoom slide inspector modal.
 */
export function buildMultiSlideHtmlReport(input: MultiSlideHtmlReportInput): string {
  const {
    images,
    results,
    previewOverrides,
    modelName,
    confidencePct,
    nmsPct,
    tiled,
    tileSize,
    tileOverlap,
    provider,
  } = input;

  const previewMap = new Map<string, string>();
  for (const im of images) {
    if (im.preview) previewMap.set(im.path, im.preview);
  }
  if (previewOverrides) {
    for (const [k, v] of Object.entries(previewOverrides)) {
      if (v) previewMap.set(k, v);
    }
  }

  const slidesPayload = results.map((r, idx) => ({
    idx: idx + 1,
    fileName: r.file_name,
    filePath: r.file_path,
    width: r.image_width,
    height: r.image_height,
    status: r.status,
    processingTimeMs: Number(r.processing_time_ms.toFixed(1)),
    tilesProcessed: r.tiles_processed,
    provider: r.execution_provider,
    rawCount: r.raw_candidates?.length || r.detection_count,
    previewDataUrl: previewMap.get(r.file_path) || "",
    detections: r.detections.map((d, di) => ({
      index: di + 1,
      classId: d.class_id,
      className: d.class_name || `Class ${d.class_id}`,
      confidence: Number(d.confidence.toFixed(5)),
      cx: Number(d.x.toFixed(2)),
      cy: Number(d.y.toFixed(2)),
      w: Number(d.width.toFixed(2)),
      h: Number(d.height.toFixed(2)),
    })),
  }));

  const payload = {
    generatedAt: new Date().toISOString(),
    modelName: modelName || "ONNX Batch Detector",
    confidencePct,
    nmsPct,
    tiled,
    tileSize,
    tileOverlap,
    provider: provider.toUpperCase(),
    palette: BATCH_CLASS_PALETTE,
    slides: slidesPayload,
  };

  const serialized = escapeJsonForScriptTag(payload);

  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>TissueAI Multi-Slide Cohort Report (${results.length} Slides)</title>
<style>
  :root {
    --bg-page: #060a13;
    --bg-panel: #0c1424;
    --bg-card: #111c30;
    --bg-elev: #17253e;
    --border: rgba(255, 255, 255, 0.09);
    --border-strong: rgba(50, 213, 232, 0.38);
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
    margin: 0; padding: 0; background: var(--bg-page); color: var(--text-1);
    font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    line-height: 1.45;
  }
  .shell { max-width: 1480px; margin: 0 auto; padding: 20px; display: flex; flex-direction: column; gap: 16px; }
  .panel { background: var(--bg-panel); border: 1px solid var(--border); border-radius: 16px; box-shadow: var(--shadow); padding: 16px; }
  .card { background: var(--bg-card); border: 1px solid var(--border); border-radius: 12px; padding: 12px; }
  .header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px; }
  .brand { display: flex; align-items: center; gap: 12px; }
  .logo-badge {
    width: 42px; height: 42px; border-radius: 12px;
    background: linear-gradient(135deg, rgba(50,213,232,0.24), rgba(32,201,151,0.18));
    border: 1px solid var(--border-strong); display: grid; place-items: center;
    font-weight: 800; color: var(--accent); font-size: 15px;
  }
  .title { margin: 0; font-size: 18px; font-weight: 700; }
  .subtitle { font-size: 12px; color: var(--text-3); margin-top: 2px; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .btn {
    background: var(--bg-card); color: var(--text-1); border: 1px solid var(--border);
    border-radius: 9px; padding: 7px 12px; font-size: 12px; font-weight: 600;
    cursor: pointer; display: inline-flex; align-items: center; gap: 6px; transition: all .15s;
  }
  .btn:hover { border-color: var(--border-strong); color: var(--accent); }
  .btn.active, .btn.primary { background: rgba(50, 213, 232, 0.16); color: var(--accent); border-color: var(--border-strong); }
  .meta-pills { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
  .pill { font-size: 11px; padding: 4px 10px; border-radius: 999px; background: var(--bg-card); border: 1px solid var(--border); color: var(--text-2); }
  .pill b { color: var(--text-1); }

  .controls-bar { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; align-items: end; }
  .ctrl label { display: flex; justify-content: space-between; font-size: 11px; color: var(--text-3); margin-bottom: 4px; font-weight: 600; }
  .ctrl label span { color: var(--accent); font-family: ui-monospace, monospace; }
  .input, select.input {
    width: 100%; background: var(--bg-card); color: var(--text-1);
    border: 1px solid var(--border); border-radius: 8px; padding: 7px 10px; font-size: 12px; outline: none;
  }
  .input:focus { border-color: var(--accent); }
  input[type="range"] { width: 100%; accent-color: var(--accent); cursor: pointer; }

  .legend-list { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
  .legend-chip {
    display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px;
    border-radius: 999px; font-size: 11px; font-weight: 600; cursor: pointer;
    background: var(--bg-card); border: 1px solid var(--border); color: var(--text-1); transition: opacity .15s;
  }
  .legend-chip.muted { opacity: 0.36; text-decoration: line-through; }
  .dot { width: 9px; height: 9px; border-radius: 50%; display: inline-block; }

  .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
  .kpi-label { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-3); font-weight: 700; }
  .kpi-value { font-size: 22px; font-weight: 800; margin-top: 4px; font-variant-numeric: tabular-nums; }
  .kpi-sub { font-size: 11px; color: var(--text-3); margin-top: 2px; }

  .charts-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 14px; }
  .chart-title { font-size: 12.5px; font-weight: 700; margin: 0 0 10px; display: flex; justify-content: space-between; align-items: center; }
  .chart-title span { font-size: 10.5px; color: var(--text-3); font-weight: 500; }

  .grid-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 12px; }
  .slide-card {
    background: var(--bg-card); border: 1px solid var(--border); border-radius: 12px;
    overflow: hidden; cursor: pointer; transition: transform .15s, border-color .15s; display: flex; flex-direction: column;
  }
  .slide-card:hover { transform: translateY(-2px); border-color: var(--border-strong); }
  .slide-thumb-wrap { position: relative; width: 100%; height: 155px; background: #050912; overflow: hidden; }
  .slide-thumb-wrap img { width: 100%; height: 100%; object-fit: contain; display: block; }
  .slide-thumb-wrap svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .outlier-badge {
    position: absolute; top: 8px; left: 8px; font-size: 10px; font-weight: 700;
    padding: 2px 7px; border-radius: 999px; background: rgba(245,185,66,0.92); color: #080d18;
  }
  .count-badge {
    position: absolute; top: 8px; right: 8px; font-size: 11px; font-weight: 700; font-family: ui-monospace, monospace;
    padding: 2px 8px; border-radius: 999px; background: rgba(6,10,19,0.84); color: #32d5e8; border: 1px solid rgba(50,213,232,0.35);
  }

  .table-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { padding: 8px 10px; border-bottom: 1px solid var(--border); text-align: left; white-space: nowrap; }
  th { background: var(--bg-card); color: var(--text-3); font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.04em; }
  tr.slide-row { cursor: pointer; transition: background .12s; }
  tr.slide-row:hover { background: rgba(50,213,232,0.08); }

  /* Interactive Slide Inspector Modal */
  .modal-backdrop {
    position: fixed; inset: 0; background: rgba(4, 7, 14, 0.8); backdrop-filter: blur(6px);
    display: none; align-items: center; justify-content: center; padding: 18px; z-index: 999;
  }
  .modal-backdrop.open { display: flex; }
  .modal-shell {
    background: var(--bg-panel); border: 1px solid var(--border-strong); border-radius: 16px;
    width: 100%; max-width: 1160px; max-height: 92vh; display: flex; flex-direction: column; overflow: hidden; box-shadow: var(--shadow);
  }
  .modal-head {
    padding: 12px 16px; border-bottom: 1px solid var(--border);
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;
  }
  .modal-body { flex: 1; min-height: 0; display: grid; grid-template-columns: 1.5fr 1fr; overflow: hidden; }
  @media (max-width: 900px) { .modal-body { grid-template-columns: 1fr; overflow-y: auto; } }
  .modal-stage {
    position: relative; min-height: 440px; background: #04070e; overflow: hidden; cursor: grab; user-select: none;
  }
  .modal-stage:active { cursor: grabbing; }
  .modal-layer { position: absolute; top: 0; left: 0; transform-origin: 0 0; }
  .modal-layer img { display: block; max-width: none; pointer-events: none; }
  .modal-layer canvas, .modal-layer svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  .modal-layer canvas { pointer-events: none; }
  .modal-side { border-left: 1px solid var(--border); padding: 14px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; }
  .det-mini-row {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    padding: 6px 8px; border-radius: 8px; background: var(--bg-card); border: 1px solid var(--border);
    font-size: 11.5px; cursor: pointer;
  }
  .det-mini-row:hover, .det-mini-row.active { border-color: var(--border-strong); background: rgba(50,213,232,0.1); }
  .zoom-badge {
    position: absolute; bottom: 10px; right: 10px; padding: 3px 8px; border-radius: 6px;
    background: rgba(6,10,19,0.8); color: #eef4ff; font-size: 11px; font-family: monospace; pointer-events: none;
  }

  @media print {
    body { background: #ffffff !important; color: #0f172a !important; }
    .no-print { display: none !important; }
    .panel, .card, .slide-card { box-shadow: none !important; border-color: #cbd5e1 !important; background: #ffffff !important; break-inside: avoid; }
  }
</style>
</head>
<body>
<div class="shell">
  <!-- Header -->
  <section class="panel">
    <div class="header">
      <div class="brand">
        <div class="logo-badge">MS</div>
        <div>
          <h1 class="title">TissueAI Multi-Slide Cohort Report</h1>
          <div class="subtitle" id="hdr-sub"></div>
        </div>
      </div>
      <div class="actions no-print">
        <button class="btn" id="btn-theme">Theme: Dark</button>
        <button class="btn" id="btn-export-summary">Summary CSV</button>
        <button class="btn" id="btn-export-detailed">All Detections CSV</button>
        <button class="btn" id="btn-export-json">Cohort JSON</button>
        <button class="btn primary" id="btn-print">Print / Save PDF</button>
      </div>
    </div>
    <div class="meta-pills" id="meta-pills"></div>
  </section>

  <!-- Live Cohort Controls -->
  <section class="panel no-print">
    <div class="controls-bar">
      <div class="ctrl">
        <label>Live Confidence Filter <span id="lbl-conf"></span></label>
        <input type="range" id="inp-conf" min="0" max="99" step="1" />
      </div>
      <div class="ctrl">
        <label>Slide Status Filter</label>
        <select class="input" id="sel-filter">
          <option value="all">All Slides</option>
          <option value="detected">With Detections (&gt; 0)</option>
          <option value="empty">Empty (0 Detections)</option>
          <option value="outliers">Statistical Outliers (|Z| ≥ 1.5)</option>
          <option value="error">Errors Only</option>
        </select>
      </div>
      <div class="ctrl">
        <label>Search Slide Filename</label>
        <input type="text" class="input" id="inp-search" placeholder="Filter slide name..." />
      </div>
      <div class="ctrl">
        <label>Sort Cohort</label>
        <select class="input" id="sel-sort">
          <option value="queue">Queue Order</option>
          <option value="detections">Detections (High → Low)</option>
          <option value="confidence">Mean Confidence (High → Low)</option>
          <option value="time">Scan Time (Slow → Fast)</option>
          <option value="name">Filename (A → Z)</option>
        </select>
      </div>
    </div>
    <div class="legend-list" id="legend-list"></div>
  </section>

  <!-- Cohort KPIs -->
  <section class="kpi-grid" id="kpi-grid"></section>

  <!-- Cohort Charts -->
  <section class="charts-grid">
    <div class="panel">
      <h3 class="chart-title">Per-Slide Stacked Class Counts <span>Click any bar to inspect slide</span></h3>
      <div id="chart-stacked" style="overflow-x:auto;"></div>
    </div>
    <div class="panel">
      <h3 class="chart-title">Cohort Class Composition <span>Click class to toggle filter</span></h3>
      <div id="chart-classes"></div>
    </div>
    <div class="panel">
      <h3 class="chart-title">Cohort Confidence Histogram <span>All filtered detections</span></h3>
      <div id="chart-conf"></div>
    </div>
    <div class="panel">
      <h3 class="chart-title">Outlier &amp; Throughput Scatter <span>Mean ± 1 SD band shaded</span></h3>
      <div id="chart-scatter"></div>
    </div>
  </section>

  <!-- Slides Grid / Comparison Matrix -->
  <section class="panel">
    <div class="header" style="margin-bottom:12px;">
      <div style="font-size:13.5px;font-weight:700;">Cohort Slides <span id="slides-count-lbl" style="color:var(--accent);"></span></div>
      <div class="actions no-print">
        <button class="btn active" id="btn-view-grid">Contact Sheet Grid</button>
        <button class="btn" id="btn-view-table">Comparison Matrix Table</button>
      </div>
    </div>
    <div id="slides-container"></div>
  </section>
</div>

<!-- Interactive Slide Inspector Modal -->
<div class="modal-backdrop no-print" id="slide-modal">
  <div class="modal-shell">
    <div class="modal-head">
      <div>
        <strong id="m-title" style="font-size:14px;">Slide Inspector</strong>
        <div id="m-sub" style="font-size:11px;color:var(--text-3);"></div>
      </div>
      <div class="actions">
        <button class="btn active" id="m-boxes">Boxes</button>
        <button class="btn" id="m-labels">Labels</button>
        <button class="btn" id="m-heat">Heatmap</button>
        <button class="btn" id="m-fit">Fit</button>
        <button class="btn" id="m-prev">← Prev Slide</button>
        <button class="btn" id="m-next">Next Slide →</button>
        <button class="btn" id="m-close">✕</button>
      </div>
    </div>
    <div class="modal-body">
      <div class="modal-stage" id="m-stage">
        <div class="modal-layer" id="m-layer">
          <img id="m-img" alt="Slide" />
          <canvas id="m-heat-canvas"></canvas>
          <svg id="m-svg"></svg>
        </div>
        <div class="zoom-badge" id="m-zoom">100%</div>
      </div>
      <div class="modal-side">
        <div style="font-size:12px;font-weight:700;">Slide Objects (<span id="m-det-cnt">0</span>)</div>
        <div id="m-class-pills" class="legend-list" style="margin-top:0;"></div>
        <div id="m-det-list" style="display:flex;flex-direction:column;gap:6px;overflow-y:auto;"></div>
      </div>
    </div>
  </div>
</div>

<script>
(() => {
  const REPORT_DATA = ${serialized};
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const classColor = (cid) => {
    const p = REPORT_DATA.palette;
    return p[((cid % p.length) + p.length) % p.length];
  };

  // Discover all classes across cohort
  const allClasses = [];
  const seenCid = new Set();
  let minDetConf = 100;
  for (const s of REPORT_DATA.slides) {
    for (const d of s.detections) {
      minDetConf = Math.min(minDetConf, Math.floor(d.confidence * 100));
      if (!seenCid.has(d.classId)) {
        seenCid.add(d.classId);
        allClasses.push({ classId: d.classId, className: d.className });
      }
    }
  }
  allClasses.sort((a, b) => a.classId - b.classId);

  const state = {
    minConf: REPORT_DATA.slides.some((s) => s.detections.length > 0) ? Math.min(REPORT_DATA.confidencePct, minDetConf) : REPORT_DATA.confidencePct,
    filterMode: "all",
    search: "",
    sortKey: "queue",
    viewMode: "grid",
    hiddenClasses: new Set(),
    modalSlideIdx: null,
    mBoxes: true,
    mLabels: false,
    mHeat: false,
    mZoom: 1,
    mPanX: 0,
    mPanY: 0,
    mSelectedDet: null,
    dragging: false,
    dsx: 0,
    dsy: 0,
    dox: 0,
    doy: 0,
  };

  $("hdr-sub").textContent = REPORT_DATA.slides.length + " slides • Generated " + new Date(REPORT_DATA.generatedAt).toLocaleString();
  const totalTimeSec = REPORT_DATA.slides.reduce((a, s) => a + s.processingTimeMs, 0) / 1000;
  const pills = [
    ["Model", REPORT_DATA.modelName],
    ["Compute", REPORT_DATA.provider + (REPORT_DATA.tiled ? " • Tiled (" + REPORT_DATA.tileSize + "px, overlap " + REPORT_DATA.tileOverlap + "px)" : " • Full-Frame")],
    ["Initial Thresholds", "Conf ≥ " + REPORT_DATA.confidencePct + "% • NMS " + REPORT_DATA.nmsPct + "%"],
    ["Batch Duration", totalTimeSec.toFixed(2) + "s"],
  ];
  $("meta-pills").innerHTML = pills.map(([k, v]) => '<div class="pill">' + esc(k) + ": <b>" + esc(v) + "</b></div>").join("");

  const inpConf = $("inp-conf");
  inpConf.value = String(state.minConf);
  $("lbl-conf").textContent = "≥ " + state.minConf + "%";

  function computeCohort() {
    const minC = state.minConf / 100;
    const computedSlides = REPORT_DATA.slides.map((s) => {
      const filteredDets = s.detections.filter((d) => !state.hiddenClasses.has(d.classId) && d.confidence >= minC);
      const meanConf = filteredDets.length ? (filteredDets.reduce((a, d) => a + d.confidence, 0) / filteredDets.length) * 100 : 0;
      const byClass = new Map();
      for (const d of filteredDets) byClass.set(d.classId, (byClass.get(d.classId) || 0) + 1);
      return { ...s, filteredDets, count: filteredDets.length, meanConf, byClass };
    });

    const counts = computedSlides.map((s) => s.count);
    const totalDet = counts.reduce((a, b) => a + b, 0);
    const mean = computedSlides.length ? totalDet / computedSlides.length : 0;
    const variance = computedSlides.length > 1 ? counts.reduce((acc, c) => acc + Math.pow(c - mean, 2), 0) / computedSlides.length : 0;
    const stdDev = Math.sqrt(variance);
    const sorted = [...counts].sort((a, b) => a - b);
    const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;

    for (const s of computedSlides) {
      s.zScore = stdDev > 0 ? (s.count - mean) / stdDev : 0;
      s.isOutlier = Math.abs(s.zScore) >= 1.5;
    }

    const q = state.search.trim().toLowerCase();
    let visibleSlides = computedSlides.filter((s) => {
      if (q && !s.fileName.toLowerCase().includes(q)) return false;
      if (state.filterMode === "detected") return s.status === "completed" && s.count > 0;
      if (state.filterMode === "empty") return s.status === "completed" && s.count === 0;
      if (state.filterMode === "outliers") return s.isOutlier;
      if (state.filterMode === "error") return s.status !== "completed";
      return true;
    });

    if (state.sortKey !== "queue") {
      visibleSlides = [...visibleSlides].sort((a, b) => {
        if (state.sortKey === "detections") return b.count - a.count;
        if (state.sortKey === "confidence") return b.meanConf - a.meanConf;
        if (state.sortKey === "time") return b.processingTimeMs - a.processingTimeMs;
        return a.fileName.localeCompare(b.fileName);
      });
    }

    return { computedSlides, visibleSlides, totalDet, mean, stdDev, median };
  }

  function renderLegend(cohort) {
    const classTotals = new Map();
    for (const s of cohort.computedSlides) {
      for (const d of s.filteredDets) classTotals.set(d.classId, (classTotals.get(d.classId) || 0) + 1);
    }
    $("legend-list").innerHTML = allClasses
      .map((c) => {
        const muted = state.hiddenClasses.has(c.classId);
        const col = classColor(c.classId);
        return (
          '<button class="legend-chip ' + (muted ? "muted" : "") + '" data-cid="' + c.classId + '">' +
          '<span class="dot" style="background:' + col + ';"></span>' +
          '<span>' + esc(c.className) + "</span>" +
          '<span style="color:var(--text-3);font-family:monospace;">(' + (classTotals.get(c.classId) || 0) + ")</span>" +
          "</button>"
        );
      })
      .join("");
    $("legend-list").querySelectorAll(".legend-chip").forEach((el) => {
      el.addEventListener("click", () => {
        const cid = Number(el.getAttribute("data-cid"));
        if (state.hiddenClasses.has(cid)) state.hiddenClasses.delete(cid);
        else state.hiddenClasses.add(cid);
        renderAll();
      });
    });
  }

  function renderKpis(cohort) {
    const completed = cohort.computedSlides.filter((s) => s.status === "completed").length;
    const failed = cohort.computedSlides.length - completed;
    const allFiltered = cohort.computedSlides.flatMap((s) => s.filteredDets);
    const meanConf = allFiltered.length ? (allFiltered.reduce((a, d) => a + d.confidence, 0) / allFiltered.length) * 100 : 0;
    const outliers = cohort.computedSlides.filter((s) => s.isOutlier).length;
    const avgMs = cohort.computedSlides.length ? cohort.computedSlides.reduce((a, s) => a + s.processingTimeMs, 0) / cohort.computedSlides.length : 0;

    const cards = [
      ["Cohort Slides", String(cohort.computedSlides.length), completed + " completed • " + failed + " error(s)", "var(--text-1)"],
      ["Total Detections", String(cohort.totalDet), "Live Conf ≥ " + state.minConf + "%", "var(--accent)"],
      ["Mean ± SD / Slide", cohort.mean.toFixed(1) + " ± " + cohort.stdDev.toFixed(1), "Median: " + cohort.median + " / slide", "var(--emerald)"],
      ["Cohort Mean Conf", meanConf.toFixed(1) + "%", allClasses.length + " classes discovered", "var(--amber)"],
      ["Outlier Slides", String(outliers), "|Z-score| ≥ 1.5 σ", outliers > 0 ? "var(--coral)" : "var(--text-1)"],
      ["Avg Scan Speed", (avgMs / 1000).toFixed(2) + "s", "Per slide inference", "var(--text-1)"],
    ];
    $("kpi-grid").innerHTML = cards
      .map(([lbl, val, sub, clr]) =>
        '<div class="panel" style="padding:14px;">' +
        '<div class="kpi-label">' + esc(lbl) + "</div>" +
        '<div class="kpi-value" style="color:' + clr + ';">' + esc(val) + "</div>" +
        '<div class="kpi-sub">' + esc(sub) + "</div></div>"
      )
      .join("");
  }

  function renderCharts(cohort) {
    // 1. Per-slide stacked bar chart
    const slides = cohort.visibleSlides.slice(0, 60);
    const maxCnt = Math.max(1, ...slides.map((s) => s.count));
    const barW = Math.max(14, Math.min(34, Math.floor(520 / Math.max(1, slides.length))));
    const gap = 4;
    const svgW = Math.max(320, 20 + slides.length * (barW + gap));
    const svgH = 190;
    $("chart-stacked").innerHTML = slides.length
      ? '<svg viewBox="0 0 ' + svgW + " " + svgH + '" style="width:100%;min-width:' + Math.min(svgW, 560) + 'px;height:195px;">' +
        slides
          .map((s, i) => {
            const x = 10 + i * (barW + gap);
            let yCursor = 160;
            const segs = allClasses
              .map((c) => {
                const cnt = s.byClass.get(c.classId) || 0;
                if (!cnt) return "";
                const h = (cnt / maxCnt) * 140;
                yCursor -= h;
                return '<rect x="' + x + '" y="' + yCursor.toFixed(1) + '" width="' + barW + '" height="' + h.toFixed(1) + '" fill="' + classColor(c.classId) + '"><title>' + esc(s.fileName) + " • " + esc(c.className) + ": " + cnt + "</title></rect>";
              })
              .join("");
            return '<g class="stacked-slide" data-sidx="' + s.idx + '" style="cursor:pointer;">' + segs + '<text x="' + (x + barW / 2) + '" y="176" text-anchor="middle" fill="#7f91ad" font-size="9" font-family="monospace">#' + s.idx + "</text></g>";
          })
          .join("") +
        "</svg>"
      : '<div style="font-size:12px;color:var(--text-3);">No slides match current filter.</div>';

    $("chart-stacked").querySelectorAll(".stacked-slide").forEach((g) => {
      g.addEventListener("click", () => openSlideModal(Number(g.getAttribute("data-sidx"))));
    });

    // 2. Cohort Class Composition
    const classTotals = new Map();
    for (const s of cohort.computedSlides) {
      for (const d of s.filteredDets) classTotals.set(d.classId, (classTotals.get(d.classId) || 0) + 1);
    }
    const tot = Math.max(1, cohort.totalDet);
    $("chart-classes").innerHTML = allClasses.length
      ? allClasses
          .map((c) => {
            const cnt = classTotals.get(c.classId) || 0;
            const pct = (cnt / tot) * 100;
            const col = classColor(c.classId);
            return (
              '<div class="cls-row" data-cid="' + c.classId + '" style="margin-bottom:8px;cursor:pointer;">' +
              '<div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:3px;">' +
              '<span><span class="dot" style="background:' + col + ';margin-right:6px;"></span>' + esc(c.className) + "</span>" +
              '<span style="font-family:monospace;color:var(--text-3);">' + cnt + " (" + pct.toFixed(1) + "%)</span></div>" +
              '<div style="height:8px;border-radius:999px;background:var(--bg-elev);overflow:hidden;">' +
              '<div style="height:100%;width:' + pct.toFixed(1) + "%;background:" + col + ';border-radius:999px;"></div></div></div>'
            );
          })
          .join("")
      : '<div style="font-size:12px;color:var(--text-3);">No detections in cohort.</div>';
    $("chart-classes").querySelectorAll(".cls-row").forEach((el) => {
      el.addEventListener("click", () => {
        const cid = Number(el.getAttribute("data-cid"));
        if (state.hiddenClasses.has(cid)) state.hiddenClasses.delete(cid);
        else state.hiddenClasses.add(cid);
        renderAll();
      });
    });

    // 3. Confidence Histogram
    const bins = new Array(10).fill(0);
    for (const s of cohort.computedSlides) {
      for (const d of s.filteredDets) bins[Math.min(9, Math.max(0, Math.floor(d.confidence * 10)))]++;
    }
    const maxB = Math.max(1, ...bins);
    $("chart-conf").innerHTML =
      '<svg viewBox="0 0 320 185" style="width:100%;height:190px;">' +
      bins
        .map((v, i) => {
          const h = (v / maxB) * 130;
          const x = 14 + i * 30;
          const y = 152 - h;
          return '<rect x="' + x + '" y="' + y + '" width="24" height="' + h + '" rx="4" fill="#32d5e8" fill-opacity="0.8"><title>' + i * 10 + "–" + (i + 1) * 10 + "%: " + v + "</title></rect>" +
            '<text x="' + (x + 12) + '" y="168" text-anchor="middle" fill="#7f91ad" font-size="9" font-family="monospace">' + i * 10 + "%</text>" +
            (v > 0 ? '<text x="' + (x + 12) + '" y="' + Math.max(12, y - 4) + '" text-anchor="middle" fill="#eef4ff" font-size="9" font-family="monospace">' + v + "</text>" : "");
        })
        .join("") +
      "</svg>";

    // 4. Outlier & Throughput Scatter with Mean ± 1 SD band
    const maxT = Math.max(100, ...cohort.computedSlides.map((s) => s.processingTimeMs));
    const maxC = Math.max(1, ...cohort.computedSlides.map((s) => s.count), cohort.mean + cohort.stdDev * 1.6);
    const yMean = 152 - (cohort.mean / maxC) * 130;
    const yHi = 152 - (Math.min(maxC, cohort.mean + cohort.stdDev) / maxC) * 130;
    const yLo = 152 - (Math.max(0, cohort.mean - cohort.stdDev) / maxC) * 130;
    $("chart-scatter").innerHTML =
      '<svg viewBox="0 0 340 185" style="width:100%;height:190px;background:rgba(0,0,0,0.16);border-radius:10px;">' +
      '<rect x="30" y="' + yHi.toFixed(1) + '" width="295" height="' + Math.max(2, yLo - yHi).toFixed(1) + '" fill="#20c997" fill-opacity="0.12"/>' +
      '<line x1="30" y1="' + yMean.toFixed(1) + '" x2="325" y2="' + yMean.toFixed(1) + '" stroke="#20c997" stroke-dasharray="4,3" stroke-width="1"/>' +
      cohort.computedSlides
        .map((s) => {
          const cx = 36 + (s.processingTimeMs / maxT) * 280;
          const cy = 152 - (s.count / maxC) * 130;
          const col = s.isOutlier ? "#f5b942" : "#32d5e8";
          return '<circle class="scat-s" data-sidx="' + s.idx + '" cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + (s.isOutlier ? 5 : 3.8) + '" fill="' + col + '" style="cursor:pointer;"><title>' + esc(s.fileName) + ": " + s.count + " detections (" + (s.processingTimeMs / 1000).toFixed(2) + "s, Z=" + s.zScore.toFixed(2) + ")</title></circle>";
        })
        .join("") +
      '<text x="180" y="175" text-anchor="middle" fill="#7f91ad" font-size="9">Scan Time (ms) →</text>' +
      "</svg>";
    $("chart-scatter").querySelectorAll(".scat-s").forEach((el) => {
      el.addEventListener("click", () => openSlideModal(Number(el.getAttribute("data-sidx"))));
    });
  }

  function renderSlides(cohort) {
    const list = cohort.visibleSlides;
    $("slides-count-lbl").textContent = "(" + list.length + " / " + cohort.computedSlides.length + ")";
    const host = $("slides-container");

    if (list.length === 0) {
      host.innerHTML = '<div style="text-align:center;padding:30px;color:var(--text-3);font-size:12px;">No slides match current filter criteria.</div>';
      return;
    }

    if (state.viewMode === "grid") {
      host.innerHTML =
        '<div class="grid-cards">' +
        list
          .map((s) => {
            const boxesSvg = s.filteredDets
              .slice(0, 120)
              .map((d) => {
                const x = d.cx - d.w / 2;
                const y = d.cy - d.h / 2;
                return '<rect x="' + x + '" y="' + y + '" width="' + d.w + '" height="' + d.h + '" fill="none" stroke="' + classColor(d.classId) + '" stroke-width="' + Math.max(2, Math.min(s.width, s.height) / 220) + '"/>';
              })
              .join("");
            return (
              '<div class="slide-card" data-sidx="' + s.idx + '">' +
              '<div class="slide-thumb-wrap">' +
              (s.previewDataUrl ? '<img src="' + s.previewDataUrl + '" alt="' + esc(s.fileName) + '"/>' : '<div style="height:100%;display:grid;place-items:center;color:var(--text-3);font-size:11px;">No Preview</div>') +
              '<svg viewBox="0 0 ' + Math.max(1, s.width) + " " + Math.max(1, s.height) + '" preserveAspectRatio="xMidYMid meet">' + boxesSvg + "</svg>" +
              (s.isOutlier ? '<span class="outlier-badge">Outlier Z=' + s.zScore.toFixed(1) + "</span>" : "") +
              '<span class="count-badge">' + s.count + " obj</span>" +
              "</div>" +
              '<div style="padding:10px 12px;">' +
              '<div style="font-size:12px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="' + esc(s.filePath) + '">#' + s.idx + " " + esc(s.fileName) + "</div>" +
              '<div style="display:flex;justify-content:space-between;font-size:11px;color:var(--text-3);margin-top:4px;font-family:monospace;">' +
              "<span>" + s.width + "×" + s.height + "</span>" +
              "<span>Conf " + s.meanConf.toFixed(1) + "% • " + (s.processingTimeMs / 1000).toFixed(2) + "s</span>" +
              "</div></div></div>"
            );
          })
          .join("") +
        "</div>";
      host.querySelectorAll(".slide-card").forEach((card) => {
        card.addEventListener("click", () => openSlideModal(Number(card.getAttribute("data-sidx"))));
      });
    } else {
      const clsCols = allClasses.map((c) => "<th>" + esc(c.className) + "</th>").join("");
      host.innerHTML =
        '<div class="table-wrap"><table><thead><tr>' +
        "<th>#</th><th>Slide</th><th>Dims</th><th>Status</th><th>Total</th>" + clsCols + "<th>Mean Conf</th><th>Time</th>" +
        "</tr></thead><tbody>" +
        list
          .map((s) => {
            const perCls = allClasses.map((c) => '<td style="font-family:monospace;">' + (s.byClass.get(c.classId) || 0) + "</td>").join("");
            return (
              '<tr class="slide-row" data-sidx="' + s.idx + '">' +
              '<td style="font-family:monospace;color:var(--text-3);">' + s.idx + "</td>" +
              '<td style="font-weight:600;">' + esc(s.fileName) + (s.isOutlier ? ' <span style="color:var(--amber);font-size:10px;">(Outlier)</span>' : "") + "</td>" +
              '<td style="font-family:monospace;color:var(--text-3);">' + s.width + "×" + s.height + "</td>" +
              "<td>" + esc(s.status) + "</td>" +
              '<td style="font-family:monospace;font-weight:700;color:var(--accent);">' + s.count + "</td>" +
              perCls +
              '<td style="font-family:monospace;">' + s.meanConf.toFixed(1) + "%</td>" +
              '<td style="font-family:monospace;">' + (s.processingTimeMs / 1000).toFixed(2) + "s</td>" +
              "</tr>"
            );
          })
          .join("") +
        "</tbody></table></div>";
      host.querySelectorAll(".slide-row").forEach((tr) => {
        tr.addEventListener("click", () => openSlideModal(Number(tr.getAttribute("data-sidx"))));
      });
    }
  }

  function applyModalTransform() {
    $("m-layer").style.transform = "translate(" + state.mPanX + "px, " + state.mPanY + "px) scale(" + state.mZoom + ")";
    $("m-zoom").textContent = Math.round(state.mZoom * 100) + "%";
  }

  function fitModalViewport(slide) {
    const st = $("m-stage");
    const mImg = $("m-img");
    const sw = st.clientWidth || 620;
    const sh = st.clientHeight || 440;
    const iw = mImg.naturalWidth || slide.width || 1;
    const ih = mImg.naturalHeight || slide.height || 1;
    state.mZoom = Math.min(sw / iw, sh / ih) * 0.94;
    state.mPanX = (sw - iw * state.mZoom) / 2;
    state.mPanY = (sh - ih * state.mZoom) / 2;
    applyModalTransform();
  }

  function renderModalOverlay(slide) {
    const mImg = $("m-img");
    const iw = mImg.naturalWidth || slide.width || 1;
    const ih = mImg.naturalHeight || slide.height || 1;
    const sx = iw / Math.max(1, slide.width);
    const sy = ih / Math.max(1, slide.height);
    const svg = $("m-svg");
    svg.setAttribute("viewBox", "0 0 " + iw + " " + ih);
    const sw = Math.max(1.2, Math.min(iw, ih) / 240);
    const fs = Math.max(8, Math.min(iw, ih) / 36);

    svg.innerHTML = state.mBoxes
      ? slide.filteredDets
          .map((d) => {
            const x = (d.cx - d.w / 2) * sx;
            const y = (d.cy - d.h / 2) * sy;
            const col = classColor(d.classId);
            const sel = state.mSelectedDet === d.index;
            const lbl = state.mLabels ? '<text x="' + x + '" y="' + Math.max(fs, y - 2) + '" fill="' + col + '" font-size="' + fs + '" font-weight="700">#' + d.index + "</text>" : "";
            return '<rect x="' + x + '" y="' + y + '" width="' + d.w * sx + '" height="' + d.h * sy + '" fill="' + col + '" fill-opacity="' + (sel ? 0.3 : 0.05) + '" stroke="' + col + '" stroke-width="' + (sel ? sw * 2 : sw) + '"></rect>' + lbl;
          })
          .join("")
      : "";

    const hc = $("m-heat-canvas");
    hc.width = iw;
    hc.height = ih;
    const ctx = hc.getContext("2d");
    ctx.clearRect(0, 0, iw, ih);
    if (state.mHeat && slide.filteredDets.length > 0) {
      const cols = 12, rows = 12;
      const grid = new Array(cols * rows).fill(0);
      for (const d of slide.filteredDets) {
        const gx = Math.min(cols - 1, Math.max(0, Math.floor((d.cx / Math.max(1, slide.width)) * cols)));
        const gy = Math.min(rows - 1, Math.max(0, Math.floor((d.cy / Math.max(1, slide.height)) * rows)));
        grid[gy * cols + gx]++;
      }
      const peak = Math.max(1, ...grid);
      const cw = iw / cols, ch = ih / rows;
      for (let gy = 0; gy < rows; gy++) {
        for (let gx = 0; gx < cols; gx++) {
          const v = grid[gy * cols + gx] / peak;
          if (!v) continue;
          ctx.fillStyle = "hsla(" + (1 - v) * 210 + ", 92%, 55%, " + (0.16 + v * 0.45) + ")";
          ctx.fillRect(gx * cw, gy * ch, cw, ch);
        }
      }
    }
  }

  function openSlideModal(sIdx) {
    const cohort = computeCohort();
    const slide = cohort.computedSlides.find((s) => s.idx === sIdx);
    if (!slide) return;
    state.modalSlideIdx = sIdx;
    state.mSelectedDet = null;
    $("m-title").textContent = "#" + slide.idx + " — " + slide.fileName;
    $("m-sub").textContent = slide.width + "×" + slide.height + " px • " + slide.count + " detections • Mean Conf " + slide.meanConf.toFixed(1) + "% • " + (slide.processingTimeMs / 1000).toFixed(2) + "s";
    $("m-det-cnt").textContent = String(slide.count);

    $("m-class-pills").innerHTML = allClasses
      .filter((c) => (slide.byClass.get(c.classId) || 0) > 0)
      .map((c) => '<span class="pill"><span class="dot" style="background:' + classColor(c.classId) + ';margin-right:5px;"></span>' + esc(c.className) + ": <b>" + slide.byClass.get(c.classId) + "</b></span>")
      .join("");

    $("m-det-list").innerHTML = slide.filteredDets.length
      ? slide.filteredDets
          .slice(0, 250)
          .map((d) =>
            '<div class="det-mini-row" data-didx="' + d.index + '">' +
            '<span><span class="dot" style="background:' + classColor(d.classId) + ';margin-right:6px;"></span><b>#' + d.index + "</b> " + esc(d.className) + "</span>" +
            '<span style="font-family:monospace;color:var(--accent);">' + (d.confidence * 100).toFixed(1) + "%</span></div>"
          )
          .join("")
      : '<div style="font-size:12px;color:var(--text-3);">No detections at current threshold.</div>';

    $("m-det-list").querySelectorAll(".det-mini-row").forEach((el) => {
      el.addEventListener("click", () => {
        state.mSelectedDet = Number(el.getAttribute("data-didx"));
        $("m-det-list").querySelectorAll(".det-mini-row").forEach((r) => r.classList.toggle("active", Number(r.getAttribute("data-didx")) === state.mSelectedDet));
        renderModalOverlay(slide);
      });
    });

    const mImg = $("m-img");
    mImg.onload = () => {
      fitModalViewport(slide);
      renderModalOverlay(slide);
    };
    mImg.src = slide.previewDataUrl || "";
    $("slide-modal").classList.add("open");
    if (mImg.complete && mImg.naturalWidth) {
      fitModalViewport(slide);
      renderModalOverlay(slide);
    } else if (!slide.previewDataUrl) {
      fitModalViewport(slide);
      renderModalOverlay(slide);
    }

    const vis = cohort.visibleSlides;
    const pos = vis.findIndex((s) => s.idx === sIdx);
    $("m-prev").onclick = () => { if (pos > 0) openSlideModal(vis[pos - 1].idx); };
    $("m-next").onclick = () => { if (pos >= 0 && pos < vis.length - 1) openSlideModal(vis[pos + 1].idx); };
    $("m-fit").onclick = () => fitModalViewport(slide);
    $("m-boxes").onclick = (e) => { state.mBoxes = !state.mBoxes; e.currentTarget.classList.toggle("active", state.mBoxes); renderModalOverlay(slide); };
    $("m-labels").onclick = (e) => { state.mLabels = !state.mLabels; e.currentTarget.classList.toggle("active", state.mLabels); renderModalOverlay(slide); };
    $("m-heat").onclick = (e) => { state.mHeat = !state.mHeat; e.currentTarget.classList.toggle("active", state.mHeat); renderModalOverlay(slide); };
  }

  function renderAll() {
    const cohort = computeCohort();
    renderLegend(cohort);
    renderKpis(cohort);
    renderCharts(cohort);
    renderSlides(cohort);
  }

  // Global controls
  inpConf.addEventListener("input", () => {
    state.minConf = Number(inpConf.value);
    $("lbl-conf").textContent = "≥ " + state.minConf + "%";
    renderAll();
  });
  $("sel-filter").addEventListener("change", (e) => { state.filterMode = e.target.value; renderAll(); });
  $("inp-search").addEventListener("input", (e) => { state.search = e.target.value; renderAll(); });
  $("sel-sort").addEventListener("change", (e) => { state.sortKey = e.target.value; renderAll(); });
  $("btn-view-grid").addEventListener("click", () => {
    state.viewMode = "grid";
    $("btn-view-grid").classList.add("active");
    $("btn-view-table").classList.remove("active");
    renderSlides(computeCohort());
  });
  $("btn-view-table").addEventListener("click", () => {
    state.viewMode = "table";
    $("btn-view-table").classList.add("active");
    $("btn-view-grid").classList.remove("active");
    renderSlides(computeCohort());
  });

  // Modal Pan/Zoom
  const mStage = $("m-stage");
  mStage.addEventListener("wheel", (e) => {
    e.preventDefault();
    const r = mStage.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const f = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const nz = Math.max(0.05, Math.min(14, state.mZoom * f));
    const ratio = nz / state.mZoom;
    state.mPanX = mx - (mx - state.mPanX) * ratio;
    state.mPanY = my - (my - state.mPanY) * ratio;
    state.mZoom = nz;
    applyModalTransform();
  }, { passive: false });
  mStage.addEventListener("mousedown", (e) => { state.dragging = true; state.dsx = e.clientX; state.dsy = e.clientY; state.dox = state.mPanX; state.doy = state.mPanY; });
  window.addEventListener("mousemove", (e) => {
    if (!state.dragging) return;
    state.mPanX = state.dox + (e.clientX - state.dsx);
    state.mPanY = state.doy + (e.clientY - state.dsy);
    applyModalTransform();
  });
  window.addEventListener("mouseup", () => { state.dragging = false; });

  $("m-close").addEventListener("click", () => $("slide-modal").classList.remove("open"));
  $("slide-modal").addEventListener("click", (e) => { if (e.target === $("slide-modal")) $("slide-modal").classList.remove("open"); });

  // Theme, Print, Cohort Exports
  $("btn-theme").addEventListener("click", (e) => {
    const root = document.documentElement;
    const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", next);
    e.currentTarget.textContent = "Theme: " + (next === "dark" ? "Dark" : "Light");
  });
  $("btn-print").addEventListener("click", () => window.print());

  function dlFile(name, mime, content) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  $("btn-export-summary").addEventListener("click", () => {
    const cohort = computeCohort();
    const header = "slide_index,file_name,width,height,status,detection_count,mean_conf_pct,z_score,outlier,scan_ms\\n";
    const body = cohort.visibleSlides
      .map((s) => [s.idx, '"' + s.fileName.replace(/"/g, '""') + '"', s.width, s.height, s.status, s.count, s.meanConf.toFixed(2), s.zScore.toFixed(3), s.isOutlier, s.processingTimeMs].join(","))
      .join("\\n");
    dlFile("multislide_cohort_summary.csv", "text/csv", header + body);
  });

  $("btn-export-detailed").addEventListener("click", () => {
    const cohort = computeCohort();
    const header = "slide_name,det_id,class_id,class_name,confidence,center_x,center_y,width_px,height_px\\n";
    const rows = [];
    for (const s of cohort.visibleSlides) {
      for (const d of s.filteredDets) {
        rows.push(['"' + s.fileName.replace(/"/g, '""') + '"', d.index, d.classId, '"' + d.className.replace(/"/g, '""') + '"', d.confidence.toFixed(4), d.cx, d.cy, d.w, d.h].join(","));
      }
    }
    dlFile("multislide_filtered_detections.csv", "text/csv", header + rows.join("\\n"));
  });

  $("btn-export-json").addEventListener("click", () => {
    const cohort = computeCohort();
    dlFile(
      "multislide_filtered_cohort.json",
      "application/json",
      JSON.stringify({ minConfPct: state.minConf, totalDetections: cohort.totalDet, slides: cohort.visibleSlides.map(({ previewDataUrl: _p, byClass: _b, ...rest }) => rest) }, null, 2)
    );
  });

  renderAll();
})();
</script>
</body>
</html>`;
}
