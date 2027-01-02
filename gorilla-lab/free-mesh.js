import * as T from 'three';
import { terrainGeometry } from './terrain-edit.js';
import { sculptThicknessGuard } from './sculpt-thickness.js';

export const FREE_MESH_LIMITS = Object.freeze({
  maxVertices: 24_000,
  maxTriangles: 48_000,
  minEdge: 0.25,
  maxEdge: 12,
});

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const round3 = v => Math.round(v * 1000) / 1000;

export function normalizeFreeMesh(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const posIn = raw.positions;
  const idxIn = raw.indices;
  if (!Array.isArray(posIn) && !(posIn instanceof Float32Array)) return null;
  if (!Array.isArray(idxIn) && !(idxIn instanceof Uint32Array) && !(idxIn instanceof Uint16Array)) return null;
  if (posIn.length < 9 || posIn.length % 3 !== 0 || posIn.length / 3 > FREE_MESH_LIMITS.maxVertices) return null;
  if (idxIn.length < 3 || idxIn.length % 3 !== 0 || idxIn.length / 3 > FREE_MESH_LIMITS.maxTriangles) return null;

  const vCount = posIn.length / 3;
  const positions = new Array(posIn.length);
  for (let i = 0; i < posIn.length; i++) {
    const val = posIn[i];
    if (typeof val !== 'number' || !Number.isFinite(val)) return null;
    positions[i] = round3(val);
  }
  const indices = [];
  for (let i = 0; i < idxIn.length; i += 3) {
    const a = idxIn[i] | 0, b = idxIn[i + 1] | 0, c = idxIn[i + 2] | 0;
    if (a < 0 || a >= vCount || b < 0 || b >= vCount || c < 0 || c >= vCount) return null;
    if (a === b || b === c || a === c) continue;
    indices.push(a, b, c);
  }
  if (!indices.length) return null;
  const dyntopo = raw.dyntopo !== false;
  const maxEdge = typeof raw.maxEdge === 'number' && Number.isFinite(raw.maxEdge)
    ? clamp(raw.maxEdge, FREE_MESH_LIMITS.minEdge, FREE_MESH_LIMITS.maxEdge)
    : 1.5;
  return { positions, indices, dyntopo, maxEdge };
}

function compactMesh(positions, indices) {
  const vCount = positions.length / 3;
  const remap = new Int32Array(vCount).fill(-1);
  const outPos = [];
  const outIdx = new Array(indices.length);
  let next = 0;
  for (let i = 0; i < indices.length; i++) {
    const old = indices[i];
    let mapped = remap[old];
    if (mapped === -1) {
      mapped = next++;
      remap[old] = mapped;
      outPos.push(positions[old * 3], positions[old * 3 + 1], positions[old * 3 + 2]);
    }
    outIdx[i] = mapped;
  }
  return { positions: outPos, indices: outIdx };
}

/**
 * Removes tiny detached triangle confetti islands left after wall breakthrough
 * or hole carving (keeps the largest connected component and any island >= 5%).
 */
function pruneSmallIslands(positions, indices) {
  const triCount = indices.length / 3;
  if (triCount <= 8) return { positions, indices, pruned: 0 };
  const vCount = positions.length / 3;
  // Build vertex -> triangle adjacency
  const vTris = Array.from({ length: vCount }, () => []);
  for (let t = 0; t < triCount; t++) {
    vTris[indices[t * 3]].push(t);
    vTris[indices[t * 3 + 1]].push(t);
    vTris[indices[t * 3 + 2]].push(t);
  }
  const compId = new Int32Array(triCount).fill(-1);
  const compSizes = [];
  const queue = [];
  for (let t = 0; t < triCount; t++) {
    if (compId[t] !== -1) continue;
    const id = compSizes.length;
    let size = 0;
    compId[t] = id;
    queue.length = 0;
    queue.push(t);
    for (let head = 0; head < queue.length; head++) {
      const cur = queue[head];
      size++;
      for (let k = 0; k < 3; k++) {
        const list = vTris[indices[cur * 3 + k]];
        for (let j = 0; j < list.length; j++) {
          const nb = list[j];
          if (compId[nb] === -1) {
            compId[nb] = id;
            queue.push(nb);
          }
        }
      }
    }
    compSizes.push(size);
  }
  if (compSizes.length <= 1) return { positions, indices, pruned: 0 };
  let maxSize = 0;
  for (let i = 0; i < compSizes.length; i++) if (compSizes[i] > maxSize) maxSize = compSizes[i];
  const minKeep = Math.max(4, Math.floor(maxSize * 0.05));
  const kept = [];
  let pruned = 0;
  for (let t = 0; t < triCount; t++) {
    const cid = compId[t];
    if (compSizes[cid] >= minKeep) {
      kept.push(indices[t * 3], indices[t * 3 + 1], indices[t * 3 + 2]);
    } else {
      pruned++;
    }
  }
  if (!pruned || !kept.length) return { positions, indices, pruned: 0 };
  const compacted = compactMesh(positions, kept);
  return { ...compacted, pruned };
}

export function terrainToFreeMesh(piece, { maxEdge } = {}) {
  if (!piece?.terrain) return null;
  const geo = terrainGeometry(piece);
  const posAttr = geo.attributes.position;
  const idxAttr = geo.index;
  const rawPos = new Array(posAttr.count * 3);
  for (let i = 0; i < posAttr.count; i++) {
    rawPos[i * 3] = posAttr.getX(i);
    rawPos[i * 3 + 1] = posAttr.getY(i);
    rawPos[i * 3 + 2] = posAttr.getZ(i);
  }
  const rawIdx = Array.from(idxAttr.array);
  geo.dispose();
  const { positions, indices } = compactMesh(rawPos, rawIdx);
  const cellSpan = Math.max(piece.w || 1, piece.d || 1) / Math.max(1, piece.terrain.detail || 16);
  const suggestedEdge = Number.isFinite(maxEdge)
    ? clamp(maxEdge, FREE_MESH_LIMITS.minEdge, FREE_MESH_LIMITS.maxEdge)
    : clamp(round3(Math.min(2.2, Math.max(0.8, cellSpan * 0.85))), FREE_MESH_LIMITS.minEdge, FREE_MESH_LIMITS.maxEdge);
  return normalizeFreeMesh({ positions, indices, dyntopo: true, maxEdge: suggestedEdge });
}

function triangleMetrics(pos, a, b, c) {
  const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
  const bx = pos[b * 3], by = pos[b * 3 + 1], bz = pos[b * 3 + 2];
  const cx = pos[c * 3], cy = pos[c * 3 + 1], cz = pos[c * 3 + 2];
  const ab = Math.hypot(bx - ax, by - ay, bz - az);
  const bc = Math.hypot(cx - bx, cy - by, cz - bz);
  const cal = Math.hypot(ax - cx, ay - cy, az - cz);
  const ux = bx - ax, uy = by - ay, uz = bz - az;
  const vx = cx - ax, vy = cy - ay, vz = cz - az;
  const area2 = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  const longest = Math.max(ab, bc, cal);
  const altitude = longest > 1e-8 ? area2 / longest : 0;
  const aspect = altitude > 1e-8 ? longest / altitude : Infinity;
  return { area: area2 * 0.5, longest, aspect };
}

/**
 * Detects closed boundary edge loops and caps small accidental pinholes
 * (3..maxLoop edges) with a clean centroid triangle fan.
 * Optionally filters loops whose centroid is within maxDist of a target center.
 */
export function fillSmallHoles(positions, indices, { maxLoop = 12, center = null, maxDist = Infinity } = {}) {
  const triCount = indices.length / 3;
  if (triCount < 3) return { positions, indices, filled: 0 };
  const dirEdges = new Map(); // "u:v" -> [u,v]
  const undirected = new Map();
  for (let t = 0; t < triCount; t++) {
    const a = indices[t * 3], b = indices[t * 3 + 1], c = indices[t * 3 + 2];
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const uk = u < v ? `${u}:${v}` : `${v}:${u}`;
      undirected.set(uk, (undirected.get(uk) ?? 0) + 1);
      dirEdges.set(uk, [u, v]);
    }
  }
  // Collect directed boundary edges (reversed so new triangles match surrounding winding)
  const nextMap = new Map();
  for (const [uk, count] of undirected) {
    if (count !== 1) continue;
    const [u, v] = dirEdges.get(uk);
    // Reverse edge v -> u to match existing winding
    let list = nextMap.get(v);
    if (!list) { list = []; nextMap.set(v, list); }
    list.push(u);
  }
  if (!nextMap.size) return { positions, indices, filled: 0 };

  const outPos = positions.slice();
  const outIdx = indices.slice();
  const used = new Set();
  const maxDistSq = Number.isFinite(maxDist) ? maxDist * maxDist : Infinity;
  let filled = 0;

  for (const [start, outs] of nextMap) {
    for (const firstNext of outs) {
      const startKey = `${start}:${firstNext}`;
      if (used.has(startKey)) continue;
      const loop = [start];
      used.add(startKey);
      let prev = start, cur = firstNext;
      let closed = false;
      for (let step = 0; step <= maxLoop + 1; step++) {
        if (cur === start) { closed = true; break; }
        loop.push(cur);
        const cands = nextMap.get(cur);
        if (!cands || !cands.length) break;
        const pick = cands.find(n => !used.has(`${cur}:${n}`) && n !== prev) ?? cands.find(n => !used.has(`${cur}:${n}`));
        if (pick === undefined) break;
        used.add(`${cur}:${pick}`);
        prev = cur;
        cur = pick;
      }
      if (!closed || loop.length < 3 || loop.length > maxLoop) continue;
      let cx = 0, cy = 0, cz = 0;
      for (let i = 0; i < loop.length; i++) {
        const vi = loop[i] * 3;
        cx += outPos[vi]; cy += outPos[vi + 1]; cz += outPos[vi + 2];
      }
      cx /= loop.length; cy /= loop.length; cz /= loop.length;
      if (center && (cx - center.x) ** 2 + (cy - center.y) ** 2 + (cz - center.z) ** 2 > maxDistSq) continue;
      if (loop.length === 3) {
        outIdx.push(loop[0], loop[1], loop[2]);
      } else {
        const mid = outPos.length / 3;
        outPos.push(round3(cx), round3(cy), round3(cz));
        for (let i = 0; i < loop.length; i++) {
          outIdx.push(loop[i], loop[(i + 1) % loop.length], mid);
        }
      }
      filled++;
    }
  }
  return { positions: outPos, indices: outIdx, filled };
}

/**
 * Global free-mesh topology cleanup:
 * 1) welds near-coincident vertices,
 * 2) drops degenerate / hair-thin needle sliver triangles,
 * 3) strips dangling 1-triangle stray fins attached by a single vertex/edge,
 * 4) prunes detached tiny confetti islands (< 5% of main component),
 * 5) caps small accidental pinhole loops so walls stay solid without holes.
 */
