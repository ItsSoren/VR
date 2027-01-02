import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as T from 'three';

import { parseMap, makePiece } from '../gorilla-lab/map-format.js';
import { connectMaps } from '../gorilla-lab/custom-maps.js';
import { freeMeshCollider, triMeshContact, triMeshSweep } from '../gorilla-lab/free-mesh.js';
import { penetration } from '../gorilla-lab/physics.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const ORIGINAL_MAP_PATH = 'd:\\Downloads\\ma-nouvelle-map-montagne-v2.gorilla (5).json';
const FIXED_MAP_PATH = 'd:\\Downloads\\ma-nouvelle-map-montagne-v2-fixed.gorilla.json';
const ORIGINAL_MAP_BYTES = 3639705;

async function withStubbedDom(fn) {
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  globalThis.document = {
    querySelector: () => ({}),
    createElementNS: () => ({
      addEventListener(type, cb) {
        if (type === 'error') queueMicrotask(() => cb(new Error('no-img-in-node')));
      },
      removeEventListener() {},
      set src(_) {},
    }),
  };
  if (!globalThis.window) {
    globalThis.window = { dispatchEvent() {} };
  }
  try {
    return await fn();
  } finally {
    await new Promise((resolve) => setTimeout(resolve, 25));
    globalThis.document = originalDocument;
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
}

function makeTestArena() {
  const material = new T.MeshStandardMaterial();
  return {
    boxes: [],
    environment: null,
    bakeLightmap() {},
    setEnvironment(value) {
      this.environment = value;
    },
    mapMaterial() {
      return material;
    },
  };
}

function createHarness() {
  const scene = new T.Scene();
  const arena = makeTestArena();
  const maps = connectMaps({
    scene,
    arena,
    boot: new T.Vector3(),
    onReset() {},
    onVisual() {},
    getLevel: () => 0,
    defaultObjects: [],
  });
  return { scene, arena, maps };
}

function assertClearArrival(arrival, arena, freeMeshColliders = []) {
  const point = new T.Vector3(arrival.x, arrival.y, arrival.z);
  const normal = new T.Vector3();
  const offsets = [
    [0.23, 0.17],
    [1.11, 0.17],
    [1.45, 0.12],
  ];
  for (const [dy, radius] of offsets) {
    point.y = arrival.y + dy;
    for (const box of arena.boxes) {
      const depth = penetration(point, radius, box, normal);
      assert.ok(
        depth <= 0.008,
        `Arrival (${arrival.x}, ${arrival.y}, ${arrival.z}) obstructed by box at offset y+${dy} (depth=${depth.toFixed(4)})`
      );
    }
    for (const col of freeMeshColliders) {
      const depth = triMeshContact(point, radius, col, normal);
      assert.ok(
        depth <= 0.008,
        `Arrival (${arrival.x}, ${arrival.y}, ${arrival.z}) obstructed by freeMesh at offset y+${dy} (depth=${depth.toFixed(4)})`
      );
    }
  }
}

function collectReachablePipeInterior(pipePiece) {
  const col = freeMeshCollider(pipePiece);
  const hit = new T.Vector3();
  const normal = new T.Vector3();
  const mouthStart = new T.Vector3(25.5, 9.0, 79.5);
  const shaftStart = new T.Vector3(25.5, 7.5, 79.5);
  const mouthSweep = triMeshSweep(mouthStart, shaftStart, 0.17, col, hit, normal);
  assert.equal(mouthSweep, -1, 'Pipe mouth (25.5, 9, 79.5) must descend cleanly to (25.5, 7.5, 79.5)');

  const step = 0.35;
  const radius = 0.17;
  const key = (ix, iy, iz) => `${ix},${iy},${iz}`;
  const toWorld = (ix, iy, iz) =>
    new T.Vector3(shaftStart.x + ix * step, shaftStart.y + iy * step, shaftStart.z + iz * step);

  const visited = new Set(['0,0,0']);
  const points = [shaftStart.clone()];
  const queue = [[0, 0, 0]];
  let minY = shaftStart.y;

  const dirs = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ];

  for (let head = 0; head < queue.length && queue.length < 30_000; head++) {
    const [ix, iy, iz] = queue[head];
    const p = toWorld(ix, iy, iz);
    if (p.y < minY) minY = p.y;
    for (const [dx, dy, dz] of dirs) {
      const nx = ix + dx;
      const ny = iy + dy;
      const nz = iz + dz;
      const k = key(nx, ny, nz);
      if (visited.has(k)) continue;
      const np = toWorld(nx, ny, nz);
      if (np.y > 7.5 || np.y < -25 || np.x < 17 || np.x > 33 || np.z < 70 || np.z > 87) continue;
      if (triMeshContact(np, radius, col, normal) > 0) continue;
      if (triMeshSweep(p, np, radius, col, hit, normal) >= 0) continue;
      visited.add(k);
      queue.push([nx, ny, nz]);
      points.push(np);
    }
  }
  return { col, points, minY };
}

