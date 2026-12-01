import { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import {
  Search,
  Home,
  Bot,
  Microscope,
  Layers,
  Palette,
  BrainCircuit,
  Beaker,
  Compass,
  Network,
  Cpu,
  Puzzle,
  Heart,
  Settings,
  HelpCircle,
  Cloud,
  Download,
  HardDrive,
  FolderOpen,
  ArrowRight,
  X,
  ClipboardList,
  BookOpen,
  LayoutGrid,
} from "lucide-react";

interface PaletteItem {
  id: string;
  label: string;
  subtitle: string;
  category: "Workspaces" | "Model & MCP" | "System" | "Recent Project";
  route?: string;
  dirPath?: string;
  icon: React.ReactNode;
}

const STATIC_ITEMS: PaletteItem[] = [
  { id: "home", label: "Overview & Projects", subtitle: "Home dashboard, hardware telemetry & cases", category: "Workspaces", route: "/", icon: <Home size={15} /> },
  { id: "worklist", label: "Pathologist Worklist", subtitle: "Case-centric worklist, specimens, slides & report drafts", category: "Workspaces", route: "/worklist", icon: <ClipboardList size={15} /> },
  { id: "knowledge", label: "Pathology Knowledge Library", subtitle: "WHO/IARC, CAP, ICCR, DICOM, FHIR & OpenSlide source registry", category: "Workspaces", route: "/knowledge", icon: <BookOpen size={15} /> },
  { id: "ai-apps", label: "AI Application Registry", subtitle: "Installed pathology models, intended use & specialist roadmap", category: "Workspaces", route: "/ai-apps", icon: <LayoutGrid size={15} /> },
  { id: "agent", label: "Agent Workspace & AI Chat", subtitle: "Unified WSI slide inspector + multimodal chat", category: "Workspaces", route: "/agent-workspace", icon: <Bot size={15} /> },
  { id: "detection", label: "Cell Object Detection", subtitle: "ONNX / YOLOX detection with tiling & ROI export", category: "Workspaces", route: "/detection", icon: <Microscope size={15} /> },
  { id: "segmentation", label: "Tissue Segmentation", subtitle: "Semantic masks, thresholding & region stats", category: "Workspaces", route: "/segmentation", icon: <Layers size={15} /> },
  { id: "color", label: "Stain & Color Deconvolution", subtitle: "H&E / DAB stain separation & spectral analysis", category: "Workspaces", route: "/color-analysis", icon: <Palette size={15} /> },
  { id: "trainable", label: "Trainable Classifier", subtitle: "Interactive annotation & custom model training", category: "Workspaces", route: "/trainable", icon: <BrainCircuit size={15} /> },
  { id: "multislide", label: "Multi-Slide Batch Processing", subtitle: "Batch slide execution & CSV exports", category: "Workspaces", route: "/multi-slide", icon: <Layers size={15} /> },
  { id: "editor", label: "Medical Image Editor", subtitle: "27 interactive canvas & layer tools", category: "Workspaces", route: "/editor", icon: <BrainCircuit size={15} /> },
  { id: "spatial", label: "Spatial Analysis & Registration", subtitle: "Colocalization (PCC/Manders) & alignment", category: "Workspaces", route: "/spatial-analysis", icon: <Compass size={15} /> },
  { id: "morphometry", label: "Morphometry & Research Reports", subtitle: "Branch skeleton graphs & synoptic reports", category: "Workspaces", route: "/morphometry", icon: <Network size={15} /> },
  { id: "three", label: "3D Cellular Viewer", subtitle: "WebGL cellular models, gizmos, section cut & µm ruler", category: "Workspaces", route: "/three", icon: <Beaker size={15} /> },
  { id: "anatomy", label: "Anatomy 3D Atlas", subtitle: "Interactive 3D anatomical organs & hotspots", category: "Workspaces", route: "/anatomy", icon: <Heart size={15} /> },
  { id: "llm-remote", label: "Cloud API Providers", subtitle: "OpenAI, Gemini, Anthropic, Groq keys & connectivity tests", category: "Model & MCP", route: "/llm?tab=remote", icon: <Cloud size={15} /> },
  { id: "llm-installed", label: "Local GGUF Models", subtitle: "Manage downloaded GGUF weights & VRAM fit", category: "Model & MCP", route: "/llm?tab=installed", icon: <HardDrive size={15} /> },
  { id: "llm-browse", label: "Browse HuggingFace Hub", subtitle: "Search & download GGUF models", category: "Model & MCP", route: "/llm?tab=browse", icon: <Download size={15} /> },
  { id: "llm-onnx", label: "Pathology ONNX Models", subtitle: "Inspect .onnx weights, classes & CPU/GPU EP", category: "Model & MCP", route: "/llm?tab=pathology", icon: <Microscope size={15} /> },
  { id: "llm-mcp", label: "MCP Servers", subtitle: "Model Context Protocol integrations & JSON import", category: "Model & MCP", route: "/llm?tab=mcp", icon: <Puzzle size={15} /> },
  { id: "llm-engine", label: "Local llama.cpp Engine", subtitle: "Configure GPU offload, context & sampling", category: "Model & MCP", route: "/llm?tab=local", icon: <Cpu size={15} /> },
  { id: "llm-monitoring", label: "LAN & Usage Monitoring", subtitle: "Web server users, sessions, tokens & CPU telemetry", category: "Model & MCP", route: "/llm/monitoring", icon: <Cpu size={15} /> },
  { id: "llm-runtime-settings", label: "Open WebUI & Python Runtime", subtitle: "Manage embedded Python & WebUI server", category: "Model & MCP", route: "/llm/settings", icon: <Settings size={15} /> },
  { id: "settings", label: "Workstation Settings", subtitle: "Theme, inference defaults & directories", category: "System", route: "/settings", icon: <Settings size={15} /> },
  { id: "help", label: "Help & Documentation", subtitle: "Keyboard shortcuts & user guide", category: "System", route: "/help", icon: <HelpCircle size={15} /> },
];

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
}

