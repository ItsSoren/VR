import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createSettings} from '../gorilla-lab/game-settings.js';
import {GorillaLocomotion} from '../gorilla-lab/locomotion.js';
import {boxCollider, palmContact} from '../gorilla-lab/physics.js';
import {palmCenter} from '../gorilla-lab/hand-skin.js';
import {placeTrackedPalm} from '../gorilla-lab/xr-palm.js';

function makeBox(position, half, friction = 1, quaternion = new T.Quaternion()) {
  return {
    position, half, min: half.clone().negate(), quaternion,
    mesh: {position, quaternion, visible: true},
    shape: boxCollider(half), friction,
  };
}

function makeRig(boxes, rate = 90, settingsOverrides = {}, handCount = 1) {
  const hands = Array.from({length: handCount}, (_, i) => ({
    side: i === 0 ? 'left' : 'right',
    valid: true,
    mesh: {quaternion: new T.Quaternion()},
    target: new T.Vector3(),
  }));
  const body = new T.Vector3();
  const velocity = new T.Vector3();
  const movement = new T.Vector3();
  const settings = {...createSettings(false), ...settingsOverrides};
  const engine = new GorillaLocomotion(T.Vector3, hands, palmContact);
  return {
    hand: hands[0], hands, body, velocity, movement, settings, engine,
    step(x, y, z, options = {}) {
      const dt = options.dt ?? (1 / rate);
      hands[0].target.set(x, y, z).add(body);
      if (options.quaternion) hands[0].mesh.quaternion.copy(options.quaternion);
      engine.move({
        head: new T.Vector3(0, .8, 0).add(body),
        dt, gravity: options.gravity ?? 9.81, settings, boxes,
        velocity, movement, reach: options.reach ?? 1.1,
        inWater: options.inWater ?? false,
      });
      body.add(movement);
      return engine.finish(movement, velocity);
    },
    stepBoth(l, r, options = {}) {
      const dt = options.dt ?? (1 / rate);
      hands[0].target.set(l[0], l[1], l[2]).add(body);
      hands[1].target.set(r[0], r[1], r[2]).add(body);
      if (options.leftQ) hands[0].mesh.quaternion.copy(options.leftQ);
      if (options.rightQ) hands[1].mesh.quaternion.copy(options.rightQ);
      engine.move({
        head: new T.Vector3(0, .8, 0).add(body),
        dt, gravity: options.gravity ?? 9.81, settings, boxes,
        velocity, movement, reach: options.reach ?? 1.1,
        inWater: options.inWater ?? false,
      });
      body.add(movement);
      return engine.finish(movement, velocity);
    },
  };
}

function spread(values) {
  return Math.max(...values) - Math.min(...values);
}

