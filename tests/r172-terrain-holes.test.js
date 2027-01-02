import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import {
  normalizeTerrain,
  resizeTerrain,
  isTerrainHole,
  terrainHeight,
  terrainGeometry,
  updateTerrainGeometry,
  terrainCollider,
  sculptTerrain,
  terrainVegetation,
} from '../gorilla-lab/terrain-edit.js';
import { penetration } from '../gorilla-lab/physics.js';
import { createEntitySimulation } from '../gorilla-lab/creature-runtime.js';

function makePiece(overrides = {}) {
  const terrain = normalizeTerrain({
    detail: 8,
    amplitude: 0,
    ...(overrides.terrain ?? {}),
  }, (overrides.w ?? 16) * (overrides.d ?? 16));
  return {
    x: 0,
    y: 0,
    z: 0,
    w: 16,
    d: 16,
    yaw: 0,
    grip: 1,
    gravity: 1,
    bounce: 0,
    material: 'grass',
    ...overrides,
    terrain,
  };
}

test('normalizeTerrain preserves, sorts, dedups, bounds holes and omits when empty', () => {
  const empty = normalizeTerrain({ detail: 4 });
  assert.equal('holes' in empty, false);

  const emptyArr = normalizeTerrain({ detail: 4, holes: [] });
  assert.equal('holes' in emptyArr, false);

  const onlyInvalid = normalizeTerrain({ detail: 4, holes: [-1, 16, 1.5, NaN, '2'] });
  assert.equal('holes' in onlyInvalid, false);

  const cleaned = normalizeTerrain({ detail: 4, holes: [15, 3, 3, -5, 16, 0, 7.2, 7] });
  assert.deepEqual(cleaned.holes, [0, 3, 7, 15]);
});

test('sculptTerrain hole and fill modify holes accurately and return false on no-op', () => {
  const piece = makePiece({ w: 8, d: 8, terrain: { detail: 4 } });
  // Each cell is 2x2; center of cell (col=1, row=1) is at local (-1, -1).
  assert.equal(sculptTerrain(piece, -1, -1, { mode: 'hole', radius: 0.9 }), true);
  assert.deepEqual(piece.terrain.holes, [5]);

  // Repeating the same hole sculpt is a no-op.
  assert.equal(sculptTerrain(piece, -1, -1, { mode: 'hole', radius: 0.9 }), false);
  assert.deepEqual(piece.terrain.holes, [5]);

  // Outside the terrain is a no-op.
  assert.equal(sculptTerrain(piece, 100, 100, { mode: 'hole', radius: 2 }), false);

  // Larger radius adds neighboring cells (both triangle centroids <= 2.5) and keeps array sorted & unique.
  assert.equal(sculptTerrain(piece, -1, -1, { mode: 'hole', radius: 2.5 }), true);
  assert.deepEqual(piece.terrain.holes, [1, 4, 5, 6, 9]);

  // Fill removes cells inside radius.
  assert.equal(sculptTerrain(piece, -1, -1, { mode: 'fill', radius: 0.9 }), true);
  assert.deepEqual(piece.terrain.holes, [1, 4, 6, 9]);

  // Fill remaining holes and confirm key is deleted when empty.
  assert.equal(sculptTerrain(piece, -1, -1, { mode: 'fill', radius: 3 }), true);
  assert.equal('holes' in piece.terrain, false);

  // Fill on empty terrain is a no-op.
  assert.equal(sculptTerrain(piece, 0, 0, { mode: 'fill', radius: 4 }), false);
});

test('terrainGeometry reduces index count by 6 * holeCount (12 * holeCount with thickness)', () => {
  const solid = makePiece({ terrain: { detail: 6 } });
  const solidGeo = terrainGeometry(solid);
  const solidIndexCount = solidGeo.index.count;
  const solidVertCount = solidGeo.attributes.position.count;

  const holed = makePiece({ terrain: { detail: 6, holes: [0, 5, 14, 35] } });
  const holedGeo = terrainGeometry(holed);
  assert.equal(holedGeo.attributes.position.count, solidVertCount);
  assert.equal(holedGeo.index.count, solidIndexCount - 6 * 4);
  assert.doesNotThrow(() => updateTerrainGeometry(holedGeo, holed));

  const thickSolid = makePiece({ terrain: { detail: 6, thickness: 2 } });
  const thickSolidGeo = terrainGeometry(thickSolid);
  const thickHoled = makePiece({ terrain: { detail: 6, thickness: 2, holes: [0, 5, 14, 35] } });
  const thickHoledGeo = terrainGeometry(thickHoled);
  assert.equal(thickHoledGeo.attributes.position.count, thickSolidGeo.attributes.position.count);
  assert.equal(thickHoledGeo.index.count, thickSolidGeo.index.count - 12 * 4);
  assert.doesNotThrow(() => updateTerrainGeometry(thickHoledGeo, thickHoled));
});

test('isTerrainHole, terrainCollider().isHole, and physics penetration respect holes', () => {
  const piece = makePiece({ x: 10, y: 2, z: -4, w: 8, d: 8, terrain: { detail: 4 } });
  // Cell (col=2, row=2) covers local [0, 2) x [0, 2), world [10, 12) x [-4, -2).
  sculptTerrain(piece, 11, -3, { mode: 'hole', radius: 0.9 });
  const collider = terrainCollider(piece, null);

  assert.equal(isTerrainHole(piece, 11, -3), true);
  assert.equal(collider.isHole(11, -3), true);
  assert.equal(isTerrainHole(piece, 9, -3), false);
  assert.equal(collider.isHole(9, -3), false);
  assert.equal(isTerrainHole(piece, 100, 100), false);
  assert.equal(collider.isHole(100, 100), false);

  // terrainHeight still returns mathematical surface height over a hole.
  assert.equal(terrainHeight(piece, 11, -3), 2);

  // Physics penetration skips hole cell and hits solid cell.
  const n = new T.Vector3();
  assert.equal(penetration(new T.Vector3(11, 2.05, -3), 0.3, collider, n), 0);
  assert.ok(penetration(new T.Vector3(9, 2.05, -3), 0.3, collider, n) > 0);
});

