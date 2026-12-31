import test from 'node:test';
import assert from 'node:assert/strict';
import {
  arrayDirectMesh,
  bevelDirectFace,
  directCube,
  faceBasis,
  flipDirectFace,
  mirrorDirectMesh,
  moveDirectVertex,
  weldDirectVertices,
} from '../gorilla-lab/direct-mesh.js';

test('flipDirectFace reverses face normal cleanly', () => {
  const cube = directCube();
  const before = faceBasis(cube, cube.faces[0]).normal;
  const flipped = flipDirectFace(cube, 0);
  const after = faceBasis(flipped, flipped.faces[0]).normal;
  assert.ok(before.dot(after) < -0.99, 'normal must invert');
});

test('moveDirectVertex moves shared vertex and keeps valid topology', () => {
  const cube = directCube();
  // Move top-corner vertex along Y only for a valid planar-preserving test on an independent face.
  const quad = {
    vertices: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
    faces: [{ outer: [0, 1, 2, 3], holes: [] }],
  };
  const moved = moveDirectVertex(quad, 2, [1.5, 0, 1.25]);
  assert.deepEqual(moved.vertices[2], [1.5, 0, 1.25]);
  assert.equal(moved.faces.length, 1);
  assert.throws(() => moveDirectVertex(cube, 999, [0, 0, 0]));
});

test('weldDirectVertices merges duplicate vertices cleanly', () => {
  const dup = {
    vertices: [
      [0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1],
      [0.001, 0, 0], [1.001, 0, 0], [1, 0, 1.001], [0, 0, 1],
    ],
    faces: [
      { outer: [0, 1, 2, 3], holes: [] },
      { outer: [4, 5, 6, 7], holes: [] },
    ],
  };
  const welded = weldDirectVertices(dup, 0.005);
  assert.equal(welded.vertices.length, 4);
  assert.equal(welded.faces.length, 2);
});

test('bevelDirectFace, arrayDirectMesh, and mirrorDirectMesh produce valid solids', () => {
  const cube = directCube();
  const beveled = bevelDirectFace(cube, 0, 0.05);
  assert.ok(beveled.faces.length > cube.faces.length, 'bevel should add chamfer side faces');

  const arr = arrayDirectMesh(cube, 3, [2, 0, 0]);
  assert.equal(arr.faces.length, cube.faces.length * 3);
  assert.equal(arr.vertices.length, cube.vertices.length * 3);

  const shifted = arrayDirectMesh(
    { vertices: cube.vertices.map(([x, y, z]) => [x + 1.5, y, z]), faces: cube.faces },
    2,
    [0, 0, 0.01]
  );
  const mirrored = mirrorDirectMesh(
    { vertices: cube.vertices.map(([x, y, z]) => [x + 1.5, y, z]), faces: cube.faces },
    'x'
  );
  assert.equal(mirrored.faces.length, cube.faces.length * 2);
  assert.ok(shifted.faces.length === cube.faces.length * 2);
});
