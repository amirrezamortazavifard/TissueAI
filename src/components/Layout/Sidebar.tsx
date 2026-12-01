import { useState } from "react";
import { NavLink } from "react-router-dom";
import {
  Home,
  Microscope,
  Layers,
  Palette,
  BrainCircuit,
  Beaker,
  Image,
  Compass,
  Network,
  Bot,
  Cpu,
  Heart,
  HelpCircle,
  Info,
  Settings,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  BookOpen,
  LayoutGrid,
} from "lucide-react";
import Logo from "../ui/Logo";

interface NavGroup {
  name: string;
  items: {
    to: string;
    icon: React.ReactNode;
    label: string;
    badge?: string;
  }[];
}

const navGroups: NavGroup[] = [
  {
    name: "Workspace",
    items: [
      { to: "/", icon: <Home size={18} />, label: "Home" },
      { to: "/worklist", icon: <ClipboardList size={18} />, label: "Pathologist Worklist" },
      { to: "/knowledge", icon: <BookOpen size={18} />, label: "Knowledge Library" },
      { to: "/ai-apps", icon: <LayoutGrid size={18} />, label: "AI Applications" },
    ],
  },
  {
    name: "Image Analysis",
    items: [
      { to: "/detection", icon: <Microscope size={18} />, label: "Detection" },
      { to: "/segmentation", icon: <Layers size={18} />, label: "Segmentation" },
      { to: "/color-analysis", icon: <Palette size={18} />, label: "Color Analysis" },
      { to: "/trainable", icon: <BrainCircuit size={18} />, label: "Trainable" },
      { to: "/multi-slide", icon: <Beaker size={18} />, label: "Multi-Slide" },
      { to: "/editor", icon: <Image size={18} />, label: "Editor" },
      { to: "/spatial-analysis", icon: <Compass size={18} />, label: "Spatial Analysis" },
      { to: "/morphometry", icon: <Network size={18} />, label: "Morphometry" },
    ],
  },
  {
    name: "AI & Models",
    items: [
      { to: "/llm", icon: <Cpu size={18} />, label: "Model & MCP Manager" },
      { to: "/agent-workspace", icon: <Bot size={18} />, label: "Agent & AI Chat" },
    ],
  },
  {
    name: "Visualization",
    items: [
      { to: "/three", icon: <Beaker size={18} />, label: "3D Viewer" },
      { to: "/anatomy", icon: <Heart size={18} />, label: "Anatomy Atlas" },
    ],
  },
  {
    name: "System",
    items: [
      { to: "/settings", icon: <Settings size={18} />, label: "Settings" },
      { to: "/help", icon: <HelpCircle size={18} />, label: "Help" },
      { to: "/about", icon: <Info size={18} />, label: "About" },
    ],
  },
];

export default function Sidebar() {
  const [collapsed, setCollapsed] = useState(true);

  return (
    <aside
      className={`h-full flex flex-col py-4 bg-[#0B1220] border-r border-white/[0.07] shrink-0 z-20 relative overflow-hidden transition-all duration-300 ${collapsed ? "w-[68px]" : "w-[240px]"
        }`}
    >
      {/* Header / Brand */}
      <div className={`flex items-center px-4 mb-4 relative z-10 ${collapsed ? "justify-center" : "justify-between"}`}>
        <NavLink to="/" className="flex items-center gap-3 overflow-hidden" title="TissueAI Platform">
          <Logo size={32} variant="icon" animated />
          {!collapsed && (
            <div className="flex flex-col">
              <span className="text-sm font-extrabold tracking-tight text-[#E8EEF8] leading-tight">
                TissueAI
              </span>
              <span className="text-[10px] text-[#8998AE] font-mono">Digital Pathology</span>
            </div>
          )}
        </NavLink>
        {!collapsed && (
          <button
            onClick={() => setCollapsed(true)}
            className="p-1 rounded-lg text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.04] transition-colors"
            title="Collapse Sidebar"
          >
            <ChevronLeft size={16} />
          </button>
        )}
      </div>

      {collapsed && (
        <div className="flex justify-center mb-3 relative z-10">
          <button
            onClick={() => setCollapsed(false)}
            className="p-1.5 rounded-lg text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.04] transition-colors"
            title="Expand Sidebar"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}

      {/* Nav Items List */}
      <nav className="flex-1 overflow-y-auto px-2 space-y-2.5 relative z-10 scrollbar-thin">
        {navGroups.map((group) => (
          <div key={group.name} className="space-y-0.5">
            {!collapsed && (
              <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#607085]">
                {group.name}
              </div>
            )}
            {group.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === "/"}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  `group relative flex items-center gap-3 px-3 py-1.5 rounded-xl text-xs font-medium transition-all duration-200 ${collapsed ? "justify-center w-9 h-9 mx-auto" : "w-full"
                  } ${isActive
                    ? "bg-[#32D5E8]/10 text-[#32D5E8]"
                    : "text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.03]"
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <div className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-r-full bg-[#32D5E8] shadow-[0_0_6px_rgba(50,213,232,0.4)]" />
                    )}
                    <span className="shrink-0">{item.icon}</span>
                    {!collapsed && (
                      <span className="truncate flex-1">{item.label}</span>
                    )}
                    {!collapsed && item.badge && (
                      <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-[#32D5E8]/20 text-[#32D5E8] font-mono">
                        {item.badge}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>

      {/* Footer Info */}
      <div className={`px-4 pt-3 border-t border-white/[0.07] relative z-10 flex items-center ${collapsed ? "justify-center" : "justify-between"}`}>
        {!collapsed && (
          <div className="text-[10px] text-[#607085] font-mono">v2.0.0 • Desktop</div>
        )}
        <div className="text-[9px] text-[#32D5E8] font-mono font-medium">Ready</div>
      </div>
    </aside>
  );
}
