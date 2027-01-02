import test from 'node:test';
import assert from 'node:assert/strict';
import {
  voiceSignalPrefix,
  maxVoiceSignalLength,
  compactAudioSdp,
  encodeVoiceSignal,
  decodeVoiceSignal,
  proximityGain,
  createProximityChat,
} from '../gorilla-lab/proximity-chat.js';

const flushMicrotasks = async (turns = 6) => {
  for (let i = 0; i < turns; i++) await Promise.resolve();
};

function makeAudioSdp({extra = '', withVideo = false, candidates = []} = {}) {
  const lines = [
    'v=0',
    'o=- 123456789 2 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    `a=group:BUNDLE ${withVideo ? '0 1' : '0'}`,
    'a=extmap-allow-mixed',
    'a=msid-semantic: WMS stream1',
    'm=audio 9 UDP/TLS/RTP/SAVPF 111 103 0 8 126',
    'c=IN IP4 0.0.0.0',
    'a=rtcp:9 IN IP4 0.0.0.0',
    'a=ice-ufrag:ufrg',
    'a=ice-pwd:abcdefghijklmnopqrstuvwx',
    'a=ice-options:trickle',
    'a=fingerprint:sha-256 AA:BB:CC:DD:EE:FF',
    'a=setup:actpass',
    'a=mid:0',
    'a=extmap:1 urn:ietf:params:rtp-hdrext:ssrc-audio-level',
    'a=extmap:2 http://www.webrtc.org/experiments/rtp-hdrext/abs-send-time',
    'a=sendrecv',
    'a=rtcp-mux',
    'a=rtpmap:111 opus/48000/2',
    'a=rtcp-fb:111 transport-cc',
    'a=fmtp:111 minptime=10;useinbandfec=1',
    'a=rtpmap:103 ISAC/16000',
    'a=rtpmap:0 PCMU/8000',
    'a=rtpmap:8 PCMA/8000',
    'a=rtpmap:126 telephone-event/8000',
    'a=ssrc:12345 cname:user1',
    'a=ssrc:12345 msid:stream1 audio0',
    ...candidates,
  ];
  if (extra) lines.push(extra);
  if (withVideo) {
    lines.push(
      'm=video 9 UDP/TLS/RTP/SAVPF 96 97',
      'c=IN IP4 0.0.0.0',
      'a=mid:1',
      'a=sendrecv',
      'a=rtpmap:96 VP8/90000',
      'a=rtpmap:97 rtx/90000',
      'a=fmtp:97 apt=96',
    );
  }
  return lines.join('\r\n') + '\r\n';
}

function makeFakeAudioParam(initial = 0) {
  return {
    value: initial,
    setValueAtTime(v) { this.value = v; },
  };
}

