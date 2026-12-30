import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {classifyAlphaPixels, applyTextureAlpha, findAlphaBounds} from '../gorilla-lab/texture-alpha.js';
import {normalizeTerrainRule} from '../gorilla-lab/terrain-edit.js';

test('classifyAlphaPixels distinguishes opaque, cutout (fences/grates/decals), and soft translucent textures', () => {
  const opaque = new Uint8ClampedArray([
    255, 255, 255, 255,
    120, 80, 40, 255,
    0, 0, 0, 252,
    20, 30, 40, 255,
  ]);
  assert.equal(classifyAlphaPixels(opaque), 'opaque');

  const cutout = new Uint8ClampedArray([
    255, 255, 255, 255,
    255, 255, 255, 0,
    255, 255, 255, 0,
    255, 255, 255, 255,
  ]);
  assert.equal(classifyAlphaPixels(cutout), 'cutout');

  // Anti-aliased tree/foliage PNG: lots of transparent background, solid leaves, and soft edges.
  // Must stay 'cutout' so crossed billboard planes intersect cleanly with depthWrite=true.
  const foliage = new Uint8ClampedArray([
    255, 255, 255, 0,
    255, 255, 255, 0,
    255, 255, 255, 0,
    255, 255, 255, 0,
    30, 80, 20, 255,
    30, 80, 20, 255,
    30, 80, 20, 255,
    30, 80, 20, 255,
    30, 80, 20, 255,
    30, 80, 20, 120,
    30, 80, 20, 90,
  ]);
  assert.equal(classifyAlphaPixels(foliage), 'cutout');

  const translucent = new Uint8ClampedArray([
    255, 255, 255, 255,
    100, 180, 255, 110,
    100, 180, 255, 140,
    100, 180, 255, 0,
  ]);
  assert.equal(classifyAlphaPixels(translucent), 'translucent');
});

test('applyTextureAlpha configures crisp cutout alphaTest, soft blending, and preserves explicit opacity', () => {
  const grateMat = new T.MeshStandardMaterial();
  assert.equal(applyTextureAlpha(grateMat, 'opaque', T.DoubleSide), false);
  assert.equal(grateMat.alphaTest, 0);

  assert.equal(applyTextureAlpha(grateMat, 'cutout', T.DoubleSide), true);
  assert.equal(grateMat.alphaTest, 0.45);
  assert.equal(grateMat.transparent, false);
  assert.equal(grateMat.depthWrite, true);
  assert.equal(grateMat.side, T.DoubleSide);

  const glassMat = new T.MeshStandardMaterial();
  assert.equal(applyTextureAlpha(glassMat, 'translucent', T.DoubleSide), true);
  assert.equal(glassMat.transparent, true);
  assert.equal(glassMat.depthWrite, false);
  assert.equal(glassMat.alphaTest, 0.01);
  assert.equal(glassMat.side, T.DoubleSide);

  const tintedMat = new T.MeshPhysicalMaterial({opacity: 0.4, transparent: true});
  applyTextureAlpha(tintedMat, 'cutout', T.DoubleSide);
  assert.equal(tintedMat.transparent, true);
  assert.equal(tintedMat.depthWrite, false);
  assert.equal(tintedMat.side, T.DoubleSide);

  grateMat.dispose();
  glassMat.dispose();
  tintedMat.dispose();
});

test('findAlphaBounds crops empty transparent margins and terrain rule preserves groundOffset', () => {
  const w = 4, h = 4;
  const rgba = new Uint8ClampedArray(w * h * 4);
  // Only pixels (1,1) and (2,2) are opaque
  rgba[(1 * w + 1) * 4 + 3] = 255;
  rgba[(2 * w + 2) * 4 + 3] = 255;
  assert.deepEqual(findAlphaBounds(rgba, w, h, 8), {x: 1, y: 1, w: 2, h: 2});
  assert.equal(findAlphaBounds(new Uint8ClampedArray(w * h * 4), w, h, 8), null);

  const sunk = normalizeTerrainRule({kind: 'shrub', groundOffset: -0.45});
  assert.equal(sunk.groundOffset, -0.45);
  const clamped = normalizeTerrainRule({kind: 'shrub', groundOffset: -99});
  assert.equal(clamped.groundOffset, -10);
  const neutral = normalizeTerrainRule({kind: 'shrub', groundOffset: 0});
  assert.equal(neutral.groundOffset, undefined);
});
