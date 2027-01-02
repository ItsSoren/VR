import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {
  normalizeTerrain,
  isTerrainHole,
  isTerrainTriHole,
  terrainCellFlipped,
  terrainGeometry,
  updateTerrainGeometry,
  terrainCollider,
  sculptTerrain,
  terrainVegetation,
} from '../gorilla-lab/terrain-edit.js';
import { penetration } from '../gorilla-lab/physics.js';

function makePiece(overrides = {}) {
  const terrain = normalizeTerrain({
    detail: 4,
    amplitude: 0,
    ...(overrides.terrain ?? {}),
  }, (overrides.w ?? 8) * (overrides.d ?? 8));
  return {
    x: 0,
    y: 0,
    z: 0,
    w: 8,
    d: 8,
    yaw: 0,
    grip: 1,
    gravity: 1,
    bounce: 0,
    material: 'grass',
    ...overrides,
    terrain,
  };
}

test('normalizeTerrain validates, sorts, dedups, and omits triHoles when empty', () => {
  const empty = normalizeTerrain({ detail: 4 });
  assert.equal('triHoles' in empty, false);

  const emptyArr = normalizeTerrain({ detail: 4, triHoles: [] });
  assert.equal('triHoles' in emptyArr, false);

  const invalid = normalizeTerrain({
    detail: 4,
    triHoles: [
      'bad',
      '16:0:0:0',   // cellIdx out of range
      '5:0:0:2',    // tri must be 0 or 1
      '5:1:0:0',    // level=0 so sr must be 0
      '5:0:1:1',    // level=0 so sc must be 0
      123,
    ],
  });
  assert.equal('triHoles' in invalid, false);

  const cleaned = normalizeTerrain({
    detail: 4,
    cellDetail: [[10, 1], [5, 2]],
    triHoles: [
      '10:1:1:1', '10:0:0:0', '10:1:1:1', '10:2:0:0', // 10 is lvl 1 (0..1)
      '5:3:2:0', '5:4:0:0',                           // 5 is lvl 2 (0..3)
      '0:0:0:1', '0:0:0:0', '0:1:0:0',                // 0 is lvl 0 (0..0)
    ],
  });
  assert.deepEqual(cleaned.triHoles, [
    '0:0:0:0',
    '0:0:0:1',
    '10:0:0:0',
    '10:1:1:1',
    '5:3:2:0',
  ]);
});

test('sculptTerrain hole removes exactly 1 single triangle and reduces index count by 3', () => {
  const piece = makePiece({ w: 8, d: 8, terrain: { detail: 4 } });
  const solidGeo = terrainGeometry(piece);
  const solidIdx = solidGeo.index.count;

  // Cell (col=1, row=1) -> idx 5, local [-2, 0) x [-2, 0), size 2x2.
  // Default split (flipped === false):
  // tri 0 centroid: (-2 + 2/3, -2 + 2/3) = (-4/3, -4/3)
  // tri 1 centroid: (-2 + 4/3, -2 + 4/3) = (-2/3, -2/3)
  assert.equal(terrainCellFlipped(piece, 1, 1), false);
  const c0x = -2 + 2 / 3, c0z = -2 + 2 / 3;
  const c1x = -2 + 4 / 3, c1z = -2 + 4 / 3;

  // Tiny radius covers ONLY tri 0 centroid.
  assert.equal(sculptTerrain(piece, c0x, c0z, { mode: 'hole', radius: 0.4 }), true);
  assert.equal('holes' in piece.terrain, false);
  assert.deepEqual(piece.terrain.triHoles, ['5:0:0:0']);
  assert.equal(isTerrainTriHole(piece.terrain, 5, 0, 0, 0), true);
  assert.equal(isTerrainTriHole(piece.terrain, 5, 0, 0, 1), false);

  // Repeating is a no-op.
  assert.equal(sculptTerrain(piece, c0x, c0z, { mode: 'hole', radius: 0.4 }), false);

  // Index count reduced by EXACTLY 3 (not 6!).
  const oneTriGeo = terrainGeometry(piece);
  assert.equal(oneTriGeo.index.count, solidIdx - 3);
  assert.doesNotThrow(() => updateTerrainGeometry(oneTriGeo, piece));

  // isTerrainHole is true on tri 0 half, false on tri 1 half of the SAME cell.
  assert.equal(isTerrainHole(piece, c0x, c0z), true);
  assert.equal(isTerrainHole(piece, c1x, c1z), false);

  // Physics penetration respects the single-triangle hole!
  const collider = terrainCollider(piece, null);
  const n = new T.Vector3();
  assert.equal(collider.isHole(c0x, c0z), true);
  assert.equal(collider.isHole(c1x, c1z), false);
  assert.equal(penetration(new T.Vector3(c0x, 0.05, c0z), 0.3, collider, n), 0);
  assert.ok(penetration(new T.Vector3(c1x, 0.05, c1z), 0.3, collider, n) > 0);

  // Deleting the second triangle promotes cleanly to a full cell hole (holes: [5]).
  assert.equal(sculptTerrain(piece, c1x, c1z, { mode: 'hole', radius: 0.4 }), true);
  assert.deepEqual(piece.terrain.holes, [5]);
  assert.equal('triHoles' in piece.terrain, false);
  const fullHoleGeo = terrainGeometry(piece);
  assert.equal(fullHoleGeo.index.count, solidIdx - 6);
});

