import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultEnvironment,
  defaultHorrorEnvironment,
  normalizeEnvironment,
  normalizeHorrorEnvironment,
} from '../gorilla-lab/map-environment.js';
import { createHorrorAtmosphere } from '../gorilla-lab/horror-atmosphere.js';

test('normalizeEnvironment omits horror when absent or disabled', () => {
  const base = normalizeEnvironment({ preset: 0 });
  assert.equal('horror' in base, false);

  const disabled = normalizeEnvironment({ preset: 0, horror: { enabled: false, chasePulse: 0.9 } });
  assert.equal('horror' in disabled, false);

  const invalid = normalizeEnvironment({ preset: 0, horror: 'nope' });
  assert.equal('horror' in invalid, false);
});

test('normalizeHorrorEnvironment returns defaults and clamps out-of-range values', () => {
  assert.equal(normalizeHorrorEnvironment(null), null);
  assert.equal(normalizeHorrorEnvironment([]), null);

  const defaults = normalizeHorrorEnvironment({});
  assert.deepEqual(defaults, defaultHorrorEnvironment);

  const clamped = normalizeHorrorEnvironment({
    enabled: true,
    nightEvents: false,
    nightIntervalMin: 500,
    nightIntervalMax: 2,
    nightDuration: 999,
    nightFade: 0.1,
    nightSkyColor: 'bad',
    nightFogColor: '#112233',
    nightFogNear: -10,
    nightFogFar: 999,
    nightSunPower: -5,
    nightAmbientPower: 99,
    chaseEffect: false,
    chaseFadeIn: 0,
    chaseFadeOut: 50,
    chaseSkyColor: '#abcdef',
    chaseFogColor: '#zzzzzz',
    chaseFogNear: 500,
    chaseFogFar: 1,
    chaseSunPower: 42,
    chaseAmbientPower: -1,
    chasePulse: 2,
    analogDesat: -3,
  });

  assert.equal(clamped.enabled, true);
  assert.equal(clamped.nightEvents, false);
  assert.equal(clamped.nightIntervalMin, 300);
  assert.equal(clamped.nightIntervalMax, 300);
  assert.equal(clamped.nightDuration, 180);
  assert.equal(clamped.nightFade, 1);
  assert.equal(clamped.nightSkyColor, defaultHorrorEnvironment.nightSkyColor);
  assert.equal(clamped.nightFogColor, '#112233');
  assert.equal(clamped.nightFogNear, 0);
  assert.equal(clamped.nightFogFar, 400);
  assert.equal(clamped.nightSunPower, 0);
  assert.equal(clamped.nightAmbientPower, 12);
  assert.equal(clamped.chaseEffect, false);
  assert.equal(clamped.chaseFadeIn, 0.1);
  assert.equal(clamped.chaseFadeOut, 20);
  assert.equal(clamped.chaseSkyColor, '#abcdef');
  assert.equal(clamped.chaseFogColor, defaultHorrorEnvironment.chaseFogColor);
  assert.equal(clamped.chaseFogNear, 400);
  assert.equal(clamped.chaseFogFar, 400);
  assert.equal(clamped.chaseSunPower, 12);
  assert.equal(clamped.chaseAmbientPower, 0);
  assert.equal(clamped.chasePulse, 1);
  assert.equal(clamped.analogDesat, 0);

  const env = normalizeEnvironment({ preset: 0, horror: { enabled: true } });
  assert.equal(env.horror.enabled, true);
  assert.equal(env.horror.nightDuration, defaultHorrorEnvironment.nightDuration);
});

test('createHorrorAtmosphere stays inactive when disabled', () => {
  const atm = createHorrorAtmosphere({ enabled: false }, defaultEnvironment);
  const res = atm.step(5, { chasing: true });
  assert.equal(res.active, false);
  assert.equal(res.chasing, false);
  assert.equal(res.nightWeight, 0);
  assert.equal(res.chaseWeight, 0);
  assert.equal(res.grain, 0);
  assert.equal(res.skyColor, defaultEnvironment.skyColor);
  assert.equal(res.fogColor, defaultEnvironment.fogColor);
});

