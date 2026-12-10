import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createSettings} from '../gorilla-lab/game-settings.js';
import {GorillaLocomotion} from '../gorilla-lab/locomotion.js';
import {boxCollider, palmContact} from '../gorilla-lab/physics.js';

const RATES = [45, 72, 90, 120];
const ALL_RATES = [30, 45, 60, 72, 90, 120];

function makeBox(position, half, friction = 1, quaternion = new T.Quaternion()) {
  return {
    position, half, min: half.clone().negate(), quaternion,
    mesh: {position, quaternion, visible: true},
    shape: boxCollider(half), friction,
  };
}

function makeRig(boxes, rate = 90, settingsOverrides = {}, handCount = 1) {
  const hands = Array.from({length: handCount}, () => ({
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
      const inputDt = options.inputDt ?? dt;
      const inWater = options.inWater ?? false;
      hands[0].target.set(x, y, z).add(body);
      engine.move({
        head: new T.Vector3(0, .8, 0).add(body),
        dt, inputDt, gravity: options.gravity ?? 9.81, settings, boxes,
        velocity, movement, reach: options.reach ?? 1.1, inWater,
      });
      const applied = options.blocked ? new T.Vector3() : movement;
      body.add(applied);
      return engine.finish(applied, velocity, options.viewOffsetDelta ?? 0);
    },
    stepBoth(l, r, options = {}) {
      const dt = options.dt ?? (1 / rate);
      const inputDt = options.inputDt ?? dt;
      const inWater = options.inWater ?? false;
      hands[0].target.set(l[0], l[1], l[2]).add(body);
      hands[1].target.set(r[0], r[1], r[2]).add(body);
      engine.move({
        head: new T.Vector3(0, .8, 0).add(body),
        dt, inputDt, gravity: options.gravity ?? 9.81, settings, boxes,
        velocity, movement, reach: options.reach ?? 1.1, inWater,
      });
      const applied = options.blocked ? new T.Vector3() : movement;
      body.add(applied);
      return engine.finish(applied, velocity, options.viewOffsetDelta ?? 0);
    },
  };
}

function spread(values) {
  return Math.max(...values) - Math.min(...values);
}

test('exact midpoint/Verlet flight produces identical jump arcs across 30/45/60/72/90/120 Hz', () => {
  const g = 9.81;
  const v0 = new T.Vector3(3.4, 5.4, -1.9);
  const exactHalf = new T.Vector3(v0.x * .5, v0.y * .5 - .5 * g * .25, v0.z * .5);
  const exactOne = new T.Vector3(v0.x * 1.0, v0.y * 1.0 - .5 * g * 1.0, v0.z * 1.0);
  const analyticalApex = (v0.y * v0.y) / (2 * g);
  const peaks = [];

  for (const rate of ALL_RATES) {
    const rig = makeRig([], rate);
    rig.velocity.copy(v0);
    let peak = 0;
    let halfPos = null;
    for (let i = 1; i <= rate; i++) {
      rig.step(0, .5, 0, {gravity: g});
      if (rig.body.y > peak) peak = rig.body.y;
      if (i === rate / 2) halfPos = rig.body.clone();
    }
    if (halfPos) {
      assert.ok(halfPos.distanceTo(exactHalf) < 1e-11,
        `${rate}Hz t=0.5s mismatch: ${halfPos.toArray()} vs ${exactHalf.toArray()}`);
    }
    assert.ok(rig.body.distanceTo(exactOne) < 1e-11,
      `${rate}Hz t=1.0s mismatch: ${rig.body.toArray()} vs ${exactOne.toArray()}`);
    // Sampling discretization at exact apex is bounded by g*dt^2/8 (< 1.4mm even at 30Hz).
    assert.ok(Math.abs(peak - analyticalApex) <= g / (8 * rate * rate) + 1e-9,
      `${rate}Hz apex ${peak} deviated from analytical ${analyticalApex}`);
    peaks.push(peak);
  }
  assert.ok(spread(peaks) < .002, `apex height spread across 30-120Hz too large: ${spread(peaks)}`);

  // inWater free drift keeps constant velocity identically across rates.
  const waterEnd = [];
  for (const rate of RATES) {
    const rig = makeRig([], rate);
    rig.velocity.set(1.5, .4, -2.2);
    for (let i = 0; i < rate / 3; i++) rig.step(.2, .5, 0, {inWater: true, gravity: g});
    assert.ok(Math.abs(rig.velocity.y - .4) < 1e-12);
    waterEnd.push(rig.body.clone());
  }
  for (const pos of waterEnd) {
    assert.ok(pos.distanceTo(waterEnd[0]) < 1e-11);
  }
});

test('ground slaps and medium/brisk pushes launch with frame-rate-invariant velocity across 45/72/90/120 Hz', () => {
  const floor = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(5, .5, 5));

  // 1. Medium controlled push (2.0 m/s downward for 0.044s, then liftoff): proportional ~2.4 m/s
  const mediumSpeeds = [];
  for (const rate of RATES) {
    const rig = makeRig([floor], rate);
    rig.step(0, .05, 0); // plant hand cleanly on floor
    const pushTime = .0444;
    const steps = Math.round(pushTime * rate);
    let y = .05;
    for (let i = 0; i < steps; i++) {
      y -= 2.0 / rate;
      const rep = rig.step(0, y, 0);
      assert.equal(rep.contacts, 1, `medium push should stay planted at ${rate}Hz`);
      assert.equal(rep.launched, false, `medium 2.0m/s push must not break away early at ${rate}Hz`);
    }
    const launch = rig.step(0, y + .15, 0);
    assert.equal(launch.launched, true, `medium push must launch on liftoff at ${rate}Hz`);
    mediumSpeeds.push(rig.velocity.y);
  }
  assert.ok(spread(mediumSpeeds) < .15,
    `medium push launch velocities diverged across 45-120Hz: ${mediumSpeeds.map(v => v.toFixed(3))}`);
  assert.ok(mediumSpeeds.every(v => v >= 2.0 && v <= 2.9));

  // 2. Sustained brisk push (3.0 m/s downward): breakaway triggers cleanly with invariant speed
  const briskSpeeds = [];
  for (const rate of RATES) {
    const rig = makeRig([floor], rate);
    rig.step(0, .05, 0);
    let y = .05;
    let launched = false;
    for (let i = 0; i < Math.ceil(.09 * rate) && !launched; i++) {
      y -= 3.0 / rate;
      launched = rig.step(0, y, 0).launched;
    }
    assert.equal(launched, true, `brisk push should break away at ${rate}Hz`);
    briskSpeeds.push(rig.velocity.y);
  }
  assert.ok(spread(briskSpeeds) < .15,
    `brisk push launch velocities diverged across 45-120Hz: ${briskSpeeds.map(v => v.toFixed(3))}`);
  assert.ok(briskSpeeds.every(v => v >= 3.2 && v <= 4.0));

  // 3. Fast ground slap starting mid-air (6.0 m/s continuous downstroke hitting floor mid-frame)
  const slapSpeeds = [];
  for (const rate of RATES) {
    const rig = makeRig([floor], rate);
    let y = .16;
    rig.step(0, y, 0); // start airborne
    let launched = false;
    for (let i = 0; i < Math.ceil(.07 * rate) && !launched; i++) {
      y -= 6.0 / rate;
      launched = rig.step(0, y, 0).launched;
    }
    if (!launched) launched = rig.step(0, y + .20, 0).launched;
    assert.equal(launched, true, `fast ground slap must launch at ${rate}Hz`);
    slapSpeeds.push(rig.velocity.y);
  }
  assert.ok(spread(slapSpeeds) < .15,
    `fast slap launch velocities diverged across 45-120Hz: ${slapSpeeds.map(v => v.toFixed(3))}`);
  assert.ok(slapSpeeds.every(v => v >= 6.8 && v <= 7.5));
});

