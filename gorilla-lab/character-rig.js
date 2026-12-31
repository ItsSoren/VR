// Shared bridge between legacy part-based avatars (avatar-rig.js) and sculpted entities (sculpt-format.js).
import * as T from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { avatarJoints, normalizeAvatarRig } from './avatar-rig.js';
import {
  maxAvatarVrVertices,
  maxSculptVertices,
  normalizeAvatarMeta,
  normalizeSculpt,
  sculptJoints,
  sculptPose,
  sculptRigJoints,
} from './sculpt-format.js';

import { applySculptPose, sculptRig } from './sculpt-rig.js';

export const equippedSculptAvatarKey = 'gorilla-lab-equipped-avatar';
const jointIndexByName = new Map(sculptJoints.map(([name], index) => [name, index]));

// Canonical mapping from legacy avatarJoints keys to sculptJoints indices.
export const avatarToSculptJointIndex = Object.freeze({
  torso: jointIndexByName.get('Torse'),
  head: jointIndexByName.get('Tete'),
  leftArm: jointIndexByName.get('Epaule G'),
  leftForearm: jointIndexByName.get('Coude G'),
  leftHand: jointIndexByName.get('Poignet G'),
  leftFinger1: jointIndexByName.get('Doigt 1 G'),
  leftFinger2: jointIndexByName.get('Doigt 2 G'),
  leftFinger3: jointIndexByName.get('Doigt 3 G'),
  rightArm: jointIndexByName.get('Epaule D'),
  rightForearm: jointIndexByName.get('Coude D'),
  rightHand: jointIndexByName.get('Poignet D'),
  rightFinger1: jointIndexByName.get('Doigt 1 D'),
  rightFinger2: jointIndexByName.get('Doigt 2 D'),
  rightFinger3: jointIndexByName.get('Doigt 3 D'),
});

export const sculptToAvatarJointKey = Object.freeze(
  Object.fromEntries(Object.entries(avatarToSculptJointIndex).map(([key, index]) => [index, key]))
);

export const headJointIndex = jointIndexByName.get('Tete');
export const legJointIndices = Object.freeze(
  ['Hanche G', 'Genou G', 'Pied G', 'Hanche D', 'Genou D', 'Pied D'].map(name => jointIndexByName.get(name))
);

export function vrAvatarBudgetReport(sculpt) {
  const vertices = Math.floor((sculpt?.vertices?.length ?? 0) / 3);
  const recommended = maxAvatarVrVertices;
  return {
    vertices,
    recommended,
    overBudget: vertices > recommended,
    ratio: recommended > 0 ? vertices / recommended : 0,
  };
}

function makePartGeometry(part) {
  const sx = Math.max(0.01, Number(part?.scale?.[0]) || 0.2);
  const sy = Math.max(0.01, Number(part?.scale?.[1]) || 0.2);
  const sz = Math.max(0.01, Number(part?.scale?.[2]) || 0.2);
  let geo;
  if (part?.shape === 'box') geo = new T.BoxGeometry(sx, sy, sz, 1, 1, 1);
  else if (part?.shape === 'cylinder') geo = new T.CylinderGeometry(sx * 0.5, sx * 0.5, sy, 8, 1);
  else geo = new T.SphereGeometry(0.5, 8, 6).scale(sx, sy, sz);

  const rx = T.MathUtils.degToRad(Number(part?.rotation?.[0]) || 0);
  const ry = T.MathUtils.degToRad(Number(part?.rotation?.[1]) || 0);
  const rz = T.MathUtils.degToRad(Number(part?.rotation?.[2]) || 0);
  const matrix = new T.Matrix4().compose(
    new T.Vector3(
      Number(part?.position?.[0]) || 0,
      (Number(part?.position?.[1]) || 0) + 0.92,
      Number(part?.position?.[2]) || 0
    ),
    new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz, 'XYZ')),
    new T.Vector3(1, 1, 1)
  );
  geo.applyMatrix4(matrix);
  geo.deleteAttribute('normal');
  geo.deleteAttribute('uv');
  return geo.index ? geo.toNonIndexed() : geo;
}

/**
 * Converts a legacy part-based avatar model (modelPack kind='avatar') into a normalized
 * unified sculpt character with usage='avatar' and mapped skeleton pivots.
 */
