import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import {
  EDITOR_SHELL_CLASSES,
  TRANSFORM_TOOLS,
  DEFAULT_VIEW_SETTINGS,
  VIEW_SETTINGS_STORAGE_KEY,
  findTransformTool,
  upgradeTransformButton,
  syncTransformToolButtons,
  createTransformToolGroup,
  mountTransformRailGroup,
  createHistoryControls,
  normalizeViewSettings,
  readViewSettings,
  writeViewSettings,
  createViewSettingsPopover,
} from '../gorilla-lab/editor-shell.js';

// Minimal fake DOM (intentionally omits style.cssText to match existing fake-DOM tests).
function createFakeDocument({ withSvg = true } = {}) {
  class FakeClassList {
    constructor(node) {
      this._node = node;
      this._set = new Set();
    }
    _sync() {
      this._node._className = [...this._set].join(' ');
    }
    _load(value) {
      this._set = new Set(String(value ?? '').split(/\s+/).filter(Boolean));
      this._sync();
    }
    add(...names) {
      for (const n of names) if (n) this._set.add(n);
      this._sync();
    }
    remove(...names) {
      for (const n of names) this._set.delete(n);
      this._sync();
    }
    contains(name) {
      return this._set.has(name);
    }
  }

  class FakeElement {
    constructor(tagName, namespace = null) {
      this.tagName = String(tagName).toUpperCase();
      this.namespace = namespace;
      this.children = [];
      this.parentNode = null;
      this.attrs = new Map();
      this.dataset = {};
      this.listeners = new Map();
      this._className = '';
      this.classList = new FakeClassList(this);
      this.textContent = '';
      this.value = '';
      this.checked = false;
      this.disabled = false;
      this.hidden = false;
      this.open = false;
      this.id = '';
      this.title = '';
      this.type = '';
      this.focused = false;
    }
    get className() {
      return this._className;
    }
    set className(val) {
      this.classList._load(val);
    }
    setAttribute(name, value) {
      this.attrs.set(name, String(value));
      if (name === 'class') this.className = value;
      if (name === 'id') this.id = String(value);
      if (name.startsWith('data-')) {
        const key = name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        this.dataset[key] = String(value);
      }
    }
    getAttribute(name) {
      return this.attrs.has(name) ? this.attrs.get(name) : null;
    }
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    }
    append(...nodes) {
      for (const n of nodes) this.appendChild(n);
    }
    prepend(...nodes) {
      for (const n of [...nodes].reverse()) {
        if (n.parentNode) n.parentNode.removeChild(n);
        n.parentNode = this;
        this.children.unshift(n);
      }
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      this.append(...nodes);
    }
    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    }
    contains(target) {
      if (target === this) return true;
      return this.children.some(c => c.contains(target));
    }
    focus() {
      this.focused = true;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(event) {
      const ev = typeof event === 'string' ? { type: event, target: this } : { target: this, ...event };
      for (const fn of [...(this.listeners.get(ev.type) ?? [])]) fn(ev);
    }
    matches(selector) {
      if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
      if (selector === '[data-es-transform]') return this.dataset.esTransform !== undefined;
      return false;
    }
    querySelectorAll(selector) {
      const parts = selector.split(',').map(s => s.trim()).filter(Boolean);
      const out = [];
      const walk = node => {
        for (const child of node.children) {
          if (parts.some(p => child.matches(p))) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    }
  }

  const winListeners = new Map();
  const win = {
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(event) {
      for (const fn of [...(winListeners.get(event.type) ?? [])]) fn(event);
    },
    listenerCount(type) {
      return winListeners.get(type)?.size ?? 0;
    },
  };

  const doc = {
    createElement(tag) {
      return new FakeElement(tag);
    },
  };
  if (withSvg) {
    doc.createElementNS = (ns, tag) => new FakeElement(tag, ns);
  }
  return { doc, win, FakeElement };
}

function createMemoryStorage() {
  const data = new Map();
  return {
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, val) => data.set(key, String(val)),
    removeItem: key => data.delete(key),
    _data: data,
  };
}

