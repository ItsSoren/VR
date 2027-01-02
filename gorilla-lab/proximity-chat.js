export const voiceSignalPrefix = 'vc:';
export const maxVoiceSignalLength = 4096;

const maxRemotePeers = 5; // maxRoomPlayers (6) - 1 local player
const signalIntervalMs = 180;
const iceGatherTimeoutMs = 1200;
const defaultRefDistance = 1.5;
const defaultMaxDistance = 25;
const minVolume = 0;
const maxVolume = 1.5;
const minMaxDistance = 5;
const maxMaxDistance = 60;
const speakingStartThreshold = 0.045;
const speakingStopThreshold = 0.025;
const levelAttackTau = 0.04;
const levelReleaseTau = 0.18;
const defaultIceServers = [{urls: 'stun:stun.l.google.com:19302'}];
const signalPattern = /^vc:(\d{7}):([oa]):([A-Za-z0-9+/=]+)$/;
const sdpHeaderKeep = /^(?:v=|o=|s=|t=|a=msid-semantic:|a=ice-ufrag:|a=ice-pwd:|a=ice-options:|a=fingerprint:|a=setup:)/i;
const audioMetaKeep = /^(?:c=|b=|a=rtcp:|a=rtcp-mux|a=rtcp-rsize|a=ice-ufrag:|a=ice-pwd:|a=ice-options:|a=fingerprint:|a=setup:|a=mid:|a=msid:|a=sendrecv|a=recvonly|a=sendonly|a=inactive|a=end-of-candidates)/i;

const isPeerId = id => Number.isInteger(id) && id >= 1e6 && id < 1e7;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function splitSdpSections(sdp) {
  const lines = sdp.split(/\r?\n/).filter(Boolean);
  const session = [];
  const media = [];
  let current = null;
  for (const line of lines) {
    if (line.startsWith('m=')) {
      current = {header: line, lines: []};
      media.push(current);
    } else if (current) {
      current.lines.push(line);
    } else {
      session.push(line);
    }
  }
  return {session, media};
}

function buildCompactAudioSection(section, {aggressive = false} = {}) {
  const headerParts = section.header.split(/\s+/);
  if (headerParts.length < 4) return null;
  const [mType, port, proto, ...payloads] = headerParts;
  if (mType !== 'm=audio') return null;

  const opusPayloads = new Set();
  for (const line of section.lines) {
    const match = /^a=rtpmap:(\d+)\s+opus\//i.exec(line);
    if (match) opusPayloads.add(match[1]);
  }
  const keptPayloads = opusPayloads.size
    ? payloads.filter(pt => opusPayloads.has(pt))
    : payloads;
  if (!keptPayloads.length) return null;

  const out = [`${mType} ${port} ${proto} ${keptPayloads.join(' ')}`];
  const keptSet = new Set(keptPayloads);
  const keptMids = [];
  const candidates = [];

  for (const line of section.lines) {
    if (audioMetaKeep.test(line)) {
      if (aggressive && /^b=/i.test(line)) continue;
      if (aggressive && /^a=rtcp-rsize$/i.test(line)) continue;
      const midMatch = /^a=mid:(\S+)/i.exec(line);
      if (midMatch) keptMids.push(midMatch[1]);
      out.push(line);
      continue;
    }
    const codecMatch = /^a=(rtpmap|fmtp|rtcp-fb):(\d+)\b/i.exec(line);
    if (codecMatch) {
      const kind = codecMatch[1].toLowerCase();
      if (!keptSet.has(codecMatch[2])) continue;
      if (aggressive && kind === 'rtcp-fb') continue;
      out.push(line);
      continue;
    }
    if (/^a=ssrc-group:/i.test(line)) {
      if (!aggressive) out.push(line);
      continue;
    }
    if (/^a=ssrc:/i.test(line)) {
      if (aggressive && /\s(?:mslabel|label):/i.test(line)) continue;
      out.push(line);
      continue;
    }
    if (/^a=candidate:/i.test(line)) {
      if (!/\btyp\s+(host|srflx)\b/i.test(line)) continue;
      if (aggressive && /\btcp\b/i.test(line)) continue;
      candidates.push(line);
    }
  }

  if (aggressive && candidates.length > 4) {
    const srflx = candidates.filter(line => /\btyp\s+srflx\b/i.test(line));
    const ipv4Host = candidates.filter(line => /\btyp\s+host\b/i.test(line) && /\s(?:\d{1,3}\.){3}\d{1,3}\s/.test(line));
    const otherHost = candidates.filter(line => !srflx.includes(line) && !ipv4Host.includes(line));
    out.push(...srflx.slice(0, 2), ...ipv4Host.slice(0, 2), ...otherHost.slice(0, Math.max(0, 4 - srflx.slice(0, 2).length - ipv4Host.slice(0, 2).length)));
  } else {
    out.push(...candidates);
  }

  return {lines: out, mids: keptMids};
}

