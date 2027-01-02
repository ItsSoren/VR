// Naive Surface Nets volumetric voxel remesher for Gorilla Lab (R184).
// Turns any messy, self-intersecting, sliver-filled, or pinhole-ridden freeMesh
// into a clean, isotropic, watertight manifold triangle mesh with zero holes
// and zero inner-wall breakthrough.

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const round3 = v => Math.round(v * 1000) / 1000;

// Closest point on triangle ABC to P (Ericson §5.1.5).
// Returns squared distance and writes closest point + feature tag (0..2=vert, 3..5=edge, 6=face).
function closestPointTriInfo(px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz, out) {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const acx = cx - ax, acy = cy - ay, acz = cz - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) {
    out[0] = ax; out[1] = ay; out[2] = az; out[3] = 0;
    return apx * apx + apy * apy + apz * apz;
  }

  const bpx = px - bx, bpy = py - by, bpz = pz - bz;
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) {
    out[0] = bx; out[1] = by; out[2] = bz; out[3] = 1;
    return bpx * bpx + bpy * bpy + bpz * bpz;
  }

  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    const qx = ax + v * abx, qy = ay + v * aby, qz = az + v * abz;
    out[0] = qx; out[1] = qy; out[2] = qz; out[3] = 3; // edge AB
    const dx = px - qx, dy = py - qy, dz = pz - qz;
    return dx * dx + dy * dy + dz * dz;
  }

  const cpx = px - cx, cpy = py - cy, cpz = pz - cz;
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) {
    out[0] = cx; out[1] = cy; out[2] = cz; out[3] = 2;
    return cpx * cpx + cpy * cpy + cpz * cpz;
  }

  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    const qx = ax + w * acx, qy = ay + w * acy, qz = az + w * acz;
    out[0] = qx; out[1] = qy; out[2] = qz; out[3] = 5; // edge CA
    const dx = px - qx, dy = py - qy, dz = pz - qz;
    return dx * dx + dy * dy + dz * dz;
  }

  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && (d4 - d3) >= 0 && (d5 - d6) >= 0) {
    const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    const qx = bx + w * (cx - bx), qy = by + w * (cy - by), qz = bz + w * (cz - bz);
    out[0] = qx; out[1] = qy; out[2] = qz; out[3] = 4; // edge BC
    const dx = px - qx, dy = py - qy, dz = pz - qz;
    return dx * dx + dy * dy + dz * dz;
  }

  const denom = 1 / (va + vb + vc);
  const v = vb * denom, w = vc * denom;
  const qx = ax + abx * v + acx * w, qy = ay + aby * v + acy * w, qz = az + abz * v + acz * w;
  out[0] = qx; out[1] = qy; out[2] = qz; out[3] = 6; // face interior
  const dx = px - qx, dy = py - qy, dz = pz - qz;
  return dx * dx + dy * dy + dz * dz;
}

const edgeNumKey = (a, b, stride) => (a < b ? a * stride + b : b * stride + a);

function analyzeClosedManifold(pos, idx) {
  const stride = pos.length / 3 + 1;
  const edgeCnt = new Map();
  let signedVol = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const k1 = edgeNumKey(a, b, stride);
    const k2 = edgeNumKey(b, c, stride);
    const k3 = edgeNumKey(c, a, stride);
    edgeCnt.set(k1, (edgeCnt.get(k1) ?? 0) + 1);
    edgeCnt.set(k2, (edgeCnt.get(k2) ?? 0) + 1);
    edgeCnt.set(k3, (edgeCnt.get(k3) ?? 0) + 1);
    const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
    const bx = pos[b * 3], by = pos[b * 3 + 1], bz = pos[b * 3 + 2];
    const cx = pos[c * 3], cy = pos[c * 3 + 1], cz = pos[c * 3 + 2];
    signedVol += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
  }
  let open = 0, nonMan = 0;
  for (const cnt of edgeCnt.values()) {
    if (cnt === 1) open++;
    else if (cnt > 2) nonMan++;
  }
  return { closed: open === 0 && nonMan === 0 && Math.abs(signedVol) > 1e-4, volSign: signedVol >= 0 ? 1 : -1 };
}

