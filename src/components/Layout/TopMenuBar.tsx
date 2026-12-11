import { useState, useRef, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Home,
  ClipboardList,
  FolderKanban,
  Microscope,
  Sparkles,
  Layers,
  Palette,
  Network,
  Compass,
  Image as ImageIcon,
  Beaker,
  Cpu,
  LayoutGrid,
  BrainCircuit,
  Bot,
  Activity,
  Server,
  Box,
  Heart,
  BookOpen,
  Settings,
  HelpCircle,
  Info,
  SlidersHorizontal,
  ChevronDown,
} from "lucide-react";
import { useCaseContextStore } from "../../stores/case-context-store";
import { useWorkbenchContextStore } from "../../stores/workbench-context-store";

interface MenuItem {
  id: string;
  label: string;
  to?: string;
  action?: () => void;
  shortcut?: string;
  badge?: string;
  icon: React.ReactNode;
  matchPrefixes?: string[];
  dividerBefore?: boolean;
}

interface MenuGroup {
  id: string;
  label: string;
  matchPrefixes: string[];
  items: MenuItem[];
}

const WORKBENCH_PREFIXES = [
  "/workbench",
  "/detection",
  "/visual-intelligence",
  "/segmentation",
  "/color-analysis",
  "/editor",
  "/spatial-analysis",
  "/morphometry",
];

