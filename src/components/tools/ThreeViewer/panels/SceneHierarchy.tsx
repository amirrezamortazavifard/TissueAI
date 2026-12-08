import { useState, useMemo } from "react";
import { Eye, EyeOff, Box, Search, Crosshair, Trash2, Copy } from "lucide-react";
import { useSceneStore } from "@/stores/sceneStore";

export default function SceneHierarchy() {
  const objects = useSceneStore((s) => s.objects);
  const selectedId = useSceneStore((s) => s.selectedId);
  const selectObject = useSceneStore((s) => s.selectObject);
  const updateObject = useSceneStore((s) => s.updateObject);
  const setAllVisible = useSceneStore((s) => s.setAllVisible);
  const duplicateObject = useSceneStore((s) => s.duplicateObject);
  const removeObject = useSceneStore((s) => s.removeObject);
  const requestFocusSelected = useSceneStore((s) => s.requestFocusSelected);

  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return objects;
    return objects.filter(
      (o) =>
        o.name.toLowerCase().includes(q) || o.modelType.toLowerCase().includes(q)
    );
  }, [objects, query]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="section-label">Scene Objects ({objects.length})</div>
        {objects.length > 0 && (
          <div className="flex gap-1.5 text-[10px]">
            <button
              type="button"
              onClick={() => setAllVisible(true)}
              className="text-[#32D5E8] hover:underline"
            >
              Show All
            </button>
            <span className="text-white/20">•</span>
            <button
              type="button"
              onClick={() => setAllVisible(false)}
              className="text-[#8998AE] hover:underline"
            >
              Hide All
            </button>
          </div>
        )}
      </div>

      {objects.length > 3 && (
        <div className="relative">
          <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#8998AE]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter objects…"
            className="input-field w-full !pl-7 text-xs py-1"
          />
        </div>
      )}

      {objects.length === 0 ? (
        <div className="text-xs text-[#8998AE] py-8 text-center glass-card-static rounded-xl px-3">
          No objects in scene.
          <br />
          Add structures, presets, or ROIs from the Models tab.
        </div>
      ) : (
        <div className="space-y-1 max-h-[420px] overflow-y-auto pr-1">
          {filtered.map((obj) => {
            const isSelected = selectedId === obj.id;
            return (
              <div
                key={obj.id}
                onClick={() => selectObject(obj.id)}
                className="flex items-center gap-2 py-2 px-2.5 rounded-lg cursor-pointer transition-all group"
                style={{
                  background: isSelected ? "rgba(50, 213, 232, 0.1)" : "transparent",
                  border: `1px solid ${isSelected ? "rgba(50, 213, 232, 0.3)" : "transparent"}`,
                }}
              >
                <div
                  className="w-6 h-6 rounded flex items-center justify-center shrink-0"
                  style={{
                    background: `${obj.color}25`,
                    border: `1px solid ${obj.color}45`,
                  }}
                >
                  <Box size={10} style={{ color: obj.color }} />
                </div>

                <span
                  className="text-xs flex-1 truncate font-medium"
                  style={{ color: isSelected ? "#32D5E8" : "#CBD5E1" }}
                >
                  {obj.name}
                </span>

                <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      selectObject(obj.id);
                      requestFocusSelected();
                    }}
                    className="p-1 rounded hover:bg-white/10 text-[#8998AE] hover:text-[#32D5E8]"
                    title="Focus camera"
                  >
                    <Crosshair size={11} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      updateObject(obj.id, { visible: !obj.visible });
                    }}
                    className="p-1 rounded hover:bg-white/10 text-[#8998AE]"
                    title={obj.visible ? "Hide" : "Show"}
                  >
                    {obj.visible ? <Eye size={11} /> : <EyeOff size={11} className="opacity-45" />}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      duplicateObject(obj.id);
                    }}
                    className="p-1 rounded hover:bg-white/10 text-[#8998AE] hover:text-[#32D5E8]"
                    title="Duplicate"
                  >
                    <Copy size={11} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeObject(obj.id);
                    }}
                    className="p-1 rounded hover:bg-red-500/15 text-[#8998AE] hover:text-red-400"
                    title="Delete"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {objects.length > 0 && (
        <div className="pt-2 border-t border-white/[0.06] text-[10px] font-mono text-[#8998AE]">
          {objects.filter((o) => o.visible).length} visible / {objects.length} total
        </div>
      )}
    </div>
  );
}
