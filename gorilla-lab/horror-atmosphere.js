import { defaultEnvironment, defaultHorrorEnvironment, normalizeHorrorEnvironment } from './map-environment.js';

const clamp01 = (v) => (v <= 0 ? 0 : v >= 1 ? 1 : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (t) => {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
};

function parseHex(hex, fallback) {
  const src = typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex) ? hex : fallback;
  return [
    parseInt(src.slice(1, 3), 16),
    parseInt(src.slice(3, 5), 16),
    parseInt(src.slice(5, 7), 16),
  ];
}

function toHex(r, g, b) {
  const byte = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${byte(r)}${byte(g)}${byte(b)}`;
}

function lerpRgb(a, b, t) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

export function createHorrorAtmosphere(config, baseEnv, options = {}) {
  const cfg = normalizeHorrorEnvironment(config) ?? { ...defaultHorrorEnvironment };
  const rng = typeof options?.rng === 'function'
    ? options.rng
    : typeof config?.rng === 'function'
      ? config.rng
      : Math.random;

  const baseSkyColor = typeof baseEnv?.skyColor === 'string' && /^#[0-9a-f]{6}$/i.test(baseEnv.skyColor)
    ? baseEnv.skyColor
    : defaultEnvironment.skyColor;
  const baseFogColor = typeof baseEnv?.fogColor === 'string' && /^#[0-9a-f]{6}$/i.test(baseEnv.fogColor)
    ? baseEnv.fogColor
    : defaultEnvironment.fogColor;
  const baseFogNear = Number.isFinite(baseEnv?.fogNear) ? baseEnv.fogNear : defaultEnvironment.fogNear;
  const baseFogFar = Number.isFinite(baseEnv?.fogFar) ? baseEnv.fogFar : defaultEnvironment.fogFar;
  const baseSunPower = Number.isFinite(baseEnv?.sunPower) ? baseEnv.sunPower : defaultEnvironment.sunPower;
  const baseAmbientPower = Number.isFinite(baseEnv?.ambientPower) ? baseEnv.ambientPower : defaultEnvironment.ambientPower;

  const baseSkyRgb = parseHex(baseSkyColor, defaultEnvironment.skyColor);
  const baseFogRgb = parseHex(baseFogColor, defaultEnvironment.fogColor);
  const nightSkyRgb = parseHex(cfg.nightSkyColor, defaultHorrorEnvironment.nightSkyColor);
  const nightFogRgb = parseHex(cfg.nightFogColor, defaultHorrorEnvironment.nightFogColor);
  const chaseSkyRgb = parseHex(cfg.chaseSkyColor, defaultHorrorEnvironment.chaseSkyColor);
  const chaseFogRgb = parseHex(cfg.chaseFogColor, defaultHorrorEnvironment.chaseFogColor);

  const rollNextDelay = () => {
    const r = clamp01(Number(rng()) || 0);
    return cfg.nightIntervalMin + (cfg.nightIntervalMax - cfg.nightIntervalMin) * r;
  };

  let elapsed = 0;
  let chasing = false;
  let chaseWeight = 0;
  let nightPhase = 'idle';
  let nightPhaseTime = 0;
  let nightDurationActive = cfg.nightDuration;
  let nextNightDelay = rollNextDelay();
  let nightWeight = 0;

  let current = {
    active: false,
    chasing: false,
    nightWeight: 0,
    chaseWeight: 0,
    pulse: 0,
    skyColor: baseSkyColor.toLowerCase(),
    fogColor: baseFogColor.toLowerCase(),
    fogNear: baseFogNear,
    fogFar: baseFogFar,
    sunPower: baseSunPower,
    ambientPower: baseAmbientPower,
    vignette: 0,
  };

  function advanceNight(dt) {
    if (nightPhase === 'idle') {
      if (!cfg.nightEvents) return;
      nextNightDelay -= dt;
      if (nextNightDelay <= 0) {
        nightPhase = 'fading_in';
        nightPhaseTime = Math.min(cfg.nightFade, -nextNightDelay);
        nightDurationActive = cfg.nightDuration;
        const t = nightPhaseTime / cfg.nightFade;
        nightWeight = smoothstep(t);
        if (t >= 1) {
          nightPhase = 'hold';
          nightPhaseTime -= cfg.nightFade;
          nightWeight = 1;
        }
      }
      return;
    }

    nightPhaseTime += dt;
    if (nightPhase === 'fading_in') {
      const t = nightPhaseTime / cfg.nightFade;
      if (t >= 1) {
        nightPhase = 'hold';
        nightPhaseTime -= cfg.nightFade;
        nightWeight = 1;
      } else {
        nightWeight = smoothstep(t);
      }
    } else if (nightPhase === 'hold') {
      nightWeight = 1;
      if (nightPhaseTime >= nightDurationActive) {
        nightPhase = 'fading_out';
        nightPhaseTime -= nightDurationActive;
        const t = nightPhaseTime / cfg.nightFade;
        if (t >= 1) {
          nightPhase = 'idle';
          nightPhaseTime = 0;
          nightWeight = 0;
          nextNightDelay = rollNextDelay();
        } else {
          nightWeight = 1 - smoothstep(t);
        }
      }
    } else if (nightPhase === 'fading_out') {
      const t = nightPhaseTime / cfg.nightFade;
      if (t >= 1) {
        nightPhase = 'idle';
        nightPhaseTime = 0;
        nightWeight = 0;
        nextNightDelay = rollNextDelay();
      } else {
        nightWeight = 1 - smoothstep(t);
      }
    }
  }

  function step(dt, input = {}) {
    if (!cfg.enabled) {
      return { ...current };
    }
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    elapsed += safeDt;

    advanceNight(safeDt);

    const isChasing = Boolean(input?.chasing) && cfg.chaseEffect;
    chasing = isChasing;
    if (isChasing) {
      chaseWeight = Math.min(1, chaseWeight + safeDt / cfg.chaseFadeIn);
    } else {
      chaseWeight = Math.max(0, chaseWeight - safeDt / cfg.chaseFadeOut);
    }

    const t = Number.isFinite(input?.time) ? input.time : elapsed;
    const wave = 0.5 + 0.35 * Math.sin(t * 5.2) + 0.15 * Math.sin(t * 11.7);
    const pulse = wave * cfg.chasePulse * chaseWeight;

    const skyNight = lerpRgb(baseSkyRgb, nightSkyRgb, nightWeight);
    const skyFinal = lerpRgb(skyNight, chaseSkyRgb, chaseWeight);
    const fogNight = lerpRgb(baseFogRgb, nightFogRgb, nightWeight);
    const fogFinal = lerpRgb(fogNight, chaseFogRgb, chaseWeight);

    const chaseFogFarMod = Math.max(cfg.chaseFogNear + 1, cfg.chaseFogFar * (1 - pulse * 0.22));
    const chaseAmbientMod = cfg.chaseAmbientPower * (1 + pulse * 0.45);

    const fogNear = lerp(lerp(baseFogNear, cfg.nightFogNear, nightWeight), cfg.chaseFogNear, chaseWeight);
    const fogFar = lerp(lerp(baseFogFar, cfg.nightFogFar, nightWeight), chaseFogFarMod, chaseWeight);
    const sunPower = lerp(lerp(baseSunPower, cfg.nightSunPower, nightWeight), cfg.chaseSunPower, chaseWeight);
    const ambientPower = lerp(lerp(baseAmbientPower, cfg.nightAmbientPower, nightWeight), chaseAmbientMod, chaseWeight);
    const vignette = clamp01(chaseWeight * (0.55 + pulse * 0.45) + nightWeight * cfg.analogDesat * 0.25);
    const desatStrength = clamp01(cfg.analogDesat * (0.45 + 0.55 * Math.max(nightWeight, chaseWeight)));
    const desat = 1 - desatStrength * 0.65;
    const contrast = 1 + desatStrength * 0.22 + chaseWeight * 0.08;
    const flickerAmount = clamp01(cfg.torchFlicker ?? 0.32) * (chaseWeight * 0.85 + nightWeight * 0.15);
    const flickerWave = 0.5 + 0.5 * Math.sin(elapsed * 19.3) * Math.sin(elapsed * 7.7 + 1.1);
    const flickerDip = flickerWave < 0.12 ? (0.12 - flickerWave) / 0.12 : 0;
    const torchGain = Math.max(0.65, 1 - flickerAmount * flickerDip * 0.38);
    const vhs = cfg.vhsEffect ? clamp01(cfg.vhsStrength ?? 0.4) : 0;

    current = {
      active: nightWeight > 0 || chaseWeight > 0,
      chasing,
      nightWeight,
      chaseWeight,
      pulse,
      skyColor: toHex(skyFinal[0], skyFinal[1], skyFinal[2]),
      fogColor: toHex(fogFinal[0], fogFinal[1], fogFinal[2]),
      fogNear,
      fogFar,
      sunPower,
      ambientPower,
      vignette,
      desat,
      contrast,
      torchGain,
      vhs,
    };
    return { ...current };
  }

  function triggerNight(duration) {
    if (!cfg.enabled) return;
    nightDurationActive = Number.isFinite(duration)
      ? Math.max(0.1, Math.min(180, duration))
      : cfg.nightDuration;
    if (nightPhase === 'hold') {
      nightPhaseTime = 0;
    } else if (nightPhase === 'idle' || nightPhase === 'fading_out') {
      nightPhase = 'fading_in';
      nightPhaseTime = clamp01(nightWeight) * cfg.nightFade;
    }
  }

  function reset() {
    elapsed = 0;
    chasing = false;
    chaseWeight = 0;
    nightPhase = 'idle';
    nightPhaseTime = 0;
    nightDurationActive = cfg.nightDuration;
    nextNightDelay = rollNextDelay();
    nightWeight = 0;
    current = {
      active: false,
      chasing: false,
      nightWeight: 0,
      chaseWeight: 0,
      pulse: 0,
      skyColor: baseSkyColor.toLowerCase(),
      fogColor: baseFogColor.toLowerCase(),
      fogNear: baseFogNear,
      fogFar: baseFogFar,
      sunPower: baseSunPower,
      ambientPower: baseAmbientPower,
      vignette: 0,
      desat: 1,
      contrast: 1,
      torchGain: 1,
      vhs: 0,
    };
  }

  function getState() {
    return {
      enabled: cfg.enabled,
      nightPhase,
      nextNightDelay,
      ...current,
    };
  }

  return {
    step,
    triggerNight,
    reset,
    getState,
  };
}
