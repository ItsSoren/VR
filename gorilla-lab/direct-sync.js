export const directSyncPrefix = 'ds:';
export const maxDirectSignalLength = 4096;

const signalPattern = /^ds:(\d{7}):([oa]):([A-Za-z0-9+/=]+)$/;
export const defaultIceServers = [{urls: 'stun:stun.l.google.com:19302'}];
const iceGatherTimeoutMs = 2000;
const iceWatchdogMs = 12000;
const signalIntervalMs = 220;
const retryBaseDelayMs = 2500;
const maxRetryDelayMs = 30000;
const maxRetries = 6;
const pingIntervalMs = 500;
const maxBufferedBytes = 16384;
const maxReliableBufferedBytes = 65536;
const maxRttSamples = 24;
const rttWindowMs = 8000;

export const poseChannelLabel = 'gorilla-pose';
export const reliableChannelLabel = 'gorilla-reliable';
const legacyChannelLabel = 'gorilla-sync';

const isPeerId = id => Number.isInteger(id) && id >= 1e6 && id < 1e7;

const sdpSessionKeep = /^(?:v=|o=|s=|t=|a=msid-semantic:|a=ice-ufrag:|a=ice-pwd:|a=ice-options:|a=fingerprint:|a=setup:|a=group:BUNDLE\b)/i;
const sdpAppKeep = /^(?:c=|a=ice-ufrag:|a=ice-pwd:|a=ice-options:|a=fingerprint:|a=setup:|a=mid:|a=sctp-port:|a=sctpmap:|a=max-message-size:|a=end-of-candidates)/i;

export function compactDirectSyncSdp(sdp, {aggressive = false} = {}) {
  if (typeof sdp !== 'string' || !sdp.length) return '';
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
  const appSections = media.filter(sec => sec.header.startsWith('m=application'));
  if (!appSections.length) return sdp;

  const out = [];
  for (const line of session) {
    if (sdpSessionKeep.test(line)) {
      if (aggressive && /^a=msid-semantic:/i.test(line)) continue;
      out.push(line);
    }
  }
  for (const sec of appSections) {
    out.push(sec.header);
    const candidates = [];
    for (const line of sec.lines) {
      if (sdpAppKeep.test(line)) {
        out.push(line);
      } else if (/^a=candidate:/i.test(line)) {
        if (!/\btyp\s+(host|srflx|relay)\b/i.test(line)) continue;
        if (aggressive && /\btcp\b/i.test(line)) continue;
        candidates.push(line);
      }
    }
    if (aggressive && candidates.length > 4) {
      const relay = candidates.filter(l => /\btyp\s+relay\b/i.test(l));
      const srflx = candidates.filter(l => /\btyp\s+srflx\b/i.test(l));
      const host = candidates.filter(l => /\btyp\s+host\b/i.test(l) && /\s(?:\d{1,3}\.){3}\d{1,3}\s/.test(l));
      const picked = [...relay.slice(0, 1), ...srflx.slice(0, 2), ...host.slice(0, 2)];
      out.push(...(picked.length ? picked.slice(0, 4) : candidates.slice(0, 4)));
    } else {
      out.push(...candidates);
    }
  }
  return out.join('\r\n') + '\r\n';
}

export function encodeDirectSyncSignal(target, description) {
  if (!isPeerId(target) || !description?.sdp || (description.type !== 'offer' && description.type !== 'answer')) {
    return null;
  }
  const kind = description.type === 'offer' ? 'o' : 'a';
  const tryEncode = sdp => {
    try {
      const encoded = `${directSyncPrefix}${target}:${kind}:${btoa(sdp)}`;
      return encoded.length <= maxDirectSignalLength ? encoded : null;
    } catch {
      return null;
    }
  };
  return tryEncode(description.sdp)
    ?? tryEncode(compactDirectSyncSdp(description.sdp, {aggressive: false}))
    ?? tryEncode(compactDirectSyncSdp(description.sdp, {aggressive: true}));
}

