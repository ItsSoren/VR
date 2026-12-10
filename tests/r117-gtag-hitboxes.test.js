import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {
  boxCollider,
  colliderFor,
  handContact,
  moveKinematic,
  palmContact,
  penetration,
  solve,
} from '../gorilla-lab/physics.js';
import {
  createHandSkin,
  createPalmHullGeometry,
  palmCenter,
  palmHalfExtent,
} from '../gorilla-lab/hand-skin.js';
import {createPlayerStep} from '../gorilla-lab/player-step.js';

function makeBox(position, half, {quaternion = new T.Quaternion(), friction = .8} = {}) {
  return {
    position: position.clone(),
    half: half.clone(),
    min: half.clone().negate(),
    quaternion: quaternion.clone(),
    mesh: {position: position.clone(), quaternion: quaternion.clone(), visible: true},
    shape: boxCollider(half),
    friction,
  };
}

test('anti-tunneling: palmContact and handContact stop on the entry side of thin walls at 45, 72, and 120 Hz', () => {
  const thinWall = makeBox(new T.Vector3(0, 1, 0), new T.Vector3(2, 2, .005));
  const rotatedQ = new T.Quaternion().setFromEuler(new T.Euler(.25, .4, -.15));
  const rotatedNormal = new T.Vector3(0, 0, 1).applyQuaternion(rotatedQ);
  const rotatedThin = makeBox(new T.Vector3(0, 1, 0), new T.Vector3(2, 2, .005), {quaternion: rotatedQ});
  const heldStick = boxCollider(new T.Vector3(.03, .03, .14));
  const out = new T.Vector3(), hitNormal = new T.Vector3();

  // Simulate fast 12 m/s hand slaps and 10 m/s head/body movement across 45, 72, and 120 Hz
  // plus extreme lag-spike single-frame crossings (1.6 m and 3.0 m).
  for (const hz of [45, 72, 120]) {
    const dt = 1 / hz;
    const handStep = 12 * dt; // 0.267m @ 45Hz, 0.167m @ 72Hz, 0.10m @ 120Hz
    const headStep = 10 * dt;

    for (const side of [-1, 1]) {
      // Palm sweep across 1cm wall
      const pFrom = new T.Vector3(0, 1, side * Math.max(.08, handStep * .55));
      const pTo = new T.Vector3(0, 1, -side * Math.max(.08, handStep * .55));
      assert.equal(palmContact(pFrom, pTo, new T.Quaternion(), [thinWall], out, hitNormal), thinWall,
        `palm must not tunnel 1cm wall at ${hz}Hz (side ${side})`);
      assert.ok(hitNormal.z * side > .99, `palm normal must face entry side at ${hz}Hz, got ${hitNormal.toArray()}`);
      assert.ok(out.z * side > .005, `palm stop point must stay on entry side at ${hz}Hz, got z=${out.z}`);

      // Rotated 1cm wall
      const rFrom = new T.Vector3(0, 1, 0).addScaledVector(rotatedNormal, side * Math.max(.12, handStep * .6));
      const rTo = new T.Vector3(0, 1, 0).addScaledVector(rotatedNormal, -side * Math.max(.12, handStep * .6));
      assert.equal(palmContact(rFrom, rTo, new T.Quaternion(), [rotatedThin], out, hitNormal), rotatedThin);
      assert.ok(hitNormal.dot(rotatedNormal) * side > .98);
      assert.ok(out.clone().sub(rotatedThin.position).dot(rotatedNormal) * side > .005);

      // Held support shape against 1cm wall (even on extreme 2.5m lag-spike sweep)
      const hFrom = new T.Vector3(0, 1, side * 1.25);
      const hTo = new T.Vector3(0, 1, -side * 1.25);
      assert.equal(palmContact(hFrom, hTo, new T.Quaternion(), [thinWall], out, hitNormal, heldStick), thinWall);
      assert.ok(hitNormal.z * side > .99);
      assert.ok(out.z * side > .005);

      // Head swept sphere (HEAD_RADIUS = 0.105) across 1cm wall
      const headFrom = new T.Vector3(0, 1, side * Math.max(.14, headStep * .7));
      const headTo = new T.Vector3(0, 1, -side * Math.max(.14, headStep * .7));
      assert.equal(handContact(headFrom, headTo, .105, [thinWall], out, hitNormal), thinWall,
        `head must not tunnel 1cm wall at ${hz}Hz`);
      assert.ok(hitNormal.z * side > .99);
      assert.ok(out.z * side > .105);

      // Thin tool probe (radius = 0.006) over 1.2m across 1cm wall
      const probeFrom = new T.Vector3(0, 1, side * .6);
      const probeTo = new T.Vector3(0, 1, -side * .6);
      assert.equal(handContact(probeFrom, probeTo, .006, [thinWall], out, hitNormal), thinWall);
      assert.ok(hitNormal.z * side > .99);
      assert.ok(out.z * side > .01);
    }
  }
});

