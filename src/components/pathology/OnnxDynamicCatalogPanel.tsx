import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import {
  Download,
  FilePlus2,
  RefreshCw,
  CheckCircle2,
  X,
  AlertCircle,
  CloudDownload,
} from "lucide-react";
import { useNotification } from "../../contexts/NotificationContext";
import { useAppSettings } from "../../hooks/useAppSettings";

export interface RemoteOnnxAsset {
  name: string;
  model_id: string;
  download_url: string;
  size_bytes: number;
  updated_at: string;
  digest?: string | null;
  release_tag: string;
  is_installed: boolean;
  local_path?: string | null;
  description?: string | null;
}

interface OnnxDownloadProgressEvent {
  file_name: string;
  downloaded_bytes: number;
  total_bytes: number;
  percentage: number;
  speed_bps: number;
  status: string;
  error?: string | null;
}

interface OnnxDynamicCatalogPanelProps {
  onModelInstalled?: () => void;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function OnnxDynamicCatalogPanel({
  onModelInstalled,
}: OnnxDynamicCatalogPanelProps) {
  const notif = useNotification();
  const settings = useAppSettings((s) => s.settings);

  const [releaseTag, setReleaseTag] = useState("onnx-models-v1");
  const [assets, setAssets] = useState<RemoteOnnxAsset[]>([]);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [hasScanned, setHasScanned] = useState(false);
  const [installingLocal, setInstallingLocal] = useState(false);
  const [progressMap, setProgressMap] = useState<Record<string, OnnxDownloadProgressEvent>>({});

  useEffect(() => {
    const unlistenPromise = listen<OnnxDownloadProgressEvent>(
      "onnx_download_progress",
      (event) => {
        const payload = event.payload;
        setProgressMap((prev) => ({
          ...prev,
          [payload.file_name]: payload,
        }));
      }
    );
    return () => {
      unlistenPromise.then((fn) => fn()).catch(() => {});
    };
  }, []);

  const handleInstallLocal = async () => {
    const selected = await open({
      multiple: false,
      title: "Select Local ONNX Model (.onnx)",
      filters: [{ name: "ONNX Vision Models", extensions: ["onnx"] }],
    });
    const sourcePath = Array.isArray(selected) ? selected[0] : selected;
    if (!sourcePath) return;

    setInstallingLocal(true);
    try {
      const manifest = await invoke<{ display_name: string }>("onnx_install_from_file", {
        sourcePath,
        targetDir: settings.default_models_dir || null,
      });
      notif.success(`Installed local ONNX model: ${manifest.display_name}`);
      onModelInstalled?.();
      if (hasScanned) {
        await handleScanRelease();
      }
    } catch (err) {
      notif.error(`Failed to install local ONNX model: ${String(err)}`);
    } finally {
      setInstallingLocal(false);
    }
  };

  const handleScanRelease = async () => {
    setScanning(true);
    setScanError(null);
    setHasScanned(true);
    try {
      const list = await invoke<RemoteOnnxAsset[]>("onnx_fetch_release_catalog", {
        releaseTag,
        modelsDir: settings.default_models_dir || null,
      });
      setAssets(Array.isArray(list) ? list : []);
    } catch (err) {
      setScanError(String(err));
      setAssets([]);
    } finally {
      setScanning(false);
    }
  };

  const handleDownloadAndInstall = async (asset: RemoteOnnxAsset) => {
    setProgressMap((prev) => ({
      ...prev,
      [asset.name]: {
        file_name: asset.name,
        downloaded_bytes: 0,
        total_bytes: asset.size_bytes,
        percentage: 0,
        speed_bps: 0,
        status: "downloading",
      },
    }));

    try {
      await invoke<string>("onnx_download_and_install", {
        downloadUrl: asset.download_url,
        fileName: asset.name,
        targetDir: settings.default_models_dir || null,
      });
      notif.success(`Downloaded and installed ${asset.name}`);
      onModelInstalled?.();
      await handleScanRelease();
    } catch (err) {
      notif.error(`Download failed: ${String(err)}`);
    }
  };

  const handleCancelDownload = async (fileName: string) => {
    try {
      await invoke("onnx_cancel_download", { fileName });
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="p-4 rounded-2xl bg-[#101827] border border-[#32D5E8]/25 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-[#32D5E8]/10 text-[#32D5E8]">
            <CloudDownload size={18} />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[#E8EEF8]">
              Dynamic ONNX Model Installer & GitHub Release Downloader
            </h2>
            <p className="text-[11px] text-[#8998AE]">
              Install a local .onnx file from disk or scan & auto-install official release assets
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={installingLocal}
            onClick={handleInstallLocal}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/[0.06] hover:bg-white/[0.12] text-[#E8EEF8] border border-white/[0.1] disabled:opacity-50"
          >
            <FilePlus2 size={14} className="text-[#32D5E8]" />
            {installingLocal ? "Installing..." : "Install Local .onnx File"}
          </button>

          <input
            value={releaseTag}
            onChange={(e) => setReleaseTag(e.target.value)}
            placeholder="Release tag (onnx-models-v1)"
            className="px-2.5 py-1.5 rounded-xl text-xs font-mono bg-[#0B1220] border border-white/[0.1] text-[#E8EEF8] w-40"
          />

          <button
            type="button"
            disabled={scanning}
            onClick={handleScanRelease}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-[#32D5E8] hover:bg-[#52E0F2] text-[#080D18] disabled:opacity-50"
          >
            <RefreshCw size={13} className={scanning ? "animate-spin" : ""} />
            {scanning ? "Scanning..." : "Scan Release Models"}
          </button>
        </div>
      </div>

      {scanError && (
        <div className="p-3 rounded-xl bg-[#F16B75]/10 border border-[#F16B75]/30 text-xs text-[#F16B75] flex items-center gap-2">
          <AlertCircle size={14} className="shrink-0" />
          <span>{scanError}</span>
        </div>
      )}

      {hasScanned && !scanning && !scanError && assets.length === 0 && (
        <div className="p-4 rounded-xl bg-[#0B1220] text-xs text-[#8998AE] text-center">
          No .onnx assets found in release <span className="font-mono">{releaseTag}</span>.
        </div>
      )}

      {assets.length > 0 && (
        <div className="space-y-2.5">
          {assets.map((asset) => {
            const prog = progressMap[asset.name];
            const isDownloading =
              prog && (prog.status === "downloading" || prog.status === "installing");

            return (
              <div
                key={asset.name}
                className="p-3.5 rounded-xl bg-[#0B1220] border border-white/[0.08] space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold font-mono text-[#E8EEF8]">
                        {asset.name}
                      </span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-white/[0.06] text-[#8998AE]">
                        {formatMb(asset.size_bytes)}
                      </span>
                      {asset.is_installed && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#20C997]/15 text-[#20C997]">
                          <CheckCircle2 size={10} />
                          Installed
                        </span>
                      )}
                    </div>
                    {asset.description && (
                      <div className="text-[11px] text-[#8998AE] mt-0.5">{asset.description}</div>
                    )}
                    {asset.digest && (
                      <div className="text-[10px] font-mono text-[#607085] truncate">
                        Digest: {asset.digest}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isDownloading ? (
                      <button
                        type="button"
                        onClick={() => handleCancelDownload(asset.name)}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium bg-[#F16B75]/15 text-[#F16B75]"
                      >
                        <X size={13} />
                        Cancel
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleDownloadAndInstall(asset)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#32D5E8]/15 hover:bg-[#32D5E8]/25 text-[#32D5E8] border border-[#32D5E8]/35"
                      >
                        <Download size={13} />
                        {asset.is_installed ? "Re-download & Update" : "Download & Auto-Install"}
                      </button>
                    )}
                  </div>
                </div>

                {isDownloading && prog && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] font-mono text-[#8998AE]">
                      <span>
                        {prog.status === "installing"
                          ? "Verifying & installing..."
                          : `${formatMb(prog.downloaded_bytes)} / ${formatMb(prog.total_bytes)}`}
                      </span>
                      <span>
                        {prog.percentage.toFixed(1)}% • {(prog.speed_bps / (1024 * 1024)).toFixed(2)}{" "}
                        MB/s
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                      <div
                        className="h-full bg-[#32D5E8] transition-all duration-150"
                        style={{ width: `${Math.min(100, Math.max(2, prog.percentage))}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
