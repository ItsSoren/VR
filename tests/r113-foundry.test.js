import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as T from 'three';
import {
  addDirectFace,
  arcDirectPoints,
  createDirectGeometry,
  directCube,
  directLimits,
  eraseDirectFace,
  extrudeDirectFace,
  faceBasis,
  insertDirectEdgePoint,
  insetDirectFace,
  normalizeDirectMesh,
  revolveDirectFace,
  scaleDirectFace,
  splitDirectFace,
  sweepDirectFace,
} from '../gorilla-lab/direct-mesh.js';
import { openDirectStudio } from '../gorilla-lab/direct-studio.js';
import {
  createModelPartGeometry,
  createModelUnitGeometry,
  modelStaticCollisionGeometries,
  normalizeModelPack,
} from '../gorilla-lab/model-pack.js';
import { parseMap } from '../gorilla-lab/map-format.js';

function meshVolume(data) {
  const g = createDirectGeometry(data);
  const a = g.attributes.position.array;
  let total = 0;
  for (let i = 0; i < a.length; i += 9) {
    total += (
      a[i] * (a[i + 4] * a[i + 8] - a[i + 5] * a[i + 7]) +
      a[i + 1] * (a[i + 5] * a[i + 6] - a[i + 3] * a[i + 8]) +
      a[i + 2] * (a[i + 3] * a[i + 7] - a[i + 4] * a[i + 6])
    ) / 6;
  }
  g.dispose();
  return total;
}

function isManifold(data) {
  const edges = new Map();
  for (const f of data.faces) {
    for (const loop of [f.outer, ...f.holes]) {
      for (let i = 0; i < loop.length; i++) {
        const a = loop[i];
        const b = loop[(i + 1) % loop.length];
        const key = `${Math.min(a, b)}:${Math.max(a, b)}`;
        edges.set(key, (edges.get(key) ?? 0) + (a < b ? 1 : -1));
      }
    }
  }
  return [...edges.values()].every(v => v === 0);
}

// Lightweight DOM harness to exercise openDirectStudio's 14 interactive tools in Node.
class MockElement {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parentElement = null;
    this.attributes = new Map();
    this.dataset = {};
    this.classList = {
      _set: new Set(),
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
      contains(c) { return this._set.has(c); },
    };
    this._className = '';
    this.listeners = new Map();
    this.textContent = '';
    this.value = '';
    this.disabled = false;
    this._innerHTML = '';
    this.isConnected = false;
    this.onclick = null;
    this.onchange = null;
    this._rect = { left: 0, top: 0, width: 800, height: 600 };
  }
  set className(v) {
    this._className = String(v);
    this.classList._set = new Set(this._className.split(/\s+/).filter(Boolean));
  }
  get className() { return this._className; }
  set innerHTML(html) {
    this._innerHTML = html;
    this.children = [];
    // Parse the direct-studio panel controls needed by openDirectStudio.
    const specs = [
      ['select', 'plane', 'ground'],
      ['select', 'snap', '.01'],
      ['input', 'measure', ''],
      ['button', 'apply', ''],
      ['button', 'close-loop', ''],
      ['button', 'cancel', ''],
      ['output', 'count', ''],
    ];
    for (const [tag, direct, val] of specs) {
      const el = new MockElement(tag);
      el.dataset.direct = direct;
      el.value = val;
      el.parentElement = this;
      el.isConnected = this.isConnected;
      this.children.push(el);
    }
    const hint = new MockElement('div');
    hint.classList.add('direct-hint');
    hint.parentElement = this;
    hint.isConnected = this.isConnected;
    this.children.push(hint);
  }
  get innerHTML() { return this._innerHTML; }
  append(...nodes) {
    for (const n of nodes) {
      n.parentElement = this;
      n._setConnected(this.isConnected);
      this.children.push(n);
    }
  }
  _setConnected(flag) {
    this.isConnected = flag;
    for (const c of this.children) c._setConnected(flag);
  }
  remove() {
    if (this.parentElement) {
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
    this._setConnected(false);
  }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.get(k) ?? null; }
  getBoundingClientRect() { return this._rect; }
  closest() { return null; }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const list = this.listeners.get(type);
    if (!list) return;
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  }
  dispatch(type, event) {
    const list = [...(this.listeners.get(type) ?? [])];
    for (const fn of list) fn(event);
  }
  querySelector(sel) {
    const m = sel.match(/^\[data-direct="(.+)"\]$/);
    if (m) return this.children.find(c => c.dataset.direct === m[1]) ?? null;
    if (sel === '.direct-hint') return this.children.find(c => c.classList.contains('direct-hint')) ?? null;
    return null;
  }
  querySelectorAll(sel) {
    if (sel === '[data-direct-tool]') return this.children.filter(c => 'directTool' in c.dataset);
    return [];
  }
}