export function cleanFreeMesh(mesh, {
  weldDist = 0,
  minArea = 1e-4,
  maxAspect = 28,
  stripFins = true,
  pruneIslands = true,
  capHoles = true,
  maxHoleLoop = 10,
  collapseShort = false,
  minEdge = 0,
  maxEdge = 1.5,
  flipEdges = false,
  smoothPasses = 0,
} = {}) {
  if (!mesh?.positions?.length || !mesh?.indices?.length) return { removed: 0, welded: 0, collapsed: 0, flipped: 0 };
  const origTris = mesh.indices.length / 3;
  let pos = mesh.positions.slice();
  let idx = mesh.indices.slice();
  let welded = 0;

  // 1) Spatial hash vertex weld
  if (weldDist > 0) {
    const inv = 1 / weldDist;
    const grid = new Map();
    const vCount = pos.length / 3;
    const remap = new Int32Array(vCount);
    const wPos = [];
    for (let v = 0; v < vCount; v++) {
      const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
      const ix = Math.floor(x * inv), iy = Math.floor(y * inv), iz = Math.floor(z * inv);
      let match = -1;
      outer: for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dz = -1; dz <= 1; dz++) {
            const list = grid.get(`${ix + dx},${iy + dy},${iz + dz}`);
            if (!list) continue;
            for (let j = 0; j < list.length; j++) {
              const cand = list[j];
              if (
                Math.hypot(x - wPos[cand * 3], y - wPos[cand * 3 + 1], z - wPos[cand * 3 + 2]) <= weldDist
              ) {
                match = cand;
                break outer;
              }
            }
          }
        }
      }
      if (match !== -1) {
        remap[v] = match;
        welded++;
      } else {
        const nid = wPos.length / 3;
        wPos.push(x, y, z);
        remap[v] = nid;
        const k = `${ix},${iy},${iz}`;
        let list = grid.get(k);
        if (!list) { list = []; grid.set(k, list); }
        list.push(nid);
      }
    }
    if (welded > 0) {
      const nextIdx = [];
      for (let i = 0; i < idx.length; i += 3) {
        const a = remap[idx[i]], b = remap[idx[i + 1]], c = remap[idx[i + 2]];
        if (a !== b && b !== c && a !== c) nextIdx.push(a, b, c);
      }
      pos = wPos;
      idx = nextIdx;
    }
  }

  // 2) Drop degenerate & extreme hair-thin needle sliver triangles
  {
    const kept = [];
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i], b = idx[i + 1], c = idx[i + 2];
      if (a === b || b === c || a === c) continue;
      const { area, aspect } = triangleMetrics(pos, a, b, c);
      if (area < minArea || aspect > maxAspect) continue;
      kept.push(a, b, c);
    }
    if (kept.length >= 3) idx = kept;
  }

  // 3) Iteratively strip dangling fin triangles (2 or 3 open/boundary edges) sticking out
  if (stripFins && idx.length >= 24) {
    for (let pass = 0; pass < 3; pass++) {
      const edgeCounts = new Map();
      const triCount = idx.length / 3;
      for (let t = 0; t < triCount; t++) {
        const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
        for (const [u, v] of [[a, b], [b, c], [c, a]]) {
          const k = u < v ? `${u}:${v}` : `${v}:${u}`;
          edgeCounts.set(k, (edgeCounts.get(k) ?? 0) + 1);
        }
      }
      const kept = [];
      let dropped = 0;
      for (let t = 0; t < triCount; t++) {
        const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
        let openEdges = 0;
        for (const [u, v] of [[a, b], [b, c], [c, a]]) {
          const k = u < v ? `${u}:${v}` : `${v}:${u}`;
          if ((edgeCounts.get(k) ?? 0) === 1) openEdges++;
        }
        // Keep normal border corners (compact triangles); strip dangling needles/ears/ribbons
        if (openEdges === 3 || (openEdges >= 2 && triangleMetrics(pos, a, b, c).aspect > 4)) {
          dropped++;
          continue;
        }
        kept.push(a, b, c);
      }
      if (!dropped || kept.length < 12) break;
      idx = kept;
    }
  }

  // 4) Compact & prune disconnected confetti islands
  let out = compactMesh(pos, idx);
  if (pruneIslands) {
    out = pruneSmallIslands(out.positions, out.indices);
  }
  // 5) Cap small accidental pinhole loops so curved walls never keep tiny grey holes
  let filledHoles = 0;
  if (capHoles && maxHoleLoop >= 3) {
    const capped = fillSmallHoles(out.positions, out.indices, { maxLoop: maxHoleLoop });
    out = { positions: capped.positions, indices: capped.indices };
    filledHoles = capped.filled;
  }
  mesh.positions = out.positions;
  mesh.indices = out.indices;

  let collapsed = 0;
  let flipped = 0;
  if (collapseShort) {
    const targetMin = minEdge > 0 ? minEdge : Math.max(0.14, (mesh.maxEdge ?? maxEdge) * 0.42);
    collapsed = collapseShortEdges(mesh, 0, 0, 0, Infinity, targetMin, mesh.maxEdge ?? maxEdge, 4);
  }
  if (flipEdges) {
    flipped = flipBadEdges(mesh, 0, 0, 0, Infinity, 3);
  }
  if (smoothPasses > 0 && mesh.positions.length >= 9 && mesh.indices.length >= 9) {
    // Use tangential smoothing (slides vertices along the surface plane) so cleanup
    // regularizes triangles WITHOUT shrinking bumps or walls.
    tangentialSmoothRange(mesh.positions, mesh.indices, 0, 0, 0, Infinity, 0.4, smoothPasses);
    if (collapseShort) {
      const targetMin = minEdge > 0 ? minEdge : Math.max(0.14, (mesh.maxEdge ?? maxEdge) * 0.38);
      collapsed += collapseShortEdges(mesh, 0, 0, 0, Infinity, targetMin, mesh.maxEdge ?? maxEdge, 2);
    }
    if (flipEdges) {
      flipped += flipBadEdges(mesh, 0, 0, 0, Infinity, 2);
    }
  }
  return {
    removed: Math.max(0, origTris - mesh.indices.length / 3),
    welded,
    collapsed,
    flipped,
    filledHoles,
    vertices: mesh.positions.length / 3,
    triangles: mesh.indices.length / 3,
  };
}

/**
 * Finds vertices whose local normal faces strongly AGAINST a nearby non-adjacent vertex
 * (< minDist apart), indicating two opposite walls merged/crossed through each other.
 */
function findPinchedTriangles(pos, idx, vNormals, center, radius, minDist) {
  const vCount = pos.length / 3;
  const rSq = (radius + minDist) ** 2;
  const inv = 1 / Math.max(0.05, minDist);
  const grid = new Map();
  const inZone = [];
  for (let v = 0; v < vCount; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    if ((x - center.x) ** 2 + (y - center.y) ** 2 + (z - center.z) ** 2 > rSq) continue;
    inZone.push(v);
    const k = `${Math.floor(x * inv)},${Math.floor(y * inv)},${Math.floor(z * inv)}`;
    let list = grid.get(k);
    if (!list) { list = []; grid.set(k, list); }
    list.push(v);
  }
  if (inZone.length < 2) return null;

  // Build quick adjacency so neighboring vertices on the same sheet aren't flagged
  const neighbors = new Map();
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2];
    for (const [u, w] of [[a, b], [b, c], [c, a], [b, a], [c, b], [a, c]]) {
      let s = neighbors.get(u);
      if (!s) { s = new Set(); neighbors.set(u, s); }
      s.add(w);
    }
  }

  const pinchedVerts = new Set();
  const minDistSq = minDist * minDist;
  for (let i = 0; i < inZone.length; i++) {
    const v = inZone[i];
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    const nx = vNormals[v * 3], ny = vNormals[v * 3 + 1], nz = vNormals[v * 3 + 2];
    const ix = Math.floor(x * inv), iy = Math.floor(y * inv), iz = Math.floor(z * inv);
    const nSet = neighbors.get(v);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const list = grid.get(`${ix + dx},${iy + dy},${iz + dz}`);
          if (!list) continue;
          for (let j = 0; j < list.length; j++) {
            const u = list[j];
            if (u <= v) continue;
            if (nSet?.has(u)) continue;
            const dSq = (pos[u * 3] - x) ** 2 + (pos[u * 3 + 1] - y) ** 2 + (pos[u * 3 + 2] - z) ** 2;
            if (dSq > minDistSq) continue;
            // Opposing normals => two walls colliding/overlapping!
            const dot = nx * vNormals[u * 3] + ny * vNormals[u * 3 + 1] + nz * vNormals[u * 3 + 2];
            if (dot < -0.2) {
              pinchedVerts.add(v);
              pinchedVerts.add(u);
            }
          }
        }
      }
    }
  }
  return pinchedVerts.size ? pinchedVerts : null;
}

export function freeMeshToTerrain(piece, detail = 32) {
  const fm = piece?.freeMesh;
  if (!fm?.positions?.length || !fm?.indices?.length) return null;
  const pos = fm.positions, idx = fm.indices;
  let xMin = Infinity, xMax = -Infinity, zMin = Infinity, zMax = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], z = pos[i + 2];
    if (x < xMin) xMin = x; if (x > xMax) xMax = x;
    if (z < zMin) zMin = z; if (z > zMax) zMax = z;
  }
  const w = Math.max(1, xMax - xMin);
  const d = Math.max(1, zMax - zMin);
  const cx = (xMin + xMax) * 0.5;
  const cz = (zMin + zMax) * 0.5;
  const det = clamp(Math.round(detail), 8, 64);
  const stride = det + 1;
  const heights = new Float64Array(stride * stride).fill(-Infinity);
  const minHeights = new Float64Array(stride * stride).fill(Infinity);
  const covered = new Uint8Array(stride * stride);
  const coreCovered = new Uint8Array(stride * stride);

  // Sample highest & lowest triangle Y at each grid column (barycentric XZ projection).
  // A heightfield stores only 1 Y per (x,z), so any column where strictly interior
  // triangles span > 0.35m vertically is a genuine overhang/tunnel.
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ax = pos[a], ay = pos[a + 1], az = pos[a + 2];
    const bx = pos[b], by = pos[b + 1], bz = pos[b + 2];
    const ccx = pos[c], cy = pos[c + 1], ccz = pos[c + 2];
    const c0 = Math.max(0, Math.floor(((Math.min(ax, bx, ccx) - xMin) / w) * det));
    const c1 = Math.min(det, Math.ceil(((Math.max(ax, bx, ccx) - xMin) / w) * det));
    const r0 = Math.max(0, Math.floor(((Math.min(az, bz, ccz) - zMin) / d) * det));
    const r1 = Math.min(det, Math.ceil(((Math.max(az, bz, ccz) - zMin) / d) * det));
    const denom = (bz - ccz) * (ax - ccx) + (ccx - bx) * (az - ccz);
    if (Math.abs(denom) < 1e-8) continue;
    for (let r = r0; r <= r1; r++) {
      const gz = zMin + (r / det) * d;
      for (let col = c0; col <= c1; col++) {
        const gx = xMin + (col / det) * w;
        const u = ((bz - ccz) * (gx - ccx) + (ccx - bx) * (gz - ccz)) / denom;
        const v = ((ccz - az) * (gx - ccx) + (ax - ccx) * (gz - ccz)) / denom;
        const wt = 1 - u - v;
        if (u < -0.02 || v < -0.02 || wt < -0.02) continue;
        const y = u * ay + v * by + wt * cy;
        const gi = r * stride + col;
        if (y > heights[gi]) { heights[gi] = y; covered[gi] = 1; }
        if (u >= -0.005 && v >= -0.005 && wt >= -0.005) {
          if (y < minHeights[gi]) { minHeights[gi] = y; coreCovered[gi] = 1; }
        }
      }
    }
  }
  let overhangCols = 0;
  for (let i = 0; i < heights.length; i++) {
    if (coreCovered[i] && heights[i] - minHeights[i] > 0.35) overhangCols++;
  }
  const outHeights = new Array(stride * stride);
  for (let i = 0; i < outHeights.length; i++) outHeights[i] = covered[i] ? round3(heights[i]) : 0;

  // Detect completely uncovered cells as holes
  const holes = [];
  for (let r = 0; r < det; r++) {
    for (let col = 0; col < det; col++) {
      const i0 = r * stride + col;
      if (!covered[i0] && !covered[i0 + 1] && !covered[i0 + stride] && !covered[i0 + stride + 1]) {
        holes.push(r * det + col);
      }
    }
  }
  return {
    w: round3(w),
    d: round3(d),
    dx: round3(cx),
    dz: round3(cz),
    overhangCols,
    terrain: {
      detail: det,
      seed: 1,
      amplitude: 0,
      frequency: 0.1,
      octaves: 1,
      roughness: 0.4,
      ridge: 0,
      edgeFade: 0,
      projection: 'triplanar',
      heights: outHeights,
      ...(holes.length ? { holes } : {}),
    },
  };
}

