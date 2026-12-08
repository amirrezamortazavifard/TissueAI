import { invoke } from "@tauri-apps/api/core";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { PLYLoader } from "three/examples/jsm/loaders/PLYLoader.js";

/**
 * Normalizes any loaded 3D mesh/group so its center sits at (0,0,0) and
 * its largest bounding dimension fits cleanly around ~8 micrometers (units).
 */
function normalizeLoadedObject(root: THREE.Object3D): THREE.Group {
  const wrapper = new THREE.Group();
  wrapper.add(root);

  const box = new THREE.Box3().setFromObject(root);
  if (!box.isEmpty()) {
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z, 0.0001);
    const scale = 8 / maxDim;
    root.position.sub(center);
    wrapper.scale.setScalar(scale);
  }

  return wrapper;
}

/**
 * Reads either a bundled public URL (`/anatomy-models/...`) via `fetch` or a local
 * 3D asset via Rust `read_file_bytes`, and parses GLB/GLTF/OBJ/STL/PLY
 * into normalized geometry chunks ready for SceneObject rendering.
 */
export async function loadCustomThreeAsset(modelPath: string): Promise<THREE.Group> {
  let uint8: Uint8Array;
  if (modelPath.startsWith("/") || /^https?:\/\//i.test(modelPath)) {
    const response = await fetch(modelPath);
    if (!response.ok) {
      throw new Error(`Failed to fetch bundled 3D specimen "${modelPath}" (${response.status}).`);
    }
    uint8 = new Uint8Array(await response.arrayBuffer());
  } else {
    const rawBytes = await invoke<number[]>("read_file_bytes", { path: modelPath });
    uint8 = new Uint8Array(rawBytes);
  }
  const ext = modelPath.split(".").pop()?.split("?")[0]?.toLowerCase() ?? "";

  if (ext === "glb" || ext === "gltf") {
    const loader = new GLTFLoader();
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      loader.parse(uint8.buffer, "", resolve, reject);
    });
    return normalizeLoadedObject(gltf.scene);
  }

  if (ext === "obj") {
    const text = new TextDecoder().decode(uint8);
    const loader = new OBJLoader();
    const group = loader.parse(text);
    return normalizeLoadedObject(group);
  }

  if (ext === "stl") {
    const loader = new STLLoader();
    const geo = loader.parse(uint8.buffer);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo);
    return normalizeLoadedObject(mesh);
  }

  if (ext === "ply") {
    const loader = new PLYLoader();
    const geo = loader.parse(uint8.buffer);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo);
    return normalizeLoadedObject(mesh);
  }

  throw new Error(`Unsupported 3D format ".${ext}" — convert to GLB, GLTF, OBJ, STL, or PLY.`);
}
