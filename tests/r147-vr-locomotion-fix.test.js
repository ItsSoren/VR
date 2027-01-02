import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {createSettings} from '../gorilla-lab/game-settings.js';
import {GorillaLocomotion} from '../gorilla-lab/locomotion.js';
import {boxCollider, handContact, palmContact, solve} from '../gorilla-lab/physics.js';
import {palmCenter, palmContactRadius} from '../gorilla-lab/hand-skin.js';

function makeBox(position, half, friction = 1, quaternion = new T.Quaternion()) {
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

function makeRig(boxes, rate = 90, settingsOverrides = {}, headHeight = .87) {
  const hand = {
    side: 'right',
    valid: true,
    mesh: {position: new T.Vector3(), quaternion: new T.Quaternion()},
    gripPosition: new T.Vector3(),
    target: new T.Vector3(),
    surface: null,
    groundContact: false,
  };
  const body = new T.Vector3();
  const velocity = new T.Vector3();
  const movement = new T.Vector3();
  const settings = {...createSettings(false), ...settingsOverrides};
  const engine = new GorillaLocomotion(T.Vector3, [hand], palmContact);
  return {
    hand, body, velocity, movement, settings, engine,
    step(x, y, z, options = {}) {
      const dt = options.dt ?? (1 / rate);
      const head = new T.Vector3(0, options.headY ?? headHeight, 0).add(body);
      hand.target.set(x, y, z).add(body);
      engine.move({
        head, dt, inputDt: dt,
        gravity: options.gravity ?? 9.81, settings, boxes,
        velocity, movement, reach: options.reach ?? 1.1,
        inWater: options.inWater ?? false,
      });
      body.add(movement);
      return engine.finish(movement, velocity);
    },
  };
}

// Mirrors the visual hand clamp in gorilla-lab/main.js for direct geometric testing.
function clampFreeVisualHand(hand, state, activeBoxes, worldHead) {
  const scratch = palmCenter.clone().applyQuaternion(hand.mesh.quaternion);
  const point = hand.mesh.position.clone().add(scratch);
  const prior = new T.Vector3();
  const candidate = new T.Vector3();
  const playerNormal = new T.Vector3();
  let clamped = false;
  const reachPad = Math.max(.65, (state?.reachAssist || 0) + .40);
  if (state && state.releaseTime > 0 && state.releaseSurface && !state.releaseSurface.heightfield && activeBoxes.includes(state.releaseSurface)) {
    candidate.copy(point).addScaledVector(state.normal, reachPad);
    if (handContact(candidate, point, palmContactRadius, [state.releaseSurface], prior, playerNormal) && playerNormal.dot(state.normal) > .5) {
      point.copy(prior);
      clamped = true;
    }
  }
  for (const field of activeBoxes) {
    if (!field.heightfield || point.x < field.xMin || point.x > field.xMax || point.z < field.zMin || point.z > field.zMax) continue;
    if (field.normalAt) field.normalAt(point.x, point.z, playerNormal);
    else {
      const x0 = Math.max(field.xMin, point.x - .045), x1 = Math.min(field.xMax, point.x + .045);
      const z0 = Math.max(field.zMin, point.z - .045), z1 = Math.min(field.zMax, point.z + .045);
      playerNormal.set(
        x1 > x0 ? -(field.height(x1, point.z) - field.height(x0, point.z)) / (x1 - x0) : 0,
        1,
        z1 > z0 ? -(field.height(point.x, z1) - field.height(point.x, z0)) / (z1 - z0) : 0,
      ).normalize();
    }
    const top = field.height(point.x, point.z) + palmContactRadius / Math.max(.5, Math.abs(playerNormal.y));
    if (worldHead.y >= top - palmContactRadius && point.y < top && point.y >= top - Math.max(reachPad, (field.thickness || 0) + .1)) {
      point.y = top;
      clamped = true;
    }
  }
  prior.copy(point);
  solve(point, palmContactRadius, activeBoxes, null);
  if (clamped || point.distanceToSquared(prior) > 1e-12) hand.mesh.position.copy(point).sub(scratch);
}

test('R147.1: main.js decouples head pitch from horizontal feet/torso hitbox offset', () => {
  const mainSrc = readFileSync(new URL('../gorilla-lab/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(
    mainSrc,
    /bodyCollisionBack\.set\(0,-1,0\)\.applyQuaternion\(monkey\.quaternion\)/,
    'feet/torso hitbox must not shift backward when head/torso pitches down',
  );
  assert.match(mainSrc, /bodyCollisionBack\.set\(0,0,0\);/);
  assert.match(mainSrc, /bodyProxyOffset\(inVR,bodyCollisionBack,0,scratch\)/);
});

test('R147.2: visual hand clamp keeps un-anchored hands above floors, thin decks, and sloped heightfields during releaseTime', () => {
  const mainSrc = readFileSync(new URL('../gorilla-lab/main.js', import.meta.url), 'utf8');
  assert.match(mainSrc, /const freeVisual=!onSurface&&\(!h\.held\|\|lightTool\|\|h\.hasSupport\)&&!h\.remoteHeld;/);
  assert.match(mainSrc, /if\(freeVisual&&settings\.collisions\)/);
  assert.match(mainSrc, /solve\(point,\.036,activeBoxes,null,0,0,0,null,handRef\);/);

  // 1. Thick floor during releaseTime with reachAssist pushing hand -0.27m below floor
  const floor = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(5, .5, 5));
  const hand = {mesh: {position: new T.Vector3(0, -.27, 0), quaternion: new T.Quaternion()}};
  const state = {releaseTime: .06, releaseSurface: floor, normal: new T.Vector3(0, 1, 0)};
  clampFreeVisualHand(hand, state, [floor], new T.Vector3(0, .87, 0));
  assert.ok(hand.mesh.position.y >= palmContactRadius,
    `thick floor clamp must keep palm above y=${palmContactRadius}, got ${hand.mesh.position.y}`);

  // 2. Thin 0.08m deck during releaseTime (hand pushed -0.48m below deck via reachAssist + slap must return to TOP face)
  const deck = makeBox(new T.Vector3(0, -.04, 0), new T.Vector3(2, .04, 2)); // y in [-0.08, 0]
  const deckHand = {mesh: {position: new T.Vector3(0, -.48, 0), quaternion: new T.Quaternion()}};
  clampFreeVisualHand(deckHand, {releaseTime: .05, releaseSurface: deck, normal: new T.Vector3(0, 1, 0), reachAssist: .276}, [deck], new T.Vector3(0, .87, 0));
  assert.ok(deckHand.mesh.position.y >= palmContactRadius,
    `thin deck clamp must push palm onto TOP face, not below deck, got y=${deckHand.mesh.position.y}`);

  // 3. Sloped heightfield WITHOUT normalAt (45 deg-like ramp): finite-difference normal keeps palm sphere tangent above terrain
  const slope = {
    heightfield: true, xMin: -4, xMax: 4, zMin: -4, zMax: 4, thickness: 0,
    height: x => x * .5,
  };
  const slopeHand = {mesh: {position: new T.Vector3(1.0, .35, 0), quaternion: new T.Quaternion()}}; // surface at y=0.5
  clampFreeVisualHand(slopeHand, {releaseTime: .04, releaseSurface: slope, normal: new T.Vector3(-.5, 1, 0).normalize(), reachAssist: .276}, [slope], new T.Vector3(1.0, 1.35, 0));
  const slopeN = new T.Vector3(-.5, 1, 0).normalize();
  const minCenterY = slope.height(1.0, 0) + palmContactRadius / slopeN.y;
  assert.ok(slopeHand.mesh.position.y >= minCenterY - 1e-6,
    `sloped heightfield clamp must stay >= ${minCenterY.toFixed(4)}, got ${slopeHand.mesh.position.y.toFixed(4)}`);

  // 3b. Max-reachAssist heightfield push (size=10, arms=10 -> reachAssist ~0.796m) still clamps above terrain
  const bigHand = {mesh: {position: new T.Vector3(0, -.72, 0), quaternion: new T.Quaternion()}};
  clampFreeVisualHand(bigHand, {releaseTime: .04, releaseSurface: slope, normal: slopeN, reachAssist: .796}, [slope], new T.Vector3(0, .87, 0));
  assert.ok(bigHand.mesh.position.y >= palmContactRadius / slopeN.y - 1e-6,
    `large reachAssist heightfield clamp must stay above terrain, got y=${bigHand.mesh.position.y.toFixed(4)}`);

  // 4. Walking underneath an elevated heightfield bridge must NOT snap the hand up onto the bridge
  const bridge = {
    heightfield: true, xMin: -4, xMax: 4, zMin: -4, zMax: 4, thickness: .05,
    height: () => 2.0,
    normalAt: (_x, _z, n) => n.set(0, 1, 0),
  };
  const underHand = {mesh: {position: new T.Vector3(0, .9, 0), quaternion: new T.Quaternion()}};
  clampFreeVisualHand(underHand, null, [bridge], new T.Vector3(0, 1.4, 0));
  assert.equal(underHand.mesh.position.y, .9, 'hand under elevated bridge must not teleport upward');
});

test('R147.3: reachAssistDelta does not leak artificial upward bounce into correction.y or cause a feedback loop', () => {
  // 1. Vertical wall contact while lowering hand across the reachAssist ramp (head.y = 0.87, relY: -0.57 -> -0.75).
  const wall = makeBox(new T.Vector3(.42, 1.0, 0), new T.Vector3(.02, 2.5, 4), 1.0);
  const wallRig = makeRig([wall], 90, {size: 5, arms: 5}, .87);
  assert.equal(wallRig.step(.39, .30, 0).contacts, 1);
  let startBodyY = wallRig.body.y;
  let handY = .30;
  let totalRealDrop = 0;
  for (let i = 0; i < 15; i++) {
    const dy = .012;
    handY -= dy;
    totalRealDrop += dy;
    const rep = wallRig.step(.39, handY, 0);
    assert.equal(rep.contacts, 1);
  }
  const bodyRise = wallRig.body.y - startBodyY;
  // Without the fix, reachAssist (~0.20m extra) leaked directly into correction.y, lifting the body ~2x too high!
  assert.ok(bodyRise <= totalRealDrop + .015,
    `reachAssist leaked into wall vertical correction: body rose ${bodyRise.toFixed(4)}m for ${totalRealDrop.toFixed(4)}m real hand drop`);

  // Holding hand completely still afterward must produce zero upward rebound while idleWallDrift continues smoothly.
  const settledY = wallRig.body.y;
  for (let i = 0; i < 6; i++) {
    wallRig.step(.39, handY, 0);
  }
  const idleDrift = wallRig.body.y - settledY;
  assert.ok(idleDrift < -.005 && idleDrift > -.02,
    `expected smooth idleWallDrift with zero upward rebound after reachAssist ramp, got ${idleDrift.toFixed(4)}`);

  // Raising hand upward on the wall immediately lowers body.y 1:1 with zero deadzone or lurch.
  for (let i = 0; i < 5; i++) {
    const prevY = wallRig.body.y;
    handY += .01;
    wallRig.step(.39, handY, 0);
    const dY = wallRig.body.y - prevY;
    assert.ok(Math.abs(dY - (-.01)) < .0025,
      `raising hand on wall after reachAssist ramp must track 1:1 without deadzone, got dY=${dY.toFixed(4)}`);
  }

  // 2. Horizontal floor/table contact inside the reachAssist ramp (top at y = 0.30, head.y = 0.87).
  const table = makeBox(new T.Vector3(0, -.20, 0), new T.Vector3(4, .50, 4), 1.0); // top at y = 0.30
  const floorRig = makeRig([table], 90, {size: 5, arms: 5}, .87);
  assert.equal(floorRig.step(0, .30, 0).contacts, 1);
  startBodyY = floorRig.body.y;
  handY = .30;
  totalRealDrop = 0;
  for (let i = 0; i < 10; i++) {
    const dy = .012;
    handY -= dy;
    totalRealDrop += dy;
    const rep = floorRig.step(0, handY, 0);
    assert.equal(rep.contacts, 1);
  }
  const floorRise = floorRig.body.y - startBodyY;
  assert.ok(floorRise <= totalRealDrop + .015,
    `reachAssist leaked into floor vertical correction: body rose ${floorRise.toFixed(4)}m for ${totalRealDrop.toFixed(4)}m real hand drop`);

  // 3. Initial floor contact crossing the reachAssist ramp (default size=5, arms=5) must NOT spike body.y up 3x.
  const floor = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(5, .5, 5), 1.0);
  const initRig = makeRig([floor], 90, {size: 5, arms: 5}, .87);
  initRig.step(0, .24, 0);
  initRig.step(0, .19, 0);
  const beforeTouchY = initRig.body.y;
  const touch = initRig.step(0, .14, 0);
  assert.equal(touch.contacts, 1);
  const touchJump = initRig.body.y - beforeTouchY;
  assert.ok(touchJump < .04,
    `initial contact reachAssistDelta leaked into body.y: jumped ${touchJump.toFixed(4)}m on 0.05m drop`);
  const follow = initRig.step(0, .09, 0);
  assert.equal(follow.launched, false, 'normal 0.05m floor touch must not phantom-launch');

  // 4. Lifting straight up off floor after crossing reachAssist ramp must release near STICK_DISTANCE (~4cm), not stay glued 9cm.
  const liftRig = makeRig([floor], 90, {size: 5, arms: 5}, .87);
  liftRig.step(0, .18, 0);
  let ly = .18;
  for (let i = 0; i < 10; i++) { ly -= .01; liftRig.step(0, ly, 0); }
  let liftDist = 0;
  for (let i = 1; i <= 10; i++) {
    ly += .01;
    liftDist += .01;
    if (liftRig.step(0, ly, 0).contacts === 0) break;
  }
  assert.ok(liftDist <= .051, `floor stayed glued past STICK_DISTANCE after reachAssist ramp: released at ${liftDist.toFixed(3)}m`);

  // 5. clampLength saturation: state.reachAssist never exceeds actual vertical displacement applied to palmTarget.
  const satRig = makeRig([], 90, {size: 10, arms: 10}, .87);
  satRig.step(0, -.30, 0, {reach: .8});
  const satTargetDelta = (satRig.hand.target.y - satRig.hand.locomotionTarget.y);
  assert.ok(satRig.engine.hands[0].reachAssist <= satTargetDelta + 1e-9,
    `reachAssist (${satRig.engine.hands[0].reachAssist}) must not exceed clamped target shift (${satTargetDelta})`);

  // reset() clears contactReachAssistBase cleanly
  wallRig.engine.reset();
  assert.equal(wallRig.engine.hands[0].contactReachAssistBase, 0);
});

