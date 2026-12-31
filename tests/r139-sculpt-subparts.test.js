import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeSculpt,
  normalizeSculptSubparts,
  sculptJoints,
} from '../gorilla-lab/sculpt-format.js';
import { sculptRig } from '../gorilla-lab/sculpt-rig.js';

test('normalizeSculpt omits empty subparts for legacy compat and validates independent layers', () => {
  const legacy = normalizeSculpt({
    base: 'sphere',
    vertices: new Array(2562 * 3).fill(0),
    clips: [[], [], [], []],
  });
  assert.equal('subparts' in legacy, false);

  const parts = normalizeSculptSubparts([
    {
      name: 'Iris lumineux',
      shape: 'ring',
      pos: [0, 1.2, -0.4],
      rot: [0, 0, 0],
      scale: [0.6, 0.6, 0.2],
      color: '#d94818',
      emissive: '#ff3a14',
      emissiveIntensity: 9, // clamped to 4
      roughness: 0.2,
      bone: 1,
      mirror: true,
    },
    { name: 'Mauvaise forme', shape: 'invalid-shape', bone: 999 },
  ], sculptJoints.length);

  assert.equal(parts.length, 2);
  assert.equal(parts[0].shape, 'ring');
  assert.equal(parts[0].emissiveIntensity, 4);
  assert.equal(parts[0].mirror, true);
  assert.equal(parts[1].shape, 'sphere');
  assert.equal(parts[1].bone, sculptJoints.length - 1);

  const validTex = 'data:image/png;base64,iVBORw0KGgo=';
  const textured = normalizeSculptSubparts([
    { name: 'Œil peint', shape: 'sphere', texture: validTex },
    { name: 'Texture invalide', shape: 'sphere', texture: 'javascript:alert(1)' },
  ], sculptJoints.length);
  assert.equal(textured[0].texture, validTex);
  assert.equal('texture' in textured[1], false);
});

test('sculptRig attaches independent subparts (and X-mirror twins) to target bones and disposes cleanly', () => {
  const sculpt = normalizeSculpt({
    base: 'sphere',
    vertices: new Array(2562 * 3).fill(0),
    clips: [[], [], [], []],
    subparts: [
      { name: 'Sclère', shape: 'sphere', pos: [0, 1.15, 0], scale: [1, 1, 1], color: '#f0ebe3', bone: 1 },
      { name: 'Nerf', shape: 'capsule', pos: [0.35, 1.0, 0.4], scale: [0.2, 0.6, 0.2], color: '#70323c', bone: 0, mirror: true },
    ],
  });
  const rig = sculptRig(sculpt);
  // 1 sclera + 2 mirrored nerves = 3 independent subpart meshes
  assert.equal(rig.subparts.length, 3);
  assert.equal(rig.bones[1].children.filter(c => c.isMesh).length, 1);
  assert.equal(rig.bones[0].children.filter(c => c.isMesh).length, 2);
  rig.dispose();
  assert.equal(rig.bones[1].children.filter(c => c.isMesh).length, 0);
});
