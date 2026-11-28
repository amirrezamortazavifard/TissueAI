import React, { useRef, useEffect, useState, useCallback, useMemo } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls, GizmoHelper, GizmoViewport, Grid, Line, Html } from "@react-three/drei";
import * as THREE from "three";
import { useSceneStore } from "@/stores/sceneStore";
import SceneObject from "./SceneObject";

function CameraController() {
  const { camera } = useThree();
  const controlsRef = useRef<React.ComponentRef<typeof OrbitControls> | null>(null);
  const isDraggingGizmo = useSceneStore((s) => s.isDraggingGizmo);
  const focusTick = useSceneStore((s) => s.focusTick);
  const selectedId = useSceneStore((s) => s.selectedId);
  const objects = useSceneStore((s) => s.objects);
  const animRef = useRef<number | null>(null);

  const animateCameraTo = useCallback(
    (endPos: THREE.Vector3, endTarget: THREE.Vector3) => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
      const startPos = camera.position.clone();
      const controls = controlsRef.current;
      const startTarget = controls ? controls.target.clone() : new THREE.Vector3();
      let t = 0;

      const step = () => {
        t += 0.06;
        const ease = t >= 1 ? 1 : t * t * (3 - 2 * t);
        camera.position.lerpVectors(startPos, endPos, ease);
        if (controls) {
          controls.target.lerpVectors(startTarget, endTarget, ease);
          controls.update();
        }
        if (t < 1) {
          animRef.current = requestAnimationFrame(step);
        } else {
          animRef.current = null;
        }
      };
      animRef.current = requestAnimationFrame(step);
    },
    [camera]
  );

  useEffect(() => {
    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
    };
  }, []);

  // Camera view presets (keys 1-6)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const dist = 48;
      const presets: Record<string, [number, number, number]> = {
        "1": [0, 0, dist],
        "2": [0, 0, -dist],
        "3": [dist, 0, 0],
        "4": [-dist, 0, 0],
        "5": [0, dist, 0.01],
        "6": [0, -dist, 0.01],
      };

      if (presets[e.key]) {
        const target = new THREE.Vector3(0, 0, 0);
        animateCameraTo(new THREE.Vector3(...presets[e.key]), target);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [animateCameraTo]);

  // Focus selected object when requested (F key or Focus button)
  useEffect(() => {
    if (focusTick === 0) return;
    const selected = objects.find((o) => o.id === selectedId);
    const target = selected
      ? new THREE.Vector3(...selected.position)
      : new THREE.Vector3(0, 0, 0);
    const offset = selected
      ? new THREE.Vector3(16, 12, 22)
      : new THREE.Vector3(0, 18, 48);
    animateCameraTo(target.clone().add(offset), target);
  }, [focusTick, selectedId, objects, animateCameraTo]);

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enabled={!isDraggingGizmo}
      enableDamping
      dampingFactor={0.08}
    />
  );
}

function FpsTracker({ onFps }: { onFps: (fps: number) => void }) {
  const frameCount = useRef(0);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const tick = () => {
      frameCount.current++;
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    const interval = setInterval(() => {
      onFps(frameCount.current);
      frameCount.current = 0;
    }, 1000);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      clearInterval(interval);
    };
  }, [onFps]);

  return null;
}

function MeasureOverlay() {
  const measurePoints = useSceneStore((s) => s.measurePoints);
  if (measurePoints.length === 0) return null;

  const p1 = measurePoints[0];
  const p2 = measurePoints[1];

  const dist = p2
    ? Math.sqrt(
        (p2[0] - p1[0]) ** 2 + (p2[1] - p1[1]) ** 2 + (p2[2] - p1[2]) ** 2
      )
    : 0;

  const mid: [number, number, number] | null = p2
    ? [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2 + 1.2, (p1[2] + p2[2]) / 2]
    : null;

  return (
    <group>
      {measurePoints.map((pt, i) => (
        <mesh key={i} position={pt}>
          <sphereGeometry args={[0.35, 16, 16]} />
          <meshBasicMaterial color="#32D5E8" />
        </mesh>
      ))}
      {p2 && (
        <>
          <Line points={[p1, p2]} color="#32D5E8" lineWidth={2} />
          {mid && (
            <Html position={mid} center style={{ pointerEvents: "none" }}>
              <div
                style={{
                  background: "rgba(8, 13, 24, 0.9)",
                  border: "1px solid rgba(50, 213, 232, 0.55)",
                  color: "#32D5E8",
                  padding: "2px 8px",
                  borderRadius: "999px",
                  fontSize: "11px",
                  fontFamily: "JetBrains Mono, monospace",
                  fontWeight: 600,
                  whiteSpace: "nowrap",
                }}
              >
                {dist.toFixed(2)} µm
              </div>
            </Html>
          )}
        </>
      )}
    </group>
  );
}