test('R192.1: parseMap round-trips teleportTo, skyZone, lamp, sceneryId transit-field, and boundary', () => {
  const longMessage = 'M'.repeat(150);
  const input = {
    format: 'gorilla-lab-map',
    version: 1,
    name: 'Portails & Ambiance',
    worldSize: 760,
    boundary: { diameter: 760, ceiling: 128 },
    spawn: { x: 0, y: -1.615, z: 3, yaw: -161.6 },
    pieces: [
      makePiece({
        name: 'Portail aller',
        x: 24.4,
        y: -14.3,
        z: 83.9,
        w: 3.2,
        h: 3.8,
        d: 3.2,
        pitch: 90,
        yaw: 15,
        roll: -10,
        solid: false,
        sceneryId: 'transit-field',
        color: '#c4121b',
        teleportTo: {
          x: 270,
          y: 0.08,
          z: 14,
          yaw: 45,
          message: longMessage,
        },
      }),
      makePiece({
        name: 'Zone ciel rouge',
        x: 270,
        y: 12,
        z: 0,
        w: 116,
        h: 64,
        d: 116,
        solid: false,
        skyZone: {
          label: 'Sanctuaire Écarlate',
          skyColor: '#4A0305',
          fogColor: '#3A0306',
          fogNear: 4,
          fogFar: 46,
          sunPower: 0.16,
          ambientPower: 0.34,
          fadeSeconds: 1.0,
        },
      }),
      makePiece({
        name: 'Lampe tuyau',
        x: 24.4,
        y: -13.2,
        z: 83.9,
        w: 0.35,
        h: 0.35,
        d: 0.35,
        solid: false,
        color: '#dc1420',
        lamp: {
          color: '#dc1420',
          power: 58,
          range: 28,
          decay: 1.0,
          permanent: true,
        },
      }),
      makePiece({
        name: 'Portail invalide',
        solid: false,
        teleportTo: { x: 1, y: Number.NaN, z: 2 },
      }),
    ],
  };

  const parsed = parseMap(JSON.stringify(input));
  const roundTripped = parseMap(JSON.stringify(parsed));

  assert.equal(roundTripped.worldSize, 760);
  assert.deepEqual(roundTripped.boundary, { diameter: 760, ceiling: 128 });

  const portal = roundTripped.pieces[0];
  assert.equal(portal.sceneryId, 'transit-field');
  assert.equal(portal.solid, false);
  assert.equal(portal.pitch, 90);
  assert.equal(portal.yaw, 15);
  assert.equal(portal.roll, -10);
  assert.deepEqual(portal.teleportTo, {
    x: 270,
    y: 0.08,
    z: 14,
    yaw: 45,
    message: 'M'.repeat(120),
  });

  const sky = roundTripped.pieces[1];
  assert.deepEqual(sky.skyZone, {
    label: 'Sanctuaire Écarlate',
    skyColor: '#4a0305',
    fogColor: '#3a0306',
    fogNear: 4,
    fogFar: 46,
    sunPower: 0.16,
    ambientPower: 0.34,
    fadeSeconds: 1.0,
  });

  const lamp = roundTripped.pieces[2];
  assert.deepEqual(lamp.lamp, {
    color: '#dc1420',
    power: 58,
    range: 28,
    decay: 1,
    permanent: true,
  });

  assert.equal('teleportTo' in roundTripped.pieces[3], false);
});