function createFakeAudioEnv() {
  const created = {
    contexts: [],
    elements: [],
    analysers: new Map(),
    panners: [],
    gains: [],
  };

  class FakeNode {
    constructor(type) {
      this.type = type;
      this.disconnected = false;
      this.connectedTo = [];
    }
    connect(target) { this.connectedTo.push(target); return target; }
    disconnect() { this.disconnected = true; }
  }

  class FakeAudioContext {
    constructor() {
      this.state = 'suspended';
      this.currentTime = 0;
      this.resumed = false;
      this.closed = false;
      this.destination = new FakeNode('destination');
      this.listener = {
        positionX: makeFakeAudioParam(0),
        positionY: makeFakeAudioParam(0),
        positionZ: makeFakeAudioParam(0),
        forwardX: makeFakeAudioParam(0),
        forwardY: makeFakeAudioParam(0),
        forwardZ: makeFakeAudioParam(-1),
        upX: makeFakeAudioParam(0),
        upY: makeFakeAudioParam(1),
        upZ: makeFakeAudioParam(0),
      };
      created.contexts.push(this);
    }
    resume() {
      this.resumed = true;
      this.state = 'running';
      return Promise.resolve();
    }
    close() {
      this.closed = true;
      this.state = 'closed';
      return Promise.resolve();
    }
    createMediaStreamSource(stream) {
      const node = new FakeNode('source');
      node.stream = stream;
      return node;
    }
    createAnalyser() {
      const node = new FakeNode('analyser');
      node.fftSize = 256;
      node.amplitude = 0;
      node.getFloatTimeDomainData = arr => arr.fill(node.amplitude);
      created.analysers.set(created.analysers.size, node);
      return node;
    }
    createPanner() {
      const node = new FakeNode('panner');
      node.panningModel = '';
      node.distanceModel = '';
      node.positionX = makeFakeAudioParam(0);
      node.positionY = makeFakeAudioParam(0);
      node.positionZ = makeFakeAudioParam(0);
      created.panners.push(node);
      return node;
    }
    createGain() {
      const node = new FakeNode('gain');
      node.gain = makeFakeAudioParam(1);
      created.gains.push(node);
      return node;
    }
  }

  const createAudioElement = () => {
    const el = {
      autoplay: false,
      playsInline: false,
      muted: false,
      srcObject: null,
      paused: false,
      removed: false,
      style: {},
      play() { return Promise.resolve(); },
      pause() { this.paused = true; },
      remove() { this.removed = true; },
    };
    created.elements.push(el);
    return el;
  };

  return {FakeAudioContext, createAudioElement, created};
}

function createFakePeerConnectionClass(log = []) {
  return class FakePC {
    constructor(config) {
      this.config = config;
      this.iceGatheringState = 'complete';
      this.connectionState = 'new';
      this.iceConnectionState = 'new';
      this.signalingState = 'stable';
      this.localDescription = null;
      this.remoteDescription = null;
      this.addedTracks = [];
      this.transceivers = [];
      this.senders = [];
      this.closed = false;
      this.offersCreated = 0;
      this.answersCreated = 0;
      this.ontrack = null;
      this.onconnectionstatechange = null;
      this.oniceconnectionstatechange = null;
      log.push(this);
    }
    getSenders() { return this.senders; }
    addTrack(track, stream) {
      const sender = {
        track,
        stream,
        replaced: [],
        replaceTrack(next) { this.track = next; this.replaced.push(next); return Promise.resolve(); },
      };
      this.addedTracks.push({track, stream});
      this.senders.push(sender);
      return sender;
    }
    addTransceiver(kind, init) {
      const tx = {kind, init};
      this.transceivers.push(tx);
      return tx;
    }
    async createOffer() {
      this.offersCreated++;
      return {type: 'offer', sdp: makeAudioSdp({extra: `a=x-offer:${this.offersCreated}`})};
    }
    async createAnswer() {
      this.answersCreated++;
      return {type: 'answer', sdp: makeAudioSdp({extra: `a=x-answer:${this.answersCreated}`})};
    }
    async setLocalDescription(desc) {
      this.localDescription = desc;
      this.signalingState = desc.type === 'offer' ? 'have-local-offer' : 'stable';
    }
    async setRemoteDescription(desc) {
      this.remoteDescription = desc;
      this.signalingState = desc.type === 'offer' ? 'have-remote-offer' : 'stable';
    }
    close() {
      this.closed = true;
      this.connectionState = 'closed';
    }
    emitTrack(stream) {
      this.ontrack?.({streams: [stream], track: stream.getAudioTracks()[0]});
    }
    setConnected() {
      this.connectionState = 'connected';
      this.iceConnectionState = 'connected';
      this.onconnectionstatechange?.();
    }
  };
}

function makeFakeStream(id = 'local') {
  const track = {
    id: `${id}-track`,
    kind: 'audio',
    enabled: true,
    stopped: false,
    stop() { this.stopped = true; },
  };
  return {
    id,
    getAudioTracks: () => [track],
    getTracks: () => [track],
    track,
  };
}