export function freeMeshGeometry(freeMesh) {
  const geo = new T.BufferGeometry();
  const pos = freeMesh.positions instanceof Float32Array
    ? freeMesh.positions
    : new Float32Array(freeMesh.positions);
  const vCount = pos.length / 3;
  const idx = vCount > 65535
    ? new Uint32Array(freeMesh.indices)
    : new Uint16Array(freeMesh.indices);
  geo.setAttribute('position', new T.BufferAttribute(pos, 3));
  geo.setIndex(new T.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  // Clean cube-projected meter-scaled UVs as baseline (triplanar shader overrides seamlessly).
  const nrm = geo.attributes.normal;
  const uv = new Float32Array(vCount * 2);
  const scale = 0.25;
  for (let i = 0; i < vCount; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const ax = Math.abs(nrm.getX(i)), ay = Math.abs(nrm.getY(i)), az = Math.abs(nrm.getZ(i));
    if (ay >= ax && ay >= az) {
      uv[i * 2] = x * scale; uv[i * 2 + 1] = -z * scale;
    } else if (ax >= az) {
      uv[i * 2] = z * scale; uv[i * 2 + 1] = y * scale;
    } else {
      uv[i * 2] = x * scale; uv[i * 2 + 1] = y * scale;
    }
  }
  geo.setAttribute('uv', new T.BufferAttribute(uv, 2));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

export function applyFreeMeshTriplanar(material, piece) {
  if (!material) return;
  const prevCompile = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey?.() ?? '';
  const angle = T.MathUtils.degToRad(piece.uvRotation ?? 0);
  const repeat = 1 / Math.max(0.05, piece.uvScale ?? 1) * 0.35;
  material.onBeforeCompile = function (shader, renderer) {
    Object.assign(shader.uniforms, {
      fmRepeat: { value: repeat },
      fmUvBasis: { value: new T.Vector2(Math.cos(angle), Math.sin(angle)) },
      fmUvOffset: { value: new T.Vector2(piece.uvOffsetX ?? 0, piece.uvOffsetY ?? 0) },
    });
    const varyings = 'varying vec3 fmPoint; varying vec3 fmNormal; varying vec3 fmAxisX; varying vec3 fmAxisY; varying vec3 fmAxisZ;\n';
    shader.vertexShader = varyings + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nfmPoint=position; fmNormal=normal; fmAxisX=normalMatrix[0]; fmAxisY=normalMatrix[1]; fmAxisZ=normalMatrix[2];'
    );
    const header = varyings + `
      uniform float fmRepeat;
      uniform vec2 fmUvBasis, fmUvOffset;
      vec2 fmUv(vec2 v){
        return mat2(fmUvBasis.x, fmUvBasis.y, -fmUvBasis.y, fmUvBasis.x) * v * fmRepeat + fmUvOffset;
      }
      vec3 fmTriplanarWeights(vec3 n){
        vec3 w = pow(abs(n), vec3(4.0));
        return w / max(0.0001, w.x + w.y + w.z);
      }
    `;
    const normalChunk = T.ShaderChunk.normal_fragment_maps.replace(
      `#elif defined( USE_NORMALMAP_TANGENTSPACE )\n\tvec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;\n\tmapN.xy *= normalScale;\n\tnormal = normalize( tbn * mapN );`,
      `#elif defined( USE_NORMALMAP_TANGENTSPACE )
        vec3 fmNN = normalize(fmNormal);
        vec3 fmNW = fmTriplanarWeights(fmNN);
        vec2 fmNUvY = fmUv(vec2(fmPoint.x, -fmPoint.z));
        vec2 fmNUvX = fmUv(vec2(fmPoint.z, fmPoint.y));
        vec2 fmNUvZ = fmUv(vec2(fmPoint.x, fmPoint.y));
        vec3 fmNX = texture2D(normalMap, fmNUvX).xyz * 2.0 - 1.0;
        vec3 fmNY = texture2D(normalMap, fmNUvY).xyz * 2.0 - 1.0;
        vec3 fmNZ = texture2D(normalMap, fmNUvZ).xyz * 2.0 - 1.0;
        // Scale XY perturbation smoothly without inverting the tangent-free normal basis.
        fmNX.xy *= normalScale;
        fmNY.xy *= normalScale;
        fmNZ.xy *= normalScale;
        float fmSXn = fmNN.x >= 0.0 ? 1.0 : -1.0;
        float fmSYn = fmNN.y >= 0.0 ? 1.0 : -1.0;
        float fmSZn = fmNN.z >= 0.0 ? 1.0 : -1.0;
        // Tangent-free Whiteout triplanar blending in object space (eliminates vUv tangent seams & shimmer).
        vec3 fmTX = vec3(fmNX.x + fmNN.z, fmNX.y + fmNN.y, max(0.05, abs(fmNN.x)) * fmNX.z);
        vec3 fmTY = vec3(fmNY.x + fmNN.x, -fmNY.y + fmNN.z, max(0.05, abs(fmNN.y)) * fmNY.z);
        vec3 fmTZ = vec3(fmNZ.x + fmNN.x, fmNZ.y + fmNN.y, max(0.05, abs(fmNN.z)) * fmNZ.z);
        vec3 fmObjX = vec3(fmTX.z * fmSXn, fmTX.y, fmTX.x);
        vec3 fmObjY = vec3(fmTY.x, fmTY.z * fmSYn, fmTY.y);
        vec3 fmObjZ = vec3(fmTZ.x, fmTZ.y, fmTZ.z * fmSZn);
        vec3 fmObjN = normalize(fmObjX * fmNW.x + fmObjY * fmNW.y + fmObjZ * fmNW.z);
        normal = normalize(mat3(fmAxisX, fmAxisY, fmAxisZ) * fmObjN);
        #ifdef DOUBLE_SIDED
          normal *= faceDirection;
        #endif`
    );
    shader.fragmentShader = header + shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#ifdef USE_MAP
        vec3 fmF = normalize(fmNormal);
        vec3 fmW = fmTriplanarWeights(fmF);
        vec2 fmUvY = fmUv(vec2(fmPoint.x, -fmPoint.z));
        vec2 fmUvX = fmUv(vec2(fmPoint.z, fmPoint.y));
        vec2 fmUvZ = fmUv(vec2(fmPoint.x, fmPoint.y));
        vec4 fmSY = texture2D(map, fmUvY);
        vec4 fmSX = texture2D(map, fmUvX);
        vec4 fmSZ = texture2D(map, fmUvZ);
        diffuseColor *= fmSX * fmW.x + fmSY * fmW.y + fmSZ * fmW.z;
      #endif`
    ).replace('#include <normal_fragment_maps>', normalChunk);
    prevCompile?.call(this, shader, renderer);
  };
  material.customProgramCacheKey = () => prevKey + '|free-mesh-triplanar-v2';
}

const edgeKey = (a, b) => (a < b ? a * 262144 + b : b * 262144 + a);

function computeVertexNormals(positions, indices) {
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    normals[a] += nx; normals[a + 1] += ny; normals[a + 2] += nz;
    normals[b] += nx; normals[b + 1] += ny; normals[b + 2] += nz;
    normals[c] += nx; normals[c + 1] += ny; normals[c + 2] += nz;
  }
  for (let i = 0; i < normals.length; i += 3) {
    const l = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
    if (l > 1e-8) { normals[i] /= l; normals[i + 1] /= l; normals[i + 2] /= l; }
    else { normals[i] = 0; normals[i + 1] = 1; normals[i + 2] = 0; }
  }
  return normals;
}

/**
 * Watertight 3D edge-split subdivision (zero T-junctions): every edge inside
 * the brush sphere whose 3D length exceeds maxEdge is bisected, and both
 * incident triangles are cleanly split (1->2, 1->3, or 1->4 red refinement).
 */
export function subdivideEdgesInBrush(mesh, cx, cy, cz, radius, maxEdge, maxTris = FREE_MESH_LIMITS.maxTriangles) {
  const positions = mesh.positions;
  let indices = mesh.indices;
  const maxEdgeSq = Math.max(FREE_MESH_LIMITS.minEdge, maxEdge) ** 2;
  const rSq = radius * radius;
  const maxVerts = FREE_MESH_LIMITS.maxVertices;
  let totalSplits = 0;

  for (let pass = 0; pass < 3; pass++) {
    if (indices.length / 3 >= maxTris || positions.length / 3 >= maxVerts - 8) break;
    const midpoints = new Map();
    const getEdgeLenSq = (a, b) => {
      const dx = positions[b * 3] - positions[a * 3];
      const dy = positions[b * 3 + 1] - positions[a * 3 + 1];
      const dz = positions[b * 3 + 2] - positions[a * 3 + 2];
      return dx * dx + dy * dy + dz * dz;
    };
    const inBrush = (mx, my, mz, a, b) => {
      if ((mx - cx) ** 2 + (my - cy) ** 2 + (mz - cz) ** 2 <= rSq) return true;
      const da = (positions[a * 3] - cx) ** 2 + (positions[a * 3 + 1] - cy) ** 2 + (positions[a * 3 + 2] - cz) ** 2;
      const db = (positions[b * 3] - cx) ** 2 + (positions[b * 3 + 1] - cy) ** 2 + (positions[b * 3 + 2] - cz) ** 2;
      return Math.min(da, db) <= rSq * 0.72;
    };

    let passSplits = 0;
    const markEdge = (a, b) => {
      const key = edgeKey(a, b);
      if (midpoints.has(key)) return;
      if (getEdgeLenSq(a, b) <= maxEdgeSq) return;
      const mx = (positions[a * 3] + positions[b * 3]) * 0.5;
      const my = (positions[a * 3 + 1] + positions[b * 3 + 1]) * 0.5;
      const mz = (positions[a * 3 + 2] + positions[b * 3 + 2]) * 0.5;
      if (!inBrush(mx, my, mz, a, b)) return;
      if (positions.length / 3 >= maxVerts) return;
      const vIdx = positions.length / 3;
      positions.push(round3(mx), round3(my), round3(mz));
      midpoints.set(key, vIdx);
      passSplits++;
    };

    for (let i = 0; i < indices.length; i += 3) {
      if (indices.length / 3 + passSplits * 2 >= maxTris) break;
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      // Skip degenerate hair-thin slivers so Dyntopo never multiplies junk shards.
      if (triangleMetrics(positions, a, b, c).aspect > 12) continue;
      markEdge(a, b);
      markEdge(b, c);
      markEdge(c, a);
    }
    if (!passSplits) break;

    const nextIdx = [];
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      const mab = midpoints.get(edgeKey(a, b));
      const mbc = midpoints.get(edgeKey(b, c));
      const mca = midpoints.get(edgeKey(c, a));
      const count = (mab !== undefined ? 1 : 0) + (mbc !== undefined ? 1 : 0) + (mca !== undefined ? 1 : 0);
      if (count === 0) {
        nextIdx.push(a, b, c);
      } else if (count === 1) {
        if (mab !== undefined) nextIdx.push(a, mab, c, mab, b, c);
        else if (mbc !== undefined) nextIdx.push(a, b, mbc, a, mbc, c);
        else nextIdx.push(a, b, mca, mca, b, c);
      } else if (count === 2) {
        if (mab === undefined) {
          // split bc (mbc) & ca (mca); corner is c
          nextIdx.push(mca, mbc, c, a, b, mbc, a, mbc, mca);
        } else if (mbc === undefined) {
          // split ab (mab) & ca (mca); corner is a
          nextIdx.push(a, mab, mca, mab, b, c, mab, c, mca);
        } else {
          // split ab (mab) & bc (mbc); corner is b
          nextIdx.push(mab, b, mbc, a, mab, mbc, a, mbc, c);
        }
      } else {
        // Red refinement: 4 congruent sub-triangles
        nextIdx.push(
          a, mab, mca,
          mab, b, mbc,
          mca, mbc, c,
          mab, mbc, mca
        );
      }
    }
    indices = nextIdx;
    totalSplits += passSplits;
  }

  mesh.indices = indices;
  return totalSplits;
}

function triNormalVec(pos, a, b, c, out) {
  const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
  const ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az;
  const vx = pos[c * 3] - ax, vy = pos[c * 3 + 1] - ay, vz = pos[c * 3 + 2] - az;
  out[0] = uy * vz - uz * vy;
  out[1] = uz * vx - ux * vz;
  out[2] = ux * vy - uy * vx;
  return Math.hypot(out[0], out[1], out[2]);
}

function laplacianSmoothRange(pos, idx, cx, cy, cz, radius, factor, passes) {
  const vCount = pos.length / 3;
  const isGlobal = !Number.isFinite(radius);
  const rSq = isGlobal ? Infinity : radius * radius;
  const active = [];
  const weights = new Float32Array(vCount);
  for (let v = 0; v < vCount; v++) {
    const vx = pos[v * 3], vy = pos[v * 3 + 1], vz = pos[v * 3 + 2];
    if (isGlobal) {
      weights[v] = factor;
      active.push(v);
    } else {
      const dSq = (vx - cx) ** 2 + (vy - cy) ** 2 + (vz - cz) ** 2;
      if (dSq > rSq) continue;
      const t = 1 - Math.sqrt(dSq) / radius;
      const w = t * t * (3 - 2 * t) * factor;
      if (w > 1e-4) { weights[v] = w; active.push(v); }
    }
  }
  if (!active.length) return false;
  const adjSumX = new Float64Array(vCount);
  const adjSumY = new Float64Array(vCount);
  const adjSumZ = new Float64Array(vCount);
  const deg = new Uint32Array(vCount);
  for (let p = 0; p < passes; p++) {
    adjSumX.fill(0); adjSumY.fill(0); adjSumZ.fill(0); deg.fill(0);
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i], b = idx[i + 1], c = idx[i + 2];
      const add = (u, wv) => {
        adjSumX[u] += pos[wv * 3]; adjSumY[u] += pos[wv * 3 + 1]; adjSumZ[u] += pos[wv * 3 + 2]; deg[u]++;
      };
      add(a, b); add(a, c); add(b, a); add(b, c); add(c, a); add(c, b);
    }
    for (let k = 0; k < active.length; k++) {
      const v = active[k];
      if (!deg[v]) continue;
      const vx = pos[v * 3], vy = pos[v * 3 + 1], vz = pos[v * 3 + 2];
      const w = weights[v];
      pos[v * 3] = vx + (adjSumX[v] / deg[v] - vx) * w;
      pos[v * 3 + 1] = vy + (adjSumY[v] / deg[v] - vy) * w;
      pos[v * 3 + 2] = vz + (adjSumZ[v] / deg[v] - vz) * w;
    }
  }
  for (let k = 0; k < active.length; k++) {
    const v = active[k];
    pos[v * 3] = round3(pos[v * 3]);
    pos[v * 3 + 1] = round3(pos[v * 3 + 1]);
    pos[v * 3 + 2] = round3(pos[v * 3 + 2]);
  }
  return true;
}