test('R149: TRANSFORM_TOOLS defines canonical V/G/R/S order, labels and mapId alias', () => {
  assert.deepEqual(
    TRANSFORM_TOOLS.map(t => [t.id, t.mapId, t.key, t.label]),
    [
      ['select', 'move', 'V', 'Sélect.'],
      ['translate', 'translate', 'G', 'Déplacer'],
      ['rotate', 'rotate', 'R', 'Tourner'],
      ['scale', 'scale', 'S', 'Échelle'],
    ],
  );
  assert.equal(findTransformTool('move')?.id, 'select');
  assert.equal(findTransformTool('SELECT')?.id, 'select');
  assert.equal(findTransformTool('scale')?.key, 'S');
  assert.equal(findTransformTool('unknown'), null);
});

test('R149: createTransformToolGroup builds identical V/G/R/S buttons with SVG icons and syncs state', () => {
  const { doc } = createFakeDocument({ withSvg: true });
  const picked = [];
  const group = createTransformToolGroup({
    active: 'move',
    useMapId: true,
    onSelect: id => picked.push(id),
    doc,
  });
  assert.equal(group.buttons.length, 4);
  assert.equal(group.element.classList.contains(EDITOR_SHELL_CLASSES.transformGroup), true);
  assert.equal(group.buttons[0].getAttribute('aria-pressed'), 'true');
  assert.equal(group.buttons[0].getAttribute('aria-keyshortcuts'), 'V');
  assert.equal(group.buttons[0].children[0].tagName, 'SVG');
  assert.equal(group.buttons[1].dataset.tool, 'translate');
  assert.equal(group.buttons[2].dataset.tool, 'rotate');
  assert.equal(group.buttons[3].dataset.tool, 'scale');

  group.buttons[2].dispatchEvent('click');
  assert.deepEqual(picked, ['rotate']);
  group.setActive('scale');
  assert.equal(group.buttons[0].getAttribute('aria-pressed'), 'false');
  assert.equal(group.buttons[3].getAttribute('aria-pressed'), 'true');
});

test('R149: upgradeTransformButton works without createElementNS (fake-DOM fallback)', () => {
  const { doc } = createFakeDocument({ withSvg: false });
  const btn = doc.createElement('button');
  btn.dataset.tool = 'rotate';
  upgradeTransformButton(btn, 'rotate', { doc });
  assert.equal(btn.getAttribute('aria-keyshortcuts'), 'R');
  assert.equal(btn.getAttribute('aria-label'), 'Tourner');
  assert.equal(btn.children[0].tagName, 'SPAN');
  assert.equal(btn.children[0].textContent, 'R');
});

test('R149: mountTransformRailGroup reorders existing buttons to V/G/R/S while keeping listeners', () => {
  const { doc } = createFakeDocument({ withSvg: true });
  const rail = doc.createElement('nav');
  let called = '';
  const mk = id => {
    const b = doc.createElement('button');
    b.dataset.tool = id;
    b.addEventListener('click', () => { called = id; });
    return b;
  };
  const bScale = mk('scale');
  const bRotate = mk('rotate');
  const bMove = mk('move');
  const bTranslate = mk('translate');

  const mounted = mountTransformRailGroup(rail, [bScale, bRotate, bMove, bTranslate], { useMapId: true, doc });
  assert.equal(mounted.buttons.length, 4);
  assert.equal(mounted.buttons[0], bMove);
  assert.equal(mounted.buttons[1], bTranslate);
  assert.equal(mounted.buttons[2], bRotate);
  assert.equal(mounted.buttons[3], bScale);
  mounted.buttons[0].dispatchEvent('click');
  assert.equal(called, 'move');
  syncTransformToolButtons(rail, 'move');
  assert.equal(bMove.getAttribute('aria-pressed'), 'true');
  assert.equal(bScale.getAttribute('aria-pressed'), 'false');
});

