import { BASE_REPORT_CSS, REPORT_BOOTSTRAP_JS, escapeJsonForScriptTag } from "../../lib/htmlReportShared";
import { CaseSummary } from "../../types/pathology";

export function buildWorklistHtmlReport(cases: CaseSummary[]): string {
  const payload = {
    generatedAt: new Date().toLocaleString(),
    cases,
  };

  const json = escapeJsonForScriptTag(payload);

  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>TissueAI Pathologist Worklist Cohort Dashboard (${cases.length} Cases)</title>
<style>
${BASE_REPORT_CSS}
.charts-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 14px; }
.bar-row { display: flex; flex-direction: column; gap: 4px; margin-bottom: 8px; }
.bar-track { height: 8px; border-radius: 999px; background: var(--bg-elev); overflow: hidden; }
.bar-fill { height: 100%; border-radius: 999px; }
</style>
</head>
<body>
<div class="shell">
  <header class="panel topbar">
    <div class="brand">
      <div class="brand-badge" aria-hidden="true">WL</div>
      <div>
        <h1 style="margin:0;font-size:17px;font-weight:800;">TissueAI Pathologist Worklist Cohort Report</h1>
        <div class="meta-pills">
          <span class="pill" id="wl-count"></span>
          <span class="pill" id="wl-date"></span>
        </div>
      </div>
    </div>
    <div class="actions">
      <button type="button" class="btn" id="btn-theme">Theme: Dark</button>
      <button type="button" class="btn" id="btn-csv">Export Filtered CSV</button>
      <button type="button" class="btn" id="btn-json">Export JSON</button>
      <button type="button" class="btn btn-primary" id="btn-print">Print / PDF</button>
    </div>
  </header>

  <section class="kpi-grid" id="kpi-grid"></section>

  <section class="panel no-print" style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;">
    <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
      <search><input type="search" id="inp-search" placeholder="Search accession, title, patient, specialty..." style="width:270px;" /></search>
      <select id="sel-status">
        <option value="all">All Statuses</option>
        <option value="received">Received</option>
        <option value="in_review">In Review</option>
        <option value="awaiting_tests">Awaiting Tests</option>
        <option value="draft_report">Draft Report</option>
        <option value="ready_for_sign_out">Ready for Sign-out</option>
        <option value="signed_out">Signed Out</option>
        <option value="amended">Amended</option>
      </select>
      <select id="sel-priority">
        <option value="all">All Priorities</option>
        <option value="stat">STAT</option>
        <option value="urgent">Urgent</option>
        <option value="routine">Routine</option>
      </select>
      <label style="font-size:12px;color:var(--text-2);display:flex;align-items:center;gap:5px;">
        <input type="checkbox" id="chk-arch" /> Include Archived
      </label>
    </div>
  </section>

  <section class="charts-2" id="charts-area"></section>

  <section class="panel">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
      <strong>Case Queue (<span id="tbl-cnt">0</span>)</strong>
    </div>
    <div class="table-scroll" style="max-height:480px;overflow-y:auto;">
      <table>
        <thead>
          <tr>
            <th scope="col"><button type="button" class="sort-btn" data-sk="accession_number">Accession<span class="sort-ind"></span></button></th>
            <th scope="col">Patient Ref</th>
            <th scope="col">Title &amp; Specialty</th>
            <th scope="col"><button type="button" class="sort-btn" data-sk="status">Status<span class="sort-ind"></span></button></th>
            <th scope="col"><button type="button" class="sort-btn" data-sk="priority">Priority<span class="sort-ind"></span></button></th>
            <th scope="col"><button type="button" class="sort-btn" data-sk="slide_count">Slides / Images<span class="sort-ind"></span></button></th>
            <th scope="col"><button type="button" class="sort-btn" data-sk="modified_at">Updated<span class="sort-ind"></span></button></th>
          </tr>
        </thead>
        <tbody id="wl-tbody"></tbody>
      </table>
    </div>
  </section>
</div>