test('surface slip, ice glide, blocked residual decay, and sloped ice slide are dt-independent across 45/60/72/90/120 Hz', () => {
  const flatIce = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(6, .5, 6), .05);
  const flatGrip = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(6, .5, 6), 1.0);
  const testRates = [45, 60, 72, 90, 120];

  // 1. Free-body horizontal push across flat ice (slip > 0) vs full grip (slip === 0)
  // T = 1/3 s gives exact integer frame counts at 45 (15), 60 (20), 72 (24), 90 (30), and 120 (40) Hz.
  const iceBodyMoves = [];
  const iceAnchorSlides = [];
  const gripBodyMoves = [];
  for (const rate of testRates) {
    const iceRig = makeRig([flatIce], rate);
    iceRig.step(0, .02, 0);
    const startAnchorX = iceRig.hand.anchor.x;
    const steps = Math.round((1 / 3) * rate);
    let hx = 0;
    for (let i = 0; i < steps; i++) {
      hx -= 1.5 / rate;
      const rep = iceRig.step(hx, .02, 0);
      assert.equal(rep.contacts, 1);
    }
    iceBodyMoves.push(iceRig.body.x);
    iceAnchorSlides.push(iceRig.hand.anchor.x - startAnchorX);

    const gripRig = makeRig([flatGrip], rate);
    gripRig.step(0, .02, 0);
    const gripStartAnchor = gripRig.hand.anchor.x;
    hx = 0;
    for (let i = 0; i < steps; i++) {
      hx -= 1.5 / rate;
      gripRig.step(hx, .02, 0);
    }
    assert.ok(Math.abs(gripRig.hand.anchor.x - gripStartAnchor) < 1e-12,
      `slip === 0 must keep exact 0 anchor slide at ${rate}Hz`);
    gripBodyMoves.push(gripRig.body.x);
  }
  assert.ok(spread(iceBodyMoves) < 1e-6,
    `flat ice push body displacement diverged across Hz: ${iceBodyMoves.map(v => v.toFixed(6))}`);
  assert.ok(spread(iceAnchorSlides) < 1e-6,
    `flat ice anchor slip diverged across Hz: ${iceAnchorSlides.map(v => v.toFixed(6))}`);
  assert.ok(spread(gripBodyMoves) < 1e-9);
  assert.ok(iceBodyMoves[0] > .02 && iceBodyMoves[0] < gripBodyMoves[0] * .2,
    `ice should slip heavily compared to full grip (${iceBodyMoves[0]} vs ${gripBodyMoves[0]})`);

  // 2. Blocked-body residual tangential relaxation (the classic per-frame 120Hz=2x-60Hz bug!)
  const slipperyFloor = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(6, .5, 6), .52);
  const residualLeft = [];
  for (const rate of testRates) {
    const rig = makeRig([slipperyFloor], rate);
    // Establish initial contact, then inject a clean carried-over tangential residual offset while blocked.
    rig.step(0, .02, 0, {blocked: true});
    rig.engine.hands[0].previousPalm.x = .18;
    rig.engine.hands[0].previousTarget.x = 0;
    const frames = Math.round((1 / 3) * rate); // 15, 20, 24, 30, 40 exact integer frames!
    for (let i = 0; i < frames; i++) {
      rig.step(0, .02, 0, {blocked: true});
    }
    residualLeft.push(rig.hand.anchor.x);
  }
  assert.ok(spread(residualLeft) < 1e-6,
    `blocked residual slip decay must match identically across 45-120Hz, got: ${residualLeft.map(v => v.toFixed(6))}`);
  assert.ok(residualLeft[0] > .01 && residualLeft[0] < .03,
    `calibrated 72Hz exponential decay should land around ~0.016m, got ${residualLeft[0]}`);

  // 3. Sloped ice downhill slide (30 deg ice ramp) across 45/60/72/90/120 Hz
  const rampQ = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), -Math.PI / 6);
  const iceRamp = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(6, .5, 6), .05, rampQ);
  const rampDrops = [];
  for (const rate of testRates) {
    const rig = makeRig([iceRamp], rate);
    rig.step(0, .05, 0); // make contact with ramp
    const frames = Math.round((1 / 3) * rate); // exact 1/3 s at all 5 rates!
    const startY = rig.body.y;
    for (let i = 0; i < frames; i++) {
      const rep = rig.step(0, .05, 0);
      assert.equal(rep.contacts, 1);
      assert.equal(rep.launched, false);
    }
    rampDrops.push(rig.body.y - startY);
  }
  assert.ok(spread(rampDrops) < .002,
    `sloped ice downhill slide diverged across 45-120Hz: ${rampDrops.map(v => v.toFixed(4))}`);
  assert.ok(rampDrops[0] < -.04, `resting hand on 30deg ice ramp must slide downhill, got ${rampDrops[0]}`);

  // 4. Sliding off the edge of an ice block releases consistently at both 45 Hz and 120 Hz (no 120 Hz edge glue)
  const smallIce = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(.25, .5, 2), .05);
  for (const rate of [45, 120]) {
    const rig = makeRig([smallIce], rate);
    rig.step(.18, .02, 0);
    let released = false;
    let hx = .18;
    for (let i = 0; i < Math.ceil(.20 * rate); i++) {
      hx += 1.5 / rate; // slide hand past the +0.25m ice edge
      const rep = rig.step(hx, .02, 0);
      if (rep.contacts === 0) {
        released = true;
        break;
      }
    }
    assert.equal(released, true, `sliding past ice edge must release cleanly at ${rate}Hz (no edge super-glue)`);
  }
});

