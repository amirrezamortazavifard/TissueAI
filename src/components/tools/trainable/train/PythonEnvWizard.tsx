import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  CheckCircle2,
  Cpu,
  Download,
  FolderArchive,
  HardDriveDownload,
  Loader2,
  PackageCheck,
  RefreshCw,
  Settings2,
  ShieldCheck,
  AlertTriangle,
  Square as StopIcon,
  X,
} from "lucide-react";
import { PythonEnvProgressPayload, PythonMlEnvStatus, UI } from "../types";

interface PythonEnvWizardProps {
  selectedModel?: string;
  onReadyChange?: (ready: boolean) => void;
  onModelCachedChange?: (cached: boolean) => void;
}

const PHASES: Array<{ id: PythonEnvProgressPayload["phase"]; label: string; icon: React.ReactNode }> = [
  { id: "downloading", label: "Download", icon: <Download size={12} /> },
  { id: "extracting", label: "Extract", icon: <FolderArchive size={12} /> },
  { id: "installing", label: "Install", icon: <PackageCheck size={12} /> },
  { id: "verifying", label: "Verify", icon: <ShieldCheck size={12} /> },
];

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

function formatEstMb(mb: number): string {
  return mb >= 1000 ? `~${(mb / 1024).toFixed(1)} GB` : `~${mb} MB`;
}

