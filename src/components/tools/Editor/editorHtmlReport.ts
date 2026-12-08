import { BASE_REPORT_CSS, REPORT_BOOTSTRAP_JS, escapeHtmlText, escapeJsonForScriptTag } from "../../../lib/htmlReportShared";
import { CustomStainVector, ImageAdjustments, Layer, StainPreset } from "./Utils/types";

export interface EditorHtmlRoiItem {
  name: string;
  shape_type: "rectangle" | "point";
  x: number;
  y: number;
  width?: number;
  height?: number;
  color: string;
  notes?: string;
}

export interface EditorHtmlReportInput {
  width: number;
  height: number;
  umPerPx: number;
  beforeDataUrl: string;
  afterDataUrl: string;
  layers: Array<Pick<Layer, "id" | "name" | "visible" | "opacity" | "blendMode"> & { previewUrl?: string }>;
  adjustments: ImageAdjustments;
  stainPreset: StainPreset;
  customStains: CustomStainVector[];
  recordedRois: EditorHtmlRoiItem[];
}

export function buildEditorHtmlReport(input: EditorHtmlReportInput): string {
  const payload = {
    generatedAt: new Date().toLocaleString(),
    width: input.width,
    height: input.height,
    umPerPx: input.umPerPx,
    beforeDataUrl: input.beforeDataUrl || input.afterDataUrl,
    afterDataUrl: input.afterDataUrl,
    layers: input.layers,
    adjustments: input.adjustments,
    stainPreset: input.stainPreset,
    customStains: input.customStains,
    rois: input.recordedRois.map((r, i) => ({ idx: i + 1, ...r })),
  };

  const json = escapeJsonForScriptTag(payload);

  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>TissueAI Annotated Image Showcase (${escapeHtmlText(`${input.width}×${input.height}`)})</title>
<style>
${BASE_REPORT_CSS}
.grid-2 { display: grid; grid-template-columns: 1.45fr 1fr; gap: 16px; }
@media (max-width: 1080px) { .grid-2 { grid-template-columns: 1fr; } }
.compare-stage {
  position: relative; height: 510px; background: #04070d; border-radius: 12px;
  border: 1px solid var(--border); overflow: hidden; display: flex; align-items: center; justify-content: center;
}
[data-theme="light"] .compare-stage { background: #dbe3ef; }
.compare-stage img { max-width: 100%; max-height: 490px; object-fit: contain; display: block; }
.curtain-top { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
.curtain-line { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--accent); box-shadow: 0 0 10px var(--accent); pointer-events: none; }
</style>
</head>
<body>
<div class="shell">
  <header class="panel topbar">
    <div class="brand">
      <div class="brand-badge" aria-hidden="true">ED</div>
      <div>
        <h1 style="margin:0;font-size:17px;font-weight:800;">TissueAI Image Studio &amp; Annotated Showcase</h1>
        <div class="meta-pills">
          <span class="pill">${input.width}×${input.height} px</span>
          <span class="pill">${input.umPerPx.toFixed(3)} µm/px</span>
          <span class="pill">Stain: ${escapeHtmlText(input.stainPreset.toUpperCase())}</span>
          <span class="pill">${escapeHtmlText(payload.generatedAt)}</span>
        </div>
      </div>
    </div>
    <div class="actions">
      <button type="button" class="btn" id="btn-theme">Theme: Dark</button>
      <button type="button" class="btn" id="btn-csv">Export ROIs CSV</button>
      <button type="button" class="btn" id="btn-json">Export JSON</button>
      <button type="button" class="btn btn-primary" id="btn-print">Print / PDF</button>
    </div>
  </header>

  <section class="kpi-grid" id="kpi-grid"></section>

  <main class="grid-2">
    <section class="panel" style="display:flex;flex-direction:column;gap:10px;">
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">
        <div class="tab-bar">
          <button type="button" class="tab-btn active" data-ev="curtain">Before / After Curtain</button>
          <button type="button" class="tab-btn" data-ev="after">Final Annotated Image</button>
          <button type="button" class="tab-btn" data-ev="before">Base Background Layer</button>
        </div>
        <div style="display:flex;align-items:center;gap:10px;">
          <label id="wrap-curtain" style="font-size:11.5px;color:var(--text-3);display:flex;align-items:center;gap:5px;">
            <span>Split: <b id="lbl-split">50%</b></span>
            <input type="range" id="rng-split" min="0" max="100" value="50" style="width:100px;" />
          </label>
          <button type="button" class="btn active" id="btn-rois">Show ROI Pins</button>
        </div>
      </div>
      <div class="compare-stage" id="stage"></div>
    </section>

    <aside class="panel" style="display:flex;flex-direction:column;gap:14px;">
      <div>
        <strong>Tone Adjustments &amp; Optical Calibration</strong>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;" id="adj-grid"></div>
      </div>
      <div>
        <strong>Layer Stack (${input.layers.length})</strong>
        <div style="display:grid;gap:6px;margin-top:8px;max-height:190px;overflow-y:auto;" id="layer-list"></div>
      </div>
      <div style="flex:1;min-height:0;">
        <strong>Recorded ROIs &amp; Landmarks (${input.recordedRois.length})</strong>
        <div class="table-scroll" style="margin-top:6px;max-height:200px;overflow-y:auto;">
          <table><thead><tr><th>#</th><th>Name</th><th>Type</th><th>Coords</th></tr></thead><tbody id="roi-tbody"></tbody></table>
        </div>
      </div>
    </aside>
  </main>
</div>

<script id="report-data" type="application/json">${json}</script>
<script>
(() => {
  const D = JSON.parse(document.getElementById("report-data").textContent);
${REPORT_BOOTSTRAP_JS}
  bindThemeAndPrint();

  const state = { view: "curtain", splitPct: 50, showRois: true, selRoi: null };

  function renderKpis() {
    const cards = [
      ["Canvas Dimensions", D.width + " × " + D.height, (D.width * D.height / 1e6).toFixed(2) + " MP", "var(--accent)"],
      ["Physical Scale", D.umPerPx.toFixed(3) + " µm/px", "FOV: " + ((D.width * D.umPerPx) / 1000).toFixed(2) + " × " + ((D.height * D.umPerPx) / 1000).toFixed(2) + " mm", "var(--emerald)"],
      ["Composite Layers", String(D.layers.length), D.layers.filter((l) => l.visible).length + " visible layers", "var(--amber)"],
      ["Annotated ROIs", String(D.rois.length), "Stain preset: " + D.stainPreset.toUpperCase(), "var(--violet)"],
    ];
    $("kpi-grid").innerHTML = cards.map(([l,v,s,c]) =>
      '<div class="panel card"><div class="kpi-label">' + esc(l) + '</div><div class="kpi-value" style="color:' + c + ';">' + esc(v) + '</div><div class="kpi-sub">' + esc(s) + '</div></div>'
    ).join("");
  }

  function renderStage() {
    const svgOverlay = state.showRois && D.rois.length
      ? '<svg viewBox="0 0 ' + D.width + ' ' + D.height + '" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;">' +
        D.rois.map((r) => {
          const isSel = state.selRoi === r.idx;
          if (r.shape_type === "rectangle" && r.width && r.height) {
            return '<rect x="' + r.x + '" y="' + r.y + '" width="' + r.width + '" height="' + r.height + '" fill="' + esc(r.color) + '" fill-opacity="' + (isSel ? 0.3 : 0.1) + '" stroke="' + esc(r.color) + '" stroke-width="' + (isSel ? 4 : 2) + '"/>';
          }
          return '<circle cx="' + r.x + '" cy="' + r.y + '" r="' + (isSel ? 12 : 7) + '" fill="' + esc(r.color) + '" stroke="#fff" stroke-width="2"/>';
        }).join("") + '</svg>'
      : '';

    if (state.view === "curtain") {
      $("stage").innerHTML =
        '<div style="position:relative;display:inline-flex;max-width:100%;max-height:490px;overflow:hidden;border-radius:8px;">' +
        '  <img src="' + D.beforeDataUrl + '" alt="Before" />' +
        '  <div class="curtain-top" style="clip-path:inset(0 ' + (100 - state.splitPct) + '% 0 0);">' +
        '    <img src="' + D.afterDataUrl + '" alt="After" style="width:100%;height:100%;object-fit:contain;" />' +
        '  </div>' +
        svgOverlay +
        '  <div class="curtain-line" style="left:' + state.splitPct + '%;"></div>' +
        '</div>';
    } else {
      const src = state.view === "before" ? D.beforeDataUrl : D.afterDataUrl;
      $("stage").innerHTML =
        '<div style="position:relative;display:inline-flex;max-width:100%;max-height:490px;">' +
        '  <img src="' + src + '" alt="Editor image" />' + svgOverlay + '</div>';
    }
  }

  function renderMeta() {
    const a = D.adjustments;
    const adjRows = [["Brightness", a.brightness], ["Contrast", a.contrast], ["Saturation", a.saturation], ["Gamma", a.gamma], ["Hue", a.hue + "°"], ["Sharpness", a.sharpness]];
    $("adj-grid").innerHTML = adjRows.map(([k, v]) =>
      '<div class="card" style="padding:7px 10px;font-size:12px;"><span style="color:var(--text-3);">' + k + ':</span> <b>' + esc(v) + '</b></div>'
    ).join("");

    $("layer-list").innerHTML = D.layers.map((l) =>
      '<div class="card" style="padding:8px 10px;display:flex;justify-content:space-between;font-size:12px;">' +
      '<span><b>' + esc(l.name) + '</b> <span style="color:var(--text-3);">(' + esc(l.blendMode) + ')</span></span>' +
      '<span style="font-family:monospace;">' + (l.visible ? l.opacity + "%" : "Hidden") + '</span></div>'
    ).join("");

    $("roi-tbody").innerHTML = D.rois.length ? D.rois.map((r) =>
      '<tr class="data-row ' + (state.selRoi === r.idx ? "selected" : "") + '" data-ri="' + r.idx + '">' +
      '<td style="font-family:monospace;font-weight:700;color:' + esc(r.color) + ';">#' + r.idx + '</td>' +
      '<td>' + esc(r.name) + '</td><td>' + esc(r.shape_type) + '</td>' +
      '<td style="font-family:monospace;color:var(--text-3);">(' + Math.round(r.x) + ', ' + Math.round(r.y) + ')' + (r.width ? ' ' + Math.round(r.width) + '×' + Math.round(r.height) : '') + '</td></tr>'
    ).join("") : '<tr><td colspan="4" style="text-align:center;color:var(--text-3);padding:14px;">No recorded ROIs or pins.</td></tr>';

    $("roi-tbody").querySelectorAll("tr[data-ri]").forEach((tr) => tr.addEventListener("click", () => {
      state.selRoi = Number(tr.getAttribute("data-ri"));
      renderStage(); renderMeta();
    }));
  }

  document.querySelectorAll("button[data-ev]").forEach((b) => b.addEventListener("click", () => {
    state.view = b.getAttribute("data-ev");
    document.querySelectorAll("button[data-ev]").forEach((x) => x.classList.toggle("active", x === b));
    $("wrap-curtain").style.display = state.view === "curtain" ? "flex" : "none";
    renderStage();
  }));
  $("rng-split").addEventListener("input", (e) => {
    state.splitPct = Number(e.target.value);
    $("lbl-split").textContent = state.splitPct + "%";
    renderStage();
  });
  $("btn-rois").addEventListener("click", (e) => {
    state.showRois = !state.showRois;
    e.currentTarget.classList.toggle("active", state.showRois);
    renderStage();
  });
  $("btn-csv").addEventListener("click", () => {
    const hdr = "id,name,shape_type,x,y,width,height,color,notes\\n";
    const rows = D.rois.map((r) => [r.idx, '"' + String(r.name).replace(/"/g,'""') + '"', r.shape_type, r.x, r.y, r.width ?? "", r.height ?? "", r.color, '"' + String(r.notes || "").replace(/"/g,'""') + '"'].join(",")).join("\\n");
    dlFile("editor_annotated_rois.csv", "text/csv", hdr + rows);
  });
  $("btn-json").addEventListener("click", () => dlFile("editor_session_report.json", "application/json", JSON.stringify({ width: D.width, height: D.height, umPerPx: D.umPerPx, adjustments: D.adjustments, stainPreset: D.stainPreset, rois: D.rois }, null, 2)));

  renderKpis();
  renderStage();
  renderMeta();
})();
</script>
</body>
</html>`;
}
