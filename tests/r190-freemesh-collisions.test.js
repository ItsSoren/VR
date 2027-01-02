import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { freeMeshCollider, triMeshContact, triMeshContacts, triMeshSweep } from '../gorilla-lab/free-mesh.js';
import { solve, handContact, palmContact, penetration } from '../gorilla-lab/physics.js';

function makeGridFreeMesh({
  cols = 12,
  rows = 12,
  size = 12,
  heightFn = () => 0,
  x = 0,
  y = 0,
  z = 0,
  grip = 0.8,
  bounce = 0.2,
  flipWinding = false,
} = {}) {
  const positions = [];
  const indices = [];
  const half = size * 0.5;
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      const px = -half + (c / cols) * size;
      const pz = -half + (r / rows) * size;
      const py = heightFn(px, pz);
      positions.push(px, py, pz);
    }
  }
  const stride = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * stride + c;
      const b = a + 1;
      const d = a + stride;
      const e = d + 1;
      if (flipWinding) {
        indices.push(a, b, d, b, e, d);
      } else {
        indices.push(a, d, b, b, d, e);
      }
    }
  }
  return freeMeshCollider({
    x, y, z, pitch: 0, yaw: 0, roll: 0,
    grip, bounce,
    freeMesh: { positions, indices, dyntopo: true, maxEdge: 1.5 },
  });
}

function makeFloorAndWallMesh() {
  // Single-layer horizontal floor at y=0 (x in [-4, 4], z in [-4, 4]) + vertical wall at x=1 (y in [0, 4])
  const positions = [
    -4, 0, -4,  1, 0, -4,  1, 0,  4,  -4, 0,  4,
     1, 4, -4,  1, 4,  4,
  ];
  const indices = [
    // floor
    0, 3, 1,  1, 3, 2,
    // wall meeting floor at concave 90-deg crease along x=1
    1, 2, 4,  2, 5, 4,
  ];
  return freeMeshCollider({
    x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, grip: 0.8, bounce: 0,
    freeMesh: { positions, indices, dyntopo: true, maxEdge: 4 },
  });
}

function makeHollowTubeMesh({ radius = 3.0, length = 16, radialSegs = 24, lengthSegs = 16 } = {}) {
  const positions = [];
  const indices = [];
  for (let i = 0; i <= lengthSegs; i++) {
    const z = -length * 0.5 + (i / lengthSegs) * length;
    for (let j = 0; j < radialSegs; j++) {
      const a = (j / radialSegs) * Math.PI * 2;
      positions.push(Math.cos(a) * radius, Math.sin(a) * radius, z);
    }
  }
  for (let i = 0; i < lengthSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const jNext = (j + 1) % radialSegs;
      const a = i * radialSegs + j;
      const b = i * radialSegs + jNext;
      const c = (i + 1) * radialSegs + j;
      const d = (i + 1) * radialSegs + jNext;
      // Intentionally point normals outward on half the rings to verify double-sided safety.
      if (i % 2 === 0) indices.push(a, c, b, b, c, d);
      else indices.push(a, b, c, b, d, c);
    }
  }
  return freeMeshCollider({
    x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, grip: 0.8, bounce: 0,
    freeMesh: { positions, indices, dyntopo: true, maxEdge: 1.5 },
  });
}

function loadRealMapPiece(fileName, pieceIndex = 25) {
  const path = `D:/Downloads/${fileName}`;
  if (!fs.existsSync(path)) return null;
  const data = JSON.parse(fs.readFileSync(path, 'utf8'));
  const piece = data.pieces?.[pieceIndex];
  if (!piece?.freeMesh) return null;
  return freeMeshCollider(piece);
}

