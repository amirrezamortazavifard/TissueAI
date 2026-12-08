import { BASE_REPORT_CSS, REPORT_BOOTSTRAP_JS, escapeHtmlText, escapeJsonForScriptTag } from "@/lib/htmlReportShared";
import { Measurement3D, SceneObject } from "@/stores/sceneStore";
import { MeshMorphometry } from "./meshMetrics";

export interface ThreeDReportObjectRow {
  object: SceneObject;
  metrics: MeshMorphometry | null;
}

export interface ThreeDHtmlReportInput {
  snapshotDataUrl: string;
  backgroundColor: string;
  objects: ThreeDReportObjectRow[];
  measurements: Measurement3D[];
}

export function buildThreeDHtmlReport(input: ThreeDHtmlReportInput): string {
  const rows = input.objects.map((entry, idx) => {
    const o = entry.object;
    const m = entry.metrics;
    return {
      idx: idx + 1,
      id: o.id,
      name: o.name,
      modelType: o.modelType,
      color: o.color,
      materialStyle: o.materialStyle || "standard",
      opacity: o.opacity ?? 0.92,
      visible: o.visible,
      position: o.position,
      scale: o.scale,
      boundsUm: m ? m.boundsUm : [0, 0, 0],
      surfaceAreaUm2: m ? m.surfaceAreaUm2 : 0,
      volumeUm3: m ? m.volumeUm3 : 0,
      triangleCount: m ? m.triangleCount : 0,
    };
  });

  const payload = {
    generatedAt: new Date().toLocaleString(),
    snapshotDataUrl: input.snapshotDataUrl,
    backgroundColor: input.backgroundColor,
    rows,
    measurements: input.measurements.map((m, idx) => ({
      idx: idx + 1,
      p1: m.p1,
      p2: m.p2,
      distanceUm: m.distanceUm,
    })),
  };

  const json = escapeJsonForScriptTag(payload);

  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>TissueAI 3D Cellular Morphometry Report (${rows.length} Objects)</title>
<style>
${BASE_REPORT_CSS}
.grid-2 { display: grid; grid-template-columns: 1.4fr 1fr; gap: 16px; }
@media (max-width: 1080px) { .grid-2 { grid-template-columns: 1fr; } }
.snap-box { background: #04070d; border-radius: 12px; border: 1px solid var(--border); overflow: hidden; display: flex; align-items: center; justify-content: center; min-height: 360px; }
.snap-box img { width: 100%; max-height: 460px; object-fit: contain; display: block; }
</style>
</head>
<body>
<div class="shell">
  <header class="panel topbar">
    <div class="brand">
      <div class="brand-badge" aria-hidden="true">3D</div>
      <div>
        <h1 style="margin:0;font-size:17px;font-weight:800;">TissueAI 3D Cellular Scene &amp; Morphometry Report</h1>
        <div class="meta-pills">
          <span class="pill">${rows.length} Scene Objects</span>
          <span class="pill">${input.measurements.length} 3D Ruler(s)</span>
          <span class="pill">Scale: 1 unit = 1 µm</span>
          <span class="pill">${escapeHtmlText(payload.generatedAt)}</span>
        </div>
      </div>
    </div>
    <div class="actions">
      <button type="button" class="btn" id="btn-theme">Theme: Dark</button>
      <button type="button" class="btn" id="btn-csv">Export 3D CSV</button>
      <button type="button" class="btn" id="btn-json">Export JSON</button>
      <button type="button" class="btn btn-primary" id="btn-print">Print / PDF</button>
    </div>
  </header>

  <section class="kpi-grid" id="kpi-grid"></section>

  <main class="grid-2">
    <section class="panel" style="display:flex;flex-direction:column;gap:10px;">
      <strong>3D Viewport Render Snapshot</strong>
      <div class="snap-box">
        ${input.snapshotDataUrl ? `<img src="${input.snapshotDataUrl}" alt="3D Scene Snapshot" />` : `<span style="color:var(--text-3);">No viewport render captured</span>`}
      </div>
    </section>

    <aside class="panel" style="display:flex;flex-direction:column;gap:14px;">
      <div>
        <strong>Top-Down Spatial Scatter (X–Z Plane, µm)</strong>
        <div id="xz-map" style="margin-top:8px;"></div>
      </div>
      <div>
        <strong>Relative Object Volumes (µm³)</strong>
        <div id="vol-bars" style="margin-top:8px;"></div>
      </div>
    </aside>
  </main>

  <section class="panel" style="display:flex;flex-direction:column;gap:10px;">
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;">
      <strong>Scene Structures Morphometry (<span id="obj-cnt"></span>)</strong>
      <div style="display:flex;gap:8px;align-items:center;">
        <search><input type="search" id="inp-search" placeholder="Search object name or type..." /></search>
        <select id="sel-kind">
          <option value="all">All Types</option>
          <option value="procedural">Procedural Biological</option>
          <option value="custom">Custom Imported Meshes</option>
        </select>
      </div>
    </div>
    <div class="table-scroll" style="max-height:380px;overflow-y:auto;">
      <table>
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Name</th>
            <th scope="col">Type</th>
            <th scope="col"><button type="button" class="sort-btn" data-sk="volumeUm3">Volume (µm³)<span class="sort-ind"></span></button></th>
            <th scope="col"><button type="button" class="sort-btn" data-sk="surfaceAreaUm2">Surface (µm²)<span class="sort-ind"></span></button></th>
            <th scope="col">Bounds W×H×D (µm)</th>
            <th scope="col">Position (X,Y,Z)</th>
          </tr>
        </thead>
        <tbody id="obj-tbody"></tbody>
      </table>
    </div>
  </section>

  ${input.measurements.length > 0 ? `<section class="panel">
    <strong>3D Distance Measurements (${input.measurements.length})</strong>
    <div class="table-scroll" style="margin-top:8px;">
      <table>
        <thead><tr><th>Ruler</th><th>Start (µm)</th><th>End (µm)</th><th>3D Distance (µm)</th></tr></thead>
        <tbody id="ruler-tbody"></tbody>
      </table>
    </div>
  </section>` : ""}
</div>

<script id="report-data" type="application/json">${json}</script>
<script>
(() => {
  const D = JSON.parse(document.getElementById("report-data").textContent);
${REPORT_BOOTSTRAP_JS}
  bindThemeAndPrint();

  const state = { search: "", kind: "all", sortKey: "volumeUm3", sortDir: "desc", selIdx: null };

  function getFiltered() {
    const q = state.search.trim().toLowerCase();
    const list = D.rows.filter((r) => {
      if (state.kind === "procedural" && r.modelType === "custom") return false;
      if (state.kind === "custom" && r.modelType !== "custom") return false;
      if (q && !(r.name + " " + r.modelType).toLowerCase().includes(q)) return false;
      return true;
    });
    const dir = state.sortDir === "asc" ? 1 : -1;
    list.sort((a, b) => (a[state.sortKey] - b[state.sortKey]) * dir);
    return list;
  }

  function renderAll() {
    const list = getFiltered();
    $("obj-cnt").textContent = list.length + " visible";
    const totalVol = list.reduce((s, r) => s + r.volumeUm3, 0);
    const totalArea = list.reduce((s, r) => s + r.surfaceAreaUm2, 0);
    const totalTris = list.reduce((s, r) => s + r.triangleCount, 0);

    const kpis = [
      ["Scene Objects", String(list.length), D.rows.filter((r) => r.visible).length + " visible in scene", "var(--accent)"],
      ["Total Volume", totalVol.toFixed(1) + " µm³", "Divergence mesh sum", "var(--emerald)"],
      ["Total Surface Area", totalArea.toFixed(1) + " µm²", totalTris.toLocaleString() + " polygons", "var(--amber)"],
      ["3D Rulers", String(D.measurements.length), D.measurements.length ? ("Avg: " + (D.measurements.reduce((s,m)=>s+m.distanceUm,0)/D.measurements.length).toFixed(2) + " µm") : "No rulers placed", "var(--violet)"],
    ];
    $("kpi-grid").innerHTML = kpis.map(([l,v,s,c]) =>
      '<div class="panel card"><div class="kpi-label">' + esc(l) + '</div><div class="kpi-value" style="color:' + c + ';">' + esc(v) + '</div><div class="kpi-sub">' + esc(s) + '</div></div>'
    ).join("");

    // X-Z spatial map
    const maxSpan = Math.max(20, ...list.map((r) => Math.max(Math.abs(r.position[0]), Math.abs(r.position[2]))) * 1.25);
    $("xz-map").innerHTML =
      '<svg viewBox="0 0 280 200" style="width:100%;height:195px;background:var(--bg-card);border-radius:10px;border:1px solid var(--border);">' +
      '<line x1="140" y1="8" x2="140" y2="192" stroke="rgba(127,145,173,0.22)" stroke-dasharray="3,3"/>' +
      '<line x1="12" y1="100" x2="268" y2="100" stroke="rgba(127,145,173,0.22)" stroke-dasharray="3,3"/>' +
      list.map((r) => {
        const cx = 140 + (r.position[0] / maxSpan) * 118;
        const cy = 100 + (r.position[2] / maxSpan) * 82;
        const sel = state.selIdx === r.idx;
        return '<circle class="xz-pt" data-idx="' + r.idx + '" cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + (sel ? 7 : 5) + '" fill="' + esc(r.color) + '" stroke="' + (sel ? "#fff" : "#080d18") + '" stroke-width="1.5" style="cursor:pointer;"><title>' + esc(r.name) + ' (' + r.volumeUm3.toFixed(1) + ' µm³)</title></circle>';
      }).join("") +
      '</svg>';
    $("xz-map").querySelectorAll(".xz-pt").forEach((el) => el.addEventListener("click", () => { state.selIdx = Number(el.getAttribute("data-idx")); renderAll(); }));

    // Volume bars
    const maxV = Math.max(1, ...list.map((r) => r.volumeUm3));
    $("vol-bars").innerHTML = list.slice(0, 7).map((r) =>
      '<div style="margin-bottom:7px;"><div style="display:flex;justify-content:space-between;font-size:11.5px;"><span>' + esc(r.name) + '</span><b style="font-family:monospace;">' + r.volumeUm3.toFixed(1) + ' µm³</b></div>' +
      '<div style="height:6px;background:var(--bg-elev);border-radius:999px;margin-top:3px;overflow:hidden;"><div style="height:100%;width:' + ((r.volumeUm3 / maxV) * 100).toFixed(1) + '%;background:' + esc(r.color) + ';"></div></div></div>'
    ).join("") || '<span style="color:var(--text-3);font-size:12px;">No objects</span>';

    $("obj-tbody").innerHTML = list.length ? list.map((r) =>
      '<tr class="data-row ' + (state.selIdx === r.idx ? "selected" : "") + '" data-idx="' + r.idx + '">' +
      '<td style="font-family:monospace;">#' + r.idx + '</td>' +
      '<td><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:' + esc(r.color) + ';margin-right:6px;"></span><b>' + esc(r.name) + '</b></td>' +
      '<td style="font-family:monospace;color:var(--text-3);">' + esc(r.modelType) + '</td>' +
      '<td style="font-family:monospace;color:var(--emerald);font-weight:700;">' + r.volumeUm3.toFixed(2) + '</td>' +
      '<td style="font-family:monospace;color:var(--amber);">' + r.surfaceAreaUm2.toFixed(2) + '</td>' +
      '<td style="font-family:monospace;">' + r.boundsUm.map((x) => x.toFixed(1)).join("×") + '</td>' +
      '<td style="font-family:monospace;color:var(--text-3);">(' + r.position.map((x) => x.toFixed(1)).join(", ") + ')</td></tr>'
    ).join("") : '<tr><td colspan="7" style="text-align:center;color:var(--text-3);padding:16px;">No matching 3D objects.</td></tr>';
    $("obj-tbody").querySelectorAll("tr.data-row").forEach((tr) => tr.addEventListener("click", () => { state.selIdx = Number(tr.getAttribute("data-idx")); renderAll(); }));

    const rBody = $("ruler-tbody");
    if (rBody) {
      rBody.innerHTML = D.measurements.map((m) =>
        '<tr><td style="font-family:monospace;font-weight:700;color:var(--accent);">R' + m.idx + '</td>' +
        '<td style="font-family:monospace;">(' + m.p1.map((v)=>v.toFixed(2)).join(", ") + ')</td>' +
        '<td style="font-family:monospace;">(' + m.p2.map((v)=>v.toFixed(2)).join(", ") + ')</td>' +
        '<td style="font-family:monospace;font-weight:700;color:var(--emerald);">' + m.distanceUm.toFixed(2) + ' µm</td></tr>'
      ).join("");
    }
  }

  $("inp-search").addEventListener("input", (e) => { state.search = e.target.value; renderAll(); });
  $("sel-kind").addEventListener("change", (e) => { state.kind = e.target.value; renderAll(); });
  document.querySelectorAll("button.sort-btn").forEach((b) => b.addEventListener("click", () => {
    const k = b.getAttribute("data-sk");
    if (state.sortKey === k) state.sortDir = state.sortDir === "desc" ? "asc" : "desc"; else { state.sortKey = k; state.sortDir = "desc"; }
    document.querySelectorAll("th").forEach((th) => th.removeAttribute("aria-sort"));
    b.closest("th").setAttribute("aria-sort", state.sortDir === "asc" ? "ascending" : "descending");
    renderAll();
  }));
  $("btn-csv").addEventListener("click", () => {
    const hdr = "idx,name,type,volume_um3,surface_area_um2,bounds_x_um,bounds_y_um,bounds_z_um,pos_x,pos_y,pos_z\\n";
    const body = getFiltered().map((r) => [r.idx, '"' + r.name.replace(/"/g,'""') + '"', r.modelType, r.volumeUm3.toFixed(3), r.surfaceAreaUm2.toFixed(3), r.boundsUm[0].toFixed(2), r.boundsUm[1].toFixed(2), r.boundsUm[2].toFixed(2), r.position[0].toFixed(2), r.position[1].toFixed(2), r.position[2].toFixed(2)].join(",")).join("\\n");
    dlFile("tissueai_3d_morphometry.csv", "text/csv", hdr + body);
  });
  $("btn-json").addEventListener("click", () => dlFile("tissueai_3d_report.json", "application/json", JSON.stringify({ rows: getFiltered(), measurements: D.measurements }, null, 2)));

  renderAll();
})();
</script>
</body>
</html>`;
}