test('R192.2: checkTriggers handles static overlap, swept fast-fall prevHead, and transit-field Euler rotation', async () => {
  await withStubbedDom(() => {
    const { scene, maps } = createHarness();
    const map = parseMap({
      format: 'gorilla-lab-map',
      version: 1,
      name: 'Trigger & Transit Test',
      spawn: { x: 0, y: 0, z: 0, yaw: 0 },
      pieces: [
        makePiece({
          name: 'Portail fin horizontal',
          x: 0,
          y: 5,
          z: 0,
          w: 4,
          h: 0.4,
          d: 4,
          pitch: 90,
          yaw: 45,
          roll: 15,
          solid: false,
          sceneryId: 'transit-field',
          color: '#c4121b',
          teleportTo: { x: 200, y: 1, z: 0, yaw: 90, message: 'Téléportation OK' },
        }),
      ],
    });

    maps.load(map);

    // Verify transit-field mesh received full YXZ pitch/yaw/roll Euler orientation.
    const transitMeshes = [];
    scene.traverse((obj) => {
      if (obj.isMesh && obj.userData?.mapIndex === 0) transitMeshes.push(obj);
    });
    assert.ok(transitMeshes.length >= 1, 'Expected transit-field mesh in scene for piece 0');
    const portalMesh = transitMeshes[0];
    assert.equal(portalMesh.rotation.order, 'YXZ');
    assert.ok(Math.abs(portalMesh.rotation.x - T.MathUtils.degToRad(90)) < 1e-5, 'pitch=90 must apply to rotation.x');
    assert.ok(Math.abs(portalMesh.rotation.y - T.MathUtils.degToRad(45)) < 1e-5, 'yaw=45 must apply to rotation.y');
    assert.ok(Math.abs(portalMesh.rotation.z - T.MathUtils.degToRad(15)) < 1e-5, 'roll=15 must apply to rotation.z');

    // Fast-fall pass across y=5 without static overlap at prevHead (y=8 -> [6.55, 8]) or worldHead (y=2 -> [0.55, 2]).
    const prevHead = new T.Vector3(0, 8, 0);
    const fastHead = new T.Vector3(0, 2, 0);

    // Without prevHead (backwards-compatible default), static check misses the skipped portal.
    assert.deepEqual(maps.checkTriggers(fastHead, true), []);

    // With prevHead, swept check detects crossing the thin horizontal portal.
    const sweptEvents = maps.checkTriggers(fastHead, true, prevHead);
    assert.equal(sweptEvents.length, 1);
    assert.equal(sweptEvents[0].phase, 'enter');
    assert.equal(sweptEvents[0].teleportTo.x, 200);
    assert.equal(sweptEvents[0].teleportTo.message, 'Téléportation OK');

    // Exiting, then testing static overlap at head inside portal box (y=5.1).
    assert.equal(maps.checkTriggers(new T.Vector3(0, 12, 0), true, new T.Vector3(0, 12, 0)).length, 1);
    const staticEvents = maps.checkTriggers(new T.Vector3(0, 5.1, 0));
    assert.equal(staticEvents.length, 1);
    assert.equal(staticEvents[0].phase, 'enter');
    assert.equal(staticEvents[0].teleportTo.x, 200);
  });
});