test('R169.1: voice signal codec round-trips offers and answers and rejects invalid inputs', () => {
  assert.equal(voiceSignalPrefix, 'vc:');
  assert.equal(maxVoiceSignalLength, 4096);

  const sdp = makeAudioSdp();
  const offerEncoded = encodeVoiceSignal(2345678, {type: 'offer', sdp});
  assert.ok(offerEncoded.startsWith('vc:2345678:o:'));
  assert.ok(offerEncoded.length <= maxVoiceSignalLength);

  const decodedOffer = decodeVoiceSignal(offerEncoded);
  assert.deepEqual(decodedOffer, {target: 2345678, description: {type: 'offer', sdp}});

  const answerEncoded = encodeVoiceSignal(1234567, {type: 'answer', sdp});
  assert.ok(answerEncoded.startsWith('vc:1234567:a:'));
  assert.deepEqual(decodeVoiceSignal(answerEncoded), {target: 1234567, description: {type: 'answer', sdp}});

  // Invalid encodings
  assert.equal(encodeVoiceSignal(123, {type: 'offer', sdp}), null);
  assert.equal(encodeVoiceSignal(1234567, {type: 'pranswer', sdp}), null);
  assert.equal(encodeVoiceSignal(1234567, {type: 'offer', sdp: ''}), null);
  assert.equal(decodeVoiceSignal('rtc:1234567:1:o:YWJj'), null);
  assert.equal(decodeVoiceSignal('vc:12345:o:YWJj'), null);
  assert.equal(decodeVoiceSignal('vc:1234567:x:YWJj'), null);
  assert.equal(decodeVoiceSignal('vc:1234567:o:!!!'), null);
  assert.equal(decodeVoiceSignal('vc:1234567:o:' + 'A'.repeat(maxVoiceSignalLength)), null);
});

test('R169.2: compactAudioSdp strips video, extmap, unused codecs, and relay candidates while keeping WebRTC audio core', () => {
  const bloatedCandidates = [
    'a=candidate:1 1 udp 2122260223 192.168.1.10 50000 typ host generation 0',
    'a=candidate:2 1 udp 1686052607 203.0.113.5 50001 typ srflx raddr 192.168.1.10 rport 50000',
    'a=candidate:3 1 udp 41885439 198.51.100.2 50002 typ relay raddr 203.0.113.5 rport 50001',
    ...Array.from({length: 40}, (_, i) => `a=candidate:${i + 10} 1 tcp 1518280447 fe80::${i}:abcd:ef01:2345 500${i} typ host generation 0 ufrag ufrg`),
  ];
  const bloatedSdp = makeAudioSdp({withVideo: true, candidates: bloatedCandidates});
  assert.ok(('vc:1234567:o:' + btoa(bloatedSdp)).length > maxVoiceSignalLength, 'test SDP should exceed 4096 before compaction');
  const compactEncoded = encodeVoiceSignal(1234567, {type: 'offer', sdp: bloatedSdp});
  assert.ok(compactEncoded !== null && compactEncoded.length <= maxVoiceSignalLength);

  const compacted = compactAudioSdp(bloatedSdp);
  assert.ok(compacted.includes('m=audio 9 UDP/TLS/RTP/SAVPF 111'));
  assert.ok(!compacted.includes('m=video'));
  assert.ok(!compacted.includes('a=extmap:'));
  assert.ok(!compacted.includes('ISAC/16000'));
  assert.ok(!compacted.includes('PCMU/8000'));
  assert.ok(!compacted.includes('typ relay'));
  assert.ok(compacted.includes('typ host'));
  assert.ok(compacted.includes('typ srflx'));
  assert.ok(compacted.includes('a=ice-ufrag:ufrg'));
  assert.ok(compacted.includes('a=ice-pwd:'));
  assert.ok(compacted.includes('a=fingerprint:sha-256'));
  assert.ok(compacted.includes('a=setup:actpass'));
  assert.ok(compacted.includes('a=mid:0'));
  assert.ok(compacted.includes('a=group:BUNDLE 0'));
  assert.ok(compacted.includes('a=rtpmap:111 opus/48000/2'));
  assert.ok(compacted.includes('a=fmtp:111'));
  assert.ok(compacted.includes('a=ssrc:12345'));

  // Irreducible oversized SDP returns null
  const hugeSdp = makeAudioSdp({extra: 'a=ssrc:99999 cname:' + 'x'.repeat(6000)});
  assert.equal(encodeVoiceSignal(1234567, {type: 'offer', sdp: hugeSdp}), null);
});