test('R190.1: standing, walking, and jumping on flat, sloped, and hilly freeMesh', () => {
  const radius = 0.28;
  const dt = 1 / 60;
  const gravity = 9.81;

  for (const [label, heightFn, flipWinding] of [
    ['flat', () => 0, false],
    ['flat-flipped', () => 0, true],
    ['sloped-20deg', (x) => x * Math.tan(20 * Math.PI / 180), false],
    ['hilly-dyntopo', (x, z) => 0.45 * Math.sin(x * 0.65) + 0.35 * Math.cos(z * 0.55), false],
  ]) {
    const col = makeGridFreeMesh({ cols: 16, rows: 16, size: 16, heightFn, flipWinding });
    const pos = new T.Vector3(0, heightFn(0, 0) + radius + 0.35, 0);
    const prev = pos.clone();
    const vel = new T.Vector3(0, 0, 0);
    const support = { normal: new T.Vector3(), surface: null };

    // Drop and settle
    let grounded = false;
    for (let f = 0; f < 40; f++) {
      prev.copy(pos);
      vel.y -= gravity * dt;
      pos.addScaledVector(vel, dt);
      support.normal.set(0, 0, 0); support.surface = null;
      grounded = solve(pos, radius, [col], vel, 0, 3.8, dt, support, prev);
    }
    assert.equal(grounded, true, `${label}: must be grounded after settling`);
    assert.ok(support.normal.y > 0.7, `${label}: support normal.y should be > 0.7, got ${support.normal.y.toFixed(3)}`);
    assert.equal(support.surface, col, `${label}: support.surface must point to triMesh collider`);

    // Walk across many internal triangle edges & vertices (use gentle walking speed on hills so
    // crest momentum doesn't launch the sphere airborne without main.js's stickToGround).
    let groundedFrames = 0;
    let minNormalY = 1;
    const startX = pos.x;
    const walkSpeedX = label === 'hilly-dyntopo' ? 2.2 : 4.0;
    const walkSpeedZ = label === 'hilly-dyntopo' ? 0.8 : 1.5;
    for (let f = 0; f < 90; f++) {
      prev.copy(pos);
      vel.x = walkSpeedX;
      vel.z = walkSpeedZ;
      vel.y -= gravity * dt;
      pos.addScaledVector(vel, dt);
      support.normal.set(0, 0, 0); support.surface = null;
      grounded = solve(pos, radius, [col], vel, 0, 3.8, dt, support, prev);
      if (grounded) {
        groundedFrames++;
        minNormalY = Math.min(minNormalY, support.normal.y);
      }
      const floorY = heightFn(pos.x, pos.z);
      assert.ok(pos.y >= floorY + radius - 0.08, `${label}: fell through floor at frame ${f} (pos.y=${pos.y}, floorY=${floorY})`);
    }
    const minDist = label === 'hilly-dyntopo' ? 2.2 : 4.0;
    assert.ok(pos.x - startX > minDist, `${label}: player stalled/glued while walking (dx=${(pos.x - startX).toFixed(2)})`);
    assert.ok(groundedFrames >= 80, `${label}: lost grounded too often (${groundedFrames}/90)`);
    assert.ok(minNormalY > 0.7, `${label}: internal edge tilted normal too low (minNy=${minNormalY.toFixed(3)})`);

    // Jump cleanly without getting pulled down or blocked
    const jumpBaseY = pos.y;
    vel.set(0, 5.5, 0);
    let maxY = pos.y;
    for (let f = 0; f < 25; f++) {
      prev.copy(pos);
      vel.y -= gravity * dt;
      pos.addScaledVector(vel, dt);
      support.normal.set(0, 0, 0); support.surface = null;
      solve(pos, radius, [col], vel, 0, 0, dt, support, prev);
      maxY = Math.max(maxY, pos.y);
    }
    assert.ok(maxY > jumpBaseY + 1.0, `${label}: jump failed/blocked (gain=${(maxY - jumpBaseY).toFixed(3)}m)`);
  }
});

test('R190.2: drag is NOT multiplied across neighboring coplanar/gentle Dyntopo triangles', () => {
  const flat = makeGridFreeMesh({ cols: 16, rows: 16, size: 10, heightFn: () => 0 });
  const slightlyWavy = makeGridFreeMesh({
    cols: 20, rows: 20, size: 10,
    heightFn: (x, z) => 0.06 * Math.sin(x * 2.5) * Math.cos(z * 2.5),
  });
  const radius = 0.28;
  const dt = 1 / 60;
  const drag = 3.8;

  const vFlat = new T.Vector3(6, -0.5, 0);
  const pFlat = new T.Vector3(0, radius - 0.01, 0);
  solve(pFlat, radius, [flat], vFlat, 0, drag, dt);

  const vWavy = new T.Vector3(6, -0.5, 0);
  const pWavy = new T.Vector3(0, radius - 0.02, 0);
  const contacts = [];
  const count = triMeshContacts(pWavy, radius, slightlyWavy, contacts, 16);
  assert.ok(count >= 2, `expected multiple overlapping triangles on dense wavy mesh, got ${count}`);
  solve(pWavy, radius, [slightlyWavy], vWavy, 0, drag, dt);

  // Horizontal speed on wavy mesh must stay very close to flat single-plane drag (not 4x glued!)
  assert.ok(
    vWavy.x > vFlat.x * 0.85,
    `Dyntopo super-friction glued player: wavy vx=${vWavy.x.toFixed(3)} vs flat vx=${vFlat.x.toFixed(3)}`
  );
});

