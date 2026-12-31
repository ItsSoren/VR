import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {performance} from 'node:perf_hooks';
import * as T from 'three';
import {parseMap} from '../gorilla-lab/map-format.js';
import {
  normalizeTerrainRule,
  resolveVegetationChunks,
  isGrassLikeRule,
  terrainVegetation,
  updateTerrainVegetation,
  updateVegetationVisibility,
  disposeVegetation,
  applyTerrainProjection,
  terrainGeometry,
  terrainCollider,
  enforceCutoutFoliage,
} from '../gorilla-lab/terrain-edit.js';

const USER_MAP_PATH = 'd:/Downloads/ma-nouvelle-map.gorilla (7).json';

function withNoopImageLoader(fn) {
  const prevDoc = globalThis.document;
  if (typeof prevDoc === 'undefined') {
    globalThis.document = {
      createElementNS: () => ({
        addEventListener() {},
        removeEventListener() {},
        set src(_) {},
        get src() { return ''; },
      }),
    };
  }
  try {
    return fn();
  } finally {
    if (typeof prevDoc === 'undefined') delete globalThis.document;
  }
}

function makeSynthetic256Map() {
  return {
    format: 'gorilla-lab-map',
    version: 1,
    name: 'Synthetic 256x256',
    worldSize: 240,
    environment: {fog: true, fogNear: 5, fogFar: 40},
    pieces: [{
      name: 'Terrain',
      x: 0, y: 0, z: 0, w: 256, h: 0.12, d: 256, material: 3,
      terrain: {
        detail: 32,
        seed: 1,
        amplitude: 5,
        frequency: 0.04,
        octaves: 4,
        roughness: 0.42,
        triangulation: 'irregular',
        projection: 'regolith',
        regolith: {scale2: 0.8, blend: 0.1, contrast: 0, veinScale: 0.5, scale3: 1, tintNoise: 0.8, tintColor: '#a8a8a8'},
        rules: [
          {
            kind: 'model', density: 0.1, size: 4, fit: 'keep', variation: 0.5, collidable: false,
            scatter: {minHeight: -300, maxHeight: 300, minX: 0, maxX: 100, minZ: 0, maxZ: 100, maxSlope: 10, yaw: 0, yawVariation: 360},
            model: {
              id: 'synthetic-tree', name: 'tree', kind: 'structure',
              parts: [
                {name: 'p1', shape: 'box', scale: [0.8, 4, 0.05], color: '#335522', texture: 'data:image/webp;base64,UklGRg=='},
                {name: 'p2', shape: 'box', rotation: [0, 90, 0], scale: [0.8, 4, 0.05], color: '#335522', texture: 'data:image/webp;base64,UklGRg=='},
              ],
            },
          },
          {
            kind: 'model', density: 5, size: 0.5, fit: 'keep', variation: 0.5, collidable: false,
            model: {
              id: 'synthetic-grass', name: 'grass', kind: 'structure',
              parts: [
                {name: 'g1', shape: 'box', scale: [0.5, 0.8, 0.02], color: '#66aa44', texture: 'data:image/webp;base64,UklGRg=='},
                {name: 'g2', shape: 'box', rotation: [0, 90, 0], scale: [0.5, 0.8, 0.02], color: '#66aa44', texture: 'data:image/webp;base64,UklGRg=='},
              ],
            },
          },
        ],
      },
    }],
  };
}

function loadBenchmarkMap() {
  if (fs.existsSync(USER_MAP_PATH)) {
    return {source: 'user', raw: JSON.parse(fs.readFileSync(USER_MAP_PATH, 'utf8'))};
  }
  return {source: 'synthetic', raw: makeSynthetic256Map()};
}

test('R148: resolveVegetationChunks upgrades auto grid on >=128m terrains while preserving legacy 2-arg API', () => {
  // Legacy 2-arg behavior preserved
  assert.equal(resolveVegetationChunks({}, 120), 1);
  assert.equal(resolveVegetationChunks({}, 500), 2);
  assert.equal(resolveVegetationChunks({}, 3000), 4);
  assert.equal(resolveVegetationChunks({}, 12000), 6);
  // Explicit user override respected
  assert.equal(resolveVegetationChunks({chunks: 4}, 327680, 256), 4);
  // Large terrain auto scaling
  assert.equal(resolveVegetationChunks({}, 5094, 256), 12);
  assert.equal(resolveVegetationChunks({}, 327680, 256), 16);
  assert.equal(resolveVegetationChunks({}, 12000, 128), 10);
  assert.equal(resolveVegetationChunks({}, 3000, 128), 8);
  assert.equal(resolveVegetationChunks({}, 500, 128), 4);
});

