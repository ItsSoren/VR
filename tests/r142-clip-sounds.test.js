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

test('larry-audio plays per-state clipOptions.sound on animation state change', () => {
  const played = [];
  const engine = createLarryAudio({ playSurface: profile => played.push([profile.clip, profile.volume]) });
  const def = {
    id: 1,
    look: 'sentinelle',
    sculpt: {
      clipOptions: {
        1: { sound: 'audio-roar-1', soundVolume: 0.7 },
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
      1: {
        soundTracks: [
          { clip: 'audio-breath-1', volume: 0.5, mode: 'loop', delay: 0 },
          { clip: 'audio-step-1', volume: 0.9, mode: 'animation', delay: 0.25 },
          { clip: 'bad clip!', volume: 1, mode: 'loop', delay: 0 },
        ],
      },
    },
  });
  assert.equal(sculpt.clipOptions[1].soundTracks.length, 2);
  assert.equal(sculpt.clipOptions[1].soundTracks[0].mode, 'loop');
  assert.equal(sculpt.clipOptions[1].soundTracks[1].delay, 0.25);

  const played = [];
  const engine = createLarryAudio({ playSurface: profile => played.push(profile.clip) });
  engine.update([{ id: 2, x: 0, z: 0, state: 1 }], [{ id: 2, look: 'sentinelle', sculpt }], 0);
  assert.deepEqual(played, ['audio-breath-1', 'audio-step-1']);
});