test('R169.3: proximityGain enforces boundaries and monotonic decrease', () => {
  assert.equal(proximityGain(0, 1.5, 25), 1);
  assert.equal(proximityGain(-3, 1.5, 25), 1);
  assert.equal(proximityGain(1.5, 1.5, 25), 1);
  assert.equal(proximityGain(25, 1.5, 25), 0);
  assert.equal(proximityGain(40, 1.5, 25), 0);

  let prev = 1;
  for (let d = 2; d <= 25; d += 1) {
    const g = proximityGain(d, 1.5, 25);
    assert.ok(g >= 0 && g <= 1);
    assert.ok(g < prev, `expected gain at ${d}m (${g}) < ${prev}`);
    prev = g;
  }
});

test('R169.4: deterministic glare-free initiator rule and 5-peer mesh cap', async () => {
  const pcsA = [];
  const pcsB = [];
  const chatLow = createProximityChat({PeerConnection: createFakePeerConnectionClass(pcsA), AudioCtx: null});
  const chatHigh = createProximityChat({PeerConnection: createFakePeerConnectionClass(pcsB), AudioCtx: null});

  // Cap at 5 remote peers
  chatLow.syncPeers(1000001, [1000002, 1000003, 1000004, 1000005, 1000006, 1000007, 1000008, 1000002]);
  await flushMicrotasks();
  assert.equal(chatLow.getState().peerCount, 5);
  assert.equal(pcsA.length, 5);
  assert.ok(pcsA.every(pc => pc.offersCreated === 1), 'lower id initiates offers to all higher peers');

  // Higher id waits passively and does NOT send offers
  chatHigh.syncPeers(1000002, [1000001]);
  await flushMicrotasks();
  assert.equal(pcsB.length, 1);
  assert.equal(pcsB[0].offersCreated, 0);

  // Deliver offer from low -> high
  const offerSig = chatLow.nextSignal(1000);
  assert.ok(offerSig && offerSig.startsWith('vc:1000002:o:'));
  assert.equal(chatHigh.receiveSignal(1000001, offerSig), true);
  // Wrong target rejected
  assert.equal(chatLow.receiveSignal(1000002, offerSig), false);
  await flushMicrotasks();

  // High id produces answer
  const answerSig = chatHigh.nextSignal(1000);
  assert.ok(answerSig && answerSig.startsWith('vc:1000001:a:'));
  // High id ignores duplicate offer? Wait: low id ignores unexpected offers (glare protection)
  assert.equal(chatLow.receiveSignal(1000002, encodeVoiceSignal(1000001, {type: 'offer', sdp: makeAudioSdp()})), false);

  // Deliver answer from high -> low; low stops advertising once answer accepted
  assert.equal(chatLow.receiveSignal(1000002, answerSig), true);
  await flushMicrotasks();
  assert.equal(pcsA[0].remoteDescription?.type, 'answer');

  // High id stops advertising once connected
  pcsB[0].setConnected();
  assert.equal(chatHigh.nextSignal(2000), null);
  assert.equal(chatHigh.getState().connectedCount, 1);

  chatLow.dispose();
  chatHigh.dispose();
});

