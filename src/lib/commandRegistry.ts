import type { NavigateFunction } from "react-router-dom";
import { useWorkbenchContextStore } from "../stores/workbench-context-store";

export type CommandCategory =
  | "Workspaces"
  | "Slide Workbench"
  | "AI & Models"
  | "Tools & Actions"
  | "System";

export type CommandKind = "navigation" | "action";

export interface ShortcutBinding {
  key: string;
  ctrlOrMeta?: boolean;
  shift?: boolean;
  alt?: boolean;
  excludePathPrefixes?: string[];
}

export interface CommandExecutionContext {
  pathname: string;
  hasActiveImage: boolean;
}

export interface CommandRuntime {
  navigate: NavigateFunction;
  context: CommandExecutionContext;
}

export type CommandActionId =
  | "open-roi-manager"
  | "toggle-jobs-drawer"
  | "save-project"
  | "toggle-command-palette";

export interface AppCommand {
  id: string;
  label: string;
  description: string;
  category: CommandCategory;
  kind: CommandKind;
  keywords: string[];
  shortcut?: string;
  shortcutBinding?: ShortcutBinding;
  route?: string;
  actionId?: CommandActionId;
  isEnabled?: (ctx: CommandExecutionContext) => boolean;
}

export const APP_COMMANDS: AppCommand[] = [
  // Workspaces
  {
    id: "nav-home",
    label: "Overview & Projects",
    description: "Home dashboard, hardware telemetry & recent projects",
    category: "Workspaces",
    kind: "navigation",
    keywords: ["home", "dashboard", "projects", "overview"],
    route: "/",
  },
  {
    id: "nav-worklist",
    label: "Pathologist Worklist",
    description: "Clinical case worklist, specimens, slides & synoptic reports",
    category: "Workspaces",
    kind: "navigation",
    keywords: ["clinical", "cases", "worklist", "pathology"],
    route: "/worklist",
  },
  {
    id: "nav-workbench",
    label: "Slide Workbench",
    description: "Unified slide analysis environment with shared context & tools",
    category: "Workspaces",
    kind: "navigation",
    keywords: ["slide", "workbench", "viewer", "analysis", "lab"],
    route: "/workbench",
  },
  {
    id: "nav-multislide",
    label: "Batch Processing (Multi-Slide)",
    description: "Batch slide execution, queue monitoring & CSV exports",
    category: "Workspaces",
    kind: "navigation",
    keywords: ["batch", "multi-slide", "folder", "csv"],
    route: "/multi-slide",
  },
  {
    id: "nav-three",
    label: "3D Cellular Studio",
    description: "WebGL cellular models, gizmos, section cut & µm ruler",
    category: "Workspaces",
    kind: "navigation",
    keywords: ["3d", "three", "cellular", "webgl", "glb"],
    route: "/three",
  },
  {
    id: "nav-anatomy",
    label: "Anatomy 3D Atlas",
    description: "Interactive 3D anatomical organs, hotspots & pathology profiles",
    category: "Workspaces",
    kind: "navigation",
    keywords: ["anatomy", "atlas", "organs", "learning"],
    route: "/anatomy",
  },
  {
    id: "nav-knowledge",
    label: "Reference & Knowledge Library",
    description: "WHO/IARC, CAP, ICCR, DICOM, FHIR & local SOP registry",
    category: "Workspaces",
    kind: "navigation",
    keywords: ["knowledge", "library", "sop", "who", "cap", "fhir"],
    route: "/knowledge",
  },

  // Slide Workbench Tools
  {
    id: "tool-detection",
    label: "Workbench: Cell & Object Detection",
    description: "ONNX / YOLOX / Exemplar detection with tiling & ROI export",
    category: "Slide Workbench",
    kind: "navigation",
    keywords: ["detection", "onnx", "yolox", "exemplar", "cells"],
    route: "/workbench?tool=detection",
  },
  {
    id: "tool-visual-intelligence",
    label: "Workbench: Visual Intelligence (DINOv3)",
    description: "Zero-shot similarity search, region discovery & PCA explorer",
    category: "Slide Workbench",
    kind: "navigation",
    keywords: ["dinov3", "visual", "similarity", "pca", "zero-shot"],
    route: "/workbench?tool=visual-intelligence",
  },
  {
    id: "tool-segmentation",
    label: "Workbench: Tissue Segmentation & Calibration",
    description: "Thresholding, smart seeds, StarDist, µm/px calibration & grid",
    category: "Slide Workbench",
    kind: "navigation",
    keywords: ["segmentation", "stardist", "threshold", "calibration", "mask"],
    route: "/workbench?tool=segmentation",
  },
  {
    id: "tool-color-analysis",
    label: "Workbench: Stain & Color Deconvolution",
    description: "H&E / DAB separation, clustering, IHC scoring & heatmaps",
    category: "Slide Workbench",
    kind: "navigation",
    keywords: ["color", "stain", "deconvolution", "dab", "ihc", "heatmap"],
    route: "/workbench?tool=color-analysis",
  },
  {
    id: "tool-editor",
    label: "Workbench: Medical Image Editor",
    description: "27 interactive canvas, brush, filter & scale bar tools",
    category: "Slide Workbench",
    kind: "navigation",
    keywords: ["editor", "canvas", "brush", "filter", "scale bar"],
    route: "/workbench?tool=editor",
  },
  {
    id: "tool-spatial-analysis",
    label: "Workbench: Spatial Analysis & Registration",
    description: "Colocalization (PCC/Manders), directionality & image alignment",
    category: "Slide Workbench",
    kind: "navigation",
    keywords: ["spatial", "colocalization", "registration", "alignment"],
    route: "/workbench?tool=spatial-analysis",
  },
  {
    id: "tool-morphometry",
    label: "Workbench: Morphometry & Workflow",
    description: "Branch skeleton graphs, watershed, histology & synoptic reports",
    category: "Slide Workbench",
    kind: "navigation",
    keywords: ["morphometry", "skeleton", "watershed", "workflow", "macenko"],
    route: "/workbench?tool=morphometry",
  },

  // AI & Models
  {
    id: "ai-apps",
    label: "AI Application Registry",
    description: "Installed pathology ONNX models, catalog installer & roadmap",
    category: "AI & Models",
    kind: "navigation",
    keywords: ["ai", "apps", "onnx", "registry", "catalog"],
    route: "/ai-apps",
  },
  {
    id: "ai-trainable",
    label: "Model Training & Classifier",
    description: "Annotate datasets, train RF/SSD/YOLOX/Ultralytics & evaluate",
    category: "AI & Models",
    kind: "navigation",
    keywords: ["trainable", "train", "dataset", "labelme", "yolox"],
    route: "/trainable",
  },
  {
    id: "ai-copilot",
    label: "AI Copilot & WSI Chat",
    description: "Unified WSI slide inspector + multimodal AI assistant",
    category: "AI & Models",
    kind: "navigation",
    keywords: ["copilot", "agent", "chat", "wsi", "assistant"],
    route: "/agent-workspace",
  },
  {
    id: "llm-remote",
    label: "Cloud API Providers",
    description: "OpenAI, Gemini, Anthropic, Groq keys & connectivity tests",
    category: "AI & Models",
    kind: "navigation",
    keywords: ["cloud", "api", "openai", "gemini", "anthropic"],
    route: "/llm?tab=remote",
  },
  {
    id: "llm-installed",
    label: "Local GGUF Models",
    description: "Manage downloaded GGUF weights & VRAM fit",
    category: "AI & Models",
    kind: "navigation",
    keywords: ["gguf", "local", "models", "vram"],
    route: "/llm?tab=installed",
  },
  {
    id: "llm-browse",
    label: "Browse HuggingFace Hub",
    description: "Search & download GGUF models",
    category: "AI & Models",
    kind: "navigation",
    keywords: ["huggingface", "download", "browse"],
    route: "/llm?tab=browse",
  },
  {
    id: "llm-onnx",
    label: "Pathology ONNX Models",
    description: "Inspect .onnx weights, classes & CPU/DirectML EP",
    category: "AI & Models",
    kind: "navigation",
    keywords: ["onnx", "weights", "pathology"],
    route: "/llm?tab=pathology",
  },
  {
    id: "llm-mcp",
    label: "MCP Servers",
    description: "Model Context Protocol integrations & JSON import",
    category: "AI & Models",
    kind: "navigation",
    keywords: ["mcp", "servers", "tools"],
    route: "/llm?tab=mcp",
  },
  {
    id: "llm-engine",
    label: "Local llama.cpp Engine",
    description: "Configure GPU offload, context & sampling",
    category: "AI & Models",
    kind: "navigation",
    keywords: ["llama", "engine", "gpu", "runtime"],
    route: "/llm?tab=local",
  },
  {
    id: "llm-monitoring",
    label: "LAN & Usage Monitoring",
    description: "Web server users, sessions, tokens & CPU telemetry",
    category: "AI & Models",
    kind: "navigation",
    keywords: ["monitoring", "lan", "tokens", "usage"],
    route: "/llm/monitoring",
  },
  {
    id: "llm-runtime-settings",
    label: "Open WebUI & Python Runtime",
    description: "Manage embedded Python & WebUI server",
    category: "AI & Models",
    kind: "navigation",
    keywords: ["python", "webui", "runtime"],
    route: "/llm/settings",
  },

  // Tools & Actions
  {
    id: "action-command-palette",
    label: "Toggle Command Palette",
    description: "Open or close global quick command palette",
    category: "Tools & Actions",
    kind: "action",
    keywords: ["palette", "search", "jump", "command"],
    shortcut: "Ctrl+P",
    shortcutBinding: { key: "p", ctrlOrMeta: true },
    actionId: "toggle-command-palette",
  },
  {
    id: "action-command-palette-k",
    label: "Quick Search Commands",
    description: "Open command palette outside AI Copilot chat",
    category: "Tools & Actions",
    kind: "action",
    keywords: ["search", "palette"],
    shortcut: "Ctrl+K",
    shortcutBinding: {
      key: "k",
      ctrlOrMeta: true,
      excludePathPrefixes: ["/agent-workspace"],
    },
    actionId: "toggle-command-palette",
  },
  {
    id: "action-roi-manager",
    label: "Open Shared ROI Manager",
    description: "Boolean ops, undo/redo, calibrated measure & GeoJSON/CSV/OME-XML export",
    category: "Tools & Actions",
    kind: "action",
    keywords: ["roi", "manager", "geojson", "boolean", "measure"],
    shortcut: "Ctrl+Shift+R",
    shortcutBinding: { key: "r", ctrlOrMeta: true, shift: true },
    actionId: "open-roi-manager",
  },
  {
    id: "action-jobs-drawer",
    label: "Toggle Background Jobs & Activity",
    description: "Inspect queued, running, completed and failed backend jobs",
    category: "Tools & Actions",
    kind: "action",
    keywords: ["jobs", "queue", "activity", "progress", "cancel"],
    shortcut: "Ctrl+Shift+J",
    shortcutBinding: { key: "j", ctrlOrMeta: true, shift: true },
    actionId: "toggle-jobs-drawer",
  },
  {
    id: "action-save-project",
    label: "Save Active Project",
    description: "Persist current project state to disk",
    category: "Tools & Actions",
    kind: "action",
    keywords: ["save", "project"],
    shortcut: "Ctrl+S",
    shortcutBinding: { key: "s", ctrlOrMeta: true },
    actionId: "save-project",
  },

  // System
  {
    id: "sys-settings",
    label: "Workstation Settings",
    description: "Theme, inference defaults, calibration & system diagnostics",
    category: "System",
    kind: "navigation",
    keywords: ["settings", "preferences", "diagnostics", "theme"],
    route: "/settings",
  },
  {
    id: "sys-help",
    label: "Help & Keyboard Shortcuts",
    description: "Bilingual guide, workflow reference & shortcuts",
    category: "System",
    kind: "navigation",
    keywords: ["help", "docs", "shortcuts"],
    route: "/help",
  },
  {
    id: "sys-about",
    label: "About TissueAI",
    description: "Version, licenses, tech stack & updater",
    category: "System",
    kind: "navigation",
    keywords: ["about", "version", "licenses", "update"],
    route: "/about",
  },
];