/**
 * Curvature-aware tangential surface smoothing (Botsch-Kobbelt): moves interior
 * vertices toward their 1-ring neighbor average projected onto the local tangent
 * plane, while locking boundary rims, sharp creases, cone/hill peaks & valleys,
 * and folded tips. Equalizes triangle quality with ~0% shrinkage or inflation.
 */
function tangentialSmoothRange(pos, idx, cx, cy, cz, radius, factor, passes) {
  const vCount = pos.length / 3;
  const isGlobal = !Number.isFinite(radius);
  const rSq = isGlobal ? Infinity : radius * radius;
  const edgeCounts = new Map();
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2];
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const k = edgeKey(u, v);
      edgeCounts.set(k, (edgeCounts.get(k) ?? 0) + 1);
    }
  }
  const onBoundary = new Uint8Array(vCount);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2];
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      if (edgeCounts.get(edgeKey(u, v)) === 1) {
        onBoundary[u] = 1;
        onBoundary[v] = 1;
      }
    }
  }
  const active = [];
  const weights = new Float32Array(vCount);
  for (let v = 0; v < vCount; v++) {
    if (onBoundary[v]) continue;
    if (isGlobal) {
      weights[v] = factor;
      active.push(v);
    } else {
      const dSq = (pos[v * 3] - cx) ** 2 + (pos[v * 3 + 1] - cy) ** 2 + (pos[v * 3 + 2] - cz) ** 2;
      if (dSq > rSq) continue;
      const t = 1 - Math.sqrt(dSq) / radius;
      const w = t * t * (3 - 2 * t) * factor;
      if (w > 1e-4) { weights[v] = w; active.push(v); }
    }
  }
  if (!active.length) return false;
  const adjSumX = new Float64Array(vCount);
  const adjSumY = new Float64Array(vCount);
  const adjSumZ = new Float64Array(vCount);
  const deg = new Uint32Array(vCount);
  const nRawX = new Float64Array(vCount);
  const nRawY = new Float64Array(vCount);
  const nRawZ = new Float64Array(vCount);
  const areaSum = new Float64Array(vCount);
  const minDot = new Float32Array(vCount);
  const vTris = Array.from({ length: vCount }, () => []);
  const tCount = idx.length / 3;
  for (let t = 0; t < tCount; t++) {
    vTris[idx[t * 3]].push(t);
    vTris[idx[t * 3 + 1]].push(t);
    vTris[idx[t * 3 + 2]].push(t);
  }
  const oldN = [0, 0, 0];
  const newN = [0, 0, 0];
  const nextX = new Float64Array(vCount);
  const nextY = new Float64Array(vCount);
  const nextZ = new Float64Array(vCount);

  for (let p = 0; p < passes; p++) {
    nRawX.fill(0); nRawY.fill(0); nRawZ.fill(0); areaSum.fill(0);
    adjSumX.fill(0); adjSumY.fill(0); adjSumZ.fill(0); deg.fill(0);
    minDot.fill(1);
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i], b = idx[i + 1], c = idx[i + 2];
      const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
      const ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az;
      const vx = pos[c * 3] - ax, vy = pos[c * 3 + 1] - ay, vz = pos[c * 3 + 2] - az;
      const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
      const fl = Math.hypot(fx, fy, fz);
      if (fl > 1e-8) {
        nRawX[a] += fx; nRawY[a] += fy; nRawZ[a] += fz; areaSum[a] += fl;
        nRawX[b] += fx; nRawY[b] += fy; nRawZ[b] += fz; areaSum[b] += fl;
        nRawX[c] += fx; nRawY[c] += fy; nRawZ[c] += fz; areaSum[c] += fl;
      }
      const add = (u, wv) => {
        adjSumX[u] += pos[wv * 3]; adjSumY[u] += pos[wv * 3 + 1]; adjSumZ[u] += pos[wv * 3 + 2]; deg[u]++;
      };
      add(a, b); add(a, c); add(b, a); add(b, c); add(c, a); add(c, b);
    }
    // Measure minimum unit-face-normal alignment around each vertex to detect creases,
    // cone/hill breaks, and folded spikes (where averaged vertex normals are unreliable).
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i], b = idx[i + 1], c = idx[i + 2];
      const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
      const ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az;
      const vx = pos[c * 3] - ax, vy = pos[c * 3 + 1] - ay, vz = pos[c * 3 + 2] - az;
      let fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
      const fl = Math.hypot(fx, fy, fz);
      if (fl < 1e-8) continue;
      fx /= fl; fy /= fl; fz /= fl;
      for (const wv of [a, b, c]) {
        const nl = Math.hypot(nRawX[wv], nRawY[wv], nRawZ[wv]);
        if (nl < 1e-8) { minDot[wv] = -1; continue; }
        const dt = (fx * nRawX[wv] + fy * nRawY[wv] + fz * nRawZ[wv]) / nl;
        if (dt < minDot[wv]) minDot[wv] = dt;
      }
    }
    for (let k = 0; k < active.length; k++) {
      const v = active[k];
      const vx = pos[v * 3], vy = pos[v * 3 + 1], vz = pos[v * 3 + 2];
      nextX[v] = vx; nextY[v] = vy; nextZ[v] = vz;
      if (!deg[v] || areaSum[v] < 1e-8) continue;
      const nl = Math.hypot(nRawX[v], nRawY[v], nRawZ[v]);
      if (nl < 1e-8) continue;
      const flatness = nl / areaSum[v];
      const md = minDot[v];
      // Lock sharp creases, cone/hill breaks, and folded tips so they never slide or inflate.
      if (md < 0.945 || flatness < 0.955) continue;
      const curveDamp = Math.min(1, (md - 0.945) / 0.045);
      const dx = adjSumX[v] / deg[v] - vx;
      const dy = adjSumY[v] / deg[v] - vy;
      const dz = adjSumZ[v] / deg[v] - vz;
      const dLen = Math.hypot(dx, dy, dz);
      if (dLen < 1e-6) continue;
      const nx = nRawX[v] / nl, ny = nRawY[v] / nl, nz = nRawZ[v] / nl;
      const dot = dx * nx + dy * ny + dz * nz;
      const tx = dx - nx * dot, ty = dy - ny * dot, tz = dz - nz * dot;
      const tLen = Math.hypot(tx, ty, tz);
      if (tLen < 1e-6) continue;
      // Damp strongly on pure bumps/valleys where centroid offset is mostly normal-aligned.
      const tangFrac = tLen / dLen;
      if (tangFrac < 0.6) continue;
      const w = weights[v] * curveDamp * tangFrac * tangFrac;
      const candX = vx + tx * w;
      const candY = vy + ty * w;
      const candZ = vz + tz * w;
      // Reject move if it would flip or flatten any incident triangle.
      let ok = true;
      const tris = vTris[v];
      for (let ti = 0; ti < tris.length; ti++) {
        const t = tris[ti];
        const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
        const oldLen = triNormalVec(pos, a, b, c, oldN);
        if (oldLen < 1e-8) continue;
        const ax = a === v ? candX : pos[a * 3], ay = a === v ? candY : pos[a * 3 + 1], az = a === v ? candZ : pos[a * 3 + 2];
        const bx = b === v ? candX : pos[b * 3], by = b === v ? candY : pos[b * 3 + 1], bz = b === v ? candZ : pos[b * 3 + 2];
        const cxp = c === v ? candX : pos[c * 3], cyp = c === v ? candY : pos[c * 3 + 1], czp = c === v ? candZ : pos[c * 3 + 2];
        const ux = bx - ax, uy = by - ay, uz = bz - az;
        const vvx = cxp - ax, vvy = cyp - ay, vvz = czp - az;
        newN[0] = uy * vvz - uz * vvy;
        newN[1] = uz * vvx - ux * vvz;
        newN[2] = ux * vvy - uy * vvx;
        const newLen = Math.hypot(newN[0], newN[1], newN[2]);
        if (newLen < 1e-7) { ok = false; break; }
        if ((oldN[0] * newN[0] + oldN[1] * newN[1] + oldN[2] * newN[2]) / (oldLen * newLen) < 0.35) {
          ok = false; break;
        }
      }
      if (ok) {
        nextX[v] = candX;
        nextY[v] = candY;
        nextZ[v] = candZ;
      }
    }
    for (let k = 0; k < active.length; k++) {
      const v = active[k];
      pos[v * 3] = nextX[v];
      pos[v * 3 + 1] = nextY[v];
      pos[v * 3 + 2] = nextZ[v];
    }
  }
  for (let k = 0; k < active.length; k++) {
    const v = active[k];
    pos[v * 3] = round3(pos[v * 3]);
    pos[v * 3 + 1] = round3(pos[v * 3 + 1]);
    pos[v * 3 + 2] = round3(pos[v * 3 + 2]);
  }
  return true;
}

/**
 * Single-layer isotropic surface remesher (Botsch-Kobbelt):
 * Split long edges, collapse short edges, flip bad diagonals, tangential smooth.
 * Preserves 1 single layer (no thickening, no doubling, no shrinkage, overhangs intact)
 * and is idempotent across repeated clicks.
 */
export function isotropicRemeshFreeMesh(mesh, {
  targetEdge = 0,
  iterations = 3,
  maxTris = FREE_MESH_LIMITS.maxTriangles,
} = {}) {
  if (!mesh?.positions?.length || !mesh?.indices?.length) return null;
  const edge = clamp(
    targetEdge > 0 ? targetEdge : (mesh.maxEdge ?? 1.5),
    FREE_MESH_LIMITS.minEdge,
    FREE_MESH_LIMITS.maxEdge
  );
  const splitLen = edge * 1.33;
  const collapseLen = Math.max(0.12, edge * 0.72);
  let totalSplit = 0, totalCollapsed = 0, totalFlipped = 0;
  for (let it = 0; it < iterations; it++) {
    totalSplit += subdivideEdgesInBrush(mesh, 0, 0, 0, Infinity, splitLen, maxTris);
    totalCollapsed += collapseShortEdges(mesh, 0, 0, 0, Infinity, collapseLen, splitLen, 3);
    totalFlipped += flipBadEdges(mesh, 0, 0, 0, Infinity, 2);
    tangentialSmoothRange(mesh.positions, mesh.indices, 0, 0, 0, Infinity, 0.45, 2);
  }
  // One final flip pass so triangles are well-shaped after tangential relaxation.
  totalFlipped += flipBadEdges(mesh, 0, 0, 0, Infinity, 1);
  return {
    split: totalSplit,
    collapsed: totalCollapsed,
    flipped: totalFlipped,
    vertices: mesh.positions.length / 3,
    triangles: mesh.indices.length / 3,
    targetEdge: round3(edge),
  };
}

/**
 * Isotropic Dyntopo edge collapse (Blender-style): merges edges strictly shorter
 * than `minEdge` inside the brush sphere (or globally when radius === Infinity).
 * Enforces the manifold link condition (|nb(u) ∩ nb(v)| === 2), keeps boundary
 * rims intact, and rejects any collapse that flips a surviving triangle normal.
 */