test('R192.3: fixed map meets portal clearance, pipe red lights, lateral >100m red zone, skyZone, boundary, and original integrity invariants', async (t) => {
  if (!fs.existsSync(ORIGINAL_MAP_PATH) || !fs.existsSync(FIXED_MAP_PATH)) {
    t.skip('External map fixtures in d:\\Downloads are not present');
    return;
  }
  const originalStat = fs.statSync(ORIGINAL_MAP_PATH);
  assert.equal(originalStat.size, ORIGINAL_MAP_BYTES, 'Original input map size must remain untouched');

  const originalRaw = JSON.parse(fs.readFileSync(ORIGINAL_MAP_PATH, 'utf8'));
  assert.equal(originalRaw.pieces.length, 26);
  const origPortal = originalRaw.pieces.find((p) => p.name === 'Portail du gouffre');
  assert.ok(origPortal && origPortal.y === -20.5, 'Original map Portail du gouffre must remain untouched');

  assert.ok(fs.existsSync(FIXED_MAP_PATH), `Missing fixed output map: ${FIXED_MAP_PATH}`);
  const fixedRaw = fs.readFileSync(FIXED_MAP_PATH, 'utf8');
  const map = parseMap(fixedRaw);

  // 1. Permanent light budget <= 8 and zero kind:'spot' lamps (D3D11 MAX_TEXTURE_IMAGE_UNITS=16 safety)
  const permanentLights = map.pieces.filter((p) => p.lamp?.permanent === true);
  assert.ok(
    permanentLights.length <= 8,
    `Expected <= 8 permanent: true lights, got ${permanentLights.length}`
  );
  const spotLights = map.pieces.filter((p) => p.lamp?.kind === 'spot');
  assert.equal(
    spotLights.length,
    0,
    `Expected 0 kind: 'spot' lamps (D3D11 MAX_TEXTURE_IMAGE_UNITS=16 safety), got ${spotLights.length}`
  );

  // 2. Pipe 3D BFS clearance from mouth (25.5, 9, 79.5) reaches Portail du gouffre above y=-16.25 seal
  const pipePiece = map.pieces.find((p) => p.freeMesh);
  assert.ok(pipePiece?.freeMesh, 'Fixed map must retain the sculpted pipe freeMesh piece');
  const { points: reachablePipePts, minY } = collectReachablePipeInterior(pipePiece);
  assert.ok(reachablePipePts.length > 50, 'Expected substantial reachable pipe interior from mouth');
  assert.ok(minY >= -16.6, `Reachable pipe floor should remain above seal band, got minY=${minY.toFixed(2)}`);

  const portalPiece = map.pieces.find((p) => p.name === 'Portail du gouffre');
  assert.ok(portalPiece && portalPiece.teleportTo, 'Fixed map must contain Portail du gouffre with teleportTo');
  assert.equal(portalPiece.solid, false);
  assert.ok(portalPiece.y > -16.25, `Portail du gouffre center (${portalPiece.y}) must sit above y=-16.25 seal`);

  const invQuat = new T.Quaternion()
    .setFromEuler(
      new T.Euler(
        T.MathUtils.degToRad(portalPiece.pitch),
        T.MathUtils.degToRad(portalPiece.yaw),
        T.MathUtils.degToRad(portalPiece.roll ?? 0),
        'YXZ'
      )
    )
    .invert();
  const portalPos = new T.Vector3(portalPiece.x, portalPiece.y, portalPiece.z);
  const halfW = portalPiece.w * 0.5;
  const halfH = portalPiece.h * 0.5;
  const halfD = portalPiece.d * 0.5;
  const localTmp = new T.Vector3();

  const reachableTriggerPoints = reachablePipePts.filter((pt) => {
    localTmp.copy(pt).sub(portalPos).applyQuaternion(invQuat);
    return (
      Math.abs(localTmp.x) <= halfW &&
      Math.abs(localTmp.y) <= halfH &&
      Math.abs(localTmp.z) <= halfD
    );
  });
  assert.ok(
    reachableTriggerPoints.length > 0,
    'Open 3D BFS from pipe mouth (25.5, 9, 79.5) must intersect Portail du gouffre trigger volume'
  );

  // 3. Red lamps exist inside reachable pipe interior
  const pipeRedLamps = map.pieces.filter((p) => {
    if (!p.lamp) return false;
    const hex = (p.lamp.color || p.color || '').replace('#', '');
    if (hex.length !== 6) return false;
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    if (!(r > 100 && r > g * 2 && r > b * 2)) return false;
    const lp = new T.Vector3(p.x, p.y, p.z);
    return reachablePipePts.some((pt) => pt.distanceTo(lp) <= 0.75);
  });
  assert.ok(
    pipeRedLamps.length >= 1,
    'At least one red lamp must sit inside the reachable pipe interior of pieces[25]'
  );

  // 4. Lateral destination zone (>100m from main terrain edge, surface elevation, inside skyZone and boundary)
  const terrain = map.pieces[0];
  const xMaxTerrain = terrain.x + terrain.w * 0.5;
  const destPieces = map.pieces.filter((p) => !p.skyZone && p.x > xMaxTerrain + 50);
  assert.ok(destPieces.length >= 5, 'Expected developed destination zone pieces laterally beyond main terrain');

  const xMinDest = Math.min(...destPieces.map((p) => p.x - p.w * 0.5));
  const lateralGap = xMinDest - xMaxTerrain;
  assert.ok(
    lateralGap > 100,
    `Destination zone must be > 100 m laterally from main terrain edge (gap=${lateralGap.toFixed(2)} m)`
  );

  for (const p of destPieces) {
    assert.ok(
      p.y >= -10,
      `Destination piece "${p.name}" at y=${p.y} must be at surface elevation, not underneath the map`
    );
  }

  assert.ok(map.boundary?.diameter > 0, 'Fixed map must define boundary.diameter');
  const maxRadius = map.boundary.diameter * 0.5;
  const arrivalDest = { x: 270, y: 0.08, z: 14 };
  const arrivalForest = { x: 0, y: -1.615, z: 3 };
  assert.ok(
    Math.hypot(arrivalDest.x, arrivalDest.z) / maxRadius < 0.85,
    'Destination arrival borderRatio must be < 0.85'
  );
  for (const p of destPieces) {
    const cornerRadius = Math.hypot(
      Math.abs(p.x) + p.w * 0.5,
      Math.abs(p.z) + p.d * 0.5
    );
    assert.ok(
      cornerRadius / maxRadius < 0.85,
      `Destination piece "${p.name}" borderRatio=${(cornerRadius / maxRadius).toFixed(3)} must be < 0.85`
    );
  }

  // 5. Runtime check via connectMaps: skyZone isolation, arrival clearance, trigger fire
  await withStubbedDom(() => {
    const { arena, maps } = createHarness();
    try {
      maps.load(map);

      const destSky = maps.skyZoneAt(new T.Vector3(arrivalDest.x, arrivalDest.y + 1, arrivalDest.z));
      assert.ok(destSky, 'Destination arrival must be inside a skyZone');
      assert.equal(destSky.skyColor, '#4a0305');
      assert.equal(destSky.fogColor, '#3a0306');

      for (const p of destPieces) {
        const pSky = maps.skyZoneAt(new T.Vector3(p.x, p.y, p.z));
        assert.ok(pSky && pSky.skyColor === '#4a0305', `Destination piece "${p.name}" must lie inside red skyZone`);
      }

      const forestSky = maps.skyZoneAt(new T.Vector3(arrivalForest.x, arrivalForest.y + 1, arrivalForest.z));
      assert.equal(forestSky, null, 'Forest spawn must remain outside the red skyZone');
      const terrainEdgeSky = maps.skyZoneAt(new T.Vector3(xMaxTerrain - 1, 0, 0));
      assert.equal(terrainEdgeSky, null, 'Main forest terrain must remain outside the red skyZone');

      const pipeCol = freeMeshCollider(pipePiece);
      assertClearArrival(arrivalDest, arena);
      assertClearArrival(arrivalForest, arena, [pipeCol]);

      // Trigger Portail du gouffre from a verified reachable interior point
      const triggerHead = reachableTriggerPoints[0].clone().add(new T.Vector3(0, 0.4, 0));
      const events = maps.checkTriggers(triggerHead);
      const portalEvent = events.find((e) => e.teleportTo);
      assert.ok(portalEvent, 'Reaching Portail du gouffre must emit a teleportTo trigger event');
      assert.equal(portalEvent.teleportTo.x, 270);
      assert.equal(portalEvent.teleportTo.y, 0.08);
      assert.equal(portalEvent.teleportTo.z, 14);
    } finally {
      maps.reset();
    }
  });
});