export function matchCommandShortcut(
  e: KeyboardEvent,
  cmd: AppCommand,
  pathname: string
): boolean {
  const b = cmd.shortcutBinding;
  if (!b) return false;
  if (b.excludePathPrefixes?.some((p) => pathname.startsWith(p))) {
    return false;
  }
  const mod = e.ctrlKey || e.metaKey;
  if (Boolean(b.ctrlOrMeta) !== mod) return false;
  if (Boolean(b.shift) !== e.shiftKey) return false;
  if (Boolean(b.alt) !== e.altKey) return false;
  return e.key.toLowerCase() === b.key.toLowerCase();
}

export function findShortcutConflicts(
  commands: AppCommand[] = APP_COMMANDS
): Array<{ signature: string; commandIds: string[] }> {
  const map = new Map<string, string[]>();
  for (const cmd of commands) {
    if (!cmd.shortcutBinding) continue;
    const b = cmd.shortcutBinding;
    const sig = `${b.ctrlOrMeta ? "mod+" : ""}${b.shift ? "shift+" : ""}${b.alt ? "alt+" : ""}${b.key.toLowerCase()}`;
    const list = map.get(sig) ?? [];
    list.push(cmd.id);
    map.set(sig, list);
  }
  const conflicts: Array<{ signature: string; commandIds: string[] }> = [];
  for (const [signature, commandIds] of map.entries()) {
    if (commandIds.length > 1) {
      conflicts.push({ signature, commandIds });
    }
  }
  return conflicts;
}

export function executeCommand(
  cmd: AppCommand,
  runtime: CommandRuntime
): { ok: boolean; error?: string } {
  try {
    if (cmd.isEnabled && !cmd.isEnabled(runtime.context)) {
      return { ok: false, error: `Command '${cmd.id}' is disabled in current context` };
    }
    const wb = useWorkbenchContextStore.getState();
    if (cmd.actionId === "open-roi-manager") {
      wb.setRoiManagerOpen(!wb.roiManagerOpen);
      return { ok: true };
    }
    if (cmd.actionId === "toggle-jobs-drawer") {
      wb.setJobsDrawerOpen(!wb.jobsDrawerOpen);
      return { ok: true };
    }
    if (cmd.actionId === "toggle-command-palette") {
      wb.setCommandPaletteOpen(!wb.commandPaletteOpen);
      return { ok: true };
    }
    if (cmd.actionId === "save-project") {
      window.dispatchEvent(new CustomEvent("app:save-shortcut"));
      return { ok: true };
    }
    if (cmd.route) {
      runtime.navigate(cmd.route);
      return { ok: true };
    }
    return { ok: false, error: `Command '${cmd.id}' has no route or actionId` };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}