<script id="report-data" type="application/json">${json}</script>
<script>
(() => {
  const D = JSON.parse(document.getElementById("report-data").textContent);
${REPORT_BOOTSTRAP_JS}
  bindThemeAndPrint();
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

  $("wl-count").textContent = D.cases.length + " total cases";
  $("wl-date").textContent = D.generatedAt;

  const state = { search: "", status: "all", priority: "all", includeArchived: false, sortKey: "modified_at", sortDir: "desc" };

  function getFiltered() {
    const q = state.search.trim().toLowerCase();
    const list = D.cases.filter((c) => {
      if (!state.includeArchived && c.is_archived) return false;
      if (state.status !== "all" && c.status !== state.status) return false;
      if (state.priority !== "all" && c.priority !== state.priority) return false;
      if (q && !(c.accession_number + " " + c.title + " " + c.patient_pseudonym + " " + c.specialty_domain + " " + (c.assigned_to || "")).toLowerCase().includes(q)) return false;
      return true;
    });
    const dir = state.sortDir === "asc" ? 1 : -1;
    list.sort((a, b) => {
      if (state.sortKey === "slide_count") return (a.slide_count - b.slide_count) * dir;
      return collator.compare(String(a[state.sortKey] || ""), String(b[state.sortKey] || "")) * dir;
    });
    return list;
  }

  function renderAll() {
    const list = getFiltered();
    $("tbl-cnt").textContent = String(list.length);

    const totalSlides = list.reduce((s, c) => s + c.slide_count, 0);
    const totalPending = list.reduce((s, c) => s + c.pending_ancillary_count, 0);
    const signedOut = list.filter((c) => c.status === "signed_out").length;
    const urgentStat = list.filter((c) => c.priority === "stat" || c.priority === "urgent").length;

    const kpis = [
      ["Active Cases", String(list.length), "Filtered from " + D.cases.length + " total", "var(--accent)"],
      ["Total Slides", String(totalSlides), list.reduce((s, c) => s + c.image_count, 0) + " attached digital images", "var(--emerald)"],
      ["Urgent / STAT", String(urgentStat), totalPending + " pending ancillary tests", urgentStat ? "var(--coral)" : "var(--amber)"],
      ["Signed Out", String(signedOut), list.filter((c) => c.has_report_draft).length + " with report drafts", "var(--violet)"],
    ];
    $("kpi-grid").innerHTML = kpis.map(([l,v,s,c]) =>
      '<div class="panel card"><div class="kpi-label">' + esc(l) + '</div><div class="kpi-value" style="color:' + c + ';">' + esc(v) + '</div><div class="kpi-sub">' + esc(s) + '</div></div>'
    ).join("");

    // Breakdown bars: Status & Specialty
    const byStatus = new Map(), bySpec = new Map();
    for (const c of list) {
      byStatus.set(c.status, (byStatus.get(c.status) || 0) + 1);
      bySpec.set(c.specialty_domain, (bySpec.get(c.specialty_domain) || 0) + 1);
    }
    const maxS = Math.max(1, list.length);
    const mkBars = (map, color) => Array.from(map.entries()).sort((a, b) => b[1] - a[1]).map(([k, v]) =>
      '<div class="bar-row"><div style="display:flex;justify-content:space-between;font-size:12px;"><span>' + esc(k) + '</span><b>' + v + ' (' + ((v / maxS) * 100).toFixed(0) + '%)</b></div><div class="bar-track"><div class="bar-fill" style="width:' + ((v / maxS) * 100).toFixed(1) + '%;background:' + color + ';"></div></div></div>'
    ).join("");

    $("charts-area").innerHTML =
      '<div class="panel"><strong>Workflow Status Distribution</strong><div style="margin-top:10px;">' + (mkBars(byStatus, "var(--accent)") || '<span style="color:var(--text-3);">No cases</span>') + '</div></div>' +
      '<div class="panel"><strong>Specialty Breakdown</strong><div style="margin-top:10px;">' + (mkBars(bySpec, "var(--emerald)") || '<span style="color:var(--text-3);">No cases</span>') + '</div></div>';

    $("wl-tbody").innerHTML = list.length ? list.map((c) => {
      const pColor = c.priority === "stat" ? "var(--coral)" : (c.priority === "urgent" ? "var(--amber)" : "var(--text-3)");
      return '<tr>' +
        '<td style="font-family:monospace;font-weight:700;color:var(--accent);">' + esc(c.accession_number) + '</td>' +
        '<td style="font-family:monospace;">' + esc(c.patient_pseudonym) + '</td>' +
        '<td><div style="font-weight:600;">' + esc(c.title) + '</div><div style="font-size:11px;color:var(--text-3);">' + esc(c.specialty_domain) + (c.assigned_to ? ' • ' + esc(c.assigned_to) : '') + '</div></td>' +
        '<td><span class="pill">' + esc(c.status) + '</span></td>' +
        '<td style="font-weight:700;color:' + pColor + ';text-transform:uppercase;">' + esc(c.priority) + '</td>' +
        '<td style="font-family:monospace;">' + c.slide_count + ' / ' + c.image_count + '</td>' +
        '<td style="font-family:monospace;font-size:11px;color:var(--text-3);">' + esc(new Date(c.modified_at).toLocaleString()) + '</td>' +
      '</tr>';
    }).join("") : '<tr><td colspan="7" style="text-align:center;color:var(--text-3);padding:20px;">No cases match active filters.</td></tr>';
  }

  $("inp-search").addEventListener("input", (e) => { state.search = e.target.value; renderAll(); });
  $("sel-status").addEventListener("change", (e) => { state.status = e.target.value; renderAll(); });
  $("sel-priority").addEventListener("change", (e) => { state.priority = e.target.value; renderAll(); });
  $("chk-arch").addEventListener("change", (e) => { state.includeArchived = e.target.checked; renderAll(); });
  document.querySelectorAll("button.sort-btn").forEach((b) => b.addEventListener("click", () => {
    const k = b.getAttribute("data-sk");
    if (state.sortKey === k) state.sortDir = state.sortDir === "desc" ? "asc" : "desc"; else { state.sortKey = k; state.sortDir = "asc"; }
    document.querySelectorAll("th").forEach((th) => th.removeAttribute("aria-sort"));
    b.closest("th").setAttribute("aria-sort", state.sortDir === "asc" ? "ascending" : "descending");
    renderAll();
  }));
  $("btn-csv").addEventListener("click", () => {
    const hdr = "accession,patient,title,specialty,status,priority,specimens,slides,images,pending_tests,modified_at\\n";
    const rows = getFiltered().map((c) => [c.accession_number, c.patient_pseudonym, '"' + c.title.replace(/"/g,'""') + '"', '"' + c.specialty_domain + '"', c.status, c.priority, c.specimen_count, c.slide_count, c.image_count, c.pending_ancillary_count, c.modified_at].join(",")).join("\\n");
    dlFile("worklist_cohort.csv", "text/csv", hdr + rows);
  });
  $("btn-json").addEventListener("click", () => dlFile("worklist_cohort.json", "application/json", JSON.stringify(getFiltered(), null, 2)));

  renderAll();
})();
</script>
</body>
</html>`;
}