test('flush-seam no-snagging: Passerelle touching Quai and flush walls never snag on hidden internal faces in either box order', () => {
  // Passerelle (thin 8cm deck: x in [-4, 0], y in [-0.08, 0]) flush with Quai (thick 1m dock: x in [0, 4], y in [-1, 0])
  const passerelle = makeBox(new T.Vector3(-2, -.04, 0), new T.Vector3(2, .04, 2));
  const quai = makeBox(new T.Vector3(2, -.5, 0), new T.Vector3(2, .5, 2));
  const out = new T.Vector3(), hitNormal = new T.Vector3();

  for (const boxes of [[passerelle, quai], [quai, passerelle]]) {
    // 1. Palm landing & grazing horizontally across the seam at x = 0
    for (const [fx, fy, tx, ty] of [
      [-.08, .06, .02, .01],      // diagonal landing onto seam from Passerelle side
      [.08, .06, -.02, .01],      // diagonal landing onto seam from Quai side
      [-.06, .025, .06, .025],    // horizontal graze across seam (2mm into top plane)
      [-.01, .06, -.01, .015],    // vertical drop just left of seam
      [.01, .06, .01, .015],      // vertical drop just right of seam
    ]) {
      const hit = palmContact(
        new T.Vector3(fx, fy, 0),
        new T.Vector3(tx, ty, 0),
        new T.Quaternion(),
        boxes, out, hitNormal,
      );
      assert.ok(hit, `expected floor hit for sweep (${fx},${fy})->(${tx},${ty})`);
      assert.ok(hitNormal.y > .999 && Math.abs(hitNormal.x) < 1e-4,
        `seam snagged! expected flat floor normal (0,1,0), got ${hitNormal.toArray()}`);
    }

    // 2. Sphere sweep (handContact) crossing the flush seam
    for (const [fx, fy, tx, ty] of [
      [-.10, .178, .10, .178],
      [-.08, .22, .04, .16],
      [.08, .22, -.04, .16],
    ]) {
      const hit = handContact(new T.Vector3(fx, fy, 0), new T.Vector3(tx, ty, 0), .18, boxes, out, hitNormal);
      assert.ok(hit);
      assert.ok(hitNormal.y > .999 && Math.abs(hitNormal.x) < 1e-4,
        `handContact snagged at seam! got ${hitNormal.toArray()}`);
    }

    // 3. solve() sliding continuously across the flush seam matches a single continuous floor exactly
    const singleFloor = [makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(4, .5, 2))];
    const seamPos = new T.Vector3(-.35, .18, 0), seamVel = new T.Vector3(3.5, 0, 0);
    const refPos = new T.Vector3(-.35, .18, 0), refVel = new T.Vector3(3.5, 0, 0);
    const dt = 1 / 90;
    for (let i = 0; i < 30; i++) {
      seamVel.y -= 9.81 * dt;
      refVel.y -= 9.81 * dt;
      seamPos.addScaledVector(seamVel, dt);
      refPos.addScaledVector(refVel, dt);
      const support = {normal: new T.Vector3(), surface: null};
      solve(seamPos, .18, boxes, seamVel, 0, 2, dt, support);
      solve(refPos, .18, singleFloor, refVel, 0, 2, dt);
      assert.ok(support.normal.y > .9999 && Math.abs(support.normal.x) < 1e-4,
        `solve support normal tilted on seam at step ${i}: ${support.normal.toArray()}`);
    }
    assert.ok(seamPos.x > .35, `sphere should cross seam cleanly, ended at x=${seamPos.x}`);
    assert.ok(Math.abs(seamPos.x - refPos.x) < 1e-6,
      `seam altered horizontal position: seam=${seamPos.x} vs ref=${refPos.x}`);
    assert.ok(Math.abs(seamVel.x - refVel.x) < 1e-6,
      `seam altered horizontal velocity: seam=${seamVel.x} vs ref=${refVel.x}`);
  }

  // 4. Two flush thin planks on a long fast sweep (triggers thinBoxCrossing) must NOT snag on internal X face
  const thinA = makeBox(new T.Vector3(-2, -.01, 0), new T.Vector3(2, .01, 2));
  const thinB = makeBox(new T.Vector3(2, -.01, 0), new T.Vector3(2, .01, 2));
  for (const boxes of [[thinA, thinB], [thinB, thinA]]) {
    const hit = palmContact(new T.Vector3(-1.5, .025, 0), new T.Vector3(1.5, .025, 0), new T.Quaternion(), boxes, out, hitNormal);
    assert.ok(hit);
    assert.ok(hitNormal.y > .999, `thin flush planks snagged on internal face: ${hitNormal.toArray()}`);
  }

  // 5. Two flush rotated walls (30 deg around Y) never snag on their internal seam
  const wallQ = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI / 6);
  const wallRight = new T.Vector3(1, 0, 0).applyQuaternion(wallQ);
  const wallForward = new T.Vector3(0, 0, 1).applyQuaternion(wallQ);
  const wallA = makeBox(wallForward.clone().multiplyScalar(-1.5), new T.Vector3(.1, 1.5, 1.5), {quaternion: wallQ});
  const wallB = makeBox(wallForward.clone().multiplyScalar(1.5), new T.Vector3(.1, 1.5, 1.5), {quaternion: wallQ});
  for (const boxes of [[wallA, wallB], [wallB, wallA]]) {
    const from = wallRight.clone().multiplyScalar(-.125).addScaledVector(wallForward, -.2);
    const to = wallRight.clone().multiplyScalar(-.125).addScaledVector(wallForward, .2);
    const hit = palmContact(from, to, wallQ, boxes, out, hitNormal);
    assert.ok(hit);
    assert.ok(hitNormal.dot(wallRight) < -.99,
      `rotated flush walls snagged on seam: dot=${hitNormal.dot(wallRight)}, normal=${hitNormal.toArray()}`);
  }

  // 6. Submerged Quai wall BELOW Passerelle and a real 3cm curb MUST still block (no false occlusion)
  const subHit = handContact(new T.Vector3(-.3, -.5, 0), new T.Vector3(.2, -.5, 0), .12, [passerelle, quai], out, hitNormal);
  assert.equal(subHit, quai);
  assert.ok(hitNormal.x < -.99, `submerged quai wall must still block: ${hitNormal.toArray()}`);

  const curb = makeBox(new T.Vector3(2, -.48, 0), new T.Vector3(2, .52, 2)); // top at +0.04 (4cm step)
  const curbHit = palmContact(new T.Vector3(-.08, .030, 0), new T.Vector3(.08, .030, 0), new T.Quaternion(), [passerelle, curb], out, hitNormal);
  assert.equal(curbHit, curb);
  assert.ok(hitNormal.x < -.5, `real 4cm curb must still block horizontally, got ${hitNormal.toArray()}`);
});

