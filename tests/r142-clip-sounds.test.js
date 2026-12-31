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
