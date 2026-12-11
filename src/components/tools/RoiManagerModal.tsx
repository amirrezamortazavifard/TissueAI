import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  X,
  Plus,
  Trash2,
  Undo2,
  Redo2,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Save,
  FolderOpen,
  FileJson,
  Ruler,
  Combine,
  RefreshCw,
} from "lucide-react";
import { useAppSettings } from "../../hooks/useAppSettings";
import { defaultExportPath } from "../../lib/exportPath";

export interface RoiMeasurementData {
  area_px: number;
  area_physical: number;
  perimeter_px: number;
  perimeter_physical: number;
  circularity: number;
  aspect_ratio: number;
  feret_max_physical: number;
  feret_min_physical: number;
  centroid_x_physical: number;
  centroid_y_physical: number;
  unit_name: string;
  is_calibrated: boolean;
  mean_intensity?: number | null;
  min_intensity?: number | null;
  max_intensity?: number | null;
  std_dev_intensity?: number | null;
}

export interface RoiItemDto {
  id: string;
  name: string;
  shape:
    | { type: "Rectangle"; x: number; y: number; width: number; height: number }
    | { type: "Ellipse"; center_x: number; center_y: number; radius_x: number; radius_y: number }
    | { type: "Polygon"; points: Array<{ x: number; y: number }> }
    | { type: "Polyline"; points: Array<{ x: number; y: number }> }
    | { type: "Point"; point: { x: number; y: number } }
    | { type: "MultiPoint"; points: Array<{ x: number; y: number }> };
  color: string;
  group_name: string;
  slide_id?: string | null;
  parent_id?: string | null;
  class_id?: string | null;
  class_name?: string | null;
  is_visible: boolean;
  is_locked: boolean;
  tags: string[];
  notes?: string | null;
  measurements?: RoiMeasurementData | null;
}

interface SciAssetBrief {
  asset_id: string;
  asset_name: string;
}

interface RoiManagerModalProps {
  openModal: boolean;
  onClose: () => void;
  onChanged?: (count: number) => void;
}