test('R190.3: high-speed drop (vy=-25 m/s, dt=1/30) onto single-layer thin freeMesh never tunnels', () => {
  for (const flipWinding of [false, true]) {
    const sheet = makeGridFreeMesh({ cols: 10, rows: 10, size: 12, heightFn: () => 0, flipWinding });
    const radius = 0.28;
    const dt = 1 / 30;
    const prev = new T.Vector3(0.15, 0.45, 0.15);
    const pos = prev.clone();
    const vel = new T.Vector3(2.0, -25.0, -1.0);
    const support = { normal: new T.Vector3(), surface: null };

    // Single huge step crosses straight from y=+0.45 to y=-0.383 (0.833m drop!)
    pos.addScaledVector(vel, dt);
    assert.ok(pos.y < 0, 'setup: step must cross through y=0 plane');

    const grounded = solve(pos, radius, [sheet], vel, 0, 0, dt, support, prev);
    assert.equal(grounded, true, `flip=${flipWinding}: fast drop must ground on top`);
    assert.ok(pos.y >= radius - 0.002, `flip=${flipWinding}: TUNNELED! pos.y=${pos.y.toFixed(4)}`);
    assert.ok(support.normal.y > 0.99, `flip=${flipWinding}: normal flipped! ny=${support.normal.y.toFixed(4)}`);
    assert.ok(vel.y >= 0, `flip=${flipWinding}: downward velocity not cleared (vy=${vel.y})`);
    // Tangential motion preserved smoothly!
    assert.ok(pos.x > prev.x + 0.04, `flip=${flipWinding}: horizontal slide lost (dx=${pos.x - prev.x})`);
  }

  // Also test solve() without explicit prevPos (backward-compatible 8-arg call inferring refPos from velocity)
  const sheet = makeGridFreeMesh({ cols: 8, rows: 8, size: 12, heightFn: () => 0 });
  const pos = new T.Vector3(0, -0.1, 0);
  const vel = new T.Vector3(0, -25, 0);
  const support = { normal: new T.Vector3(), surface: null };
  const grounded = solve(pos, 0.28, [sheet], vel, 0, 0, 1 / 30, support);
  assert.equal(grounded, true);
  assert.ok(pos.y >= 0.27, `8-arg fallback flipped player underneath! pos.y=${pos.y}`);
  assert.ok(support.normal.y > 0.99);
});

test('R190.4: concave crease & simultaneous floor+wall keeps best walkable support normal', () => {
  const col = makeFloorAndWallMesh();
  const radius = 0.28;
  const dt = 1 / 60;
  const support = { normal: new T.Vector3(), surface: null };

  // Sphere overlapping wall DEEPER (0.18m) than floor (0.05m)
  const pos = new T.Vector3(1.0 - radius + 0.18, radius - 0.05, 0);
  const prev = new T.Vector3(0.5, 0.5, 0);
  const vel = new T.Vector3(2, -1, 0);

  const grounded = solve(pos, radius, [col], vel, 0, 0, dt, support, prev);
  assert.equal(grounded, true, 'must stay grounded when touching both floor and deeper wall');
  assert.ok(support.normal.y > 0.95, `wall overwrote walkable floor normal: ${support.normal.toArray()}`);
  assert.ok(pos.x <= 1.0 - radius + 0.005, `pushed through wall: pos.x=${pos.x}`);
  assert.ok(pos.y >= radius - 0.005, `pushed through floor: pos.y=${pos.y}`);
  assert.ok(vel.x <= 0.001, `into-wall velocity not cancelled: vx=${vel.x}`);
  assert.ok(vel.y >= -0.001, `into-floor velocity not cancelled: vy=${vel.y}`);

  // No residual overlap after solve()
  const outNormal = new T.Vector3();
  const residual = penetration(pos, radius, col, outNormal);
  assert.ok(residual < 0.002, `residual penetration in concave crease: ${residual}`);

  // Can jump straight up while pressed into concave crease
  vel.set(1.5, 5.5, 0);
  const startY = pos.y;
  for (let f = 0; f < 15; f++) {
    prev.copy(pos);
    vel.y -= 9.81 * dt;
    pos.addScaledVector(vel, dt);
    support.normal.set(0, 0, 0); support.surface = null;
    solve(pos, radius, [col], vel, 0, 0, dt, support, prev);
  }
  assert.ok(pos.y > startY + 0.8, `trapped in concave crease on jump (dy=${pos.y - startY})`);
  assert.ok(pos.x <= 1.0 - radius + 0.01, `escaped through wall while jumping (x=${pos.x})`);
});