test('R147.4: natural diagonal Gorilla Tag floor strides launch forward cleanly across 72/90/120 Hz', () => {
  const floor = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(10, .5, 10), 1.0);

  for (const rate of [72, 90, 120]) {
    for (const [label, outSpeed, tanSpeed] of [
      ['25-deg forward stride', 1.4, 3.0],
      ['30-deg forward stride', 1.6, 2.77],
      ['35-deg forward stride', 2.0, 2.86],
    ]) {
      const rig = makeRig([floor], rate, {jump: 5, weight: 5, grip: 6, slide: 3, size: 3, arms: 5}, .35);
      assert.equal(rig.step(.25, .036, -.30).contacts, 1);
      let hy = .036, hz = -.30;
      let launched = false;
      for (let i = 0; i < Math.ceil(.07 * rate) && !launched; i++) {
        hy -= outSpeed / rate;
        hz += tanSpeed / rate;
        launched = rig.step(.25, hy, hz).launched;
      }
      assert.equal(launched, true, `${label} at ${rate}Hz must break away and launch forward`);
      assert.ok(rig.velocity.z < -2.5, `${label} at ${rate}Hz should launch strongly forward (-Z), got vz=${rig.velocity.z.toFixed(2)}`);
      assert.ok(Math.abs(rig.velocity.z) > rig.velocity.y,
        `${label} at ${rate}Hz must be forward-dominant (|vz|=${Math.abs(rig.velocity.z).toFixed(2)} vs vy=${rig.velocity.y.toFixed(2)})`);
    }
  }

  // Default Quest 3 settings (size=5, arms=5, head.y=0.87) diagonal stride crossing reachAssist ramp
  const defRig = makeRig([floor], 90, {jump: 5, weight: 5, grip: 6, slide: 3, size: 5, arms: 5}, .87);
  let dhy = .30, dhz = -.30, defLaunched = false;
  for (let i = 0; i < 15 && !defLaunched; i++) {
    dhy -= 2.0 / 90;
    dhz += 3.0 / 90;
    defLaunched = defRig.step(.25, dhy, dhz).launched;
  }
  assert.equal(defLaunched, true, 'default Quest 3 diagonal floor stride must launch forward');
  assert.ok(Math.abs(defRig.velocity.z) > defRig.velocity.y,
    `default Quest 3 stride must be forward-dominant (|vz|=${Math.abs(defRig.velocity.z).toFixed(2)} vs vy=${defRig.velocity.y.toFixed(2)})`);

  // Pure horizontal floor sweep (outward = 0) must still stay planted without popping up mid-stroke (R120).
  const flatRig = makeRig([floor], 72, {size: 3, arms: 5}, .35);
  assert.equal(flatRig.step(.25, .036, -.35).contacts, 1);
  for (let i = 1; i <= 10; i++) {
    const rep = flatRig.step(.25, .036, -.35 + (i / 10) * .75);
    assert.equal(rep.launched, false, 'pure horizontal floor sweep must not pop up mid-stroke');
  }
});

