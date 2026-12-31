import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {parseMap} from '../gorilla-lab/map-format.js';
import {terrainVegetation, updateVegetationVisibility, disposeVegetation} from '../gorilla-lab/terrain-edit.js';

test('viewDistance=0 automatically follows fogFar + 1m and applies progressive count LOD', () => {
  const map = parseMap({
    format: 'gorilla-lab-map',
    version: 1,
    pieces: [{
      name: 'Forêt LOD',
      w: 120, h: 4, d: 120,
      terrain: {
        detail: 16,
        rules: [{kind: 'grass', density: 0.08, size: 1, chunks: 6}], // viewDistance=0 (auto)
      },
    }],
  });
  const group = terrainVegetation(map.pieces[0]);
  assert.ok(group.children.length >= 9);

  // Without fog (fogFar=0): all chunks visible at full count.
  updateVegetationVisibility(group, new T.Vector3(0, 2, 0), null, 0);
  for (const c of group.children) {
    assert.equal(c.visible, true);
    assert.equal(c.count, c.userData.fullCount);
  }

  // With fogFar=40 -> effective max = 41m: near chunks 100%, mid 45%, far hidden.
  updateVegetationVisibility(group, new T.Vector3(-55, 2, -55), null, 40);
  const hidden = group.children.filter(c => !c.visible).length;
  const thinned = group.children.filter(c => c.visible && c.count < c.userData.fullCount).length;
  const full = group.children.filter(c => c.visible && c.count === c.userData.fullCount).length;
  assert.ok(hidden > 0, 'far chunks beyond fogFar + 1m should be hidden');
  assert.ok(thinned > 0, 'mid/far visible chunks should use reduced LOD count');
  assert.ok(full > 0, 'near chunks should keep full density');

  // R127: VR mode caps auto grass distance at 28m and scales density with lodScale.
  updateVegetationVisibility(group, new T.Vector3(-55, 2, -55), null, 60, null, 1, false);
  const farFogGrass = group.children.filter(c => c.visible).length;
  updateVegetationVisibility(group, new T.Vector3(-55, 2, -55), null, 60, null, 1, true);
  const vrGrassVisible = group.children.filter(c => c.visible).length;
  assert.ok(vrGrassVisible < farFogGrass, 'inVR should cap auto grass cutoff to 28m even with 60m fog');

  const vrBaseTotal = group.children.reduce((sum, c) => sum + (c.visible ? c.count : 0), 0);
  updateVegetationVisibility(group, new T.Vector3(-55, 2, -55), null, 60, null, 0.5, true);
  const vrScaledTotal = group.children.reduce((sum, c) => sum + (c.visible ? c.count : 0), 0);
  assert.ok(vrScaledTotal < vrBaseTotal, 'lodScale < 1 should reduce visible instance count further');

  disposeVegetation(group);
});
