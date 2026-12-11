import { NavLink, useLocation } from "react-router-dom";
import { useSessionState } from "../../lib/workspaceSession";
import {
  Home,
  Microscope,
  BrainCircuit,
  Beaker,
  Bot,
  Cpu,
  Heart,
  HelpCircle,
  Info,
  Settings,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ClipboardList,
  BookOpen,
  LayoutGrid,
  Download,
  RotateCcw,
  RefreshCw,
  Box,
  AlertTriangle,
  FolderKanban,
} from "lucide-react";
import Logo from "../ui/Logo";
import { useAppUpdaterStore } from "../../hooks/useAppUpdater";
import { useAppSettings } from "../../hooks/useAppSettings";
import { useCaseContextStore } from "../../stores/case-context-store";

interface NavItem {
  to: string;
  icon: React.ReactNode;
  label: string;
  badge?: string;
  matchPrefixes?: string[];
}

interface NavGroup {
  id: string;
  name: string;
  items: NavItem[];
}

const WORKBENCH_ALIASES = [
  "/workbench",
  "/detection",
  "/visual-intelligence",
  "/segmentation",
  "/color-analysis",
  "/editor",
  "/spatial-analysis",
  "/morphometry",
];

export default function Sidebar() {
  const location = useLocation();
  const [collapsed, setCollapsed] = useSessionState("ui:sidebar_collapsed", true);
  const [collapsedGroups, setCollapsedGroups] = useSessionState<Record<string, boolean>>(
    "ui:sidebar_collapsed_groups",
    {}
  );
  const activeCaseContext = useCaseContextStore((s) => s.activeContext);
  const { snapshot, openDialog } = useAppUpdaterStore();
  const skippedVersion = useAppSettings((s) => s.settings.skipped_update_version);
  const rel = snapshot.latest_release;
  const isSkipped = Boolean(rel && rel.version === skippedVersion && snapshot.phase === "available");
  const showUpdaterBanner =
    !isSkipped &&
    (snapshot.phase === "available" ||
      snapshot.phase === "downloading" ||
      snapshot.phase === "paused" ||
      snapshot.phase === "verifying" ||
      snapshot.phase === "ready_to_install" ||
      snapshot.phase === "installing" ||
      snapshot.phase === "error");

  const navGroups: NavGroup[] = [
    {
      id: "overview",
      name: "Overview",
      items: [{ to: "/", icon: <Home size={18} />, label: "Home" }],
    },
    {
      id: "clinical",
      name: "Clinical",
      items: [
        {
          to: "/worklist",
          icon: <ClipboardList size={18} />,
          label: "Pathologist Worklist",
          matchPrefixes: ["/worklist", "/pathologist"],
        },
        ...(activeCaseContext
          ? [
              {
                to: `/cases/${activeCaseContext.caseId}`,
                icon: <FolderKanban size={18} />,
                label: `Case ${activeCaseContext.accessionNumber}`,
                badge: "Active",
                matchPrefixes: ["/cases/"],
              },
            ]
          : []),
      ],
    },
    {
      id: "slide-lab",
      name: "Slide Lab",
      items: [
        {
          to: "/workbench",
          icon: <Microscope size={18} />,
          label: "Slide Workbench",
          matchPrefixes: WORKBENCH_ALIASES,
        },
        {
          to: "/multi-slide",
          icon: <Beaker size={18} />,
          label: "Batch Processing",
        },
      ],
    },
    {
      id: "ai-studio",
      name: "AI Studio",
      items: [
        {
          to: "/llm",
          icon: <Cpu size={18} />,
          label: "Model & MCP Registry",
          matchPrefixes: ["/llm", "/agent-settings", "/mcp-settings"],
        },
        {
          to: "/ai-apps",
          icon: <LayoutGrid size={18} />,
          label: "AI Applications",
        },
        {
          to: "/trainable",
          icon: <BrainCircuit size={18} />,
          label: "Model Training",
        },
        {
          to: "/agent-workspace",
          icon: <Bot size={18} />,
          label: "AI Copilot",
          matchPrefixes: ["/agent-workspace", "/chat"],
        },
      ],
    },
    {
      id: "visualization",
      name: "Visualization & Learning",
      items: [
        { to: "/three", icon: <Box size={18} />, label: "3D Cellular Studio" },
        { to: "/anatomy", icon: <Heart size={18} />, label: "Anatomy 3D Atlas" },
        { to: "/knowledge", icon: <BookOpen size={18} />, label: "Reference Library" },
      ],
    },
    {
      id: "platform",
      name: "Platform",
      items: [
        { to: "/settings", icon: <Settings size={18} />, label: "Settings" },
        { to: "/help", icon: <HelpCircle size={18} />, label: "Help & Shortcuts" },
        { to: "/about", icon: <Info size={18} />, label: "About" },
      ],
    },
  ];

  const toggleGroup = (groupId: string) => {
    setCollapsedGroups((prev) => ({
      ...prev,
      [groupId]: !prev[groupId],
    }));
  };

  const isItemActive = (item: NavItem, routerActive: boolean) => {
    if (routerActive) return true;
    if (item.matchPrefixes) {
      return item.matchPrefixes.some((p) => location.pathname.startsWith(p));
    }
    return false;
  };

  return (
    <aside
      className={`h-full flex flex-col py-4 bg-[#0B1220] border-r border-white/[0.07] shrink-0 z-20 relative overflow-hidden transition-all duration-300 ${
        collapsed ? "w-[68px]" : "w-[240px]"
      }`}
    >
      {/* Header / Brand */}
      <div className={`flex items-center px-3.5 mb-3 relative z-10 ${collapsed ? "justify-center" : "justify-between"}`}>
        <NavLink to="/" className="flex items-center gap-3 overflow-hidden min-w-0" title="TissueAI Platform">
          <Logo size={32} variant="icon" animated />
          {!collapsed && (
            <div className="flex flex-col whitespace-nowrap shrink-0">
              <span className="text-sm font-extrabold tracking-tight text-[#E8EEF8] leading-tight">
                TissueAI
              </span>
              <span className="text-[10px] text-[#8998AE] font-mono">Pathology Workbench</span>
            </div>
          )}
        </NavLink>
        {!collapsed && (
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            className="p-1 rounded-lg text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.04] transition-colors shrink-0"
            title="Collapse Sidebar"
            aria-label="Collapse Sidebar"
            aria-expanded={true}
          >
            <ChevronLeft size={16} />
          </button>
        )}
      </div>

      {collapsed && (
        <div className="flex justify-center mb-2 relative z-10">
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            className="p-1.5 rounded-lg text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.04] transition-colors"
            title="Expand Sidebar"
            aria-label="Expand Sidebar"
            aria-expanded={false}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}

      {/* Nav Items List */}
      <nav className="flex-1 overflow-y-auto px-2 space-y-1.5 relative z-10 scrollbar-thin">
        {navGroups.map((group, groupIdx) => {
          const isGroupCollapsed = Boolean(collapsedGroups[group.id]);
          return (
            <div key={group.id} className="space-y-0.5">
              {collapsed && groupIdx > 0 && (
                <div className="h-px bg-white/[0.07] mx-3 my-1" />
              )}
              {!collapsed && (
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  className="w-full flex items-center justify-between px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#607085] hover:text-[#8998AE] transition-colors whitespace-nowrap"
                  aria-expanded={!isGroupCollapsed}
                >
                  <span>{group.name}</span>
                  <ChevronDown
                    size={12}
                    className={`transition-transform duration-200 ${
                      isGroupCollapsed ? "-rotate-90" : ""
                    }`}
                  />
                </button>
              )}
              {(!isGroupCollapsed || collapsed) &&
                group.items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === "/"}
                    title={collapsed ? item.label : undefined}
                    aria-label={item.label}
                    className={({ isActive }) => {
                      const active = isItemActive(item, isActive);
                      return `group relative flex items-center gap-3 rounded-xl text-xs font-medium transition-all duration-200 ${
                        collapsed ? "justify-center w-9 h-8 mx-auto" : "w-full px-3 py-1.5"
                      } ${
                        active
                          ? "bg-[#32D5E8]/10 text-[#32D5E8]"
                          : "text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.03]"
                      }`;
                    }}
                  >
                    {({ isActive }) => {
                      const active = isItemActive(item, isActive);
                      return (
                        <>
                          {active && (
                            <div className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-r-full bg-[#32D5E8] shadow-[0_0_6px_rgba(50,213,232,0.4)]" />
                          )}
                          <span className="shrink-0">{item.icon}</span>
                          {!collapsed && (
                            <span className="truncate flex-1">{item.label}</span>
                          )}
                          {!collapsed && item.badge && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-[#32D5E8]/20 text-[#32D5E8] font-mono">
                              {item.badge}
                            </span>
                          )}
                        </>
                      );
                    }}
                  </NavLink>
                ))}
            </div>
          );
        })}
      </nav>

      {/* Telegram-style Persistent App Updater Pill */}
      {showUpdaterBanner && rel && (
        <div className="px-2 pb-2.5 relative z-10">
          {collapsed ? (
            <button
              type="button"
              onClick={openDialog}
              title={
                snapshot.phase === "error"
                  ? `Update failed for v${rel.version} — click to retry`
                  : snapshot.phase === "ready_to_install"
                    ? `Restart to apply TissueAI v${rel.version}`
                    : snapshot.phase === "downloading"
                      ? `Downloading v${rel.version} (${Math.round(snapshot.percentage)}%)`
                      : `Update available: TissueAI v${rel.version}`
              }
              className="w-9 h-9 mx-auto rounded-xl flex items-center justify-center transition-all relative"
              style={{
                background:
                  snapshot.phase === "error"
                    ? "rgba(240, 82, 82, 0.16)"
                    : snapshot.phase === "ready_to_install"
                      ? "linear-gradient(135deg, rgba(32,201,151,0.28), rgba(50,213,232,0.22))"
                      : "rgba(50, 213, 232, 0.14)",
                border: `1px solid ${
                  snapshot.phase === "error"
                    ? "rgba(240, 82, 82, 0.5)"
                    : snapshot.phase === "ready_to_install"
                      ? "rgba(32,201,151,0.55)"
                      : "rgba(50,213,232,0.35)"
                }`,
                color:
                  snapshot.phase === "error"
                    ? "#F05252"
                    : snapshot.phase === "ready_to_install"
                      ? "#20C997"
                      : "#32D5E8",
              }}
            >
              {snapshot.phase === "error" ? (
                <AlertTriangle size={15} />
              ) : snapshot.phase === "ready_to_install" || snapshot.phase === "installing" ? (
                <RotateCcw size={15} />
              ) : snapshot.phase === "downloading" || snapshot.phase === "verifying" ? (
                <RefreshCw size={15} className="animate-spin" />
              ) : (
                <Download size={15} />
              )}
              {snapshot.phase === "ready_to_install" && (
                <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#20C997] shadow-[0_0_8px_#20C997]" />
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={openDialog}
              className="w-full text-left p-2.5 rounded-xl transition-all space-y-1.5"
              style={{
                background:
                  snapshot.phase === "ready_to_install"
                    ? "linear-gradient(135deg, rgba(32,201,151,0.2), rgba(50,213,232,0.14))"
                    : "rgba(50, 213, 232, 0.1)",
                border: `1px solid ${
                  snapshot.phase === "ready_to_install"
                    ? "rgba(32,201,151,0.45)"
                    : "rgba(50,213,232,0.3)"
                }`,
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className="text-[11px] font-bold flex items-center gap-1.5 truncate"
                  style={{
                    color:
                      snapshot.phase === "error"
                        ? "#F05252"
                        : snapshot.phase === "ready_to_install"
                          ? "#20C997"
                          : "#32D5E8",
                  }}
                >
                  {snapshot.phase === "error" ? (
                    <AlertTriangle size={12} className="shrink-0" />
                  ) : snapshot.phase === "ready_to_install" || snapshot.phase === "installing" ? (
                    <RotateCcw size={12} className="shrink-0" />
                  ) : snapshot.phase === "downloading" || snapshot.phase === "verifying" ? (
                    <RefreshCw size={12} className="shrink-0 animate-spin" />
                  ) : (
                    <Download size={12} className="shrink-0" />
                  )}
                  {snapshot.phase === "error"
                    ? "Update Failed • Retry"
                    : snapshot.phase === "ready_to_install"
                      ? "Restart & Update"
                      : snapshot.phase === "verifying"
                        ? "Verifying..."
                        : snapshot.phase === "installing"
                          ? "Installing..."
                          : snapshot.phase === "downloading"
                            ? `Downloading ${Math.round(snapshot.percentage)}%`
                            : `Update v${rel.version}`}
                </span>
              </div>
              {snapshot.phase === "downloading" && (
                <div className="w-full h-1 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-[#32D5E8] transition-all duration-200"
                    style={{ width: `${Math.min(100, Math.max(0, snapshot.percentage))}%` }}
                  />
                </div>
              )}
            </button>
          )}
        </div>
      )}
    </aside>
  );
}
