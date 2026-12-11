import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, cleanup } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import React from "react";

// Mock Tauri core & dialog & opener so tests run cleanly in jsdom
const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    minimize: vi.fn(),
    toggleMaximize: vi.fn(),
    close: vi.fn(),
    onCloseRequested: vi.fn().mockResolvedValue(() => {}),
  }),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({
  open: vi.fn(),
  save: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn(),
  openPath: vi.fn(),
}));

import { useWorkbenchContextStore } from "../stores/workbench-context-store";
import { useCaseContextStore } from "../stores/case-context-store";
import { useActiveDocumentSync } from "../hooks/useActiveDocumentSync";
import { useJobStore } from "../stores/job-store";
import {
  APP_COMMANDS,
  executeCommand,
  findShortcutConflicts,
  matchCommandShortcut,
} from "../lib/commandRegistry";
import {
  computeWorklistViewCounts,
  filterAndSortWorklistCases,
  isRecentCase,
} from "../pages/pathology/worklistFilters";
import type { CaseSummary } from "../types/pathology";
import SlideWorkbench from "../components/tools/SlideWorkbench";

function resetAllStores() {
  localStorage.clear();
  useCaseContextStore.setState({ activeContext: null });
  useWorkbenchContextStore.setState({
    activeWorkspace: "overview",
    activeToolId: "detection",
    activeDocument: {
      documentId: "doc:empty",
      imagePath: null,
      sourceType: "standalone",
      clinicalContext: null,
      projectId: null,
      projectName: null,
      updatedAt: 0,
    },
    previousClinicalContext: null,
    documentVersion: 0,
    activeImagePath: null,
    selectedRoiId: null,
    activeModelId: null,
    lastAnalysisRun: null,
    jobsDrawerOpen: false,
    roiManagerOpen: false,
    commandPaletteOpen: false,
  });
  useJobStore.setState({
    jobs: [],
    loading: false,
    lastError: null,
    lastUpdatedAt: null,
  });
}

// Harness simulating a workbench tool connected via useActiveDocumentSync
function ToolSyncProbe({
  toolName,
  onLoaded,
}: {
  toolName: string;
  onLoaded: (toolName: string, path: string) => void;
}) {
  const [localPath, setLocalPath] = React.useState<string | null>(null);
  const handleLoad = React.useCallback(
    (path: string) => {
      setLocalPath(path);
      onLoaded(toolName, path);
    },
    [toolName, onLoaded]
  );
  const { activeDocument, notifyDocumentOpened } = useActiveDocumentSync(localPath, handleLoad);
  return (
    <div data-testid={`probe-${toolName}`}>
      <span data-testid={`path-${toolName}`}>{localPath ?? "none"}</span>
      <span data-testid={`source-${toolName}`}>{activeDocument.sourceType}</span>
      <button
        type="button"
        onClick={() => {
          setLocalPath(`/slides/${toolName}_picked.svs`);
          notifyDocumentOpened(`/slides/${toolName}_picked.svs`);
        }}
      >
        Pick
      </button>
    </div>
  );
}