function SceneContent({ onFps }: { onFps: (fps: number) => void }) {
  const objects = useSceneStore((s) => s.objects);
  const selectObject = useSceneStore((s) => s.selectObject);
  const backgroundColor = useSceneStore((s) => s.backgroundColor);
  const showGrid = useSceneStore((s) => s.showGrid);
  const lightIntensity = useSceneStore((s) => s.lightIntensity);
  const ambientIntensity = useSceneStore((s) => s.ambientIntensity);
  const clippingEnabled = useSceneStore((s) => s.clippingEnabled);
  const clipAxis = useSceneStore((s) => s.clipAxis);
  const clipOffset = useSceneStore((s) => s.clipOffset);
  const measureMode = useSceneStore((s) => s.measureMode);
  const addMeasurePoint = useSceneStore((s) => s.addMeasurePoint);

  const clippingPlane = useMemo(() => {
    if (!clippingEnabled) return null;
    const normal =
      clipAxis === "x"
        ? new THREE.Vector3(-1, 0, 0)
        : clipAxis === "y"
          ? new THREE.Vector3(0, -1, 0)
          : new THREE.Vector3(0, 0, -1);
    return new THREE.Plane(normal, clipOffset);
  }, [clippingEnabled, clipAxis, clipOffset]);

  return (
    <>
      <color attach="background" args={[backgroundColor]} />
      <fog attach="fog" args={[backgroundColor, 260, 950]} />

      <ambientLight intensity={ambientIntensity} />
      <directionalLight
        position={[80, 140, 90]}
        intensity={lightIntensity}
        castShadow
      />
      <directionalLight position={[-60, 80, -70]} intensity={lightIntensity * 0.35} color="#A5F3FC" />
      <pointLight position={[0, 40, 0]} intensity={0.45} color="#32D5E8" />

      {showGrid && (
        <Grid
          args={[600, 600]}
          position={[0, -0.02, 0]}
          cellSize={5}
          cellThickness={0.5}
          cellColor="rgba(50, 213, 232, 0.12)"
          sectionSize={25}
          sectionThickness={1}
          sectionColor="rgba(50, 213, 232, 0.25)"
          fadeDistance={240}
          fadeStrength={1}
          followCamera={false}
          infiniteGrid
          onClick={(e) => {
            if (measureMode) {
              e.stopPropagation();
              addMeasurePoint([e.point.x, e.point.y, e.point.z]);
            }
          }}
        />
      )}

      {/* Subtle clinical section-plane visual indicator when clipping is active */}
      {clippingEnabled && (
        <mesh
          position={[
            clipAxis === "x" ? clipOffset : 0,
            clipAxis === "y" ? clipOffset : 0,
            clipAxis === "z" ? clipOffset : 0,
          ]}
          rotation={[
            clipAxis === "y" ? -Math.PI / 2 : 0,
            clipAxis === "x" ? Math.PI / 2 : 0,
            0,
          ]}
        >
          <planeGeometry args={[60, 60]} />
          <meshBasicMaterial
            color="#32D5E8"
            transparent
            opacity={0.07}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      )}

      <group
        onPointerMissed={() => {
          if (!measureMode) selectObject(null);
        }}
      >
        {objects.map((obj) => (
          <SceneObject key={obj.id} obj={obj} clippingPlane={clippingPlane} />
        ))}
      </group>

      <MeasureOverlay />
      <FpsTracker onFps={onFps} />
      <CameraController />

      <GizmoHelper alignment="bottom-right" margin={[64, 64]}>
        <GizmoViewport
          axisColors={["#F16B75", "#34D399", "#32D5E8"]}
          labelColor="white"
        />
      </GizmoHelper>
    </>
  );
}

interface SceneViewportProps {
  onKeyDown?: (e: React.KeyboardEvent) => void;
}

class WebGLErrorBoundary extends React.Component<
  { children: React.ReactNode; fallback: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

function CanvasFallback() {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#080D18",
        color: "#8998AE",
        flexDirection: "column",
        gap: "12px",
      }}
    >
      <div style={{ fontSize: "14px", fontWeight: 600 }}>WebGL Context Unavailable</div>
      <div style={{ fontSize: "12px", opacity: 0.7 }}>
        Hardware-accelerated 3D rendering requires WebGL support.
      </div>
    </div>
  );
}

export default function SceneViewport({ onKeyDown }: SceneViewportProps) {
  const [fps, setFps] = useState(0);
  const backgroundColor = useSceneStore((s) => s.backgroundColor);
  const objectsCount = useSceneStore((s) => s.objects.length);
  const measureMode = useSceneStore((s) => s.measureMode);
  const onFps = useCallback((v: number) => setFps(v), []);

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        position: "relative",
        zIndex: 1,
        cursor: measureMode ? "crosshair" : "default",
      }}
      onKeyDown={onKeyDown}
      tabIndex={0}
    >
      {/* Top-Left Clinical Telemetry Pill */}
      <div
        style={{
          position: "absolute",
          top: 12,
          left: 12,
          background: "rgba(8, 13, 24, 0.82)",
          backdropFilter: "blur(10px)",
          color: "#8998AE",
          padding: "5px 11px",
          borderRadius: "10px",
          fontSize: "11px",
          fontFamily: "JetBrains Mono, monospace",
          border: "1px solid rgba(255, 255, 255, 0.08)",
          zIndex: 10,
          userSelect: "none",
          display: "flex",
          alignItems: "center",
          gap: "10px",
        }}
      >
        <span>
          <strong style={{ color: "#32D5E8" }}>{fps}</strong> FPS
        </span>
        <span style={{ opacity: 0.4 }}>•</span>
        <span>{objectsCount} obj</span>
        <span style={{ opacity: 0.4 }}>•</span>
        <span>1 unit = 1 µm</span>
      </div>

      <WebGLErrorBoundary fallback={<CanvasFallback />}>
        <Canvas
          camera={{ position: [0, 18, 48], fov: 50, near: 0.1, far: 3000 }}
          shadows
          gl={{
            antialias: true,
            preserveDrawingBuffer: true,
            localClippingEnabled: true,
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.0,
          }}
          style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%" }}
          onCreated={({ gl }) => {
            gl.localClippingEnabled = true;
            gl.setClearColor(new THREE.Color(backgroundColor));
          }}
        >
          <SceneContent onFps={onFps} />
        </Canvas>
      </WebGLErrorBoundary>
    </div>
  );
}
