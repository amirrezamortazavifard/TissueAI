import { useState, useEffect, useRef, useCallback, MouseEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { useActiveDocumentSync, type DocumentLoadGuard } from "../../hooks/useActiveDocumentSync";
import {
  Compass,
  GitFork,
  Upload,
  Play,
  AlertCircle,
  Layers,
  BarChart3,
  Trash2,
  Wand2,
  Download,
  Crosshair,
  SlidersHorizontal,
  Eye,
  RotateCcw,
  FileCode2,
} from "lucide-react";
import { useNotification } from "../../contexts/NotificationContext";
import { useAppSettings } from "../../hooks/useAppSettings";
import { defaultExportPath } from "../../lib/exportPath";
import { getSessionValue, setSessionValue } from "../../lib/workspaceSession";
import { buildSpatialHtmlReport } from "./spatial/spatialHtmlReport";
import {
  ColocFullResponse,
  DirectionalityFullResponse,
  SpatialImageInfo,
} from "../../types/spatial-analysis";
import {
  LandmarkPair,
  RegistrationFullResponse,
} from "../../types/registration";

type ActiveTab = "colocalization" | "directionality" | "registration";
type ColocMode = "dual" | "single";
type ChannelKey = "luma" | "r" | "g" | "b";
type RegModel = "affine" | "similarity" | "rigid";
type RegCompareView = "side" | "blend" | "checkerboard" | "difference" | "anaglyph";

const IMAGE_EXTS = ["png", "jpg", "jpeg", "bmp", "tif", "tiff", "webp"];
const basename = (p: string | null) => (p ? p.split(/[/\\]/).pop() || p : "");

interface SpatialAnalysisSessionState {
  activeTab: ActiveTab;
  colocMode: ColocMode;
  ch1Path: string | null;
  ch2Path: string | null;
  singleColocPath: string | null;
  ch1Channel: ChannelKey;
  ch2Channel: ChannelKey;
  useAutoCostes: boolean;
  manualT1: number;
  manualT2: number;
  colocResp: ColocFullResponse | null;
  colocView: "panels" | "overlay" | "cyto";
  dirPath: string | null;
  numBins: number;
  overlayAlpha: number;
  drawVectors: boolean;
  showOverlayImg: boolean;
  dirRoi: [number, number, number, number] | null;
  dirResp: DirectionalityFullResponse | null;
  fixedPath: string | null;
  movingPath: string | null;
  regModel: RegModel;
  autoAlign: boolean;
  checkerSize: number;
  blendOpacity: number;
  regView: RegCompareView;
  landmarks: LandmarkPair[];
  regResp: RegistrationFullResponse | null;
}

export default function SpatialAnalysis() {
  const notif = useNotification();
  const appSettings = useAppSettings((s) => s.settings);
  const initialSession = useRef(
    getSessionValue<Partial<SpatialAnalysisSessionState>>("tab:spatial_analysis", {})
  ).current;

  const [activeTab, setActiveTab] = useState<ActiveTab>(
    () => initialSession.activeTab ?? "colocalization"
  );
  const [error, setError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  // ================= TAB 1: COLOCALIZATION =================
  const [colocMode, setColocMode] = useState<ColocMode>(() => initialSession.colocMode ?? "dual");
  const [ch1Path, setCh1Path] = useState<string | null>(() => initialSession.ch1Path ?? null);
  const [ch2Path, setCh2Path] = useState<string | null>(() => initialSession.ch2Path ?? null);
  const [singleColocPath, setSingleColocPath] = useState<string | null>(
    () => initialSession.singleColocPath ?? null
  );
  const [ch1Info, setCh1Info] = useState<SpatialImageInfo | null>(null);
  const [ch2Info, setCh2Info] = useState<SpatialImageInfo | null>(null);
  const [singleInfo, setSingleInfo] = useState<SpatialImageInfo | null>(null);
  const [ch1Channel, setCh1Channel] = useState<ChannelKey>(() => initialSession.ch1Channel ?? "r");
  const [ch2Channel, setCh2Channel] = useState<ChannelKey>(() => initialSession.ch2Channel ?? "g");
  const [useAutoCostes, setUseAutoCostes] = useState<boolean>(
    () => initialSession.useAutoCostes ?? true
  );
  const [manualT1, setManualT1] = useState<number>(() => initialSession.manualT1 ?? 40);
  const [manualT2, setManualT2] = useState<number>(() => initialSession.manualT2 ?? 40);
  const [colocResp, setColocResp] = useState<ColocFullResponse | null>(
    () => initialSession.colocResp ?? null
  );
  const [colocView, setColocView] = useState<"panels" | "overlay" | "cyto">(
    () => initialSession.colocView ?? "panels"
  );

  // ================= TAB 2: DIRECTIONALITY =================
  const [dirPath, setDirPath] = useState<string | null>(() => initialSession.dirPath ?? null);
  const [dirInfo, setDirInfo] = useState<SpatialImageInfo | null>(null);
  const [numBins, setNumBins] = useState<number>(() => initialSession.numBins ?? 36);
  const [overlayAlpha, setOverlayAlpha] = useState<number>(
    () => initialSession.overlayAlpha ?? 0.55
  );
  const [drawVectors, setDrawVectors] = useState<boolean>(
    () => initialSession.drawVectors ?? true
  );
  const [showOverlayImg, setShowOverlayImg] = useState<boolean>(
    () => initialSession.showOverlayImg ?? true
  );
  const [dirRoi, setDirRoi] = useState<[number, number, number, number] | null>(
    () => initialSession.dirRoi ?? null
  );
  const [dragRoiStart, setDragRoiStart] = useState<{ x: number; y: number } | null>(null);
  const [dirResp, setDirResp] = useState<DirectionalityFullResponse | null>(
    () => initialSession.dirResp ?? null
  );
  const dirImgRef = useRef<HTMLImageElement>(null);

  // ================= TAB 3: REGISTRATION =================
  const [fixedPath, setFixedPath] = useState<string | null>(
    () => initialSession.fixedPath ?? null
  );
  const [movingPath, setMovingPath] = useState<string | null>(
    () => initialSession.movingPath ?? null
  );
  const [fixedInfo, setFixedInfo] = useState<SpatialImageInfo | null>(null);
  const [movingInfo, setMovingInfo] = useState<SpatialImageInfo | null>(null);
  const [regModel, setRegModel] = useState<RegModel>(() => initialSession.regModel ?? "rigid");
  const [autoAlign, setAutoAlign] = useState<boolean>(() => initialSession.autoAlign ?? false);
  const [checkerSize, setCheckerSize] = useState<number>(() => initialSession.checkerSize ?? 64);
  const [blendOpacity, setBlendOpacity] = useState<number>(
    () => initialSession.blendOpacity ?? 0.5
  );
  const [regView, setRegView] = useState<RegCompareView>(() => initialSession.regView ?? "side");
  const [pickingPhase, setPickingPhase] = useState<"fixed" | "moving">("fixed");
  const [pendingTarget, setPendingTarget] = useState<{ x: number; y: number } | null>(null);
  const [landmarks, setLandmarks] = useState<LandmarkPair[]>(
    () => initialSession.landmarks ?? []
  );
  const [regResp, setRegResp] = useState<RegistrationFullResponse | null>(
    () => initialSession.regResp ?? null
  );
  const fixedImgRef = useRef<HTMLImageElement>(null);
  const movingImgRef = useRef<HTMLImageElement>(null);

  const loadPreviewViaRust = useCallback(async (path: string): Promise<SpatialImageInfo> => {
    return invoke<SpatialImageInfo>("spatial_load_image_preview", {
      path,
      maxDim: 1024,
    });
  }, []);

  const loadSeqRef = useRef(0);

  const loadDocumentIntoSpatial = useCallback(
    async (path: string, guard?: DocumentLoadGuard) => {
      const seq = ++loadSeqRef.current;
      const isStillCurrent = () =>
        loadSeqRef.current === seq && (guard ? guard.isCurrent() : true);
      try {
        const info = await loadPreviewViaRust(path);
        if (!isStillCurrent()) return;
        setDirPath(path);
        setDirInfo(info);
        setDirResp(null);
        setDirRoi(null);
        setSingleColocPath(path);
        setSingleInfo(info);
        setColocResp(null);
        if (!fixedPath) {
          setFixedPath(path);
          setFixedInfo(info);
        }
      } catch {
        /* ignore preview errors */
      }
    },
    [loadPreviewViaRust, fixedPath]
  );

  const handleClearDocument = useCallback(() => {
    loadSeqRef.current += 1;
    setDirPath(null);
    setDirInfo(null);
    setDirResp(null);
    setDirRoi(null);
    setSingleColocPath(null);
    setSingleInfo(null);
    setColocResp(null);
  }, []);

  const { notifyDocumentOpened } = useActiveDocumentSync(
    dirPath ?? singleColocPath ?? fixedPath,
    loadDocumentIntoSpatial,
    handleClearDocument
  );

  // Restore previews for any saved file paths on mount
  useEffect(() => {
    let cancelled = false;
    const restorePreview = (path: string | null, setter: (info: SpatialImageInfo) => void) => {
      if (!path) return;
      loadPreviewViaRust(path)
        .then((info) => {
          if (!cancelled) setter(info);
        })
        .catch(() => {});
    };
    restorePreview(initialSession.ch1Path ?? null, setCh1Info);
    restorePreview(initialSession.ch2Path ?? null, setCh2Info);
    restorePreview(initialSession.singleColocPath ?? null, setSingleInfo);
    restorePreview(initialSession.dirPath ?? null, setDirInfo);
    restorePreview(initialSession.fixedPath ?? null, setFixedInfo);
    restorePreview(initialSession.movingPath ?? null, setMovingInfo);
    return () => {
      cancelled = true;
    };
  }, []);

  // Continuously checkpoint SpatialAnalysis tab state
  useEffect(() => {
    setSessionValue<SpatialAnalysisSessionState>("tab:spatial_analysis", {
      activeTab,
      colocMode,
      ch1Path,
      ch2Path,
      singleColocPath,
      ch1Channel,
      ch2Channel,
      useAutoCostes,
      manualT1,
      manualT2,
      colocResp,
      colocView,
      dirPath,
      numBins,
      overlayAlpha,
      drawVectors,
      showOverlayImg,
      dirRoi,
      dirResp,
      fixedPath,
      movingPath,
      regModel,
      autoAlign,
      checkerSize,
      blendOpacity,
      regView,
      landmarks,
      regResp,
    });
  }, [
    activeTab,
    colocMode,
    ch1Path,
    ch2Path,
    singleColocPath,
    ch1Channel,
    ch2Channel,
    useAutoCostes,
    manualT1,
    manualT2,
    colocResp,
    colocView,
    dirPath,
    numBins,
    overlayAlpha,
    drawVectors,
    showOverlayImg,
    dirRoi,
    dirResp,
    fixedPath,
    movingPath,
    regModel,
    autoAlign,
    checkerSize,
    blendOpacity,
    regView,
    landmarks,
    regResp,
  ]);

  const pickFile = async (): Promise<string | null> => {
    const sel = await open({
      multiple: false,
      filters: [{ name: "Images", extensions: IMAGE_EXTS }],
    });
    return typeof sel === "string" ? sel : null;
  };

  // ---------------- TAB 1 HANDLERS ----------------
  const handleRunColocalization = async () => {
    if (colocMode === "dual" && (!ch1Path || !ch2Path)) {
      setError("Please select both Channel 1 and Channel 2 images.");
      return;
    }
    if (colocMode === "single" && !singleColocPath) {
      setError("Please select a multi-channel RGB image.");
      return;
    }
    try {
      setIsProcessing(true);
      setError(null);
      const resp = await invoke<ColocFullResponse>("spatial_coloc_analyze_files", {
        ch1Path: colocMode === "dual" ? ch1Path : null,
        ch2Path: colocMode === "dual" ? ch2Path : null,
        singlePath: colocMode === "single" ? singleColocPath : null,
        ch1Channel: colocMode === "dual" ? "luma" : ch1Channel,
        ch2Channel: colocMode === "dual" ? "luma" : ch2Channel,
        manualT1: useAutoCostes ? null : manualT1,
        manualT2: useAutoCostes ? null : manualT2,
      });
      setColocResp(resp);
      setManualT1(resp.result.costes_threshold_ch1);
      setManualT2(resp.result.costes_threshold_ch2);
      if (resp.resized_ch2) {
        notif.info(`Channel 2 was resized to match ${resp.width}×${resp.height} px.`);
      } else {
        notif.success("Colocalization analysis completed.");
      }
    } catch (e) {
      setError(`Colocalization analysis failed: ${String(e)}`);
    } finally {
      setIsProcessing(false);
    }
  };

  // ---------------- TAB 2 HANDLERS ----------------
  const toImageCoords = (
    e: MouseEvent<HTMLImageElement>,
    naturalW: number,
    naturalH: number
  ): { x: number; y: number } => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const ry = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    return {
      x: Math.round(rx * naturalW),
      y: Math.round(ry * naturalH),
    };
  };

  const handleRunDirectionality = async () => {
    if (!dirPath) {
      setError("Please select an image for directionality analysis.");
      return;
    }
    try {
      setIsProcessing(true);
      setError(null);
      const resp = await invoke<DirectionalityFullResponse>("spatial_directionality_analyze_file", {
        path: dirPath,
        numBins,
        roi: dirRoi,
        overlayAlpha,
        drawVectors,
      });
      setDirResp(resp);
      notif.success("Directionality analysis completed.");
    } catch (e) {
      setError(`Directionality failed: ${String(e)}`);
    } finally {
      setIsProcessing(false);
    }
  };

  // ---------------- TAB 3 HANDLERS ----------------
  const handlePickFixedPoint = (e: MouseEvent<HTMLImageElement>) => {
    if (!fixedInfo || autoAlign) return;
    const pt = toImageCoords(e, fixedInfo.width, fixedInfo.height);
    setPendingTarget(pt);
    setPickingPhase("moving");
    notif.info(`Fixed #${landmarks.length + 1} set at (${pt.x}, ${pt.y}). Now click matching point on Moving.`);
  };

  const handlePickMovingPoint = (e: MouseEvent<HTMLImageElement>) => {
    if (!movingInfo || autoAlign) return;
    const pt = toImageCoords(e, movingInfo.width, movingInfo.height);
    if (!pendingTarget) {
      notif.info("Click on Fixed Reference first to place target point.");
      setPickingPhase("fixed");
      return;
    }
    setLandmarks((prev) => [...prev, { source: pt, target: pendingTarget }]);
    setPendingTarget(null);
    setPickingPhase("fixed");
  };

  const handleRunRegistration = async () => {
    if (!fixedPath || !movingPath) {
      setError("Please select both Fixed Reference and Moving images.");
      return;
    }
    if (!autoAlign) {
      const minPts = regModel === "affine" ? 3 : 2;
      if (landmarks.length < minPts) {
        setError(
          `${regModel.toUpperCase()} landmark registration requires at least ${minPts} landmark pairs (currently ${landmarks.length}). Place points interactively or enable Auto-Align.`
        );
        return;
      }
    }
    try {
      setIsProcessing(true);
      setError(null);
      const resp = await invoke<RegistrationFullResponse>("reg_run_alignment_files", {
        fixedPath,
        movingPath,
        pairs: landmarks,
        model: autoAlign && regModel === "affine" ? "rigid" : regModel,
        autoAlign,
        checkerSize,
      });
      setRegResp(resp);
      if (regView === "side") setRegView("checkerboard");
      notif.success(
        `Alignment completed (NCC: ${resp.metrics.ncc.toFixed(4)}, Rot: ${resp.decomposition.rotation_deg.toFixed(2)}°)`
      );
    } catch (e) {
      setError(`Registration failed: ${String(e)}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSaveAligned = async () => {
    if (!regResp) return;
    const outPath = await save({
      filters: [
        { name: "PNG Image", extensions: ["png"] },
        { name: "TIFF Image", extensions: ["tif", "tiff"] },
        { name: "JPEG Image", extensions: ["jpg", "jpeg"] },
      ],
      defaultPath: defaultExportPath(appSettings.reports_dir, "aligned_slide.png"),
    });
    if (!outPath) return;
    try {
      await invoke("reg_save_aligned_image", {
        base64Data: regResp.aligned_base64,
        savePath: outPath,
      });
      notif.success(`Saved aligned image to ${basename(outPath)}`);
    } catch (e) {
      notif.error(`Save failed: ${String(e)}`);
    }
  };

  const handleExportReport = async () => {
    const payload =
      activeTab === "colocalization"
        ? colocResp?.result
        : activeTab === "directionality"
        ? dirResp?.result
        : regResp
        ? {
            metrics: regResp.metrics,
            transform: regResp.transform,
            decomposition: regResp.decomposition,
            residuals: regResp.residuals,
          }
        : null;
    if (!payload) return;
    const outPath = await save({
      filters: [{ name: "JSON Report", extensions: ["json"] }],
      defaultPath: defaultExportPath(appSettings.reports_dir, `spatial_${activeTab}_report.json`),
    });
    if (!outPath) return;
    try {
      await invoke("write_text_file", {
        path: outPath,
        content: JSON.stringify(payload, null, 2),
      }).catch(async () => {
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = basename(outPath);
        a.click();
      });
      notif.success(`Exported ${activeTab} report.`);
    } catch (e) {
      notif.error(`Export failed: ${String(e)}`);
    }
  };

  const handleExportHtmlReport = async () => {
    if (!colocResp && !dirResp && !regResp) return;
    const outPath = await save({
      filters: [{ name: "Interactive HTML Report", extensions: ["html", "htm"] }],
      defaultPath: defaultExportPath(appSettings.reports_dir, `spatial_${activeTab}_report.html`),
    });
    if (!outPath) return;
    try {
      const html = buildSpatialHtmlReport({
        activeTab,
        ch1Name: colocMode === "dual" ? basename(ch1Path) : `${basename(singleColocPath)} (${ch1Channel.toUpperCase()})`,
        ch2Name: colocMode === "dual" ? basename(ch2Path) : `${basename(singleColocPath)} (${ch2Channel.toUpperCase()})`,
        ch1Info: colocMode === "dual" ? ch1Info : singleInfo,
        ch2Info: colocMode === "dual" ? ch2Info : singleInfo,
        colocResp,
        dirName: basename(dirPath),
        dirInfo,
        dirResp,
        fixedName: basename(fixedPath),
        movingName: basename(movingPath),
        fixedInfo,
        movingInfo,
        regModel,
        landmarks,
        regResp,
      });
      await invoke("write_text_file", { path: outPath, content: html });
      notif.success("Interactive Spatial HTML report saved.");
    } catch (e) {
      notif.error(`HTML export failed: ${String(e)}`);
    }
  };

  return (
    <div className="flex h-full gap-3 p-3 overflow-hidden">
      {/* Navigation Rail */}
      <div className="w-[56px] shrink-0 glass-panel flex flex-col items-center py-3 gap-2">
        <button
          onClick={() => setActiveTab("colocalization")}
          title="Colocalization (Pearson, Costes, Manders, Cytofluorogram)"
          className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
            activeTab === "colocalization"
              ? "bg-[#32D5E8]/20 text-[#32D5E8] shadow-[0_0_16px_rgba(50,213,232,0.25)]"
              : "text-[var(--text-4)] hover:text-[var(--text-2)] hover:bg-white/[0.05]"
          }`}
        >
          <Layers size={18} />
        </button>

        <button
          onClick={() => setActiveTab("directionality")}
          title="Fiber Directionality, Rose Plot & Anisotropy"
          className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
            activeTab === "directionality"
              ? "bg-[#32D5E8]/20 text-[#32D5E8] shadow-[0_0_16px_rgba(50,213,232,0.25)]"
              : "text-[var(--text-4)] hover:text-[var(--text-2)] hover:bg-white/[0.05]"
          }`}
        >
          <Compass size={18} />
        </button>

        <button
          onClick={() => setActiveTab("registration")}
          title="Interactive & Auto Image Registration"
          className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
            activeTab === "registration"
              ? "bg-[#32D5E8]/20 text-[#32D5E8] shadow-[0_0_16px_rgba(50,213,232,0.25)]"
              : "text-[var(--text-4)] hover:text-[var(--text-2)] hover:bg-white/[0.05]"
          }`}
        >
          <GitFork size={18} />
        </button>

        <div className="mt-auto">
          <button
            onClick={handleExportHtmlReport}
            disabled={!colocResp && !dirResp && !regResp}
            title="Export Interactive HTML Report"
            className="w-10 h-10 rounded-xl flex items-center justify-center text-[var(--text-4)] hover:text-[#32D5E8] hover:bg-white/[0.05] disabled:opacity-30 transition-all cursor-pointer"
          >
            <FileCode2 size={18} />
          </button>
        </div>
      </div>

      {/* Main Split Body */}
      <div className="flex-1 flex gap-3 min-w-0 min-h-0">
        {/* Left Control Sidebar */}
        <div className="w-[330px] shrink-0 glass-panel p-4 flex flex-col gap-3.5 overflow-y-auto">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 style={{ color: "var(--text-1)" }} className="text-[15px] font-semibold flex items-center gap-2">
                <Compass size={18} className="text-[#32D5E8]" />
                Spatial & Alignment
              </h2>
              <p style={{ color: "var(--text-4)" }} className="text-[11px] mt-0.5 capitalize">
                {activeTab} Workstation
              </p>
            </div>
            {(colocResp || dirResp || regResp) && (
              <div className="flex items-center gap-1">
                <button
                  onClick={handleExportHtmlReport}
                  className="btn-accent px-2 py-1 text-[10px] flex items-center gap-1 cursor-pointer"
                  title="Export Interactive HTML Report"
                >
                  <FileCode2 size={11} /> HTML
                </button>
                <button
                  onClick={handleExportReport}
                  className="btn-glass px-2 py-1 text-[10px] flex items-center gap-1 cursor-pointer"
                  title="Export Quantitative Report JSON"
                >
                  <Download size={11} /> JSON
                </button>
              </div>
            )}
          </div>

          <div className="h-[1px]" style={{ background: "var(--border-2)" }} />

          {/* ================= TAB 1 CONTROLS ================= */}
          {activeTab === "colocalization" && (
            <div className="flex flex-col gap-3">
              <div className="flex rounded-lg bg-white/[0.04] p-0.5 border border-white/[0.07]">
                <button
                  onClick={() => setColocMode("dual")}
                  className={`flex-1 py-1.5 rounded-md text-[11px] font-medium transition-all cursor-pointer ${
                    colocMode === "dual" ? "bg-[#32D5E8]/20 text-[#32D5E8]" : "text-[var(--text-4)]"
                  }`}
                >
                  Two Images
                </button>
                <button
                  onClick={() => setColocMode("single")}
                  className={`flex-1 py-1.5 rounded-md text-[11px] font-medium transition-all cursor-pointer ${
                    colocMode === "single" ? "bg-[#32D5E8]/20 text-[#32D5E8]" : "text-[var(--text-4)]"
                  }`}
                >
                  Single RGB Split
                </button>
              </div>

              {colocMode === "dual" ? (
                <>
                  <div className="glass-card p-2.5 flex flex-col gap-1.5">
                    <div className="flex justify-between items-center">
                      <span className="text-[10px] text-[#E879F9] font-semibold">Channel 1 (Magenta)</span>
                      {ch1Info && (
                        <span className="text-[9px] font-mono text-[var(--text-4)]">
                          {ch1Info.width}×{ch1Info.height}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] truncate text-[var(--text-2)]">
                      {ch1Path ? basename(ch1Path) : "No file selected"}
                    </p>
                    <button
                      onClick={async () => {
                        const sel = await pickFile();
                        if (sel) {
                          setCh1Path(sel);
                          setCh1Info(await loadPreviewViaRust(sel));
                        }
                      }}
                      className="btn-glass text-[11px] py-1.5 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Upload size={12} /> Select Ch1
                    </button>
                  </div>

                  <div className="glass-card p-2.5 flex flex-col gap-1.5">
                    <div className="flex justify-between items-center">
                      <span className="text-[10px] text-emerald-400 font-semibold">Channel 2 (Green)</span>
                      {ch2Info && (
                        <span className="text-[9px] font-mono text-[var(--text-4)]">
                          {ch2Info.width}×{ch2Info.height}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] truncate text-[var(--text-2)]">
                      {ch2Path ? basename(ch2Path) : "No file selected"}
                    </p>
                    <button
                      onClick={async () => {
                        const sel = await pickFile();
                        if (sel) {
                          setCh2Path(sel);
                          setCh2Info(await loadPreviewViaRust(sel));
                        }
                      }}
                      className="btn-glass text-[11px] py-1.5 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Upload size={12} /> Select Ch2
                    </button>
                  </div>
                </>
              ) : (
                <div className="glass-card p-2.5 flex flex-col gap-2">
                  <span className="text-[10px] text-[#32D5E8] font-semibold">RGB Fluorescence / Brightfield Image</span>
                  <p className="text-[11px] truncate text-[var(--text-2)]">
                    {singleColocPath ? basename(singleColocPath) : "No file selected"}
                  </p>
                  <button
                    onClick={async () => {
                      const sel = await pickFile();
                      if (sel) {
                        setSingleColocPath(sel);
                        setSingleInfo(await loadPreviewViaRust(sel));
                      }
                    }}
                    className="btn-glass text-[11px] py-1.5 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Upload size={12} /> Open Composite Image
                  </button>
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <label className="text-[10px] text-[var(--text-4)] flex flex-col gap-1">
                      Channel A
                      <select
                        value={ch1Channel}
                        onChange={(e) => setCh1Channel(e.target.value as ChannelKey)}
                        className="glass-input text-[11px] py-1"
                      >
                        <option value="r">Red</option>
                        <option value="g">Green</option>
                        <option value="b">Blue</option>
                        <option value="luma">Luminance</option>
                      </select>
                    </label>
                    <label className="text-[10px] text-[var(--text-4)] flex flex-col gap-1">
                      Channel B
                      <select
                        value={ch2Channel}
                        onChange={(e) => setCh2Channel(e.target.value as ChannelKey)}
                        className="glass-input text-[11px] py-1"
                      >
                        <option value="r">Red</option>
                        <option value="g">Green</option>
                        <option value="b">Blue</option>
                        <option value="luma">Luminance</option>
                      </select>
                    </label>
                  </div>
                </div>
              )}

              {/* Thresholding Controls */}
              <div className="glass-card p-2.5 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold text-[var(--text-3)] flex items-center gap-1">
                    <SlidersHorizontal size={11} /> Manders Thresholding
                  </span>
                  <label className="flex items-center gap-1.5 text-[10px] text-[#32D5E8] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useAutoCostes}
                      onChange={(e) => setUseAutoCostes(e.target.checked)}
                    />
                    Costes Auto
                  </label>
                </div>
                {!useAutoCostes && (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 text-[10px]">
                      <span className="w-10 text-[var(--text-4)]">T1: {manualT1}</span>
                      <input
                        type="range"
                        min={1}
                        max={250}
                        value={manualT1}
                        onChange={(e) => setManualT1(Number(e.target.value))}
                        className="flex-1"
                      />
                    </div>
                    <div className="flex items-center gap-2 text-[10px]">
                      <span className="w-10 text-[var(--text-4)]">T2: {manualT2}</span>
                      <input
                        type="range"
                        min={1}
                        max={250}
                        value={manualT2}
                        onChange={(e) => setManualT2(Number(e.target.value))}
                        className="flex-1"
                      />
                    </div>
                  </div>
                )}
              </div>

              <button
                onClick={handleRunColocalization}
                disabled={isProcessing || (colocMode === "dual" ? !ch1Path || !ch2Path : !singleColocPath)}
                className="btn-primary flex items-center justify-center gap-2 py-2.5 text-[12px] font-semibold cursor-pointer"
              >
                <Play size={14} /> Run Colocalization Analysis
              </button>
            </div>
          )}

          {/* ================= TAB 2 CONTROLS ================= */}
          {activeTab === "directionality" && (
            <div className="flex flex-col gap-3">
              <div className="glass-card p-2.5 flex flex-col gap-1.5">
                <div className="flex justify-between items-center">
                  <span className="text-[10px] text-purple-400 font-semibold">Collagen / Fiber Image</span>
                  {dirInfo && (
                    <span className="text-[9px] font-mono text-[var(--text-4)]">
                      {dirInfo.width}×{dirInfo.height}
                    </span>
                  )}
                </div>
                <p className="text-[11px] truncate text-[var(--text-2)]">
                  {dirPath ? basename(dirPath) : "No file selected"}
                </p>
                <button
                  onClick={async () => {
                    const sel = await pickFile();
                    if (sel) {
                      setDirPath(sel);
                      notifyDocumentOpened(sel);
                      setDirRoi(null);
                      setDirResp(null);
                      setDirInfo(await loadPreviewViaRust(sel));
                    }
                  }}
                  className="btn-glass text-[11px] py-1.5 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload size={12} /> Select Fiber Image
                </button>
              </div>

              <div className="glass-card p-2.5 flex flex-col gap-2">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[var(--text-4)]">Histogram Bins</span>
                  <span className="font-mono font-semibold text-[#32D5E8]">{numBins}</span>
                </div>
                <input
                  type="range"
                  min={12}
                  max={72}
                  step={6}
                  value={numBins}
                  onChange={(e) => setNumBins(Number(e.target.value))}
                  className="w-full"
                />

                <div className="flex justify-between text-[11px] pt-1">
                  <span className="text-[var(--text-4)]">Vector Map Opacity</span>
                  <span className="font-mono font-semibold text-[#32D5E8]">{Math.round(overlayAlpha * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(overlayAlpha * 100)}
                  onChange={(e) => setOverlayAlpha(Number(e.target.value) / 100)}
                  className="w-full"
                />

                <label className="flex items-center justify-between text-[11px] text-[var(--text-3)] pt-1 cursor-pointer">
                  <span>Draw Quiver Arrows</span>
                  <input
                    type="checkbox"
                    checked={drawVectors}
                    onChange={(e) => setDrawVectors(e.target.checked)}
                  />
                </label>
              </div>

              <div className="glass-card p-2.5 flex items-center justify-between text-[10px]">
                <span className="text-[var(--text-4)]">
                  {dirRoi ? `ROI: ${dirRoi[2]}×${dirRoi[3]} @ (${dirRoi[0]},${dirRoi[1]})` : "Drag on image for ROI crop (optional)"}
                </span>
                {dirRoi && (
                  <button
                    onClick={() => setDirRoi(null)}
                    className="text-[#F16B75] hover:underline flex items-center gap-0.5 cursor-pointer"
                  >
                    <RotateCcw size={10} /> Full
                  </button>
                )}
              </div>

              <button
                onClick={handleRunDirectionality}
                disabled={isProcessing || !dirPath}
                className="btn-primary flex items-center justify-center gap-2 py-2.5 text-[12px] font-semibold cursor-pointer"
              >
                <Play size={14} /> Analyze Fiber Orientation
              </button>
            </div>
          )}

          {/* ================= TAB 3 CONTROLS ================= */}
          {activeTab === "registration" && (
            <div className="flex flex-col gap-3">
              <div className="glass-card p-2.5 flex flex-col gap-1">
                <div className="flex justify-between items-center">
                  <span className="text-[10px] text-[#32D5E8] font-semibold">Fixed Reference (Target)</span>
                  {fixedInfo && (
                    <span className="text-[9px] font-mono text-[var(--text-4)]">
                      {fixedInfo.width}×{fixedInfo.height}
                    </span>
                  )}
                </div>
                <p className="text-[11px] truncate text-[var(--text-2)]">
                  {fixedPath ? basename(fixedPath) : "Not selected"}
                </p>
                <button
                  onClick={async () => {
                    const sel = await pickFile();
                    if (sel) {
                      setFixedPath(sel);
                      notifyDocumentOpened(sel);
                      setFixedInfo(await loadPreviewViaRust(sel));
                      setRegResp(null);
                    }
                  }}
                  className="btn-glass text-[11px] py-1.5 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload size={12} /> Select Fixed Slide
                </button>
              </div>

              <div className="glass-card p-2.5 flex flex-col gap-1">
                <div className="flex justify-between items-center">
                  <span className="text-[10px] text-amber-400 font-semibold">Moving Slide (To Align)</span>
                  {movingInfo && (
                    <span className="text-[9px] font-mono text-[var(--text-4)]">
                      {movingInfo.width}×{movingInfo.height}
                    </span>
                  )}
                </div>
                <p className="text-[11px] truncate text-[var(--text-2)]">
                  {movingPath ? basename(movingPath) : "Not selected"}
                </p>
                <button
                  onClick={async () => {
                    const sel = await pickFile();
                    if (sel) {
                      setMovingPath(sel);
                      setMovingInfo(await loadPreviewViaRust(sel));
                      setRegResp(null);
                    }
                  }}
                  className="btn-glass text-[11px] py-1.5 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload size={12} /> Select Moving Slide
                </button>
              </div>

              {/* Transform & Alignment Strategy */}
              <div className="glass-card p-2.5 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold text-[var(--text-3)]">Alignment Strategy</span>
                  <label className="flex items-center gap-1.5 text-[10px] text-[#32D5E8] font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoAlign}
                      onChange={(e) => setAutoAlign(e.target.checked)}
                    />
                    <Wand2 size={11} /> Auto-Align (NCC)
                  </label>
                </div>

                <label className="text-[10px] text-[var(--text-4)] flex flex-col gap-1">
                  Transform Model
                  <select
                    value={regModel}
                    onChange={(e) => setRegModel(e.target.value as RegModel)}
                    className="glass-input text-[11px] py-1"
                  >
                    <option value="rigid">Rigid (Rotation + Shift, ≥2 pts)</option>
                    <option value="similarity">Similarity (+ Uniform Scale, ≥2 pts)</option>
                    {!autoAlign && <option value="affine">Affine (+ Shear/Anisotropic, ≥3 pts)</option>}
                  </select>
                </label>
              </div>

              {/* Interactive Landmark List */}
              {!autoAlign && (
                <div className="glass-card p-2.5 flex flex-col gap-1.5 text-[10px]">
                  <div className="flex justify-between items-center">
                    <span className="font-semibold text-[var(--text-3)] flex items-center gap-1">
                      <Crosshair size={11} className="text-[#32D5E8]" />
                      Landmarks ({landmarks.length})
                    </span>
                    {landmarks.length > 0 && (
                      <button
                        onClick={() => {
                          setLandmarks([]);
                          setPendingTarget(null);
                          setPickingPhase("fixed");
                        }}
                        className="text-[#F16B75] hover:underline flex items-center gap-0.5 cursor-pointer"
                      >
                        <Trash2 size={10} /> Clear
                      </button>
                    )}
                  </div>
                  <p className="text-[10px] text-[#32D5E8]/90 bg-[#32D5E8]/10 px-2 py-1 rounded border border-[#32D5E8]/20">
                    {pickingPhase === "fixed"
                      ? `Step 1: Click point #${landmarks.length + 1} on Fixed Reference`
                      : `Step 2: Click matching point #${landmarks.length + 1} on Moving Slide`}
                  </p>
                  <div className="max-h-28 overflow-y-auto flex flex-col gap-1 pr-0.5">
                    {landmarks.map((lm, idx) => {
                      const resErr = regResp?.residuals.per_pair_errors[idx];
                      return (
                        <div
                          key={idx}
                          className="flex justify-between items-center text-[var(--text-3)] bg-white/[0.04] px-2 py-1 rounded font-mono text-[9.5px]"
                        >
                          <span>
                            #{idx + 1}: ({Math.round(lm.target.x)},{Math.round(lm.target.y)}) ← ({Math.round(lm.source.x)},{Math.round(lm.source.y)})
                          </span>
                          <div className="flex items-center gap-1.5">
                            {resErr !== undefined && (
                              <span className="text-emerald-400">{resErr.toFixed(1)}px</span>
                            )}
                            <button
                              onClick={() => setLandmarks((p) => p.filter((_, i) => i !== idx))}
                              className="text-[#F16B75]/80 hover:text-[#F16B75] cursor-pointer"
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <button
                onClick={handleRunRegistration}
                disabled={isProcessing || !fixedPath || !movingPath}
                className="btn-primary flex items-center justify-center gap-2 py-2.5 text-[12px] font-semibold cursor-pointer"
              >
                <Play size={14} /> {autoAlign ? "Run Auto Alignment" : "Estimate & Align Slide"}
              </button>

              {regResp && (
                <button
                  onClick={handleSaveAligned}
                  className="btn-glass flex items-center justify-center gap-1.5 py-2 text-[11px] font-medium cursor-pointer"
                >
                  <Download size={13} /> Save Aligned Image
                </button>
              )}
            </div>
          )}
        </div>

        {/* ================= RIGHT WORKSPACE & ANALYTICS ================= */}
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

          {/* VIEWPORT: COLOCALIZATION */}
          {activeTab === "colocalization" && (
            <div className="flex-1 flex flex-col gap-3 min-h-0">
              <div className="flex items-center justify-between shrink-0">
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      { id: "panels", label: "Channels + PDM" },
                      { id: "overlay", label: "Magenta/Green Overlay" },
                      { id: "cyto", label: "2D Cytofluorogram" },
                    ] as const
                  ).map((v) => (
                    <button
                      key={v.id}
                      onClick={() => setColocView(v.id)}
                      className={`px-3 py-1 rounded-lg text-[11px] font-medium border transition-all cursor-pointer ${
                        colocView === v.id
                          ? "bg-[#32D5E8]/15 border-[#32D5E8]/40 text-[#32D5E8]"
                          : "bg-white/[0.03] border-white/[0.07] text-[var(--text-4)] hover:text-[var(--text-2)]"
                      }`}
                    >
                      {v.label}
                    </button>
                  ))}
                </div>
                {colocResp && (
                  <span className="text-[10px] font-mono text-[var(--text-4)]">
                    {colocResp.width} × {colocResp.height} px • {colocResp.result.sample_count.toLocaleString()} samples
                  </span>
                )}
              </div>

              {colocView === "panels" && (
                <div className="grid grid-cols-3 gap-3 flex-[1.2] min-h-[220px]">
                  <div className="glass-card p-2 flex flex-col items-center justify-center relative overflow-hidden">
                    <span className="absolute top-2 left-2 text-[10px] font-semibold text-[#E879F9] bg-black/60 px-2 py-0.5 rounded z-10">
                      Channel 1 ({colocMode === "single" ? ch1Channel.toUpperCase() : "Ch1"})
                    </span>
                    {(colocMode === "dual" ? ch1Info?.preview_base64 : singleInfo?.preview_base64) ? (
                      <img
                        src={colocMode === "dual" ? ch1Info?.preview_base64 : singleInfo?.preview_base64}
                        alt="Ch1"
                        className="max-w-full max-h-full object-contain rounded"
                      />
                    ) : (
                      <span className="text-[11px] text-[var(--text-5)]">Select Channel 1</span>
                    )}
                  </div>

                  <div className="glass-card p-2 flex flex-col items-center justify-center relative overflow-hidden">
                    <span className="absolute top-2 left-2 text-[10px] font-semibold text-emerald-400 bg-black/60 px-2 py-0.5 rounded z-10">
                      Channel 2 ({colocMode === "single" ? ch2Channel.toUpperCase() : "Ch2"})
                    </span>
                    {(colocMode === "dual" ? ch2Info?.preview_base64 : singleInfo?.preview_base64) ? (
                      <img
                        src={colocMode === "dual" ? ch2Info?.preview_base64 : singleInfo?.preview_base64}
                        alt="Ch2"
                        className="max-w-full max-h-full object-contain rounded"
                      />
                    ) : (
                      <span className="text-[11px] text-[var(--text-5)]">Select Channel 2</span>
                    )}
                  </div>

                  <div className="glass-card p-2 flex flex-col items-center justify-center relative overflow-hidden">
                    <span className="absolute top-2 left-2 text-[10px] font-semibold text-amber-400 bg-black/60 px-2 py-0.5 rounded z-10">
                      PDM Heatmap (+Coloc / -Segreg)
                    </span>
                    {colocResp ? (
                      <img src={colocResp.pdm_base64} alt="PDM" className="max-w-full max-h-full object-contain rounded" />
                    ) : (
                      <span className="text-[11px] text-[var(--text-5)]">Run analysis to view PDM</span>
                    )}
                  </div>
                </div>
              )}

              {colocView === "overlay" && (
                <div className="flex-[1.2] min-h-[220px] glass-card p-3 flex items-center justify-center relative overflow-hidden">
                  {colocResp ? (
                    <img src={colocResp.overlay_base64} alt="False color overlay" className="max-w-full max-h-full object-contain rounded" />
                  ) : (
                    <span className="text-[11px] text-[var(--text-5)]">Run colocalization analysis to generate Magenta/Green overlay</span>
                  )}
                </div>
              )}

              {colocView === "cyto" && (
                <div className="flex-[1.2] min-h-[220px] glass-card p-3 flex items-center justify-center relative overflow-hidden">
                  {colocResp ? (
                    <CytofluorogramSvg
                      hist={colocResp.cytofluorogram}
                      bins={colocResp.cyto_bins}
                      t1={colocResp.result.costes_threshold_ch1}
                      t2={colocResp.result.costes_threshold_ch2}
                      slope={colocResp.result.costes_slope}
                      intercept={colocResp.result.costes_intercept}
                    />
                  ) : (
                    <span className="text-[11px] text-[var(--text-5)]">Run colocalization analysis to generate 2D Cytofluorogram</span>
                  )}
                </div>
              )}

              {/* Metrics Grid */}
              <div className="flex-1 min-h-0 glass-card p-3.5 overflow-y-auto">
                <h3 className="text-[12px] font-semibold text-[var(--text-2)] mb-2.5 flex items-center gap-2">
                  <BarChart3 size={15} className="text-[#32D5E8]" />
                  Quantitative Colocalization Statistics
                </h3>
                {colocResp ? (
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
                    <MetricCard
                      label="Pearson Correlation (PCC)"
                      value={colocResp.result.pearson_r.toFixed(4)}
                      hint="-1.0 segregation to +1.0 linear correlation"
                      color="text-[#32D5E8]"
                    />
                    <MetricCard
                      label="Thresholded Manders tM1"
                      value={colocResp.result.manders_m1.toFixed(4)}
                      hint={`Ch1 fraction where Ch2 ≥ ${colocResp.result.costes_threshold_ch2}`}
                      color="text-emerald-400"
                    />
                    <MetricCard
                      label="Thresholded Manders tM2"
                      value={colocResp.result.manders_m2.toFixed(4)}
                      hint={`Ch2 fraction where Ch1 ≥ ${colocResp.result.costes_threshold_ch1}`}
                      color="text-emerald-400"
                    />
                    <MetricCard
                      label="Manders Overlap R (MOC)"
                      value={colocResp.result.manders_overlap_r.toFixed(4)}
                      hint="Intensity-weighted overlap coefficient"
                      color="text-purple-400"
                    />
                    <MetricCard
                      label="Li's ICQ"
                      value={colocResp.result.li_icq.toFixed(4)}
                      hint="[-0.5 segregated .. +0.5 dependent]"
                      color="text-amber-400"
                    />
                    <MetricCard
                      label="Costes Thresholds & Area"
                      value={`T1:${colocResp.result.costes_threshold_ch1} | T2:${colocResp.result.costes_threshold_ch2}`}
                      hint={`${(colocResp.result.colocalized_fraction * 100).toFixed(1)}% pixels above both thresholds`}
                      color="text-[var(--text-1)]"
                    />
                  </div>
                ) : (
                  <div className="text-center py-6 text-[var(--text-5)] text-[12px]">
                    Load images or split RGB channels and click "Run Colocalization Analysis".
                  </div>
                )}
              </div>
            </div>
          )}

          {/* VIEWPORT: DIRECTIONALITY */}
          {activeTab === "directionality" && (
            <div className="flex-1 flex flex-col gap-3 min-h-0">
              <div className="flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setShowOverlayImg((v) => !v)}
                    className={`px-3 py-1 rounded-lg text-[11px] font-medium border flex items-center gap-1.5 cursor-pointer ${
                      showOverlayImg && dirResp
                        ? "bg-[#32D5E8]/15 border-[#32D5E8]/40 text-[#32D5E8]"
                        : "bg-white/[0.03] border-white/[0.07] text-[var(--text-4)]"
                    }`}
                  >
                    <Eye size={12} /> {showOverlayImg && dirResp ? "Orientation Overlay" : "Source Image"}
                  </button>
                </div>
                {dirInfo && (
                  <span className="text-[10px] font-mono text-[var(--text-4)]">
                    Tip: Drag rectangle on source to select ROI
                  </span>
                )}
              </div>

              <div className="flex-[1.2] min-h-[220px] grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2 glass-card p-2 flex items-center justify-center relative overflow-hidden">
                  {dirResp && showOverlayImg ? (
                    <img
                      src={dirResp.overlay_base64}
                      alt="Orientation map"
                      className="max-w-full max-h-full object-contain rounded"
                    />
                  ) : dirInfo ? (
                    <div className="relative max-h-full max-w-full flex items-center justify-center">
                      <img
                        ref={dirImgRef}
                        src={dirInfo.preview_base64}
                        alt="Fibers"
                        draggable={false}
                        onMouseDown={(e) => setDragRoiStart(toImageCoords(e, dirInfo.width, dirInfo.height))}
                        onMouseUp={(e) => {
                          if (!dragRoiStart) return;
                          const end = toImageCoords(e, dirInfo.width, dirInfo.height);
                          const x = Math.min(dragRoiStart.x, end.x);
                          const y = Math.min(dragRoiStart.y, end.y);
                          const w = Math.abs(end.x - dragRoiStart.x);
                          const h = Math.abs(end.y - dragRoiStart.y);
                          setDragRoiStart(null);
                          if (w >= 12 && h >= 12) setDirRoi([x, y, w, h]);
                        }}
                        className="max-w-full max-h-[260px] object-contain rounded cursor-crosshair select-none"
                      />
                    </div>
                  ) : (
                    <span className="text-[11px] text-[var(--text-5)]">Select fiber structure image</span>
                  )}
                </div>

                {/* Polar Rose Plot */}
                <div className="glass-card p-2 flex flex-col items-center justify-center">
                  <span className="text-[10px] font-semibold text-[var(--text-4)] mb-1">Polar Orientation Rose Plot</span>
                  {dirResp ? (
                    <RosePlotSvg bins={dirResp.result.bin_centers} counts={dirResp.result.bin_counts} />
                  ) : (
                    <span className="text-[11px] text-[var(--text-5)]">No rose data yet</span>
                  )}
                </div>
              </div>

              {/* Directionality Metrics & Bar+Fit */}
              <div className="flex-1 min-h-0 glass-card p-3.5 overflow-y-auto">
                {dirResp ? (
                  <div className="flex flex-col gap-3">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                      <MetricCard
                        label="Dominant Angle (θ)"
                        value={`${dirResp.result.dominant_direction_deg.toFixed(1)}°`}
                        hint="Principal fiber alignment axis"
                        color="text-[#32D5E8]"
                      />
                      <MetricCard
                        label="Angular Dispersion (σ)"
                        value={`±${dirResp.result.dispersion_deg.toFixed(1)}°`}
                        hint="Circular standard deviation"
                        color="text-amber-400"
                      />
                      <MetricCard
                        label="Anisotropy Index"
                        value={dirResp.result.anisotropy_index.toFixed(3)}
                        hint="(Peak - Valley) / (Peak + Valley)"
                        color="text-emerald-400"
                      />
                      <MetricCard
                        label="Vector Coherency"
                        value={dirResp.result.coherency.toFixed(3)}
                        hint="Resultant mean vector length (0–1)"
                        color="text-purple-400"
                      />
                    </div>

                    <div className="bg-white/[0.03] p-2.5 rounded-xl border border-white/10">
                      <p className="text-[10px] text-[var(--text-4)] mb-1.5">
                        Angular Distribution Histogram & Circular Gaussian Fit (0°–180°)
                      </p>
                      <div className="flex items-end gap-1 h-20 w-full relative">
                        {dirResp.result.bin_counts.map((cnt, i) => {
                          const maxCnt = Math.max(...dirResp.result.bin_counts, 1);
                          const hPct = Math.min(100, (cnt / maxCnt) * 100);
                          const fitPct = Math.min(100, ((dirResp.result.gaussian_fit[i] || 0) / maxCnt) * 100);
                          return (
                            <div
                              key={i}
                              title={`${dirResp.result.bin_centers[i]?.toFixed(0)}°: ${cnt.toFixed(0)}`}
                              className="flex-1 h-full flex items-end relative group"
                            >
                              <div
                                className="w-full bg-[#32D5E8]/75 group-hover:bg-[#32D5E8] transition-all rounded-t-sm"
                                style={{ height: `${hPct}%` }}
                              />
                              <div
                                className="absolute left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-amber-400 pointer-events-none"
                                style={{ bottom: `calc(${fitPct}% - 3px)` }}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-6 text-[var(--text-5)] text-[12px]">
                    Select a collagen/cytoskeleton image and run directionality analysis.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* VIEWPORT: REGISTRATION */}
          {activeTab === "registration" && (
            <div className="flex-1 flex flex-col gap-3 min-h-0">
              {/* Top Comparison Mode Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-1">
                  {(
                    [
                      { id: "side", label: "Landmark Picker / Side-by-Side" },
                      { id: "checkerboard", label: "Checkerboard" },
                      { id: "blend", label: "Blend Slider" },
                      { id: "difference", label: "Difference Heatmap" },
                      { id: "anaglyph", label: "Red-Cyan Anaglyph" },
                    ] as const
                  ).map((v) => (
                    <button
                      key={v.id}
                      onClick={() => setRegView(v.id)}
                      disabled={v.id !== "side" && !regResp}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-all disabled:opacity-35 cursor-pointer ${
                        regView === v.id
                          ? "bg-[#32D5E8]/15 border-[#32D5E8]/40 text-[#32D5E8]"
                          : "bg-white/[0.03] border-white/[0.07] text-[var(--text-4)] hover:text-[var(--text-2)]"
                      }`}
                    >
                      {v.label}
                    </button>
                  ))}
                </div>

                {regView === "blend" && regResp && (
                  <div className="flex items-center gap-2 text-[10px]">
                    <span className="text-[var(--text-4)]">Aligned Opacity: {Math.round(blendOpacity * 100)}%</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(blendOpacity * 100)}
                      onChange={(e) => setBlendOpacity(Number(e.target.value) / 100)}
                      className="w-24"
                    />
                  </div>
                )}
                {regView === "checkerboard" && (
                  <div className="flex items-center gap-1.5 text-[10px]">
                    <span className="text-[var(--text-4)]">Tile:</span>
                    {[32, 64, 128].map((sz) => (
                      <button
                        key={sz}
                        onClick={() => setCheckerSize(sz)}
                        className={`px-1.5 py-0.5 rounded font-mono cursor-pointer ${
                          checkerSize === sz ? "bg-[#32D5E8]/20 text-[#32D5E8]" : "bg-white/5 text-[var(--text-4)]"
                        }`}
                      >
                        {sz}px
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Viewport Cards */}
              {regView === "side" ? (
                <div className={`grid gap-3 flex-[1.2] min-h-[220px] ${regResp ? "grid-cols-3" : "grid-cols-2"}`}>
                  {/* Fixed Image with Interactive Marker Overlay */}
                  <div className="glass-card p-2 flex flex-col items-center justify-center relative overflow-hidden">
                    <span className="absolute top-2 left-2 text-[10px] font-semibold text-[#32D5E8] bg-black/65 px-2 py-0.5 rounded z-10">
                      Fixed Reference {!autoAlign && pickingPhase === "fixed" ? "• Click Here" : ""}
                    </span>
                    {fixedInfo ? (
                      <div className="relative inline-flex max-w-full max-h-full">
                        <img
                          ref={fixedImgRef}
                          src={fixedInfo.preview_base64}
                          alt="Fixed"
                          onClick={handlePickFixedPoint}
                          className={`max-w-full max-h-[250px] object-contain rounded ${
                            !autoAlign ? "cursor-crosshair" : ""
                          }`}
                        />
                        {landmarks.map((lm, i) => (
                          <LandmarkPin
                            key={i}
                            index={i + 1}
                            xPct={(lm.target.x / fixedInfo.width) * 100}
                            yPct={(lm.target.y / fixedInfo.height) * 100}
                            color="#32D5E8"
                          />
                        ))}
                        {pendingTarget && (
                          <LandmarkPin
                            index={landmarks.length + 1}
                            xPct={(pendingTarget.x / fixedInfo.width) * 100}
                            yPct={(pendingTarget.y / fixedInfo.height) * 100}
                            color="#20C997"
                            pulsing
                          />
                        )}
                      </div>
                    ) : (
                      <span className="text-[11px] text-[var(--text-5)]">Select Fixed Reference</span>
                    )}
                  </div>

                  {/* Moving Image with Interactive Marker Overlay */}
                  <div className="glass-card p-2 flex flex-col items-center justify-center relative overflow-hidden">
                    <span className="absolute top-2 left-2 text-[10px] font-semibold text-amber-400 bg-black/65 px-2 py-0.5 rounded z-10">
                      Moving Slide {!autoAlign && pickingPhase === "moving" ? "• Click Matching Point" : ""}
                    </span>
                    {movingInfo ? (
                      <div className="relative inline-flex max-w-full max-h-full">
                        <img
                          ref={movingImgRef}
                          src={movingInfo.preview_base64}
                          alt="Moving"
                          onClick={handlePickMovingPoint}
                          className={`max-w-full max-h-[250px] object-contain rounded ${
                            !autoAlign ? "cursor-crosshair" : ""
                          }`}
                        />
                        {landmarks.map((lm, i) => (
                          <LandmarkPin
                            key={i}
                            index={i + 1}
                            xPct={(lm.source.x / movingInfo.width) * 100}
                            yPct={(lm.source.y / movingInfo.height) * 100}
                            color="#F59E0B"
                          />
                        ))}
                      </div>
                    ) : (
                      <span className="text-[11px] text-[var(--text-5)]">Select Moving Slide</span>
                    )}
                  </div>

                  {regResp && (
                    <div className="glass-card p-2 flex flex-col items-center justify-center relative overflow-hidden">
                      <span className="absolute top-2 left-2 text-[10px] font-semibold text-emerald-400 bg-black/65 px-2 py-0.5 rounded z-10">
                        Aligned Output (RGBA)
                      </span>
                      <img src={regResp.aligned_base64} alt="Aligned" className="max-w-full max-h-full object-contain rounded" />
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex-[1.2] min-h-[220px] glass-card p-3 flex items-center justify-center relative overflow-hidden">
                  {regView === "blend" && fixedInfo && regResp && (
                    <div className="relative max-w-full max-h-full flex items-center justify-center">
                      <img src={fixedInfo.preview_base64} alt="Fixed" className="max-w-full max-h-[260px] object-contain rounded" />
                      <img
                        src={regResp.aligned_base64}
                        alt="Aligned Blend"
                        className="absolute inset-0 w-full h-full object-contain rounded"
                        style={{ opacity: blendOpacity }}
                      />
                    </div>
                  )}
                  {regView === "checkerboard" && regResp && (
                    <img src={regResp.checkerboard_base64} alt="Checkerboard" className="max-w-full max-h-full object-contain rounded" />
                  )}
                  {regView === "difference" && regResp && (
                    <img src={regResp.difference_base64} alt="Difference Heatmap" className="max-w-full max-h-full object-contain rounded" />
                  )}
                  {regView === "anaglyph" && regResp && (
                    <img src={regResp.anaglyph_base64} alt="Red-Cyan Anaglyph" className="max-w-full max-h-full object-contain rounded" />
                  )}
                </div>
              )}

              {/* Quantitative Metrics */}
              <div className="flex-1 min-h-0 glass-card p-3.5 overflow-y-auto">
                <h3 className="text-[12px] font-semibold text-[var(--text-2)] mb-2.5 flex items-center gap-2">
                  <GitFork size={15} className="text-[#32D5E8]" />
                  Registration Metrics, Decomposition & Matrix
                </h3>
                {regResp ? (
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                    <MetricCard
                      label="Normalized Cross Correlation"
                      value={regResp.metrics.ncc.toFixed(4)}
                      hint="1.0000 = exact intensity correlation"
                      color="text-emerald-400"
                    />
                    <MetricCard
                      label="Mean Squared Error (MSE)"
                      value={regResp.metrics.mse.toFixed(1)}
                      hint={`Residual Landmark RMS: ${regResp.residuals.rms_error.toFixed(2)} px`}
                      color="text-amber-400"
                    />
                    <MetricCard
                      label="Estimated Motion"
                      value={`Δ(${regResp.decomposition.tx.toFixed(1)}, ${regResp.decomposition.ty.toFixed(1)}) px`}
                      hint={`Rot: ${regResp.decomposition.rotation_deg.toFixed(2)}° • Scale: ${regResp.decomposition.scale_x.toFixed(3)}×`}
                      color="text-[#32D5E8]"
                    />
                    <div className="bg-white/[0.04] p-2.5 rounded-xl border border-white/10 text-[10px]">
                      <p className="text-[var(--text-4)] mb-1">Affine Matrix</p>
                      <div className="font-mono bg-black/35 p-1.5 rounded text-[var(--text-2)] leading-tight">
                        [{regResp.transform.a.toFixed(3)}, {regResp.transform.c.toFixed(3)}, {regResp.transform.tx.toFixed(1)}]
                        <br />
                        [{regResp.transform.b.toFixed(3)}, {regResp.transform.d.toFixed(3)}, {regResp.transform.ty.toFixed(1)}]
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-6 text-[var(--text-5)] text-[12px]">
                    Load Fixed & Moving images, click matching landmark pairs (or enable Auto-Align), and run alignment.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function MetricCard({ label, value, hint, color }: { label: string; value: string; hint: string; color: string }) {
  return (
    <div className="bg-white/[0.04] p-2.5 rounded-xl border border-white/10">
      <p className="text-[10px] text-[var(--text-4)] truncate">{label}</p>
      <p className={`text-[16px] font-bold font-mono mt-0.5 ${color}`}>{value}</p>
      <span className="text-[9px] text-[var(--text-5)] block truncate">{hint}</span>
    </div>
  );
}

function LandmarkPin({
  index,
  xPct,
  yPct,
  color,
  pulsing,
}: {
  index: number;
  xPct: number;
  yPct: number;
  color: string;
  pulsing?: boolean;
}) {
  return (
    <div
      className={`absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none flex items-center gap-0.5 ${
        pulsing ? "animate-pulse" : ""
      }`}
      style={{ left: `${xPct}%`, top: `${yPct}%`, zIndex: 20 }}
    >
      <span
        className="w-3.5 h-3.5 rounded-full border-2 border-white flex items-center justify-center text-[8px] font-bold text-[#080D18] shadow-md"
        style={{ backgroundColor: color }}
      >
        {index}
      </span>
    </div>
  );
}

function CytofluorogramSvg({
  hist,
  bins,
  t1,
  t2,
  slope,
  intercept,
}: {
  hist: number[];
  bins: number;
  t1: number;
  t2: number;
  slope: number;
  intercept: number;
}) {
  const maxVal = Math.max(...hist, 1);
  const size = 220;
  const cell = size / bins;
  const tx1 = (t1 / 255) * size;
  const ty2 = size - (t2 / 255) * size;

  const yAt0 = size - (intercept / 255) * size;
  const yAt255 = size - ((slope * 255 + intercept) / 255) * size;

  return (
    <div className="flex items-center gap-4">
      <svg width={size} height={size} className="bg-[#080D18] border border-white/15 rounded-lg">
        {hist.map((count, i) => {
          if (count === 0) return null;
          const bx = i % bins;
          const by = Math.floor(i / bins);
          const norm = Math.log1p(count) / Math.log1p(maxVal);
          const fill = `rgba(50, 213, 232, ${(0.15 + norm * 0.85).toFixed(2)})`;
          return (
            <rect
              key={i}
              x={bx * cell}
              y={size - (by + 1) * cell}
              width={cell + 0.5}
              height={cell + 0.5}
              fill={fill}
            />
          );
        })}
        {/* Costes orthogonal regression line */}
        <line x1={0} y1={yAt0} x2={size} y2={yAt255} stroke="#F59E0B" strokeWidth={1.2} strokeDasharray="4 3" />
        {/* Costes Threshold Crosshairs */}
        <line x1={tx1} y1={0} x2={tx1} y2={size} stroke="#E879F9" strokeWidth={1} strokeDasharray="3 3" />
        <line x1={0} y1={ty2} x2={size} y2={ty2} stroke="#10B981" strokeWidth={1} strokeDasharray="3 3" />
      </svg>
      <div className="text-[10px] space-y-1.5 text-[var(--text-3)]">
        <p className="font-semibold text-[var(--text-1)]">2D Intensity Cytofluorogram</p>
        <p className="text-[#E879F9]">X-axis: Ch1 Intensity (T1 = {t1})</p>
        <p className="text-emerald-400">Y-axis: Ch2 Intensity (T2 = {t2})</p>
        <p className="text-amber-400">Dashed Amber: Costes fit (y = {slope.toFixed(2)}x + {intercept.toFixed(1)})</p>
      </div>
    </div>
  );
}

function RosePlotSvg({ bins, counts }: { bins: number[]; counts: number[] }) {
  const maxC = Math.max(...counts, 1);
  const cx = 100;
  const cy = 100;
  const rMax = 78;

  return (
    <svg width={200} height={200} viewBox="0 0 200 200">
      {[0.25, 0.5, 0.75, 1].map((frac) => (
        <circle
          key={frac}
          cx={cx}
          cy={cy}
          r={rMax * frac}
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeDasharray={frac < 1 ? "2 2" : undefined}
        />
      ))}
      <line x1={cx - rMax - 6} y1={cy} x2={cx + rMax + 6} y2={cy} stroke="rgba(255,255,255,0.12)" />
      <line x1={cx} y1={cy - rMax - 6} x2={cx} y2={cy + rMax + 6} stroke="rgba(255,255,255,0.12)" />
      {bins.map((deg, idx) => {
        const len = (counts[idx] / maxC) * rMax;
        if (len < 1) return null;
        const step = 180 / Math.max(1, bins.length);
        // Plot axial symmetric petals at deg and deg + 180
        return [deg, deg + 180].map((ang, sIdx) => {
          const a1 = ((ang - step * 0.45) * Math.PI) / 180;
          const a2 = ((ang + step * 0.45) * Math.PI) / 180;
          const x1 = cx + len * Math.cos(a1);
          const y1 = cy - len * Math.sin(a1);
          const x2 = cx + len * Math.cos(a2);
          const y2 = cy - len * Math.sin(a2);
          return (
            <path
              key={`${idx}-${sIdx}`}
              d={`M ${cx} ${cy} L ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)} Z`}
              fill="rgba(50, 213, 232, 0.55)"
              stroke="#32D5E8"
              strokeWidth={0.7}
            />
          );
        });
      })}
    </svg>
  );
}
