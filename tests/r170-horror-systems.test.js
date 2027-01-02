import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createProximityChat, encodeVoiceSignal } from '../gorilla-lab/proximity-chat.js';
import { createHorrorAtmosphere } from '../gorilla-lab/horror-atmosphere.js';
import { parseMap } from '../gorilla-lab/map-format.js';

function createMockAudioEnv() {
  const filters = [];
  const gains = [];
  class MockParam {
    constructor(v = 0) { this.value = v; }
    setValueAtTime(v) { this.value = v; }
  }
  class MockNode {
    connect(target) { return target; }
    disconnect() {}
  }
  class MockBiquad extends MockNode {
    constructor() {
      super();
      this.type = 'lowpass';
      this.frequency = new MockParam(350);
      this.Q = new MockParam(1);
      filters.push(this);
    }
  }
  class MockGain extends MockNode {
    constructor() {
      super();
      this.gain = new MockParam(1);
      gains.push(this);
    }
  }
  class MockPanner extends MockNode {
    constructor() {
      super();
      this.positionX = new MockParam(0);
      this.positionY = new MockParam(0);
      this.positionZ = new MockParam(0);
    }
  }
  class MockAnalyser extends MockNode {
    constructor() { super(); this.fftSize = 256; }
    getFloatTimeDomainData(arr) { arr.fill(0); }
  }
  class MockAudioContext {
    constructor() {
      this.state = 'running';
      this.currentTime = 0;
      this.destination = new MockNode();
      this.listener = {
        positionX: new MockParam(0), positionY: new MockParam(0), positionZ: new MockParam(0),
        forwardX: new MockParam(0), forwardY: new MockParam(0), forwardZ: new MockParam(-1),
        upX: new MockParam(0), upY: new MockParam(1), upZ: new MockParam(0),
      };
    }
    createMediaStreamSource() { return new MockNode(); }
    createAnalyser() { return new MockAnalyser(); }
    createBiquadFilter() { return new MockBiquad(); }
    createPanner() { return new MockPanner(); }
    createGain() { return new MockGain(); }
    resume() { return Promise.resolve(); }
    close() { return Promise.resolve(); }
  }
  return { MockAudioContext, filters, gains };
}