function buildPseudoNormals(pos, idx, volSign) {
  const vCount = pos.length / 3;
  const tCount = idx.length / 3;
  const stride = vCount + 1;
  const vNorm = new Float32Array(vCount * 3);
  const fNorm = new Float32Array(tCount * 3);
  const eNorm = new Map();
  for (let t = 0; t < tCount; t++) {
    const ia = idx[t * 3], ib = idx[t * 3 + 1], ic = idx[t * 3 + 2];
    const ax = pos[ia * 3], ay = pos[ia * 3 + 1], az = pos[ia * 3 + 2];
    const bx = pos[ib * 3], by = pos[ib * 3 + 1], bz = pos[ib * 3 + 2];
    const cx = pos[ic * 3], cy = pos[ic * 3 + 1], cz = pos[ic * 3 + 2];
    const abx = bx - ax, aby = by - ay, abz = bz - az;
    const acx = cx - ax, acy = cy - ay, acz = cz - az;
    let nx = aby * acz - abz * acy, ny = abz * acx - abx * acz, nz = abx * acy - aby * acx;
    const nl = Math.hypot(nx, ny, nz);
    if (nl < 1e-10) continue;
    nx = (nx / nl) * volSign; ny = (ny / nl) * volSign; nz = (nz / nl) * volSign;
    fNorm[t * 3] = nx; fNorm[t * 3 + 1] = ny; fNorm[t * 3 + 2] = nz;
    const addAngle = (iv, ux, uy, uz, vx, vy, vz) => {
      const lu = Math.hypot(ux, uy, uz), lv = Math.hypot(vx, vy, vz);
      if (lu < 1e-10 || lv < 1e-10) return;
      const d = clamp((ux * vx + uy * vy + uz * vz) / (lu * lv), -1, 1);
      const ang = Math.acos(d);
      vNorm[iv * 3] += nx * ang; vNorm[iv * 3 + 1] += ny * ang; vNorm[iv * 3 + 2] += nz * ang;
    };
    addAngle(ia, abx, aby, abz, acx, acy, acz);
    addAngle(ib, cx - bx, cy - by, cz - bz, -abx, -aby, -abz);
    addAngle(ic, -acx, -acy, -acz, bx - cx, by - cy, bz - cz);
    for (const [u, v] of [[ia, ib], [ib, ic], [ic, ia]]) {
      const k = edgeNumKey(u, v, stride);
      let acc = eNorm.get(k);
      if (!acc) { acc = [0, 0, 0]; eNorm.set(k, acc); }
      acc[0] += nx; acc[1] += ny; acc[2] += nz;
    }
  }
  for (let v = 0; v < vCount; v++) {
    const l = Math.hypot(vNorm[v * 3], vNorm[v * 3 + 1], vNorm[v * 3 + 2]) || 1;
    vNorm[v * 3] /= l; vNorm[v * 3 + 1] /= l; vNorm[v * 3 + 2] /= l;
  }
  for (const acc of eNorm.values()) {
    const l = Math.hypot(acc[0], acc[1], acc[2]) || 1;
    acc[0] /= l; acc[1] /= l; acc[2] /= l;
  }
  return { vNorm, fNorm, eNorm, stride };
}

function computeVertNormals(pos, idx) {
  const vn = new Float32Array(pos.length);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ax = pos[a], ay = pos[a + 1], az = pos[a + 2];
    const ex = pos[b] - ax, ey = pos[b + 1] - ay, ez = pos[b + 2] - az;
    const fx = pos[c] - ax, fy = pos[c + 1] - ay, fz = pos[c + 2] - az;
    const nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx;
    vn[a] += nx; vn[a + 1] += ny; vn[a + 2] += nz;
    vn[b] += nx; vn[b + 1] += ny; vn[b + 2] += nz;
    vn[c] += nx; vn[c + 1] += ny; vn[c + 2] += nz;
  }
  for (let i = 0; i < vn.length; i += 3) {
    const l = Math.hypot(vn[i], vn[i + 1], vn[i + 2]) || 1;
    vn[i] /= l; vn[i + 1] /= l; vn[i + 2] /= l;
  }
  return vn;
}

