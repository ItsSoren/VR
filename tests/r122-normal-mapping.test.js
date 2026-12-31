import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {heightToNormalMap} from '../gorilla-lab/surface-normal-map.js';
import {parseMap} from '../gorilla-lab/map-format.js';
import {normalizeModelPack} from '../gorilla-lab/model-pack.js';
import {applySurfaceMaterial, normalizeSurfaceMaterial, surfaceMaterialPresets} from '../gorilla-lab/surface-materials.js';

test('Sobel 3x3 normal map wraps seamlessly, supports smoothing and height inversion', () => {
  const w = 4, h = 4;
  const pixels = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = x === 0 ? 0 : x === 1 ? 90 : x === 2 ? 220 : 110;
      const i = (y * w + x) * 4;
      pixels[i] = pixels[i + 1] = pixels[i + 2] = v;
      pixels[i + 3] = 255;
    }
  }
  const upright = heightToNormalMap(pixels, w, h, 3, {smooth: true});
  const inverted = heightToNormalMap(pixels, w, h, 3, {invert: true, smooth: true});
  // Opposite signs on red channel around 128 when inverted
  assert.ok((upright[0] - 128) * (inverted[0] - 128) <= 0);
  assert.notEqual(upright[0], upright[4]);
  // Purely horizontal gradient keeps neutral green (128) across rows
  for (let y = 0; y < h; y++) assert.equal(upright[(y * w) * 4 + 1], 128);
});

test('map-format preserves normalMap and normalStrength on both standard pieces and composite models', () => {
  const tinyNormal = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const model = normalizeModelPack({
    version: 1,
    models: [{id: 'custom-model-r122-arch-test', name: 'Arche test', kind: 'structure', parts: [{shape: 'box', name: 'Bloc', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], color: '#cccccc', normalMap: tinyNormal, normalStrength: 1.5}]}],
  }).models[0];
  assert.equal(model.parts[0].normalMap, tinyNormal);
  assert.equal(model.parts[0].normalStrength, 1.5);
  const map = parseMap(JSON.stringify({
    format: 'gorilla-lab-map',
    version: 1,
    pieces: [
      {name: 'Bloc simple', normalMap: tinyNormal, normalStrength: 2.25},
      {name: 'Modèle composé', model, normalMap: tinyNormal, normalStrength: 1.75},
    ],
  }));
  assert.equal(map.pieces[0].normalMap, tinyNormal);
  assert.equal(map.pieces[0].normalStrength, 2.25);
  assert.equal(map.pieces[1].normalMap, tinyNormal);
  assert.equal(map.pieces[1].normalStrength, 1.75);
});

test('surface materials support PBR prismatic iridescence preset and round-trip cleanly', () => {
  const preset = surfaceMaterialPresets.iridescent;
  assert.ok(preset.iridescence > 0.8);
  const norm = normalizeSurfaceMaterial({...preset, name: 'Prisme R122'});
  assert.equal(norm.iridescence, preset.iridescence);
  assert.equal(norm.iridescenceIOR, preset.iridescenceIOR);

  const physical = new T.MeshPhysicalMaterial();
  applySurfaceMaterial(physical, norm);
  assert.equal(physical.iridescence, preset.iridescence);
  assert.equal(physical.iridescenceIOR, preset.iridescenceIOR);
  physical.dispose();
});