test('R147.5: VR Gorilla takeoff preserves horizontal velocity instead of killing it via foot proxyDrag', () => {
  const mainSrc = readFileSync(new URL('../gorilla-lab/main.js', import.meta.url), 'utf8');
  // Existing r117 invariant remains intact AND active takeoff uses solveDrag = 0.
  assert.match(mainSrc, /const proxyDrag=i===0\?\(inVR&&settings\.vrTravel===1&&swimming\?0:3\+settings\.grip\):0;/);
  assert.match(mainSrc, /if\(i===0&&solveDrag>0&&inVR&&settings\.vrTravel===1\)/);
  assert.match(mainSrc, /solve\(point,radius,arena\.boxes,velocity,0,solveDrag,dt,i===0\?walkingSupport:null\)/);

  // Numerical comparison: 0.08s post-launch floor graze with drag=9 vs solveDrag=0
  const floor = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(10, .5, 10), .85);
  const dt = 1 / 90;
  const oldPos = new T.Vector3(0, .13, 0), oldVel = new T.Vector3(0, 1.8, -4.0);
  const newPos = new T.Vector3(0, .13, 0), newVel = new T.Vector3(0, 1.8, -4.0);
  for (let i = 0; i < 7; i++) {
    oldPos.y = .13; newPos.y = .13;
    solve(oldPos, .135, [floor], oldVel, 0, 9, dt);
    solve(newPos, .135, [floor], newVel, 0, 0, dt);
  }
  assert.ok(Math.abs(oldVel.z) < 2.35, `old drag=9 kills horizontal launch speed, got ${oldVel.z.toFixed(2)}`);
  assert.equal(newVel.z, -4.0, 'takeoff solveDrag=0 preserves 100% of forward launch velocity');
});

