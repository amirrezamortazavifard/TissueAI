import { useState, useEffect, useRef, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { useParams } from "react-router-dom";
import {
  Microscope,
  FolderOpen,
  Bot,
  Cpu,
  Play,
  Settings,
  Download,
  Target,
  Activity,
  X,
  Columns2,
  MessageSquare,
  Sparkles,
  FileCode2,
} from "lucide-react";
import { SidebarProvider } from "@/components/ui/sidebar";
import { useNotification } from "../../../contexts/NotificationContext";
import { useAppSettings } from "../../../hooks/useAppSettings";
import { defaultExportPath } from "../../../lib/exportPath";
import { useAgentWorkspace } from "@/hooks/useAgentWorkspace";
import { getSessionValue, setSessionValue } from "../../../lib/workspaceSession";
import { useWorkspaceChatBridge } from "@/hooks/useWorkspaceChatBridge";
import { useThreads } from "@/hooks/useThreads";
import { useMessages } from "@/hooks/useMessages";
import {
  useChatAttachments,
  NEW_THREAD_ATTACHMENT_KEY,
} from "@/hooks/useChatAttachments";
import { createImageAttachment } from "@/types/attachment";
import { usePrompt } from "@/hooks/usePrompt";
import { useWelcomePrompt } from "@/stores/welcome-prompt-store";
import { useCaseContextStore } from "@/stores/case-context-store";
import type { PathologyCase } from "@/types/pathology";
import ThreadDetail from "@/pages/llm/ThreadDetail";

import {
  AdvancedDetectionResult,
  BoundingBox,
  DetectionImageInfo,
  DetectionInfo,
  FolderImage,
  LastRunSummary,
  RefilterResult,
  SystemMetrics,
  boxCenterToTopLeft,
} from "./types";

import WsiViewer, { WsiViewerHandle } from "./WsiViewer";
import DetectionObjectsTable from "./DetectionObjectsTable";
import FolderScannerModal from "./FolderScannerModal";
import AnalysisDashboard from "./AnalysisDashboard";
import WorkspaceChatSidebar from "./WorkspaceChatSidebar";
import { buildAgentWorkspaceHtmlReport } from "./agentWorkspaceHtmlReport";

import "../../../styles/agent-workspace.css";

const SUPPORTED_EXTS = ["jpg", "jpeg", "png", "bmp", "tif", "tiff", "svs", "ndpi", "mrxs", "webp"];
type WorkspaceViewMode = "split" | "chat" | "slide";

function toDetectionInfoList(boxes: BoundingBox[]): DetectionInfo[] {
  return [...boxes]
    .sort((a, b) => b.confidence - a.confidence)
    .map((det, idx) => ({
      index: idx + 1,
      label: det.class_name,
      confidence: det.confidence,
      original_box: det,
    }));
}

async function generateRoiThumbnails(
  previewDataUrl: string,
  imageW: number,
  imageH: number,
  detections: DetectionInfo[]
): Promise<Map<number, string>> {
  const result = new Map<number, string>();
  if (!previewDataUrl || detections.length === 0 || imageW <= 0 || imageH <= 0) return result;

  const img = await new Promise<HTMLImageElement | null>((resolve) => {
    const el = new window.Image();
    el.onload = () => resolve(el);
    el.onerror = () => resolve(null);
    el.src = previewDataUrl;
  });
  if (!img) return result;

  const sxFactor = img.naturalWidth / imageW;
  const syFactor = img.naturalHeight / imageH;
  const canvas = document.createElement("canvas");
  canvas.width = 72;
  canvas.height = 72;
  const ctx = canvas.getContext("2d");
  if (!ctx) return result;

  for (const det of detections.slice(0, 80)) {
    const tl = boxCenterToTopLeft(det.original_box);
    const pad = Math.max(8, Math.round(Math.max(tl.width, tl.height) * 0.25));
    const sx = Math.max(0, (tl.x - pad) * sxFactor);
    const sy = Math.max(0, (tl.y - pad) * syFactor);
    const sw = Math.min(img.naturalWidth - sx, Math.max(12, (tl.width + pad * 2) * sxFactor));
    const sh = Math.min(img.naturalHeight - sy, Math.max(12, (tl.height + pad * 2) * syFactor));
    ctx.clearRect(0, 0, 72, 72);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, 72, 72);
    result.set(det.index, canvas.toDataURL("image/jpeg", 0.8));
  }
  return result;
}

function dataUrlToAttachmentPayload(dataUrl: string): {
  base64: string;
  mimeType: string;
  size: number;
} {
  const match = dataUrl.match(/^data:([^;]+);base64,(.*)$/);
  const mimeType = match?.[1] || "image/jpeg";
  const base64 = match?.[2] || "";
  const size = Math.round((base64.length * 3) / 4);
  return { base64, mimeType, size };
}