test('R149: createHistoryControls builds Undo/Redo pair and syncs disabled state', () => {
  const { doc } = createFakeDocument();
  let undos = 0, redos = 0;
  const history = createHistoryControls({
    undoId: 'undo',
    redoId: 'redo',
    onUndo: () => undos++,
    onRedo: () => redos++,
    doc,
  });
  assert.equal(history.undoButton.disabled, true);
  assert.equal(history.redoButton.disabled, true);
  history.sync({ canUndo: true, canRedo: false });
  assert.equal(history.undoButton.disabled, false);
  assert.equal(history.redoButton.disabled, true);
  history.undoButton.dispatchEvent('click');
  history.redoButton.dispatchEvent('click');
  assert.equal(undos, 1);
  assert.equal(redos, 1);
  assert.match(history.redoButton.title, /Ctrl Y/);
  assert.match(history.redoButton.title, /Ctrl Maj Z/);
});

test('R150: normalizeViewSettings clamps power/snap and handles invalid input safely', () => {
  assert.deepEqual(normalizeViewSettings(null), DEFAULT_VIEW_SETTINGS);
  const clamped = normalizeViewSettings({
    workLight: 'yes',
    workLightPower: 99,
    grid: false,
    wireframe: true,
    showTextures: false,
    mask: '  ',
    snap: -5,
  });
  assert.equal(clamped.workLight, true);
  assert.equal(clamped.workLightPower, 2.5);
  assert.equal(clamped.grid, false);
  assert.equal(clamped.wireframe, true);
  assert.equal(clamped.showTextures, false);
  assert.equal(clamped.mask, 'all');
  assert.equal(clamped.snap, 0);
});

test('R150: view settings share display options across editors while scoping mask and snap', () => {
  const storage = createMemoryStorage();
  writeViewSettings(
    { workLight: false, workLightPower: 1.4, grid: false, wireframe: true, showTextures: false, mask: 'solid', snap: 1 },
    { scope: 'map', storage },
  );
  const foundryState = readViewSettings({
    scope: 'foundry',
    defaults: { ...DEFAULT_VIEW_SETTINGS, mask: 'all', snap: 0.05 },
    storage,
  });
  assert.equal(foundryState.workLight, false);
  assert.equal(foundryState.workLightPower, 1.4);
  assert.equal(foundryState.grid, false);
  assert.equal(foundryState.wireframe, true);
  assert.equal(foundryState.showTextures, false);
  assert.equal(foundryState.mask, 'all');
  assert.equal(foundryState.snap, 0.05);

  const mapState = readViewSettings({
    scope: 'map',
    defaults: { ...DEFAULT_VIEW_SETTINGS, mask: 'all', snap: 0.25 },
    storage,
  });
  assert.equal(mapState.mask, 'solid');
  assert.equal(mapState.snap, 1);

  // Throwing storage must never crash read/write.
  const brokenStorage = {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('quota'); },
  };
  assert.deepEqual(readViewSettings({ storage: brokenStorage }), DEFAULT_VIEW_SETTINGS);
  assert.equal(writeViewSettings(DEFAULT_VIEW_SETTINGS, { storage: brokenStorage }), false);
});