export function RoiManagerModal({ openModal, onClose, onChanged }: RoiManagerModalProps) {
  const reportsDir = useAppSettings((s) => s.settings.reports_dir);
  const defaultUmPerPx = useAppSettings((s) => s.settings.default_um_per_px) || 0.5;

  const [rois, setRois] = useState<RoiItemDto[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [assets, setAssets] = useState<SciAssetBrief[]>([]);
  const [selectedAssetId, setSelectedAssetId] = useState<string>("");
  const [activeMeasurements, setActiveMeasurements] = useState<RoiMeasurementData | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Add ROI form
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState("Region A");
  const [newShapeType, setNewShapeType] = useState<"Rectangle" | "Ellipse" | "Point">("Rectangle");
  const [newX, setNewX] = useState(100);
  const [newY, setNewY] = useState(100);
  const [newW, setNewW] = useState(160);
  const [newH, setNewH] = useState(120);
  const [newColor, setNewColor] = useState("#32D5E8");
  const [newGroup, setNewGroup] = useState("Manual");

  const refresh = useCallback(async () => {
    try {
      const [list, loadedAssets] = await Promise.all([
        invoke<RoiItemDto[]>("roi_list", { slideId: null }),
        invoke<SciAssetBrief[]>("sci_image_list_assets").catch(() => []),
      ]);
      setRois(list);
      setAssets(loadedAssets);
      if (loadedAssets.length > 0 && !selectedAssetId) {
        setSelectedAssetId(loadedAssets[0].asset_id);
      }
      onChanged?.(list.length);
    } catch (e) {
      setErrorMsg(String(e));
    }
  }, [onChanged, selectedAssetId]);

  useEffect(() => {
    if (openModal) refresh();
  }, [openModal, refresh]);

  if (!openModal) return null;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev.slice(-1), id]
    );
  };

  const handleAddRoi = async () => {
    setErrorMsg(null);
    const shape =
      newShapeType === "Rectangle"
        ? { type: "Rectangle" as const, x: newX, y: newY, width: newW, height: newH }
        : newShapeType === "Ellipse"
        ? {
            type: "Ellipse" as const,
            center_x: newX + newW / 2,
            center_y: newY + newH / 2,
            radius_x: Math.max(1, newW / 2),
            radius_y: Math.max(1, newH / 2),
          }
        : { type: "Point" as const, point: { x: newX, y: newY } };

    try {
      await invoke("roi_add", {
        item: {
          id: "",
          name: newName.trim() || "ROI",
          shape,
          color: newColor,
          group_name: newGroup.trim() || "Manual",
          slide_id: null,
          parent_id: null,
          class_id: null,
          class_name: null,
          is_visible: true,
          is_locked: false,
          tags: ["manual"],
          notes: null,
          measurements: null,
        },
        calibration: {
          pixel_width_um: defaultUmPerPx,
          pixel_height_um: defaultUmPerPx,
          unit_name: "µm",
          source: "Manual",
        },
      });
      setShowAddForm(false);
      setStatusMsg("Added ROI.");
      await refresh();
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  const handleUpdateRoi = async (item: RoiItemDto, patch: Partial<RoiItemDto>) => {
    try {
      await invoke("roi_update", {
        item: { ...item, ...patch },
        calibration: null,
      });
      await refresh();
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  const handleDeleteRoi = async (roiId: string) => {
    try {
      await invoke("roi_delete", { roiId });
      setSelectedIds((p) => p.filter((x) => x !== roiId));
      await refresh();
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  const handleClearAll = async () => {
    try {
      await invoke("roi_clear", { slideId: null });
      setSelectedIds([]);
      setActiveMeasurements(null);
      setStatusMsg("Cleared all ROIs.");
      await refresh();
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  const handleUndo = async () => {
    const ok = await invoke<boolean>("roi_undo").catch(() => false);
    setStatusMsg(ok ? "Undid last ROI change." : "Nothing to undo.");
    await refresh();
  };

  const handleRedo = async () => {
    const ok = await invoke<boolean>("roi_redo").catch(() => false);
    setStatusMsg(ok ? "Redid ROI change." : "Nothing to redo.");
    await refresh();
  };

  const handleBooleanOp = async (operation: "union" | "intersection" | "difference") => {
    if (selectedIds.length < 2) {
      setErrorMsg("Select 2 ROIs to perform a boolean operation.");
      return;
    }
    setErrorMsg(null);
    try {
      const created = await invoke<RoiItemDto>("roi_boolean_operation", {
        roiIdA: selectedIds[0],
        roiIdB: selectedIds[1],
        operation,
      });
      setStatusMsg(`Created ${operation} ROI: ${created.name}`);
      await refresh();
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  const handleMeasure = async (roiId: string) => {
    setErrorMsg(null);
    try {
      const m = selectedAssetId
        ? await invoke<RoiMeasurementData>("roi_measure_with_image", {
            roiId,
            assetId: selectedAssetId,
          })
        : await invoke<RoiMeasurementData>("roi_measure", { roiId });
      setActiveMeasurements(m);
      setStatusMsg("Updated ROI measurements.");
      await refresh();
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  const handleSaveRois = async () => {
    const path = await save({
      filters: [{ name: "TissueAI ROIs JSON", extensions: ["json"] }],
      defaultPath: defaultExportPath(reportsDir, "rois_workspace.json"),
    });
    if (!path) return;
    try {
      await invoke("roi_save_to_file", { path });
      setStatusMsg(`Saved ROIs to ${path}`);
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  const handleLoadRois = async () => {
    const path = await open({
      multiple: false,
      filters: [{ name: "TissueAI ROIs JSON", extensions: ["json"] }],
    });
    if (!path || typeof path !== "string") return;
    try {
      const count = await invoke<number>("roi_load_from_file", { path });
      setStatusMsg(`Loaded ${count} ROI(s) from file.`);
      await refresh();
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  const handleExportGeoJson = async () => {
    try {
      const geojson = await invoke<string>("roi_export_geojson", { slideId: null });
      const path = await save({
        filters: [{ name: "GeoJSON Annotations", extensions: ["geojson", "json"] }],
        defaultPath: defaultExportPath(reportsDir, "rois.geojson"),
      });
      if (!path) return;
      await invoke("write_text_file", { path, content: geojson });
      setStatusMsg(`Exported GeoJSON to ${path}`);
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  const handleImportGeoJson = async () => {
    try {
      const selected = await open({
        filters: [{ name: "QuPath / Standard GeoJSON", extensions: ["geojson", "json"] }],
        multiple: false,
      });
      if (!selected || Array.isArray(selected)) return;
      const imported = await invoke<unknown[]>("roi_import_geojson", {
        filePath: selected,
        slideId: null,
      });
      await refresh();
      setStatusMsg(`Imported ${imported.length} ROI(s) from GeoJSON`);
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  const handleExportTsv = async () => {
    try {
      const path = await save({
        filters: [{ name: "Tab-Separated Values", extensions: ["tsv", "txt"] }],
        defaultPath: defaultExportPath(reportsDir, "rois.tsv"),
      });
      if (!path) return;
      await invoke<string>("export_rois_tsv", { slideId: null, filePath: path });
      setStatusMsg(`Exported TSV to ${path}`);
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  const handleExportOmeXml = async () => {
    try {
      const path = await save({
        filters: [{ name: "OME-XML Annotations", extensions: ["ome.xml", "xml"] }],
        defaultPath: defaultExportPath(reportsDir, "rois.ome.xml"),
      });
      if (!path) return;
      await invoke<string>("export_rois_ome_xml", { slideId: null, filePath: path });
      setStatusMsg(`Exported OME-XML to ${path}`);
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-4xl max-h-[86vh] rounded-2xl bg-[#0B1220] border border-white/10 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[#E8EEF8] flex items-center gap-2">
              ROI Manager
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-[#32D5E8]/15 text-[#32D5E8]">
                {rois.length} ROIs
              </span>
            </h2>
            <p className="text-[11px] text-[#8998AE]">
              Manage regions, boolean geometry (select 2), measurements, and GeoJSON export
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-[#8998AE] hover:text-white hover:bg-white/10">
            <X size={16} />
          </button>
        </div>

        {/* Toolbar */}
        <div className="px-5 py-2.5 border-b border-white/[0.06] flex flex-wrap items-center gap-1.5 bg-[#101827]">
          <button onClick={() => setShowAddForm((v) => !v)} className="btn-accent !px-2.5 !py-1 !text-[11px] flex items-center gap-1">
            <Plus size={12} /> New ROI
          </button>
          <button onClick={handleUndo} className="btn-glass !px-2.5 !py-1 !text-[11px] flex items-center gap-1">
            <Undo2 size={12} /> Undo
          </button>
          <button onClick={handleRedo} className="btn-glass !px-2.5 !py-1 !text-[11px] flex items-center gap-1">
            <Redo2 size={12} /> Redo
          </button>
          <div className="h-4 w-px bg-white/10 mx-1" />
          <button
            onClick={() => handleBooleanOp("union")}
            disabled={selectedIds.length < 2}
            className="btn-glass !px-2.5 !py-1 !text-[11px] flex items-center gap-1 disabled:opacity-40"
          >
            <Combine size={12} /> Union
          </button>
          <button
            onClick={() => handleBooleanOp("intersection")}
            disabled={selectedIds.length < 2}
            className="btn-glass !px-2.5 !py-1 !text-[11px] disabled:opacity-40"
          >
            Intersect
          </button>
          <button
            onClick={() => handleBooleanOp("difference")}
            disabled={selectedIds.length < 2}
            className="btn-glass !px-2.5 !py-1 !text-[11px] disabled:opacity-40"
          >
            Subtract
          </button>
          <div className="h-4 w-px bg-white/10 mx-1" />
          <button onClick={handleLoadRois} className="btn-glass !px-2.5 !py-1 !text-[11px] flex items-center gap-1">
            <FolderOpen size={12} /> Load
          </button>
          <button onClick={handleSaveRois} disabled={rois.length === 0} className="btn-glass !px-2.5 !py-1 !text-[11px] flex items-center gap-1 disabled:opacity-40">
            <Save size={12} /> Save
          </button>
          <button onClick={handleImportGeoJson} className="btn-glass !px-2.5 !py-1 !text-[11px] flex items-center gap-1 text-[#20C997]" title="Import QuPath / Standard GeoJSON">
            <FileJson size={12} /> Import GeoJSON
          </button>
          <button onClick={handleExportGeoJson} disabled={rois.length === 0} className="btn-glass !px-2.5 !py-1 !text-[11px] flex items-center gap-1 text-[#32D5E8] disabled:opacity-40">
            <FileJson size={12} /> GeoJSON
          </button>
          <button onClick={handleExportTsv} disabled={rois.length === 0} className="btn-glass !px-2.5 !py-1 !text-[11px] flex items-center gap-1 text-[#8998AE] hover:text-white disabled:opacity-40">
            TSV
          </button>
          <button onClick={handleExportOmeXml} disabled={rois.length === 0} className="btn-glass !px-2.5 !py-1 !text-[11px] flex items-center gap-1 text-[#8998AE] hover:text-white disabled:opacity-40">
            OME-XML
          </button>
          <div className="flex-1" />
          <button onClick={refresh} className="btn-glass !px-2 !py-1 !text-[11px]" title="Refresh">
            <RefreshCw size={12} />
          </button>
          <button onClick={handleClearAll} disabled={rois.length === 0} className="btn-glass !px-2.5 !py-1 !text-[11px] text-red-400 disabled:opacity-40">
            Clear All
          </button>
        </div>

        {/* Add ROI Inline Form */}
        {showAddForm && (
          <div className="px-5 py-3 bg-[#151F30] border-b border-white/[0.08] grid grid-cols-2 sm:grid-cols-8 gap-2 items-end text-xs">
            <label className="col-span-2">
              <span className="text-[10px] text-[#8998AE]">Name</span>
              <input value={newName} onChange={(e) => setNewName(e.target.value)} className="glass-input w-full text-xs mt-0.5" />
            </label>
            <label>
              <span className="text-[10px] text-[#8998AE]">Shape</span>
              <select value={newShapeType} onChange={(e) => setNewShapeType(e.target.value as "Rectangle" | "Ellipse" | "Point")} className="glass-input w-full text-xs mt-0.5">
                <option value="Rectangle">Rect</option>
                <option value="Ellipse">Ellipse</option>
                <option value="Point">Point</option>
              </select>
            </label>
            <label>
              <span className="text-[10px] text-[#8998AE]">X / Y</span>
              <div className="flex gap-1 mt-0.5">
                <input type="number" value={newX} onChange={(e) => setNewX(Number(e.target.value))} className="glass-input w-1/2 text-xs" />
                <input type="number" value={newY} onChange={(e) => setNewY(Number(e.target.value))} className="glass-input w-1/2 text-xs" />
              </div>
            </label>
            <label>
              <span className="text-[10px] text-[#8998AE]">W / H</span>
              <div className="flex gap-1 mt-0.5">
                <input type="number" value={newW} onChange={(e) => setNewW(Number(e.target.value))} disabled={newShapeType === "Point"} className="glass-input w-1/2 text-xs" />
                <input type="number" value={newH} onChange={(e) => setNewH(Number(e.target.value))} disabled={newShapeType === "Point"} className="glass-input w-1/2 text-xs" />
              </div>
            </label>
            <label>
              <span className="text-[10px] text-[#8998AE]">Group</span>
              <input value={newGroup} onChange={(e) => setNewGroup(e.target.value)} className="glass-input w-full text-xs mt-0.5" />
            </label>
            <label>
              <span className="text-[10px] text-[#8998AE]">Color</span>
              <input type="color" value={newColor} onChange={(e) => setNewColor(e.target.value)} className="w-full h-7 rounded bg-transparent border border-white/15 mt-0.5" />
            </label>
            <button onClick={handleAddRoi} className="btn-accent !py-1.5 text-xs font-bold">
              Add
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          <div className="flex-1 overflow-y-auto p-4 space-y-1.5">
            {rois.length === 0 ? (
              <div className="py-16 text-center text-xs text-[#8998AE]">
                No ROIs in workspace yet. Send detections/segmentations to ROIs or create one above.
              </div>
            ) : (
              rois.map((roi) => {
                const isSelected = selectedIds.includes(roi.id);
                return (
                  <div
                    key={roi.id}
                    onClick={() => toggleSelect(roi.id)}
                    className={`p-2.5 rounded-xl border flex items-center gap-3 cursor-pointer transition-all ${
                      isSelected
                        ? "bg-[#32D5E8]/10 border-[#32D5E8]/40"
                        : "bg-white/[0.02] border-white/[0.06] hover:bg-white/[0.04]"
                    }`}
                  >
                    <input
                      type="color"
                      value={roi.color || "#32D5E8"}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => handleUpdateRoi(roi, { color: e.target.value })}
                      className="w-5 h-5 rounded border border-white/15 bg-transparent shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[#E8EEF8] truncate">{roi.name}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-[#8998AE] font-mono">
                          {roi.shape.type}
                        </span>
                        <span className="text-[10px] text-[#607085]">{roi.group_name}</span>
                      </div>
                      {roi.measurements && (
                        <div className="text-[10px] font-mono text-[#8998AE] mt-0.5">
                          Area: {roi.measurements.area_px.toFixed(0)} px²
                          {roi.measurements.is_calibrated
                            ? ` (${roi.measurements.area_physical.toFixed(2)} ${roi.measurements.unit_name}²)`
                            : ""}
                          {" • "}Circ: {roi.measurements.circularity.toFixed(3)}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => handleMeasure(roi.id)}
                        className="p-1.5 rounded hover:bg-white/10 text-[#32D5E8]"
                        title="Measure ROI"
                      >
                        <Ruler size={13} />
                      </button>
                      <button
                        onClick={() => handleUpdateRoi(roi, { is_visible: !roi.is_visible })}
                        className="p-1.5 rounded hover:bg-white/10 text-[#8998AE]"
                        title="Toggle Visibility"
                      >
                        {roi.is_visible ? <Eye size={13} /> : <EyeOff size={13} />}
                      </button>
                      <button
                        onClick={() => handleUpdateRoi(roi, { is_locked: !roi.is_locked })}
                        className="p-1.5 rounded hover:bg-white/10 text-[#8998AE]"
                        title="Toggle Lock"
                      >
                        {roi.is_locked ? <Lock size={13} /> : <Unlock size={13} />}
                      </button>
                      <button
                        onClick={() => handleDeleteRoi(roi.id)}
                        className="p-1.5 rounded hover:bg-red-500/20 text-red-400"
                        title="Delete ROI"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Inspector / Measurement Sidebar */}
          <div className="w-full md:w-72 border-t md:border-t-0 md:border-l border-white/[0.08] p-4 bg-[#101827] space-y-3 overflow-y-auto">
            <div className="text-xs font-semibold text-[#E8EEF8]">Measurement & Intensity Target</div>
            <div>
              <label className="text-[10px] text-[#8998AE] block mb-1">
                Optional Scientific Image Asset (for intensity)
              </label>
              <select
                value={selectedAssetId}
                onChange={(e) => setSelectedAssetId(e.target.value)}
                className="glass-input w-full text-xs"
              >
                <option value="">Geometry Only</option>
                {assets.map((a) => (
                  <option key={a.asset_id} value={a.asset_id}>
                    {a.asset_name}
                  </option>
                ))}
              </select>
            </div>

            {activeMeasurements ? (
              <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.07] space-y-1.5 text-[11px] font-mono">
                <div className="flex justify-between">
                  <span className="text-[#8998AE]">Area (px²):</span>
                  <span className="text-[#E8EEF8]">{activeMeasurements.area_px.toFixed(1)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8998AE]">Physical Area:</span>
                  <span className="text-[#32D5E8]">
                    {activeMeasurements.area_physical.toFixed(2)} {activeMeasurements.unit_name}²
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8998AE]">Perimeter:</span>
                  <span className="text-[#E8EEF8]">{activeMeasurements.perimeter_px.toFixed(1)} px</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8998AE]">Circularity:</span>
                  <span className="text-[#E8EEF8]">{activeMeasurements.circularity.toFixed(4)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8998AE]">Feret Max:</span>
                  <span className="text-[#E8EEF8]">{activeMeasurements.feret_max_physical.toFixed(2)}</span>
                </div>
                {activeMeasurements.mean_intensity != null && (
                  <>
                    <div className="border-t border-white/10 pt-1.5 flex justify-between">
                      <span className="text-[#8998AE]">Mean Intensity:</span>
                      <span className="text-emerald-400">{activeMeasurements.mean_intensity.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#8998AE]">Min / Max:</span>
                      <span className="text-[#E8EEF8]">
                        {activeMeasurements.min_intensity?.toFixed(0)} / {activeMeasurements.max_intensity?.toFixed(0)}
                      </span>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-[#607085]">
                Click the ruler icon on any ROI row to inspect full morphometry and optional pixel intensity metrics.
              </p>
            )}

            {statusMsg && (
              <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-[11px] text-emerald-300">
                {statusMsg}
              </div>
            )}
            {errorMsg && (
              <div className="p-2 rounded-lg bg-red-500/10 border border-red-500/20 text-[11px] text-red-300 break-words">
                {errorMsg}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