test('wrist rotation and 180-deg hand flips while anchored produce zero phantom drift, velocity, or pop-off', () => {
  const floor = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(5, .5, 5), 1.0);
  const wall = makeBox(new T.Vector3(.42, 1.0, 0), new T.Vector3(.02, 2.5, 4), 1.0);

  // 1. Direct target rig anchored on floor: flip wrist 180 deg across X, Y, Z axes continuously
  const floorRig = makeRig([floor], 90);
  assert.equal(floorRig.step(0, .05, 0).contacts, 1);
  const anchoredPos = floorRig.body.clone();
  const anchoredAnchor = floorRig.hand.anchor.clone();
  const q = new T.Quaternion();
  const e = new T.Euler();
  for (let i = 1; i <= 36; i++) {
    const angle = (i / 36) * Math.PI * 2;
    e.set(angle, angle * .7, angle * 1.3);
    q.setFromEuler(e);
    const rep = floorRig.step(0, .05, 0, {quaternion: q});
    assert.equal(rep.contacts, 1, `hand must stay cleanly anchored during flip step ${i}`);
    assert.equal(rep.launched, false, `flipping wrist must never trigger phantom launch at step ${i}`);
    assert.ok(floorRig.body.distanceTo(anchoredPos) < 1e-9,
      `wrist flip injected phantom body drift: ${floorRig.body.distanceTo(anchoredPos)}`);
    assert.ok(floorRig.hand.anchor.distanceTo(anchoredAnchor) < 1e-9,
      `wrist flip shifted anchored hand: ${floorRig.hand.anchor.distanceTo(anchoredAnchor)}`);
    assert.equal(floorRig.velocity.length(), 0);
  }
  // Lifting off cleanly after 180-deg flip must NOT inject phantom launch velocity
  const lift = floorRig.step(0, .25, 0, {quaternion: new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), Math.PI)});
  assert.equal(lift.launched, false, 'lifting off after wrist flip must not phantom-launch');
  assert.ok(floorRig.velocity.y <= 0);

  // 2. WebXR gripPosition rig (via placeTrackedPalm): flipping wrist 180 deg in place on floor & wall
  const xrHand = {
    side: 'right',
    valid: true,
    mesh: {quaternion: new T.Quaternion()},
    controllerRotation: new T.Quaternion(),
    gripPosition: new T.Vector3(),
    target: new T.Vector3(),
  };
  const body = new T.Vector3(), velocity = new T.Vector3(), movement = new T.Vector3();
  const settings = createSettings(false);
  const engine = new GorillaLocomotion(T.Vector3, [xrHand], palmContact);
  const stepXR = (pos, quat, boxes) => {
    placeTrackedPalm(xrHand, {position: pos, orientation: quat}, 0, 0, body);
    engine.move({
      head: new T.Vector3(0, .8, 0).add(body),
      dt: 1 / 90, gravity: 9.81, settings, boxes,
      velocity, movement, reach: 1.1,
    });
    body.add(movement);
    xrHand.gripPosition.add(movement);
    return engine.finish(movement, velocity);
  };
  assert.equal(stepXR({x: 0, y: .05, z: 0}, new T.Quaternion(), [floor]).contacts, 1);
  const xrAnchoredBody = body.clone();
  const xrAnchoredPalm = xrHand.anchor.clone().add(palmCenter.clone().applyQuaternion(xrHand.mesh.quaternion));
  for (let i = 1; i <= 18; i++) {
    const flipQ = new T.Quaternion().setFromEuler(new T.Euler((i / 18) * Math.PI, (i / 18) * Math.PI, 0));
    const rep = stepXR({x: 0, y: .05, z: 0}, flipQ, [floor]);
    assert.equal(rep.contacts, 1, `XR hand must keep contact on 180-deg flip step ${i}`);
    assert.equal(rep.launched, false);
    assert.ok(body.distanceTo(xrAnchoredBody) < 1e-9,
      `XR wrist flip injected phantom body drift: ${body.distanceTo(xrAnchoredBody)}`);
    const curPalm = xrHand.anchor.clone().add(palmCenter.clone().applyQuaternion(xrHand.mesh.quaternion));
    assert.ok(curPalm.distanceTo(xrAnchoredPalm) < 1e-9,
      `XR wrist flip shifted world palm anchor: ${curPalm.distanceTo(xrAnchoredPalm)}`);
  }
  const xrLift = stepXR({x: 0, y: .25, z: 0}, new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), Math.PI), [floor]);
  assert.equal(xrLift.launched, false, 'XR liftoff after wrist flip must not phantom-launch');

  // 3. Rotation-invariant contact radius on a vertical wall: flipping wrist 90/180 deg never drops contact
  const wallRig = makeRig([wall], 90);
  // Wall face at x = 0.40, hand at x = 0.37 (3cm from face, inside spherical palm radius 3.6cm)
  assert.equal(wallRig.step(.37, .70, 0).contacts, 1);
  for (const euler of [
    new T.Euler(0, 0, Math.PI / 2),
    new T.Euler(Math.PI, 0, 0),
    new T.Euler(0, Math.PI / 2, Math.PI),
    new T.Euler(Math.PI / 2, Math.PI / 4, Math.PI / 2),
  ]) {
    const rep = wallRig.step(.37, .70, 0, {quaternion: new T.Quaternion().setFromEuler(euler)});
    assert.equal(rep.contacts, 1, 'flipping wrist on vertical wall must never pop off');
    assert.equal(rep.launched, false);
  }
});

