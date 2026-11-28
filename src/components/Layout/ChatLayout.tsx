import { Outlet, useNavigate } from "react-router-dom"
import { SidebarProvider } from "@/components/ui/sidebar"
import { NavRail } from "@/components/left-sidebar/NavRail"
import { LeftSidebar } from "@/components/left-sidebar"
import { WindowControls } from "@/components/Layout/WindowControls"
import Logo from "@/components/ui/Logo"
import { ArrowLeft } from "lucide-react"

export default function ChatLayout() {
  const navigate = useNavigate()

  return (
    <div className="app-layout bg-[#080D18]">
      <header
        data-tauri-drag-region
        className="h-11 flex items-center justify-between px-4 border-b border-white/[0.07] bg-[#0B1220]/90 backdrop-blur-xl select-none shrink-0 z-30"
      >
        <div data-tauri-drag-region className="flex items-center gap-3">
          <button
            type="button"
            data-tauri-drag-region="false"
            onClick={() => navigate("/")}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-[#32D5E8]/15 border border-white/[0.08] hover:border-[#32D5E8]/40 text-[11px] font-medium text-[#8998AE] hover:text-[#32D5E8] transition-all cursor-pointer"
            title="Return to Main Pathology Workstation"
          >
            <ArrowLeft size={13} />
            <span>Workstation</span>
          </button>
          <div className="flex items-center gap-2">
            <Logo size={20} variant="full" animated />
          </div>
          <span className="text-[11px] text-[#8998AE] font-medium hidden sm:inline">
            / AI Pathology Assistant
          </span>
        </div>

        <div data-tauri-drag-region="false" className="flex items-center gap-2">
          <WindowControls />
        </div>
      </header>

      <div className="chat-stage app-layout-inner flex-1 min-h-0 flex-col">
        <div className="chat-grid-bg" />
        <div className="liquid-blob" />
        <div className="relative z-10 flex flex-1 min-h-0">
          <SidebarProvider defaultOpen={false} className="min-h-0! w-full">
            <NavRail />
            <LeftSidebar />
            <main className="relative flex flex-1 flex-col bg-transparent min-w-0 min-h-0">
              <Outlet />
            </main>
          </SidebarProvider>
        </div>
      </div>
    </div>
  )
}