function createStudioHarness({ initial = null, part = null, initialTool = 'line', cameraPos = [0, 4, 0.001], cameraTarget = [0, 0, 0], onHistory } = {}) {
  const root = new MockElement('div');
  root.isConnected = true;
  const canvas = new MockElement('canvas');
  root.append(canvas);

  const toolbar = new MockElement('nav');
  const toolIds = ['select', 'line', 'rectangle', 'circle', 'arc', 'curve', 'freehand', 'edge', 'revolve', 'sweep', 'push', 'inset', 'scale', 'erase'];
  for (const id of toolIds) {
    const btn = new MockElement('button');
    btn.dataset.directTool = id;
    btn.setAttribute('aria-pressed', 'false');
    toolbar.append(btn);
  }

  const windowListeners = new Map();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = {
    activeElement: null,
    createElement: tag => new MockElement(tag),
    querySelector: sel => (sel === '.tool-rail:not(.sculpt-rail)' ? toolbar : null),
  };
  globalThis.window = {
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = windowListeners.get(type);
      if (!list) return;
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
  };

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(45, 800 / 600, 0.05, 100);
  camera.position.set(...cameraPos);
  camera.lookAt(...cameraTarget);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();

  const orbit = { mouseButtons: { LEFT: 'ROTATE' } };
  const applied = [];
  let closedCount = 0;

  const studio = openDirectStudio({
    canvas,
    camera,
    scene,
    orbit,
    render() {},
    initial,
    part,
    initialTool,
    onApply(mesh) { applied.push(structuredClone(mesh)); },
    onHistory,
    onClose() { closedCount++; },
  });

  const panel = root.children.find(c => c.classList.contains('direct-workspace'));
  const ctrl = id => panel.querySelector(`[data-direct="${id}"]`);
  const hint = () => panel.querySelector('.direct-hint').textContent;

  const project = worldPt => {
    const v = new T.Vector3(...worldPt).project(camera);
    return [(v.x + 1) * 400, (1 - v.y) * 300];
  };
  const makePointer = (x, y, extra = {}) => ({
    button: 0,
    buttons: 0,
    pointerId: 1,
    clientX: x,
    clientY: y,
    shiftKey: false,
    preventDefault() {},
    stopImmediatePropagation() {},
    ...extra,
  });
  const moveTo = (worldPt, offsetPx = [0, 0], extra = {}) => {
    const [x, y] = project(worldPt);
    canvas.dispatch('pointermove', makePointer(x + offsetPx[0], y + offsetPx[1], extra));
  };
  const clickAt = (worldPt, offsetPx = [0, 0], extra = {}) => {
    const [x, y] = project(worldPt);
    const ev = makePointer(x + offsetPx[0], y + offsetPx[1], extra);
    canvas.dispatch('pointermove', ev);
    canvas.dispatch('pointerdown', ev);
    canvas.dispatch('pointerup', ev);
  };
  const pressKey = (key, extra = {}) => {
    const ev = {
      key,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
      target: { closest: () => null },
      preventDefault() {},
      stopImmediatePropagation() {},
      ...extra,
    };
    for (const fn of [...(windowListeners.get('keydown') ?? [])]) fn(ev);
  };
  const cleanup = () => {
    studio.close();
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  };

  return {
    studio,
    canvas,
    toolbar,
    panel,
    ctrl,
    hint,
    applied,
    project,
    moveTo,
    clickAt,
    pressKey,
    orbit,
    camera,
    isClosed: () => closedCount > 0,
    cleanup,
  };
}