test('R148: isGrassLikeRule detects custom model grass without misclassifying tall trees', () => {
  assert.equal(isGrassLikeRule({kind: 'grass'}), true);
  assert.equal(isGrassLikeRule({kind: 'shrub'}), false);
  assert.equal(isGrassLikeRule({kind: 'model', model: {name: 'grass'}}, 0.4), true);
  assert.equal(isGrassLikeRule({kind: 'model', model: {name: 'Touffe Herbe'}}, 2.0), true);
  assert.equal(isGrassLikeRule({kind: 'model', model: {name: 'custom_prop'}}, 0.5), true);
  assert.equal(isGrassLikeRule({kind: 'model', collidable: true, model: {name: 'rock'}}, 0.5), false);
  assert.equal(isGrassLikeRule({kind: 'model', model: {name: 'tree'}}, 4.0), false);
});

test('R148: custom model grass gets VR auto-culling capped at 28m and respects tight fogFar', () => {
  const map = parseMap({
    format: 'gorilla-lab-map',
    version: 1,
    pieces: [{
      name: 'Prairie',
      w: 200, h: 1, d: 200,
      terrain: {
        detail: 8,
        rules: [
          {
            kind: 'model', density: 0.05, size: 4, fit: 'keep',
            model: {id: 'custom-model-tree-m', name: 'tree', parts: [{shape: 'box', scale: [1, 4, 1]}]},
          },
          {
            kind: 'model', density: 0.1, size: 0.5, fit: 'keep',
            model: {id: 'custom-model-grass-m', name: 'grass', parts: [{shape: 'box', scale: [0.5, 0.8, 0.1]}]},
          },
        ],
      },
    }],
  });
  const group = terrainVegetation(map.pieces[0]);
  const treeChunks = group.children.filter(c => c.userData.ruleIndex === 0);
  const grassChunks = group.children.filter(c => c.userData.ruleIndex === 1);
  assert.ok(treeChunks.every(c => c.userData.isGrass === false && c.receiveShadow === true));
  assert.ok(grassChunks.every(c => c.userData.isGrass === true && c.receiveShadow === false));

  // With fogFar=60 in VR, grass is capped to 28m while trees follow 60m fog.
  updateVegetationVisibility(group, new T.Vector3(0, 2, 0), null, 60, null, 1, true);
  const visTree60 = treeChunks.filter(c => c.visible).length;
  const visGrass60 = grassChunks.filter(c => c.visible).length;
  assert.ok(visGrass60 < visTree60, `expected VR grass (${visGrass60}) < trees (${visTree60}) at fogFar=60`);

  // With fogFar=25 in VR, grass tightens strictly below the 28m cap.
  updateVegetationVisibility(group, new T.Vector3(0, 2, 0), null, 25, null, 1, true);
  const visGrass25 = grassChunks.filter(c => c.visible).length;
  assert.ok(visGrass25 > 0 && visGrass25 < visGrass60, `expected fogFar=25 grass (${visGrass25}) < fogFar=60 grass (${visGrass60})`);

  disposeVegetation(group);
});

test('R148: lazy chunk building skips upfront buffer allocation and materializes on demand', () => {
  const map = parseMap({
    format: 'gorilla-lab-map',
    version: 1,
    pieces: [{
      name: 'LazyTest',
      w: 256, h: 1, d: 256,
      terrain: {
        detail: 8,
        rules: [{kind: 'grass', density: 0.4, size: 0.5}], // 26,214 instances > 16,000 lazy threshold
      },
    }],
  });
  const group = terrainVegetation(map.pieces[0]);
  assert.ok(group.children.length > 0);
  const initiallyBuilt = group.children.filter(c => c.userData.built).length;
  assert.equal(initiallyBuilt, 0, 'large non-collidable rule should start unbuilt');
  for (const c of group.children) {
    assert.equal(c.count, 0);
    assert.equal(c.visible, false);
    assert.ok(c.userData.fullCount > 0);
    assert.equal(c.instanceMatrix.array.length, 0);
  }

  // Calling updateTerrainVegetation while unbuilt must not crash or materialize distant chunks.
  updateTerrainVegetation(group, map.pieces[0]);
  assert.equal(group.children.filter(c => c.userData.built).length, 0);

  // Move camera to origin with fogFar=25 -> only nearby chunks materialize.
  const stats = {chunksVisible: 0, chunksTotal: 0, instancesVisible: 0, instancesTotal: 0};
  updateVegetationVisibility(group, new T.Vector3(0, 2, 0), null, 25, stats, 1, true);
  const builtAfter = group.children.filter(c => c.userData.built).length;
  assert.ok(builtAfter > 0 && builtAfter < group.children.length, `expected partial lazy build, got ${builtAfter}/${group.children.length}`);
  assert.equal(stats.chunksVisible, builtAfter);
  for (const c of group.children) {
    if (c.userData.built) {
      assert.equal(c.instanceMatrix.array.length, c.userData.fullCount * 16);
      assert.equal(c.instanceColor.array.length, c.userData.fullCount * 3);
    }
  }

  disposeVegetation(group);
});

