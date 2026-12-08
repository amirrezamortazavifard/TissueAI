import * as THREE from "three";
import { BiologicalModelType } from "@/stores/sceneStore";

/** Deterministic PRNG seeded from an arbitrary string so cell branches stay stable across re-renders */
function createSeededRandom(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * True parametric Evans-Fung biconcave erythrocyte (solid disc without central hole).
 */
function createErythrocyte(): THREE.BufferGeometry {
  const R = 3.2;
  const geometry = new THREE.SphereGeometry(R, 64, 40);
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const radialNorm = Math.min(1, Math.hypot(x, z) / R);
    const r2 = radialNorm * radialNorm;
    const thicknessFactor =
      Math.sqrt(Math.max(0, 1 - r2)) * (0.207 + 2.003 * r2 - 1.123 * r2 * r2);
    const signY = y >= 0 ? 1 : -1;
    pos.setY(i, signY * R * 0.42 * thicknessFactor);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function createNeuron(seed = "neuron"): THREE.Group {
  const rand = createSeededRandom(seed);
  const group = new THREE.Group();

  const somaGeo = new THREE.SphereGeometry(1.25, 32, 32);
  group.add(new THREE.Mesh(somaGeo));

  const axonGeo = new THREE.CylinderGeometry(0.14, 0.14, 8.2, 16);
  const axon = new THREE.Mesh(axonGeo);
  axon.position.set(0, -4.1, 0);
  group.add(axon);

  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const len = 1.6 + rand() * 2.0;
    const dendGeo = new THREE.CylinderGeometry(0.08, 0.13, len, 10);
    const dend = new THREE.Mesh(dendGeo);
    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);
    dend.position.set(dirX * 1.5, 1 + len * 0.3, dirZ * 1.5);
    dend.rotation.z = -dirX * 0.6;
    dend.rotation.x = dirZ * 0.6;
    group.add(dend);

    for (let j = 0; j < 3; j++) {
      const subLen = 0.55 + rand() * 1.0;
      const subGeo = new THREE.CylinderGeometry(0.04, 0.065, subLen, 8);
      const sub = new THREE.Mesh(subGeo);
      const t = 0.4 + j * 0.25;
      sub.position.set(
        dirX * (1.5 + t * len * 0.5),
        1 + t * len * 0.6,
        dirZ * (1.5 + t * len * 0.5)
      );
      sub.rotation.z = -dirX * 0.8;
      sub.rotation.x = dirZ * 0.8;
      group.add(sub);
    }
  }

  return group;
}

function createMyocyte(): THREE.BufferGeometry {
  const geometry = new THREE.CylinderGeometry(0.82, 0.82, 6.4, 32, 24, false);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const z = positions.getZ(i);
    const wave = Math.sin(y * 3.5) * 0.08;
    const r = Math.hypot(x, z);
    const newR = r + wave;
    const angle = Math.atan2(z, x);
    positions.setX(i, Math.cos(angle) * newR);
    positions.setZ(i, Math.sin(angle) * newR);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function createPurkinjeCell(seed = "purkinje"): THREE.Group {
  const rand = createSeededRandom(seed);
  const group = new THREE.Group();

  const somaGeo = new THREE.SphereGeometry(1.5, 32, 32);
  group.add(new THREE.Mesh(somaGeo));

  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2;
    const layer = Math.floor(i / 4);
    const spread = 1.5 + layer * 1.2;

    const branchGeo = new THREE.CylinderGeometry(0.06, 0.1, spread, 8);
    const branch = new THREE.Mesh(branchGeo);
    const dirX = Math.cos(angle) * (1 + layer * 0.3);
    const dirZ = Math.sin(angle) * (1 + layer * 0.3);
    branch.position.set(dirX * 2, 1.5 + layer * 1.5, dirZ * 2);
    branch.rotation.z = -dirX * 0.5;
    branch.rotation.x = dirZ * 0.5;
    group.add(branch);

    for (let j = 0; j < 4; j++) {
      const subAngle = angle + (j - 1.5) * 0.3;
      const subLen = 0.5 + rand() * 0.8;
      const subGeo = new THREE.CylinderGeometry(0.03, 0.05, subLen, 6);
      const sub = new THREE.Mesh(subGeo);
      sub.position.set(
        dirX * (2 + j * 0.4),
        1.5 + layer * 1.5 + j * 0.3,
        dirZ * (2 + j * 0.4)
      );
      sub.rotation.z = Math.cos(subAngle) * 0.7;
      sub.rotation.x = Math.sin(subAngle) * 0.7;
      group.add(sub);
    }
  }

  return group;
}