export function decodeDirectSyncSignal(value) {
  if (typeof value !== 'string' || value.length > maxDirectSignalLength || !value.startsWith(directSyncPrefix)) {
    return null;
  }
  const match = signalPattern.exec(value);
  if (!match) return null;
  try {
    return {
      target: Number(match[1]),
      description: {
        type: match[2] === 'o' ? 'offer' : 'answer',
        sdp: atob(match[3]),
      },
    };
  } catch {
    return null;
  }
}

export function createDirectSync({
  onPacket = () => {},
  onVoiceSignal = () => {},
  onStateChange = () => {},
  RTCPeerConnectionImpl = globalThis.RTCPeerConnection,
  iceServers = defaultIceServers,
  now = () => performance.now(),
} = {}) {
  const peers = new Map();
  let localId = 0;
  let lastSignalAt = -Infinity;
  let signalSlot = 0;
  let pingSeq = 0;
  let disposed = false;

  function computeP95(samples, tNow) {
    const valid = samples.filter(s => tNow - s.at < rttWindowMs).map(s => s.ms).sort((a, b) => a - b);
    if (!valid.length) return null;
    return Math.round(valid[Math.ceil(valid.length * 0.95) - 1]);
  }

  function clearTimers(entry) {
    if (entry.iceTimer) {
      clearTimeout(entry.iceTimer);
      entry.iceTimer = null;
    }
    if (entry.watchdogTimer) {
      clearTimeout(entry.watchdogTimer);
      entry.watchdogTimer = null;
    }
  }

  function detachChannel(ch) {
    if (!ch) return;
    ch.onopen = ch.onclose = ch.onerror = ch.onmessage = null;
    try { ch.close(); } catch {}
  }

  function isEntryOpen(entry) {
    return Boolean(entry?.poseOpen || entry?.reliableOpen);
  }

  function closePeer(peerId, allowRetry = false) {
    const entry = peers.get(peerId);
    if (!entry) return;
    clearTimers(entry);
    entry.signal = null;
    const poseCh = entry.poseChannel;
    const reliableCh = entry.reliableChannel;
    const pc = entry.pc;
    entry.poseChannel = null;
    entry.reliableChannel = null;
    entry.pc = null;
    entry.poseOpen = false;
    entry.reliableOpen = false;
    entry.open = false;
    detachChannel(poseCh);
    detachChannel(reliableCh);
    if (pc) {
      pc.onicecandidate = pc.onicegatheringstatechange = pc.onconnectionstatechange = pc.oniceconnectionstatechange = pc.ondatachannel = null;
      try { pc.close(); } catch {}
    }
    if (allowRetry && !disposed) {
      entry.retries = Math.min(entry.retries + 1, maxRetries + 1);
      if (entry.retries <= maxRetries) {
        const delay = Math.min(maxRetryDelayMs, retryBaseDelayMs * (2 ** (entry.retries - 1)));
        entry.retryAt = now() + delay;
      } else {
        entry.retryAt = Infinity;
      }
      entry.published = false;
      entry.lastOffer = '';
      entry.lastAnswer = '';
      entry.pendingPings.clear();
      onStateChange(peerId, 'closed');
    } else {
      peers.delete(peerId);
    }
  }

  function ensureEntry(peerId) {
    let entry = peers.get(peerId);
    if (!entry) {
      entry = {
        peerId,
        pc: null,
        poseChannel: null,
        reliableChannel: null,
        poseOpen: false,
        reliableOpen: false,
        open: false,
        signal: null,
        published: false,
        iceTimer: null,
        watchdogTimer: null,
        retryAt: 0,
        retries: 0,
        lastOffer: '',
        lastAnswer: '',
        lastPingAt: -Infinity,
        pendingPings: new Map(),
        rttSamples: [],
      };
      peers.set(peerId, entry);
    }
    return entry;
  }

  function armWatchdog(entry) {
    if (entry.watchdogTimer) clearTimeout(entry.watchdogTimer);
    entry.watchdogTimer = setTimeout(() => {
      entry.watchdogTimer = null;
      if (!disposed && entry.pc && !isEntryOpen(entry)) {
        closePeer(entry.peerId, true);
      }
    }, iceWatchdogMs);
    entry.watchdogTimer?.unref?.();
  }

  function publish(entry) {
    if (disposed || entry.published || !entry.pc?.localDescription) return;
    entry.published = true;
    if (entry.iceTimer) {
      clearTimeout(entry.iceTimer);
      entry.iceTimer = null;
    }
    const encoded = encodeDirectSyncSignal(entry.peerId, entry.pc.localDescription);
    if (encoded) entry.signal = encoded;
    else closePeer(entry.peerId, true);
  }

  function sendPing(entry, tNow) {
    const ch = entry.poseOpen ? entry.poseChannel : null;
    if (!ch || ch.readyState !== 'open') return;
    if (tNow - entry.lastPingAt < pingIntervalMs) return;
    entry.lastPingAt = tNow;
    const seq = ++pingSeq;
    entry.pendingPings.set(seq, tNow);
    if (entry.pendingPings.size > 16) {
      entry.pendingPings.delete(entry.pendingPings.keys().next().value);
    }
    try { ch.send(`p:${seq}`); } catch {}
  }

  function handleMessage(entry, ch, event, isReliable) {
    if (disposed || typeof event?.data !== 'string') return;
    const msg = event.data;
    if (msg.startsWith('d:')) {
      onPacket(entry.peerId, msg.slice(2), now(), {reliable: isReliable});
    } else if (msg.startsWith('v:')) {
      onVoiceSignal(entry.peerId, msg.slice(2));
    } else if (msg.startsWith('p:')) {
      if (ch.readyState === 'open') {
        try { ch.send(`q:${msg.slice(2)}`); } catch {}
      }
    } else if (msg.startsWith('q:')) {
      const seq = Number(msg.slice(2));
      const sentAt = entry.pendingPings.get(seq);
      if (sentAt !== undefined) {
        entry.pendingPings.delete(seq);
        const tNow = now();
        const ms = Math.max(0, tNow - sentAt);
        if (ms < 5000) {
          entry.rttSamples.push({at: tNow, ms});
          if (entry.rttSamples.length > maxRttSamples) entry.rttSamples.shift();
        }
      }
    }
  }

  function onChannelOpened(entry) {
    const wasOpen = entry.open;
    entry.open = isEntryOpen(entry);
    if (entry.open) {
      entry.retries = 0;
      entry.signal = null;
      if (entry.watchdogTimer) {
        clearTimeout(entry.watchdogTimer);
        entry.watchdogTimer = null;
      }
      if (!wasOpen) {
        entry.lastPingAt = -Infinity;
        onStateChange(entry.peerId, 'open');
      }
      if (entry.poseOpen) sendPing(entry, now());
    }
  }

  function attachChannel(entry, channel, kind) {
    const isReliable = kind === 'reliable';
    if (isReliable) {
      if (entry.reliableChannel === channel) return;
      entry.reliableChannel = channel;
    } else {
      if (entry.poseChannel === channel) return;
      entry.poseChannel = channel;
    }
    channel.onopen = () => {
      if (disposed) return;
      if (isReliable && entry.reliableChannel !== channel) return;
      if (!isReliable && entry.poseChannel !== channel) return;
      if (isReliable) entry.reliableOpen = true;
      else entry.poseOpen = true;
      onChannelOpened(entry);
    };
    channel.onclose = () => {
      if (isReliable && entry.reliableChannel === channel) {
        entry.reliableOpen = false;
        entry.open = isEntryOpen(entry);
        if (!entry.open) closePeer(entry.peerId, true);
      } else if (!isReliable && entry.poseChannel === channel) {
        entry.poseOpen = false;
        entry.open = isEntryOpen(entry);
        if (!entry.open) closePeer(entry.peerId, true);
      }
    };
    channel.onerror = () => {
      if ((isReliable && entry.reliableChannel === channel) || (!isReliable && entry.poseChannel === channel)) {
        closePeer(entry.peerId, true);
      }
    };
    channel.onmessage = event => handleMessage(entry, channel, event, isReliable);
  }

  function createConnection(entry) {
    if (disposed || typeof RTCPeerConnectionImpl !== 'function') return null;
    let pc;
    try {
      pc = new RTCPeerConnectionImpl({iceServers});
    } catch {
      entry.retryAt = now() + retryBaseDelayMs;
      return null;
    }
    entry.pc = pc;
    entry.published = false;
    entry.signal = null;
    armWatchdog(entry);
    pc.onicecandidate = ({candidate}) => {
      if (entry.pc !== pc) return;
      if (candidate === null) {
        publish(entry);
      }
    };
    pc.onicegatheringstatechange = () => {
      if (entry.pc === pc && pc.iceGatheringState === 'complete') publish(entry);
    };
    const handleState = () => {
      if (entry.pc !== pc) return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed' ||
          pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'closed') {
        closePeer(entry.peerId, true);
      }
    };
    pc.onconnectionstatechange = handleState;
    pc.oniceconnectionstatechange = handleState;
    pc.ondatachannel = event => {
      if (entry.pc !== pc || !event?.channel) return;
      const label = event.channel.label;
      if (label === poseChannelLabel || label === legacyChannelLabel) {
        attachChannel(entry, event.channel, 'pose');
      } else if (label === reliableChannelLabel) {
        attachChannel(entry, event.channel, 'reliable');
      }
    };
    return pc;
  }

  async function startOffer(entry) {
    const pc = createConnection(entry);
    if (!pc) return;
    try {
      const poseCh = pc.createDataChannel(poseChannelLabel, {ordered: false, maxRetransmits: 0});
      attachChannel(entry, poseCh, 'pose');
      const reliableCh = pc.createDataChannel(reliableChannelLabel, {ordered: true});
      attachChannel(entry, reliableCh, 'reliable');
      const offer = await pc.createOffer();
      if (disposed || entry.pc !== pc) return;
      await pc.setLocalDescription(offer);
      if (disposed || entry.pc !== pc) return;
      if (pc.iceGatheringState === 'complete') publish(entry);
      else {
        entry.iceTimer = setTimeout(() => publish(entry), iceGatherTimeoutMs);
        entry.iceTimer?.unref?.();
      }
    } catch {
      if (entry.pc === pc) closePeer(entry.peerId, true);
    }
  }

  async function acceptOffer(entry, description) {
    if (entry.lastOffer === description.sdp && entry.pc) return;
    if (entry.pc) closePeer(entry.peerId, true);
    entry.retryAt = 0;
    const pc = createConnection(entry);
    if (!pc) return;
    entry.lastOffer = description.sdp;
    try {
      await pc.setRemoteDescription(description);
      if (disposed || entry.pc !== pc) return;
      const answer = await pc.createAnswer();
      if (disposed || entry.pc !== pc) return;
      await pc.setLocalDescription(answer);
      if (disposed || entry.pc !== pc) return;
      if (pc.iceGatheringState === 'complete') publish(entry);
      else {
        entry.iceTimer = setTimeout(() => publish(entry), iceGatherTimeoutMs);
        entry.iceTimer?.unref?.();
      }
    } catch {
      if (entry.pc === pc) closePeer(entry.peerId, true);
    }
  }

  function syncPeers(nextLocalId, peerIds) {
    if (disposed || typeof RTCPeerConnectionImpl !== 'function') return;
    if (!isPeerId(nextLocalId)) {
      localId = 0;
      for (const peerId of [...peers.keys()]) closePeer(peerId, false);
      return;
    }
    if (localId !== nextLocalId) {
      for (const peerId of [...peers.keys()]) closePeer(peerId, false);
      localId = nextLocalId;
    }
    const active = new Set();
    const tNow = now();
    for (const peerId of peerIds ?? []) {
      if (!isPeerId(peerId) || peerId === localId) continue;
      active.add(peerId);
      const entry = ensureEntry(peerId);
      if (entry.open) {
        sendPing(entry, tNow);
        continue;
      }
      if (!entry.pc && tNow >= entry.retryAt && localId < peerId) {
        startOffer(entry);
      }
    }
    for (const peerId of [...peers.keys()]) {
      if (!active.has(peerId)) closePeer(peerId, false);
    }
  }

  function receiveSignal(fromId, rawSource) {
    if (disposed || !isPeerId(localId) || !isPeerId(fromId) || fromId === localId) return false;
    const signal = decodeDirectSyncSignal(rawSource);
    if (!signal || signal.target !== localId) return false;
    const entry = ensureEntry(fromId);
    const {description} = signal;
    if (description.type === 'offer') {
      acceptOffer(entry, description);
      return true;
    }
    if (description.type === 'answer') {
      if (!entry.pc || entry.open || entry.lastAnswer === description.sdp) return false;
      entry.lastAnswer = description.sdp;
      entry.signal = null;
      entry.pc.setRemoteDescription(description).catch(() => {
        if (entry.pc) closePeer(fromId, true);
      });
      return true;
    }
    return false;
  }

  function peekSignal(nowMs = now()) {
    if (disposed || nowMs - lastSignalAt < signalIntervalMs) return null;
    const pending = [];
    for (const entry of peers.values()) {
      if (!entry.open && entry.signal) pending.push(entry.signal);
    }
    if (!pending.length) return null;
    return pending[signalSlot % pending.length];
  }

  function markSignalSent(nowMs = now()) {
    lastSignalAt = nowMs;
    signalSlot++;
  }

  function nextSignal(nowMs = now()) {
    const chosen = peekSignal(nowMs);
    if (!chosen) return null;
    markSignalSent(nowMs);
    return chosen;
  }

  function broadcast(payload, {reliable = false} = {}) {
    if (disposed || typeof payload !== 'string') return 0;
    const frame = `d:${payload}`;
    let sent = 0;
    for (const entry of peers.values()) {
      if (!entry.open) continue;
      let ch = null;
      let limit = maxBufferedBytes;
      if (reliable) {
        if (entry.reliableOpen && entry.reliableChannel?.readyState === 'open') {
          ch = entry.reliableChannel;
          limit = maxReliableBufferedBytes;
        } else if (entry.poseOpen && entry.poseChannel?.readyState === 'open') {
          ch = entry.poseChannel;
        }
      } else {
        if (entry.poseOpen && entry.poseChannel?.readyState === 'open') {
          ch = entry.poseChannel;
        } else if (entry.reliableOpen && entry.reliableChannel?.readyState === 'open') {
          ch = entry.reliableChannel;
          limit = maxReliableBufferedBytes;
        }
      }
      if (!ch || (ch.bufferedAmount ?? 0) >= limit) continue;
      try {
        ch.send(frame);
        sent++;
      } catch {
        closePeer(entry.peerId, true);
      }
    }
    return sent;
  }

  function hasPeer(peerId) {
    return Boolean(peers.get(peerId)?.open);
  }

  function openCount() {
    let count = 0;
    for (const entry of peers.values()) if (entry.open) count++;
    return count;
  }

  function allDirect(peerIds) {
    let total = 0;
    for (const peerId of peerIds ?? []) {
      if (!isPeerId(peerId) || peerId === localId) continue;
      total++;
      if (!peers.get(peerId)?.open) return false;
    }
    return total > 0;
  }

  function peerRtt(peerId, tNow = now()) {
    const entry = peers.get(peerId);
    if (!entry) return null;
    return computeP95(entry.rttSamples, tNow);
  }

  function dispose() {
    disposed = true;
    for (const peerId of [...peers.keys()]) closePeer(peerId, false);
    localId = 0;
  }

  function sendVoiceSignal(targetPeerId, vcSignal) {
    if (disposed || typeof vcSignal !== 'string' || !vcSignal.length) return false;
    const entry = peers.get(targetPeerId);
    const ch = entry?.reliableOpen && entry.reliableChannel?.readyState === 'open' ? entry.reliableChannel : null;
    if (!ch || (ch.bufferedAmount ?? 0) >= maxReliableBufferedBytes) return false;
    try {
      ch.send(`v:${vcSignal}`);
      return true;
    } catch {
      return false;
    }
  }

  return {
    syncPeers,
    receiveSignal,
    peekSignal,
    markSignalSent,
    nextSignal,
    broadcast,
    sendVoiceSignal,
    hasPeer,
    openCount,
    allDirect,
    peerRtt,
    dispose,
    get size() { return peers.size; },
  };
}