function assembleCompactedSdp(sdp, options) {
  const {session, media} = splitSdpSections(sdp);
  const audioSections = media
    .map(section => buildCompactAudioSection(section, options))
    .filter(Boolean);
  if (!audioSections.length) return sdp;

  const keptMids = audioSections.flatMap(section => section.mids);
  const hadBundle = session.some(line => /^a=group:BUNDLE\b/i.test(line));
  const out = [];
  for (const line of session) {
    if (sdpHeaderKeep.test(line)) out.push(line);
  }
  if (hadBundle && keptMids.length) {
    out.push(`a=group:BUNDLE ${keptMids.join(' ')}`);
  }
  for (const section of audioSections) {
    out.push(...section.lines);
  }
  return out.join('\r\n') + '\r\n';
}

export function compactAudioSdp(sdp) {
  if (typeof sdp !== 'string' || !sdp.length) return '';
  const standard = assembleCompactedSdp(sdp, {aggressive: false});
  if (standard.length * 4 / 3 <= maxVoiceSignalLength - 16) return standard;
  return assembleCompactedSdp(sdp, {aggressive: true});
}

function encodeRawSignal(target, typeChar, sdp) {
  try {
    return `${voiceSignalPrefix}${target}:${typeChar}:${btoa(sdp)}`;
  } catch {
    return null;
  }
}

export function encodeVoiceSignal(target, description) {
  if (!isPeerId(target) || !description || typeof description !== 'object') return null;
  if (description.type !== 'offer' && description.type !== 'answer') return null;
  if (typeof description.sdp !== 'string' || !description.sdp.length) return null;

  const typeChar = description.type === 'offer' ? 'o' : 'a';
  const direct = encodeRawSignal(target, typeChar, description.sdp);
  if (direct && direct.length <= maxVoiceSignalLength) return direct;

  const compacted = compactAudioSdp(description.sdp);
  if (!compacted) return null;
  const compactEncoded = encodeRawSignal(target, typeChar, compacted);
  if (compactEncoded && compactEncoded.length <= maxVoiceSignalLength) return compactEncoded;
  return null;
}

export function decodeVoiceSignal(value) {
  if (typeof value !== 'string' || value.length > maxVoiceSignalLength) return null;
  const match = signalPattern.exec(value);
  if (!match) return null;
  try {
    const sdp = atob(match[3]);
    if (!sdp.length) return null;
    return {
      target: Number(match[1]),
      description: {
        type: match[2] === 'o' ? 'offer' : 'answer',
        sdp,
      },
    };
  } catch {
    return null;
  }
}

export function proximityGain(distance, refDistance = defaultRefDistance, maxDistance = defaultMaxDistance) {
  if (!Number.isFinite(distance) || distance <= 0) return 1;
  const ref = Number.isFinite(refDistance) && refDistance >= 0 ? refDistance : defaultRefDistance;
  const max = Number.isFinite(maxDistance) && maxDistance > ref ? maxDistance : Math.max(ref + 1, defaultMaxDistance);
  if (distance <= ref) return 1;
  if (distance >= max) return 0;
  const t = (distance - ref) / (max - ref);
  const remaining = 1 - t;
  return remaining * remaining;
}

function setAudioParam(param, value, ctx) {
  if (!param) return;
  if (typeof param.setValueAtTime === 'function' && Number.isFinite(ctx?.currentTime)) {
    param.setValueAtTime(value, ctx.currentTime);
  } else {
    param.value = value;
  }
}

function setListenerTransform(listener, x, y, z, yaw, ctx, quaternion) {
  if (!listener) return;
  let fx, fy, fz, ux, uy, uz;
  if (quaternion && Number.isFinite(quaternion.x) && Number.isFinite(quaternion.y) &&
      Number.isFinite(quaternion.z) && Number.isFinite(quaternion.w)) {
    const qx = quaternion.x, qy = quaternion.y, qz = quaternion.z, qw = quaternion.w;
    // Rotate forward (0, 0, -1) by quaternion.
    fx = -2 * (qx * qz + qw * qy);
    fy = -2 * (qy * qz - qw * qx);
    fz = -(1 - 2 * (qx * qx + qy * qy));
    // Rotate up (0, 1, 0) by quaternion.
    ux = 2 * (qx * qy - qw * qz);
    uy = 1 - 2 * (qx * qx + qz * qz);
    uz = 2 * (qy * qz + qw * qx);
  } else {
    fx = -Math.sin(yaw);
    fy = 0;
    fz = -Math.cos(yaw);
    ux = 0;
    uy = 1;
    uz = 0;
  }
  if ('positionX' in listener && listener.positionX) {
    setAudioParam(listener.positionX, x, ctx);
    setAudioParam(listener.positionY, y, ctx);
    setAudioParam(listener.positionZ, z, ctx);
  } else if (typeof listener.setPosition === 'function') {
    listener.setPosition(x, y, z);
  }
  if ('forwardX' in listener && listener.forwardX) {
    setAudioParam(listener.forwardX, fx, ctx);
    setAudioParam(listener.forwardY, fy, ctx);
    setAudioParam(listener.forwardZ, fz, ctx);
    setAudioParam(listener.upX, ux, ctx);
    setAudioParam(listener.upY, uy, ctx);
    setAudioParam(listener.upZ, uz, ctx);
  } else if (typeof listener.setOrientation === 'function') {
    listener.setOrientation(fx, fy, fz, ux, uy, uz);
  }
}

