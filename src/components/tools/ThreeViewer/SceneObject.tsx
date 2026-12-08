import { useState, useMemo, useEffect } from "react";
import { ThreeEvent } from "@react-three/fiber";
import { Html, TransformControls } from "@react-three/drei";
import * as THREE from "three";
import {
  useSceneStore,
  SceneObject as SceneObjectType,
  BiologicalModelType,
} from "@/stores/sceneStore";
import { createBiologicalModel } from "./BiologicalModels";
import { loadCustomThreeAsset } from "./CustomModelLoader";

interface SceneObjectProps {
  obj: SceneObjectType;
  clippingPlane: THREE.Plane | null;
}

function disposeThreeResource(res: THREE.Group | THREE.BufferGeometry | null) {
  if (!res) return;
  if (res instanceof THREE.BufferGeometry) {
    res.dispose();
    return;
  }
  res.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach((m) => m.dispose());
    }
  });
}

export default function SceneObject({ obj, clippingPlane }: SceneObjectProps) {
  const [groupNode, setGroupNode] = useState<THREE.Group | null>(null);
  const [customGroup, setCustomGroup] = useState<THREE.Group | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const selectedId = useSceneStore((s) => s.selectedId);
  const selectObject = useSceneStore((s) => s.selectObject);
  const updateObject = useSceneStore((s) => s.updateObject);
  const showLabels = useSceneStore((s) => s.showLabels);
  const showBoundingBoxes = useSceneStore((s) => s.showBoundingBoxes);
  const globalWireframe = useSceneStore((s) => s.wireframeMode);
  const gizmoMode = useSceneStore((s) => s.gizmoMode);
  const snapToGrid = useSceneStore((s) => s.snapToGrid);
  const setIsDraggingGizmo = useSceneStore((s) => s.setIsDraggingGizmo);
  const measureMode = useSceneStore((s) => s.measureMode);
  const addMeasurePoint = useSceneStore((s) => s.addMeasurePoint);

  const isSelected = selectedId === obj.id;
  const effectiveWireframe = obj.wireframe || globalWireframe;
  const effectiveOpacity = obj.opacity ?? 0.92;
  const isMembrane = obj.materialStyle === "membrane";

  // Guarantee OrbitControls unlock if gizmo disappears mid-drag
  useEffect(() => {
    if (!isSelected || measureMode) {
      setIsDraggingGizmo(false);
    }
    return () => {
      if (isSelected) setIsDraggingGizmo(false);
    };
  }, [isSelected, measureMode, setIsDraggingGizmo]);

  // Procedural biology geometry/group (deterministic by obj.id)
  const proceduralAsset = useMemo(() => {
    if (obj.modelType === "custom") return null;
    return createBiologicalModel(obj.modelType as BiologicalModelType, obj.id);
  }, [obj.modelType, obj.id]);

  useEffect(() => {
    return () => disposeThreeResource(proceduralAsset);
  }, [proceduralAsset]);

  // Async custom 3D model loading (.glb/.gltf/.obj/.stl/.ply)
  useEffect(() => {
    if (obj.modelType !== "custom" || !obj.modelPath) {
      setCustomGroup(null);
      setLoadError(null);
      return;
    }

    let cancelled = false;
    setLoadError(null);
    loadCustomThreeAsset(obj.modelPath)
      .then((grp) => {
        if (cancelled) {
          disposeThreeResource(grp);
          return;
        }
        setCustomGroup(grp);
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : String(err));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [obj.modelType, obj.modelPath]);

  useEffect(() => {
    return () => disposeThreeResource(customGroup);
  }, [customGroup]);

  const activeAsset = obj.modelType === "custom" ? customGroup : proceduralAsset;

  const bboxSize = useMemo<[number, number, number]>(() => {
    if (!activeAsset) return [4, 4, 4];
    const box = new THREE.Box3();
    if (activeAsset instanceof THREE.Group) {
      box.setFromObject(activeAsset);
    } else {
      activeAsset.computeBoundingBox();
      if (activeAsset.boundingBox) box.copy(activeAsset.boundingBox);
    }
    if (box.isEmpty()) return [4, 4, 4];
    const s = box.getSize(new THREE.Vector3());
    return [Math.max(s.x + 0.6, 1), Math.max(s.y + 0.6, 1), Math.max(s.z + 0.6, 1)];
  }, [activeAsset]);

  const customMeshes = useMemo(() => {
    if (!customGroup) return [];
    const list: {
      geometry: THREE.BufferGeometry;
      matrix: THREE.Matrix4;
      material: THREE.Material | THREE.Material[] | null;
    }[] = [];
    customGroup.updateMatrixWorld(true);
    customGroup.traverse((child) => {
      const m = child as THREE.Mesh;
      if (m.isMesh && m.geometry) {
        list.push({
          geometry: m.geometry,
          matrix: m.matrixWorld.clone(),
          material: m.material || null,
        });
      }
    });
    return list;
  }, [customGroup]);

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (measureMode) {
      addMeasurePoint([e.point.x, e.point.y, e.point.z]);
      return;
    }
    selectObject(obj.id);
  };

  if (!obj.visible) return null;

  const displayColor = isSelected ? "#32D5E8" : obj.color;
  const clippingPlanes = clippingPlane ? [clippingPlane] : [];
  const matKey = `${isMembrane ? "mem" : "std"}-${clippingPlanes.length}-${effectiveWireframe}-${effectiveOpacity < 1}`;

  const renderMaterial = (origMat?: THREE.Material | THREE.Material[] | null) => {
    if (obj.preserveOriginalMaterial && origMat && !effectiveWireframe) {
      const base = Array.isArray(origMat) ? origMat[0] : origMat;
      if (base && "clone" in base) {
        const cloned = base.clone() as THREE.MeshStandardMaterial;
        cloned.clippingPlanes = clippingPlanes;
        cloned.clipShadows = true;
        if (clippingPlanes.length > 0) cloned.side = THREE.DoubleSide;
        if (effectiveOpacity < 1) {
          cloned.transparent = true;
          cloned.opacity = effectiveOpacity;
        }
        return <primitive key={`orig-${matKey}`} object={cloned} attach="material" />;
      }
    }

    return isMembrane ? (
      <meshPhysicalMaterial
        key={matKey}
        color={displayColor}
        wireframe={effectiveWireframe}
        transparent
        opacity={Math.min(effectiveOpacity, 0.78)}
        roughness={0.22}
        metalness={0.05}
        clearcoat={0.75}
        clearcoatRoughness={0.2}
        side={THREE.DoubleSide}
        clippingPlanes={clippingPlanes}
        clipShadows
      />
    ) : (
      <meshStandardMaterial
        key={matKey}
        color={displayColor}
        wireframe={effectiveWireframe}
        transparent={effectiveOpacity < 1}
        opacity={effectiveOpacity}
        roughness={0.42}
        metalness={0.12}
        side={clippingPlanes.length > 0 ? THREE.DoubleSide : THREE.FrontSide}
        clippingPlanes={clippingPlanes}
        clipShadows
      />
    );
  };

  const labelY = Math.max(bboxSize[1] * 0.6 + 1, 2.5);

  return (
    <>
      <group
        ref={setGroupNode}
        position={obj.position}
        rotation={obj.rotation}
        scale={obj.scale}
        onClick={handleClick}
      >
        {obj.modelType === "custom" ? (
          customMeshes.length > 0 ? (
            customMeshes.map((entry, idx) => {
              const p = new THREE.Vector3();
              const q = new THREE.Quaternion();
              const s = new THREE.Vector3();
              entry.matrix.decompose(p, q, s);
              const e = new THREE.Euler().setFromQuaternion(q);
              return (
                <mesh
                  key={idx}
                  geometry={entry.geometry}
                  position={[p.x, p.y, p.z]}
                  rotation={[e.x, e.y, e.z]}
                  scale={[s.x, s.y, s.z]}
                  castShadow
                  receiveShadow
                >
                  {renderMaterial(entry.material)}
                </mesh>
              );
            })
          ) : (
            <mesh>
              <sphereGeometry args={[1.5, 20, 20]} />
              <meshStandardMaterial
                color={loadError ? "#EF4444" : displayColor}
                wireframe
                transparent
                opacity={0.7}
              />
            </mesh>
          )
        ) : proceduralAsset instanceof THREE.Group ? (
          proceduralAsset.children.map((child, i) => {
            const mesh = child as THREE.Mesh;
            return (
              <mesh
                key={i}
                geometry={mesh.geometry}
                position={[mesh.position.x, mesh.position.y, mesh.position.z]}
                rotation={[mesh.rotation.x, mesh.rotation.y, mesh.rotation.z]}
                scale={[mesh.scale.x, mesh.scale.y, mesh.scale.z]}
                castShadow
                receiveShadow
              >
                {renderMaterial()}
              </mesh>
            );
          })
        ) : (
          proceduralAsset && (
            <mesh geometry={proceduralAsset} castShadow receiveShadow>
              {renderMaterial()}
            </mesh>
          )
        )}

        {(isSelected || showBoundingBoxes) && (
          <lineSegments>
            <edgesGeometry args={[new THREE.BoxGeometry(...bboxSize)]} />
            <lineBasicMaterial
              color={isSelected ? "#32D5E8" : obj.color}
              transparent
              opacity={isSelected ? 0.72 : 0.35}
            />
          </lineSegments>
        )}

        {(showLabels || loadError) && (
          <Html
            position={[0, labelY, 0]}
            center
            distanceFactor={20}
            style={{ pointerEvents: "none" }}
          >
            <div
              style={{
                background: loadError ? "rgba(239, 68, 68, 0.88)" : "rgba(8, 13, 24, 0.84)",
                backdropFilter: "blur(8px)",
                color: loadError ? "#ffffff" : isSelected ? "#32D5E8" : "#E8EEF8",
                padding: "2px 8px",
                borderRadius: "6px",
                fontSize: "11px",
                fontFamily: "Inter, sans-serif",
                whiteSpace: "nowrap",
                border: `1px solid ${isSelected ? "rgba(50,213,232,0.55)" : "rgba(255,255,255,0.12)"}`,
                userSelect: "none",
              }}
            >
              {loadError ? `${obj.name}: ${loadError}` : obj.name}
            </div>
          </Html>
        )}
      </group>

      {isSelected && groupNode && !measureMode && (
        <TransformControls
          object={groupNode}
          mode={gizmoMode}
          size={0.75}
          translationSnap={snapToGrid ? 1 : undefined}
          rotationSnap={snapToGrid ? Math.PI / 12 : undefined}
          scaleSnap={snapToGrid ? 0.1 : undefined}
          onMouseDown={() => setIsDraggingGizmo(true)}
          onMouseUp={() => {
            setIsDraggingGizmo(false);
            if (!groupNode) return;
            updateObject(
              obj.id,
              {
                position: [groupNode.position.x, groupNode.position.y, groupNode.position.z],
                rotation: [groupNode.rotation.x, groupNode.rotation.y, groupNode.rotation.z],
                scale: [groupNode.scale.x, groupNode.scale.y, groupNode.scale.z],
              },
              true
            );
          }}
        />
      )}
    </>
  );
}
