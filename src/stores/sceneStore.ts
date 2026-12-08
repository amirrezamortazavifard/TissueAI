import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { workspaceSessionStorage } from "../lib/workspaceSession";

export type BiologicalModelType =
  | "erythrocyte"
  | "neuron"
  | "myocyte"
  | "purkinje_cell"
  | "artery"
  | "macrophage"
  | "adipocyte"
  | "mitotic_cell"
  | "acinus"
  | "capillary_bed";

export type GizmoMode = "translate" | "rotate" | "scale";
export type ClipAxis = "x" | "y" | "z";
export type MaterialStyle = "standard" | "membrane";
export type CameraPreset = "iso" | "top" | "front" | "side";

export interface SceneObject {
  id: string;
  name: string;
  modelType: BiologicalModelType | "custom";
  modelPath?: string;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
  color: string;
  visible: boolean;
  wireframe: boolean;
  opacity?: number;
  materialStyle?: MaterialStyle;
  preserveOriginalMaterial?: boolean;
}

export interface Measurement3D {
  id: string;
  p1: [number, number, number];
  p2: [number, number, number];
  distanceUm: number;
}

export interface SlidePlaneOverlay {
  name: string;
  dataUrl: string;
  width: number;
  height: number;
  scaleUm: number;
  opacity: number;
  offsetY: number;
  visible: boolean;
}

const MAX_HISTORY = 30;

interface SceneState {
  objects: SceneObject[];
  past: SceneObject[][];
  future: SceneObject[][];
  selectedId: string | null;
  backgroundColor: string;
  showGrid: boolean;
  lightIntensity: number;
  ambientIntensity: number;
  showLabels: boolean;
  wireframeMode: boolean;
  cloneCount: number;
  gizmoMode: GizmoMode;
  isDraggingGizmo: boolean;
  clippingEnabled: boolean;
  clipAxis: ClipAxis;
  clipOffset: number;
  measureMode: boolean;
  measurePoints: [number, number, number][];
  measurements: Measurement3D[];
  slideOverlay: SlidePlaneOverlay | null;
  autoRotate: boolean;
  snapToGrid: boolean;
  showBoundingBoxes: boolean;
  focusTick: number;
  cameraPresetRequest: { preset: CameraPreset; tick: number };

  addObject: (obj: Omit<SceneObject, "id">) => string;
  addObjectsBatch: (objs: Omit<SceneObject, "id">[]) => void;
  removeObject: (id: string) => void;
  selectObject: (id: string | null) => void;
  updateObject: (id: string, updates: Partial<SceneObject>, recordHistory?: boolean) => void;
  setAllVisible: (visible: boolean) => void;
  clearScene: () => void;
  setBackgroundColor: (color: string) => void;
  setShowGrid: (show: boolean) => void;
  setLightIntensity: (v: number) => void;
  setAmbientIntensity: (v: number) => void;
  setShowLabels: (v: boolean) => void;
  setWireframeMode: (v: boolean) => void;
  setCloneCount: (v: number) => void;
  setGizmoMode: (mode: GizmoMode) => void;
  setIsDraggingGizmo: (dragging: boolean) => void;
  setClippingEnabled: (enabled: boolean) => void;
  setClipAxis: (axis: ClipAxis) => void;
  setClipOffset: (offset: number) => void;
  setMeasureMode: (enabled: boolean) => void;
  addMeasurePoint: (pt: [number, number, number]) => void;
  removeMeasurement: (id: string) => void;
  clearMeasurePoints: () => void;
  setSlideOverlay: (overlay: SlidePlaneOverlay | null) => void;
  updateSlideOverlay: (updates: Partial<SlidePlaneOverlay>) => void;
  setAutoRotate: (enabled: boolean) => void;
  setSnapToGrid: (enabled: boolean) => void;
  setShowBoundingBoxes: (show: boolean) => void;
  requestFocusSelected: () => void;
  requestCameraPreset: (preset: CameraPreset) => void;
  loadScene: (objects: SceneObject[], opts?: { backgroundColor?: string; measurements?: Measurement3D[] }) => void;
  duplicateObject: (id: string) => void;
  undo: () => void;
  redo: () => void;
}

let idCounter = 0;
const genId = () => `obj_${++idCounter}_${Date.now()}`;