test('R190.5: walking and sliding inside a curved hollow tunnel with mixed winding', () => {
  const tube = makeHollowTubeMesh({ radius: 3.0, length: 18, radialSegs: 24, lengthSegs: 16 });
  const playerR = 0.28;
  const dt = 1 / 60;
  const pos = new T.Vector3(0, -3.0 + playerR + 0.15, -5.0);
  const prev = pos.clone();
  const vel = new T.Vector3(0, 0, 0);
  const support = { normal: new T.Vector3(), surface: null };

  for (let f = 0; f < 120; f++) {
    prev.copy(pos);
    vel.z = 4.0;
    // Also nudge sideways into curved side wall for the second half
    if (f >= 60) vel.x = 2.0;
    vel.y -= 9.81 * dt;
    pos.addScaledVector(vel, dt);
    support.normal.set(0, 0, 0); support.surface = null;
    const grounded = solve(pos, playerR, [tube], vel, 0, 2.0, dt, support, prev);
    const radialDist = Math.hypot(pos.x, pos.y);
    assert.ok(
      radialDist <= 3.0 - playerR + 0.05,
      `tunnel breach at frame ${f}: radialDist=${radialDist.toFixed(3)} (limit ${(3.0 - playerR).toFixed(3)})`
    );
    if (f > 15 && f < 60) {
      assert.equal(grounded, true, `lost grounded inside tunnel at frame ${f}`);
      assert.ok(support.normal.y > 0.7, `bad tunnel floor normal at frame ${f}: ${support.normal.toArray()}`);
    }
  }
  assert.ok(pos.z > 0.0, `failed to slide along tunnel axis (z=${pos.z.toFixed(2)})`);
});

