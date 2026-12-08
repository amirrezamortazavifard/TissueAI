import * as THREE from "three";

export interface MeshMorphometry {
  vertexCount: number;
  triangleCount: number;
  surfaceAreaUm2: number;
  volumeUm3: number;
  boundsUm: [number, number, number];
}

function accumulateGeometryMetrics(
  geo: THREE.BufferGeometry,
  scaleX: number,
  scaleY: number,
  scaleZ: number
): { vertices: number; triangles: number; area: number; volume: number } {
  const pos = geo.attributes.position;
  if (!pos) return { vertices: 0, triangles: 0, area: 0, volume: 0 };

  const index = geo.index;
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const cross = new THREE.Vector3();

  let area = 0;
  let signedVol = 0;

  const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
  for (let i = 0; i < triCount; i++) {
    const i0 = index ? index.getX(i * 3) : i * 3;
    const i1 = index ? index.getX(i * 3 + 1) : i * 3 + 1;
    const i2 = index ? index.getX(i * 3 + 2) : i * 3 + 2;

    vA.set(pos.getX(i0) * scaleX, pos.getY(i0) * scaleY, pos.getZ(i0) * scaleZ);
    vB.set(pos.getX(i1) * scaleX, pos.getY(i1) * scaleY, pos.getZ(i1) * scaleZ);
    vC.set(pos.getX(i2) * scaleX, pos.getY(i2) * scaleY, pos.getZ(i2) * scaleZ);

    ab.subVectors(vB, vA);
    ac.subVectors(vC, vA);
    cross.crossVectors(ab, ac);
    area += 0.5 * cross.length();

    // Divergence theorem signed tetrahedron volume: vA · (vB × vC) / 6
    signedVol += vA.dot(cross.crossVectors(vB, vC)) / 6.0;
  }

  return {
    vertices: pos.count,
    triangles: triCount,
    area,
    volume: Math.abs(signedVol),
  };
}

/**
 * Computes world-scaled Surface Area (µm²), Volume (µm³), Bounding Dimensions (µm),
 * and mesh resolution for a Three.js BufferGeometry or Group.
 */
export function computeAssetMorphometry(
  asset: THREE.Group | THREE.BufferGeometry | null,
  objectScale: [number, number, number] = [1, 1, 1]
): MeshMorphometry | null {
  if (!asset) return null;

  const [sx, sy, sz] = objectScale;
  const box = new THREE.Box3();
  let totalVertices = 0;
  let totalTriangles = 0;
  let totalArea = 0;
  let totalVolume = 0;

  if (asset instanceof THREE.BufferGeometry) {
    asset.computeBoundingBox();
    if (asset.boundingBox) box.copy(asset.boundingBox);
    const m = accumulateGeometryMetrics(asset, sx, sy, sz);
    totalVertices += m.vertices;
    totalTriangles += m.triangles;
    totalArea += m.area;
    totalVolume += m.volume;
  } else {
    asset.updateMatrixWorld(true);
    box.setFromObject(asset);
    const tempScale = new THREE.Vector3();
    asset.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh && mesh.geometry) {
        mesh.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), tempScale);
        const m = accumulateGeometryMetrics(
          mesh.geometry,
          tempScale.x * sx,
          tempScale.y * sy,
          tempScale.z * sz
        );
        totalVertices += m.vertices;
        totalTriangles += m.triangles;
        totalArea += m.area;
        totalVolume += m.volume;
      }
    });
  }

  const size = box.isEmpty() ? new THREE.Vector3(0, 0, 0) : box.getSize(new THREE.Vector3());
  return {
    vertexCount: totalVertices,
    triangleCount: totalTriangles,
    surfaceAreaUm2: totalArea,
    volumeUm3: totalVolume,
    boundsUm: [size.x * sx, size.y * sy, size.z * sz],
  };
}
