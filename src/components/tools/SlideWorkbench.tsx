import { Suspense, lazy, useEffect, useMemo } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { open } from "@tauri-apps/plugin-dialog";
import {
  Microscope,
  Sparkles,
  Layers,
  Palette,
  Image as ImageIcon,
  Compass,
  Network,
  FolderKanban,
  FolderOpen,
  ArrowLeft,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Bot,
  SlidersHorizontal,
} from "lucide-react";
import {
  useWorkbenchContextStore,
  type WorkbenchToolId,
} from "../../stores/workbench-context-store";
import { useCaseContextStore } from "../../stores/case-context-store";
import { useSessionState } from "../../lib/workspaceSession";

const Detection = lazy(() => import("./Detection"));
const VisualIntelligence = lazy(() => import("./VisualIntelligence"));
const Segmentation = lazy(() => import("./Segmentation"));
const ColorAnalysis = lazy(() => import("./ColorAnalysis"));
const Editor = lazy(() => import("./Editor"));
const SpatialAnalysis = lazy(() => import("./SpatialAnalysis"));
const Morphometry = lazy(() => import("./Morphometry"));

interface WorkbenchToolDef {
  id: WorkbenchToolId;
  label: string;
  shortLabel: string;
  group: "AI & Vision" | "Segmentation & Stain" | "Quantification & Spatial" | "Canvas";
  description: string;
  icon: React.ReactNode;
}

export const WORKBENCH_TOOLS: WorkbenchToolDef[] = [
  {
    id: "detection",
    label: "Cell & Object Detection",
    shortLabel: "Detection",
    group: "AI & Vision",
    description: "ONNX / YOLOX / Exemplar detection with tiling & ROI export",
    icon: <Microscope size={16} />,
  },
  {
    id: "visual-intelligence",
    label: "Visual Intelligence (DINOv3)",
    shortLabel: "DINOv3",
    group: "AI & Vision",
    description: "Zero-shot similarity search, region discovery & PCA explorer",
    icon: <Sparkles size={16} />,
  },
  {
    id: "segmentation",
    label: "Tissue Segmentation",
    shortLabel: "Segment",
    group: "Segmentation & Stain",
    description: "Thresholding, smart seeds, StarDist & µm/px calibration",
    icon: <Layers size={16} />,
  },
  {
    id: "color-analysis",
    label: "Stain & Color Deconvolution",
    shortLabel: "Stain/Color",
    group: "Segmentation & Stain",
    description: "H&E / DAB stain separation, clustering & IHC scoring",
    icon: <Palette size={16} />,
  },
  {
    id: "morphometry",
    label: "Morphometry & Workflow",
    shortLabel: "Morphometry",
    group: "Quantification & Spatial",
    description: "Branch skeleton graphs, watershed & synoptic reports",
    icon: <Network size={16} />,
  },
  {
    id: "spatial-analysis",
    label: "Spatial & Registration",
    shortLabel: "Spatial/Reg",
    group: "Quantification & Spatial",
    description: "Colocalization (PCC/Manders), directionality & alignment",
    icon: <Compass size={16} />,
  },
  {
    id: "editor",
    label: "Medical Image Editor",
    shortLabel: "Editor",
    group: "Canvas",
    description: "27 interactive canvas, brush, filter & scale bar tools",
    icon: <ImageIcon size={16} />,
  },
];

const VALID_TOOLS = new Set<WorkbenchToolId>(WORKBENCH_TOOLS.map((t) => t.id));
const GROUPS: WorkbenchToolDef["group"][] = [
  "AI & Vision",
  "Segmentation & Stain",
  "Quantification & Spatial",
  "Canvas",
];

function ToolLoader() {
  return (
    <div className="h-full w-full flex items-center justify-center">
      <div className="spinner-lg" />
    </div>
  );
}

interface SlideWorkbenchProps {
  defaultTool?: WorkbenchToolId;
}

