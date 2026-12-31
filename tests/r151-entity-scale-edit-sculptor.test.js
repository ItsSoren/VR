import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as T from 'three';

import { normalizeEntities } from '../gorilla-lab/entity-format.js';
import {
  normalizeSculpt,
  scaleSculpt,
  sculptBounds,
  sculptVertexCounts,
} from '../gorilla-lab/sculpt-format.js';
import { createSculptContactQueries } from '../gorilla-lab/sculpt-contacts.js';
import { reactionInZone } from '../gorilla-lab/sculpt-reactions.js';
import { createEntityVisuals } from '../gorilla-lab/creature-visuals.js';
import { createEntitySimulation } from '../gorilla-lab/creature-runtime.js';
import { entityEditKey, safeUuid } from '../gorilla-lab/editor-entities.js';
import { createStrokeSampler } from '../gorilla-lab/sculpt-brush.js';

function makeSphereSculpt(radiusMm = 500) {
  const count = sculptVertexCounts.sphere;
  const vertices = new Array(count * 3).fill(0);
  // Set a few vertices to create a predictable bounding box
  vertices[0] = radiusMm; vertices[1] = radiusMm; vertices[2] = radiusMm;
  vertices[3] = -radiusMm; vertices[4] = -radiusMm; vertices[5] = -radiusMm;
  return {
    base: 'sphere',
    vertices,
    color: '#62566b',
    pivots: Array.from({ length: 20 }, (_, i) => [0, i * 0.05, 0]),
    subparts: [{
      name: 'Oeil',
      shape: 'sphere',
      pos: [0.1, 1.0, 0.2],
      rot: [0, 0, 0],
      scale: [0.2, 0.2, 0.2],
      color: '#ffffff',
      roughness: 0.3,
      metalness: 0,
      emissive: '#000000',
      emissiveIntensity: 0,
      bone: 0,
    }],
    hitbox: { radius: 0.5, height: 2.0, base: 0.0 },
    contacts: [{
      name: 'Tête',
      bone: 0,
      radius: 0.2,
      length: 0.3,
      offset: [0, 0.5, 0],
      rotation: [0, 0, 0],
      reacts: true,
      directions: [],
    }],
    reactions: [{
      name: 'Proche',
      type: 'proximity',
      direction: 'any',
      radius: 2.0,
      height: 2.5,
      center: [0, 1.0, 0],
      contact: -1,
      cooldown: 1.5,
      actions: [],
    }],
    clips: [
      [{ duration: 0.5, pose: Array.from({ length: 20 }, () => [0, 0, 0]), offsets: Array.from({ length: 20 }, () => [0, 0.2, 0]) }],
      [], [], [],
    ],
    paintZones: [{
      name: 'Zone 1',
      stamps: [[0.2, 0.3, 0.4, 0, 1, 0, 0.1, 0, 0.5, 1, 0, 0]],
    }],
    surfaceStamps: [[0.1, 0.2, 0.3, 0, 0, 1, 0.08, 0, 0.5, 1, 0, 0, 0xff0000]],
    avatarMeta: {
      hideHeadInFirstPerson: true,
      hideLegsInGorillaMode: true,
      handGripOffset: [0.05, 0.0, -0.05],
    },
    contact: 'kill',
  };
}

test('entity-format normalizes uniform scale [0.1, 10] and omits default 1', () => {
  const [def] = normalizeEntities([{ x: 0, y: 0, z: 0 }]);
  assert.equal('scale' in def, false);

  const [one] = normalizeEntities([{ x: 0, y: 0, z: 0, scale: 1 }]);
  assert.equal('scale' in one, false);

  const [tiny] = normalizeEntities([{ x: 0, y: 0, z: 0, scale: 0.01 }]);
  assert.equal(tiny.scale, 0.1);

  const [huge] = normalizeEntities([{ x: 0, y: 0, z: 0, scale: 99 }]);
  assert.equal(huge.scale, 10);

  const [mid] = normalizeEntities([{ x: 0, y: 0, z: 0, scale: 2.3456 }]);
  assert.equal(mid.scale, 2.346);
});

