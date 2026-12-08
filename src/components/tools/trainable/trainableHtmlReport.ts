import { BASE_REPORT_CSS, REPORT_BOOTSTRAP_JS, escapeHtmlText, escapeJsonForScriptTag } from "../../../lib/htmlReportShared";
import {
  DetectionBoxResult,
  ImageItem,
  LabelmeShape,
  PixelOverlayPredictionResult,
  TrainArch,
  TrainableModelMetadata,
  TrainingClass,
  shapeToPixelBox,
} from "./types";

export interface TrainableHtmlReportInput {
  activeTab: "annotate" | "train" | "predict";
  images: ImageItem[];
  activeImage: ImageItem | null;
  activeImageDataUrl: string;
  classes: TrainingClass[];
  gtShapes: LabelmeShape[];
  detectionArch: TrainArch;
  yoloxSettings: {
    model_size: string;
    epochs: number;
    batch_size: number;
    learning_rate: number;
    optimizer: string;
    weight_decay: number;
    image_size: number;
    val_split: number;
    augment: boolean;
    patience: number;
  };
  lossHistory: number[];
  valLossHistory: number[];
  currentEpoch: number;
  totalEpochs: number;
  latestValMap: number | null;
  bestValLoss: number | null;
  elapsedMs: number;
  trainLogs: string[];
  inferArch: TrainArch;
  predModelPath: string;
  predMeta: TrainableModelMetadata | null;
  confThreshold: number;
  nmsThreshold: number;
  detectedBoxes: DetectionBoxResult[];
  pixelResult: PixelOverlayPredictionResult | null;
  batchSummary: Array<{ name: string; count: number }>;
}