test('R192.4: editor.html exposes portal UI & CSS visibility fix and editor-portals.js helpers operate cleanly', async () => {
  const editorHtmlPath = path.join(repoRoot, 'gorilla-lab', 'editor.html');
  const editorJsPath = path.join(repoRoot, 'gorilla-lab', 'editor.js');
  const editorPortalsPath = path.join(repoRoot, 'gorilla-lab', 'editor-portals.js');

  const html = fs.readFileSync(editorHtmlPath, 'utf8');
  const editorJs = fs.readFileSync(editorJsPath, 'utf8');
  const requiredHtmlIds = [
    'portal-controls',
    'portal-enabled',
    'portal-x',
    'portal-y',
    'portal-z',
    'portal-yaw',
    'portal-message',
    'portal-visual',
    'portal-capture-view',
    'portal-focus-dest',
    'portal-create-return',
    'portal-ensure-skyzone',
    'sky-zone-controls',
  ];
  for (const id of requiredHtmlIds) {
    assert.ok(
      html.includes(`id="${id}"`) || html.includes(`id='${id}'`),
      `gorilla-lab/editor.html must contain element #${id}`
    );
  }
  assert.ok(
    html.includes('id="create-portal"') ||
      html.includes("id='create-portal'") ||
      editorJs.includes("id='create-portal'") ||
      editorJs.includes('id="create-portal"'),
    'Editor must define #create-portal in editor.html or editor.js'
  );

  // CSS visibility fix: object tab must NOT unconditionally hide #portal-controls / #sky-zone-controls
  assert.ok(
    !/#scene-sidebar\[data-tab="object"\]\s*#piece-inspector\s*>\s*details\s*\{[^}]*display\s*:\s*none[^}]*\}/.test(html),
    'gorilla-lab/editor.html must not unconditionally hide all #piece-inspector>details on data-tab="object"'
  );
  assert.ok(
    /#scene-sidebar\[data-tab="object"\]\s*#piece-inspector\s*>\s*details:not\(#portal-controls\):not\(#sky-zone-controls\)/.test(html),
    'gorilla-lab/editor.html must keep #portal-controls and #sky-zone-controls visible on data-tab="object"'
  );

  assert.ok(editorJs.includes('teleportTo'), 'gorilla-lab/editor.js must handle teleportTo portals');

  assert.ok(fs.existsSync(editorPortalsPath), 'gorilla-lab/editor-portals.js must exist');
  const portalMod = await import('../gorilla-lab/editor-portals.js');
  const exportedFns = Object.entries(portalMod).filter(([, v]) => typeof v === 'function');
  assert.ok(exportedFns.length >= 1, 'gorilla-lab/editor-portals.js must export portal helper functions');

  // Exercise exported pure helpers cleanly
  assert.equal(portalMod.canPieceBePortal(makePiece({ solid: false })), true);
  assert.equal(portalMod.canPieceBePortal(makePiece({ freeMesh: { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] } })), false);

  const placed = portalMod.suggestPortalPlacement({
    target: { x: 10, y: 0, z: 20 },
    cameraPosition: { x: 10, y: 5, z: 30 },
    worldSize: 760,
    spawn: { x: 0, y: -1.615, z: 3, yaw: -161.6 },
  });
  assert.equal(placed.solid, false);
  assert.equal(placed.sceneryId, 'transit-field');
  assert.equal(placed.teleportTo.x, 0);
  assert.equal(placed.teleportTo.z, 3);

  const captured = portalMod.captureViewToTeleportTo({
    target: { x: 270, y: 0.08, z: 14 },
    cameraPosition: { x: 270, y: 4, z: 24 },
    currentTeleportTo: { message: 'Bienvenue' },
  });
  assert.equal(captured.x, 270);
  assert.equal(captured.y, 0.08);
  assert.equal(captured.z, 14);
  assert.equal(captured.message, 'Bienvenue');

  const ret = portalMod.buildReturnPortalPiece(placed, { spawn: { x: 0, y: -1.615, z: 3, yaw: -161.6 }, worldSize: 760 });
  assert.equal(ret.solid, false);
  assert.equal(ret.sceneryId, 'transit-field');
  assert.ok(ret.teleportTo);

  const zone = portalMod.buildSkyZoneForDestination(
    makePiece({ name: 'Aller', teleportTo: { x: 270, y: 0.08, z: 14, yaw: 0 } }),
    { worldSize: 760 }
  );
  assert.equal(zone.solid, false);
  assert.equal(zone.skyZone.skyColor, '#4a0305');
  assert.equal(portalMod.findSkyZoneAtPoint([zone], { x: 270, y: 1, z: 14 }), 0);
});

