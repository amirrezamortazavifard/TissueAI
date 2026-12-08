import type { Organ } from "../../lib/anatomy/anatomy-data";
import type { OrganPathologyProfile } from "../../lib/anatomy/pathology-profiles";
import {
  BASE_REPORT_CSS,
  REPORT_BOOTSTRAP_JS,
  escapeHtmlText,
  escapeJsonForScriptTag,
} from "../../lib/htmlReportShared";

export interface AnatomyHtmlReportInput {
  generatedAt: string;
  organ: Organ;
  profile: OrganPathologyProfile;
  compareOrgan: Organ | null;
  compareProfile: OrganPathologyProfile | null;
  snapshotDataUrl: string | null;
  notes: string;
  caseLabel?: string;
}

export function buildAnatomyHtmlReport(input: AnatomyHtmlReportInput): string {
  const {
    generatedAt,
    organ,
    profile,
    compareOrgan,
    compareProfile,
    snapshotDataUrl,
    notes,
    caseLabel,
  } = input;

  const payload = {
    generatedAt,
    organ: {
      id: organ.id,
      name: organ.name,
      scientificName: organ.scientificName,
      system: organ.system,
      size: organ.size,
      weight: organ.weight,
      location: organ.location,
      bloodSupply: organ.bloodSupply,
      description: organ.description,
      medical: organ.medical,
      tissue: organ.tissue,
      conditions: organ.conditions,
      accent: organ.accent,
      hotspots: organ.hotspots,
    },
    profile,
    compareOrgan: compareOrgan
      ? {
          id: compareOrgan.id,
          name: compareOrgan.name,
          scientificName: compareOrgan.scientificName,
          system: compareOrgan.system,
          size: compareOrgan.size,
          weight: compareOrgan.weight,
          location: compareOrgan.location,
          bloodSupply: compareOrgan.bloodSupply,
          description: compareOrgan.description,
          medical: compareOrgan.medical,
        }
      : null,
    compareProfile,
    snapshotDataUrl,
    notes,
    caseLabel: caseLabel ?? null,
  };

  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>TissueAI Specimen Atlas — ${escapeHtmlText(organ.name)} (${escapeHtmlText(organ.scientificName)})</title>
  <style>
${BASE_REPORT_CSS}
    .grid-2 { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: 14px; }
    .snapshot-frame {
      width: 100%; aspect-ratio: 16 / 10; border-radius: 12px; overflow: hidden;
      border: 1px solid var(--border); background: radial-gradient(circle at 50% 45%, #111c30, #060a13);
      display: grid; place-items: center;
    }
    .snapshot-frame img { width: 100%; height: 100%; object-fit: contain; }
    .tag-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .tag-chip {
      padding: 4px 10px; border-radius: 999px; font-size: 11.5px; font-weight: 600;
      border: 1px solid var(--border); background: var(--bg-elev); color: var(--text-2);
    }
    .tag-chip.accent { border-color: rgba(50,213,232,0.45); color: var(--accent); background: rgba(50,213,232,0.12); }
    .tag-chip.emerald { border-color: rgba(32,201,151,0.45); color: var(--emerald); background: rgba(32,201,151,0.12); }
    .swatch { width: 9px; height: 9px; border-radius: 50%; display: inline-block; flex-shrink: 0; }
    .notes-area {
      width: 100%; min-height: 150px; padding: 12px; border-radius: 10px;
      border: 1px solid var(--border); background: var(--bg-card); color: var(--text-1);
      font: 400 13px/1.6 Inter, sans-serif; resize: vertical;
    }
    .hidden { display: none !important; }
    @media (max-width: 960px) { .grid-2 { grid-template-columns: 1fr; } }
  </style>
</head>
<body>
  <div class="shell">
    <header class="panel topbar">
      <div class="brand">
        <div class="brand-badge">3D</div>
        <div>
          <div style="font-size:18px;font-weight:800;letter-spacing:-0.01em">
            TissueAI Specimen Atlas &amp; Pathology Reference
          </div>
          <div class="meta-pills">
            <span class="pill">${escapeHtmlText(organ.name)} · ${escapeHtmlText(organ.scientificName)}</span>
            <span class="pill">${escapeHtmlText(organ.system)}</span>
            <span class="pill">${escapeHtmlText(profile.specialty)}</span>
            ${caseLabel ? `<span class="pill">Case: ${escapeHtmlText(caseLabel)}</span>` : ""}
            <span class="pill">${escapeHtmlText(generatedAt)}</span>
          </div>
        </div>
      </div>
      <div class="actions no-print">
        <button id="btn-export-json" class="btn">Export JSON</button>
        <button id="btn-export-csv" class="btn">Landmarks CSV</button>
        <button id="btn-theme" class="btn">Theme: Dark</button>
        <button id="btn-print" class="btn btn-primary">Print / PDF</button>
      </div>
    </header>

    <section class="kpi-grid">
      <div class="panel">
        <div class="kpi-label">Gross Size</div>
        <div class="kpi-value" style="font-size:17px">${escapeHtmlText(organ.size)}</div>
      </div>
      <div class="panel">
        <div class="kpi-label">Reference Mass</div>
        <div class="kpi-value" style="font-size:17px">${escapeHtmlText(organ.weight)}</div>
      </div>
      <div class="panel">
        <div class="kpi-label">Anatomic Site</div>
        <div class="kpi-value" style="font-size:16px">${escapeHtmlText(organ.location)}</div>
      </div>
      <div class="panel">
        <div class="kpi-label">Blood Supply / Vascular</div>
        <div class="kpi-value" style="font-size:16px">${escapeHtmlText(organ.bloodSupply)}</div>
      </div>
    </section>

    <nav class="tab-bar no-print">
      <button class="tab-btn active" data-tab="overview">Pathology &amp; Gross Overview</button>
      <button class="tab-btn" data-tab="stains">Stains &amp; IHC Panel (${profile.keyStains.length + profile.ihcPanels.length})</button>
      <button class="tab-btn" data-tab="landmarks">Anatomical Landmarks (${organ.hotspots.length})</button>
      ${compareOrgan ? `<button class="tab-btn" data-tab="compare">Compare: ${escapeHtmlText(organ.name)} vs ${escapeHtmlText(compareOrgan.name)}</button>` : ""}
      <button class="tab-btn" data-tab="notes">Bench Notes</button>
    </nav>

    <section id="tab-overview" class="panel">
      <div class="grid-2">
        <div style="display:flex;flex-direction:column;gap:12px">
          <div class="snapshot-frame">
            ${
              snapshotDataUrl
                ? `<img src="${escapeHtmlText(snapshotDataUrl)}" alt="${escapeHtmlText(organ.name)} 3D Specimen Snapshot" />`
                : `<div style="color:var(--text-3);font-size:13px">3D WebGL snapshot not captured</div>`
            }
          </div>
          <div class="card">
            <div class="kpi-label">Anatomical Summary</div>
            <p style="margin:6px 0 0;font-size:13px;color:var(--text-2)">${escapeHtmlText(organ.description)}</p>
          </div>
          <div class="card">
            <div class="kpi-label">Recommended TissueAI Module</div>
            <p style="margin:6px 0 0;font-size:13px;color:var(--accent);font-weight:700">${escapeHtmlText(profile.recommendedWorkflow)}</p>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:12px">
          <div class="card">
            <div class="kpi-label">Normal Baseline Histology</div>
            <p style="margin:6px 0 0;font-size:13px;color:var(--text-2)">${escapeHtmlText(profile.normalHistology)}</p>
          </div>
          <div class="card">
            <div class="kpi-label">Gross Dissection &amp; CAP Margin Protocol</div>
            <p style="margin:6px 0 0;font-size:13px;color:var(--text-2)">${escapeHtmlText(profile.grossSampling)}</p>
          </div>
          <div class="card">
            <div class="kpi-label">Diagnostic Correlation &amp; Clinical Relevance</div>
            <p style="margin:6px 0 0;font-size:13px;color:var(--text-2)">${escapeHtmlText(organ.medical)}</p>
            <div class="tag-row" style="margin-top:10px">
              ${profile.diagnosticEntities.map((d) => `<span class="tag-chip">${escapeHtmlText(d)}</span>`).join("")}
            </div>
          </div>
        </div>
      </div>
    </section>

    <section id="tab-stains" class="panel hidden">
      <div class="grid-2">
        <div class="card">
          <div class="kpi-label">Special &amp; Histochemical Stains</div>
          <div class="tag-row">
            ${profile.keyStains.map((s) => `<span class="tag-chip accent">${escapeHtmlText(s)}</span>`).join("")}
          </div>
        </div>
        <div class="card">
          <div class="kpi-label">Core Immunohistochemistry (IHC) Antibody Panel</div>
          <div class="tag-row">
            ${profile.ihcPanels.map((p) => `<span class="tag-chip emerald">${escapeHtmlText(p)}</span>`).join("")}
          </div>
        </div>
      </div>
    </section>

    <section id="tab-landmarks" class="panel hidden">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:10px;flex-wrap:wrap">
        <span style="font-size:13px;font-weight:700">Annotated Specimen Landmarks</span>
        <input id="landmark-filter" type="search" placeholder="Filter landmark name or detail..." />
      </div>
      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Landmark</th>
              <th>Anatomical / Functional Detail</th>
              <th>3D Anchor (X, Y, Z)</th>
            </tr>
          </thead>
          <tbody id="landmark-tbody"></tbody>
        </table>
      </div>
    </section>

    ${
      compareOrgan && compareProfile
        ? `<section id="tab-compare" class="panel hidden">
      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Attribute</th>
              <th>${escapeHtmlText(organ.name)}</th>
              <th>${escapeHtmlText(compareOrgan.name)}</th>
            </tr>
          </thead>
          <tbody>
            <tr><td><strong>System &amp; Specialty</strong></td><td>${escapeHtmlText(organ.system)} — ${escapeHtmlText(profile.specialty)}</td><td>${escapeHtmlText(compareOrgan.system)} — ${escapeHtmlText(compareProfile.specialty)}</td></tr>
            <tr><td><strong>Vascular Supply</strong></td><td>${escapeHtmlText(organ.bloodSupply)}</td><td>${escapeHtmlText(compareOrgan.bloodSupply)}</td></tr>
            <tr><td><strong>Baseline Histology</strong></td><td>${escapeHtmlText(profile.normalHistology)}</td><td>${escapeHtmlText(compareProfile.normalHistology)}</td></tr>
            <tr><td><strong>Core IHC Panel</strong></td><td>${escapeHtmlText(profile.ihcPanels.join(", "))}</td><td>${escapeHtmlText(compareProfile.ihcPanels.join(", "))}</td></tr>
            <tr><td><strong>Special Stains</strong></td><td>${escapeHtmlText(profile.keyStains.join(", "))}</td><td>${escapeHtmlText(compareProfile.keyStains.join(", "))}</td></tr>
            <tr><td><strong>Recommended TissueAI Workflow</strong></td><td>${escapeHtmlText(profile.recommendedWorkflow)}</td><td>${escapeHtmlText(compareProfile.recommendedWorkflow)}</td></tr>
          </tbody>
        </table>
      </div>
    </section>`
        : ""
    }

    <section id="tab-notes" class="panel hidden">
      <div class="kpi-label" style="margin-bottom:8px">Pathologist Gross &amp; Specimen Bench Notes</div>
      <textarea id="bench-notes" class="notes-area" placeholder="Enter specimen gross or diagnostic observations...">${escapeHtmlText(notes)}</textarea>
      <div style="margin-top:8px;font-size:11.5px;color:var(--text-3)">
        Edits in this browser sheet are included when clicking "Export JSON" or "Print / PDF".
      </div>
    </section>
  </div>

  <script id="report-data" type="application/json">${escapeJsonForScriptTag(payload)}</script>
  <script>
${REPORT_BOOTSTRAP_JS}
    const DATA = JSON.parse(document.getElementById("report-data").textContent);
    bindThemeAndPrint();

    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        const target = btn.getAttribute("data-tab");
        document.querySelectorAll("section[id^='tab-']").forEach((sec) => {
          sec.classList.toggle("hidden", sec.id !== "tab-" + target);
        });
      });
    });

    const renderLandmarks = (q = "") => {
      const tbody = $("landmark-tbody");
      if (!tbody) return;
      const term = q.trim().toLowerCase();
      const rows = (DATA.organ.hotspots || []).filter((h) => {
        if (!term) return true;
        return h.label.toLowerCase().includes(term) || h.detail.toLowerCase().includes(term);
      });
      if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="3" style="color:var(--text-3)">No landmarks match filter.</td></tr>';
        return;
      }
      tbody.innerHTML = rows.map((h) => \`
        <tr class="data-row">
          <td><div style="display:flex;align-items:center;gap:8px;font-weight:600"><span class="swatch" style="background:\${esc(h.color)}"></span>\${esc(h.label)}</div></td>
          <td>\${esc(h.detail)}</td>
          <td style="font-family:ui-monospace,monospace;font-size:11.5px;color:var(--text-3)">(\${h.position.map((v) => Number(v).toFixed(2)).join(", ")})</td>
        </tr>\`).join("");
    };
    renderLandmarks();
    $("landmark-filter")?.addEventListener("input", (e) => renderLandmarks(e.target.value));

    $("btn-export-json")?.addEventListener("click", () => {
      const latestNotes = $("bench-notes")?.value ?? DATA.notes ?? "";
      dlFile("anatomy-" + DATA.organ.id + "-reference.json", "application/json", JSON.stringify({ ...DATA, notes: latestNotes }, null, 2));
    });

    $("btn-export-csv")?.addEventListener("click", () => {
      const lines = ["id,label,detail,x,y,z"];
      (DATA.organ.hotspots || []).forEach((h) => {
        lines.push([h.id, h.label, h.detail, ...h.position].map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(","));
      });
      dlFile("anatomy-" + DATA.organ.id + "-landmarks.csv", "text/csv", lines.join("\\n"));
    });
  </script>
</body>
</html>`;
}