test('R150: createViewSettingsPopover handles all 7 settings, persistence, Escape, outside click, and destroy', () => {
  const { doc, win } = createFakeDocument();
  const storage = createMemoryStorage();
  const changes = [];
  const popover = createViewSettingsPopover({
    id: 'test-vs',
    scope: 'foundry',
    storage,
    doc,
    win,
    masks: [
      { value: 'all', label: 'Principal' },
      { value: 'A', label: 'Vue A' },
    ],
    snapOptions: [
      { value: '0', label: 'Libre' },
      { value: '0.05', label: '5 cm' },
      { value: '0.25', label: '25 cm' },
    ],
    initial: { workLight: true, workLightPower: 1, grid: true, wireframe: false, showTextures: true, mask: 'invalid', snap: 99 },
    onChange: (state, keys) => changes.push({ state, keys }),
  });

  // Invalid initial mask/snap safely normalized to valid options.
  assert.equal(popover.getState().mask, 'all');
  assert.equal(popover.getState().snap, 0.05);

  for (const key of ['workLight', 'workLightPower', 'grid', 'wireframe', 'showTextures', 'mask', 'snap']) {
    assert.ok(popover.controls[key], `Missing control for ${key}`);
  }

  // Toggle lighting off -> power slider disables automatically.
  popover.controls.workLight.checked = false;
  popover.controls.workLight.dispatchEvent('change');
  assert.equal(popover.controls.workLightPower.disabled, true);
  assert.equal(changes.at(-1).state.workLight, false);
  assert.deepEqual(changes.at(-1).keys, ['workLight']);

  // Wireframe, textures, mask, snap updates propagate & persist.
  popover.controls.wireframe.checked = true;
  popover.controls.wireframe.dispatchEvent('change');
  popover.controls.showTextures.checked = false;
  popover.controls.showTextures.dispatchEvent('change');
  popover.controls.mask.value = 'A';
  popover.controls.mask.dispatchEvent('change');
  popover.controls.snap.value = '0.25';
  popover.controls.snap.dispatchEvent('change');

  assert.equal(popover.getState().wireframe, true);
  assert.equal(popover.getState().showTextures, false);
  assert.equal(popover.getState().mask, 'A');
  assert.equal(popover.getState().snap, 0.25);
  assert.ok(storage._data.has(VIEW_SETTINGS_STORAGE_KEY));
  assert.ok(storage._data.has(VIEW_SETTINGS_STORAGE_KEY + ':foundry'));

  // Silent update updates DOM without firing onChange.
  const countBefore = changes.length;
  popover.setState({ grid: false }, { silent: true });
  assert.equal(changes.length, countBefore);
  assert.equal(popover.controls.grid.checked, false);

  // Dynamic mask option hook for R151 Entity Sculptor.
  popover.setMaskOptions([{ value: 'none', label: 'Aucun masque' }, { value: 'head', label: 'Tête' }]);
  assert.equal(popover.controls.mask.value, 'none');

  // Inside pointerdown keeps popover open; outside closes it; Escape closes and refocuses trigger.
  popover.open();
  win.dispatchEvent({ type: 'pointerdown', target: popover.panel });
  assert.equal(popover.element.open, true);
  win.dispatchEvent({ type: 'pointerdown', target: doc.createElement('div') });
  assert.equal(popover.element.open, false);

  popover.open();
  win.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(popover.element.open, false);
  assert.equal(popover.trigger.focused, true);

  // Reset restores defaults.
  popover.reset();
  assert.equal(popover.getState().workLight, true);
  assert.equal(popover.getState().wireframe, false);
  assert.equal(popover.getState().showTextures, true);

  const listenersBefore = win.listenerCount('pointerdown');
  popover.destroy();
  assert.equal(win.listenerCount('pointerdown'), listenersBefore - 1);
});

test('R150: Aimant select preserves shorthand decimal option values like ".25" (Map Editor regression)', () => {
  const { doc, win } = createFakeDocument();
  const popover = createViewSettingsPopover({
    id: 'snap-shorthand-vs',
    scope: 'map',
    persist: false,
    doc,
    win,
    defaults: { ...DEFAULT_VIEW_SETTINGS, snap: 0.25 },
    snapOptions: [
      { value: '.25', label: '0,25 m' },
      { value: '.5', label: '0,5 m' },
      { value: '1', label: '1 m' },
      { value: '.01', label: '1 cm' },
    ],
  });
  assert.equal(popover.controls.snap.value, '.25');
  popover.setState({ snap: 0.5 }, { silent: true });
  assert.equal(popover.controls.snap.value, '.5');
  popover.setState({ snap: 0.01 }, { silent: true });
  assert.equal(popover.controls.snap.value, '.01');
  popover.destroy();
});

