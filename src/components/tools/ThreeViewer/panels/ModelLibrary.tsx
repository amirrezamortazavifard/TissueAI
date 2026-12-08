import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ChevronDown, ChevronRight, Box, Layers, Microscope, AlertCircle } from "lucide-react";
import {
  useSceneStore,
  BIOLOGICAL_MODELS,
  HISTOLOGY_PRESETS,
  BiologicalModelType,
  SceneObject,
} from "@/stores/sceneStore";

interface RoiItemPayload {
  id: string;
  name: string;
  color: string;
  class_name?: string | null;
  shape: {
    type: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    center_x?: number;
    center_y?: number;
    radius_x?: number;
    radius_y?: number;
    point?: { x: number; y: number };
    points?: { x: number; y: number }[];
  };
}

function mapRoiClassToModel(label: string): BiologicalModelType {
  const lower = label.toLowerCase();
  if (lower.includes("purkinje")) return "purkinje_cell";
  if (lower.includes("erythro") || lower.includes("rbc") || lower.includes("blood")) return "erythrocyte";
  if (lower.includes("vessel") || lower.includes("artery") || lower.includes("capillary")) return "artery";
  if (lower.includes("myo") || lower.includes("muscle") || lower.includes("fiber")) return "myocyte";
  return "neuron";
}

function extractRoiCenter(shape: RoiItemPayload["shape"]): [number, number] {
  if (shape.type === "Rectangle" && shape.x !== undefined && shape.y !== undefined) {
    return [shape.x + (shape.width ?? 0) / 2, shape.y + (shape.height ?? 0) / 2];
  }
  if (shape.type === "Ellipse" && shape.center_x !== undefined && shape.center_y !== undefined) {
    return [shape.center_x, shape.center_y];
  }
  if (shape.type === "Point" && shape.point) {
    return [shape.point.x, shape.point.y];
  }
  if (Array.isArray(shape.points) && shape.points.length > 0) {
    const sx = shape.points.reduce((a, p) => a + p.x, 0) / shape.points.length;
    const sy = shape.points.reduce((a, p) => a + p.y, 0) / shape.points.length;
    return [sx, sy];
  }
  return [0, 0];
}

interface ModelCategory {
  name: string;
  models: typeof BIOLOGICAL_MODELS;
}