test('R148: identical multi-part crossed-quad model materials collapse to a single draw call', () => {
  withNoopImageLoader(() => {
    const map = parseMap({
      format: 'gorilla-lab-map',
      version: 1,
      pieces: [{
        name: 'Dedup',
        w: 20, h: 1, d: 20,
        terrain: {
          detail: 4,
          rules: [
            {
              kind: 'model', density: 0.1, size: 1,
              model: {
                id: 'custom-model-same-mat-quads', name: 'grass',
                parts: [
                  {name: 'a', shape: 'box', scale: [1, 1, 0.1], color: '#ffffff', texture: 'data:image/webp;base64,UklGRg=='},
                  {name: 'b', shape: 'box', rotation: [0, 90, 0], scale: [1, 1, 0.1], color: '#ffffff', texture: 'data:image/webp;base64,UklGRg=='},
                ],
              },
            },
            {
              kind: 'model', density: 0.1, size: 1,
              model: {
                id: 'custom-model-diff-mat-quads', name: 'shrub',
                parts: [
                  {name: 'a', shape: 'box', scale: [1, 1, 0.1], color: '#ff0000', texture: 'data:image/webp;base64,UklGRg=='},
                  {name: 'b', shape: 'box', rotation: [0, 90, 0], scale: [1, 1, 0.1], color: '#00ff00', texture: 'data:image/webp;base64,UklGRg=='},
                ],
              },
            },
          ],
        },
      }],
    });
    const group = terrainVegetation(map.pieces[0]);
    const same = group.children.find(c => c.userData.ruleIndex === 0);
    const diff = group.children.find(c => c.userData.ruleIndex === 1);
    assert.equal(Array.isArray(same.material), false, 'identical materials should collapse to 1');
    assert.equal(same.geometry.groups.length, 0, 'collapsed geometry should have 0 multi-material groups');
    assert.equal(Array.isArray(diff.material), true, 'distinct materials must stay separate');
    assert.equal(diff.geometry.groups.length, 2);
    disposeVegetation(group);
  });
});

test('R148: regolith fast-path drops texture fetches from 10 to 3 and full path slope-guards X/Z', () => {
  const piece = {
    w: 256, d: 256,
    terrain: {
      projection: 'regolith',
      regolith: {scale2: 0.8, scale3: 1, blend: 0.1, contrast: 0, veinScale: 0.5, tintNoise: 0.8, tintColor: '#a8a8a8'},
    },
  };
  const compile = (opts) => {
    const mat = new T.MeshStandardMaterial();
    applyTerrainProjection(mat, piece, opts);
    const shader = {
      uniforms: {},
      vertexShader: '#include <begin_vertex>',
      fragmentShader: '#include <map_fragment>\n#include <normal_fragment_maps>',
    };
    mat.onBeforeCompile(shader, null);
    return {shader, key: mat.customProgramCacheKey()};
  };
  const countFetches = (src, tex) => (src.match(new RegExp(`texture2D\\(\\s*${tex}\\s*,`, 'g')) ?? []).length;

  const full = compile({});
  const fast = compile({fast: true});
  assert.ok(full.shader.fragmentShader.includes('weight.x>0.02'), 'full path should slope-guard X triplanar fetch');
  assert.ok(full.shader.fragmentShader.includes('safeTint'));
  assert.ok(fast.key.includes('|terrain-regolith-fast'));
  assert.ok(fast.shader.fragmentShader.includes('safeTint'));
  assert.ok(fast.shader.fragmentShader.includes('clamp(regolithContrast,0.,1.)'));
  const tangentBlock = (src) => src.split('USE_NORMALMAP_TANGENTSPACE')[1] ?? '';
  assert.equal(countFetches(fast.shader.fragmentShader, 'map'), 2, 'fast regolith should do 2 albedo fetches');
  assert.equal(countFetches(tangentBlock(fast.shader.fragmentShader), 'normalMap'), 1, 'fast regolith should do 1 tangent-space normalMap fetch');
  assert.equal(countFetches(full.shader.fragmentShader, 'map'), 5, 'full regolith keeps 5 triplanar+3-layer albedo fetches');
  assert.equal(countFetches(tangentBlock(full.shader.fragmentShader), 'normalMap'), 5, 'full regolith keeps 5 normalMap fetches (slope-guarded)');
});

