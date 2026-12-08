import { BASE_REPORT_CSS, REPORT_BOOTSTRAP_JS, escapeHtmlText, escapeJsonForScriptTag } from "../../lib/htmlReportShared";
import { PathologyCase, SynopticTemplate } from "../../types/pathology";

export function buildCaseHtmlReport(
  caseData: PathologyCase,
  synopticTemplates: SynopticTemplate[] = []
): string {
  const activeDraft = caseData.report_drafts[0] || null;
  const tpl = activeDraft
    ? synopticTemplates.find((t) => t.template_id === activeDraft.template_id) || null
    : null;

  const slides: Array<{
    specimen: string;
    part: string;
    block: string;
    slideLabel: string;
    stain: string;
    category: string;
    assetsCount: number;
    assetNames: string[];
  }> = [];

  for (const sp of caseData.specimens || []) {
    for (const part of sp.parts || []) {
      for (const blk of part.blocks || []) {
        for (const sl of blk.slides || []) {
          slides.push({
            specimen: sp.specimen_label,
            part: `${part.part_label} (${part.anatomic_site})`,
            block: blk.block_label,
            slideLabel: sl.slide_label,
            stain: sl.stain.stain_name,
            category: sl.stain.stain_category,
            assetsCount: sl.image_assets.length,
            assetNames: sl.image_assets.map((a) => a.filename),
          });
        }
      }
    }
  }

  const payload = {
    generatedAt: new Date().toLocaleString(),
    caseData,
    slides,
    activeDraft,
    templateName: tpl?.name || activeDraft?.template_id || "Standard Pathology",
    synopticDefs: tpl?.fields || [],
  };

  const json = escapeJsonForScriptTag(payload);

  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Pathology Case Dossier — ${escapeHtmlText(caseData.accession_number)}</title>
<style>
${BASE_REPORT_CSS}
.banner-clinical {
  padding: 10px 14px; border-radius: 10px; font-size: 12px;
  border: 1px solid rgba(245, 185, 66, 0.35); background: rgba(245, 185, 66, 0.1);
  color: var(--text-1); display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px;
}
.report-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(310px, 1fr)); gap: 14px; }
.section-block h3 { margin: 0 0 6px 0; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--accent); }
.section-block p { margin: 0; white-space: pre-wrap; font-size: 13px; color: var(--text-1); }
.meter-bar { width: 100%; height: 7px; border-radius: 999px; background: var(--bg-elev); overflow: hidden; margin-top: 5px; }
.meter-fill { height: 100%; border-radius: 999px; background: var(--emerald); }
</style>
</head>
<body>
<div class="shell">
  <header class="panel topbar">
    <div class="brand">
      <div class="brand-badge" aria-hidden="true">DX</div>
      <div>
        <h1 style="margin:0;font-size:17px;font-weight:800;">${escapeHtmlText(caseData.accession_number)} — ${escapeHtmlText(caseData.title)}</h1>
        <div class="meta-pills">
          <span class="pill">Patient: ${escapeHtmlText(caseData.patient.pseudonym_id)}</span>
          <span class="pill">Specialty: ${escapeHtmlText(caseData.specialty_domain)}</span>
          <span class="pill">Status: ${escapeHtmlText(caseData.status.toUpperCase())}</span>
          <span class="pill">Priority: ${escapeHtmlText(caseData.priority.toUpperCase())}</span>
          <span class="pill">${escapeHtmlText(payload.generatedAt)}</span>
        </div>
      </div>
    </div>
    <div class="actions">
      <button type="button" class="btn" id="btn-theme">Theme: Dark</button>
      <button type="button" class="btn" id="btn-json">Export Case JSON</button>
      <button type="button" class="btn btn-primary" id="btn-print">Print / PDF</button>
    </div>
  </header>

  <div class="banner-clinical">
    <span><strong>Intended Use:</strong> Decision-support &amp; research dossier. Human pathologist review &amp; sign-out governs diagnostic validity.</span>
    <span><b>Report Status:</b> ${escapeHtmlText(activeDraft?.status?.toUpperCase() || "NO SAVED DRAFT")}${activeDraft?.signed_out_by ? " • Signed out by " + escapeHtmlText(activeDraft.signed_out_by) : ""}</span>
  </div>

  <section class="kpi-grid" id="kpi-grid"></section>

  <section class="panel no-print" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;">
    <div class="tab-bar" id="case-tabs" role="tablist"></div>
    <search><input type="search" id="inp-search" placeholder="Search markers, slides, genes, audit..." /></search>
  </section>

  <main id="case-main"></main>
