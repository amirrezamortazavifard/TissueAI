import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import {
  Save,
  Upload,
  Trash2,
  Download,
  Camera,
  FileBox,
  AlertCircle,
  FileCode2,
  ImagePlus,
  Eye,
  EyeOff,
} from "lucide-react";
import { useSceneStore, SceneObject, BiologicalModelType, Measurement3D } from "@/stores/sceneStore";
import { useAppSettings } from "@/hooks/useAppSettings";
import { defaultExportPath } from "@/lib/exportPath";
import { createBiologicalModel } from "../BiologicalModels";
import { loadCustomThreeAsset } from "../CustomModelLoader";
import { computeAssetMorphometry } from "../meshMetrics";
import { buildThreeDHtmlReport, ThreeDReportObjectRow } from "../threeDHtmlReport";

export function captureThreeViewportPng(): string {
  const canvas = document.querySelector("#three-canvas-container canvas") as HTMLCanvasElement | null;
  if (!canvas) return "";
  try {
    return canvas.toDataURL("image/png");
  } catch {
    return "";
  }
}

export default function FilePanel() {
  const reportsDir = useAppSettings((s) => s.settings.reports_dir);
  const objects = useSceneStore((s) => s.objects);
  const backgroundColor = useSceneStore((s) => s.backgroundColor);
  const measurements = useSceneStore((s) => s.measurements);
  const slideOverlay = useSceneStore((s) => s.slideOverlay);
  const setSlideOverlay = useSceneStore((s) => s.setSlideOverlay);
  const updateSlideOverlay = useSceneStore((s) => s.updateSlideOverlay);
  const loadScene = useSceneStore((s) => s.loadScene);
  const clearScene = useSceneStore((s) => s.clearScene);
  const addObject = useSceneStore((s) => s.addObject);
  const requestFocusSelected = useSceneStore((s) => s.requestFocusSelected);

  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [exportingGlb, setExportingGlb] = useState(false);
  const [exportingHtml, setExportingHtml] = useState(false);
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
        version: 3,
        backgroundColor,
        measurements,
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
          preserveOriginalMaterial: o.preserveOriginalMaterial,
        })),
      };

      await invoke("save_scene", {
        path,
        sceneJson: JSON.stringify(sceneData, null, 2),
      });
      setNotice("Scene saved to .tissue3d (v3).");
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
            preserveOriginalMaterial: (o.preserveOriginalMaterial as boolean) ?? false,
          })
        );
        loadScene(restoredObjects, {
          backgroundColor:
            typeof sceneData.backgroundColor === "string" ? sceneData.backgroundColor : undefined,
          measurements: Array.isArray(sceneData.measurements)
            ? (sceneData.measurements as Measurement3D[])
            : undefined,
        });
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
        const ext = path.split(".").pop()?.toLowerCase() || "";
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
          opacity: 0.96,
          materialStyle: "standard",
          preserveOriginalMaterial: ext === "glb" || ext === "gltf" || ext === "obj",
        });
      }
      requestFocusSelected();
      setNotice(`Imported ${paths.length} external 3D asset(s).`);
    } catch (err) {
      setNotice(`Import failed: ${String(err)}`);
    }
  };

  const handleLoadSlidePlane = async () => {
    setNotice(null);
    try {
      const selected = await open({
        multiple: false,
        filters: [{ name: "Pathology Slide Images", extensions: ["png", "jpg", "jpeg", "bmp", "tif", "tiff", "webp"] }],
      });
      if (!selected || typeof selected !== "string") return;

      const res = await invoke<{ width: number; height: number; base64: string }>("load_editor_image", {
        path: selected,
      });
      const fileName = selected.split(/[/\\]/).pop() || "2D Slide";
      setSlideOverlay({
        name: fileName,
        dataUrl: res.base64,
        width: res.width,
        height: res.height,
        scaleUm: 45,
        opacity: 0.85,
        offsetY: -3.5,
        visible: true,
      });
      setNotice(`Loaded 2D Slide Base Layer (${res.width}×${res.height}).`);
    } catch (err) {
      setNotice(`Failed to load 2D slide: ${String(err)}`);
    }
  };

  const handleExportGlb = async () => {
    if (objects.length === 0) return;
    setExportingGlb(true);
    setNotice(null);
    try {
      const outPath = await save({
        filters: [{ name: "GLB 3D Binary", extensions: ["glb"] }],
        defaultPath: defaultExportPath(reportsDir, "tissueai-cellular-scene.glb"),
      });
      if (!outPath) {
        setExportingGlb(false);
        return;
      }

      const root = new THREE.Group();
      for (const obj of objects) {
        if (!obj.visible) continue;
        const node = new THREE.Group();
        node.name = obj.name;
        node.position.set(...obj.position);
        node.rotation.set(...obj.rotation);
        node.scale.set(...obj.scale);

        if (obj.modelType === "custom" && obj.modelPath) {
          try {
            const customGrp = await loadCustomThreeAsset(obj.modelPath);
            node.add(customGrp);
          } catch {
            continue;
          }
        } else if (obj.modelType !== "custom") {
          const asset = createBiologicalModel(obj.modelType as BiologicalModelType, obj.id);
          const mat = new THREE.MeshStandardMaterial({
            color: obj.color,
            transparent: (obj.opacity ?? 0.92) < 1,
            opacity: obj.opacity ?? 0.92,
          });
          if (asset instanceof THREE.Group) {
            asset.children.forEach((ch) => {
              const m = ch as THREE.Mesh;
              const cloneMesh = new THREE.Mesh(m.geometry, mat);
              cloneMesh.position.copy(m.position);
              cloneMesh.rotation.copy(m.rotation);
              cloneMesh.scale.copy(m.scale);
              node.add(cloneMesh);
            });
          } else {
            node.add(new THREE.Mesh(asset, mat));
          }
        }
        root.add(node);
      }

      const exporter = new GLTFExporter();
      const buffer = await exporter.parseAsync(root, { binary: true });
      const bytes = Array.from(new Uint8Array(buffer as ArrayBuffer));
      await invoke("save_binary_file", { path: outPath, data: bytes });
      setNotice(`Exported complete 3D scene (.glb) to ${outPath.split(/[/\\]/).pop()}.`);
    } catch (err) {
      setNotice(`GLB export failed: ${String(err)}`);
    } finally {
      setExportingGlb(false);
    }
  };

  const handleExportScreenshot = async () => {
    const dataUrl = captureThreeViewportPng();
    if (!dataUrl) {
      setNotice("Could not capture WebGL viewport.");
      return;
    }
    try {
      const outPath = await save({
        filters: [{ name: "PNG Image", extensions: ["png"] }],
        defaultPath: defaultExportPath(reportsDir, `tissueai-3d-${Date.now()}.png`),
      });
      if (!outPath) return;
      await invoke("save_editor_image", { path: outPath, base64Data: dataUrl });
      setNotice(`Saved PNG snapshot to ${outPath.split(/[/\\]/).pop()}.`);
    } catch (err) {
      setNotice(`Screenshot failed: ${String(err)}`);
    }
  };

  const handleExportHtmlReport = async () => {
    if (objects.length === 0 && measurements.length === 0) return;
    setExportingHtml(true);
    setNotice(null);
    try {
      const outPath = await save({
        filters: [{ name: "Interactive HTML Report", extensions: ["html", "htm"] }],
        defaultPath: defaultExportPath(reportsDir, "tissueai_3d_morphometry_report.html"),
      });
      if (!outPath) return;

      const snapshotDataUrl = captureThreeViewportPng();
      const rowData: ThreeDReportObjectRow[] = await Promise.all(
        objects.map(async (obj) => {
          if (obj.modelType === "custom" && obj.modelPath) {
            try {
              const grp = await loadCustomThreeAsset(obj.modelPath);
              const metrics = computeAssetMorphometry(grp, obj.scale);
              return { object: obj, metrics };
            } catch {
              return { object: obj, metrics: null };
            }
          }
          const asset = createBiologicalModel(obj.modelType as BiologicalModelType, obj.id);
          const metrics = computeAssetMorphometry(asset, obj.scale);
          return { object: obj, metrics };
        })
      );

      const html = buildThreeDHtmlReport({
        snapshotDataUrl,
        backgroundColor,
        objects: rowData,
        measurements,
      });
      await invoke("write_text_file", { path: outPath, content: html });
      setNotice(`Exported Interactive 3D HTML Report to ${outPath.split(/[/\\]/).pop()}.`);
    } catch (err) {
      setNotice(`HTML report failed: ${String(err)}`);
    } finally {
      setExportingHtml(false);
    }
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
          onClick={handleExportHtmlReport}
          disabled={exportingHtml || (objects.length === 0 && measurements.length === 0)}
          className="btn-glass w-full !text-xs text-[#32D5E8] disabled:opacity-40"
        >
          <FileCode2 size={14} />
          {exportingHtml ? "Building HTML..." : "Interactive HTML Report"}
        </button>
      </div>

      {/* 2.5D Slide Texture Plane Bridge */}
      <div className="pt-3 border-t border-white/[0.06] space-y-2">
        <div className="section-label">2D Pathology Slide Base</div>
        <button type="button" onClick={handleLoadSlidePlane} className="btn-glass w-full !text-xs">
          <ImagePlus size={14} className="text-[#32D5E8]" />
          {slideOverlay ? "Change Base Slide Image" : "Project 2D Slide Underlay"}
        </button>

        {slideOverlay && (
          <div className="glass-card-static p-2.5 rounded-xl space-y-2 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[#E8EEF8] font-medium">{slideOverlay.name}</span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => updateSlideOverlay({ visible: !slideOverlay.visible })}
                  className="p-1 rounded hover:bg-white/10 text-[#8998AE]"
                  title={slideOverlay.visible ? "Hide Slide" : "Show Slide"}
                >
                  {slideOverlay.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                </button>
                <button
                  type="button"
                  onClick={() => setSlideOverlay(null)}
                  className="p-1 rounded hover:bg-red-500/15 text-[#F16B75]"
                  title="Remove Slide Base"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
            <div>
              <span className="text-[#8998AE]">Width: {slideOverlay.scaleUm} µm</span>
              <input
                type="range"
                min={15}
                max={140}
                step={5}
                value={slideOverlay.scaleUm}
                onChange={(e) => updateSlideOverlay({ scaleUm: Number(e.target.value) })}
                className="w-full"
              />
            </div>
            <div>
              <span className="text-[#8998AE]">Opacity: {Math.round(slideOverlay.opacity * 100)}%</span>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={slideOverlay.opacity}
                onChange={(e) => updateSlideOverlay({ opacity: Number(e.target.value) })}
                className="w-full"
              />
            </div>
            <div>
              <span className="text-[#8998AE]">Elevation (Y): {slideOverlay.offsetY.toFixed(1)} µm</span>
              <input
                type="range"
                min={-15}
                max={5}
                step={0.5}
                value={slideOverlay.offsetY}
                onChange={(e) => updateSlideOverlay({ offsetY: Number(e.target.value) })}
                className="w-full"
              />
            </div>
          </div>
        )}
      </div>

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

      {notice && (
        <div className="p-2.5 rounded-lg bg-white/[0.04] border border-white/[0.08] text-[11px] text-[#A5F3FC] flex items-start gap-1.5">
          <AlertCircle size={12} className="shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      <div className="pt-3 border-t border-white/[0.06]">
        <div className="section-label mb-1.5">Supported Formats</div>
        <div className="text-[11px] text-[#8998AE] space-y-1">
          <p>3D Assets: <span className="font-mono text-[#E8EEF8]">GLB, GLTF, OBJ, STL, PLY</span></p>
          <p>2D Slide Underlay: <span className="font-mono text-[#E8EEF8]">PNG, JPG, TIF, WEBP</span></p>
          <p>Exports: <span className="font-mono text-[#E8EEF8]">.tissue3d, .glb, PNG, HTML</span></p>
        </div>
      </div>
    </div>
  );
}