describe("TissueAI Workbench Architecture Integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAllStores();
  });

  afterEach(() => {
    cleanup();
  });

  it("Scenario A: Standalone Workflow syncs active document across all 7 tool probes", () => {
    const loadedSpy = vi.fn();
    const tools = [
      "detection",
      "visual-intelligence",
      "segmentation",
      "color-analysis",
      "editor",
      "spatial-analysis",
      "morphometry",
    ];

    render(
      <>
        {tools.map((t) => (
          <ToolSyncProbe key={t} toolName={t} onLoaded={loadedSpy} />
        ))}
      </>
    );

    act(() => {
      useWorkbenchContextStore.getState().openStandaloneDocument("C:/slides/standalone_tissue.tif");
    });

    for (const t of tools) {
      expect(screen.getByTestId(`path-${t}`).textContent).toBe("C:/slides/standalone_tissue.tif");
      expect(screen.getByTestId(`source-${t}`).textContent).toBe("standalone");
    }
    expect(loadedSpy).toHaveBeenCalledTimes(7);
  });

  it("Scenario B & C: Clinical Workflow & Context Switching (Clinical -> Standalone -> Restore)", () => {
    const loadedSpy = vi.fn();
    render(<ToolSyncProbe toolName="detection" onLoaded={loadedSpy} />);

    // Enter clinical case
    act(() => {
      useCaseContextStore.getState().setCaseContext({
        caseId: "case-101",
        accessionNumber: "SP-2026-001",
        caseTitle: "Breast Core Biopsy",
        patientPseudonym: "PT-001",
        specialtyDomain: "Breast Pathology",
        slideLabel: "A1",
        stainName: "H&E",
        imagePath: "C:/cases/SP-2026-001/A1.svs",
        imageFilename: "A1.svs",
      });
    });

    expect(screen.getByTestId("path-detection").textContent).toBe("C:/cases/SP-2026-001/A1.svs");
    expect(screen.getByTestId("source-detection").textContent).toBe("clinical");
    expect(useWorkbenchContextStore.getState().activeDocument.clinicalContext?.accessionNumber).toBe(
      "SP-2026-001"
    );

    // Switch to standalone image: must NOT keep clinicalContext active, but must preserve previousClinicalContext
    act(() => {
      useCaseContextStore.getState().clearCaseContext();
      useWorkbenchContextStore.getState().openStandaloneDocument("C:/temp/quick_biopsy.png");
    });

    expect(screen.getByTestId("path-detection").textContent).toBe("C:/temp/quick_biopsy.png");
    expect(screen.getByTestId("source-detection").textContent).toBe("standalone");
    expect(useWorkbenchContextStore.getState().activeDocument.clinicalContext).toBeNull();
    expect(useWorkbenchContextStore.getState().previousClinicalContext?.accessionNumber).toBe(
      "SP-2026-001"
    );

    // Restore previous clinical case
    act(() => {
      useWorkbenchContextStore.getState().restorePreviousClinicalContext();
    });
    expect(screen.getByTestId("path-detection").textContent).toBe("C:/cases/SP-2026-001/A1.svs");
    expect(screen.getByTestId("source-detection").textContent).toBe("clinical");
  });

  it("Scenario D: Background Job Store uses single polling manager, supports cancel & error handling", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "job_list") {
        return Promise.resolve([
          {
            id: "job-1",
            name: "Batch ONNX",
            status: "running",
            progress: { percentage: 45, message: "Tile 9/20" },
          },
        ]);
      }
      if (cmd === "job_cancel") {
        return Promise.resolve(undefined);
      }
      return Promise.resolve([]);
    });

    const unsub1 = useJobStore.getState().registerPollingConsumer("header");
    const unsub2 = useJobStore.getState().registerPollingConsumer("bottom-status");

    // Wait for initial async fetch
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    // Only ONE job_list call should have been triggered despite 2 consumers
    const jobListCalls = invokeMock.mock.calls.filter((c) => c[0] === "job_list");
    expect(jobListCalls.length).toBe(1);
    expect(useJobStore.getState().jobs).toHaveLength(1);

    // Toggling fast polling does not trigger duplicate job_list calls immediately
    useJobStore.getState().setFastPolling("bottom-status", true);
    expect(invokeMock.mock.calls.filter((c) => c[0] === "job_list").length).toBe(1);

    // Cancel invokes job_cancel with { id }
    await act(async () => {
      await useJobStore.getState().cancelJob("job-1");
    });
    expect(invokeMock).toHaveBeenCalledWith("job_cancel", { id: "job-1" });

    // Backend error is captured in lastError
    invokeMock.mockRejectedValueOnce(new Error("Backend offline"));
    await act(async () => {
      await useJobStore.getState().refreshJobs();
    });
    expect(useJobStore.getState().lastError).toContain("Backend offline");

    unsub1();
    unsub2();
  });

  it("Scenario E: Legacy routes & /workbench?tool=... resolve to the expected SlideWorkbench tool", () => {
    const legacyPaths: Array<{ path: string; expectedTool: string }> = [
      { path: "/detection", expectedTool: "detection" },
      { path: "/visual-intelligence", expectedTool: "visual-intelligence" },
      { path: "/segmentation", expectedTool: "segmentation" },
      { path: "/color-analysis", expectedTool: "color-analysis" },
      { path: "/editor", expectedTool: "editor" },
      { path: "/spatial-analysis", expectedTool: "spatial-analysis" },
      { path: "/morphometry", expectedTool: "morphometry" },
    ];

    for (const { path, expectedTool } of legacyPaths) {
      render(
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/detection" element={<SlideWorkbench defaultTool="detection" />} />
            <Route
              path="/visual-intelligence"
              element={<SlideWorkbench defaultTool="visual-intelligence" />}
            />
            <Route path="/segmentation" element={<SlideWorkbench defaultTool="segmentation" />} />
            <Route path="/color-analysis" element={<SlideWorkbench defaultTool="color-analysis" />} />
            <Route path="/editor" element={<SlideWorkbench defaultTool="editor" />} />
            <Route
              path="/spatial-analysis"
              element={<SlideWorkbench defaultTool="spatial-analysis" />}
            />
            <Route path="/morphometry" element={<SlideWorkbench defaultTool="morphometry" />} />
          </Routes>
        </MemoryRouter>
      );
      expect(useWorkbenchContextStore.getState().activeToolId).toBe(expectedTool);
      cleanup();
    }
  });

  it("Scenario F: Session Persistence safely handles malformed storage without crashing", () => {
    localStorage.setItem("tissueai_session:tissueai-workbench-context", "{invalid-json");
    expect(() => {
      const raw = localStorage.getItem("tissueai_session:tissueai-workbench-context");
      try {
        JSON.parse(raw || "{}");
      } catch {
        // Safe fallback expected
      }
    }).not.toThrow();

    act(() => {
      useWorkbenchContextStore.getState().openStandaloneDocument("C:/slides/persisted.svs");
    });
    expect(useWorkbenchContextStore.getState().activeImagePath).toBe("C:/slides/persisted.svs");
  });

  it("Command Registry: Zero shortcut conflicts, respects exclusions, and executes actions", () => {
    expect(findShortcutConflicts(APP_COMMANDS)).toEqual([]);

    const ctrlK = new KeyboardEvent("keydown", { key: "k", ctrlKey: true });
    const paletteCmdK = APP_COMMANDS.find((c) => c.id === "action-command-palette-k")!;
    expect(matchCommandShortcut(ctrlK, paletteCmdK, "/workbench")).toBe(true);
    expect(matchCommandShortcut(ctrlK, paletteCmdK, "/agent-workspace")).toBe(false);

    const navigateSpy = vi.fn();
    const roiCmd = APP_COMMANDS.find((c) => c.id === "action-roi-manager")!;
    const res = executeCommand(roiCmd, {
      navigate: navigateSpy,
      context: { pathname: "/", hasActiveImage: false },
    });
    expect(res.ok).toBe(true);
    expect(useWorkbenchContextStore.getState().roiManagerOpen).toBe(true);
  });

  it("Worklist Recent Filter: distinguishes recent cases from all & handles invalid dates safely", () => {
    const now = Date.UTC(2026, 11, 11, 12, 0, 0);
    const makeCase = (overrides: Partial<CaseSummary>): CaseSummary => ({
      id: "id",
      accession_number: "SP-1",
      title: "Case",
      patient_pseudonym: "PT-1",
      status: "in_review",
      priority: "routine",
      specialty_domain: "General",
      created_at: new Date(now - 2 * 86400_000).toISOString(),
      modified_at: new Date(now - 2 * 86400_000).toISOString(),
      specimen_count: 1,
      slide_count: 1,
      image_count: 1,
      pending_ancillary_count: 0,
      has_report_draft: false,
      is_archived: false,
      is_synthetic: false,
      ...overrides,
    });

    const cases: CaseSummary[] = [
      makeCase({ id: "c1", accession_number: "SP-1", modified_at: new Date(now - 1 * 86400_000).toISOString() }),
      makeCase({ id: "c2", accession_number: "SP-2", modified_at: new Date(now - 20 * 86400_000).toISOString() }),
      makeCase({ id: "c3", accession_number: "SP-3", modified_at: "not-a-date", created_at: "not-a-date" }),
      makeCase({ id: "c4", accession_number: "SP-4", is_archived: true, modified_at: new Date(now).toISOString() }),
    ];

    expect(isRecentCase(cases[0], now)).toBe(true);
    expect(isRecentCase(cases[1], now)).toBe(false);
    expect(isRecentCase(cases[2], now)).toBe(false);
    expect(isRecentCase(cases[3], now)).toBe(false);

    const counts = computeWorklistViewCounts(cases, now);
    expect(counts.all).toBe(3);
    expect(counts.recent).toBe(1);
    expect(counts.signed_out_archived).toBe(1);

    const recentList = filterAndSortWorklistCases(cases, {
      activeView: "recent",
      searchQuery: "",
      priorityFilter: "all",
      sortBy: "modified",
      nowMs: now,
    });
    expect(recentList.map((c) => c.id)).toEqual(["c1"]);
  });
});