interface AgentWorkspaceSessionState {
  selectedImage: string | null;
  folderImages: FolderImage[];
  selectedModel: string;
  modelsDir: string;
  hasRunAnalysis: boolean;
  detections: DetectionInfo[];
  lastRun: LastRunSummary | null;
  tiledEnabled: boolean;
  tileSize: number;
  tileOverlap: number;
  selectedDetection: number | null;
  focusMode: boolean;
  focusTarget: BoundingBox | null;
  hiddenClasses: number[];
  confidenceThreshold: number;
  nmsThreshold: number;
  viewMode: WorkspaceViewMode;
  threadsDrawerOpen: boolean;
  chatWidth: number;
}

export default function AgentWorkspaceMain() {
  const { threadId } = useParams<{ threadId?: string }>();
  const notif = useNotification();
  const { settings } = useAppSettings();
  const workspaceFolder = useAgentWorkspace((s) => s.folder);
  const setWorkspaceFolder = useAgentWorkspace((s) => s.setFolder);
  const setActiveSlideContext = useWorkspaceChatBridge((s) => s.setActiveSlideContext);
  const initialSession = useRef(
    getSessionValue<Partial<AgentWorkspaceSessionState>>("tab:agent_workspace", {})
  ).current;

  const viewerRef = useRef<WsiViewerHandle>(null);

  // Slide & Image State
  const [selectedImage, setSelectedImage] = useState<string | null>(
    () => initialSession.selectedImage ?? null
  );
  const [imageInfo, setImageInfo] = useState<DetectionImageInfo | null>(null);
  const [isLoadingImage, setIsLoadingImage] = useState(false);
  const [folderImages, setFolderImages] = useState<FolderImage[]>(
    () => initialSession.folderImages ?? []
  );

  // Model & Detection State
  const [models, setModels] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState<string>(
    () => initialSession.selectedModel ?? ""
  );
  const [modelsDir, setModelsDir] = useState<string>(() => initialSession.modelsDir ?? "");
  const [isProcessing, setIsProcessing] = useState(false);
  const [hasRunAnalysis, setHasRunAnalysis] = useState<boolean>(
    () => initialSession.hasRunAnalysis ?? false
  );
  const [detections, setDetections] = useState<DetectionInfo[]>(
    () => initialSession.detections ?? []
  );
  const [lastRun, setLastRun] = useState<LastRunSummary | null>(
    () => initialSession.lastRun ?? null
  );

  // Inference Tiling Settings
  const [tiledEnabled, setTiledEnabled] = useState<boolean>(
    () => initialSession.tiledEnabled ?? true
  );
  const [tileSize, setTileSize] = useState<number>(() => initialSession.tileSize ?? 640);
  const [tileOverlap, setTileOverlap] = useState<number>(() => initialSession.tileOverlap ?? 96);
  const [showPipelineSettings, setShowPipelineSettings] = useState(false);

  // ROI Selection, Focus & Thresholds
  const [selectedDetection, setSelectedDetection] = useState<number | null>(
    () => initialSession.selectedDetection ?? null
  );
  const [focusMode, setFocusMode] = useState<boolean>(() => initialSession.focusMode ?? false);
  const [focusTarget, setFocusTarget] = useState<BoundingBox | null>(
    () => initialSession.focusTarget ?? null
  );
  const [hiddenClasses, setHiddenClasses] = useState<Set<number>>(
    () => new Set(initialSession.hiddenClasses ?? [])
  );
  const [confidenceThreshold, setConfidenceThreshold] = useState<number>(
    () => initialSession.confidenceThreshold ?? Math.round((settings.confidence_threshold ?? 0.5) * 100)
  );
  const [nmsThreshold, setNmsThreshold] = useState<number>(
    () => initialSession.nmsThreshold ?? Math.round((settings.nms_threshold ?? 0.45) * 100)
  );
  const [thumbnails, setThumbnails] = useState<Map<number, string>>(new Map());

  // Host Telemetry
  const [sysMetrics, setSysMetrics] = useState<SystemMetrics>({ cpu: null, ram: null });

  // Layout & View Mode (Default to full AI Chat when opened on a thread URL without a slide, otherwise Split Studio)
  const [viewMode, setViewMode] = useState<WorkspaceViewMode>(
    () => initialSession.viewMode ?? (threadId ? "chat" : "split")
  );
  const [threadsDrawerOpen, setThreadsDrawerOpen] = useState<boolean>(
    () => initialSession.threadsDrawerOpen ?? Boolean(threadId)
  );
  const [isFolderModalOpen, setIsFolderModalOpen] = useState(false);
  const [isDetectionTableOpen, setIsDetectionTableOpen] = useState(false);
  const [isTelemetryOpen, setIsTelemetryOpen] = useState(false);
  const [chatWidth, setChatWidth] = useState<number>(() => initialSession.chatWidth ?? 520);
  const isResizingRef = useRef(false);

  // Restore previously open slide & backend DetectionState without clearing detections
  useEffect(() => {
    if (!initialSession.selectedImage) return;
    let cancelled = false;
    setIsLoadingImage(true);
    invoke<DetectionImageInfo>("load_detection_image_info", {
      imagePath: initialSession.selectedImage,
      maxPreviewDim: 4096,
    })
      .then((info) => {
        if (!cancelled) {
          setImageInfo(info);
          if (info.preview_data_url && (initialSession.detections?.length ?? 0) > 0) {
            generateRoiThumbnails(
              info.preview_data_url,
              info.width,
              info.height,
              initialSession.detections || []
            )
              .then((t) => {
                if (!cancelled) setThumbnails(t);
              })
              .catch(() => {});
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoadingImage(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Continuously checkpoint AgentWorkspace state
  useEffect(() => {
    setSessionValue<AgentWorkspaceSessionState>("tab:agent_workspace", {
      selectedImage,
      folderImages,
      selectedModel,
      modelsDir,
      hasRunAnalysis,
      detections,
      lastRun,
      tiledEnabled,
      tileSize,
      tileOverlap,
      selectedDetection,
      focusMode,
      focusTarget,
      hiddenClasses: Array.from(hiddenClasses),
      confidenceThreshold,
      nmsThreshold,
      viewMode,
      threadsDrawerOpen,
      chatWidth,
    });
  }, [
    selectedImage,
    folderImages,
    selectedModel,
    modelsDir,
    hasRunAnalysis,
    detections,
    lastRun,
    tiledEnabled,
    tileSize,
    tileOverlap,
    selectedDetection,
    focusMode,
    focusTarget,
    hiddenClasses,
    confidenceThreshold,
    nmsThreshold,
    viewMode,
    threadsDrawerOpen,
    chatWidth,
  ]);

  // Ensure chat panel is visible whenever user opens or navigates to a thread
  useEffect(() => {
    if (!threadId) return;
    setViewMode((prev) => (prev === "slide" ? (selectedImage ? "split" : "chat") : prev));
    if (viewMode === "split" && chatWidth < 740) {
      setThreadsDrawerOpen(false);
    }
  }, [threadId]);

  // Open threads drawer automatically in Chat Focus mode when switching to a thread
  useEffect(() => {
    if (viewMode === "chat") {
      setThreadsDrawerOpen(true);
    }
  }, [viewMode]);

  // Synchronize live slide & ROI context into unified AI Chat bridge
  useEffect(() => {
    if (!selectedImage) {
      setActiveSlideContext(null);
      return;
    }

    const fileName = selectedImage.split("\\").pop()?.split("/").pop() || selectedImage;
    const classCounts: Record<string, number> = {};
    for (const d of detections) {
      classCounts[d.label] = (classCounts[d.label] || 0) + 1;
    }
    const classBreakdown = Object.entries(classCounts)
      .map(([label, count]) => `${count} ${label}`)
      .join(", ");

    const topRoisSummary = detections
      .slice(0, 6)
      .map(
        (d) =>
          `#${d.index} ${d.label} (${(d.confidence * 100).toFixed(0)}%, x=${Math.round(
            d.original_box.x
          )}, y=${Math.round(d.original_box.y)})`
      )
      .join("; ");

    const sel =
      selectedDetection !== null
        ? detections.find((d) => d.index === selectedDetection) ?? null
        : null;
    const selectedRoiSummary = sel
      ? `#${sel.index} ${sel.label} (${(sel.confidence * 100).toFixed(1)}%) at (${Math.round(
          sel.original_box.x
        )}, ${Math.round(sel.original_box.y)}), ${Math.round(
          sel.original_box.width
        )}x${Math.round(sel.original_box.height)} px`
      : null;

    setActiveSlideContext({
      filePath: selectedImage,
      fileName,
      imageWidth: imageInfo?.width,
      imageHeight: imageInfo?.height,
      format: imageInfo?.format,
      mppX: imageInfo?.mpp_x,
      isCalibrated: imageInfo?.is_calibrated,
      magnification: imageInfo?.magnification,
      selectedModel: selectedModel || undefined,
      totalDetections: detections.length,
      classBreakdown,
      topRoisSummary,
      selectedRoiSummary,
    });
  }, [
    selectedImage,
    imageInfo,
    selectedModel,
    detections,
    selectedDetection,
    setActiveSlideContext,
  ]);

  // Clean up slide context on unmount
  useEffect(() => {
    return () => setActiveSlideContext(null);
  }, [setActiveSlideContext]);

  // Load models & poll real host CPU/RAM telemetry
  useEffect(() => {
    const init = async () => {
      try {
        const dir =
          settings.default_models_dir || (await invoke<string>("get_models_directory"));
        setModelsDir(dir);
        const result = await invoke<string[]>("list_models_in_directory", { directory: dir });
        setModels(result);
        if (result.length > 0) {
          setSelectedModel((prev) => (prev && result.includes(prev) ? prev : result[0]));
        }
      } catch (e) {
        console.error("Failed to load models:", e);
      }
    };
    void init();

    const poll = async () => {
      try {
        const m = await invoke<{
          cpu_usage?: number;
          memory_usage?: number;
          total_memory_mb?: number;
          used_memory_mb?: number;
        }>("llm_get_server_metrics");
        if (m) {
          setSysMetrics({
            cpu: typeof m.cpu_usage === "number" ? m.cpu_usage : null,
            ram: typeof m.memory_usage === "number" ? m.memory_usage : null,
            totalMemoryMb: m.total_memory_mb,
            usedMemoryMb: m.used_memory_mb,
          });
        }
      } catch {
        // Leave null rather than inventing fake values
      }
    };
    void poll();
    const interval = setInterval(poll, 5000);
    return () => clearInterval(interval);
  }, [settings.default_models_dir]);

  // Sync sibling slide strip if persisted workspace folder already exists
  useEffect(() => {
    if (!workspaceFolder || folderImages.length > 0) return;
    let cancelled = false;
    invoke<{ name: string; path: string; is_dir: boolean; size: number }[]>("list_directory", {
      path: workspaceFolder,
    })
      .then((entries) => {
        if (cancelled) return;
        const imgs = entries
          .filter(
            (e) =>
              !e.is_dir && SUPPORTED_EXTS.some((ext) => e.name.toLowerCase().endsWith(`.${ext}`))
          )
          .map((e) => ({ name: e.name, path: e.path, size: e.size }));
        if (imgs.length > 0) setFolderImages(imgs);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [workspaceFolder, folderImages.length]);

  // Resizable split drag handling
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!isResizingRef.current) return;
      const next = Math.min(760, Math.max(380, window.innerWidth - e.clientX - 18));
      setChatWidth(next);
    };
    const onUp = () => {
      isResizingRef.current = false;
      document.body.style.cursor = "";
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, []);

  const injectSnapshotToChat = useCallback(
    (snapshot: { dataUrl: string; label: string }, promptText?: string) => {
      const targetKey = threadId || NEW_THREAD_ATTACHMENT_KEY;
      const { base64, mimeType, size } = dataUrlToAttachmentPayload(snapshot.dataUrl);
      const safeName =
        snapshot.label.replace(/[^a-z0-9._-]+/gi, "_").replace(/^_+|_+$/g, "") ||
        "slide_region";

      const attachment = createImageAttachment({
        name: `${safeName}.jpg`,
        base64,
        dataUrl: snapshot.dataUrl,
        mimeType,
        size,
      });

      useChatAttachments.getState().setAttachments(targetKey, (prev) => [...prev, attachment]);
      if (promptText) {
        usePrompt.getState().setPrompt(promptText);
        useWelcomePrompt.getState().setPrompt(promptText);
      }

      if (viewMode === "slide") {
        setViewMode("split");
      }
      notif.success(`Attached "${snapshot.label}" to AI Chat`);
    },
    [threadId, viewMode, notif]
  );

  const handleLoadImageFile = useCallback(
    async (path: string) => {
      setSelectedImage(path);
      setIsLoadingImage(true);
      setDetections([]);
      setHasRunAnalysis(false);
      setLastRun(null);
      setSelectedDetection(null);
      setFocusMode(false);
      setFocusTarget(null);
      setThumbnails(new Map());
      if (viewMode === "chat") {
        setViewMode("split");
      }

      try {
        const info = await invoke<DetectionImageInfo>("load_detection_image_info", {
          imagePath: path,
          maxPreviewDim: 4096,
        });
        setImageInfo(info);
        if (Math.max(info.width, info.height) > 1600) {
          setTiledEnabled(true);
        }
        const shortName = path.split("\\").pop()?.split("/").pop();
        notif.success(`Loaded slide: ${shortName} (${info.width}×${info.height})`);
      } catch (e) {
        setImageInfo(null);
        notif.error(`Failed to load slide: ${e}`);
      } finally {
        setIsLoadingImage(false);
      }
    },
    [notif, viewMode]
  );

  const handlePickSingleImage = async () => {
    try {
      const selected = await open({
        multiple: false,
        filters: [{ name: "Pathology & Microscopy Slides", extensions: SUPPORTED_EXTS }],
      });
      if (selected && typeof selected === "string") {
        await handleLoadImageFile(selected);
      }
    } catch (e) {
      notif.error(`Failed to select image: ${e}`);
    }
  };

  // Update ROI thumbnails when detections or preview change
  useEffect(() => {
    if (!imageInfo?.preview_data_url || detections.length === 0) {
      setThumbnails(new Map());
      return;
    }
    let cancelled = false;
    void generateRoiThumbnails(
      imageInfo.preview_data_url,
      imageInfo.width,
      imageInfo.height,
      detections
    ).then((map) => {
      if (!cancelled) setThumbnails(map);
    });
    return () => {
      cancelled = true;
    };
  }, [imageInfo, detections]);

  // Live threshold re-filtering without re-running ONNX
  useEffect(() => {
    if (!hasRunAnalysis || isProcessing) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await invoke<RefilterResult>("refilter_detection_results", {
          confidenceThreshold: confidenceThreshold / 100,
          nmsThreshold: nmsThreshold / 100,
        });
        if (!cancelled) {
          setDetections(toDetectionInfoList(res.detections));
          setLastRun((prev) =>
            prev ? { ...prev, rawCandidateCount: res.raw_candidate_count } : prev
          );
          setSelectedDetection(null);
          setFocusMode(false);
          setFocusTarget(null);
        }
      } catch {
        // Ignore if session cache unavailable
      }
    }, 45);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [confidenceThreshold, nmsThreshold, hasRunAnalysis, isProcessing]);

  const runAnalysis = async () => {
    if (!selectedImage || !selectedModel) {
      notif.error("Select both a slide image and a detection model first.");
      return;
    }

    setIsProcessing(true);
    setSelectedDetection(null);
    setFocusMode(false);
    setFocusTarget(null);

    try {
      const result = await invoke<AdvancedDetectionResult>("run_detection_advanced", {
        params: {
          imagePath: selectedImage,
          modelsDir,
          modelName: selectedModel,
          confidenceThreshold: confidenceThreshold / 100,
          nmsThreshold: nmsThreshold / 100,
          executionProvider: settings.execution_provider || "cpu",
          tiledEnabled,
          tileSize,
          tileOverlap,
        },
      });

      const infoList = toDetectionInfoList(result.detections);
      setDetections(infoList);
      setHasRunAnalysis(true);
      setLastRun({
        provider: result.execution_provider,
        tiled: result.tiled,
        tilesProcessed: result.tiles_processed,
        processingTimeMs: result.processing_time_ms,
        rawCandidateCount: result.raw_candidate_count,
      });

      notif.success(
        `Detected ${infoList.length} objects in ${(result.processing_time_ms / 1000).toFixed(2)}s`
      );
    } catch (e) {
      notif.error(`Detection failed: ${e}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSummarizeInAiChat = async () => {
    if (!selectedImage) return;
    const snap = await viewerRef.current?.captureSnapshot(null);
    const fileName = selectedImage.split("\\").pop()?.split("/").pop() || selectedImage;
    const promptText = `Analyze the active slide "${fileName}" and the ${detections.length} detected ROIs already provided in context. Summarize cellular density, spatial distribution, and which #ROI candidates need confirmatory high-power review.`;
    if (snap) {
      injectSnapshotToChat(snap, promptText);
    } else {
      usePrompt.getState().setPrompt(promptText);
      useWelcomePrompt.getState().setPrompt(promptText);
      if (viewMode === "slide") setViewMode("split");
    }
  };

  const handleExportCsv = async () => {
    if (!selectedImage || detections.length === 0) return;
    try {
      const visibleBoxes = detections
        .filter((d) => !hiddenClasses.has(d.original_box.class_id))
        .map((d) => d.original_box);
      const csv = await invoke<string>("export_detection_csv", {
        imagePath: selectedImage,
        detections: visibleBoxes,
        processingTimeMs: lastRun?.processingTimeMs ?? 0,
      });
      const blob = new Blob([csv], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `detection_results_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      notif.success(`Exported ${visibleBoxes.length} detections to CSV.`);
    } catch (e) {
      notif.error(`Failed to export CSV: ${e}`);
    }
  };

  const handleExportHtmlReport = async () => {
    const activeTid = threadId || useThreads.getState().currentThreadId || "";
    const activeThread = activeTid ? useThreads.getState().threads[activeTid] : undefined;
    const rawMsgs = activeTid ? useMessages.getState().getMessages(activeTid) : [];
    const transcript = rawMsgs.map((m: any) => {
      const parts = Array.isArray(m.content) ? m.content : [];
      const text = parts
        .filter((p: any) => p?.type === "text" && p?.text?.value)
        .map((p: any) => p.text.value)
        .join("\n")
        .trim();
      return {
        id: String(m.id || Date.now()),
        role: String(m.role || "assistant"),
        text: text || "[Attachment / Tool Call]",
        timestamp: m.created_at ? new Date(m.created_at).toLocaleString() : "",
      };
    });

    if (!imageInfo && detections.length === 0 && transcript.length === 0) return;
    try {
      const base =
        selectedImage?.split("\\").pop()?.split("/").pop()?.replace(/\.[^/.]+$/, "") ||
        "agent_workspace";
      const outPath = await save({
        defaultPath: defaultExportPath(settings.reports_dir, `${base}_agent_report.html`),
        filters: [{ name: "Interactive HTML Report", extensions: ["html", "htm"] }],
      });
      if (!outPath) return;
      const html = buildAgentWorkspaceHtmlReport({
        slidePath: selectedImage,
        imageInfo,
        selectedModel,
        detections,
        lastRun,
        threadTitle: activeThread?.title || "Pathology Copilot Session",
        messages: transcript,
      });
      await invoke("write_text_file", { path: outPath, content: html });
      notif.success("Interactive Agent Workspace HTML report saved.");
    } catch (e) {
      notif.error(`HTML report export failed: ${String(e)}`);
    }
  };

  const handleSelectDetection = (index: number | null) => {
    setSelectedDetection(index);
    if (index !== null) {
      const det = detections.find((d) => d.index === index);
      setFocusTarget(det ? det.original_box : null);
    } else {
      setFocusTarget(null);
      setFocusMode(false);
    }
  };

  const handleJumpToDetection = (det: DetectionInfo) => {
    setSelectedDetection(det.index);
    setFocusTarget(det.original_box);
    if (viewMode === "chat") setViewMode("split");
    viewerRef.current?.zoomToBox(det.original_box);
  };

  const handleToggleFocusMode = () => {
    if (focusMode) {
      setFocusMode(false);
      setFocusTarget(null);
    } else if (selectedDetection !== null) {
      const det = detections.find((d) => d.index === selectedDetection);
      if (det) {
        setFocusMode(true);
        setFocusTarget(det.original_box);
      }
    }
  };

  const handleResetView = () => {
    setSelectedDetection(null);
    setFocusMode(false);
    setFocusTarget(null);
    setHiddenClasses(new Set());
    viewerRef.current?.resetViewport();
  };

  const handleToggleClassVisibility = (classId: number) => {
    setHiddenClasses((prev) => {
      const next = new Set(prev);
      if (next.has(classId)) next.delete(classId);
      else next.add(classId);
      return next;
    });
  };

  const handleAskAiAboutRoi = async (det: DetectionInfo) => {
    setSelectedDetection(det.index);
    setFocusTarget(det.original_box);
    viewerRef.current?.zoomToBox(det.original_box);
    const snap = await viewerRef.current?.captureSnapshot(det.original_box);
    if (snap) {
      injectSnapshotToChat(
        snap,
        `Inspect ROI #${det.index} (${det.label}, confidence ${(det.confidence * 100).toFixed(
          1
        )}%) and describe its nuclear/cellular features.`
      );
    }
  };

  const workspaceShortName = workspaceFolder
    ? workspaceFolder.split("\\").pop()?.split("/").pop() || workspaceFolder
    : "Workspace Folder";

  const showViewer = viewMode !== "chat";
  const showChat = viewMode !== "slide";

  return (
    <div className="aw-root">
      {/* Header */}
      <div className="aw-header">
        <Microscope size={18} style={{ color: "var(--primary)" }} />
        <span className="aw-header-title">Agent Workspace & AI Chat</span>

        {/* 3-Way Studio View Mode Switcher */}
        <div className="aw-mode-switcher" role="group" aria-label="Workspace Layout Mode">
          <button
            type="button"
            className={`aw-mode-btn ${viewMode === "split" ? "active" : ""}`}
            onClick={() => setViewMode("split")}
            title="Split View: Slide Inspector + AI Chat"
          >
            <Columns2 size={12} />
            <span>Split Studio</span>
          </button>
          <button
            type="button"
            className={`aw-mode-btn ${viewMode === "chat" ? "active" : ""}`}
            onClick={() => setViewMode("chat")}
            title="Full-Screen AI Chat & Conversation History"
          >
            <MessageSquare size={12} />
            <span>AI Chat</span>
          </button>
          <button
            type="button"
            className={`aw-mode-btn ${viewMode === "slide" ? "active" : ""}`}
            onClick={() => setViewMode("slide")}
            title="Full-Screen WSI Slide Inspector"
          >
            <Microscope size={12} />
            <span>Slide Lab</span>
          </button>
        </div>

        <button
          type="button"
          className="aw-header-pill"
          onClick={() => setIsFolderModalOpen(true)}
          title={workspaceFolder || "Choose active slide workspace directory"}
        >
          <FolderOpen size={13} />
          <span>{workspaceShortName}</span>
        </button>

        {useCaseContextStore.getState().activeContext && (
          <button
            type="button"
            className="aw-header-pill active"
            onClick={async () => {
              const ctx = useCaseContextStore.getState().activeContext;
              if (!ctx) return;
              try {
                const c = await invoke<PathologyCase>("case_get", { caseId: ctx.caseId });
                const obsSummary =
                  c.observations.length > 0
                    ? c.observations.map((o) => `- [${o.category}] ${o.text}`).join("\n")
                    : "- None recorded yet";
                const ancSummary =
                  c.ancillary_tests.length > 0
                    ? c.ancillary_tests.map((t) => `- ${t.test_name} (${t.category}): ${t.status}`).join("\n")
                    : "- None recorded";
                const promptText =
                  `[Pathology Case Context — Verified Records Only]\n` +
                  `Accession: ${c.accession_number} | Patient Ref: ${c.patient.pseudonym_id}\n` +
                  `Title: ${c.title} | Specialty: ${c.specialty_domain} | Status: ${c.status}\n` +
                  `Clinical History: ${c.clinical_history || "Not provided"}\n` +
                  `Selected Slide: ${ctx.slideLabel || "None"} (${ctx.stainName || "Unknown stain"})\n` +
                  `Observations:\n${obsSummary}\n` +
                  `Ancillary Studies:\n${ancSummary}\n\n` +
                  `Instructions: Based ONLY on the verified data above, distinguish what was supplied vs. what is missing, suggest differential considerations or next review questions with uncertainty, and do NOT invent findings or finalize a diagnosis.`;
                usePrompt.getState().setPrompt(promptText);
                if (viewMode === "slide") setViewMode("split");
                notif.success(`Inserted verified context for ${c.accession_number}`);
              } catch (err) {
                notif.error(`Failed to load case context: ${String(err)}`);
              }
            }}
            title="Insert verified case summary, observations & ancillary studies into Pathology Copilot prompt"
          >
            <Sparkles size={13} />
            <span>Case Context</span>
          </button>
        )}

        <div style={{ flex: 1 }} />

        {models.length > 0 && (
          <div className="aw-header-pill active" title="Active YOLO Object Detection Model">
            <Bot size={13} />
            <select
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              style={{
                background: "transparent",
                border: "none",
                color: "inherit",
                fontSize: "11px",
                outline: "none",
                cursor: "pointer",
              }}
            >
              {models.map((m) => (
                <option
                  key={m}
                  value={m}
                  style={{ background: "var(--popover)", color: "var(--text-1)" }}
                >
                  {m}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="aw-header-pill" title="Real-time host CPU & Memory telemetry">
          <Cpu size={13} />
          <span>
            CPU: {sysMetrics.cpu !== null ? `${sysMetrics.cpu.toFixed(0)}%` : "—"} &nbsp;|&nbsp;
            RAM: {sysMetrics.ram !== null ? `${sysMetrics.ram.toFixed(0)}%` : "—"}
          </span>
        </div>

        <button
          type="button"
          className={`aw-header-pill ${isTelemetryOpen ? "active" : ""}`}
          onClick={() => setIsTelemetryOpen((v) => !v)}
          title="Toggle Quantitative Telemetry Drawer"
        >
          <Activity size={13} />
          <span>Analytics</span>
        </button>
      </div>

      {/* Main Unified Workspace Grid */}
      <div
        className="aw-body"
        style={{
          gridTemplateColumns:
            viewMode === "split"
              ? `minmax(320px, 1fr) 6px ${chatWidth}px`
              : "1fr",
        }}
      >
        {/* Left: WSI Viewer */}
        {showViewer && (
          <div
            className="aw-left"
            style={{
              gridColumn: viewMode === "split" ? 1 : "1 / -1",
              gridRow: 1,
              position: "relative",
              minWidth: 0,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
            }}
          >
            <WsiViewer
              ref={viewerRef}
              selectedImage={selectedImage}
              imageInfo={imageInfo}
              isLoadingImage={isLoadingImage}
              folderImages={folderImages}
              onSelectSlide={handleLoadImageFile}
              detections={detections}
              selectedDetection={selectedDetection}
              onSelectDetection={handleSelectDetection}
              focusMode={focusMode}
              focusTarget={focusTarget}
              onToggleFocusMode={handleToggleFocusMode}
              hiddenClasses={hiddenClasses}
              onOpenFolderModal={() => setIsFolderModalOpen(true)}
              onAskAiAboutRegion={(snap) =>
                injectSnapshotToChat(
                  snap,
                  selectedDetection !== null
                    ? `Inspect ROI #${selectedDetection} in the attached image and describe its cellular features.`
                    : "Examine the attached slide viewport and describe visible morphology and cellular structures."
                )
              }
            />

            {isTelemetryOpen && (
              <div className="aw-telemetry-popover aw-fade-in">
                <div style={{ display: "flex", justifyContent: "flex-end", padding: "6px 8px 0" }}>
                  <button
                    type="button"
                    className="aw-icon-btn"
                    onClick={() => setIsTelemetryOpen(false)}
                    title="Close Telemetry"
                  >
                    <X size={13} />
                  </button>
                </div>
                <AnalysisDashboard
                  imageInfo={imageInfo}
                  detections={detections}
                  hiddenClasses={hiddenClasses}
                  onToggleClassVisibility={handleToggleClassVisibility}
                  isProcessing={isProcessing}
                  lastRun={lastRun}
                  sysMetrics={sysMetrics}
                />
              </div>
            )}
          </div>
        )}

        {/* Resizable Split Handle */}
        {viewMode === "split" && (
          <div
            className="aw-split-handle"
            onMouseDown={() => {
              isResizingRef.current = true;
              document.body.style.cursor = "col-resize";
            }}
            title="Drag to resize AI Chat panel"
          />
        )}

        {/* Right / Full: Real Unified AI Chat Engine (Local + Cloud Models, Threads, Projects, Tools, MCP, Attachments) */}
        {showChat && (
          <div
            className="aw-right"
            style={{
              gridColumn: viewMode === "split" ? 3 : "1 / -1",
              gridRow: 1,
            }}
          >
            <div className="aw-unified-chat-shell">
              <div className="chat-grid-bg" />
              <div className="liquid-blob" />
              <div className="relative z-10 flex flex-1 min-h-0 w-full">
                <SidebarProvider
                  defaultOpen={false}
                  className="min-h-0! h-full! w-full!"
                  style={{ minHeight: 0, height: "100%", width: "100%" }}
                >
                  <WorkspaceChatSidebar
                    open={threadsDrawerOpen}
                    onClose={() => setThreadsDrawerOpen(false)}
                  />
                  <main className="relative flex flex-1 flex-col bg-transparent min-w-0 min-h-0">
                    <ThreadDetail
                      embedded
                      threadsOpen={threadsDrawerOpen}
                      onToggleThreads={() => setThreadsDrawerOpen((v) => !v)}
                    />
                  </main>
                </SidebarProvider>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Pipeline Settings Popover */}
      {showPipelineSettings && (
        <div className="aw-pipeline-popover aw-fade-in">
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: 8,
            }}
          >
            <span style={{ fontSize: 12, fontWeight: 700 }}>Detection Pipeline Settings</span>
            <button className="aw-icon-btn" onClick={() => setShowPipelineSettings(false)}>
              <X size={14} />
            </button>
          </div>
          <label className="aw-setting-row">
            <span>Tiled Inference (Large Slides)</span>
            <input
              type="checkbox"
              checked={tiledEnabled}
              onChange={(e) => setTiledEnabled(e.target.checked)}
              style={{ accentColor: "var(--primary)" }}
            />
          </label>
          <div className="aw-setting-row" style={{ marginTop: 8 }}>
            <span>Tile Size: {tileSize}px</span>
            <select
              className="aw-select-box"
              value={tileSize}
              onChange={(e) => setTileSize(Number(e.target.value))}
            >
              <option value={512}>512px</option>
              <option value={640}>640px</option>
              <option value={1024}>1024px</option>
            </select>
          </div>
          <div className="aw-setting-row" style={{ marginTop: 8 }}>
            <span>Tile Overlap: {tileOverlap}px</span>
            <input
              type="range"
              min={32}
              max={256}
              step={16}
              value={tileOverlap}
              onChange={(e) => setTileOverlap(Number(e.target.value))}
              className="aw-slider"
              style={{ width: 95 }}
            />
          </div>
        </div>
      )}

      {/* Footer Action Bar */}
      <div className="aw-footer">
        <button
          className={`aw-footer-btn ${isDetectionTableOpen ? "primary" : ""}`}
          onClick={() => setIsDetectionTableOpen((v) => !v)}
        >
          <Target size={15} />
          <span>Detected Objects & ROIs ({detections.length})</span>
        </button>

        <button className="aw-footer-btn" onClick={() => setIsFolderModalOpen(true)}>
          <FolderOpen size={15} />
          <span>Workspace Explorer</span>
        </button>

        <button className="aw-footer-btn" onClick={() => void handlePickSingleImage()}>
          <Microscope size={15} />
          <span>Open Slide</span>
        </button>

        {selectedImage && (
          <button
            className="aw-footer-btn"
            onClick={() => void handleSummarizeInAiChat()}
            title="Attach active view & pre-fill summary prompt in AI Chat"
          >
            <Sparkles size={14} style={{ color: "var(--primary)" }} />
            <span>Ask AI About Slide</span>
          </button>
        )}

        <div style={{ flex: 1 }} />

        <button
          className="aw-footer-btn primary"
          onClick={() => void runAnalysis()}
          disabled={isProcessing || !selectedImage || !selectedModel}
        >
          <Play size={15} />
          <span>{isProcessing ? "Detecting..." : "Start Detection"}</span>
        </button>

        <button
          className="aw-footer-btn"
          onClick={() => void handleExportHtmlReport()}
          disabled={!imageInfo && detections.length === 0}
          title="Export Interactive HTML Session + Slide Report"
        >
          <FileCode2 size={15} style={{ color: "var(--primary)" }} />
          <span>HTML Report</span>
        </button>

        <button
          className="aw-footer-btn"
          onClick={() => void handleExportCsv()}
          disabled={detections.length === 0}
        >
          <Download size={15} />
          <span>Export CSV</span>
        </button>

        <button
          className={`aw-footer-btn ${showPipelineSettings ? "primary" : ""}`}
          onClick={() => setShowPipelineSettings((v) => !v)}
        >
          <Settings size={15} />
          <span>Pipeline</span>
        </button>
      </div>

      {/* Interactive ROI Objects Modal */}
      <DetectionObjectsTable
        isOpen={isDetectionTableOpen}
        onClose={() => setIsDetectionTableOpen(false)}
        detections={detections}
        selectedDetection={selectedDetection}
        onSelectDetection={handleSelectDetection}
        onJumpToDetection={handleJumpToDetection}
        onAskAiAboutRoi={(det) => void handleAskAiAboutRoi(det)}
        focusMode={focusMode}
        onToggleFocusMode={handleToggleFocusMode}
        hiddenClasses={hiddenClasses}
        onToggleClassVisibility={handleToggleClassVisibility}
        confidenceThreshold={confidenceThreshold}
        setConfidenceThreshold={setConfidenceThreshold}
        nmsThreshold={nmsThreshold}
        setNmsThreshold={setNmsThreshold}
        onExportCsv={() => void handleExportCsv()}
        onResetView={handleResetView}
        thumbnails={thumbnails}
      />

      {/* Shared Folder Scanner Modal */}
      <FolderScannerModal
        isOpen={isFolderModalOpen}
        onClose={() => setIsFolderModalOpen(false)}
        onSelectImage={async (path, siblingImages) => {
          setFolderImages(siblingImages);
          const dirPath = path.substring(
            0,
            Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/"))
          );
          if (dirPath) setWorkspaceFolder(dirPath);
          await handleLoadImageFile(path);
        }}
      />
    </div>
  );
}