test('R147.6: resting stability prevents accidental gentle-lift launches and calms idle wall drift', () => {
  const floor = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(5, .5, 5), 1.0);
  const rate = 90;

  // 1. Small 1.2cm resting lift stays anchored with zero slip/release
  const restRig = makeRig([floor], rate, {size: 3, arms: 5}, .35);
  assert.equal(restRig.step(0, .036, 0).contacts, 1);
  const jitter = restRig.step(0, .048, 0);
  assert.equal(jitter.contacts, 1, 'tiny 1.2cm jitter must stay planted 1:1');
  assert.equal(jitter.launched, false);

  // 2. Tiny ~0.30 m/s micro-release (below 0.55 releaseMinSpeed at weight=5) does not phantom-launch;
  //    deliberate ~1.22 m/s push DOES launch smoothly.
  const microRig = makeRig([floor], rate, {size: 3, arms: 5, weight: 5}, .35);
  microRig.step(0, .036, 0);
  let y = .036;
  for (let i = 0; i < 4; i++) {
    y -= .30 / rate;
    microRig.step(0, y, 0);
  }
  const microLift = microRig.step(0, y + .15, 0);
  assert.equal(microLift.launched, false, 'tiny 0.30 m/s micro-release must not phantom-launch');

  const gentleRig = makeRig([floor], rate, {size: 3, arms: 5, weight: 5}, .35);
  gentleRig.step(0, .036, 0);
  y = .036;
  for (let i = 0; i < 4; i++) {
    y -= 1.22 / rate;
    gentleRig.step(0, y, 0);
  }
  const gentleLift = gentleRig.step(0, y + .15, 0);
  assert.equal(gentleLift.launched, true, 'deliberate 1.22 m/s Gorilla Tag push must launch smoothly');

  // 3. Calm idle wall drift (~0.068m over 0.5s, strictly less than previous 0.095m)
  const wall = makeBox(new T.Vector3(.42, .65, 0), new T.Vector3(.02, 1, 2));
  const wallRig = makeRig([wall], rate, {}, .8);
  for (let i = 0; i < 45; i++) {
    const rep = wallRig.step(.39, .55, 0);
    assert.equal(rep.contacts, 1);
    assert.equal(rep.launched, false);
  }
  assert.ok(wallRig.body.y < -.06 && wallRig.body.y > -.085,
    `expected calm idle wall drift in (-0.085, -0.06), got ${wallRig.body.y.toFixed(4)}`);
});