function cloneSnapshot(objs: SceneObject[]): SceneObject[] {
  return objs.map((o) => ({
    ...o,
    position: [...o.position],
    rotation: [...o.rotation],
    scale: [...o.scale],
  }));
}

export const useSceneStore = create<SceneState>()(
  persist(
    (set, get) => ({
      objects: [],
      past: [],
      future: [],
      selectedId: null,
      backgroundColor: "#080D18",
      showGrid: true,
      lightIntensity: 1.2,
      ambientIntensity: 0.45,
      showLabels: true,
      wireframeMode: false,
      cloneCount: 1,
      gizmoMode: "translate",
      isDraggingGizmo: false,
      clippingEnabled: false,
      clipAxis: "y",
      clipOffset: 0,
      measureMode: false,
      measurePoints: [],
      measurements: [],
      slideOverlay: null,
      autoRotate: false,
      snapToGrid: false,
      showBoundingBoxes: false,
      focusTick: 0,
      cameraPresetRequest: { preset: "iso", tick: 0 },

      addObject: (obj) => {
        const id = genId();
        set((s) => ({
          past: [...s.past.slice(-(MAX_HISTORY - 1)), cloneSnapshot(s.objects)],
          future: [],
          objects: [...s.objects, { opacity: 0.92, materialStyle: "standard", ...obj, id }],
          selectedId: id,
        }));
        return id;
      },

      addObjectsBatch: (objs) => {
        if (objs.length === 0) return;
        set((s) => ({
          past: [...s.past.slice(-(MAX_HISTORY - 1)), cloneSnapshot(s.objects)],
          future: [],
          objects: [
            ...s.objects,
            ...objs.map((o) => ({
              opacity: 0.92,
              materialStyle: "standard" as MaterialStyle,
              ...o,
              id: genId(),
            })),
          ],
        }));
      },

      removeObject: (id) =>
        set((s) => ({
          past: [...s.past.slice(-(MAX_HISTORY - 1)), cloneSnapshot(s.objects)],
          future: [],
          objects: s.objects.filter((o) => o.id !== id),
          selectedId: s.selectedId === id ? null : s.selectedId,
          isDraggingGizmo: s.selectedId === id ? false : s.isDraggingGizmo,
        })),

      selectObject: (id) => set({ selectedId: id, isDraggingGizmo: false }),

      updateObject: (id, updates, recordHistory = false) =>
        set((s) => ({
          ...(recordHistory
            ? {
                past: [...s.past.slice(-(MAX_HISTORY - 1)), cloneSnapshot(s.objects)],
                future: [],
              }
            : {}),
          objects: s.objects.map((o) => (o.id === id ? { ...o, ...updates } : o)),
        })),

      setAllVisible: (visible) =>
        set((s) => ({
          past: [...s.past.slice(-(MAX_HISTORY - 1)), cloneSnapshot(s.objects)],
          future: [],
          objects: s.objects.map((o) => ({ ...o, visible })),
        })),

      clearScene: () =>
        set((s) => ({
          past:
            s.objects.length > 0
              ? [...s.past.slice(-(MAX_HISTORY - 1)), cloneSnapshot(s.objects)]
              : s.past,
          future: [],
          objects: [],
          selectedId: null,
          isDraggingGizmo: false,
          measurePoints: [],
          measurements: [],
        })),

      setBackgroundColor: (color) => set({ backgroundColor: color }),
      setShowGrid: (show) => set({ showGrid: show }),
      setLightIntensity: (v) => set({ lightIntensity: v }),
      setAmbientIntensity: (v) => set({ ambientIntensity: v }),
      setShowLabels: (v) => set({ showLabels: v }),
      setWireframeMode: (v) => set({ wireframeMode: v }),
      setCloneCount: (v) => set({ cloneCount: v }),
      setGizmoMode: (mode) => set({ gizmoMode: mode }),
      setIsDraggingGizmo: (dragging) => set({ isDraggingGizmo: dragging }),
      setClippingEnabled: (enabled) => set({ clippingEnabled: enabled }),
      setClipAxis: (axis) => set({ clipAxis: axis }),
      setClipOffset: (offset) => set({ clipOffset: offset }),
      setMeasureMode: (enabled) =>
        set((s) => ({
          measureMode: enabled,
          measurePoints: enabled ? [] : s.measurePoints,
          isDraggingGizmo: false,
        })),

      addMeasurePoint: (pt) =>
        set((s) => {
          if (s.measurePoints.length === 0) {
            return { measurePoints: [pt] };
          }
          const p1 = s.measurePoints[0];
          const distanceUm = Math.hypot(pt[0] - p1[0], pt[1] - p1[1], pt[2] - p1[2]);
          if (distanceUm < 0.01) return { measurePoints: [] };
          const next: Measurement3D = {
            id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            p1,
            p2: pt,
            distanceUm,
          };
          return {
            measurePoints: [],
            measurements: [...s.measurements, next],
          };
        }),

      removeMeasurement: (id) =>
        set((s) => ({
          measurements: s.measurements.filter((m) => m.id !== id),
        })),

      clearMeasurePoints: () => set({ measurePoints: [], measurements: [] }),
      setSlideOverlay: (overlay) => set({ slideOverlay: overlay }),
      updateSlideOverlay: (updates) =>
        set((s) => ({
          slideOverlay: s.slideOverlay ? { ...s.slideOverlay, ...updates } : null,
        })),
      setAutoRotate: (enabled) => set({ autoRotate: enabled }),
      setSnapToGrid: (enabled) => set({ snapToGrid: enabled }),
      setShowBoundingBoxes: (show) => set({ showBoundingBoxes: show }),
      requestFocusSelected: () => set((s) => ({ focusTick: s.focusTick + 1 })),
      requestCameraPreset: (preset) =>
        set((s) => ({
          cameraPresetRequest: { preset, tick: s.cameraPresetRequest.tick + 1 },
        })),

      loadScene: (objects, opts) =>
        set((s) => ({
          past: [...s.past.slice(-(MAX_HISTORY - 1)), cloneSnapshot(s.objects)],
          future: [],
          objects,
          selectedId: null,
          isDraggingGizmo: false,
          ...(opts?.backgroundColor ? { backgroundColor: opts.backgroundColor } : {}),
          ...(opts?.measurements ? { measurements: opts.measurements } : {}),
        })),

      duplicateObject: (id) => {
        const obj = get().objects.find((o) => o.id === id);
        if (!obj) return;
        const newId = genId();
        set((s) => ({
          past: [...s.past.slice(-(MAX_HISTORY - 1)), cloneSnapshot(s.objects)],
          future: [],
          objects: [
            ...s.objects,
            {
              ...obj,
              id: newId,
              name: `${obj.name} (copy)`,
              position: [
                Number((obj.position[0] + 4).toFixed(2)),
                obj.position[1],
                Number((obj.position[2] + 3).toFixed(2)),
              ],
              rotation: [...obj.rotation],
              scale: [...obj.scale],
            },
          ],
          selectedId: newId,
        }));
      },

      undo: () =>
        set((s) => {
          if (s.past.length === 0) return s;
          const previous = s.past[s.past.length - 1];
          const nextPast = s.past.slice(0, -1);
          return {
            objects: previous,
            past: nextPast,
            future: [cloneSnapshot(s.objects), ...s.future.slice(0, MAX_HISTORY - 1)],
            selectedId: null,
            isDraggingGizmo: false,
          };
        }),

      redo: () =>
        set((s) => {
          if (s.future.length === 0) return s;
          const next = s.future[0];
          const nextFuture = s.future.slice(1);
          return {
            objects: next,
            past: [...s.past.slice(-(MAX_HISTORY - 1)), cloneSnapshot(s.objects)],
            future: nextFuture,
            selectedId: null,
            isDraggingGizmo: false,
          };
        }),
    }),
    {
      name: "tissueai-3d-scene",
      storage: createJSONStorage(() => workspaceSessionStorage),
      partialize: (s) => ({
        objects: s.objects,
        selectedId: s.selectedId,
        backgroundColor: s.backgroundColor,
        showGrid: s.showGrid,
        lightIntensity: s.lightIntensity,
        ambientIntensity: s.ambientIntensity,
        showLabels: s.showLabels,
        wireframeMode: s.wireframeMode,
        cloneCount: s.cloneCount,
        gizmoMode: s.gizmoMode,
        clippingEnabled: s.clippingEnabled,
        clipAxis: s.clipAxis,
        clipOffset: s.clipOffset,
        measureMode: s.measureMode,
        measurePoints: s.measurePoints,
        measurements: s.measurements,
        snapToGrid: s.snapToGrid,
        showBoundingBoxes: s.showBoundingBoxes,
      }),
    }
  )
);

