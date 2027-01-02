import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSkyZone, parseMap, makePiece } from '../gorilla-lab/map-format.js';
import { createHorrorAtmosphere } from '../gorilla-lab/horror-atmosphere.js';
import { analyzeMap, optimizeMap } from '../gorilla-lab/map-optimizer.js';

test('normalizeSkyZone validates, clamps, and omits invalid entries', () => {
  assert.equal(normalizeSkyZone(null), null);
  assert.equal(normalizeSkyZone({}), null);
  assert.equal(normalizeSkyZone({ label: 'No colors' }), null);
  assert.equal(normalizeSkyZone({ skyColor: 'red', fogColor: '#xyz' }), null);

  const valid = normalizeSkyZone({
    label: 'Enfers',
    skyColor: '#4A0305',
    fogColor: '#3B0406',
    fogNear: -5,
    fogFar: 2000,
    sunPower: 0.14,
    ambientPower: 15,
    fadeSeconds: 0.01,
  });
  assert.deepEqual(valid, {
    label: 'Enfers',
    skyColor: '#4a0305',
    fogColor: '#3b0406',
    fogNear: 0,
    fogFar: 1000,
    sunPower: 0.14,
    ambientPower: 10,
    fadeSeconds: 0.1,
  });

  const fogOnly = normalizeSkyZone({ fogColor: '#112233' });
  assert.deepEqual(fogOnly, { fogColor: '#112233', fadeSeconds: 1.2 });

  const parsed = parseMap({
    format: 'gorilla-lab-map',
    version: 1,
    name: 'SkyZone Test',
    spawn: { x: 0, y: 0, z: 0 },
    pieces: [
      makePiece({ name: 'Enfers', solid: false, skyZone: { label: 'Enfers', skyColor: '#4a0305', fogColor: '#3b0406', fogNear: 3, fogFar: 34, sunPower: 0.14, ambientPower: 0.32 } }),
      makePiece({ name: 'Invalid', solid: false, skyZone: { skyColor: 'not-hex' } }),
    ],
  });
  assert.equal(parsed.pieces[0].skyZone.label, 'Enfers');
  assert.equal(parsed.pieces[0].skyZone.fogFar, 34);
  assert.equal('skyZone' in parsed.pieces[1], false);
});

test('horror-atmosphere smoothly cross-fades zoneEnv and restores baseEnv', () => {
  const baseEnv = {
    skyColor: '#88909a',
    fogColor: '#7a828c',
    fogNear: 20,
    fogFar: 120,
    sunPower: 1.0,
    ambientPower: 0.8,
  };
  const cfg = {
    enabled: true,
    nightEvents: false,
    nightFade: 0.5,
    chaseEffect: true,
    chaseFadeIn: 1,
    chaseFadeOut: 1,
    chasePulse: 0,
  };
  const atmo = createHorrorAtmosphere(cfg, baseEnv, { rng: () => 0.5 });

  // Omitting zoneEnv preserves base values (backward compatibility).
  const initial = atmo.step(0.1, { chasing: false, time: 0 });
  assert.equal(initial.skyColor, '#88909a');
  assert.equal(initial.fogColor, '#7a828c');
  assert.equal(initial.fogNear, 20);
  assert.equal(initial.fogFar, 120);
  assert.equal(initial.zoneActive, false);

  // Entering red underworld zone smoothly cross-fades.
  const underworld = {
    label: 'Enfers',
    skyColor: '#4a0305',
    fogColor: '#3b0406',
    fogNear: 3,
    fogFar: 34,
    sunPower: 0.14,
    ambientPower: 0.32,
    fadeSeconds: 1.0,
  };
  const mid = atmo.step(0.25, { chasing: false, time: 0.25, zoneEnv: underworld });
  assert.equal(mid.zoneActive, true);
  assert.ok(mid.fogFar < 120 && mid.fogFar > 34, `expected mid fogFar between 34 and 120, got ${mid.fogFar}`);
  assert.ok(mid.sunPower < 1.0 && mid.sunPower > 0.14, `expected mid sunPower between 0.14 and 1.0, got ${mid.sunPower}`);

  // After enough time, converges close to target zoneEnv.
  let settled = mid;
  for (let i = 0; i < 40; i++) {
    settled = atmo.step(0.1, { chasing: false, time: 0.35 + i * 0.1, zoneEnv: underworld });
  }
  assert.equal(settled.skyColor, '#4a0305');
  assert.equal(settled.fogColor, '#3b0406');
  assert.ok(Math.abs(settled.fogFar - 34) < 0.5);
  assert.ok(Math.abs(settled.sunPower - 0.14) < 0.02);

  // Leaving zone (zoneEnv: null) restores back to baseEnv.
  let restored = settled;
  for (let i = 0; i < 60; i++) {
    restored = atmo.step(0.1, { chasing: false, time: 5 + i * 0.1, zoneEnv: null });
  }
  assert.equal(restored.skyColor, '#88909a');
  assert.equal(restored.fogColor, '#7a828c');
  assert.ok(Math.abs(restored.fogFar - 120) < 0.5);
  assert.equal(restored.zoneActive, false);

  // snapZone jumps immediately inside teleport fade.
  const snapped = atmo.step(0.016, { chasing: false, time: 12, zoneEnv: underworld, snapZone: true });
  assert.equal(snapped.skyColor, '#4a0305');
  assert.equal(snapped.fogNear, 3);

  // Night event ending while inside skyZone must NOT reset zone back to baseEnv.
  atmo.triggerNight(0.2);
  let afterNight = snapped;
  for (let i = 0; i < 40; i++) {
    afterNight = atmo.step(0.2, { chasing: false, time: 13 + i * 0.2, zoneEnv: underworld });
  }
  assert.equal(afterNight.zoneActive, true);
  assert.equal(afterNight.skyColor, '#4a0305');
  assert.equal(afterNight.fogColor, '#3b0406');
  assert.ok(Math.abs(afterNight.fogNear - 3) < 0.2);
});