test('model-editor.html exposes all 14 Foundry construction tools in the compact sidebar', () => {
  const html = fs.readFileSync(path.resolve('gorilla-lab/model-editor.html'), 'utf8');
  const expected = [
    'select', 'line', 'rectangle', 'circle', 'arc', 'curve', 'freehand',
    'edge', 'push', 'inset', 'scale', 'revolve', 'sweep', 'erase',
  ];
  const matches = [...html.matchAll(/data-direct-tool="([^"]+)"/g)].map(m => m[1]);
  assert.equal(matches.length, 14);
  assert.deepEqual(new Set(matches), new Set(expected));
});

test('repeated positive and negative extrusion keeps solid manifold without folded walls', () => {
  const base = addDirectFace({ vertices: [], faces: [] }, [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], -1, [0, 0, 1]);
  const cube = extrudeDirectFace(base, 0, 1);
  assert.equal(cube.faces.length, 6);
  assert.ok(Math.abs(meshVolume(cube) - 1.0) < 1e-6);

  // Pull top face higher (+0.5), push it down (-0.3), push deeper (-0.5) -> net height 0.7
  const taller = extrudeDirectFace(cube, 0, 0.5);
  assert.equal(taller.faces.length, 6);
  assert.equal(taller.vertices.length, 8);
  assert.ok(isManifold(taller));
  assert.ok(Math.abs(meshVolume(taller) - 1.5) < 1e-6);

  const mid = extrudeDirectFace(taller, 0, -0.3);
  assert.equal(mid.faces.length, 6);
  assert.ok(isManifold(mid));
  assert.ok(Math.abs(meshVolume(mid) - 1.2) < 1e-6);

  const shorter = extrudeDirectFace(mid, 0, -0.5);
  assert.equal(shorter.faces.length, 6);
  assert.ok(isManifold(shorter));
  assert.ok(Math.abs(meshVolume(shorter) - 0.7) < 1e-6);

  // Pushing past the opposite face must throw instead of inverting or folding walls
  assert.throws(() => extrudeDirectFace(shorter, 0, -0.8), /bloquée/i);

  // Chimney repeated positive & negative push/pull
  const withInset = insetDirectFace(cube, 0, 0.2); // inner 0.6 x 0.6 = 0.36
  const chimneyUp = extrudeDirectFace(withInset, withInset.faces.length - 1, 0.5);
  assert.ok(isManifold(chimneyUp));
  assert.ok(Math.abs(meshVolume(chimneyUp) - 1.18) < 1e-6);
  const chimneyTaller = extrudeDirectFace(chimneyUp, chimneyUp.faces.length - 1 - 4, 0.3);
  // Find the top cap of the chimney (highest z)
  const capIndex = chimneyUp.faces.findIndex(f => f.outer.every(id => Math.abs(chimneyUp.vertices[id][2] - 1.5) < 1e-5));
  assert.ok(capIndex >= 0);
  const raised = extrudeDirectFace(chimneyUp, capIndex, 0.3);
  assert.ok(isManifold(raised));
  assert.ok(Math.abs(meshVolume(raised) - (1 + 0.36 * 0.8)) < 1e-6);
  const lowered = extrudeDirectFace(raised, capIndex, -0.4);
  assert.ok(isManifold(lowered));
  assert.ok(Math.abs(meshVolume(lowered) - (1 + 0.36 * 0.4)) < 1e-6);
  assert.ok(chimneyTaller);

  // Recessed pocket repeated push (deeper) and pull (shallower)
  const pocket = extrudeDirectFace(withInset, withInset.faces.length - 1, -0.3);
  const floorIndex = pocket.faces.findIndex(f => f.outer.every(id => Math.abs(pocket.vertices[id][2] - 0.7) < 1e-5));
  assert.ok(floorIndex >= 0);
  const deeper = extrudeDirectFace(pocket, floorIndex, -0.2);
  assert.ok(isManifold(deeper));
  assert.ok(Math.abs(meshVolume(deeper) - (1 - 0.36 * 0.5)) < 1e-6);
  const shallower = extrudeDirectFace(deeper, floorIndex, 0.25);
  assert.ok(isManifold(shallower));
  assert.ok(Math.abs(meshVolume(shallower) - (1 - 0.36 * 0.25)) < 1e-6);
});