export default function ModelLibrary() {
  const addObject = useSceneStore((s) => s.addObject);
  const addObjectsBatch = useSceneStore((s) => s.addObjectsBatch);
  const requestFocusSelected = useSceneStore((s) => s.requestFocusSelected);
  const cloneCount = useSceneStore((s) => s.cloneCount);
  const setCloneCount = useSceneStore((s) => s.setCloneCount);

  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({
    Cells: true,
    "Pathology & Division": true,
    "Vessels & Glands": true,
  });
  const [importingRois, setImportingRois] = useState(false);
  const [roiNotice, setRoiNotice] = useState<string | null>(null);

  const categories: ModelCategory[] = BIOLOGICAL_MODELS.reduce<ModelCategory[]>((acc, model) => {
    let cat = acc.find((c) => c.name === model.category);
    if (!cat) {
      cat = { name: model.category, models: [] };
      acc.push(cat);
    }
    cat.models.push(model);
    return acc;
  }, []);

  const toggleCategory = (name: string) => {
    setExpandedCategories((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  const handleAddModel = (type: BiologicalModelType, color: string, name: string) => {
    const batch: Omit<SceneObject, "id">[] = [];
    for (let i = 0; i < cloneCount; i++) {
      const spread = cloneCount > 1 ? 26 : 6;
      const offsetX = cloneCount === 1 ? 0 : (Math.random() - 0.5) * spread;
      const offsetY = cloneCount === 1 ? 0 : (Math.random() - 0.5) * (spread * 0.6);
      const offsetZ = cloneCount === 1 ? 0 : (Math.random() - 0.5) * spread;
      batch.push({
        name: cloneCount > 1 ? `${name} ${i + 1}` : name,
        modelType: type,
        position: [offsetX, offsetY, offsetZ],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        color,
        visible: true,
        wireframe: false,
        opacity: 0.92,
        materialStyle: "standard",
      });
    }
    if (batch.length === 1) addObject(batch[0]);
    else addObjectsBatch(batch);
  };

  const handleLoadPreset = (presetId: string) => {
    const preset = HISTOLOGY_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    addObjectsBatch(preset.objects);
    requestFocusSelected();
  };

  const handleImportSlideRois = async () => {
    setImportingRois(true);
    setRoiNotice(null);
    try {
      const rois = await invoke<RoiItemPayload[]>("roi_list", { slideId: null });
      if (!rois || rois.length === 0) {
        setRoiNotice("No ROIs found in active slide workspace yet. Run Detection or add ROIs first.");
        return;
      }

      const centers = rois.map((r) => extractRoiCenter(r.shape));
      const meanX = centers.reduce((a, c) => a + c[0], 0) / centers.length;
      const meanY = centers.reduce((a, c) => a + c[1], 0) / centers.length;

      // Normalize spatial span to fit ~40 µm viewport comfortably
      let maxSpan = 1;
      for (const [cx, cy] of centers) {
        maxSpan = Math.max(maxSpan, Math.abs(cx - meanX), Math.abs(cy - meanY));
      }
      const normFactor = maxSpan > 20 ? 20 / maxSpan : 1;

      const mapped: Omit<SceneObject, "id">[] = rois.slice(0, 60).map((r, idx) => {
        const [cx, cy] = centers[idx];
        const label = r.class_name || r.name || "Cell";
        return {
          name: r.name || `${label} #${idx + 1}`,
          modelType: mapRoiClassToModel(label),
          position: [(cx - meanX) * normFactor, 0, (cy - meanY) * normFactor],
          rotation: [0, (idx % 6) * 0.4, 0],
          scale: [0.9, 0.9, 0.9],
          color: r.color || "#32D5E8",
          visible: true,
          wireframe: false,
          opacity: 0.9,
          materialStyle: "membrane",
        };
      });

      addObjectsBatch(mapped);
      requestFocusSelected();
      setRoiNotice(`Mapped ${mapped.length} slide ROI(s) into 3D space.`);
    } catch (e) {
      setRoiNotice(`ROI import failed: ${String(e)}`);
    } finally {
      setImportingRois(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Slide ROI Bridge */}
      <div
        className="p-3 rounded-xl space-y-2"
        style={{
          background: "rgba(50, 213, 232, 0.08)",
          border: "1px solid rgba(50, 213, 232, 0.25)",
        }}
      >
        <div className="flex items-center gap-2 text-xs font-semibold text-[#E8EEF8]">
          <Microscope size={14} className="text-[#32D5E8] shrink-0" />
          Slide Detection Bridge
        </div>
        <p className="text-[11px] text-[#8998AE] leading-snug">
          Project ROIs & detected cells from your active 2D slide directly into 3D cellular space.
        </p>
        <button
          type="button"
          onClick={handleImportSlideRois}
          disabled={importingRois}
          className="w-full py-1.5 px-3 rounded-lg text-xs font-semibold transition-opacity hover:opacity-90"
          style={{
            background: "var(--primary)",
            color: "var(--primary-foreground, #080D18)",
          }}
        >
          {importingRois ? "Importing ROIs..." : "Import Slide ROIs → 3D"}
        </button>
        {roiNotice && (
          <p className="text-[10px] text-[#A5F3FC] flex items-start gap-1 leading-tight pt-0.5">
            <AlertCircle size={11} className="shrink-0 mt-0.5" />
            <span>{roiNotice}</span>
          </p>
        )}
      </div>

      {/* Cellular Models */}
      <div className="space-y-2">
        <div className="section-label">Cellular Structures</div>

        {categories.map((cat) => (
          <div key={cat.name}>
            <button
              type="button"
              onClick={() => toggleCategory(cat.name)}
              className="flex items-center gap-2 w-full text-left py-1.5 px-2 rounded-lg hover:bg-white/5 transition-colors"
            >
              {expandedCategories[cat.name] ? (
                <ChevronDown size={14} className="text-white/40" />
              ) : (
                <ChevronRight size={14} className="text-white/40" />
              )}
              <span className="text-xs font-medium text-white/60 uppercase tracking-wider">
                {cat.name}
              </span>
            </button>

            {expandedCategories[cat.name] && (
              <div className="ml-2 space-y-1 mt-1">
                {cat.models.map((model) => (
                  <button
                    key={model.type}
                    type="button"
                    onClick={() => handleAddModel(model.type, model.color, model.name)}
                    className="flex items-center gap-3 w-full text-left py-2 px-2.5 rounded-lg hover:bg-white/5 transition-all group"
                  >
                    <div
                      className="w-7 h-7 rounded-lg flex items-center justify-center transition-transform group-hover:scale-110 shrink-0"
                      style={{
                        background: `${model.color}20`,
                        border: `1px solid ${model.color}40`,
                      }}
                    >
                      <Box size={13} style={{ color: model.color }} />
                    </div>
                    <div className="min-w-0">
                      <span className="text-xs font-medium text-white/80 group-hover:text-white transition-colors block truncate">
                        {model.name}
                      </span>
                      <span className="text-[10px] text-[#8998AE] block truncate">
                        {model.hint}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Clone Count */}
      <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between gap-2">
        <span className="text-xs text-[#8998AE]">Batch Spawn Count</span>
        <input
          type="number"
          min={1}
          max={50}
          value={cloneCount}
          onChange={(e) => setCloneCount(Math.max(1, Math.min(50, parseInt(e.target.value) || 1)))}
          className="input-field w-16 text-center text-xs py-1"
        />
      </div>

      {/* Histology Presets */}
      <div className="pt-3 border-t border-white/[0.06] space-y-2">
        <div className="section-label flex items-center gap-1.5">
          <Layers size={11} /> Histology Scenes
        </div>
        <div className="space-y-1.5">
          {HISTOLOGY_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleLoadPreset(preset.id)}
              className="w-full p-2.5 rounded-xl text-left transition-colors bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06]"
            >
              <p className="text-xs font-semibold text-[#E8EEF8]">{preset.name}</p>
              <p className="text-[10px] text-[#8998AE] mt-0.5 leading-snug">
                {preset.description}
              </p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