test('R190.6: real map (3).json & (4).json pieces[25] — standing, walking, and high-speed drop', () => {
  for (const fileName of [
    'ma-nouvelle-map-montagne-v2.gorilla (3).json',
    'ma-nouvelle-map-montagne-v2.gorilla (4).json',
  ]) {
    const col = loadRealMapPiece(fileName, 25);
    if (!col) {
      console.log(`skipping missing fixture ${fileName}`);
      continue;
    }
    const cx = (col.xMin + col.xMax) * 0.5;
    const cz = (col.zMin + col.zMax) * 0.5;
    // Probe with downward ray to find a real walkable spot on top of p25
    const hit = new T.Vector3();
    const hitN = new T.Vector3();
    let spawn = null;
    for (let dx = -4; dx <= 4 && !spawn; dx += 0.75) {
      for (let dz = -4; dz <= 4 && !spawn; dz += 0.75) {
        const from = new T.Vector3(cx + dx, col.yMax + 2, cz + dz);
        const to = new T.Vector3(cx + dx, col.yMin - 1, cz + dz);
        const t = triMeshSweep(from, to, 0.28, col, hit, hitN);
        if (t >= 0 && hitN.y >= 0.75) {
          spawn = { hit: hit.clone(), normal: hitN.clone() };
        }
      }
    }
    assert.ok(spawn, `${fileName}: could not find walkable top point on p25`);

    // 1) High-speed drop onto that exact real triangle
    const dropFrom = spawn.hit.clone().add(new T.Vector3(0, 0.6, 0));
    const dropPos = dropFrom.clone().add(new T.Vector3(0, -1.2, 0));
    const dropVel = new T.Vector3(0, -25, 0);
    const support = { normal: new T.Vector3(), surface: null };
    const grounded = solve(dropPos, 0.28, [col], dropVel, 0, 0, 1 / 30, support, dropFrom);
    assert.equal(grounded, true, `${fileName}: fast drop onto real p25 must ground`);
    assert.ok(dropPos.y >= spawn.hit.y - 0.05, `${fileName}: tunneled into real p25 (y=${dropPos.y} vs ${spawn.hit.y})`);
    assert.ok(support.normal.y >= 0.62, `${fileName}: support normal flipped on real p25 (${support.normal.toArray()})`);

    // 2) Walk 20 frames on real p25 without sinking below hit surface
    const walkPos = spawn.hit.clone().add(new T.Vector3(0, 0.05, 0));
    const prev = walkPos.clone();
    const walkVel = new T.Vector3(0, 0, 0);
    let anyGrounded = false;
    for (let f = 0; f < 20; f++) {
      prev.copy(walkPos);
      walkVel.x = 1.5;
      walkVel.y -= 9.81 / 60;
      walkPos.addScaledVector(walkVel, 1 / 60);
      support.normal.set(0, 0, 0); support.surface = null;
      if (solve(walkPos, 0.28, [col], walkVel, 0, 3.8, 1 / 60, support, prev)) {
        anyGrounded = true;
      }
      assert.ok(Number.isFinite(walkPos.x) && Number.isFinite(walkPos.y) && Number.isFinite(walkPos.z));
    }
    assert.equal(anyGrounded, true, `${fileName}: never grounded while walking on real p25`);

    // 3) Check internal hollow tunnel containment on p25 (find an interior floor hit well below top)
    let innerFloor = null;
    for (let yProbe = col.yMax - 4; yProbe >= col.yMin + 2 && !innerFloor; yProbe -= 2) {
      const from = new T.Vector3(cx, yProbe, cz);
      const to = new T.Vector3(cx, col.yMin - 1, cz);
      const t = triMeshSweep(from, to, 0.28, col, hit, hitN);
      if (t > 0.02 && hitN.y >= 0.55) {
        innerFloor = { start: from.clone(), hit: hit.clone(), normal: hitN.clone() };
      }
    }
    if (innerFloor) {
      const p = innerFloor.hit.clone().add(new T.Vector3(0, 0.05, 0));
      const pr = p.clone();
      const v = new T.Vector3(0, -10, 0);
      const s = { normal: new T.Vector3(), surface: null };
      solve(p, 0.28, [col], v, 0, 0, 1 / 30, s, pr);
      assert.ok(p.y >= innerFloor.hit.y - 0.1, `${fileName}: tunneled through inner tunnel floor`);
      assert.ok(Number.isFinite(p.y));
    }
  }
});

test('R190.7: fast VR handContact & palmContact CCD against single-layer freeMesh (zero tunneling)', () => {
  for (const flipWinding of [false, true]) {
    const sheet = makeGridFreeMesh({ cols: 10, rows: 10, size: 12, heightFn: () => 0, flipWinding });
    const out = new T.Vector3();
    const hitNormal = new T.Vector3();

    // Fast vertical hand sweep (2m in one call, radius 0.036m)
    const from = new T.Vector3(0.2, 1.0, 0.3);
    const to = new T.Vector3(0.2, -1.0, 0.3);
    const hitBox = handContact(from, to, 0.036, [sheet], out, hitNormal);
    assert.equal(hitBox, sheet, `handContact flip=${flipWinding}: missed thin sheet!`);
    assert.ok(out.y >= 0.035 && out.y <= 0.04, `handContact flip=${flipWinding}: wrong stop height ${out.y}`);
    assert.ok(hitNormal.y > 0.99, `handContact flip=${flipWinding}: normal flipped (${hitNormal.toArray()})`);

    // Zero-motion overlap check still works
    const overlapBox = handContact(new T.Vector3(0, 0.02, 0), new T.Vector3(0, 0.02, 0), 0.036, [sheet], out, hitNormal);
    assert.equal(overlapBox, sheet, `handContact overlap flip=${flipWinding}: missed overlapping sheet`);

    // Fast palmContact sweep with rotation (default convex palmHull)
    const rotStart = new T.Quaternion();
    const rotEnd = new T.Quaternion().setFromEuler(new T.Euler(0.8, 0.3, -0.4));
    const palmFrom = new T.Vector3(-0.3, 0.6, 0.1);
    const palmTo = new T.Vector3(-0.3, -0.6, 0.1);
    const palmBox = palmContact(palmFrom, palmTo, rotEnd, [sheet], out, hitNormal, undefined, rotStart);
    assert.equal(palmBox, sheet, `palmContact flip=${flipWinding}: tunneled through thin sheet!`);
    assert.ok(out.y > 0, `palmContact flip=${flipWinding}: stopped beneath sheet (y=${out.y})`);
    assert.ok(hitNormal.y > 0.99, `palmContact flip=${flipWinding}: normal flipped (${hitNormal.toArray()})`);

    // Fast palmContact sweep with sphere shape
    const sphereShape = { sphereRadius: 0.04, radius: 0.04, thickness: 0.08, vertices: [], faces: [], normals: [], edges: [] };
    const sphereBox = palmContact(palmFrom, palmTo, rotEnd, [sheet], out, hitNormal, sphereShape, rotStart);
    assert.equal(sphereBox, sheet, `palmContact sphere flip=${flipWinding}: tunneled through thin sheet!`);
    assert.ok(out.y >= 0.039 && out.y <= 0.043, `palmContact sphere flip=${flipWinding}: bad y=${out.y}`);
    assert.ok(hitNormal.y > 0.99);
  }

  // Upward hand sweep from underneath hits the underside with downward normal (no wrong-side flip)
  const sheet = makeGridFreeMesh({ cols: 8, rows: 8, size: 10, heightFn: () => 0 });
  const out = new T.Vector3();
  const hitNormal = new T.Vector3();
  const hitUp = handContact(new T.Vector3(0, -0.8, 0), new T.Vector3(0, 0.8, 0), 0.036, [sheet], out, hitNormal);
  assert.equal(hitUp, sheet);
  assert.ok(out.y <= -0.035, `upward sweep flipped to top side: y=${out.y}`);
  assert.ok(hitNormal.y < -0.99, `upward sweep normal must point down: ${hitNormal.toArray()}`);
});

