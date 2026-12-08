import { BASE_REPORT_CSS, REPORT_BOOTSTRAP_JS, escapeHtmlText, escapeJsonForScriptTag } from "../../../lib/htmlReportShared";
import { LandmarkPair, RegistrationFullResponse } from "../../../types/registration";
import { ColocFullResponse, DirectionalityFullResponse, SpatialImageInfo } from "../../../types/spatial-analysis";

export interface SpatialHtmlReportInput {
  activeTab: "colocalization" | "directionality" | "registration";
  ch1Name?: string;
  ch2Name?: string;
  ch1Info?: SpatialImageInfo | null;
  ch2Info?: SpatialImageInfo | null;
  colocResp: ColocFullResponse | null;
  dirName?: string;
  dirInfo?: SpatialImageInfo | null;
  dirResp: DirectionalityFullResponse | null;
  fixedName?: string;
  movingName?: string;
  fixedInfo?: SpatialImageInfo | null;
  movingInfo?: SpatialImageInfo | null;
  regModel: string;
  landmarks: LandmarkPair[];
  regResp: RegistrationFullResponse | null;
}

export function buildSpatialHtmlReport(input: SpatialHtmlReportInput): string {
  const payload = {
    generatedAt: new Date().toLocaleString(),
    activeTab: input.activeTab,
    coloc: input.colocResp
      ? {
          ch1Name: input.ch1Name || "Channel 1",
          ch2Name: input.ch2Name || "Channel 2",
          ch1Preview: input.ch1Info?.preview_base64 || "",
          ch2Preview: input.ch2Info?.preview_base64 || "",
          width: input.colocResp.width,
          height: input.colocResp.height,
          overlayUrl: input.colocResp.overlay_base64,
          pdmUrl: input.colocResp.pdm_base64,
          cyto: input.colocResp.cytofluorogram,
          cytoBins: input.colocResp.cyto_bins,
          result: input.colocResp.result,
        }
      : null,
    dir: input.dirResp
      ? {
          name: input.dirName || "Fiber Specimen",
          sourcePreview: input.dirInfo?.preview_base64 || "",
          width: input.dirResp.width,
          height: input.dirResp.height,
          overlayUrl: input.dirResp.overlay_base64,
          result: input.dirResp.result,
        }
      : null,
    reg: input.regResp
      ? {
          fixedName: input.fixedName || "Fixed Reference",
          movingName: input.movingName || "Moving Slide",
          model: input.regModel,
          fixedPreview: input.fixedInfo?.preview_base64 || "",
          movingPreview: input.movingInfo?.preview_base64 || "",
          alignedUrl: input.regResp.aligned_base64,
          checkerUrl: input.regResp.checkerboard_base64,
          diffUrl: input.regResp.difference_base64,
          anaglyphUrl: input.regResp.anaglyph_base64,
          width: input.regResp.fixed_width,
          height: input.regResp.fixed_height,
          metrics: input.regResp.metrics,
          decomposition: input.regResp.decomposition,
          transform: input.regResp.transform,
          residuals: input.regResp.residuals,
          landmarks: input.landmarks,
        }
      : null,
  };

  const json = escapeJsonForScriptTag(payload);
  const titleLabel =
    input.activeTab === "colocalization"
      ? "Colocalization"
      : input.activeTab === "directionality"
      ? "Fiber Directionality"
      : "Image Registration";

  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>TissueAI Spatial Analysis Report — ${escapeHtmlText(titleLabel)}</title>
<style>
${BASE_REPORT_CSS}
.grid-2 { display: grid; grid-template-columns: 1.35fr 1fr; gap: 16px; }
@media (max-width: 1080px) { .grid-2 { grid-template-columns: 1fr; } }
.compare-box {
  position: relative; height: 430px; background: #04070d; border-radius: 12px;
  border: 1px solid var(--border); overflow: hidden; display: flex; align-items: center; justify-content: center;
}
[data-theme="light"] .compare-box { background: #dbe3ef; }
.compare-box img { max-width: 100%; max-height: 100%; object-fit: contain; display: block; }
.curtain-wrap { position: relative; max-width: 100%; max-height: 100%; display: inline-flex; overflow: hidden; border-radius: 8px; }
.curtain-top { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
.curtain-divider { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--accent); box-shadow: 0 0 10px var(--accent); pointer-events: none; }
.pin { position: absolute; transform: translate(-50%, -50%); width: 18px; height: 18px; border-radius: 50%; border: 2px solid #fff; font-size: 9px; font-weight: 800; color: #050a14; display: grid; place-items: center; pointer-events: none; box-shadow: 0 2px 6px rgba(0,0,0,0.5); }
.matrix { font-family: ui-monospace, monospace; background: var(--bg-elev); padding: 10px; border-radius: 8px; border: 1px solid var(--border); font-size: 12px; }
</style>
</head>
<body>
<div class="shell">
  <header class="panel topbar">
    <div class="brand">
      <div class="brand-badge" aria-hidden="true">SP</div>
      <div>
        <h1 style="margin:0;font-size:17px;font-weight:800;">TissueAI Spatial Analysis &amp; Alignment Report</h1>
        <div class="meta-pills">
          <span class="pill" id="sp-mode"></span>
          <span class="pill" id="sp-date"></span>
        </div>
      </div>
    </div>
    <div class="actions">
      <button type="button" class="btn" id="btn-theme">Theme: Dark</button>
      <button type="button" class="btn" id="btn-json">Export JSON</button>
      <button type="button" class="btn btn-primary" id="btn-print">Print / PDF</button>
    </div>
  </header>

  <section class="panel no-print">
    <div class="tab-bar" id="mod-tabs" role="tablist"></div>
  </section>

  <main id="content"></main>
</div>

<script id="report-data" type="application/json">${json}</script>
<script>
(() => {
  const D = JSON.parse(document.getElementById("report-data").textContent);
${REPORT_BOOTSTRAP_JS}
  bindThemeAndPrint();

  const avail = [];
  if (D.coloc) avail.push({ k: "coloc", label: "Colocalization (Pearson / Costes)" });
  if (D.dir) avail.push({ k: "dir", label: "Fiber Directionality & Rose Plot" });
  if (D.reg) avail.push({ k: "reg", label: "Image Registration & Transform" });
  if (!avail.length) avail.push({ k: "empty", label: "Spatial Summary" });

  const initialKey = D.activeTab === "colocalization" && D.coloc ? "coloc"
    : D.activeTab === "directionality" && D.dir ? "dir"
    : D.activeTab === "registration" && D.reg ? "reg" : avail[0].k;

  const state = {
    mod: initialKey,
    colocView: "overlay",
    dirView: "overlay",
    regView: "curtain",
    blendPct: 55,
    curtainPct: 50,
    selLandmarkIdx: null,
  };

  $("sp-mode").textContent = "Modules: " + avail.map((x) => x.k.toUpperCase()).join(" + ");
  $("sp-date").textContent = D.generatedAt;

  function renderTabs() {
    $("mod-tabs").innerHTML = avail.map((m) =>
      '<button type="button" class="tab-btn ' + (state.mod === m.k ? "active" : "") + '" data-m="' + m.k + '">' + esc(m.label) + '</button>'
    ).join("");
    $("mod-tabs").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { state.mod = b.getAttribute("data-m"); renderAll(); }));
  }

  function renderColoc(mc) {
    const c = D.coloc, r = c.result;
    const size = 240, bins = c.cytoBins || 32, cell = size / bins;
    const maxBin = Math.max(1, ...(c.cyto || [1]));
    const tx1 = (r.costes_threshold_ch1 / 255) * size;
    const ty2 = size - (r.costes_threshold_ch2 / 255) * size;
    const y0 = size - (r.costes_intercept / 255) * size;
    const y255 = size - ((r.costes_slope * 255 + r.costes_intercept) / 255) * size;

    const kpis = [
      ["Pearson's r", r.pearson_r.toFixed(4), "Samples: " + r.sample_count.toLocaleString(), "var(--accent)"],
      ["Manders M1 / M2", r.manders_m1.toFixed(3) + " / " + r.manders_m2.toFixed(3), "Overlap R: " + r.manders_overlap_r.toFixed(3), "var(--emerald)"],
      ["Costes Thresholds", "T1: " + r.costes_threshold_ch1 + " • T2: " + r.costes_threshold_ch2, "Slope: " + r.costes_slope.toFixed(2), "var(--amber)"],
      ["Colocalized Fraction", (r.colocalized_fraction * 100).toFixed(1) + "%", "Li ICQ: " + r.li_icq.toFixed(3), "var(--violet)"],
    ];

    let visualHtml = "";
    if (state.colocView === "panels") {
      visualHtml =
        '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;width:100%;height:100%;padding:10px;">' +
        '<div class="card" style="display:flex;flex-direction:column;align-items:center;justify-content:center;"><span style="font-size:11px;color:#e879f9;margin-bottom:4px;">' + esc(c.ch1Name) + '</span>' + (c.ch1Preview ? '<img src="' + c.ch1Preview + '" style="max-height:330px;"/>' : '<span>N/A</span>') + '</div>' +
        '<div class="card" style="display:flex;flex-direction:column;align-items:center;justify-content:center;"><span style="font-size:11px;color:var(--emerald);margin-bottom:4px;">' + esc(c.ch2Name) + '</span>' + (c.ch2Preview ? '<img src="' + c.ch2Preview + '" style="max-height:330px;"/>' : '<span>N/A</span>') + '</div>' +
        '<div class="card" style="display:flex;flex-direction:column;align-items:center;justify-content:center;"><span style="font-size:11px;color:var(--accent);margin-bottom:4px;">Merged Overlay</span><img src="' + c.overlayUrl + '" style="max-height:330px;"/></div>' +
        '</div>';
    } else if (state.colocView === "pdm") {
      visualHtml = '<img src="' + c.pdmUrl + '" alt="PDM Colocalization Heatmap" />';
    } else {
      visualHtml = '<img src="' + c.overlayUrl + '" alt="Colocalization Overlay" />';
    }

    mc.innerHTML =
      '<div class="kpi-grid">' + kpis.map(([l,v,s,clr]) => '<div class="panel card"><div class="kpi-label">' + esc(l) + '</div><div class="kpi-value" style="color:' + clr + ';">' + esc(v) + '</div><div class="kpi-sub">' + esc(s) + '</div></div>').join("") + '</div>' +
      '<div class="grid-2" style="margin-top:14px;">' +
      '  <div class="panel" style="display:flex;flex-direction:column;gap:10px;">' +
      '    <div class="tab-bar">' +
      '      <button type="button" class="tab-btn ' + (state.colocView === "overlay" ? "active" : "") + '" data-cv="overlay">Merged Overlay</button>' +
      '      <button type="button" class="tab-btn ' + (state.colocView === "pdm" ? "active" : "") + '" data-cv="pdm">PDM Heatmap</button>' +
      '      <button type="button" class="tab-btn ' + (state.colocView === "panels" ? "active" : "") + '" data-cv="panels">3-Panel Split</button>' +
      '    </div>' +
      '    <div class="compare-box">' + visualHtml + '</div>' +
      '  </div>' +
      '  <div class="panel card" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;">' +
      '    <strong>2D Intensity Cytofluorogram &amp; Costes Regression</strong>' +
      '    <svg width="' + size + '" height="' + size + '" style="background:#070c16;border:1px solid var(--border);border-radius:10px;">' +
      (c.cyto || []).map((cnt, i) => {
        if (!cnt) return "";
        const bx = i % bins, by = Math.floor(i / bins);
        const norm = Math.log1p(cnt) / Math.log1p(maxBin);
        return '<rect x="' + (bx * cell).toFixed(1) + '" y="' + (size - (by + 1) * cell).toFixed(1) + '" width="' + (cell + 0.5).toFixed(1) + '" height="' + (cell + 0.5).toFixed(1) + '" fill="rgba(50,213,232,' + (0.16 + norm * 0.84).toFixed(2) + ')"><title>Bin (' + bx + ',' + by + '): ' + cnt + '</title></rect>';
      }).join("") +
      '      <line x1="0" y1="' + y0.toFixed(1) + '" x2="' + size + '" y2="' + y255.toFixed(1) + '" stroke="#f5b942" stroke-width="1.5" stroke-dasharray="4,3"/>' +
      '      <line x1="' + tx1.toFixed(1) + '" y1="0" x2="' + tx1.toFixed(1) + '" y2="' + size + '" stroke="#e879f9" stroke-width="1.2" stroke-dasharray="3,3"/>' +
      '      <line x1="0" y1="' + ty2.toFixed(1) + '" x2="' + size + '" y2="' + ty2.toFixed(1) + '" stroke="#20c997" stroke-width="1.2" stroke-dasharray="3,3"/>' +
      '    </svg>' +
      '    <div style="font-size:11.5px;color:var(--text-3);text-align:center;">X: Ch1 Intensity (T1=' + r.costes_threshold_ch1 + ') • Y: Ch2 Intensity (T2=' + r.costes_threshold_ch2 + ') • Costes y=' + r.costes_slope.toFixed(2) + 'x + ' + r.costes_intercept.toFixed(1) + '</div>' +
      '  </div>' +
      '</div>';

    mc.querySelectorAll("button[data-cv]").forEach((b) => b.addEventListener("click", () => { state.colocView = b.getAttribute("data-cv"); renderAll(); }));
  }

  function renderDir(mc) {
    const d = D.dir, r = d.result;
    const maxC = Math.max(1, ...r.bin_counts);
    const cx = 110, cy = 110, rMax = 88;
    const step = 180 / Math.max(1, r.bin_centers.length);

    const kpis = [
      ["Dominant Angle (θ)", r.dominant_direction_deg.toFixed(1) + "°", "Principal alignment axis", "var(--accent)"],
      ["Angular Dispersion (σ)", "±" + r.dispersion_deg.toFixed(1) + "°", "Circular standard deviation", "var(--amber)"],
      ["Anisotropy Index", r.anisotropy_index.toFixed(3), "(Peak - Valley) / (Peak + Valley)", "var(--emerald)"],
      ["Vector Coherency", r.coherency.toFixed(3), "Mean resultant length (0–1)", "var(--violet)"],
    ];

    const imgUrl = state.dirView === "overlay" ? d.overlayUrl : (d.sourcePreview || d.overlayUrl);

    mc.innerHTML =
      '<div class="kpi-grid">' + kpis.map(([l,v,s,clr]) => '<div class="panel card"><div class="kpi-label">' + esc(l) + '</div><div class="kpi-value" style="color:' + clr + ';">' + esc(v) + '</div><div class="kpi-sub">' + esc(s) + '</div></div>').join("") + '</div>' +
      '<div class="grid-2" style="margin-top:14px;">' +
      '  <div class="panel" style="display:flex;flex-direction:column;gap:10px;">' +
      '    <div class="tab-bar">' +
      '      <button type="button" class="tab-btn ' + (state.dirView === "overlay" ? "active" : "") + '" data-dv="overlay">Orientation Vector Map</button>' +
      (d.sourcePreview ? '<button type="button" class="tab-btn ' + (state.dirView === "source" ? "active" : "") + '" data-dv="source">Raw Image</button>' : '') +
      '    </div>' +
      '    <div class="compare-box"><img src="' + imgUrl + '" alt="Orientation map" /></div>' +
      '  </div>' +
      '  <div class="panel" style="display:flex;flex-direction:column;gap:12px;">' +
      '    <div class="card" style="display:flex;flex-direction:column;align-items:center;">' +
      '      <strong style="margin-bottom:6px;">Polar Orientation Rose Plot (0°–360°)</strong>' +
      '      <svg width="220" height="220" viewBox="0 0 220 220">' +
      [0.25,0.5,0.75,1].map((f) => '<circle cx="' + cx + '" cy="' + cy + '" r="' + (rMax * f) + '" fill="none" stroke="rgba(127,145,173,0.22)" stroke-dasharray="' + (f < 1 ? "2,2" : "") + '"/>').join("") +
      '        <line x1="' + (cx - rMax - 6) + '" y1="' + cy + '" x2="' + (cx + rMax + 6) + '" y2="' + cy + '" stroke="rgba(127,145,173,0.3)"/>' +
      '        <line x1="' + cx + '" y1="' + (cy - rMax - 6) + '" x2="' + cx + '" y2="' + (cy + rMax + 6) + '" stroke="rgba(127,145,173,0.3)"/>' +
      r.bin_centers.map((deg, idx) => {
        const len = (r.bin_counts[idx] / maxC) * rMax;
        if (len < 1) return "";
        return [deg, deg + 180].map((ang) => {
          const a1 = ((ang - step * 0.44) * Math.PI) / 180, a2 = ((ang + step * 0.44) * Math.PI) / 180;
          const x1 = cx + len * Math.cos(a1), y1 = cy - len * Math.sin(a1);
          const x2 = cx + len * Math.cos(a2), y2 = cy - len * Math.sin(a2);
          return '<path d="M ' + cx + ' ' + cy + ' L ' + x1.toFixed(1) + ' ' + y1.toFixed(1) + ' L ' + x2.toFixed(1) + ' ' + y2.toFixed(1) + ' Z" fill="rgba(50,213,232,0.58)" stroke="#32d5e8" stroke-width="0.8"><title>' + deg.toFixed(1) + '°: ' + r.bin_counts[idx].toFixed(0) + '</title></path>';
        }).join("");
      }).join("") +
      '      </svg>' +
      '    </div>' +
      '    <div class="card">' +
      '      <strong style="font-size:12px;">Angular Histogram &amp; Gaussian Fit</strong>' +
      '      <svg viewBox="0 0 320 120" style="width:100%;height:125px;margin-top:6px;">' +
      r.bin_counts.map((cnt, i) => {
        const bw = 304 / Math.max(1, r.bin_counts.length);
        const bh = (cnt / maxC) * 95;
        const fx = 8 + i * bw + bw / 2;
        const fy = 104 - Math.min(1, (r.gaussian_fit[i] || 0) / maxC) * 95;
        return '<rect x="' + (8 + i * bw + 0.5).toFixed(1) + '" y="' + (104 - bh).toFixed(1) + '" width="' + Math.max(2, bw - 1.5).toFixed(1) + '" height="' + bh.toFixed(1) + '" fill="#32d5e8" fill-opacity="0.72"><title>' + (r.bin_centers[i] ?? 0).toFixed(0) + '°: ' + cnt.toFixed(0) + '</title></rect>' +
          '<circle cx="' + fx.toFixed(1) + '" cy="' + fy.toFixed(1) + '" r="2.2" fill="#f5b942"/>';
      }).join("") +
      '      </svg>' +
      '    </div>' +
      '  </div>' +
      '</div>';

    mc.querySelectorAll("button[data-dv]").forEach((b) => b.addEventListener("click", () => { state.dirView = b.getAttribute("data-dv"); renderAll(); }));
  }

  function renderReg(mc) {
    const g = D.reg;
    const kpis = [
      ["Cross Correlation (NCC)", g.metrics.ncc.toFixed(4), "1.0000 = identical alignment", "var(--emerald)"],
      ["Mean Squared Error", g.metrics.mse.toFixed(1), "Residual RMS: " + g.residuals.rms_error.toFixed(2) + " px", "var(--amber)"],
      ["Estimated Shift", "Δ(" + g.decomposition.tx.toFixed(1) + ", " + g.decomposition.ty.toFixed(1) + ") px", "Rot: " + g.decomposition.rotation_deg.toFixed(2) + "° • Scale: " + g.decomposition.scale_x.toFixed(3) + "×", "var(--accent)"],
      ["Landmark Pairs", String(g.landmarks.length), "Model: " + g.model.toUpperCase() + " • Max Err: " + g.residuals.max_error.toFixed(2) + " px", "var(--violet)"],
    ];

    let stageHtml = "";
    if (state.regView === "curtain" && g.fixedPreview) {
      stageHtml =
        '<div class="curtain-wrap" style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;">' +
        '  <div style="position:relative;display:inline-flex;max-width:100%;max-height:100%;">' +
        '    <img src="' + g.fixedPreview + '" alt="Fixed" style="max-height:410px;" />' +
        '    <div class="curtain-top" style="clip-path:inset(0 ' + (100 - state.curtainPct) + '% 0 0);">' +
        '      <img src="' + g.alignedUrl + '" alt="Aligned" style="width:100%;height:100%;object-fit:contain;" />' +
        '    </div>' +
        '    <div class="curtain-divider" style="left:' + state.curtainPct + '%;"></div>' +
        '  </div>' +
        '</div>';
    } else if (state.regView === "blend" && g.fixedPreview) {
      stageHtml =
        '<div style="position:relative;display:inline-flex;max-width:100%;max-height:100%;">' +
        '  <img src="' + g.fixedPreview + '" alt="Fixed" style="max-height:410px;" />' +
        '  <img src="' + g.alignedUrl + '" alt="Aligned Blend" style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain;opacity:' + (state.blendPct / 100) + ';" />' +
        '</div>';
    } else if (state.regView === "side") {
      stageHtml =
        '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;width:100%;padding:8px;">' +
        '  <div class="card" style="position:relative;display:flex;flex-direction:column;align-items:center;">' +
        '    <span style="font-size:10.5px;color:var(--accent);margin-bottom:4px;">Fixed</span>' +
        '    <div style="position:relative;display:inline-flex;">' +
        (g.fixedPreview ? '<img src="' + g.fixedPreview + '" style="max-height:340px;" />' : '') +
        g.landmarks.map((lm, i) => '<div class="pin" style="left:' + ((lm.target.x / Math.max(1, g.width)) * 100) + '%;top:' + ((lm.target.y / Math.max(1, g.height)) * 100) + '%;background:' + (state.selLandmarkIdx === i ? "#f5b942" : "#32d5e8") + ';transform:translate(-50%,-50%) scale(' + (state.selLandmarkIdx === i ? 1.35 : 1) + ');">' + (i + 1) + '</div>').join("") +
        '    </div>' +
        '  </div>' +
        '  <div class="card" style="position:relative;display:flex;flex-direction:column;align-items:center;">' +
        '    <span style="font-size:10.5px;color:var(--amber);margin-bottom:4px;">Moving</span>' +
        '    <div style="position:relative;display:inline-flex;">' +
        (g.movingPreview ? '<img src="' + g.movingPreview + '" style="max-height:340px;" />' : '') +
        g.landmarks.map((lm, i) => '<div class="pin" style="left:' + ((lm.source.x / Math.max(1, g.width)) * 100) + '%;top:' + ((lm.source.y / Math.max(1, g.height)) * 100) + '%;background:' + (state.selLandmarkIdx === i ? "#32d5e8" : "#f59e0b") + ';transform:translate(-50%,-50%) scale(' + (state.selLandmarkIdx === i ? 1.35 : 1) + ');">' + (i + 1) + '</div>').join("") +
        '    </div>' +
        '  </div>' +
        '  <div class="card" style="display:flex;flex-direction:column;align-items:center;"><span style="font-size:10.5px;color:var(--emerald);margin-bottom:4px;">Aligned Output</span><img src="' + g.alignedUrl + '" style="max-height:340px;" /></div>' +
        '</div>';
    } else if (state.regView === "checker") {
      stageHtml = '<img src="' + g.checkerUrl + '" alt="Checkerboard" />';
    } else if (state.regView === "diff") {
      stageHtml = '<img src="' + g.diffUrl + '" alt="Difference Heatmap" />';
    } else {
      stageHtml = '<img src="' + g.anaglyphUrl + '" alt="Anaglyph" />';
    }

    mc.innerHTML =
      '<div class="kpi-grid">' + kpis.map(([l,v,s,clr]) => '<div class="panel card"><div class="kpi-label">' + esc(l) + '</div><div class="kpi-value" style="color:' + clr + ';">' + esc(v) + '</div><div class="kpi-sub">' + esc(s) + '</div></div>').join("") + '</div>' +
      '<div class="grid-2" style="margin-top:14px;">' +
      '  <div class="panel" style="display:flex;flex-direction:column;gap:10px;">' +
      '    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">' +
      '      <div class="tab-bar">' +
      [["curtain","Before/After Curtain"],["blend","Blend Slider"],["side","Side-by-Side Pins"],["checker","Checkerboard"],["diff","Difference Heat"],["anaglyph","Anaglyph"]].map(([k,lbl]) =>
        '<button type="button" class="tab-btn ' + (state.regView === k ? "active" : "") + '" data-rv="' + k + '">' + lbl + '</button>'
      ).join("") +
      '      </div>' +
      (state.regView === "curtain" ? '<label style="font-size:11px;color:var(--text-3);display:flex;align-items:center;gap:6px;">Split: <span>' + state.curtainPct + '%</span><input type="range" id="rng-curtain" min="0" max="100" value="' + state.curtainPct + '"/></label>' : '') +
      (state.regView === "blend" ? '<label style="font-size:11px;color:var(--text-3);display:flex;align-items:center;gap:6px;">Opacity: <span>' + state.blendPct + '%</span><input type="range" id="rng-blend" min="0" max="100" value="' + state.blendPct + '"/></label>' : '') +
      '    </div>' +
      '    <div class="compare-box">' + stageHtml + '</div>' +
      '  </div>' +
      '  <div class="panel" style="display:flex;flex-direction:column;gap:12px;">' +
      '    <div><strong>Affine Transform Matrix (2×3)</strong><div class="matrix" style="margin-top:6px;">[' + g.transform.a.toFixed(4) + ', ' + g.transform.c.toFixed(4) + ', ' + g.transform.tx.toFixed(2) + ']<br/>[' + g.transform.b.toFixed(4) + ', ' + g.transform.d.toFixed(4) + ', ' + g.transform.ty.toFixed(2) + ']</div></div>' +
      '    <div style="flex:1;min-height:0;"><strong>Landmark Correspondence &amp; Residuals</strong>' +
      '      <div class="table-scroll" style="margin-top:6px;max-height:310px;overflow-y:auto;"><table><thead><tr><th>Pair</th><th>Fixed (Target)</th><th>Moving (Source)</th><th>Residual Error</th></tr></thead><tbody>' +
      (g.landmarks.length ? g.landmarks.map((lm, i) =>
        '<tr class="data-row ' + (state.selLandmarkIdx === i ? "selected" : "") + '" data-lmi="' + i + '">' +
        '<td style="font-family:monospace;font-weight:700;color:var(--accent);">#' + (i + 1) + '</td>' +
        '<td style="font-family:monospace;">(' + lm.target.x.toFixed(1) + ', ' + lm.target.y.toFixed(1) + ')</td>' +
        '<td style="font-family:monospace;">(' + lm.source.x.toFixed(1) + ', ' + lm.source.y.toFixed(1) + ')</td>' +
        '<td style="font-family:monospace;color:var(--amber);">' + (g.residuals.per_pair_errors[i] != null ? g.residuals.per_pair_errors[i].toFixed(2) + ' px' : '—') + '</td></tr>'
      ).join("") : '<tr><td colspan="4" style="text-align:center;color:var(--text-3);padding:16px;">Auto-aligned without manual landmarks.</td></tr>') +
      '      </tbody></table></div>' +
      '    </div>' +
      '  </div>' +
      '</div>';

    mc.querySelectorAll("button[data-rv]").forEach((b) => b.addEventListener("click", () => { state.regView = b.getAttribute("data-rv"); renderAll(); }));
    const rc = $("rng-curtain"); if (rc) rc.addEventListener("input", (e) => { state.curtainPct = Number(e.target.value); renderReg(mc); });
    const rb = $("rng-blend"); if (rb) rb.addEventListener("input", (e) => { state.blendPct = Number(e.target.value); renderReg(mc); });
    mc.querySelectorAll("tr[data-lmi]").forEach((tr) => tr.addEventListener("click", () => {
      state.selLandmarkIdx = Number(tr.getAttribute("data-lmi"));
      state.regView = "side";
      renderAll();
    }));
  }

  function renderAll() {
    renderTabs();
    const mc = $("content");
    if (state.mod === "coloc" && D.coloc) renderColoc(mc);
    else if (state.mod === "dir" && D.dir) renderDir(mc);
    else if (state.mod === "reg" && D.reg) renderReg(mc);
    else mc.innerHTML = '<div class="panel">No spatial results recorded yet.</div>';
  }

  $("btn-json").addEventListener("click", () => {
    dlFile("spatial_analysis_report.json", "application/json", JSON.stringify({ coloc: D.coloc?.result || null, directionality: D.dir?.result || null, registration: D.reg ? { metrics: D.reg.metrics, decomposition: D.reg.decomposition, transform: D.reg.transform, residuals: D.reg.residuals } : null }, null, 2));
  });

  renderAll();
})();
</script>
</body>
</html>`;
}
