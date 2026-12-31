import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBitcrush,
  applyCompressor,
  applyDelayEcho,
  applyFades,
  applyLowHighFilter,
  applySoftClip,
  audioEffectPresets,
  computeWaveformPeaks,
  cutSamples,
  downmixToMono,
  encodeWavBuffer,
  encodeWavDataUrl,
  estimateWavBytes,
  generateSynthTone,
  normalizeSamples,
  processAudioPipeline,
  reverseSamples,
  trimSamples,
} from '../gorilla-lab/audio-dsp.js';
import { normalizeSoundAssets } from '../gorilla-lab/map-audio-format.js';

test('audio-dsp editing ops (trim, cut, reverse, fade, normalize, downmix)', () => {
  const input = Float32Array.from([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]);
  assert.equal(trimSamples(input, 0.2, 0.6).length, 4);
  assert.equal(cutSamples(input, 0.2, 0.6).length, 6);
  assert.ok(Math.abs(reverseSamples(input)[0] - 0.9) < 1e-6);

  const faded = applyFades(new Float32Array(100).fill(1), 100, 0.2, 0.2);
  assert.ok(faded[0] < 0.05 && faded[99] < 0.05 && faded[50] > 0.99);

  const norm = normalizeSamples(Float32Array.from([0.1, -0.25, 0.2]), 0.92);
  assert.ok(Math.abs(Math.abs(norm[1]) - 0.92) < 1e-5);

  const mono = downmixToMono([Float32Array.from([1, -1]), Float32Array.from([0, 1])]);
  assert.ok(Math.abs(mono[0] - 0.5) < 1e-6 && Math.abs(mono[1]) < 1e-6);
});

test('audio-dsp effects, presets, and peaks execute cleanly without NaN', () => {
  const synth = generateSynthTone('drone', 0.5, 16000);
  assert.equal(synth.channels[0].length, 8000);

  const filtered = applyLowHighFilter(synth.channels[0], 16000, 120, 2200);
  const clipped = applySoftClip(filtered, 0.5);
  const crushed = applyBitcrush(clipped, 6);
  const echoed = applyDelayEcho(crushed, 16000, 0.15, 0.4, 0.35);
  const comp = applyCompressor(echoed, 16000, -18, 4);
  assert.ok(comp.length > synth.channels[0].length, 'echo adds tail');
  assert.ok(comp.every(v => Number.isFinite(v) && Math.abs(v) <= 1.001));

  const peaks = computeWaveformPeaks(comp, 64);
  assert.equal(peaks.length, 128);

  const entityFx = processAudioPipeline(synth.channels, 16000, { ...audioEffectPresets.entity, targetRate: 12000, mono: true });
  assert.equal(entityFx.sampleRate, 12000);
  assert.equal(entityFx.channels.length, 1);
  assert.ok(entityFx.channels[0].length > 8000 * 0.75);
});

test('compact WAV encoder produces valid RIFF/WAVE accepted by normalizeSoundAssets', () => {
  const synth = generateSynthTone('wind', 1.2, 16000);
  const wav8 = encodeWavBuffer(synth.channels, 16000, 8);
  const wav16 = encodeWavBuffer(synth.channels, 16000, 16);
  assert.equal(String.fromCharCode(...wav8.subarray(0, 4)), 'RIFF');
  assert.equal(String.fromCharCode(...wav8.subarray(8, 12)), 'WAVE');
  assert.equal(wav8.byteLength, estimateWavBytes(1.2, 16000, 1, 8));
  assert.ok(wav8.byteLength < wav16.byteLength * 0.55, '8-bit WAV should be ~2x smaller than 16-bit');

  const compressed = processAudioPipeline(synth.channels, 16000, { targetRate: 12000, mono: true, normalize: true });
  const { dataUrl, byteLength } = encodeWavDataUrl(compressed.channels, compressed.sampleRate, 8);
  assert.ok(dataUrl.startsWith('data:audio/wav;base64,'));
  assert.equal(byteLength, estimateWavBytes(1.2, 12000, 1, 8));
  assert.ok(byteLength < wav8.byteLength, 'resampling 16kHz -> 12kHz should shrink WAV bytes');
  const accepted = normalizeSoundAssets([{ id: 'audio-studio-test', name: 'Vent compressé', data: dataUrl }]);
  assert.equal(accepted.length, 1);
  assert.equal(accepted[0].id, 'audio-studio-test');
});