export function collapseShortEdges(mesh, cx, cy, cz, radius, minEdge, maxEdge = 1.5, maxPasses = 3) {
  const pos = mesh?.positions;
  const idx = mesh?.indices;
  if (!pos?.length || !idx?.length || minEdge <= 1e-5) return 0;

  const isGlobal = !Number.isFinite(radius);
  const rSq = isGlobal ? Infinity : radius * radius;
  const minEdgeSq = minEdge * minEdge;
  const maxAllowedEdgeSq = (Math.max(minEdge * 2.2, maxEdge * 1.45)) ** 2;
  const vCount = pos.length / 3;
  const tCount = idx.length / 3;
  const aliveTri = new Uint8Array(tCount).fill(1);
  const vTris = Array.from({ length: vCount }, () => new Set());
  for (let t = 0; t < tCount; t++) {
    vTris[idx[t * 3]].add(t);
    vTris[idx[t * 3 + 1]].add(t);
    vTris[idx[t * 3 + 2]].add(t);
  }

  const isBoundaryVert = v => {
    const edgeCnt = new Map();
    for (const t of vTris[v]) {
      if (!aliveTri[t]) continue;
      const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
      for (const x of [a, b, c]) {
        if (x !== v) edgeCnt.set(x, (edgeCnt.get(x) ?? 0) + 1);
      }
    }
    for (const cnt of edgeCnt.values()) if (cnt === 1) return true;
    return false;
  };

  const _sharpFns = [];
  const vertexSharpness = v => {
    let sx = 0, sy = 0, sz = 0, cnt = 0;
    _sharpFns.length = 0;
    for (const t of vTris[v]) {
      if (!aliveTri[t]) continue;
      const fl = triNormalVec(pos, idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2], oldN);
      if (fl < 1e-8) continue;
      const ux = oldN[0] / fl, uy = oldN[1] / fl, uz = oldN[2] / fl;
      sx += ux; sy += uy; sz += uz; cnt++;
      _sharpFns.push(ux, uy, uz);
    }
    if (!cnt) return 0;
    const sl = Math.hypot(sx, sy, sz);
    if (sl < 1e-8) return 2;
    const ax = sx / sl, ay = sy / sl, az = sz / sl;
    let md = 1;
    for (let i = 0; i < _sharpFns.length; i += 3) {
      const d = _sharpFns[i] * ax + _sharpFns[i + 1] * ay + _sharpFns[i + 2] * az;
      if (d < md) md = d;
    }
    return 1 - md;
  };

  const oldN = [0, 0, 0];
  const newN = [0, 0, 0];
  const nbU = new Set();
  const nbV = new Set();
  let totalCollapsed = 0;

  for (let pass = 0; pass < maxPasses; pass++) {
    let passCollapsed = 0;
    const tested = new Set();
    // Collect candidate short edges sorted shortest-first for highest triangle quality.
    const candidates = [];
    for (let t = 0; t < tCount; t++) {
      if (!aliveTri[t]) continue;
      const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
      for (const [e0, e1] of [[a, b], [b, c], [c, a]]) {
        const u = e0 < e1 ? e0 : e1;
        const v = e0 < e1 ? e1 : e0;
        const k = edgeKey(u, v);
        if (tested.has(k)) continue;
        tested.add(k);
        const dx = pos[v * 3] - pos[u * 3];
        const dy = pos[v * 3 + 1] - pos[u * 3 + 1];
        const dz = pos[v * 3 + 2] - pos[u * 3 + 2];
        const lenSq = dx * dx + dy * dy + dz * dz;
        if (lenSq >= minEdgeSq) continue;
        if (!isGlobal) {
          const mx = (pos[u * 3] + pos[v * 3]) * 0.5;
          const my = (pos[u * 3 + 1] + pos[v * 3 + 1]) * 0.5;
          const mz = (pos[u * 3 + 2] + pos[v * 3 + 2]) * 0.5;
          if ((mx - cx) ** 2 + (my - cy) ** 2 + (mz - cz) ** 2 > rSq) continue;
        }
        candidates.push([lenSq, u, v]);
      }
    }
    if (!candidates.length) break;
    candidates.sort((x, y) => x[0] - y[0]);

    for (let ci = 0; ci < candidates.length; ci++) {
      const u = candidates[ci][1];
      const v = candidates[ci][2];
      if (!vTris[u].size || !vTris[v].size) continue;

      const dx = pos[v * 3] - pos[u * 3];
      const dy = pos[v * 3 + 1] - pos[u * 3 + 1];
      const dz = pos[v * 3 + 2] - pos[u * 3 + 2];
      if (dx * dx + dy * dy + dz * dz >= minEdgeSq) continue;

      const shared = [];
      for (const t of vTris[u]) {
        if (!aliveTri[t]) continue;
        const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
        if (a === v || b === v || c === v) shared.push(t);
      }
      if (shared.length !== 2) continue;

      const bu = isBoundaryVert(u);
      const bv = isBoundaryVert(v);
      if (bu && bv) continue;

      // Exact manifold link condition: |nb(u) ∩ nb(v)| must equal 2 for interior edges.
      nbU.clear(); nbV.clear();
      for (const t of vTris[u]) {
        if (!aliveTri[t]) continue;
        for (let k = 0; k < 3; k++) {
          const x = idx[t * 3 + k];
          if (x !== u && x !== v) nbU.add(x);
        }
      }
      for (const t of vTris[v]) {
        if (!aliveTri[t]) continue;
        for (let k = 0; k < 3; k++) {
          const x = idx[t * 3 + k];
          if (x !== u && x !== v) nbV.add(x);
        }
      }
      let common = 0;
      for (const x of nbU) if (nbV.has(x)) common++;
      if (common !== 2) continue;

      let nx, ny, nz;
      if (bu) {
        nx = pos[u * 3]; ny = pos[u * 3 + 1]; nz = pos[u * 3 + 2];
      } else if (bv) {
        nx = pos[v * 3]; ny = pos[v * 3 + 1]; nz = pos[v * 3 + 2];
      } else {
        // Feature-preserving placement: on curved ridges, creases, cone/hill tips, or
        // folded spikes, snap to the sharper endpoint instead of averaging it inward.
        const su = vertexSharpness(u);
        const sv = vertexSharpness(v);
        if (su > 0.08 || sv > 0.08) {
          const keep = su >= sv ? u : v;
          nx = pos[keep * 3]; ny = pos[keep * 3 + 1]; nz = pos[keep * 3 + 2];
        } else {
          nx = (pos[u * 3] + pos[v * 3]) * 0.5;
          ny = (pos[u * 3 + 1] + pos[v * 3 + 1]) * 0.5;
          nz = (pos[u * 3 + 2] + pos[v * 3 + 2]) * 0.5;
        }
      }

      // Reject collapse if any surviving neighbor edge stretches too far or any triangle flips.
      let ok = true;
      for (const x of nbU) {
        const d2 = (pos[x * 3] - nx) ** 2 + (pos[x * 3 + 1] - ny) ** 2 + (pos[x * 3 + 2] - nz) ** 2;
        if (d2 > maxAllowedEdgeSq) { ok = false; break; }
      }
      if (!ok) continue;
      for (const x of nbV) {
        const d2 = (pos[x * 3] - nx) ** 2 + (pos[x * 3 + 1] - ny) ** 2 + (pos[x * 3 + 2] - nz) ** 2;
        if (d2 > maxAllowedEdgeSq) { ok = false; break; }
      }
      if (!ok) continue;

      const checkSet = [vTris[u], vTris[v]];
      outerCheck: for (let s = 0; s < 2; s++) {
        for (const t of checkSet[s]) {
          if (!aliveTri[t] || t === shared[0] || t === shared[1]) continue;
          const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
          const oldLen = triNormalVec(pos, a, b, c, oldN);
          if (oldLen < 1e-8) continue;
          const ax = (a === u || a === v) ? nx : pos[a * 3];
          const ay = (a === u || a === v) ? ny : pos[a * 3 + 1];
          const az = (a === u || a === v) ? nz : pos[a * 3 + 2];
          const bx = (b === u || b === v) ? nx : pos[b * 3];
          const by = (b === u || b === v) ? ny : pos[b * 3 + 1];
          const bz = (b === u || b === v) ? nz : pos[b * 3 + 2];
          const cxp = (c === u || c === v) ? nx : pos[c * 3];
          const cyp = (c === u || c === v) ? ny : pos[c * 3 + 1];
          const czp = (c === u || c === v) ? nz : pos[c * 3 + 2];
          const ux = bx - ax, uy = by - ay, uz = bz - az;
          const vx = cxp - ax, vy = cyp - ay, vz = czp - az;
          newN[0] = uy * vz - uz * vy;
          newN[1] = uz * vx - ux * vz;
          newN[2] = ux * vy - uy * vx;
          const newLen = Math.hypot(newN[0], newN[1], newN[2]);
          if (newLen < 1e-6) { ok = false; break outerCheck; }
          const dot = (oldN[0] * newN[0] + oldN[1] * newN[1] + oldN[2] * newN[2]) / (oldLen * newLen);
          if (dot < 0.2) { ok = false; break outerCheck; }
        }
      }
      if (!ok) continue;

      // Commit collapse: remove the 2 shared tris, rewrite v -> u on surviving tris.
      for (let s = 0; s < shared.length; s++) {
        const st = shared[s];
        aliveTri[st] = 0;
        for (let k = 0; k < 3; k++) vTris[idx[st * 3 + k]].delete(st);
      }
      pos[u * 3] = round3(nx);
      pos[u * 3 + 1] = round3(ny);
      pos[u * 3 + 2] = round3(nz);
      for (const t of Array.from(vTris[v])) {
        if (!aliveTri[t]) continue;
        for (let k = 0; k < 3; k++) {
          if (idx[t * 3 + k] === v) idx[t * 3 + k] = u;
        }
        vTris[u].add(t);
      }
      vTris[v].clear();
      passCollapsed++;
    }
    totalCollapsed += passCollapsed;
    if (!passCollapsed) break;
  }

  if (totalCollapsed > 0) {
    const kept = [];
    for (let t = 0; t < tCount; t++) {
      if (!aliveTri[t]) continue;
      const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
      if (a !== b && b !== c && a !== c) kept.push(a, b, c);
    }
    if (kept.length >= 3) {
      const comp = compactMesh(pos, kept);
      mesh.positions = comp.positions;
      mesh.indices = comp.indices;
    }
  }
  return totalCollapsed;
}

/**
 * Flips coplanar interior quad diagonals when doing so shortens the diagonal
 * cleanly and eliminates skinny needle triangles (Delaunay-like cleanup).
 */
export function flipBadEdges(mesh, cx, cy, cz, radius, maxPasses = 2) {
  const pos = mesh?.positions;
  const idx = mesh?.indices;
  if (!pos?.length || !idx?.length) return 0;
  const isGlobal = !Number.isFinite(radius);
  const rSq = isGlobal ? Infinity : radius * radius;
  const tCount = idx.length / 3;
  const n1 = [0, 0, 0], n2 = [0, 0, 0], nf1 = [0, 0, 0], nf2 = [0, 0, 0];
  let totalFlipped = 0;

  for (let pass = 0; pass < maxPasses; pass++) {
    // Map undirected edge -> up to 2 incident triangles with directed corner info
    const edgeMap = new Map();
    for (let t = 0; t < tCount; t++) {
      const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
      const tris = [[a, b, c], [b, c, a], [c, a, b]];
      for (let e = 0; e < 3; e++) {
        const [u, v, opp] = tris[e];
        const k = edgeKey(u, v);
        let list = edgeMap.get(k);
        if (!list) { list = []; edgeMap.set(k, list); }
        if (list.length < 3) list.push([t, u, v, opp]);
      }
    }
    const touchedTri = new Uint8Array(tCount);
    let flipped = 0;
    for (const list of edgeMap.values()) {
      if (list.length !== 2) continue;
      const [t1, a, b, c] = list[0];
      const [t2, b2, a2, d] = list[1];
      if (touchedTri[t1] || touchedTri[t2]) continue;
      if (c === d || a2 !== a || b2 !== b) continue; // require consistent opposite winding
      if (edgeMap.has(edgeKey(c, d))) continue; // avoid duplicate non-manifold edge
      if (!isGlobal) {
        const mx = (pos[a * 3] + pos[b * 3]) * 0.5;
        const my = (pos[a * 3 + 1] + pos[b * 3 + 1]) * 0.5;
        const mz = (pos[a * 3 + 2] + pos[b * 3 + 2]) * 0.5;
        if ((mx - cx) ** 2 + (my - cy) ** 2 + (mz - cz) ** 2 > rSq) continue;
      }
      const lenAB = Math.hypot(pos[b * 3] - pos[a * 3], pos[b * 3 + 1] - pos[a * 3 + 1], pos[b * 3 + 2] - pos[a * 3 + 2]);
      const lenCD = Math.hypot(pos[d * 3] - pos[c * 3], pos[d * 3 + 1] - pos[c * 3 + 1], pos[d * 3 + 2] - pos[c * 3 + 2]);
      if (lenCD >= lenAB * 0.9) continue;

      const l1 = triNormalVec(pos, a, b, c, n1);
      const l2 = triNormalVec(pos, b, a, d, n2);
      if (l1 < 1e-8 || l2 < 1e-8) continue;
      const dotOrig = (n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2]) / (l1 * l2);
      if (dotOrig < 0.35) continue;

      const lf1 = triNormalVec(pos, a, d, c, nf1);
      const lf2 = triNormalVec(pos, b, c, d, nf2);
      if (lf1 < 1e-8 || lf2 < 1e-8) continue;
      const d1 = (nf1[0] * n1[0] + nf1[1] * n1[1] + nf1[2] * n1[2]) / (lf1 * l1);
      const d2 = (nf2[0] * n2[0] + nf2[1] * n2[1] + nf2[2] * n2[2]) / (lf2 * l2);
      if (d1 < 0.3 || d2 < 0.3) continue;

      // Flip (a,b,c) & (b,a,d) -> (a,d,c) & (b,c,d)
      idx[t1 * 3] = a; idx[t1 * 3 + 1] = d; idx[t1 * 3 + 2] = c;
      idx[t2 * 3] = b; idx[t2 * 3 + 1] = c; idx[t2 * 3 + 2] = d;
      touchedTri[t1] = 1;
      touchedTri[t2] = 1;
      flipped++;
    }
    totalFlipped += flipped;
    if (!flipped) break;
  }
  return totalFlipped;
}