test('R190.8: handContact picks earliest hit when both triMesh and box overlap sweep', () => {
  const sheet = makeGridFreeMesh({ cols: 8, rows: 8, size: 10, heightFn: () => 0.5 });
  const box = {
    position: new T.Vector3(0, -0.5, 0),
    quaternion: new T.Quaternion(),
    half: new T.Vector3(5, 0.5, 5),
    min: new T.Vector3(-5, -0.5, -5),
  };
  const out = new T.Vector3();
  const n = new T.Vector3();
  const hit1 = handContact(new T.Vector3(0, 2, 0), new T.Vector3(0, -0.5, 0), 0.05, [box, sheet], out, n);
  assert.equal(hit1, sheet, 'must hit higher triMesh before lower box');
  assert.ok(out.y > 0.54 && out.y < 0.56);

  // Move sheet below box surface: box must win
  const lowSheet = makeGridFreeMesh({ cols: 8, rows: 8, size: 10, heightFn: () => -0.2 });
  const hit2 = handContact(new T.Vector3(0, 2, 0), new T.Vector3(0, -0.5, 0), 0.05, [lowSheet, box], out, n);
  assert.equal(hit2, box, 'must hit higher box before lower triMesh');
  assert.ok(out.y > 0.04 && out.y < 0.06);
});