test('scaleSculpt is immutable, returns new stamp arrays, scales spatial fields, and reports clamps', () => {
  const original = makeSphereSculpt(500);
  const origZoneStamps = original.paintZones[0].stamps;
  const origZoneStamp0 = origZoneStamps[0];
  const origSurfaceStamps = original.surfaceStamps;
  const origSurfaceStamp0 = origSurfaceStamps[0];

  const { sculpt: scaled, clamped, warnings } = scaleSculpt(original, 2);
  assert.equal(clamped, false);
  assert.deepEqual(warnings, []);

  // Original untouched
  assert.equal(original.vertices[0], 500);
  assert.equal(original.hitbox.radius, 0.5);
  assert.equal(original.paintZones[0].stamps[0][0], 0.2);

  // New array identities (WeakMap stampBins safety)
  assert.notEqual(scaled.paintZones[0].stamps, origZoneStamps);
  assert.notEqual(scaled.paintZones[0].stamps[0], origZoneStamp0);
  assert.notEqual(scaled.surfaceStamps, origSurfaceStamps);
  assert.notEqual(scaled.surfaceStamps[0], origSurfaceStamp0);

  // Scaled values
  assert.equal(scaled.vertices[0], 1000);
  assert.equal(scaled.pivots[1][1], 0.1);
  assert.deepEqual(scaled.subparts[0].pos, [0.2, 2.0, 0.4]);
  assert.deepEqual(scaled.subparts[0].scale, [0.4, 0.4, 0.4]);
  assert.deepEqual(scaled.hitbox, { radius: 1.0, height: 4.0, base: 0 });
  assert.equal(scaled.contacts[0].radius, 0.4);
  assert.equal(scaled.contacts[0].length, 0.6);
  assert.deepEqual(scaled.contacts[0].offset, [0, 1.0, 0]);
  assert.equal(scaled.reactions[0].radius, 4.0);
  assert.equal(scaled.reactions[0].height, 5.0);
  assert.deepEqual(scaled.reactions[0].center, [0, 2.0, 0]);
  assert.equal(scaled.clips[0][0].offsets[0][1], 0.4);
  assert.equal(scaled.paintZones[0].stamps[0][0], 0.4);
  assert.equal(scaled.paintZones[0].stamps[0][6], 0.2);
  // Normal unchanged
  assert.deepEqual(scaled.paintZones[0].stamps[0].slice(3, 6), [0, 1, 0]);
  assert.equal(scaled.surfaceStamps[0][6], 0.16);
  assert.deepEqual(scaled.avatarMeta.handGripOffset, [0.1, 0, -0.1]);

  // Clamp warning when exceeding ±3m or stamp radius [0.015, 0.45]
  const big = scaleSculpt(original, 10);
  assert.equal(big.clamped, true);
  assert.ok(big.warnings.includes('vertices'));
  assert.ok(big.warnings.includes('stampRadius'));
  assert.equal(big.sculpt.vertices[0], 3000);
  assert.equal(big.sculpt.paintZones[0].stamps[0][6], 0.45);

  // sculptBounds reports accurate dimensions in meters
  const bounds = sculptBounds(scaled);
  assert.deepEqual(bounds.size, [2, 2, 2]);
});

test('sculpt-contacts and sculpt-reactions scale with entity.scale', () => {
  const queries = createSculptContactQueries();
  const bone = new T.Object3D();
  bone.position.set(0, 1, 0);
  bone.updateMatrixWorld(true);
  const volumes = [{ name: 'T', bone: 0, radius: 0.2, length: 0.2, offset: [0, 0, 0], rotation: [0, 0, 0], reacts: true, directions: [] }];

  // At scale 1, point at y=2.1 is outside (bone at 1, halfLen 0.1, radius 0.2 -> max y 1.3)
  assert.equal(queries.contact(volumes, [bone], { x: 0, y: 0, z: 0, yaw: 0, scale: 1 }, new T.Vector3(0, 2.1, 0)), -1);
  // At scale 2, bone offset scaled -> center at y=2, halfLen 0.2, radius 0.4 -> covers y=2.1
  assert.equal(queries.contact(volumes, [bone], { x: 0, y: 0, z: 0, yaw: 0, scale: 2 }, new T.Vector3(0, 2.1, 0)), 0);

  const rule = { direction: 'any', center: [0, 1, 0], height: 1, radius: 1 };
  assert.equal(reactionInZone(rule, { x: 0, y: 0, z: 0, yaw: 0, scale: 1 }, { x: 1.5, y: 2.0, z: 0 }), false);
  assert.equal(reactionInZone(rule, { x: 0, y: 0, z: 0, yaw: 0, scale: 2 }, { x: 1.5, y: 2.0, z: 0 }), true);
});

