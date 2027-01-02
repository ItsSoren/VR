import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {
  vrTorsoStretch,
  standingEyeHeight,
  bodyProxyRadius,
  bodyProxyHeight,
} from '../gorilla-lab/player-pose.js';
import {createSettings} from '../gorilla-lab/game-settings.js';
import {GorillaLocomotion} from '../gorilla-lab/locomotion.js';
import {boxCollider, palmContact} from '../gorilla-lab/physics.js';
import {freeMeshCollider} from '../gorilla-lab/free-mesh.js';
import {
  encodeDirectSyncSignal,
  decodeDirectSyncSignal,
  createDirectSync,
} from '../gorilla-lab/direct-sync.js';
import {createCloudClient, encodePose, encodeAvatar} from '../gorilla-lab/cloud-link.js';
import {createProximityChat} from '../gorilla-lab/proximity-chat.js';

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

function makeSheetFreeMesh() {
  const positions = [
    -5, 0, -5,
     5, 0, -5,
     5, 0,  5,
    -5, 0,  5,
  ];
  const indices = [0, 2, 1, 0, 3, 2];
  const piece = {
    x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, friction: 1,
    freeMesh: {positions, indices, twoSided: true},
  };
  return freeMeshCollider(piece);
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

test('R193.1: VR torso stretch, eye height, and compact proxies keep PC untouched', () => {
  assert.equal(vrTorsoStretch, 0.48);
  assert.ok(Math.abs(standingEyeHeight(5, true) - 0.74) < 1e-9);
  assert.ok(Math.abs(standingEyeHeight(5, false) - 0.87) < 1e-9);
  assert.ok(Math.abs(bodyProxyRadius(0, true) - 0.135) < 1e-9);
  assert.ok(Math.abs(bodyProxyRadius(1, true) - 0.13) < 1e-9);
  assert.equal(bodyProxyRadius(0, false), 0.18);
  assert.equal(bodyProxyRadius(1, false), 0.17);
  assert.ok(Math.abs(bodyProxyHeight(1, 0.74, true) - 0.54) < 1e-9);
});

test('R193.2: single-sided forest heightfield (thickness:0, solidGround:true) never flips normal downward on upward exit', () => {
  const forest = {
    heightfield: true,
    solidGround: true,
    thickness: 0,
    xMin: -20, xMax: 20, zMin: -20, zMax: 20,
    height: () => 0,
    normalAt: (_x, _z, n) => n.set(0, 1, 0),
  };
  const out = new T.Vector3();
  const n = new T.Vector3();
  const rot = new T.Quaternion();
  // Lifting a hand from 2cm below grass to 30cm above must never latch to underside.
  const hit = palmContact(new T.Vector3(0, -0.02, 0), new T.Vector3(0, 0.30, 0), rot, [forest], out, n);
  if (hit) {
    assert.ok(n.y > 0.5, `forest heightfield returned downward normal: ${n.toArray()}`);
    assert.ok(out.y >= 0, `forest heightfield trapped palm underground: y=${out.y}`);
  }
});

test('R193.3: boyau triMesh bare sphere palm stays on approach side at distance >= radius', () => {
  const sheet = makeSheetFreeMesh();
  const r = 0.04;
  const sphereShape = {sphereRadius: r, radius: r, thickness: r * 2, vertices: [], faces: [], normals: [], edges: []};
  const out = new T.Vector3();
  const n = new T.Vector3();
  const rot = new T.Quaternion();
  // Starts inside skin radius (d0 = 0.02 < r = 0.04) and plunges straight through (d1 = -0.10).
  const hit = palmContact(new T.Vector3(0, 0.02, 0), new T.Vector3(0, -0.10, 0), rot, [sheet], out, n, sphereShape, rot);
  assert.equal(hit, sheet);
  assert.ok(n.y > 0.99, `expected upward approach-side normal, got ${n.toArray()}`);
  assert.ok(out.y >= r, `sphere palm embedded inside triMesh (y=${out.y.toFixed(4)} < ${r})`);
});

test('R193.4: downward hand swing during jump catch hits floor instead of passing through', () => {
  const floor = makeBox(new T.Vector3(0, -0.5, 0), new T.Vector3(10, 0.5, 10), 1.0);
  const rig = makeRig([floor], 90, {jump: 5, weight: 5, size: 5, arms: 5}, 0.60);
  // Contact floor and launch upward.
  rig.step(0, 0.036, 0);
  let y = 0.036;
  let launched = false;
  for (let i = 0; i < 6 && !launched; i++) {
    y -= 2.6 / 90;
    launched = rig.step(0, y, 0).launched;
  }
  assert.equal(launched, true);
  assert.ok(rig.velocity.y > 0.5);
  assert.ok(rig.engine.hands[0].releaseTime > 0);
  // Immediately swing the hand DOWN toward the floor while body is still rising.
  const state = rig.engine.hands[0];
  state.previousPalm.set(0, 0.12, 0);
  state.tracked = true;
  const catchRep = rig.step(0, -0.25, 0);
  assert.equal(catchRep.contacts, 1, 'downward arm swing during jump must catch the floor');
  assert.ok(rig.hand.anchor.y >= 0.03, `caught hand sank underground: y=${rig.hand.anchor.y}`);
});

test('R193.5: quick unstick (2cm) and gentle push launch vs calm micro-jitter', () => {
  const floor = makeBox(new T.Vector3(0, -0.5, 0), new T.Vector3(10, 0.5, 10), 1.0);
  const rig = makeRig([floor], 90, {jump: 5, weight: 5, size: 5, arms: 5}, 0.60);
  assert.equal(rig.step(0, 0.036, 0).contacts, 1);
  // Lifting 2.2cm clear of the floor releases cleanly (no 4cm magnetic glue).
  const lift = rig.step(0, 0.058, 0);
  assert.equal(lift.contacts, 0, '2.2cm lift must unstick cleanly');

  // Gentle 0.9 m/s push launches smoothly.
  const gentleRig = makeRig([floor], 90, {jump: 5, weight: 5, size: 5, arms: 5}, 0.60);
  gentleRig.step(0, 0.036, 0);
  let y = 0.036;
  for (let i = 0; i < 6; i++) {
    y -= 0.9 / 90;
    gentleRig.step(0, y, 0);
  }
  const gentleLaunch = gentleRig.step(0, y + 0.12, 0);
  assert.equal(gentleLaunch.launched, true, 'gentle 0.9 m/s push must launch smoothly');

  // Light tool hand remains eligible for Gorilla locomotion.
  const toolRig = makeRig([floor], 90, {jump: 5, weight: 5, size: 5, arms: 5}, 0.60);
  toolRig.hand.held = {toolHold: true};
  assert.equal(toolRig.step(0, 0.036, 0).contacts, 1, 'flashlight toolHold hand must still collide and push');
});

test('R193.6: direct-sync ds: signal round-trip, P2P handshake, 25ms tick, RTT p95, and relay fallback', async () => {
  const sdp = 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n';
  const encoded = encodeDirectSyncSignal(2345678, {type: 'offer', sdp});
  assert.ok(encoded && encoded.startsWith('ds:2345678:o:'));
  assert.deepEqual(decodeDirectSyncSignal(encoded), {target: 2345678, description: {type: 'offer', sdp}});
  assert.equal(decodeDirectSyncSignal('vc:2345678:o:abc'), null);

  // Mock RTCPeerConnection pair wired together in memory.
  const pcs = [];
  class MockChannel {
    constructor(label) {
      this.label = label;
      this.readyState = 'connecting';
      this.bufferedAmount = 0;
      this.peer = null;
    }
    send(data) {
      if (this.readyState !== 'open') throw new Error('closed');
      if (this.peer?.readyState === 'open') this.peer.onmessage?.({data});
    }
    close() {
      if (this.readyState === 'closed') return;
      this.readyState = 'closed';
      this.onclose?.();
    }
  }
  class MockPC {
    constructor() {
      this.iceGatheringState = 'complete';
      this.connectionState = 'new';
      this.localDescription = null;
      this.remoteDescription = null;
      this.channels = {};
      this.outChannel = null;
      pcs.push(this);
    }
    createDataChannel(label, options) {
      const ch = new MockChannel(label);
      ch.options = options;
      this.channels[label] = ch;
      this.outChannel = ch;
      return ch;
    }
    async createOffer() { return {type: 'offer', sdp: 'v=0\r\no=offer\r\n'}; }
    async createAnswer() { return {type: 'answer', sdp: 'v=0\r\no=answer\r\n'}; }
    async setLocalDescription(d) { this.localDescription = d; }
    async setRemoteDescription(d) { this.remoteDescription = d; }
    close() { this.connectionState = 'closed'; }
  }

  let clock = 1000;
  const deliveredA = [];
  const deliveredB = [];
  const syncA = createDirectSync({
    RTCPeerConnectionImpl: MockPC,
    now: () => clock,
    onPacket: (from, payload) => deliveredA.push({from, payload}),
  });
  const syncB = createDirectSync({
    RTCPeerConnectionImpl: MockPC,
    now: () => clock,
    onPacket: (from, payload) => deliveredB.push({from, payload}),
  });

  syncA.syncPeers(1111111, [2222222]);
  syncB.syncPeers(2222222, [1111111]);
  await new Promise(r => setTimeout(r, 10));

  // Verify peekSignal does NOT consume cooldown until markSignalSent is called.
  const peeked1 = syncA.peekSignal(clock);
  assert.ok(peeked1 && peeked1.startsWith('ds:2222222:o:'));
  const peeked2 = syncA.peekSignal(clock);
  assert.equal(peeked2, peeked1, 'peekSignal must not consume cooldown before markSignalSent');
  syncA.markSignalSent(clock);
  assert.equal(syncA.peekSignal(clock + 10), null, 'markSignalSent must start cooldown');
  const offer = peeked1;
  assert.equal(syncB.receiveSignal(1111111, offer), true);
  await new Promise(r => setTimeout(r, 10));

  const answer = syncB.nextSignal(clock);
  assert.ok(answer && answer.startsWith('ds:1111111:a:'));
  assert.equal(syncA.receiveSignal(2222222, answer), true);
  await new Promise(r => setTimeout(r, 10));

  // Connect both dual mock channels (gorilla-pose unreliable + gorilla-reliable ordered).
  const poseA = pcs[0].channels['gorilla-pose'];
  const relA = pcs[0].channels['gorilla-reliable'];
  assert.ok(poseA && poseA.options.ordered === false && poseA.options.maxRetransmits === 0);
  assert.ok(relA && relA.options.ordered === true);
  const poseB = new MockChannel('gorilla-pose');
  const relB = new MockChannel('gorilla-reliable');
  poseA.peer = poseB; poseB.peer = poseA;
  relA.peer = relB; relB.peer = relA;
  pcs[1].ondatachannel?.({channel: poseB});
  pcs[1].ondatachannel?.({channel: relB});
  poseA.readyState = poseB.readyState = relA.readyState = relB.readyState = 'open';
  poseA.onopen?.(); poseB.onopen?.(); relA.onopen?.(); relB.onopen?.();

  assert.equal(syncA.openCount(), 1);
  assert.equal(syncB.openCount(), 1);
  assert.equal(syncA.allDirect([2222222]), true);
  assert.ok(syncA.peerRtt(2222222, clock) !== null && syncA.peerRtt(2222222, clock) < 50);

  assert.equal(syncA.broadcast('pose-unreliable', {reliable: false}), 1);
  assert.equal(syncA.broadcast('snap-reliable', {reliable: true}), 1);
  assert.deepEqual(deliveredB, [
    {from: 1111111, payload: 'pose-unreliable'},
    {from: 1111111, payload: 'snap-reliable'},
  ]);

  // Verify cloud-link runs at 25ms over P2P and throttles TurboWarp relay to 500ms keepalive.
  let wsSent = 0;
  let wsInstance = null;
  class FakeWS {
    constructor() {
      this.readyState = 1;
      this.bufferedAmount = 0;
      wsInstance = this;
      queueMicrotask(() => this.onopen?.());
    }
    send() { wsSent++; }
    close() { this.readyState = 3; }
  }
  let wall = 1700000000000;
  let mono = 0;
  const client = createCloudClient({
    Socket: FakeWS,
    now: () => wall,
    monotonicNow: () => mono,
    random: () => 0.2,
  });
  client.join('ARENE1', 'vr');
  await new Promise(r => setTimeout(r, 5));
  // Feed a ready peer packet via receiveDirect twice so candidate promotes to active pose.
  const peerId = 2222222;
  const sendPeer = t => {
    const pose = encodePose({time: t, id: peerId, x: 0, y: 0, z: 0, yaw: 0, map: 100}, true);
    const val = encodeAvatar(pose, null, null, {version: 6, ready: true});
    client.receiveDirect(peerId, val, mono);
  };
  sendPeer(wall - 200);
  sendPeer(wall - 100);
  assert.equal(client.peers.length, 1);

  mono = 1000; wall += 1000; wsSent = 0;
  let p2pCalls = 0;
  const mockDirect = {
    openCount: () => 1,
    hasPeer: id => id === peerId,
    peerRtt: () => 12,
    broadcast: () => { p2pCalls++; return 1; },
  };
  // Initial handshake + 1st tick sends relay keepalive.
  assert.equal(client.tick({x: 0, y: 0, z: 0, yaw: 0, map: 100, ready: true, direct: mockDirect}), true);
  assert.equal(p2pCalls, 1);
  // 25ms later: ticks P2P again WITHOUT sending another TurboWarp relay packet!
  mono = 1025; wall += 25;
  const relayAfterFirst = wsSent;
  assert.equal(client.tick({x: 0.1, y: 0, z: 0, yaw: 0, map: 100, ready: true, direct: mockDirect}), true);
  assert.equal(p2pCalls, 2);
  assert.equal(wsSent, relayAfterFirst, 'relay must be throttled while all peers are on P2P');
  assert.equal(client.stats.roomTiming.transport, 'p2p');
  assert.equal(client.stats.roomTiming.p95Ms, 12);

  // 500ms later: keepalive packet sent over TurboWarp relay.
  mono = 1525; wall += 500;
  assert.equal(client.tick({x: 0.2, y: 0, z: 0, yaw: 0, map: 100, ready: true, direct: mockDirect}), true);
  assert.equal(wsSent, relayAfterFirst + 1, 'relay keepalive expected after 500ms');

  // Closing both P2P channels falls back seamlessly to relay.
  poseA.close();
  relA.close();
  assert.equal(syncA.openCount(), 0);
  syncA.dispose();
  syncB.dispose();
  client.leave();
});

test('R193.7: perpendicular boyau triMesh wall blocks hand during releaseTime', () => {
  // Build an L-shaped triMesh: horizontal floor at y=0 and vertical wall at x=0.35.
  const positions = [
    -2, 0, -2,  0.35, 0, -2,  0.35, 0, 2,  -2, 0, 2,
     0.35, 0, -2,  0.35, 2, -2,  0.35, 2, 2,  0.35, 0, 2,
  ];
  const indices = [0, 2, 1, 0, 3, 2, 4, 6, 5, 4, 7, 6];
  const boyau = freeMeshCollider({
    x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, friction: 1,
    freeMesh: {positions, indices, twoSided: true},
  });
  const rig = makeRig([boyau], 90, {jump: 5, weight: 5, size: 5, arms: 5}, 0.60);
  const state = rig.engine.hands[0];
  state.releaseSurface = boyau;
  state.releaseTime = 0.08;
  state.normal.set(0, 1, 0); // released from the floor normal
  state.previousPalm.set(0.20, 0.25, 0);
  state.tracked = true;
  // Swing horizontally into the perpendicular wall at x=0.35 during releaseTime.
  const hit = rig.step(0.55, 0.25, 0);
  assert.equal(hit.contacts, 1, 'perpendicular boyau wall must still block hand during floor releaseTime');
  assert.ok(rig.hand.anchor.x < 0.35, `hand passed through boyau wall: x=${rig.hand.anchor.x}`);
});

test('R193.8: encodeDirectSyncSignal compacts bloated SDP under 4096 chars', () => {
  const fillers = Array.from({length: 60}, (_, i) => `a=extmap:${i} urn:example:junk-${'x'.repeat(40)}\r\n`).join('');
  const bigSdp = [
    'v=0',
    'o=- 123 2 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    'a=group:BUNDLE 0',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'c=IN IP4 0.0.0.0',
    'a=ice-ufrag:abcd',
    'a=ice-pwd:abcdefghijklmnopqrstuvwx',
    'a=fingerprint:sha-256 AA:BB:CC:DD',
    'a=setup:actpass',
    'a=mid:0',
    'a=sctp-port:5000',
    'a=candidate:1 1 udp 2122260223 192.168.1.10 54321 typ host',
    'a=candidate:2 1 udp 1686052607 203.0.113.5 54321 typ srflx raddr 192.168.1.10 rport 54321',
  ].join('\r\n') + '\r\n' + fillers;
  assert.ok(btoa(bigSdp).length > 4096, 'test SDP must exceed 4096 chars before compaction');
  const encoded = encodeDirectSyncSignal(2345678, {type: 'offer', sdp: bigSdp});
  assert.ok(encoded && encoded.length <= 4096, 'compacted SDP must fit in 4096 chars');
  const decoded = decodeDirectSyncSignal(encoded);
  assert.ok(decoded.description.sdp.includes('a=ice-ufrag:abcd'));
  assert.ok(decoded.description.sdp.includes('typ srflx'));
});

test('R193.9: cloud-link sends over P2P while WS is down and throttles mixed-room shots to 100ms', async () => {
  let wsSent = 0;
  let wsInstance = null;
  class FakeWS {
    constructor() {
      this.readyState = 1;
      this.bufferedAmount = 0;
      wsInstance = this;
      queueMicrotask(() => this.onopen?.());
    }
    send() { wsSent++; }
    close() { this.readyState = 3; }
  }
  let wall = 1700000000000;
  let mono = 0;
  const client = createCloudClient({
    Socket: FakeWS,
    now: () => wall,
    monotonicNow: () => mono,
    random: () => 0.1,
  });
  client.join('ARENE1', 'vr');
  await new Promise(r => setTimeout(r, 5));

  // Add one direct peer (2222222) and one relay-only peer (3333333) -> mixed room.
  for (const pid of [2222222, 3333333]) {
    for (let step = 0; step < 2; step++) {
      const p = encodePose({time: wall - 200 + step * 100, id: pid, x: 0, y: 0, z: 0, yaw: 0, map: 100}, true);
      client.receiveDirect(pid, encodeAvatar(p, null, null, {version: 6, ready: true}), mono);
    }
  }
  let p2pSent = 0;
  const mockDirect = {
    openCount: () => 1,
    hasPeer: id => id === 2222222,
    peerRtt: () => 10,
    broadcast: () => { p2pSent++; return 1; },
  };
  mono = 1000; wall += 1000; wsSent = 0;
  client.queueShot({x: 0, y: 1, z: 0}, {x: 0, y: 0, z: 0, w: 1}, 100);
  assert.equal(client.tick({x: 0, y: 0, z: 0, yaw: 0, map: 100, ready: true, direct: mockDirect}), true);
  assert.equal(p2pSent, 1);
  assert.equal(wsSent, 1);

  // 25ms later with pending shot in mixed room: P2P ticks, TurboWarp MUST stay throttled (< 100ms).
  mono = 1025; wall += 25;
  assert.equal(client.tick({x: 0.1, y: 0, z: 0, yaw: 0, map: 100, ready: true, direct: mockDirect}), true);
  assert.equal(p2pSent, 2);
  assert.equal(wsSent, 1, 'mixed room with pending shots must NOT spam TurboWarp above 100ms');

  // 100ms later: relay sends.
  mono = 1105; wall += 80;
  assert.equal(client.tick({x: 0.2, y: 0, z: 0, yaw: 0, map: 100, ready: true, direct: mockDirect}), true);
  assert.equal(wsSent, 2);

  // Drop WebSocket (readyState = 3): P2P MUST keep sending without error!
  wsInstance.readyState = 3;
  mono = 1135; wall += 30;
  assert.equal(client.tick({x: 0.3, y: 0, z: 0, yaw: 0, map: 100, ready: true, direct: mockDirect}), true);
  assert.equal(p2pSent, 4, 'P2P must keep sending when TurboWarp WebSocket is disconnected');
  assert.equal(wsSent, 2, 'disconnected WebSocket must not be written to');
  client.leave();
});

test('R193.10: proximity-chat renegotiates when getUserMedia resolves after peer already connected', async () => {
  const pcs = [];
  class MockPC {
    constructor() {
      this.iceGatheringState = 'complete';
      this.connectionState = 'new';
      this.iceConnectionState = 'new';
      this.localDescription = null;
      this.transceivers = [];
      this.senders = [];
      pcs.push(this);
    }
    addTransceiver(kind, opts) {
      const tx = {kind, direction: opts?.direction, sender: {track: null, replaceTrack(t) { this.track = t; return Promise.resolve(); }}};
      this.transceivers.push(tx);
      this.senders.push(tx.sender);
      return tx;
    }
    getTransceivers() { return this.transceivers; }
    getSenders() { return this.senders; }
    addTrack(track) { this.senders.push({track}); }
    createOffer() { return Promise.resolve({type: 'offer', sdp: 'v=0\r\nm=audio 9 UDP/TLS/SCTP 111\r\n'}); }
    setLocalDescription(d) { this.localDescription = d; return Promise.resolve(); }
    setRemoteDescription() { return Promise.resolve(); }
    close() { this.connectionState = 'closed'; }
  }
  let resolveMic;
  const micPromise = new Promise(resolve => { resolveMic = resolve; });
  const fakeTrack = {kind: 'audio', enabled: true, stop() {}};
  const fakeStream = {getAudioTracks: () => [fakeTrack], getTracks: () => [fakeTrack]};
  let clock = 1000;
  const chat = createProximityChat({
    PeerConnection: MockPC,
    AudioCtx: null,
    mediaDevices: {getUserMedia: () => micPromise},
    createAudioElement: () => null,
    now: () => clock,
  });
  const enablePromise = chat.setEnabled(true);
  chat.syncPeers(1111111, [2222222]);
  assert.equal(pcs.length, 1);
  assert.equal(pcs[0].transceivers[0]?.direction, 'sendrecv', 'must create sendrecv transceiver before mic resolves');

  // Simulate peer connecting BEFORE getUserMedia resolves.
  pcs[0].connectionState = 'connected';
  pcs[0].iceConnectionState = 'connected';
  pcs[0].onconnectionstatechange?.();
  assert.equal(chat.getState().connectedCount, 1);

  // Now mic resolves late! It MUST attach track and queue a renegotiation offer even though connected.
  resolveMic(fakeStream);
  await enablePromise;
  await new Promise(r => setTimeout(r, 10));
  assert.equal(pcs[0].senders[0].track, fakeTrack);
  const sig = chat.peekSignal(clock);
  assert.ok(sig && sig.startsWith('vc:2222222:o:'), 'renegotiation offer must be queued even when peer is already connected');
  chat.dispose();
});