export function sculptFreeMesh(mesh, localPoint, localNormal, {
  mode = 'lower',
  radius = 3,
  strength = 0.6,
  dyntopo = true,
  maxEdge = 1.5,
  maxTris = FREE_MESH_LIMITS.maxTriangles,
} = {}) {
  if (!mesh?.positions?.length || !mesh?.indices?.length) return { changed: false, splitCount: 0, collapsed: 0 };
  const px = localPoint.x, py = localPoint.y, pz = localPoint.z;
  const r = Math.max(0.15, radius);
  const rSq = r * r;
  let splitCount = 0;
  let collapsed = 0;
  const minEdgeCollapse = Math.max(0.12, maxEdge * 0.35);

  if (dyntopo && mode !== 'hole' && mode !== 'fill' && mode !== 'smooth' && mode !== 'flatten') {
    splitCount = subdivideEdgesInBrush(mesh, px, py, pz, r, maxEdge, maxTris);
  }

  if (mode === 'fill') {
    const capped = fillSmallHoles(mesh.positions, mesh.indices, { maxLoop: 28, center: localPoint, maxDist: r * 1.6 });
    if (!capped.filled) return { changed: false, splitCount: 0, collapsed: 0, filledHoles: 0 };
    mesh.positions = capped.positions;
    mesh.indices = capped.indices;
    return { changed: true, splitCount: 0, collapsed: 0, filledHoles: capped.filled, vertices: mesh.positions.length / 3, triangles: mesh.indices.length / 3 };
  }

  if (mode === 'hole') {
    const pos = mesh.positions;
    const idx = mesh.indices;
    const kept = [];
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
      const cx = (pos[a] + pos[b] + pos[c]) / 3;
      const cy = (pos[a + 1] + pos[b + 1] + pos[c + 1]) / 3;
      const cz = (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3;
      if ((cx - px) ** 2 + (cy - py) ** 2 + (cz - pz) ** 2 > rSq) {
        kept.push(idx[i], idx[i + 1], idx[i + 2]);
      }
    }
    if (kept.length === idx.length) return { changed: false, splitCount: 0, collapsed: 0 };
    if (!kept.length) return { changed: false, splitCount: 0, collapsed: 0 };
    const compacted = compactMesh(pos, kept);
    const cleaned = pruneSmallIslands(compacted.positions, compacted.indices);
    mesh.positions = cleaned.positions;
    mesh.indices = cleaned.indices;
    return { changed: true, splitCount: 0, collapsed: 0, pierced: (idx.length - kept.length) / 3 + cleaned.pruned };
  }

  let nx = localNormal?.x ?? 0, ny = localNormal?.y ?? 1, nz = localNormal?.z ?? 0;
  const nl = Math.hypot(nx, ny, nz) || 1;
  nx /= nl; ny /= nl; nz /= nl;

  const smoothFactor = Math.min(0.7, Math.max(0.12, 0.25 + strength * 0.15));
  let changed = splitCount > 0;

  if (mode === 'smooth') {
    // Isotropic Dyntopo smoothing: collapse microscopic hairball edges FIRST so
    // Laplacian smoothing moves cleanly instead of stalling at <1mm per pass.
    if (dyntopo) {
      collapsed += collapseShortEdges(mesh, px, py, pz, r, Math.max(0.14, maxEdge * 0.38), maxEdge, 3);
      flipBadEdges(mesh, px, py, pz, r, 2);
      if (collapsed > 0) changed = true;
    }
    const passes = Math.max(1, Math.min(12, Math.round(Math.max(0.25, strength) * 4)));
    if (laplacianSmoothRange(mesh.positions, mesh.indices, px, py, pz, r, smoothFactor, passes)) {
      changed = true;
    }
    if (dyntopo) {
      const c2 = collapseShortEdges(mesh, px, py, pz, r, minEdgeCollapse, maxEdge, 2);
      if (c2 > 0) { collapsed += c2; changed = true; }
      flipBadEdges(mesh, px, py, pz, r, 1);
    }
  } else if (mode === 'flatten') {
    const pos = mesh.positions;
    const vCount = pos.length / 3;
    const passes = Math.max(1, Math.min(6, Math.round(Math.max(0.25, strength) * 2)));
    for (let p = 0; p < passes; p++) {
      for (let v = 0; v < vCount; v++) {
        const vx = pos[v * 3], vy = pos[v * 3 + 1], vz = pos[v * 3 + 2];
        const dSq = (vx - px) ** 2 + (vy - py) ** 2 + (vz - pz) ** 2;
        if (dSq > rSq) continue;
        const t = 1 - Math.sqrt(dSq) / r;
        const w = t * t * (3 - 2 * t) * Math.min(0.85, smoothFactor);
        const distPlane = (vx - px) * nx + (vy - py) * ny + (vz - pz) * nz;
        pos[v * 3] = round3(vx - nx * distPlane * w);
        pos[v * 3 + 1] = round3(vy - ny * distPlane * w);
        pos[v * 3 + 2] = round3(vz - nz * distPlane * w);
        changed = true;
      }
    }
    if (dyntopo) {
      collapsed += collapseShortEdges(mesh, px, py, pz, r, minEdgeCollapse, maxEdge, 2);
      flipBadEdges(mesh, px, py, pz, r, 1);
      if (collapsed > 0) changed = true;
    }
  } else {
    // raise / lower along the clicked face normal with a strict same-side normal mask,
    // relaxation BEFORE guard, and double-sided BVH thickness guard (catches folded walls!).
    const pos = mesh.positions;
    const idx = mesh.indices;
    const vCount = pos.length / 3;
    const sign = mode === 'lower' ? -1 : 1;
    const origPos = Float32Array.from(pos);
    const vNormals = computeVertexNormals(pos, idx);
    const maxStep = Math.min(r * 0.16, 0.28);
    const amp = Math.min(maxStep, Math.abs(strength) * 0.3) * sign;
    const moved = [];
    const movedWeights = [];
    for (let v = 0; v < vCount; v++) {
      const vx = pos[v * 3], vy = pos[v * 3 + 1], vz = pos[v * 3 + 2];
      const dSq = (vx - px) ** 2 + (vy - py) ** 2 + (vz - pz) ** 2;
      if (dSq > rSq) continue;
      // Same-side mask: strictly skip vertices facing away from the clicked surface
      // so curved opposite walls of a tunnel NEVER pull into each other.
      const facing = vNormals[v * 3] * nx + vNormals[v * 3 + 1] * ny + vNormals[v * 3 + 2] * nz;
      if (facing < 0.22) continue;
      const t = 1 - Math.sqrt(dSq) / r;
      const falloff = t * t * (3 - 2 * t) * Math.min(1, (facing - 0.22) / 0.43);
      const w = falloff * amp;
      let dx = nx * 0.8 + vNormals[v * 3] * 0.2;
      let dy = ny * 0.8 + vNormals[v * 3 + 1] * 0.2;
      let dz = nz * 0.8 + vNormals[v * 3 + 2] * 0.2;
      const dl = Math.hypot(dx, dy, dz) || 1;
      dx /= dl; dy /= dl; dz /= dl;
      pos[v * 3] = round3(vx + dx * w);
      pos[v * 3 + 1] = round3(vy + dy * w);
      pos[v * 3 + 2] = round3(vz + dz * w);
      moved.push(v);
      movedWeights.push([v, falloff]);
      changed = true;
    }
    // Gentle 1-ring relaxation BEFORE the thickness guard so relaxation can never push
    // a blocked vertex past an opposite or folded wall.
    if (dyntopo && moved.length > 0) {
      const sumX = new Float64Array(vCount);
      const sumY = new Float64Array(vCount);
      const sumZ = new Float64Array(vCount);
      const deg = new Uint32Array(vCount);
      for (let i = 0; i < idx.length; i += 3) {
        const a = idx[i], b = idx[i + 1], c = idx[i + 2];
        const add = (u, wv) => { sumX[u] += pos[wv * 3]; sumY[u] += pos[wv * 3 + 1]; sumZ[u] += pos[wv * 3 + 2]; deg[u]++; };
        add(a, b); add(a, c); add(b, a); add(b, c); add(c, a); add(c, b);
      }
      const relax = 0.08;
      for (let k = 0; k < moved.length; k++) {
        const v = moved[k];
        if (!deg[v]) continue;
        const vx = pos[v * 3], vy = pos[v * 3 + 1], vz = pos[v * 3 + 2];
        pos[v * 3] = vx + (sumX[v] / deg[v] - vx) * relax;
        pos[v * 3 + 1] = vy + (sumY[v] / deg[v] - vy) * relax;
        pos[v * 3 + 2] = vz + (sumZ[v] / deg[v] - vz) * relax;
      }
    }
    // Double-sided BVH thickness guard on BOTH raise & lower: stops cleanly at minThick
    // even against already-folded back-facing walls, without tearing holes.
    let blocked = 0;
    if (movedWeights.length > 0 && idx.length >= 6) {
      const nextPos = Float32Array.from(pos);
      const guard = sculptThicknessGuard(idx, origPos);
      const minThick = Math.min(0.4, Math.max(0.22, maxEdge * 0.28));
      blocked = guard(origPos, nextPos, movedWeights, minThick, null, null, { doubleSided: true });
      for (let k = 0; k < moved.length; k++) {
        const v = moved[k];
        pos[v * 3] = round3(nextPos[v * 3]);
        pos[v * 3 + 1] = round3(nextPos[v * 3 + 1]);
        pos[v * 3 + 2] = round3(nextPos[v * 3 + 2]);
      }
    }
    if (dyntopo && moved.length > 0) {
      collapsed += collapseShortEdges(mesh, px, py, pz, r, Math.max(0.11, maxEdge * 0.3), maxEdge, 2);
      flipBadEdges(mesh, px, py, pz, r, 1);
    }
    return { changed, splitCount, collapsed, blocked, vertices: mesh.positions.length / 3, triangles: mesh.indices.length / 3 };
  }

  return { changed, splitCount, collapsed, vertices: mesh.positions.length / 3, triangles: mesh.indices.length / 3 };
}

// --- Exact 3D triangle-mesh sphere collider & CCD with uniform spatial grid ---

const cellHash = (ix, iy, iz) => `${ix},${iy},${iz}`;