export function avatarPartsToSculpt(model) {
  const parts = Array.isArray(model?.parts) ? model.parts : [];
  if (!parts.length) return null;

  const tempGeos = parts.map(makePartGeometry);
  const merged = mergeGeometries(tempGeos, false);
  for (const g of tempGeos) g.dispose();
  if (!merged) return null;

  const indexed = mergeVertices(merged, 0.002);
  merged.dispose();

  const posArr = indexed.attributes.position.array;
  const vertCount = indexed.attributes.position.count;
  const idxArr = indexed.index ? Array.from(indexed.index.array) : [];
  indexed.dispose();

  if (vertCount > maxSculptVertices || idxArr.length < 12) return null;

  // Map legacy avatarRig pivots (centered around head y=0) into sculpt space (feet ~y=0, head ~y=1.18).
  const legacyRig = normalizeAvatarRig(model.avatarRig);
  const pivots = sculptJoints.map(([, , fallback]) => [...fallback]);
  for (const [legacyKey, sculptIdx] of Object.entries(avatarToSculptJointIndex)) {
    const p = legacyRig[legacyKey]?.pivot;
    if (Array.isArray(p) && p.length === 3 && Number.isInteger(sculptIdx)) {
      pivots[sculptIdx] = [p[0], p[1] + 0.92, p[2]];
    }
  }

  const torsoPart = parts.find(p => p.avatarJoint === 'torso') ?? parts[0];
  const color = typeof torsoPart?.color === 'string' && /^#[0-9a-f]{6}$/i.test(torsoPart.color)
    ? torsoPart.color.toLowerCase()
    : '#6e4b58';

  // Ensure every joint exists in avatarJoints (sanity guarantee).
  const validPivots = pivots.map((pt, idx) => (
    sculptToAvatarJointKey[idx] && !Object.hasOwn(avatarJoints, sculptToAvatarJointKey[idx])
      ? sculptJoints[idx][2]
      : pt
  ));

  return normalizeSculpt({
    base: 'sphere',
    usage: 'avatar',
    avatarMeta: normalizeAvatarMeta(model.avatarMeta),
    color,
    vertices: Array.from(posArr, n => Math.round(n * 1000)),
    indices: idxArr,
    pivots: validPivots,
    clips: [[], [], [], []],
    contact: 'animate',
  });
}

const _euler = new T.Euler(0, 0, 0, 'YXZ');
const clampDeg = v => Number.isFinite(v) ? Math.max(-140, Math.min(140, v)) : 0;

/**
 * Updates a sculptPose array in-place from live VR/PC head & hand inputs.
 * Keeps output strictly finite and bounded for SkinnedMesh rendering and network packing.
 */
export function poseCharacterFromHands(pose, sculpt, { headQuaternion = null, leftHand = null, rightHand = null } = {}) {
  const joints = sculptRigJoints(sculpt);
  const out = Array.isArray(pose) && pose.length === joints.length ? pose : sculptPose(sculpt);
  const meta = normalizeAvatarMeta(sculpt?.avatarMeta);

  if (headQuaternion) {
    _euler.setFromQuaternion(headQuaternion, 'YXZ');
    const headIdx = headJointIndex;
    out[headIdx][0] = clampDeg(T.MathUtils.radToDeg(_euler.x));
    out[headIdx][1] = clampDeg(T.MathUtils.radToDeg(_euler.y));
    out[headIdx][2] = clampDeg(T.MathUtils.radToDeg(_euler.z));
  }

  for (const [side, hand] of [['G', leftHand], ['D', rightHand]]) {
    if (!hand) continue;
    const prefix = side === 'G' ? 'left' : 'right';
    const armIdx = avatarToSculptJointIndex[prefix + 'Arm'];
    const foreIdx = avatarToSculptJointIndex[prefix + 'Forearm'];
    const wristIdx = avatarToSculptJointIndex[prefix + 'Hand'];
    const reach = Number.isFinite(hand.reach) ? Math.max(0, Math.min(1, hand.reach)) : 0.5;
    out[armIdx][0] = clampDeg((Number(hand.pitch) || 0) - 25 * reach);
    out[armIdx][1] = clampDeg(Number(hand.yaw) || 0);
    out[foreIdx][0] = clampDeg(-55 * (1 - reach * 0.65));
    if (hand.wristEuler) {
      out[wristIdx][0] = clampDeg(T.MathUtils.radToDeg(hand.wristEuler.x || 0));
      out[wristIdx][1] = clampDeg(T.MathUtils.radToDeg(hand.wristEuler.y || 0));
      out[wristIdx][2] = clampDeg(T.MathUtils.radToDeg(hand.wristEuler.z || 0));
    }
    const p = Array.isArray(hand.pressure) ? hand.pressure : [0, 0, 0];
    for (let f = 1; f <= 3; f++) {
      const fIdx = avatarToSculptJointIndex[prefix + 'Finger' + f];
      const curl = Math.max(0, Math.min(1, Number(p[Math.min(2, f - 1)]) || 0));
      out[fIdx][0] = clampDeg(curl * 95);
    }
  }

  if (meta.hideLegsInGorillaMode) {
    for (const idx of legJointIndices) {
      out[idx][0] = 0;
      out[idx][1] = 0;
      out[idx][2] = 0;
    }
  }

  return out;
}

/**
 * Returns the dominant bone index for each vertex in a skinned BufferGeometry.
 */
export function dominantBoneIndices(geometry) {
  const skinIndex = geometry?.attributes?.skinIndex;
  const skinWeight = geometry?.attributes?.skinWeight;
  if (!skinIndex || !skinWeight) return new Int16Array(0);
  const count = skinIndex.count;
  const out = new Int16Array(count);
  for (let i = 0; i < count; i++) {
    let bestBone = skinIndex.getX(i);
    let bestWeight = skinWeight.getX(i);
    const wy = skinWeight.getY(i);
    if (wy > bestWeight) { bestWeight = wy; bestBone = skinIndex.getY(i); }
    const wz = skinWeight.getZ(i);
    if (wz > bestWeight) { bestWeight = wz; bestBone = skinIndex.getZ(i); }
    const ww = skinWeight.getW(i);
    if (ww > bestWeight) { bestBone = skinIndex.getW(i); }
    out[i] = bestBone;
  }
  return out;
}

