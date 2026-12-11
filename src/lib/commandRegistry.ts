export type CommandCategory =
  | "Workspaces"
  | "Slide Workbench"
  | "AI & Models"
  | "Tools & Actions"
  | "System";

export interface AppCommand {
  id: string;
  label: string;
  description: string;
  category: CommandCategory;
  keywords: string[];
  shortcut?: string;
  route?: string;
  actionId?:
    | "open-roi-manager"
    | "toggle-jobs-drawer"
    | "save-project";
}

export const APP_COMMANDS: AppCommand[] = [
  // Workspaces
  {
    id: "nav-home",
    label: "Overview & Projects",
    description: "Home dashboard, hardware telemetry & recent projects",
    category: "Workspaces",
    keywords: ["home", "dashboard", "projects", "overview"],
    route: "/",
  },
  {
    id: "nav-worklist",
    label: "Pathologist Worklist",
    description: "Clinical case worklist, specimens, slides & synoptic reports",
    category: "Workspaces",
    keywords: ["clinical", "cases", "worklist", "pathology"],
    route: "/worklist",
  },
  {
    id: "nav-workbench",
    label: "Slide Workbench",
    description: "Unified slide analysis environment with shared context & tools",
    category: "Workspaces",
    keywords: ["slide", "workbench", "viewer", "analysis", "lab"],
    route: "/workbench",
  },
  {
    id: "nav-multislide",
    label: "Batch Processing (Multi-Slide)",
    description: "Batch slide execution, queue monitoring & CSV exports",
    category: "Workspaces",
    keywords: ["batch", "multi-slide", "folder", "csv"],
    route: "/multi-slide",
  },
  {
    id: "nav-three",
    label: "3D Cellular Studio",
    description: "WebGL cellular models, gizmos, section cut & µm ruler",
    category: "Workspaces",
    keywords: ["3d", "three", "cellular", "webgl", "glb"],
    route: "/three",
  },
  {
    id: "nav-anatomy",
    label: "Anatomy 3D Atlas",
    description: "Interactive 3D anatomical organs, hotspots & pathology profiles",
    category: "Workspaces",
    keywords: ["anatomy", "atlas", "organs", "learning"],
    route: "/anatomy",
  },
  {
    id: "nav-knowledge",
    label: "Reference & Knowledge Library",
    description: "WHO/IARC, CAP, ICCR, DICOM, FHIR & local SOP registry",
    category: "Workspaces",
    keywords: ["knowledge", "library", "sop", "who", "cap", "fhir"],
    route: "/knowledge",
  },

  // Slide Workbench Tools
  {
    id: "tool-detection",
    label: "Workbench: Cell & Object Detection",
    description: "ONNX / YOLOX / Exemplar detection with tiling & ROI export",
    category: "Slide Workbench",
    keywords: ["detection", "onnx", "yolox", "exemplar", "cells"],
    route: "/workbench?tool=detection",
  },
  {
    id: "tool-visual-intelligence",
    label: "Workbench: Visual Intelligence (DINOv3)",
    description: "Zero-shot similarity search, region discovery & feature explorer",
    category: "Slide Workbench",
    keywords: ["dinov3", "visual", "similarity", "pca", "zero-shot"],
    route: "/workbench?tool=visual-intelligence",
  },
  {
    id: "tool-segmentation",
    label: "Workbench: Tissue Segmentation & Calibration",
    description: "Thresholding, smart seeds, StarDist, µm/px calibration & grid",
    category: "Slide Workbench",
    keywords: ["segmentation", "stardist", "threshold", "calibration", "mask"],
    route: "/workbench?tool=segmentation",
  },
  {
    id: "tool-color-analysis",
    label: "Workbench: Stain & Color Deconvolution",
    description: "H&E / DAB separation, clustering, IHC scoring & heatmaps",
    category: "Slide Workbench",
    keywords: ["color", "stain", "deconvolution", "dab", "ihc", "heatmap"],
    route: "/workbench?tool=color-analysis",
  },
  {
    id: "tool-editor",
    label: "Workbench: Medical Image Editor",
    description: "27 interactive canvas, brush, filter & scale bar tools",
    category: "Slide Workbench",
    keywords: ["editor", "canvas", "brush", "filter", "scale bar"],
    route: "/workbench?tool=editor",
  },
  {
    id: "tool-spatial-analysis",
    label: "Workbench: Spatial Analysis & Registration",
    description: "Colocalization (PCC/Manders), directionality & image alignment",
    category: "Slide Workbench",
    keywords: ["spatial", "colocalization", "registration", "alignment"],
    route: "/workbench?tool=spatial-analysis",
  },
  {
    id: "tool-morphometry",
    label: "Workbench: Morphometry & Workflow",
    description: "Branch skeleton graphs, watershed, histology & synoptic reports",
    category: "Slide Workbench",
    keywords: ["morphometry", "skeleton", "watershed", "workflow", "macenko"],
    route: "/workbench?tool=morphometry",
  },

  // AI & Models
  {
    id: "ai-apps",
    label: "AI Application Registry",
    description: "Installed pathology ONNX models, catalog installer & roadmap",
    category: "AI & Models",
    keywords: ["ai", "apps", "onnx", "registry", "catalog"],
    route: "/ai-apps",
  },
  {
    id: "ai-trainable",
    label: "Model Training & Classifier",
    description: "Annotate datasets, train RF/SSD/YOLOX/Ultralytics & evaluate",
    category: "AI & Models",
    keywords: ["trainable", "train", "dataset", "labelme", "yolox"],
    route: "/trainable",
  },
  {
    id: "ai-copilot",
    label: "AI Copilot & WSI Chat",
    description: "Unified WSI slide inspector + multimodal AI assistant",
    category: "AI & Models",
    keywords: ["copilot", "agent", "chat", "wsi", "assistant"],
    route: "/agent-workspace",
  },
  {
    id: "llm-remote",
    label: "Cloud API Providers",
    description: "OpenAI, Gemini, Anthropic, Groq keys & connectivity tests",
    category: "AI & Models",
    keywords: ["cloud", "api", "openai", "gemini", "anthropic"],
    route: "/llm?tab=remote",
  },
  {
    id: "llm-installed",
    label: "Local GGUF Models",
    description: "Manage downloaded GGUF weights & VRAM fit",
    category: "AI & Models",
    keywords: ["gguf", "local", "models", "vram"],
    route: "/llm?tab=installed",
  },
  {
    id: "llm-browse",
    label: "Browse HuggingFace Hub",
    description: "Search & download GGUF models",
    category: "AI & Models",
    keywords: ["huggingface", "download", "browse"],
    route: "/llm?tab=browse",
  },
  {
    id: "llm-onnx",
    label: "Pathology ONNX Models",
    description: "Inspect .onnx weights, classes & CPU/DirectML EP",
    category: "AI & Models",
    keywords: ["onnx", "weights", "pathology"],
    route: "/llm?tab=pathology",
  },
  {
    id: "llm-mcp",
    label: "MCP Servers",
    description: "Model Context Protocol integrations & JSON import",
    category: "AI & Models",
    keywords: ["mcp", "servers", "tools"],
    route: "/llm?tab=mcp",
  },
  {
    id: "llm-engine",
    label: "Local llama.cpp Engine",
    description: "Configure GPU offload, context & sampling",
    category: "AI & Models",
    keywords: ["llama", "engine", "gpu", "runtime"],
    route: "/llm?tab=local",
  },
  {
    id: "llm-monitoring",
    label: "LAN & Usage Monitoring",
    description: "Web server users, sessions, tokens & CPU telemetry",
    category: "AI & Models",
    keywords: ["monitoring", "lan", "tokens", "usage"],
    route: "/llm/monitoring",
  },
  {
    id: "llm-runtime-settings",
    label: "Open WebUI & Python Runtime",
    description: "Manage embedded Python & WebUI server",
    category: "AI & Models",
    keywords: ["python", "webui", "runtime"],
    route: "/llm/settings",
  },

  // Tools & Actions
  {
    id: "action-roi-manager",
    label: "Open Shared ROI Manager",
    description: "Boolean ops, undo/redo, calibrated measure & GeoJSON/CSV/OME-XML export",
    category: "Tools & Actions",
    keywords: ["roi", "manager", "geojson", "boolean", "measure"],
    shortcut: "Ctrl+Shift+R",
    actionId: "open-roi-manager",
  },
  {
    id: "action-jobs-drawer",
    label: "Toggle Background Jobs & Activity",
    description: "Inspect queued, running, completed and failed backend jobs",
    category: "Tools & Actions",
    keywords: ["jobs", "queue", "activity", "progress", "cancel"],
    actionId: "toggle-jobs-drawer",
  },
  {
    id: "action-save-project",
    label: "Save Active Project",
    description: "Persist current project state to disk",
    category: "Tools & Actions",
    keywords: ["save", "project"],
    shortcut: "Ctrl+S",
    actionId: "save-project",
  },

  // System
  {
    id: "sys-settings",
    label: "Workstation Settings",
    description: "Theme, inference defaults, calibration & system diagnostics",
    category: "System",
    keywords: ["settings", "preferences", "diagnostics", "theme"],
    route: "/settings",
  },
  {
    id: "sys-help",
    label: "Help & Keyboard Shortcuts",
    description: "Bilingual guide, workflow reference & shortcuts",
    category: "System",
    keywords: ["help", "docs", "shortcuts"],
    route: "/help",
  },
  {
    id: "sys-about",
    label: "About TissueAI",
    description: "Version, licenses, tech stack & updater",
    category: "System",
    keywords: ["about", "version", "licenses", "update"],
    route: "/about",
  },
];