export function freeMeshCollider(piece, mesh = null) {
  const fm = piece?.freeMesh;
  if (!fm?.positions?.length || !fm?.indices?.length) return null;
  const quat = new T.Quaternion().setFromEuler(
    new T.Euler(
      T.MathUtils.degToRad(piece.pitch ?? 0),
      T.MathUtils.degToRad(piece.yaw ?? 0),
      T.MathUtils.degToRad(piece.roll ?? 0),
      'YXZ'
    )
  );
  const px = piece.x ?? 0, py = piece.y ?? 0, pz = piece.z ?? 0;
  const vCount = fm.positions.length / 3;
  const worldPos = new Float32Array(vCount * 3);
  const tmp = new T.Vector3();
  let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity, zMin = Infinity, zMax = -Infinity;
  for (let i = 0; i < vCount; i++) {
    tmp.set(fm.positions[i * 3], fm.positions[i * 3 + 1], fm.positions[i * 3 + 2]).applyQuaternion(quat);
    const wx = tmp.x + px, wy = tmp.y + py, wz = tmp.z + pz;
    if (!Number.isFinite(wx) || !Number.isFinite(wy) || !Number.isFinite(wz)) {
      worldPos[i * 3] = 0; worldPos[i * 3 + 1] = 0; worldPos[i * 3 + 2] = 0;
      continue;
    }
    worldPos[i * 3] = wx; worldPos[i * 3 + 1] = wy; worldPos[i * 3 + 2] = wz;
    if (wx < xMin) xMin = wx; if (wx > xMax) xMax = wx;
    if (wy < yMin) yMin = wy; if (wy > yMax) yMax = wy;
    if (wz < zMin) zMin = wz; if (wz > zMax) zMax = wz;
  }
  if (!Number.isFinite(xMin)) return null;

  const triCount = fm.indices.length / 3;
  const indices = vCount > 65535 ? new Uint32Array(fm.indices) : new Uint16Array(fm.indices);
  const faceNormals = new Float32Array(triCount * 3);
  const validTri = new Uint8Array(triCount);
  const span = Math.max(xMax - xMin, yMax - yMin, zMax - zMin, 1);
  const cellSize = clamp(span / 28, 1.5, 10);
  const invCell = 1 / cellSize;
  const grid = new Map();

  // Precompute unit face normals, skip zero-area/degenerate triangles, build edge map
  // so smooth internal edges (dihedral dot >= 0.35) never snag rolling/walking spheres.
  const edgeMap = new Map();
  for (let t = 0; t < triCount; t++) {
    const i0 = indices[t * 3], i1 = indices[t * 3 + 1], i2 = indices[t * 3 + 2];
    if (i0 === i1 || i1 === i2 || i0 === i2) continue;
    const a = i0 * 3, b = i1 * 3, c = i2 * 3;
    const ax = worldPos[a], ay = worldPos[a + 1], az = worldPos[a + 2];
    const bx = worldPos[b], by = worldPos[b + 1], bz = worldPos[b + 2];
    const cx = worldPos[c], cy = worldPos[c + 1], cz = worldPos[c + 2];
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    const fl = Math.hypot(fx, fy, fz);
    if (fl < 1e-7 || !Number.isFinite(fl)) continue;
    faceNormals[t * 3] = fx / fl;
    faceNormals[t * 3 + 1] = fy / fl;
    faceNormals[t * 3 + 2] = fz / fl;
    validTri[t] = 1;

    const edges = [[i0, i1, 0], [i1, i2, 1], [i2, i0, 2]];
    for (let e = 0; e < 3; e++) {
      const u = edges[e][0], v = edges[e][1];
      const k = edgeKey(u, v);
      let list = edgeMap.get(k);
      if (!list) { list = []; edgeMap.set(k, list); }
      if (list.length < 6) list.push(t, edges[e][2]);
    }

    const minX = Math.floor(Math.min(ax, bx, cx) * invCell);
    const maxX = Math.floor(Math.max(ax, bx, cx) * invCell);
    const minY = Math.floor(Math.min(ay, by, cy) * invCell);
    const maxY = Math.floor(Math.max(ay, by, cy) * invCell);
    const minZ = Math.floor(Math.min(az, bz, cz) * invCell);
    const maxZ = Math.floor(Math.max(az, bz, cz) * invCell);
    for (let ix = minX; ix <= maxX; ix++) {
      for (let iy = minY; iy <= maxY; iy++) {
        for (let iz = minZ; iz <= maxZ; iz++) {
          const k = cellHash(ix, iy, iz);
          let bucket = grid.get(k);
          if (!bucket) { bucket = []; grid.set(k, bucket); }
          bucket.push(t);
        }
      }
    }
  }

  // Mark smooth internal edges (shared by exactly 2 valid triangles with dot >= 0.35).
  const internalEdgeMask = new Uint8Array(triCount);
  const vertSharp = new Uint8Array(vCount);
  for (const list of edgeMap.values()) {
    if (list.length === 4) {
      const t0 = list[0], e0 = list[1], t1 = list[2], e1 = list[3];
      const dot =
        faceNormals[t0 * 3] * faceNormals[t1 * 3] +
        faceNormals[t0 * 3 + 1] * faceNormals[t1 * 3 + 1] +
        faceNormals[t0 * 3 + 2] * faceNormals[t1 * 3 + 2];
      if (dot >= 0.35) {
        internalEdgeMask[t0] |= 1 << e0;
        internalEdgeMask[t1] |= 1 << e1;
        continue;
      }
    }
    // Boundary or sharp crease edge -> mark both endpoints sharp.
    const t0 = list[0], e0 = list[1];
    vertSharp[indices[t0 * 3 + e0]] = 1;
    vertSharp[indices[t0 * 3 + ((e0 + 1) % 3)]] = 1;
  }
  const smoothVert = new Uint8Array(vCount);
  for (let v = 0; v < vCount; v++) smoothVert[v] = vertSharp[v] ? 0 : 1;

  return {
    triMesh: true,
    zone: true,
    mesh,
    worldPos,
    indices,
    triCount,
    faceNormals,
    internalEdgeMask,
    smoothVert,
    grid,
    cellSize,
    invCell,
    xMin, xMax, yMin, yMax, zMin, zMax,
    friction: piece.grip ?? 0.8,
    gravity: piece.gravity ?? 1,
    bounce: piece.bounce ?? 0.2,
    type: piece.material ?? 0,
    sound: piece.surfaceSound ?? null,
    seenStamp: new Uint32Array(triCount),
    stamp: 0,
  };
}

// Ericson, Real-Time Collision Detection §5.1.5 closest point on triangle to point P.
// Returns { feature: 0=interior | 1=edge | 2=vertex, subIdx: edge/vertex index 0..2 }
const triHitInfo = { x: 0, y: 0, z: 0, feature: 0, subIdx: -1 };
function closestPointOnTriangle(px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz, out) {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const acx = cx - ax, acy = cy - ay, acz = cz - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) { out.x = ax; out.y = ay; out.z = az; out.feature = 2; out.subIdx = 0; return; }

  const bpx = px - bx, bpy = py - by, bpz = pz - bz;
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) { out.x = bx; out.y = by; out.z = bz; out.feature = 2; out.subIdx = 1; return; }

  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    out.x = ax + v * abx; out.y = ay + v * aby; out.z = az + v * abz;
    out.feature = 1; out.subIdx = 0;
    return;
  }

  const cpx = px - cx, cpy = py - cy, cpz = pz - cz;
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) { out.x = cx; out.y = cy; out.z = cz; out.feature = 2; out.subIdx = 2; return; }

  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    out.x = ax + w * acx; out.y = ay + w * acy; out.z = az + w * acz;
    out.feature = 1; out.subIdx = 2;
    return;
  }

  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && (d4 - d3) >= 0 && (d5 - d6) >= 0) {
    const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    out.x = bx + w * (cx - bx); out.y = by + w * (cy - by); out.z = bz + w * (cz - bz);
    out.feature = 1; out.subIdx = 1;
    return;
  }

  const denom = 1 / (va + vb + vc);
  const v = vb * denom, w = vc * denom;
  out.x = ax + abx * v + acx * w;
  out.y = ay + aby * v + acy * w;
  out.z = az + abz * v + acz * w;
  out.feature = 0; out.subIdx = -1;
}

function pointInTriangle(px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz) {
  const v0x = cx - ax, v0y = cy - ay, v0z = cz - az;
  const v1x = bx - ax, v1y = by - ay, v1z = bz - az;
  const v2x = px - ax, v2y = py - ay, v2z = pz - az;
  const d00 = v0x * v0x + v0y * v0y + v0z * v0z;
  const d01 = v0x * v1x + v0y * v1y + v0z * v1z;
  const d02 = v0x * v2x + v0y * v2y + v0z * v2z;
  const d11 = v1x * v1x + v1y * v1y + v1z * v1z;
  const d12 = v1x * v2x + v1y * v2y + v1z * v2z;
  const denom = d00 * d11 - d01 * d01;
  if (denom < 1e-12) return false;
  const inv = 1 / denom;
  const u = (d11 * d02 - d01 * d12) * inv;
  const v = (d00 * d12 - d01 * d02) * inv;
  return u >= -1e-4 && v >= -1e-4 && (u + v) <= 1.0001;
}

/**
 * Multi-contact sphere-vs-triMesh query for iterative depenetration in physics.js.
 * Populates/reuses objects in `outContacts[0..n-1]`, sorted deepest-first:
 *   { tri, depth, dist, feature, internalEdge, nx, ny, nz, fnx, fny, fnz, cx, cy, cz }
 * Smooth internal edges & vertices resolve along the oriented face normal (zero snagging),
 * and `refPos` keeps single-layer sheets consistently oriented to the approach side.
 */
export function triMeshContacts(p, radius, field, outContacts, maxContacts = 16, refPos = null) {
  if (
    !field?.faceNormals ||
    p.x + radius < field.xMin || p.x - radius > field.xMax ||
    p.y + radius < field.yMin || p.y - radius > field.yMax ||
    p.z + radius < field.zMin || p.z - radius > field.zMax
  ) return 0;

  const { worldPos, indices, faceNormals, internalEdgeMask, smoothVert, grid, invCell, seenStamp, triCount } = field;
  const minX = Math.floor((p.x - radius) * invCell), maxX = Math.floor((p.x + radius) * invCell);
  const minY = Math.floor((p.y - radius) * invCell), maxY = Math.floor((p.y + radius) * invCell);
  const minZ = Math.floor((p.z - radius) * invCell), maxZ = Math.floor((p.z + radius) * invCell);
  const cellSpan = (maxX - minX + 1) * (maxY - minY + 1) * (maxZ - minZ + 1);
  const rSq = radius * radius;
  const useAll = cellSpan > triCount;
  const stamp = ++field.stamp;
  if (stamp === 0xffffffff) { seenStamp.fill(0); field.stamp = 1; }
  const curStamp = field.stamp;
  const limit = Math.max(1, maxContacts | 0);
  let count = 0;

  const testTri = t => {
    if (seenStamp[t] === curStamp) return;
    seenStamp[t] = curStamp;
    const ufx = faceNormals[t * 3], ufy = faceNormals[t * 3 + 1], ufz = faceNormals[t * 3 + 2];
    if (ufx === 0 && ufy === 0 && ufz === 0) return;
    const i0 = indices[t * 3], i1 = indices[t * 3 + 1], i2 = indices[t * 3 + 2];
    const a = i0 * 3, b = i1 * 3, c = i2 * 3;
    const ax = worldPos[a], ay = worldPos[a + 1], az = worldPos[a + 2];
    const bx = worldPos[b], by = worldPos[b + 1], bz = worldPos[b + 2];
    const cx = worldPos[c], cy = worldPos[c + 1], cz = worldPos[c + 2];
    closestPointOnTriangle(p.x, p.y, p.z, ax, ay, az, bx, by, bz, cx, cy, cz, triHitInfo);
    const dx = p.x - triHitInfo.x, dy = p.y - triHitInfo.y, dz = p.z - triHitInfo.z;
    const dSq = dx * dx + dy * dy + dz * dz;
    if (dSq >= rSq) return;

    const signedDist = (p.x - ax) * ufx + (p.y - ay) * ufy + (p.z - az) * ufz;
    let side;
    if (refPos) {
      const refSigned = (refPos.x - ax) * ufx + (refPos.y - ay) * ufy + (refPos.z - az) * ufz;
      side = Math.abs(refSigned) > 1e-5 ? (refSigned >= 0 ? 1 : -1) : (signedDist >= 0 ? 1 : -1);
    } else {
      side = signedDist >= 0 ? 1 : -1;
    }
    const fnx = ufx * side, fny = ufy * side, fnz = ufz * side;
    const pPlaneDist = signedDist * side;
    const dist = Math.sqrt(dSq);
    const feature = triHitInfo.feature;
    const subIdx = triHitInfo.subIdx;
    const internalEdge = feature === 1 && (internalEdgeMask[t] & (1 << subIdx)) !== 0;
    const isSmoothVert = feature === 2 && smoothVert[indices[t * 3 + subIdx]] === 1;

    let nx, ny, nz, depth, outDist;
    if (feature === 0 || internalEdge || isSmoothVert) {
      nx = fnx; ny = fny; nz = fnz;
      depth = pPlaneDist < 0 ? radius - pPlaneDist : radius - dist;
      outDist = pPlaneDist < 0 ? pPlaneDist : dist;
    } else if (dist > 1e-6) {
      nx = dx / dist; ny = dy / dist; nz = dz / dist;
      if (refPos && pPlaneDist < 0 && (nx * fnx + ny * fny + nz * fnz) < 0) {
        nx = fnx; ny = fny; nz = fnz;
        depth = radius - pPlaneDist;
        outDist = pPlaneDist;
      } else {
        depth = radius - dist;
        outDist = dist;
      }
    } else {
      nx = fnx; ny = fny; nz = fnz;
      depth = radius;
      outDist = 0;
    }
    if (depth <= 0) return;

    // Insert into top-`limit` deepest-first list (reusing pre-allocated contact slots).
    let slot;
    if (count < limit) {
      slot = outContacts[count];
      if (!slot) {
        slot = { tri: 0, depth: 0, dist: 0, feature: 0, internalEdge: false, nx: 0, ny: 1, nz: 0, fnx: 0, fny: 1, fnz: 0, cx: 0, cy: 0, cz: 0 };
        outContacts[count] = slot;
      }
      count++;
    } else if (depth <= outContacts[limit - 1].depth) {
      return;
    } else {
      slot = outContacts[limit - 1];
    }
    slot.tri = t;
    slot.depth = depth;
    slot.dist = outDist;
    slot.feature = feature;
    slot.internalEdge = internalEdge || isSmoothVert;
    slot.nx = nx; slot.ny = ny; slot.nz = nz;
    slot.fnx = fnx; slot.fny = fny; slot.fnz = fnz;
    slot.cx = triHitInfo.x; slot.cy = triHitInfo.y; slot.cz = triHitInfo.z;
    // Bubble slot up to maintain descending depth order.
    let idxPos = count - 1;
    while (idxPos > 0 && outContacts[idxPos].depth > outContacts[idxPos - 1].depth) {
      const tmpSlot = outContacts[idxPos];
      outContacts[idxPos] = outContacts[idxPos - 1];
      outContacts[idxPos - 1] = tmpSlot;
      idxPos--;
    }
  };

  if (useAll) {
    for (let t = 0; t < triCount; t++) testTri(t);
  } else {
    for (let ix = minX; ix <= maxX; ix++) {
      for (let iy = minY; iy <= maxY; iy++) {
        for (let iz = minZ; iz <= maxZ; iz++) {
          const bucket = grid.get(cellHash(ix, iy, iz));
          if (!bucket) continue;
          for (let k = 0; k < bucket.length; k++) testTri(bucket[k]);
        }
      }
    }
  }
  return count;
}