test('R148: enforceCutoutFoliage converts misclassified translucent grass to depth-writing cutout', async () => {
  const model = {parts: [{surfaceMaterial: {opacity: 1}}]};
  const mat = new T.MeshStandardMaterial({transparent: false, depthWrite: true, alphaTest: 0});
  mat.map = new T.Texture();
  let resolveLoad;
  mat.userData.textureReady = new Promise(r => { resolveLoad = r; });

  enforceCutoutFoliage(mat, model);
  // Before async load finishes, opaque material is untouched
  assert.equal(mat.transparent, false);
  assert.equal(mat.alphaTest, 0);

  // Simulate model-pack.js applyTextureAlpha(..., 'translucent') after 64x64 downsample
  mat.transparent = true;
  mat.depthWrite = false;
  mat.alphaTest = 0.01;
  resolveLoad();
  await mat.userData.textureReady;

  assert.equal(mat.transparent, false, 'cutout foliage must not use alpha blending');
  assert.equal(mat.depthWrite, true, 'cutout foliage must write depth to prevent draw-through');
  assert.equal(mat.alphaTest, 0.45, 'cutout foliage must use alphaTest=0.45');

  // Synchronous path when texture was already cached as translucent
  const cached = new T.MeshStandardMaterial({transparent: true, depthWrite: false, alphaTest: 0.01});
  cached.map = new T.Texture();
  enforceCutoutFoliage(cached, model);
  assert.equal(cached.transparent, false);
  assert.equal(cached.depthWrite, true);
  assert.equal(cached.alphaTest, 0.45);

  // Explicit opacity < 1 is preserved
  const glass = new T.MeshStandardMaterial({transparent: true, depthWrite: false, alphaTest: 0.01, opacity: 0.4});
  glass.map = new T.Texture();
  enforceCutoutFoliage(glass, {parts: [{surfaceMaterial: {opacity: 0.4}}]});
  assert.equal(glass.transparent, true);
  assert.equal(glass.depthWrite, false);

  mat.map.dispose(); mat.dispose();
  cached.map.dispose(); cached.dispose();
  glass.map.dispose(); glass.dispose();
});