function createMacrophage(seed = "macrophage"): THREE.Group {
  const rand = createSeededRandom(seed);
  const group = new THREE.Group();

  // Amorphous ruffled cytoplasm body
  const bodyGeo = new THREE.IcosahedronGeometry(2.1, 3);
  const pos = bodyGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ripple =
      1 + 0.18 * Math.sin(x * 2.1 + y * 1.7) * Math.cos(z * 2.4) + (rand() - 0.5) * 0.04;
    pos.setXYZ(i, x * ripple, y * (0.78 * ripple), z * ripple);
  }
  bodyGeo.computeVertexNormals();
  group.add(new THREE.Mesh(bodyGeo));

  // Extending pseudopod lobes
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + rand() * 0.3;
    const lobeGeo = new THREE.ConeGeometry(0.45, 1.8 + rand() * 0.7, 12);
    const lobe = new THREE.Mesh(lobeGeo);
    lobe.position.set(Math.cos(ang) * 2.2, (rand() - 0.5) * 0.6, Math.sin(ang) * 2.2);
    lobe.rotation.z = -Math.PI / 2;
    lobe.rotation.y = -ang;
    group.add(lobe);
  }

  return group;
}

function createAdipocyte(): THREE.Group {
  const group = new THREE.Group();
  // Main large unilocular lipid vacuole
  const vacuole = new THREE.Mesh(new THREE.SphereGeometry(2.5, 36, 36));
  group.add(vacuole);

  // Eccentric flattened signet-ring nucleus pushed against plasma membrane
  const nucGeo = new THREE.SphereGeometry(0.7, 20, 20);
  nucGeo.scale(0.55, 1.15, 0.9);
  const nuc = new THREE.Mesh(nucGeo);
  nuc.position.set(2.2, 0.4, 0);
  group.add(nuc);

  return group;
}

function createMitoticCell(): THREE.Group {
  const group = new THREE.Group();

  // Cell envelope
  const env = new THREE.Mesh(new THREE.SphereGeometry(2.6, 32, 32));
  env.scale.set(1.18, 0.94, 0.94);
  group.add(env);

  // Bipolar centrosome poles
  for (const sx of [-1.75, 1.75]) {
    const pole = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 16));
    pole.position.set(sx, 0, 0);
    group.add(pole);

    // Kinetochore spindle fibers converging toward metaphase plate
    for (let k = 0; k < 6; k++) {
      const ang = (k / 6) * Math.PI * 2;
      const fiberGeo = new THREE.CylinderGeometry(0.03, 0.045, 1.9, 6);
      const fiber = new THREE.Mesh(fiberGeo);
      fiber.position.set(sx * 0.5, Math.cos(ang) * 0.55, Math.sin(ang) * 0.55);
      fiber.rotation.z = Math.PI / 2 - sx * 0.25;
      fiber.rotation.y = Math.sin(ang) * 0.25;
      group.add(fiber);
    }
  }

  // Condensed chromosomes aligned along central metaphase plate
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2;
    const chr = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.55, 6, 10));
    chr.position.set(0, Math.cos(ang) * 0.95, Math.sin(ang) * 0.95);
    chr.rotation.x = ang;
    group.add(chr);
  }

  return group;
}