export function buildTrainableHtmlReport(input: TrainableHtmlReportInput): string {
  const slideName = input.activeImage?.name || input.images[0]?.name || "Trainable_Session";
  const imgW = input.activeImage?.width || input.pixelResult?.width || 1000;
  const imgH = input.activeImage?.height || input.pixelResult?.height || 1000;

  const gtBoxes = input.gtShapes
    .filter((s) => s.visible)
    .map((s) => {
      const b = shapeToPixelBox(s, imgW, imgH);
      if (!b) return null;
      return {
        label: s.label,
        color: s.color || "#20c997",
        x1: b.x1,
        y1: b.y1,
        x2: b.x2,
        y2: b.y2,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const payload = {
    generatedAt: new Date().toLocaleString(),
    activeTab: input.activeTab,
    slideName,
    imgW,
    imgH,
    activeImageDataUrl: input.activeImageDataUrl || "",
    dataset: {
      totalImages: input.images.length,
      annotatedImages: input.images.filter((i) => i.has_labels || (i.label_count ?? 0) > 0).length,
      classes: input.classes,
      batchSummary: input.batchSummary,
    },
    training: {
      arch: input.detectionArch,
      settings: input.yoloxSettings,
      lossHistory: input.lossHistory,
      valLossHistory: input.valLossHistory,
      currentEpoch: input.currentEpoch,
      totalEpochs: input.totalEpochs,
      latestValMap: input.latestValMap,
      bestValLoss: input.bestValLoss,
      elapsedMs: input.elapsedMs,
      logs: input.trainLogs.slice(-400),
    },
    inference: {
      arch: input.inferArch,
      modelPath: input.predModelPath,
      modelMeta: input.predMeta,
      confThreshold: input.confThreshold,
      nmsThreshold: input.nmsThreshold,
      boxes: input.detectedBoxes.map((b, idx) => ({
        idx: idx + 1,
        classId: b.class_id,
        className: b.class_name,
        confidence: b.confidence,
        x1: b.x1,
        y1: b.y1,
        x2: b.x2,
        y2: b.y2,
      })),
      gtBoxes,
      pixelResult: input.pixelResult,
    },
  };

  const json = escapeJsonForScriptTag(payload);

  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>TissueAI Trainable Model &amp; Inference Report — ${escapeHtmlText(slideName)}</title>
<style>
${BASE_REPORT_CSS}
.grid-2 { display: grid; grid-template-columns: 1.45fr 1fr; gap: 16px; }
@media (max-width: 1080px) { .grid-2 { grid-template-columns: 1fr; } }
.stage-wrap {
  position: relative; height: 500px; background: #04070d; border-radius: 12px;
  border: 1px solid var(--border); overflow: hidden; cursor: grab; user-select: none;
}
[data-theme="light"] .stage-wrap { background: #dbe3ef; }
.stage-xform { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
.stage-xform img.base { display: block; max-width: none; pointer-events: none; }
.stage-xform img.mask { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.stage-xform svg { position: absolute; inset: 0; overflow: visible; }
.zoom-pill { position: absolute; top: 10px; left: 10px; z-index: 6; font-size: 11px; padding: 3px 8px; border-radius: 7px; background: rgba(7,11,20,0.86); color: #eef4ff; border: 1px solid rgba(255,255,255,0.14); font-family: ui-monospace, monospace; pointer-events: none; }
.log-box { max-height: 290px; overflow-y: auto; background: var(--bg-card); border: 1px solid var(--border); border-radius: 10px; padding: 10px; font-family: ui-monospace, monospace; font-size: 11.5px; color: var(--emerald); }
.thumb-cv { width: 40px; height: 40px; border-radius: 6px; border: 1px solid var(--border); background: #000; display: block; }
dialog#crop-dlg { padding: 0; border: 1px solid var(--border); border-radius: 15px; background: var(--bg-panel); color: var(--text-1); width: min(520px, 92vw); margin: auto; box-shadow: var(--shadow); }
dialog#crop-dlg:modal { overscroll-behavior: contain; }
dialog#crop-dlg::backdrop { background: rgba(0,0,0,0.74); backdrop-filter: blur(4px); overflow: hidden; overscroll-behavior: contain; }
</style>
</head>
<body>
<div class="shell">
  <header class="panel topbar">
    <div class="brand">
      <div class="brand-badge" aria-hidden="true">TR</div>
      <div>
        <h1 style="margin:0;font-size:17px;font-weight:800;">TissueAI Custom Model Training &amp; Evaluation Report</h1>
        <div class="meta-pills">
          <span class="pill" id="p-slide"></span>
          <span class="pill" id="p-arch"></span>
          <span class="pill" id="p-model"></span>
          <span class="pill" id="p-date"></span>
        </div>
      </div>
    </div>
    <div class="actions">
      <button type="button" class="btn" id="btn-theme">Theme: Dark</button>
      <button type="button" class="btn" id="btn-csv">Export CSV</button>
      <button type="button" class="btn" id="btn-json">Export JSON</button>
      <button type="button" class="btn btn-primary" id="btn-print">Print / PDF</button>
    </div>
  </header>

  <section class="kpi-grid" id="kpi-grid"></section>

  <section class="panel no-print" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;">
    <div class="tab-bar" id="view-tabs" role="tablist"></div>
    <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;" id="filter-controls">
      <search><input type="search" id="inp-search" placeholder="Search class or #ID..." /></search>
      <label style="font-size:11.5px;color:var(--text-3);display:flex;align-items:center;gap:6px;" id="wrap-conf">
        <span>Min Conf: <b id="lbl-conf">0%</b></span>
        <input type="range" id="rng-conf" min="0" max="95" step="5" value="0" style="width:110px;" />
      </label>
    </div>
  </section>

  <main id="main-area"></main>
</div>

<dialog id="crop-dlg" closedby="any" aria-labelledby="dlg-title">
  <div style="padding:16px;display:flex;flex-direction:column;gap:10px;">
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <h1 id="dlg-title" style="margin:0;font-size:15px;">Prediction Crop</h1>
      <button type="button" class="btn" id="dlg-close">Close</button>
    </div>
    <canvas id="dlg-canvas" width="360" height="300" style="width:100%;max-height:300px;background:#000;border-radius:10px;border:1px solid var(--border);object-fit:contain;"></canvas>
    <div id="dlg-meta" style="font-size:12px;color:var(--text-2);font-family:monospace;"></div>
  </div>
</dialog>

<script id="report-data" type="application/json">${json}</script>
<script>
(() => {
  const D = JSON.parse(document.getElementById("report-data").textContent);
${REPORT_BOOTSTRAP_JS}
  bindThemeAndPrint();

  const hasTrain = D.training.lossHistory.length > 0 || D.training.logs.length > 0;
  const hasInfer = D.inference.boxes.length > 0 || Boolean(D.inference.pixelResult) || D.dataset.batchSummary.length > 0;
  const views = [];
  if (hasInfer || D.activeImageDataUrl) views.push({ k: "infer", label: "Inference & Evaluation" });
  if (hasTrain || D.dataset.totalImages > 0) views.push({ k: "train", label: "Training Analytics & Dataset" });
  if (!views.length) views.push({ k: "train", label: "Dataset Summary" });

  const state = {
    view: D.activeTab === "train" && hasTrain ? "train" : views[0].k,
    search: "",
    minConf: 0,
    maskOpacity: 60,
    showPred: true,
    showGt: D.inference.gtBoxes.length > 0,
    hiddenClasses: new Set(),
    selIdx: null,
    zoom: 1, panX: 0, panY: 0, dragging: false, dsx: 0, dsy: 0, dox: 0, doy: 0,
  };

  $("p-slide").textContent = "Slide: " + D.slideName;
  $("p-arch").textContent = "Arch: " + String(D.inference.arch || D.training.arch).toUpperCase();
  $("p-model").textContent = D.inference.modelPath ? (D.inference.modelPath.split(/[/\\\\]/).pop()) : "Session Model";
  $("p-date").textContent = D.generatedAt;
  $("dlg-close").addEventListener("click", () => $("crop-dlg").close());

  const clsColor = (name) => {
    const found = (D.dataset.classes || []).find((c) => c.name === name);
    return found ? found.color : "#32d5e8";
  };

  function getFilteredBoxes() {
    const q = state.search.trim().toLowerCase();
    return D.inference.boxes.filter((b) => {
      if (b.confidence * 100 < state.minConf) return false;
      if (state.hiddenClasses.has(b.className)) return false;
      if (q && !b.className.toLowerCase().includes(q) && !("#" + b.idx).includes(q)) return false;
      return true;
    });
  }

  function renderKpis(boxes) {
    const t = D.training;
    const cards = [
      ["Dataset", D.dataset.annotatedImages + " / " + D.dataset.totalImages + " labeled", (D.dataset.classes || []).length + " defined classes", "var(--accent)"],
      ["Epoch Progress", t.currentEpoch + " / " + (t.totalEpochs || t.settings.epochs), t.bestValLoss != null ? ("Best Val Loss: " + t.bestValLoss.toFixed(4)) : "Training history", "var(--amber)"],
      [t.arch === "pixel_mlp" ? "Pixel Acc" : "Val F1@0.5", t.latestValMap != null ? ((t.latestValMap * 100).toFixed(1) + "%") : "—", t.lossHistory.length ? ("Last loss: " + t.lossHistory[t.lossHistory.length - 1].toFixed(4)) : "Awaiting run", "var(--emerald)"],
      ["Predictions", D.inference.pixelResult ? (D.inference.pixelResult.class_stats.length + " pixel classes") : (boxes.length + " boxes"), D.dataset.batchSummary.length ? (D.dataset.batchSummary.length + " batch images") : "Active slide", "var(--violet)"],
    ];
    $("kpi-grid").innerHTML = cards.map(([l,v,s,c]) =>
      '<div class="panel card"><div class="kpi-label">' + esc(l) + '</div><div class="kpi-value" style="color:' + c + ';">' + esc(v) + '</div><div class="kpi-sub">' + esc(s) + '</div></div>'
    ).join("");
  }

  function renderTabs() {
    $("view-tabs").innerHTML = views.map((v) =>
      '<button type="button" class="tab-btn ' + (state.view === v.k ? "active" : "") + '" data-vt="' + v.k + '">' + esc(v.label) + '</button>'
    ).join("");
    $("view-tabs").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { state.view = b.getAttribute("data-vt"); renderAll(); }));
    $("wrap-conf").style.display = state.view === "infer" && D.inference.boxes.length ? "flex" : "none";
  }

  function drawCrop(cv, box) {
    const img = $("tr-img");
    if (!img || !img.naturalWidth || !box) return;
    const ctx = cv.getContext("2d");
    const sxF = img.naturalWidth / Math.max(1, D.imgW);
    const syF = img.naturalHeight / Math.max(1, D.imgH);
    const bw = Math.max(8, box.x2 - box.x1), bh = Math.max(8, box.y2 - box.y1);
    const pad = Math.max(10, Math.max(bw, bh) * 0.35);
    const sx = Math.max(0, (box.x1 - pad) * sxF);
    const sy = Math.max(0, (box.y1 - pad) * syF);
    const sw = Math.min(img.naturalWidth - sx, (bw + pad * 2) * sxF);
    const sh = Math.min(img.naturalHeight - sy, (bh + pad * 2) * syF);
    if (sw <= 1 || sh <= 1) return;
    ctx.clearRect(0, 0, cv.width, cv.height);
    const sc = Math.min(cv.width / sw, cv.height / sh);
    const dw = sw * sc, dh = sh * sc;
    const dx = (cv.width - dw) / 2, dy = (cv.height - dh) / 2;
    ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
    if (cv.width > 90) {
      ctx.strokeStyle = clsColor(box.className);
      ctx.lineWidth = 2.5;
      ctx.strokeRect((box.x1 * sxF - sx) * sc + dx, (box.y1 * syF - sy) * sc + dy, bw * sxF * sc, bh * syF * sc);
    }
  }

  function renderInfer(mc, boxes) {
    const pxRes = D.inference.pixelResult;
    const classesPresent = Array.from(new Set(D.inference.boxes.map((b) => b.className)));

    mc.innerHTML =
      '<div class="grid-2">' +
      '  <div class="panel" style="display:flex;flex-direction:column;gap:10px;">' +
      '    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">' +
      '      <div style="display:flex;gap:6px;flex-wrap:wrap;">' +
      '        <button type="button" class="btn ' + (state.showPred ? "active" : "") + '" id="btn-tog-pred">Predictions</button>' +
      (D.inference.gtBoxes.length ? '<button type="button" class="btn ' + (state.showGt ? "active" : "") + '" id="btn-tog-gt">Ground Truth (' + D.inference.gtBoxes.length + ')</button>' : '') +
      (pxRes ? '<label style="font-size:11px;color:var(--text-3);display:flex;align-items:center;gap:5px;">Mask Opacity ' + state.maskOpacity + '%<input type="range" id="rng-mop" min="0" max="100" value="' + state.maskOpacity + '" style="width:90px;"/></label>' : '') +
      '      </div>' +
      '      <button type="button" class="btn" id="btn-tr-fit">Fit</button>' +
      '    </div>' +
      '    <div class="stage-wrap" id="tr-stage"><div class="zoom-pill" id="tr-zoom">100%</div>' +
      '      <div class="stage-xform" id="tr-xform">' +
      (D.activeImageDataUrl ? '<img class="base" id="tr-img" src="' + D.activeImageDataUrl + '" alt="Active slide" />' : '<div style="padding:40px;color:var(--text-3);">No active preview image</div>') +
      (pxRes && state.showPred ? '<img class="mask" src="' + pxRes.overlay_data_url + '" style="opacity:' + (state.maskOpacity / 100) + ';" alt="" />' : '') +
      '        <svg viewBox="0 0 ' + D.imgW + ' ' + D.imgH + '">' +
      (state.showGt ? D.inference.gtBoxes.map((g) => '<rect x="' + g.x1 + '" y="' + g.y1 + '" width="' + (g.x2 - g.x1) + '" height="' + (g.y2 - g.y1) + '" fill="none" stroke="' + esc(g.color) + '" stroke-width="2" stroke-dasharray="5,3"/>').join("") : '') +
      (state.showPred ? boxes.map((b) => {
        const col = clsColor(b.className);
        const sel = state.selIdx === b.idx;
        return '<rect class="bx-el" data-idx="' + b.idx + '" x="' + b.x1 + '" y="' + b.y1 + '" width="' + (b.x2 - b.x1) + '" height="' + (b.y2 - b.y1) + '" fill="' + col + '" fill-opacity="' + (sel ? 0.28 : 0.07) + '" stroke="' + col + '" stroke-width="' + (sel ? 3.5 : 2) + '" style="cursor:pointer;"/>';
      }).join("") : '') +
      '        </svg></div></div>' +
      '  </div>' +
      '  <div class="panel" style="display:flex;flex-direction:column;gap:12px;">' +
      (classesPresent.length ? '<div><strong>Class Filter Chips</strong><div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;">' +
        classesPresent.map((cn) => '<button type="button" class="btn ' + (!state.hiddenClasses.has(cn) ? "active" : "") + ' cls-chip" data-cn="' + esc(cn) + '"><span style="width:8px;height:8px;border-radius:50%;background:' + clsColor(cn) + ';"></span>' + esc(cn) + '</button>').join("") +
        '</div></div>' : '') +
      (pxRes ? '<div><strong>Pixel Segmentation Coverage (' + pxRes.processing_time_ms.toFixed(0) + ' ms)</strong><div style="display:grid;gap:8px;margin-top:8px;">' +
        pxRes.class_stats.map((s) =>
          '<div class="card" style="padding:9px;"><div style="display:flex;justify-content:space-between;font-size:12px;"><span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:' + esc(s.color) + ';margin-right:6px;"></span>' + esc(s.class_name) + '</span><b>' + s.percentage.toFixed(2) + '%</b></div>' +
          '<div style="height:6px;background:var(--bg-elev);border-radius:999px;margin-top:5px;overflow:hidden;"><div style="height:100%;width:' + Math.min(100, s.percentage) + '%;background:' + esc(s.color) + ';"></div></div></div>'
        ).join("") + '</div></div>' : '') +
      (D.dataset.batchSummary.length ? '<div><strong>Batch Summary (' + D.dataset.batchSummary.length + ' images)</strong><div class="table-scroll" style="max-height:200px;overflow-y:auto;margin-top:6px;"><table><thead><tr><th>Image</th><th>Count</th></tr></thead><tbody>' +
        D.dataset.batchSummary.map((r) => '<tr><td>' + esc(r.name) + '</td><td style="font-family:monospace;font-weight:700;color:var(--accent);">' + r.count + '</td></tr>').join("") +
        '</tbody></table></div></div>' : '') +
      '  </div>' +
      '</div>' +
      (boxes.length ? '<div class="panel" style="margin-top:14px;"><strong>Predicted Objects (' + boxes.length + ')</strong>' +
        '<div class="table-scroll" style="max-height:320px;overflow-y:auto;margin-top:8px;"><table><thead><tr><th>Crop</th><th>#</th><th>Class</th><th>Confidence</th><th>BBox [x1,y1,x2,y2]</th><th>Inspect</th></tr></thead><tbody>' +
        boxes.slice(0, 250).map((b) =>
          '<tr class="data-row ' + (state.selIdx === b.idx ? "selected" : "") + '" data-idx="' + b.idx + '">' +
          '<td><canvas class="thumb-cv" width="40" height="40" data-idx="' + b.idx + '"></canvas></td>' +
          '<td style="font-family:monospace;">#' + b.idx + '</td>' +
          '<td style="font-weight:700;color:' + clsColor(b.className) + ';">' + esc(b.className) + '</td>' +
          '<td style="font-family:monospace;">' + (b.confidence * 100).toFixed(1) + '%</td>' +
          '<td style="font-family:monospace;color:var(--text-3);">[' + Math.round(b.x1) + ',' + Math.round(b.y1) + ',' + Math.round(b.x2) + ',' + Math.round(b.y2) + ']</td>' +
          '<td><button type="button" class="btn open-dlg" data-idx="' + b.idx + '" style="padding:4px 8px;font-size:11px;">Inspect</button></td></tr>'
        ).join("") + '</tbody></table></div></div>' : '');

    // Viewport pan/zoom wiring
    const stage = $("tr-stage"), xf = $("tr-xform"), img = $("tr-img");
    if (stage && img) {
      const apply = () => { xf.style.transform = "translate(" + state.panX + "px," + state.panY + "px) scale(" + state.zoom + ")"; $("tr-zoom").textContent = Math.round(state.zoom * 100) + "%"; };
      const fit = () => {
        const sw = stage.clientWidth || 640, sh = stage.clientHeight || 480;
        const iw = img.naturalWidth || D.imgW, ih = img.naturalHeight || D.imgH;
        state.zoom = Math.max(0.08, Math.min((sw - 24) / iw, (sh - 24) / ih, 3));
        state.panX = (sw - iw * state.zoom) / 2; state.panY = (sh - ih * state.zoom) / 2; apply();
      };
      img.onload = () => { fit(); mc.querySelectorAll(".thumb-cv").forEach((cv) => drawCrop(cv, D.inference.boxes.find((b) => String(b.idx) === cv.getAttribute("data-idx")))); };
      if (img.complete && img.naturalWidth) { fit(); mc.querySelectorAll(".thumb-cv").forEach((cv) => drawCrop(cv, D.inference.boxes.find((b) => String(b.idx) === cv.getAttribute("data-idx")))); }
      $("btn-tr-fit").addEventListener("click", fit);
      stage.addEventListener("wheel", (e) => {
        e.preventDefault(); const r = stage.getBoundingClientRect(); const mx = e.clientX - r.left, my = e.clientY - r.top;
        const f = e.deltaY < 0 ? 1.15 : 1 / 1.15; const nz = Math.max(0.08, Math.min(14, state.zoom * f)); const ratio = nz / state.zoom;
        state.panX = mx - (mx - state.panX) * ratio; state.panY = my - (my - state.panY) * ratio; state.zoom = nz; apply();
      }, { passive: false });
      stage.addEventListener("mousedown", (e) => { state.dragging = true; state.dsx = e.clientX; state.dsy = e.clientY; state.dox = state.panX; state.doy = state.panY; });
      window.addEventListener("mousemove", (e) => { if (state.dragging) { state.panX = state.dox + (e.clientX - state.dsx); state.panY = state.doy + (e.clientY - state.dsy); apply(); } });
      window.addEventListener("mouseup", () => { state.dragging = false; });
    }
    $("btn-tog-pred")?.addEventListener("click", () => { state.showPred = !state.showPred; renderAll(); });
    $("btn-tog-gt")?.addEventListener("click", () => { state.showGt = !state.showGt; renderAll(); });
    $("rng-mop")?.addEventListener("input", (e) => { state.maskOpacity = Number(e.target.value); renderAll(); });
    mc.querySelectorAll(".cls-chip").forEach((b) => b.addEventListener("click", () => {
      const cn = b.getAttribute("data-cn");
      if (state.hiddenClasses.has(cn)) state.hiddenClasses.delete(cn); else state.hiddenClasses.add(cn);
      renderAll();
    }));
    mc.querySelectorAll("tr.data-row, .bx-el").forEach((el) => el.addEventListener("click", () => { state.selIdx = Number(el.getAttribute("data-idx")); renderAll(); }));
    mc.querySelectorAll(".open-dlg").forEach((b) => b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const box = D.inference.boxes.find((x) => String(x.idx) === b.getAttribute("data-idx"));
      if (!box) return;
      $("dlg-title").textContent = "Object #" + box.idx + " — " + box.className + " (" + (box.confidence * 100).toFixed(1) + "%)";
      $("dlg-meta").textContent = "BBox: [" + Math.round(box.x1) + ", " + Math.round(box.y1) + ", " + Math.round(box.x2) + ", " + Math.round(box.y2) + "]";
      drawCrop($("dlg-canvas"), box);
      $("crop-dlg").showModal();
    }));
  }

  function renderTrain(mc) {
    const t = D.training;
    const allVals = [...t.lossHistory, ...t.valLossHistory];
    const minL = allVals.length ? Math.min(...allVals) : 0;
    const maxL = allVals.length ? Math.max(...allVals, minL + 1e-4) : 1;
    const n = Math.max(2, t.lossHistory.length);
    const toX = (i) => 20 + (i / (n - 1)) * 560;
    const toY = (v) => 170 - ((v - minL) / (maxL - minL)) * 145;
    const q = state.search.trim().toLowerCase();
    const logs = (t.logs || []).filter((l) => !q || l.toLowerCase().includes(q));

    mc.innerHTML =
      '<div class="grid-2">' +
      '  <div class="panel"><strong>Train vs Validation Loss Trajectory</strong>' +
      (t.lossHistory.length ? '<svg viewBox="0 0 600 195" style="width:100%;height:220px;margin-top:10px;background:var(--bg-card);border-radius:10px;border:1px solid var(--border);">' +
        '<polyline fill="none" stroke="#32d5e8" stroke-width="2.5" points="' + t.lossHistory.map((v, i) => toX(i).toFixed(1) + "," + toY(v).toFixed(1)).join(" ") + '"/>' +
        (t.valLossHistory.length ? '<polyline fill="none" stroke="#20c997" stroke-width="2.5" points="' + t.valLossHistory.map((v, i) => toX(i).toFixed(1) + "," + toY(v).toFixed(1)).join(" ") + '"/>' : '') +
        t.lossHistory.map((v, i) => '<circle cx="' + toX(i).toFixed(1) + '" cy="' + toY(v).toFixed(1) + '" r="3.5" fill="#32d5e8"><title>Epoch ' + (i + 1) + ': Train=' + v.toFixed(4) + (t.valLossHistory[i] != null ? ' | Val=' + t.valLossHistory[i].toFixed(4) : '') + '</title></circle>').join("") +
        '<text x="22" y="188" fill="var(--text-3)" font-size="10" font-family="monospace">Epoch 1 → ' + t.lossHistory.length + ' (Cyan: Train • Green: Val)</text>' +
        '</svg>' : '<div style="padding:36px;text-align:center;color:var(--text-3);">No epoch loss history recorded in this session.</div>') +
      '  </div>' +
      '  <div class="panel"><strong>Hyperparameters &amp; Configuration</strong>' +
      '    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px;font-size:12px;">' +
      [["Arch", t.arch.toUpperCase()],["Model Size", t.settings.model_size],["Epochs", String(t.settings.epochs)],["Batch Size", String(t.settings.batch_size)],["Learning Rate", String(t.settings.learning_rate)],["Optimizer", t.settings.optimizer],["Image Size", t.settings.image_size + " px"],["Val Split", Math.round(t.settings.val_split * 100) + "%"],["Augmentation", t.settings.augment ? "Enabled" : "Off"],["Early Stop", t.settings.patience + " epochs"]].map(([k, v]) =>
        '<div class="card" style="padding:8px 10px;"><div style="font-size:10px;color:var(--text-3);">' + k + '</div><b>' + esc(v) + '</b></div>'
      ).join("") +
      '    </div>' +
      '  </div>' +
      '</div>' +
      '<div class="panel" style="margin-top:14px;"><strong>Training Stream Logs (' + logs.length + ')</strong><div class="log-box" style="margin-top:8px;">' +
      (logs.length ? logs.map((l) => '<div>' + esc(l) + '</div>').join("") : '<span style="color:var(--text-3);">No logs recorded.</span>') +
      '</div></div>';
  }

  function renderAll() {
    const boxes = getFilteredBoxes();
    renderKpis(boxes);
    renderTabs();
    const mc = $("main-area");
    if (state.view === "infer") renderInfer(mc, boxes);
    else renderTrain(mc);
  }

  $("inp-search").addEventListener("input", (e) => { state.search = e.target.value; renderAll(); });
  $("rng-conf").addEventListener("input", (e) => { state.minConf = Number(e.target.value); $("lbl-conf").textContent = state.minConf + "%"; renderAll(); });
  $("btn-csv").addEventListener("click", () => {
    if (D.inference.pixelResult) {
      const hdr = "class_id,class_name,pixel_count,percentage\\n";
      const body = D.inference.pixelResult.class_stats.map((s) => [s.class_id, '"' + s.class_name + '"', s.pixel_count, s.percentage.toFixed(2)].join(",")).join("\\n");
      dlFile("trainable_pixel_coverage.csv", "text/csv", hdr + body);
    } else {
      const hdr = "id,class_name,confidence,x1,y1,x2,y2\\n";
      const body = getFilteredBoxes().map((b) => [b.idx, '"' + b.className + '"', b.confidence.toFixed(4), b.x1.toFixed(1), b.y1.toFixed(1), b.x2.toFixed(1), b.y2.toFixed(1)].join(",")).join("\\n");
      dlFile("trainable_predictions.csv", "text/csv", hdr + body);
    }
  });
  $("btn-json").addEventListener("click", () => {
    dlFile("trainable_report.json", "application/json", JSON.stringify({ training: D.training, boxes: getFilteredBoxes(), pixelResult: D.inference.pixelResult }, null, 2));
  });

  renderAll();
})();
</script>
</body>
</html>`;
}
