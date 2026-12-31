import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSculpt } from '../gorilla-lab/sculpt-format.js';
import { createLarryAudio } from '../gorilla-lab/larry-audio.js';

test('clipOptions.sound, soundVolume, and embeddedSounds persist cleanly in normalizeSculpt', () => {
  const validWav = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
  const legacy = normalizeSculpt({
    base: 'sphere',
    vertices: new Array(2562 * 3).fill(0),
    clips: [[], [], [], []],
  });
  assert.equal('embeddedSounds' in legacy, false);
  assert.equal(legacy.clipOptions, undefined);

  const sculpt = normalizeSculpt({
    base: 'sphere',
    vertices: new Array(2562 * 3).fill(0),
    clips: [[], [], [], []],
    embeddedSounds: [
      { id: 'audio-roar-1', name: 'Rugissement', data: validWav },
      { id: 'bad id!', name: 'Invalide', data: validWav },
    ],
    clipOptions: {
      1: { loop: true, duration: 0.8, sound: 'audio-roar-1', soundVolume: 1.5 },
      2: { sound: 'invalid clip!' },
    },
  });
  assert.equal(sculpt.embeddedSounds.length, 1);
  assert.equal(sculpt.clipOptions[1].sound, 'audio-roar-1');
  assert.equal(sculpt.clipOptions[1].soundVolume, 1);
  assert.equal(sculpt.clipOptions[2], undefined);
});

test('larry-audio maps entityState.chase (1) to sculptStates Poursuite (2) and triggers sound', () => {
  const played = [];
  const engine = createLarryAudio({ playSurface: profile => played.push([profile.clip, profile.volume]) });
  const def = {
    id: 1,
    look: 'sentinelle',
    sculpt: {
      clipOptions: {
        2: { duration: 0.5, sound: 'audio-roar-1', soundVolume: 0.7 },
      },
    },
  };
  engine.update([{ id: 1, x: 0, z: 0, state: 1 }], [def], 0);
  assert.deepEqual(played, [['audio-roar-1', 0.7]]);
});

test('R143 multi-track soundTracks persist and trigger multiple sounds on the same animation', () => {
  const sculpt = normalizeSculpt({
    base: 'sphere',
    vertices: new Array(2562 * 3).fill(0),
    clips: [[], [], [], []],
    clipOptions: {
      2: {
        soundTracks: [
          { clip: 'audio-breath-1', volume: 0.5, mode: 'loop', delay: 0 },
          { clip: 'audio-step-1', volume: 0.9, mode: 'animation', delay: 0.25 },
          { clip: 'bad clip!', volume: 1, mode: 'loop', delay: 0 },
        ],
      },
    },
  });
  assert.equal(sculpt.clipOptions[2].soundTracks.length, 2);
  assert.equal(sculpt.clipOptions[2].soundTracks[0].mode, 'loop');
  assert.equal(sculpt.clipOptions[2].soundTracks[1].delay, 0.25);

  const played = [];
  const engine = createLarryAudio({ playSurface: profile => played.push(profile.clip) });
  // pose.state = 1 (chase) maps to sculpt clip index 2 (Poursuite)!
  engine.update([{ id: 2, x: 0, z: 0, state: 1 }], [{ id: 2, look: 'sentinelle', sculpt }], 0);
  assert.deepEqual(played, ['audio-breath-1']);
  engine.update([{ id: 2, x: 0, z: 0, state: 1 }], [{ id: 2, look: 'sentinelle', sculpt }], 300);
  assert.deepEqual(played, ['audio-breath-1', 'audio-step-1']);
});

test('R144 per-track pitch, rate, and random variation fields persist and clamp cleanly', () => {
  const sculpt = normalizeSculpt({
    base: 'sphere',
    vertices: new Array(2562 * 3).fill(0),
    clips: [[], [], [], []],
    clipOptions: {
      0: {
        soundTracks: [
          { clip: 'audio-step-1', volume: 0.8, mode: 'animation', delay: 0.1, pitch: -200, pitchVariation: 180, rate: 0.9, rateVariation: 0.15, volumeVariation: 0.2 },
          { clip: 'audio-roar-1', volume: 1, mode: 'once', pitch: 9999, pitchVariation: 9999, rate: 99, rateVariation: 99, volumeVariation: 99 },
        ],
      },
    },
  });
  const [a, b] = sculpt.clipOptions[0].soundTracks;
  assert.equal(a.pitch, -200);
  assert.equal(a.pitchVariation, 180);
  assert.equal(a.rate, 0.9);
  assert.equal(a.rateVariation, 0.15);
  assert.equal(a.volumeVariation, 0.2);
  assert.equal(b.pitch, 1200);
  assert.equal(b.pitchVariation, 600);
  assert.equal(b.rate, 2.5);
  assert.equal(b.rateVariation, 0.5);
  assert.equal(b.volumeVariation, 0.6);

  const captured = [];
  const engine = createLarryAudio({ playSurface: profile => captured.push(profile) });
  engine.update([{ id: 3, x: 0, z: 0, state: 0 }], [{ id: 3, look: 'sentinelle', sculpt }], 0);
  engine.update([{ id: 3, x: 0, z: 0, state: 0 }], [{ id: 3, look: 'sentinelle', sculpt }], 150);
  const stepTrack = captured.find(c => c.clip === 'audio-step-1');
  assert.equal(stepTrack.pitch, -200);
  assert.equal(stepTrack.pitchVariation, 180);
  assert.equal(stepTrack.rate, 0.9);
  assert.equal(stepTrack.volumeVariation, 0.2);

  // Verify 'animation' retriggers on subsequent cycles while 'once' fires only once.
  const timed = [];
  const engine2 = createLarryAudio({ playSurface: profile => timed.push(profile.clip) });
  engine2.update([{ id: 4, x: 0, z: 0, state: 0 }], [{ id: 4, look: 'sentinelle', sculpt: {
    clipOptions: { 0: { duration: 0.5, soundTracks: [
      { clip: 'audio-step-1', volume: 0.8, mode: 'animation', delay: 0 },
      { clip: 'audio-roar-1', volume: 1, mode: 'once', delay: 0 },
    ] } },
  } }], 0);
  engine2.update([{ id: 4, x: 0, z: 0, state: 0 }], [{ id: 4, look: 'sentinelle', sculpt: {
    clipOptions: { 0: { duration: 0.5, soundTracks: [
      { clip: 'audio-step-1', volume: 0.8, mode: 'animation', delay: 0 },
      { clip: 'audio-roar-1', volume: 1, mode: 'once', delay: 0 },
    ] } },
  } }], 600);
  assert.deepEqual(timed, ['audio-step-1', 'audio-roar-1', 'audio-step-1']);
});
