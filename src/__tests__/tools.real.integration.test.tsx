import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act, cleanup, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import React from "react";

// JSDOM polyfills for Canvas / ResizeObserver / matchMedia
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
if (typeof window.matchMedia !== "function") {
  window.matchMedia = () =>
    ({
      matches: false,
      media: "",
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}
HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
  clearRect: vi.fn(),
  fillRect: vi.fn(),
  drawImage: vi.fn(),
  save: vi.fn(),
  restore: vi.fn(),
  scale: vi.fn(),
  translate: vi.fn(),
  rotate: vi.fn(),
  beginPath: vi.fn(),
  moveTo: vi.fn(),
  lineTo: vi.fn(),
  stroke: vi.fn(),
  fill: vi.fn(),
  arc: vi.fn(),
  rect: vi.fn(),
  setTransform: vi.fn(),
  getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 })),
  putImageData: vi.fn(),
  createImageData: vi.fn(() => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 })),
  measureText: vi.fn(() => ({ width: 10 })),
})) as unknown as typeof HTMLCanvasElement.prototype.getContext;

const invokeMock = vi.fn();
const openDialogMock = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({
    onDragDropEvent: vi.fn().mockResolvedValue(() => {}),
  }),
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
  open: (...args: unknown[]) => openDialogMock(...args),
  save: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn(),
  openPath: vi.fn(),
}));

import { NotificationProvider } from "../contexts/NotificationContext";
import { useWorkbenchContextStore } from "../stores/workbench-context-store";
import { useCaseContextStore } from "../stores/case-context-store";
import Detection from "../components/tools/Detection";
import VisualIntelligence from "../components/tools/VisualIntelligence";
import Segmentation from "../components/tools/Segmentation";
import ColorAnalysis from "../components/tools/ColorAnalysis";
import Editor from "../components/tools/Editor";
import SpatialAnalysis from "../components/tools/SpatialAnalysis";
import Morphometry from "../components/tools/Morphometry";

const SAMPLE_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

function defaultInvokeHandler(cmd: string, args?: Record<string, unknown>) {
  const path =
    (args?.imagePath as string) || (args?.path as string) || "C:/slides/default.png";
  switch (cmd) {
    case "get_models_directory":
      return Promise.resolve("C:/models");
    case "list_models_in_directory":
      return Promise.resolve([]);
    case "load_detection_image_info":
      return Promise.resolve({
        file_path: path,
        width: 512,
        height: 512,
        mpp_x: 0.5,
        mpp_y: 0.5,
        is_calibrated: true,
        preview_data_url: SAMPLE_PNG_DATA_URL,
      });
    case "dinov3_list_models":
      return Promise.resolve([]);
    case "dinov3_get_active_model":
      return Promise.resolve(null);
    case "dinov3_get_models_dir":
      return Promise.resolve({ exists: false });
    case "dinov3_cache_stats":
      return Promise.resolve({ entry_count: 0, total_bytes: 0 });
    case "dinov3_load_image_preview":
      return Promise.resolve({
        data_url: SAMPLE_PNG_DATA_URL,
        orig_width: 512,
        orig_height: 512,
      });
    case "seg_load_image":
      return Promise.resolve({
        file_path: path,
        width: 512,
        height: 512,
        mpp_x: 0.5,
        mpp_y: 0.5,
        is_calibrated: true,
        preview_data_url: SAMPLE_PNG_DATA_URL,
      });
    case "get_current_calibration":
      return Promise.resolve({ pixels_per_unit: 1, unit_name: "px" });
    case "get_calibration_grid_data":
      return Promise.resolve(null);
    case "list_segmentation_projects":
      return Promise.resolve([]);
    case "color_load_image":
      return Promise.resolve({
        file_path: path,
        width: 512,
        height: 512,
        original_width: 512,
        original_height: 512,
        format: "PNG",
        preview_data_url: SAMPLE_PNG_DATA_URL,
      });
    case "color_compute_histogram":
      return Promise.resolve({ r: [], g: [], b: [] });
    case "load_editor_image":
      return Promise.resolve({
        width: 512,
        height: 512,
        base64: SAMPLE_PNG_DATA_URL,
      });
    case "get_system_fonts":
      return Promise.resolve(["Arial"]);
    case "spatial_load_image_preview":
      return Promise.resolve({
        path,
        width: 512,
        height: 512,
        preview_data_url: SAMPLE_PNG_DATA_URL,
      });
    case "workflow_get_pipeline":
      return Promise.resolve({ steps: [] });
    case "sci_image_list_assets":
      return Promise.resolve([]);
    default:
      return Promise.resolve(null);
  }
}

