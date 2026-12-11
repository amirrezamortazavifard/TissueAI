import { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import {
  Search,
  Home,
  Bot,
  Microscope,
  Cpu,
  Settings,
  FolderOpen,
  ArrowRight,
  X,
  Terminal,
} from "lucide-react";
import { APP_COMMANDS, type AppCommand } from "../../lib/commandRegistry";
import { useWorkbenchContextStore } from "../../stores/workbench-context-store";

interface PaletteItem {
  id: string;
  label: string;
  subtitle: string;
  category: string;
  keywords?: string[];
  shortcut?: string;
  route?: string;
  dirPath?: string;
  actionId?: AppCommand["actionId"];
  icon: React.ReactNode;
}

function iconForCategory(cat: AppCommand["category"]) {
  switch (cat) {
    case "Workspaces":
      return <Home size={15} />;
    case "Slide Workbench":
      return <Microscope size={15} />;
    case "AI & Models":
      return <Bot size={15} />;
    case "Tools & Actions":
      return <Terminal size={15} />;
    case "System":
      return <Settings size={15} />;
    default:
      return <Cpu size={15} />;
  }
}

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
}

export default function CommandPaletteModal({ open, onClose }: CommandPaletteModalProps) {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const setRoiManagerOpen = useWorkbenchContextStore((s) => s.setRoiManagerOpen);
  const jobsDrawerOpen = useWorkbenchContextStore((s) => s.jobsDrawerOpen);
  const setJobsDrawerOpen = useWorkbenchContextStore((s) => s.setJobsDrawerOpen);

  const recentProjects = useMemo<PaletteItem[]>(() => {
    try {
      const raw = localStorage.getItem("tissueai_recent_projects");
      if (!raw) return [];
      const parsed = JSON.parse(raw) as Array<{
        id: string;
        name: string;
        dir_path?: string;
        image_count?: number;
      }>;
      return parsed
        .filter((p) => p.dir_path)
        .map((p) => ({
          id: `proj-${p.id}`,
          label: `Open Project: ${p.name}`,
          subtitle: `${p.image_count ?? 0} slides • ${p.dir_path}`,
          category: "Recent Project",
          dirPath: p.dir_path,
          icon: <FolderOpen size={15} className="text-[#32D5E8]" />,
        }));
    } catch {
      return [];
    }
  }, [open]);

  const commandItems = useMemo<PaletteItem[]>(
    () =>
      APP_COMMANDS.map((cmd) => ({
        id: cmd.id,
        label: cmd.label,
        subtitle: cmd.description,
        category: cmd.category,
        keywords: cmd.keywords,
        shortcut: cmd.shortcut,
        route: cmd.route,
        actionId: cmd.actionId,
        icon: iconForCategory(cmd.category),
      })),
    []
  );

  const items = useMemo(
    () => [...recentProjects, ...commandItems],
    [recentProjects, commandItems]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.keywords?.some((kw) => kw.toLowerCase().includes(q)) ?? false)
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
    if (item.actionId === "open-roi-manager") {
      setRoiManagerOpen(true);
      return;
    }
    if (item.actionId === "toggle-jobs-drawer") {
      setJobsDrawerOpen(!jobsDrawerOpen);
      return;
    }
    if (item.actionId === "save-project") {
      window.dispatchEvent(new CustomEvent("app:save-shortcut"));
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
                void executeItem(filtered[activeIndex]);
              }
            }}
            placeholder="Run command, jump to workspace, workbench tool, model tab, or project…"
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
              No matching commands, workspaces, or projects.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => void executeItem(item)}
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
                    {item.shortcut && (
                      <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/[0.06] text-[#8998AE]">
                        {item.shortcut}
                      </kbd>
                    )}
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
          <span>↑↓ Navigate • Enter Execute</span>
          <span>Ctrl+P / Esc Close</span>
        </div>
      </div>
    </div>
  );
}