test('R190.9: vertical drop on 27deg slope has zero sideways launch & sweep+solve keeps grounded/walk/jump on (4).json p25', () => {
  const col = loadRealMapPiece('ma-nouvelle-map-montagne-v2.gorilla (4).json', 25);
  if (!col) return;
  const r = 0.25;
  const dt = 1 / 60;
  const hit = new T.Vector3();
  const hitN = new T.Vector3();

  // 1) Pure vertical drop at vy=-25 on sloped patch near (22, 72) — zero sideways rocket launch!
  const slopeFrom = new T.Vector3(22, col.yMax + 2, 72);
  const slopeTo = new T.Vector3(22, col.yMin - 1, 72);
  const ts = triMeshSweep(slopeFrom, slopeTo, r, col, hit, hitN);
  assert.ok(ts >= 0 && hitN.y >= 0.62, `expected walkable slope hit near (22,72), got t=${ts}, n=${hitN.toArray()}`);
  const dropPrev = hit.clone().add(new T.Vector3(0, 0.5, 0));
  const dropPos = dropPrev.clone().add(new T.Vector3(0, -1.0, 0));
  const dropVel = new T.Vector3(0, -25, 0);
  const support = { normal: new T.Vector3(), surface: null };
  const dropGrounded = solve(dropPos, r, [col], dropVel, 0, 0, dt, support, dropPrev);
  assert.equal(dropGrounded, true);
  assert.ok(Math.hypot(dropVel.x, dropVel.z) < 0.05, `vertical fall launched sideways: vel=${dropVel.toArray()}`);
  assert.ok(dropVel.y >= -0.001, `downward velocity not cleared: vy=${dropVel.y}`);

  // 2) Hovering 0.003m outside surface after a sweep stop still reports grounded + support + drag
  const hoverPos = hit.clone().addScaledVector(hitN, 0.003);
  const hoverVel = new T.Vector3(2.0, -0.15, 0);
  support.normal.set(0, 0, 0); support.surface = null;
  const hoverGrounded = solve(hoverPos, r, [col], hoverVel, 0, 3.8, dt, support);
  assert.equal(hoverGrounded, true, 'must stay grounded at +0.003m sweep skin');
  assert.ok(support.normal.y >= 0.62, `bad support normal at +0.003m skin: ${support.normal.toArray()}`);
  assert.ok(hoverVel.x < 1.98, 'friction drag must still engage at +0.003m sweep skin');

  // 3) Full sweep pre-clamp (+0.002 skin) + 8-arg solve() sequence on (4).json p25 at (22, 77.5)
  const startFrom = new T.Vector3(22, col.yMax + 2, 77.5);
  const startTo = new T.Vector3(22, col.yMin - 1, 77.5);
  const t0 = triMeshSweep(startFrom, startTo, r, col, hit, hitN);
  assert.ok(t0 >= 0 && hitN.y >= 0.62, `expected walkable top near (22,77.5), got t=${t0}, n=${hitN.toArray()}`);

  const pos = hit.clone().addScaledVector(hitN, 0.002);
  const vel = new T.Vector3(0, 0, 0);
  const startZ = pos.z;
  let grounded = true;
  let groundedFrames = 0;
  support.normal.copy(hitN); support.surface = col;

  for (let f = 0; f < 45; f++) {
    // Walk -Z at 3 m/s with main.js-style slope stickToGround + pre-clamp +0.002m skin before 8-arg solve()
    const moveZ = -3.0 * dt;
    const n = support.normal;
    const stick = grounded && n.y >= 0.62;
    const delta = new T.Vector3(
      0,
      stick ? -(moveZ * n.z) / Math.max(0.62, n.y) - 0.01 : (vel.y - 9.81 * dt) * dt,
      moveZ,
    );
    vel.y -= 9.81 * dt;
    const target = pos.clone().add(delta);
    const sweepHit = new T.Vector3();
    const sweepN = new T.Vector3();
    const th = triMeshSweep(pos, target, r, col, sweepHit, sweepN);
    if (th >= 0) {
      const rem = target.clone().sub(sweepHit);
      const vn = rem.dot(sweepN);
      const slideTo = sweepHit.clone().add(rem).addScaledVector(sweepN, -vn + 0.002);
      const th2 = triMeshSweep(sweepHit.clone().addScaledVector(sweepN, 0.002), slideTo, r, col, sweepHit, sweepN);
      pos.copy(th2 >= 0 ? sweepHit.addScaledVector(sweepN, 0.002) : slideTo);
    } else {
      pos.copy(target);
    }
    support.normal.set(0, 0, 0); support.surface = null;
    grounded = solve(pos, r, [col], vel, 0, 3.8, dt, support);
    if (grounded) groundedFrames++;
  }
  const walkedDist = Math.abs(pos.z - startZ);
  assert.ok(groundedFrames >= 40, `lost grounded in sweep+solve loop (${groundedFrames}/45)`);
  assert.ok(walkedDist >= 1.5, `walk stalled in sweep+solve loop (dist=${walkedDist.toFixed(2)}m)`);

  // Jump cleanly from grounded state
  const jumpStartY = pos.y;
  assert.equal(grounded, true, 'must be grounded before jumping');
  vel.y = 4.8;
  let maxY = pos.y;
  for (let f = 0; f < 30; f++) {
    vel.y -= 9.81 * dt;
    pos.addScaledVector(vel, dt);
    support.normal.set(0, 0, 0); support.surface = null;
    solve(pos, r, [col], vel, 0, 0, dt, support);
    maxY = Math.max(maxY, pos.y);
  }
  assert.ok(maxY - jumpStartY >= 0.5, `jump blocked after sweep+solve walk (gain=${(maxY - jumpStartY).toFixed(3)}m)`);
});
