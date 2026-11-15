import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import {
  Microscope, Layers, Palette, BrainCircuit, Brain, Beaker, Heart,
  Cpu, HardDrive, Activity, Zap, ArrowUpRight, Compass, Network,
  FolderPlus, FolderOpen, FileUp, Clock
} from "lucide-react";
import Logo from "../ui/Logo";

interface ToolModule {
  title: string;
  desc: string;
  icon: React.ReactNode;
  iconBg: string;
  iconColor: string;
  path: string;
  badge: string;
}

interface ProjectSummary {
  id: string;
  name: string;
  description?: string;
  image_count: number;
  last_opened?: string;
}

export default function Home() {
  const navigate = useNavigate();

  // Real System Hardware Telemetry State (P0-01, P0-02, P0-03)
  const [sysMetrics, setSysMetrics] = useState<{
    cpuCores: string;
    ramUsedGb: string;
    ramTotalGb: string;
    gpuName: string;
    gpuCount: number;
    modelsLoaded: number;
    modelsTotal: number;
    serverStatus: string;
  }>({
    cpuCores: "--",
    ramUsedGb: "--",
    ramTotalGb: "--",
    gpuName: "Checking...",
    gpuCount: 0,
    modelsLoaded: 0,
    modelsTotal: 0,
    serverStatus: "offline",
  });

  // Project state (P1-03)
  const [currentProject, setCurrentProject] = useState<any>(null);
  const [recentProjects, setRecentProjects] = useState<ProjectSummary[]>([]);
  const [activeJobsCount, setActiveJobsCount] = useState<number>(0);

  useEffect(() => {
    let isMounted = true;

    const fetchSystemAndWorkspace = async () => {
      // 1. Hardware Telemetry
      try {
        const info: any = await invoke("llm_get_system_info");
        if (isMounted && info) {
          const usedRam = info.total_ram_mb && info.available_ram_mb
            ? ((info.total_ram_mb - info.available_ram_mb) / 1024).toFixed(1)
            : "--";
          const totalRam = info.total_ram_mb
            ? (info.total_ram_mb / 1024).toFixed(1)
            : "--";
          const gpus = info.gpus || [];
          const primaryGpu = gpus.length > 0 ? gpus[0].name : "Integrated";

          setSysMetrics(prev => ({
            ...prev,
            cpuCores: `${info.cpu_cores || info.cpu_threads || 1} Cores`,
            ramUsedGb: usedRam,
            ramTotalGb: totalRam,
            gpuName: primaryGpu,
            gpuCount: gpus.length,
          }));
        }
      } catch (e) {
        console.warn("Hardware info query:", e);
      }

      // 2. Models Status
      try {
        let loaded = 0;
        let total = 0;
        // Check local LLM server
        try {
          const sStatus: any = await invoke("llm_get_server_status");
          if (sStatus && (sStatus === "Starting" || sStatus.Running !== undefined || typeof sStatus === "object")) {
            loaded += 1;
          }
        } catch { }

        // Check detection models count
        try {
          const dir: string = await invoke("get_models_directory");
          const mList: string[] = await invoke("list_models_in_directory", { directory: dir });
          total += mList.length;
        } catch { }

        if (isMounted) {
          setSysMetrics(prev => ({
            ...prev,
            modelsLoaded: loaded,
            modelsTotal: total,
            serverStatus: loaded > 0 ? "active" : "standby",
          }));
        }
      } catch (e) {
        console.warn("Models status query:", e);
      }

      // 3. Current Project & Jobs
      try {
        const proj: any = await invoke("project_get_current");
        if (isMounted && proj) {
          setCurrentProject(proj);
        }
      } catch { }

      try {
        const jobs: any[] = await invoke("job_list");
        if (isMounted && Array.isArray(jobs)) {
          const running = jobs.filter(j => j.status === "Running" || j.status === "Queued").length;
          setActiveJobsCount(running);
        }
      } catch { }

      // Load cached recent projects from local storage
      try {
        const cached = localStorage.getItem("tissueai_recent_projects");
        if (cached && isMounted) {
          setRecentProjects(JSON.parse(cached));
        }
      } catch { }
    };

    fetchSystemAndWorkspace();
    return () => { isMounted = false; };
  }, []);

  const handleOpenProject = async () => {
    try {
      const selected = await open({ directory: true, multiple: false });
      if (!selected) return;
      const projPath = Array.isArray(selected) ? selected[0] : selected;
      const proj: any = await invoke("project_open", { dirPath: projPath });
      setCurrentProject(proj);

      const newRecent: ProjectSummary = {
        id: proj.id,
        name: proj.name,
        description: proj.description,
        image_count: proj.images ? proj.images.length : 0,
        last_opened: new Date().toLocaleDateString(),
      };
      const updated = [newRecent, ...recentProjects.filter(p => p.id !== proj.id)].slice(0, 5);
      setRecentProjects(updated);
      localStorage.setItem("tissueai_recent_projects", JSON.stringify(updated));
    } catch (e) {
      console.error("Open project error:", e);
    }
  };

  const handleCreateProject = async () => {
    try {
      const selected = await open({ directory: true, multiple: false });
      if (!selected) return;
      const projPath = Array.isArray(selected) ? selected[0] : selected;
      const projName = "New Pathology Case";
      const proj: any = await invoke("project_create", { name: projName, dirPath: projPath, description: "Digital Pathology Investigation" });
      setCurrentProject(proj);

      const newRecent: ProjectSummary = {
        id: proj.id,
        name: proj.name,
        description: proj.description,
        image_count: 0,
        last_opened: new Date().toLocaleDateString(),
      };
      const updated = [newRecent, ...recentProjects.filter(p => p.id !== proj.id)].slice(0, 5);
      setRecentProjects(updated);
      localStorage.setItem("tissueai_recent_projects", JSON.stringify(updated));
    } catch (e) {
      console.error("Create project error:", e);
    }
  };

  const toolModules: ToolModule[] = [
    {
      title: "Cell Object Detection",
      desc: "Identify & count cell structures via YOLO v8",
      icon: <Microscope size={20} />,
      iconBg: "bg-blue-500/10 border-blue-500/20",
      iconColor: "text-blue-400",
      path: "/detection",
      badge: "YOLO v8",
    },
    {
      title: "Multi-Slide Batch Processing",
      desc: "Batch slide analysis with automated CSV exports",
      icon: <Layers size={20} />,
      iconBg: "bg-emerald-500/10 border-emerald-500/20",
      iconColor: "text-emerald-400",
      path: "/multi-slide",
      badge: "Batch",
    },
    {
      title: "Trainable Segmentation Engine",
      desc: "Train custom MLP models with annotations",
      icon: <Brain size={20} />,
      iconBg: "bg-cyan-500/10 border-cyan-500/20",
      iconColor: "text-cyan-400",
      path: "/trainable",
      badge: "MLP Engine",
    },
    {
      title: "Stain & Color Deconvolution",
      desc: "H&E, DAB stain separation & color spectral analysis",
      icon: <Palette size={20} />,
      iconBg: "bg-purple-500/10 border-purple-500/20",
      iconColor: "text-purple-400",
      path: "/color-analysis",
      badge: "K-Means",
    },
    {
      title: "Photoshop Image Editor",
      desc: "Medical canvas editor with 27 interactive tools & layers",
      icon: <BrainCircuit size={20} />,
      iconBg: "bg-amber-500/10 border-amber-500/20",
      iconColor: "text-amber-400",
      path: "/editor",
      badge: "27 Tools",
    },
    {
      title: "3D Cell Structure Viewer",
      desc: "Interactive Three.js WebGL 3D cellular model renderer",
      icon: <Beaker size={20} />,
      iconBg: "bg-rose-500/10 border-rose-500/20",
      iconColor: "text-rose-400",
      path: "/three",
      badge: "WebGL",
    },
    {
      title: "3D Anatomy Atelier",
      desc: "Interactive 3D organ atlas & histopathology hotspots",
      icon: <Heart size={20} />,
      iconBg: "bg-orange-500/10 border-orange-500/20",
      iconColor: "text-orange-400",
      path: "/anatomy",
      badge: "3D Atlas",
    },
    {
      title: "Spatial Analysis & Registration",
      desc: "Colocalization (PCC/Manders), directionality & affine alignment",
      icon: <Compass size={20} />,
      iconBg: "bg-indigo-500/10 border-indigo-500/20",
      iconColor: "text-indigo-400",
      path: "/spatial-analysis",
      badge: "Coloc & Reg",
    },
    {
      title: "Morphometry & Research Reports",
      desc: "Skeleton branch graph, watershed & automated macro reporting",
      icon: <Network size={20} />,
      iconBg: "bg-teal-500/10 border-teal-500/20",
      iconColor: "text-teal-400",
      path: "/morphometry",
      badge: "Skeleton & Rep",
    },
  ];

  return (
    <div className="h-full w-full overflow-y-auto flex flex-col p-6 gap-6 scrollbar-thin bg-[#080D18]">
      {/* 1. Header Banner */}
      <div className="relative rounded-xl p-5 overflow-hidden glass-card border border-white/[0.07] bg-[#101827] shrink-0">
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="p-3 rounded-xl bg-[#0B1220] border border-white/[0.07] shrink-0 shadow-sm">
              <Logo size={44} variant="icon" animated />
            </div>
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-widest bg-[#32D5E8]/10 text-[#32D5E8] border border-[#32D5E8]/20">
                  Digital Pathology Workstation
                </span>
                <span className="text-[11px] font-mono text-[#8998AE]">
                  TissueAI v1.0.0 • Project-Centered Architecture
                </span>
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight text-[#E8EEF8]">
                Histopathology Research & Diagnostic Suite
              </h1>
              <p className="text-xs max-w-2xl mt-0.5 text-[#8998AE]">
                Precision cellular intelligence, quantitative morphometry, whole slide analysis, and local neural network inferencing.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={handleCreateProject}
              className="btn-glass px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all"
            >
              <FolderPlus size={15} className="text-[#32D5E8]" />
              New Project
            </button>
            <button
              onClick={handleOpenProject}
              className="btn-glass px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all"
            >
              <FolderOpen size={15} className="text-[#20C997]" />
              Open Project
            </button>
            <button
              onClick={() => navigate("/detection")}
              className="btn-primary px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-all"
            >
              <Microscope size={15} />
              Start Detection
            </button>
          </div>
        </div>
      </div>

      {/* 2. Project Workspace & Quick Actions (P1-03) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 shrink-0">
        {/* Active Project Card */}
        <div className="lg:col-span-2 glass-card p-4 flex flex-col justify-between border border-white/[0.07] rounded-xl bg-[#101827]">
          <div className="flex items-center justify-between pb-3 border-b border-white/[0.07]">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[#20C997] animate-pulse" />
              <span className="text-xs font-bold uppercase tracking-wider text-[#8998AE]">
                Active Project Status
              </span>
            </div>
            {currentProject ? (
              <span className="text-[11px] font-mono text-[#32D5E8] bg-[#32D5E8]/10 px-2.5 py-0.5 rounded-full border border-[#32D5E8]/20">
                Loaded
              </span>
            ) : (
              <span className="text-[11px] font-mono text-[#607085]">
                No active project open
              </span>
            )}
          </div>

          <div className="my-3">
            {currentProject ? (
              <div>
                <h3 className="text-base font-bold text-[#E8EEF8]">{currentProject.name}</h3>
                <p className="text-xs mt-0.5 text-[#8998AE]">{currentProject.description || "Digital pathology workspace"}</p>
                <div className="flex items-center gap-4 mt-3 text-xs text-[#8998AE]">
                  <div>Images: <strong className="font-mono text-[#E8EEF8]">{currentProject.images?.length || 0}</strong></div>
                  <div>Datasets: <strong className="font-mono text-[#E8EEF8]">{currentProject.datasets?.length || 0}</strong></div>
                  <div>Analysis Runs: <strong className="font-mono text-[#E8EEF8]">{currentProject.analysis_runs?.length || 0}</strong></div>
                </div>
              </div>
            ) : (
              <div className="py-2 flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-white/[0.03] border border-white/[0.07] flex items-center justify-center text-[#8998AE]">
                  <FolderOpen size={20} />
                </div>
                <div>
                  <div className="text-xs font-semibold text-[#E8EEF8]">Create or open a case to track slides and annotations</div>
                  <div className="text-[11px] mt-0.5 text-[#8998AE]">Projects automatically bind slides, ROI layers, and measurement metrics.</div>
                </div>
              </div>
            )}
          </div>

          <div className="pt-3 flex items-center justify-between text-xs border-t border-white/[0.07]">
            <div className="flex items-center gap-2 text-[#8998AE]">
              <Clock size={13} />
              <span>Queue Status: {activeJobsCount > 0 ? `${activeJobsCount} processing` : "Idle (0 tasks)"}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => navigate("/multi-slide")}
                className="text-xs text-[#32D5E8] hover:underline flex items-center gap-1 font-medium"
              >
                <FileUp size={12} /> Import Slide Batch →
              </button>
            </div>
          </div>
        </div>

        {/* Recent Cases */}
        <div className="glass-card p-4 flex flex-col justify-between border border-white/[0.07] rounded-xl bg-[#101827]">
          <div className="flex items-center justify-between pb-3 border-b border-white/[0.07]">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8998AE]">
              Recent Projects
            </span>
            <span className="text-[10px] font-mono text-[#607085]">{recentProjects.length} saved</span>
          </div>

          <div className="flex-1 my-2 overflow-y-auto space-y-1.5">
            {recentProjects.length > 0 ? (
              recentProjects.map((p) => (
                <div
                  key={p.id}
                  onClick={handleOpenProject}
                  className="p-2.5 rounded-lg bg-white/[0.02] hover:bg-white/[0.05] border border-white/[0.05] hover:border-white/[0.1] cursor-pointer transition-all flex items-center justify-between"
                >
                  <div className="truncate">
                    <div className="text-xs font-semibold truncate text-[#E8EEF8]">{p.name}</div>
                    <div className="text-[10px] font-mono text-[#8998AE]">{p.image_count} slides • {p.last_opened}</div>
                  </div>
                  <ArrowUpRight size={13} className="shrink-0 text-[#8998AE]" />
                </div>
              ))
            ) : (
              <div className="h-full flex items-center justify-center text-center text-xs py-4 text-[#607085]">
                No recent projects yet
              </div>
            )}
          </div>

          <div className="pt-2 text-center border-t border-white/[0.07]">
            <button
              onClick={handleCreateProject}
              className="text-[11px] text-[#32D5E8] hover:underline font-semibold"
            >
              + Create New Project
            </button>
          </div>
        </div>
      </div>

      {/* 3. Real System Hardware Telemetry Row (P0-01, P0-02, P0-03) */}
      <div className="shrink-0">
        <div className="flex items-center gap-2 mb-2.5">
          <span className="text-[10px] font-bold tracking-widest uppercase text-[#607085]">
            Hardware Telemetry & Model Engine Status
          </span>
          <div className="flex-1 h-px bg-white/[0.05]" />
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {/* CPU */}
          <div className="glass-card p-3.5 flex items-center justify-between border border-white/[0.07] rounded-xl bg-[#101827]">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-[#32D5E8]/10 border border-[#32D5E8]/20 flex items-center justify-center text-[#32D5E8]">
                <Cpu size={16} />
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#8998AE]">CPU Topology</div>
                <div className="text-sm font-bold font-mono mt-0.5 text-[#E8EEF8]">{sysMetrics.cpuCores}</div>
              </div>
            </div>
          </div>

          {/* RAM (P0-01: Exactly one GB unit) */}
          <div className="glass-card p-3.5 flex items-center justify-between border border-white/[0.07] rounded-xl bg-[#101827]">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-[#20C997]/10 border border-[#20C997]/20 flex items-center justify-center text-[#20C997]">
                <HardDrive size={16} />
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#8998AE]">System RAM</div>
                <div className="text-sm font-bold font-mono mt-0.5 text-[#E8EEF8]">
                  {sysMetrics.ramUsedGb !== "--" ? `${sysMetrics.ramUsedGb} / ${sysMetrics.ramTotalGb} GB` : "Available"}
                </div>
              </div>
            </div>
          </div>

          {/* GPU (P0-02: Accurate representation, no fake load %) */}
          <div className="glass-card p-3.5 flex items-center justify-between border border-white/[0.07] rounded-xl bg-[#101827]">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-[#A78BFA]/10 border border-[#A78BFA]/20 flex items-center justify-center text-[#A78BFA]">
                <Activity size={16} />
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#8998AE]">GPU Acceleration</div>
                <div className="text-sm font-bold font-mono mt-0.5 truncate max-w-[140px] text-[#E8EEF8]" title={sysMetrics.gpuName}>
                  {sysMetrics.gpuCount > 0 ? `${sysMetrics.gpuCount}x ${sysMetrics.gpuName}` : sysMetrics.gpuName}
                </div>
              </div>
            </div>
          </div>

          {/* AI Models (P0-03: Real status) */}
          <div className="glass-card p-3.5 flex items-center justify-between border border-white/[0.07] rounded-xl bg-[#101827]">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-[#F5B942]/10 border border-[#F5B942]/20 flex items-center justify-center text-[#F5B942]">
                <Zap size={16} />
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#8998AE]">Model Engine</div>
                <div className="text-sm font-bold font-mono mt-0.5">
                  {sysMetrics.modelsLoaded > 0 ? (
                    <span className="text-[#20C997]">{sysMetrics.modelsLoaded} Active ({sysMetrics.modelsTotal} Installed)</span>
                  ) : (
                    <span className="text-[#E8EEF8]">Ready ({sysMetrics.modelsTotal} Installed)</span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 4. Application Analysis Tools */}
      <div className="flex-1 flex flex-col">
        <div className="flex items-center gap-2 mb-3 shrink-0">
          <span className="text-[10px] font-bold tracking-widest uppercase text-[#607085]">
            Histopathology & Image Analysis Modules
          </span>
          <div className="flex-1 h-px bg-white/[0.05]" />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 pb-4">
          {toolModules.map((tool) => (
            <div
              key={tool.path}
              onClick={() => navigate(tool.path)}
              className="glass-card p-4 cursor-pointer group flex flex-col justify-between border border-white/[0.07] hover:border-white/[0.15] transition-all rounded-xl bg-[#101827]"
            >
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className={`w-9 h-9 rounded-lg ${tool.iconBg} border flex items-center justify-center ${tool.iconColor}`}>
                    {tool.icon}
                  </div>
                  <ArrowUpRight size={16} className="text-[#8998AE] group-hover:text-[#32D5E8] transition-colors" />
                </div>
                <h3 className="font-bold text-sm mb-1 text-[#E8EEF8] group-hover:text-[#32D5E8] transition-colors">
                  {tool.title}
                </h3>
                <p className="text-xs leading-relaxed line-clamp-2 text-[#8998AE]">
                  {tool.desc}
                </p>
              </div>

              <div className="pt-3 flex items-center justify-between mt-3 border-t border-white/[0.07]">
                <span className="px-2 py-0.5 rounded-md text-[10px] font-mono bg-white/[0.03] border border-white/[0.07] text-[#8998AE]">
                  {tool.badge}
                </span>
                <span className="text-xs font-semibold text-[#32D5E8] opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1">
                  Launch →
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