test('offset/inset works even after midpoint vertex insertion on an edge', () => {
  const cube = directCube();
  const withMidpoint = insertDirectEdgePoint(cube, 0, [0, -0.5, 0.5]);
  assert.equal(withMidpoint.faces[0].outer.length, 5);
  assert.ok(isManifold(withMidpoint));
  const offset = insetDirectFace(withMidpoint, 0, 0.1);
  assert.equal(offset.faces[0].holes.length, 1);
  assert.ok(isManifold(offset));
  const extruded = extrudeDirectFace(offset, offset.faces.length - 1, 0.2);
  assert.ok(isManifold(extruded));
  assert.ok(Math.abs(meshVolume(extruded) - (1 + 0.8 * 0.8 * 0.2)) < 1e-5);
});

test('revolve and sweep handle 32-vertex circles without overflowing face or vertex limits', () => {
  const circlePts = Array.from({ length: 32 }, (_, i) => [
    0.8 + 0.15 * Math.cos(2 * Math.PI * i / 32),
    0.15 * Math.sin(2 * Math.PI * i / 32),
    0,
  ]);
  // Include an existing cube in the same mesh so face budget is non-zero
  const withCubeAndCircle = addDirectFace(directCube(), circlePts, -1, [0, 0, 1]);
  const revolved = revolveDirectFace(withCubeAndCircle, withCubeAndCircle.faces.length - 1, [0, -1, 0], [0, 1, 0], 32);
  assert.ok(revolved.faces.length <= directLimits.faces);
  assert.ok(revolved.vertices.length <= directLimits.vertices);
  assert.ok(isManifold(revolved));
  assert.ok(meshVolume(revolved) > 1.2); // cube (1.0) + torus (~0.355)

  // Sweep a 32-vertex circle along a 4-point curved path
  const circleOnly = addDirectFace({ vertices: [], faces: [] }, circlePts, -1, [0, 0, 1]);
  const swept = sweepDirectFace(circleOnly, 0, [[0, 0, 0], [0.8, 0, 0], [1.6, 0, 0.8], [2.4, 0, 0.8]]);
  assert.ok(swept.faces.length <= directLimits.faces);
  assert.ok(swept.vertices.length <= directLimits.vertices);
  assert.ok(isManifold(swept));
  assert.ok(meshVolume(swept) > 0.15);
});

test('interactive studio: line loop closing, vertex/midpoint/edge snapping, and face splitting', () => {
  const h = createStudioHarness({ initialTool: 'line', cameraPos: [0, 4, 0.001] });
  try {
    h.ctrl('snap').value = '.05';
    // Draw a 1m x 1m square on ground plane XZ and close loop by clicking near vertex 0
    h.clickAt([-0.5, 0, -0.5]);
    h.clickAt([0.5, 0, -0.5]);
    h.clickAt([0.5, 0, 0.5]);
    h.clickAt([-0.5, 0, 0.5]);
    // Click 4px away from first vertex -> vertex snap closes the loop
    h.clickAt([-0.5, 0, -0.5], [4, -3]);
    assert.equal(h.applied.length, 1);
    assert.equal(h.studio.getState().data.faces.length, 1);

    // Split the face between two edge midpoints (offset by 4px to verify midpoint snap!)
    h.clickAt([0, 0, -0.5], [4, 3]);
    h.clickAt([0, 0, 0.5], [-4, -3]);
    assert.equal(h.applied.length, 2);
    const splitData = h.studio.getState().data;
    assert.equal(splitData.faces.length, 2);
    // Verify the split vertices landed at exact midpoints x=0
    const midVerts = splitData.vertices.filter(p => Math.abs(p[0]) < 1e-6);
    assert.equal(midVerts.length, 2);
  } finally {
    h.cleanup();
  }
});

