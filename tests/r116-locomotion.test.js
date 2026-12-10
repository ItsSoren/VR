import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createSettings} from '../gorilla-lab/game-settings.js';
import {GorillaLocomotion} from '../gorilla-lab/locomotion.js';
import {boxCollider, palmContact} from '../gorilla-lab/physics.js';

function makeBox(position, half, friction = 1) {
  const quaternion = new T.Quaternion();
  return {
    position, half, min: half.clone().negate(), quaternion,
    mesh: {position, quaternion, visible: true},
    shape: boxCollider(half), friction,
  };
}

function makeRig(boxes, rate = 90, settingsOverrides = {}) {
  const hand = {valid: true, mesh: {quaternion: new T.Quaternion()}, target: new T.Vector3()};
  const body = new T.Vector3();
  const velocity = new T.Vector3();
  const movement = new T.Vector3();
  const settings = {...createSettings(false), ...settingsOverrides};
  const engine = new GorillaLocomotion(T.Vector3, [hand], palmContact);
  return {
    hand, body, velocity, movement, settings, engine,
    step(x, y, z, options = {}) {
      const dt = options.dt ?? (1 / rate);
      const inWater = options.inWater ?? false;
      hand.target.set(x, y, z).add(body);
      engine.move({
        head: new T.Vector3(0, .8, 0).add(body),
        dt, gravity: options.gravity ?? 9.81, settings, boxes,
        velocity, movement, reach: 1.1, inWater,
      });
      body.add(movement);
      return engine.finish(movement, velocity);
    },
  };
}

test('fast 1-frame and 2-frame hard ground slaps launch strongly and are never dropped', () => {
  const floor = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(4, .5, 4));
  for (const rate of [72, 90, 120]) {
    // 1-frame hard slap from above floor followed by immediate liftoff
    const oneFrame = makeRig([floor], rate);
    assert.equal(oneFrame.step(0, .24, 0).contacts, 0);
    const slap = oneFrame.step(0, -.06, 0);
    assert.equal(slap.contacts, 1);
    const liftoff = oneFrame.step(0, .24, 0);
    assert.equal(liftoff.launched, true, `1-frame slap should launch at ${rate}Hz`);
    assert.ok(oneFrame.velocity.y > 5.0 && oneFrame.velocity.y <= 7.5,
      `1-frame slap launch speed at ${rate}Hz out of realistic range: ${oneFrame.velocity.y}`);

    // 2-frame hard downward slap into floor (stays anchored deep into floor on frame 2)
    const twoFrame = makeRig([floor], rate);
    assert.equal(twoFrame.step(0, .24, 0).contacts, 0);
    const hit1 = twoFrame.step(0, -.02, 0);
    assert.equal(hit1.contacts, 1);
    const hit2 = twoFrame.step(0, -.26, 0);
    assert.equal(hit2.launched, true, `2-frame slap should launch at ${rate}Hz`);
    assert.ok(twoFrame.velocity.y > 5.0 && twoFrame.velocity.y <= 7.5,
      `2-frame slap launch speed at ${rate}Hz out of realistic range: ${twoFrame.velocity.y}`);
  }
});