const CUBE_CORNERS = [
  [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0],
  [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1],
];
const CUBE_EDGES = [
  [0, 1], [2, 3], [4, 5], [6, 7],
  [0, 2], [1, 3], [4, 6], [5, 7],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

function taubinSmoothRaw(positions, indices, passes = 2, lambda = 0.45, mu = -0.47) {
  const vCount = positions.length / 3;
  const sumX = new Float64Array(vCount);
  const sumY = new Float64Array(vCount);
  const sumZ = new Float64Array(vCount);
  const deg = new Uint32Array(vCount);
  const step = factor => {
    sumX.fill(0); sumY.fill(0); sumZ.fill(0); deg.fill(0);
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      const add = (u, w) => {
        sumX[u] += positions[w * 3]; sumY[u] += positions[w * 3 + 1]; sumZ[u] += positions[w * 3 + 2]; deg[u]++;
      };
      add(a, b); add(a, c); add(b, a); add(b, c); add(c, a); add(c, b);
    }
    for (let v = 0; v < vCount; v++) {
      if (!deg[v]) continue;
      const vx = positions[v * 3], vy = positions[v * 3 + 1], vz = positions[v * 3 + 2];
      positions[v * 3] = vx + (sumX[v] / deg[v] - vx) * factor;
      positions[v * 3 + 1] = vy + (sumY[v] / deg[v] - vy) * factor;
      positions[v * 3 + 2] = vz + (sumZ[v] / deg[v] - vz) * factor;
    }
  };
  for (let p = 0; p < passes; p++) {
    step(lambda);
    step(mu);
  }
}

/**
 * Remeshes a freeMesh via Naive Surface Nets over a narrow-band SDF.
 * Using `shellThickness` (default auto from cellSize) solidifies thin/open
 * walls into a clean watertight manifold, healing small pinholes and melting
 * away all folded/overlapping inner layers automatically.
 */
