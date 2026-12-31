// Pure-JS audio DSP & compact WAV encoder (zero DOM deps, shared by Audio Studio & unit tests).

export const audioEffectPresets = {
  raw: {
    label: 'Brut',
    speed: 1, fadeIn: 0, fadeOut: 0, normalize: true, reverse: false,
    lowCutHz: 0, highCutHz: 0, drive: 0, bitcrush: 16,
    echoDelay: 0, echoFeedback: 0, echoMix: 0,
    compThresholdDb: 0, compRatio: 1,
  },
  entity: {
    label: 'Voix entité',
    speed: 0.72, fadeIn: 0.04, fadeOut: 0.25, normalize: true, reverse: false,
    lowCutHz: 75, highCutHz: 2800, drive: 0.35, bitcrush: 10,
    echoDelay: 0.19, echoFeedback: 0.42, echoMix: 0.34,
    compThresholdDb: -18, compRatio: 5,
  },
  ambient: {
    label: 'Ambiance sourde',
    speed: 0.85, fadeIn: 0.35, fadeOut: 0.45, normalize: true, reverse: false,
    lowCutHz: 40, highCutHz: 1800, drive: 0.08, bitcrush: 16,
    echoDelay: 0.38, echoFeedback: 0.5, echoMix: 0.38,
    compThresholdDb: -16, compRatio: 3,
  },
  radio: {
    label: 'Radio / horreur',
    speed: 1, fadeIn: 0.02, fadeOut: 0.08, normalize: true, reverse: false,
    lowCutHz: 320, highCutHz: 2100, drive: 0.55, bitcrush: 6,
    echoDelay: 0.09, echoFeedback: 0.3, echoMix: 0.22,
    compThresholdDb: -20, compRatio: 6,
  },
  impact: {
    label: 'Impact sec',
    speed: 1.05, fadeIn: 0.005, fadeOut: 0.08, normalize: true, reverse: false,
    lowCutHz: 50, highCutHz: 4800, drive: 0.22, bitcrush: 12,
    echoDelay: 0, echoFeedback: 0, echoMix: 0,
    compThresholdDb: -12, compRatio: 4,
  },
};

export function clamp(v, min, max) {
  return Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : min;
}

export function downmixToMono(channels) {
  if (!channels?.length) return new Float32Array(0);
  if (channels.length === 1) return Float32Array.from(channels[0]);
  const length = channels[0].length;
  const out = new Float32Array(length);
  const inv = 1 / channels.length;
  for (let i = 0; i < length; i++) {
    let sum = 0;
    for (let c = 0; c < channels.length; c++) sum += channels[c][i] || 0;
    out[i] = sum * inv;
  }
  return out;
}

export function resampleChannel(input, inputRate, targetRate, speed = 1) {
  const safeRate = Math.max(1000, Number(inputRate) || 22050);
  const outRate = Math.max(4000, Math.min(48000, Number(targetRate) || safeRate));
  const rateScale = clamp(Number(speed) || 1, 0.35, 3);
  if (!input.length) return new Float32Array(0);
  const outLength = Math.max(1, Math.round((input.length / rateScale) * (outRate / safeRate)));
  const out = new Float32Array(outLength);
  const ratio = (input.length - 1) / Math.max(1, outLength - 1);
  // Anti-alias simple box average when strongly downsampling.
  const step = Math.max(1, Math.floor(ratio));
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    if (step > 1) {
      const start = Math.floor(pos);
      const end = Math.min(input.length, start + step);
      let sum = 0;
      for (let j = start; j < end; j++) sum += input[j];
      out[i] = end > start ? sum / (end - start) : input[start] || 0;
    } else {
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const a = input[idx] || 0;
      const b = input[Math.min(input.length - 1, idx + 1)] || a;
      out[i] = a + (b - a) * frac;
    }
  }
  return out;
}

export function trimSamples(samples, startRatio = 0, endRatio = 1) {
  if (!samples.length) return new Float32Array(0);
  const s = clamp(startRatio, 0, 1);
  const e = clamp(endRatio, 0, 1);
  const start = Math.floor(Math.min(s, e) * samples.length);
  const end = Math.max(start + 1, Math.ceil(Math.max(s, e) * samples.length));
  return Float32Array.from(samples.subarray(start, Math.min(samples.length, end)));
}

export function cutSamples(samples, startRatio = 0, endRatio = 1) {
  if (!samples.length) return new Float32Array(0);
  const s = Math.floor(clamp(Math.min(startRatio, endRatio), 0, 1) * samples.length);
  const e = Math.ceil(clamp(Math.max(startRatio, endRatio), 0, 1) * samples.length);
  if (s === 0 && e >= samples.length) return new Float32Array(0);
  const out = new Float32Array(samples.length - (e - s));
  out.set(samples.subarray(0, s), 0);
  out.set(samples.subarray(e), s);
  return out;
}

export function reverseSamples(samples) {
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = samples[samples.length - 1 - i];
  return out;
}

