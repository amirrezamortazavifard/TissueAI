import { useState, useEffect, useCallback, useMemo } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { X, FolderOpen, Image as ImageIcon, Search, ArrowLeft, ChevronRight, Folder } from "lucide-react";
import { FolderImage } from "./types";
import { useNotification } from "../../../contexts/NotificationContext";
import { useAgentWorkspace } from "@/hooks/useAgentWorkspace";

interface DirEntry {
  name: string;
  path: string;
  is_dir: boolean;
  size: number;
}

interface FolderScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectImage: (imagePath: string, siblingImages: FolderImage[]) => void;
}

const IMG_EXTENSIONS = [".png", ".jpg", ".jpeg", ".bmp", ".tif", ".tiff", ".svs", ".ndpi", ".mrxs", ".webp"];

function isSupportedImage(name: string): boolean {
  const lower = name.toLowerCase();
  return IMG_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export default function FolderScannerModal({
  isOpen,
  onClose,
  onSelectImage,
}: FolderScannerModalProps) {
  const persistedFolder = useAgentWorkspace((s) => s.folder);
  const setPersistedFolder = useAgentWorkspace((s) => s.setFolder);

  const [currentDir, setCurrentDir] = useState<string | null>(persistedFolder);
  const [subDirs, setSubDirs] = useState<DirEntry[]>([]);
  const [images, setImages] = useState<FolderImage[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const notif = useNotification();

  const scanDirectory = useCallback(
    async (dirPath: string, persistChoice = true) => {
      setCurrentDir(dirPath);
      if (persistChoice) {
        setPersistedFolder(dirPath);
      }
      setLoading(true);
      try {
        const entries = await invoke<DirEntry[]>("list_directory", { path: dirPath });
        const dirs = entries.filter((e) => e.is_dir);
        const filteredImages: FolderImage[] = entries
          .filter((e) => !e.is_dir && isSupportedImage(e.name))
          .map((e) => ({ name: e.name, path: e.path, size: e.size }));

        setSubDirs(dirs);
        setImages(filteredImages);
      } catch (e) {
        notif.error(`Failed to scan folder: ${e}`);
      } finally {
        setLoading(false);
      }
    },
    [notif, setPersistedFolder]
  );

  useEffect(() => {
    if (isOpen && persistedFolder && currentDir !== persistedFolder) {
      void scanDirectory(persistedFolder, false);
    } else if (isOpen && currentDir && images.length === 0 && subDirs.length === 0) {
      void scanDirectory(currentDir, false);
    }
  }, [isOpen, persistedFolder, currentDir, images.length, subDirs.length, scanDirectory]);

  const parentDir = useMemo(() => {
    if (!currentDir) return null;
    const split = Math.max(currentDir.lastIndexOf("/"), currentDir.lastIndexOf("\\"));
    return split <= 0 ? null : currentDir.slice(0, split);
  }, [currentDir]);

  if (!isOpen) return null;

  const handlePickDirectory = async () => {
    try {
      const selected = await open({ directory: true, multiple: false });
      if (selected && typeof selected === "string") {
        await scanDirectory(selected, true);
      }
    } catch (e) {
      notif.error(`Directory selection failed: ${e}`);
    }
  };

  const q = search.trim().toLowerCase();
  const filteredDirs = q ? subDirs.filter((d) => d.name.toLowerCase().includes(q)) : subDirs;
  const filteredImages = q ? images.filter((img) => img.name.toLowerCase().includes(q)) : images;

  return (
    <div className="aw-modal-backdrop" onClick={onClose}>
      <div className="aw-modal-card aw-fade-in" onClick={(e) => e.stopPropagation()}>
        <div className="aw-modal-header">
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <FolderOpen size={18} style={{ color: "var(--primary)" }} />
            <span style={{ fontSize: "14px", fontWeight: 700, color: "var(--text-1)" }}>
              Workspace Slide Explorer
            </span>
          </div>
          <button className="aw-icon-btn" onClick={onClose} title="Close">
            <X size={16} />
          </button>
        </div>

        <div style={{ padding: "14px", display: "flex", flexDirection: "column", gap: "10px" }}>
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <button
              className="aw-footer-btn primary"
              onClick={handlePickDirectory}
              style={{ padding: "7px 14px", borderRadius: "10px", flexShrink: 0 }}
            >
              <FolderOpen size={14} /> Choose Folder
            </button>

            {parentDir && (
              <button
                className="aw-icon-btn"
                onClick={() => void scanDirectory(parentDir, true)}
                title="Up one folder"
                style={{ border: "1px solid var(--border-2)" }}
              >
                <ArrowLeft size={14} />
              </button>
            )}

            {currentDir && (
              <div
                style={{
                  flex: 1,
                  background: "var(--bg-2)",
                  border: "1px solid var(--border-2)",
                  borderRadius: "10px",
                  padding: "6px 10px",
                  fontSize: "11px",
                  fontFamily: "monospace",
                  color: "var(--text-2)",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
                title={currentDir}
              >
                {currentDir}
              </div>
            )}
          </div>

          {(images.length > 0 || subDirs.length > 0) && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                background: "var(--bg-2)",
                padding: "6px 12px",
                borderRadius: "8px",
                border: "1px solid var(--border-2)",
              }}
            >
              <Search size={14} style={{ color: "var(--text-3)" }} />
              <input
                type="text"
                placeholder={`Filter ${subDirs.length} folders & ${images.length} slides...`}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{
                  background: "transparent",
                  border: "none",
                  outline: "none",
                  fontSize: "11px",
                  color: "var(--text-1)",
                  width: "100%",
                }}
              />
            </div>
          )}

          <div
            style={{
              height: "280px",
              overflowY: "auto",
              border: "1px solid var(--border-2)",
              borderRadius: "10px",
              background: "var(--bg-1)",
              padding: "8px",
              display: "flex",
              flexDirection: "column",
              gap: "8px",
            }}
          >
            {loading ? (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  height: "100%",
                  color: "var(--text-3)",
                  fontSize: "12px",
                }}
              >
                Scanning workspace directory...
              </div>
            ) : filteredDirs.length === 0 && filteredImages.length === 0 ? (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  height: "100%",
                  color: "var(--text-3)",
                  gap: "8px",
                }}
              >
                <FolderOpen size={30} style={{ opacity: 0.35 }} />
                <span style={{ fontSize: "12px" }}>
                  {currentDir
                    ? "No matching folders or supported pathology images found."
                    : "Choose a folder to browse slides and share context with AI Chat."}
                </span>
              </div>
            ) : (
              <>
                {filteredDirs.length > 0 && (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
                    {filteredDirs.map((dir) => (
                      <button
                        key={dir.path}
                        type="button"
                        onClick={() => void scanDirectory(dir.path, true)}
                        className="aw-explorer-card"
                      >
                        <Folder size={15} style={{ color: "#f59e0b", flexShrink: 0 }} />
                        <span className="aw-explorer-name">{dir.name}</span>
                        <ChevronRight size={13} style={{ color: "var(--text-3)", marginLeft: "auto" }} />
                      </button>
                    ))}
                  </div>
                )}

                {filteredImages.length > 0 && (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
                    {filteredImages.map((img) => (
                      <button
                        key={img.path}
                        type="button"
                        onClick={() => {
                          onSelectImage(img.path, images);
                          onClose();
                        }}
                        className="aw-explorer-card"
                      >
                        <ImageIcon size={16} style={{ color: "var(--primary)", flexShrink: 0 }} />
                        <div style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
                          <div className="aw-explorer-name">{img.name}</div>
                          <div style={{ fontSize: "9px", color: "var(--text-3)" }}>
                            {img.size >= 1024 * 1024
                              ? `${(img.size / 1024 / 1024).toFixed(2)} MB`
                              : `${Math.max(1, Math.round(img.size / 1024))} KB`}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