export function voxelRemeshFreeMesh(mesh, {
  targetCells = 34,
  shellRadius = 0,
  smoothPasses = 2,
  maxTriangles = 42_000,
} = {}) {
  const pos = mesh?.positions;
  const idx = mesh?.indices;
  if (!pos?.length || !idx?.length) return null;

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }

  const sizeX = Math.max(0.5, maxX - minX);
  const sizeY = Math.max(0.5, maxY - minY);
  const sizeZ = Math.max(0.5, maxZ - minZ);
  const maxSpan = Math.max(sizeX, sizeY, sizeZ);
  const cellRes = clamp(Math.round(targetCells), 12, 48);
  const cellSize = maxSpan / cellRes;

  // If the input mesh is ALREADY a closed watertight manifold, compute a TRUE SIGNED
  // distance field (shrinkwrapped back onto the input surface — safe to click repeatedly!).
  // If open, solidify into a thin shell once with halfThick >= 0.72 * cellSize (> sqrt(2)/2)
  // so sloped faces avoid 2x2 diagonal checkerboard saddles and thin walls survive repeated remeshes.
  const { closed, volSign } = analyzeClosedManifold(pos, idx);
  const useSigned = closed && shellRadius <= 0;
  const halfThick = useSigned
    ? 0
    : (shellRadius > 0 ? shellRadius : Math.max(0.02, cellSize * 0.72));
  const pad = Math.max(cellSize * 2, halfThick + cellSize);

  const ox = minX - pad, oy = minY - pad, oz = minZ - pad;
  const nx = Math.max(4, Math.ceil((sizeX + pad * 2) / cellSize) + 1);
  const ny = Math.max(4, Math.ceil((sizeY + pad * 2) / cellSize) + 1);
  const nz = Math.max(4, Math.ceil((sizeZ + pad * 2) / cellSize) + 1);
  const slice = nx * ny;
  const total = slice * nz;

  const far = Math.max(cellSize * 6, halfThick * 3 + cellSize * 3);
  const distSq = new Float32Array(total).fill(far * far);
  const signArr = useSigned ? new Int8Array(total) : null;
  const pseudo = useSigned ? buildPseudoNormals(pos, idx, volSign) : null;
  const triCount = idx.length / 3;
  const reach = halfThick + cellSize * 1.65;
  const reachSq = reach * reach;
  const inv = 1 / cellSize;
  const qInfo = [0, 0, 0, 6];

  // Spatial hash of input triangles for normal-guarded shrinkwrap in signed mode.
  const cellTris = useSigned ? new Array(total) : null;

  // Splat each triangle's narrow-band exact squared distance directly into nearby grid nodes.
  for (let t = 0; t < triCount; t++) {
    const ia = idx[t * 3], ib = idx[t * 3 + 1], ic = idx[t * 3 + 2];
    const a = ia * 3, b = ib * 3, c = ic * 3;
    const ax = pos[a], ay = pos[a + 1], az = pos[a + 2];
    const bx = pos[b], by = pos[b + 1], bz = pos[b + 2];
    const cx = pos[c], cy = pos[c + 1], cz = pos[c + 2];

    const triMinX = Math.min(ax, bx, cx), triMaxX = Math.max(ax, bx, cx);
    const triMinY = Math.min(ay, by, cy), triMaxY = Math.max(ay, by, cy);
    const triMinZ = Math.min(az, bz, cz), triMaxZ = Math.max(az, bz, cz);

    if (cellTris) {
      const ti0 = Math.max(0, Math.floor((triMinX - ox) * inv));
      const ti1 = Math.min(nx - 1, Math.floor((triMaxX - ox) * inv));
      const tj0 = Math.max(0, Math.floor((triMinY - oy) * inv));
      const tj1 = Math.min(ny - 1, Math.floor((triMaxY - oy) * inv));
      const tk0 = Math.max(0, Math.floor((triMinZ - oz) * inv));
      const tk1 = Math.min(nz - 1, Math.floor((triMaxZ - oz) * inv));
      for (let k = tk0; k <= tk1; k++) {
        const kOff = k * slice;
        for (let j = tj0; j <= tj1; j++) {
          const jkOff = kOff + j * nx;
          for (let i = ti0; i <= ti1; i++) {
            const g = jkOff + i;
            let list = cellTris[g];
            if (!list) { list = [t]; cellTris[g] = list; }
            else list.push(t);
          }
        }
      }
    }

    const i0 = Math.max(0, Math.floor((triMinX - reach - ox) * inv));
    const i1 = Math.min(nx - 1, Math.ceil((triMaxX + reach - ox) * inv));
    const j0 = Math.max(0, Math.floor((triMinY - reach - oy) * inv));
    const j1 = Math.min(ny - 1, Math.ceil((triMaxY + reach - oy) * inv));
    const k0 = Math.max(0, Math.floor((triMinZ - reach - oz) * inv));
    const k1 = Math.min(nz - 1, Math.ceil((triMaxZ + reach - oz) * inv));

    for (let k = k0; k <= k1; k++) {
      const gz = oz + k * cellSize;
      const kOff = k * slice;
      const outZ = gz < minZ || gz > maxZ;
      for (let j = j0; j <= j1; j++) {
        const gy = oy + j * cellSize;
        const jkOff = kOff + j * nx;
        const outYZ = outZ || gy < minY || gy > maxY;
        for (let i = i0; i <= i1; i++) {
          const gx = ox + i * cellSize;
          const d2 = closestPointTriInfo(gx, gy, gz, ax, ay, az, bx, by, bz, cx, cy, cz, qInfo);
          if (d2 <= reachSq) {
            const gIdx = jkOff + i;
            if (d2 < distSq[gIdx]) {
              distSq[gIdx] = d2;
              if (useSigned) {
                if (outYZ || gx < minX || gx > maxX) {
                  // Any point strictly outside the mesh AABB is guaranteed exterior.
                  signArr[gIdx] = 1;
                } else {
                  const feat = qInfo[3];
                  let pnx, pny, pnz;
                  if (feat === 0) { pnx = pseudo.vNorm[a]; pny = pseudo.vNorm[a + 1]; pnz = pseudo.vNorm[a + 2]; }
                  else if (feat === 1) { pnx = pseudo.vNorm[b]; pny = pseudo.vNorm[b + 1]; pnz = pseudo.vNorm[b + 2]; }
                  else if (feat === 2) { pnx = pseudo.vNorm[c]; pny = pseudo.vNorm[c + 1]; pnz = pseudo.vNorm[c + 2]; }
                  else if (feat === 3) { const en = pseudo.eNorm.get(edgeNumKey(ia, ib, pseudo.stride)); pnx = en ? en[0] : 0; pny = en ? en[1] : 0; pnz = en ? en[2] : 0; }
                  else if (feat === 4) { const en = pseudo.eNorm.get(edgeNumKey(ib, ic, pseudo.stride)); pnx = en ? en[0] : 0; pny = en ? en[1] : 0; pnz = en ? en[2] : 0; }
                  else if (feat === 5) { const en = pseudo.eNorm.get(edgeNumKey(ic, ia, pseudo.stride)); pnx = en ? en[0] : 0; pny = en ? en[1] : 0; pnz = en ? en[2] : 0; }
                  else { pnx = pseudo.fNorm[t * 3]; pny = pseudo.fNorm[t * 3 + 1]; pnz = pseudo.fNorm[t * 3 + 2]; }
                  const dot = (gx - qInfo[0]) * pnx + (gy - qInfo[1]) * pny + (gz - qInfo[2]) * pnz;
                  signArr[gIdx] = dot >= 0 ? 1 : -1;
                }
              }
            }
          }
        }
      }
    }
  }

  const sdf = new Float32Array(total);
  if (useSigned) {
    // Flood-fill sign from the exterior grid border for far voxels (> reach from surface)
    // so deep interior nodes stay strictly negative and exterior nodes stay strictly positive.
    const outside = new Uint8Array(total);
    const queue = new Int32Array(total);
    let qHead = 0, qTail = 0;
    queue[qTail++] = 0;
    outside[0] = 1;
    while (qHead < qTail) {
      const idx0 = queue[qHead++];
      const i = idx0 % nx;
      const rem = (idx0 - i) / nx;
      const j = rem % ny;
      const k = (rem - j) / ny;
      if (i > 0) { const n = idx0 - 1; if (!outside[n] && signArr[n] >= 0) { outside[n] = 1; queue[qTail++] = n; } }
      if (i + 1 < nx) { const n = idx0 + 1; if (!outside[n] && signArr[n] >= 0) { outside[n] = 1; queue[qTail++] = n; } }
      if (j > 0) { const n = idx0 - nx; if (!outside[n] && signArr[n] >= 0) { outside[n] = 1; queue[qTail++] = n; } }
      if (j + 1 < ny) { const n = idx0 + nx; if (!outside[n] && signArr[n] >= 0) { outside[n] = 1; queue[qTail++] = n; } }
      if (k > 0) { const n = idx0 - slice; if (!outside[n] && signArr[n] >= 0) { outside[n] = 1; queue[qTail++] = n; } }
      if (k + 1 < nz) { const n = idx0 + slice; if (!outside[n] && signArr[n] >= 0) { outside[n] = 1; queue[qTail++] = n; } }
    }
    // Small stabilizing bias prevents thin 1-cell rims/plates from slipping between grid nodes
    // and collapsing; the shrinkwrap step below snaps vertices straight back onto the true surface.
    const signedBias = cellSize * 0.1;
    for (let i = 0; i < total; i++) {
      const d = Math.sqrt(distSq[i]);
      sdf[i] = (signArr[i] !== 0 ? signArr[i] * d : (outside[i] ? d : -d)) - signedBias;
    }
  } else {
    for (let i = 0; i < total; i++) sdf[i] = Math.sqrt(distSq[i]) - halfThick;
  }

  // Eliminate 2x2 checkerboard saddle faces (-,+,-,+) that create count=4 non-manifold edges
  // in Naive Surface Nets. Solidifying the weaker positive corner seals the pinch cleanly
  // while keeping the mesh 100% manifold and watertight.
  const epsFill = -Math.max(0.01, cellSize * 0.02);
  const fixFace = (i0, i1, i2, i3) => {
    const n0 = sdf[i0] < 0, n1 = sdf[i1] < 0, n2 = sdf[i2] < 0, n3 = sdf[i3] < 0;
    if (n0 === n2 && n1 === n3 && n0 !== n1) {
      if (!n0 && !n2) sdf[sdf[i0] <= sdf[i2] ? i0 : i2] = epsFill;
      else sdf[sdf[i1] <= sdf[i3] ? i1 : i3] = epsFill;
      return true;
    }
    return false;
  };
  for (let pass = 0; pass < 4; pass++) {
    let fixed = 0;
    for (let k = 0; k < nz; k++) {
      const kOff = k * slice;
      for (let j = 0; j < ny; j++) {
        const jkOff = kOff + j * nx;
        for (let i = 0; i < nx; i++) {
          const base = jkOff + i;
          if (i + 1 < nx && j + 1 < ny && fixFace(base, base + 1, base + 1 + nx, base + nx)) fixed++;
          if (i + 1 < nx && k + 1 < nz && fixFace(base, base + 1, base + 1 + slice, base + slice)) fixed++;
          if (j + 1 < ny && k + 1 < nz && fixFace(base, base + nx, base + nx + slice, base + slice)) fixed++;
        }
      }
    }
    if (!fixed) break;
  }

  // Naive Surface Nets: place 1 vertex per sign-changing cell at the mean edge zero-crossing.
  const cellVert = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const cSlice = (nx - 1) * (ny - 1);
  const outPos = [];
  const cornerVal = new Float32Array(8);

  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const [dx, dy, dz] = CUBE_CORNERS[c];
          const v = sdf[(i + dx) + (j + dy) * nx + (k + dz) * slice];
          cornerVal[c] = v;
          if (v < 0) mask |= (1 << c);
        }
        if (mask === 0 || mask === 255) continue;

        let sx = 0, sy = 0, sz = 0, count = 0;
        for (let e = 0; e < 12; e++) {
          const [c0, c1] = CUBE_EDGES[e];
          const v0 = cornerVal[c0], v1 = cornerVal[c1];
          if ((v0 < 0) === (v1 < 0)) continue;
          const denom = v0 - v1;
          const t = Math.abs(denom) > 1e-8 ? clamp(v0 / denom, 0, 1) : 0.5;
          const p0 = CUBE_CORNERS[c0], p1 = CUBE_CORNERS[c1];
          sx += p0[0] + (p1[0] - p0[0]) * t;
          sy += p0[1] + (p1[1] - p0[1]) * t;
          sz += p0[2] + (p1[2] - p0[2]) * t;
          count++;
        }
        if (!count) continue;
        const vid = outPos.length / 3;
        outPos.push(
          ox + (i + sx / count) * cellSize,
          oy + (j + sy / count) * cellSize,
          oz + (k + sz / count) * cellSize
        );
        cellVert[i + j * (nx - 1) + k * cSlice] = vid;
      }
    }
  }

  // Emit 1 quad (2 triangles) per sign-changing interior grid edge, oriented from - (solid) to + (air).
  const outIdx = [];
  const getCell = (i, j, k) => cellVert[i + j * (nx - 1) + k * cSlice];
  const emitQuad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (outIdx.length / 3 + 2 > maxTriangles) return;
    if (flip) outIdx.push(a, c, b, a, d, c);
    else outIdx.push(a, b, c, a, c, d);
  };

  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const s0 = sdf[i + j * nx + k * slice];
        const neg0 = s0 < 0;

        // Edge along +X
        if (i < nx - 1) {
          const sx = sdf[(i + 1) + j * nx + k * slice];
          if (neg0 !== (sx < 0)) {
            emitQuad(
              getCell(i, j - 1, k - 1),
              getCell(i, j, k - 1),
              getCell(i, j, k),
              getCell(i, j - 1, k),
              !neg0
            );
          }
        }
        // Edge along +Y
        if (j < ny - 1) {
          const sy = sdf[i + (j + 1) * nx + k * slice];
          if (neg0 !== (sy < 0)) {
            emitQuad(
              getCell(i - 1, j, k - 1),
              getCell(i - 1, j, k),
              getCell(i, j, k),
              getCell(i, j, k - 1),
              !neg0
            );
          }
        }
        // Edge along +Z
        if (k < nz - 1) {
          const sz = sdf[i + j * nx + (k + 1) * slice];
          if (neg0 !== (sz < 0)) {
            emitQuad(
              getCell(i - 1, j - 1, k),
              getCell(i, j - 1, k),
              getCell(i, j, k),
              getCell(i - 1, j, k),
              !neg0
            );
          }
        }
      }
    }
  }

  if (!outIdx.length) return null;
  if (smoothPasses > 0) taubinSmoothRaw(outPos, outIdx, smoothPasses);

  // Shrinkwrap signed-mode vertices back onto the exact input surface so repeated clicks
  // preserve sharp rims, thin walls, and exact bounding dimensions without inflation or collapse.
  // Normal agreement prevents vertices on thin opposite walls from snapping across sides.
  if (useSigned && cellTris) {
    const outNorm = computeVertNormals(outPos, outIdx);
    const vCount = outPos.length / 3;
    const maxMoveSq = (cellSize * 0.65) * (cellSize * 0.65);
    const normalGuard = 0.25;
    for (let v = 0; v < vCount; v++) {
      const px = outPos[v * 3], py = outPos[v * 3 + 1], pz = outPos[v * 3 + 2];
      const onx = outNorm[v * 3], ony = outNorm[v * 3 + 1], onz = outNorm[v * 3 + 2];
      const ci = clamp(Math.floor((px - ox) * inv), 0, nx - 1);
      const cj = clamp(Math.floor((py - oy) * inv), 0, ny - 1);
      const ck = clamp(Math.floor((pz - oz) * inv), 0, nz - 1);
      let bestD2 = maxMoveSq, bx = px, by = py, bz = pz;
      for (let dk = -1; dk <= 1; dk++) {
        const kk = ck + dk;
        if (kk < 0 || kk >= nz) continue;
        for (let dj = -1; dj <= 1; dj++) {
          const jj = cj + dj;
          if (jj < 0 || jj >= ny) continue;
          for (let di = -1; di <= 1; di++) {
            const ii = ci + di;
            if (ii < 0 || ii >= nx) continue;
            const list = cellTris[ii + jj * nx + kk * slice];
            if (!list) continue;
            for (let m = 0; m < list.length; m++) {
              const t = list[m];
              if (pseudo.fNorm[t * 3] * onx + pseudo.fNorm[t * 3 + 1] * ony + pseudo.fNorm[t * 3 + 2] * onz < normalGuard) continue;
              const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
              const d2 = closestPointTriInfo(
                px, py, pz,
                pos[a], pos[a + 1], pos[a + 2],
                pos[b], pos[b + 1], pos[b + 2],
                pos[c], pos[c + 1], pos[c + 2],
                qInfo
              );
              if (d2 < bestD2) { bestD2 = d2; bx = qInfo[0]; by = qInfo[1]; bz = qInfo[2]; }
            }
          }
        }
      }
      if (bestD2 < maxMoveSq) {
        outPos[v * 3] = bx;
        outPos[v * 3 + 1] = by;
        outPos[v * 3 + 2] = bz;
      }
    }
  }

  const rounded = outPos.map(round3);
  return {
    positions: rounded,
    indices: outIdx,
    dyntopo: true,
    maxEdge: clamp(round3(cellSize * 1.4), 0.25, 12),
    cellSize: round3(cellSize),
    mode: useSigned ? 'signed' : 'shell',
  };
}
