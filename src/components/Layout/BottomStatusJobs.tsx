import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useNavigate } from "react-router-dom";
import { FolderGit2, Layers, Cpu, Bot } from "lucide-react";
import { useModelProvider } from "@/hooks/useModelProvider";
import { useAppSettings } from "@/hooks/useAppSettings";
import { getModelDisplayName } from "@/lib/utils";
import { RoiManagerModal } from "../tools/RoiManagerModal";

export function BottomStatusJobs() {
  const navigate = useNavigate();
  const { selectedModel, selectedProvider } = useModelProvider();
  const { settings } = useAppSettings();

  const [projectName, setProjectName] = useState<string>("No Active Project");
  const [activeJobs, setActiveJobs] = useState<number>(0);
  const [roiCount, setRoiCount] = useState<number>(0);
  const [roiManagerOpen, setRoiManagerOpen] = useState<boolean>(false);
  const [serverRunning, setServerRunning] = useState<boolean>(false);

  useEffect(() => {
    let isMounted = true;

    const pollStatus = async () => {
      try {
        const proj: { name?: string } | null = await invoke("project_get_current");
        if (isMounted) {
          setProjectName(proj?.name || "No Active Project");
        }
      } catch {
        /* ignore */
      }

      try {
        const jobs: Array<{ status?: string }> = await invoke("job_list");
        if (isMounted && Array.isArray(jobs)) {
          const running = jobs.filter((j) => {
            const st = (j.status || "").toLowerCase();
            return st === "running" || st === "queued";
          }).length;
          setActiveJobs(running);
        }
      } catch {
        /* ignore */
      }

      try {
        const rois: unknown[] = await invoke("roi_list", { slideId: null });
        if (isMounted && Array.isArray(rois)) {
          setRoiCount(rois.length);
        }
      } catch {
        /* ignore */
      }

      try {
        const srv: { type?: string } = await invoke("llm_get_server_status");
        if (isMounted) {
          setServerRunning(srv?.type === "running" || srv?.type === "starting");
        }
      } catch {
        /* ignore */
      }
    };

    pollStatus();
    const interval = setInterval(pollStatus, 8000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

  return (
    <footer className="h-7 px-3 bg-[#0B1220] border-t border-white/[0.07] flex items-center justify-between text-[11px] font-mono text-[#8998AE] select-none z-20 shrink-0 backdrop-blur-md">
      {/* Left: Project, Queue & ROI Context */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={() => navigate("/")}
          className="flex items-center gap-1.5 text-[#E8EEF8] hover:text-[#32D5E8] transition-colors truncate"
          title="Overview & Active Project"
        >
          <FolderGit2 size={13} className="text-[#32D5E8] shrink-0" />
          <span className="font-sans font-medium text-xs truncate max-w-[180px]">{projectName}</span>
        </button>

        <div className="h-3 w-px bg-white/[0.07]" />

        <div className="flex items-center gap-1.5 text-[#8998AE] shrink-0">
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              activeJobs > 0 ? "bg-[#F5B942] animate-ping" : "bg-[#20C997]"
            }`}
          />
          <span>{activeJobs > 0 ? `${activeJobs} Running` : "Queue Idle"}</span>
        </div>

        <div className="hidden sm:block h-3 w-px bg-white/[0.07]" />

        <button
          type="button"
          onClick={() => setRoiManagerOpen(true)}
          className="hidden sm:flex items-center gap-1 text-[#8998AE] hover:text-[#32D5E8] transition-colors shrink-0"
          title="Open ROI Manager (Boolean Ops, Undo/Redo, GeoJSON Export)"
        >
          <Layers size={12} className="text-[#32D5E8]/80" />
          <span>{roiCount} ROI{roiCount !== 1 ? "s" : ""}</span>
        </button>
      </div>

      {/* Right: AI Model, Compute Execution & Engine Status */}
      <div className="flex items-center gap-3.5 text-[#8998AE] shrink-0">
        <button
          type="button"
          onClick={() => navigate("/llm")}
          className="hidden sm:flex items-center gap-1.5 hover:text-[#E8EEF8] transition-colors max-w-[230px]"
          title="Configure Cloud or Local AI Models"
        >
          <Bot size={12} className="text-[#32D5E8] shrink-0" />
          <span className="truncate">
            {selectedModel
              ? `${selectedProvider}: ${getModelDisplayName(selectedModel)}`
              : "No AI model selected"}
          </span>
        </button>

        <div className="hidden md:block h-3 w-px bg-white/[0.07]" />

        <button
          type="button"
          onClick={() => navigate("/llm?tab=local")}
          className="hidden md:flex items-center gap-1.5 hover:text-[#E8EEF8] transition-colors"
          title="Compute Execution & Local Engine"
        >
          <Cpu size={12} className={serverRunning ? "text-[#20C997]" : "text-[#8998AE]"} />
          <span>
            {(settings.execution_provider || "cpu").toUpperCase()} EP •{" "}
            {serverRunning ? "Engine On" : "Standby"}
          </span>
        </button>
      </div>

      <RoiManagerModal
        openModal={roiManagerOpen}
        onClose={() => setRoiManagerOpen(false)}
        onChanged={setRoiCount}
      />
    </footer>
  );
}

export default BottomStatusJobs;