test('analyzeMap reports buried entities, heavy PNG normalMaps, duplicate URLs, and over-subdivided small terrains (including cellDetail)', () => {
  const bigPng = 'data:image/png;base64,' + 'A'.repeat(300_000);
  const cellDetail = Array.from({ length: 256 }, (_, i) => [i, 2]);
  const map = {
    format: 'gorilla-lab-map',
    version: 1,
    name: 'DiagTest',
    spawn: { x: 0, y: 0, z: 0 },
    pieces: [
      makePiece({
        name: 'SmallDenseTerrain',
        x: 0, y: 0, z: 0, w: 20, h: 1, d: 20,
        terrain: { detail: 16, heights: [], cellDetail },
      }),
      makePiece({ name: 'WallA', normalMap: bigPng, normalStrength: 1 }),
      makePiece({ name: 'WallB', normalMap: bigPng, normalStrength: 1 }),
    ],
    entities: [
      { id: 'larry', name: 'Larry', kind: 'larry', x: 0, y: -25, z: 0 },
    ],
  };

  const report = analyzeMap(map);
  assert.ok(report.totalBytes > 600_000);
  const codes = new Set(report.warnings.map((w) => w.code));
  assert.ok(codes.has('over-subdivided-terrain'), 'expected over-subdivided-terrain warning');
  assert.ok(codes.has('heavy-normal-png'), 'expected heavy-normal-png warning');
  assert.ok(codes.has('duplicate-data-urls'), 'expected duplicate-data-urls warning');
  assert.ok(codes.has('buried-entity'), 'expected buried-entity warning');
});

test('optimizeMap minifies pretty JSON and runs optional WebP compressor callback', async () => {
  const bigPng = 'data:image/png;base64,' + 'B'.repeat(40_000);
  const mapObj = {
    format: 'gorilla-lab-map',
    version: 1,
    name: 'OptTest',
    spawn: { x: 0, y: 0, z: 0 },
    pieces: [
      makePiece({ name: 'Floor', w: 20, h: 0.5, d: 20, normalMap: bigPng, normalStrength: 1 }),
      makePiece({ name: 'Wall', w: 4, h: 3, d: 0.5, texture: bigPng }),
    ],
  };
  const prettyJson = JSON.stringify(mapObj, null, 2);
  let calls = 0;
  const result = await optimizeMap(prettyJson, {
    compressImage: async (url) => {
      calls++;
      return 'data:image/webp;base64,' + 'C'.repeat(4_000);
    },
  });

  assert.ok(result.afterBytes < result.beforeBytes);
  assert.equal(result.savedBytes, result.beforeBytes - result.afterBytes);
  assert.ok(calls >= 1);
  assert.ok(result.map.pieces[0].normalMap.startsWith('data:image/webp;base64,'));
  assert.ok(result.map.pieces[1].texture.startsWith('data:image/webp;base64,'));
  assert.ok(result.actions.length >= 1);
});
