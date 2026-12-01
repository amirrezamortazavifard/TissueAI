import { useNavigate } from "react-router-dom";
import { ArrowLeft, FolderKanban, X, Microscope, Copy } from "lucide-react";
import { useCaseContextStore } from "../../stores/case-context-store";
import { useNotification } from "../../contexts/NotificationContext";

interface CaseContextBannerProps {
  moduleName: string;
  onLoadCaseImage?: (imagePath: string) => void;
}

/**
 * Optional, non-intrusive case context bar rendered inside existing analysis modules
 * ONLY when a pathologist has navigated from a Case Workspace.
 * When no case context is active, renders nothing so existing standalone UX is unchanged.
 */
export default function CaseContextBanner({
  moduleName,
  onLoadCaseImage,
}: CaseContextBannerProps) {
  const navigate = useNavigate();
  const notif = useNotification();
  const { activeContext, clearCaseContext } = useCaseContextStore();

  if (!activeContext) return null;

  const copyPath = async () => {
    if (!activeContext.imagePath) return;
    try {
      await navigator.clipboard.writeText(activeContext.imagePath);
      notif.info(`Copied slide path for ${moduleName}`, 2500);
    } catch {
      notif.info(activeContext.imagePath, 4000);
    }
  };

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-xs border-b shrink-0"
      style={{
        background: "rgba(50, 213, 232, 0.08)",
        borderColor: "rgba(50, 213, 232, 0.25)",
      }}
    >
      <div className="flex items-center gap-2 min-w-0">
        <FolderKanban size={14} className="text-[#32D5E8] shrink-0" />
        <span className="font-semibold text-[#E8EEF8] truncate">
          Case {activeContext.accessionNumber}
        </span>
        {activeContext.isSynthetic && (
          <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-[#F5B942]/20 text-[#F5B942]">
            SYNTHETIC
          </span>
        )}
        {activeContext.slideLabel && (
          <span className="text-[#8998AE] truncate">
            • Slide {activeContext.slideLabel}
            {activeContext.stainName ? ` (${activeContext.stainName})` : ""}
          </span>
        )}
        {activeContext.imageFilename && (
          <span className="text-[#607085] font-mono truncate hidden md:inline">
            • {activeContext.imageFilename}
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {activeContext.imagePath && onLoadCaseImage && (
          <button
            type="button"
            onClick={() => onLoadCaseImage(activeContext.imagePath!)}
            className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-[#32D5E8]/15 text-[#32D5E8] hover:bg-[#32D5E8]/25 transition-colors"
          >
            <Microscope size={12} />
            Load Case Slide
          </button>
        )}
        {activeContext.imagePath && !onLoadCaseImage && (
          <button
            type="button"
            onClick={copyPath}
            className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-white/[0.06] text-[#E8EEF8] hover:bg-white/[0.12] transition-colors"
            title={activeContext.imagePath}
          >
            <Copy size={12} />
            Copy Slide Path
          </button>
        )}
        <button
          type="button"
          onClick={() => navigate(`/cases/${activeContext.caseId}`)}
          className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-white/[0.06] text-[#E8EEF8] hover:bg-white/[0.12] transition-colors"
        >
          <ArrowLeft size={12} />
          Back to Case
        </button>
        <button
          type="button"
          onClick={clearCaseContext}
          className="p-1 rounded-md text-[#8998AE] hover:text-white hover:bg-white/[0.08] transition-colors"
          title="Clear Case Context"
        >
          <X size={13} />
        </button>
      </div>
    </div>
  );
}