export const BIOLOGICAL_MODELS: {
  type: BiologicalModelType;
  name: string;
  category: string;
  color: string;
  hint: string;
}[] = [
  { type: "erythrocyte", name: "Erythrocyte (RBC)", category: "Cells", color: "#E57373", hint: "Parametric biconcave disc (~7.5 µm)" },
  { type: "neuron", name: "Pyramidal Neuron", category: "Cells", color: "#81C784", hint: "Soma, branched dendrites & axon" },
  { type: "myocyte", name: "Striated Myocyte", category: "Cells", color: "#64B5F6", hint: "Contractile sarcomeric fiber" },
  { type: "purkinje_cell", name: "Purkinje Cell", category: "Cells", color: "#F06292", hint: "Multi-tier dendritic arbor" },
  { type: "macrophage", name: "Macrophage", category: "Pathology & Division", color: "#F5B942", hint: "Phagocytic pseudopods & kidney nucleus" },
  { type: "mitotic_cell", name: "Mitotic Metaphase Cell", category: "Pathology & Division", color: "#32D5E8", hint: "Bipolar spindle & metaphase plate" },
  { type: "adipocyte", name: "Adipocyte", category: "Pathology & Division", color: "#FFF176", hint: "Large unilocular lipid droplet + rim" },
  { type: "artery", name: "Arteriole Segment", category: "Vessels & Glands", color: "#F16B75", hint: "Hollow muscular-walled vessel" },
  { type: "capillary_bed", name: "Capillary Plexus", category: "Vessels & Glands", color: "#FB7185", hint: "Bifurcating microvascular arcade" },
  { type: "acinus", name: "Glandular Acinus", category: "Vessels & Glands", color: "#A78BFA", hint: "Secretory epithelial rosette around lumen" },
];