test('interactive studio: rectangle, circle, 3-pt arc, bezier curve, freehand, and edge point tools', () => {
  const h = createStudioHarness({ initialTool: 'rectangle', cameraPos: [0, 5, 0.001] });
  try {
    h.ctrl('snap').value = '0';
    // 1. Rectangle with numeric dimensions
    h.clickAt([-1.5, 0, -1.5]);
    h.moveTo([-0.5, 0, -0.5]);
    h.ctrl('measure').value = '80 cm ; 40 cm';
    h.pressKey('Enter');
    assert.equal(h.studio.getState().data.faces.length, 1);
    const rectVerts = h.studio.getState().data.vertices;
    const xs = rectVerts.map(p => p[0]), zs = rectVerts.map(p => p[2]);
    assert.ok(Math.abs((Math.max(...xs) - Math.min(...xs)) - 0.8) < 1e-4);
    assert.ok(Math.abs((Math.max(...zs) - Math.min(...zs)) - 0.4) < 1e-4);

    // 2. Circle with numeric radius
    h.studio.setTool('circle');
    h.clickAt([1.0, 0, -1.0]);
    h.moveTo([1.4, 0, -1.0]);
    h.ctrl('measure').value = '30 cm';
    h.ctrl('apply').onclick();
    assert.equal(h.studio.getState().data.faces.length, 2);
    assert.equal(h.studio.getState().data.faces[1].outer.length, 32);

    // 3. 3-pt Arc + Line loop close
    h.studio.setTool('arc');
    h.clickAt([-1.2, 0, 0.5]);
    h.clickAt([-0.8, 0, 0.9]);
    h.clickAt([-0.4, 0, 0.5]);
    h.studio.setTool('line');
    h.clickAt([-1.2, 0, 0.5], [2, 2]); // snap back to draft[0] to close arc contour
    assert.equal(h.studio.getState().data.faces.length, 3);

    // 4. Bezier curve + Enter loop close
    h.studio.setTool('curve');
    h.clickAt([0.2, 0, 0.5]);
    h.clickAt([0.6, 0, 1.1]);
    h.clickAt([1.0, 0, 0.5]);
    h.pressKey('Enter');
    assert.equal(h.studio.getState().data.faces.length, 4);

    // 5. Freehand stroke auto-closing on draft[0] without duplicate point crash
    h.studio.setTool('freehand');
    const [sx, sy] = h.project([-1.5, 0, 1.2]);
    const [m1x, m1y] = h.project([-1.1, 0, 1.2]);
    const [m2x, m2y] = h.project([-1.1, 0, 1.6]);
    const [m3x, m3y] = h.project([-1.5, 0, 1.6]);
    h.canvas.dispatch('pointerdown', { button: 0, buttons: 1, pointerId: 2, clientX: sx, clientY: sy, preventDefault() {}, stopImmediatePropagation() {} });
    h.canvas.dispatch('pointermove', { button: 0, buttons: 1, pointerId: 2, clientX: m1x, clientY: m1y, preventDefault() {}, stopImmediatePropagation() {} });
    h.canvas.dispatch('pointermove', { button: 0, buttons: 1, pointerId: 2, clientX: m2x, clientY: m2y, preventDefault() {}, stopImmediatePropagation() {} });
    h.canvas.dispatch('pointermove', { button: 0, buttons: 1, pointerId: 2, clientX: m3x, clientY: m3y, preventDefault() {}, stopImmediatePropagation() {} });
    h.canvas.dispatch('pointermove', { button: 0, buttons: 1, pointerId: 2, clientX: sx + 2, clientY: sy + 1, preventDefault() {}, stopImmediatePropagation() {} });
    h.canvas.dispatch('pointerup', { button: 0, buttons: 0, pointerId: 2, clientX: sx + 2, clientY: sy + 1, preventDefault() {}, stopImmediatePropagation() {} });
    assert.equal(h.studio.getState().data.faces.length, 5);

    // 6. Edge point / midpoint insertion (clicking slightly outside silhouette edge still snaps!)
    h.studio.setTool('edge');
    const face0Verts = h.studio.getState().data.faces[0].outer.map(id => h.studio.getState().data.vertices[id]);
    const midEdge = [
      (face0Verts[0][0] + face0Verts[1][0]) / 2,
      (face0Verts[0][1] + face0Verts[1][1]) / 2,
      (face0Verts[0][2] + face0Verts[1][2]) / 2,
    ];
    h.clickAt(midEdge, [0, -3]);
    assert.equal(h.studio.getState().data.faces[0].outer.length, 5);
  } finally {
    h.cleanup();
  }
});