test('corner iterative slide: 90-deg wall+floor, 90-deg 2-wall, acute 60-deg corner, and deep penetration recovery', () => {
  const floor = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(5, .5, 5));
  const wallX = makeBox(new T.Vector3(.5, 1.5, 0), new T.Vector3(.5, 1.5, 5)); // face at x = 0
  const wallZ = makeBox(new T.Vector3(0, 1.5, -.5), new T.Vector3(5, 1.5, .5)); // face at z = 0
  const radius = .18, dt = 1 / 90;
  const n = new T.Vector3();

  // 1. Wall + Floor 90-deg corner sliding smoothly along +Z without penetration or jitter
  const pos1 = new T.Vector3(-.20, .20, 0);
  const vel1 = new T.Vector3(2.5, -2.0, 3.0);
  let maxXDrift = 0, maxYDrift = 0;
  let settledX = null, settledY = null;
  for (let i = 0; i < 45; i++) {
    vel1.x += 4 * dt; // continuous push into wall
    vel1.y -= 9.81 * dt; // gravity into floor
    pos1.addScaledVector(vel1, dt);
    const onFloor = solve(pos1, radius, [floor, wallX], vel1, 0, 2, dt);
    assert.equal(onFloor, true);
    assert.equal(penetration(pos1, radius, floor, n), 0, 'zero residual floor penetration');
    assert.equal(penetration(pos1, radius, wallX, n), 0, 'zero residual wall penetration');
    if (i >= 5) {
      if (settledX === null) { settledX = pos1.x; settledY = pos1.y; }
      maxXDrift = Math.max(maxXDrift, Math.abs(pos1.x - settledX));
      maxYDrift = Math.max(maxYDrift, Math.abs(pos1.y - settledY));
    }
  }
  assert.ok(pos1.z > .5, `should slide freely along wall+floor crease, got z=${pos1.z}`);
  assert.ok(maxXDrift < .0005 && maxYDrift < .0005,
    `corner slide should not jitter (dx=${maxXDrift}, dy=${maxYDrift})`);

  // 2. Two 90-deg walls + floor (3-plane corner)
  const pos2 = new T.Vector3(-.10, .10, .10); // starts penetrating all 3 planes!
  const vel2 = new T.Vector3(4, -4, -4);
  solve(pos2, radius, [floor, wallX, wallZ], vel2, 0, 5, dt);
  for (const box of [floor, wallX, wallZ]) {
    assert.equal(penetration(pos2, radius, box, n), 0, '3-plane corner must fully resolve penetration');
  }
  assert.ok(pos2.x <= -radius && pos2.y >= radius && pos2.z >= radius);
  assert.ok(vel2.x <= 1e-9 && vel2.y >= -1e-9 && vel2.z >= -1e-9);

  // 3. Acute 60-deg wall corner
  const angledQ = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI / 3);
  const angledWall = makeBox(new T.Vector3(0, 1.5, 0), new T.Vector3(.5, 1.5, 5), {quaternion: angledQ});
  const wallLeft = makeBox(new T.Vector3(-.5, 1.5, 0), new T.Vector3(.5, 1.5, 5));
  const pos3 = new T.Vector3(.35, 1.0, .6);
  const vel3 = new T.Vector3(-2, 0, -2);
  for (let i = 0; i < 30; i++) {
    vel3.x -= 2 * dt;
    vel3.z -= 2 * dt;
    pos3.addScaledVector(vel3, dt);
    solve(pos3, radius, [wallLeft, angledWall], vel3, 0, 4, dt);
    assert.ok(penetration(pos3, radius, wallLeft, n) < .002, 'acute corner wallLeft residual penetration');
    assert.ok(penetration(pos3, radius, angledWall, n) < .002, 'acute corner angledWall residual penetration');
  }

  // 4. Deep penetration recovery (including omitted friction field)
  const bareBox = {
    position: new T.Vector3(0, 0, 0),
    half: new T.Vector3(.5, .5, .5),
    quaternion: new T.Quaternion(),
  };
  const deepPos = new T.Vector3(0, 0, 0); // dead center of 1m cube!
  const deepVel = new T.Vector3(1, -2, 0);
  solve(deepPos, .18, [bareBox], deepVel, 0, 6, dt);
  assert.equal(penetration(deepPos, .18, bareBox, n), 0, 'deep penetration must fully recover');
  assert.ok(deepPos.y >= .68, `exact center tie recovers upward onto top face, got y=${deepPos.y}`);
  assert.ok(Number.isFinite(deepVel.x) && Number.isFinite(deepVel.y) && Number.isFinite(deepVel.z),
    'missing box.friction must never produce NaN velocity');
});