export interface HistologyPreset {
  id: string;
  name: string;
  description: string;
  objects: Omit<SceneObject, "id">[];
}

export const HISTOLOGY_PRESETS: HistologyPreset[] = [
  {
    id: "cerebellar_cortex",
    name: "Cerebellar Purkinje Layer",
    description: "Purkinje neurons aligned along Purkinje cell layer with capillary vessel",
    objects: [
      {
        name: "Purkinje Soma A",
        modelType: "purkinje_cell",
        position: [-10, 0, 0],
        rotation: [0, 0.3, 0],
        scale: [1.3, 1.3, 1.3],
        color: "#F06292",
        visible: true,
        wireframe: false,
        opacity: 0.9,
        materialStyle: "membrane",
      },
      {
        name: "Purkinje Soma B",
        modelType: "purkinje_cell",
        position: [0, 0, 2],
        rotation: [0, -0.2, 0],
        scale: [1.25, 1.25, 1.25],
        color: "#32D5E8",
        visible: true,
        wireframe: false,
        opacity: 0.9,
        materialStyle: "membrane",
      },
      {
        name: "Purkinje Soma C",
        modelType: "purkinje_cell",
        position: [11, 0, -1],
        rotation: [0, 0.5, 0],
        scale: [1.2, 1.2, 1.2],
        color: "#CE93D8",
        visible: true,
        wireframe: false,
        opacity: 0.9,
        materialStyle: "membrane",
      },
      {
        name: "Cortical Microvessel",
        modelType: "artery",
        position: [0, -4, 9],
        rotation: [0, 0, Math.PI / 2],
        scale: [1.1, 2.6, 1.1],
        color: "#E57373",
        visible: true,
        wireframe: false,
        opacity: 0.65,
        materialStyle: "membrane",
      },
    ],
  },
  {
    id: "capillary_flow",
    name: "Capillary Erythrocyte Flow",
    description: "Translucent arterial lumen with biconcave erythrocytes",
    objects: [
      {
        name: "Arterial Wall",
        modelType: "artery",
        position: [0, 0, 0],
        rotation: [0, 0, Math.PI / 2],
        scale: [2.8, 3.0, 2.8],
        color: "#E57373",
        visible: true,
        wireframe: false,
        opacity: 0.42,
        materialStyle: "membrane",
      },
      {
        name: "Erythrocyte 1",
        modelType: "erythrocyte",
        position: [-7, 0.5, 0.4],
        rotation: [0.4, 0.2, 0.8],
        scale: [0.65, 0.65, 0.65],
        color: "#EF4444",
        visible: true,
        wireframe: false,
        opacity: 0.95,
        materialStyle: "standard",
      },
      {
        name: "Erythrocyte 2",
        modelType: "erythrocyte",
        position: [-1, -0.6, -0.5],
        rotation: [1.1, -0.4, 0.3],
        scale: [0.65, 0.65, 0.65],
        color: "#F87171",
        visible: true,
        wireframe: false,
        opacity: 0.95,
        materialStyle: "standard",
      },
      {
        name: "Erythrocyte 3",
        modelType: "erythrocyte",
        position: [6, 0.2, 0.3],
        rotation: [-0.6, 0.9, 0.2],
        scale: [0.65, 0.65, 0.65],
        color: "#EF4444",
        visible: true,
        wireframe: false,
        opacity: 0.95,
        materialStyle: "standard",
      },
    ],
  },
  {
    id: "muscle_bundle",
    name: "Striated Myocyte Bundle",
    description: "Parallel striated muscle fibers with innervating motor neuron",
    objects: [
      {
        name: "Myocyte Fiber 1",
        modelType: "myocyte",
        position: [-4, 0, -2],
        rotation: [Math.PI / 2, 0, 0],
        scale: [1.4, 2.0, 1.4],
        color: "#64B5F6",
        visible: true,
        wireframe: false,
        opacity: 0.88,
        materialStyle: "membrane",
      },
      {
        name: "Myocyte Fiber 2",
        modelType: "myocyte",
        position: [0, 2.5, -2],
        rotation: [Math.PI / 2, 0, 0],
        scale: [1.4, 2.0, 1.4],
        color: "#4DD0E1",
        visible: true,
        wireframe: false,
        opacity: 0.88,
        materialStyle: "membrane",
      },
      {
        name: "Myocyte Fiber 3",
        modelType: "myocyte",
        position: [4, 0, -2],
        rotation: [Math.PI / 2, 0, 0],
        scale: [1.4, 2.0, 1.4],
        color: "#64B5F6",
        visible: true,
        wireframe: false,
        opacity: 0.88,
        materialStyle: "membrane",
      },
      {
        name: "Motor Neuron",
        modelType: "neuron",
        position: [0, 5.5, 4.5],
        rotation: [0.35, 0, 0],
        scale: [1.1, 1.1, 1.1],
        color: "#81C784",
        visible: true,
        wireframe: false,
        opacity: 0.94,
        materialStyle: "standard",
      },
    ],
  },
  {
    id: "tumor_microenvironment",
    name: "Tumor Microenvironment",
    description: "Dividing mitotic figures, glandular acinus, infiltrating macrophages & capillary bed",
    objects: [
      {
        name: "Glandular Acinus",
        modelType: "acinus",
        position: [-5, 0, -3],
        rotation: [0.3, 0.2, 0],
        scale: [1.15, 1.15, 1.15],
        color: "#A78BFA",
        visible: true,
        wireframe: false,
        opacity: 0.85,
        materialStyle: "membrane",
      },
      {
        name: "Mitotic Figure #1",
        modelType: "mitotic_cell",
        position: [4, 1.5, 2],
        rotation: [0.2, 0.7, -0.3],
        scale: [1.0, 1.0, 1.0],
        color: "#32D5E8",
        visible: true,
        wireframe: false,
        opacity: 0.92,
        materialStyle: "membrane",
      },
      {
        name: "TAM Macrophage",
        modelType: "macrophage",
        position: [1, -0.5, 8],
        rotation: [0, 1.2, 0],
        scale: [1.0, 1.0, 1.0],
        color: "#F5B942",
        visible: true,
        wireframe: false,
        opacity: 0.95,
        materialStyle: "standard",
      },
      {
        name: "Angiogenic Capillary Bed",
        modelType: "capillary_bed",
        position: [0, -5, -1],
        rotation: [0, 0, 0],
        scale: [1.2, 1.2, 1.2],
        color: "#FB7185",
        visible: true,
        wireframe: false,
        opacity: 0.78,
        materialStyle: "membrane",
      },
    ],
  },
];