test('R169.5: mic denied falls back gracefully to receiveOnly and unlocks AudioCtx', async () => {
  const {FakeAudioContext, created} = createFakeAudioEnv();
  const errors = [];
  const pcs = [];
  const chat = createProximityChat({
    AudioCtx: FakeAudioContext,
    PeerConnection: createFakePeerConnectionClass(pcs),
    mediaDevices: {
      getUserMedia: async () => { throw new Error('Permission denied'); },
    },
    onError: msg => errors.push(msg),
  });

  const ok = await chat.setEnabled(true);
  assert.equal(ok, true);
  const state = chat.getState();
  assert.equal(state.enabled, true);
  assert.equal(state.micReady, false);
  assert.equal(state.receiveOnly, true);
  assert.equal(errors.length, 1);
  assert.equal(created.contexts[0].resumed, true);

  // Receive-only peer negotiates recvonly transceiver
  chat.syncPeers(1000001, [1000002]);
  await flushMicrotasks();
  assert.deepEqual(pcs[0].transceivers, [{kind: 'audio', init: {direction: 'recvonly'}}]);
  chat.dispose();
});

test('R169.6: mute and PTT track gating updates local audio track.enabled', async () => {
  const stream = makeFakeStream('mic');
  const {FakeAudioContext} = createFakeAudioEnv();
  const chat = createProximityChat({
    AudioCtx: FakeAudioContext,
    PeerConnection: createFakePeerConnectionClass(),
    mediaDevices: {getUserMedia: async () => stream},
  });

  await chat.setEnabled(true);
  assert.equal(stream.track.enabled, true);

  assert.equal(chat.setMuted(true), undefined);
  assert.equal(stream.track.enabled, false);

  assert.equal(chat.setMuted(false), undefined);
  assert.equal(stream.track.enabled, true);

  assert.equal(chat.setMode('ptt'), undefined);
  assert.equal(stream.track.enabled, false);

  assert.equal(chat.setPttActive(true), undefined);
  assert.equal(stream.track.enabled, true);

  assert.equal(chat.setMuted(true), undefined);
  assert.equal(stream.track.enabled, false);

  assert.equal(chat.setMuted(false), undefined);
  assert.equal(stream.track.enabled, true);

  assert.equal(chat.setPttActive(false), undefined);
  assert.equal(stream.track.enabled, false);

  assert.equal(chat.setMode('open'), undefined);
  assert.equal(stream.track.enabled, true);

  chat.dispose();
  assert.equal(stream.track.stopped, true);
});

test('R169.7: nextSignal rate-limits >= 180ms round-robin and cleans removed peers on syncPeers', async () => {
  const pcs = [];
  const chat = createProximityChat({PeerConnection: createFakePeerConnectionClass(pcs), AudioCtx: null});
  chat.syncPeers(1000001, [1000002, 1000003]);
  await flushMicrotasks();

  const first = chat.nextSignal(1000);
  assert.ok(first?.startsWith('vc:1000002:o:'));
  // Rate limited before 180ms
  assert.equal(chat.nextSignal(1100), null);
  assert.equal(chat.nextSignal(1179), null);
  // Second peer at +180ms
  const second = chat.nextSignal(1180);
  assert.ok(second?.startsWith('vc:1000003:o:'));
  // Round-robin wraps back to first peer
  const third = chat.nextSignal(1360);
  assert.ok(third?.startsWith('vc:1000002:o:'));

  // Removing 1000002 closes its PC and removes it from queue
  chat.syncPeers(1000001, [1000003]);
  assert.equal(pcs[0].closed, true);
  assert.equal(pcs[1].closed, false);
  assert.equal(chat.getState().peerCount, 1);
  assert.ok(chat.nextSignal(1600)?.startsWith('vc:1000003:o:'));

  chat.dispose();
  assert.equal(pcs[1].closed, true);
});

