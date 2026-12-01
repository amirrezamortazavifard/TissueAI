import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { Save, Upload, Trash2, Download, Camera, FileBox, AlertCircle } from "lucide-react";
import { useSceneStore, SceneObject, BiologicalModelType } from "@/stores/sceneStore";
import { useAppSettings } from "@/hooks/useAppSettings";
import { defaultExportPath } from "@/lib/exportPath";
import { createBiologicalModel } from "../BiologicalModels";

export default function FilePanel() {
  const reportsDir = useAppSettings((s) => s.settings.reports_dir);
  const objects = useSceneStore((s) => s.objects);
  const loadScene = useSceneStore((s) => s.loadScene);
  const clearScene = useSceneStore((s) => s.clearScene);
  const addObject = useSceneStore((s) => s.addObject);
  const requestFocusSelected = useSceneStore((s) => s.requestFocusSelected);

  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [exportingGlb, setExportingGlb] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSave = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const path = await save({
        filters: [{ name: "TissueAI 3D Scene", extensions: ["tissue3d"] }],
        defaultPath: defaultExportPath(reportsDir, "tissue-scene.tissue3d"),
      });
      if (!path) return;

      const sceneData = {
        version: 2,
        objects: objects.map((o) => ({
          name: o.name,
          modelType: o.modelType,
          modelPath: o.modelPath,
          position: o.position,
          rotation: o.rotation,
          scale: o.scale,
          color: o.color,
          visible: o.visible,
          wireframe: o.wireframe,
          opacity: o.opacity,
          materialStyle: o.materialStyle,
        })),
      };

      await invoke("save_scene", {
        path,
        sceneJson: JSON.stringify(sceneData, null, 2),
      });
      setNotice("Scene saved to .tissue3d.");
    } catch (err) {
      setNotice(`Save failed: ${String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const handleLoad = async () => {
    setLoading(true);
    setNotice(null);
    try {
      const selected = await open({
        multiple: false,
        filters: [{ name: "TissueAI 3D Scene", extensions: ["tissue3d"] }],
      });
      if (!selected) return;

      const content = await invoke<string>("load_scene", { path: selected });
      const sceneData = JSON.parse(content);

      if (sceneData.objects && Array.isArray(sceneData.objects)) {
        const restoredObjects: SceneObject[] = sceneData.objects.map(
          (o: Record<string, unknown>, i: number) => ({
            id: `restored_${Date.now()}_${i}`,
            name: (o.name as string) || "Object",
            modelType: (o.modelType as SceneObject["modelType"]) || "erythrocyte",
            modelPath: o.modelPath as string | undefined,
            position: (o.position as [number, number, number]) || [0, 0, 0],
            rotation: (o.rotation as [number, number, number]) || [0, 0, 0],
            scale: (o.scale as [number, number, number]) || [1, 1, 1],
            color: (o.color as string) || "#32D5E8",
            visible: (o.visible as boolean) !== false,
            wireframe: (o.wireframe as boolean) || false,
            opacity: typeof o.opacity === "number" ? o.opacity : 0.92,
            materialStyle: (o.materialStyle as SceneObject["materialStyle"]) || "standard",
          })
        );
        loadScene(restoredObjects);
        requestFocusSelected();
        setNotice(`Loaded ${restoredObjects.length} object(s).`);
      }
    } catch (err) {
      setNotice(`Load failed: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  };

  const handleImportModel = async () => {
    setNotice(null);
    try {
      const selected = await open({
        multiple: true,
        filters: [
          {
            name: "3D Models",
            extensions: ["glb", "gltf", "obj", "stl", "ply"],
          },
        ],
      });
      if (!selected) return;

      const paths = Array.isArray(selected) ? selected : [selected];
      for (const path of paths) {
        const name = path.split(/[/\\]/).pop()?.replace(/\.[^.]+$/, "") || "Model";
        addObject({
          name,
          modelType: "custom",
          modelPath: path,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          color: "#32D5E8",
          visible: true,
          wireframe: false,
          opacity: 0.95,
          materialStyle: "standard",
        });
      }
      requestFocusSelected();
      setNotice(`Imported ${paths.length} external 3D asset(s).`);
    } catch (err) {
      setNotice(`Import failed: ${String(err)}`);
    }
  };

  const handleExportGlb = async () => {
    if (objects.length === 0) return;
    setExportingGlb(true);
    setNotice(null);
    try {
      const root = new THREE.Group();
      for (const obj of objects) {
        if (!obj.visible || obj.modelType === "custom") continue;
        const asset = createBiologicalModel(obj.modelType as BiologicalModelType, obj.id);
        const node = new THREE.Group();
        node.name = obj.name;
        node.position.set(...obj.position);
        node.rotation.set(...obj.rotation);
        node.scale.set(...obj.scale);
        const mat = new THREE.MeshStandardMaterial({ color: obj.color });

        if (asset instanceof THREE.Group) {
          asset.children.forEach((ch) => {
            const m = ch as THREE.Mesh;
            const cloneMesh = new THREE.Mesh(m.geometry, mat);
            cloneMesh.position.copy(m.position);
            cloneMesh.rotation.copy(m.rotation);
            node.add(cloneMesh);
          });
        } else {
          node.add(new THREE.Mesh(asset, mat));
        }
        root.add(node);
      }

      const exporter = new GLTFExporter();
      const buffer = await exporter.parseAsync(root, { binary: true });
      const blob = new Blob([buffer as ArrayBuffer], { type: "model/gltf-binary" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "tissueai-cellular-scene.glb";
      a.click();
      URL.revokeObjectURL(url);
      setNotice("Exported procedural scene to .glb");
    } catch (err) {
      setNotice(`GLB export failed: ${String(err)}`);
    } finally {
      setExportingGlb(false);
    }
  };

  const handleExportScreenshot = () => {
    const canvas = document.querySelector("canvas");
    if (!canvas) return;
    const link = document.createElement("a");
    link.download = `tissueai-3d-${Date.now()}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
    setNotice("PNG screenshot saved.");
  };

  return (
    <div className="space-y-4">
      <div className="section-label">Scene & Asset I/O</div>

      <div className="space-y-2">
        <button
          type="button"
          onClick={handleSave}
          disabled={saving || objects.length === 0}
          className="w-full py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-opacity hover:opacity-90 disabled:opacity-40"
          style={{
            background: "var(--primary)",
            color: "var(--primary-foreground, #080D18)",
          }}
        >
          <Save size={14} />
          {saving ? "Saving..." : "Save Scene (.tissue3d)"}
        </button>

        <button type="button" onClick={handleLoad} disabled={loading} className="btn-glass w-full !text-xs">
          <Upload size={14} />
          {loading ? "Loading..." : "Load Scene (.tissue3d)"}
        </button>

        <button type="button" onClick={handleImportModel} className="btn-glass w-full !text-xs">
          <Download size={14} />
          Import 3D Model (.glb / .obj / .stl)
        </button>

        <button
          type="button"
          onClick={handleExportGlb}
          disabled={exportingGlb || objects.length === 0}
          className="btn-glass w-full !text-xs disabled:opacity-40"
        >
          <FileBox size={14} />
          {exportingGlb ? "Exporting GLB..." : "Export Scene (.glb)"}
        </button>

        <button type="button" onClick={handleExportScreenshot} className="btn-glass w-full !text-xs">
          <Camera size={14} />
          Capture Viewport (PNG)
        </button>

        <button
          type="button"
          onClick={() => {
            if (objects.length === 0) return;
            clearScene();
            setNotice("Scene cleared (Ctrl+Z to undo).");
          }}
          disabled={objects.length === 0}
          className="btn-danger w-full !text-xs disabled:opacity-40"
        >
          <Trash2 size={14} />
          Clear Scene
        </button>
      </div>

      {notice && (
        <div className="p-2.5 rounded-lg bg-white/[0.04] border border-white/[0.08] text-[11px] text-[#A5F3FC] flex items-start gap-1.5">
          <AlertCircle size={12} className="shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      <div className="pt-3 border-t border-white/[0.06]">
        <div className="section-label mb-1.5">Supported Asset Formats</div>
        <div className="text-[11px] text-[#8998AE] space-y-1">
          <p>Import: <span className="font-mono text-[#E8EEF8]">GLB, GLTF, OBJ, STL, PLY</span></p>
          <p>Export: <span className="font-mono text-[#E8EEF8]">.tissue3d, .glb, PNG</span></p>
        </div>
      </div>
    </div>
  );
}