test('vertical wall-run sticks cleanly with zero slip and produces sustained forward+upward breakaway launch', () => {
  // High-friction vertical wall on the right (normal = -X, face at x = 0.40)
  const wall = makeBox(new T.Vector3(.42, 2.0, 0), new T.Vector3(.02, 4.0, 10), 1.0);
  const iceWall = makeBox(new T.Vector3(.42, 2.0, 0), new T.Vector3(.02, 4.0, 10), .05);

  // 1. Active vertical wall push has ~0 slip on normal wall vs heavy slip on ice wall
  const normalRig = makeRig([wall], 90);
  const iceRig = makeRig([iceWall], 90);
  normalRig.step(.38, .75, 0);
  iceRig.step(.38, .75, 0);
  const normalAnchorY0 = normalRig.hand.anchor.y;
  const iceAnchorY0 = iceRig.hand.anchor.y;
  let hy = .75;
  for (let i = 0; i < 6; i++) {
    hy -= 2.0 / 90;
    normalRig.step(.38, hy, 0);
    iceRig.step(.38, hy, 0);
  }
  assert.ok(Math.abs(normalRig.hand.anchor.y - normalAnchorY0) < 1e-6,
    `normal vertical wall should stick cleanly (~0 slip), drifted ${normalRig.hand.anchor.y - normalAnchorY0}`);
  assert.ok(Math.abs(iceRig.hand.anchor.y - iceAnchorY0) > .08,
    `ice wall must still slip heavily, drifted ${iceRig.hand.anchor.y - iceAnchorY0}`);

  // 2. Sustained tangential+upward wall-run push triggers breakaway launch WITHOUT needing large outward push
  const launchVy = [];
  const launchVz = [];
  for (const rate of [45, 72, 90, 120]) {
    const rig = makeRig([wall], rate);
    rig.step(.38, .75, 0); // plant hand on vertical wall
    let y = .75, z = 0;
    let launched = false;
    for (let i = 0; i < Math.ceil(.08 * rate) && !launched; i++) {
      // Push down (-Y at 3.2 m/s) and back (+Z at 2.6 m/s) along wall, tiny outward (0.1 m/s)
      y -= 3.2 / rate;
      z += 2.6 / rate;
      const rep = rig.step(.38 + .1 * ((i + 1) / rate), y, z);
      launched = rep.launched;
    }
    assert.equal(launched, true, `strong wall-run push should break away cleanly at ${rate}Hz`);
    assert.ok(rig.velocity.y > 3.2, `wall-run launch should propel upward at ${rate}Hz, got vy=${rig.velocity.y}`);
    assert.ok(rig.velocity.z < -2.6, `wall-run launch should propel forward (-Z) at ${rate}Hz, got vz=${rig.velocity.z}`);
    assert.ok(rig.velocity.x <= 1e-9, `wall-run launch must never point into wall, got vx=${rig.velocity.x}`);
    launchVy.push(rig.velocity.y);
    launchVz.push(rig.velocity.z);
  }
  assert.ok(spread(launchVy) < .2, `wall-run Vy diverged across Hz: ${launchVy.map(v => v.toFixed(3))}`);
  assert.ok(spread(launchVz) < .2, `wall-run Vz diverged across Hz: ${launchVz.map(v => v.toFixed(3))}`);
});