class MockPeerConnection {
  constructor() {
    this.connectionState = 'new';
    this.iceConnectionState = 'new';
    this.iceGatheringState = 'complete';
    this.localDescription = null;
    this.remoteDescription = null;
  }
  getSenders() { return []; }
  addTransceiver() {}
  addTrack() {}
  async createOffer() { return { type: 'offer', sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n' }; }
  async createAnswer() { return { type: 'answer', sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n' }; }
  async setLocalDescription(d) { this.localDescription = d; }
  async setRemoteDescription(d) { this.remoteDescription = d; }
  close() {}
}

test('R170 proximity-chat: setEnabled(false) resets selfId and blocks receiveSignal', async () => {
  const { MockAudioContext } = createMockAudioEnv();
  const chat = createProximityChat({
    PeerConnection: MockPeerConnection,
    AudioCtx: MockAudioContext,
    mediaDevices: null,
    createAudioElement: () => null,
  });
  await chat.setEnabled(true);
  chat.syncPeers(2000001, [1000001]);
  const validOffer = encodeVoiceSignal(2000001, { type: 'offer', sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n' });
  assert.equal(chat.receiveSignal(1000001, validOffer), true);

  await chat.setEnabled(false);
  assert.equal(chat.receiveSignal(1000001, validOffer), false);
  assert.equal(chat.getState().peerCount, 0);
  assert.equal(chat.getState().localRadio, false);
  chat.dispose();
});

test('R170 proximity-chat: radio mode bypasses maxDistance attenuation and engages bandpass filter', async () => {
  const { MockAudioContext, filters, gains } = createMockAudioEnv();
  let createdPc = null;
  class CapturingPC extends MockPeerConnection {
    constructor() { super(); createdPc = this; }
  }
  const chat = createProximityChat({
    PeerConnection: CapturingPC,
    AudioCtx: MockAudioContext,
    mediaDevices: null,
    createAudioElement: () => null,
  });
  await chat.setEnabled(true);
  chat.setMaxDistance(25);
  chat.setVolume(1.1);
  chat.syncPeers(1000001, [2000002]);
  assert.ok(createdPc);
  createdPc.ontrack?.({ streams: [{ id: 'remote-2' }] });

  const farPose = new Map([[2000002, { x: 100, y: 0, z: 0 }]]);
  const origin = { x: 0, y: 0, z: 0, yaw: 0 };

  // Normal proximity at 100m => gain 0, filters bypassed (allpass)
  chat.updateSpatial(origin, farPose, 0.016);
  assert.equal(gains.at(-1).gain.value, 0);
  assert.ok(filters.every(f => f.type === 'allpass'));
  assert.equal(chat.isPeerRadioLinked(2000002), false);

  // Enable both radios => full volume gain at 100m, bandpass 1300 Hz Q 1.4
  chat.setLocalRadio(true);
  chat.setPeerRadio(2000002, true);
  assert.equal(chat.getState().localRadio, true);
  chat.updateSpatial(origin, farPose, 0.016);
  assert.ok(Math.abs(gains.at(-1).gain.value - 1.1) < 1e-6);
  assert.equal(chat.isPeerRadioLinked(2000002), true);
  const bp = filters.find(f => f.type === 'bandpass');
  assert.ok(bp, 'expected bandpass filter active in radio mode');
  assert.equal(bp.frequency.value, 1300);
  assert.equal(bp.Q.value, 1.4);

  // Turn peer radio off => reverts cleanly to proximity attenuation & allpass
  chat.setPeerRadio(2000002, false);
  chat.updateSpatial(origin, farPose, 0.016);
  assert.equal(gains.at(-1).gain.value, 0);
  assert.ok(filters.every(f => f.type === 'allpass'));
  assert.equal(chat.isPeerRadioLinked(2000002), false);

  chat.dispose();
});

test('R170 horror-atmosphere: borderRatio ramps darkness, red fog, vignette, and grain', () => {
  const ctrl = createHorrorAtmosphere(
    { enabled: true, nightEvents: false, chaseEffect: true },
    { skyColor: '#88aacc', fogColor: '#88aacc', fogNear: 10, fogFar: 120, sunPower: 1.5, ambientPower: 0.7 },
    { rng: () => 0.5 },
  );

  const safe = ctrl.step(0.1, { chasing: false, borderRatio: 0.5, time: 1 });
  assert.equal(safe.borderDanger, 0);
  assert.equal(safe.vignette, 0);
  assert.equal(safe.grain, 0);

  const warn = ctrl.step(0.1, { chasing: false, borderRatio: 0.92, time: 2 });
  assert.ok(warn.borderDanger > 0.2 && warn.borderDanger < 0.8);
  assert.ok(warn.vignette > 0.1);
  assert.ok(warn.grain > 0.1);
  assert.ok(warn.fogFar < safe.fogFar);
  assert.ok(warn.ambientPower < safe.ambientPower);

  const edge = ctrl.step(0.1, { chasing: false, borderRatio: 1.0, time: 3 });
  assert.equal(edge.borderDanger, 1);
  assert.ok(edge.ambientPower < 0.1);
  assert.ok(edge.fogFar <= 12);
  // Red channel should dominate fogColor near the border
  const r = parseInt(edge.fogColor.slice(1, 3), 16);
  const g = parseInt(edge.fogColor.slice(3, 5), 16);
  assert.ok(r > g * 3, `expected crimson fogColor, got ${edge.fogColor}`);

  ctrl.reset();
  assert.equal(ctrl.getState().borderDanger, 0);
});

test('R170 map-format: preserves itemDispenser and teleportTo and rejects invalid values', () => {
  const map = parseMap({
    format: 'gorilla-lab-map',
    version: 1,
    name: 'Test R170',
    pieces: [
      { name: 'Flash pad', x: 0, y: 0, z: 0, w: 1, h: 0.1, d: 1, solid: false, itemDispenser: 'flashlight' },
      { name: 'Radio pad', x: 1, y: 0, z: 0, w: 1, h: 0.1, d: 1, solid: false, itemDispenser: 'radio' },
      { name: 'Bad pad', x: 2, y: 0, z: 0, w: 1, h: 0.1, d: 1, solid: false, itemDispenser: 'banana' },
      {
        name: 'Pit portal', x: 0, y: -10, z: 0, w: 4, h: 1, d: 4, solid: false,
        teleportTo: { x: 0, y: -119.5, z: 0, yaw: 90, message: 'Chute…' },
      },
      { name: 'Bad portal', x: 0, y: -10, z: 0, w: 4, h: 1, d: 4, solid: false, teleportTo: { x: NaN, y: 0, z: 0 } },
    ],
  });
  assert.equal(map.pieces[0].itemDispenser, 'flashlight');
  assert.equal(map.pieces[1].itemDispenser, 'radio');
  assert.equal('itemDispenser' in map.pieces[2], false);
  assert.deepEqual(map.pieces[3].teleportTo, { x: 0, y: -119.5, z: 0, yaw: 90, message: 'Chute…' });
  assert.equal('teleportTo' in map.pieces[4], false);
});

test('R170 main.js & package.json wiring checks', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.match(pkg.version, /^0\.(1[7-9]\d|[2-9]\d\d)\.\d+$/);

  const mainSrc = fs.readFileSync(new URL('../gorilla-lab/main.js', import.meta.url), 'utf8');
  assert.ok(mainSrc.includes("new CustomEvent('gorilla-player-death',{detail:{cause:'border'}})"));
  assert.ok(mainSrc.includes("new CustomEvent('gorilla-player-death',{detail:{cause:'entity',entityId}})"));
  assert.ok(mainSrc.includes('borderDeathTimer>=3.2'));
  assert.ok(mainSrc.includes('Math.max(2,1+(spectator.peerCount??0))'));
  assert.ok(mainSrc.includes('if(event.teleportTo)useLocalTeleport(event.teleportTo)'));
  assert.ok(mainSrc.includes('Les ténèbres des confins t’ont englouti…'));
});
