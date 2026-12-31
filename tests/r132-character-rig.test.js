import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { avatarJoints, avatarTemplateParts } from '../gorilla-lab/avatar-rig.js';
import {
  maxAvatarVrVertices,
  normalizeSculpt,
  sculptJoints,
  sculptPose,
} from '../gorilla-lab/sculpt-format.js';
import {
  avatarPartsToSculpt,
  avatarToSculptJointIndex,
  headJointIndex,
  legJointIndices,
  poseCharacterFromHands,
  sculptToAvatarJointKey,
  vrAvatarBudgetReport,
} from '../gorilla-lab/character-rig.js';

test('canonical joint map links all 14 legacy avatar joints bijectively to sculptJoints', () => {
  const keys = Object.keys(avatarJoints);
  assert.equal(keys.length, 14);
  for (const key of keys) {
    const idx = avatarToSculptJointIndex[key];
    assert.ok(Number.isInteger(idx) && idx >= 0 && idx < sculptJoints.length, `missing sculpt index for ${key}`);
    assert.equal(sculptToAvatarJointKey[idx], key);
  }
  assert.equal(headJointIndex, 1);
  assert.equal(legJointIndices.length, 6);
});

test('normalizeSculpt keeps legacy output clean and validates usage, avatarMeta, and audioSlots', () => {
  const legacy = normalizeSculpt({
    base: 'sphere',
    vertices: new Array(2562 * 3).fill(0),
    clips: [[], [], [], []],
  });
  assert.ok(legacy);
  assert.equal('usage' in legacy, false, 'default entity usage must be omitted for backward compat');
  assert.equal('avatarMeta' in legacy, false);
  assert.equal('audioSlots' in legacy, false);

  const unified = normalizeSculpt({
    base: 'sphere',
    usage: 'both',
    avatarMeta: { hideHeadInFirstPerson: true, hideLegsInGorillaMode: false, handGripOffset: [0.1, 2, -0.2] },
    audioSlots: { idle: 'audio-idle-1', alert: 'invalid id!', step: 'concrete' },
    vertices: new Array(2562 * 3).fill(0),
    clips: [[], [], [], []],
  });
  assert.equal(unified.usage, 'both');
  assert.deepEqual(unified.avatarMeta, {
    hideHeadInFirstPerson: true,
    hideLegsInGorillaMode: false,
    handGripOffset: [0.1, 0.5, -0.2],
  });
  assert.deepEqual(unified.audioSlots, { idle: 'audio-idle-1', step: 'concrete' });
});

test('avatarPartsToSculpt converts legacy avatarTemplateParts into a normalized sculpt character', () => {
  const sculpt = avatarPartsToSculpt({
    kind: 'avatar',
    parts: avatarTemplateParts(),
  });
  assert.ok(sculpt, 'conversion must succeed');
  assert.equal(sculpt.usage, 'avatar');
  assert.equal(sculpt.avatarMeta.hideHeadInFirstPerson, true);
  assert.equal(sculpt.avatarMeta.hideLegsInGorillaMode, true);
  assert.ok(sculpt.indices.length >= 12 && sculpt.indices.length % 3 === 0);
  assert.equal(sculpt.pivots.length, sculptJoints.length);
  assert.equal(sculpt.color, '#6e4b58');

  const budget = vrAvatarBudgetReport(sculpt);
  assert.equal(budget.recommended, maxAvatarVrVertices);
  assert.equal(budget.vertices, sculpt.vertices.length / 3);
  assert.equal(budget.overBudget, budget.vertices > maxAvatarVrVertices);
});

test('poseCharacterFromHands drives head, arms, fingers, and respects bounded outputs', () => {
  const sculpt = avatarPartsToSculpt({ kind: 'avatar', parts: avatarTemplateParts() });
  const q = new T.Quaternion().setFromEuler(new T.Euler(0.3, -0.5, 0.1, 'YXZ'));
  const pose = poseCharacterFromHands(sculptPose(sculpt), sculpt, {
    headQuaternion: q,
    leftHand: { reach: 0.8, pitch: -20, yaw: 15, pressure: [1, 0.5, 0.2] },
    rightHand: { reach: 0.2, pitch: 10, yaw: -10, pressure: [0, 0, 1] },
  });
  assert.equal(pose.length, sculptJoints.length);
  assert.ok(pose.every(vec => vec.every(v => Number.isFinite(v) && Math.abs(v) <= 140)));
  assert.ok(Math.abs(pose[headJointIndex][1] - T.MathUtils.radToDeg(-0.5)) < 1);
  assert.ok(pose[avatarToSculptJointIndex.leftFinger1][0] > 80);
  assert.ok(pose[avatarToSculptJointIndex.rightFinger3][0] > 80);
});
