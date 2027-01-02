import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {
  maxTerrainCellDetail,
  getTerrainCellLevel,
  isTerrainSubHole,
  normalizeTerrain,
  isTerrainHole,
  terrainHeight,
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

test('normalizeTerrain validates, sorts, dedups, omits cellDetail and subHoles', () => {
  assert.equal(maxTerrainCellDetail, 2);

  const empty = normalizeTerrain({ detail: 4 });
  assert.equal('cellDetail' in empty, false);
  assert.equal('subHoles' in empty, false);
  assert.equal(getTerrainCellLevel(empty, 5), 0);
  assert.equal(isTerrainSubHole(empty, 5, 0, 0), false);

  const emptyArrays = normalizeTerrain({ detail: 4, cellDetail: [], subHoles: [] });
  assert.equal('cellDetail' in emptyArrays, false);
  assert.equal('subHoles' in emptyArrays, false);

  const invalid = normalizeTerrain({
    detail: 4,
    cellDetail: [[-1, 1], [16, 1], [5, 0], [5, 3], [5, 1.5], 'bad', [2]],
    subHoles: ['5:0:0', '99:0:0', 'not-a-hole'],
  });
  assert.equal('cellDetail' in invalid, false);
  assert.equal('subHoles' in invalid, false);

  const cleaned = normalizeTerrain({
    detail: 4,
    cellDetail: [[10, 1], [5, 1], [5, 2], [2, 1], [16, 2], [3, 3]],
    subHoles: [
      '10:1:1', '10:0:2', // 10 is level 1 -> n=2 so sr/sc must be 0..1
      '5:3:3', '5:0:0', '5:4:0', '5:0:0', // 5 is level 2 -> n=4 so 0..3
      '2:0:1', '7:0:0', // 7 has no cellDetail
    ],
  });
  assert.deepEqual(cleaned.cellDetail, [[2, 1], [5, 2], [10, 1]]);
  assert.deepEqual(cleaned.subHoles, ['10:1:1', '2:0:1', '5:0:0', '5:3:3']);
  assert.equal(getTerrainCellLevel(cleaned, 5), 2);
  assert.equal(getTerrainCellLevel(cleaned, 10), 1);
  assert.equal(getTerrainCellLevel(cleaned, 7), 0);
  assert.equal(isTerrainSubHole(cleaned, 5, 3, 3), true);
  assert.equal(isTerrainSubHole(cleaned, 5, 1, 2), false);
});

test('subdivide upgrades 0->1->2 and caps at 2; simplify steps 2->1->0', () => {
  const piece = makePiece({ w: 8, d: 8, terrain: { detail: 4 } });
  // Cell (col=1, row=1) is idx 5, center (-1, -1).
  assert.equal(sculptTerrain(piece, -1, -1, { mode: 'subdivide', radius: 0.9 }), true);
  assert.deepEqual(piece.terrain.cellDetail, [[5, 1]]);
  assert.equal(getTerrainCellLevel(piece.terrain, 5), 1);

  assert.equal(sculptTerrain(piece, -1, -1, { mode: 'subdivide', radius: 0.9 }), true);
  assert.deepEqual(piece.terrain.cellDetail, [[5, 2]]);
  assert.equal(getTerrainCellLevel(piece.terrain, 5), 2);

  // Capped at maxTerrainCellDetail = 2 -> no-op.
  assert.equal(sculptTerrain(piece, -1, -1, { mode: 'subdivide', radius: 0.9 }), false);
  assert.deepEqual(piece.terrain.cellDetail, [[5, 2]]);

  // Simplify 2 -> 1 -> 0 and omit cellDetail when empty.
  assert.equal(sculptTerrain(piece, -1, -1, { mode: 'simplify', radius: 0.9 }), true);
  assert.deepEqual(piece.terrain.cellDetail, [[5, 1]]);

  assert.equal(sculptTerrain(piece, -1, -1, { mode: 'simplify', radius: 0.9 }), true);
  assert.equal('cellDetail' in piece.terrain, false);

  // Simplify when already level 0 -> no-op.
  assert.equal(sculptTerrain(piece, -1, -1, { mode: 'simplify', radius: 0.9 }), false);
});

test('subdivide expands holes to subHoles and simplify collapses >=50% subHoles', () => {
  const piece = makePiece({ w: 8, d: 8, terrain: { detail: 4, holes: [5] } });
  // Level 0 hole -> level 1 expands to 4 sub-holes.
  assert.equal(sculptTerrain(piece, -1, -1, { mode: 'subdivide', radius: 0.9 }), true);
  assert.equal('holes' in piece.terrain, false);
  assert.deepEqual(piece.terrain.subHoles, ['5:0:0', '5:0:1', '5:1:0', '5:1:1']);

  // Level 1 -> level 2 splits each into 2x2 = 16 sub-holes.
  assert.equal(sculptTerrain(piece, -1, -1, { mode: 'subdivide', radius: 0.9 }), true);
  assert.equal(piece.terrain.subHoles.length, 16);

  // Simplify 2 -> 1 collapses back to 4 sub-holes.
  assert.equal(sculptTerrain(piece, -1, -1, { mode: 'simplify', radius: 0.9 }), true);
  assert.deepEqual(piece.terrain.subHoles, ['5:0:0', '5:0:1', '5:1:0', '5:1:1']);

  // Simplify 1 -> 0 collapses 4/4 (>=50%) back into parent hole 5.
  assert.equal(sculptTerrain(piece, -1, -1, { mode: 'simplify', radius: 0.9 }), true);
  assert.deepEqual(piece.terrain.holes, [5]);
  assert.equal('subHoles' in piece.terrain, false);

  // Subdivide and fill 3 of 4 sub-holes so only 1/4 (<50%) remain.
  sculptTerrain(piece, -1, -1, { mode: 'subdivide', radius: 0.9 });
  piece.terrain.subHoles = ['5:0:0'];
  assert.equal(sculptTerrain(piece, -1, -1, { mode: 'simplify', radius: 0.9 }), true);
  assert.equal('holes' in piece.terrain, false);
  assert.equal('subHoles' in piece.terrain, false);
});

test('terrainGeometry adds exact local sub-cell triangles and preserves base vertices', () => {
  const base = makePiece({ w: 8, d: 8, terrain: { detail: 4 } });
  const baseGeo = terrainGeometry(base);
  const baseVertCount = baseGeo.attributes.position.count; // 25
  const baseIdxCount = baseGeo.index.count; // 16 * 6 = 96

  // Subdivide one cell (idx 5) to level 1 (2x2 = 4 sub-cells, 9 extra verts).
  const lvl1 = makePiece({ w: 8, d: 8, terrain: { detail: 4, cellDetail: [[5, 1]] } });
  const lvl1Geo = terrainGeometry(lvl1);
  assert.equal(lvl1Geo.attributes.position.count, baseVertCount + 9);
  // Replaced 1 base cell (-6 indices) with 4 sub-cells (+24 indices) -> +18.
  assert.equal(lvl1Geo.index.count, baseIdxCount - 6 + 4 * 6);

  // Base top vertices 0..24 remain untouched in XZ.
  for (let i = 0; i < baseVertCount; i++) {
    assert.equal(lvl1Geo.attributes.position.getX(i), baseGeo.attributes.position.getX(i));
    assert.equal(lvl1Geo.attributes.position.getZ(i), baseGeo.attributes.position.getZ(i));
  }

  // With 1 sub-hole in level 1 cell: -6 indices.
  const lvl1Hole = makePiece({ w: 8, d: 8, terrain: { detail: 4, cellDetail: [[5, 1]], subHoles: ['5:0:1'] } });
  const lvl1HoleGeo = terrainGeometry(lvl1Hole);
  assert.equal(lvl1HoleGeo.attributes.position.count, baseVertCount + 9);
  assert.equal(lvl1HoleGeo.index.count, baseIdxCount - 6 + 3 * 6);

  // With thickness: bottom layer also gets subdivided verts and indices.
  const thickBase = makePiece({ w: 8, d: 8, terrain: { detail: 4, thickness: 2 } });
  const thickBaseGeo = terrainGeometry(thickBase);
  const thickLvl1 = makePiece({ w: 8, d: 8, terrain: { detail: 4, thickness: 2, cellDetail: [[5, 1]], subHoles: ['5:0:0'] } });
  const thickLvl1Geo = terrainGeometry(thickLvl1);
  assert.equal(thickLvl1Geo.attributes.position.count, thickBaseGeo.attributes.position.count + 9 * 2);
  assert.equal(thickLvl1Geo.index.count, thickBaseGeo.index.count + (-6 + 3 * 6) * 2);
  assert.doesNotThrow(() => updateTerrainGeometry(thickLvl1Geo, thickLvl1));
});

test('hole and fill inside a subdivided cell carve/fill individual sub-cells only', () => {
  const piece = makePiece({ w: 8, d: 8, terrain: { detail: 4, cellDetail: [[5, 1]] } });
  // Cell (1, 1) spans local x: [-2, 0), z: [-2, 0).
  // Level 1 sub-cell (sr=0, sc=0) center is (-1.5, -1.5); (sr=1, sc=1) center is (-0.5, -0.5).
  assert.equal(sculptTerrain(piece, -1.5, -1.5, { mode: 'hole', radius: 0.4 }), true);
  assert.equal('holes' in piece.terrain, false);
  assert.deepEqual(piece.terrain.subHoles, ['5:0:0']);

  // Repeating is a no-op.
  assert.equal(sculptTerrain(piece, -1.5, -1.5, { mode: 'hole', radius: 0.4 }), false);

  // Neighbor sub-cell is still solid.
  assert.equal(isTerrainHole(piece, -0.5, -0.5), false);
  assert.equal(isTerrainHole(piece, -1.5, -1.5), true);

  // Fill that individual sub-cell back.
  assert.equal(sculptTerrain(piece, -1.5, -1.5, { mode: 'fill', radius: 0.4 }), true);
  assert.equal('subHoles' in piece.terrain, false);
  assert.equal(isTerrainHole(piece, -1.5, -1.5), false);
});

test('isTerrainHole, terrainCollider().isHole, and physics respect sub-cell holes', () => {
  const piece = makePiece({
    x: 4, y: 1, z: -4, w: 8, d: 8,
    terrain: { detail: 4, cellDetail: [[5, 2]], subHoles: ['5:1:2'] },
  });
  const collider = terrainCollider(piece, null);
  // Cell (1,1) local [-2, 0) x [-2, 0), n=4 -> sub-cell size 0.5.
  // (sr=1, sc=2) local x: [-1.0, -0.5), z: [-1.5, -1.0) -> center (-0.75, -1.25) -> world (3.25, -5.25).
  assert.equal(isTerrainHole(piece, 3.25, -5.25), true);
  assert.equal(collider.isHole(3.25, -5.25), true);
  // Adjacent sub-cell (sr=1, sc=1) center local (-1.25, -1.25) -> world (2.75, -5.25).
  assert.equal(isTerrainHole(piece, 2.75, -5.25), false);
  assert.equal(collider.isHole(2.75, -5.25), false);

  assert.equal(terrainHeight(piece, 3.25, -5.25), 1);

  const n = new T.Vector3();
  assert.equal(penetration(new T.Vector3(3.25, 1.05, -5.25), 0.3, collider, n), 0);
  assert.ok(penetration(new T.Vector3(2.75, 1.05, -5.25), 0.3, collider, n) > 0);
});

test('zero-crack T-junction seam: boundary vertex Y matches linear edge of coarse neighbor', () => {
  // 4x4 grid with varied vertex heights so edges are non-flat slopes.
  const detail = 4;
  const stride = detail + 1;
  const heights = Array.from({ length: stride * stride }, (_, i) => {
    const r = Math.floor(i / stride), c = i % stride;
    return r * 1.3 + c * 0.7 + ((r === 1 && c === 1) ? 3.5 : 0) + ((r === 2 && c === 2) ? -1.8 : 0);
  });
  // Cell 5 (col=1,row=1) at level 2 adjacent to cell 6 (col=2,row=1) at level 1,
  // and level 0 neighbors on top (cell 1), left (cell 4), bottom (cell 9).
  const piece = makePiece({
    w: 8, d: 8,
    terrain: { detail, heights, cellDetail: [[5, 2], [6, 1]] },
  });
  const geo = terrainGeometry(piece);
  const pos = geo.attributes.position;
  const sub5 = geo.userData.terrainSubCells.find(s => s.cellIdx === 5);
  assert.ok(sub5);

  const baseY = (r, c) => heights[r * stride + c];
  const subY = (sr, sc) => pos.getY(sub5.topStart + sr * (sub5.n + 1) + sc);

  // Top edge (sr=0) adjacent to level 0 neighbor: linear between (1,1) and (1,2).
  for (let sc = 0; sc <= 4; sc++) {
    const expected = baseY(1, 1) + (baseY(1, 2) - baseY(1, 1)) * (sc / 4);
    assert.ok(Math.abs(subY(0, sc) - expected) < 1e-5, `top sc=${sc}: ${subY(0, sc)} vs ${expected}`);
  }
  // Bottom edge (sr=4) adjacent to level 0 neighbor: linear between (2,1) and (2,2).
  for (let sc = 0; sc <= 4; sc++) {
    const expected = baseY(2, 1) + (baseY(2, 2) - baseY(2, 1)) * (sc / 4);
    assert.ok(Math.abs(subY(4, sc) - expected) < 1e-5, `bottom sc=${sc}: ${subY(4, sc)} vs ${expected}`);
  }
  // Left edge (sc=0) adjacent to level 0 neighbor: linear between (1,1) and (2,1).
  for (let sr = 0; sr <= 4; sr++) {
    const expected = baseY(1, 1) + (baseY(2, 1) - baseY(1, 1)) * (sr / 4);
    assert.ok(Math.abs(subY(sr, 0) - expected) < 1e-5, `left sr=${sr}: ${subY(sr, 0)} vs ${expected}`);
  }
  // Right edge (sc=4) adjacent to level 1 neighbor (cell 6): matches cell 6's left edge vertices and midpoints!
  const sub6 = geo.userData.terrainSubCells.find(s => s.cellIdx === 6);
  const sub6Y = (sr, sc) => pos.getY(sub6.topStart + sr * (sub6.n + 1) + sc);
  assert.ok(Math.abs(subY(0, 4) - sub6Y(0, 0)) < 1e-5);
  assert.ok(Math.abs(subY(2, 4) - sub6Y(1, 0)) < 1e-5);
  assert.ok(Math.abs(subY(4, 4) - sub6Y(2, 0)) < 1e-5);
  assert.ok(Math.abs(subY(1, 4) - 0.5 * (sub6Y(0, 0) + sub6Y(1, 0))) < 1e-5);
  assert.ok(Math.abs(subY(3, 4) - 0.5 * (sub6Y(1, 0) + sub6Y(2, 0))) < 1e-5);

  // After mutating heights and calling updateTerrainGeometry, seams stay sealed.
  const nextHeights = heights.slice();
  nextHeights[1 * stride + 2] = 6.0;
  piece.terrain.heights = nextHeights;
  updateTerrainGeometry(geo, piece);
  for (let sc = 0; sc <= 4; sc++) {
    const expected = nextHeights[1 * stride + 1] + (6.0 - nextHeights[1 * stride + 1]) * (sc / 4);
    assert.ok(Math.abs(subY(0, sc) - expected) < 1e-5, `updated top sc=${sc}: ${subY(0, sc)} vs ${expected}`);
  }
});

test('terrainVegetation skips instances inside sub-holes', () => {
  const detail = 4;
  // Subdivide all cells in row 1 to level 1 and carve all their sub-holes in cols 0..1.
  const cellDetail = [];
  const subHoles = [];
  for (let col = 0; col < 2; col++) {
    const cellIdx = 1 * detail + col;
    cellDetail.push([cellIdx, 1]);
    for (let sr = 0; sr < 2; sr++) {
      for (let sc = 0; sc < 2; sc++) {
        subHoles.push(`${cellIdx}:${sr}:${sc}`);
      }
    }
  }
  const piece = makePiece({
    w: 8, d: 8,
    terrain: {
      detail,
      cellDetail,
      subHoles,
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
      assert.equal(isTerrainHole(piece, pos.x, pos.z), false, `Instance at (${pos.x}, ${pos.z}) must not be inside a sub-hole`);
    }
  }
});
