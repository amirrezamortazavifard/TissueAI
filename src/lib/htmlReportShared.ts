/**
 * Shared escaping helpers and base offline HTML/CSS foundation
 * for interactive browser reports exported across TissueAI tabs.
 */

export function escapeJsonForScriptTag(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function escapeHtmlText(text: string): string {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export const BASE_REPORT_CSS = `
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
    --violet: #a78bfa;
    --coral: #f16b75;
    --shadow: 0 18px 45px rgba(0, 0, 0, 0.45);
  }
  [data-theme="light"] {
    --bg-page: #f1f5f9;
    --bg-panel: #ffffff;
    --bg-card: #f8fafc;
    --bg-elev: #e2e8f0;
    --border: rgba(15, 23, 42, 0.11);
    --border-strong: rgba(2, 132, 199, 0.45);
    --text-1: #0f172a;
    --text-2: #334155;
    --text-3: #64748b;
    --accent: #0891b2;
    --emerald: #059669;
    --amber: #d97706;
    --violet: #7c3aed;
    --coral: #dc2626;
    --shadow: 0 10px 30px rgba(15, 23, 42, 0.08);
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; background: var(--bg-page); color: var(--text-1);
    font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    line-height: 1.48;
  }
  button, input, select { font-family: inherit; }
  button:focus-visible, input:focus-visible, select:focus-visible, [tabindex="0"]:focus-visible {
    outline: 2px solid var(--accent); outline-offset: 2px;
  }
  .shell { max-width: 1500px; margin: 0 auto; padding: 20px; display: flex; flex-direction: column; gap: 16px; }
  .panel { background: var(--bg-panel); border: 1px solid var(--border); border-radius: 15px; box-shadow: var(--shadow); padding: 16px; }
  .card { background: var(--bg-card); border: 1px solid var(--border); border-radius: 11px; padding: 12px; }
  .topbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
  .brand { display: flex; align-items: center; gap: 12px; }
  .brand-badge {
    width: 40px; height: 40px; border-radius: 11px;
    background: linear-gradient(135deg, rgba(50,213,232,0.24), rgba(32,201,151,0.2));
    border: 1px solid var(--border-strong); display: grid; place-items: center;
    font-weight: 800; color: var(--accent); font-size: 14px;
  }
  .meta-pills { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 5px; }
  .pill {
    font-size: 11px; padding: 3px 9px; border-radius: 999px;
    background: var(--bg-elev); border: 1px solid var(--border); color: var(--text-2);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .btn {
    border: 1px solid var(--border); background: var(--bg-card); color: var(--text-1);
    padding: 7px 12px; border-radius: 9px; font-size: 12px; font-weight: 600;
    cursor: pointer; display: inline-flex; align-items: center; gap: 6px; transition: 0.15s;
  }
  .btn:hover:not(:disabled) { border-color: var(--accent); color: var(--accent); }
  .btn:disabled { opacity: 0.4; cursor: not-allowed; }
  .btn.active { background: rgba(50,213,232,0.16); border-color: var(--accent); color: var(--accent); }
  .btn-primary { background: linear-gradient(135deg, #22b8cf, #20c997); color: #05131c; border: none; }
  .btn-primary:hover:not(:disabled) { filter: brightness(1.06); color: #05131c; }
  .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
  .kpi-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--text-3); font-weight: 700; }
  .kpi-value { font-size: 23px; font-weight: 800; margin-top: 4px; font-variant-numeric: tabular-nums; }
  .kpi-sub { font-size: 11.5px; color: var(--text-3); margin-top: 2px; }
  .tab-bar { display: flex; flex-wrap: wrap; gap: 7px; }
  .tab-btn {
    border: 1px solid var(--border); background: var(--bg-card); color: var(--text-2);
    border-radius: 9px; padding: 7px 13px; font-size: 12px; font-weight: 600; cursor: pointer;
    display: inline-flex; align-items: center; gap: 6px; transition: 0.15s;
  }
  .tab-btn.active { background: rgba(50,213,232,0.16); color: var(--accent); border-color: var(--accent); }
  input[type="text"], input[type="search"], select {
    background: var(--bg-card); color: var(--text-1); border: 1px solid var(--border);
    border-radius: 8px; padding: 6px 10px; font-size: 12px; outline: none;
  }
  input[type="search"]:focus, select:focus { border-color: var(--accent); }
  input[type="range"] { accent-color: var(--accent); cursor: pointer; }
  .table-scroll { overflow-x: auto; border-radius: 10px; border: 1px solid var(--border); }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  th {
    text-align: left; padding: 9px 10px; background: var(--bg-card); color: var(--text-3);
    font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em;
    border-bottom: 1px solid var(--border); white-space: nowrap;
  }
  th:has(> button) { padding: 0; }
  th > button.sort-btn {
    width: 100%; min-height: 34px; padding: 8px 10px; background: transparent; border: none;
    color: inherit; font: inherit; text-transform: inherit; letter-spacing: inherit;
    text-align: left; cursor: pointer; display: flex; align-items: center; gap: 5px;
  }
  th > button.sort-btn:hover { color: var(--accent); }
  th[aria-sort="ascending"] .sort-ind::after { content: "▲"; color: var(--accent); font-size: 9px; }
  th[aria-sort="descending"] .sort-ind::after { content: "▼"; color: var(--accent); font-size: 9px; }
  th:not([aria-sort]) .sort-ind::after { content: "⇅"; opacity: 0.35; font-size: 10px; }
  td { padding: 8px 10px; border-bottom: 1px solid var(--border); vertical-align: middle; }
  tr.data-row { cursor: pointer; transition: background 0.12s; }
  tr.data-row:hover { background: var(--bg-elev); }
  tr.data-row.selected { background: rgba(50,213,232,0.13); }
  @media print {
    .no-print, .actions { display: none !important; }
    body { background: #fff; color: #000; }
    .panel { box-shadow: none; break-inside: avoid; }
  }
`;

export const REPORT_BOOTSTRAP_JS = `
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  const bindThemeAndPrint = () => {
    const tBtn = $("btn-theme");
    if (tBtn) {
      tBtn.addEventListener("click", () => {
        const root = document.documentElement;
        const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
        root.setAttribute("data-theme", next);
        tBtn.textContent = "Theme: " + (next === "dark" ? "Dark" : "Light");
      });
    }
    const pBtn = $("btn-print");
    if (pBtn) pBtn.addEventListener("click", () => window.print());
  };
  const dlFile = (name, mime, content) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
`;
