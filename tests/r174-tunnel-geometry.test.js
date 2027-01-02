import test from 'node:test';
import assert from 'node:assert/strict';
import {
  shaftGeometry,
  shaftBoxSpecs,
  tunnelGeometry,
  tunnelBoxSpecs,
  decorPrimitiveGeometry,
} from '../gorilla-lab/texture-geometry.js';
import { parseMap } from '../gorilla-lab/map-format.js';

function assertFiniteUnitNormalsAndUVs(geo, label) {
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  const idx = geo.index;

  assert.ok(pos && pos.count > 0, `${label}: missing positions`);
  assert.ok(nrm && nrm.count === pos.count, `${label}: normals count mismatch`);
  assert.ok(uv && uv.count === pos.count, `${label}: uvs count mismatch`);
  assert.ok(idx && idx.count % 3 === 0, `${label}: invalid index buffer`);

  const tris = idx.count / 3;
  assert.ok(tris > 0 && tris <= 240, `${label}: triangle count ${tris} exceeds budget`);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z), `${label}: non-finite position at ${i}`);

    const nx = nrm.getX(i), ny = nrm.getY(i), nz = nrm.getZ(i);
    const nl = Math.hypot(nx, ny, nz);
    assert.ok(Number.isFinite(nl) && Math.abs(nl - 1) < 1e-3, `${label}: non-unit normal at ${i} (len=${nl})`);

    const u = uv.getX(i), v = uv.getY(i);
    assert.ok(Number.isFinite(u) && Number.isFinite(v), `${label}: non-finite UV at ${i}`);
    assert.ok(u >= -1e-6 && u <= 1 + 1e-6, `${label}: u out of [0,1] at ${i}: ${u}`);
    assert.ok(v >= -1e-6 && v <= 1 + 1e-6, `${label}: v out of [0,1] at ${i}: ${v}`);
  }
}

test('shaftGeometry is ultra-lightweight, hollow, and has valid normals and [0,1] UVs', () => {
  const w = 4, h = 10, d = 4;
  const geo = shaftGeometry(w, h, d);
  assertFiniteUnitNormalsAndUVs(geo, 'shaftGeometry');
  assert.equal(geo.index.count / 3, 128);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getZ(i));
    assert.ok(r >= w * 0.459 && r <= w * 0.541, `shaft vertex radius ${r} should stay on wall/rim shell`);
  }

  // Confirm triangle winding matches declared normal orientation
  const idx = geo.index;
  const nrm = geo.attributes.normal;
  for (let t = 0; t < idx.count; t += 3) {
    const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2);
    const ux = pos.getX(b) - pos.getX(a), uy = pos.getY(b) - pos.getY(a), uz = pos.getZ(b) - pos.getZ(a);
    const vx = pos.getX(c) - pos.getX(a), vy = pos.getY(c) - pos.getY(a), vz = pos.getZ(c) - pos.getZ(a);
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    const dot = fx * nrm.getX(a) + fy * nrm.getY(a) + fz * nrm.getZ(a);
    assert.ok(dot > 0, `shaft triangle ${t / 3} winding opposes vertex normal (dot=${dot})`);
  }

  const viaDispatch = decorPrimitiveGeometry('shaft', w, h, d);
  assert.equal(viaDispatch.index.count / 3, 128);
  geo.dispose();
  viaDispatch.dispose();
});

test('tunnelGeometry is ultra-lightweight, hollow, and has valid normals and [0,1] UVs', () => {
  const w = 4, h = 3.5, d = 12;
  const geo = tunnelGeometry(w, h, d);
  assertFiniteUnitNormalsAndUVs(geo, 'tunnelGeometry');
  assert.equal(geo.index.count / 3, 128);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const rn = Math.hypot(pos.getX(i) / (w * 0.5), pos.getY(i) / (h * 0.5));
    assert.ok(rn >= 0.919 && rn <= 1.081, `tunnel normalized radius ${rn} should stay on wall/rim shell`);
  }

  // Confirm triangle winding matches declared normal orientation
  const idx = geo.index;
  const nrm = geo.attributes.normal;
  for (let t = 0; t < idx.count; t += 3) {
    const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2);
    const ux = pos.getX(b) - pos.getX(a), uy = pos.getY(b) - pos.getY(a), uz = pos.getZ(b) - pos.getZ(a);
    const vx = pos.getX(c) - pos.getX(a), vy = pos.getY(c) - pos.getY(a), vz = pos.getZ(c) - pos.getZ(a);
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    const dot = fx * nrm.getX(a) + fy * nrm.getY(a) + fz * nrm.getZ(a);
    assert.ok(dot > 0, `tunnel triangle ${t / 3} winding opposes vertex normal (dot=${dot})`);
  }

  const viaDispatch = decorPrimitiveGeometry('tunnel', w, h, d);
  assert.equal(viaDispatch.index.count / 3, 128);
  geo.dispose();
  viaDispatch.dispose();
});

test('shaftBoxSpecs and tunnelBoxSpecs form hollow perimeter rings with open centers', () => {
  const sSpecs = shaftBoxSpecs(6, 12, 6);
  assert.equal(sSpecs.length, 12);
  for (const box of sSpecs) {
    const r = Math.hypot(box.x, box.z);
    assert.ok(r > 2.9 && r < 3.1, `shaft ring box center radius ${r} expected ~3.0`);
    assert.ok(r - box.d * 0.5 >= 2.7, 'shaft inner face must stay clear of hollow center');
    assert.equal(box.h, 12);
    assert.ok(Number.isFinite(box.yaw));
  }

  const tSpecs = tunnelBoxSpecs(4, 4, 10);
  assert.equal(tSpecs.length, 12);
  for (const box of tSpecs) {
    const r = Math.hypot(box.x, box.y);
    assert.ok(r > 1.9 && r < 2.1, `tunnel ring box center radius ${r} expected ~2.0`);
    assert.ok(r - box.h * 0.5 >= 1.8, 'tunnel inner face must stay clear of hollow center');
    assert.equal(box.d, 10);
    assert.ok(Number.isFinite(box.roll));
  }
});

test('parseMap preserves primitive shaft and tunnel', () => {
  const parsed = parseMap({
    format: 'gorilla-lab-map',
    version: 1,
    name: 'Test puits et tunnel',
    pieces: [
      { name: 'Puits', primitive: 'shaft', x: 0, y: 0, z: 0, w: 4, h: 8, d: 4 },
      { name: 'Tunnel', primitive: 'tunnel', x: 6, y: 2, z: 0, w: 4, h: 4, d: 10 },
    ],
  });
  assert.equal(parsed.pieces[0].primitive, 'shaft');
  assert.equal(parsed.pieces[1].primitive, 'tunnel');
});