export default function TopMenuBar() {
  const location = useLocation();
  const navigate = useNavigate();
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  const activeCaseContext = useCaseContextStore((s) => s.activeContext);
  const activeToolId = useWorkbenchContextStore((s) => s.activeToolId);
  const setRoiManagerOpen = useWorkbenchContextStore((s) => s.setRoiManagerOpen);
  const jobsDrawerOpen = useWorkbenchContextStore((s) => s.jobsDrawerOpen);
  const setJobsDrawerOpen = useWorkbenchContextStore((s) => s.setJobsDrawerOpen);

  const menus: MenuGroup[] = [
    {
      id: "overview",
      label: "Overview",
      matchPrefixes: [],
      items: [
        {
          id: "home",
          label: "Home & Projects",
          to: "/",
          icon: <Home size={14} />,
        },
      ],
    },
    {
      id: "clinical",
      label: "Clinical",
      matchPrefixes: ["/worklist", "/pathologist", "/cases/"],
      items: [
        {
          id: "worklist",
          label: "Pathologist Worklist",
          to: "/worklist",
          icon: <ClipboardList size={14} />,
          matchPrefixes: ["/worklist", "/pathologist"],
        },
        ...(activeCaseContext
          ? [
              {
                id: "active-case",
                label: `Case ${activeCaseContext.accessionNumber}`,
                to: `/cases/${activeCaseContext.caseId}`,
                badge: "Active",
                icon: <FolderKanban size={14} />,
                matchPrefixes: ["/cases/"],
              },
            ]
          : []),
      ],
    },
    {
      id: "slide-lab",
      label: "Slide Lab",
      matchPrefixes: [...WORKBENCH_PREFIXES, "/multi-slide"],
      items: [
        {
          id: "workbench",
          label: "Slide Workbench",
          to: "/workbench",
          icon: <Microscope size={14} />,
          matchPrefixes: ["/workbench"],
        },
        {
          id: "wb-detection",
          label: "Cell & Object Detection",
          to: "/workbench?tool=detection",
          icon: <Microscope size={14} />,
          dividerBefore: true,
        },
        {
          id: "wb-dinov3",
          label: "Visual Intelligence (DINOv3)",
          to: "/workbench?tool=visual-intelligence",
          icon: <Sparkles size={14} />,
        },
        {
          id: "wb-segmentation",
          label: "Tissue Segmentation",
          to: "/workbench?tool=segmentation",
          icon: <Layers size={14} />,
        },
        {
          id: "wb-color",
          label: "Stain & Color Deconvolution",
          to: "/workbench?tool=color-analysis",
          icon: <Palette size={14} />,
        },
        {
          id: "wb-morphometry",
          label: "Morphometry & Workflow",
          to: "/workbench?tool=morphometry",
          icon: <Network size={14} />,
        },
        {
          id: "wb-spatial",
          label: "Spatial & Registration",
          to: "/workbench?tool=spatial-analysis",
          icon: <Compass size={14} />,
        },
        {
          id: "wb-editor",
          label: "Medical Image Editor",
          to: "/workbench?tool=editor",
          icon: <ImageIcon size={14} />,
        },
        {
          id: "multi-slide",
          label: "Batch Processing (Multi-Slide)",
          to: "/multi-slide",
          icon: <Beaker size={14} />,
          dividerBefore: true,
        },
      ],
    },
    {
      id: "ai-studio",
      label: "AI Studio",
      matchPrefixes: ["/llm", "/ai-apps", "/trainable", "/agent-workspace", "/chat", "/agent-settings", "/mcp-settings"],
      items: [
        {
          id: "llm-registry",
          label: "Model & MCP Registry",
          to: "/llm",
          icon: <Cpu size={14} />,
          matchPrefixes: ["/llm", "/agent-settings", "/mcp-settings"],
        },
        {
          id: "ai-apps",
          label: "AI Applications",
          to: "/ai-apps",
          icon: <LayoutGrid size={14} />,
        },
        {
          id: "trainable",
          label: "Model Training",
          to: "/trainable",
          icon: <BrainCircuit size={14} />,
        },
        {
          id: "copilot",
          label: "AI Copilot",
          to: "/agent-workspace",
          icon: <Bot size={14} />,
          matchPrefixes: ["/agent-workspace", "/chat"],
        },
        {
          id: "llm-monitoring",
          label: "LAN & Usage Monitoring",
          to: "/llm/monitoring",
          icon: <Activity size={14} />,
          dividerBefore: true,
        },
        {
          id: "llm-runtime",
          label: "Open WebUI & Python Runtime",
          to: "/llm/settings",
          icon: <Server size={14} />,
        },
      ],
    },
    {
      id: "visualization",
      label: "3D & Learning",
      matchPrefixes: ["/three", "/anatomy", "/knowledge"],
      items: [
        {
          id: "three",
          label: "3D Cellular Studio",
          to: "/three",
          icon: <Box size={14} />,
        },
        {
          id: "anatomy",
          label: "Anatomy 3D Atlas",
          to: "/anatomy",
          icon: <Heart size={14} />,
        },
        {
          id: "knowledge",
          label: "Reference Library",
          to: "/knowledge",
          icon: <BookOpen size={14} />,
        },
      ],
    },
    {
      id: "platform",
      label: "Platform",
      matchPrefixes: ["/settings", "/help", "/about"],
      items: [
        {
          id: "roi-manager",
          label: "Shared ROI Manager",
          shortcut: "Ctrl+Shift+R",
          icon: <SlidersHorizontal size={14} />,
          action: () => setRoiManagerOpen(true),
        },
        {
          id: "jobs-drawer",
          label: jobsDrawerOpen ? "Hide Background Jobs" : "Show Background Jobs",
          shortcut: "Ctrl+Shift+J",
          icon: <Activity size={14} />,
          action: () => setJobsDrawerOpen(!jobsDrawerOpen),
        },
        {
          id: "settings",
          label: "Settings",
          to: "/settings",
          icon: <Settings size={14} />,
          dividerBefore: true,
          matchPrefixes: ["/settings"],
        },
        {
          id: "help",
          label: "Help & Shortcuts",
          to: "/help",
          icon: <HelpCircle size={14} />,
        },
        {
          id: "about",
          label: "About TissueAI",
          to: "/about",
          icon: <Info size={14} />,
        },
      ],
    },
  ];

  useEffect(() => {
    if (!openMenuId) return;
    const onPointerDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenMenuId(null);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenuId]);

  const isGroupActive = (g: MenuGroup) => {
    if (g.id === "overview") return location.pathname === "/";
    return g.matchPrefixes.some((p) => location.pathname.startsWith(p));
  };

  const isItemActive = (item: MenuItem) => {
    if (!item.to) return false;
    if (item.to === "/") return location.pathname === "/";
    if (item.to.startsWith("/workbench?tool=")) {
      const tool = item.to.split("tool=")[1];
      return (
        WORKBENCH_PREFIXES.some((p) => location.pathname.startsWith(p)) &&
        activeToolId === tool
      );
    }
    if (item.matchPrefixes) {
      return item.matchPrefixes.some((p) => location.pathname.startsWith(p));
    }
    return location.pathname === item.to;
  };

  const handleSelectItem = (item: MenuItem) => {
    setOpenMenuId(null);
    if (item.action) {
      item.action();
      return;
    }
    if (item.to) {
      navigate(item.to);
    }
  };

  return (
    <nav
      ref={barRef}
      data-tauri-drag-region="false"
      aria-label="Main Menu Bar"
      role="menubar"
      className="flex items-center gap-0.5 pointer-events-auto"
    >
      {menus.map((group) => {
        const isOpen = openMenuId === group.id;
        const isActive = isGroupActive(group);
        return (
          <div key={group.id} className="relative">
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={isOpen}
              data-tauri-drag-region="false"
              onClick={() => {
                // Single-item Overview navigates directly if clicked or opens menu?
                // Keep dropdown consistent like Visual Studio menus, or toggle menu.
                setOpenMenuId((prev) => (prev === group.id ? null : group.id));
              }}
              onMouseEnter={() => {
                if (openMenuId !== null && openMenuId !== group.id) {
                  setOpenMenuId(group.id);
                }
              }}
              className={`h-7 px-2.5 rounded-md text-[12px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                isOpen
                  ? "bg-[#32D5E8]/15 text-[#32D5E8] border border-[#32D5E8]/30"
                  : isActive
                    ? "text-[#E8EEF8] bg-white/[0.06] border border-transparent"
                    : "text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.04] border border-transparent"
              }`}
            >
              <span>{group.label}</span>
              <ChevronDown
                size={11}
                className={`opacity-60 transition-transform duration-150 ${
                  isOpen ? "rotate-180 text-[#32D5E8]" : ""
                }`}
              />
            </button>

            {isOpen && (
              <div
                role="menu"
                data-tauri-drag-region="false"
                className="absolute left-0 top-full mt-1 min-w-[240px] rounded-xl py-1.5 px-1.5 shadow-2xl z-50"
                style={{
                  background: "#0B1220",
                  border: "1px solid rgba(255, 255, 255, 0.12)",
                  boxShadow: "0 16px 40px rgba(0, 0, 0, 0.55)",
                }}
              >
                {group.items.map((item) => {
                  const itemActive = isItemActive(item);
                  return (
                    <div key={item.id}>
                      {item.dividerBefore && (
                        <div className="h-px bg-white/[0.07] my-1 mx-2" />
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleSelectItem(item)}
                        className={`w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-left text-[12px] transition-colors cursor-pointer ${
                          itemActive
                            ? "bg-[#32D5E8]/15 text-[#32D5E8] font-semibold"
                            : "text-[#C5D1E3] hover:text-white hover:bg-white/[0.06]"
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span className={itemActive ? "text-[#32D5E8]" : "text-[#8998AE]"}>
                            {item.icon}
                          </span>
                          <span className="truncate">{item.label}</span>
                        </span>
                        <span className="flex items-center gap-1.5 shrink-0">
                          {item.badge && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-[#32D5E8]/20 text-[#32D5E8] font-mono">
                              {item.badge}
                            </span>
                          )}
                          {item.shortcut && (
                            <kbd className="text-[10px] font-mono text-[#607085]">
                              {item.shortcut}
                            </kbd>
                          )}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}