test('R169.8: updateSpatial updates listener, panner, gain, RMS level, speaking hysteresis, and dispose cleans everything', async () => {
  const localStream = makeFakeStream('local');
  const remoteStream = makeFakeStream('remote');
  const pcs = [];
  const {FakeAudioContext, createAudioElement, created} = createFakeAudioEnv();
  const chat = createProximityChat({
    AudioCtx: FakeAudioContext,
    PeerConnection: createFakePeerConnectionClass(pcs),
    mediaDevices: {getUserMedia: async () => localStream},
    createAudioElement,
  });

  await chat.setEnabled(true);
  chat.setVolume(1.2);
  chat.setMaxDistance(20);
  chat.syncPeers(1000001, [1000002]);
  await flushMicrotasks();

  // Trigger remote stream -> Chromium hidden muted <audio> element + Web Audio chain
  pcs[0].emitTrack(remoteStream);
  assert.equal(created.elements.length, 1);
  assert.equal(created.elements[0].muted, true);
  assert.equal(created.elements[0].autoplay, true);
  assert.equal(created.elements[0].playsInline, true);
  assert.equal(created.elements[0].srcObject, remoteStream);
  assert.equal(created.panners[0].panningModel, 'equalpower');

  // Feed loud RMS into both local (analyser 0) and remote (analyser 1)
  const localAnalyser = created.analysers.get(0);
  const remoteAnalyser = created.analysers.get(1);
  localAnalyser.amplitude = 0.2;
  remoteAnalyser.amplitude = 0.2;

  const poses = new Map([[1000002, {x: 10, y: 0, z: 0}]]);
  chat.updateSpatial({x: 0, y: 1.5, z: 2, yaw: Math.PI / 2}, poses, 0.2);

  const listener = created.contexts[0].listener;
  assert.equal(listener.positionX.value, 0);
  assert.equal(listener.positionY.value, 1.5);
  assert.equal(listener.positionZ.value, 2);
  assert.ok(Math.abs(listener.forwardX.value - (-1)) < 1e-6);
  assert.ok(Math.abs(listener.forwardZ.value) < 1e-6);

  assert.equal(created.panners[0].positionX.value, 10);
  const expectedDist = Math.hypot(10, -1.5, -2);
  const expectedGain = proximityGain(expectedDist, 1.5, 20) * 1.2;
  assert.ok(Math.abs(created.gains[0].gain.value - expectedGain) < 1e-6);

  assert.ok(chat.getLocalLevel() > 0.045);
  assert.equal(chat.getState().speaking, true);
  assert.ok(chat.getPeerLevel(1000002) > 0.045);
  assert.equal(chat.isPeerSpeaking(1000002), true);

  // Move peer beyond maxDistance -> gain becomes 0
  poses.set(1000002, {x: 50, y: 0, z: 0});
  chat.updateSpatial({x: 0, y: 0, z: 0, yaw: 0}, poses, 0.05);
  assert.equal(created.gains[0].gain.value, 0);

  // Drop remote amplitude to silence -> speaking eventually drops below stop threshold
  remoteAnalyser.amplitude = 0;
  for (let i = 0; i < 6; i++) chat.updateSpatial({x: 0, y: 0, z: 0, yaw: 0}, poses, 0.15);
  assert.equal(chat.isPeerSpeaking(1000002), false);

  // Clamping checks
  chat.setVolume(99);
  assert.equal(chat.getState().volume, 1.5);
  chat.setVolume(-5);
  assert.equal(chat.getState().volume, 0);
  chat.setMaxDistance(1);
  assert.equal(chat.getState().maxDistance, 5);
  chat.setMaxDistance(200);
  assert.equal(chat.getState().maxDistance, 60);

  // Dispose cleans tracks, PCs, <audio>, and AudioContext
  chat.dispose();
  assert.equal(localStream.track.stopped, true);
  assert.equal(pcs[0].closed, true);
  assert.equal(created.elements[0].paused, true);
  assert.equal(created.elements[0].srcObject, null);
  assert.equal(created.elements[0].removed, true);
  assert.equal(created.contexts[0].closed, true);
});
