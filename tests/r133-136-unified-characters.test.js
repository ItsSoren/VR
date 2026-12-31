import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { avatarTemplateParts } from '../gorilla-lab/avatar-rig.js';
import { normalizeEntities } from '../gorilla-lab/entity-format.js';
import { createLarryAudio } from '../gorilla-lab/larry-audio.js';
import { sculptJoints, sculptPose } from '../gorilla-lab/sculpt-format.js';
import {
  avatarPartsToSculpt,
  createSculptedAvatarInstance,
  decodeAvatarPose,
  dominantBoneIndices,
  encodeAvatarPose,
  headJointIndex,
  legJointIndices,
} from '../gorilla-lab/character-rig.js';

test('R133 sculpted avatar masks head in first-person and omits legs in Gorilla mode', () => {
  const sculpt = avatarPartsToSculpt({
    kind: 'avatar',
    avatarMeta: { hideHeadInFirstPerson: true, hideLegsInGorillaMode: true, handGripOffset: [0, 0, 0] },
    parts: avatarTemplateParts(),
  });
  const inst = createSculptedAvatarInstance(sculpt);
  const dominant = dominantBoneIndices(inst.mesh.geometry);
  assert.equal(dominant.length, inst.mesh.geometry.attributes.position.count);

  assert.ok(inst.thirdPersonTriangles > 0);
  assert.ok(inst.firstPersonTriangles < inst.thirdPersonTriangles, 'FP mode must hide head triangles');

  // Toggle first person ON then OFF cleanly.
  inst.setFirstPerson(true);
  assert.equal(inst.mesh.geometry.index.count / 3, inst.firstPersonTriangles);
  inst.setFirstPerson(false);
  assert.equal(inst.mesh.geometry.index.count / 3, inst.thirdPersonTriangles);

  // Verify Gorilla Tag mode excludes leg-dominant triangles from runtime index.
  const full = inst.mesh.geometry.index.array;
  const legSet = new Set(legJointIndices);
  let legVerts = 0;
  for (let i = 0; i < full.length; i++) if (legSet.has(dominant[full[i]])) legVerts++;
  assert.equal(legVerts, 0, 'Gorilla mode must exclude leg triangles');

  // Verify head pose updates without NaN.
  inst.updateFromHands({
    headQuaternion: new T.Quaternion().setFromEuler(new T.Euler(0.25, -0.4, 0, 'YXZ')),
    leftHand: { reach: 0.7, pitch: -15, yaw: 10, pressure: [0.9, 0.2, 0] },
    rightHand: { reach: 0.3, pitch: 12, yaw: -8, pressure: [0, 1, 0.5] },
  });
  assert.ok(Number.isFinite(inst.pose[headJointIndex][0]));
  inst.dispose();
});

test('R134 entity audioSlots persist in normalizeEntities and override larry-audio playback', () => {
  const [entity] = normalizeEntities([{
    name: 'Monstre sonore',
    look: 'sentinelle',
    x: 0, y: 0, z: 0,
    audioSlots: {
      idle: 'audio-idle-1',
      alert: 'audio-alert-1',
      attack: 'audio-attack-1',
      step: 'concrete',
    },
  }]);
  assert.deepEqual(entity.audioSlots, {
    idle: 'audio-idle-1',
    alert: 'audio-alert-1',
    attack: 'audio-attack-1',
    step: 'concrete',
  });

  const played = [];
  const fakeAudio = { playSurface: profile => { played.push(profile.clip); } };
  const entityAudio = createLarryAudio(fakeAudio);
  entityAudio.scream({ x: 0, y: 0, z: 0 }, 0.8, entity);
  assert.deepEqual(played, ['audio-attack-1']);

  entityAudio.update([{ id: entity.id, x: 0, z: 0, state: 0 }], [entity], 0);
  entityAudio.update([{ id: entity.id, x: 0.9, z: 0.9, state: 1 }], [entity], 2000);
  assert.ok(played.includes('audio-alert-1'), 'alert slot should trigger on state -> 1');
  assert.ok(played.includes('audio-idle-1'), 'idle slot should trigger on breath timer');
});

test('R136 compact quantized avatar pose round-trips within +-1 deg', () => {
  const pose = sculptPose({ base: 'sphere' });
  pose[0] = [12.4, -45.7, 3.2];
  pose[1] = [28.1, 64.9, -18.3];
  pose[2] = [120, -135, 0];

  const packed = encodeAvatarPose(pose);
  assert.equal(packed.length, sculptJoints.length * 3);
  assert.ok(packed.every(v => Number.isInteger(v) && v >= -127 && v <= 127));

  const decoded = decodeAvatarPose(packed, sculptJoints.length);
  assert.equal(decoded.length, sculptJoints.length);
  assert.ok(Math.abs(decoded[0][0] - 12) <= 1);
  assert.ok(Math.abs(decoded[0][1] - (-46)) <= 1);
  assert.equal(decoded[2][1], -127, 'values clamped safely to Int8 range');
});