test('R148 benchmark: 256x256 map before/after metrics & detail 32 vs 16 slope check', () => {
  withNoopImageLoader(() => {
    const {source, raw} = loadBenchmarkMap();
    const map = parseMap(raw);
    const piece = map.pieces[0];

    const t0 = performance.now();
    const group = terrainVegetation(piece);
    const upfrontMs = performance.now() - t0;

    const stats40 = {chunksVisible: 0, chunksTotal: 0, instancesVisible: 0, instancesTotal: 0};
    const tVis40 = performance.now();
    updateVegetationVisibility(group, new T.Vector3(0, 2, 0), null, 40, stats40, 1, true);
    const vis40Ms = performance.now() - tVis40;

    const builtAt40 = group.children.filter(c => c.userData.built).length;
    const builtInstAt40 = group.children.reduce((s, c) => s + (c.userData.built ? c.userData.fullCount : 0), 0);
    let maxEdge40 = 0;
    let drawCalls40 = 0;
    let tris40 = 0;
    const byRule40 = {};
    for (const c of group.children) {
      if (!c.visible) continue;
      const ri = c.userData.ruleIndex;
      byRule40[ri] = (byRule40[ri] ?? 0) + c.count;
      const edge = Math.hypot(
        Math.max(Math.abs(c.userData.chunkBounds.minX), Math.abs(c.userData.chunkBounds.maxX)),
        Math.max(Math.abs(c.userData.chunkBounds.minZ), Math.abs(c.userData.chunkBounds.maxZ))
      );
      if (edge > maxEdge40) maxEdge40 = edge;
      drawCalls40 += Math.max(1, c.geometry.groups.length);
      tris40 += c.count * ((c.geometry.index?.count ?? c.geometry.attributes.position.count) / 3);
    }

    const stats25 = {chunksVisible: 0, chunksTotal: 0, instancesVisible: 0, instancesTotal: 0};
    updateVegetationVisibility(group, new T.Vector3(0, 2, 0), null, 25, stats25, 1, true);
    let maxEdge25 = 0;
    let drawCalls25 = 0;
    let tris25 = 0;
    const byRule25 = {};
    for (const c of group.children) {
      if (!c.visible) continue;
      const ri = c.userData.ruleIndex;
      byRule25[ri] = (byRule25[ri] ?? 0) + c.count;
      const edge = Math.hypot(
        Math.max(Math.abs(c.userData.chunkBounds.minX), Math.abs(c.userData.chunkBounds.maxX)),
        Math.max(Math.abs(c.userData.chunkBounds.minZ), Math.abs(c.userData.chunkBounds.maxZ))
      );
      if (edge > maxEdge25) maxEdge25 = edge;
      drawCalls25 += Math.max(1, c.geometry.groups.length);
      tris25 += c.count * ((c.geometry.index?.count ?? c.geometry.attributes.position.count) / 3);
    }

    const matrixBytesBuilt = group.children.reduce((s, c) => s + c.instanceMatrix.array.byteLength + (c.instanceColor?.array.byteLength ?? 0), 0);
    const totalInstances = stats40.instancesTotal;
    const matrixBytesFull = totalInstances * (16 + 3) * 4;

    console.log(`[R148 bench:${source}]`, JSON.stringify({
      upfrontMs: +upfrontMs.toFixed(1),
      vis40Ms: +vis40Ms.toFixed(1),
      chunksTotal: stats40.chunksTotal,
      builtChunksAt40: builtAt40,
      builtInstancesAt40: builtInstAt40,
      bufferMB_builtVsFull: `${(matrixBytesBuilt / 1e6).toFixed(2)}/${(matrixBytesFull / 1e6).toFixed(2)}`,
      fog40_inVR: {chunks: stats40.chunksVisible, inst: stats40.instancesVisible, tris: tris40, drawCalls: drawCalls40, maxEdgeM: +maxEdge40.toFixed(1), byRule: byRule40},
      fog25_inVR: {chunks: stats25.chunksVisible, inst: stats25.instancesVisible, tris: tris25, drawCalls: drawCalls25, maxEdgeM: +maxEdge25.toFixed(1), byRule: byRule25},
    }));

    assert.ok(builtInstAt40 < totalInstances * 0.25, 'lazy chunks should build <25% of instances near origin');
    assert.ok(maxEdge40 < 62, `expected tight fogFar=40 edge (<62m), got ${maxEdge40.toFixed(1)}m`);
    assert.ok(maxEdge25 < 50, `expected tight fogFar=25 edge (<50m), got ${maxEdge25.toFixed(1)}m`);
    assert.ok(stats25.instancesVisible < stats40.instancesVisible, 'fogFar=25 should cull more instances than fogFar=40');

    // Verify detail 32 -> 16 slope flattening causes more trees (not a NaN/geometry bug)
    const raw16 = structuredClone(raw);
    raw16.pieces[0].terrain.detail = 16;
    const p16 = parseMap(raw16).pieces[0];
    const g16 = terrainGeometry(p16);
    const group16 = terrainVegetation(p16);
    const col16 = terrainCollider(p16, null);
    const n = new T.Vector3();
    col16.normalAt(0, 0, n);
    assert.ok(Number.isFinite(n.y));
    assert.ok(group16.userData.distribution[0].count >= group.userData.distribution[0].count,
      'lowering detail 32->16 flattens slopes so >= as many trees pass maxSlope=10');
    console.log(`[R148 detail 32->16] trees: ${group.userData.distribution[0].count} -> ${group16.userData.distribution[0].count}, terrainTris: ${(piece.terrain.detail ** 2) * 2} -> ${g16.index.count / 3}`);

    g16.dispose();
    disposeVegetation(group16);
    disposeVegetation(group);
  });
});
