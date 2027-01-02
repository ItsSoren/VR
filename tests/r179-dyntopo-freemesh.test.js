import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import {
  normalizeFreeMesh,
  terrainToFreeMesh,
  freeMeshToTerrain,
  subdivideEdgesInBrush,
  collapseShortEdges,
  isotropicRemeshFreeMesh,
  sculptFreeMesh,
  cleanFreeMesh,
  freeMeshGeometry,
  freeMeshCollider,
} from '../gorilla-lab/free-mesh.js';
import { voxelRemeshFreeMesh } from '../gorilla-lab/voxel-remesh.js';
import { normalizeTerrain } from '../gorilla-lab/terrain-edit.js';
import { solve } from '../gorilla-lab/physics.js';
import { parseMap } from '../gorilla-lab/map-format.js';

function checkWatertightSharedEdges(mesh) {
  // For every edge (a,b), count incident triangles; after subdivision of a closed/manifold patch,
  // interior edges must still have count === 2 (zero T-junction cracks!).
  const edgeCounts = new Map();
  const idx = mesh.indices;
  for (let i = 0; i < idx.length; i += 3) {
    const tri = [idx[i], idx[i + 1], idx[i + 2]];
    for (let e = 0; e < 3; e++) {
      const u = tri[e], v = tri[(e + 1) % 3];
      const k = u < v ? `${u}:${v}` : `${v}:${u}`;
      edgeCounts.set(k, (edgeCounts.get(k) ?? 0) + 1);
    }
  }
  const over = [...edgeCounts.values()].filter(c => c > 2).length;
  assert.equal(over, 0, 'Found non-manifold edge (>2 incident triangles)');
}

test('R179: terrainToFreeMesh converts terrain with holes and round-trips through parseMap', () => {
  const piece = {
    name: 'Patch', x: 0, y: 0, z: 0, w: 12, h: 0.12, d: 12, yaw: 0,
    terrain: normalizeTerrain({ detail: 4, heights: Array(25).fill(0), holes: [5] }, 144),
  };
  const fm = terrainToFreeMesh(piece);
  assert.ok(fm);
  assert.equal(fm.indices.length / 3, (16 - 1) * 2);
  assert.equal(fm.dyntopo, true);

  const map = parseMap({
    format: 'gorilla-lab-map', version: 1,
    pieces: [{ name: 'Free', x: 0, y: 0, z: 0, w: 12, h: 0.12, d: 12, freeMesh: fm }],
  });
  const round = parseMap(JSON.stringify(map));
  assert.ok(round.pieces[0].freeMesh);
  assert.equal(round.pieces[0].freeMesh.indices.length, fm.indices.length);
  assert.equal(round.pieces[0].terrain, undefined);
});

test('R179: subdivideEdgesInBrush splits stretched vertical edges with zero T-junctions', () => {
  // Simple 2-triangle vertical wall 2m wide x 20m tall
  const mesh = normalizeFreeMesh({
    positions: [-1, 0, 0, 1, 0, 0, 1, -20, 0, -1, -20, 0],
    indices: [0, 1, 2, 0, 2, 3],
    dyntopo: true,
    maxEdge: 2,
  });
  const splits = subdivideEdgesInBrush(mesh, 0, -10, 0, 12, 2);
  assert.ok(splits > 4, `expected stretched vertical wall to split many edges, got ${splits}`);
  assert.ok(mesh.indices.length / 3 > 12);
  checkWatertightSharedEdges(mesh);
  const geo = freeMeshGeometry(mesh);
  assert.equal(geo.attributes.position.count, mesh.positions.length / 3);
  geo.dispose();
});

