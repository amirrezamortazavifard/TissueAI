import type { CasePriority, CaseSummary } from "../../types/pathology";

export type WorklistView =
  | "all"
  | "recent"
  | "received"
  | "in_review"
  | "awaiting_tests"
  | "draft_report"
  | "ready_for_sign_out"
  | "signed_out_archived";

export const RECENT_WINDOW_DAYS = 7;

export function parseCaseActivityTimestamp(c: Pick<CaseSummary, "modified_at" | "created_at">): number | null {
  if (c.modified_at) {
    const modTs = Date.parse(c.modified_at);
    if (Number.isFinite(modTs)) return modTs;
  }
  if (c.created_at) {
    const createdTs = Date.parse(c.created_at);
    if (Number.isFinite(createdTs)) return createdTs;
  }
  return null;
}

export function isRecentCase(
  c: CaseSummary,
  nowMs: number = Date.now(),
  windowDays: number = RECENT_WINDOW_DAYS
): boolean {
  if (c.is_archived) return false;
  const ts = parseCaseActivityTimestamp(c);
  if (ts === null) return false;
  const windowMs = windowDays * 24 * 60 * 60 * 1000;
  return nowMs - ts <= windowMs && ts <= nowMs + 60_000;
}

export function computeWorklistViewCounts(
  cases: CaseSummary[],
  nowMs: number = Date.now()
): Record<WorklistView, number> {
  const active = cases.filter((c) => !c.is_archived);
  return {
    all: active.length,
    recent: active.filter((c) => isRecentCase(c, nowMs)).length,
    received: active.filter((c) => c.status === "received" || !c.assigned_to).length,
    in_review: active.filter((c) => c.status === "in_review").length,
    awaiting_tests: active.filter(
      (c) => c.status === "awaiting_tests" || c.pending_ancillary_count > 0
    ).length,
    draft_report: active.filter((c) => c.status === "draft_report" || c.has_report_draft).length,
    ready_for_sign_out: active.filter((c) => c.status === "ready_for_sign_out").length,
    signed_out_archived: cases.filter(
      (c) => c.is_archived || c.status === "signed_out" || c.status === "amended"
    ).length,
  };
}

export function filterAndSortWorklistCases(
  cases: CaseSummary[],
  opts: {
    activeView: WorklistView;
    searchQuery: string;
    priorityFilter: "all" | CasePriority;
    sortBy: "modified" | "created" | "accession";
    nowMs?: number;
  }
): CaseSummary[] {
  const { activeView, searchQuery, priorityFilter, sortBy, nowMs = Date.now() } = opts;
  const q = searchQuery.trim().toLowerCase();

  const list = cases.filter((c) => {
    if (activeView === "signed_out_archived") {
      if (!(c.is_archived || c.status === "signed_out" || c.status === "amended")) return false;
    } else {
      if (c.is_archived) return false;
      if (activeView === "recent" && !isRecentCase(c, nowMs)) return false;
      if (activeView === "received" && !(c.status === "received" || !c.assigned_to)) return false;
      if (activeView === "in_review" && c.status !== "in_review") return false;
      if (
        activeView === "awaiting_tests" &&
        !(c.status === "awaiting_tests" || c.pending_ancillary_count > 0)
      ) {
        return false;
      }
      if (activeView === "draft_report" && !(c.status === "draft_report" || c.has_report_draft)) {
        return false;
      }
      if (activeView === "ready_for_sign_out" && c.status !== "ready_for_sign_out") {
        return false;
      }
    }

    if (priorityFilter !== "all" && c.priority !== priorityFilter) return false;
    if (!q) return true;
    return (
      c.accession_number.toLowerCase().includes(q) ||
      c.title.toLowerCase().includes(q) ||
      c.patient_pseudonym.toLowerCase().includes(q) ||
      c.specialty_domain.toLowerCase().includes(q) ||
      (c.assigned_to || "").toLowerCase().includes(q)
    );
  });

  list.sort((a, b) => {
    if (sortBy === "accession") return a.accession_number.localeCompare(b.accession_number);
    if (sortBy === "created") {
      const ta = Date.parse(a.created_at || "") || 0;
      const tb = Date.parse(b.created_at || "") || 0;
      return tb - ta;
    }
    const ta = parseCaseActivityTimestamp(a) ?? 0;
    const tb = parseCaseActivityTimestamp(b) ?? 0;
    return tb - ta;
  });

  return list;
}