function setPannerPosition(panner, x, y, z, ctx) {
  if (!panner) return;
  if ('positionX' in panner && panner.positionX) {
    setAudioParam(panner.positionX, x, ctx);
    setAudioParam(panner.positionY, y, ctx);
    setAudioParam(panner.positionZ, z, ctx);
  } else if (typeof panner.setPosition === 'function') {
    panner.setPosition(x, y, z);
  }
}

function measureAnalyserRms(analyser, holder) {
  if (!analyser) return 0;
  const size = Math.max(16, analyser.fftSize || analyser.frequencyBinCount || 256);
  if (typeof analyser.getFloatTimeDomainData === 'function') {
    if (!holder.floatSamples || holder.floatSamples.length !== size) {
      holder.floatSamples = new Float32Array(size);
    }
    analyser.getFloatTimeDomainData(holder.floatSamples);
    let sum = 0;
    for (let i = 0; i < size; i++) {
      const s = holder.floatSamples[i];
      sum += s * s;
    }
    return Math.sqrt(sum / size);
  }
  if (typeof analyser.getByteTimeDomainData === 'function') {
    if (!holder.byteSamples || holder.byteSamples.length !== size) {
      holder.byteSamples = new Uint8Array(size);
    }
    analyser.getByteTimeDomainData(holder.byteSamples);
    let sum = 0;
    for (let i = 0; i < size; i++) {
      const s = (holder.byteSamples[i] - 128) / 128;
      sum += s * s;
    }
    return Math.sqrt(sum / size);
  }
  return 0;
}

function smoothLevel(current, raw, dt) {
  const safeDt = clamp(Number.isFinite(dt) ? dt : 0.016, 0.001, 0.25);
  const tau = raw > current ? levelAttackTau : levelReleaseTau;
  const alpha = 1 - Math.exp(-safeDt / tau);
  return current + (raw - current) * alpha;
}

function nextSpeaking(wasSpeaking, level) {
  return wasSpeaking ? level > speakingStopThreshold : level >= speakingStartThreshold;
}

function resolvePeerPose(peerPoses, peerId) {
  if (!peerPoses) return null;
  if (peerPoses instanceof Map) return peerPoses.get(peerId) ?? null;
  if (Array.isArray(peerPoses)) return peerPoses.find(p => p && p.id === peerId) ?? null;
  if (typeof peerPoses === 'object') return peerPoses[peerId] ?? peerPoses[String(peerId)] ?? null;
  return null;
}

function defaultCreateAudioElement() {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  return document.createElement('audio');
}

function waitForIceGathering(pc, timeoutMs = iceGatherTimeoutMs) {
  if (!pc || pc.iceGatheringState !== 'gathering') return Promise.resolve();
  return new Promise(resolve => {
    let settled = false;
    let timer = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      if (typeof pc.removeEventListener === 'function') {
        pc.removeEventListener('icegatheringstatechange', onState);
        pc.removeEventListener('icecandidate', onCandidate);
      }
      resolve();
    };
    const onState = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const onCandidate = event => {
      if (!event || event.candidate === null) finish();
    };
    if (typeof pc.addEventListener === 'function') {
      pc.addEventListener('icegatheringstatechange', onState);
      pc.addEventListener('icecandidate', onCandidate);
    } else {
      const prevCandidate = pc.onicecandidate;
      pc.onicecandidate = event => {
        if (typeof prevCandidate === 'function') prevCandidate(event);
        onCandidate(event);
      };
    }
    timer = setTimeout(finish, timeoutMs);
    timer?.unref?.();
  });
}