test('wall climbs, wall-runs, and two-hand pinch climbs are frame-rate invariant across 45/72/90/120 Hz', () => {
  // 1. Single-hand wall climb & wall-run launch
  const wall = makeBox(new T.Vector3(.42, 1.0, 0), new T.Vector3(.02, 2.5, 4), 1.0);
  const climbSpeeds = [];
  const wallLaunchVx = [];
  const wallLaunchVy = [];
  for (const rate of RATES) {
    const rig = makeRig([wall], rate);
    rig.step(.39, .75, 0); // grab wall (above reachAssist threshold so climb is pure hand displacement)
    const startY = rig.body.y;
    const duration = .0889;
    const steps = Math.round(duration * rate);
    let hx = .39, hy = .75;
    for (let i = 0; i < steps; i++) {
      hx += .55 / rate;
      hy -= 2.8 / rate;
      const rep = rig.step(hx, hy, 0);
      assert.equal(rep.contacts, 1);
      assert.equal(rep.launched, false);
    }
    climbSpeeds.push((rig.body.y - startY) / (steps / rate));
    const launch = rig.step(hx - .12, hy, 0); // release away from wall
    assert.equal(launch.launched, true, `wall climb release must launch at ${rate}Hz`);
    wallLaunchVx.push(rig.velocity.x);
    wallLaunchVy.push(rig.velocity.y);
  }
  assert.ok(spread(climbSpeeds) < .01,
    `wall climb speeds diverged across 45-120Hz: ${climbSpeeds.map(v => v.toFixed(4))}`);
  assert.ok(spread(wallLaunchVy) < .15,
    `wall climb launch Vy diverged across 45-120Hz: ${wallLaunchVy.map(v => v.toFixed(3))}`);
  assert.ok(wallLaunchVx.every(vx => vx < -.4) && wallLaunchVy.every(vy => vy > 1.8));

  // 2. Two-hand pinch climb on a vertical pillar with 1-frame staggered release
  const pillar = makeBox(new T.Vector3(0, 1.2, -.35), new T.Vector3(.16, 2.5, .16), 1.0);
  const pinchSpeeds = [];
  const pinchLaunchVy = [];
  for (const rate of RATES) {
    const rig = makeRig([pillar], rate, {}, 2);
    // Left hand on -x face (-0.16), right hand on +x face (+0.16)
    const grab = rig.stepBoth([-.18, .75, -.35], [.18, .75, -.35]);
    assert.equal(grab.contacts, 2, `both hands should grip pillar at ${rate}Hz`);
    const startY = rig.body.y;
    const steps = Math.round(.111 * rate);
    let hy = .75;
    for (let i = 0; i < steps; i++) {
      hy -= 2.6 / rate;
      const rep = rig.stepBoth([-.15, hy, -.35], [.15, hy, -.35]);
      assert.equal(rep.contacts, 2);
      assert.equal(rep.launched, false, `pinch climb should track smoothly without mid-climb ejection at ${rate}Hz`);
    }
    pinchSpeeds.push((rig.body.y - startY) / (steps / rate));
    // Staggered release: left releases 1 frame before right (common in real VR!)
    const r1 = rig.stepBoth([-.32, hy, -.35], [.15, hy, -.35]);
    assert.equal(r1.contacts, 1);
    assert.equal(r1.launched, false);
    const r2 = rig.stepBoth([-.32, hy, -.35], [.32, hy, -.35]);
    assert.equal(r2.launched, true, `staggered pinch-climb release must launch at ${rate}Hz`);
    pinchLaunchVy.push(rig.velocity.y);
  }
  assert.ok(spread(pinchSpeeds) < .01,
    `pinch climb speeds diverged across 45-120Hz: ${pinchSpeeds.map(v => v.toFixed(4))}`);
  assert.ok(spread(pinchLaunchVy) < .2,
    `pinch climb launch Vy diverged across 45-120Hz: ${pinchLaunchVy.map(v => v.toFixed(3))}`);
  assert.ok(pinchLaunchVy.every(vy => vy > 1.8));
});

