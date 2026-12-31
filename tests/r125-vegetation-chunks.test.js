import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {parseMap} from '../gorilla-lab/map-format.js';
import {normalizeTerrainRule, resolveVegetationChunks, terrainVegetation, updateVegetationVisibility, disposeVegetation, applyTerrainProjection} from '../gorilla-lab/terrain-edit.js';

test('resolveVegetationChunks supports auto scaling and custom 1..12 grid sizes', () => {
  assert.equal(resolveVegetationChunks({}, 120), 1);
  assert.equal(resolveVegetationChunks({}, 500), 2);
  assert.equal(resolveVegetationChunks({}, 3000), 4);
  assert.equal(resolveVegetationChunks({}, 12000), 6);
  assert.equal(resolveVegetationChunks({chunks: 1}, 12000), 1);
  assert.equal(resolveVegetationChunks({chunks: 4}, 50), 4);
  assert.equal(resolveVegetationChunks({chunks: 99}, 50), 12);

  const rule = normalizeTerrainRule({kind: 'grass', chunks: 4, viewDistance: 25});
  assert.equal(rule.chunks, 4);
  assert.equal(rule.viewDistance, 25);
});

test('terrainVegetation splits instances into shared-material chunks and culls by viewDistance', () => {
  const map = parseMap({
    format: 'gorilla-lab-map',
    version: 1,
    pieces: [{
      name: 'Forêt',
      w: 100, h: 4, d: 100,
      terrain: {
        detail: 16,
        rules: [{kind: 'grass', density: 0.1, size: 1, chunks: 4, viewDistance: 20}],
      },
    }],
  });
  const piece = map.pieces[0];
  const group = terrainVegetation(piece);
  assert.ok(group.children.length > 1, 'should split into multiple chunks');
  assert.equal(group.userData.distribution[0].chunks, 16);

  // All chunks share the exact same geometry & material instance (zero VRAM duplication).
  const firstGeo = group.children[0].geometry;
  const firstMat = group.children[0].material;
  for (const chunk of group.children) {
    assert.equal(chunk.geometry, firstGeo);
    assert.equal(chunk.material, firstMat);
  }

  // Distance culling: standing in one corner hides far chunks.
  updateVegetationVisibility(group, new T.Vector3(-45, 2, -45), null);
  const visibleCorner = group.children.filter(c => c.visible).length;
  assert.ok(visibleCorner > 0 && visibleCorner < group.children.length,
    `expected partial visibility near corner, got ${visibleCorner}/${group.children.length}`);

  disposeVegetation(group);
});

test('normalizeTerrain preserves custom regolith two-scale projection parameters', () => {
  const map = parseMap({
    format: 'gorilla-lab-map',
    version: 1,
    pieces: [{
      name: 'Terrain régolithe',
      w: 40, h: 4, d: 40,
      terrain: {
        projection: 'regolith',
        regolith: {scale2: 0.25, blend: 0.45, contrast: 0.6, veinScale: 0.12},
      },
    }],
  });
  assert.deepEqual(map.pieces[0].terrain.regolith, {scale2: 0.25, blend: 0.45, contrast: 0.6, veinScale: 0.12});
});

test('regolith tint shader balances color without 1.6x white blowout and clamps contrast', () => {
  const mat = new T.MeshStandardMaterial();
  const piece = {
    w: 40, d: 40,
    terrain: {
      projection: 'regolith',
      regolith: {scale2: 0.8, scale3: 1, blend: 0.1, contrast: 0, veinScale: 0.5, tintNoise: 1, tintColor: '#ffffff'},
    },
  };
  applyTerrainProjection(mat, piece);
  const shader = {
    uniforms: {},
    vertexShader: '#include <begin_vertex>',
    fragmentShader: '#include <map_fragment>\n#include <normal_fragment_maps>',
  };
  mat.onBeforeCompile(shader, null);
  assert.ok(!shader.fragmentShader.includes('regolithTintColor*1.6'), 'must not blow out white tint by 1.6x');
  assert.ok(shader.fragmentShader.includes('clamp(regolithContrast,0.,1.)'), 'must clamp contrast to [0,1]');
  assert.ok(shader.fragmentShader.includes('safeTint'), 'must luminance-balance tint color');
  assert.equal(shader.uniforms.regolithTintNoise.value, 1);
  assert.equal(shader.uniforms.regolithTintColor.value.getHexString(), 'ffffff');
});
