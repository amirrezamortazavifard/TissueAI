import { Link, useNavigate } from "react-router-dom";
import { Cpu, ArrowUpRight, Search, X } from "lucide-react";
import {
  SidebarGroup,
  SidebarGroupLabel,
} from "@/components/ui/sidebar";
import { NavChats } from "@/components/left-sidebar/NavChats";
import { NavMain } from "@/components/left-sidebar/NavMain";
import { NavProjects } from "@/components/left-sidebar/NavProjects";
import { DownloadManagement } from "@/containers/DownloadManegement";
import { SearchDialog } from "@/containers/dialogs/SearchDialog";
import { useSearchDialog } from "@/hooks/useSearchDialog";
import { useModelProvider } from "@/hooks/useModelProvider";
import Logo from "@/components/ui/Logo";

interface WorkspaceChatSidebarProps {
  open: boolean;
  onClose: () => void;
}

export default function WorkspaceChatSidebar({
  open,
  onClose,
}: WorkspaceChatSidebarProps) {
  const searchOpen = useSearchDialog((state) => state.open);
  const setSearchOpen = useSearchDialog((state) => state.setOpen);
  const selectedModel = useModelProvider((s) => s.selectedModel);
  const selectedProvider = useModelProvider((s) => s.selectedProvider);
  const navigate = useNavigate();

  if (!open) {
    return <SearchDialog open={searchOpen} onOpenChange={setSearchOpen} />;
  }

  return (
    <aside className="aw-chat-sidebar aw-fade-in">
      <div className="aw-chat-sidebar-header">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <Link
            to="/agent-workspace"
            className="flex items-center gap-2 rounded-lg px-1 py-0.5 hover:bg-white/[0.04]"
          >
            <Logo size={22} variant="icon" animated />
            <span className="text-xs font-bold tracking-tight text-[var(--text-1)]">
              Conversations
            </span>
          </Link>
          <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
            <DownloadManagement />
            <button
              type="button"
              onClick={onClose}
              className="aw-icon-btn"
              title="Collapse Conversations Drawer"
            >
              <X size={14} />
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="aw-chat-search-btn"
        >
          <Search size={13} />
          <span className="truncate">Search chats...</span>
          <kbd className="ml-auto rounded border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 text-[9px] font-mono">
            Ctrl K
          </kbd>
        </button>
      </div>

      <div className="aw-chat-sidebar-scroll">
        <SidebarGroup className="p-2">
          <SidebarGroupLabel className="sidebar-section-label">Menu</SidebarGroupLabel>
          <NavMain />
        </SidebarGroup>
        <div className="px-2">
          <NavProjects />
          <NavChats />
        </div>
      </div>

      <div className="aw-chat-sidebar-footer">
        <div className="flex items-center justify-between mb-1">
          <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--primary)]">
            <Cpu size={12} /> Active Engine
          </span>
          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-white/[0.06] text-[var(--text-2)]">
            {selectedProvider || "unselected"}
          </span>
        </div>
        <div className="text-[11px] font-medium text-[var(--text-1)] truncate">
          {selectedModel?.name || selectedModel?.id || "No model selected"}
        </div>
        <button
          type="button"
          onClick={() => navigate("/llm")}
          className="aw-footer-btn primary mt-2 w-full justify-center"
          style={{ padding: "5px 10px", fontSize: "11px" }}
        >
          <span>Manage Models</span>
          <ArrowUpRight size={12} />
        </button>
      </div>
    </aside>
  );
}