test('R192.5: recovery ramps and side pillars have unobstructed exits and PC-playable step heights', async (t) => {
  if (!fs.existsSync(FIXED_MAP_PATH)) {
    t.skip('External fixed map fixture in d:\\Downloads is not present');
    return;
  }
  const map = parseMap(fs.readFileSync(FIXED_MAP_PATH, 'utf8'));

  const byName = new Map(map.pieces.map((p) => [p.name, p]));
  const esplanade = byName.get('Esplanade écarlate');
  assert.ok(esplanade, 'Fixed map must contain Esplanade écarlate');
  const esplanadeTop = esplanade.y + esplanade.h * 0.5;

  // 1. Recovery ramp top exits (z = -2.0) onto Esplanade écarlate must be unobstructed (parapet <= 0.24 m)
  const recoveryRamps = ['Rampe récupération Ouest', 'Rampe récupération Est'].map((name) => {
    const p = byName.get(name);
    assert.ok(p, `Fixed map must contain ${name}`);
    return p;
  });

  await withStubbedDom(() => {
    const { arena, maps } = createHarness();
    try {
      maps.load(map);
      const normal = new T.Vector3();
      for (const ramp of recoveryRamps) {
        const rampXMin = ramp.x - ramp.w * 0.5 + 0.25;
        const rampXMax = ramp.x + ramp.w * 0.5 - 0.25;
        const exitZ = ramp.z + ramp.d * 0.5; // -2.0 at top of recovery ramp

        for (const piece of map.pieces) {
          if (!piece.solid || piece === ramp || piece === esplanade) continue;
          const pXMin = piece.x - piece.w * 0.5;
          const pXMax = piece.x + piece.w * 0.5;
          const pZMin = piece.z - piece.d * 0.5;
          const pZMax = piece.z + piece.d * 0.5;
          const overlapsX = pXMax > rampXMin && pXMin < rampXMax;
          const overlapsExitZ = pZMax > exitZ - 0.2 && pZMin < exitZ + 1.2;
          if (overlapsX && overlapsExitZ) {
            const pieceTop = piece.y + piece.h * 0.5;
            assert.ok(
              pieceTop <= esplanadeTop + 0.24,
              `${ramp.name} top exit blocked by "${piece.name}" (top=${pieceTop.toFixed(2)} > ${(esplanadeTop + 0.24).toFixed(2)})`
            );
          }
        }

        // Verify 3D sphere clearance across the ramp width through the exit corridor onto the esplanade
        for (let i = 0; i < 5; i++) {
          const sx = rampXMin + ((rampXMax - rampXMin) * i) / 4;
          for (const sz of [exitZ - 0.1, exitZ + 0.4, exitZ + 0.9]) {
            for (const sy of [esplanadeTop + 0.42, esplanadeTop + 0.85, esplanadeTop + 1.4]) {
              const pt = new T.Vector3(sx, sy, sz);
              for (const box of arena.boxes) {
                const depth = penetration(pt, 0.17, box, normal);
                assert.ok(
                  depth <= 0.008,
                  `${ramp.name} exit corridor obstructed at (${sx.toFixed(2)}, ${sy.toFixed(2)}, ${sz.toFixed(2)}) depth=${depth.toFixed(3)}`
                );
              }
            }
          }
        }
      }
    } finally {
      maps.reset();
    }
  });

  // 2. Side pillars (Pilier O1..ON, Pilier E1..EN) have PC-playable step heights (<= 0.65 m)
  const autel = byName.get('Autel du retour');
  assert.ok(autel, 'Fixed map must contain Autel du retour');
  const autelTop = autel.y + autel.h * 0.5;

  for (const prefix of ['Pilier O', 'Pilier E']) {
    const pillars = map.pieces
      .map((p) => {
        const m = new RegExp(`^${prefix}(\\d+)$`).exec(p.name);
        return m ? { idx: Number(m[1]), piece: p } : null;
      })
      .filter(Boolean)
      .sort((a, b) => a.idx - b.idx)
      .map((entry) => entry.piece);
    assert.ok(pillars.length >= 4, `Expected at least 4 ${prefix}* pillars`);
    const tops = pillars.map((p) => p.y + p.h * 0.5);

    // First pillar reachable from esplanade or an adjacent intermediate solid step within 4.5 m
    const first = pillars[0];
    const firstTop = tops[0];
    const nearbySupports = map.pieces.filter((p) => {
      if (!p.solid || pillars.includes(p)) return false;
      const dx = Math.max(0, Math.abs(first.x - p.x) - (first.w + p.w) * 0.5);
      const dz = Math.max(0, Math.abs(first.z - p.z) - (first.d + p.d) * 0.5);
      return Math.hypot(dx, dz) <= 4.5;
    });
    const bestSupportTop = Math.max(esplanadeTop, ...nearbySupports.map((p) => p.y + p.h * 0.5));
    assert.ok(
      firstTop - bestSupportTop <= 0.65 + 1e-6,
      `${first.name} step height (${(firstTop - bestSupportTop).toFixed(3)} m) exceeds 0.65 m`
    );

    for (let i = 1; i < pillars.length; i++) {
      const delta = tops[i] - tops[i - 1];
      assert.ok(
        delta <= 0.65 + 1e-6,
        `${pillars[i].name} step height from ${pillars[i - 1].name} (${delta.toFixed(3)} m) exceeds 0.65 m`
      );
    }

    assert.ok(
      autelTop - tops[pillars.length - 1] <= 0.65 + 1e-6,
      `Autel du retour step height from ${pillars[pillars.length - 1].name} (${(autelTop - tops[pillars.length - 1]).toFixed(3)} m) exceeds 0.65 m`
    );
  }
});
