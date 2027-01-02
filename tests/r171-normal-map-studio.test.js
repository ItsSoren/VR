import test from 'node:test';
import assert from 'node:assert/strict';

import {
  maxNormalStrength,
  paintNormalStroke,
  scaleNormalStrength,
  invertNormalMap,
  renderNormalLightingPreview,
} from '../gorilla-lab/normal-map-studio.js';

function makeFlatNormals(width, height) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = 128;
    pixels[i + 1] = 128;
    pixels[i + 2] = 255;
    pixels[i + 3] = 255;
  }
  return pixels;
}

function readNormal(pixels, width, x, y) {
  const i = (y * width + x) * 4;
  const nx = (pixels[i] / 255) * 2 - 1;
  const ny = (pixels[i + 1] / 255) * 2 - 1;
  const nz = (pixels[i + 2] / 255) * 2 - 1;
  return { nx, ny, nz, a: pixels[i + 3], len: Math.hypot(nx, ny, nz) };
}

test('maxNormalStrength is 12', () => {
  assert.equal(maxNormalStrength, 12);
});

test('paintNormalStroke bump raises outward radial normals and stays unit-normalized with nz >= 0.08', () => {
  const w = 32;
  const h = 32;
  const pixels = makeFlatNormals(w, h);
  paintNormalStroke(pixels, w, h, 16, 16, 8, 'bump', 0.8);

  const right = readNormal(pixels, w, 20, 16);
  const left = readNormal(pixels, w, 12, 16);
  const down = readNormal(pixels, w, 16, 20);
  const up = readNormal(pixels, w, 16, 12);

  assert.ok(right.nx > 0.1, `expected right.nx > 0.1, got ${right.nx}`);
  assert.ok(left.nx < -0.1, `expected left.nx < -0.1, got ${left.nx}`);
  assert.ok(down.ny > 0.1, `expected down.ny > 0.1, got ${down.ny}`);
  assert.ok(up.ny < -0.1, `expected up.ny < -0.1, got ${up.ny}`);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const n = readNormal(pixels, w, x, y);
      assert.equal(n.a, 255);
      assert.ok(n.nz >= 0.079, `nz too low at (${x},${y}): ${n.nz}`);
      assert.ok(Math.abs(n.len - 1) < 0.03, `normal not unit length at (${x},${y}): ${n.len}`);
    }
  }
});

test('paintNormalStroke dent carves inward radial normals', () => {
  const w = 32;
  const h = 32;
  const pixels = makeFlatNormals(w, h);
  paintNormalStroke(pixels, w, h, 16, 16, 8, 'dent', 0.8);

  const right = readNormal(pixels, w, 20, 16);
  const left = readNormal(pixels, w, 12, 16);
  assert.ok(right.nx < -0.1, `expected right.nx < -0.1, got ${right.nx}`);
  assert.ok(left.nx > 0.1, `expected left.nx > 0.1, got ${left.nx}`);
  assert.ok(right.nz >= 0.08);
});

test('paintNormalStroke tilt tilts normals along stroke direction', () => {
  const w = 32;
  const h = 32;
  const pixels = makeFlatNormals(w, h);
  paintNormalStroke(pixels, w, h, 16, 16, 6, 'tilt', 0.9, { dirX: 1, dirY: 0 });

  const center = readNormal(pixels, w, 16, 16);
  assert.ok(center.nx > 0.25, `expected positive nx tilt, got ${center.nx}`);
  assert.ok(Math.abs(center.ny) < 0.05, `expected near-zero ny tilt, got ${center.ny}`);
  assert.ok(Math.abs(center.len - 1) < 0.03);
});

test('paintNormalStroke smooth softens a sharp bump', () => {
  const w = 32;
  const h = 32;
  const pixels = makeFlatNormals(w, h);
  // Create a single strong tilted pixel at center
  const cIdx = (16 * w + 16) * 4;
  pixels[cIdx] = 240;
  pixels[cIdx + 1] = 128;
  pixels[cIdx + 2] = 170;

  const before = readNormal(pixels, w, 16, 16);
  paintNormalStroke(pixels, w, h, 16, 16, 4, 'smooth', 1.0);
  const after = readNormal(pixels, w, 16, 16);

  assert.ok(after.nx < before.nx, `expected smooth to reduce peak nx: ${after.nx} vs ${before.nx}`);
  assert.ok(after.nz >= 0.08);
});