test('dt-independent exponential damping in solve() and moveKinematic() matches across 45, 72, 90, and 120 Hz', () => {
  const floor = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(10, .5, 10), {friction: .85});
  const ice = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(10, .5, 10), {friction: 0});
  const duration = 1 / 3; // 15 @ 45Hz, 24 @ 72Hz, 30 @ 90Hz, 40 @ 120Hz (ALL exact integers!)
  const drag = 9;
  const expectedVx = 4.0 * Math.exp(-drag * .85 * duration);

  const results = [];
  for (const [hz, steps] of [[45, 15], [72, 24], [90, 30], [120, 40]]) {
    const dt = 1 / hz;
    const pos = new T.Vector3(0, .175, 0);
    const vel = new T.Vector3(4.0, 0, 0);
    for (let i = 0; i < steps; i++) {
      pos.y = .175; // stay in floor contact each tick
      solve(pos, .18, [floor], vel, 0, drag, dt);
    }
    assert.ok(Math.abs(vel.x - expectedVx) < 1e-9,
      `solve drag at ${hz}Hz (${vel.x}) must match exact exp(-k*T) (${expectedVx})`);
    results.push(vel.x);

    // Friction === 0 (ice) preserves exact horizontal speed
    const iceVel = new T.Vector3(4.0, 0, 0);
    pos.set(0, .175, 0);
    solve(pos, .18, [ice], iceVel, 0, drag, dt);
    assert.equal(iceVel.x, 4.0, 'zero friction must apply zero damping');
  }
  assert.ok(Math.max(...results) - Math.min(...results) < 1e-9);

  // moveKinematic velocity smoothing across 45, 72, 90, 120 Hz
  const kinSpeeds = [];
  const shape = boxCollider(new T.Vector3(.08, .08, .08));
  for (const [hz, steps] of [[45, 9], [72, 14], [90, 18], [120, 24]]) {
    const dt = 1 / hz;
    const body = {
      mesh: new T.Mesh(),
      shape,
      radius: shape.radius,
      velocity: new T.Vector3(),
      angular: new T.Vector3(),
    };
    const target = new T.Vector3();
    const rot = new T.Quaternion();
    for (let i = 1; i <= steps; i++) {
      target.set(3.0 * i * dt, 1, 0);
      moveKinematic(body, target, rot, [], dt);
    }
    kinSpeeds.push(body.velocity.x);
  }
  assert.ok(Math.max(...kinSpeeds) - Math.min(...kinSpeeds) < .01,
    `moveKinematic velocity should be frame-rate invariant across 45-120Hz, got ${kinSpeeds}`);
});