test('maxStep scales with dt, stuck anchors unstick cleanly, jitter does not drop pushes, and ceiling/water transitions stay invariant', () => {
  const floor = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(6, .5, 6));

  // 1. maxStep scales with inputDt (40 m/s), never a fixed 0.45 m/frame cap
  for (const rate of [90, 120]) {
    const rig = makeRig([floor], rate);
    rig.step(0, .02, 0);
    rig.step(0, -.65, 0); // huge 0.67m single-frame jump into floor
    const expectedCap = 40 / rate;
    assert.ok(rig.movement.length() <= expectedCap + 1e-6,
      `${rate}Hz maxStep should cap at ${expectedCap.toFixed(4)}m (40m/s), got ${rig.movement.length().toFixed(4)}m`);
  }

  // 2. Stuck anchor unsticks cleanly when target stretches far away tangentially while body is blocked
  const rigStuck = makeRig([floor], 90);
  assert.equal(rigStuck.step(0, .02, 0, {blocked: true}).contacts, 1);
  // Drag hand 0.70m tangentially along the floor without lifting vertically while body is blocked
  rigStuck.step(.70, .02, 0, {blocked: true});
  // Anchor must re-seat horizontally right under target (not stay stuck 0.70m back and yank the body)
  assert.ok(Math.abs(rigStuck.hand.anchor.x - rigStuck.hand.locomotionTarget.x) < 1e-6,
    `overstretched anchor should re-seat horizontally at target: dx=${Math.abs(rigStuck.hand.anchor.x - rigStuck.hand.locomotionTarget.x)}`);
  // And dragging tangentially off a small ledge while blocked releases cleanly instead of staying glued
  const smallLedge = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(.3, .5, .3));
  const rigLedge = makeRig([smallLedge], 90);
  assert.equal(rigLedge.step(0, .02, 0, {blocked: true}).contacts, 1);
  assert.equal(rigLedge.step(.70, .02, 0, {blocked: true}).contacts, 0,
    'dragging hand > UNSTICK_DISTANCE off a ledge while blocked must release cleanly');

  // 3. High-Hz 1-frame duplicate controller sample (micro-jitter) mid-push does not drop launch
  const jitterRig = makeRig([floor], 120);
  jitterRig.step(0, .05, 0);
  let y = .05;
  for (let i = 0; i < 3; i++) {
    y -= 2.2 / 120;
    jitterRig.step(0, y, 0);
  }
  // Duplicate controller pose for 1 frame (8.3ms < IDLE_RESET_SECONDS)
  const dup = jitterRig.step(0, y, 0);
  assert.equal(dup.contacts, 1);
  assert.equal(dup.launched, false);
  for (let i = 0; i < 2; i++) {
    y -= 2.2 / 120;
    jitterRig.step(0, y, 0);
  }
  const afterJitter = jitterRig.step(0, y + .15, 0);
  assert.equal(afterJitter.launched, true, '1-frame 120Hz controller duplicate must not drop push launch');
  assert.ok(jitterRig.velocity.y > 2.0 && jitterRig.velocity.y < 3.2);

  // 4. Ceiling bonk never launches across 45/72/90/120 Hz
  const ceiling = makeBox(new T.Vector3(0, 1.8, 0), new T.Vector3(4, .5, 4)); // bottom at y = 1.3
  for (const rate of RATES) {
    const rig = makeRig([ceiling], rate);
    rig.step(0, 1.28, 0);
    for (let i = 0; i < Math.ceil(.05 * rate); i++) {
      const rep = rig.step(0, 1.28 + (i + 1) * (3.0 / rate), 0);
      assert.equal(rep.launched, false, `ceiling brace must never launch at ${rate}Hz`);
    }
    const release = rig.step(0, 1.0, 0);
    assert.equal(release.launched, false, `releasing sole ceiling contact must never launch at ${rate}Hz`);
  }

  // 5. Water-to-land rim climb & vault is frame-rate invariant across 45/72/90/120 Hz
  const poolRim = makeBox(new T.Vector3(0, 1.0, -1.0), new T.Vector3(3, .2, .5));
  const climbRates = [];
  const vaultSpeeds = [];
  for (const rate of RATES) {
    const rig = makeRig([poolRim], rate);
    rig.body.set(0, .6, -.2);
    rig.velocity.set(0, -.2, -.6);
    rig.step(0, .62, -.55, {inWater: true});
    let hy = .62;
    const pullSteps = Math.round(.0556 * rate);
    const startY = rig.body.y;
    for (let i = 0; i < pullSteps; i++) {
      hy -= 1.6 / rate;
      assert.equal(rig.step(0, hy, -.55, {inWater: true}).launched, false);
    }
    climbRates.push((rig.body.y - startY) / (pullSteps / rate));
    // Exit water seamlessly and push steadily at 2.2 m/s for 1/15 s, then release to vault onto deck
    const vaultSteps = Math.round(.0667 * rate);
    for (let i = 0; i < vaultSteps; i++) {
      hy -= 2.2 / rate;
      assert.equal(rig.step(0, hy, -.55, {inWater: false}).launched, false);
    }
    const launched = rig.step(0, hy + .14, -.55, {inWater: false});
    assert.equal(launched.launched, true, `water-to-land rim vault must launch at ${rate}Hz`);
    vaultSpeeds.push(rig.velocity.y);
  }
  assert.ok(spread(climbRates) < .01,
    `underwater rim hoist speed diverged across 45-120Hz: ${climbRates.map(v => v.toFixed(4))}`);
  assert.ok(spread(vaultSpeeds) < .05,
    `water-to-land vault velocity diverged across 45-120Hz: ${vaultSpeeds.map(v => v.toFixed(4))}`);
  assert.ok(vaultSpeeds.every(v => v > 2.4 && v < 2.9));
});