test('resizeTerrain preserves hole locations on upscale and downscale', () => {
  const piece = makePiece({ w: 8, d: 8, terrain: { detail: 4, holes: [5] } }); // cell (1,1), center (-1,-1)
  const upscaled = { ...piece, terrain: resizeTerrain(piece.terrain, 8) };
  assert.equal(isTerrainHole(upscaled, -1, -1), true);
  assert.equal(isTerrainHole(upscaled, -1.5, -1.5), true);
  assert.equal(isTerrainHole(upscaled, -0.5, -0.5), true);
  assert.equal(isTerrainHole(upscaled, 2, 2), false);

  const downscaled = { ...piece, terrain: resizeTerrain(upscaled.terrain, 4) };
  assert.equal(isTerrainHole(downscaled, -1, -1), true);
  assert.deepEqual(downscaled.terrain.holes, [5]);

  // Also test with heights array present.
  const withHeights = {
    ...piece,
    terrain: { ...piece.terrain, heights: new Array(25).fill(1) },
  };
  const resizedWithHeights = { ...withHeights, terrain: resizeTerrain(withHeights.terrain, 6) };
  assert.equal(isTerrainHole(resizedWithHeights, -1, -1), true);
  assert.equal(resizedWithHeights.terrain.heights.length, 49);
});

test('terrainVegetation skips instances inside holes', () => {
  const holes = [];
  const detail = 4;
  // Carve left half (cols 0 and 1).
  for (let row = 0; row < detail; row++) {
    for (let col = 0; col < 2; col++) holes.push(row * detail + col);
  }
  const piece = makePiece({
    w: 10,
    d: 10,
    terrain: {
      detail,
      holes,
      rules: [
        { kind: 'grass', density: 1, seed: 42, size: 1 },
        { kind: 'shrub', density: 0.5, seed: 7, size: 1, scatter: { minX: 0, maxX: 100, minZ: 0, maxZ: 100, maxSlope: 90 } },
      ],
    },
  });
  const group = terrainVegetation(piece);
  assert.ok(group.children.length > 0);
  const m = new T.Matrix4();
  const pos = new T.Vector3();
  for (const child of group.children) {
    for (let i = 0; i < child.count; i++) {
      child.getMatrixAt(i, m);
      pos.setFromMatrixPosition(m);
      assert.equal(isTerrainHole(piece, pos.x, pos.z), false, `Instance at (${pos.x}, ${pos.z}) must not be inside a hole`);
    }
  }
});

test('creature-runtime floor() ignores hole cells so entities fall through', () => {
  const solidPiece = makePiece({ w: 8, d: 8, terrain: { detail: 4 } });
  const holedPiece = makePiece({ w: 8, d: 8, terrain: { detail: 4, holes: [5] } }); // center (-1, -1)

  const def = {
    id: 1,
    x: -1,
    y: 0,
    z: -1,
    yaw: 0,
    speed: 0,
    sight: 1,
    route: [],
  };

  const simSolid = createEntitySimulation();
  simSolid.set([def]);
  for (let i = 0; i < 6; i++) simSolid.update(0.1, [], [terrainCollider(solidPiece, null)]);
  assert.equal(simSolid.poses[0].y, 0);

  const simHoled = createEntitySimulation();
  simHoled.set([def]);
  for (let i = 0; i < 6; i++) simHoled.update(0.1, [], [terrainCollider(holedPiece, null)]);
  assert.ok(simHoled.poses[0].y < -0.5, `Expected entity to fall through hole, got y=${simHoled.poses[0].y}`);
});

test('R189: main.js falling-feet clamp, VR-hand clamp, surfaceAt, and shadow lookup all skip terrain holes', () => {
  const src = fs.readFileSync(new URL('../gorilla-lab/main.js', import.meta.url), 'utf8');
  assert.match(src, /if\(p\.x<b\.xMin\|\|p\.x>b\.xMax\|\|p\.z<b\.zMin\|\|p\.z>b\.zMax\|\|b\.isHole\?\.\(p\.x,p\.z\)\)continue;/, 'surfaceAt must skip terrain holes');
  assert.match(src, /if\(!field\.heightfield\|\|x<field\.xMin\|\|x>field\.xMax\|\|z<field\.zMin\|\|z>field\.zMax\|\|field\.isHole\?\.\(x,z\)\)continue;/, 'falling-feet delta.y clamp must skip terrain holes');
  assert.match(src, /if\(!field\.heightfield\|\|point\.x<field\.xMin\|\|point\.x>field\.xMax\|\|point\.z<field\.zMin\|\|point\.z>field\.zMax\|\|field\.isHole\?\.\(point\.x,point\.z\)\)continue;/, 'VR-hand ground clamp must skip terrain holes');
  assert.match(src, /arena\.boxes\.find\(b=>b\.heightfield&&x>=b\.xMin&&x<=b\.xMax&&z>=b\.zMin&&z<=b\.zMax&&!b\.isHole\?\.\(x,z\)\)/, 'object shadow lookup must skip terrain holes');
});
