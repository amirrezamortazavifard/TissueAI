import { BASE_REPORT_CSS, REPORT_BOOTSTRAP_JS, escapeHtmlText, escapeJsonForScriptTag } from "../../../lib/htmlReportShared";
import { SkeletonFileResponse, WatershedMorphometryResponse } from "../../../types/skeleton";
import { PathologyReportInput, WorkflowPipeline } from "../../../types/workflow";

export interface MorphometryHtmlReportInput {
  slideName: string;
  specimenId: string;
  pixelSizeUm: number;
  notes: string;
  maskPreviewBase64?: string | null;
  skelResp: SkeletonFileResponse | null;
  wsPreviewBase64?: string | null;
  wsResp: WatershedMorphometryResponse | null;
  pipeline: WorkflowPipeline | null;
  reportInput: PathologyReportInput;
  sciHistogramBins?: number[] | null;
  histoDeconvStats?: Array<{ stain_name: string; mean_od: number; width: number; height: number }>;
  histoFeatures?: Array<{ cell_id: number; area_px: number; area_microns?: number | null; perimeter_px: number; circularity: number; mean_intensity: number }>;
}

export function buildMorphometryHtmlReport(input: MorphometryHtmlReportInput): string {
  const payload = {
    generatedAt: new Date().toLocaleString(),
    slideName: input.slideName || "Specimen_Slide",
    specimenId: input.specimenId || "SPEC-001",
    pixelSizeUm: input.pixelSizeUm,
    notes: input.notes || "",
    reportInput: input.reportInput,
    maskPreviewBase64: input.maskPreviewBase64 || "",
    skel: input.skelResp
      ? {
          width: input.skelResp.width,
          height: input.skelResp.height,
          thresholdUsed: input.skelResp.threshold_used,
          executionMs: input.skelResp.execution_ms,
          overlayUrl: input.skelResp.overlay_base64,
          skeletonOnlyUrl: input.skelResp.skeleton_only_base64,
          stats: input.skelResp.stats,
        }
      : null,
    wsPreviewBase64: input.wsPreviewBase64 || "",
    watershed: input.wsResp
      ? {
          executionMs: input.wsResp.execution_ms,
          labelsUrl: input.wsResp.labels_overlay_base64,
          edtUrl: input.wsResp.edt_heatmap_base64,
          summary: input.wsResp.summary,
          cells: input.wsResp.cells,
        }
      : null,
    pipeline: input.pipeline,
    sciHistogramBins: input.sciHistogramBins || [],
    histoDeconvStats: input.histoDeconvStats || [],
    histoFeatures: input.histoFeatures || [],
  };

  const json = escapeJsonForScriptTag(payload);

  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>TissueAI Morphometry Report — ${escapeHtmlText(input.specimenId)}</title>
<style>
${BASE_REPORT_CSS}
.grid-2 { display: grid; grid-template-columns: 1.35fr 1fr; gap: 16px; }
@media (max-width: 1080px) { .grid-2 { grid-template-columns: 1fr; } }
.stage-wrap {
  position: relative; height: 470px; background: #04070d; border-radius: 12px;
  border: 1px solid var(--border); overflow: hidden; cursor: grab; user-select: none;
}
[data-theme="light"] .stage-wrap { background: #dbe3ef; }
.stage-xform { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
.stage-xform img { display: block; max-width: none; pointer-events: none; }
.stage-xform svg { position: absolute; inset: 0; pointer-events: none; overflow: visible; }
.zoom-pill {
  position: absolute; top: 10px; left: 10px; z-index: 5; font-size: 11px; padding: 3px 8px;
  border-radius: 7px; background: rgba(7,11,20,0.85); color: #eef4ff; border: 1px solid rgba(255,255,255,0.14);
  font-family: ui-monospace, monospace; pointer-events: none;
}
.charts-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 14px; }
.badge-ok { color: var(--emerald); font-weight: 700; }
.badge-err { color: var(--coral); font-weight: 700; }
</style>
</head>
<body>
<div class="shell">
  <header class="panel topbar">
    <div class="brand">
      <div class="brand-badge" aria-hidden="true">MP</div>
      <div>
        <h1 style="margin:0;font-size:17px;font-weight:800;">TissueAI Quantitative Morphometry &amp; Topology Report</h1>
        <div class="meta-pills">
          <span class="pill" id="m-spec"></span>
          <span class="pill" id="m-slide"></span>
          <span class="pill" id="m-cal"></span>
          <span class="pill" id="m-date"></span>
        </div>
      </div>
    </div>
    <div class="actions">
      <button type="button" class="btn" id="btn-theme">Theme: Dark</button>
      <button type="button" class="btn" id="btn-csv">Export Active CSV</button>
      <button type="button" class="btn" id="btn-json">Export JSON</button>
      <button type="button" class="btn btn-primary" id="btn-print">Print / PDF</button>
    </div>
  </header>

  <section class="kpi-grid" id="kpi-grid"></section>

  <section class="panel no-print" style="display:flex;flex-wrap:wrap;gap:14px;align-items:center;justify-content:space-between;">
    <div class="tab-bar" id="module-tabs" role="tablist"></div>
    <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
      <search><input type="search" id="inp-search" placeholder="Search #ID / command..." aria-label="Search rows" /></search>
      <label style="font-size:11.5px;color:var(--text-3);display:flex;align-items:center;gap:6px;" id="wrap-filter-val">
        <span id="lbl-filter-val">Min Value: 0</span>
        <input type="range" id="rng-filter-val" min="0" max="100" step="1" value="0" style="width:110px;" />
      </label>
    </div>
  </section>

  <main id="main-content"></main>
</div>

<script id="report-data" type="application/json">${json}</script>
<script>
(() => {
  const D = JSON.parse(document.getElementById("report-data").textContent);
${REPORT_BOOTSTRAP_JS}
  bindThemeAndPrint();

  $("m-spec").textContent = "Specimen: " + D.specimenId;
  $("m-slide").textContent = "Slide: " + D.slideName;
  $("m-cal").textContent = D.pixelSizeUm.toFixed(4) + " µm/px";
  $("m-date").textContent = D.generatedAt;

  const mods = [];
  if (D.watershed) mods.push({ k: "watershed", label: "Watershed Cells (" + D.watershed.cells.length + ")" });
  if (D.skel) mods.push({ k: "skeleton", label: "Skeleton Branches (" + D.skel.stats.branch_count + ")" });
  if (D.histoDeconvStats.length || D.histoFeatures.length || D.sciHistogramBins.length) {
    mods.push({ k: "histo", label: "Histology & Optical Density (" + D.histoFeatures.length + ")" });
  }
  mods.push({ k: "audit", label: "Provenance Audit (" + (D.pipeline ? D.pipeline.steps.length : 0) + ")" });

  const state = {
    mod: mods[0].k,
    search: "",
    filterVal: 0,
    wsView: "labels",
    skelView: "overlay",
    selectedBranchId: null,
    selectedCellId: null,
    sortKey: "area_um2",
    sortDir: "desc",
    zoom: 1, panX: 0, panY: 0, dragging: false, dsx: 0, dsy: 0, dox: 0, doy: 0,
  };

  function renderKpis() {
    const ws = D.watershed;
    const sk = D.skel;
    const cards = [
      ["Nuclei / Cells", String(ws ? ws.summary.cell_count : D.reportInput.total_nuclei_detected), ws ? ("Density: " + ws.summary.density_per_mm2.toFixed(0) + " /mm²") : "Reported count", "var(--emerald)"],
      ["Mean Cell Area", (ws ? ws.summary.mean_area_um2 : D.reportInput.mean_nuclear_area_um2).toFixed(2) + " µm²", ws ? ("Median: " + ws.summary.median_area_um2.toFixed(1) + " µm²") : "Circularity: " + D.reportInput.mean_circularity.toFixed(3), "var(--accent)"],
      ["Skeleton Branches", String(sk ? sk.stats.branch_count : (D.reportInput.skeleton_branches ?? "—")), sk ? ("Total: " + sk.stats.total_length_um.toFixed(1) + " µm") : "Not run", "var(--amber)"],
      ["Mean Tortuosity", sk ? sk.stats.mean_tortuosity.toFixed(3) : (D.reportInput.mean_tortuosity ? D.reportInput.mean_tortuosity.toFixed(3) : "—"), sk ? (sk.stats.junction_count + " junctions • " + sk.stats.endpoint_count + " ends") : "Topology", "var(--violet)"],
      ["Audit Trail", String(D.pipeline ? D.pipeline.steps.length : 0) + " steps", "Pipeline " + (D.pipeline ? D.pipeline.id.slice(0, 8) : "N/A"), "var(--text-1)"],
    ];
    $("kpi-grid").innerHTML = cards.map(([l, v, s, c]) =>
      '<div class="panel card"><div class="kpi-label">' + esc(l) + '</div><div class="kpi-value" style="color:' + c + ';">' + esc(v) + '</div><div class="kpi-sub">' + esc(s) + '</div></div>'
    ).join("");
  }

  function renderTabs() {
    $("module-tabs").innerHTML = mods.map((m) =>
      '<button type="button" class="tab-btn ' + (state.mod === m.k ? "active" : "") + '" data-mod="' + m.k + '">' + esc(m.label) + '</button>'
    ).join("");
    $("module-tabs").querySelectorAll("button").forEach((b) => {
      b.addEventListener("click", () => {
        state.mod = b.getAttribute("data-mod");
        state.filterVal = 0;
        $("rng-filter-val").value = "0";
        renderAll();
      });
    });

    if (state.mod === "watershed" && D.watershed) {
      $("wrap-filter-val").style.display = "flex";
      const maxA = Math.max(50, Math.ceil(Math.max(...D.watershed.cells.map((c) => c.area_um2))));
      $("rng-filter-val").max = String(maxA);
      $("lbl-filter-val").textContent = "Min Area: " + state.filterVal + " µm²";
    } else if (state.mod === "skeleton" && D.skel) {
      $("wrap-filter-val").style.display = "flex";
      const maxL = Math.max(20, Math.ceil(Math.max(...D.skel.stats.branches.map((b) => b.length_um))));
      $("rng-filter-val").max = String(maxL);
      $("lbl-filter-val").textContent = "Min Length: " + state.filterVal + " µm";
    } else {
      $("wrap-filter-val").style.display = "none";
    }
  }

  function wireViewport(stageId, xformId, imgId, readoutId, natW, natH) {
    const stage = $(stageId), xform = $(xformId), img = $(imgId), rd = $(readoutId);
    if (!stage || !img) return;
    const apply = () => {
      xform.style.transform = "translate(" + state.panX + "px," + state.panY + "px) scale(" + state.zoom + ")";
      if (rd) rd.textContent = Math.round(state.zoom * 100) + "%";
    };
    const fit = () => {
      const sw = stage.clientWidth || 640, sh = stage.clientHeight || 460;
      const iw = img.naturalWidth || natW || 1, ih = img.naturalHeight || natH || 1;
      state.zoom = Math.max(0.1, Math.min((sw - 20) / iw, (sh - 20) / ih, 3));
      state.panX = (sw - iw * state.zoom) / 2;
      state.panY = (sh - ih * state.zoom) / 2;
      apply();
    };
    img.onload = fit;
    if (img.complete && img.naturalWidth) fit();
    stage.addEventListener("wheel", (e) => {
      e.preventDefault();
      const r = stage.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      const f = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      const nz = Math.max(0.08, Math.min(14, state.zoom * f));
      const ratio = nz / state.zoom;
      state.panX = mx - (mx - state.panX) * ratio;
      state.panY = my - (my - state.panY) * ratio;
      state.zoom = nz; apply();
    }, { passive: false });
    stage.addEventListener("mousedown", (e) => { state.dragging = true; state.dsx = e.clientX; state.dsy = e.clientY; state.dox = state.panX; state.doy = state.panY; });
    window.addEventListener("mousemove", (e) => { if (state.dragging) { state.panX = state.dox + (e.clientX - state.dsx); state.panY = state.doy + (e.clientY - state.dsy); apply(); } });
    window.addEventListener("mouseup", () => { state.dragging = false; });
    const fb = $("btn-v-fit"); if (fb) fb.addEventListener("click", fit);
  }

  function renderMain() {
    const q = state.search.trim().toLowerCase();
    const mc = $("main-content");

    if (state.mod === "watershed" && D.watershed) {
      const cells = D.watershed.cells.filter((c) => c.area_um2 >= state.filterVal && (!q || ("#" + c.cell_id).includes(q)));
      const dir = state.sortDir === "asc" ? 1 : -1;
      const sortKey = ["cell_id","area_um2","perimeter_um","circularity","equiv_diameter_um","mean_intensity"].includes(state.sortKey) ? state.sortKey : "area_um2";
      cells.sort((a, b) => (a[sortKey] - b[sortKey]) * dir);
      const imgUrl = state.wsView === "labels" ? D.watershed.labelsUrl : (state.wsView === "edt" ? D.watershed.edtUrl : D.wsPreviewBase64);
      const selCell = D.watershed.cells.find((c) => c.cell_id === state.selectedCellId);

      // Build histogram + scatter SVGs
      const hCounts = D.watershed.summary.area_hist_counts || [];
      const maxH = Math.max(1, ...hCounts);
      const maxCellA = Math.max(10, ...cells.map((c) => c.area_um2));

      mc.innerHTML =
        '<div class="grid-2">' +
        '  <div class="panel" style="display:flex;flex-direction:column;gap:10px;">' +
        '    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">' +
        '      <div class="tab-bar">' +
        '        <button type="button" class="tab-btn ' + (state.wsView === "labels" ? "active" : "") + '" data-wsv="labels">Split Labels</button>' +
        '        <button type="button" class="tab-btn ' + (state.wsView === "edt" ? "active" : "") + '" data-wsv="edt">EDT Distance Heatmap</button>' +
        (D.wsPreviewBase64 ? '<button type="button" class="tab-btn ' + (state.wsView === "source" ? "active" : "") + '" data-wsv="source">Source</button>' : '') +
        '      </div>' +
        '      <button type="button" class="btn" id="btn-v-fit">Fit</button>' +
        '    </div>' +
        '    <div class="stage-wrap" id="v-stage"><div class="zoom-pill" id="v-zoom">100%</div>' +
        '      <div class="stage-xform" id="v-xform"><img id="v-img" src="' + imgUrl + '" alt="Watershed Overlay" />' +
        '        <svg viewBox="0 0 ' + D.watershed.summary.width + ' ' + D.watershed.summary.height + '">' +
        (selCell ? '<circle cx="' + selCell.centroid_x + '" cy="' + selCell.centroid_y + '" r="' + Math.max(8, D.watershed.summary.width / 55) + '" fill="rgba(245,185,66,0.22)" stroke="#f5b942" stroke-width="2.5"/>' : '') +
        '        </svg></div></div>' +
        '  </div>' +
        '  <div style="display:flex;flex-direction:column;gap:12px;">' +
        '    <div class="panel card"><div style="font-size:12px;font-weight:700;margin-bottom:8px;">Cell Area Histogram (µm²)</div>' +
        '      <svg viewBox="0 0 320 155" style="width:100%;height:155px;">' +
        hCounts.map((cnt, i) => {
          const bw = 300 / Math.max(1, hCounts.length);
          const bh = (cnt / maxH) * 115;
          return '<rect x="' + (10 + i * bw + 1) + '" y="' + (135 - bh) + '" width="' + Math.max(4, bw - 3) + '" height="' + bh + '" rx="3" fill="#20c997" fill-opacity="0.82"><title>' + esc(D.watershed.summary.area_hist_labels[i] || "") + ' µm²: ' + cnt + '</title></rect>';
        }).join("") +
        '      </svg></div>' +
        '    <div class="panel card"><div style="font-size:12px;font-weight:700;margin-bottom:8px;">Area (µm²) vs Circularity</div>' +
        '      <svg viewBox="0 0 320 155" style="width:100%;height:155px;background:rgba(0,0,0,0.16);border-radius:8px;">' +
        cells.slice(0, 500).map((c) => {
          const x = 18 + (c.area_um2 / maxCellA) * 285;
          const y = 140 - Math.min(1, Math.max(0, c.circularity)) * 124;
          return '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (c.cell_id === state.selectedCellId ? 5 : 3) + '" fill="' + (c.cell_id === state.selectedCellId ? "#f5b942" : "#32d5e8") + '" fill-opacity="0.82"><title>Cell #' + c.cell_id + ': ' + c.area_um2.toFixed(1) + ' µm²</title></circle>';
        }).join("") +
        '      </svg></div>' +
        '  </div>' +
        '</div>' +
        '<div class="panel" style="margin-top:16px;">' +
        '  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
        '    <strong>Segmented Cells (' + cells.length + ' visible)</strong>' +
        '    <span style="font-size:11.5px;color:var(--text-3);">Click any row to highlight cell centroid</span>' +
        '  </div>' +
        '  <div class="table-scroll" style="max-height:340px;overflow-y:auto;"><table><thead><tr>' +
        [["cell_id","Cell #"],["area_um2","Area (µm²)"],["perimeter_um","Perim (µm)"],["circularity","Circularity"],["equiv_diameter_um","Diam (µm)"],["mean_intensity","Mean Int"]].map(([k, lbl]) =>
          '<th scope="col"' + (sortKey === k ? ' aria-sort="' + (state.sortDir === "asc" ? "ascending" : "descending") + '"' : '') + '><button type="button" class="sort-btn" data-sk="' + k + '">' + lbl + '<span class="sort-ind"></span></button></th>'
        ).join("") +
        '  </tr></thead><tbody>' +
        cells.slice(0, 250).map((c) =>
          '<tr class="data-row ' + (c.cell_id === state.selectedCellId ? "selected" : "") + '" data-cid="' + c.cell_id + '">' +
          '<td style="font-family:monospace;font-weight:700;color:var(--emerald);">#' + c.cell_id + '</td>' +
          '<td style="font-family:monospace;">' + c.area_um2.toFixed(2) + '</td>' +
          '<td style="font-family:monospace;">' + c.perimeter_um.toFixed(2) + '</td>' +
          '<td style="font-family:monospace;">' + c.circularity.toFixed(3) + '</td>' +
          '<td style="font-family:monospace;">' + c.equiv_diameter_um.toFixed(2) + '</td>' +
          '<td style="font-family:monospace;">' + c.mean_intensity.toFixed(1) + '</td></tr>'
        ).join("") +
        '  </tbody></table></div>' +
        '</div>';

      wireViewport("v-stage", "v-xform", "v-img", "v-zoom", D.watershed.summary.width, D.watershed.summary.height);
      mc.querySelectorAll("button[data-wsv]").forEach((b) => b.addEventListener("click", () => { state.wsView = b.getAttribute("data-wsv"); renderMain(); }));
      mc.querySelectorAll("button[data-sk]").forEach((b) => b.addEventListener("click", () => {
        const k = b.getAttribute("data-sk");
        if (state.sortKey === k) state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
        else { state.sortKey = k; state.sortDir = "desc"; }
        renderMain();
      }));
      mc.querySelectorAll("tr[data-cid]").forEach((tr) => tr.addEventListener("click", () => { state.selectedCellId = Number(tr.getAttribute("data-cid")); renderMain(); }));
    } else if (state.mod === "skeleton" && D.skel) {
      const branches = D.skel.stats.branches.filter((b) => b.length_um >= state.filterVal && (!q || ("#" + b.id).includes(q) || (b.is_closed_loop && "loop".includes(q))));
      const selB = D.skel.stats.branches.find((b) => b.id === state.selectedBranchId);
      const imgUrl = state.skelView === "overlay" ? D.skel.overlayUrl : (state.skelView === "skel" ? D.skel.skeletonOnlyUrl : D.maskPreviewBase64);

      mc.innerHTML =
        '<div class="grid-2">' +
        '  <div class="panel" style="display:flex;flex-direction:column;gap:10px;">' +
        '    <div style="display:flex;justify-content:space-between;align-items:center;">' +
        '      <div class="tab-bar">' +
        '        <button type="button" class="tab-btn ' + (state.skelView === "overlay" ? "active" : "") + '" data-skv="overlay">Topology Overlay</button>' +
        '        <button type="button" class="tab-btn ' + (state.skelView === "skel" ? "active" : "") + '" data-skv="skel">Isolated Skeleton</button>' +
        (D.maskPreviewBase64 ? '<button type="button" class="tab-btn ' + (state.skelView === "source" ? "active" : "") + '" data-skv="source">Source</button>' : '') +
        '      </div>' +
        '      <button type="button" class="btn" id="btn-v-fit">Fit</button>' +
        '    </div>' +
        '    <div class="stage-wrap" id="s-stage"><div class="zoom-pill" id="s-zoom">100%</div>' +
        '      <div class="stage-xform" id="s-xform"><img id="s-img" src="' + imgUrl + '" alt="Skeleton Topology" />' +
        '        <svg viewBox="0 0 ' + D.skel.width + ' ' + D.skel.height + '">' +
        (selB && selB.points.length > 1 ? '<polyline fill="none" stroke="#facc15" stroke-width="' + Math.max(2, D.skel.width / 110) + '" points="' + selB.points.map((p) => p.x + "," + p.y).join(" ") + '"/>' : '') +
        '        </svg></div></div>' +
        '  </div>' +
        '  <div class="panel" style="display:flex;flex-direction:column;gap:10px;">' +
        '    <div style="display:flex;justify-content:space-between;"><strong>Traced Branches (' + branches.length + ')</strong><span style="font-size:11px;color:var(--text-3);">Click branch to highlight path</span></div>' +
        '    <div class="table-scroll" style="max-height:430px;overflow-y:auto;"><table><thead><tr><th>Branch</th><th>Length (µm)</th><th>Tortuosity</th><th>Endpoints</th></tr></thead><tbody>' +
        branches.slice(0, 250).map((b) =>
          '<tr class="data-row ' + (b.id === state.selectedBranchId ? "selected" : "") + '" data-bid="' + b.id + '">' +
          '<td style="font-family:monospace;font-weight:700;color:var(--accent);">#' + b.id + (b.is_closed_loop ? ' (Loop)' : '') + '</td>' +
          '<td style="font-family:monospace;color:var(--emerald);">' + b.length_um.toFixed(2) + '</td>' +
          '<td style="font-family:monospace;color:var(--amber);">' + b.tortuosity.toFixed(3) + '</td>' +
          '<td style="font-family:monospace;color:var(--text-3);">(' + b.start.x + ',' + b.start.y + ') → (' + b.end.x + ',' + b.end.y + ')</td></tr>'
        ).join("") +
        '    </tbody></table></div>' +
        '  </div>' +
        '</div>';

      wireViewport("s-stage", "s-xform", "s-img", "s-zoom", D.skel.width, D.skel.height);
      mc.querySelectorAll("button[data-skv]").forEach((b) => b.addEventListener("click", () => { state.skelView = b.getAttribute("data-skv"); renderMain(); }));
      mc.querySelectorAll("tr[data-bid]").forEach((tr) => tr.addEventListener("click", () => { state.selectedBranchId = Number(tr.getAttribute("data-bid")); renderMain(); }));
    } else if (state.mod === "histo") {
      const bins = D.sciHistogramBins || [];
      const maxB = Math.max(1, ...bins);
      mc.innerHTML =
        '<div class="charts-row">' +
        '  <div class="panel card"><strong>Intensity Histogram</strong>' +
        (bins.length ? '<svg viewBox="0 0 300 120" style="width:100%;height:140px;margin-top:8px;">' + bins.map((v, i) => {
          const bw = 300 / bins.length, bh = (v / maxB) * 105;
          return '<rect x="' + (i * bw) + '" y="' + (112 - bh) + '" width="' + Math.max(1, bw - 0.5) + '" height="' + bh + '" fill="var(--accent)" fill-opacity="0.8"/>';
        }).join("") + '</svg>' : '<p style="color:var(--text-3);font-size:12px;">No histogram loaded.</p>') +
        '  </div>' +
        '  <div class="panel card"><strong>Deconvolution Optical Density</strong>' +
        (D.histoDeconvStats.length ? '<div style="display:grid;gap:8px;margin-top:8px;">' + D.histoDeconvStats.map((s) =>
          '<div class="card" style="display:flex;justify-content:space-between;"><span>' + esc(s.stain_name) + '</span><strong style="font-family:monospace;color:var(--accent);">Mean OD: ' + s.mean_od.toFixed(4) + '</strong></div>'
        ).join("") + '</div>' : '<p style="color:var(--text-3);font-size:12px;">No deconvolution stats.</p>') +
        '  </div>' +
        '</div>' +
        (D.histoFeatures.length ? '<div class="panel" style="margin-top:14px;"><strong>Histology Extracted Features (' + D.histoFeatures.length + ')</strong><div class="table-scroll" style="margin-top:8px;max-height:340px;overflow-y:auto;"><table><thead><tr><th>ID</th><th>Area (px²)</th><th>Area (µm²)</th><th>Circularity</th><th>Mean Int</th></tr></thead><tbody>' +
          D.histoFeatures.slice(0, 200).map((f) =>
            '<tr><td style="font-family:monospace;">#' + f.cell_id + '</td><td>' + f.area_px.toFixed(1) + '</td><td>' + (f.area_microns != null ? f.area_microns.toFixed(2) : "—") + '</td><td>' + f.circularity.toFixed(3) + '</td><td>' + f.mean_intensity.toFixed(1) + '</td></tr>'
          ).join("") +
        '</tbody></table></div></div>' : '');
    } else {
      const steps = (D.pipeline ? D.pipeline.steps : []).filter((s) => !q || s.command.toLowerCase().includes(q));
      mc.innerHTML =
        '<div class="grid-2">' +
        '  <div class="panel"><strong>Provenance Audit Log (' + steps.length + ' steps)</strong>' +
        '    <div class="table-scroll" style="margin-top:10px;max-height:380px;overflow-y:auto;"><table><thead><tr><th>#</th><th>Command</th><th>Duration</th><th>Status</th></tr></thead><tbody>' +
        (steps.length ? steps.map((s, idx) =>
          '<tr><td style="font-family:monospace;">' + (idx + 1) + '</td><td style="font-family:monospace;color:var(--accent);">' + esc(s.command) + '</td><td style="font-family:monospace;">' + s.execution_ms.toFixed(2) + ' ms</td><td class="' + (s.success ? "badge-ok" : "badge-err") + '">' + (s.success ? "SUCCESS" : "FAILED") + '</td></tr>'
        ).join("") : '<tr><td colspan="4" style="text-align:center;color:var(--text-3);padding:20px;">No provenance steps recorded.</td></tr>') +
        '    </tbody></table></div>' +
        '  </div>' +
        '  <div class="panel"><strong>Pathologist / Research Notes &amp; Reported Metrics</strong>' +
        '    <div class="card" style="margin-top:10px;font-size:12.5px;display:grid;gap:6px;">' +
        '      <div><b>Positive Biomarker Fraction:</b> ' + (D.reportInput.positive_fraction * 100).toFixed(1) + '%</div>' +
        '      <div><b>Notes:</b> ' + esc(D.notes || "No remarks added.") + '</div>' +
        '    </div>' +
        '  </div>' +
        '</div>';
    }
  }

  function renderAll() { renderKpis(); renderTabs(); renderMain(); }

  $("inp-search").addEventListener("input", (e) => { state.search = e.target.value; renderMain(); });
  $("rng-filter-val").addEventListener("input", (e) => {
    state.filterVal = Number(e.target.value);
    $("lbl-filter-val").textContent = (state.mod === "skeleton" ? "Min Length: " : "Min Area: ") + state.filterVal + (state.mod === "skeleton" ? " µm" : " µm²");
    renderMain();
  });

  $("btn-csv").addEventListener("click", () => {
    if (state.mod === "watershed" && D.watershed) {
      const hdr = "cell_id,area_px,area_um2,perimeter_um,circularity,equiv_diameter_um,centroid_x,centroid_y,mean_intensity\\n";
      const rows = D.watershed.cells.map((c) => [c.cell_id, c.area_px, c.area_um2.toFixed(3), c.perimeter_um.toFixed(3), c.circularity.toFixed(4), c.equiv_diameter_um.toFixed(3), c.centroid_x.toFixed(1), c.centroid_y.toFixed(1), c.mean_intensity.toFixed(2)].join(",")).join("\\n");
      dlFile(D.specimenId + "_cells.csv", "text/csv", hdr + rows);
    } else if (state.mod === "skeleton" && D.skel) {
      const hdr = "branch_id,is_loop,length_um,tortuosity,start_x,start_y,end_x,end_y\\n";
      const rows = D.skel.stats.branches.map((b) => [b.id, b.is_closed_loop, b.length_um.toFixed(2), b.tortuosity.toFixed(4), b.start.x, b.start.y, b.end.x, b.end.y].join(",")).join("\\n");
      dlFile(D.specimenId + "_branches.csv", "text/csv", hdr + rows);
    } else if (D.pipeline) {
      const hdr = "step,command,execution_ms,success,timestamp\\n";
      const rows = D.pipeline.steps.map((s, i) => [i + 1, '"' + s.command + '"', s.execution_ms.toFixed(2), s.success, s.timestamp].join(",")).join("\\n");
      dlFile(D.specimenId + "_audit.csv", "text/csv", hdr + rows);
    }
  });

  $("btn-json").addEventListener("click", () => {
    dlFile(D.specimenId + "_morphometry_report.json", "application/json", JSON.stringify({ specimenId: D.specimenId, slideName: D.slideName, reportInput: D.reportInput, skeletonStats: D.skel ? D.skel.stats : null, watershedSummary: D.watershed ? D.watershed.summary : null, pipeline: D.pipeline }, null, 2));
  });

  renderAll();
})();
</script>
</body>
</html>`;
}