test('creature-visuals applies entity scale in make() and preview draw(animate=false)', () => {
  const scene = new T.Scene();
  const visuals = createEntityVisuals(scene);
  const defs = [{ id: 1, look: 'sentinelle', x: 0, y: 0, z: 0, yaw: 0, scale: 2.5 }];
  visuals.set(defs);
  visuals.draw(defs.map(d => ({ ...d, state: 0 })), 0, [], [], false);
  const root = scene.children.find(c => c.userData?.entityId === 1);
  assert.ok(root);
  assert.equal(root.scale.x, 2.5);
  assert.equal(root.scale.y, 2.5);
  assert.equal(root.scale.z, 2.5);

  // Live update to scale 0.5 while animate=false
  visuals.draw([{ ...defs[0], scale: 0.5, state: 0 }], 0, [], [], false);
  assert.equal(root.scale.x, 0.5);
  visuals.clear();
});

test('creature-runtime propagates entity scale onto poses and scales broadphase cutoff', () => {
  const sim = createEntitySimulation(() => {});
  sim.set([{
    id: 1,
    name: 'Colosse',
    look: 'sentinelle',
    x: 0, y: 0, z: 0, yaw: 0,
    scale: 3,
    speed: 1.5, sight: 10,
    route: [],
  }]);
  assert.equal(sim.poses[0].scale, 3);

  const src = fs.readFileSync(path.resolve('gorilla-lab/creature-runtime.js'), 'utf8');
  assert.match(src, /distance\(e,player\)>12\*entityScale\(e\)/);
});

test('safeUuid works when crypto.randomUUID is unavailable and entityEditKey is exported', () => {
  assert.equal(entityEditKey, 'gorilla-lab-edit-map-entity');
  const origCrypto = globalThis.crypto;
  Object.defineProperty(globalThis, 'crypto', { value: {}, configurable: true });
  try {
    const id = safeUuid();
    assert.equal(typeof id, 'string');
    assert.ok(id.startsWith('ent-'));
    assert.ok(id.length > 8);
  } finally {
    Object.defineProperty(globalThis, 'crypto', { value: origCrypto, configurable: true });
  }
});

