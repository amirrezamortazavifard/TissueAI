import {
  Bot,
  Cpu,
  Folder,
  LayoutGrid,
  Mail,
  Menu,
  MessageSquarePlus,
  Settings,
} from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { useSidebar } from '@/components/ui/sidebar'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { useAgentMode } from '@/hooks/useAgentMode'
import { TEMPORARY_CHAT_ID } from '@/constants/chat'
import { useNavSectionFocus } from '@/stores/nav-section-focus-store'
import { cn } from '@/lib/utils'
import Logo from '@/components/ui/Logo'

function RailButton({
  label,
  active = false,
  onClick,
  children,
}: {
  label: string
  active?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          onClick={onClick}
          className={cn(
            'flex size-10 items-center justify-center rounded-xl text-[#8998AE] transition-all duration-200 hover:bg-white/[0.08] hover:text-[#E8EEF8] cursor-pointer',
            active && 'bg-[#32D5E8]/15 text-[#32D5E8] border border-[#32D5E8]/30 shadow-[0_0_12px_rgba(50,213,232,0.2)]'
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="right" className="text-xs">
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

export function NavRail() {
  const navigate = useNavigate()
  const { threadId } = useParams<{ threadId: string }>()
  const { setOpen, toggleSidebar } = useSidebar()
  const focus = useNavSectionFocus((state) => state.focus)

  // Track active thread's agent mode instead of always hardcoding TEMPORARY_CHAT_ID
  const agentModeKey = threadId || TEMPORARY_CHAT_ID
  const isAgentMode = useAgentMode(
    (state) => state.agentThreads[agentModeKey] === true
  )
  const toggleAgentMode = useAgentMode((state) => state.toggleAgentMode)

  const startNewChat = () => {
    useAgentMode.getState().removeThread(TEMPORARY_CHAT_ID)
    navigate('/agent-workspace')
  }

  return (
    <div className="chat-nav-rail hidden md:flex w-14 shrink-0 flex-col items-center justify-between py-3 border-r border-white/[0.07] z-40">
      <div className="flex flex-col items-center gap-2">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label="TissueAI Workstation"
              onClick={() => navigate('/')}
              className="flex size-9 items-center justify-center rounded-xl bg-white/[0.04] border border-white/[0.08] hover:border-[#32D5E8]/40 transition-all duration-200 hover:scale-105 cursor-pointer"
            >
              <Logo size={24} variant="icon" animated />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right" className="text-xs">
            Return to Workstation Home
          </TooltipContent>
        </Tooltip>

        <RailButton label="Toggle Chats Sidebar" onClick={toggleSidebar}>
          <Menu size={18} />
        </RailButton>
        <RailButton label="New Conversation" onClick={startNewChat}>
          <MessageSquarePlus size={18} />
        </RailButton>
        <RailButton
          label={isAgentMode ? 'Agent Workspace Mode (Active)' : 'Enable Agent Workspace Mode'}
          active={isAgentMode}
          onClick={() => toggleAgentMode(agentModeKey)}
        >
          <Bot size={18} />
        </RailButton>
        <RailButton
          label="Recent Conversations"
          onClick={() => {
            setOpen(true)
            focus('chats')
          }}
        >
          <Mail size={18} />
        </RailButton>
        <RailButton
          label="Research Projects"
          onClick={() => {
            setOpen(true)
            focus('projects')
          }}
        >
          <Folder size={18} />
        </RailButton>
      </div>

      <div className="flex flex-col items-center gap-2">
        <div className="h-px w-7 bg-white/[0.08]" />
        <RailButton label="Imaging Tools & Lab" onClick={() => navigate('/detection')}>
          <LayoutGrid size={18} />
        </RailButton>
        <RailButton label="Model Manager" onClick={() => navigate('/llm')}>
          <Cpu size={18} />
        </RailButton>
        <RailButton label="Settings" onClick={() => navigate('/settings')}>
          <Settings size={18} />
        </RailButton>
      </div>
    </div>
  )
}
