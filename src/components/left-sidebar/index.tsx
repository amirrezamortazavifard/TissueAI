import { DownloadManagement } from '@/containers/DownloadManegement'
import { NavChats } from './NavChats'
import { NavMain } from './NavMain'
import { NavProjects } from './NavProjects'
import { useLeftPanel } from '@/hooks/useLeftPanel'
import { useSearchDialog } from '@/hooks/useSearchDialog'
import { useModelProvider } from '@/hooks/useModelProvider'
import { Link, useNavigate } from 'react-router-dom'

import {
  Sidebar,
  SidebarContent,
  SidebarTrigger,
  SidebarHeader,
  SidebarFooter,
  SidebarRail,
  SidebarSeparator,
  SidebarGroup,
  SidebarGroupLabel,
} from '@/components/ui/sidebar'
import { Cpu, ArrowUpRight, Search } from 'lucide-react'
import Logo from '@/components/ui/Logo'

export function LeftSidebar() {
  const { open: isLeftPanelOpen } = useLeftPanel()
  const setSearchOpen = useSearchDialog((state) => state.setOpen)
  const selectedModel = useModelProvider((s) => s.selectedModel)
  const selectedProvider = useModelProvider((s) => s.selectedProvider)
  const navigate = useNavigate()

  return (
    <div className="relative z-50">
      <Sidebar
        variant="floating"
        collapsible="offcanvas"
        className="chat-sidebar-panel"
      >
        <SidebarHeader className="gap-3 p-3 pb-1">
          {/* Branding row */}
          <div className="flex items-center justify-between">
            <Link
              to="/"
              className="flex items-center gap-2.5 rounded-xl px-1.5 py-1 transition-all duration-200 hover:bg-white/[0.04]"
              title="Back to Workstation"
            >
              <Logo size={26} variant="icon" animated />
              <span className="text-sm font-bold tracking-tight text-[#E8EEF8]">
                TissueAI
              </span>
            </Link>
            <div className="flex items-center">
              {isLeftPanelOpen && <DownloadManagement />}
              <SidebarTrigger className="ml-0.5 -mt-0.5 relative z-50 rounded-full text-muted-foreground hover:bg-white/[0.06] transition-colors duration-200" />
            </div>
          </div>

          {/* Global search */}
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="group flex w-full items-center gap-2.5 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-xs text-[#8998AE] transition-all duration-200 hover:border-[#32D5E8]/35 hover:bg-white/[0.06] hover:text-[#E8EEF8] cursor-pointer"
          >
            <Search
              size={14}
              className="shrink-0 text-[#8998AE] group-hover:text-[#32D5E8] transition-colors duration-200"
            />
            <span className="truncate">Search chats...</span>
            <kbd className="ml-auto hidden shrink-0 rounded-md border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 text-[10px] font-mono text-[#8998AE] sm:inline-block">
              Ctrl K
            </kbd>
          </button>
        </SidebarHeader>

        <SidebarSeparator className="my-1" />

        <SidebarContent className="mask-b-from-95% mask-t-from-98% gap-1">
          <SidebarGroup className="group-data-[collapsible=icon]:hidden">
            <SidebarGroupLabel className="sidebar-section-label">
              Menu
            </SidebarGroupLabel>
            <NavMain />
          </SidebarGroup>
          <NavProjects />
          <NavChats />
        </SidebarContent>

        {/* Functional Model Readiness Footer Card */}
        <SidebarFooter className="p-3">
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
            <div className="flex items-center justify-between mb-1.5">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#32D5E8]">
                <Cpu size={12} /> Active Engine
              </span>
              <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-white/[0.06] text-[#8998AE]">
                {selectedProvider || 'unselected'}
              </span>
            </div>
            <p className="text-xs font-medium text-[#E8EEF8] truncate">
              {selectedModel?.name || selectedModel?.id || 'No model selected'}
            </p>
            <button
              type="button"
              onClick={() => navigate('/llm')}
              className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#32D5E8]/30 bg-[#32D5E8]/10 px-3 py-1.5 text-[11px] font-semibold text-[#32D5E8] transition-all hover:bg-[#32D5E8]/20 cursor-pointer"
            >
              Manage Models
              <ArrowUpRight size={13} />
            </button>
          </div>
        </SidebarFooter>

        <SidebarRail />
      </Sidebar>
    </div>
  )
}