const singleContactScratch = [null];
export function triMeshContact(p, radius, field, out, refPos = null) {
  const n = triMeshContacts(p, radius, field, singleContactScratch, 1, refPos);
  if (!n) return 0;
  const c = singleContactScratch[0];
  out.set(c.nx, c.ny, c.nz);
  return c.depth;
}

// Exact ray-vs-sphere hit test returning smallest approaching t in [0, maxT], or -1.
function sweepVertexHit(fx, fy, fz, mx, my, mz, vx, vy, vz, r, maxT) {
  const ox = fx - vx, oy = fy - vy, oz = fz - vz;
  const a = mx * mx + my * my + mz * mz;
  if (a < 1e-12) return -1;
  const b = ox * mx + oy * my + oz * mz;
  if (b >= -1e-9) return -1; // moving away from vertex
  const c = ox * ox + oy * oy + oz * oz - r * r;
  if (c <= 0) return -1;
  const disc = b * b - a * c;
  if (disc < 0) return -1;
  const t = (-b - Math.sqrt(disc)) / a;
  return (t >= 0 && t <= maxT) ? t : -1;
}

// Exact ray-vs-edge-cylinder hit test (open cylinder body, vertices handle caps).
const edgeHitOut = { t: -1, nx: 0, ny: 1, nz: 0 };
function sweepEdgeHit(fx, fy, fz, mx, my, mz, ax, ay, az, bx, by, bz, r, maxT) {
  const ex = bx - ax, ey = by - ay, ez = bz - az;
  const ee = ex * ex + ey * ey + ez * ez;
  if (ee < 1e-12) return false;
  const ox = fx - ax, oy = fy - ay, oz = fz - az;
  const em = ex * mx + ey * my + ez * mz;
  const eo = ex * ox + ey * oy + ez * oz;
  const invEE = 1 / ee;
  const dmX = mx - ex * (em * invEE), dmY = my - ey * (em * invEE), dmZ = mz - ez * (em * invEE);
  const doX = ox - ex * (eo * invEE), doY = oy - ey * (eo * invEE), doZ = oz - ez * (eo * invEE);
  const a = dmX * dmX + dmY * dmY + dmZ * dmZ;
  if (a < 1e-12) return false;
  const b = dmX * doX + dmY * doY + dmZ * doZ;
  if (b >= -1e-9) return false; // moving away from edge axis
  const c = doX * doX + doY * doY + doZ * doZ - r * r;
  if (c <= 0) return false;
  const disc = b * b - a * c;
  if (disc < 0) return false;
  const t = (-b - Math.sqrt(disc)) / a;
  if (t < 0 || t > maxT) return false;
  const u = (eo + em * t) * invEE;
  if (u < 0 || u > 1) return false;
  const nx = doX + dmX * t, ny = doY + dmY * t, nz = doZ + dmZ * t;
  const nl = Math.hypot(nx, ny, nz);
  if (nl < 1e-8) return false;
  edgeHitOut.t = t;
  edgeHitOut.nx = nx / nl;
  edgeHitOut.ny = ny / nl;
  edgeHitOut.nz = nz / nl;
  return true;
}

/**
 * Exact continuous swept sphere (radius > 0) or exact ray (radius === 0) vs triMesh.
 * Returns fraction t in [0, 1] of the first approaching hit, or -1 if none.
 * Sets `outHit` to exact lerp(from, to, t) (no baked-in epsilon) and `outNormal` to
 * unit normal oriented toward the approach side (smooth face normal on interior / internal edges).
 */
export function triMeshSweep(from, to, radius, field, outHit, outNormal) {
  if (!field?.faceNormals) return -1;
  const r = Math.max(0, radius);
  const minFX = Math.min(from.x, to.x) - r, maxFX = Math.max(from.x, to.x) + r;
  const minFY = Math.min(from.y, to.y) - r, maxFY = Math.max(from.y, to.y) + r;
  const minFZ = Math.min(from.z, to.z) - r, maxFZ = Math.max(from.z, to.z) + r;
  if (
    maxFX < field.xMin || minFX > field.xMax ||
    maxFY < field.yMin || minFY > field.yMax ||
    maxFZ < field.zMin || minFZ > field.zMax
  ) return -1;

  const mx = to.x - from.x, my = to.y - from.y, mz = to.z - from.z;
  if (mx * mx + my * my + mz * mz < 1e-12) return -1;

  const { worldPos, indices, faceNormals, internalEdgeMask, smoothVert, grid, invCell, seenStamp, triCount } = field;
  const minX = Math.floor(minFX * invCell), maxX = Math.floor(maxFX * invCell);
  const minY = Math.floor(minFY * invCell), maxY = Math.floor(maxFY * invCell);
  const minZ = Math.floor(minFZ * invCell), maxZ = Math.floor(maxFZ * invCell);
  const cellSpan = (maxX - minX + 1) * (maxY - minY + 1) * (maxZ - minZ + 1);
  const useAll = cellSpan > triCount;
  const stamp = ++field.stamp;
  if (stamp === 0xffffffff) { seenStamp.fill(0); field.stamp = 1; }
  const curStamp = field.stamp;

  let bestT = Infinity;
  let bnx = 0, bny = 1, bnz = 0;

  const testTri = t => {
    if (seenStamp[t] === curStamp) return;
    seenStamp[t] = curStamp;
    const ufx = faceNormals[t * 3], ufy = faceNormals[t * 3 + 1], ufz = faceNormals[t * 3 + 2];
    if (ufx === 0 && ufy === 0 && ufz === 0) return;

    const i0 = indices[t * 3], i1 = indices[t * 3 + 1], i2 = indices[t * 3 + 2];
    const a = i0 * 3, b = i1 * 3, c = i2 * 3;
    const ax = worldPos[a], ay = worldPos[a + 1], az = worldPos[a + 2];
    const bx = worldPos[b], by = worldPos[b + 1], bz = worldPos[b + 2];
    const cx = worldPos[c], cy = worldPos[c + 1], cz = worldPos[c + 2];

    // Fast AABB rejection against current sweep bounds.
    if (
      Math.max(ax, bx, cx) < minFX || Math.min(ax, bx, cx) > maxFX ||
      Math.max(ay, by, cy) < minFY || Math.min(ay, by, cy) > maxFY ||
      Math.max(az, bz, cz) < minFZ || Math.min(az, bz, cz) > maxFZ
    ) return;

    const s0 = (from.x - ax) * ufx + (from.y - ay) * ufy + (from.z - az) * ufz;
    const s1 = (to.x - ax) * ufx + (to.y - ay) * ufy + (to.z - az) * ufz;
    const side = Math.abs(s0) > 1e-6 ? (s0 >= 0 ? 1 : -1) : (s1 < 0 ? 1 : (s1 > 0 ? -1 : 1));
    const fnx = ufx * side, fny = ufy * side, fnz = ufz * side;
    const d0 = s0 * side, d1 = s1 * side;
    if (d0 > r && d1 > r) return;
    if (d0 < -r && d1 < -r) return;

    const vn = mx * fnx + my * fny + mz * fnz;
    const capT = bestT <= 1 ? bestT : 1;

    // 1) Interior plane hit (handles both swept sphere slab and exact ray crossing).
    if (vn < -1e-7) {
      if (d0 >= r && d1 <= r) {
        const tHit = (r - d0) / vn;
        if (tHit >= 0 && tHit <= capT) {
          const hx = from.x + mx * tHit - fnx * r;
          const hy = from.y + my * tHit - fny * r;
          const hz = from.z + mz * tHit - fnz * r;
          if (pointInTriangle(hx, hy, hz, ax, ay, az, bx, by, bz, cx, cy, cz)) {
            bestT = tHit;
            bnx = fnx; bny = fny; bnz = fnz;
          }
        }
      } else if (d0 < r && d0 >= -1e-5) {
        // Already inside skin radius and approaching the plane: stop immediately on the approach side.
        const tPlane = d1 <= 0 ? Math.max(0, -d0 / vn) : 0;
        const hx = d1 <= 0 ? from.x + mx * tPlane : from.x - fnx * d0;
        const hy = d1 <= 0 ? from.y + my * tPlane : from.y - fny * d0;
        const hz = d1 <= 0 ? from.z + mz * tPlane : from.z - fnz * d0;
        if (pointInTriangle(hx, hy, hz, ax, ay, az, bx, by, bz, cx, cy, cz)) {
          const stopT = 0;
          if (stopT < bestT) {
            bestT = stopT;
            bnx = fnx; bny = fny; bnz = fnz;
          }
        }
      }
    }

    if (r <= 1e-6) return;

    // 2) Edge capsule hits (ab=0, bc=1, ca=2) — skip smooth internal edges when moving parallel/away
    const iMask = internalEdgeMask[t];
    const checkEdge = (x0, y0, z0, x1, y1, z1, eIdx) => {
      const isInternal = (iMask & (1 << eIdx)) !== 0;
      if (isInternal && vn >= -1e-6) return;
      const limitT = bestT <= 1 ? bestT : 1;
      if (!sweepEdgeHit(from.x, from.y, from.z, mx, my, mz, x0, y0, z0, x1, y1, z1, r, limitT)) return;
      if (edgeHitOut.t < bestT) {
        bestT = edgeHitOut.t;
        if (isInternal) {
          bnx = fnx; bny = fny; bnz = fnz;
        } else {
          bnx = edgeHitOut.nx; bny = edgeHitOut.ny; bnz = edgeHitOut.nz;
        }
      }
    };
    checkEdge(ax, ay, az, bx, by, bz, 0);
    checkEdge(bx, by, bz, cx, cy, cz, 1);
    checkEdge(cx, cy, cz, ax, ay, az, 2);

    // 3) Vertex sphere hits (a=0, b=1, c=2) — skip smooth interior vertices when moving parallel/away
    const checkVert = (vx, vy, vz, vi) => {
      const isSmooth = smoothVert[vi] === 1;
      if (isSmooth && vn >= -1e-6) return;
      const limitT = bestT <= 1 ? bestT : 1;
      const vt = sweepVertexHit(from.x, from.y, from.z, mx, my, mz, vx, vy, vz, r, limitT);
      if (vt < 0 || vt >= bestT) return;
      bestT = vt;
      if (isSmooth) {
        bnx = fnx; bny = fny; bnz = fnz;
      } else {
        const nx = from.x + mx * vt - vx;
        const ny = from.y + my * vt - vy;
        const nz = from.z + mz * vt - vz;
        const nl = Math.hypot(nx, ny, nz) || 1;
        bnx = nx / nl; bny = ny / nl; bnz = nz / nl;
      }
    };
    checkVert(ax, ay, az, i0);
    checkVert(bx, by, bz, i1);
    checkVert(cx, cy, cz, i2);
  };

  if (useAll) {
    for (let t = 0; t < triCount; t++) testTri(t);
  } else {
    for (let ix = minX; ix <= maxX; ix++) {
      for (let iy = minY; iy <= maxY; iy++) {
        for (let iz = minZ; iz <= maxZ; iz++) {
          const bucket = grid.get(cellHash(ix, iy, iz));
          if (!bucket) continue;
          for (let k = 0; k < bucket.length; k++) testTri(bucket[k]);
        }
      }
    }
  }

  if (bestT > 1) return -1;
  outHit.set(from.x + mx * bestT, from.y + my * bestT, from.z + mz * bestT);
  outNormal.set(bnx, bny, bnz);
  return bestT;
}