test('sculptTerrain fill restores 1 single triangle leaving the other half open', () => {
  const piece = makePiece({ w: 8, d: 8, terrain: { detail: 4, holes: [5] } });
  const c0x = -2 + 2 / 3, c0z = -2 + 2 / 3;
  const c1x = -2 + 4 / 3, c1z = -2 + 4 / 3;

  // Fill only tri 0 of full hole 5 -> demotes to triHoles: ['5:0:0:1'].
  assert.equal(sculptTerrain(piece, c0x, c0z, { mode: 'fill', radius: 0.4 }), true);
  assert.equal('holes' in piece.terrain, false);
  assert.deepEqual(piece.terrain.triHoles, ['5:0:0:1']);
  assert.equal(isTerrainHole(piece, c0x, c0z), false);
  assert.equal(isTerrainHole(piece, c1x, c1z), true);

  // Fill remaining tri 1 -> completely restored, triHoles omitted.
  assert.equal(sculptTerrain(piece, c1x, c1z, { mode: 'fill', radius: 0.4 }), true);
  assert.equal('holes' in piece.terrain, false);
  assert.equal('triHoles' in piece.terrain, false);
  assert.equal(isTerrainHole(piece, c1x, c1z), false);
});

test('thickness mode skips ONLY the deleted single triangle on top and bottom', () => {
  const solid = makePiece({ w: 8, d: 8, terrain: { detail: 4, thickness: 2 } });
  const solidGeo = terrainGeometry(solid);

  const oneTri = makePiece({ w: 8, d: 8, terrain: { detail: 4, thickness: 2, triHoles: ['5:0:0:1'] } });
  const oneTriGeo = terrainGeometry(oneTri);
  assert.equal(oneTriGeo.index.count, solidGeo.index.count - 6); // 3 top + 3 bottom
  assert.doesNotThrow(() => updateTerrainGeometry(oneTriGeo, oneTri));
});

test('triHoles match flipped diagonal on varied/staggered triangulation', () => {
  const piece = makePiece({ w: 8, d: 8, terrain: { detail: 4, triangulation: 'staggered' } });
  // Row 1 is staggered -> flippedCell(col=1, row=1) === true.
  assert.equal(terrainCellFlipped(piece, 1, 1), true);
  // For flipped cell (1,1) spanning [-2, 0) x [-2, 0):
  // tri 0: (a, c, opp) -> centroid (1/3, 2/3) -> (-2 + 2/3, -2 + 4/3)
  // tri 1: (a, opp, b) -> centroid (2/3, 1/3) -> (-2 + 4/3, -2 + 2/3)
  const c0x = -2 + 2 / 3, c0z = -2 + 4 / 3;
  const c1x = -2 + 4 / 3, c1z = -2 + 2 / 3;

  assert.equal(sculptTerrain(piece, c0x, c0z, { mode: 'hole', radius: 0.4 }), true);
  assert.deepEqual(piece.terrain.triHoles, ['5:0:0:0']);
  assert.equal(isTerrainHole(piece, c0x, c0z), true);
  assert.equal(isTerrainHole(piece, c1x, c1z), false);
});