test('medium push produces a controlled proportional hop without skyrocketing and is strictly slower than a hard slap', () => {
  const floor = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(4, .5, 4));
  const rate = 90;
  const dt = 1 / rate;

  // Medium push (~2.0 m/s over 4 frames, then release): stays planted 1:1 while pushing, launches ~1.2x on release.
  const medium = makeRig([floor], rate);
  medium.step(0, .05, 0); // plant hand gently on floor
  let y = .05;
  for (let i = 0; i < 4; i++) {
    y -= 2.0 * dt;
    const report = medium.step(0, y, 0);
    assert.equal(report.contacts, 1);
    assert.equal(report.launched, false, 'medium 2.0 m/s push should track 1:1 while planted without premature ejection');
  }
  const medLaunch = medium.step(0, y + .12, 0); // lift off
  assert.equal(medLaunch.launched, true);
  // True GorillaLocomotion ~1.20x multiplier -> ~2.4 m/s (NOT 2.0 * 2.43 = 4.86 m/s skyrocket!)
  assert.ok(medium.velocity.y >= 1.9 && medium.velocity.y <= 3.1,
    `medium push velocity should be controlled (~2.4 m/s), got ${medium.velocity.y}`);

  // Brisk push (~2.8 m/s sustained): controlled proportional hop
  const brisk = makeRig([floor], rate);
  brisk.step(0, .05, 0);
  y = .05;
  let briskLaunched = false;
  for (let i = 0; i < 5 && !briskLaunched; i++) {
    y -= 2.8 * dt;
    briskLaunched = brisk.step(0, y, 0).launched;
  }
  assert.equal(briskLaunched, true);
  assert.ok(brisk.velocity.y >= 2.8 && brisk.velocity.y <= 4.2,
    `brisk push velocity should be proportional (~3.36 m/s), got ${brisk.velocity.y}`);

  // Hard fast slap (~6.0 m/s over 2 frames): strictly stronger than both medium and brisk pushes
  const hard = makeRig([floor], rate);
  hard.step(0, .05, 0);
  y = .05;
  let hardLaunched = false;
  for (let i = 0; i < 3 && !hardLaunched; i++) {
    y -= 6.0 * dt;
    hardLaunched = hard.step(0, y, 0).launched;
  }
  assert.equal(hardLaunched, true);
  assert.ok(hard.velocity.y > brisk.velocity.y + 1.5,
    `hard slap (${hard.velocity.y}) must be strictly faster than brisk push (${brisk.velocity.y})`);
  assert.ok(brisk.velocity.y > medium.velocity.y + .4,
    `brisk push (${brisk.velocity.y}) must be faster than medium push (${medium.velocity.y})`);
  assert.ok(hard.velocity.y <= 7.5, `hard slap must stay realistically bounded, got ${hard.velocity.y}`);
});

test('resting hand slides cleanly on a wall and idle pause before gentle liftoff never phantom-jumps', () => {
  const wall = makeBox(new T.Vector3(.42, .65, 0), new T.Vector3(.02, 1, 2));
  const wallRig = makeRig([wall], 90);
  for (let i = 0; i < 45; i++) {
    const report = wallRig.step(.39, .55, 0);
    assert.equal(report.contacts, 1);
    assert.equal(report.launched, false);
  }
  assert.ok(wallRig.body.y < -.06 && wallRig.body.y > -.35);

  // Brief push, then hold stationary on the floor > 40ms, then lift gently -> no phantom jump
  const floor = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(4, .5, 4));
  const floorRig = makeRig([floor], 90);
  floorRig.step(0, .05, 0);
  floorRig.step(0, .02, 0); // brief small push
  for (let i = 0; i < 6; i++) {
    const rest = floorRig.step(0, .02, 0);
    assert.equal(rest.launched, false);
  }
  const gentleLift = floorRig.step(0, .20, 0);
  assert.equal(gentleLift.launched, false);
  assert.equal(floorRig.velocity.y <= 0, true);
});

