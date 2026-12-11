import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useNavigate } from "react-router-dom";
import {
  FolderGit2,
  Layers,
  Cpu,
  Bot,
  ChevronUp,
  ChevronDown,
  X,
  CheckCircle2,
  AlertCircle,
  Clock,
  Ban,
  RefreshCw,
} from "lucide-react";
import { useModelProvider } from "@/hooks/useModelProvider";
import { useAppSettings } from "@/hooks/useAppSettings";
import { getModelDisplayName } from "@/lib/utils";
import { useJobStore } from "@/stores/job-store";
import { useWorkbenchContextStore } from "@/stores/workbench-context-store";
import { RoiManagerModal } from "../tools/RoiManagerModal";

export function BottomStatusJobs() {
  const navigate = useNavigate();
  const { selectedModel, selectedProvider } = useModelProvider();
  const { settings } = useAppSettings();

  const jobs = useJobStore((s) => s.jobs);
  const jobsError = useJobStore((s) => s.lastError);
  const refreshJobs = useJobStore((s) => s.refreshJobs);
  const cancelJob = useJobStore((s) => s.cancelJob);
  const registerPollingConsumer = useJobStore((s) => s.registerPollingConsumer);
  const setFastPolling = useJobStore((s) => s.setFastPolling);

  const roiManagerOpen = useWorkbenchContextStore((s) => s.roiManagerOpen);
  const setRoiManagerOpen = useWorkbenchContextStore((s) => s.setRoiManagerOpen);
  const jobsDrawerOpen = useWorkbenchContextStore((s) => s.jobsDrawerOpen);
  const setJobsDrawerOpen = useWorkbenchContextStore((s) => s.setJobsDrawerOpen);
  const activeImagePath = useWorkbenchContextStore((s) => s.activeImagePath);

  const [projectName, setProjectName] = useState<string>("No Active Project");
  const [roiCount, setRoiCount] = useState<number>(0);
  const [serverRunning, setServerRunning] = useState<boolean>(false);

  const activeJobs = jobs.filter((j) => {
    const st = (j.status || "").toLowerCase();
    return st === "running" || st === "queued";
  });

  useEffect(() => {
    return registerPollingConsumer("bottom-status");
  }, [registerPollingConsumer]);

  useEffect(() => {
    setFastPolling("bottom-status", jobsDrawerOpen);
  }, [jobsDrawerOpen, setFastPolling]);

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

  const activeFileName = activeImagePath
    ? activeImagePath.split(/[/\\]/).pop() || activeImagePath
    : null;

  return (
    <>
      {/* Expandable Background Jobs & Activity Drawer */}
      {jobsDrawerOpen && (
        <div
          className="border-t border-white/[0.1] bg-[#0B1220]/95 backdrop-blur-xl px-4 py-3 z-20 shrink-0 max-h-60 flex flex-col gap-2"
          role="region"
          aria-label="Background Jobs and Activity"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#E8EEF8]">
              <span>Background Jobs & Activity</span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/[0.06] text-[#8998AE]">
                {activeJobs.length} active • {jobs.length} total
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void refreshJobs()}
                className="p-1 rounded-md text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.06]"
                title="Refresh Jobs"
              >
                <RefreshCw size={12} />
              </button>
              <button
                type="button"
                onClick={() => setJobsDrawerOpen(false)}
                className="p-1 rounded-md text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.06]"
                title="Close Jobs Drawer"
              >
                <X size={13} />
              </button>
            </div>
          </div>

          <div className="overflow-y-auto space-y-1.5 pr-1 scrollbar-thin">
            {jobsError && (
              <div className="px-3 py-2 rounded-xl bg-red-500/10 border border-red-500/30 text-[11px] text-red-400">
                Job status error: {jobsError}
              </div>
            )}
            {jobs.length === 0 ? (
              <div className="py-4 text-center text-xs text-[#607085]">
                No background jobs recorded in this session.
              </div>
            ) : (
              jobs.map((job) => {
                const st = (job.status || "unknown").toLowerCase();
                const isRunning = st === "running" || st === "queued";
                const pct = Math.round(job.progress?.percentage ?? (st === "completed" ? 100 : 0));
                return (
                  <div
                    key={job.id}
                    className="px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.07] flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        {st === "completed" ? (
                          <CheckCircle2 size={13} className="text-[#20C997] shrink-0" />
                        ) : st === "failed" ? (
                          <AlertCircle size={13} className="text-[#F05252] shrink-0" />
                        ) : st === "cancelled" ? (
                          <Ban size={13} className="text-[#8998AE] shrink-0" />
                        ) : (
                          <Clock size={13} className="text-[#32D5E8] animate-spin shrink-0" />
                        )}
                        <span className="font-medium text-[#E8EEF8] truncate">
                          {job.name || job.job_type || job.id}
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/[0.05] text-[#8998AE] uppercase">
                          {job.status}
                        </span>
                      </div>
                      {(job.progress?.message || isRunning) && (
                        <div className="flex items-center gap-2 pl-5">
                          <div className="flex-1 h-1 rounded-full bg-white/[0.08] overflow-hidden max-w-xs">
                            <div
                              className="h-full bg-[#32D5E8] transition-all duration-200"
                              style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                            />
                          </div>
                          <span className="text-[10px] font-mono text-[#8998AE] truncate">
                            {job.progress?.message ? `${job.progress.message} (${pct}%)` : `${pct}%`}
                          </span>
                        </div>
                      )}
                      {job.error && (
                        <div className="pl-5 text-[11px] text-[#F05252] break-words">
                          {job.error}
                        </div>
                      )}
                    </div>
                    {isRunning && (
                      <button
                        type="button"
                        onClick={() => void cancelJob(job.id)}
                        className="px-2 py-1 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-[11px] text-red-400 shrink-0"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      <footer className="h-7 px-3 bg-[#0B1220] border-t border-white/[0.07] flex items-center justify-between text-[11px] font-mono text-[#8998AE] select-none z-20 shrink-0 backdrop-blur-md">
        {/* Left: Project, Active Slide, Queue & ROI Context */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => navigate("/")}
            className="flex items-center gap-1.5 text-[#E8EEF8] hover:text-[#32D5E8] transition-colors truncate"
            title="Overview & Active Project"
          >
            <FolderGit2 size={13} className="text-[#32D5E8] shrink-0" />
            <span className="font-sans font-medium text-xs truncate max-w-[160px]">
              {projectName}
            </span>
          </button>

          {activeFileName && (
            <>
              <div className="hidden lg:block h-3 w-px bg-white/[0.07]" />
              <button
                type="button"
                onClick={() => navigate("/workbench")}
                className="hidden lg:flex items-center gap-1 text-[#8998AE] hover:text-[#32D5E8] transition-colors truncate max-w-[170px]"
                title={`Active Slide: ${activeImagePath}`}
              >
                <span className="truncate">{activeFileName}</span>
              </button>
            </>
          )}

          <div className="h-3 w-px bg-white/[0.07]" />

          <button
            type="button"
            onClick={() => setJobsDrawerOpen(!jobsDrawerOpen)}
            className="flex items-center gap-1.5 text-[#8998AE] hover:text-[#E8EEF8] transition-colors shrink-0"
            title="Toggle Background Jobs & Activity Drawer"
            aria-expanded={jobsDrawerOpen}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                activeJobs.length > 0 ? "bg-[#F5B942] animate-ping" : "bg-[#20C997]"
              }`}
            />
            <span>
              {activeJobs.length > 0
                ? `${activeJobs.length} Running`
                : jobs.length > 0
                  ? `${jobs.length} Jobs`
                  : "Queue Idle"}
            </span>
            {jobsDrawerOpen ? <ChevronDown size={11} /> : <ChevronUp size={11} />}
          </button>

          <div className="hidden sm:block h-3 w-px bg-white/[0.07]" />

          <button
            type="button"
            onClick={() => setRoiManagerOpen(true)}
            className="hidden sm:flex items-center gap-1 text-[#8998AE] hover:text-[#32D5E8] transition-colors shrink-0"
            title="Open ROI Manager (Boolean Ops, Undo/Redo, GeoJSON Export)"
          >
            <Layers size={12} className="text-[#32D5E8]/80" />
            <span>
              {roiCount} ROI{roiCount !== 1 ? "s" : ""}
            </span>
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
    </>
  );
}

export default BottomStatusJobs;