test('wall-to-wall alternating jumps gain height cleanly and grazing off-hand does not half-dilute active push', () => {
  // Opposing vertical walls 0.90m apart: Left wall face at x = -0.45, Right wall face at x = +0.45
  const leftWall = makeBox(new T.Vector3(-.47, 4.0, 0), new T.Vector3(.02, 6.0, 4), 1.0);
  const rightWall = makeBox(new T.Vector3(.47, 4.0, 0), new T.Vector3(.02, 6.0, 4), 1.0);
  const walls = [leftWall, rightWall];
  const rate = 90;
  const rig = makeRig(walls, rate, {}, 2);

  // Simulate 4 alternating wall-to-wall jumps (Left -> Right -> Left -> Right)
  const heights = [rig.body.y];
  for (let jump = 0; jump < 4; jump++) {
    const isLeft = jump % 2 === 0;
    const wallX = isLeft ? -.45 : .45;
    const pushDirX = isLeft ? 1 : -1; // body moves +X off left wall, -X off right wall
    // Wait until airborne body approaches the target wall (or start directly at it on jump 0)
    if (jump > 0) {
      let caught = false;
      for (let f = 0; f < 40 && !caught; f++) {
        const lx = isLeft ? Math.max(-.55, wallX - rig.body.x + .02) : -.18;
        const rx = isLeft ? .18 : Math.min(.55, wallX - rig.body.x - .02);
        const rep = rig.stepBoth([lx, .70, 0], [rx, .70, 0]);
        if (rep.contacts > 0) caught = true;
      }
      assert.equal(caught, true, `jump ${jump}: must catch opposing wall cleanly without release interference`);
    } else {
      const rep = rig.stepBoth([-.43, .70, 0], [.18, .70, 0]);
      assert.equal(rep.contacts, 1);
    }

    // Push downward & across toward opposing wall until launch
    let hy = .70;
    let hx = wallX - rig.body.x + (isLeft ? .02 : -.02);
    let launched = false;
    for (let f = 0; f < 10 && !launched; f++) {
      hy -= 4.2 / rate;
      hx -= pushDirX * (2.6 / rate);
      const l = isLeft ? [hx, hy, 0] : [-.18, .70, 0];
      const r = isLeft ? [.18, .70, 0] : [hx, hy, 0];
      launched = rig.stepBoth(l, r).launched;
    }
    assert.equal(launched, true, `jump ${jump}: alternating wall push must launch`);
    assert.ok(rig.velocity.y > 3.0, `jump ${jump}: must launch strongly upward, got vy=${rig.velocity.y}`);
    assert.ok(rig.velocity.x * pushDirX > 2.0,
      `jump ${jump}: must launch across toward opposing wall, got vx=${rig.velocity.x}`);

    // Fly 10 frames before catching the next wall
    for (let f = 0; f < 10; f++) {
      rig.stepBoth([-.18, .70, 0], [.18, .70, 0]);
    }
    heights.push(rig.body.y);
  }
  assert.ok(heights[4] > heights[0] + 1.4,
    `4 alternating wall-to-wall jumps should gain significant height, got y=${heights.map(h => h.toFixed(2))}`);
  for (let i = 1; i < heights.length; i++) {
    assert.ok(heights[i] > heights[i - 1] + .2,
      `each wall-to-wall jump should climb higher: step ${i} (${heights[i].toFixed(2)} <= ${heights[i - 1].toFixed(2)})`);
  }

  // 2. Active hand pushing while off-hand barely grazes/idles on floor must NOT half-dilute the active push
  const floor = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(5, .5, 5), 1.0);
  const oneHand = makeRig([floor], rate, {}, 1);
  oneHand.step(0, .05, 0);
  let y1 = .05;
  for (let i = 0; i < 4; i++) { y1 -= 2.2 / rate; oneHand.step(0, y1, 0); }
  const oneMove = oneHand.body.y;
  oneHand.step(0, y1 + .15, 0);
  const oneLaunchVy = oneHand.velocity.y;

  const twoHand = makeRig([floor], rate, {}, 2);
  twoHand.stepBoth([-.2, .05, 0], [.2, .05, 0]); // both touch floor; right hand stays idle/grazing
  let y2 = .05;
  for (let i = 0; i < 4; i++) { y2 -= 2.2 / rate; twoHand.stepBoth([-.2, y2, 0], [.2, .05, 0]); }
  const twoMove = twoHand.body.y;
  twoHand.stepBoth([-.2, y2 + .15, 0], [.2, .20, 0]);
  const twoLaunchVy = twoHand.velocity.y;

  assert.ok(twoMove > oneMove * .85,
    `grazing idle off-hand must not half-dilute active push displacement (${twoMove.toFixed(4)} vs ${oneMove.toFixed(4)})`);
  assert.ok(twoLaunchVy > oneLaunchVy * .85,
    `grazing idle off-hand must not half-dilute active launch velocity (${twoLaunchVy.toFixed(3)} vs ${oneLaunchVy.toFixed(3)})`);
});

test('arm swing velocity transfers proportionally and frame-rate independently across 60/90/120 Hz', () => {
  const floor = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(6, .5, 6), 1.0);
  const rates = [60, 90, 120];
  const swingSpeeds = [1.8, 3.0, 4.5, 5.8];
  const bySpeed = new Map();

  for (const v of swingSpeeds) {
    const launches = [];
    for (const rate of rates) {
      const rig = makeRig([floor], rate);
      // Start slightly airborne and whip downward continuously through contact
      let y = .12;
      rig.step(0, y, 0);
      let launched = false;
      const maxSteps = Math.ceil(.065 * rate);
      for (let i = 0; i < maxSteps && !launched; i++) {
        y -= v / rate;
        launched = rig.step(0, y, 0).launched;
      }
      if (!launched) launched = rig.step(0, y + .18, 0).launched;
      assert.equal(launched, true, `arm swing ${v} m/s must launch at ${rate}Hz`);
      launches.push(rig.velocity.y);
    }
    assert.ok(spread(launches) < .2,
      `arm swing ${v} m/s launch diverged across 60/90/120Hz: ${launches.map(x => x.toFixed(3))}`);
    // True GorillaLocomotion ~1.20x proportional scaling (bounded by maxJumpSpeed 7.2)
    const expected = Math.min(7.2, v * 1.2);
    for (const got of launches) {
      assert.ok(Math.abs(got - expected) < .35,
        `arm swing ${v} m/s expected ~${expected.toFixed(2)} m/s, got ${got.toFixed(3)}`);
    }
    bySpeed.set(v, launches[1]); // 90Hz reference
  }

  // Strict monotonic proportionality from gentle swing -> fast whip
  for (let i = 1; i < swingSpeeds.length; i++) {
    const prev = bySpeed.get(swingSpeeds[i - 1]);
    const curr = bySpeed.get(swingSpeeds[i]);
    assert.ok(curr > prev + .9,
      `faster arm swing (${swingSpeeds[i]} m/s -> ${curr.toFixed(2)}) must launch strictly faster than (${swingSpeeds[i - 1]} m/s -> ${prev.toFixed(2)})`);
  }
});