test('single-triangle holes work inside subdivided cells (level >= 1)', () => {
  const piece = makePiece({ w: 8, d: 8, terrain: { detail: 4, cellDetail: [[5, 1]] } });
  const baseSubGeo = terrainGeometry(piece);

  // Cell 5 local [-2, 0) x [-2, 0), level 1 -> 2x2 sub-cells of size 1x1.
  // Sub-cell (sr=0, sc=1) spans x: [-1, 0), z: [-2, -1), flipped=false.
  // tri 0 centroid: (-1 + 1/3, -2 + 1/3) = (-2/3, -5/3)
  // tri 1 centroid: (-1 + 2/3, -2 + 2/3) = (-1/3, -4/3)
  const c0x = -1 + 1 / 3, c0z = -2 + 1 / 3;
  const c1x = -1 + 2 / 3, c1z = -2 + 2 / 3;

  assert.equal(sculptTerrain(piece, c0x, c0z, { mode: 'hole', radius: 0.2 }), true);
  assert.equal('holes' in piece.terrain, false);
  assert.equal('subHoles' in piece.terrain, false);
  assert.deepEqual(piece.terrain.triHoles, ['5:0:1:0']);
  assert.equal(isTerrainHole(piece, c0x, c0z), true);
  assert.equal(isTerrainHole(piece, c1x, c1z), false);

  const subTriGeo = terrainGeometry(piece);
  assert.equal(subTriGeo.index.count, baseSubGeo.index.count - 3);

  // Deleting tri 1 promotes cleanly to subHoles: ['5:0:1'].
  assert.equal(sculptTerrain(piece, c1x, c1z, { mode: 'hole', radius: 0.2 }), true);
  assert.deepEqual(piece.terrain.subHoles, ['5:0:1']);
  assert.equal('triHoles' in piece.terrain, false);

  // Filling tri 0 demotes sub-hole back to triHoles: ['5:0:1:1'].
  assert.equal(sculptTerrain(piece, c0x, c0z, { mode: 'fill', radius: 0.2 }), true);
  assert.equal('subHoles' in piece.terrain, false);
  assert.deepEqual(piece.terrain.triHoles, ['5:0:1:1']);
  assert.equal(isTerrainHole(piece, c0x, c0z), false);
  assert.equal(isTerrainHole(piece, c1x, c1z), true);
});

test('subdivide splits triHoles proportionally and simplify collapses cleanly', () => {
  const piece = makePiece({ w: 8, d: 8, terrain: { detail: 4, triHoles: ['5:0:0:0'] } });
  // Subdivide cell 5 (center (-1, -1)) from level 0 -> 1.
  assert.equal(sculptTerrain(piece, -1, -1, { mode: 'subdivide', radius: 0.9 }), true);
  assert.equal(piece.terrain.cellDetail[0][1], 1);
  // Original tri 0 covered upper-left (0,0) completely, and half of (0,1) and (1,0).
  assert.equal(isTerrainHole(piece, -1.75, -1.75), true);  // (0,0)
  assert.equal(isTerrainHole(piece, -0.25, -0.25), false); // (1,1)

  // Simplify back to level 0: 4/8 half-tris >= 50% -> collapses to whole hole or clears cleanly.
  assert.equal(sculptTerrain(piece, -1, -1, { mode: 'simplify', radius: 0.9 }), true);
  assert.equal('cellDetail' in piece.terrain, false);
  assert.equal('triHoles' in piece.terrain, false);
  assert.equal('subHoles' in piece.terrain, false);
});

test('terrainVegetation skips instances inside single-triangle holes', () => {
  const triHoles = [];
  const detail = 4;
  for (let row = 0; row < detail; row++) {
    for (let col = 0; col < detail; col++) {
      triHoles.push(`${row * detail + col}:0:0:0`);
    }
  }
  const piece = makePiece({
    w: 10,
    d: 10,
    terrain: {
      detail,
      triHoles,
      rules: [
        { kind: 'grass', density: 2, seed: 42, size: 1 },
        { kind: 'shrub', density: 1, seed: 7, size: 1, scatter: { minX: 0, maxX: 100, minZ: 0, maxZ: 100, maxSlope: 90 } },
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
      assert.equal(isTerrainHole(piece, pos.x, pos.z), false, `Instance at (${pos.x}, ${pos.z}) must not be inside a triHole`);
    }
  }
});