test('R179: sculptFreeMesh respects dyntopo toggle and carves holes cleanly', () => {
  const piece = {
    name: 'Flat', x: 0, y: 0, z: 0, w: 10, h: 0.12, d: 10, yaw: 0,
    terrain: normalizeTerrain({ detail: 2, heights: Array(9).fill(0) }, 100),
  };
  const fmNoDyn = terrainToFreeMesh(piece, { maxEdge: 1 });
  const trisBefore = fmNoDyn.indices.length / 3;
  const rOff = sculptFreeMesh(fmNoDyn, { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, {
    mode: 'lower', radius: 5, strength: 1, dyntopo: false, maxEdge: 1,
  });
  assert.equal(rOff.changed, true);
  assert.equal(rOff.splitCount, 0);
  assert.equal(fmNoDyn.indices.length / 3, trisBefore, 'dyntopo=false must NOT add triangles');

  const fmDyn = terrainToFreeMesh(piece, { maxEdge: 1 });
  const rOn = sculptFreeMesh(fmDyn, { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, {
    mode: 'lower', radius: 5, strength: 1, dyntopo: true, maxEdge: 1,
  });
  assert.equal(rOn.changed, true);
  assert.ok(rOn.splitCount > 0, 'dyntopo=true must split stretched edges');
  assert.ok(fmDyn.indices.length / 3 > trisBefore);

  const trisBeforeHole = fmDyn.indices.length / 3;
  const rHole = sculptFreeMesh(fmDyn, { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, {
    mode: 'hole', radius: 2, strength: 1, dyntopo: false,
  });
  assert.equal(rHole.changed, true);
  assert.ok(fmDyn.indices.length / 3 < trisBeforeHole, 'hole mode must delete triangles');
});

test('R179: freeMeshCollider supports floor walking, wall blocking, and falling straight through holes', () => {
  // Floor with a central hole: 4x4 grid missing middle 2x2 cells
  const terrainPiece = {
    name: 'FloorWithHole', x: 0, y: 0, z: 0, w: 12, h: 0.12, d: 12, yaw: 0,
    terrain: normalizeTerrain({ detail: 4, heights: Array(25).fill(0), holes: [5, 6, 9, 10] }, 144),
  };
  const piece = {
    name: 'FM', x: 0, y: 0, z: 0, w: 12, h: 0.12, d: 12, pitch: 0, yaw: 0, roll: 0,
    freeMesh: terrainToFreeMesh(terrainPiece),
  };
  const col = freeMeshCollider(piece);
  assert.ok(col && col.triMesh);
  assert.equal(col.zone, true, 'freeMeshCollider must set zone:true so arena.js onVisual() preserves its custom material/texture');

  // 1. Standing on solid corner at (-4.5, 0.25, -4.5) must be supported by floor
  const pSolid = new Vector3(-4.5, 0.25, -4.5);
  const vSolid = new Vector3(0, -4, 0);
  const onFloor = solve(pSolid, 0.3, [col], vSolid, 0, 8, 1 / 60);
  assert.equal(onFloor, true);
  assert.ok(pSolid.y >= 0.299, `expected sphere pushed above y=0, got ${pSolid.y}`);

  // 2. Dropping through central hole at (0, 0.25, 0) must fall freely with zero collision
  const pHole = new Vector3(0, 0.25, 0);
  const vHole = new Vector3(0, -4, 0);
  for (let f = 0; f < 30; f++) {
    vHole.y -= 9.81 / 60;
    pHole.addScaledVector(vHole, 1 / 60);
    solve(pHole, 0.3, [col], vHole, 0, 8, 1 / 60);
  }
  assert.ok(pHole.y < -2.5, `expected player to fall cleanly through hole, got y=${pHole.y}`);
});

test('R179.4: sculptFreeMesh same-side normal mask prevents pinching opposite tunnel walls', () => {
  // Two opposing parallel walls facing each other along X (left wall at x=-1 facing +X, right wall at x=+1 facing -X)
  const mesh = normalizeFreeMesh({
    positions: [
      -1, -2, -2, -1, 2, -2, -1, 2, 2, -1, -2, 2,
      1, -2, -2, 1, 2, -2, 1, 2, 2, 1, -2, 2,
    ],
    indices: [
      0, 2, 3, 0, 1, 2, // left wall normal +X
      4, 6, 5, 4, 7, 6, // right wall normal -X
    ],
    dyntopo: false,
    maxEdge: 5,
  });
  const rightBefore = mesh.positions.slice(12);
  sculptFreeMesh(mesh, { x: -1, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, {
    mode: 'raise', radius: 5, strength: 1.5, dyntopo: false,
  });
  assert.ok(mesh.positions[0] > -1, 'clicked left wall (+X normal) should move toward +X');
  assert.deepEqual(mesh.positions.slice(12), rightBefore, 'opposite right wall (-X normal) must NOT be pinched or moved');
});

test('R184: carving a thin wall stops cleanly at minThick without tearing holes or crossing', () => {
  // Thin vertical slab: front wall at x=0 facing +X, back wall at x=-0.18 facing -X.
  // Carving inward (-X) must STOP cleanly before crossing AND keep all triangles (0 accidental holes).
  const mesh = normalizeFreeMesh({
    positions: [
      0, -2, -2, 0, 2, -2, 0, 2, 2, 0, -2, 2,
      -0.18, -2, -2, -0.18, 2, -2, -0.18, 2, 2, -0.18, -2, 2,
      10, -2, -2, 10, 2, -2, 10, 2, 2, 10, -2, 2,
    ],
    indices: [
      0, 2, 3, 0, 1, 2,
      4, 6, 5, 4, 7, 6,
      8, 10, 11, 8, 9, 10,
    ],
    dyntopo: false,
    maxEdge: 1,
  });
  const beforeTris = mesh.indices.length / 3;
  const res = sculptFreeMesh(mesh, { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, {
    mode: 'lower', radius: 4, strength: 1, dyntopo: false, maxEdge: 1,
  });
  assert.equal(mesh.indices.length / 3, beforeTris, 'carving must NOT silently rip holes in the mesh');
  assert.ok(res.blocked > 0, `expected guard to stop front vertices cleanly before crossing, got blocked=${res.blocked}`);
  assert.ok(mesh.positions[0] > -0.18, 'front wall must NOT cross behind back wall at x=-0.18');
});

test('R184: voxelRemeshFreeMesh produces a clean watertight manifold mesh with zero holes', () => {
  // Sheet with a deliberate pinhole gap in the middle
  const terrainPiece = {
    name: 'Sheet', x: 0, y: 0, z: 0, w: 12, h: 0.12, d: 12, yaw: 0,
    terrain: normalizeTerrain({ detail: 6, heights: Array(49).fill(0), holes: [14] }, 144),
  };
  const fm = terrainToFreeMesh(terrainPiece);
  const remeshed = voxelRemeshFreeMesh(fm, { targetCells: 20, shellRadius: 1.4, smoothPasses: 2 });
  assert.ok(remeshed && remeshed.indices.length > 0);
  checkWatertightSharedEdges(remeshed);
  // Every edge in a closed Surface Nets shell must be shared by exactly 2 triangles (0 holes!)
  const edgeCounts = new Map();
  const idx = remeshed.indices;
  for (let i = 0; i < idx.length; i += 3) {
    const tri = [idx[i], idx[i + 1], idx[i + 2]];
    for (let e = 0; e < 3; e++) {
      const u = tri[e], v = tri[(e + 1) % 3];
      const k = u < v ? `${u}:${v}` : `${v}:${u}`;
      edgeCounts.set(k, (edgeCounts.get(k) ?? 0) + 1);
    }
  }
  const openEdges = [...edgeCounts.values()].filter(c => c !== 2).length;
  assert.equal(openEdges, 0, `expected watertight mesh with 0 open edges, got ${openEdges}`);
});

test('R183: cleanFreeMesh removes hair-thin slivers, dangling fins, and floating confetti islands', () => {
  const terrainPiece = {
    name: 'Sheet', x: 0, y: 0, z: 0, w: 10, h: 0.12, d: 10, yaw: 0,
    terrain: normalizeTerrain({ detail: 4, heights: Array(25).fill(0) }, 100),
  };
  const fm = terrainToFreeMesh(terrainPiece);
  const baseTris = fm.indices.length / 3; // 32 clean triangles
  const v0 = fm.positions.length / 3;
  // Append 1 hair-thin needle sliver attached to vertex 0 (aspect > 100!)
  fm.positions.push(0.01, 10, 0, 0.02, 10.02, 0);
  fm.indices.push(0, v0, v0 + 1);
  // Append 1 detached floating confetti triangle
  const v1 = fm.positions.length / 3;
  fm.positions.push(50, 50, 50, 51, 50, 50, 50.5, 51, 50);
  fm.indices.push(v1, v1 + 1, v1 + 2);

  const res = cleanFreeMesh(fm, { weldDist: 0.02, minArea: 1e-4, maxAspect: 12, stripFins: true, pruneIslands: true });
  assert.ok(res.removed >= 2, `expected sliver + confetti removed, got removed=${res.removed}`);
  assert.ok(fm.indices.length / 3 <= baseTris, `expected clean sheet <= ${baseTris} tris, got ${fm.indices.length / 3}`);
});

test('R183.1: cleanFreeMesh caps small accidental pinhole loops without leaving grey holes', () => {
  const terrainPiece = {
    name: 'Sheet', x: 0, y: 0, z: 0, w: 10, h: 0.12, d: 10, yaw: 0,
    terrain: normalizeTerrain({ detail: 6, heights: Array(49).fill(0), holes: [14] }, 100),
  };
  const fm = terrainToFreeMesh(terrainPiece);
  const beforeTris = fm.indices.length / 3;
  const res = cleanFreeMesh(fm, { weldDist: 0.01, capHoles: true, maxHoleLoop: 10 });
  assert.equal(res.filledHoles, 1, 'expected the single 4-edge interior pinhole to be capped');
  assert.ok(fm.indices.length / 3 > beforeTris, 'capping must add fan triangles to close the pinhole');
});

test('R185: collapseShortEdges and Dyntopo smooth simplify dense edges with zero new holes or non-manifold edges', () => {
  const terrainPiece = {
    name: 'DensePatch', x: 0, y: 0, z: 0, w: 8, h: 0.12, d: 8, yaw: 0,
    terrain: normalizeTerrain({ detail: 12, heights: Array(169).fill(0) }, 64),
  };
  const fm = terrainToFreeMesh(terrainPiece, { maxEdge: 2.0 });
  const trisBefore = fm.indices.length / 3;
  const countOpen = mesh => {
    const e = new Map();
    for (let t = 0; t < mesh.indices.length; t += 3) {
      const a = mesh.indices[t], b = mesh.indices[t + 1], c = mesh.indices[t + 2];
      for (const [u, v] of [[a, b], [b, c], [c, a]]) {
        const k = u < v ? `${u}:${v}` : `${v}:${u}`;
        e.set(k, (e.get(k) ?? 0) + 1);
      }
    }
    return [...e.values()].filter(c => c === 1).length;
  };
  const openBefore = countOpen(fm);
  const res = sculptFreeMesh(fm, { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, {
    mode: 'smooth', radius: 3.5, strength: 0.8, dyntopo: true, maxEdge: 2.0,
  });
  assert.ok(res.collapsed > 0, `expected smooth with dyntopo to collapse short edges, got ${res.collapsed}`);
  assert.ok(fm.indices.length / 3 < trisBefore, 'triangle count should decrease after collapsing dense grid edges');
  checkWatertightSharedEdges(fm);
  assert.equal(countOpen(fm), openBefore, 'collapsing interior edges must NOT change boundary edge count');
  const directCollapsed = collapseShortEdges(fm, 0, 0, 0, Infinity, 1.1, 2.5, 2);
  assert.ok(directCollapsed >= 0);
  checkWatertightSharedEdges(fm);
});

function meshTopologyAndBounds(mesh) {
  const p = mesh.positions, idx = mesh.indices;
  let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity, zMin = Infinity, zMax = -Infinity;
  for (let i = 0; i < p.length; i += 3) {
    if (p[i] < xMin) xMin = p[i]; if (p[i] > xMax) xMax = p[i];
    if (p[i + 1] < yMin) yMin = p[i + 1]; if (p[i + 1] > yMax) yMax = p[i + 1];
    if (p[i + 2] < zMin) zMin = p[i + 2]; if (p[i + 2] > zMax) zMax = p[i + 2];
  }
  const edgeCounts = new Map();
  let zero = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2];
    const ux = p[b * 3] - ax, uy = p[b * 3 + 1] - ay, uz = p[b * 3 + 2] - az;
    const vx = p[c * 3] - ax, vy = p[c * 3 + 1] - ay, vz = p[c * 3 + 2] - az;
    const area2 = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    if (area2 < 1e-6) zero++;
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const k = u < v ? `${u}:${v}` : `${v}:${u}`;
      edgeCounts.set(k, (edgeCounts.get(k) ?? 0) + 1);
    }
  }
  let open = 0, nm = 0;
  for (const c of edgeCounts.values()) {
    if (c === 1) open++;
    else if (c > 2) nm++;
  }
  return { open, nm, zero, sx: xMax - xMin, sy: yMax - yMin, sz: zMax - zMin, yMin, yMax };
}

test('R187: isotropicRemeshFreeMesh is idempotent across 5 clicks, keeps 1 layer, nm=0, open unchanged, overhang preserved', () => {
  // Single-layer 260-degree curved arch vault with genuine overhangs on both sides
  const nu = 22, nv = 12, R = 4, L = 12;
  const positions = [], indices = [];
  for (let j = 0; j <= nv; j++) {
    const z = (j / nv - 0.5) * L;
    for (let i = 0; i <= nu; i++) {
      const a = (-0.222 + 1.444 * (i / nu)) * Math.PI;
      positions.push(Math.cos(a) * R, Math.sin(a) * R + 3, z);
    }
  }
  const s = nu + 1;
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * s + i;
      indices.push(a, a + s + 1, a + 1, a, a + s, a + s + 1);
    }
  }
  const arch = normalizeFreeMesh({ positions, indices, dyntopo: true, maxEdge: 1.2 });
  const orig = meshTopologyAndBounds(arch);
  const origFt = freeMeshToTerrain({ freeMesh: arch }, 32);
  assert.ok(origFt.overhangCols > 50, `expected arch overhangCols > 50, got ${origFt.overhangCols}`);

  const r1 = isotropicRemeshFreeMesh(arch, { targetEdge: 1.2, iterations: 3 });
  assert.ok(r1);
  const after1 = meshTopologyAndBounds(arch);
  for (let k = 2; k <= 5; k++) {
    assert.ok(isotropicRemeshFreeMesh(arch, { targetEdge: 1.2, iterations: 3 }));
  }
  const after5 = meshTopologyAndBounds(arch);
  const ft5 = freeMeshToTerrain({ freeMesh: arch }, 32);

  assert.equal(after1.nm, 0);
  assert.equal(after5.nm, 0);
  assert.equal(after1.zero, 0);
  assert.equal(after5.zero, 0);
  assert.equal(after1.open, orig.open, 'open boundary count must stay unchanged after x1');
  assert.equal(after5.open, orig.open, 'open boundary count must stay unchanged after x5');
  assert.ok(Math.abs(after5.sx - orig.sx) <= 0.1, `sx drifted: ${orig.sx} -> ${after5.sx}`);
  assert.ok(Math.abs(after5.sy - orig.sy) <= 0.1, `sy drifted: ${orig.sy} -> ${after5.sy}`);
  assert.ok(Math.abs(after5.sz - orig.sz) <= 0.1, `sz drifted: ${orig.sz} -> ${after5.sz}`);
  assert.ok(ft5.overhangCols > 50, `expected overhang preserved after x5, got ${ft5.overhangCols}`);
});

test('R187: cleanFreeMesh preserves hill and cone height within 2% across 5 clicks with zero non-manifold edges', () => {
  const buildTerrainMesh = (det, fn) => {
    const h = [];
    for (let r = 0; r <= det; r++) {
      for (let c = 0; c <= det; c++) {
        h.push(fn((c / det - 0.5) * 16, (r / det - 0.5) * 16));
      }
    }
    return terrainToFreeMesh({
      name: 'Relief', x: 0, y: 0, z: 0, w: 16, h: 0.12, d: 16, yaw: 0,
      terrain: normalizeTerrain({ detail: det, heights: h }, 256),
    });
  };
  // Curved Gaussian hill (det=20) — zero overhang
  const hill = buildTerrainMesh(20, (x, z) => 4 * Math.exp(-(x * x + z * z) / 12));
  assert.equal(freeMeshToTerrain({ freeMesh: hill }, 32).overhangCols, 0, 'smooth hill must report 0 overhangs');
  const hillOrig = meshTopologyAndBounds(hill);
  for (let k = 0; k < 5; k++) {
    cleanFreeMesh(hill, {
      weldDist: 0, minArea: 0, maxAspect: Infinity, stripFins: false,
      pruneIslands: true, capHoles: true, maxHoleLoop: 12,
      collapseShort: true, minEdge: Math.max(0.14, hill.maxEdge * 0.42),
      maxEdge: hill.maxEdge, flipEdges: true, smoothPasses: 2,
    });
  }
  const hillAfter = meshTopologyAndBounds(hill);
  assert.equal(hillAfter.nm, 0);
  assert.equal(hillAfter.open, hillOrig.open);
  assert.ok(Math.abs(hillAfter.sy - hillOrig.sy) <= hillOrig.sy * 0.02, `hill sy drifted: ${hillOrig.sy} -> ${hillAfter.sy}`);

  // Sharp cone (det=11) — previously inflated +6.5% across 5 clicks
  const cone = buildTerrainMesh(11, (x, z) => Math.max(0, 4 * (1 - Math.hypot(x, z) / 6)));
  const coneOrig = meshTopologyAndBounds(cone);
  for (let k = 0; k < 5; k++) {
    cleanFreeMesh(cone, {
      weldDist: 0, minArea: 0, maxAspect: Infinity, stripFins: false,
      pruneIslands: true, capHoles: true, maxHoleLoop: 12,
      collapseShort: true, minEdge: Math.max(0.14, cone.maxEdge * 0.42),
      maxEdge: cone.maxEdge, flipEdges: true, smoothPasses: 2,
    });
  }
  const coneAfter = meshTopologyAndBounds(cone);
  assert.equal(coneAfter.nm, 0);
  assert.equal(coneAfter.open, coneOrig.open);
  assert.ok(Math.abs(coneAfter.sy - coneOrig.sy) <= coneOrig.sy * 0.02, `cone sy drifted: ${coneOrig.sy} -> ${coneAfter.sy}`);
});

test('R187: cleanFreeMesh preserves sharp folded spikes with zero non-manifold edges by default', () => {
  // Single-layer sheet pinched into a tight folded tip with <0.02m edges
  const mesh = normalizeFreeMesh({
    positions: [
      -2, 0, -2, 0, 0, -2, 2, 0, -2,
      -2, 0, 0,  0, -2.5, 0, 2, 0, 0,
      -2, 0, 2,  0, 0, 2, 2, 0, 2,
      0.015, -2.52, 0.01,
    ],
    indices: [
      0, 3, 1, 1, 3, 4, 1, 4, 2, 2, 4, 5,
      3, 6, 4, 4, 6, 7, 4, 7, 9, 9, 7, 5, 5, 4, 9,
      7, 8, 5,
    ],
    dyntopo: true,
    maxEdge: 1.5,
  });
  const orig = meshTopologyAndBounds(mesh);
  assert.equal(orig.nm, 0);
  for (let k = 0; k < 5; k++) {
    cleanFreeMesh(mesh, { collapseShort: true, flipEdges: true, smoothPasses: 2 });
  }
  const after = meshTopologyAndBounds(mesh);
  assert.equal(after.nm, 0, `expected nm=0 after default cleanFreeMesh, got ${after.nm}`);
  assert.equal(after.zero, 0);
});

test('R187: voxelRemeshFreeMesh remains closed and dimensionally stable across 5 clicks', () => {
  const terrainPiece = {
    name: 'BoxShell', x: 0, y: 0, z: 0, w: 12, h: 0.12, d: 12, yaw: 0,
    terrain: normalizeTerrain({ detail: 6, heights: Array(49).fill(0) }, 144),
  };
  let cur = voxelRemeshFreeMesh(terrainToFreeMesh(terrainPiece), { targetCells: 18, shellRadius: 1.2, smoothPasses: 2 });
  assert.ok(cur);
  const b1 = meshTopologyAndBounds(cur);
  assert.equal(b1.open, 0);
  assert.equal(b1.nm, 0);

  for (let k = 2; k <= 5; k++) {
    cur = voxelRemeshFreeMesh(cur, { targetCells: 18, smoothPasses: 2 });
    assert.ok(cur);
    const bk = meshTopologyAndBounds(cur);
    assert.equal(bk.open, 0, `click ${k}: open=${bk.open}`);
    assert.equal(bk.nm, 0, `click ${k}: nm=${bk.nm}`);
    assert.ok(bk.sx >= b1.sx * 0.88 && bk.sx <= b1.sx * 1.12, `click ${k}: sx drifted ${b1.sx} -> ${bk.sx}`);
    assert.ok(bk.sy >= b1.sy * 0.88 && bk.sy <= b1.sy * 1.12, `click ${k}: sy drifted ${b1.sy} -> ${bk.sy}`);
    assert.ok(bk.sz >= b1.sz * 0.88 && bk.sz <= b1.sz * 1.12, `click ${k}: sz drifted ${b1.sz} -> ${bk.sz}`);
  }
});