test('inWater preserves free swim velocity when 0 hands touch solids and enables solid grab, pull-up, and rim launch', () => {
  const poolFloor = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(5, .5, 5));
  const poolRim = makeBox(new T.Vector3(0, 1.0, -1.0), new T.Vector3(3, .2, .5)); // top at y = 1.2, front at z = -0.5

  // 1. Free swimming (0 solid contacts): velocity is NOT affected by air gravity or clobbered
  const swim = makeRig([poolFloor, poolRim], 90);
  swim.body.set(0, .6, 0);
  swim.velocity.set(1.2, .35, -2.4);
  for (let i = 0; i < 5; i++) {
    const report = swim.step(.25, .4, -.1, {inWater: true});
    assert.equal(report.contacts, 0);
    assert.equal(report.launched, false);
    assert.ok(Math.abs(swim.velocity.x - 1.2) < 1e-9);
    assert.ok(Math.abs(swim.velocity.y - .35) < 1e-9, `inWater must not apply air gravity, got vy=${swim.velocity.y}`);
    assert.ok(Math.abs(swim.velocity.z - (-2.4)) < 1e-9);
  }

  // 2. Grabbing and pulling up on a solid pool rim while inWater: true, transitioning smoothly to dry land
  const climb = makeRig([poolFloor, poolRim], 90);
  climb.body.set(0, .6, -.2);
  climb.velocity.set(0, -.2, -.8); // drifting in water before grab
  // Reach forward onto top of pool rim (top y = 1.2 -> relative y = 0.6, z = -0.7 -> relative z = -0.5)
  assert.equal(climb.step(0, .66, -.55, {inWater: true}).contacts, 0);
  const grab = climb.step(0, .62, -.55, {inWater: true});
  assert.equal(grab.contacts, 1);
  assert.equal(climb.hand.surface, poolRim);
  assert.equal(climb.velocity.length(), 0, 'anchoring to a solid rim zeroes drift velocity');

  const startY = climb.body.y;
  // Pull body upward 1:1 while still in water
  let handY = .62;
  for (let i = 0; i < 5; i++) {
    handY -= .018; // ~1.6 m/s controlled pull-up
    const pull = climb.step(0, handY, -.55, {inWater: true});
    assert.equal(pull.contacts, 1);
    assert.equal(pull.launched, false);
  }
  assert.ok(climb.body.y > startY + .07, `pulling on rim should hoist player up, deltaY=${climb.body.y - startY}`);

  // Transition seamlessly to inWater: false (exited water, no reset()) and push off rim onto deck
  let launchedOut = false;
  for (let i = 0; i < 4 && !launchedOut; i++) {
    handY -= .045;
    launchedOut = climb.step(0, handY, -.55, {inWater: false}).launched;
  }
  assert.equal(launchedOut, true, 'hoisting out of water onto rim must launch cleanly without reset');
  assert.ok(climb.velocity.y > 2.5, `rim vault should launch player upward, got vy=${climb.velocity.y}`);

  // 3. Pushing off submerged pool floor while inWater: true launches upward
  const floorPush = makeRig([poolFloor], 90);
  floorPush.step(0, .24, 0, {inWater: true});
  const touch = floorPush.step(0, -.04, 0, {inWater: true});
  assert.equal(touch.contacts, 1);
  const pushOff = floorPush.step(0, .24, 0, {inWater: true});
  assert.equal(pushOff.launched, true);
  assert.ok(floorPush.velocity.y > 4.0, `pool floor push-off should launch strongly, got vy=${floorPush.velocity.y}`);
});

test('two-hand climbing keeps anchor while one hand releases and jump/weight scale launch cleanly', () => {
  const floor = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(4, .5, 4));
  const left = {valid: true, mesh: {quaternion: new T.Quaternion()}, target: new T.Vector3()};
  const right = {valid: true, mesh: {quaternion: new T.Quaternion()}, target: new T.Vector3()};
  const body = new T.Vector3(), velocity = new T.Vector3(), movement = new T.Vector3();
  const settings = createSettings(false);
  const engine = new GorillaLocomotion(T.Vector3, [left, right], palmContact);
  const stepBoth = (lx, ly, rx, ry) => {
    left.target.set(lx, ly, 0).add(body);
    right.target.set(rx, ry, 0).add(body);
    engine.move({head: new T.Vector3(0, .8, 0).add(body), dt: 1 / 90, gravity: 9.81, settings, boxes: [floor], velocity, movement, reach: 1.1});
    body.add(movement);
    return engine.finish(movement, velocity);
  };
  assert.equal(stepBoth(-.2, .05, .2, .05).contacts, 2);
  // Left hand lifts off while right hand stays calmly planted -> must NOT launch while right hand holds
  const oneRelease = stepBoth(-.2, .25, .2, .05);
  assert.equal(oneRelease.contacts, 1);
  assert.equal(oneRelease.launched, false);

  // Settings monotonicity: higher jump / lower weight gives stronger bounded launch
  const measureLaunch = overrides => {
    const rig = makeRig([floor], 90, overrides);
    rig.step(0, .24, 0);
    rig.step(0, -.06, 0);
    const out = rig.step(0, .24, 0);
    assert.equal(out.launched, true);
    return rig.velocity.y;
  };
  const lowJump = measureLaunch({jump: 2, weight: 5});
  const defaultJump = measureLaunch({jump: 5, weight: 5});
  const highJump = measureLaunch({jump: 9, weight: 5});
  const heavyJump = measureLaunch({jump: 5, weight: 9});
  assert.ok(lowJump < defaultJump && defaultJump < highJump);
  assert.ok(heavyJump < defaultJump);
});