test('paintNormalStroke flatten drives normals back toward neutral (128,128,255)', () => {
  const w = 32;
  const h = 32;
  const pixels = makeFlatNormals(w, h);
  paintNormalStroke(pixels, w, h, 16, 16, 8, 'bump', 1.0);
  paintNormalStroke(pixels, w, h, 16, 16, 8, 'flatten', 1.0);

  const center = (16 * w + 16) * 4;
  assert.equal(pixels[center], 128);
  assert.equal(pixels[center + 1], 128);
  assert.equal(pixels[center + 2], 255);
  assert.equal(pixels[center + 3], 255);
});

test('paintNormalStroke seamless option wraps across edges', () => {
  const w = 32;
  const h = 32;
  const seamlessPx = makeFlatNormals(w, h);
  paintNormalStroke(seamlessPx, w, h, 0, 16, 8, 'bump', 0.8, { seamless: true });
  const wrapped = readNormal(seamlessPx, w, w - 3, 16);
  assert.ok(wrapped.nx < -0.1, `expected wrapped edge bump nx < -0.1, got ${wrapped.nx}`);

  const nonSeamlessPx = makeFlatNormals(w, h);
  paintNormalStroke(nonSeamlessPx, w, h, 0, 16, 8, 'bump', 0.8, { seamless: false });
  const farEdge = readNormal(nonSeamlessPx, w, w - 3, 16);
  assert.ok(Math.abs(farEdge.nx) < 0.01, `expected untouched edge when seamless=false, got ${farEdge.nx}`);
});

test('scaleNormalStrength boosts and softens tangent XY while preserving unit length and nz >= 0.08', () => {
  const w = 16;
  const h = 16;
  const pixels = makeFlatNormals(w, h);
  paintNormalStroke(pixels, w, h, 8, 8, 6, 'bump', 0.6);
  const base = readNormal(pixels, w, 11, 8);

  const boosted = new Uint8ClampedArray(pixels);
  scaleNormalStrength(boosted, w, h, 1.5);
  const boostN = readNormal(boosted, w, 11, 8);
  assert.ok(Math.abs(boostN.nx) > Math.abs(base.nx));
  assert.ok(boostN.nz >= 0.079);
  assert.ok(Math.abs(boostN.len - 1) < 0.03);

  const softened = new Uint8ClampedArray(pixels);
  scaleNormalStrength(softened, w, h, 0.6);
  const softN = readNormal(softened, w, 11, 8);
  assert.ok(Math.abs(softN.nx) < Math.abs(base.nx));
  assert.ok(softN.nz >= 0.079);
});

test('invertNormalMap flips tangent XY and keeps B and A=255', () => {
  const w = 2;
  const h = 1;
  const pixels = new Uint8ClampedArray([180, 90, 220, 200, 128, 128, 255, 255]);
  invertNormalMap(pixels, w, h);

  assert.deepEqual(Array.from(pixels), [75, 165, 220, 255, 127, 127, 255, 255]);
});

test('renderNormalLightingPreview writes grayscale relief shading with brighter lit side', () => {
  const w = 32;
  const h = 32;
  const src = makeFlatNormals(w, h);
  const dst = new Uint8ClampedArray(w * h * 4);
  paintNormalStroke(src, w, h, 16, 16, 8, 'bump', 0.9);

  // Light coming from the left (-x)
  renderNormalLightingPreview(src, dst, w, h, [-0.8, 0.0, 0.6]);

  const leftIdx = (16 * w + 12) * 4;
  const rightIdx = (16 * w + 20) * 4;
  // Grayscale check
  assert.equal(dst[leftIdx], dst[leftIdx + 1]);
  assert.equal(dst[leftIdx + 1], dst[leftIdx + 2]);
  assert.equal(dst[leftIdx + 3], 255);
  // Left slope faces (-x) toward light so it should be brighter than right slope (+x)
  assert.ok(dst[leftIdx] > dst[rightIdx], `expected left (${dst[leftIdx]}) > right (${dst[rightIdx]})`);
});
