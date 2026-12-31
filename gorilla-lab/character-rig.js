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
