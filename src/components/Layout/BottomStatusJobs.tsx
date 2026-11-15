import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { FolderGit2, HardDrive, Activity } from "lucide-react";

export function BottomStatusJobs() {
  const [projectName, setProjectName] = useState<string>("No Active Project");
  const [activeJobs, setActiveJobs] = useState<number>(0);
  const [ramText, setRamText] = useState<string>("-- / -- GB");
  const [gpuText, setGpuText] = useState<string>("Telemetry Ready");

  useEffect(() => {
    let isMounted = true;

    const pollStatus = async () => {
      // 1. Project
      try {
        const proj: any = await invoke("project_get_current");
        if (isMounted && proj && proj.name) {
          setProjectName(proj.name);
        }
      } catch { }

      // 2. Jobs
      try {
        const jobs: any[] = await invoke("job_list");
        if (isMounted && Array.isArray(jobs)) {
          const running = jobs.filter((j) => j.status === "Running" || j.status === "Queued").length;
          setActiveJobs(running);
        }
      } catch { }

      // 3. System Telemetry
      try {
        const info: any = await invoke("llm_get_system_info");
        if (isMounted && info) {
          if (info.total_ram_mb && info.available_ram_mb) {
            const used = ((info.total_ram_mb - info.available_ram_mb) / 1024).toFixed(1);
            const total = (info.total_ram_mb / 1024).toFixed(1);
            setRamText(`${used} / ${total} GB`);
          }
          if (info.gpus && info.gpus.length > 0) {
            setGpuText(`${info.gpus.length}x ${info.gpus[0].name || "GPU"}`);
          }
        }
      } catch { }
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
      {/* Left: Project Context */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1.5 text-[#E8EEF8]">
          <FolderGit2 size={13} className="text-[#32D5E8]" />
          <span className="font-sans font-medium text-xs">{projectName}</span>
        </div>

        <div className="h-3 w-px bg-white/[0.07]" />

        <div className="flex items-center gap-1.5 text-[#8998AE]">
          <span className={`w-1.5 h-1.5 rounded-full ${activeJobs > 0 ? "bg-[#F5B942] animate-ping" : "bg-[#20C997]"}`} />
          <span>{activeJobs > 0 ? `${activeJobs} Jobs Running` : "Queue Idle"}</span>
        </div>
      </div>

      {/* Right: Hardware Telemetry & View Controls */}
      <div className="flex items-center gap-4 text-[#8998AE]">
        <div className="hidden sm:flex items-center gap-1.5" title="System RAM">
          <HardDrive size={12} className="text-[#20C997]/80" />
          <span>{ramText}</span>
        </div>

        <div className="hidden md:flex items-center gap-1.5" title="GPU Engine">
          <Activity size={12} className="text-[#A78BFA]/80" />
          <span className="truncate max-w-[150px]">{gpuText}</span>
        </div>
      </div>
    </footer>
  );
}
export default BottomStatusJobs;
