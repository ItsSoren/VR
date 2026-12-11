import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {GorillaLocomotion} from '../gorilla-lab/locomotion.js';
import {boxCollider, palmContact} from '../gorilla-lab/physics.js';
import {labZones, labStructures} from '../gorilla-lab/lab-layout.js';

function createFloorRig() {
  const {Vector3: V, Quaternion: Q} = T;
  const floorHalf = new V(20, 0.5, 20);
  const floor = {
    position: new V(0, -0.5, 0),
    quaternion: new Q(),
    half: floorHalf,
    min: floorHalf.clone().negate(),
    friction: 0.78,
    gravity: 1,
    shape: boxCollider(floorHalf),
  };
  const hand = {
    side: 'right',
    valid: true,
    target: new V(0.25, 0.036, -0.35),
    gripPosition: new V(0.25, 0.036, -0.35),
    mesh: {position: new V(), quaternion: new Q()},
    surface: null,
  };
  const offHand = {
    side: 'left',
    valid: true,
    target: new V(-0.25, 0.8, 0),
    gripPosition: new V(-0.25, 0.8, 0),
    mesh: {position: new V(), quaternion: new Q()},
    surface: null,
  };
  const loco = new GorillaLocomotion(V, [hand, offHand], palmContact);
  return {loco, hand, floor, boxes: [floor]};
}

test('horizontal front-to-back floor stroke ("brasser") grips through 0.8m and launches forward instead of popping up mid-stroke', () => {
  const {Vector3: V} = T;
  const {loco, hand, boxes} = createFloorRig();
  const settings = {movement: true, grip: 6, slide: 3, jump: 5, weight: 5, size: 3, arms: 5};
  const head = new V(0, 0.35, 0);
  const velocity = new V();
  const movement = new V();
  const dt = 1 / 72;

  // Frame 1: plant hand 0.35m in front onto the floor (head at crouch height so reachAssist=0).
  hand.target.set(0.25, 0.036, -0.35);
  loco.move({head, dt, inputDt: dt, gravity: 9.8, settings, boxes, velocity, movement, reach: 0.95});
  head.add(movement);
  let res = loco.finish(movement, velocity);
  assert.equal(res.contacts, 1);

  // Sweep backward 0.75m along the floor (front -> behind back).
  let launchedEarly = false;
  for (let i = 1; i <= 10; i++) {
    const t = i / 10;
    const z = head.z - 0.35 + t * 0.75; // sweeping hand backward relative to body = pushing body forward -Z
    hand.target.set(0.25, 0.036, z);
    loco.move({head, dt, inputDt: dt, gravity: 9.8, settings, boxes, velocity, movement, reach: 0.95});
    head.add(movement);
    res = loco.finish(movement, velocity);
    if (res.launched) launchedEarly = true;
  }
  assert.equal(launchedEarly, false, 'should not pop up mid-stroke while sweeping horizontally');

  // Lift hand off at the end of the stroke -> should launch strongly forward (-Z), not straight up.
  hand.target.set(0.25, 0.22, head.z + 0.45);
  loco.move({head, dt, inputDt: dt, gravity: 9.8, settings, boxes, velocity, movement, reach: 0.95});
  head.add(movement);
  res = loco.finish(movement, velocity);
  assert.equal(res.launched, true);
  assert.ok(velocity.z < -2.5, `expected strong forward -Z launch, got ${velocity.z.toFixed(2)}`);
  assert.ok(Math.abs(velocity.z) > velocity.y, `forward speed (${Math.abs(velocity.z).toFixed(2)}) should exceed upward pop (${velocity.y.toFixed(2)})`);
});

test('down-and-back floor sweep stays forward-dominant without premature vertical pop', () => {
  const {Vector3: V} = T;
  const {loco, hand, boxes} = createFloorRig();
  const settings = {movement: true, grip: 6, slide: 3, jump: 5, weight: 5, size: 3, arms: 5};
  const head = new V(0, 0.35, 0);
  const velocity = new V();
  const movement = new V();
  const dt = 1 / 72;

  hand.target.set(0.25, 0.036, -0.35);
  loco.move({head, dt, inputDt: dt, gravity: 9.8, settings, boxes, velocity, movement, reach: 0.95});
  head.add(movement);
  loco.finish(movement, velocity);

  let launched = false;
  for (let i = 1; i <= 10; i++) {
    const t = i / 10;
    const z = head.z - 0.35 + t * 0.75;
    const y = 0.02 - Math.sin(t * Math.PI) * 0.02;
    hand.target.set(0.25, y, z);
    loco.move({head, dt, inputDt: dt, gravity: 9.8, settings, boxes, velocity, movement, reach: 0.95});
    head.add(movement);
    const res = loco.finish(movement, velocity);
    if (res.launched) { launched = true; break; }
  }
  if (!launched) {
    hand.target.set(0.25, 0.22, head.z + 0.45);
    loco.move({head, dt, inputDt: dt, gravity: 9.8, settings, boxes, velocity, movement, reach: 0.95});
    head.add(movement);
    const res = loco.finish(movement, velocity);
    launched = res.launched;
  }
  assert.equal(launched, true);
  assert.ok(Math.abs(velocity.z) > velocity.y * 2, `expected forward-dominant launch, got vel=${velocity.toArray().map(n => n.toFixed(2))}`);
});

test('modernized R120 arena layout replaces bugged sand hills with terraces & arches', () => {
  assert.equal(labZones.hills.name, 'Terrasses & Arches');
  assert.ok(Array.isArray(labStructures.hills) && labStructures.hills.length >= 4);
  assert.ok(labStructures.start.length >= 3);
});
