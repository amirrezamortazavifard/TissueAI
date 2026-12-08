import { BASE_REPORT_CSS, REPORT_BOOTSTRAP_JS, escapeHtmlText, escapeJsonForScriptTag } from "../../../lib/htmlReportShared";
import { DetectionImageInfo, DetectionInfo, LastRunSummary, getClassColor } from "./types";

export interface AgentChatTranscriptItem {
  id: string;
  role: string;
  text: string;
  timestamp: string;
}

export interface AgentWorkspaceHtmlReportInput {
  slidePath: string | null;
  imageInfo: DetectionImageInfo | null;
  selectedModel: string;
  detections: DetectionInfo[];
  lastRun: LastRunSummary | null;
  threadTitle: string;
  messages: AgentChatTranscriptItem[];
}

export function buildAgentWorkspaceHtmlReport(
  input: AgentWorkspaceHtmlReportInput
): string {
  const slideName =
    input.slidePath?.split("\\").pop()?.split("/").pop() || "Agent_Workspace_Session";

  const payload = {
    generatedAt: new Date().toLocaleString(),
    slideName,
    selectedModel: input.selectedModel || "AI Vision + Copilot",
    threadTitle: input.threadTitle || "Pathology Copilot Session",
    imageInfo: input.imageInfo
      ? {
          width: input.imageInfo.width,
          height: input.imageInfo.height,
          format: input.imageInfo.format,
          isCalibrated: input.imageInfo.is_calibrated,
          mppX: input.imageInfo.mpp_x,
          mppY: input.imageInfo.mpp_y,
          dataUrl: input.imageInfo.preview_data_url,
        }
      : null,
    lastRun: input.lastRun,
    detections: input.detections.map((d) => ({
      index: d.index,
      label: d.label,
      confidence: d.confidence,
      classId: d.original_box.class_id,
      cx: d.original_box.x,
      cy: d.original_box.y,
      w: d.original_box.width,
      h: d.original_box.height,
      color: getClassColor(d.original_box.class_id),
    })),
    messages: input.messages,
  };

  const json = escapeJsonForScriptTag(payload);

  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>TissueAI Agent &amp; Slide Report — ${escapeHtmlText(slideName)}</title>
<style>
${BASE_REPORT_CSS}
.grid-2 { display: grid; grid-template-columns: 1.35fr 1fr; gap: 16px; }
@media (max-width: 1080px) { .grid-2 { grid-template-columns: 1fr; } }
.stage-wrap {
  position: relative; height: 500px; background: #04070d; border-radius: 12px;
  border: 1px solid var(--border); overflow: hidden; cursor: grab; user-select: none;
}
[data-theme="light"] .stage-wrap { background: #dbe3ef; }
.stage-xform { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
.stage-xform img { display: block; max-width: none; pointer-events: none; }
.stage-xform svg { position: absolute; inset: 0; overflow: visible; }
.zoom-pill { position: absolute; top: 10px; left: 10px; z-index: 6; font-size: 11px; padding: 3px 8px; border-radius: 7px; background: rgba(7,11,20,0.86); color: #eef4ff; border: 1px solid rgba(255,255,255,0.14); font-family: ui-monospace, monospace; pointer-events: none; }
.chat-scroll { max-height: 500px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; }
.msg-card { padding: 11px 13px; border-radius: 11px; border: 1px solid var(--border); background: var(--bg-card); font-size: 12.5px; }
.msg-user { border-left: 3px solid var(--accent); }
.msg-assistant { border-left: 3px solid var(--emerald); }
.msg-body { white-space: pre-wrap; margin-top: 4px; color: var(--text-1); }
</style>
</head>
<body>
<div class="shell">
  <header class="panel topbar">
    <div class="brand">
      <div class="brand-badge" aria-hidden="true">AI</div>
      <div>
        <h1 style="margin:0;font-size:17px;font-weight:800;">TissueAI Agent Workspace &amp; Copilot Report</h1>
        <div class="meta-pills">
          <span class="pill" id="aw-slide"></span>
          <span class="pill" id="aw-model"></span>
          <span class="pill" id="aw-thread"></span>
          <span class="pill" id="aw-date"></span>
        </div>
      </div>
    </div>
    <div class="actions">
      <button type="button" class="btn" id="btn-theme">Theme: Dark</button>
      <button type="button" class="btn" id="btn-csv">Export ROIs CSV</button>
      <button type="button" class="btn" id="btn-json">Export Session JSON</button>
      <button type="button" class="btn btn-primary" id="btn-print">Print / PDF</button>
    </div>
  </header>

  <section class="kpi-grid" id="kpi-grid"></section>

  <section class="panel no-print" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;">
    <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
      <search><input type="search" id="inp-search" placeholder="Filter ROIs or chat findings..." /></search>
      <label style="font-size:11.5px;color:var(--text-3);display:flex;align-items:center;gap:6px;">
        <span>Min Conf: <b id="lbl-conf">0%</b></span>
        <input type="range" id="rng-conf" min="0" max="95" step="5" value="0" style="width:110px;" />
      </label>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:6px;" id="cls-chips"></div>
  </section>

  <main class="grid-2">
    <section class="panel" style="display:flex;flex-direction:column;gap:10px;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong>WSI Slide &amp; AI ROIs</strong>
        <button type="button" class="btn" id="btn-fit">Fit</button>
      </div>
      <div class="stage-wrap" id="aw-stage">
        <div class="zoom-pill" id="aw-zoom">100%</div>
        <div class="stage-xform" id="aw-xform">
          <img id="aw-img" alt="Slide" />
          <svg id="aw-svg"></svg>
        </div>
      </div>
    </section>

    <aside class="panel" style="display:flex;flex-direction:column;gap:10px;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong>AI Copilot Consultation Transcript</strong>
        <span class="pill" id="msg-cnt">0 msgs</span>
      </div>
      <div class="chat-scroll" id="chat-list"></div>
    </aside>
  </main>

  <section class="panel" id="roi-table-panel"></section>
</div>

<script id="report-data" type="application/json">${json}</script>
<script>
(() => {
  const D = JSON.parse(document.getElementById("report-data").textContent);
${REPORT_BOOTSTRAP_JS}
  bindThemeAndPrint();

  $("aw-slide").textContent = "Slide: " + D.slideName;
  $("aw-model").textContent = "Detector: " + D.selectedModel;
  $("aw-thread").textContent = "Thread: " + D.threadTitle;
  $("aw-date").textContent = D.generatedAt;

  const state = {
    search: "",
    minConf: 0,
    hiddenClasses: new Set(),
    selIdx: null,
    zoom: 1, panX: 0, panY: 0, dragging: false, dsx: 0, dsy: 0, dox: 0, doy: 0,
  };

  const allClasses = [];
  const seen = new Set();
  for (const d of D.detections) {
    if (!seen.has(d.classId)) { seen.add(d.classId); allClasses.push({ id: d.classId, name: d.label, color: d.color }); }
  }

  function getFilteredDets() {
    const q = state.search.trim().toLowerCase();
    return D.detections.filter((d) => {
      if (d.confidence * 100 < state.minConf) return false;
      if (state.hiddenClasses.has(d.classId)) return false;
      if (q && !d.label.toLowerCase().includes(q) && !("#" + d.index).includes(q)) return false;
      return true;
    });
  }

  function renderChips() {
    $("cls-chips").innerHTML = allClasses.map((c) =>
      '<button type="button" class="btn ' + (!state.hiddenClasses.has(c.id) ? "active" : "") + '" data-cid="' + c.id + '"><span style="width:8px;height:8px;border-radius:50%;background:' + esc(c.color) + ';"></span>' + esc(c.name) + '</button>'
    ).join("");
    $("cls-chips").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
      const id = Number(b.getAttribute("data-cid"));
      if (state.hiddenClasses.has(id)) state.hiddenClasses.delete(id); else state.hiddenClasses.add(id);
      renderAll();
    }));
  }

  function renderKpis(dets) {
    const avgC = dets.length ? (dets.reduce((s, d) => s + d.confidence, 0) / dets.length) * 100 : 0;
    const areaMm2 = D.imageInfo && D.imageInfo.isCalibrated && D.imageInfo.mppX > 0
      ? ((D.imageInfo.width * D.imageInfo.mppX) / 1000) * ((D.imageInfo.height * D.imageInfo.mppY) / 1000)
      : null;
    const cards = [
      ["Visible Objects", String(dets.length), D.lastRun ? ("Raw: " + D.lastRun.rawCandidateCount) : "Detection ROIs", "var(--accent)"],
      ["Mean Confidence", dets.length ? avgC.toFixed(1) + "%" : "—", "Threshold ≥ " + state.minConf + "%", "var(--emerald)"],
      ["Spatial Density", areaMm2 ? (dets.length / areaMm2).toFixed(1) + " /mm²" : "N/A", areaMm2 ? (areaMm2.toFixed(2) + " mm² slide area") : "Uncalibrated pixels", "var(--amber)"],
      ["AI Chat Exchanges", String(D.messages.length), D.threadTitle, "var(--violet)"],
    ];
    $("kpi-grid").innerHTML = cards.map(([l,v,s,clr]) =>
      '<div class="panel card"><div class="kpi-label">' + esc(l) + '</div><div class="kpi-value" style="color:' + clr + ';">' + esc(v) + '</div><div class="kpi-sub">' + esc(s) + '</div></div>'
    ).join("");
  }

  const stage = $("aw-stage"), xf = $("aw-xform"), img = $("aw-img"), svg = $("aw-svg");
  function applyTf() { xf.style.transform = "translate(" + state.panX + "px," + state.panY + "px) scale(" + state.zoom + ")"; $("aw-zoom").textContent = Math.round(state.zoom * 100) + "%"; }
  function fit() {
    if (!D.imageInfo) return;
    const sw = stage.clientWidth || 640, sh = stage.clientHeight || 480;
    const iw = img.naturalWidth || D.imageInfo.width || 1, ih = img.naturalHeight || D.imageInfo.height || 1;
    state.zoom = Math.max(0.08, Math.min((sw - 24) / iw, (sh - 24) / ih, 3));
    state.panX = (sw - iw * state.zoom) / 2; state.panY = (sh - ih * state.zoom) / 2; applyTf();
  }

  function renderOverlay(dets) {
    if (!D.imageInfo) { svg.innerHTML = ""; return; }
    const iw = img.naturalWidth || D.imageInfo.width, ih = img.naturalHeight || D.imageInfo.height;
    svg.setAttribute("viewBox", "0 0 " + iw + " " + ih);
    const sx = iw / Math.max(1, D.imageInfo.width), sy = ih / Math.max(1, D.imageInfo.height);
    svg.innerHTML = dets.slice(0, 1200).map((d) => {
      const x = (d.cx - d.w / 2) * sx, y = (d.cy - d.h / 2) * sy, w = d.w * sx, h = d.h * sy;
      const sel = state.selIdx === d.index;
      return '<rect class="bx" data-idx="' + d.index + '" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + esc(d.color) + '" fill-opacity="' + (sel ? 0.3 : 0.08) + '" stroke="' + esc(d.color) + '" stroke-width="' + (sel ? 3 : 1.5) + '" style="cursor:pointer;"><title>#' + d.index + ' ' + esc(d.label) + ' (' + (d.confidence * 100).toFixed(1) + '%)</title></rect>';
    }).join("");
    svg.querySelectorAll(".bx").forEach((el) => el.addEventListener("click", (e) => { e.stopPropagation(); state.selIdx = Number(el.getAttribute("data-idx")); renderAll(); }));
  }

  function renderChat() {
    const q = state.search.trim().toLowerCase();
    const msgs = D.messages.filter((m) => !q || m.text.toLowerCase().includes(q) || m.role.toLowerCase().includes(q));
    $("msg-cnt").textContent = msgs.length + " msgs";
    $("chat-list").innerHTML = msgs.length ? msgs.map((m) =>
      '<div class="msg-card ' + (m.role === "user" ? "msg-user" : "msg-assistant") + '">' +
      '<div style="display:flex;justify-content:space-between;font-size:11px;color:var(--text-3);"><strong style="color:' + (m.role === "user" ? "var(--accent)" : "var(--emerald)") + ';text-transform:uppercase;">' + esc(m.role) + '</strong><span>' + esc(m.timestamp) + '</span></div>' +
      '<div class="msg-body">' + esc(m.text) + '</div></div>'
    ).join("") : '<div style="color:var(--text-3);font-size:12px;">No chat messages captured in active thread.</div>';
  }

  function renderTable(dets) {
    $("roi-table-panel").innerHTML =
      '<strong>Detected ROIs (' + dets.length + ')</strong>' +
      '<div class="table-scroll" style="margin-top:8px;max-height:320px;overflow-y:auto;"><table><thead><tr><th>#</th><th>Class</th><th>Confidence</th><th>Center (X, Y)</th><th>Size (px)</th></tr></thead><tbody>' +
      (dets.length ? dets.slice(0, 250).map((d) =>
        '<tr class="data-row ' + (state.selIdx === d.index ? "selected" : "") + '" data-idx="' + d.index + '">' +
        '<td style="font-family:monospace;font-weight:700;color:' + esc(d.color) + ';">#' + d.index + '</td>' +
        '<td>' + esc(d.label) + '</td>' +
        '<td style="font-family:monospace;">' + (d.confidence * 100).toFixed(1) + '%</td>' +
        '<td style="font-family:monospace;color:var(--text-3);">(' + Math.round(d.cx) + ', ' + Math.round(d.cy) + ')</td>' +
        '<td style="font-family:monospace;">' + Math.round(d.w) + '×' + Math.round(d.h) + '</td></tr>'
      ).join("") : '<tr><td colspan="5" style="text-align:center;color:var(--text-3);padding:16px;">No detected ROIs.</td></tr>') +
      '</tbody></table></div>';
    $("roi-table-panel").querySelectorAll("tr.data-row").forEach((tr) => tr.addEventListener("click", () => {
      state.selIdx = Number(tr.getAttribute("data-idx"));
      const det = D.detections.find((x) => x.index === state.selIdx);
      if (det && D.imageInfo) {
        const iw = img.naturalWidth || D.imageInfo.width, ih = img.naturalHeight || D.imageInfo.height;
        const sx = iw / Math.max(1, D.imageInfo.width), sy = ih / Math.max(1, D.imageInfo.height);
        state.zoom = Math.max(state.zoom, 1.5);
        state.panX = (stage.clientWidth || 640) / 2 - det.cx * sx * state.zoom;
        state.panY = (stage.clientHeight || 480) / 2 - det.cy * sy * state.zoom;
        applyTf();
      }
      renderAll();
    }));
  }

  function renderAll() {
    const dets = getFilteredDets();
    renderChips();
    renderKpis(dets);
    renderOverlay(dets);
    renderChat();
    renderTable(dets);
  }

  if (D.imageInfo && D.imageInfo.dataUrl) {
    img.onload = () => { fit(); renderAll(); };
    img.src = D.imageInfo.dataUrl;
    if (img.complete && img.naturalWidth) { fit(); }
  }
  $("btn-fit").addEventListener("click", fit);
  stage.addEventListener("wheel", (e) => {
    e.preventDefault(); const r = stage.getBoundingClientRect(); const mx = e.clientX - r.left, my = e.clientY - r.top;
    const f = e.deltaY < 0 ? 1.15 : 1 / 1.15; const nz = Math.max(0.08, Math.min(14, state.zoom * f)); const ratio = nz / state.zoom;
    state.panX = mx - (mx - state.panX) * ratio; state.panY = my - (my - state.panY) * ratio; state.zoom = nz; applyTf();
  }, { passive: false });
  stage.addEventListener("mousedown", (e) => { state.dragging = true; state.dsx = e.clientX; state.dsy = e.clientY; state.dox = state.panX; state.doy = state.panY; });
  window.addEventListener("mousemove", (e) => { if (state.dragging) { state.panX = state.dox + (e.clientX - state.dsx); state.panY = state.doy + (e.clientY - state.dsy); applyTf(); } });
  window.addEventListener("mouseup", () => { state.dragging = false; });

  $("inp-search").addEventListener("input", (e) => { state.search = e.target.value; renderAll(); });
  $("rng-conf").addEventListener("input", (e) => { state.minConf = Number(e.target.value); $("lbl-conf").textContent = state.minConf + "%"; renderAll(); });
  $("btn-csv").addEventListener("click", () => {
    const hdr = "id,class_name,confidence,cx,cy,w,h\\n";
    const rows = getFilteredDets().map((d) => [d.index, '"' + d.label + '"', d.confidence.toFixed(4), d.cx, d.cy, d.w, d.h].join(",")).join("\\n");
    dlFile(D.slideName.replace(/\\.[^.]+$/, "") + "_agent_rois.csv", "text/csv", hdr + rows);
  });
  $("btn-json").addEventListener("click", () => {
    dlFile("agent_workspace_session.json", "application/json", JSON.stringify({ slideName: D.slideName, model: D.selectedModel, detections: getFilteredDets(), messages: D.messages }, null, 2));
  });

  renderAll();
})();
</script>
</body>
</html>`;
}
