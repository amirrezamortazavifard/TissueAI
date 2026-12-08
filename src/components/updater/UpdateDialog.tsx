import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowRight,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  X,
  AlertTriangle,
  Clock,
} from "lucide-react";
import {
  formatBytesCompact,
  formatEtaCompact,
  formatSpeedCompact,
  useAppUpdaterStore,
} from "@/hooks/useAppUpdater";
import { useAppSettings } from "@/hooks/useAppSettings";
import { useNotification } from "@/contexts/NotificationContext";

const STEPS = [
  { id: "check", label: "Check" },
  { id: "download", label: "Download" },
  { id: "verify", label: "Verify" },
  { id: "install", label: "Restart" },
] as const;

function activeStepIndex(phase: string): number {
  switch (phase) {
    case "checking":
    case "available":
    case "up_to_date":
      return 0;
    case "downloading":
    case "paused":
      return 1;
    case "verifying":
      return 2;
    case "ready_to_install":
    case "installing":
      return 3;
    default:
      return 0;
  }
}

export default function UpdateDialog() {
  const {
    snapshot,
    dialogOpen,
    closeDialog,
    checkForUpdate,
    downloadUpdate,
    pauseDownload,
    cancelDownload,
    installAndRelaunch,
    skipVersion,
    remindMeLater,
    openReleasePage,
    openInstallerFolder,
  } = useAppUpdaterStore();
  const { settings } = useAppSettings();
  const notif = useNotification();
  const [installingClick, setInstallingClick] = useState(false);

  // Allow Escape to close modal cleanly when not actively installing
  useEffect(() => {
    if (!dialogOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && snapshot.phase !== "installing") {
        closeDialog();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dialogOpen, snapshot.phase, closeDialog]);

  if (!dialogOpen) return null;

  const { phase, latest_release: rel, error } = snapshot;
  const stepIdx = activeStepIndex(phase);
  const pct = Math.max(0, Math.min(100, snapshot.percentage || 0));
  const speedText = formatSpeedCompact(snapshot.speed_bps);
  const etaText = formatEtaCompact(snapshot.eta_seconds);

  const handleInstallNow = async () => {
    setInstallingClick(true);
    try {
      await installAndRelaunch();
    } catch (e) {
      setInstallingClick(false);
      notif.error(`Failed to launch installer: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm animate-fade-in"
      onClick={() => {
        if (phase !== "installing") closeDialog();
      }}
    >
      <div
        className="glass-panel w-full max-w-[540px] rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[85vh]"
        style={{ border: "1px solid var(--border-2)" }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div
          className="px-5 py-4 flex items-center justify-between gap-3 shrink-0"
          style={{ borderBottom: "1px solid var(--border-1)" }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{
                background:
                  phase === "ready_to_install"
                    ? "rgba(32, 201, 151, 0.16)"
                    : phase === "error"
                      ? "rgba(241, 107, 117, 0.15)"
                      : "rgba(50, 213, 232, 0.14)",
                color:
                  phase === "ready_to_install"
                    ? "#20C997"
                    : phase === "error"
                      ? "#F16B75"
                      : "#32D5E8",
              }}
            >
              {phase === "ready_to_install" ? (
                <ShieldCheck size={20} />
              ) : phase === "error" ? (
                <AlertTriangle size={20} />
              ) : (
                <Sparkles size={20} />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-[14px] font-bold truncate" style={{ color: "var(--text-1)" }}>
                  {phase === "ready_to_install"
                    ? "Update Ready to Install"
                    : phase === "up_to_date"
                      ? "TissueAI is Up to Date"
                      : phase === "error"
                        ? "Update Check Issue"
                        : rel
                          ? `TissueAI v${rel.version} Available`
                          : "Software Update Center"}
                </h2>
                <span
                  className="text-[9.5px] font-bold uppercase px-2 py-0.5 rounded-full"
                  style={{
                    background:
                      settings.update_channel === "beta"
                        ? "rgba(245, 185, 66, 0.16)"
                        : "rgba(50, 213, 232, 0.14)",
                    color: settings.update_channel === "beta" ? "#F5B942" : "#32D5E8",
                  }}
                >
                  {snapshot.channel || settings.update_channel || "stable"}
                </span>
              </div>
              <p className="text-[11px] mt-0.5 truncate" style={{ color: "var(--text-3)" }}>
                Installed: <span className="font-mono">v{snapshot.current_version}</span>
                {rel && ` • ${rel.platform_label} • ${formatBytesCompact(rel.asset_size)}`}
              </p>
            </div>
          </div>

          {phase !== "installing" && (
            <button
              type="button"
              onClick={closeDialog}
              className="p-1.5 rounded-lg transition-colors"
              style={{ color: "var(--text-3)", background: "var(--bg-2)" }}
              title="Close"
            >
              <X size={15} />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1 min-h-0">
          {/* Telegram-like 4-stage pipeline stepper */}
          {rel && (
            <div
              className="p-3 rounded-xl flex items-center justify-between gap-2"
              style={{ background: "var(--bg-2)", border: "1px solid var(--border-1)" }}
            >
              {STEPS.map((st, idx) => {
                const done =
                  phase === "ready_to_install" ||
                  phase === "installing" ||
                  (phase === "up_to_date" && idx === 0) ||
                  idx < stepIdx;
                const active = idx === stepIdx && phase !== "error" && phase !== "up_to_date";
                return (
                  <div key={st.id} className="flex items-center gap-2 flex-1 last:flex-none">
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className="w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center"
                        style={{
                          background: done
                            ? "rgba(32, 201, 151, 0.2)"
                            : active
                              ? "rgba(50, 213, 232, 0.22)"
                              : "var(--bg-3)",
                          color: done ? "#20C997" : active ? "#32D5E8" : "var(--text-4)",
                          border: `1px solid ${
                            done
                              ? "rgba(32, 201, 151, 0.5)"
                              : active
                                ? "rgba(50, 213, 232, 0.5)"
                                : "var(--border-1)"
                          }`,
                        }}
                      >
                        {done ? "✓" : idx + 1}
                      </span>
                      <span
                        className="text-[10.5px] font-semibold"
                        style={{
                          color: done
                            ? "#20C997"
                            : active
                              ? "var(--text-1)"
                              : "var(--text-4)",
                        }}
                      >
                        {st.label}
                      </span>
                    </div>
                    {idx < STEPS.length - 1 && (
                      <div
                        className="h-[1px] flex-1"
                        style={{
                          background: done ? "rgba(32, 201, 151, 0.45)" : "var(--border-1)",
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Version transition pill */}
          {rel && phase !== "up_to_date" && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
              <div className="flex items-center gap-2 font-mono">
                <span
                  className="px-2 py-0.5 rounded-md"
                  style={{ background: "var(--bg-2)", color: "var(--text-3)" }}
                >
                  v{snapshot.current_version}
                </span>
                <ArrowRight size={13} style={{ color: "#32D5E8" }} />
                <span
                  className="px-2 py-0.5 rounded-md font-bold"
                  style={{
                    background: "rgba(32, 201, 151, 0.16)",
                    color: "#20C997",
                    border: "1px solid rgba(32, 201, 151, 0.3)",
                  }}
                >
                  v{rel.version}
                </span>
              </div>
              {rel.published_at && (
                <span className="text-[10.5px] flex items-center gap-1" style={{ color: "var(--text-4)" }}>
                  <Clock size={11} />
                  {new Date(rel.published_at).toLocaleDateString()}
                </span>
              )}
            </div>
          )}

          {/* Download Progress Bar (Downloading / Paused / Verifying) */}
          {(phase === "downloading" || phase === "paused" || phase === "verifying") && (
            <div
              className="p-3.5 rounded-xl space-y-2"
              style={{ background: "var(--bg-2)", border: "1px solid var(--border-1)" }}
            >
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold" style={{ color: "var(--text-1)" }}>
                  {phase === "verifying"
                    ? "Verifying SHA-256 & binary signature..."
                    : phase === "paused"
                      ? `Download paused (${pct.toFixed(1)}%)`
                      : `Downloading ${rel?.asset_name || "update"}...`}
                </span>
                <span className="font-mono font-bold tabular-nums text-[#32D5E8]">
                  {pct.toFixed(1)}%
                </span>
              </div>

              <div
                className="w-full h-2 rounded-full overflow-hidden"
                style={{ background: "var(--bg-3)" }}
              >
                <div
                  className="h-full rounded-full transition-all duration-200"
                  style={{
                    width: `${Math.max(3, pct)}%`,
                    background:
                      phase === "paused"
                        ? "#F5B942"
                        : phase === "verifying"
                          ? "#20C997"
                          : "linear-gradient(90deg, #32D5E8, #20C997)",
                  }}
                />
              </div>

              <div
                className="flex items-center justify-between text-[10px] font-mono tabular-nums"
                style={{ color: "var(--text-4)" }}
              >
                <span>
                  {formatBytesCompact(snapshot.downloaded_bytes)} /{" "}
                  {formatBytesCompact(snapshot.total_bytes || rel?.asset_size || 0)}
                </span>
                <span>
                  {phase === "downloading"
                    ? [speedText, etaText].filter(Boolean).join(" • ") || "Starting..."
                    : phase === "paused"
                      ? "Resumable from partial file"
                      : "Checking hash..."}
                </span>
              </div>
            </div>
          )}

          {/* Ready-to-install SHA-256 verified banner */}
          {(phase === "ready_to_install" || phase === "installing") && (
            <div
              className="p-3.5 rounded-xl flex items-start gap-2.5"
              style={{
                background: "rgba(32, 201, 151, 0.11)",
                border: "1px solid rgba(32, 201, 151, 0.3)",
              }}
            >
              <CheckCircle2 size={16} className="text-[#20C997] shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-[12px] font-semibold" style={{ color: "var(--text-1)" }}>
                  Installer downloaded & integrity verified
                </p>
                {snapshot.verified_sha256 && (
                  <p className="text-[10px] font-mono truncate" style={{ color: "var(--text-3)" }}>
                    SHA-256: {snapshot.verified_sha256}
                  </p>
                )}
                <p className="text-[10.5px]" style={{ color: "var(--text-3)" }}>
                  Your open workspace tabs and session state will be saved cleanly before restart.
                </p>
              </div>
            </div>
          )}

          {/* Error Diagnostics Panel */}
          {phase === "error" && error && (
            <div
              className="p-3.5 rounded-xl space-y-2"
              style={{
                background: "rgba(241, 107, 117, 0.1)",
                border: "1px solid rgba(241, 107, 117, 0.32)",
              }}
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle size={16} className="text-[#F16B75] shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="text-[12px] font-semibold text-[#F16B75]">{error.message}</p>
                    <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300">
                      {error.code}
                    </span>
                  </div>
                  <p className="text-[11px] mt-1 leading-relaxed" style={{ color: "var(--text-2)" }}>
                    {error.hint}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Release Notes Changelog */}
          {rel && rel.notes.trim().length > 0 && (
            <div className="space-y-1.5">
              <span
                className="text-[10px] font-bold uppercase tracking-wider block"
                style={{ color: "var(--text-4)" }}
              >
                What&apos;s New in {rel.tag_name}
              </span>
              <div
                className="p-3.5 rounded-xl max-h-52 overflow-y-auto text-[11.5px] leading-relaxed prose prose-sm prose-invert max-w-none"
                style={{
                  background: "var(--bg-2)",
                  border: "1px solid var(--border-1)",
                  color: "var(--text-2)",
                }}
              >
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{rel.notes}</ReactMarkdown>
              </div>
            </div>
          )}

          {/* Up to Date summary */}
          {phase === "up_to_date" && (
            <div
              className="p-3.5 rounded-xl flex items-center gap-2.5"
              style={{
                background: "rgba(50, 213, 232, 0.08)",
                border: "1px solid rgba(50, 213, 232, 0.22)",
              }}
            >
              <CheckCircle2 size={16} className="text-[#32D5E8] shrink-0" />
              <div className="text-[11.5px]" style={{ color: "var(--text-2)" }}>
                You are running the latest version (<strong style={{ color: "var(--text-1)" }}>v{snapshot.current_version}</strong>) on the{" "}
                <strong style={{ color: "var(--text-1)" }}>{snapshot.channel}</strong> channel.
              </div>
            </div>
          )}
        </div>

        {/* Modal Action Footer */}
        <div
          className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 shrink-0"
          style={{ borderTop: "1px solid var(--border-1)", background: "var(--bg-1)" }}
        >
          <div className="flex items-center gap-2">
            {(rel?.html_url || error?.fallback_url) && (
              <button
                type="button"
                onClick={openReleasePage}
                className="text-[11px] font-medium inline-flex items-center gap-1 hover:underline"
                style={{ color: "var(--text-3)" }}
              >
                <ExternalLink size={11} /> GitHub Release
              </button>
            )}
            {snapshot.downloaded_file_path && (
              <button
                type="button"
                onClick={openInstallerFolder}
                className="text-[11px] font-medium inline-flex items-center gap-1 hover:underline"
                style={{ color: "var(--text-3)" }}
              >
                <FolderOpen size={11} /> Show File
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {phase === "available" && rel && (
              <>
                <button
                  type="button"
                  onClick={() => skipVersion(rel.version)}
                  className="btn-glass text-[11px] py-1.5 px-3"
                >
                  Skip Version
                </button>
                <button
                  type="button"
                  onClick={remindMeLater}
                  className="btn-glass text-[11px] py-1.5 px-3"
                >
                  Later
                </button>
                <button
                  type="button"
                  onClick={downloadUpdate}
                  className="btn-accent text-[11.5px] font-semibold py-1.5 px-4 inline-flex items-center gap-1.5"
                >
                  <Download size={13} />
                  {snapshot.downloaded_bytes > 0 ? "Resume Download" : "Download Update"}
                </button>
              </>
            )}

            {phase === "downloading" && (
              <>
                <button
                  type="button"
                  onClick={cancelDownload}
                  className="btn-glass text-[11px] py-1.5 px-3 text-rose-400"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={pauseDownload}
                  className="btn-glass text-[11.5px] font-semibold py-1.5 px-3.5 inline-flex items-center gap-1.5"
                >
                  <Pause size={12} /> Pause
                </button>
              </>
            )}

            {phase === "paused" && (
              <>
                <button
                  type="button"
                  onClick={cancelDownload}
                  className="btn-glass text-[11px] py-1.5 px-3 text-rose-400"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={downloadUpdate}
                  className="btn-accent text-[11.5px] font-semibold py-1.5 px-4 inline-flex items-center gap-1.5"
                >
                  <Play size={12} fill="currentColor" /> Resume
                </button>
              </>
            )}

            {phase === "verifying" && (
              <button
                type="button"
                disabled
                className="btn-glass text-[11.5px] font-semibold py-1.5 px-4 inline-flex items-center gap-2 opacity-75"
              >
                <RefreshCw size={12} className="animate-spin" /> Verifying...
              </button>
            )}

            {(phase === "ready_to_install" || phase === "installing") && (
              <>
                {phase === "ready_to_install" && (
                  <button
                    type="button"
                    onClick={closeDialog}
                    className="btn-glass text-[11px] py-1.5 px-3"
                  >
                    Later
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleInstallNow}
                  disabled={phase === "installing" || installingClick}
                  className="px-4 py-1.5 rounded-xl text-[11.5px] font-bold inline-flex items-center gap-1.5 transition-all"
                  style={{
                    background: "linear-gradient(135deg, #20C997, #32D5E8)",
                    color: "#080D18",
                  }}
                >
                  {phase === "installing" || installingClick ? (
                    <>
                      <RefreshCw size={12} className="animate-spin" /> Restarting...
                    </>
                  ) : (
                    <>
                      <RotateCcw size={12} /> Restart &amp; Update
                    </>
                  )}
                </button>
              </>
            )}

            {(phase === "idle" || phase === "checking" || phase === "up_to_date") && (
              <button
                type="button"
                onClick={() => checkForUpdate(true)}
                disabled={phase === "checking"}
                className="btn-accent text-[11.5px] font-semibold py-1.5 px-4 inline-flex items-center gap-1.5"
              >
                <RefreshCw size={12} className={phase === "checking" ? "animate-spin" : ""} />
                {phase === "checking" ? "Checking..." : "Check Now"}
              </button>
            )}

            {phase === "error" && (
              <button
                type="button"
                onClick={() => (rel && snapshot.error?.code !== "asset_missing" ? downloadUpdate() : checkForUpdate(true))}
                className="btn-accent text-[11.5px] font-semibold py-1.5 px-4 inline-flex items-center gap-1.5"
              >
                <RefreshCw size={12} /> Retry
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
