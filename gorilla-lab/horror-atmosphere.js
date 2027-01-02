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

  // Per-zone base environment state (smoothly lerped toward active skyZone or baseEnv).
  let zoneActive = false;
  let zoneFadeSeconds = 1.2;
  let zoneSkyRgb = baseSkyRgb.slice();
  let zoneFogRgb = baseFogRgb.slice();
  let zoneFogNear = baseFogNear;
  let zoneFogFar = baseFogFar;
  let zoneSunPower = baseSunPower;
  let zoneAmbientPower = baseAmbientPower;

  let current = {
    active: false,
    chasing: false,
    nightWeight: 0,
    chaseWeight: 0,
    borderDanger: 0,
    pulse: 0,
    grain: 0,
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

    const hasZoneArg = input && 'zoneEnv' in input;
    const zoneEnv = hasZoneArg ? input.zoneEnv : undefined;
    if (hasZoneArg) {
      const targetSkyRgb = zoneEnv?.skyColor ? parseHex(zoneEnv.skyColor, baseSkyColor) : baseSkyRgb;
      const targetFogRgb = zoneEnv?.fogColor ? parseHex(zoneEnv.fogColor, baseFogColor) : (zoneEnv?.skyColor ? parseHex(zoneEnv.skyColor, baseFogColor) : baseFogRgb);
      const targetFogNear = Number.isFinite(zoneEnv?.fogNear) ? zoneEnv.fogNear : baseFogNear;
      const targetFogFar = Number.isFinite(zoneEnv?.fogFar) ? zoneEnv.fogFar : baseFogFar;
      const targetSunPower = Number.isFinite(zoneEnv?.sunPower) ? zoneEnv.sunPower : baseSunPower;
      const targetAmbientPower = Number.isFinite(zoneEnv?.ambientPower) ? zoneEnv.ambientPower : baseAmbientPower;
      if (zoneEnv && Number.isFinite(zoneEnv.fadeSeconds)) {
        zoneFadeSeconds = Math.max(0.1, Math.min(10, zoneEnv.fadeSeconds));
      }
      const alpha = input.snapZone === true ? 1 : (1 - Math.exp(-safeDt * (3.2 / Math.max(0.1, zoneFadeSeconds))));
      zoneSkyRgb = lerpRgb(zoneSkyRgb, targetSkyRgb, alpha);
      zoneFogRgb = lerpRgb(zoneFogRgb, targetFogRgb, alpha);
      zoneFogNear = lerp(zoneFogNear, targetFogNear, alpha);
      zoneFogFar = lerp(zoneFogFar, targetFogFar, alpha);
      zoneSunPower = lerp(zoneSunPower, targetSunPower, alpha);
      zoneAmbientPower = lerp(zoneAmbientPower, targetAmbientPower, alpha);
      zoneActive = Boolean(zoneEnv) ||
        Math.abs(zoneSkyRgb[0] - baseSkyRgb[0]) > 0.5 ||
        Math.abs(zoneSkyRgb[1] - baseSkyRgb[1]) > 0.5 ||
        Math.abs(zoneSkyRgb[2] - baseSkyRgb[2]) > 0.5 ||
        Math.abs(zoneFogRgb[0] - baseFogRgb[0]) > 0.5 ||
        Math.abs(zoneFogRgb[1] - baseFogRgb[1]) > 0.5 ||
        Math.abs(zoneFogRgb[2] - baseFogRgb[2]) > 0.5 ||
        Math.abs(zoneFogNear - baseFogNear) > 0.05 ||
        Math.abs(zoneFogFar - baseFogFar) > 0.1 ||
        Math.abs(zoneSunPower - baseSunPower) > 0.005 ||
        Math.abs(zoneAmbientPower - baseAmbientPower) > 0.005;
    }

    const effBaseSkyRgb = zoneActive ? zoneSkyRgb : baseSkyRgb;
    const effBaseFogRgb = zoneActive ? zoneFogRgb : baseFogRgb;
    const effBaseFogNear = zoneActive ? zoneFogNear : baseFogNear;
    const effBaseFogFar = zoneActive ? zoneFogFar : baseFogFar;
    const effBaseSunPower = zoneActive ? zoneSunPower : baseSunPower;
    const effBaseAmbientPower = zoneActive ? zoneAmbientPower : baseAmbientPower;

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
    const grainBeat = 0.5 + 0.38 * Math.sin(t * 16.4) + 0.12 * Math.sin(t * 31.7);
    const grainMod = 0.68 + 0.32 * clamp01(0.55 * grainBeat + 0.45 * wave);
    const borderDanger = Number.isFinite(input?.borderDanger)
      ? clamp01(input.borderDanger)
      : Number.isFinite(input?.borderRatio)
        ? smoothstep((input.borderRatio - 0.85) / 0.15)
        : 0;
    const borderPulse = borderDanger > 0
      ? 0.5 + 0.35 * Math.sin(t * 7.8) + 0.15 * Math.sin(t * 15.1)
      : 0;
    const borderSkyRgb = [18, 2, 4];
    const borderFogRgb = [54, 4, 8];

    const skyNight = lerpRgb(effBaseSkyRgb, nightSkyRgb, nightWeight);
    const skyChase = lerpRgb(skyNight, chaseSkyRgb, chaseWeight);
    const skyFinal = lerpRgb(skyChase, borderSkyRgb, borderDanger);
    const fogNight = lerpRgb(effBaseFogRgb, nightFogRgb, nightWeight);
    const fogChase = lerpRgb(fogNight, chaseFogRgb, chaseWeight);
    const fogFinal = lerpRgb(fogChase, borderFogRgb, borderDanger);

    const chaseFogFarMod = Math.max(cfg.chaseFogNear + 1, cfg.chaseFogFar * (1 - pulse * 0.22));
    const chaseAmbientMod = cfg.chaseAmbientPower * (1 + pulse * 0.45);

    const baseFogNearOut = lerp(lerp(effBaseFogNear, cfg.nightFogNear, nightWeight), cfg.chaseFogNear, chaseWeight);
    const baseFogFarOut = lerp(lerp(effBaseFogFar, cfg.nightFogFar, nightWeight), chaseFogFarMod, chaseWeight);
    const fogNear = lerp(baseFogNearOut, 1.5, borderDanger);
    const fogFar = lerp(baseFogFarOut, Math.min(baseFogFarOut, 12), borderDanger);
    const sunPower = lerp(lerp(lerp(effBaseSunPower, cfg.nightSunPower, nightWeight), cfg.chaseSunPower, chaseWeight), 0.04, borderDanger);
    const ambientPower = lerp(lerp(lerp(effBaseAmbientPower, cfg.nightAmbientPower, nightWeight), chaseAmbientMod, chaseWeight), 0.06, borderDanger);
    const baseVignette = clamp01(chaseWeight * (0.55 + pulse * 0.45) + nightWeight * cfg.analogDesat * 0.25);
    const borderVignette = borderDanger > 0 ? clamp01(borderDanger * (0.65 + borderPulse * 0.35)) : 0;
    const vignette = Math.max(baseVignette, borderVignette);
    const grain = Math.max(
      chaseWeight > 0 ? clamp01(chaseWeight * grainMod * (0.85 + 0.25 * cfg.chasePulse)) : 0,
      borderDanger > 0 ? clamp01(borderDanger * (0.72 + borderPulse * 0.28)) : 0,
    );
    const desatStrength = clamp01(cfg.analogDesat * (0.45 + 0.55 * Math.max(nightWeight, chaseWeight)));
    const desat = 1 - desatStrength * 0.65;
    const contrast = 1 + desatStrength * 0.22 + chaseWeight * 0.08;
    const flickerAmount = clamp01(cfg.torchFlicker ?? 0.32) * (chaseWeight * 0.85 + nightWeight * 0.15);
    const flickerWave = 0.5 + 0.5 * Math.sin(elapsed * 19.3) * Math.sin(elapsed * 7.7 + 1.1);
    const flickerDip = flickerWave < 0.12 ? (0.12 - flickerWave) / 0.12 : 0;
    const torchGain = Math.max(0.65, 1 - flickerAmount * flickerDip * 0.38);
    const vhs = cfg.vhsEffect ? clamp01(cfg.vhsStrength ?? 0.4) : 0;

    current = {
      active: nightWeight > 0 || chaseWeight > 0 || borderDanger > 0 || zoneActive,
      zoneActive,
      chasing,
      nightWeight,
      chaseWeight,
      borderDanger,
      pulse: Math.max(pulse, borderPulse * borderDanger),
      grain,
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
    zoneActive = false;
    zoneFadeSeconds = 1.2;
    zoneSkyRgb = baseSkyRgb.slice();
    zoneFogRgb = baseFogRgb.slice();
    zoneFogNear = baseFogNear;
    zoneFogFar = baseFogFar;
    zoneSunPower = baseSunPower;
    zoneAmbientPower = baseAmbientPower;
    current = {
      active: false,
      chasing: false,
      nightWeight: 0,
      chaseWeight: 0,
      borderDanger: 0,
      pulse: 0,
      grain: 0,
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