test('rotated palm hull accuracy, diagonal edge grabs, rotational sweep, and left/right hand symmetry', () => {
  const mat = new T.MeshBasicMaterial();
  const left = createHandSkin('left', mat);
  const right = createHandSkin('right', mat);
  const lPos = left.mesh.geometry.attributes.position;
  const rPos = right.mesh.geometry.attributes.position;
  assert.equal(lPos.count, rPos.count);
  for (let i = 0; i < lPos.count; i++) {
    assert.ok(Math.abs(lPos.getX(i) + rPos.getX(i)) < 1e-6, `left/right vertex ${i} must mirror X`);
    assert.ok(Math.abs(lPos.getY(i) - rPos.getY(i)) < 1e-6, `left/right vertex ${i} must match Y`);
    assert.ok(Math.abs(lPos.getZ(i) - rPos.getZ(i)) < 1e-6, `left/right vertex ${i} must match Z`);
  }
  assert.equal(palmCenter.x, 0, 'palmCenter must be left/right symmetric in X');

  // Verify geodesic palm hull matches exact cardinal half-extents and has full diagonal coverage
  const hull = colliderFor(createPalmHullGeometry());
  const supportAlong = (dx, dy, dz) => {
    const dir = new T.Vector3(dx, dy, dz).normalize();
    return Math.max(...hull.vertices.map(v => v.dot(dir)));
  };
  assert.ok(Math.abs(supportAlong(1, 0, 0) - palmHalfExtent.x) < 1e-6);
  assert.ok(Math.abs(supportAlong(-1, 0, 0) - palmHalfExtent.x) < 1e-6);
  assert.ok(Math.abs(supportAlong(0, 1, 0) - palmHalfExtent.y) < 1e-6);
  assert.ok(Math.abs(supportAlong(0, -1, 0) - palmHalfExtent.y) < 1e-6);
  assert.ok(Math.abs(supportAlong(0, 0, 1) - palmHalfExtent.z) < 1e-6);
  assert.ok(Math.abs(supportAlong(0, 0, -1) - palmHalfExtent.z) < 1e-6);
  assert.ok(supportAlong(1, 0, -1) > .044, 'diagonal XZ palm edge must not pinch like a 6-vertex octahedron');
  assert.ok(supportAlong(-1, 0, -1) > .044, 'left/right diagonal XZ symmetry');
  assert.ok(Math.abs(supportAlong(1, 0, -1) - supportAlong(-1, 0, -1)) < 1e-6);

  // Rotated palm catching a ledge diagonally at 45 deg
  const ledge = makeBox(new T.Vector3(0, 0, 0), new T.Vector3(.5, .02, .5)); // top at y = 0.02, edge at x = 0.5
  const rot45 = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI / 4);
  const out = new T.Vector3(), hitNormal = new T.Vector3();
  // Palm rotated 45 deg around Y, centered 4.2cm outside ledge edge (within diagonal radius 0.046m,
  // whereas an unsubdivided octahedron had only 0.033m and missed completely!).
  const diagHit = palmContact(
    new T.Vector3(.542, .08, 0),
    new T.Vector3(.542, 0, 0),
    rot45, [ledge], out, hitNormal,
  );
  assert.equal(diagHit, ledge, 'rotated palm must catch diagonal edge grab');

  // Rotational sweep (previousRotation -> rotation) with zero translation catches a nearby wall
  const wall = makeBox(new T.Vector3(.085, 0, 0), new T.Vector3(.05, 1, 1)); // face at x = 0.035
  const uprightQ = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), Math.PI / 2); // extent in +X is 0.027 (< 0.035, clear!)
  const turnedQ = new T.Quaternion(); // extent in +X is 0.047 (> 0.035, hits!)
  assert.equal(palmContact(new T.Vector3(), new T.Vector3(), uprightQ, [wall], out, hitNormal, undefined, uprightQ), null);
  assert.equal(palmContact(new T.Vector3(), new T.Vector3(), turnedQ, [wall], out, hitNormal, undefined, uprightQ), wall);
  assert.ok(hitNormal.x < -.99);

  // Rotational sweep across a thin heightfield with zero translation catches entry side
  const thinField = {
    heightfield: true, xMin: -1, xMax: 1, zMin: -1, zMax: 1, thickness: .01,
    height: () => 0, normalAt: (_x, _z, n) => n.set(0, 1, 0),
  };
  const pitchUp = new T.Quaternion(); // lowest Y vertex at -0.027 (center at +0.034 -> clear!)
  const pitchDown = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), Math.PI / 2); // lowest Y vertex at -0.045 (crosses y = 0!)
  const terrainRotHit = palmContact(
    new T.Vector3(0, .034, 0),
    new T.Vector3(0, .034, 0),
    pitchDown, [thinField], out, hitNormal, undefined, pitchUp,
  );
  assert.equal(terrainRotHit, thinField);
  assert.ok(hitNormal.y > .99, `rotational terrain sweep must stay on top side, got ${hitNormal.toArray()}`);
});