</div>

<script id="report-data" type="application/json">${json}</script>
<script>
(() => {
  const D = JSON.parse(document.getElementById("report-data").textContent);
${REPORT_BOOTSTRAP_JS}
  bindThemeAndPrint();

  const c = D.caseData;
  const tabs = [
    { k: "report", label: "Pathology Report" },
    { k: "specimens", label: "Specimens & Slides (" + D.slides.length + ")" },
    { k: "ihc", label: "IHC & Biomarkers (" + (c.ihc_assessments || []).length + ")" },
    { k: "mol_lab", label: "Molecular, Lab & Cytology (" + ((c.molecular_results || []).length + (c.clinical_lab_results || []).length + (c.cytology_assessments || []).length) + ")" },
    { k: "obs_qc", label: "Observations, AI QC & Consults (" + (c.observations.length + (c.consultations || []).length) + ")" },
    { k: "audit", label: "Audit Timeline (" + c.audit_events.length + ")" },
  ];

  const state = { tab: "report", search: "" };

  function renderKpis() {
    const cards = [
      ["Specimens / Slides", c.specimens.length + " / " + D.slides.length, (c.roi_refs || []).length + " linked ROI(s)", "var(--accent)"],
      ["IHC Biomarkers", String((c.ihc_assessments || []).length), (c.ancillary_tests || []).length + " ancillary tests", "var(--emerald)"],
      ["Molecular & Labs", String((c.molecular_results || []).length + (c.clinical_lab_results || []).length), (c.cytology_assessments || []).length + " cytology record(s)", "var(--violet)"],
      ["Observations & AI", String(c.observations.length), (c.ai_runs || []).length + " AI run(s) • " + (c.qc_reviews || []).length + " QC review(s)", "var(--amber)"],
      ["Audit Provenance", String(c.audit_events.length) + " events", "Status: " + c.status, "var(--text-1)"],
    ];
    $("kpi-grid").innerHTML = cards.map(([l,v,s,clr]) =>
      '<div class="panel card"><div class="kpi-label">' + esc(l) + '</div><div class="kpi-value" style="color:' + clr + ';">' + esc(v) + '</div><div class="kpi-sub">' + esc(s) + '</div></div>'
    ).join("");
  }

  function renderTabs() {
    $("case-tabs").innerHTML = tabs.map((t) =>
      '<button type="button" class="tab-btn ' + (state.tab === t.k ? "active" : "") + '" data-ct="' + t.k + '">' + esc(t.label) + '</button>'
    ).join("");
    $("case-tabs").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { state.tab = b.getAttribute("data-ct"); renderMain(); renderTabs(); }));
  }

  function renderMain() {
    const q = state.search.trim().toLowerCase();
    const mc = $("case-main");
    if (state.tab === "report") {
      const dr = D.activeDraft;
      const syn = (dr && dr.synoptic_fields) ? Object.entries(dr.synoptic_fields) : [];
      mc.innerHTML =
        '<div class="panel" style="display:flex;flex-direction:column;gap:14px;">' +
        '  <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;"><strong>' + esc(D.templateName) + '</strong><span class="pill">Draft Versions: ' + (dr ? dr.versions.length : 0) + '</span></div>' +
        (syn.length ? '<div class="card"><strong>Synoptic Structured Elements</strong><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px;margin-top:8px;">' +
          syn.map(([k, v]) => '<div style="font-size:12px;"><span style="color:var(--text-3);">' + esc(k) + ':</span> <b>' + esc(v || "—") + '</b></div>').join("") +
        '</div></div>' : '') +
        '  <div class="report-grid">' +
        '    <div class="card section-block"><h3>Clinical Information</h3><p>' + esc((dr && dr.clinical_info) || c.clinical_history || "Not provided") + '</p></div>' +
        '    <div class="card section-block"><h3>Gross Description</h3><p>' + esc((dr && dr.gross_description) || "Not recorded") + '</p></div>' +
        '    <div class="card section-block"><h3>Microscopic Description</h3><p>' + esc((dr && dr.microscopic_description) || "Not recorded") + '</p></div>' +
        '    <div class="card section-block" style="border-color:var(--border-strong);"><h3>Final Diagnosis</h3><p style="font-weight:700;">' + esc((dr && dr.final_diagnosis) || "Pending draft finalization") + '</p></div>' +
        '    <div class="card section-block"><h3>Comment</h3><p>' + esc((dr && dr.comment) || "None") + '</p></div>' +
        '    <div class="card section-block"><h3>Pending / Ancillary Studies</h3><p>' + esc((dr && dr.pending_studies) || "None") + '</p></div>' +
        '  </div>' +
        '</div>';
    } else if (state.tab === "specimens") {
      const rows = D.slides.filter((s) => !q || (s.slideLabel + " " + s.stain + " " + s.part + " " + s.specimen).toLowerCase().includes(q));
      mc.innerHTML =
        '<div class="panel"><strong>Specimens, Blocks &amp; Slides (' + rows.length + ')</strong>' +
        '<div class="table-scroll" style="margin-top:10px;"><table><thead><tr><th>Specimen</th><th>Part / Site</th><th>Block</th><th>Slide Label</th><th>Stain</th><th>Linked Images</th></tr></thead><tbody>' +
        (rows.length ? rows.map((s) =>
          '<tr><td>' + esc(s.specimen) + '</td><td>' + esc(s.part) + '</td><td style="font-family:monospace;">' + esc(s.block) + '</td><td style="font-weight:700;color:var(--accent);">' + esc(s.slideLabel) + '</td><td>' + esc(s.stain) + ' (' + esc(s.category) + ')</td><td style="font-family:monospace;">' + (s.assetNames.length ? esc(s.assetNames.join(", ")) : "0") + '</td></tr>'
        ).join("") : '<tr><td colspan="6" style="text-align:center;color:var(--text-3);padding:20px;">No slides match filter.</td></tr>') +
        '</tbody></table></div></div>';
    } else if (state.tab === "ihc") {
      const items = (c.ihc_assessments || []).filter((x) => !q || (x.marker + " " + x.organ_protocol + " " + x.computed_score_label).toLowerCase().includes(q));
      mc.innerHTML =
        '<div class="panel"><strong>IHC &amp; Biomarker Assessments (' + items.length + ')</strong>' +
        '<div class="report-grid" style="margin-top:10px;">' +
        (items.length ? items.map((x) => {
          const pct = x.pixel_positive_pct != null ? x.pixel_positive_pct : (x.total_cell_count > 0 ? (x.positive_cell_count / x.total_cell_count) * 100 : 0);
          return '<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;"><strong style="color:var(--accent);font-size:14px;">' + esc(x.marker) + '</strong><span class="pill">' + esc(x.pathologist_override || x.computed_score_label) + '</span></div>' +
            '<div style="font-size:11.5px;color:var(--text-3);margin-top:4px;">' + esc(x.organ_protocol) + ' • Positive: ' + x.positive_cell_count + '/' + x.total_cell_count + ' (' + pct.toFixed(1) + '%)</div>' +
            '<div class="meter-bar"><div class="meter-fill" style="width:' + Math.min(100, Math.max(0, pct)) + '%;"></div></div>' +
            '<p style="font-size:12px;margin:8px 0 0;">' + esc(x.interpretation_note) + '</p></div>';
        }).join("") : '<div style="color:var(--text-3);">No IHC biomarker assessments recorded.</div>') +
        '</div></div>';
    } else if (state.tab === "mol_lab") {
      const mols = (c.molecular_results || []).filter((m) => !q || (m.gene + " " + (m.hgvs_p || "") + " " + m.classification).toLowerCase().includes(q));
      const labs = (c.clinical_lab_results || []).filter((l) => !q || (l.test_name + " " + l.panel).toLowerCase().includes(q));
      const cyts = (c.cytology_assessments || []).filter((y) => !q || (y.specimen_site + " " + y.category_label).toLowerCase().includes(q));
      mc.innerHTML =
        '<div class="panel" style="display:flex;flex-direction:column;gap:14px;">' +
        '  <div><strong>Molecular Variants (' + mols.length + ')</strong><div class="table-scroll" style="margin-top:6px;"><table><thead><tr><th>Assay</th><th>Gene</th><th>Variant (c./p.)</th><th>VAF %</th><th>Classification</th></tr></thead><tbody>' +
        (mols.length ? mols.map((m) => '<tr><td>' + esc(m.assay_type) + '</td><td style="font-weight:700;color:var(--accent);">' + esc(m.gene) + '</td><td style="font-family:monospace;">' + esc((m.hgvs_c || "") + " " + (m.hgvs_p || "")) + '</td><td style="font-family:monospace;">' + (m.vaf_percent != null ? m.vaf_percent.toFixed(1) + "%" : "—") + '</td><td><span class="pill">' + esc(m.classification) + '</span></td></tr>').join("") : '<tr><td colspan="5" style="text-align:center;color:var(--text-3);padding:14px;">No molecular results.</td></tr>') +
        '  </tbody></table></div></div>' +
        '  <div><strong>Clinical Labs (' + labs.length + ') &amp; Cytology (' + cyts.length + ')</strong><div class="table-scroll" style="margin-top:6px;"><table><thead><tr><th>Panel / System</th><th>Test / Site</th><th>Result / Category</th><th>Ref Range / Adequacy</th></tr></thead><tbody>' +
        labs.map((l) => '<tr><td>' + esc(l.panel) + '</td><td>' + esc(l.test_name) + '</td><td style="font-weight:700;color:' + (l.abnormal_flag ? "var(--coral)" : "var(--text-1)") + ';">' + esc(l.value + " " + l.unit) + '</td><td>' + esc(l.reference_range) + '</td></tr>').join("") +
        cyts.map((y) => '<tr><td>Cytology: ' + esc(y.reporting_system) + '</td><td>' + esc(y.specimen_site) + '</td><td style="font-weight:700;color:var(--violet);">' + esc(y.category_label) + '</td><td>' + esc(y.adequacy) + '</td></tr>').join("") +
        (!labs.length && !cyts.length ? '<tr><td colspan="4" style="text-align:center;color:var(--text-3);padding:14px;">No lab or cytology records.</td></tr>' : '') +
        '  </tbody></table></div></div>' +
        '</div>';
    } else if (state.tab === "obs_qc") {
      const obs = c.observations.filter((o) => !q || (o.text + " " + o.category + " " + o.author).toLowerCase().includes(q));
      mc.innerHTML =
        '<div class="panel" style="display:flex;flex-direction:column;gap:12px;">' +
        '  <strong>Recorded Observations (' + obs.length + ')</strong>' +
        (obs.length ? obs.map((o) => '<div class="card"><div style="display:flex;justify-content:space-between;font-size:11px;color:var(--text-3);"><span><b style="color:var(--accent);">' + esc(o.category) + '</b> • ' + esc(o.author) + ' (' + esc(o.source_type) + ')</span><span>' + esc(new Date(o.created_at).toLocaleString()) + '</span></div><p style="margin:6px 0 0;font-size:12.5px;">' + esc(o.text) + '</p></div>').join("") : '<div style="color:var(--text-3);">No observations match filter.</div>') +
        ((c.consultations || []).length ? '<strong>Consultations</strong>' + c.consultations.map((cs) => '<div class="card"><b>' + esc(cs.reviewer_name) + '</b> (' + esc(cs.consult_type) + ' • ' + esc(cs.status) + '): ' + esc(cs.comments) + '</div>').join("") : '') +
        '</div>';
    } else {
      const evs = c.audit_events.filter((ev) => !q || (ev.action + " " + ev.details + " " + ev.actor).toLowerCase().includes(q));
      mc.innerHTML =
        '<div class="panel"><strong>Case Provenance Audit Trail (' + evs.length + ')</strong><div class="table-scroll" style="margin-top:10px;max-height:460px;overflow-y:auto;"><table><thead><tr><th>Timestamp</th><th>Action</th><th>Actor</th><th>Source</th><th>Details</th></tr></thead><tbody>' +
        evs.map((ev) => '<tr><td style="font-family:monospace;font-size:11px;">' + esc(new Date(ev.timestamp).toLocaleString()) + '</td><td style="font-family:monospace;color:var(--accent);">' + esc(ev.action) + '</td><td>' + esc(ev.actor) + '</td><td><span class="pill">' + esc(ev.source_type) + '</span></td><td>' + esc(ev.details) + '</td></tr>').join("") +
        '</tbody></table></div></div>';
    }
  }

  $("inp-search").addEventListener("input", (e) => { state.search = e.target.value; renderMain(); });
  $("btn-json").addEventListener("click", () => dlFile(c.accession_number + "_dossier.json", "application/json", JSON.stringify(c, null, 2)));

  renderKpis();
  renderTabs();
  renderMain();
})();
</script>
</body>
</html>`;
}
