// Independent per-aspect adaptive quality governor targeting >= 80 FPS in VR
// (or headset refresh rate when below 80 Hz) while maximizing visual quality.

const VISUAL_ASPECTS = ['detail', 'shadows', 'lights', 'reflections', 'resolution'];
const DOWNGRADE_ORDER_VR = ['foveation', 'reflections', 'lights', 'shadows', 'detail'];
const DOWNGRADE_ORDER_FLAT = ['reflections', 'resolution', 'lights', 'shadows', 'detail'];
const UPGRADE_BIAS = {detail: 0, shadows: 0, lights: 1, reflections: 2, resolution: 2};

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function targetMinFps({inVR, refreshRate = 72, mobile = false}) {
  if (inVR) {
    const hz = Number.isFinite(refreshRate) && refreshRate > 0 ? refreshRate : 72;
    return hz >= 82 ? 80 : Math.max(58, Math.round(hz - 2));
  }
  return mobile ? 44 : 58;
}

export function createAutoQuality(initial = 7) {
  const base = clamp(Math.round(initial), 1, 10);
  return {
    detail: base,
    shadows: base,
    lights: base,
    reflections: base,
    resolution: base,
    foveation: 0,
    upStreak: 0,
    downStreak: 0,
    lastUpgraded: null,
    lastUpgradedAt: -Infinity,
    cooldowns: {detail: 0, shadows: 0, lights: 0, reflections: 0, resolution: 0, foveation: 0},
  };
}

export function resetAutoQuality(state, caps = {}, inVR = false) {
  const cap = (k, fallback = 10) => clamp(Math.round(caps[k] ?? fallback), 1, 10);
  if (inVR) {
    state.detail = Math.min(cap('detail', 7), 6);
    state.shadows = Math.min(cap('shadows', 10), 5);
    state.lights = Math.min(cap('lights', 10), 6);
    state.reflections = Math.min(cap('reflections', 10), 5);
    state.resolution = Math.min(cap('resolution', 7), 7);
    state.foveation = 3;
  } else {
    state.detail = cap('detail', 7);
    state.shadows = cap('shadows', 10);
    state.lights = cap('lights', 10);
    state.reflections = cap('reflections', 10);
    state.resolution = cap('resolution', 7);
    state.foveation = 0;
  }
  state.upStreak = 0;
  state.downStreak = 0;
  state.lastUpgraded = null;
  state.lastUpgradedAt = -Infinity;
  for (const key of Object.keys(state.cooldowns)) state.cooldowns[key] = 0;
  return state;
}

export function stepAutoQuality(state, {fps, inVR = false, refreshRate = 72, mobile = false, caps = {}, now = 0}) {
  const minFps = targetMinFps({inVR, refreshRate, mobile});
  const cap = (k, fallback = 10) => clamp(Math.round(caps[k] ?? fallback), 1, 10);
  let changed = false;
  let action = null;

  // Keep state within manual caps.
  for (const k of VISUAL_ASPECTS) {
    const c = cap(k);
    if (state[k] > c) { state[k] = c; changed = true; }
  }

  if (fps < minFps) {
    state.upStreak = 0;
    state.downStreak++;
    const severe = fps < minFps - 10;

    // If a recent upgrade triggered the drop, roll that specific aspect back and cool it down.
    if (state.lastUpgraded && now - state.lastUpgradedAt <= 4.5) {
      const k = state.lastUpgraded;
      state.lastUpgraded = null;
      state.cooldowns[k] = now + 16;
      if (k === 'foveation') {
        const next = clamp(state.foveation + 2, 0, 10);
        if (next !== state.foveation) { state.foveation = next; changed = true; action = 'rollback:foveation'; }
      } else {
        const floor = k === 'resolution' ? 3 : 1;
        const next = clamp(state[k] - 1, floor, cap(k));
        if (next !== state[k]) { state[k] = next; changed = true; action = `rollback:${k}`; }
      }
      if (changed) return {changed, action, minFps};
    }

    const order = inVR ? DOWNGRADE_ORDER_VR : DOWNGRADE_ORDER_FLAT;
    const step = severe ? 2 : 1;
    for (const k of order) {
      if (k === 'foveation') {
        if (state.foveation < 10) {
          state.foveation = clamp(state.foveation + (severe ? 3 : 2), 0, 10);
          state.cooldowns.foveation = now + 8;
          changed = true;
          action = 'down:foveation';
          break;
        }
        continue;
      }
      const floor = k === 'resolution' ? 3 : 1;
      if (state[k] > floor) {
        state[k] = clamp(state[k] - step, floor, cap(k));
        state.cooldowns[k] = now + 10;
        changed = true;
        action = `down:${k}`;
        break;
      }
    }
    return {changed, action, minFps};
  }

  // FPS is at or above the floor: check if we have stable headroom to climb.
  state.downStreak = 0;
  const headroom = fps >= minFps + (inVR && refreshRate >= 84 ? 2 : 0);
  if (!headroom) return {changed, action, minFps};

  state.upStreak++;
  if (state.upStreak < 2) return {changed, action, minFps};

  const candidates = inVR
    ? ['detail', 'shadows', 'lights', 'reflections']
    : ['detail', 'shadows', 'lights', 'reflections', 'resolution'];

  let best = null;
  let bestScore = Infinity;
  for (const k of candidates) {
    if (now < (state.cooldowns[k] ?? 0)) continue;
    if (state[k] >= cap(k)) continue;
    const score = state[k] + (UPGRADE_BIAS[k] ?? 0);
    if (score < bestScore) {
      bestScore = score;
      best = k;
    }
  }

  if (best) {
    state[best] = clamp(state[best] + 1, 1, cap(best));
    state.lastUpgraded = best;
    state.lastUpgradedAt = now;
    state.upStreak = 0;
    return {changed: true, action: `up:${best}`, minFps};
  }

  // Once visual aspects are maxed or cooling down, relax VR peripheral foveation if headroom remains.
  if (inVR && state.foveation > 0 && now >= (state.cooldowns.foveation ?? 0)) {
    state.foveation = clamp(state.foveation - 1, 0, 10);
    state.lastUpgraded = 'foveation';
    state.lastUpgradedAt = now;
    state.upStreak = 0;
    return {changed: true, action: 'up:foveation', minFps};
  }

  return {changed, action, minFps};
}

export function autoQualitySummary(state) {
  return `D${state.detail} O${state.shadows} L${state.lights} R${state.reflections}`;
}