test('deterministic nightfall timing, smooth fade in/out, and reset', () => {
  const atm = createHorrorAtmosphere(
    {
      enabled: true,
      nightEvents: true,
      nightIntervalMin: 10,
      nightIntervalMax: 20,
      nightDuration: 6,
      nightFade: 4,
      nightSkyColor: '#000000',
      nightFogColor: '#000000',
      nightFogNear: 2,
      nightFogFar: 20,
      nightSunPower: 0,
      nightAmbientPower: 0.2,
    },
    {
      skyColor: '#ffffff',
      fogColor: '#ffffff',
      fogNear: 50,
      fogFar: 100,
      sunPower: 4,
      ambientPower: 1.2,
    },
    { rng: () => 0.5 }, // delay = 15s
  );

  // Still idle at 14s
  let s = atm.step(14, { chasing: false });
  assert.equal(s.nightWeight, 0);
  assert.equal(s.grain, 0);
  assert.equal(s.active, false);
  assert.equal(s.skyColor, '#ffffff');

  // Enters fading_in at 15s -> 1s into fade (25% progress -> smoothstep(0.25) = 0.15625)
  s = atm.step(2, { chasing: false });
  assert.equal(s.active, true);
  assert.ok(s.nightWeight > 0.1 && s.nightWeight < 0.2);
  assert.equal(atm.getState().nightPhase, 'fading_in');

  // Mid fade
  s = atm.step(1, { chasing: false });
  assert.ok(Math.abs(s.nightWeight - 0.5) < 0.01);

  // Full night hold
  s = atm.step(3, { chasing: false });
  assert.equal(atm.getState().nightPhase, 'hold');
  assert.equal(s.nightWeight, 1);
  assert.equal(s.skyColor, '#000000');
  assert.equal(s.fogFar, 20);
  assert.equal(s.sunPower, 0);

  // Fade out
  s = atm.step(6, { chasing: false });
  assert.equal(atm.getState().nightPhase, 'fading_out');
  assert.ok(s.nightWeight < 1 && s.nightWeight > 0);

  // Back to idle (1s already elapsed in fading_out + 3s = 4s fade)
  s = atm.step(3, { chasing: false });
  assert.equal(atm.getState().nightPhase, 'idle');
  assert.equal(s.nightWeight, 0);
  assert.equal(s.skyColor, '#ffffff');

  // Manual triggerNight + reset
  atm.triggerNight(5);
  s = atm.step(4, { chasing: false });
  assert.equal(s.nightWeight, 1);
  atm.reset();
  const st = atm.getState();
  assert.equal(st.nightPhase, 'idle');
  assert.equal(st.nightWeight, 0);
  assert.equal(st.chaseWeight, 0);
  assert.equal(st.grain, 0);
  assert.equal(st.active, false);
});

test('blood-red chase overrides night with fast attack, slow release, and pulsing dread', () => {
  const atm = createHorrorAtmosphere(
    {
      enabled: true,
      nightEvents: false,
      nightFade: 6,
      chaseEffect: true,
      chaseFadeIn: 0.5,
      chaseFadeOut: 2.0,
      chaseSkyColor: '#100000',
      chaseFogColor: '#ff0000',
      chaseFogNear: 1,
      chaseFogFar: 16,
      chaseSunPower: 0.05,
      chaseAmbientPower: 0.3,
      chasePulse: 0.6,
    },
    {
      skyColor: '#aabbcc',
      fogColor: '#ddeeff',
      fogNear: 40,
      fogFar: 120,
      sunPower: 3.5,
      ambientPower: 1.0,
    },
  );

  // Start a nightfall first
  atm.triggerNight(20);
  atm.step(6, { chasing: false });
  assert.equal(atm.getState().nightWeight, 1);

  // Fast attack into chase (0.5s reaches full weight)
  const c1 = atm.step(0.25, { chasing: true, time: 0.25 });
  assert.equal(c1.chasing, true);
  assert.ok(Math.abs(c1.chaseWeight - 0.5) < 0.001);

  const c2 = atm.step(0.25, { chasing: true, time: 0.5 });
  assert.equal(c2.chaseWeight, 1);
  assert.equal(c2.skyColor, '#100000');
  assert.equal(c2.fogColor, '#ff0000');
  assert.equal(c2.fogNear, 1);
  assert.ok(c2.vignette > 0.5);
  assert.ok(c1.grain > 0 && c2.grain > c1.grain, 'grain ramps up during chase');
  assert.ok(c2.grain <= 1);

  // Pulse oscillation changes fogFar / pulse / grain across time
  const pA = atm.step(0.01, { chasing: true, time: 0.3 });
  const pB = atm.step(0.01, { chasing: true, time: 0.9 });
  assert.notEqual(pA.pulse, pB.pulse);
  assert.notEqual(pA.fogFar, pB.fogFar);
  assert.notEqual(pA.grain, pB.grain);

  // Slow release after chase ends
  const r1 = atm.step(0.5, { chasing: false, time: 1.4 });
  assert.equal(r1.chasing, false);
  assert.ok(Math.abs(r1.chaseWeight - 0.75) < 0.001);
  assert.ok(r1.grain > 0 && r1.grain < 1);

  const r2 = atm.step(1.5, { chasing: false, time: 2.9 });
  assert.equal(r2.chaseWeight, 0);
  assert.equal(r2.pulse, 0);
  assert.equal(r2.grain, 0);
});