export function createProximityChat({
  onStatus = () => {},
  onError = () => {},
  iceServers = defaultIceServers,
  PeerConnection = globalThis.RTCPeerConnection,
  AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext,
  mediaDevices = globalThis.navigator?.mediaDevices,
  createAudioElement = defaultCreateAudioElement,
  now = () => Date.now(),
} = {}) {
  let enabled = false;
  let explicitlyDisabled = false;
  let muted = false;
  let micReady = false;
  let receiveOnly = false;
  let mode = 'open';
  let pttActive = false;
  let volume = 1;
  let maxDistance = defaultMaxDistance;
  let localLevel = 0;
  let localSpeaking = false;
  let localRadio = false;
  let error = null;
  let selfId = 0;

  let localStream = null;
  let pendingMicPromise = null;
  let localSource = null;
  let localAnalyser = null;
  const localSampleHolder = {floatSamples: null, byteSamples: null};
  const maxIceRestarts = 3;

  let audioContext = null;
  let ownsAudioContext = false;

  const peers = new Map();
  const peerRadioFlags = new Map();
  let lastSignalAt = -Infinity;
  let rrIndex = 0;

  function emitStatus(text) {
    try { onStatus(text); } catch {}
  }

  function emitError(err) {
    const message = typeof err === 'string' ? err : err?.message || String(err);
    error = message;
    try { onError(message); } catch {}
  }

  function getState() {
    let connectedCount = 0;
    for (const peer of peers.values()) {
      if (peer.connected) connectedCount++;
    }
    return {
      enabled,
      muted,
      micReady,
      receiveOnly,
      mode,
      pttActive,
      volume,
      maxDistance,
      peerCount: peers.size,
      connectedCount,
      localLevel,
      speaking: localSpeaking,
      localRadio,
      error,
    };
  }

  function ensureAudioContext() {
    if (!audioContext && typeof AudioCtx === 'function') {
      try {
        audioContext = new AudioCtx();
        ownsAudioContext = true;
      } catch {
        audioContext = null;
        ownsAudioContext = false;
      }
    }
    if (audioContext && audioContext.state === 'suspended' && typeof audioContext.resume === 'function') {
      try {
        audioContext.resume()?.catch?.(() => {});
      } catch {}
    }
    return audioContext;
  }

  function isLocalTransmitActive() {
    return Boolean(enabled && !muted && (mode === 'open' || pttActive));
  }

  function applyTrackGating() {
    const active = isLocalTransmitActive();
    const tracks = localStream?.getAudioTracks?.() || [];
    for (const track of tracks) {
      if (track) track.enabled = active;
    }
    if (!active) {
      localLevel = 0;
      localSpeaking = false;
    }
  }

  function attachLocalAnalyser() {
    disconnectLocalAudio();
    if (!localStream) return;
    const ctx = ensureAudioContext();
    if (!ctx || typeof ctx.createMediaStreamSource !== 'function' || typeof ctx.createAnalyser !== 'function') return;
    try {
      localSource = ctx.createMediaStreamSource(localStream);
      localAnalyser = ctx.createAnalyser();
      localAnalyser.fftSize = 256;
      localSource.connect(localAnalyser);
    } catch {
      disconnectLocalAudio();
    }
  }

  function disconnectLocalAudio() {
    try { localSource?.disconnect?.(); } catch {}
    try { localAnalyser?.disconnect?.(); } catch {}
    localSource = null;
    localAnalyser = null;
  }

  function stopLocalStream() {
    disconnectLocalAudio();
    const tracks = localStream?.getTracks?.() || localStream?.getAudioTracks?.() || [];
    for (const track of tracks) {
      try { track?.stop?.(); } catch {}
    }
    localStream = null;
    micReady = false;
  }

  function attachLocalTracksToPeer(peer) {
    const pc = peer.pc;
    if (!pc) return false;
    const tracks = localStream?.getAudioTracks?.() || [];
    if (tracks.length) {
      const senders = typeof pc.getSenders === 'function' ? pc.getSenders() : [];
      const transceivers = typeof pc.getTransceivers === 'function' ? pc.getTransceivers() : [];
      const audioSender = senders.find(s => !s?.track || s.track.kind === 'audio');
      const audioTx = transceivers.find(t => t?.sender === audioSender || t?.receiver?.track?.kind === 'audio');
      let changed = false;
      for (const track of tracks) {
        if (senders.some(s => s?.track === track)) continue;
        if (audioSender && typeof audioSender.replaceTrack === 'function') {
          try { audioSender.replaceTrack(track)?.catch?.(() => {}); } catch {}
          if (audioTx && audioTx.direction && audioTx.direction !== 'sendrecv') {
            try { audioTx.direction = 'sendrecv'; } catch {}
            changed = true;
          }
          peer.attachedTrack = true;
        } else if (typeof pc.addTrack === 'function' && !peer.attachedTrack) {
          try {
            pc.addTrack(track, localStream);
            peer.attachedTrack = true;
            changed = true;
          } catch {}
        }
      }
      return changed;
    } else if (typeof pc.addTransceiver === 'function' && !peer.addedTransceiver && !peer.attachedTrack) {
      try {
        const direction = receiveOnly ? 'recvonly' : 'sendrecv';
        pc.addTransceiver('audio', {direction});
        peer.addedTransceiver = true;
      } catch {}
    }
    return false;
  }

  function detachPeerAudio(peer) {
    try { peer.sourceNode?.disconnect?.(); } catch {}
    try { peer.analyserNode?.disconnect?.(); } catch {}
    try { peer.radioHighpassNode?.disconnect?.(); } catch {}
    try { peer.radioFilterNode?.disconnect?.(); } catch {}
    try { peer.pannerNode?.disconnect?.(); } catch {}
    try { peer.gainNode?.disconnect?.(); } catch {}
    peer.sourceNode = null;
    peer.analyserNode = null;
    peer.radioHighpassNode = null;
    peer.radioFilterNode = null;
    peer.pannerNode = null;
    peer.gainNode = null;
    peer.radioLinked = false;
    if (peer.audioEl) {
      try { peer.audioEl.pause?.(); } catch {}
      try { peer.audioEl.srcObject = null; } catch {}
      try {
        if (typeof peer.audioEl.remove === 'function') peer.audioEl.remove();
        else peer.audioEl.parentNode?.removeChild?.(peer.audioEl);
      } catch {}
      peer.audioEl = null;
    }
    peer.remoteStream = null;
  }

  function attachRemoteStream(peer, stream) {
    if (!stream || peer.remoteStream === stream) return;
    detachPeerAudio(peer);
    peer.remoteStream = stream;

    // Chromium workaround: attach WebRTC stream to a muted <audio> element so Web Audio pulls frames.
    if (typeof createAudioElement === 'function') {
      try {
        const el = createAudioElement();
        if (el) {
          el.autoplay = true;
          el.playsInline = true;
          el.muted = true;
          if (el.style) el.style.display = 'none';
          el.srcObject = stream;
          if (typeof document !== 'undefined' && document.body?.appendChild && !el.parentNode) {
            document.body.appendChild(el);
          }
          try { el.play?.()?.catch?.(() => {}); } catch {}
          peer.audioEl = el;
        }
      } catch {}
    }

    const ctx = ensureAudioContext();
    if (!ctx || typeof ctx.createMediaStreamSource !== 'function' || typeof ctx.createGain !== 'function') return;
    try {
      const source = ctx.createMediaStreamSource(stream);
      const gain = ctx.createGain();
      setAudioParam(gain.gain, volume, ctx);
      const panner = typeof ctx.createPanner === 'function' ? ctx.createPanner() : null;
      if (panner) {
        panner.panningModel = 'equalpower';
        panner.distanceModel = 'linear';
        panner.refDistance = 1;
        panner.maxDistance = 10000;
        panner.rolloffFactor = 0; // Custom proximityGain() handles attenuation cleanly without double rolloff.
      }
      const analyser = typeof ctx.createAnalyser === 'function' ? ctx.createAnalyser() : null;
      if (analyser) analyser.fftSize = 256;
      const radioHighpass = typeof ctx.createBiquadFilter === 'function' ? ctx.createBiquadFilter() : null;
      if (radioHighpass) {
        radioHighpass.type = 'allpass';
        setAudioParam(radioHighpass.frequency, 360, ctx);
        setAudioParam(radioHighpass.Q, 0.7, ctx);
      }
      const radioFilter = typeof ctx.createBiquadFilter === 'function' ? ctx.createBiquadFilter() : null;
      if (radioFilter) {
        radioFilter.type = 'allpass';
        setAudioParam(radioFilter.frequency, 1300, ctx);
        setAudioParam(radioFilter.Q, 1.4, ctx);
      }

      let tail = source;
      if (analyser) {
        tail.connect(analyser);
        tail = analyser;
      }
      if (radioHighpass) {
        tail.connect(radioHighpass);
        tail = radioHighpass;
      }
      if (radioFilter) {
        tail.connect(radioFilter);
        tail = radioFilter;
      }
      if (panner) {
        tail.connect(panner);
        tail = panner;
      }
      tail.connect(gain);
      if (ctx.destination) gain.connect(ctx.destination);

      peer.sourceNode = source;
      peer.analyserNode = analyser;
      peer.radioHighpassNode = radioHighpass;
      peer.radioFilterNode = radioFilter;
      peer.pannerNode = panner;
      peer.gainNode = gain;
      peer.radioLinked = false;
    } catch {
      detachPeerAudio(peer);
    }
  }

  function scheduleIceRestart(peer) {
    if (peer.disposed || !peer.pc || peer.iceRestarts >= maxIceRestarts) return;
    if (peer.iceRestartTimer) return;
    if (!peer.initiator) return;
    const delay = 1500 * (2 ** peer.iceRestarts);
    peer.iceRestartTimer = setTimeout(() => {
      peer.iceRestartTimer = null;
      if (peer.disposed || !peer.pc || peer.connected) return;
      peer.iceRestarts++;
      peer.answerAccepted = false;
      peer.renegotiating = true;
      peer.pendingSignal = null;
      createAndQueueOffer(peer, {iceRestart: true});
    }, delay);
    peer.iceRestartTimer?.unref?.();
  }

  function clearIceRestartTimer(peer) {
    if (peer.iceRestartTimer) {
      clearTimeout(peer.iceRestartTimer);
      peer.iceRestartTimer = null;
    }
  }

  function updatePeerConnectionState(peer) {
    const pc = peer.pc;
    if (!pc) return;
    const state = pc.connectionState;
    const iceState = pc.iceConnectionState;
    const isConnected = state === 'connected' || iceState === 'connected' || iceState === 'completed';
    if (isConnected) {
      peer.connected = true;
      peer.iceRestarts = 0;
      clearIceRestartTimer(peer);
      peer.pendingSignal = null;
      emitStatus('connected');
    } else if (state === 'failed' || iceState === 'failed' || state === 'disconnected' || iceState === 'disconnected') {
      peer.connected = false;
      if (state === 'failed' || iceState === 'failed') {
        clearIceRestartTimer(peer);
        scheduleIceRestart(peer);
      } else {
        scheduleIceRestart(peer);
      }
    } else if (state === 'closed' || iceState === 'closed') {
      peer.connected = false;
      clearIceRestartTimer(peer);
    }
  }

  function closePeer(peerId) {
    const peer = peers.get(peerId);
    if (!peer) return;
    peer.disposed = true;
    clearIceRestartTimer(peer);
    peer.pendingSignal = null;
    peer.connected = false;
    detachPeerAudio(peer);
    if (peer.pc) {
      peer.pc.ontrack = null;
      peer.pc.onconnectionstatechange = null;
      peer.pc.oniceconnectionstatechange = null;
      peer.pc.onicecandidate = null;
      try { peer.pc.close?.(); } catch {}
      peer.pc = null;
    }
    peers.delete(peerId);
  }

  function closeAllPeers() {
    for (const peerId of [...peers.keys()]) {
      closePeer(peerId);
    }
    rrIndex = 0;
  }

  function ensurePeer(peerId) {
    let peer = peers.get(peerId);
    if (peer) return peer;
    if (typeof PeerConnection !== 'function') return null;

    let pc;
    try {
      pc = new PeerConnection({iceServers});
    } catch (err) {
      emitError(err);
      return null;
    }

    peer = {
      id: peerId,
      pc,
      initiator: selfId < peerId,
      disposed: false,
      attachedTrack: false,
      addedTransceiver: false,
      initiatedOffer: false,
      makingOffer: false,
      remoteDescSet: false,
      answerAccepted: false,
      lastRemoteOfferSdp: null,
      lastRemoteAnswerSdp: null,
      pendingSignal: null,
      connected: false,
      renegotiating: false,
      iceRestarts: 0,
      iceRestartTimer: null,
      chain: Promise.resolve(),
      remoteStream: null,
      audioEl: null,
      sourceNode: null,
      analyserNode: null,
      radioHighpassNode: null,
      radioFilterNode: null,
      pannerNode: null,
      gainNode: null,
      radioActive: Boolean(peerRadioFlags.get(peerId)),
      radioLinked: false,
      level: 0,
      speaking: false,
      sampleHolder: {floatSamples: null, byteSamples: null},
    };

    pc.ontrack = event => {
      if (peer.disposed) return;
      const stream = event?.streams?.[0]
        || (event?.track && typeof globalThis.MediaStream === 'function' ? new globalThis.MediaStream([event.track]) : null);
      if (stream) attachRemoteStream(peer, stream);
    };
    pc.onconnectionstatechange = () => {
      if (!peer.disposed) updatePeerConnectionState(peer);
    };
    pc.oniceconnectionstatechange = () => {
      if (!peer.disposed) updatePeerConnectionState(peer);
    };

    attachLocalTracksToPeer(peer);
    peers.set(peerId, peer);
    return peer;
  }

  function createAndQueueOffer(peer, {iceRestart = false} = {}) {
    peer.initiatedOffer = true;
    peer.makingOffer = true;
    peer.chain = peer.chain.then(async () => {
      if (peer.disposed || !peer.pc || (!iceRestart && peer.answerAccepted)) return;
      try {
        if (pendingMicPromise) {
          try { await pendingMicPromise; } catch {}
          if (peer.disposed || !peer.pc || (!iceRestart && peer.answerAccepted)) return;
        }
        attachLocalTracksToPeer(peer);
        const offer = iceRestart ? await peer.pc.createOffer({iceRestart: true}) : await peer.pc.createOffer();
        if (peer.disposed || !peer.pc) return;
        await peer.pc.setLocalDescription(offer);
        await waitForIceGathering(peer.pc);
        if (peer.disposed || !peer.pc || (!iceRestart && !peer.renegotiating && (peer.answerAccepted || peer.connected))) return;
        const localDesc = peer.pc.localDescription || offer;
        const encoded = encodeVoiceSignal(peer.id, localDesc);
        if (encoded) peer.pendingSignal = encoded;
        else emitError('Voice offer exceeds signal limit');
      } catch (err) {
        if (!peer.disposed) emitError(err);
      } finally {
        peer.makingOffer = false;
      }
    });
  }

  async function setEnabled(nextEnabled) {
    const want = Boolean(nextEnabled);
    if (!want) {
      enabled = false;
      explicitlyDisabled = true;
      receiveOnly = false;
      pttActive = false;
      localRadio = false;
      localLevel = 0;
      localSpeaking = false;
      error = null;
      selfId = 0;
      stopLocalStream();
      closeAllPeers();
      emitStatus('off');
      return false;
    }

    enabled = true;
    explicitlyDisabled = false;
    error = null;
    ensureAudioContext();

    if (!localStream) {
      if (mediaDevices && typeof mediaDevices.getUserMedia === 'function') {
        const request = mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        pendingMicPromise = request.then(() => {}, () => {});
        try {
          const stream = await request;
          if (!enabled) {
            const tracks = stream?.getTracks?.() || stream?.getAudioTracks?.() || [];
            for (const track of tracks) {
              try { track?.stop?.(); } catch {}
            }
            return false;
          }
          localStream = stream;
          micReady = true;
          receiveOnly = false;
          applyTrackGating();
          attachLocalAnalyser();
          for (const peer of peers.values()) {
            const hadTrack = peer.attachedTrack;
            const changed = attachLocalTracksToPeer(peer);
            if ((changed || (!hadTrack && peer.attachedTrack)) && peer.initiator && (peer.answerAccepted || peer.connected)) {
              peer.answerAccepted = false;
              peer.renegotiating = true;
              createAndQueueOffer(peer, {iceRestart: false});
            }
          }
          emitStatus('ready');
        } catch (err) {
          micReady = false;
          receiveOnly = true;
          emitError(err?.message || 'Microphone unavailable');
          emitStatus('receive-only');
        } finally {
          pendingMicPromise = null;
        }
      } else {
        micReady = false;
        receiveOnly = true;
        emitError('Microphone unavailable');
        emitStatus('receive-only');
      }
    } else {
      applyTrackGating();
      emitStatus(micReady ? 'ready' : 'receive-only');
    }

    return true;
  }

  function setMuted(nextMuted) {
    muted = Boolean(nextMuted);
    applyTrackGating();
  }

  function setMode(nextMode) {
    mode = nextMode === 'ptt' ? 'ptt' : 'open';
    if (mode !== 'ptt') pttActive = false;
    applyTrackGating();
  }

  function setPttActive(nextActive) {
    pttActive = Boolean(nextActive);
    applyTrackGating();
  }

  function setVolume(nextVolume) {
    if (!Number.isFinite(nextVolume)) return;
    volume = clamp(nextVolume, minVolume, maxVolume);
  }

  function setMaxDistance(meters) {
    if (!Number.isFinite(meters)) return;
    maxDistance = clamp(meters, minMaxDistance, maxMaxDistance);
  }

  function setLocalRadio(active) {
    localRadio = Boolean(active);
  }

  function setPeerRadio(peerId, active) {
    if (!isPeerId(peerId)) return;
    const on = Boolean(active);
    if (on) peerRadioFlags.set(peerId, true);
    else peerRadioFlags.delete(peerId);
    const peer = peers.get(peerId);
    if (peer) peer.radioActive = on;
  }

  function isPeerRadioLinked(peerId) {
    return Boolean(peers.get(peerId)?.radioLinked);
  }

  function syncPeers(nextSelfId, peerIds) {
    if (!isPeerId(nextSelfId)) {
      selfId = 0;
      closeAllPeers();
      return;
    }
    selfId = nextSelfId;

    const unique = [];
    const seen = new Set();
    if (Array.isArray(peerIds) || peerIds instanceof Set) {
      for (const candidate of peerIds) {
        if (!isPeerId(candidate) || candidate === selfId || seen.has(candidate)) continue;
        seen.add(candidate);
        unique.push(candidate);
      }
    }
    unique.sort((a, b) => a - b);
    const allowed = unique.slice(0, maxRemotePeers);
    const allowedSet = new Set(allowed);

    for (const existingId of [...peers.keys()]) {
      if (!allowedSet.has(existingId)) closePeer(existingId);
    }

    for (const peerId of allowed) {
      const peer = ensurePeer(peerId);
      if (!peer) continue;
      peer.initiator = selfId < peerId;
      if (peer.initiator && !peer.initiatedOffer && !peer.remoteDescSet && !peer.makingOffer) {
        createAndQueueOffer(peer);
      }
    }
  }

  function receiveSignal(fromId, encoded) {
    if (explicitlyDisabled) return false;
    if (!isPeerId(selfId) || !isPeerId(fromId) || fromId === selfId) return false;
    const decoded = decodeVoiceSignal(encoded);
    if (!decoded || decoded.target !== selfId) return false;

    const {description} = decoded;
    let peer = peers.get(fromId);
    if (!peer) {
      if (peers.size >= maxRemotePeers) return false;
      peer = ensurePeer(fromId);
      if (!peer) return false;
    }

    if (description.type === 'offer') {
      // Deterministic glare-free rule: only higher numeric id accepts offers.
      if (selfId < fromId) return false;
      if (peer.lastRemoteOfferSdp === description.sdp) return true;
      peer.lastRemoteOfferSdp = description.sdp;
      peer.chain = peer.chain.then(async () => {
        if (peer.disposed || !peer.pc) return;
        try {
          if (pendingMicPromise) {
            try { await pendingMicPromise; } catch {}
            if (peer.disposed || !peer.pc) return;
          }
          attachLocalTracksToPeer(peer);
          await peer.pc.setRemoteDescription(description);
          peer.remoteDescSet = true;
          const answer = await peer.pc.createAnswer();
          if (peer.disposed || !peer.pc) return;
          await peer.pc.setLocalDescription(answer);
          await waitForIceGathering(peer.pc);
          if (peer.disposed || !peer.pc) return;
          if (peer.connected) peer.renegotiating = true;
          const localDesc = peer.pc.localDescription || answer;
          const encodedAnswer = encodeVoiceSignal(fromId, localDesc);
          if (encodedAnswer) peer.pendingSignal = encodedAnswer;
          else emitError('Voice answer exceeds signal limit');
        } catch (err) {
          if (!peer.disposed) {
            peer.lastRemoteOfferSdp = null;
            emitError(err);
          }
        }
      });
      return true;
    }

    // answer
    if (selfId > fromId) return false;
    if (peer.answerAccepted || peer.lastRemoteAnswerSdp === description.sdp) {
      peer.pendingSignal = null;
      return true;
    }
    peer.lastRemoteAnswerSdp = description.sdp;
    peer.pendingSignal = null;
    peer.chain = peer.chain.then(async () => {
      if (peer.disposed || !peer.pc) return;
      try {
        await peer.pc.setRemoteDescription(description);
        peer.remoteDescSet = true;
        peer.answerAccepted = true;
        peer.renegotiating = false;
        peer.pendingSignal = null;
      } catch (err) {
        if (!peer.disposed) {
          peer.lastRemoteAnswerSdp = null;
          emitError(err);
        }
      }
    });
    return true;
  }

  function peekSignal(time = now()) {
    const current = Number.isFinite(time) ? time : now();
    if (current - lastSignalAt < signalIntervalMs) return null;

    const pending = [];
    for (const peer of peers.values()) {
      if (peer.pendingSignal && (!peer.connected || peer.renegotiating) && !peer.answerAccepted) {
        pending.push(peer);
      }
    }
    if (!pending.length) return null;

    const index = rrIndex % pending.length;
    return pending[index].pendingSignal;
  }

  function markSignalSent(time = now()) {
    const current = Number.isFinite(time) ? time : now();
    const pending = [];
    for (const peer of peers.values()) {
      if (peer.pendingSignal && (!peer.connected || peer.renegotiating) && !peer.answerAccepted) {
        pending.push(peer);
      }
    }
    if (pending.length) {
      const sentPeer = pending[rrIndex % pending.length];
      if (!sentPeer.initiator && sentPeer.renegotiating && sentPeer.connected) {
        sentPeer.renegotiating = false;
        sentPeer.pendingSignal = null;
      }
    }
    rrIndex = (rrIndex + 1) % maxRemotePeers;
    lastSignalAt = current;
  }

  function nextSignal(time = now()) {
    const chosen = peekSignal(time);
    if (!chosen) return null;
    markSignalSent(time);
    return chosen;
  }

  function updateSpatial(listenerPose, peerPoses, dt = 0.016) {
    const lx = Number.isFinite(listenerPose?.x) ? listenerPose.x : 0;
    const ly = Number.isFinite(listenerPose?.y) ? listenerPose.y : 0;
    const lz = Number.isFinite(listenerPose?.z) ? listenerPose.z : 0;
    const yaw = Number.isFinite(listenerPose?.yaw) ? listenerPose.yaw : 0;
    const quaternion = listenerPose?.quaternion ?? null;

    if (audioContext?.listener) {
      setListenerTransform(audioContext.listener, lx, ly, lz, yaw, audioContext, quaternion);
    }

    if (isLocalTransmitActive() && localAnalyser) {
      const rms = measureAnalyserRms(localAnalyser, localSampleHolder);
      localLevel = smoothLevel(localLevel, rms, dt);
      localSpeaking = nextSpeaking(localSpeaking, localLevel);
    } else {
      localLevel = 0;
      localSpeaking = false;
    }

    for (const peer of peers.values()) {
      const pose = resolvePeerPose(peerPoses, peer.id);
      const hasPose = pose && Number.isFinite(pose.x) && Number.isFinite(pose.y) && Number.isFinite(pose.z);
      const remoteRadio = Boolean(peer.radioActive || peerRadioFlags.get(peer.id));
      const viaRadio = Boolean(remoteRadio && (localRadio || !hasPose || Math.hypot(pose.x - lx, pose.y - ly, pose.z - lz) > defaultRefDistance));
      if (peer.radioLinked !== viaRadio) {
        peer.radioLinked = viaRadio;
        if (peer.radioHighpassNode) {
          peer.radioHighpassNode.type = viaRadio ? 'highpass' : 'allpass';
          setAudioParam(peer.radioHighpassNode.frequency, 360, audioContext);
          setAudioParam(peer.radioHighpassNode.Q, 0.7, audioContext);
        }
        if (peer.radioFilterNode) {
          peer.radioFilterNode.type = viaRadio ? 'bandpass' : 'allpass';
          setAudioParam(peer.radioFilterNode.frequency, 1300, audioContext);
          setAudioParam(peer.radioFilterNode.Q, 1.4, audioContext);
        }
      }
      if (viaRadio) {
        if (hasPose) setPannerPosition(peer.pannerNode, pose.x, pose.y, pose.z, audioContext);
        setAudioParam(peer.gainNode?.gain, volume, audioContext);
      } else if (hasPose) {
        setPannerPosition(peer.pannerNode, pose.x, pose.y, pose.z, audioContext);
        const dist = Math.hypot(pose.x - lx, pose.y - ly, pose.z - lz);
        const targetGain = proximityGain(dist, defaultRefDistance, maxDistance) * volume;
        setAudioParam(peer.gainNode?.gain, targetGain, audioContext);
      } else {
        setAudioParam(peer.gainNode?.gain, 0, audioContext);
      }

      if (peer.analyserNode) {
        const rms = measureAnalyserRms(peer.analyserNode, peer.sampleHolder);
        peer.level = smoothLevel(peer.level, rms, dt);
        peer.speaking = nextSpeaking(peer.speaking, peer.level);
      } else {
        peer.level = 0;
        peer.speaking = false;
      }
    }
  }

  function getLocalLevel() {
    return localLevel;
  }

  function getPeerLevel(id) {
    return peers.get(id)?.level ?? 0;
  }

  function isPeerSpeaking(id) {
    return Boolean(peers.get(id)?.speaking);
  }

  function dispose() {
    enabled = false;
    muted = false;
    micReady = false;
    receiveOnly = false;
    pttActive = false;
    localRadio = false;
    localLevel = 0;
    localSpeaking = false;
    error = null;
    selfId = 0;
    peerRadioFlags.clear();
    stopLocalStream();
    closeAllPeers();
    if (audioContext && ownsAudioContext) {
      try { audioContext.close?.()?.catch?.(() => {}); } catch {}
    }
    audioContext = null;
    ownsAudioContext = false;
  }

  return {
    setEnabled,
    setMuted,
    setMode,
    setPttActive,
    setVolume,
    setMaxDistance,
    setLocalRadio,
    setPeerRadio,
    isPeerRadioLinked,
    getState,
    syncPeers,
    receiveSignal,
    peekSignal,
    markSignalSent,
    nextSignal,
    updateSpatial,
    getLocalLevel,
    getPeerLevel,
    isPeerSpeaking,
    dispose,
  };
}
