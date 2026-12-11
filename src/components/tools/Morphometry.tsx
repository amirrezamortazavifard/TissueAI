import { useState, useEffect, useRef, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { useActiveDocumentSync, type DocumentLoadGuard } from "../../hooks/useActiveDocumentSync";
import {
  Network,
  Split,
  FileText,
  Upload,
  Play,
  AlertCircle,
  Copy,
  Sparkles,
  Download,
  RefreshCw,
  Trash2,
  ArrowRightCircle,
  FileSpreadsheet,
  FileCode2,
  FlaskConical,
  Plus,
} from "lucide-react";
import { useNotification } from "../../contexts/NotificationContext";
import { useAppSettings } from "../../hooks/useAppSettings";
import { defaultExportPath } from "../../lib/exportPath";
import { getSessionValue, setSessionValue } from "../../lib/workspaceSession";
import { buildMorphometryHtmlReport } from "./morphometry/morphometryHtmlReport";
import {
  SkeletonFileResponse,
  WatershedMorphometryResponse,
} from "../../types/skeleton";
import { SpatialImageInfo } from "../../types/spatial-analysis";
import { WorkflowPipeline, PathologyReportInput } from "../../types/workflow";

type ActiveTab = "skeleton" | "watershed" | "workflow" | "sci_histo";
type ThreshMode = "otsu" | "triangle" | "fixed" | "binary";

interface SciImageAssetDto {
  asset_id: string;
  asset_name: string;
  asset_kind: string;
  source_uri?: string | null;
  dimensions: { width: number; height: number; channels: number };
  pixel_type: string;
  calibration: {
    pixel_width_um?: number;
    pixel_size_x?: number;
    pixel_size_y?: number;
    unit_name: string;
    is_calibrated: boolean;
  };
  color_model: string;
}

interface SciHistogramDto {
  bins: number[];
  min_value: number;
  max_value: number;
  bin_count: number;
}

interface HistoDeconvSummary {
  stain_name: string;
  mean_od: number;
  width: number;
  height: number;
}

interface HistoMorphFeatureDto {
  cell_id: number;
  area_px: number;
  area_microns?: number | null;
  perimeter_px: number;
  circularity: number;
  mean_intensity: number;
}

const IMAGE_EXTS = ["png", "jpg", "jpeg", "bmp", "tif", "tiff", "webp"];
const basename = (p: string | null) => (p ? p.split(/[/\\]/).pop() || p : "");

interface MorphometrySessionState {
  activeTab: ActiveTab;
  pixelSizeUm: number;
  maskPath: string | null;
  skelThreshMode: ThreshMode;
  skelManualThresh: number;
  skelInvert: boolean;
  minBranchPx: number;
  skelViewMode: "overlay" | "skeleton";
  selectedBranchId: number | null;
  skelResp: SkeletonFileResponse | null;
  wsPath: string | null;
  wsThreshMode: ThreshMode;
  wsManualThresh: number;
  wsInvert: boolean;
  minSeedDist: number;
  minAreaPx: number;
  wsViewMode: "labels" | "edt" | "source";
  wsResp: WatershedMorphometryResponse | null;
  generatedReport: string | null;
  slideName: string;
  specimenId: string;
  totalNuclei: number;
  meanArea: number;
  areaStd?: number;
  medianArea?: number;
  cellDensity?: number;
  meanCircularity: number;
  posFraction: number;
  notes: string;
  manualStepCmd: string;
  manualStepParams: string;
  activeAssetId: string;
  labelAssetId: string;
  pxInspectX: number;
  pxInspectY: number;
  tissueThreshold: number;
  histoDeconvStats: HistoDeconvSummary[];
  histoFeatures: HistoMorphFeatureDto[];
}

export default function Morphometry() {
  const notif = useNotification();
  const appSettings = useAppSettings((s) => s.settings);
  const initialSession = useRef(
    getSessionValue<Partial<MorphometrySessionState>>("tab:morphometry", {})
  ).current;

  const [activeTab, setActiveTab] = useState<ActiveTab>(
    () => initialSession.activeTab ?? "skeleton"
  );
  const [error, setError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [pixelSizeUm, setPixelSizeUm] = useState<number>(
    () => initialSession.pixelSizeUm ?? (appSettings.default_um_per_px || 0.25)
  );

  // ================= TAB 1: SKELETON =================
  const [maskPath, setMaskPath] = useState<string | null>(() => initialSession.maskPath ?? null);
  const [maskInfo, setMaskInfo] = useState<SpatialImageInfo | null>(null);
  const [skelThreshMode, setSkelThreshMode] = useState<ThreshMode>(
    () => initialSession.skelThreshMode ?? "otsu"
  );
  const [skelManualThresh, setSkelManualThresh] = useState<number>(
    () => initialSession.skelManualThresh ?? 128
  );
  const [skelInvert, setSkelInvert] = useState<boolean>(() => initialSession.skelInvert ?? false);
  const [minBranchPx, setMinBranchPx] = useState<number>(
    () => initialSession.minBranchPx ?? 4
  );
  const [skelViewMode, setSkelViewMode] = useState<"overlay" | "skeleton">(
    () => initialSession.skelViewMode ?? "overlay"
  );
  const [selectedBranchId, setSelectedBranchId] = useState<number | null>(
    () => initialSession.selectedBranchId ?? null
  );
  const [skelResp, setSkelResp] = useState<SkeletonFileResponse | null>(
    () => initialSession.skelResp ?? null
  );

  // ================= TAB 2: WATERSHED & CELL MORPHOMETRY =================
  const [wsPath, setWsPath] = useState<string | null>(() => initialSession.wsPath ?? null);
  const [wsInfo, setWsInfo] = useState<SpatialImageInfo | null>(null);
  const [wsThreshMode, setWsThreshMode] = useState<ThreshMode>(
    () => initialSession.wsThreshMode ?? "otsu"
  );
  const [wsManualThresh, setWsManualThresh] = useState<number>(
    () => initialSession.wsManualThresh ?? 128
  );
  const [wsInvert, setWsInvert] = useState<boolean>(() => initialSession.wsInvert ?? false);
  const [minSeedDist, setMinSeedDist] = useState<number>(
    () => initialSession.minSeedDist ?? 3.5
  );
  const [minAreaPx, setMinAreaPx] = useState<number>(() => initialSession.minAreaPx ?? 15);
  const [wsViewMode, setWsViewMode] = useState<"labels" | "edt" | "source">(
    () => initialSession.wsViewMode ?? "labels"
  );
  const [wsResp, setWsResp] = useState<WatershedMorphometryResponse | null>(
    () => initialSession.wsResp ?? null
  );

  // ================= TAB 3: WORKFLOW, ROI EXPORTS & REPORT =================
  const [pipeline, setPipeline] = useState<WorkflowPipeline | null>(null);
  const [generatedReport, setGeneratedReport] = useState<string | null>(
    () => initialSession.generatedReport ?? null
  );
  const [slideName, setSlideName] = useState<string>(
    () => initialSession.slideName ?? "Biopsy_Specimen_A1"
  );
  const [specimenId, setSpecimenId] = useState<string>(
    () => initialSession.specimenId ?? "SPEC-2026-001"
  );
  const [totalNuclei, setTotalNuclei] = useState<number>(() => initialSession.totalNuclei ?? 0);
  const [meanArea, setMeanArea] = useState<number>(() => initialSession.meanArea ?? 0);
  const [areaStd, setAreaStd] = useState<number | undefined>(() => initialSession.areaStd);
  const [medianArea, setMedianArea] = useState<number | undefined>(() => initialSession.medianArea);
  const [cellDensity, setCellDensity] = useState<number | undefined>(
    () => initialSession.cellDensity
  );
  const [meanCircularity, setMeanCircularity] = useState<number>(
    () => initialSession.meanCircularity ?? 0.85
  );
  const [posFraction, setPosFraction] = useState<number>(() => initialSession.posFraction ?? 0.24);
  const [notes, setNotes] = useState<string>(() => initialSession.notes ?? "");
  const [manualStepCmd, setManualStepCmd] = useState<string>(
    () => initialSession.manualStepCmd ?? "custom_observation"
  );
  const [manualStepParams, setManualStepParams] = useState<string>(
    () => initialSession.manualStepParams ?? '{"note":"verified region"}'
  );

  // ================= TAB 4: SCI-IMAGE & HISTOLOGY =================
  const [sciAssets, setSciAssets] = useState<SciImageAssetDto[]>([]);
  const [activeAssetId, setActiveAssetId] = useState<string>(
    () => initialSession.activeAssetId ?? ""
  );
  const [labelAssetId, setLabelAssetId] = useState<string>(
    () => initialSession.labelAssetId ?? ""
  );
  const [sciHistogram, setSciHistogram] = useState<SciHistogramDto | null>(null);
  const [pxInspectX, setPxInspectX] = useState<number>(() => initialSession.pxInspectX ?? 0);
  const [pxInspectY, setPxInspectY] = useState<number>(() => initialSession.pxInspectY ?? 0);
  const [pxValues, setPxValues] = useState<number[] | null>(null);
  const [tissueThreshold, setTissueThreshold] = useState<number>(
    () => initialSession.tissueThreshold ?? 235
  );
  const [histoDeconvStats, setHistoDeconvStats] = useState<HistoDeconvSummary[]>(
    () => initialSession.histoDeconvStats ?? []
  );
  const [histoFeatures, setHistoFeatures] = useState<HistoMorphFeatureDto[]>(
    () => initialSession.histoFeatures ?? []
  );

  // Restore previews for saved maskPath / wsPath on mount
  useEffect(() => {
    let cancelled = false;
    if (initialSession.maskPath) {
      invoke<SpatialImageInfo>("spatial_load_image_preview", {
        path: initialSession.maskPath,
        maxDim: 1024,
      })
        .then((info) => {
          if (!cancelled) setMaskInfo(info);
        })
        .catch(() => {});
    }
    if (initialSession.wsPath) {
      invoke<SpatialImageInfo>("spatial_load_image_preview", {
        path: initialSession.wsPath,
        maxDim: 1024,
      })
        .then((info) => {
          if (!cancelled) setWsInfo(info);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, []);

  // Continuously checkpoint Morphometry tab state
  useEffect(() => {
    setSessionValue<MorphometrySessionState>("tab:morphometry", {
      activeTab,
      pixelSizeUm,
      maskPath,
      skelThreshMode,
      skelManualThresh,
      skelInvert,
      minBranchPx,
      skelViewMode,
      selectedBranchId,
      skelResp,
      wsPath,
      wsThreshMode,
      wsManualThresh,
      wsInvert,
      minSeedDist,
      minAreaPx,
      wsViewMode,
      wsResp,
      generatedReport,
      slideName,
      specimenId,
      totalNuclei,
      meanArea,
      areaStd,
      medianArea,
      cellDensity,
      meanCircularity,
      posFraction,
      notes,
      manualStepCmd,
      manualStepParams,
      activeAssetId,
      labelAssetId,
      pxInspectX,
      pxInspectY,
      tissueThreshold,
      histoDeconvStats,
      histoFeatures,
    });
  }, [
    activeTab,
    pixelSizeUm,
    maskPath,
    skelThreshMode,
    skelManualThresh,
    skelInvert,
    minBranchPx,
    skelViewMode,
    selectedBranchId,
    skelResp,
    wsPath,
    wsThreshMode,
    wsManualThresh,
    wsInvert,
    minSeedDist,
    minAreaPx,
    wsViewMode,
    wsResp,
    generatedReport,
    slideName,
    specimenId,
    totalNuclei,
    meanArea,
    areaStd,
    medianArea,
    cellDensity,
    meanCircularity,
    posFraction,
    notes,
    manualStepCmd,
    manualStepParams,
    activeAssetId,
    labelAssetId,
    pxInspectX,
    pxInspectY,
    tissueThreshold,
    histoDeconvStats,
    histoFeatures,
  ]);

  const pickImageAndPreview = async (): Promise<{ path: string; info: SpatialImageInfo } | null> => {
    const sel = await open({
      multiple: false,
      filters: [{ name: "Images", extensions: IMAGE_EXTS }],
    });
    if (typeof sel !== "string") return null;
    const info = await invoke<SpatialImageInfo>("spatial_load_image_preview", {
      path: sel,
      maxDim: 1024,
    });
    notifyDocumentOpenedRef.current(sel);
    return { path: sel, info };
  };

  const loadSeqRef = useRef(0);

  const loadDocumentIntoMorphometry = useCallback(
    async (path: string, guard?: DocumentLoadGuard) => {
      const seq = ++loadSeqRef.current;
      const isStillCurrent = () =>
        loadSeqRef.current === seq && (guard ? guard.isCurrent() : true);
      try {
        const info = await invoke<SpatialImageInfo>("spatial_load_image_preview", {
          path,
          maxDim: 1024,
        });
        if (!isStillCurrent()) return;
        setMaskPath(path);
        setMaskInfo(info);
        setSkelResp(null);
        setWsPath(path);
        setWsInfo(info);
        setWsResp(null);
      } catch {
        /* ignore preview errors */
      }
    },
    []
  );

  const handleClearDocument = useCallback(() => {
    loadSeqRef.current += 1;
    setError(null);
    setMaskPath(null);
    setMaskInfo(null);
    setSkelResp(null);
    setWsPath(null);
    setWsInfo(null);
    setWsResp(null);
  }, []);

  const notifyDocumentOpenedRef = useRef<(path: string) => void>(() => {});
  const { notifyDocumentOpened } = useActiveDocumentSync(
    maskPath ?? wsPath,
    loadDocumentIntoMorphometry,
    handleClearDocument
  );
  notifyDocumentOpenedRef.current = notifyDocumentOpened;

  const refreshPipeline = async () => {
    try {
      const p = await invoke<WorkflowPipeline>("workflow_get_pipeline");
      setPipeline(p);
    } catch (e) {
      console.warn("Failed to fetch pipeline:", e);
    }
  };

  useEffect(() => {
    refreshPipeline();
    invoke<SciImageAssetDto[]>("sci_image_list_assets")
      .then((list) => {
        setSciAssets(list);
        if (list.length > 0) setActiveAssetId(list[0].asset_id);
      })
      .catch(() => {});
  }, []);

  const refreshSciAssets = async (preferId?: string) => {
    try {
      const list = await invoke<SciImageAssetDto[]>("sci_image_list_assets");
      setSciAssets(list);
      if (preferId) setActiveAssetId(preferId);
      else if (list.length > 0 && !list.some((a) => a.asset_id === activeAssetId)) {
        setActiveAssetId(list[0].asset_id);
      }
    } catch (e) {
      setError(String(e));
    }
  };

  // ---------------- TAB 1 HANDLERS ----------------
  const handleRunSkeleton = async () => {
    if (!maskPath) {
      setError("Please select an image or binary mask for skeleton analysis.");
      return;
    }
    try {
      setIsProcessing(true);
      setError(null);
      setSelectedBranchId(null);
      const resp = await invoke<SkeletonFileResponse>("skel_analyze_file", {
        path: maskPath,
        thresholdMode: skelThreshMode,
        manualThreshold: skelThreshMode === "fixed" ? skelManualThresh : null,
        invert: skelInvert,
        minBranchPx,
        pixelSizeUm,
        overlayAlpha: 0.72,
      });
      setSkelResp(resp);
      await refreshPipeline();
      notif.success(
        `Skeleton traced ${resp.stats.branch_count} branches (${resp.execution_ms.toFixed(1)} ms).`
      );
    } catch (e) {
      setError(`Skeletonization failed: ${String(e)}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleExportBranchesCsv = async () => {
    if (!skelResp) return;
    const outPath = await save({
      filters: [{ name: "CSV Table", extensions: ["csv"] }],
      defaultPath: defaultExportPath(appSettings.reports_dir, "skeleton_branches.csv"),
    });
    if (!outPath) return;
    const header = "branch_id,start_x,start_y,end_x,end_y,length_px,length_um,euclidean_um,tortuosity,pixel_count,is_closed_loop\n";
    const rows = skelResp.stats.branches
      .map(
        (b) =>
          `${b.id},${b.start.x},${b.start.y},${b.end.x},${b.end.y},${b.length_pixels.toFixed(2)},${b.length_um.toFixed(3)},${b.euclidean_length_um.toFixed(3)},${b.tortuosity.toFixed(4)},${b.pixel_count},${b.is_closed_loop}`
      )
      .join("\n");
    try {
      await invoke("workflow_save_text_file", { filePath: outPath, content: header + rows });
      notif.success(`Exported ${skelResp.stats.branches.length} branches to CSV.`);
    } catch (e) {
      notif.error(`Export failed: ${String(e)}`);
    }
  };

  // ---------------- TAB 2 HANDLERS ----------------
  const handleRunWatershed = async () => {
    if (!wsPath) {
      setError("Please select an image or binary mask for watershed segmentation.");
      return;
    }
    try {
      setIsProcessing(true);
      setError(null);
      const resp = await invoke<WatershedMorphometryResponse>("morph_watershed_analyze_file", {
        path: wsPath,
        thresholdMode: wsThreshMode,
        manualThreshold: wsThreshMode === "fixed" ? wsManualThresh : null,
        invert: wsInvert,
        minSeedDistance: minSeedDist,
        minAreaPx,
        pixelSizeUm,
      });
      setWsResp(resp);
      setWsViewMode("labels");
      // Automatically sync metrics to Report state!
      setTotalNuclei(resp.summary.cell_count);
      setMeanArea(Number(resp.summary.mean_area_um2.toFixed(2)));
      setAreaStd(resp.summary.std_area_um2);
      setMedianArea(resp.summary.median_area_um2);
      setCellDensity(resp.summary.density_per_mm2);
      setMeanCircularity(Number(resp.summary.mean_circularity.toFixed(3)));
      if (wsPath) setSlideName(basename(wsPath));
      await refreshPipeline();
      notif.success(
        `Segmented ${resp.summary.cell_count} objects (${resp.execution_ms.toFixed(1)} ms) & synced metrics.`
      );
    } catch (e) {
      setError(`Watershed failed: ${String(e)}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleExportCellsCsv = async () => {
    if (!wsResp) return;
    const outPath = await save({
      filters: [{ name: "CSV Table", extensions: ["csv"] }],
      defaultPath: defaultExportPath(appSettings.reports_dir, "cell_morphometry.csv"),
    });
    if (!outPath) return;
    const header = "cell_id,area_px,area_um2,perimeter_um,circularity,equiv_diameter_um,centroid_x,centroid_y,mean_intensity\n";
    const rows = wsResp.cells
      .map(
        (c) =>
          `${c.cell_id},${c.area_px},${c.area_um2.toFixed(3)},${c.perimeter_um.toFixed(3)},${c.circularity.toFixed(4)},${c.equiv_diameter_um.toFixed(3)},${c.centroid_x.toFixed(1)},${c.centroid_y.toFixed(1)},${c.mean_intensity.toFixed(2)}`
      )
      .join("\n");
    try {
      await invoke("workflow_save_text_file", { filePath: outPath, content: header + rows });
      notif.success(`Exported ${wsResp.cells.length} cell measurements to CSV.`);
    } catch (e) {
      notif.error(`Export failed: ${String(e)}`);
    }
  };

  // ---------------- TAB 3 HANDLERS ----------------
  const buildReportInput = (): PathologyReportInput => ({
    slide_name: slideName,
    specimen_id: specimenId,
    pixel_size_um: pixelSizeUm,
    total_nuclei_detected: totalNuclei,
    mean_nuclear_area_um2: meanArea,
    mean_circularity: meanCircularity,
    positive_fraction: posFraction,
    area_std_um2: areaStd,
    median_area_um2: medianArea,
    object_density_per_mm2: cellDensity,
    skeleton_branches: skelResp?.stats.branch_count,
    skeleton_total_length_um: skelResp?.stats.total_length_um,
    skeleton_junctions: skelResp?.stats.junction_count,
    mean_tortuosity: skelResp?.stats.mean_tortuosity,
    notes: notes.trim() || undefined,
  });

  const handleGenerateReport = async () => {
    try {
      setIsProcessing(true);
      setError(null);
      const md = await invoke<string>("workflow_generate_report", {
        input: buildReportInput(),
      });
      setGeneratedReport(md);
      await refreshPipeline();
      notif.success("Quantitative pathology report generated.");
    } catch (e) {
      setError(`Report generation failed: ${String(e)}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSaveReport = async (format: "md" | "html") => {
    try {
      const outPath = await save({
        filters: [
          format === "md"
            ? { name: "Markdown Report", extensions: ["md"] }
            : { name: "Interactive HTML Report", extensions: ["html", "htm"] },
        ],
        defaultPath: defaultExportPath(
          appSettings.reports_dir,
          format === "md" ? `${specimenId}_report.md` : `${specimenId}_morphometry_report.html`
        ),
      });
      if (!outPath) return;
      const content =
        format === "md"
          ? generatedReport || (await invoke<string>("workflow_generate_report", { input: buildReportInput() }))
          : buildMorphometryHtmlReport({
              slideName,
              specimenId,
              pixelSizeUm,
              notes,
              maskPreviewBase64: maskInfo?.preview_base64 ?? null,
              skelResp,
              wsPreviewBase64: wsInfo?.preview_base64 ?? null,
              wsResp,
              pipeline,
              reportInput: buildReportInput(),
              sciHistogramBins: sciHistogram?.bins ?? null,
              histoDeconvStats,
              histoFeatures,
            });
      await invoke("workflow_save_text_file", { filePath: outPath, content });
      notif.success(
        format === "html"
          ? `Saved Interactive HTML Report to ${basename(outPath)}.`
          : `Saved MD report to ${basename(outPath)}.`
      );
    } catch (e) {
      notif.error(`Save report failed: ${String(e)}`);
    }
  };

  const handleExportRois = async (format: "csv" | "ome_xml") => {
    const outPath = await save({
      filters: [
        format === "csv"
          ? { name: "ROI Measurements CSV", extensions: ["csv"] }
          : { name: "OME-XML Annotations", extensions: ["ome.xml", "xml"] },
      ],
      defaultPath: defaultExportPath(
        appSettings.reports_dir,
        format === "csv" ? "workspace_rois.csv" : "workspace_rois.ome.xml"
      ),
    });
    if (!outPath) return;
    try {
      await invoke(format === "csv" ? "export_rois_csv" : "export_rois_ome_xml", {
        slideId: null,
        filePath: outPath,
      });
      notif.success(`Exported Workspace ROIs (${format.toUpperCase()}) to ${basename(outPath)}.`);
    } catch (e) {
      notif.error(`ROI export failed: ${String(e)}`);
    }
  };

  const selectedBranch = skelResp?.stats.branches.find((b) => b.id === selectedBranchId) || null;

  return (
    <div className="flex h-full gap-3 p-3 overflow-hidden">
      {/* Rail Navigation */}
      <div className="w-[56px] shrink-0 glass-panel flex flex-col items-center py-3 gap-2">
        <button
          onClick={() => setActiveTab("skeleton")}
          title="Skeleton & Filament Topology"
          className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
            activeTab === "skeleton"
              ? "bg-[#32D5E8]/20 text-[#32D5E8] shadow-[0_0_16px_rgba(50,213,232,0.25)]"
              : "text-[var(--text-4)] hover:text-[var(--text-2)] hover:bg-white/[0.05]"
          }`}
        >
          <Network size={18} />
        </button>

        <button
          onClick={() => setActiveTab("watershed")}
          title="Watershed Split & Cell Morphometry"
          className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
            activeTab === "watershed"
              ? "bg-[#32D5E8]/20 text-[#32D5E8] shadow-[0_0_16px_rgba(50,213,232,0.25)]"
              : "text-[var(--text-4)] hover:text-[var(--text-2)] hover:bg-white/[0.05]"
          }`}
        >
          <Split size={18} />
        </button>

        <button
          onClick={() => {
            setActiveTab("workflow");
            refreshPipeline();
          }}
          title="Provenance Audit Trail & Reports"
          className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
            activeTab === "workflow"
              ? "bg-[#32D5E8]/20 text-[#32D5E8] shadow-[0_0_16px_rgba(50,213,232,0.25)]"
              : "text-[var(--text-4)] hover:text-[var(--text-2)] hover:bg-white/[0.05]"
          }`}
        >
          <FileText size={18} />
        </button>

        <button
          onClick={() => {
            setActiveTab("sci_histo");
            refreshSciAssets();
          }}
          title="Scientific Image Assets & Histology"
          className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
            activeTab === "sci_histo"
              ? "bg-[#32D5E8]/20 text-[#32D5E8] shadow-[0_0_16px_rgba(50,213,232,0.25)]"
              : "text-[var(--text-4)] hover:text-[var(--text-2)] hover:bg-white/[0.05]"
          }`}
        >
          <FlaskConical size={18} />
        </button>

        <div className="mt-auto">
          <button
            onClick={() => handleSaveReport("html")}
            title="Export Interactive HTML Report"
            className="w-10 h-10 rounded-xl flex items-center justify-center text-[var(--text-4)] hover:text-[#32D5E8] hover:bg-white/[0.05] transition-all cursor-pointer"
          >
            <FileCode2 size={18} />
          </button>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="flex-1 flex gap-3 min-w-0 min-h-0">
        {/* Left Control Sidebar */}
        <div className="w-[330px] shrink-0 glass-panel p-4 flex flex-col gap-3.5 overflow-y-auto">
          <div>
            <h2 style={{ color: "var(--text-1)" }} className="text-[15px] font-semibold flex items-center gap-2">
              <Network size={18} className="text-[#32D5E8]" />
              Morphometry & Reporting
            </h2>
            <p style={{ color: "var(--text-4)" }} className="text-[11px] mt-0.5 capitalize">
              {activeTab === "skeleton"
                ? "Filament Network & Tortuosity"
                : activeTab === "watershed"
                ? "Instance Splitting & Cell Stats"
                : activeTab === "sci_histo"
                ? "Scientific Image Assets & Histology"
                : "Audit Trail & Clinical Report"}
            </p>
          </div>

          <div className="h-[1px]" style={{ background: "var(--border-2)" }} />

          {/* TAB 1 CONTROLS */}
          {activeTab === "skeleton" && (
            <div className="flex flex-col gap-3">
              <div className="glass-card p-2.5 flex flex-col gap-1.5">
                <div className="flex justify-between items-center">
                  <span className="text-[10px] text-[#32D5E8] font-semibold">Vascular / Filament Input</span>
                  {maskInfo && (
                    <span className="text-[9px] font-mono text-[var(--text-4)]">
                      {maskInfo.width}×{maskInfo.height}
                    </span>
                  )}
                </div>
                <p className="text-[11px] truncate text-[var(--text-2)]">
                  {maskPath ? basename(maskPath) : "No image/mask selected"}
                </p>
                <button
                  onClick={async () => {
                    const res = await pickImageAndPreview();
                    if (res) {
                      setMaskPath(res.path);
                      setMaskInfo(res.info);
                      setSkelResp(null);
                    }
                  }}
                  className="btn-glass text-[11px] py-1.5 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload size={12} /> Select Image / Mask
                </button>
              </div>

              <div className="glass-card p-2.5 flex flex-col gap-2">
                <label className="text-[10px] text-[var(--text-4)] flex flex-col gap-1">
                  Binarization Method
                  <select
                    value={skelThreshMode}
                    onChange={(e) => setSkelThreshMode(e.target.value as ThreshMode)}
                    className="glass-input text-[11px] py-1"
                  >
                    <option value="otsu">Otsu Auto-Threshold</option>
                    <option value="triangle">Triangle Auto-Threshold</option>
                    <option value="binary">Strict Binary (&gt;128)</option>
                    <option value="fixed">Manual Cutoff</option>
                  </select>
                </label>

                {skelThreshMode === "fixed" && (
                  <div className="flex items-center gap-2 text-[10px]">
                    <span className="w-16 text-[var(--text-4)]">Cutoff: {skelManualThresh}</span>
                    <input
                      type="range"
                      min={1}
                      max={254}
                      value={skelManualThresh}
                      onChange={(e) => setSkelManualThresh(Number(e.target.value))}
                      className="flex-1"
                    />
                  </div>
                )}

                <label className="flex items-center justify-between text-[11px] text-[var(--text-3)] cursor-pointer">
                  <span>Invert Mask (Dark Filaments)</span>
                  <input type="checkbox" checked={skelInvert} onChange={(e) => setSkelInvert(e.target.checked)} />
                </label>

                <div className="flex justify-between text-[11px] pt-1">
                  <span className="text-[var(--text-4)]">Spur Pruning (&lt; px):</span>
                  <span className="font-mono font-semibold text-[#32D5E8]">{minBranchPx} px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={20}
                  value={minBranchPx}
                  onChange={(e) => setMinBranchPx(Number(e.target.value))}
                  className="w-full"
                />

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-[var(--text-4)]">Scale (µm/px):</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={pixelSizeUm}
                    onChange={(e) => setPixelSizeUm(Math.max(0.01, Number(e.target.value)))}
                    className="glass-input text-[11px] px-2 py-1 w-20 font-mono"
                  />
                </div>
              </div>

              <button
                onClick={handleRunSkeleton}
                disabled={isProcessing || !maskPath}
                className="btn-primary flex items-center justify-center gap-2 py-2.5 text-[12px] font-semibold cursor-pointer"
              >
                <Play size={14} /> Thin & Trace Topology
              </button>

              {skelResp && (
                <button
                  onClick={handleExportBranchesCsv}
                  className="btn-glass flex items-center justify-center gap-1.5 py-2 text-[11px] cursor-pointer"
                >
                  <FileSpreadsheet size={13} /> Export Branches CSV
                </button>
              )}
            </div>
          )}

          {/* TAB 2 CONTROLS */}
          {activeTab === "watershed" && (
            <div className="flex flex-col gap-3">
              <div className="glass-card p-2.5 flex flex-col gap-1.5">
                <div className="flex justify-between items-center">
                  <span className="text-[10px] text-emerald-400 font-semibold">Nuclei / Cell Cluster Image</span>
                  {wsInfo && (
                    <span className="text-[9px] font-mono text-[var(--text-4)]">
                      {wsInfo.width}×{wsInfo.height}
                    </span>
                  )}
                </div>
                <p className="text-[11px] truncate text-[var(--text-2)]">
                  {wsPath ? basename(wsPath) : "No image selected"}
                </p>
                <button
                  onClick={async () => {
                    const res = await pickImageAndPreview();
                    if (res) {
                      setWsPath(res.path);
                      setWsInfo(res.info);
                      setWsResp(null);
                    }
                  }}
                  className="btn-glass text-[11px] py-1.5 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload size={12} /> Select Image / Mask
                </button>
              </div>

              <div className="glass-card p-2.5 flex flex-col gap-2">
                <label className="text-[10px] text-[var(--text-4)] flex flex-col gap-1">
                  Segmentation Threshold
                  <select
                    value={wsThreshMode}
                    onChange={(e) => setWsThreshMode(e.target.value as ThreshMode)}
                    className="glass-input text-[11px] py-1"
                  >
                    <option value="otsu">Otsu Auto-Threshold</option>
                    <option value="triangle">Triangle Auto-Threshold</option>
                    <option value="binary">Strict Binary (&gt;128)</option>
                    <option value="fixed">Manual Cutoff</option>
                  </select>
                </label>

                {wsThreshMode === "fixed" && (
                  <div className="flex items-center gap-2 text-[10px]">
                    <span className="w-16 text-[var(--text-4)]">Cutoff: {wsManualThresh}</span>
                    <input
                      type="range"
                      min={1}
                      max={254}
                      value={wsManualThresh}
                      onChange={(e) => setWsManualThresh(Number(e.target.value))}
                      className="flex-1"
                    />
                  </div>
                )}

                <label className="flex items-center justify-between text-[11px] text-[var(--text-3)] cursor-pointer">
                  <span>Invert (Dark H&E Nuclei)</span>
                  <input type="checkbox" checked={wsInvert} onChange={(e) => setWsInvert(e.target.checked)} />
                </label>

                <div className="flex justify-between text-[11px] pt-1">
                  <span className="text-[var(--text-4)]">Seed Min Distance:</span>
                  <span className="font-mono font-semibold text-[#32D5E8]">{minSeedDist.toFixed(1)} px</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={15}
                  step={0.5}
                  value={minSeedDist}
                  onChange={(e) => setMinSeedDist(Number(e.target.value))}
                  className="w-full"
                />

                <div className="flex justify-between text-[11px] pt-1">
                  <span className="text-[var(--text-4)]">Noise Filter (Min Area):</span>
                  <span className="font-mono font-semibold text-[#32D5E8]">{minAreaPx} px</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={120}
                  value={minAreaPx}
                  onChange={(e) => setMinAreaPx(Number(e.target.value))}
                  className="w-full"
                />

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-[var(--text-4)]">Scale (µm/px):</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={pixelSizeUm}
                    onChange={(e) => setPixelSizeUm(Math.max(0.01, Number(e.target.value)))}
                    className="glass-input text-[11px] px-2 py-1 w-20 font-mono"
                  />
                </div>
              </div>

              <button
                onClick={handleRunWatershed}
                disabled={isProcessing || !wsPath}
                className="btn-primary flex items-center justify-center gap-2 py-2.5 text-[12px] font-semibold cursor-pointer"
              >
                <Play size={14} /> Run Watershed & Morphometry
              </button>

              {wsResp && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={handleExportCellsCsv}
                    className="btn-glass flex items-center justify-center gap-1 py-1.5 text-[10px] cursor-pointer"
                  >
                    <FileSpreadsheet size={12} /> Cells CSV
                  </button>
                  <button
                    onClick={() => setActiveTab("workflow")}
                    className="btn-glass flex items-center justify-center gap-1 py-1.5 text-[10px] text-[#32D5E8] cursor-pointer"
                  >
                    <ArrowRightCircle size={12} /> Open Report
                  </button>
                </div>
              )}
            </div>
          )}

          {/* TAB 3 CONTROLS */}
          {activeTab === "workflow" && (
            <div className="flex flex-col gap-2.5">
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[10px] text-[var(--text-4)] flex flex-col gap-1">
                  Slide Name
                  <input
                    type="text"
                    value={slideName}
                    onChange={(e) => setSlideName(e.target.value)}
                    className="glass-input text-[11px] px-2 py-1"
                  />
                </label>
                <label className="text-[10px] text-[var(--text-4)] flex flex-col gap-1">
                  Specimen ID
                  <input
                    type="text"
                    value={specimenId}
                    onChange={(e) => setSpecimenId(e.target.value)}
                    className="glass-input text-[11px] px-2 py-1"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="text-[10px] text-[var(--text-4)] flex flex-col gap-1">
                  Total Nuclei
                  <input
                    type="number"
                    value={totalNuclei}
                    onChange={(e) => setTotalNuclei(Number(e.target.value))}
                    className="glass-input text-[11px] px-2 py-1 font-mono"
                  />
                </label>
                <label className="text-[10px] text-[var(--text-4)] flex flex-col gap-1">
                  Mean Area (µm²)
                  <input
                    type="number"
                    step="0.1"
                    value={meanArea}
                    onChange={(e) => setMeanArea(Number(e.target.value))}
                    className="glass-input text-[11px] px-2 py-1 font-mono"
                  />
                </label>
                <label className="text-[10px] text-[var(--text-4)] flex flex-col gap-1">
                  Circularity (0–1)
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    max={1}
                    value={meanCircularity}
                    onChange={(e) => setMeanCircularity(Number(e.target.value))}
                    className="glass-input text-[11px] px-2 py-1 font-mono"
                  />
                </label>
                <label className="text-[10px] text-[var(--text-4)] flex flex-col gap-1">
                  Positive Fraction
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    max={1}
                    value={posFraction}
                    onChange={(e) => setPosFraction(Number(e.target.value))}
                    className="glass-input text-[11px] px-2 py-1 font-mono"
                  />
                </label>
              </div>

              <label className="text-[10px] text-[var(--text-4)] flex flex-col gap-1">
                Pathologist Observations
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional diagnostic remarks..."
                  className="glass-input text-[11px] p-2 resize-none"
                />
              </label>

              <button
                onClick={handleGenerateReport}
                disabled={isProcessing}
                className="btn-primary flex items-center justify-center gap-2 py-2.5 text-[12px] font-semibold cursor-pointer"
              >
                <Sparkles size={14} /> Generate Clinical Report
              </button>

              <div className="glass-card p-2.5 flex flex-col gap-1.5">
                <span className="text-[10px] font-semibold text-[var(--text-3)]">Workspace ROI Exports</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => handleExportRois("csv")}
                    className="btn-glass py-1.5 text-[10px] flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <FileSpreadsheet size={11} /> ROIs CSV
                  </button>
                  <button
                    onClick={() => handleExportRois("ome_xml")}
                    className="btn-glass py-1.5 text-[10px] flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <FileCode2 size={11} /> OME-XML
                  </button>
                </div>
              </div>

              <div className="glass-card p-2.5 flex flex-col gap-1.5">
                <span className="text-[10px] font-semibold text-[var(--text-3)]">Record Manual Audit Step</span>
                <input
                  value={manualStepCmd}
                  onChange={(e) => setManualStepCmd(e.target.value)}
                  placeholder="Step name"
                  className="glass-input text-[10.5px] px-2 py-1 font-mono"
                />
                <input
                  value={manualStepParams}
                  onChange={(e) => setManualStepParams(e.target.value)}
                  placeholder='{"note":"..."}'
                  className="glass-input text-[10px] px-2 py-1 font-mono"
                />
                <button
                  onClick={async () => {
                    try {
                      let parsedParams: unknown = { note: manualStepParams };
                      try {
                        parsedParams = JSON.parse(manualStepParams);
                      } catch {
                        // keep string wrapper
                      }
                      await invoke("workflow_record_step", {
                        params: {
                          command: manualStepCmd.trim() || "manual_step",
                          parameters: parsedParams,
                          execution_ms: 0,
                          success: true,
                        },
                      });
                      await refreshPipeline();
                      notif.success("Recorded workflow audit step.");
                    } catch (e) {
                      setError(`Record step failed: ${String(e)}`);
                    }
                  }}
                  className="btn-glass py-1.5 text-[10px] flex items-center justify-center gap-1 text-[#32D5E8]"
                >
                  <Plus size={11} /> Append Provenance Step
                </button>
              </div>
            </div>
          )}

          {/* TAB 4 CONTROLS: SCI-IMAGE & HISTOLOGY */}
          {activeTab === "sci_histo" && (
            <div className="flex flex-col gap-3">
              <button
                onClick={async () => {
                  try {
                    const sel = await open({
                      multiple: false,
                      filters: [{ name: "Images", extensions: IMAGE_EXTS }],
                    });
                    if (typeof sel !== "string") return;
                    const asset = await invoke<SciImageAssetDto>("sci_image_open", {
                      path: sel,
                      pixelSizeUm: pixelSizeUm || null,
                    });
                    await refreshSciAssets(asset.asset_id);
                    notif.success(`Opened scientific asset: ${asset.asset_name}`);
                  } catch (e) {
                    setError(String(e));
                  }
                }}
                className="btn-accent flex items-center justify-center gap-2 py-2 text-xs font-bold"
              >
                <Upload size={13} /> Open Scientific Asset
              </button>

              {sciAssets.length > 0 && (
                <div className="glass-card p-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-semibold text-[#32D5E8]">Loaded Assets ({sciAssets.length})</span>
                    {activeAssetId && (
                      <button
                        onClick={async () => {
                          await invoke("sci_image_close_asset", { assetId: activeAssetId });
                          setSciHistogram(null);
                          setPxValues(null);
                          await refreshSciAssets();
                        }}
                        className="text-[10px] text-red-400 hover:underline"
                      >
                        Close Selected
                      </button>
                    )}
                  </div>
                  <select
                    value={activeAssetId}
                    onChange={(e) => setActiveAssetId(e.target.value)}
                    className="glass-input w-full text-[11px]"
                  >
                    {sciAssets.map((a) => (
                      <option key={a.asset_id} value={a.asset_id}>
                        {a.asset_name} ({a.dimensions.width}×{a.dimensions.height})
                      </option>
                    ))}
                  </select>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      onClick={async () => {
                        try {
                          await invoke("sci_image_set_calibration", {
                            assetId: activeAssetId,
                            pixelSizeX: pixelSizeUm,
                            pixelSizeY: pixelSizeUm,
                            unitName: "µm",
                          });
                          await refreshSciAssets(activeAssetId);
                          notif.success(`Applied ${pixelSizeUm} µm/px to asset.`);
                        } catch (e) {
                          setError(String(e));
                        }
                      }}
                      className="btn-glass py-1 text-[10px]"
                    >
                      Set Calib ({pixelSizeUm}µm)
                    </button>
                    <button
                      onClick={async () => {
                        try {
                          const hist = await invoke<SciHistogramDto>("sci_image_get_histogram", {
                            assetId: activeAssetId,
                            binCount: 64,
                          });
                          setSciHistogram(hist);
                        } catch (e) {
                          setError(String(e));
                        }
                      }}
                      className="btn-glass py-1 text-[10px]"
                    >
                      Histogram
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 text-[10px]">
                    <input
                      type="number"
                      min={0}
                      value={pxInspectX}
                      onChange={(e) => setPxInspectX(Number(e.target.value))}
                      className="glass-input w-16 text-[10px]"
                      placeholder="X"
                    />
                    <input
                      type="number"
                      min={0}
                      value={pxInspectY}
                      onChange={(e) => setPxInspectY(Number(e.target.value))}
                      className="glass-input w-16 text-[10px]"
                      placeholder="Y"
                    />
                    <button
                      onClick={async () => {
                        try {
                          const vals = await invoke<number[]>("sci_image_get_pixel", {
                            assetId: activeAssetId,
                            x: pxInspectX,
                            y: pxInspectY,
                          });
                          setPxValues(vals);
                        } catch (e) {
                          setError(String(e));
                        }
                      }}
                      className="btn-glass flex-1 py-1 text-[10px]"
                    >
                      Read Pixel
                    </button>
                  </div>
                </div>
              )}

              <div className="glass-card p-2.5 space-y-2">
                <span className="text-[10px] font-semibold text-emerald-400">Histology Engine Commands</span>
                <label className="text-[10px] text-[var(--text-4)] flex items-center justify-between gap-2">
                  <span>Tissue Threshold: {tissueThreshold}</span>
                  <input
                    type="range"
                    min={150}
                    max={250}
                    value={tissueThreshold}
                    onChange={(e) => setTissueThreshold(Number(e.target.value))}
                    className="w-28"
                  />
                </label>
                <button
                  disabled={!activeAssetId}
                  onClick={async () => {
                    try {
                      const derived = await invoke<SciImageAssetDto>("histo_detect_tissue", {
                        assetId: activeAssetId,
                        threshold: tissueThreshold,
                      });
                      setLabelAssetId(derived.asset_id);
                      await refreshSciAssets(activeAssetId);
                      notif.success(`Created tissue mask asset: ${derived.asset_name}`);
                    } catch (e) {
                      setError(String(e));
                    }
                  }}
                  className="btn-glass w-full py-1.5 text-[10.5px] disabled:opacity-40"
                >
                  Detect Tissue Mask (`histo_detect_tissue`)
                </button>
                <button
                  disabled={!activeAssetId}
                  onClick={async () => {
                    try {
                      const res = await invoke<
                        Array<{ stain_name: string; optical_density: number[]; width: number; height: number }>
                      >("histo_deconvolve", {
                        assetId: activeAssetId,
                        stains: [
                          { name: "Hematoxylin", r: 0.644, g: 0.716, b: 0.267 },
                          { name: "Eosin", r: 0.093, g: 0.954, b: 0.283 },
                        ],
                      });
                      setHistoDeconvStats(
                        res.map((ch) => ({
                          stain_name: ch.stain_name,
                          width: ch.width,
                          height: ch.height,
                          mean_od:
                            ch.optical_density.length > 0
                              ? ch.optical_density.reduce((a, b) => a + Math.max(0, b), 0) /
                                ch.optical_density.length
                              : 0,
                        }))
                      );
                      notif.success("Completed Beer-Lambert stain deconvolution.");
                    } catch (e) {
                      setError(String(e));
                    }
                  }}
                  className="btn-glass w-full py-1.5 text-[10.5px] disabled:opacity-40"
                >
                  Deconvolve H&E (`histo_deconvolve`)
                </button>
                <button
                  disabled={!activeAssetId || !(labelAssetId || activeAssetId)}
                  onClick={async () => {
                    try {
                      const feats = await invoke<HistoMorphFeatureDto[]>("histo_extract_morphometry", {
                        labelsAssetId: labelAssetId || activeAssetId,
                        intensityAssetId: activeAssetId,
                        calibration: {
                          pixel_size_x: pixelSizeUm,
                          pixel_size_y: pixelSizeUm,
                          pixel_size_z: 1,
                          unit_name: "µm",
                          source: "UserDefined",
                          origin_x: 0,
                          origin_y: 0,
                          is_calibrated: true,
                        },
                      });
                      setHistoFeatures(feats);
                      notif.success(`Extracted ${feats.length} morphometry feature(s).`);
                    } catch (e) {
                      setError(String(e));
                    }
                  }}
                  className="btn-glass w-full py-1.5 text-[10.5px] text-[#32D5E8] disabled:opacity-40"
                >
                  Extract Morphometry (`histo_extract_morphometry`)
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right Analytics & Dashboard */}
        <div className="flex-1 glass-panel p-4 flex flex-col min-w-0 min-h-0">
          {error && (
            <div className="mb-3 p-2.5 rounded-xl flex items-center gap-2 text-[11px] bg-red-500/10 border border-red-500/20 text-red-400 shrink-0">
              <AlertCircle size={14} />
              <span className="flex-1">{error}</span>
              <button onClick={() => setError(null)} className="opacity-60 hover:opacity-100 cursor-pointer">
                ×
              </button>
            </div>
          )}

          {/* ================= SKELETON VIEWPORT ================= */}
          {activeTab === "skeleton" && (
            <div className="flex-1 flex flex-col gap-3 min-h-0">
              <div className="flex items-center justify-between shrink-0">
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setSkelViewMode("overlay")}
                    className={`px-3 py-1 rounded-lg text-[11px] font-medium border cursor-pointer ${
                      skelViewMode === "overlay"
                        ? "bg-[#32D5E8]/15 border-[#32D5E8]/40 text-[#32D5E8]"
                        : "bg-white/[0.03] border-white/[0.07] text-[var(--text-4)]"
                    }`}
                  >
                    Topology Overlay
                  </button>
                  <button
                    onClick={() => setSkelViewMode("skeleton")}
                    className={`px-3 py-1 rounded-lg text-[11px] font-medium border cursor-pointer ${
                      skelViewMode === "skeleton"
                        ? "bg-[#32D5E8]/15 border-[#32D5E8]/40 text-[#32D5E8]"
                        : "bg-white/[0.03] border-white/[0.07] text-[var(--text-4)]"
                    }`}
                  >
                    Isolated Skeleton + Nodes
                  </button>
                </div>
                <div className="flex items-center gap-3 text-[10px] text-[var(--text-4)]">
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-[#32D5E8]" /> Slab
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-amber-400" /> Junction
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-[#F16B75]" /> Endpoint
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 flex-[1.15] min-h-[210px]">
                <div className="glass-card p-2 flex items-center justify-center relative overflow-hidden">
                  <span className="absolute top-2 left-2 text-[10px] font-semibold text-[#32D5E8] bg-black/65 px-2 py-0.5 rounded z-10">
                    Source Image
                  </span>
                  {maskInfo ? (
                    <img src={maskInfo.preview_base64} alt="Mask" className="max-w-full max-h-full object-contain rounded" />
                  ) : (
                    <span className="text-[11px] text-[var(--text-5)]">Select image or binary mask</span>
                  )}
                </div>

                <div className="glass-card p-2 flex items-center justify-center relative overflow-hidden">
                  <span className="absolute top-2 left-2 text-[10px] font-semibold text-emerald-400 bg-black/65 px-2 py-0.5 rounded z-10">
                    {skelViewMode === "overlay" ? "Topology Overlay" : "Isolated Skeleton Graph"}
                  </span>
                  {skelResp ? (
                    <div className="relative inline-flex max-w-full max-h-full">
                      <img
                        src={skelViewMode === "overlay" ? skelResp.overlay_base64 : skelResp.skeleton_only_base64}
                        alt="Skeleton"
                        className="max-w-full max-h-[245px] object-contain rounded"
                      />
                      {selectedBranch && selectedBranch.points.length > 1 && (
                        <svg
                          viewBox={`0 0 ${skelResp.width} ${skelResp.height}`}
                          className="absolute inset-0 w-full h-full pointer-events-none"
                        >
                          <polyline
                            fill="none"
                            stroke="#FACC15"
                            strokeWidth={Math.max(2, skelResp.width / 120)}
                            points={selectedBranch.points.map((p) => `${p.x},${p.y}`).join(" ")}
                          />
                        </svg>
                      )}
                    </div>
                  ) : (
                    <span className="text-[11px] text-[var(--text-5)]">Run skeletonization to trace branches</span>
                  )}
                </div>
              </div>

              {/* Topology Metrics + Branch Table */}
              <div className="flex-1 min-h-0 glass-card p-3.5 overflow-y-auto">
                {skelResp ? (
                  <div className="flex flex-col gap-3">
                    <div className="grid grid-cols-3 md:grid-cols-6 gap-2">
                      <StatBox label="Branches" value={`${skelResp.stats.branch_count}`} color="text-[#32D5E8]" />
                      <StatBox
                        label="Total Length"
                        value={`${skelResp.stats.total_length_um.toFixed(1)} µm`}
                        color="text-emerald-400"
                      />
                      <StatBox label="Junctions" value={`${skelResp.stats.junction_count}`} color="text-amber-400" />
                      <StatBox label="Endpoints" value={`${skelResp.stats.endpoint_count}`} color="text-[#F16B75]" />
                      <StatBox
                        label="Mean Branch"
                        value={`${skelResp.stats.mean_branch_length_um.toFixed(1)} µm`}
                        color="text-purple-400"
                      />
                      <StatBox
                        label="Tortuosity"
                        value={skelResp.stats.mean_tortuosity.toFixed(3)}
                        color="text-[var(--text-1)]"
                      />
                    </div>

                    <div className="bg-black/25 rounded-xl border border-white/10 max-h-40 overflow-y-auto">
                      <table className="w-full text-[10px] font-mono">
                        <thead className="bg-white/[0.04] text-[var(--text-4)] sticky top-0">
                          <tr>
                            <th className="text-left px-2.5 py-1.5">Branch</th>
                            <th className="text-left px-2.5 py-1.5">Start → End (px)</th>
                            <th className="text-right px-2.5 py-1.5">Length</th>
                            <th className="text-right px-2.5 py-1.5">Tortuosity</th>
                          </tr>
                        </thead>
                        <tbody>
                          {skelResp.stats.branches.slice(0, 120).map((b) => (
                            <tr
                              key={b.id}
                              onClick={() => setSelectedBranchId(b.id === selectedBranchId ? null : b.id)}
                              className={`border-t border-white/[0.05] cursor-pointer transition-colors ${
                                selectedBranchId === b.id ? "bg-[#FACC15]/15 text-[#FACC15]" : "hover:bg-white/[0.04] text-[var(--text-2)]"
                              }`}
                            >
                              <td className="px-2.5 py-1 font-semibold">
                                #{b.id} {b.is_closed_loop ? "(Loop)" : ""}
                              </td>
                              <td className="px-2.5 py-1 text-[var(--text-4)]">
                                ({b.start.x},{b.start.y}) → ({b.end.x},{b.end.y})
                              </td>
                              <td className="px-2.5 py-1 text-right text-emerald-400">{b.length_um.toFixed(1)} µm</td>
                              <td className="px-2.5 py-1 text-right text-amber-400">{b.tortuosity.toFixed(2)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-6 text-[var(--text-5)] text-[12px]">
                    Load a mask or brightfield vessel image and click "Thin & Trace Topology".
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ================= WATERSHED & MORPHOMETRY VIEWPORT ================= */}
          {activeTab === "watershed" && (
            <div className="flex-1 flex flex-col gap-3 min-h-0">
              <div className="flex items-center justify-between shrink-0">
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      { id: "labels", label: "Split Instances Overlay" },
                      { id: "edt", label: "Distance Transform (EDT)" },
                      { id: "source", label: "Original Input" },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      onClick={() => setWsViewMode(m.id)}
                      disabled={m.id !== "source" && !wsResp}
                      className={`px-3 py-1 rounded-lg text-[11px] font-medium border disabled:opacity-35 cursor-pointer ${
                        wsViewMode === m.id
                          ? "bg-[#32D5E8]/15 border-[#32D5E8]/40 text-[#32D5E8]"
                          : "bg-white/[0.03] border-white/[0.07] text-[var(--text-4)]"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                {wsResp && (
                  <span className="text-[10px] font-mono text-[var(--text-4)]">
                    Thresh: {wsResp.summary.threshold_used} • {wsResp.summary.filtered_noise_count} noise specks dropped
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 flex-[1.1] min-h-[210px]">
                <div className="md:col-span-2 glass-card p-2 flex items-center justify-center relative overflow-hidden">
                  {wsResp && wsViewMode === "labels" ? (
                    <img src={wsResp.labels_overlay_base64} alt="Watershed Labels" className="max-w-full max-h-full object-contain rounded" />
                  ) : wsResp && wsViewMode === "edt" ? (
                    <img src={wsResp.edt_heatmap_base64} alt="EDT Heatmap" className="max-w-full max-h-full object-contain rounded" />
                  ) : wsInfo ? (
                    <img src={wsInfo.preview_base64} alt="Watershed Input" className="max-w-full max-h-full object-contain rounded" />
                  ) : (
                    <span className="text-[11px] text-[var(--text-5)]">Select nuclei image or binary mask</span>
                  )}
                </div>

                {/* Area Distribution Histogram */}
                <div className="glass-card p-3 flex flex-col justify-between">
                  <span className="text-[10px] font-semibold text-[var(--text-3)]">Cell Area Distribution (µm²)</span>
                  {wsResp && wsResp.summary.area_hist_counts.length > 0 ? (
                    <div className="flex-1 flex flex-col justify-end pt-2">
                      <div className="flex items-end gap-1 h-32">
                        {wsResp.summary.area_hist_counts.map((cnt, idx) => {
                          const maxC = Math.max(...wsResp.summary.area_hist_counts, 1);
                          return (
                            <div
                              key={idx}
                              title={`≥ ${wsResp.summary.area_hist_labels[idx]} µm²: ${cnt} cells`}
                              className="flex-1 flex flex-col items-center justify-end h-full"
                            >
                              <div
                                className="w-full bg-emerald-400/75 hover:bg-emerald-400 rounded-t transition-all"
                                style={{ height: `${Math.max(4, (cnt / maxC) * 100)}%` }}
                              />
                            </div>
                          );
                        })}
                      </div>
                      <div className="flex justify-between text-[8.5px] font-mono text-[var(--text-5)] mt-1">
                        <span>{wsResp.summary.area_hist_labels[0]}</span>
                        <span>Median: {wsResp.summary.median_area_um2.toFixed(1)} µm²</span>
                      </div>
                    </div>
                  ) : (
                    <span className="text-[11px] text-[var(--text-5)] m-auto">No distribution yet</span>
                  )}
                </div>
              </div>

              {/* Population Summary + Per-Cell Table */}
              <div className="flex-1 min-h-0 glass-card p-3.5 overflow-y-auto">
                {wsResp ? (
                  <div className="flex flex-col gap-3">
                    <div className="grid grid-cols-3 md:grid-cols-6 gap-2">
                      <StatBox label="Cells Split" value={`${wsResp.summary.cell_count}`} color="text-emerald-400" />
                      <StatBox label="Mean Area" value={`${wsResp.summary.mean_area_um2.toFixed(1)} µm²`} color="text-[#32D5E8]" />
                      <StatBox label="Std Area" value={`±${wsResp.summary.std_area_um2.toFixed(1)} µm²`} color="text-amber-400" />
                      <StatBox label="Circularity" value={wsResp.summary.mean_circularity.toFixed(3)} color="text-purple-400" />
                      <StatBox label="Density" value={`${wsResp.summary.density_per_mm2.toFixed(0)}/mm²`} color="text-[#32D5E8]" />
                      <StatBox label="Mean Int." value={wsResp.summary.mean_intensity.toFixed(1)} color="text-[var(--text-1)]" />
                    </div>

                    <div className="bg-black/25 rounded-xl border border-white/10 max-h-40 overflow-y-auto">
                      <table className="w-full text-[10px] font-mono">
                        <thead className="bg-white/[0.04] text-[var(--text-4)] sticky top-0">
                          <tr>
                            <th className="text-left px-2.5 py-1.5">Cell #</th>
                            <th className="text-right px-2.5 py-1.5">Area (µm²)</th>
                            <th className="text-right px-2.5 py-1.5">Perim (µm)</th>
                            <th className="text-right px-2.5 py-1.5">Circ.</th>
                            <th className="text-right px-2.5 py-1.5">Diam (µm)</th>
                            <th className="text-right px-2.5 py-1.5">Mean Int</th>
                          </tr>
                        </thead>
                        <tbody>
                          {wsResp.cells.slice(0, 150).map((c) => (
                            <tr key={c.cell_id} className="border-t border-white/[0.05] hover:bg-white/[0.04] text-[var(--text-2)]">
                              <td className="px-2.5 py-1 text-emerald-400 font-semibold">#{c.cell_id}</td>
                              <td className="px-2.5 py-1 text-right">{c.area_um2.toFixed(2)}</td>
                              <td className="px-2.5 py-1 text-right">{c.perimeter_um.toFixed(2)}</td>
                              <td className="px-2.5 py-1 text-right text-amber-400">{c.circularity.toFixed(3)}</td>
                              <td className="px-2.5 py-1 text-right">{c.equiv_diameter_um.toFixed(2)}</td>
                              <td className="px-2.5 py-1 text-right text-[#32D5E8]">{c.mean_intensity.toFixed(1)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-6 text-[var(--text-5)] text-[12px]">
                    Load a nuclei/cell image and click "Run Watershed & Morphometry" to split touching cells and measure shapes.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ================= WORKFLOW AUDIT TRAIL & REPORTING ================= */}
          {activeTab === "workflow" && (
            <div className="flex-1 flex flex-col gap-3 min-h-0">
              {/* Audit Trail Section */}
              <div className="glass-card p-3 flex flex-col gap-2 max-h-[210px]">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-[var(--text-2)] flex items-center gap-2">
                    Audit Trail Provenance ({pipeline?.steps.length ?? 0} steps)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={refreshPipeline}
                      className="btn-glass px-2 py-1 text-[10px] flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw size={11} /> Refresh
                    </button>
                    <button
                      onClick={async () => {
                        await invoke("workflow_clear_pipeline");
                        await refreshPipeline();
                        notif.info("Workflow history cleared.");
                      }}
                      className="btn-glass px-2 py-1 text-[10px] text-[#F16B75] flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 size={11} /> Clear
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto bg-black/25 rounded-lg border border-white/[0.07]">
                  {pipeline && pipeline.steps.length > 0 ? (
                    <table className="w-full text-[10px] font-mono">
                      <thead className="bg-white/[0.04] text-[var(--text-4)] sticky top-0">
                        <tr>
                          <th className="text-left px-2.5 py-1">#</th>
                          <th className="text-left px-2.5 py-1">Command</th>
                          <th className="text-right px-2.5 py-1">Duration</th>
                          <th className="text-right px-2.5 py-1">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pipeline.steps.map((s, idx) => (
                          <tr key={s.id} className="border-t border-white/[0.05] text-[var(--text-2)]">
                            <td className="px-2.5 py-1 text-[var(--text-4)]">{idx + 1}</td>
                            <td className="px-2.5 py-1 text-[#32D5E8]">{s.command}</td>
                            <td className="px-2.5 py-1 text-right">{s.execution_ms.toFixed(1)} ms</td>
                            <td className="px-2.5 py-1 text-right">
                              <span className={s.success ? "text-emerald-400" : "text-[#F16B75]"}>
                                {s.success ? "OK" : "ERR"}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <div className="text-center py-4 text-[11px] text-[var(--text-5)]">
                      Run Skeleton or Watershed analyses to automatically populate provenance steps.
                    </div>
                  )}
                </div>
              </div>

              {/* Generated Clinical Report Preview */}
              <div className="flex-1 min-h-0 glass-card p-3.5 flex flex-col gap-2.5">
                <div className="flex flex-wrap justify-between items-center gap-2 shrink-0">
                  <h3 className="text-[12px] font-semibold text-[var(--text-2)] flex items-center gap-2">
                    <FileText size={15} className="text-[#32D5E8]" />
                    Quantitative Pathology Report
                  </h3>
                  <div className="flex items-center gap-1.5">
                    {generatedReport && (
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(generatedReport);
                          notif.success("Markdown copied to clipboard.");
                        }}
                        className="btn-glass text-[10px] py-1 px-2 flex items-center gap-1 cursor-pointer"
                      >
                        <Copy size={11} /> Copy
                      </button>
                    )}
                    <button
                      onClick={() => handleSaveReport("md")}
                      className="btn-glass text-[10px] py-1 px-2 flex items-center gap-1 cursor-pointer"
                    >
                      <Download size={11} /> Save .MD
                    </button>
                    <button
                      onClick={() => handleSaveReport("html")}
                      className="btn-glass text-[10px] py-1 px-2 flex items-center gap-1 text-[#32D5E8] cursor-pointer"
                    >
                      <Download size={11} /> Save .HTML
                    </button>
                  </div>
                </div>

                {generatedReport ? (
                  <pre className="flex-1 p-3 bg-black/40 rounded-xl font-mono text-[11px] text-[var(--text-2)] overflow-auto whitespace-pre-wrap border border-white/10">
                    {generatedReport}
                  </pre>
                ) : (
                  <div className="flex-1 flex items-center justify-center text-[var(--text-5)] text-[12px]">
                    Click "Generate Clinical Report" to synthesize morphometry, topology & audit trail.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ================= SCI-IMAGE & HISTOLOGY DASHBOARD ================= */}
          {activeTab === "sci_histo" && (
            <div className="flex-1 flex flex-col gap-3 min-h-0 overflow-y-auto">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="glass-card p-3 space-y-2">
                  <div className="text-xs font-semibold text-[#E8EEF8]">Active Asset Inspection</div>
                  {activeAssetId ? (
                    (() => {
                      const a = sciAssets.find((x) => x.asset_id === activeAssetId);
                      if (!a) return null;
                      return (
                        <div className="text-[11px] font-mono space-y-1 text-[var(--text-3)]">
                          <div>Name: <span className="text-[#E8EEF8]">{a.asset_name}</span></div>
                          <div>Dims: {a.dimensions.width} × {a.dimensions.height} ({a.dimensions.channels} ch)</div>
                          <div>Type: {a.pixel_type} • Color: {a.color_model}</div>
                          {pxValues && (
                            <div className="text-[#32D5E8]">
                              Pixel ({pxInspectX}, {pxInspectY}): [{pxValues.map((v) => v.toFixed(1)).join(", ")}]
                            </div>
                          )}
                        </div>
                      );
                    })()
                  ) : (
                    <div className="text-xs text-[var(--text-5)]">Open a scientific image asset to inspect buffers.</div>
                  )}
                </div>

                <div className="glass-card p-3 space-y-2">
                  <div className="text-xs font-semibold text-[#E8EEF8]">Intensity Histogram</div>
                  {sciHistogram && sciHistogram.bins.length > 0 ? (
                    <svg viewBox="0 0 256 60" className="w-full h-16 bg-black/30 rounded-lg p-1">
                      {sciHistogram.bins.map((b, i) => {
                        const maxB = Math.max(1, ...sciHistogram.bins);
                        const h = (b / maxB) * 54;
                        const w = 256 / sciHistogram.bins.length;
                        return (
                          <rect
                            key={i}
                            x={i * w}
                            y={58 - h}
                            width={Math.max(1, w - 0.5)}
                            height={h}
                            fill="#32D5E8"
                            fillOpacity={0.75}
                          />
                        );
                      })}
                    </svg>
                  ) : (
                    <div className="text-xs text-[var(--text-5)]">Click Histogram on an active asset.</div>
                  )}
                </div>
              </div>

              {histoDeconvStats.length > 0 && (
                <div className="glass-card p-3 space-y-1.5">
                  <div className="text-xs font-semibold text-[#E8EEF8]">Deconvolution Channel Optical Density</div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {histoDeconvStats.map((d) => (
                      <StatBox
                        key={d.stain_name}
                        label={d.stain_name}
                        value={`Mean OD: ${d.mean_od.toFixed(4)}`}
                        color="text-[#32D5E8]"
                      />
                    ))}
                  </div>
                </div>
              )}

              {histoFeatures.length > 0 && (
                <div className="glass-card p-3 flex-1 min-h-0 flex flex-col">
                  <div className="text-xs font-semibold text-[#E8EEF8] mb-2">
                    Extracted Morphometry Features ({histoFeatures.length})
                  </div>
                  <div className="flex-1 overflow-auto">
                    <table className="w-full text-[11px] font-mono">
                      <thead className="bg-white/[0.04] text-[var(--text-4)]">
                        <tr>
                          <th className="text-left px-2 py-1">ID</th>
                          <th className="text-right px-2 py-1">Area (px²)</th>
                          <th className="text-right px-2 py-1">Area (µm²)</th>
                          <th className="text-right px-2 py-1">Circ</th>
                          <th className="text-right px-2 py-1">Intensity</th>
                        </tr>
                      </thead>
                      <tbody>
                        {histoFeatures.slice(0, 100).map((f) => (
                          <tr key={f.cell_id} className="border-t border-white/[0.05] text-[var(--text-2)]">
                            <td className="px-2 py-1">{f.cell_id}</td>
                            <td className="px-2 py-1 text-right">{f.area_px.toFixed(1)}</td>
                            <td className="px-2 py-1 text-right">{f.area_microns?.toFixed(2) ?? "—"}</td>
                            <td className="px-2 py-1 text-right">{f.circularity.toFixed(3)}</td>
                            <td className="px-2 py-1 text-right">{f.mean_intensity.toFixed(1)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function StatBox({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div className="bg-white/[0.04] p-2.5 rounded-xl border border-white/10">
      <p className="text-[9.5px] text-[var(--text-4)] truncate">{label}</p>
      <p className={`text-[15px] font-bold font-mono mt-0.5 truncate ${color}`}>{value}</p>
    </div>
  );
}