export default function SlideWorkbench({ defaultTool }: SlideWorkbenchProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [railCollapsed, setRailCollapsed] = useSessionState<boolean>(
    "ui:workbench_rail_collapsed",
    false
  );

  const activeToolId = useWorkbenchContextStore((s) => s.activeToolId);
  const setActiveToolId = useWorkbenchContextStore((s) => s.setActiveToolId);
  const activeDocument = useWorkbenchContextStore((s) => s.activeDocument);
  const previousClinicalContext = useWorkbenchContextStore((s) => s.previousClinicalContext);
  const openStandaloneDocument = useWorkbenchContextStore((s) => s.openStandaloneDocument);
  const openClinicalDocument = useWorkbenchContextStore((s) => s.openClinicalDocument);
  const restorePreviousClinicalContext = useWorkbenchContextStore(
    (s) => s.restorePreviousClinicalContext
  );
  const clearActiveDocument = useWorkbenchContextStore((s) => s.clearActiveDocument);
  const setRoiManagerOpen = useWorkbenchContextStore((s) => s.setRoiManagerOpen);
  const activeCaseContext = useCaseContextStore((s) => s.activeContext);
  const clearCaseContext = useCaseContextStore((s) => s.clearCaseContext);

  const activeImagePath = activeDocument.imagePath;

  // Resolve tool from prop (legacy route) or ?tool= query param
  const queryTool = searchParams.get("tool") as WorkbenchToolId | null;
  const resolvedTool: WorkbenchToolId = useMemo(() => {
    if (defaultTool && VALID_TOOLS.has(defaultTool)) return defaultTool;
    if (queryTool && VALID_TOOLS.has(queryTool)) return queryTool;
    return activeToolId && VALID_TOOLS.has(activeToolId) ? activeToolId : "detection";
  }, [defaultTool, queryTool, activeToolId]);

  useEffect(() => {
    if (resolvedTool !== activeToolId) {
      setActiveToolId(resolvedTool);
    }
  }, [resolvedTool, activeToolId, setActiveToolId]);

  // Sync incoming slidePath from navigation state or case context
  useEffect(() => {
    const state = location.state as { slidePath?: string; imagePath?: string } | null;
    const incoming = state?.slidePath || state?.imagePath;
    if (incoming && incoming !== activeImagePath) {
      if (activeCaseContext?.imagePath === incoming) {
        openClinicalDocument(activeCaseContext);
      } else {
        if (activeCaseContext) clearCaseContext();
        openStandaloneDocument(incoming);
      }
    } else if (
      !incoming &&
      activeCaseContext?.imagePath &&
      activeDocument.sourceType === "clinical" &&
      activeImagePath !== activeCaseContext.imagePath
    ) {
      openClinicalDocument(activeCaseContext);
    }
  }, [location.state, activeCaseContext?.imagePath]);

  const handleSelectTool = (toolId: WorkbenchToolId) => {
    setActiveToolId(toolId);
    if (location.pathname.startsWith("/workbench")) {
      setSearchParams({ tool: toolId }, { replace: true });
    } else {
      navigate(`/workbench?tool=${toolId}`, { state: location.state });
    }
  };

  const handleOpenSlideFile = async () => {
    try {
      const selected = await open({
        multiple: false,
        filters: [
          {
            name: "Pathology & Microscopy Images",
            extensions: ["svs", "ndpi", "scn", "mrxs", "tif", "tiff", "png", "jpg", "jpeg", "bmp", "webp"],
          },
        ],
      });
      if (typeof selected === "string" && selected) {
        if (activeCaseContext) clearCaseContext();
        openStandaloneDocument(selected);
        navigate(`/workbench?tool=${resolvedTool}`, {
          state: { slidePath: selected, imagePath: selected },
          replace: true,
        });
      }
    } catch {
      /* user cancelled */
    }
  };

  const currentToolDef =
    WORKBENCH_TOOLS.find((t) => t.id === resolvedTool) ?? WORKBENCH_TOOLS[0];

  const activeFileName = activeImagePath
    ? activeImagePath.split(/[/\\]/).pop() || activeImagePath
    : null;

  return (
    <div className="h-full w-full flex flex-col overflow-hidden bg-transparent">
      {/* Unified Workbench Context Bar */}
      <div className="h-10 px-3 flex items-center justify-between gap-3 border-b border-white/[0.07] bg-[#0B1220]/75 backdrop-blur-md shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setRailCollapsed(!railCollapsed)}
            className="p-1.5 rounded-lg text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.05] transition-colors shrink-0"
            title={railCollapsed ? "Expand Tool Rail" : "Collapse Tool Rail"}
            aria-label={railCollapsed ? "Expand Tool Rail" : "Collapse Tool Rail"}
          >
            {railCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
          </button>

          <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#32D5E8]/10 border border-[#32D5E8]/25 text-[#32D5E8] text-[11px] font-semibold shrink-0">
            {currentToolDef.icon}
            <span>{currentToolDef.label}</span>
          </div>

          {activeDocument.sourceType === "clinical" && activeDocument.clinicalContext ? (
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.08] text-[11px] min-w-0">
              <FolderKanban size={12} className="text-[#32D5E8] shrink-0" />
              <span className="px-1 py-0.2 rounded bg-[#32D5E8]/15 text-[#32D5E8] text-[9.5px] font-mono uppercase shrink-0">
                Clinical
              </span>
              <span className="font-semibold text-[#E8EEF8] truncate">
                Case {activeDocument.clinicalContext.accessionNumber}
              </span>
              {activeDocument.clinicalContext.slideLabel && (
                <span className="text-[#8998AE] truncate hidden sm:inline">
                  • Slide {activeDocument.clinicalContext.slideLabel}
                </span>
              )}
              <button
                type="button"
                onClick={() => navigate(`/cases/${activeDocument.clinicalContext!.caseId}`)}
                className="ml-1 px-1.5 py-0.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[#E8EEF8] text-[10px] inline-flex items-center gap-1 shrink-0"
                title="Return to Case Workspace"
              >
                <ArrowLeft size={10} />
                Case
              </button>
              <button
                type="button"
                onClick={clearCaseContext}
                className="p-0.5 text-[#8998AE] hover:text-white"
                title="Clear Case Context"
              >
                <X size={11} />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-1.5 py-0.5 rounded bg-white/[0.05] border border-white/[0.08] text-[9.5px] font-mono uppercase text-[#8998AE] shrink-0">
                {activeDocument.sourceType}
              </span>
              <span className="text-[11px] text-[#8998AE] truncate hidden sm:inline">
                {activeFileName ? (
                  <span className="inline-flex items-center gap-1.5">
                    <span>
                      Slide: <span className="text-[#E8EEF8] font-mono">{activeFileName}</span>
                    </span>
                    <button
                      type="button"
                      onClick={clearActiveDocument}
                      className="p-0.5 rounded text-[#8998AE] hover:text-white hover:bg-white/[0.08]"
                      title="Clear Active Slide"
                      aria-label="Clear Active Slide"
                    >
                      <X size={11} />
                    </button>
                  </span>
                ) : (
                  "No Slide Loaded"
                )}
              </span>
              {previousClinicalContext && (
                <button
                  type="button"
                  onClick={() => {
                    restorePreviousClinicalContext();
                  }}
                  className="px-1.5 py-0.5 rounded bg-white/[0.05] hover:bg-white/[0.1] text-[#8998AE] hover:text-[#E8EEF8] text-[10px] inline-flex items-center gap-1 shrink-0"
                  title={`Restore previous Case ${previousClinicalContext.accessionNumber}`}
                >
                  <ArrowLeft size={10} />
                  Case {previousClinicalContext.accessionNumber}
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleOpenSlideFile}
            className="h-7 px-2.5 rounded-lg text-[11px] font-medium bg-white/[0.05] hover:bg-white/[0.1] text-[#E8EEF8] border border-white/[0.08] inline-flex items-center gap-1.5 transition-colors"
            title="Open Standalone Slide or Microscopy Image"
          >
            <FolderOpen size={12} className="text-[#32D5E8]" />
            <span className="hidden sm:inline">Open Slide</span>
          </button>

          <button
            type="button"
            onClick={() => setRoiManagerOpen(true)}
            className="h-7 px-2.5 rounded-lg text-[11px] font-medium bg-white/[0.05] hover:bg-white/[0.1] text-[#E8EEF8] border border-white/[0.08] inline-flex items-center gap-1.5 transition-colors"
            title="Open Shared ROI Manager"
          >
            <SlidersHorizontal size={12} className="text-[#32D5E8]" />
            <span className="hidden md:inline">ROI Manager</span>
          </button>

          <button
            type="button"
            onClick={() => navigate("/agent-workspace")}
            className="h-7 px-2.5 rounded-lg text-[11px] font-medium bg-[#32D5E8]/10 hover:bg-[#32D5E8]/20 text-[#32D5E8] border border-[#32D5E8]/25 inline-flex items-center gap-1.5 transition-colors"
            title="Open AI Copilot & WSI Chat"
          >
            <Bot size={12} />
            <span className="hidden md:inline">AI Copilot</span>
          </button>
        </div>
      </div>

      {/* Workbench Body: Left Tool Rail + Central Active Tool Canvas */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Tool Rail */}
        <aside
          className={`h-full border-r border-white/[0.07] bg-[#0B1220]/60 flex flex-col py-2.5 shrink-0 overflow-y-auto scrollbar-thin transition-all duration-200 ${
            railCollapsed ? "w-[52px] px-1.5" : "w-[184px] px-2"
          }`}
          aria-label="Slide Workbench Tools"
        >
          {GROUPS.map((groupName, gIdx) => {
            const tools = WORKBENCH_TOOLS.filter((t) => t.group === groupName);
            return (
              <div key={groupName} className={gIdx > 0 ? "mt-3" : ""}>
                {!railCollapsed ? (
                  <div className="px-2 pb-1 text-[9.5px] font-bold uppercase tracking-wider text-[#607085] truncate">
                    {groupName}
                  </div>
                ) : (
                  gIdx > 0 && <div className="h-px bg-white/[0.07] mx-2 my-1.5" />
                )}
                <div className="space-y-0.5">
                  {tools.map((tool) => {
                    const active = tool.id === resolvedTool;
                    return (
                      <button
                        key={tool.id}
                        type="button"
                        onClick={() => handleSelectTool(tool.id)}
                        title={tool.description}
                        className={`w-full flex items-center gap-2.5 rounded-lg text-xs font-medium transition-all ${
                          railCollapsed
                            ? "justify-center h-9 px-0"
                            : "px-2.5 py-1.5 text-left"
                        } ${
                          active
                            ? "bg-[#32D5E8]/15 text-[#32D5E8] border border-[#32D5E8]/30"
                            : "text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.04] border border-transparent"
                        }`}
                      >
                        <span className="shrink-0">{tool.icon}</span>
                        {!railCollapsed && (
                          <span className="truncate">{tool.shortLabel}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </aside>

        {/* Central Active Tool Workspace (only active tool mounted to save GPU/Canvas memory) */}
        <div className="flex-1 min-w-0 min-h-0 overflow-hidden relative">
          <Suspense fallback={<ToolLoader />}>
            {resolvedTool === "detection" && <Detection />}
            {resolvedTool === "visual-intelligence" && <VisualIntelligence />}
            {resolvedTool === "segmentation" && <Segmentation />}
            {resolvedTool === "color-analysis" && <ColorAnalysis />}
            {resolvedTool === "editor" && <Editor />}
            {resolvedTool === "spatial-analysis" && <SpatialAnalysis />}
            {resolvedTool === "morphometry" && <Morphometry />}
          </Suspense>
        </div>
      </div>
    </div>
  );
}
