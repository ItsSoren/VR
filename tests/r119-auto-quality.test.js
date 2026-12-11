import test from 'node:test';
import assert from 'node:assert/strict';
import {createAutoQuality, resetAutoQuality, stepAutoQuality, targetMinFps} from '../gorilla-lab/auto-quality.js';

test('VR auto quality targets >= 80 FPS on 90/120 Hz headsets and refresh-2 on 72 Hz', () => {
  assert.equal(targetMinFps({inVR: true, refreshRate: 90}), 80);
  assert.equal(targetMinFps({inVR: true, refreshRate: 120}), 80);
  assert.equal(targetMinFps({inVR: true, refreshRate: 72}), 70);
});

test('auto quality upgrades aspects independently up to max when holding >= 80 FPS in VR', () => {
  const q = resetAutoQuality(createAutoQuality(7), {detail: 10, shadows: 10, lights: 10, reflections: 10, resolution: 10}, true);
  let t = 0;
  for (let i = 0; i < 60; i++) {
    t += 1.5;
    stepAutoQuality(q, {fps: 88, inVR: true, refreshRate: 90, caps: {detail: 10, shadows: 10, lights: 10, reflections: 10, resolution: 10}, now: t});
  }
  assert.equal(q.detail, 10);
  assert.equal(q.shadows, 10);
  assert.equal(q.lights, 10);
  assert.equal(q.reflections, 10);
  assert.equal(q.foveation, 0);
});

test('auto quality trims foveation and reflections before touching shadows or detail when FPS < 80', () => {
  const q = resetAutoQuality(createAutoQuality(7), {detail: 10, shadows: 10, lights: 10, reflections: 10, resolution: 10}, true);
  const startShadows = q.shadows;
  const startDetail = q.detail;
  const step1 = stepAutoQuality(q, {fps: 74, inVR: true, refreshRate: 90, caps: {detail: 10, shadows: 10, lights: 10, reflections: 10}, now: 10});
  assert.equal(step1.action, 'down:foveation');
  assert.equal(q.shadows, startShadows);
  assert.equal(q.detail, startDetail);

  // Even under sustained pressure, shadows never drop below 1 (sun shadows stay enabled).
  let t = 12;
  for (let i = 0; i < 30; i++) {
    t += 1.5;
    stepAutoQuality(q, {fps: 60, inVR: true, refreshRate: 90, caps: {detail: 10, shadows: 10, lights: 10, reflections: 10}, now: t});
  }
  assert.ok(q.shadows >= 1);
  assert.ok(q.detail >= 1);
});

test('auto quality rolls back and cools down an aspect that caused an immediate FPS drop', () => {
  const q = resetAutoQuality(createAutoQuality(7), {detail: 10, shadows: 10, lights: 10, reflections: 10}, true);
  const caps = {detail: 10, shadows: 10, lights: 10, reflections: 10};
  stepAutoQuality(q, {fps: 86, inVR: true, refreshRate: 90, caps, now: 1.5});
  const up = stepAutoQuality(q, {fps: 86, inVR: true, refreshRate: 90, caps, now: 3.0});
  assert.ok(up.action?.startsWith('up:'));
  const upgradedAspect = up.action.slice(3);
  const valAfterUp = q[upgradedAspect];

  // Next tick dips below 80 FPS -> should roll back that exact aspect and cool it down.
  const back = stepAutoQuality(q, {fps: 76, inVR: true, refreshRate: 90, caps, now: 4.5});
  assert.equal(back.action, `rollback:${upgradedAspect}`);
  assert.equal(q[upgradedAspect], valAfterUp - 1);
  assert.ok(q.cooldowns[upgradedAspect] > 15);
});
