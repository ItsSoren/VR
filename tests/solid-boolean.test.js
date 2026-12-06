import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3} from 'three';
import {combineSolidGeometries} from '../gorilla-lab/solid-boolean.js';

function rayHits(geometry, position, direction) {
  const mesh = new Mesh(geometry, new MeshBasicMaterial({side: DoubleSide}));
  const ray = new Raycaster(new Vector3(...position), new Vector3(...direction));
  return ray.intersectObject(mesh);
}

function volume(geometry) {
  const position = geometry.getAttribute('position');
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  let total = 0;
  for (let i = 0; i < position.count; i += 3) {
    a.fromBufferAttribute(position, i);
    b.fromBufferAttribute(position, i + 1);
    c.fromBufferAttribute(position, i + 2);
    total += a.dot(b.cross(c)) / 6;
  }
  return total;
}

test('subtract opens a passage through a wall and keeps the surrounding faces', () => {
  const wall = new BoxGeometry(6, 4, 1);
  const opening = new BoxGeometry(2, 2, 1);
  const wallPositions = Array.from(wall.getAttribute('position').array);
  const openingPositions = Array.from(opening.getAttribute('position').array);
  // The wall and cutter share both depth planes. Their opposite-facing cut
  // surfaces must carry the cutter's texture coordinates into the aperture.
  const result = combineSolidGeometries(wall, opening, 'subtract');

  assert.equal(rayHits(result, [.2, .3, 5], [0, 0, -1]).length, 0);
  assert.equal(rayHits(result, [2.4, .3, 5], [0, 0, -1]).length, 2);
  const [cut] = rayHits(result, [0, .3, .2], [1, 0, 0]);
  assert.ok(cut);
  assert.equal(cut.point.x, 1);
  assert.equal(cut.face.normal.x, -1);
  assert.ok(Math.abs(cut.uv.x - .3) < 1e-6);
  assert.ok(Math.abs(cut.uv.y - .65) < 1e-6);
  assert.ok(Math.abs(volume(result) - 20) < 1e-6);
  assert.deepEqual(Array.from(wall.getAttribute('position').array), wallPositions);
  assert.deepEqual(Array.from(opening.getAttribute('position').array), openingPositions);
});

test('union removes internal faces where indexed and nonindexed boxes overlap', () => {
  const first = new BoxGeometry(2, 2, 2);
  const second = new BoxGeometry(2, 2, 2).translate(1, 0, 0).toNonIndexed();
  const result = combineSolidGeometries(first, second, 'union');

  assert.ok(Math.abs(volume(result) - 12) < 1e-6);
  assert.deepEqual(rayHits(result, [-5, .15, .3], [1, 0, 0]).map(hit => hit.point.x), [-1, 2]);
});

test('a solid fully removed by subtraction can receive a new union', () => {
  const box = new BoxGeometry(2, 2, 2);
  const empty = combineSolidGeometries(box, box, 'subtract');

  assert.equal(empty.getAttribute('position').count, 0);
  assert.ok(Math.abs(volume(combineSolidGeometries(empty, box, 'union')) - 8) < 1e-6);
});
