import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createSettings} from '../gorilla-lab/game-settings.js';
import {GorillaLocomotion} from '../gorilla-lab/locomotion.js';
import {boxCollider, palmContact} from '../gorilla-lab/physics.js';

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
      const applied = options.blocked ? new T.Vector3() : movement;
      body.add(applied);
      return engine.finish(applied, velocity);
    },
  };
}

test('R163.1: sweep-miss lift off horizontal floor releases promptly instead of staying magnetically glued', () => {
  const floor = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(10, .5, 10), 1.0);
  for (const rate of [45, 72, 90, 120]) {
    // Plant hand lightly on the floor, then lift 2.5cm above palm contact while sweeping forward
    // so the actual sweep clears the floor surface (returns null).
    const rig = makeRig([floor], rate, {size: 3, arms: 5}, .35);
    assert.equal(rig.step(.25, .036, 0).contacts, 1);

    // Move hand up to y = 0.062 (2.6cm above the contact top y=0.036, well clear of the floor).
    const rep = rig.step(.25, .062, -.02);
    assert.equal(rep.contacts, 0,
      `at ${rate}Hz, lifting 2.6cm clear of the floor must release immediately (no phantom keptPriorAnchor glue), got contacts=${rep.contacts}`);
    assert.equal(rig.hand.surface, null, `at ${rate}Hz, hand.surface must be cleared on release`);
  }
});

test('R163.2: horizontal floor anchor tether releases/re-seats within ~0.22m instead of dragging 0.55m when body is resisted', () => {
  const floor = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(10, .5, 10), 1.0);
  const smallPad = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(.25, .5, .18), 1.0);
  for (const rate of [45, 72, 90, 120]) {
    // 1. On a finite floor pad, dragging hand 0.30m tangentially past the edge while body is blocked
    //    must release cleanly instead of staying glued up to UNSTICK_DISTANCE (0.55m).
    const edgeRig = makeRig([smallPad], rate, {size: 3, arms: 5}, .35);
    assert.equal(edgeRig.step(0, .036, 0, {blocked: true}).contacts, 1);
    const edgeRep = edgeRig.step(0, .036, .30, {blocked: true});
    assert.equal(edgeRep.contacts, 0,
      `at ${rate}Hz, dragging 0.30m off floor pad must unstick instead of staying magnetically tethered`);

    // 2. On an infinite floor, dragging hand 0.30m tangentially while body is blocked
    //    must either release cleanly or re-seat the anchor under the hand (never stay glued 0.30m behind).
    const dragRig = makeRig([floor], rate, {size: 3, arms: 5}, .35);
    assert.equal(dragRig.step(0, .036, 0, {blocked: true}).contacts, 1);
    const dragRep = dragRig.step(0, .036, .30, {blocked: true});
    if (dragRep.contacts === 1) {
      const anchorLag = Math.abs(dragRig.hand.anchor.z - dragRig.hand.locomotionTarget.z);
      assert.ok(anchorLag < .01,
        `at ${rate}Hz, floor anchor must re-seat after >0.22m tangential drag, got lag=${anchorLag.toFixed(3)}m`);
    } else {
      assert.equal(dragRig.hand.surface, null, `at ${rate}Hz, released hand.surface must be null`);
    }
  }
});

test('R163.3: brisk horizontal arm swing grazing floor breaks away and launches forward instead of staying stuck', () => {
  const floor = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(10, .5, 10), 1.0);
  for (const rate of [45, 72, 90, 120]) {
    // Brisk backward arm swing with a shallow downward graze (tan=4.0 m/s, out=1.35 m/s -> ratio=2.96 > 2.4).
    const rig = makeRig([floor], rate, {jump: 5, weight: 5, grip: 6, slide: 3, size: 3, arms: 5}, .35);
    assert.equal(rig.step(.25, .036, -.30).contacts, 1);
    let hy = .036, hz = -.30;
    let launched = false;
    for (let i = 0; i < Math.ceil(.09 * rate) && !launched; i++) {
      hy -= 1.35 / rate;
      hz += 4.0 / rate;
      launched = rig.step(.25, hy, hz).launched;
    }
    assert.equal(launched, true,
      `at ${rate}Hz, brisk shallow floor swing (tan=4.0, out=1.35) must break away and launch forward`);
    assert.ok(rig.velocity.z < -2.5,
      `at ${rate}Hz, expected forward launch vz < -2.5, got ${rig.velocity.z.toFixed(2)}`);
  }
});

test('R163.4: swinging hanging arm back-and-forth along floor with blocked body does not weld hand in place', () => {
  const floor = makeBox(new T.Vector3(0, -.5, 0), new T.Vector3(10, .5, 10), 1.0);
  const rig = makeRig([floor], 90, {size: 3, arms: 5}, .35);
  assert.equal(rig.step(.25, .036, -.20, {blocked: true}).contacts, 1);
  // Swing arm backward 0.36m while grazing floor, checking anchor doesn't stay glued to z = -0.20.
  let maxLag = 0;
  for (let i = 1; i <= 12; i++) {
    const z = -.20 + (i / 12) * .36;
    rig.step(.25, .036, z, {blocked: true});
    const lag = Math.abs(rig.hand.anchor.z - rig.hand.locomotionTarget.z);
    if (lag > maxLag) maxLag = lag;
  }
  assert.ok(maxLag <= .22,
    `hanging arm swing must never drag an anchor > 0.22m behind on a floor, got maxLag=${maxLag.toFixed(3)}m`);

  // Lifting slightly off the edge of the floor drops cleanly into flight with no rubber-band.
  const lift = rig.step(.25, .065, .16);
  assert.equal(lift.contacts, 0, 'lifting 2.9cm clear of floor must transition cleanly into flight');
});
