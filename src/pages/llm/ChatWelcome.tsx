import { memo, useEffect, useState } from 'react'
import { Microscope, Palette, FileText, Network, ArrowUpRight, Cpu } from 'lucide-react'
import { useWelcomePrompt } from '@/stores/welcome-prompt-store'
import { useModelProvider } from '@/hooks/useModelProvider'
import { useAppState } from '@/hooks/useAppState'
import { cn } from '@/lib/utils'
import { Kbd } from '@/components/ui/kbd'
import { invoke } from '@tauri-apps/api/core'
import { Link } from 'react-router-dom'

const SUGGESTIONS = [
  {
    id: 'he-review',
    title: 'H&E Histopathology Review',
    description: 'Interpret cellular architecture, atypia, mitotic figures, and inflammatory infiltrate',
    prompt:
      'Review this histopathology case systematically: describe tissue architecture, nuclear atypia, mitotic activity, stromal changes, and differential diagnosis.',
    icon: Microscope,
    color: '#32D5E8',
    bgColor: 'rgba(50, 213, 232, 0.12)',
  },
  {
    id: 'ihc-scoring',
    title: 'IHC & Biomarker Scoring',
    description: 'Calculate H-score, Ki-67 proliferation index, and membranous stain positivity',
    prompt:
      'Help me interpret immunohistochemical staining results (Ki-67, ER/PR, or DAB optical density), including Allred/H-score thresholds and artifact checks.',
    icon: Palette,
    color: '#A78BFA',
    bgColor: 'rgba(167, 139, 250, 0.12)',
  },
  {
    id: 'morphometry-stats',
    title: 'Morphometry & Spatial Metrics',
    description: 'Analyze nuclear area, circularity, colocalization (PCC/Manders), and fiber orientation',
    prompt:
      'Help interpret quantitative morphometry measurements (nuclear area µm², circularity, watershed cell density) and spatial colocalization metrics.',
    icon: Network,
    color: '#20C997',
    bgColor: 'rgba(32, 201, 151, 0.12)',
  },
  {
    id: 'synoptic-report',
    title: 'Structured Synoptic Report',
    description: 'Draft a clear research or pathology summary table with reproducible provenance',
    prompt:
      'Draft a structured quantitative pathology report template summarizing specimen ID, calibration (µm/px), detection counts, and diagnostic impression.',
    icon: FileText,
    color: '#F5B942',
    bgColor: 'rgba(245, 185, 66, 0.12)',
  },
]

function getUserName(): { full: string; first: string } {
  try {
    const stored = localStorage.getItem('tissueai_display_name')
    if (stored?.trim()) {
      const full = stored.trim()
      const first = full.split(/\s+/)[0] || full
      return { full, first }
    }
  } catch {
    // ignore
  }
  return { full: 'Researcher', first: 'Researcher' }
}

async function fetchOsUsername(): Promise<string> {
  try {
    return await invoke<string>('get_os_username')
  } catch {
    return 'Researcher'
  }
}

const ChatWelcome = memo(function ChatWelcome({
  className,
}: {
  className?: string
}) {
  const [userName, setUserName] = useState(getUserName())
  const setPrompt = useWelcomePrompt((s) => s.setPrompt)
  const selectedModel = useModelProvider((s) => s.selectedModel)
  const activeModels = useAppState((s: any) => s.activeModels)
  const isLoaded = selectedModel?.id ? activeModels?.includes(selectedModel.id) : false

  useEffect(() => {
    const loadUsername = async () => {
      const osName = await fetchOsUsername()
      const stored = localStorage.getItem('tissueai_display_name')
      if (!stored?.trim() && osName) {
        setUserName({ full: osName, first: osName.split(/\s+/)[0] || osName })
      }
    }
    loadUsername()
  }, [])

  return (
    <div
      className={cn(
        'flex w-full max-w-[820px] mx-auto flex-col items-center justify-center gap-7 px-6 py-8 relative z-10',
        className
      )}
    >
      {/* Readiness Pill + Heading */}
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#0B1220]/80 border border-white/[0.08] text-[11px] font-medium text-[#8998AE] shadow-sm">
          <span
            className={cn(
              'size-2 rounded-full',
              isLoaded
                ? 'bg-[#20C997] shadow-[0_0_8px_rgba(32,201,151,0.75)]'
                : selectedModel
                ? 'bg-[#32D5E8] shadow-[0_0_8px_rgba(50,213,232,0.75)]'
                : 'bg-[#F5B942]'
            )}
          />
          {selectedModel ? (
            <span className="truncate max-w-[280px]">
              Engine: <strong className="text-[#E8EEF8]">{selectedModel.name || selectedModel.id}</strong>
            </span>
          ) : (
            <Link to="/llm" className="text-[#F5B942] hover:underline flex items-center gap-1">
              <Cpu size={12} /> Select or load a model in Model Manager
            </Link>
          )}
        </div>

        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#E8EEF8]">
          Hello,{' '}
          <span className="bg-gradient-to-r from-[#32D5E8] via-[#5BA8F5] to-[#A78BFA] bg-clip-text text-transparent">
            {userName.first}
          </span>
        </h1>
        <p className="text-sm text-[#8998AE] max-w-md">
          Ask questions about histopathology slides, attach ROI images or PDFs, or choose a specialized workflow below.
        </p>
      </div>

      {/* 2x2 Specialized Pathology Starters */}
      <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setPrompt(s.prompt)}
            className="group relative flex items-start gap-3.5 p-4 rounded-2xl bg-[#0B1220]/70 hover:bg-[#101A2E]/90 border border-white/[0.07] hover:border-[#32D5E8]/35 transition-all duration-200 text-left shadow-lg hover:-translate-y-0.5 cursor-pointer"
          >
            <div
              className="flex size-10 shrink-0 items-center justify-center rounded-xl transition-transform duration-200 group-hover:scale-105"
              style={{ background: s.bgColor }}
            >
              <s.icon size={19} style={{ color: s.color }} />
            </div>
            <div className="flex flex-col gap-1 flex-1 min-w-0 pr-5">
              <span className="text-[13px] font-semibold text-[#E8EEF8] group-hover:text-[#32D5E8] transition-colors">
                {s.title}
              </span>
              <span className="text-[11px] leading-relaxed text-[#8998AE]">
                {s.description}
              </span>
            </div>
            <ArrowUpRight
              size={15}
              className="absolute top-3.5 right-3.5 text-[#8998AE]/50 group-hover:text-[#32D5E8] transition-colors"
            />
          </button>
        ))}
      </div>

      {/* Compact Keyboard Hints */}
      <div className="flex flex-wrap items-center justify-center gap-3 text-[11px] text-[#8998AE]/65">
        <span className="inline-flex items-center gap-1.5">
          <Kbd>Ctrl K</Kbd> Search history
        </span>
        <span className="opacity-40">•</span>
        <span className="inline-flex items-center gap-1.5">
          <Kbd>Enter</Kbd> Send
        </span>
        <span className="opacity-40">•</span>
        <span className="inline-flex items-center gap-1.5">
          <Kbd>Shift+Enter</Kbd> New line
        </span>
      </div>
    </div>
  )
})

export default ChatWelcome
