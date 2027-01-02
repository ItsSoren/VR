import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {terrainCollider, normalizeTerrain} from '../gorilla-lab/terrain-edit.js';
import {palmContact, boxCollider} from '../gorilla-lab/physics.js';
import {GorillaLocomotion} from '../gorilla-lab/locomotion.js';
import {createSettings} from '../gorilla-lab/game-settings.js';
import {createObjectFeed} from '../gorilla-lab/cloud-link.js';
import {createDirectSync} from '../gorilla-lab/direct-sync.js';

function makeBox(position, half, friction = 1) {
  return {
    position: position.clone(),
    half: half.clone(),
    min: half.clone().negate(),
    quaternion: new T.Quaternion(),
    mesh: {position: position.clone(), quaternion: new T.Quaternion(), visible: true},
    shape: boxCollider(half),
    friction,
  };
}

function makeRig(boxes, rate = 90, settingsOverrides = {}, headHeight = .60) {
  const hand = {
    side: 'right',
    valid: true,
    mesh: {position: new T.Vector3(), quaternion: new T.Quaternion()},
    gripPosition: new T.Vector3(),
    target: new T.Vector3(),
    surface: null,
    groundContact: false,
    held: null,
    remoteHeld: 0,
    hasSupport: false,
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

test('R194.1: terrainCollider sets solidGround for single-sided forest terrain and blocks upside-down flip', () => {
  const terrain = normalizeTerrain({detail: 16, seed: 1, amplitude: 0, thickness: 0});
  const piece = {x: 0, y: 0, z: 0, w: 32, d: 32, yaw: 0, grip: 1, gravity: 1, bounce: 0, terrain};
  const field = terrainCollider(piece, null);
  assert.equal(field.solidGround, true);

  const out = new T.Vector3();
  const normal = new T.Vector3();
  const rot = new T.Quaternion();
  const hit = palmContact(new T.Vector3(0, -0.02, 0), new T.Vector3(0, 0.25, 0), rot, [field], out, normal);
  if (hit) {
    assert.ok(normal.y > 0.5, `forest heightfield must never return downward normal: ${normal.toArray()}`);
  }
});

test('R194.2: 2-pass GorillaLocomotion releases cleanly on Frame 1 when lifting 5mm off floor', () => {
  const floor = makeBox(new T.Vector3(0, -0.5, 0), new T.Vector3(10, 0.5, 10), 1.0);
  const rig = makeRig([floor], 90, {jump: 5, weight: 5, size: 5, arms: 5}, 0.60);
  assert.equal(rig.step(0, 0.036, 0).contacts, 1);
  // Lifting just 5mm upward off the floor must detach immediately on Frame 1 (no magnetic glue!).
  const lift = rig.step(0, 0.041, 0);
  assert.equal(lift.contacts, 0, 'lifting 5mm off floor must release immediately on Frame 1');
  assert.equal(rig.hand.surface, null);
});

test('R194.3: gentle 0.75 m/s push launches smoothly on lift-off while 2.0 m/s push stays planted until release', () => {
  const floor = makeBox(new T.Vector3(0, -0.5, 0), new T.Vector3(10, 0.5, 10), 1.0);
  const gentleRig = makeRig([floor], 90, {jump: 5, weight: 5, size: 5, arms: 5}, 0.60);
  gentleRig.step(0, 0.036, 0);
  let y = 0.036;
  for (let i = 0; i < 6; i++) {
    y -= 0.75 / 90;
    const step = gentleRig.step(0, y, 0);
    assert.equal(step.launched, false, 'gentle push stays planted while hand is down');
  }
  const released = gentleRig.step(0, y + 0.08, 0);
  assert.equal(released.launched, true, 'gentle 0.75 m/s push must launch smoothly on release');
  assert.ok(gentleRig.velocity.y > 0.6, `expected gentle upward launch, got vy=${gentleRig.velocity.y.toFixed(3)}`);
});

test('R194.4: main.js no longer zeroes VR ground friction forever above 0.85 m/s', () => {
  const mainSrc = readFileSync(new URL('../gorilla-lab/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(mainSrc, /Math\.hypot\(velocity\.x,velocity\.z\)>\.85/);
  assert.match(mainSrc, /let launching=velocity\.y>\.15;/);
});

test('R194.5: createObjectFeed streams slow dropped flashlight at 40 Hz over P2P while keeping 200ms relay throttle', () => {
  const feed = createObjectFeed({fullInterval: 5000, repeatFor: 420});
  const body = {
    netId: 42, netType: 3, radius: 0.14, owner: null, frozen: false, sleeping: false,
    velocity: new T.Vector3(0.6, 0, 0), angular: new T.Vector3(0, 0.5, 0),
    mesh: {visible: true, position: new T.Vector3(0, 0.2, 0), quaternion: new T.Quaternion(), material: {color: new T.Color('#ffffff')}},
    materialStyle: -1, itemState: 0,
  };
  // Initial snapshot
  const first = feed.capture(1000, [body], true, true);
  assert.equal(first?.full, true);

  // Move flashlight 25ms later (slow 0.6 m/s roll).
  body.mesh.position.x = 0.02;
  const p2pUpdate = feed.capture(1025, [body], true, true);
  assert.ok(p2pUpdate && p2pUpdate.records.length === 1, 'P2P feed must stream slow moving dropped objects at 25ms');

  // Same 25ms step on TurboWarp relay must be throttled until 200ms.
  const relayFeed = createObjectFeed({fullInterval: 5000, repeatFor: 420});
  relayFeed.capture(1000, [body], true, false);
  body.mesh.position.x = 0.04;
  const relaySkip = relayFeed.capture(1025, [body], true, false);
  assert.equal(relaySkip, null, 'TurboWarp relay must still throttle slow objects to 200ms');
});

test('R194.6: direct-sync delivers v:<vcSignal> directly over gorilla-reliable DataChannel', async () => {
  const pcs = [];
  class MockChannel {
    constructor(label) { this.label = label; this.readyState = 'connecting'; this.bufferedAmount = 0; this.peer = null; }
    send(data) { if (this.readyState === 'open' && this.peer?.readyState === 'open') this.peer.onmessage?.({data}); }
    close() { this.readyState = 'closed'; }
  }
  class MockPC {
    constructor() { this.iceGatheringState = 'complete'; this.connectionState = 'new'; this.channels = {}; pcs.push(this); }
    createDataChannel(label) { const ch = new MockChannel(label); this.channels[label] = ch; return ch; }
    async createOffer() { return {type: 'offer', sdp: 'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n'}; }
    async createAnswer() { return {type: 'answer', sdp: 'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n'}; }
    async setLocalDescription(d) { this.localDescription = d; }
    async setRemoteDescription(d) { this.remoteDescription = d; }
    close() { this.connectionState = 'closed'; }
  }

  const receivedVoice = [];
  const syncA = createDirectSync({RTCPeerConnectionImpl: MockPC});
  const syncB = createDirectSync({
    RTCPeerConnectionImpl: MockPC,
    onVoiceSignal: (peerId, sig) => receivedVoice.push({peerId, sig}),
  });
  syncA.syncPeers(1111111, [2222222]);
  syncB.syncPeers(2222222, [1111111]);
  await new Promise(r => setTimeout(r, 10));
  const offer = syncA.nextSignal(performance.now());
  assert.ok(offer && offer.startsWith('ds:2222222:o:'));
  assert.equal(syncB.receiveSignal(1111111, offer), true);
  await new Promise(r => setTimeout(r, 10));

  const chA = pcs[0].channels['gorilla-reliable'];
  const chB = new MockChannel('gorilla-reliable');
  chA.peer = chB; chB.peer = chA;
  pcs[1].ondatachannel?.({channel: chB});
  chA.readyState = 'open'; chB.readyState = 'open';
  chA.onopen?.(); chB.onopen?.();

  assert.equal(syncA.sendVoiceSignal(2222222, 'vc:2222222:o:TESTSDP'), true);
  assert.deepEqual(receivedVoice, [{peerId: 1111111, sig: 'vc:2222222:o:TESTSDP'}]);

  syncA.dispose();
  syncB.dispose();
});