export default function CommandPaletteModal({ open, onClose }: CommandPaletteModalProps) {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const recentProjects = useMemo<PaletteItem[]>(() => {
    try {
      const raw = localStorage.getItem("tissueai_recent_projects");
      if (!raw) return [];
      const parsed = JSON.parse(raw) as Array<{ id: string; name: string; dir_path?: string; image_count?: number }>;
      return parsed
        .filter((p) => p.dir_path)
        .map((p) => ({
          id: `proj-${p.id}`,
          label: `Open Project: ${p.name}`,
          subtitle: `${p.image_count ?? 0} slides • ${p.dir_path}`,
          category: "Recent Project" as const,
          dirPath: p.dir_path,
          icon: <FolderOpen size={15} className="text-[#32D5E8]" />,
        }));
    } catch {
      return [];
    }
  }, [open]);

  const items = useMemo(() => [...recentProjects, ...STATIC_ITEMS], [recentProjects]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
    );
  }, [items, query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const executeItem = async (item: PaletteItem) => {
    onClose();
    if (item.dirPath) {
      try {
        await invoke("project_open", { dirPath: item.dirPath });
      } catch {
        /* ignore */
      }
      navigate("/");
      return;
    }
    if (item.route) {
      navigate(item.route);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4"
      style={{ background: "rgba(4, 8, 16, 0.72)", backdropFilter: "blur(8px)" }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl overflow-hidden shadow-2xl"
        style={{
          background: "#0B1220",
          border: "1px solid rgba(50, 213, 232, 0.3)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-white/[0.08]">
          <Search size={16} className="text-[#32D5E8] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              else if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIndex((i) => Math.min(i + 1, Math.max(0, filtered.length - 1)));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIndex((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter" && filtered[activeIndex]) {
                e.preventDefault();
                executeItem(filtered[activeIndex]);
              }
            }}
            placeholder="Jump to workspace, model tab, MCP, or recent project…"
            className="flex-1 bg-transparent text-sm text-[#E8EEF8] placeholder:text-[#607085] outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-[#8998AE] hover:text-white"
          >
            <X size={15} />
          </button>
        </div>

        <div className="max-h-[380px] overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#607085]">
              No matching workspaces or settings.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => executeItem(item)}
                  className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors"
                  style={{
                    background: selected ? "rgba(50, 213, 232, 0.12)" : "transparent",
                    border: `1px solid ${selected ? "rgba(50, 213, 232, 0.35)" : "transparent"}`,
                  }}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className={selected ? "text-[#32D5E8]" : "text-[#8998AE]"}>
                      {item.icon}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#E8EEF8] truncate">
                        {item.label}
                      </div>
                      <div className="text-[11px] text-[#8998AE] truncate">
                        {item.subtitle}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/[0.05] text-[#8998AE]">
                      {item.category}
                    </span>
                    {selected && <ArrowRight size={13} className="text-[#32D5E8]" />}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-white/[0.06] flex items-center justify-between text-[10px] font-mono text-[#607085]">
          <span>↑↓ Navigate • Enter Open</span>
          <span>Ctrl+P / Esc Close</span>
        </div>
      </div>
    </div>
  );
}