test('interactive studio: face select, push/pull, inset/offset drag+numeric, face scale, revolve, sweep, erase', () => {
  // Part A: select, push/pull, inset, scale, erase on a ground rectangle
  const rect = addDirectFace({ vertices: [], faces: [] }, [[-0.5, 0, -0.5], [0.5, 0, -0.5], [0.5, 0, 0.5], [-0.5, 0, 0.5]], -1, [0, 1, 0]);
  const h = createStudioHarness({ initial: rect, initialTool: 'select', cameraPos: [2.2, 2.8, 2.2] });
  try {
    // Face select
    h.clickAt([0, 0, 0]);
    assert.equal(h.studio.getState().selected, 0);
    assert.match(h.hint(), /Face #1/);

    // Push/pull numeric positive then negative
    h.pressKey('p');
    assert.equal(h.studio.getState().tool, 'push');
    h.clickAt([0, 0, 0]);
    h.ctrl('measure').value = '1 m';
    h.pressKey('Enter');
    assert.equal(h.studio.getState().data.faces.length, 6);
    assert.ok(Math.abs(meshVolume(h.studio.getState().data) - 1.0) < 1e-5);

    // Repeated negative push on top face (y=1)
    h.clickAt([0, 1, 0]);
    h.ctrl('measure').value = '-30 cm';
    h.pressKey('Enter');
    assert.equal(h.studio.getState().data.faces.length, 6);
    assert.ok(isManifold(h.studio.getState().data));
    assert.ok(Math.abs(meshVolume(h.studio.getState().data) - 0.7) < 1e-5);

    // Inset / offset via live mouse drag + click to confirm
    h.pressKey('o');
    assert.equal(h.studio.getState().tool, 'inset');
    h.clickAt([0, 0.7, 0]);
    h.moveTo([0, 0.7, 0], [35, 0]);
    h.clickAt([0, 0.7, 0], [35, 0]);
    assert.equal(h.studio.getState().data.faces.length, 7);
    assert.ok(isManifold(h.studio.getState().data));

    // Scale inner face via numeric factor
    h.pressKey('s');
    assert.equal(h.studio.getState().tool, 'scale');
    h.clickAt([0, 0.7, 0]);
    h.ctrl('measure').value = '0,75';
    h.pressKey('Enter');
    assert.ok(isManifold(h.studio.getState().data));

    // Erase the inner face
    h.pressKey('e');
    assert.equal(h.studio.getState().tool, 'erase');
    h.clickAt([0, 0.7, 0]);
    assert.equal(h.studio.getState().data.faces.length, 6);
  } finally {
    h.cleanup();
  }

  // Part B: revolve and sweep tools on standalone profiles
  const profile = addDirectFace({ vertices: [], faces: [] }, [[0.3, 0, -0.2], [0.7, 0, -0.2], [0.7, 0, 0.2], [0.3, 0, 0.2]], -1, [0, 1, 0]);
  const hRev = createStudioHarness({ initial: profile, initialTool: 'revolve', cameraPos: [0, 4, 0.001] });
  try {
    hRev.clickAt([0.5, 0, 0]); // select standalone profile
    hRev.clickAt([0, 0, -0.5]); // axis start
    hRev.clickAt([0, 0, 0.5]); // axis end
    const revData = hRev.studio.getState().data;
    assert.ok(revData.faces.length >= 32);
    assert.ok(isManifold(revData));
    assert.ok(meshVolume(revData) > 0.4);
  } finally {
    hRev.cleanup();
  }

  const hSweep = createStudioHarness({ initial: profile, initialTool: 'sweep', cameraPos: [0, 5, 0.001] });
  try {
    hSweep.clickAt([0.5, 0, 0]); // select standalone profile
    hSweep.clickAt([0.5, 0, 0.8]); // path point 2
    hSweep.clickAt([1.3, 0, 1.4]); // path point 3
    hSweep.pressKey('Enter'); // finish sweep via Enter
    const sweepData = hSweep.studio.getState().data;
    assert.ok(sweepData.faces.length > 6);
    assert.ok(isManifold(sweepData));
    assert.ok(meshVolume(sweepData) > 0.15);
  } finally {
    hSweep.cleanup();
  }
});

test('interactive studio: Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z undo and redo stay inside studio (standalone and synced)', () => {
  // 1. Standalone internal history
  const h = createStudioHarness({ initialTool: 'rectangle', cameraPos: [0, 4, 0.001] });
  try {
    h.clickAt([-0.5, 0, -0.5]);
    h.clickAt([0.5, 0, 0.5]);
    assert.equal(h.studio.getState().data.faces.length, 1);

    h.studio.setTool('push');
    h.clickAt([0, 0, 0]);
    h.ctrl('measure').value = '0.8';
    h.pressKey('Enter');
    assert.equal(h.studio.getState().data.faces.length, 6);

    // Undo extrusion -> back to 1 face, studio stays open on push tool
    h.pressKey('z', { ctrlKey: true });
    assert.equal(h.isClosed(), false);
    assert.equal(h.studio.getState().tool, 'push');
    assert.equal(h.studio.getState().data.faces.length, 1);

    // Undo face -> back to 0 faces
    h.pressKey('z', { ctrlKey: true });
    assert.equal(h.studio.getState().data.faces.length, 0);

    // Redo via Ctrl+Y -> 1 face
    h.pressKey('y', { ctrlKey: true });
    assert.equal(h.studio.getState().data.faces.length, 1);

    // Redo via Ctrl+Shift+Z -> 6 faces
    h.pressKey('Z', { ctrlKey: true, shiftKey: true });
    assert.equal(h.studio.getState().data.faces.length, 6);
  } finally {
    h.cleanup();
  }

  // 2. Synced history callback (as wired by model-editor.js)
  const history = [{ vertices: [], faces: [] }];
  let cursor = 0;
  const hSync = createStudioHarness({
    initialTool: 'rectangle',
    cameraPos: [0, 4, 0.001],
    onHistory(isRedo) {
      if (isRedo) {
        if (cursor >= history.length - 1) return null;
        cursor++;
      } else {
        if (cursor <= 0) return null;
        cursor--;
      }
      return { data: history[cursor], part: null };
    },
  });
  try {
    const origApplied = hSync.applied;
    hSync.clickAt([-0.4, 0, -0.4]);
    hSync.clickAt([0.4, 0, 0.4]);
    history.splice(cursor + 1, history.length, structuredClone(origApplied.at(-1)));
    cursor = history.length - 1;
    assert.equal(hSync.studio.getState().data.faces.length, 1);

    hSync.pressKey('z', { ctrlKey: true });
    assert.equal(hSync.isClosed(), false);
    assert.equal(hSync.studio.getState().data.faces.length, 0);

    hSync.pressKey('y', { ctrlKey: true });
    assert.equal(hSync.isClosed(), false);
    assert.equal(hSync.studio.getState().data.faces.length, 1);
  } finally {
    hSync.cleanup();
  }
});

test('Foundry mesh save/reload JSON round-trip, texture/UV inspector metadata, and map placement collisions', () => {
  const cube = directCube();
  const inset = insetDirectFace(cube, 0, 0.2);
  const pocket = extrudeDirectFace(inset, inset.faces.length - 1, -0.3);
  const part = {
    name: 'Bloc Foundry',
    shape: 'custom',
    position: [0, 0.5, 0],
    rotation: [0, 15, 0],
    scale: [1, 1, 1],
    color: '#e7af6e',
    surface: 'wood',
    finish: 'matte',
    uv: { projection: 'metric', repeat: 2, angle: 30, offset: [0.1, -0.2] },
    profile: { mode: 'mesh', mesh: pocket },
  };
  const pack = {
    version: 1,
    models: [{
      id: 'custom-model-foundry-r113',
      name: 'Atelier Foundry',
      kind: 'structure',
      inGame: true,
      properties: { collidable: true, grabbable: false, frozen: true, supportWhileHeld: false },
      hitbox: { mode: 'auto', shape: 'convex', precision: 48 },
      parts: [part],
    }],
    avatarId: null,
  };

  // Save/reload JSON round-trip through normalizeModelPack
  const serialized = JSON.stringify(normalizeModelPack(pack));
  const reloaded = normalizeModelPack(JSON.parse(serialized));
  assert.equal(reloaded.models.length, 1);
  const loadedPart = reloaded.models[0].parts[0];
  assert.equal(loadedPart.shape, 'custom');
  assert.equal(loadedPart.profile.mode, 'mesh');
  assert.deepEqual(loadedPart.profile.mesh, normalizeDirectMesh(pocket));
  assert.deepEqual(loadedPart.uv, part.uv);
  assert.equal(loadedPart.color, '#e7af6e');
  assert.equal(loadedPart.surface, 'wood');

  // Verify geometry & UVs build cleanly with metric projection
  const partGeo = createModelPartGeometry(loadedPart, new T.Vector3(1, 1, 1));
  assert.ok(partGeo.attributes.position.count > 0);
  assert.ok(partGeo.attributes.uv.count === partGeo.attributes.position.count);
  assert.ok(partGeo.attributes.uv.array.every(Number.isFinite));
  partGeo.dispose();

  // Verify map placement & automatic static collisions round-trip via parseMap
  const mapJson = JSON.stringify({
    format: 'gorilla-lab-map',
    version: 1,
    pieces: [{
      name: 'Structure Foundry',
      x: 2, y: 1, z: -3,
      w: 2, h: 2, d: 2,
      model: reloaded.models[0],
    }],
  });
  const parsedMap = parseMap(mapJson);
  assert.equal(parsedMap.pieces.length, 1);
  const placed = parsedMap.pieces[0];
  assert.equal(placed.model.parts[0].profile.mode, 'mesh');
  assert.deepEqual(placed.model.parts[0].profile.mesh, normalizeDirectMesh(pocket));

  const unitGeo = createModelUnitGeometry(placed.model, new T.Vector3(placed.w, placed.h, placed.d));
  assert.ok(unitGeo.attributes.position.count > 0);
  unitGeo.dispose();

  const hulls = modelStaticCollisionGeometries(placed.model, new T.Vector3(placed.w, placed.h, placed.d));
  assert.ok(Array.isArray(hulls) && hulls.length > 0);
  for (const hull of hulls) {
    assert.ok(hull.attributes.position.count > 0);
    hull.dispose();
  }
});
