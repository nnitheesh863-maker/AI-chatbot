/**
 * Procedural glTF 2.0 Binary (.glb) Generator for JARVIS Neural Arc Core
 * ---------------------------------------------------------------------
 * Produces a valid, multi-material, PBR-textured binary glTF 2.0 model at
 * `frontend/assets/jarvis_core.glb` matching the exact node hierarchy and
 * material palette of `blender/generate_jarvis_core.py`.
 *
 * Run:
 *   node blender/build_jarvis_glb.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_PATH = path.resolve(__dirname, "../frontend/assets/jarvis_core.glb");

// ---- Vector helpers ----
function normalize(v) {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function sub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

// ---- Procedural Mesh Builders ----
function buildIcosphere(radius, subdivisions = 2) {
  const t = (1 + Math.sqrt(5)) / 2;
  let verts = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ].map(normalize);

  let faces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];

  const midpointCache = new Map();
  const midpoint = (a, b) => {
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    if (midpointCache.has(key)) return midpointCache.get(key);
    const v = normalize([
      (verts[a][0] + verts[b][0]) * 0.5,
      (verts[a][1] + verts[b][1]) * 0.5,
      (verts[a][2] + verts[b][2]) * 0.5,
    ]);
    const idx = verts.length;
    verts.push(v);
    midpointCache.set(key, idx);
    return idx;
  };

  for (let s = 0; s < subdivisions; s++) {
    midpointCache.clear();
    const next = [];
    for (const [a, b, c] of faces) {
      const ab = midpoint(a, b);
      const bc = midpoint(b, c);
      const ca = midpoint(c, a);
      next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    faces = next;
  }

  const positions = [];
  const normals = [];
  const indices = [];
  verts.forEach((n, i) => {
    normals.push(n[0], n[1], n[2]);
    positions.push(n[0] * radius, n[1] * radius, n[2] * radius);
  });
  faces.forEach(([a, b, c]) => indices.push(a, b, c));
  return { positions, normals, indices };
}

function buildWireLattice(radius, subdivisions = 1, tubeRadius = 0.016) {
  const base = buildIcosphere(radius, subdivisions);
  const edgeSet = new Set();
  const edges = [];
  for (let i = 0; i < base.indices.length; i += 3) {
    const tri = [base.indices[i], base.indices[i + 1], base.indices[i + 2]];
    for (let k = 0; k < 3; k++) {
      const a = tri[k];
      const b = tri[(k + 1) % 3];
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      if (!edgeSet.has(key)) {
        edgeSet.add(key);
        edges.push([a, b]);
      }
    }
  }

  const getVert = (i) => [
    base.positions[i * 3],
    base.positions[i * 3 + 1],
    base.positions[i * 3 + 2],
  ];

  return mergeMeshes(
    edges.map(([a, b]) => buildCylinderBetween(getVert(a), getVert(b), tubeRadius, 6))
  );
}

function buildCylinderBetween(p1, p2, radius, segments = 6) {
  const dir = normalize(sub(p2, p1));
  const up = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const right = normalize(cross(dir, up));
  const forward = normalize(cross(right, dir));

  const positions = [];
  const normals = [];
  const indices = [];

  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const cx = Math.cos(theta);
    const cy = Math.sin(theta);
    const nx = right[0] * cx + forward[0] * cy;
    const ny = right[1] * cx + forward[1] * cy;
    const nz = right[2] * cx + forward[2] * cy;

    positions.push(p1[0] + nx * radius, p1[1] + ny * radius, p1[2] + nz * radius);
    normals.push(nx, ny, nz);
    positions.push(p2[0] + nx * radius, p2[1] + ny * radius, p2[2] + nz * radius);
    normals.push(nx, ny, nz);
  }

  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
  }

  return { positions, normals, indices };
}

function buildTorus(majorRadius, minorRadius, majorSegs = 64, minorSegs = 12, arcFraction = 1) {
  const positions = [];
  const normals = [];
  const indices = [];

  for (let i = 0; i <= majorSegs; i++) {
    const u = (i / majorSegs) * Math.PI * 2 * arcFraction;
    const cu = Math.cos(u);
    const su = Math.sin(u);

    for (let j = 0; j <= minorSegs; j++) {
      const v = (j / minorSegs) * Math.PI * 2;
      const cv = Math.cos(v);
      const sv = Math.sin(v);

      const x = (majorRadius + minorRadius * cv) * cu;
      const z = (majorRadius + minorRadius * cv) * su;
      const y = minorRadius * sv;

      const nx = cv * cu;
      const nz = cv * su;
      const ny = sv;

      positions.push(x, y, z);
      normals.push(nx, ny, nz);
    }
  }

  const row = minorSegs + 1;
  for (let i = 0; i < majorSegs; i++) {
    for (let j = 0; j < minorSegs; j++) {
      const a = i * row + j;
      const b = (i + 1) * row + j;
      const c = (i + 1) * row + (j + 1);
      const d = i * row + (j + 1);
      indices.push(a, d, b, b, d, c);
    }
  }

  return { positions, normals, indices };
}

function buildBox(sx, sy, sz, transform = null) {
  const hx = sx * 0.5;
  const hy = sy * 0.5;
  const hz = sz * 0.5;

  const faceDefs = [
    { n: [0, 0, 1], v: [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]] },
    { n: [0, 0, -1], v: [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]] },
    { n: [1, 0, 0], v: [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]] },
    { n: [-1, 0, 0], v: [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]] },
    { n: [0, 1, 0], v: [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]] },
    { n: [0, -1, 0], v: [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]] },
  ];

  const positions = [];
  const normals = [];
  const indices = [];

  let offset = 0;
  for (const f of faceDefs) {
    const n = transform ? transform.dir(f.n) : f.n;
    for (const vert of f.v) {
      const p = transform ? transform.pos(vert) : vert;
      positions.push(p[0], p[1], p[2]);
      normals.push(n[0], n[1], n[2]);
    }
    indices.push(offset, offset + 1, offset + 2, offset, offset + 2, offset + 3);
    offset += 4;
  }

  return { positions, normals, indices };
}

function mergeMeshes(meshes) {
  const positions = [];
  const normals = [];
  const indices = [];
  let vertexOffset = 0;

  for (const mesh of meshes) {
    for (let i = 0; i < mesh.positions.length; i++) positions.push(mesh.positions[i]);
    for (let i = 0; i < mesh.normals.length; i++) normals.push(mesh.normals[i]);
    for (let i = 0; i < mesh.indices.length; i++) indices.push(mesh.indices[i] + vertexOffset);
    vertexOffset += mesh.positions.length / 3;
  }

  return { positions, normals, indices };
}

function buildCapacitorBlades(count = 12, radius = 1.56) {
  const blades = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const transform = {
      pos: ([x, y, z]) => [
        ca * (x + radius) - sa * z,
        y,
        sa * (x + radius) + ca * z,
      ],
      dir: ([nx, ny, nz]) => normalize([
        ca * nx - sa * nz,
        ny,
        sa * nx + ca * nz,
      ]),
    };
    blades.push(buildBox(0.16, 0.14, 0.06, transform));
  }
  return mergeMeshes(blades);
}

function buildSatelliteNodes(count = 8, dist = 1.92) {
  const spheres = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const elev = Math.sin(angle * 2) * 0.72;
    const planar = Math.sqrt(Math.max(0.1, dist * dist - elev * elev));
    const tx = Math.cos(angle) * planar;
    const tz = Math.sin(angle) * planar;
    const s = buildIcosphere(0.075, 1);
    for (let v = 0; v < s.positions.length; v += 3) {
      s.positions[v] += tx;
      s.positions[v + 1] += elev;
      s.positions[v + 2] += tz;
    }
    spheres.push(s);
  }
  return mergeMeshes(spheres);
}

function computeBounds(positions) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = positions[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  return { min, max };
}

function padTo4(buf, fillByte = 0) {
  const remainder = buf.length % 4;
  if (remainder === 0) return buf;
  return Buffer.concat([buf, Buffer.alloc(4 - remainder, fillByte)]);
}

// ---- Assemble GLB ----
function buildGlb() {
  const materials = [
    {
      name: "Mat_PlasmaCore",
      pbrMetallicRoughness: {
        baseColorFactor: [0.14, 0.86, 1.0, 1.0],
        metallicFactor: 0.1,
        roughnessFactor: 0.14,
      },
      emissiveFactor: [0.18, 0.88, 1.0],
    },
    {
      name: "Mat_EnergyLattice",
      pbrMetallicRoughness: {
        baseColorFactor: [0.45, 0.56, 1.0, 1.0],
        metallicFactor: 0.85,
        roughnessFactor: 0.18,
      },
      emissiveFactor: [0.32, 0.48, 1.0],
    },
    {
      name: "Mat_DarkTitanium",
      pbrMetallicRoughness: {
        baseColorFactor: [0.14, 0.21, 0.34, 1.0],
        metallicFactor: 0.94,
        roughnessFactor: 0.28,
      },
      emissiveFactor: [0.04, 0.16, 0.32],
    },
    {
      name: "Mat_CyanRim",
      pbrMetallicRoughness: {
        baseColorFactor: [0.12, 0.78, 0.98, 1.0],
        metallicFactor: 0.75,
        roughnessFactor: 0.2,
      },
      emissiveFactor: [0.12, 0.75, 0.96],
    },
    {
      name: "Mat_VioletNode",
      pbrMetallicRoughness: {
        baseColorFactor: [0.64, 0.46, 1.0, 1.0],
        metallicFactor: 0.4,
        roughnessFactor: 0.15,
      },
      emissiveFactor: [0.55, 0.36, 1.0],
    },
  ];

  const parts = [
    { name: "inner_plasma_core", mesh: buildIcosphere(0.46, 3), material: 0 },
    { name: "energy_lattice", mesh: buildWireLattice(0.72, 1, 0.017), material: 1 },
    { name: "gyro_ring_primary", mesh: buildTorus(1.08, 0.052, 64, 12), material: 2 },
    { name: "gyro_ring_secondary", mesh: buildTorus(1.32, 0.032, 64, 10), material: 3 },
    { name: "gyro_ring_outer", mesh: buildTorus(1.56, 0.046, 72, 10), material: 2 },
    { name: "capacitor_blades", mesh: buildCapacitorBlades(12, 1.56), material: 3 },
    { name: "satellite_nodes", mesh: buildSatelliteNodes(8, 1.92), material: 4 },
  ];

  const chunks = [];
  const bufferViews = [];
  const accessors = [];
  const meshes = [];
  const nodes = [];
  let byteOffset = 0;

  const pushTyped = (typedArray, target) => {
    const raw = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    const padded = padTo4(raw, 0);
    const viewIndex = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset,
      byteLength: raw.byteLength,
      target,
    });
    chunks.push(padded);
    byteOffset += padded.byteLength;
    return viewIndex;
  };

  parts.forEach((part, idx) => {
    const posArr = new Float32Array(part.mesh.positions);
    const normArr = new Float32Array(part.mesh.normals);
    const idxArr = new Uint16Array(part.mesh.indices);
    const bounds = computeBounds(part.mesh.positions);

    const posView = pushTyped(posArr, 34962); // ARRAY_BUFFER
    const normView = pushTyped(normArr, 34962);
    const idxView = pushTyped(idxArr, 34963); // ELEMENT_ARRAY_BUFFER

    const posAcc = accessors.length;
    accessors.push({
      bufferView: posView,
      componentType: 5126, // FLOAT
      count: posArr.length / 3,
      type: "VEC3",
      min: bounds.min,
      max: bounds.max,
    });

    const normAcc = accessors.length;
    accessors.push({
      bufferView: normView,
      componentType: 5126,
      count: normArr.length / 3,
      type: "VEC3",
    });

    const idxAcc = accessors.length;
    accessors.push({
      bufferView: idxView,
      componentType: 5123, // UNSIGNED_SHORT
      count: idxArr.length,
      type: "SCALAR",
    });

    meshes.push({
      name: part.name,
      primitives: [
        {
          attributes: { POSITION: posAcc, NORMAL: normAcc },
          indices: idxAcc,
          material: part.material,
        },
      ],
    });

    nodes.push({
      name: part.name,
      mesh: idx,
    });
  });

  const binChunk = padTo4(Buffer.concat(chunks), 0);
  const gltf = {
    asset: {
      version: "2.0",
      generator: "JARVIS AI Procedural Core Builder (Blender-spec compatible)",
    },
    scene: 0,
    scenes: [{ name: "JARVIS_Core_Scene", nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: binChunk.byteLength }],
  };

  const jsonBytes = padTo4(Buffer.from(JSON.stringify(gltf), "utf8"), 0x20);
  const totalLength = 12 + 8 + jsonBytes.byteLength + 8 + binChunk.byteLength;

  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // "glTF"
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);

  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonBytes.byteLength, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4); // "JSON"

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binChunk.byteLength, 0);
  binHeader.writeUInt32LE(0x004e4942, 4); // "BIN\0"

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  const glb = Buffer.concat([header, jsonHeader, jsonBytes, binHeader, binChunk]);
  fs.writeFileSync(OUTPUT_PATH, glb);

  const totalVerts = parts.reduce((sum, p) => sum + p.mesh.positions.length / 3, 0);
  const totalTris = parts.reduce((sum, p) => sum + p.mesh.indices.length / 3, 0);
  console.log(`Generated ${OUTPUT_PATH}`);
  console.log(`Size: ${(glb.byteLength / 1024).toFixed(1)} KB | Parts: ${parts.length} | Vertices: ${totalVerts} | Triangles: ${totalTris}`);
}

buildGlb();