test('tryPlayerStep climbs stairs across 45/72/120 Hz and exits water cleanly onto a flush multi-box pool deck', () => {
  // 1. Multi-Hz stair climbing
  const stairs = [makeBox(new T.Vector3(0, -.2, 0), new T.Vector3(2, .2, 10))];
  for (let i = 0; i < 6; i++) {
    const h = (i + 1) * .2;
    stairs.push(makeBox(new T.Vector3(0, h / 2, -.18 - i * .36), new T.Vector3(1, h / 2, .18)));
  }
  stairs.push(makeBox(new T.Vector3(0, .6, -4.0), new T.Vector3(1, .6, 2.0)));

  for (const hz of [45, 72, 120]) {
    const tryStep = createPlayerStep();
    const dt = 1 / hz;
    const feet = new T.Vector3(0, 0, .5);
    const vel = new T.Vector3(0, 0, -3.2);
    const movement = new T.Vector3(), pos = new T.Vector3(), probe = new T.Vector3(), before = new T.Vector3();
    const headHeight = .87;
    const heights = [.18, headHeight * .57, headHeight], radii = [.18, .17, .105];
    let grounded = true, steps = 0;
    for (let i = 0; i < Math.ceil(1.6 * hz); i++) {
      vel.z += (-3.2 - vel.z) * (1 - Math.exp(-dt * 13));
      if (grounded) vel.y = 0;
      else vel.y -= 9.81 * dt;
      movement.copy(vel).multiplyScalar(dt);
      if (grounded) movement.y -= 9.81 * dt * dt;
      pos.set(feet.x, feet.y + headHeight, feet.z);
      if (grounded && tryStep({position: pos, feetY: feet.y, headHeight, movement, boxes: stairs})) {
        steps++;
        vel.y = 0;
      }
      feet.add(movement);
      grounded = false;
      for (let p = 0; p < 3; p++) {
        probe.set(feet.x, feet.y + heights[p], feet.z);
        before.copy(probe);
        if (solve(probe, radii[p], stairs, vel, 0, 9, dt) && p === 0) grounded = true;
        feet.add(probe.sub(before));
      }
    }
    assert.ok(steps >= 5, `expected >= 5 stairs climbed at ${hz}Hz, got ${steps}`);
    assert.ok(feet.y >= 1.18, `expected to reach top landing (1.2m) at ${hz}Hz, feet.y=${feet.y}`);
  }

  // 2. Water exit onto a two-box flush pool deck (pool wall + flush walkway slab) in BOTH box orders
  const tryStep = createPlayerStep();
  // Pool wall: z in [-0.7, -0.5], top at y = 0.25; Flush deck: z in [-3.0, -0.7], top at y = 0.25
  const poolWall = makeBox(new T.Vector3(0, -.375, -.6), new T.Vector3(2, .625, .1));
  const poolDeck = makeBox(new T.Vector3(0, .15, -1.85), new T.Vector3(2, .1, 1.15));
  for (const boxes of [[poolWall, poolDeck], [poolDeck, poolWall]]) {
    const move = new T.Vector3(0, .01, -.14);
    const ok = tryStep({
      position: new T.Vector3(0, .60, -.35),
      feetY: -.25,
      headHeight: .85,
      movement: move,
      boxes,
      swimming: true,
      minFeet: -.50,
    });
    assert.equal(ok, true, 'swimmer must step cleanly onto flush two-box pool rim');
    assert.ok(move.y >= .50 && move.y <= .54, `expected clean rim lift ~0.51m, got ${move.y}`);
  }

  // Low ceiling above the pool deck must still block stepping out
  const lowCeiling = makeBox(new T.Vector3(0, 1.12, -1.0), new T.Vector3(2, .1, 1.0));
  const blockedMove = new T.Vector3(0, .01, -.14);
  assert.equal(tryStep({
    position: new T.Vector3(0, .60, -.35),
    feetY: -.25,
    headHeight: .85,
    movement: blockedMove,
    boxes: [poolWall, poolDeck, lowCeiling],
    swimming: true,
    minFeet: -.50,
  }), false);
});