export default function PythonEnvWizard({
  selectedModel,
  onReadyChange,
  onModelCachedChange,
}: PythonEnvWizardProps) {
  const [status, setStatus] = useState<PythonMlEnvStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [downloadingModel, setDownloadingModel] = useState(false);
  const [modelCached, setModelCached] = useState<boolean>(true);
  const [installCuda, setInstallCuda] = useState<boolean>(true);
  const [selectedPkgs, setSelectedPkgs] = useState<Record<string, boolean>>({});
  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [progress, setProgress] = useState<PythonEnvProgressPayload | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const refreshEnv = async () => {
    setChecking(true);
    try {
      const res = await invoke<PythonMlEnvStatus>("check_python_ml_env");
      setStatus(res);
      setInstallCuda(res.has_nvidia_gpu);
      onReadyChange?.(res.ready);
      setSelectedPkgs((prev) => {
        const next: Record<string, boolean> = { ...prev };
        for (const p of res.packages) {
          if (next[p.name] === undefined || p.installed) {
            next[p.name] = !p.installed;
          }
        }
        return next;
      });
    } catch (e) {
      setErrorMsg(String(e));
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    if (!selectedModel) return;
    invoke<boolean>("check_ultralytics_model_cached", { modelWeights: selectedModel })
      .then((ok) => {
        setModelCached(ok);
        onModelCachedChange?.(ok);
      })
      .catch(() => {});
  }, [selectedModel, status?.ready]);

  useEffect(() => {
    void refreshEnv();
    let unlistenFn: (() => void) | null = null;
    listen<PythonEnvProgressPayload>("python-env-progress", (ev) => {
      const p = ev.payload;
      setProgress(p);
      if (p.log_line) {
        setLogs((prev) => [...prev.slice(-49), p.log_line!]);
      }
      if (p.status === "done") {
        setInstalling(false);
        setDownloadingModel(false);
        void refreshEnv();
        if (selectedModel) {
          invoke<boolean>("check_ultralytics_model_cached", { modelWeights: selectedModel })
            .then((ok) => {
              setModelCached(ok);
              onModelCachedChange?.(ok);
            })
            .catch(() => {});
        }
      } else if (p.status === "error" || p.status === "cancelled") {
        setInstalling(false);
        setDownloadingModel(false);
        if (p.status === "error") setErrorMsg(p.message);
        void refreshEnv();
      }
    })
      .then((fn) => {
        unlistenFn = fn;
      })
      .catch(() => {});
    return () => {
      if (unlistenFn) unlistenFn();
    };
  }, []);

  const missingToInstall = useMemo(
    () =>
      (status?.packages || [])
        .filter((p) => !p.installed && selectedPkgs[p.name] !== false)
        .map((p) => p.name),
    [status, selectedPkgs]
  );

  const totalEstMb = useMemo(() => {
    if (!status) return 0;
    let sum = 0;
    if (!status.uv_installed) sum += 18;
    if (!status.python_installed) sum += 45;
    for (const p of status.packages) {
      if (!p.installed && selectedPkgs[p.name] !== false) {
        sum += installCuda && p.est_size_cuda_mb ? p.est_size_cuda_mb : p.est_size_mb ?? 15;
      }
    }
    return sum;
  }, [status, selectedPkgs, installCuda]);

  const handleInstall = async () => {
    setInstalling(true);
    setModalOpen(true);
    setErrorMsg(null);
    setLogs([]);
    setProgress({
      step: 1,
      total_steps: 6,
      progress_pct: 4,
      phase: "downloading",
      active_item: "uv",
      message: "Preparing isolated Python ML runtime...",
      log_line: null,
      status: "running",
    });
    try {
      const res = await invoke<PythonMlEnvStatus>("setup_python_ml_env", {
        installCuda,
        selectedPackages: missingToInstall.length > 0 ? missingToInstall : undefined,
      });
      setStatus(res);
      onReadyChange?.(res.ready);
    } catch (e) {
      setErrorMsg(String(e));
    } finally {
      setInstalling(false);
    }
  };

  const handleDownloadModel = async () => {
    if (!selectedModel) return;
    setDownloadingModel(true);
    setModalOpen(true);
    setErrorMsg(null);
    try {
      await invoke<string>("download_ultralytics_model", { modelWeights: selectedModel });
      setModelCached(true);
      onModelCachedChange?.(true);
    } catch (e) {
      setErrorMsg(String(e));
    } finally {
      setDownloadingModel(false);
    }
  };

  const handleCancel = async () => {
    await invoke("cancel_python_ml_setup").catch(() => {});
  };

  const phaseIndex = progress ? PHASES.findIndex((ph) => ph.id === progress.phase) : -1;
  const isBusy = installing || downloadingModel;

  return (
    <>
      {/* Sleek Sidebar Status Card */}
      <div
        style={{
          padding: "9px 10px",
          borderRadius: 8,
          border: `1px solid ${status?.ready ? "rgba(32, 201, 151, 0.4)" : "rgba(245, 185, 66, 0.45)"}`,
          background: status?.ready ? "rgba(32, 201, 151, 0.06)" : "rgba(245, 185, 66, 0.06)",
          display: "flex",
          flexDirection: "column",
          gap: 7,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11.5, fontWeight: 700, color: UI.text1, minWidth: 0 }}>
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: "50%",
                background: isBusy ? UI.accent : status?.ready ? UI.success : UI.warning,
                boxShadow: `0 0 8px ${isBusy ? UI.accent : status?.ready ? UI.success : UI.warning}`,
                flexShrink: 0,
              }}
            />
            <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {isBusy
                ? `Installing (${progress?.progress_pct ?? 0}%)`
                : status?.ready
                ? `Python ${status.python_version} Ready`
                : "Python Engine Setup Required"}
            </span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
            <button
              type="button"
              onClick={refreshEnv}
              disabled={checking || isBusy}
              title="Re-scan Python & Packages"
              style={{ border: "none", background: "transparent", color: UI.text2, cursor: "pointer", padding: 2 }}
            >
              <RefreshCw size={11} className={checking ? "animate-spin" : ""} />
            </button>
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              style={{
                border: `1px solid ${UI.borderStrong}`,
                background: UI.elevatedBg,
                color: UI.text1,
                borderRadius: 5,
                padding: "3px 7px",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                fontSize: 10.5,
                fontWeight: 600,
              }}
            >
              <Settings2 size={11} />
              {status?.ready ? "Manage" : "Setup"}
            </button>
          </div>
        </div>

        {/* Mini telemetry when running in background */}
        {isBusy && progress && (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ height: 4, background: UI.elevatedBg, borderRadius: 4, overflow: "hidden" }}>
              <div style={{ width: `${progress.progress_pct}%`, height: "100%", background: UI.accent, transition: "width 0.25s ease" }} />
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 9.5, color: UI.text2 }}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{progress.message}</span>
              {progress.speed_bps ? (
                <span style={{ fontFamily: "monospace", color: UI.accent, flexShrink: 0 }}>
                  {formatBytes(progress.speed_bps)}/s
                </span>
              ) : null}
            </div>
          </div>
        )}

        {/* Compact Info Row when idle */}
        {!isBusy && status && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, fontSize: 10, color: UI.text3 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <Cpu size={10} style={{ color: status.has_nvidia_gpu ? UI.accent : UI.text3 }} />
              {status.has_nvidia_gpu ? status.gpu_name || "NVIDIA CUDA" : "CPU Mode"}
            </span>
            {!status.ready ? (
              <span style={{ color: UI.warning, fontWeight: 600 }}>
                Est. {formatEstMb(totalEstMb)}
              </span>
            ) : (
              <span style={{ color: UI.success }}>
                {status.packages.filter((p) => p.installed).length}/{status.packages.length} pkgs ✓
              </span>
            )}
          </div>
        )}

        {/* Missing model prompt */}
        {status?.ready && selectedModel && !modelCached && !isBusy && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 6,
              padding: "5px 7px",
              borderRadius: 6,
              border: `1px solid rgba(50, 213, 232, 0.35)`,
              background: "rgba(50, 213, 232, 0.08)",
            }}
          >
            <span style={{ fontSize: 10, color: UI.text1 }}>
              <strong>{selectedModel}</strong> not downloaded
            </span>
            <button
              type="button"
              onClick={handleDownloadModel}
              style={{
                padding: "3px 8px",
                borderRadius: 4,
                border: "none",
                background: UI.accent,
                color: "#080D18",
                fontSize: 10,
                fontWeight: 700,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
              }}
            >
              <Download size={10} /> Download
            </button>
          </div>
        )}
      </div>

      {/* Studio-Grade Interactive Setup & Download Manager Modal */}
      {modalOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1200,
            background: "rgba(4, 8, 16, 0.78)",
            backdropFilter: "blur(6px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <div
            style={{
              width: "100%",
              maxWidth: 640,
              background: UI.cardBg,
              border: `1px solid ${UI.borderStrong}`,
              borderRadius: 12,
              boxShadow: "0 24px 64px rgba(0,0,0,0.65)",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
              maxHeight: "88vh",
            }}
          >
            {/* Modal Header */}
            <div
              style={{
                padding: "14px 18px",
                borderBottom: `1px solid ${UI.border}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                background: UI.panelBg,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 9,
                    background: "rgba(50, 213, 232, 0.14)",
                    border: "1px solid rgba(50, 213, 232, 0.3)",
                    display: "grid",
                    placeItems: "center",
                    color: UI.accent,
                  }}
                >
                  <HardDriveDownload size={18} />
                </div>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: UI.text1 }}>
                    AI Training Engine Setup &amp; Download Manager
                  </div>
                  <div style={{ fontSize: 11, color: UI.text3 }}>
                    Isolated Python 3.11 + PyTorch + Ultralytics (AGPL-3.0) + ONNX
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                title={isBusy ? "Minimize (install continues in background)" : "Close"}
                style={{
                  border: "none",
                  background: "transparent",
                  color: UI.text2,
                  cursor: "pointer",
                  padding: 4,
                  borderRadius: 6,
                }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="custom-scrollbar" style={{ padding: 18, overflowY: "auto", display: "flex", flexDirection: "column", gap: 14 }}>
              {/* Hardware & Runtime Strip */}
              {status && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
                  <div style={{ padding: "8px 10px", borderRadius: 8, background: UI.panelBg, border: `1px solid ${UI.border}` }}>
                    <div style={{ fontSize: 9.5, color: UI.text3, textTransform: "uppercase" }}>Package Manager</div>
                    <div style={{ fontSize: 12, fontWeight: 700, color: status.uv_installed ? UI.success : UI.warning, marginTop: 2 }}>
                      {status.uv_installed ? "uv Ready ✓" : "uv (~18 MB)"}
                    </div>
                  </div>
                  <div style={{ padding: "8px 10px", borderRadius: 8, background: UI.panelBg, border: `1px solid ${UI.border}` }}>
                    <div style={{ fontSize: 9.5, color: UI.text3, textTransform: "uppercase" }}>Python Runtime</div>
                    <div style={{ fontSize: 12, fontWeight: 700, color: status.python_installed ? UI.success : UI.warning, marginTop: 2 }}>
                      {status.python_installed ? `Python ${status.python_version} ✓` : "Py 3.11 (~45 MB)"}
                    </div>
                  </div>
                  <div style={{ padding: "8px 10px", borderRadius: 8, background: UI.panelBg, border: `1px solid ${UI.border}` }}>
                    <div style={{ fontSize: 9.5, color: UI.text3, textTransform: "uppercase" }}>Compute Device</div>
                    <div style={{ fontSize: 12, fontWeight: 700, color: status.has_nvidia_gpu ? UI.accent : UI.text2, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {status.has_nvidia_gpu ? status.gpu_name || "NVIDIA CUDA" : "CPU Mode"}
                    </div>
                  </div>
                </div>
              )}

              {/* 4-Stage Animated Phase Pipeline + Byte Telemetry */}
              {isBusy && progress && (
                <div style={{ padding: 12, borderRadius: 10, background: UI.panelBg, border: `1px solid rgba(50,213,232,0.35)`, display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6 }}>
                    {PHASES.map((ph, idx) => {
                      const active = progress.phase === ph.id;
                      const done = phaseIndex > idx || progress.phase === "done";
                      return (
                        <div
                          key={ph.id}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: 5,
                            padding: "6px 4px",
                            borderRadius: 6,
                            fontSize: 11,
                            fontWeight: active ? 700 : 500,
                            border: `1px solid ${active ? UI.accent : done ? "rgba(32,201,151,0.45)" : UI.border}`,
                            background: active ? "rgba(50, 213, 232, 0.16)" : done ? "rgba(32, 201, 151, 0.12)" : UI.cardBg,
                            color: active ? UI.accent : done ? UI.success : UI.text3,
                            transition: "all 0.2s ease",
                          }}
                        >
                          {active ? <Loader2 size={12} className="animate-spin" /> : done ? <CheckCircle2 size={12} /> : ph.icon}
                          <span>{ph.label}</span>
                        </div>
                      );
                    })}
                  </div>

                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12, color: UI.text1 }}>
                    <span style={{ fontWeight: 600 }}>{progress.message}</span>
                    <span style={{ fontFamily: "monospace", color: UI.accent, fontWeight: 700 }}>{progress.progress_pct}%</span>
                  </div>

                  <div style={{ height: 8, background: UI.elevatedBg, borderRadius: 6, overflow: "hidden" }}>
                    <div
                      style={{
                        width: `${progress.progress_pct}%`,
                        height: "100%",
                        background: `linear-gradient(90deg, ${UI.accent}, #20C997)`,
                        transition: "width 0.25s ease",
                      }}
                    />
                  </div>

                  {(progress.downloaded_bytes || progress.speed_bps) && (
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: UI.text2, fontFamily: "monospace" }}>
                      <span>
                        Downloaded: <strong>{formatBytes(progress.downloaded_bytes)}</strong>
                        {progress.total_bytes ? ` / ${formatBytes(progress.total_bytes)}` : ""}
                      </span>
                      <span>
                        Speed: <strong style={{ color: UI.accent }}>{formatBytes(progress.speed_bps)}/s</strong>
                        {progress.eta_secs ? ` · ETA ${progress.eta_secs}s` : ""}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Component & Package Matrix */}
              {status && (
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: UI.text2, textTransform: "uppercase" }}>
                      Components &amp; Python Packages
                    </span>
                    {status.has_nvidia_gpu && !status.ready && (
                      <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11, color: UI.accent, cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          checked={installCuda}
                          disabled={isBusy}
                          onChange={(e) => setInstallCuda(e.target.checked)}
                          style={{ accentColor: UI.accent }}
                        />
                        CUDA 12.4 GPU Build
                      </label>
                    )}
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    {status.packages.map((p) => {
                      const checked = p.installed || selectedPkgs[p.name] !== false;
                      const isActive = isBusy && progress?.active_item === p.name;
                      const estMb = installCuda && p.est_size_cuda_mb ? p.est_size_cuda_mb : p.est_size_mb ?? 15;
                      return (
                        <label
                          key={p.name}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            padding: "8px 10px",
                            borderRadius: 7,
                            border: `1px solid ${isActive ? UI.accent : p.installed ? "rgba(32,201,151,0.3)" : UI.border}`,
                            background: isActive ? "rgba(50,213,232,0.10)" : UI.panelBg,
                            cursor: p.installed || isBusy ? "default" : "pointer",
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={p.installed || isBusy}
                              onChange={(e) => setSelectedPkgs((prev) => ({ ...prev, [p.name]: e.target.checked }))}
                              style={{ accentColor: UI.accent }}
                            />
                            <span style={{ fontFamily: "monospace", fontSize: 12, fontWeight: 700, color: UI.text1 }}>
                              {p.name}
                            </span>
                            {!p.installed && (
                              <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 4, background: UI.elevatedBg, color: UI.text3 }}>
                                {formatEstMb(estMb)}
                              </span>
                            )}
                          </div>
                          <span style={{ fontSize: 11, fontWeight: 600, color: p.installed ? UI.success : isActive ? UI.accent : UI.text3 }}>
                            {p.installed ? `Installed (${p.version || "ok"}) ✓` : isActive ? "Installing..." : "Not Installed"}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Live Installer Console */}
              {logs.length > 0 && (
                <details open={isBusy}>
                  <summary style={{ fontSize: 11, color: UI.text2, cursor: "pointer", fontWeight: 600 }}>
                    Installer Output Log ({logs.length} lines)
                  </summary>
                  <div
                    className="custom-scrollbar"
                    style={{
                      marginTop: 6,
                      maxHeight: 120,
                      overflowY: "auto",
                      padding: 8,
                      borderRadius: 6,
                      background: "#060B14",
                      border: `1px solid ${UI.border}`,
                      fontFamily: "monospace",
                      fontSize: 10,
                      color: UI.text3,
                    }}
                  >
                    {logs.map((l, idx) => (
                      <div key={idx}>{l}</div>
                    ))}
                  </div>
                </details>
              )}

              {errorMsg && (
                <div style={{ fontSize: 11.5, color: UI.danger, background: "rgba(240,82,82,0.1)", padding: "8px 10px", borderRadius: 6, display: "flex", alignItems: "center", gap: 8 }}>
                  <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                  <span>{errorMsg}</span>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div
              style={{
                padding: "12px 18px",
                borderTop: `1px solid ${UI.border}`,
                background: UI.panelBg,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
              }}
            >
              <div style={{ fontSize: 11, color: UI.text3 }}>
                {isBusy
                  ? "Cancelling preserves all completed packages."
                  : status?.ready
                  ? "All required AI Engine components are installed."
                  : `Total Download: ${formatEstMb(totalEstMb)} (Isolated in AppData)`}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                {isBusy ? (
                  <button
                    type="button"
                    onClick={handleCancel}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      padding: "7px 14px",
                      borderRadius: 6,
                      border: `1px solid ${UI.danger}`,
                      background: "rgba(240,82,82,0.14)",
                      color: UI.danger,
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    <StopIcon size={12} /> Cancel Safely
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setModalOpen(false)}
                      style={{
                        padding: "7px 14px",
                        borderRadius: 6,
                        border: `1px solid ${UI.borderStrong}`,
                        background: UI.elevatedBg,
                        color: UI.text1,
                        fontSize: 12,
                        cursor: "pointer",
                      }}
                    >
                      Close
                    </button>
                    {!status?.ready && (
                      <button
                        type="button"
                        onClick={handleInstall}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          padding: "7px 16px",
                          borderRadius: 6,
                          border: "none",
                          background: UI.accent,
                          color: "#080D18",
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: "pointer",
                        }}
                      >
                        <Download size={13} /> Install Selected ({formatEstMb(totalEstMb)})
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