export function applyFades(samples, sampleRate, fadeInSec = 0, fadeOutSec = 0) {
  const out = Float32Array.from(samples);
  const len = out.length;
  const inCount = Math.min(len, Math.max(0, Math.round(fadeInSec * sampleRate)));
  const outCount = Math.min(len, Math.max(0, Math.round(fadeOutSec * sampleRate)));
  for (let i = 0; i < inCount; i++) {
    const t = i / Math.max(1, inCount);
    out[i] *= t * t * (3 - 2 * t);
  }
  for (let i = 0; i < outCount; i++) {
    const t = i / Math.max(1, outCount);
    out[len - 1 - i] *= t * t * (3 - 2 * t);
  }
  return out;
}

export function applyLowHighFilter(samples, sampleRate, lowCutHz = 0, highCutHz = 0) {
  const out = Float32Array.from(samples);
  const sr = Math.max(4000, sampleRate);
  if (lowCutHz > 5 && lowCutHz < sr * 0.48) {
    const rc = 1 / (2 * Math.PI * lowCutHz);
    const dt = 1 / sr;
    const alpha = rc / (rc + dt);
    let prevIn = 0;
    let prevOut = 0;
    for (let i = 0; i < out.length; i++) {
      const x = out[i];
      prevOut = alpha * (prevOut + x - prevIn);
      prevIn = x;
      out[i] = prevOut;
    }
  }
  if (highCutHz > 20 && highCutHz < sr * 0.48) {
    const rc = 1 / (2 * Math.PI * highCutHz);
    const dt = 1 / sr;
    const alpha = dt / (rc + dt);
    let y = 0;
    for (let i = 0; i < out.length; i++) {
      y += alpha * (out[i] - y);
      out[i] = y;
    }
  }
  return out;
}

export function applySoftClip(samples, drive = 0) {
  const d = clamp(drive, 0, 1);
  if (d <= 0.001) return Float32Array.from(samples);
  const gain = 1 + d * 7;
  const norm = Math.tanh(gain);
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    out[i] = Math.tanh(samples[i] * gain) / norm;
  }
  return out;
}

export function applyBitcrush(samples, bits = 16) {
  const b = Math.round(clamp(bits, 3, 16));
  if (b >= 16) return Float32Array.from(samples);
  const steps = Math.pow(2, b - 1);
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    out[i] = Math.round(clamp(samples[i], -1, 1) * steps) / steps;
  }
  return out;
}

export function applyDelayEcho(samples, sampleRate, delaySec = 0, feedback = 0.35, mix = 0.3) {
  const m = clamp(mix, 0, 0.95);
  const delaySamples = Math.round(clamp(delaySec, 0, 2) * sampleRate);
  if (delaySamples <= 1 || m <= 0.001) return Float32Array.from(samples);
  const fb = clamp(feedback, 0, 0.85);
  // Allow a short tail so echoes do not get abruptly chopped.
  const tail = Math.min(sampleRate * 1.5, Math.round(delaySamples * (fb > 0.05 ? 2.5 : 1)));
  const out = new Float32Array(samples.length + tail);
  const wet = new Float32Array(out.length);
  for (let i = 0; i < out.length; i++) {
    const dry = i < samples.length ? samples[i] : 0;
    const delayed = i >= delaySamples ? wet[i - delaySamples] : 0;
    wet[i] = dry + delayed * fb;
    out[i] = dry * (1 - m * 0.5) + delayed * m;
  }
  return out;
}

export function applyCompressor(samples, sampleRate, thresholdDb = -18, ratio = 4) {
  const r = clamp(ratio, 1, 16);
  if (r <= 1.05 || thresholdDb >= 0) return Float32Array.from(samples);
  const threshold = Math.pow(10, clamp(thresholdDb, -48, 0) / 20);
  const attack = Math.exp(-1 / Math.max(1, sampleRate * 0.006));
  const release = Math.exp(-1 / Math.max(1, sampleRate * 0.09));
  let env = 0;
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(samples[i]);
    env = abs > env ? attack * env + (1 - attack) * abs : release * env + (1 - release) * abs;
    let gain = 1;
    if (env > threshold) {
      const target = threshold + (env - threshold) / r;
      gain = target / Math.max(1e-6, env);
    }
    out[i] = clamp(samples[i] * gain, -1, 1);
  }
  return out;
}

export function normalizeSamples(samples, targetPeak = 0.92) {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
  if (peak < 1e-5) return Float32Array.from(samples);
  const scale = clamp(targetPeak, 0.05, 1) / peak;
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = clamp(samples[i] * scale, -1, 1);
  return out;
}