test('R149/R150: editor HTML templates, controllers, CSS hooks, and build inlining are wired cleanly', () => {
  const editorHtml = fs.readFileSync(path.resolve('gorilla-lab/editor.html'), 'utf8');
  const modelHtml = fs.readFileSync(path.resolve('gorilla-lab/model-editor.html'), 'utf8');
  const shellCss = fs.readFileSync(path.resolve('gorilla-lab/editor-shell.css'), 'utf8');
  const editorJs = fs.readFileSync(path.resolve('gorilla-lab/editor.js'), 'utf8');
  const modelJs = fs.readFileSync(path.resolve('gorilla-lab/model-editor.js'), 'utf8');

  // Shared stylesheet link in both source templates.
  assert.match(editorHtml, /href="\.\/editor-shell\.css"/);
  assert.match(modelHtml, /href="\.\/editor-shell\.css"/);

  // Map Editor has Undo + Redo pair and complete camera presets.
  assert.match(editorHtml, /id="undo"/);
  assert.match(editorHtml, /id="redo"/);
  for (const id of ['view-front', 'view-side', 'view-top', 'view-perspective', 'view-spawn']) {
    assert.match(editorHtml, new RegExp(`id="${id}"`), `Map Editor missing #${id}`);
  }

  // Foundry keeps all 14 direct tools, wraps V/G/R/S group, and has Perspective camera preset.
  const directTools = [...modelHtml.matchAll(/data-direct-tool="([^"]+)"/g)].map(m => m[1]);
  assert.equal(directTools.length, 14);
  assert.match(modelHtml, /class="es-transform-group"/);
  assert.match(modelHtml, /id="view-perspective"/);

  // Foundry #models dropdown clipping fix & unified rail/R151 hooks in CSS.
  assert.match(shellCss, /select#models[\s\S]*?min-width:\s*190px/);
  assert.match(shellCss, /--es-rail-w:\s*108px/);
  assert.match(shellCss, /\.tool-rail\.sculpt-rail/);
  assert.match(shellCss, /\.es-sculpt-view-settings-slot/);
  // Regression guards for real browser layout bugs caught in R149/R150 verification.
  assert.match(shellCss, /\.es-vs-row\s*\{[^}]*flex-direction:\s*row/);
  assert.match(shellCss, /\.es-viewport-head\s+details\.section-view\s*\{[^}]*margin:\s*0/);
  assert.match(shellCss, /@media\s*\(min-width:\s*761px\)\s*and\s*\(max-width:\s*1850px\)/);
  assert.match(shellCss, /@media\s*\(max-width:\s*760px\)[\s\S]*?\.top-actions\s*\{[^}]*flex-wrap:\s*wrap/);

  // Controllers import editor-shell.js and wire popover + Map Editor redo.
  assert.match(editorJs, /from '\.\/editor-shell\.js'/);
  assert.match(editorJs, /createViewSettingsPopover\(/);
  assert.match(editorJs, /const redoStack = \[\]/);
  assert.match(editorJs, /function redo\(\)/);
  assert.match(editorJs, /key === 'y'/);
  assert.match(editorJs, /if\(!mapShowTextures\)refreshDiagnostics\(\)/);
  assert.match(modelJs, /from '\.\/editor-shell\.js'/);
  assert.match(modelJs, /createViewSettingsPopover\(/);
  assert.match(modelJs, /foundryViewSettings\?\.setState\(\{mask:activeMask\(\)\},\{silent:true,save:false\}\)/);
  assert.match(modelJs, /const rerenderDisplay=\(\)=>\{applyFoundryDisplayOverrides\(\);render\(\);\}/);

  // Build inlines editor-shell.css cleanly into standalone HTML outputs.
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gorilla-shell-build-'));
  try {
    execFileSync(process.execPath, [path.resolve('scripts/build.mjs'), '--out', outDir], { stdio: 'pipe' });
    for (const page of ['editor.html', 'model-editor.html']) {
      const built = fs.readFileSync(path.join(outDir, page), 'utf8');
      assert.match(built, /<style data-editor-shell>/, `${page} did not inline editor-shell.css`);
      assert.doesNotMatch(built, /href="\.\/editor-shell\.css"/, `${page} still has external editor-shell.css link`);
    }
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
