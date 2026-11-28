import { create } from "zustand";

export type BiologicalModelType =
  | "erythrocyte"
  | "neuron"
  | "myocyte"
  | "purkinje_cell"
  | "artery";

export type GizmoMode = "translate" | "rotate" | "scale";
export type ClipAxis = "x" | "y" | "z";
export type MaterialStyle = "standard" | "membrane";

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
  focusTick: number;

  addObject: (obj: Omit<SceneObject, "id">) => string;
  addObjectsBatch: (objs: Omit<SceneObject, "id">[]) => void;
  removeObject: (id: string) => void;
  selectObject: (id: string | null) => void;
  updateObject: (id: string, updates: Partial<SceneObject>, recordHistory?: boolean) => void;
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
  clearMeasurePoints: () => void;
  requestFocusSelected: () => void;
  loadScene: (objects: SceneObject[]) => void;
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

export const useSceneStore = create<SceneState>((set, get) => ({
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
  focusTick: 0,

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
    })),

  selectObject: (id) => set({ selectedId: id }),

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

  clearScene: () =>
    set((s) => ({
      past: s.objects.length > 0 ? [...s.past.slice(-(MAX_HISTORY - 1)), cloneSnapshot(s.objects)] : s.past,
      future: [],
      objects: [],
      selectedId: null,
      measurePoints: [],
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
    })),
  addMeasurePoint: (pt) =>
    set((s) => {
      if (s.measurePoints.length >= 2) {
        return { measurePoints: [pt] };
      }
      return { measurePoints: [...s.measurePoints, pt] };
    }),
  clearMeasurePoints: () => set({ measurePoints: [] }),
  requestFocusSelected: () => set((s) => ({ focusTick: s.focusTick + 1 })),

  loadScene: (objects) =>
    set((s) => ({
      past: [...s.past.slice(-(MAX_HISTORY - 1)), cloneSnapshot(s.objects)],
      future: [],
      objects,
      selectedId: null,
    })),

  duplicateObject: (id) => {
    const obj = get().objects.find((o) => o.id === id);
    if (!obj) return;
    const newId = genId();
    const offset = 5;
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
            obj.position[0] + (Math.random() - 0.5) * offset,
            obj.position[1] + (Math.random() - 0.5) * offset,
            obj.position[2] + (Math.random() - 0.5) * offset,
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
      };
    }),
}));

export const BIOLOGICAL_MODELS: {
  type: BiologicalModelType;
  name: string;
  category: string;
  color: string;
}[] = [
  { type: "erythrocyte", name: "Erythrocyte", category: "Cells", color: "#E57373" },
  { type: "neuron", name: "Neuron", category: "Cells", color: "#81C784" },
  { type: "myocyte", name: "Myocyte", category: "Cells", color: "#64B5F6" },
  { type: "purkinje_cell", name: "Purkinje Cell", category: "Cells", color: "#F06292" },
  { type: "artery", name: "Artery", category: "Vessels & Ducts", color: "#E57373" },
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
    description: "Translucent arterial lumen with suspended biconcave erythrocytes",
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
];