function resetStores() {
  localStorage.clear();
  useCaseContextStore.setState({ activeContext: null });
  useWorkbenchContextStore.setState({
    activeWorkspace: "slide-lab",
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
}

function wrap(ui: React.ReactElement) {
  return (
    <MemoryRouter>
      <NotificationProvider>{ui}</NotificationProvider>
    </MemoryRouter>
  );
}

describe("Real Seven Tools Integration (Open, Switch, Clear, Async Race)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStores();
    invokeMock.mockImplementation((cmd: string, args?: Record<string, unknown>) =>
      defaultInvokeHandler(cmd, args)
    );
  });

  afterEach(() => {
    cleanup();
  });

  const toolCases: Array<{
    name: string;
    component: React.ReactElement;
    loadCmd: string;
    getPathArg: (args: Record<string, unknown>) => string | undefined;
    expectClearedText?: RegExp;
  }> = [
    {
      name: "Detection",
      component: <Detection />,
      loadCmd: "load_detection_image_info",
      getPathArg: (a) => a?.imagePath as string,
    },
    {
      name: "VisualIntelligence",
      component: <VisualIntelligence />,
      loadCmd: "dinov3_load_image_preview",
      getPathArg: (a) => a?.imagePath as string,
    },
    {
      name: "Segmentation",
      component: <Segmentation />,
      loadCmd: "seg_load_image",
      getPathArg: (a) => a?.imagePath as string,
    },
    {
      name: "ColorAnalysis",
      component: <ColorAnalysis />,
      loadCmd: "color_load_image",
      getPathArg: (a) => a?.path as string,
    },
    {
      name: "Editor",
      component: <Editor />,
      loadCmd: "load_editor_image",
      getPathArg: (a) => a?.path as string,
    },
    {
      name: "SpatialAnalysis",
      component: <SpatialAnalysis />,
      loadCmd: "spatial_load_image_preview",
      getPathArg: (a) => a?.path as string,
    },
    {
      name: "Morphometry",
      component: <Morphometry />,
      loadCmd: "spatial_load_image_preview",
      getPathArg: (a) => a?.path as string,
    },
  ];

  for (const tc of toolCases) {
    it(`${tc.name}: Open, Switch, and Clear Active Document`, async () => {
      render(wrap(tc.component));

      // 1. Open Document A
      act(() => {
        useWorkbenchContextStore.getState().openStandaloneDocument("C:/slides/alpha.png");
      });

      await waitFor(() => {
        const calls = invokeMock.mock.calls.filter(
          (c) => c[0] === tc.loadCmd && tc.getPathArg(c[1] as Record<string, unknown>) === "C:/slides/alpha.png"
        );
        expect(calls.length).toBeGreaterThanOrEqual(1);
      });

      // 2. Switch Document to B
      act(() => {
        useWorkbenchContextStore.getState().openStandaloneDocument("C:/slides/beta.png");
      });

      await waitFor(() => {
        const calls = invokeMock.mock.calls.filter(
          (c) => c[0] === tc.loadCmd && tc.getPathArg(c[1] as Record<string, unknown>) === "C:/slides/beta.png"
        );
        expect(calls.length).toBeGreaterThanOrEqual(1);
      });

      // 3. Clear Document
      act(() => {
        useWorkbenchContextStore.getState().clearActiveDocument();
      });

      expect(useWorkbenchContextStore.getState().activeDocument.imagePath).toBeNull();
      expect(useWorkbenchContextStore.getState().activeImagePath).toBeNull();
    });
  }

  it("Async Race Protection: slow load A resolving after fast load B does NOT overwrite B in Detection", async () => {
    let resolveSlowA!: (v: unknown) => void;
    const slowPromiseA = new Promise((r) => {
      resolveSlowA = r;
    });

    invokeMock.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
      if (cmd === "load_detection_image_info") {
        const p = args?.imagePath as string;
        if (p === "C:/slides/slow_A.png") return slowPromiseA;
        return Promise.resolve({
          file_path: p,
          width: 800,
          height: 600,
          mpp_x: 0.5,
          mpp_y: 0.5,
          is_calibrated: true,
          preview_data_url: SAMPLE_PNG_DATA_URL,
        });
      }
      return defaultInvokeHandler(cmd, args);
    });

    const { container } = render(wrap(<Detection />));

    // Start slow A
    act(() => {
      useWorkbenchContextStore.getState().openStandaloneDocument("C:/slides/slow_A.png");
    });

    // Immediately switch to fast B before A resolves
    act(() => {
      useWorkbenchContextStore.getState().openStandaloneDocument("C:/slides/fast_B.png");
    });

    await waitFor(() => {
      expect(container.textContent).toContain("fast_B.png");
    });

    // Now resolve slow A late
    await act(async () => {
      resolveSlowA({
        file_path: "C:/slides/slow_A.png",
        width: 100,
        height: 100,
        mpp_x: 0.5,
        mpp_y: 0.5,
        is_calibrated: true,
        preview_data_url: SAMPLE_PNG_DATA_URL,
      });
      await Promise.resolve();
    });

    // fast_B.png must still be active and displayed, NOT slow_A.png
    expect(useWorkbenchContextStore.getState().activeDocument.imagePath).toBe("C:/slides/fast_B.png");
    expect(container.textContent).toContain("fast_B.png");
    expect(container.textContent).not.toContain("slow_A.png");
  });
});