test('entity-sculptor wires R151 sub-tabs, view settings popover, R152/R153 engine, and scaleSculpt (no style.cssText)', () => {
  const sculptorSrc = fs.readFileSync(path.resolve('gorilla-lab/entity-sculptor.js'), 'utf8');
  assert.doesNotMatch(sculptorSrc, /\.style\.cssText\s*=/);
  assert.match(sculptorSrc, /createViewSettingsPopover/);
  assert.match(sculptorSrc, /setMaskOptions/);
  assert.match(sculptorSrc, /es-sculpt-view-settings-slot/);
  assert.match(sculptorSrc, /subtab-brush/);
  assert.match(sculptorSrc, /subtab-objects/);
  assert.match(sculptorSrc, /subtab-mesh/);
  assert.match(sculptorSrc, /subtab-identity/);
  assert.match(sculptorSrc, /subtab-textures/);
  assert.match(sculptorSrc, /snakeHook/);
  assert.match(sculptorSrc, /clayStrips/);
  assert.match(sculptorSrc, /crease/);
  assert.match(sculptorSrc, /flatten/);
  assert.match(sculptorSrc, /inflate/);
  assert.match(sculptorSrc, /createStrokeSampler/);
  assert.match(sculptorSrc, /createSculptDeltaHistory/);
  assert.match(sculptorSrc, /applySculptPositionsInPlace/);
  assert.match(sculptorSrc, /createBrushRingPreview/);
  assert.match(sculptorSrc, /maxExtent:\s*3/);
  assert.match(sculptorSrc, /apply-map/);
  assert.match(sculptorSrc, /scaleSculpt/);
  assert.match(sculptorSrc, /entityEditKey/);
  // R151 review fixes: lazy-mouse sampler actually consumed in pointermove,
  // tangent passed to shapeSculpt for clayStrips, and beforeTopology captured before addDetail.
  assert.match(sculptorSrc, /strokeSampler\.sample\(/);
  assert.match(sculptorSrc, /\.\.\.\(tangent\?\{tangent\}:\{\}\)/);
  assert.match(sculptorSrc, /const beforeTopology=snapshot\(\);/);
});

test('createStrokeSampler enforces lazy-mouse deadzone and world-space spacing', () => {
  const sampler = createStrokeSampler({ spacing: 0.05, lazyRadius: 0.1 });
  sampler.reset(new T.Vector3(0, 0, 0));
  // Inside deadzone (0.08 < 0.1): no stamps emitted
  assert.deepEqual(sampler.sample(new T.Vector3(0.08, 0, 0)), []);
  // Pull past deadzone to 0.22: anchor moves to 0.12 -> emits stamps at 0.05 and 0.10
  const emitted = sampler.sample(new T.Vector3(0.22, 0, 0));
  assert.equal(emitted.length, 2);
  assert.ok(Math.abs(emitted[0].x - 0.05) < 1e-6);
  assert.ok(Math.abs(emitted[1].x - 0.10) < 1e-6);
});

test('R153.1 startup guards: editor attachGizmo safe before init, sculptor material/sculptPreviewDirty declared before viewSettings, popover in viewport header', () => {
  const editorSrc = fs.readFileSync(path.resolve('gorilla-lab/editor.js'), 'utf8');
  assert.match(editorSrc, /function attachGizmo\(\)\s*\{\s*if\(!gizmoReady\|\|!map\)return;/);
  const readySetIdx = editorSrc.indexOf('gizmoReady = true;');
  const spawnAddIdx = editorSrc.indexOf('scene.add(spawn);');
  assert.ok(spawnAddIdx > 0 && readySetIdx > spawnAddIdx, 'gizmoReady must be enabled only after spawn/gizmo/group exist');

  const sculptorSrc = fs.readFileSync(path.resolve('gorilla-lab/entity-sculptor.js'), 'utf8');
  const matDeclIdx = sculptorSrc.indexOf('const material=new T.MeshStandardMaterial(');
  const dirtyDeclIdx = sculptorSrc.indexOf('sculptPreviewDirty=false;');
  const vsInitIdx = sculptorSrc.indexOf('const viewSettings=createViewSettingsPopover(');
  const vsApplyIdx = sculptorSrc.indexOf('material.wireframe=Boolean(initialVs.wireframe);');
  assert.ok(matDeclIdx > 0 && vsInitIdx > matDeclIdx, 'material must be declared before createViewSettingsPopover');
  assert.ok(dirtyDeclIdx > 0 && vsInitIdx > dirtyDeclIdx, 'sculptPreviewDirty must be declared before createViewSettingsPopover');
  assert.ok(vsApplyIdx > matDeclIdx, 'material must be declared before initialVs wireframe assignment');

  assert.match(sculptorSrc, /views\.querySelector\('\.es-sculpt-view-settings-slot'\)/);
  assert.doesNotMatch(sculptorSrc, /toolbar\.querySelector\('\.es-sculpt-view-settings-slot'\)/);
  assert.match(sculptorSrc, /<button data-view="fit">Tout voir<\/button><span class="es-sculpt-view-settings-slot"><\/span>/);
  assert.match(sculptorSrc, /data-subtab="objects"[^>]*>Objets \/ Kit<\/button>/);

  // R153.1 review fix: initial activeBrush must exist in brushes (was stale 'hook' -> undefined[3] crash).
  const brushMatch = sculptorSrc.match(/let activeBrush='([^']+)'/);
  assert.ok(brushMatch, 'activeBrush declaration missing');
  const brushesBlock = sculptorSrc.match(/const brushes=\[([\s\S]*?)\];/);
  assert.ok(brushesBlock, 'brushes array missing');
  assert.ok(
    new RegExp(`\\['${brushMatch[1]}',`).test(brushesBlock[1]),
    `initial activeBrush '${brushMatch[1]}' must be declared in brushes`
  );
  assert.match(sculptorSrc, /const info=brushes\.find\(\(\[name\]\)=>name===key\)\?\?brushes\[0\];/);
});