export function processAudioPipeline(channels, inputRate, options = {}) {
  const opts = { ...audioEffectPresets.raw, ...options };
  const targetRate = clamp(Number(opts.targetRate) || inputRate || 16000, 6000, 44100);
  const mono = Boolean(opts.mono ?? true);
  const sourceList = mono ? [downmixToMono(channels)] : (channels?.length ? channels : [new Float32Array(0)]);
  const processed = sourceList.map(ch => {
    let buf = resampleChannel(ch, inputRate, targetRate, opts.speed ?? 1);
    if (opts.reverse) buf = reverseSamples(buf);
    buf = applyLowHighFilter(buf, targetRate, opts.lowCutHz ?? 0, opts.highCutHz ?? 0);
    buf = applySoftClip(buf, opts.drive ?? 0);
    buf = applyBitcrush(buf, opts.bitcrush ?? 16);
    buf = applyDelayEcho(buf, targetRate, opts.echoDelay ?? 0, opts.echoFeedback ?? 0, opts.echoMix ?? 0);
    buf = applyCompressor(buf, targetRate, opts.compThresholdDb ?? 0, opts.compRatio ?? 1);
    buf = applyFades(buf, targetRate, opts.fadeIn ?? 0, opts.fadeOut ?? 0);
    if (opts.normalize) buf = normalizeSamples(buf, 0.92);
    return buf;
  });
  return { channels: processed, sampleRate: Math.round(targetRate) };
}

export function estimateWavBytes(durationSec, sampleRate = 16000, channels = 1, bitDepth = 8) {
  const bytesPerSample = bitDepth <= 8 ? 1 : 2;
  const samples = Math.max(0, Math.round(Math.max(0, durationSec) * Math.max(4000, sampleRate)));
  return 44 + samples * Math.max(1, channels) * bytesPerSample;
}

export function encodeWavBuffer(channels, sampleRate = 16000, bitDepth = 8) {
  const chCount = Math.max(1, Math.min(2, channels.length));
  const length = channels[0]?.length ?? 0;
  const bits = bitDepth <= 8 ? 8 : 16;
  const bytesPerSample = bits / 8;
  const sr = Math.round(clamp(sampleRate, 4000, 48000));
  const dataBytes = length * chCount * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const writeStr = (off, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, chCount, true);
  view.setUint32(24, sr, true);
  view.setUint32(28, sr * chCount * bytesPerSample, true);
  view.setUint16(32, chCount * bytesPerSample, true);
  view.setUint16(34, bits, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);
  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < chCount; c++) {
      const sample = clamp(channels[c]?.[i] ?? 0, -1, 1);
      if (bits === 8) {
        view.setUint8(offset, Math.round((sample * 0.5 + 0.5) * 255));
        offset += 1;
      } else {
        view.setInt16(offset, Math.round(sample < 0 ? sample * 32768 : sample * 32767), true);
        offset += 2;
      }
    }
  }
  return new Uint8Array(buffer);
}

function bytesToBase64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function encodeWavDataUrl(channels, sampleRate = 16000, bitDepth = 8) {
  const wav = encodeWavBuffer(channels, sampleRate, bitDepth);
  return {
    dataUrl: `data:audio/wav;base64,${bytesToBase64(wav)}`,
    byteLength: wav.byteLength,
  };
}

export function computeWaveformPeaks(samples, buckets = 240) {
  const count = Math.max(1, Math.min(2048, buckets));
  const out = new Float32Array(count * 2);
  if (!samples?.length) return out;
  const block = samples.length / count;
  for (let i = 0; i < count; i++) {
    const start = Math.floor(i * block);
    const end = Math.max(start + 1, Math.min(samples.length, Math.floor((i + 1) * block)));
    let min = 1;
    let max = -1;
    for (let j = start; j < end; j++) {
      const v = samples[j];
      if (v < min) min = v;
      if (v > max) max = v;
    }
    out[i * 2] = min;
    out[i * 2 + 1] = max;
  }
  return out;
}

export function generateSynthTone(kind = 'wind', durationSec = 4, sampleRate = 16000) {
  const sr = Math.round(clamp(sampleRate, 8000, 44100));
  const len = Math.max(1, Math.round(clamp(durationSec, 0.2, 20) * sr));
  const out = new Float32Array(len);
  let seed = 133791;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  };
  let lp = 0;
  let lp2 = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const p = i / len;
    if (kind === 'noise') {
      out[i] = rand() * 0.45;
    } else if (kind === 'drone') {
      out[i] = (Math.sin(t * Math.PI * 2 * 55) * 0.35 + Math.sin(t * Math.PI * 2 * 82.4) * 0.25 +
        Math.sin(t * Math.PI * 2 * 110.5 + Math.sin(t * 0.7) * 0.6) * 0.16) * (0.85 + 0.15 * Math.sin(t * 1.4));
    } else if (kind === 'beep') {
      const env = Math.min(1, i / 80) * Math.exp(-p * 6);
      out[i] = Math.sin(t * Math.PI * 2 * (520 - p * 120)) * env * 0.75;
    } else {
      // wind / ambient air
      const w = rand();
      lp += (w - lp) * 0.035;
      lp2 += (lp - lp2) * 0.08;
      const swell = 0.55 + 0.45 * Math.sin(t * 1.15 + Math.sin(t * 0.31) * 1.5);
      out[i] = lp2 * 2.2 * swell;
    }
  }
  return { channels: [normalizeSamples(out, 0.85)], sampleRate: sr };
}