function filterTriangles(sourceIndex, dominant, excludedBones) {
  if (!sourceIndex || !excludedBones.size) return Array.from(sourceIndex ?? []);
  const kept = [];
  for (let i = 0; i < sourceIndex.length; i += 3) {
    const a = sourceIndex[i];
    const b = sourceIndex[i + 1];
    const c = sourceIndex[i + 2];
    if (excludedBones.has(dominant[a]) || excludedBones.has(dominant[b]) || excludedBones.has(dominant[c])) {
      continue;
    }
    kept.push(a, b, c);
  }
  return kept.length >= 3 ? kept : Array.from(sourceIndex);
}

/**
 * Builds a runtime SkinnedMesh avatar from a unified sculpt record.
 * Supports zero-shader-cost VR first-person head hiding and Gorilla Tag legless mode.
 */
export function createSculptedAvatarInstance(sculpt) {
  const meta = normalizeAvatarMeta(sculpt?.avatarMeta);
  const rig = sculptRig(sculpt);
  const mesh = rig.mesh;
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const geometry = mesh.geometry;
  const baseIndex = geometry.index ? Array.from(geometry.index.array) : [];
  const dominant = dominantBoneIndices(geometry);
  const legSet = new Set(meta.hideLegsInGorillaMode ? legJointIndices : []);
  const fpSet = new Set(legSet);
  if (meta.hideHeadInFirstPerson) fpSet.add(headJointIndex);

  const thirdPersonIndex = legSet.size ? filterTriangles(baseIndex, dominant, legSet) : baseIndex;
  const firstPersonIndex = fpSet.size ? filterTriangles(baseIndex, dominant, fpSet) : thirdPersonIndex;
  const hasGroups = Array.isArray(geometry.groups) && geometry.groups.length > 0;
  let isFirstPerson = false;

  if (!hasGroups && thirdPersonIndex.length !== baseIndex.length) {
    geometry.setIndex(thirdPersonIndex);
  }

  const root = new T.Group();
  root.add(mesh);
  const pose = sculptPose(sculpt);
  const headPivot = new T.Vector3(...(sculpt?.pivots?.[headJointIndex] ?? sculptJoints[headJointIndex][2]));
  const budget = vrAvatarBudgetReport(sculpt);

  function setFirstPerson(enabled) {
    const next = Boolean(enabled);
    if (next === isFirstPerson) return;
    isFirstPerson = next;
    if (hasGroups) {
      // Preserve multi-material groups safely: toggle head bone scale when grouped.
      const headBone = rig.bones[headJointIndex];
      if (headBone && meta.hideHeadInFirstPerson) headBone.scale.setScalar(next ? 0.0001 : 1);
    } else if (meta.hideHeadInFirstPerson) {
      geometry.setIndex(next ? firstPersonIndex : thirdPersonIndex);
    }
  }

  function updateFromHands(inputs) {
    poseCharacterFromHands(pose, sculpt, inputs);
    applySculptPose(rig, pose);
  }

  return {
    root,
    mesh,
    rig,
    pose,
    headPivot,
    budget,
    meta,
    thirdPersonTriangles: Math.floor(thirdPersonIndex.length / 3),
    firstPersonTriangles: Math.floor(firstPersonIndex.length / 3),
    setFirstPerson,
    updateFromHands,
    dispose() {
      root.removeFromParent();
      rig.dispose();
    },
  };
}

/**
 * Compact quantized pose encoding (Int8 degrees clamped to -127..127, 3 bytes per bone)
 * for lightweight multiplayer avatar replication.
 */
export function encodeAvatarPose(pose) {
  if (!Array.isArray(pose)) return [];
  const packed = [];
  for (let i = 0; i < pose.length; i++) {
    const v = pose[i] ?? [0, 0, 0];
    packed.push(
      Math.max(-127, Math.min(127, Math.round(Number(v[0]) || 0))),
      Math.max(-127, Math.min(127, Math.round(Number(v[1]) || 0))),
      Math.max(-127, Math.min(127, Math.round(Number(v[2]) || 0)))
    );
  }
  return packed;
}

export function decodeAvatarPose(packed, jointCount = sculptJoints.length) {
  const out = Array.from({ length: jointCount }, () => [0, 0, 0]);
  if (!Array.isArray(packed)) return out;
  for (let i = 0; i < jointCount; i++) {
    const o = i * 3;
    if (o + 2 >= packed.length) break;
    out[i][0] = Math.max(-127, Math.min(127, Number(packed[o]) || 0));
    out[i][1] = Math.max(-127, Math.min(127, Number(packed[o + 1]) || 0));
    out[i][2] = Math.max(-127, Math.min(127, Number(packed[o + 2]) || 0));
  }
  return out;
}