function createArtery(): THREE.Group {
  const group = new THREE.Group();

  const outerGeo = new THREE.CylinderGeometry(1.5, 1.5, 8, 32, 1, true);
  group.add(new THREE.Mesh(outerGeo));

  const innerGeo = new THREE.CylinderGeometry(1.1, 1.1, 8, 32, 1, true);
  group.add(new THREE.Mesh(innerGeo));

  const capFrontGeo = new THREE.RingGeometry(1.1, 1.5, 32);
  const capFront = new THREE.Mesh(capFrontGeo);
  capFront.position.y = 4;
  capFront.rotation.x = Math.PI / 2;
  group.add(capFront);

  const capBackGeo = new THREE.RingGeometry(1.1, 1.5, 32);
  const capBack = new THREE.Mesh(capBackGeo);
  capBack.position.y = -4;
  capBack.rotation.x = -Math.PI / 2;
  group.add(capBack);

  return group;
}

function createCapillaryBed(): THREE.Group {
  const group = new THREE.Group();
  const makeBranch = (pts: THREE.Vector3[], radius: number) => {
    const curve = new THREE.CatmullRomCurve3(pts);
    return new THREE.Mesh(new THREE.TubeGeometry(curve, 32, radius, 14, false));
  };

  group.add(
    makeBranch(
      [new THREE.Vector3(-5, 0, 0), new THREE.Vector3(-2, 0.5, 0.3), new THREE.Vector3(2, -0.4, -0.2), new THREE.Vector3(5, 0, 0)],
      0.32
    )
  );
  group.add(
    makeBranch(
      [new THREE.Vector3(-3.2, 0.2, 0), new THREE.Vector3(-0.5, 1.9, 1.2), new THREE.Vector3(2.8, 0.8, 0.6), new THREE.Vector3(4.5, 0.1, 0)],
      0.2
    )
  );
  group.add(
    makeBranch(
      [new THREE.Vector3(-3.5, 0, 0), new THREE.Vector3(0, -1.6, -1.1), new THREE.Vector3(3.4, -0.2, -0.3)],
      0.22
    )
  );
  return group;
}

function createAcinus(): THREE.Group {
  const group = new THREE.Group();
  const count = 9;
  const ringR = 2.4;

  // Wedge/cuboidal secretory epithelial cells arranged around lumen
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const cellGeo = new THREE.SphereGeometry(0.95, 20, 20);
    cellGeo.scale(0.85, 1.15, 0.85);
    const cell = new THREE.Mesh(cellGeo);
    cell.position.set(Math.cos(a) * ringR, 0, Math.sin(a) * ringR);
    group.add(cell);

    // Basal nucleus
    const nuc = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 12));
    nuc.position.set(Math.cos(a) * (ringR + 0.35), -0.25, Math.sin(a) * (ringR + 0.35));
    group.add(nuc);
  }

  return group;
}

export function createBiologicalModel(
  type: BiologicalModelType,
  seed?: string
): THREE.Group | THREE.BufferGeometry {
  switch (type) {
    case "erythrocyte":
      return createErythrocyte();
    case "neuron":
      return createNeuron(seed);
    case "myocyte":
      return createMyocyte();
    case "purkinje_cell":
      return createPurkinjeCell(seed);
    case "macrophage":
      return createMacrophage(seed);
    case "adipocyte":
      return createAdipocyte();
    case "mitotic_cell":
      return createMitoticCell();
    case "artery":
      return createArtery();
    case "capillary_bed":
      return createCapillaryBed();
    case "acinus":
      return createAcinus();
    default:
      return new THREE.SphereGeometry(1, 32, 32);
  }
}

export function getModelDisplayName(type: BiologicalModelType): string {
  const names: Record<BiologicalModelType, string> = {
    erythrocyte: "Erythrocyte (RBC)",
    neuron: "Pyramidal Neuron",
    myocyte: "Striated Myocyte",
    purkinje_cell: "Purkinje Cell",
    macrophage: "Macrophage",
    adipocyte: "Adipocyte",
    mitotic_cell: "Mitotic Cell",
    artery: "Arteriole Segment",
    capillary_bed: "Capillary Plexus",
    acinus: "Glandular Acinus",
  };
  return names[type] || type;
}
