import {
  ColorClusterAnalysisResult,
  ColorDeconvChannelSummary,
  ColorImageInfo,
  ColorObjectCountResponse,
  ColorRoiComparisonItem,
  DominantColor,
} from "./types";

export interface ColorHtmlReportInput {
  imageInfo: ColorImageInfo;
  originalUrl: string | null;
  displayUrl: string | null;
  stainType: string;
  colorSpace?: string;
  clusterCount: number;
  excludeBackground: boolean;
  clusterResult: ColorClusterAnalysisResult | null;
  colors: DominantColor[];
  clusterLabels?: Record<number, string>;
  deconvChannels: ColorDeconvChannelSummary[];
  objectResult: ColorObjectCountResponse | null;
  heatmapUrl: string | null;
  quantResults: { pixel_count: number; percentage: number } | null;
  roiComparisons?: ColorRoiComparisonItem[];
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
 * Generates a self-contained, offline-capable interactive HTML report
 * for Color Analysis (K-means clustering, Stain Deconvolution / H-Score,
 * Before/After comparison, live pixel eyedropper, and counted objects).
 */
export function buildColorHtmlReport(input: ColorHtmlReportInput): string {
  const {
    imageInfo,
    originalUrl,
    displayUrl,
    stainType,
    colorSpace,
    clusterCount,
    excludeBackground,
    clusterResult,
    colors,
    clusterLabels,
    deconvChannels,
    objectResult,
    heatmapUrl,
    quantResults,
    roiComparisons,
  } = input;

  const slideName =
    imageInfo.file_path.split("\\").pop()?.split("/").pop() || "Color_Slide";

  const payload = {
    generatedAt: new Date().toISOString(),
    slideName,
    filePath: imageInfo.file_path,
    width: imageInfo.width,
    height: imageInfo.height,
    originalWidth: imageInfo.original_width,
    originalHeight: imageInfo.original_height,
    format: imageInfo.format,
    isCalibrated: Boolean(imageInfo.is_calibrated && imageInfo.mpp_x > 0),
    mppX: imageInfo.mpp_x || 0,
    mppY: imageInfo.mpp_y || 0,
    originalUrl: originalUrl || imageInfo.preview_data_url,
    displayUrl: displayUrl || imageInfo.preview_data_url,
    contoursUrl: objectResult?.contours_overlay_url || "",
    heatmapUrl: heatmapUrl || "",
    stainType,
    colorSpace: colorSpace || "rgb",
    clusterCount,
    excludeBackground,
    clusterResult,
    colors,
    clusterLabels: clusterLabels || {},
    deconvChannels,
    objectResult,
    quantResults,
    roiComparisons: roiComparisons || [],
  };

  const serialized = escapeJsonForScriptTag(payload);

  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>TissueAI Color Analysis Report — ${slideName.replace(/[<>&"]/g, "")}</title>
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
  .shell { max-width: 1460px; margin: 0 auto; padding: 20px; display: flex; flex-direction: column; gap: 16px; }
  .panel { background: var(--bg-panel); border: 1px solid var(--border); border-radius: 16px; box-shadow: var(--shadow); padding: 16px; }
  .card { background: var(--bg-card); border: 1px solid var(--border); border-radius: 12px; padding: 12px; }
  .header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px; }
  .brand { display: flex; align-items: center; gap: 12px; }
  .logo-badge {
    width: 42px; height: 42px; border-radius: 12px;
    background: linear-gradient(135deg, rgba(167,139,250,0.28), rgba(50,213,232,0.22));
    border: 1px solid var(--border-strong); display: grid; place-items: center;
    font-weight: 800; color: var(--accent); font-size: 15px;
  }
  .title { margin: 0; font-size: 18px; font-weight: 700; }
  .subtitle { font-size: 12px; color: var(--text-3); margin-top: 2px; word-break: break-all; }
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

  .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
  .kpi-label { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-3); font-weight: 700; }
  .kpi-value { font-size: 22px; font-weight: 800; margin-top: 4px; font-variant-numeric: tabular-nums; }
  .kpi-sub { font-size: 11px; color: var(--text-3); margin-top: 2px; }

  .workspace-grid { display: grid; grid-template-columns: 1.6fr 1fr; gap: 16px; }
  @media (max-width: 1040px) { .workspace-grid { grid-template-columns: 1fr; } }

  .stage {
    position: relative; width: 100%; height: 490px; overflow: hidden;
    background: #04070e; border: 1px solid var(--border); border-radius: 12px;
    cursor: grab; user-select: none;
  }
  .stage:active { cursor: grabbing; }
  .stage-layer { position: absolute; top: 0; left: 0; transform-origin: 0 0; }
  .stage-layer img, .stage-layer svg { display: block; max-width: none; }
  .stage-layer .ov { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .split-clip { position: absolute; top: 0; left: 0; bottom: 0; overflow: hidden; pointer-events: none; border-right: 2px solid var(--accent); }
  .zoom-badge {
    position: absolute; bottom: 10px; right: 10px; padding: 4px 9px; border-radius: 7px;
    background: rgba(6,10,19,0.82); color: #eef4ff; font-size: 11px; font-family: monospace; pointer-events: none;
  }
  .pixel-badge {
    position: absolute; bottom: 10px; left: 10px; padding: 5px 10px; border-radius: 8px;
    background: rgba(6,10,19,0.86); color: #eef4ff; font-size: 11px; font-family: monospace;
    border: 1px solid var(--border); display: inline-flex; align-items: center; gap: 8px; pointer-events: none;
  }
  .swatch { width: 14px; height: 14px; border-radius: 4px; border: 1px solid rgba(255,255,255,0.3); display: inline-block; }

  .palette-bar { height: 14px; border-radius: 999px; overflow: hidden; display: flex; border: 1px solid var(--border); margin: 10px 0; }
  .cluster-chip {
    display: flex; align-items: center; gap: 8px; padding: 7px 10px; border-radius: 10px;
    background: var(--bg-card); border: 1px solid var(--border); cursor: pointer; transition: all .15s;
  }
  .cluster-chip:hover, .cluster-chip.active { border-color: var(--border-strong); background: rgba(50,213,232,0.12); }

  .charts-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(330px, 1fr)); gap: 14px; }
  .chart-title { font-size: 12.5px; font-weight: 700; margin: 0 0 10px; display: flex; justify-content: space-between; align-items: center; }
  .chart-title span { font-size: 10.5px; color: var(--text-3); font-weight: 500; }

  .deconv-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
  .deconv-card { background: var(--bg-card); border: 1px solid var(--border); border-radius: 12px; padding: 12px; cursor: pointer; transition: border-color .15s; }
  .deconv-card:hover, .deconv-card.active { border-color: var(--border-strong); }
  .deconv-img { width: 100%; height: 150px; object-fit: contain; background: #04070e; border-radius: 8px; border: 1px solid var(--border); margin-bottom: 8px; }
  .grade-bar { height: 8px; border-radius: 999px; overflow: hidden; display: flex; background: var(--bg-elev); margin: 6px 0; }

  .table-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { padding: 8px 10px; border-bottom: 1px solid var(--border); text-align: left; white-space: nowrap; }
  th { background: var(--bg-card); color: var(--text-3); font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.04em; cursor: pointer; }
  tr.obj-row { cursor: pointer; transition: background .12s; }
  tr.obj-row:hover { background: rgba(50,213,232,0.08); }
  tr.obj-row.selected { background: rgba(50,213,232,0.16); }
  .thumb-cv { width: 40px; height: 40px; border-radius: 7px; border: 1px solid var(--border); background: #070c18; display: block; }
  .input, select.input {
    background: var(--bg-card); color: var(--text-1); border: 1px solid var(--border);
    border-radius: 8px; padding: 6px 10px; font-size: 12px; outline: none;
  }

  @media print {
    body { background: #ffffff !important; color: #0f172a !important; }
    .no-print { display: none !important; }
    .panel, .card, .deconv-card { box-shadow: none !important; border-color: #cbd5e1 !important; background: #ffffff !important; break-inside: avoid; }
  }
</style>
</head>
<body>
<div class="shell">
  <!-- Header -->
  <section class="panel">
    <div class="header">
      <div class="brand">
        <div class="logo-badge">CA</div>
        <div>
          <h1 class="title" id="hdr-title">TissueAI Color &amp; Stain Analysis Report</h1>
          <div class="subtitle" id="hdr-sub"></div>
        </div>
      </div>
      <div class="actions no-print">
        <button class="btn" id="btn-theme">Theme: Dark</button>
        <button class="btn" id="btn-csv-colors">Clusters CSV</button>
        <button class="btn" id="btn-csv-deconv">Stain Deconv CSV</button>
        <button class="btn" id="btn-csv-objects">Objects CSV</button>
        <button class="btn" id="btn-json">Export JSON</button>
        <button class="btn primary" id="btn-print">Print / Save PDF</button>
      </div>
    </div>
    <div class="meta-pills" id="meta-pills"></div>
  </section>

  <!-- KPI Cards -->
  <section class="kpi-grid" id="kpi-grid"></section>

  <!-- Interactive Viewport + Palette Inspector -->
  <section class="workspace-grid">
    <div class="panel">
      <div class="header" style="margin-bottom:10px;">
        <div style="font-size:13px;font-weight:700;">Interactive Color &amp; Stain Viewport</div>
        <div class="actions no-print">
          <button class="btn active" id="v-processed">Processed</button>
          <button class="btn" id="v-original">Original</button>
          <button class="btn" id="v-split">Before / After Split</button>
          <button class="btn" id="v-contours">Contours</button>
          <button class="btn" id="v-heat">Heatmap</button>
          <button class="btn" id="v-fit">Fit</button>
        </div>
      </div>

      <div id="split-ctrl" class="no-print" style="display:none;margin-bottom:8px;align-items:center;gap:10px;font-size:11px;color:var(--text-3);">
        <span>Original</span>
        <input type="range" id="inp-split" min="0" max="100" value="50" style="flex:1;accent-color:var(--accent);" />
        <span>Processed (<b id="lbl-split">50%</b>)</span>
      </div>

      <div class="stage" id="stage">
        <div class="stage-layer" id="stage-layer">
          <img id="img-base" alt="Slide" />
          <div class="split-clip" id="split-clip" style="display:none;">
            <img id="img-orig-split" alt="Original" />
          </div>
          <img id="img-contours" class="ov" style="display:none;" alt="" />
          <img id="img-heat" class="ov" style="display:none;opacity:0.75;" alt="" />
          <svg id="obj-svg" class="ov"></svg>
        </div>
        <div class="pixel-badge" id="pixel-badge">Hover slide to inspect RGB / HEX</div>
        <div class="zoom-badge" id="zoom-badge">100%</div>
      </div>
    </div>

    <div class="panel" style="display:flex;flex-direction:column;gap:10px;">
      <div style="font-size:13px;font-weight:700;">Dominant Color Clusters</div>
      <div class="palette-bar" id="palette-bar"></div>
      <div id="cluster-list" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;"></div>
      <div class="card" id="cluster-detail" style="margin-top:auto;font-size:12px;color:var(--text-3);">
        Click any color cluster above to filter counted objects and inspect cluster coverage.
      </div>
    </div>
  </section>

  <!-- Stain Deconvolution Channels -->
  <section class="panel" id="deconv-section" style="display:none;">
    <div class="header" style="margin-bottom:10px;">
      <div>
        <div style="font-size:13.5px;font-weight:700;">Stain Deconvolution &amp; H-Score Grading</div>
        <div style="font-size:11px;color:var(--text-3);">Click any stain channel card to load it directly into the main Pan/Zoom viewport</div>
      </div>
    </div>
    <div class="deconv-grid" id="deconv-grid"></div>
  </section>

  <!-- Analytics Charts -->
  <section class="charts-grid">
    <div class="panel">
      <h3 class="chart-title">Cluster Coverage Distribution <span>Active tissue vs total slide</span></h3>
      <div id="chart-clusters"></div>
    </div>
    <div class="panel">
      <h3 class="chart-title">Stain Intensity Grading (1+ / 2+ / 3+) <span>Deconvolution channels</span></h3>
      <div id="chart-hscore"></div>
    </div>
    <div class="panel">
      <h3 class="chart-title">Counted Object Area Distribution <span>Filtered objects</span></h3>
      <div id="chart-areas"></div>
    </div>
  </section>

  <!-- Counted Objects Table -->
  <section class="panel" id="objects-section" style="display:none;">
    <div class="header" style="margin-bottom:10px;">
      <div style="font-size:13.5px;font-weight:700;">Counted Color Objects <span id="obj-count-lbl" style="color:var(--accent);"></span></div>
      <div class="actions no-print">
        <input type="text" class="input" id="inp-obj-search" placeholder="Search #ID..." style="width:140px;" />
        <select class="input" id="sel-obj-sort">
          <option value="area:desc">Area (Large → Small)</option>
          <option value="area:asc">Area (Small → Large)</option>
          <option value="circ:desc">Circularity (High → Low)</option>
          <option value="id:asc">#ID (Ascending)</option>
        </select>
      </div>
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Crop</th>
            <th>#ID</th>
            <th>Cluster</th>
            <th>Area (px²)</th>
            <th>Physical Area</th>
            <th>Perimeter</th>
            <th>Circularity</th>
            <th>Centroid (X, Y)</th>
          </tr>
        </thead>
        <tbody id="obj-tbody"></tbody>
      </table>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;font-size:12px;color:var(--text-3);" id="obj-pag"></div>
  </section>
</div>

<script>
(() => {
  const REPORT_DATA = ${serialized};
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  const state = {
    viewMode: "processed", // "processed" | "original" | "split" | "channel"
    activeChannelIdx: -1,
    showContours: Boolean(REPORT_DATA.contoursUrl),
    showHeat: false,
    splitPct: 50,
    zoom: 1,
    panX: 0,
    panY: 0,
    dragging: false,
    dsx: 0, dsy: 0, dox: 0, doy: 0,
    selectedCluster: null,
    selectedObjId: null,
    objSearch: "",
    objSort: "area:desc",
    objPage: 1,
    objPageSize: 25,
  };

  $("hdr-title").textContent = "TissueAI Color & Stain Analysis — " + REPORT_DATA.slideName;
  $("hdr-sub").textContent = REPORT_DATA.filePath + " • Generated " + new Date(REPORT_DATA.generatedAt).toLocaleString();

  const pills = [
    ["Dimensions", REPORT_DATA.width + "×" + REPORT_DATA.height + " px (" + REPORT_DATA.format + ")"],
    ["Calibration", REPORT_DATA.isCalibrated ? REPORT_DATA.mppX.toFixed(3) + " µm/px" : "Uncalibrated (px)"],
    ["Stain Model", REPORT_DATA.stainType],
    ["K-Means", REPORT_DATA.clusterCount + " clusters" + (REPORT_DATA.excludeBackground ? " (BG excluded)" : "")],
    ...(REPORT_DATA.clusterResult?.roi_applied ? [["ROI", "Elliptical ROI Applied"]] : []),
  ];
  $("meta-pills").innerHTML = pills.map(([k, v]) => '<div class="pill">' + esc(k) + ": <b>" + esc(v) + "</b></div>").join("");

  // Hidden offscreen canvas for live RGB/HEX eyedropper + object thumbnails
  const samplerImg = new Image();
  const samplerCanvas = document.createElement("canvas");
  let samplerReady = false;
  samplerImg.onload = () => {
    samplerCanvas.width = samplerImg.naturalWidth;
    samplerCanvas.height = samplerImg.naturalHeight;
    const sctx = samplerCanvas.getContext("2d", { willReadFrequently: true });
    if (sctx) { sctx.drawImage(samplerImg, 0, 0); samplerReady = true; }
    renderAll();
  };
  samplerImg.src = REPORT_DATA.displayUrl || REPORT_DATA.originalUrl || "";

  function renderKpis() {
    const cr = REPORT_DATA.clusterResult;
    const dc = REPORT_DATA.deconvChannels || [];
    const oc = REPORT_DATA.objectResult;
    const primaryDeconv = dc.length ? dc.reduce((a, b) => (b.h_score > a.h_score ? b : a), dc[0]) : null;
    const cards = [
      ["Tissue Coverage", cr ? cr.tissue_coverage_pct.toFixed(1) + "%" : "—", cr ? cr.active_pixel_count.toLocaleString() + " active px" : "Run clustering", "var(--accent)"],
      ["Dominant Clusters", String((REPORT_DATA.colors || []).length), (REPORT_DATA.colors?.[0]?.hex || "—") + " primary", "var(--amber)"],
      ["Peak H-Score", primaryDeconv ? primaryDeconv.h_score.toFixed(1) : "—", primaryDeconv ? primaryDeconv.channel_name + " (0–300)" : "No deconvolution", "var(--emerald)"],
      ["Counted Objects", oc ? String(oc.objects.length) : "0", oc ? "Mean circ: " + oc.mean_circularity.toFixed(3) : "No object count", "var(--accent)"],
      ["Mean Object Area", oc ? Math.round(oc.mean_area_px) + " px²" : "—", oc ? "Total: " + Math.round(oc.total_area_px).toLocaleString() + " px²" : "", "var(--text-1)"],
      ["Mask Quantification", REPORT_DATA.quantResults ? REPORT_DATA.quantResults.percentage.toFixed(2) + "%" : "—", REPORT_DATA.quantResults ? REPORT_DATA.quantResults.pixel_count.toLocaleString() + " px" : "No active mask", "var(--emerald)"],
    ];
    $("kpi-grid").innerHTML = cards
      .map(([lbl, val, sub, clr]) => '<div class="panel" style="padding:14px;"><div class="kpi-label">' + esc(lbl) + '</div><div class="kpi-value" style="color:' + clr + ';">' + esc(val) + '</div><div class="kpi-sub">' + esc(sub) + "</div></div>")
      .join("");
  }

  function renderClusters() {
    const cols = REPORT_DATA.colors || [];
    $("palette-bar").innerHTML = cols.map((c) => '<div style="width:' + c.percentage.toFixed(2) + "%;background:" + c.hex + ';" title="' + c.hex + " (" + c.percentage.toFixed(1) + '%)"></div>').join("");
    $("cluster-list").innerHTML = cols.length
      ? cols
          .map((c) => {
            const act = state.selectedCluster === c.cluster_index;
            return (
              '<div class="cluster-chip ' + (act ? "active" : "") + '" data-ci="' + c.cluster_index + '">' +
              '<span class="swatch" style="width:22px;height:22px;background:' + c.hex + ';"></span>' +
              '<div style="min-width:0;flex:1;"><div style="font-size:11.5px;font-weight:700;font-family:monospace;">C' + (c.cluster_index + 1) + " • " + c.hex + "</div>" +
              '<div style="font-size:10.5px;color:var(--text-3);font-family:monospace;">' + c.percentage.toFixed(1) + "% (" + c.pixel_count.toLocaleString() + " px)</div></div></div>"
            );
          })
          .join("")
      : '<div style="font-size:12px;color:var(--text-3);">No clusters extracted.</div>';

    $("cluster-list").querySelectorAll(".cluster-chip").forEach((el) => {
      el.addEventListener("click", () => {
        const ci = Number(el.getAttribute("data-ci"));
        state.selectedCluster = state.selectedCluster === ci ? null : ci;
        state.objPage = 1;
        renderAll();
      });
    });

    if (state.selectedCluster !== null) {
      const c = cols.find((x) => x.cluster_index === state.selectedCluster);
      if (c) {
        $("cluster-detail").innerHTML =
          '<div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;"><span class="swatch" style="background:' + c.hex + ';"></span><b>Cluster C' + (c.cluster_index + 1) + " (" + c.hex + ")</b></div>" +
          '<div style="font-family:monospace;font-size:11.5px;">RGB(' + c.r + ", " + c.g + ", " + c.b + ") • Tissue: " + c.percentage.toFixed(2) + "% • Total Slide: " + c.total_image_pct.toFixed(2) + "%</div>";
      }
    } else {
      $("cluster-detail").textContent = "Click any color cluster above to filter counted objects and inspect cluster coverage.";
    }
  }

  function renderDeconv() {
    const dc = REPORT_DATA.deconvChannels || [];
    if (!dc.length) { $("deconv-section").style.display = "none"; return; }
    $("deconv-section").style.display = "block";
    $("deconv-grid").innerHTML = dc
      .map((ch, idx) => {
        const act = state.viewMode === "channel" && state.activeChannelIdx === idx;
        return (
          '<div class="deconv-card ' + (act ? "active" : "") + '" data-ch="' + idx + '">' +
          '<img class="deconv-img" src="' + ch.image_data_url + '" alt="' + esc(ch.channel_name) + '"/>' +
          '<div style="display:flex;justify-content:space-between;align-items:center;"><strong style="font-size:12.5px;">' + esc(ch.channel_name) + '</strong><span style="font-family:monospace;font-size:11px;color:var(--accent);">H-Score: ' + ch.h_score.toFixed(1) + "</span></div>" +
          '<div class="grade-bar"><div style="width:' + ch.weak_pct + '%;background:#f5b942;" title="Weak 1+"></div><div style="width:' + ch.moderate_pct + '%;background:#fb923c;" title="Moderate 2+"></div><div style="width:' + ch.strong_pct + '%;background:#f16b75;" title="Strong 3+"></div></div>' +
          '<div style="display:flex;justify-content:space-between;font-size:10.5px;color:var(--text-3);font-family:monospace;">' +
          "<span>Mean OD: " + ch.mean_od.toFixed(3) + "</span><span>Pos: " + ch.positive_area_pct.toFixed(1) + "%</span></div></div>"
        );
      })
      .join("");
    $("deconv-grid").querySelectorAll(".deconv-card").forEach((el) => {
      el.addEventListener("click", () => {
        state.viewMode = "channel";
        state.activeChannelIdx = Number(el.getAttribute("data-ch"));
        syncViewportMedia();
        renderDeconv();
      });
    });
  }

  function renderCharts() {
    const cols = REPORT_DATA.colors || [];
    $("chart-clusters").innerHTML = cols.length
      ? cols
          .map((c) => '<div style="margin-bottom:8px;"><div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:3px;"><span><span class="swatch" style="width:10px;height:10px;background:' + c.hex + ';vertical-align:middle;margin-right:6px;"></span>C' + (c.cluster_index + 1) + " " + c.hex + '</span><span style="font-family:monospace;color:var(--text-3);">' + c.percentage.toFixed(1) + '%</span></div><div style="height:8px;border-radius:999px;background:var(--bg-elev);overflow:hidden;"><div style="height:100%;width:' + c.percentage.toFixed(1) + "%;background:" + c.hex + ';"></div></div></div>')
          .join("")
      : '<div style="font-size:12px;color:var(--text-3);">No cluster data.</div>';

    const dc = REPORT_DATA.deconvChannels || [];
    $("chart-hscore").innerHTML = dc.length
      ? dc
          .map((ch) =>
            '<div style="margin-bottom:10px;"><div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:3px;"><b>' + esc(ch.channel_name) + '</b><span style="font-family:monospace;color:var(--accent);">H=' + ch.h_score.toFixed(1) + "</span></div>" +
            '<div class="grade-bar" style="height:10px;"><div style="width:' + ch.weak_pct + '%;background:#f5b942;"></div><div style="width:' + ch.moderate_pct + '%;background:#fb923c;"></div><div style="width:' + ch.strong_pct + '%;background:#f16b75;"></div></div>' +
            '<div style="font-size:10px;color:var(--text-3);font-family:monospace;">1+: ' + ch.weak_pct.toFixed(1) + "% • 2+: " + ch.moderate_pct.toFixed(1) + "% • 3+: " + ch.strong_pct.toFixed(1) + "%</div></div>"
          )
          .join("")
      : '<div style="font-size:12px;color:var(--text-3);">Run Stain Deconvolution to populate H-Score chart.</div>';

    const objs = getFilteredObjects();
    if (!objs.length) {
      $("chart-areas").innerHTML = '<div style="font-size:12px;color:var(--text-3);">No counted objects available.</div>';
    } else {
      const areas = objs.map((o) => o.area_px);
      const minA = Math.min(...areas), maxA = Math.max(minA + 1, ...areas);
      const bins = new Array(8).fill(0);
      for (const a of areas) {
        const b = Math.min(7, Math.floor(((a - minA) / (maxA - minA)) * 8));
        bins[b]++;
      }
      const peak = Math.max(1, ...bins);
      $("chart-areas").innerHTML =
        '<svg viewBox="0 0 320 170" style="width:100%;height:175px;">' +
        bins
          .map((v, i) => {
            const h = (v / peak) * 120;
            const x = 16 + i * 36;
            const y = 142 - h;
            return '<rect x="' + x + '" y="' + y + '" width="28" height="' + h + '" rx="4" fill="#20c997" fill-opacity="0.82"><title>' + v + " objects</title></rect>" +
              (v > 0 ? '<text x="' + (x + 14) + '" y="' + Math.max(12, y - 4) + '" text-anchor="middle" fill="#eef4ff" font-size="9" font-family="monospace">' + v + "</text>" : "");
          })
          .join("") +
        '<text x="160" y="162" text-anchor="middle" fill="#7f91ad" font-size="9">' + Math.round(minA) + " px² → " + Math.round(maxA) + " px²</text></svg>";
    }
  }

  function getFilteredObjects() {
    const all = REPORT_DATA.objectResult?.objects || [];
    const q = state.objSearch.trim().toLowerCase();
    const list = all.filter((o) => {
      if (state.selectedCluster !== null && o.cluster_index !== state.selectedCluster) return false;
      if (q && !("#" + o.id).includes(q) && !String(o.id).includes(q)) return false;
      return true;
    });
    const [k, d] = state.objSort.split(":");
    const mult = d === "asc" ? 1 : -1;
    list.sort((a, b) => {
      if (k === "circ") return (a.circularity - b.circularity) * mult;
      if (k === "id") return (a.id - b.id) * mult;
      return (a.area_px - b.area_px) * mult;
    });
    return list;
  }

  const thumbObs = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      const cv = en.target;
      const oid = Number(cv.getAttribute("data-oid"));
      const obj = (REPORT_DATA.objectResult?.objects || []).find((x) => x.id === oid);
      if (obj && samplerReady) {
        const ctx = cv.getContext("2d");
        const sx = samplerCanvas.width / Math.max(1, REPORT_DATA.width);
        const sy = samplerCanvas.height / Math.max(1, REPORT_DATA.height);
        const pad = 6;
        const x0 = Math.max(0, (obj.bbox_x - pad) * sx);
        const y0 = Math.max(0, (obj.bbox_y - pad) * sy);
        const sw = Math.min(samplerCanvas.width - x0, (obj.bbox_w + pad * 2) * sx);
        const sh = Math.min(samplerCanvas.height - y0, (obj.bbox_h + pad * 2) * sy);
        if (sw > 1 && sh > 1 && ctx) {
          ctx.clearRect(0, 0, 40, 40);
          ctx.drawImage(samplerCanvas, x0, y0, sw, sh, 0, 0, 40, 40);
        }
      }
      thumbObs.unobserve(cv);
    }
  }, { rootMargin: "100px" });

  function renderObjectsTable() {
    const objs = getFilteredObjects();
    if (!(REPORT_DATA.objectResult?.objects || []).length) { $("objects-section").style.display = "none"; return; }
    $("objects-section").style.display = "block";
    $("obj-count-lbl").textContent = "(" + objs.length + " visible)";
    const totalPages = Math.max(1, Math.ceil(objs.length / state.objPageSize));
    if (state.objPage > totalPages) state.objPage = totalPages;
    const start = (state.objPage - 1) * state.objPageSize;
    const slice = objs.slice(start, start + state.objPageSize);
    const cols = REPORT_DATA.colors || [];

    $("obj-tbody").innerHTML = slice
      .map((o) => {
        const cl = cols.find((c) => c.cluster_index === o.cluster_index);
        const hex = cl?.hex || "#32d5e8";
        return (
          '<tr class="obj-row ' + (state.selectedObjId === o.id ? "selected" : "") + '" data-oid="' + o.id + '">' +
          '<td><canvas class="thumb-cv" width="40" height="40" data-oid="' + o.id + '"></canvas></td>' +
          '<td style="font-family:monospace;font-weight:700;">#' + o.id + "</td>" +
          '<td><span class="swatch" style="width:11px;height:11px;background:' + hex + ';vertical-align:middle;margin-right:6px;"></span>C' + (o.cluster_index + 1) + "</td>" +
          '<td style="font-family:monospace;">' + Math.round(o.area_px) + " px²</td>" +
          '<td style="font-family:monospace;">' + (o.area_um2 != null ? o.area_um2.toFixed(1) + " µm²" : "—") + "</td>" +
          '<td style="font-family:monospace;">' + o.perimeter_px.toFixed(1) + " px</td>" +
          '<td style="font-family:monospace;">' + o.circularity.toFixed(3) + "</td>" +
          '<td style="font-family:monospace;color:var(--text-3);">(' + Math.round(o.centroid_x) + ", " + Math.round(o.centroid_y) + ")</td></tr>"
        );
      })
      .join("");

    $("obj-tbody").querySelectorAll(".thumb-cv").forEach((cv) => thumbObs.observe(cv));
    $("obj-tbody").querySelectorAll(".obj-row").forEach((tr) => {
      tr.addEventListener("click", () => {
        state.selectedObjId = Number(tr.getAttribute("data-oid"));
        const obj = objs.find((x) => x.id === state.selectedObjId);
        if (obj) zoomToObject(obj);
        renderObjectsTable();
        renderObjOverlay();
      });
    });

    $("obj-pag").innerHTML =
      "<div>Showing " + (objs.length ? start + 1 : 0) + "–" + Math.min(objs.length, start + slice.length) + " of " + objs.length + "</div>" +
      '<div style="display:flex;gap:6px;"><button class="btn" id="op-prev">← Prev</button><span>Page ' + state.objPage + "/" + totalPages + '</span><button class="btn" id="op-next">Next →</button></div>';
    $("op-prev").onclick = () => { if (state.objPage > 1) { state.objPage--; renderObjectsTable(); } };
    $("op-next").onclick = () => { if (state.objPage < totalPages) { state.objPage++; renderObjectsTable(); } };
  }

  function applyTransform() {
    $("stage-layer").style.transform = "translate(" + state.panX + "px, " + state.panY + "px) scale(" + state.zoom + ")";
    $("zoom-badge").textContent = Math.round(state.zoom * 100) + "%";
  }

  function fitViewport() {
    const st = $("stage"), img = $("img-base");
    const sw = st.clientWidth || 720, sh = st.clientHeight || 490;
    const iw = img.naturalWidth || REPORT_DATA.width || 1, ih = img.naturalHeight || REPORT_DATA.height || 1;
    state.zoom = Math.min(sw / iw, sh / ih) * 0.95;
    state.panX = (sw - iw * state.zoom) / 2;
    state.panY = (sh - ih * state.zoom) / 2;
    applyTransform();
  }

  function zoomToObject(obj) {
    const st = $("stage"), img = $("img-base");
    const sw = st.clientWidth || 720, sh = st.clientHeight || 490;
    const sx = (img.naturalWidth || REPORT_DATA.width) / Math.max(1, REPORT_DATA.width);
    const sy = (img.naturalHeight || REPORT_DATA.height) / Math.max(1, REPORT_DATA.height);
    state.zoom = Math.min(6, Math.max(1.5, Math.min(sw / Math.max(40, obj.bbox_w * sx * 4), sh / Math.max(40, obj.bbox_h * sy * 4))));
    state.panX = sw / 2 - obj.centroid_x * sx * state.zoom;
    state.panY = sh / 2 - obj.centroid_y * sy * state.zoom;
    applyTransform();
  }

  function renderObjOverlay() {
    const img = $("img-base");
    const iw = img.naturalWidth || REPORT_DATA.width || 1;
    const ih = img.naturalHeight || REPORT_DATA.height || 1;
    const svg = $("obj-svg");
    svg.setAttribute("viewBox", "0 0 " + iw + " " + ih);
    const objs = getFilteredObjects();
    const sx = iw / Math.max(1, REPORT_DATA.width);
    const sy = ih / Math.max(1, REPORT_DATA.height);
    svg.innerHTML = state.selectedObjId
      ? objs
          .filter((o) => o.id === state.selectedObjId)
          .map((o) => '<rect x="' + o.bbox_x * sx + '" y="' + o.bbox_y * sy + '" width="' + o.bbox_w * sx + '" height="' + o.bbox_h * sy + '" fill="#32d5e8" fill-opacity="0.22" stroke="#32d5e8" stroke-width="3"></rect>')
          .join("")
      : "";
  }

  function syncViewportMedia() {
    const base = $("img-base");
    const origSplit = $("img-orig-split");
    const splitClip = $("split-clip");
    const splitCtrl = $("split-ctrl");

    ["v-processed", "v-original", "v-split"].forEach((id) => $(id).classList.remove("active"));
    if (state.viewMode === "original") {
      $("v-original").classList.add("active");
      base.src = REPORT_DATA.originalUrl;
      splitClip.style.display = "none";
      splitCtrl.style.display = "none";
    } else if (state.viewMode === "split") {
      $("v-split").classList.add("active");
      base.src = REPORT_DATA.displayUrl;
      origSplit.src = REPORT_DATA.originalUrl;
      splitClip.style.display = "block";
      splitCtrl.style.display = "flex";
      const iw = base.naturalWidth || REPORT_DATA.width || 1;
      splitClip.style.width = ((state.splitPct / 100) * iw) + "px";
    } else if (state.viewMode === "channel" && state.activeChannelIdx >= 0 && REPORT_DATA.deconvChannels[state.activeChannelIdx]) {
      base.src = REPORT_DATA.deconvChannels[state.activeChannelIdx].image_data_url;
      splitClip.style.display = "none";
      splitCtrl.style.display = "none";
    } else {
      $("v-processed").classList.add("active");
      base.src = REPORT_DATA.displayUrl;
      splitClip.style.display = "none";
      splitCtrl.style.display = "none";
    }

    const ic = $("img-contours");
    if (state.showContours && REPORT_DATA.contoursUrl) { ic.src = REPORT_DATA.contoursUrl; ic.style.display = "block"; }
    else ic.style.display = "none";

    const ih = $("img-heat");
    if (state.showHeat && REPORT_DATA.heatmapUrl) { ih.src = REPORT_DATA.heatmapUrl; ih.style.display = "block"; }
    else ih.style.display = "none";
  }

  function renderAll() {
    renderKpis();
    renderClusters();
    renderDeconv();
    renderCharts();
    renderObjectsTable();
    renderObjOverlay();
  }

  // Viewport events + live pixel sampler
  const stage = $("stage");
  $("v-processed").onclick = () => { state.viewMode = "processed"; syncViewportMedia(); renderDeconv(); };
  $("v-original").onclick = () => { state.viewMode = "original"; syncViewportMedia(); renderDeconv(); };
  $("v-split").onclick = () => { state.viewMode = "split"; syncViewportMedia(); renderDeconv(); };
  $("v-contours").onclick = (e) => { state.showContours = !state.showContours; e.currentTarget.classList.toggle("active", state.showContours); syncViewportMedia(); };
  $("v-heat").onclick = (e) => { state.showHeat = !state.showHeat; e.currentTarget.classList.toggle("active", state.showHeat); syncViewportMedia(); };
  $("v-fit").onclick = fitViewport;
  $("inp-split").oninput = (e) => {
    state.splitPct = Number(e.target.value);
    $("lbl-split").textContent = state.splitPct + "%";
    syncViewportMedia();
  };

  stage.addEventListener("wheel", (e) => {
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const f = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const nz = Math.max(0.05, Math.min(14, state.zoom * f));
    const ratio = nz / state.zoom;
    state.panX = mx - (mx - state.panX) * ratio;
    state.panY = my - (my - state.panY) * ratio;
    state.zoom = nz;
    applyTransform();
  }, { passive: false });

  stage.addEventListener("mousedown", (e) => { state.dragging = true; state.dsx = e.clientX; state.dsy = e.clientY; state.dox = state.panX; state.doy = state.panY; });
  window.addEventListener("mousemove", (e) => {
    if (state.dragging) {
      state.panX = state.dox + (e.clientX - state.dsx);
      state.panY = state.doy + (e.clientY - state.dsy);
      applyTransform();
    }
    if (samplerReady && e.target === stage) {
      const r = stage.getBoundingClientRect();
      const ix = Math.floor((e.clientX - r.left - state.panX) / state.zoom);
      const iy = Math.floor((e.clientY - r.top - state.panY) / state.zoom);
      if (ix >= 0 && iy >= 0 && ix < samplerCanvas.width && iy < samplerCanvas.height) {
        const px = samplerCanvas.getContext("2d").getImageData(ix, iy, 1, 1).data;
        const hex = "#" + [px[0], px[1], px[2]].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase();
        $("pixel-badge").innerHTML = '<span class="swatch" style="background:' + hex + ';"></span>(' + ix + ", " + iy + ") " + hex + " RGB(" + px[0] + "," + px[1] + "," + px[2] + ")";
      }
    }
  });
  window.addEventListener("mouseup", () => { state.dragging = false; });

  $("inp-obj-search").oninput = (e) => { state.objSearch = e.target.value; state.objPage = 1; renderObjectsTable(); };
  $("sel-obj-sort").onchange = (e) => { state.objSort = e.target.value; state.objPage = 1; renderObjectsTable(); };

  $("btn-theme").onclick = (e) => {
    const root = document.documentElement;
    const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", next);
    e.currentTarget.textContent = "Theme: " + (next === "dark" ? "Dark" : "Light");
  };
  $("btn-print").onclick = () => window.print();

  function dl(name, mime, text) {
    const b = new Blob([text], { type: mime });
    const u = URL.createObjectURL(b);
    const a = document.createElement("a"); a.href = u; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  }
  $("btn-csv-colors").onclick = () => {
    const h = "cluster,hex,r,g,b,tissue_pct,total_slide_pct,pixel_count\\n";
    const rows = (REPORT_DATA.colors || []).map((c) => [c.cluster_index + 1, c.hex, c.r, c.g, c.b, c.percentage.toFixed(2), c.total_image_pct.toFixed(2), c.pixel_count].join(",")).join("\\n");
    dl("color_clusters.csv", "text/csv", h + rows);
  };
  $("btn-csv-deconv").onclick = () => {
    const h = "channel,mean_od,max_od,positive_pct,weak_pct,moderate_pct,strong_pct,h_score\\n";
    const rows = (REPORT_DATA.deconvChannels || []).map((c) => ['"' + c.channel_name + '"', c.mean_od.toFixed(4), c.max_od.toFixed(4), c.positive_area_pct.toFixed(2), c.weak_pct.toFixed(2), c.moderate_pct.toFixed(2), c.strong_pct.toFixed(2), c.h_score.toFixed(2)].join(",")).join("\\n");
    dl("stain_deconvolution.csv", "text/csv", h + rows);
  };
  $("btn-csv-objects").onclick = () => {
    const h = "id,cluster,area_px,area_um2,perimeter_px,circularity,centroid_x,centroid_y\\n";
    const rows = getFilteredObjects().map((o) => [o.id, o.cluster_index + 1, o.area_px.toFixed(1), o.area_um2 ?? "", o.perimeter_px.toFixed(1), o.circularity.toFixed(4), o.centroid_x.toFixed(1), o.centroid_y.toFixed(1)].join(",")).join("\\n");
    dl("color_objects.csv", "text/csv", h + rows);
  };
  $("btn-json").onclick = () => dl("color_analysis_report.json", "application/json", JSON.stringify(REPORT_DATA, null, 2));

  $("img-base").onload = () => { if (state.zoom === 1 && state.panX === 0 && state.panY === 0) fitViewport(); syncViewportMedia(); };
  $("v-contours").classList.toggle("active", state.showContours);
  syncViewportMedia();
  renderAll();
})();
</script>
</body>
</html>`;
}
