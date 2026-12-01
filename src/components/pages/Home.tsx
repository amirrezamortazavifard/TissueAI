import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import {
  Microscope, Layers, Palette, BrainCircuit, Brain, Beaker, Heart, Bot,
  Cpu, HardDrive, Activity, Zap, ArrowUpRight, Compass, Network,
  FolderPlus, FolderOpen, FileUp, Clock, Image as ImageIcon,
} from "lucide-react";
import Logo from "../ui/Logo";

type ModuleCategory = "all" | "ai" | "quant" | "studio";

interface ToolModule {
  title: string;
  desc: string;
  icon: React.ReactNode;
  iconBg: string;
  iconColor: string;
  path: string;
  badge: string;
  category: Exclude<ModuleCategory, "all">;
}

interface ProjectSummary {
  id: string;
  name: string;
  description?: string;
  dir_path?: string;
  image_count: number;
  last_opened?: string;
}

interface RecentSlide {
  name: string;
  path: string;
  openedAt: string;
}

export default function Home() {
  const navigate = useNavigate();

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

  const [showNewProjModal, setShowNewProjModal] = useState(false);
  const [newProjName, setNewProjName] = useState("");
  const [newProjDesc, setNewProjDesc] = useState("Digital Pathology Investigation");
  const [currentProject, setCurrentProject] = useState<any>(null);
  const [recentProjects, setRecentProjects] = useState<ProjectSummary[]>([]);
  const [recentSlides, setRecentSlides] = useState<RecentSlide[]>([]);
  const [recentTab, setRecentTab] = useState<"projects" | "slides">("projects");
  const [activeJobsCount, setActiveJobsCount] = useState<number>(0);
  const [roiCount, setRoiCount] = useState<number>(0);
  const [moduleFilter, setModuleFilter] = useState<ModuleCategory>("all");

  useEffect(() => {
    let isMounted = true;

    const fetchSystemAndWorkspace = async () => {
      try {
        const info: any = await invoke("llm_get_system_info");
        if (isMounted && info) {
          const usedRam =
            info.total_ram_mb && info.available_ram_mb
              ? ((info.total_ram_mb - info.available_ram_mb) / 1024).toFixed(1)
              : "--";
          const totalRam = info.total_ram_mb
            ? (info.total_ram_mb / 1024).toFixed(1)
            : "--";
          const gpus = info.gpus || [];
          const primaryGpu = gpus.length > 0 ? gpus[0].name : "Integrated";

          setSysMetrics((prev) => ({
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

      try {
        let loaded = 0;
        let total = 0;
        try {
          const sStatus: { type?: string } = await invoke("llm_get_server_status");
          if (sStatus?.type === "running" || sStatus?.type === "starting") {
            loaded += 1;
          }
        } catch {
          /* ignore */
        }

        try {
          const dir: string = await invoke("get_models_directory");
          const mList: string[] = await invoke("list_models_in_directory", { directory: dir });
          total += mList.length;
        } catch {
          /* ignore */
        }

        if (isMounted) {
          setSysMetrics((prev) => ({
            ...prev,
            modelsLoaded: loaded,
            modelsTotal: total,
            serverStatus: loaded > 0 ? "active" : "standby",
          }));
        }
      } catch (e) {
        console.warn("Models status query:", e);
      }

      try {
        const proj: any = await invoke("project_get_current");
        if (isMounted && proj) setCurrentProject(proj);
      } catch {
        /* ignore */
      }

      try {
        const jobs: any[] = await invoke("job_list");
        if (isMounted && Array.isArray(jobs)) {
          const running = jobs.filter((j) => {
            const st = (j.status || "").toLowerCase();
            return st === "running" || st === "queued";
          }).length;
          setActiveJobsCount(running);
        }
      } catch {
        /* ignore */
      }

      try {
        const rois: unknown[] = await invoke("roi_list", { slideId: null });
        if (isMounted && Array.isArray(rois)) setRoiCount(rois.length);
      } catch {
        /* ignore */
      }

      try {
        const cached = localStorage.getItem("tissueai_recent_projects");
        if (cached && isMounted) setRecentProjects(JSON.parse(cached));
      } catch {
        /* ignore */
      }

      try {
        const cachedSlides = localStorage.getItem("tissueai_recent_slides");
        if (cachedSlides && isMounted) setRecentSlides(JSON.parse(cachedSlides));
      } catch {
        /* ignore */
      }
    };

    fetchSystemAndWorkspace();
    return () => {
      isMounted = false;
    };
  }, []);

  const recordRecentSlide = (path: string) => {
    const name = path.split(/[/\\]/).pop() || path;
    const entry: RecentSlide = {
      name,
      path,
      openedAt: new Date().toLocaleDateString(),
    };
    const updated = [entry, ...recentSlides.filter((s) => s.path !== path)].slice(0, 6);
    setRecentSlides(updated);
    try {
      localStorage.setItem("tissueai_recent_slides", JSON.stringify(updated));
    } catch {
      /* ignore */
    }
  };

  const handleQuickOpenSlide = async () => {
    try {
      const selected = await open({
        multiple: false,
        title: "Open Pathology Slide or Image",
        filters: [
          {
            name: "Pathology & Microscopy Images",
            extensions: ["png", "jpg", "jpeg", "tif", "tiff", "svs", "ndpi", "bmp", "webp"],
          },
        ],
      });
      if (!selected) return;
      const slidePath = Array.isArray(selected) ? selected[0] : selected;
      recordRecentSlide(slidePath);
      navigate("/detection", { state: { slidePath } });
    } catch (e) {
      console.error("Quick open slide error:", e);
    }
  };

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
        dir_path: projPath,
        image_count: proj.images ? proj.images.length : 0,
        last_opened: new Date().toLocaleDateString(),
      };
      const updated = [newRecent, ...recentProjects.filter((p) => p.id !== proj.id)].slice(0, 5);
      setRecentProjects(updated);
      localStorage.setItem("tissueai_recent_projects", JSON.stringify(updated));
    } catch (e) {
      console.error("Open project error:", e);
    }
  };

  const handleOpenRecentProject = async (recent: ProjectSummary) => {
    if (!recent.dir_path) {
      await handleOpenProject();
      return;
    }
    try {
      const proj: any = await invoke("project_open", { dirPath: recent.dir_path });
      setCurrentProject(proj);
      const refreshed: ProjectSummary = {
        ...recent,
        image_count: proj.images ? proj.images.length : recent.image_count,
        last_opened: new Date().toLocaleDateString(),
      };
      const updated = [refreshed, ...recentProjects.filter((p) => p.id !== recent.id)].slice(0, 5);
      setRecentProjects(updated);
      localStorage.setItem("tissueai_recent_projects", JSON.stringify(updated));
    } catch {
      await handleOpenProject();
    }
  };

  const handleCreateProject = () => {
    setNewProjName("");
    setNewProjDesc("Digital Pathology Investigation");
    setShowNewProjModal(true);
  };

  const confirmCreateProject = async () => {
    try {
      const selected = await open({ directory: true, multiple: false });
      if (!selected) return;
      const projPath = Array.isArray(selected) ? selected[0] : selected;
      const projName = newProjName.trim() || "Pathology Case";
      const proj: any = await invoke("project_create", {
        name: projName,
        dirPath: projPath,
        description: newProjDesc.trim() || "Digital Pathology Investigation",
      });
      setCurrentProject(proj);
      setShowNewProjModal(false);

      const newRecent: ProjectSummary = {
        id: proj.id,
        name: proj.name,
        description: proj.description,
        dir_path: projPath,
        image_count: proj.images?.length || 0,
        last_opened: new Date().toLocaleDateString(),
      };
      const updated = [newRecent, ...recentProjects.filter((p) => p.id !== proj.id)].slice(0, 5);
      setRecentProjects(updated);
      localStorage.setItem("tissueai_recent_projects", JSON.stringify(updated));
    } catch (e) {
      console.error("Create project error:", e);
    }
  };

  const handleAddImageToProject = async () => {
    if (!currentProject) return;
    try {
      const selected = await open({
        multiple: true,
        filters: [
          {
            name: "Pathology Slides",
            extensions: ["png", "jpg", "jpeg", "bmp", "tif", "tiff", "svs", "ndpi", "webp"],
          },
        ],
      });
      if (!selected) return;
      const paths = Array.isArray(selected) ? selected : [selected];
      let updatedProj = currentProject;
      for (const filePath of paths) {
        const fileName = filePath.split(/[/\\]/).pop() || filePath;
        const ext = fileName.split(".").pop()?.toLowerCase() || "png";
        updatedProj = await invoke("project_add_image", {
          image: {
            id: crypto.randomUUID(),
            file_path: filePath,
            file_name: fileName,
            format: ext.toUpperCase(),
            width: 0,
            height: 0,
            mpp_x: null,
            mpp_y: null,
            magnification: null,
            added_at: new Date().toISOString(),
          },
          datasetId: null,
        });
      }
      setCurrentProject(updatedProj);
    } catch (e) {
      console.error("Add image to project error:", e);
    }
  };

  const toolModules: ToolModule[] = [
    {
      title: "Agent Workspace & AI Chat",
      desc: "Unified pathology slide inspector, detection pipeline & multimodal AI chat",
      icon: <Bot size={20} />,
      iconBg: "bg-cyan-500/10 border-cyan-500/20",
      iconColor: "text-cyan-400",
      path: "/agent-workspace",
      badge: "AI Agent + Chat",
      category: "ai",
    },
    {
      title: "Cell Object Detection",
      desc: "Identify & count cell structures via YOLOX / ONNX",
      icon: <Microscope size={20} />,
      iconBg: "bg-blue-500/10 border-blue-500/20",
      iconColor: "text-blue-400",
      path: "/detection",
      badge: "ONNX / YOLOX",
      category: "ai",
    },
    {
      title: "Multi-Slide Batch Processing",
      desc: "Batch slide analysis with automated CSV exports",
      icon: <Layers size={20} />,
      iconBg: "bg-emerald-500/10 border-emerald-500/20",
      iconColor: "text-emerald-400",
      path: "/multi-slide",
      badge: "Batch",
      category: "quant",
    },
    {
      title: "Trainable Segmentation Engine",
      desc: "Train custom MLP models with annotations",
      icon: <Brain size={20} />,
      iconBg: "bg-cyan-500/10 border-cyan-500/20",
      iconColor: "text-cyan-400",
      path: "/trainable",
      badge: "MLP Engine",
      category: "ai",
    },
    {
      title: "Stain & Color Deconvolution",
      desc: "H&E, DAB stain separation & color spectral analysis",
      icon: <Palette size={20} />,
      iconBg: "bg-purple-500/10 border-purple-500/20",
      iconColor: "text-purple-400",
      path: "/color-analysis",
      badge: "K-Means",
      category: "quant",
    },
    {
      title: "Spatial Analysis & Registration",
      desc: "Colocalization (PCC/Manders), directionality & affine alignment",
      icon: <Compass size={20} />,
      iconBg: "bg-indigo-500/10 border-indigo-500/20",
      iconColor: "text-indigo-400",
      path: "/spatial-analysis",
      badge: "Coloc & Reg",
      category: "quant",
    },
    {
      title: "Morphometry & Research Reports",
      desc: "Skeleton branch graph, watershed & automated macro reporting",
      icon: <Network size={20} />,
      iconBg: "bg-teal-500/10 border-teal-500/20",
      iconColor: "text-teal-400",
      path: "/morphometry",
      badge: "Skeleton & Rep",
      category: "quant",
    },
    {
      title: "Photoshop Image Editor",
      desc: "Medical canvas editor with 27 interactive tools & layers",
      icon: <BrainCircuit size={20} />,
      iconBg: "bg-amber-500/10 border-amber-500/20",
      iconColor: "text-amber-400",
      path: "/editor",
      badge: "27 Tools",
      category: "studio",
    },
    {
      title: "3D Cell Structure Viewer",
      desc: "Interactive Three.js WebGL cellular renderer with section cut & µm ruler",
      icon: <Beaker size={20} />,
      iconBg: "bg-rose-500/10 border-rose-500/20",
      iconColor: "text-rose-400",
      path: "/three",
      badge: "WebGL 3D",
      category: "studio",
    },
    {
      title: "3D Anatomy Atelier",
      desc: "Interactive 3D organ atlas & histopathology hotspots",
      icon: <Heart size={20} />,
      iconBg: "bg-orange-500/10 border-orange-500/20",
      iconColor: "text-orange-400",
      path: "/anatomy",
      badge: "3D Atlas",
      category: "studio",
    },
  ];

  const visibleModules = useMemo(() => {
    if (moduleFilter === "all") return toolModules;
    return toolModules.filter((m) => m.category === moduleFilter);
  }, [moduleFilter]);

  return (
    <div className="h-full w-full overflow-y-auto flex flex-col p-5 gap-4 scrollbar-thin bg-[#080D18]">
      {/* 1. Header Banner */}
      <div className="relative rounded-xl p-4 overflow-hidden glass-card border border-white/[0.07] bg-[#101827] shrink-0">
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="p-3 rounded-xl bg-[#0B1220] border border-white/[0.07] shrink-0 shadow-sm">
              <Logo size={42} variant="icon" animated />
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
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#E8EEF8]">
                Histopathology Research & Diagnostic Suite
              </h1>
              <p className="text-xs max-w-2xl mt-0.5 text-[#8998AE]">
                Precision cellular intelligence, quantitative morphometry, whole slide analysis, and local neural network inferencing.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              onClick={handleCreateProject}
              className="btn-glass px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all"
            >
              <FolderPlus size={14} className="text-[#32D5E8]" />
              New Project
            </button>
            <button
              onClick={handleOpenProject}
              className="btn-glass px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all"
            >
              <FolderOpen size={14} className="text-[#20C997]" />
              Open Project
            </button>
            <button
              onClick={handleQuickOpenSlide}
              className="btn-glass px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all"
            >
              <ImageIcon size={14} className="text-[#A78BFA]" />
              Open Slide
            </button>
            <button
              onClick={() => navigate("/agent-workspace")}
              className="btn-primary px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-all"
            >
              <Bot size={15} />
              Agent & AI Chat
            </button>
          </div>
        </div>
      </div>

      {/* 2. Active Case Workspace & Recent Projects / Slides */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 shrink-0">
        {/* Active Project Status */}
        <div className="lg:col-span-2 glass-card p-4 flex flex-col justify-between border border-white/[0.07] rounded-xl bg-[#101827]">
          <div className="flex items-center justify-between pb-3 border-b border-white/[0.07]">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[#20C997] animate-pulse" />
              <span className="text-xs font-bold uppercase tracking-wider text-[#8998AE]">
                Active Case & Quick Slide
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono text-[#32D5E8] bg-[#32D5E8]/10 px-2 py-0.5 rounded-full border border-[#32D5E8]/20">
                {roiCount} ROI{roiCount !== 1 ? "s" : ""}
              </span>
              {currentProject ? (
                <span className="text-[11px] font-mono text-emerald-400 bg-emerald-500/10 px-2.5 py-0.5 rounded-full border border-emerald-500/20">
                  Loaded
                </span>
              ) : (
                <span className="text-[11px] font-mono text-[#607085]">
                  No active project
                </span>
              )}
            </div>
          </div>

          <div className="my-3">
            {currentProject ? (
              <div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-[#E8EEF8]">{currentProject.name}</h3>
                  <p className="text-xs mt-0.5 text-[#8998AE]">
                    {currentProject.description || "Digital pathology workspace"}
                  </p>
                  <div className="flex items-center gap-4 mt-2.5 text-xs text-[#8998AE]">
                    <div>Images: <strong className="font-mono text-[#E8EEF8]">{currentProject.images?.length || 0}</strong></div>
                    <div>Datasets: <strong className="font-mono text-[#E8EEF8]">{currentProject.datasets?.length || 0}</strong></div>
                    <div>ROIs: <strong className="font-mono text-[#32D5E8]">{roiCount}</strong></div>
                    <div>Runs: <strong className="font-mono text-[#E8EEF8]">{currentProject.analysis_runs?.length || 0}</strong></div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleAddImageToProject}
                    className="btn-glass text-xs px-3 py-1.5 flex items-center gap-1 text-emerald-400"
                  >
                    <FileUp size={12} /> Add Slide
                  </button>
                  <button
                    onClick={() => navigate("/morphometry")}
                    className="btn-glass text-xs px-3 py-1.5"
                  >
                    Morphometry
                  </button>
                  <button
                    onClick={() => navigate("/agent-workspace")}
                    className="btn-glass text-xs px-3 py-1.5 text-[#32D5E8]"
                  >
                    Open Workspace →
                  </button>
                </div>
              </div>
              {Array.isArray(currentProject.images) && currentProject.images.length > 0 && (
                <div className="mt-3 pt-2.5 border-t border-white/[0.06] flex flex-wrap gap-1.5">
                  {currentProject.images.slice(0, 6).map((img: { id: string; file_name: string; file_path: string }) => (
                    <button
                      key={img.id}
                      onClick={() => navigate("/detection", { state: { slidePath: img.file_path } })}
                      className="px-2 py-1 rounded-md text-[10px] bg-white/[0.03] hover:bg-[#32D5E8]/15 border border-white/[0.07] text-[#E8EEF8] truncate max-w-[180px]"
                      title={img.file_path}
                    >
                      {img.file_name}
                    </button>
                  ))}
                  {currentProject.images.length > 6 && (
                    <span className="text-[10px] text-[#8998AE] self-center">
                      +{currentProject.images.length - 6} more
                    </span>
                  )}
                </div>
              )}
              </div>
            ) : (
              <div className="py-1.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-white/[0.03] border border-white/[0.07] flex items-center justify-center text-[#8998AE]">
                    <FolderOpen size={20} />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-[#E8EEF8]">
                      Open a slide directly or bind files inside a case project
                    </div>
                    <div className="text-[11px] mt-0.5 text-[#8998AE]">
                      Projects organize slides, ROI layers, and reproducible morphometry exports.
                    </div>
                  </div>
                </div>
                <button
                  onClick={handleQuickOpenSlide}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#32D5E8]/12 border border-[#32D5E8]/30 text-[#32D5E8] hover:bg-[#32D5E8]/20 transition-colors shrink-0"
                >
                  Open Slide → Detection
                </button>
              </div>
            )}
          </div>

          <div className="pt-3 flex items-center justify-between text-xs border-t border-white/[0.07]">
            <div className="flex items-center gap-2 text-[#8998AE]">
              <Clock size={13} />
              <span>
                Queue Status:{" "}
                {activeJobsCount > 0 ? `${activeJobsCount} processing` : "Idle (0 tasks)"}
              </span>
            </div>
            <div className="flex items-center gap-4">
              <button
                onClick={() => navigate("/detection")}
                className="text-xs text-[#8998AE] hover:text-[#E8EEF8] font-medium"
              >
                Detection →
              </button>
              <button
                onClick={() => navigate("/multi-slide")}
                className="text-xs text-[#32D5E8] hover:underline flex items-center gap-1 font-medium"
              >
                <FileUp size={12} /> Import Slide Batch →
              </button>
            </div>
          </div>
        </div>

        {/* Recent Projects / Recent Slides Switcher */}
        <div className="glass-card p-4 flex flex-col justify-between border border-white/[0.07] rounded-xl bg-[#101827]">
          <div className="flex items-center justify-between pb-2.5 border-b border-white/[0.07]">
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#0B1220] border border-white/[0.06]">
              <button
                type="button"
                onClick={() => setRecentTab("projects")}
                className="px-2 py-0.5 rounded text-[11px] font-semibold transition-colors"
                style={{
                  background: recentTab === "projects" ? "var(--primary)" : "transparent",
                  color: recentTab === "projects" ? "#080D18" : "#8998AE",
                }}
              >
                Projects ({recentProjects.length})
              </button>
              <button
                type="button"
                onClick={() => setRecentTab("slides")}
                className="px-2 py-0.5 rounded text-[11px] font-semibold transition-colors"
                style={{
                  background: recentTab === "slides" ? "var(--primary)" : "transparent",
                  color: recentTab === "slides" ? "#080D18" : "#8998AE",
                }}
              >
                Slides ({recentSlides.length})
              </button>
            </div>
          </div>

          <div className="flex-1 my-2 overflow-y-auto space-y-1.5 max-h-[120px]">
            {recentTab === "projects" ? (
              recentProjects.length > 0 ? (
                recentProjects.map((p) => (
                  <div
                    key={p.id}
                    onClick={() => handleOpenRecentProject(p)}
                    className="p-2 rounded-lg bg-white/[0.02] hover:bg-white/[0.05] border border-white/[0.05] hover:border-white/[0.1] cursor-pointer transition-all flex items-center justify-between"
                  >
                    <div className="truncate">
                      <div className="text-xs font-semibold truncate text-[#E8EEF8]">{p.name}</div>
                      <div className="text-[10px] font-mono text-[#8998AE]">
                        {p.image_count} slides • {p.last_opened}
                      </div>
                    </div>
                    <ArrowUpRight size={13} className="shrink-0 text-[#8998AE]" />
                  </div>
                ))
              ) : (
                <div className="h-full flex items-center justify-center text-center text-xs py-3 text-[#607085]">
                  No recent projects yet
                </div>
              )
            ) : recentSlides.length > 0 ? (
              recentSlides.map((s) => (
                <div
                  key={s.path}
                  onClick={() => navigate("/detection", { state: { slidePath: s.path } })}
                  className="p-2 rounded-lg bg-white/[0.02] hover:bg-white/[0.05] border border-white/[0.05] hover:border-white/[0.1] cursor-pointer transition-all flex items-center justify-between"
                  title={s.path}
                >
                  <div className="truncate">
                    <div className="text-xs font-semibold truncate text-[#E8EEF8]">{s.name}</div>
                    <div className="text-[10px] font-mono text-[#8998AE]">Opened {s.openedAt}</div>
                  </div>
                  <ArrowUpRight size={13} className="shrink-0 text-[#32D5E8]" />
                </div>
              ))
            ) : (
              <div className="h-full flex items-center justify-center text-center text-xs py-3 text-[#607085]">
                No recent slides opened yet
              </div>
            )}
          </div>

          <div className="pt-2.5 flex items-center justify-center border-t border-white/[0.07]">
            <button
              onClick={recentTab === "projects" ? handleCreateProject : handleQuickOpenSlide}
              className="text-xs text-[#32D5E8] hover:underline font-semibold"
            >
              {recentTab === "projects" ? "+ Create New Project" : "+ Open Slide Image"}
            </button>
          </div>
        </div>
      </div>

      {/* 3. Real System Hardware Telemetry Row */}
      <div className="shrink-0">
        <div className="flex items-center gap-2 mb-2">
          <span className="text-[10px] font-bold tracking-widest uppercase text-[#607085]">
            Hardware Telemetry & Model Engine Status
          </span>
          <div className="flex-1 h-px bg-white/[0.05]" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          <div className="glass-card p-3.5 flex items-center border border-white/[0.07] rounded-xl bg-[#101827] min-w-0">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-8 h-8 rounded-lg bg-[#32D5E8]/10 border border-[#32D5E8]/20 flex items-center justify-center text-[#32D5E8] shrink-0">
                <Cpu size={16} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#8998AE]">
                  CPU Topology
                </div>
                <div className="text-[13px] font-bold font-mono mt-0.5 truncate text-[#E8EEF8]">
                  {sysMetrics.cpuCores}
                </div>
              </div>
            </div>
          </div>

          <div className="glass-card p-3.5 flex items-center border border-white/[0.07] rounded-xl bg-[#101827] min-w-0">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-8 h-8 rounded-lg bg-[#20C997]/10 border border-[#20C997]/20 flex items-center justify-center text-[#20C997] shrink-0">
                <HardDrive size={16} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#8998AE]">
                  System RAM
                </div>
                <div className="text-[13px] font-bold font-mono mt-0.5 truncate text-[#E8EEF8]">
                  {sysMetrics.ramUsedGb !== "--"
                    ? `${sysMetrics.ramUsedGb} / ${sysMetrics.ramTotalGb} GB`
                    : "Available"}
                </div>
              </div>
            </div>
          </div>

          <div className="glass-card p-3.5 flex items-center border border-white/[0.07] rounded-xl bg-[#101827] min-w-0">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-8 h-8 rounded-lg bg-[#A78BFA]/10 border border-[#A78BFA]/20 flex items-center justify-center text-[#A78BFA] shrink-0">
                <Activity size={16} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#8998AE]">
                  GPU Acceleration
                </div>
                <div
                  className="text-[13px] font-bold font-mono mt-0.5 truncate text-[#E8EEF8]"
                  title={
                    sysMetrics.gpuCount > 0
                      ? `${sysMetrics.gpuCount}x ${sysMetrics.gpuName}`
                      : sysMetrics.gpuName
                  }
                >
                  {sysMetrics.gpuCount > 0
                    ? `${sysMetrics.gpuCount}x ${sysMetrics.gpuName}`
                    : sysMetrics.gpuName}
                </div>
              </div>
            </div>
          </div>

          <div
            onClick={() => navigate("/llm")}
            className="glass-card p-3.5 flex items-center border border-white/[0.07] hover:border-[#32D5E8]/35 cursor-pointer rounded-xl bg-[#101827] min-w-0 transition-colors"
            title="Open Model & MCP Manager"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-8 h-8 rounded-lg bg-[#F5B942]/10 border border-[#F5B942]/20 flex items-center justify-center text-[#F5B942] shrink-0">
                <Zap size={16} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#8998AE]">
                  Model Engine
                </div>
                <div className="text-[13px] font-bold font-mono mt-0.5 truncate">
                  {sysMetrics.modelsLoaded > 0 ? (
                    <span className="text-[#20C997]">
                      {sysMetrics.modelsLoaded} Running • {sysMetrics.modelsTotal} ONNX
                    </span>
                  ) : (
                    <span className="text-[#E8EEF8]">
                      Standby • {sysMetrics.modelsTotal} ONNX
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 4. Filterable Analysis Modules */}
      <div className="flex-1 flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3 shrink-0">
          <div className="flex items-center gap-2 flex-1 min-w-[200px]">
            <span className="text-[10px] font-bold tracking-widest uppercase text-[#607085] shrink-0">
              Histopathology & Analysis Modules
            </span>
            <div className="flex-1 h-px bg-white/[0.05]" />
          </div>

          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#101827] border border-white/[0.07] shrink-0">
            {(
              [
                { id: "all", label: `All (${toolModules.length})` },
                { id: "ai", label: "AI & Agent" },
                { id: "quant", label: "Quantitative" },
                { id: "studio", label: "3D & Studio" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setModuleFilter(f.id)}
                className="px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors"
                style={{
                  background: moduleFilter === f.id ? "var(--primary)" : "transparent",
                  color: moduleFilter === f.id ? "#080D18" : "#8998AE",
                }}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 pb-4">
          {visibleModules.map((tool) => (
            <div
              key={tool.path}
              onClick={() => navigate(tool.path)}
              className="glass-card p-4 cursor-pointer group flex flex-col justify-between border border-white/[0.07] hover:border-white/[0.15] transition-all rounded-xl bg-[#101827]"
            >
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div
                    className={`w-9 h-9 rounded-lg ${tool.iconBg} border flex items-center justify-center ${tool.iconColor}`}
                  >
                    {tool.icon}
                  </div>
                  <ArrowUpRight
                    size={16}
                    className="text-[#8998AE] group-hover:text-[#32D5E8] transition-colors"
                  />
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
      {showNewProjModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="glass-card-static w-full max-w-md rounded-2xl p-5 border border-white/10 bg-[#101827] space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-[#E8EEF8]">
              <FolderPlus size={16} className="text-[#32D5E8]" /> Create New Pathology Case
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-[11px] font-medium text-[#8998AE] block mb-1">
                  Case / Project Name
                </label>
                <input
                  type="text"
                  value={newProjName}
                  onChange={(e) => setNewProjName(e.target.value)}
                  placeholder="e.g. Purkinje Cell Morphology — Case 04"
                  className="glass-input w-full text-xs"
                  autoFocus
                />
              </div>
              <div>
                <label className="text-[11px] font-medium text-[#8998AE] block mb-1">
                  Description
                </label>
                <input
                  type="text"
                  value={newProjDesc}
                  onChange={(e) => setNewProjDesc(e.target.value)}
                  className="glass-input w-full text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowNewProjModal(false)}
                className="btn-glass text-xs px-3 py-1.5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmCreateProject}
                className="btn-accent text-xs px-3.5 py-1.5 font-semibold"
              >
                Choose Folder & Create
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
