// Shared Editor Shell helpers for Gorilla Lab (R149 / R150).
// Fake-DOM friendly: never assigns element.style.cssText and guards optional DOM APIs.

export const EDITOR_SHELL_CLASSES = Object.freeze({
  topbar: 'es-topbar',
  rail: 'es-rail',
  transformGroup: 'es-transform-group',
  transformBtn: 'es-transform-btn',
  railDivider: 'es-rail-divider',
  viewportHead: 'es-viewport-head',
  viewportControls: 'es-viewport-controls',
  cameraPresets: 'es-camera-presets',
  historyPair: 'es-history-pair',
  sidebar: 'es-sidebar',
  outliner: 'es-outliner',
  inspector: 'es-inspector',
  viewSettings: 'es-view-settings',
  viewSettingsBtn: 'es-view-settings-btn',
  viewSettingsPanel: 'es-view-settings-panel',
  // R155 Suite Chrome
  suiteHeader: 'es-suite-header',
  suiteBar: 'es-suite-bar',
  suiteLeft: 'es-suite-left',
  suiteCenter: 'es-suite-center',
  suiteRight: 'es-suite-right',
  suiteBrand: 'es-suite-brand',
  suiteVersion: 'es-suite-version',
  suiteMenuBtn: 'es-suite-menu-btn',
  suiteFileMenu: 'es-file-menu',
  suiteFilePanel: 'es-file-menu-panel',
  suiteSwitcher: 'es-suite-switcher',
  suiteTab: 'es-suite-tab',
  suiteDocName: 'es-suite-doc-name',
  suitePlayBtn: 'es-suite-play-btn',
  ribbon: 'es-ribbon',
  ribbonGroup: 'es-ribbon-group',
  ribbonSep: 'es-ribbon-sep',
  ribbonMeta: 'es-ribbon-meta',
});

// Canonical order, labels, shortcuts and SVG paths for the transform tool group
// shared across Map Editor, Foundry Model Editor, and Entity Sculptor (R151).
export const TRANSFORM_TOOLS = Object.freeze([
  Object.freeze({
    id: 'select',
    mapId: 'move',
    key: 'V',
    label: 'Sélect.',
    title: 'Sélectionner · V',
    paths: Object.freeze(['M5 3l14 9-6 1.5L10.5 20z', 'M13 13l5 5']),
  }),
  Object.freeze({
    id: 'translate',
    mapId: 'translate',
    key: 'G',
    label: 'Déplacer',
    title: 'Déplacer · G',
    paths: Object.freeze(['M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3m12-6 3 3-3 3']),
  }),
  Object.freeze({
    id: 'rotate',
    mapId: 'rotate',
    key: 'R',
    label: 'Tourner',
    title: 'Tourner · R',
    paths: Object.freeze(['M20 7v5h-5M20 12a8 8 0 1 0-2.4 5.7']),
  }),
  Object.freeze({
    id: 'scale',
    mapId: 'scale',
    key: 'S',
    label: 'Échelle',
    title: 'Échelle · S',
    paths: Object.freeze(['M14 4h6v6m-9 3 9-9M10 20H4v-6m9-3-9 9']),
  }),
]);

export function findTransformTool(id) {
  const key = String(id ?? '').toLowerCase();
  return TRANSFORM_TOOLS.find(t => t.id === key || t.mapId === key) ?? null;
}

export function createTransformIcon(id, doc = globalThis.document) {
  const spec = findTransformTool(id);
  const paths = spec?.paths ?? [];
  const canSvg = typeof doc?.createElementNS === 'function';
  if (canSvg) {
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'es-tool-svg tool-icon');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    for (const d of paths) {
      const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      svg.appendChild(path);
    }
    return svg;
  }
  const fallback = doc.createElement('span');
  fallback.className = 'es-tool-svg';
  fallback.setAttribute('aria-hidden', 'true');
  fallback.textContent = spec?.key ?? '';
  return fallback;
}

function setNodeContent(button, spec, doc) {
  const icon = createTransformIcon(spec.id, doc);
  const label = doc.createElement('span');
  label.className = 'es-tool-label';
  label.textContent = spec.label;
  const kbd = doc.createElement('kbd');
  kbd.className = 'es-tool-key';
  kbd.setAttribute('aria-hidden', 'true');
  kbd.textContent = spec.key;
  if (typeof button.replaceChildren === 'function') {
    button.replaceChildren(icon, label, kbd);
  } else {
    button.textContent = '';
    button.append?.(icon, label, kbd);
  }
}

export function upgradeTransformButton(button, specOrId, { useMapId = false, doc = globalThis.document } = {}) {
  const spec = typeof specOrId === 'string' ? findTransformTool(specOrId) : specOrId;
  if (!button || !spec) return button;
  button.classList?.add?.(EDITOR_SHELL_CLASSES.transformBtn);
  if (!button.dataset) button.dataset = {};
  button.dataset.esTransform = spec.id;
  if (useMapId && !button.dataset.tool) button.dataset.tool = spec.mapId;
  if (!useMapId && !button.dataset.tool) button.dataset.tool = spec.id;
  button.setAttribute('aria-keyshortcuts', spec.key);
  button.setAttribute('aria-label', spec.label);
  button.title = spec.title;
  setNodeContent(button, spec, doc);
  return button;
}

export function syncTransformToolButtons(root, activeId) {
  if (!root?.querySelectorAll) return;
  const normalized = findTransformTool(activeId)?.id ?? activeId;
  const buttons = root.querySelectorAll('[data-es-transform], .es-transform-btn');
  for (const button of buttons) {
    const btnSpec = findTransformTool(button.dataset?.esTransform ?? button.dataset?.tool);
    const pressed = Boolean(btnSpec && btnSpec.id === normalized);
    button.setAttribute('aria-pressed', String(pressed));
  }
}

export function createTransformToolGroup({
  active = 'select',
  useMapId = false,
  onSelect = null,
  className = '',
  ariaLabel = 'Transformations (V / G / R / S)',
  doc = globalThis.document,
} = {}) {
  const group = doc.createElement('div');
  group.className = [EDITOR_SHELL_CLASSES.transformGroup, className].filter(Boolean).join(' ');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', ariaLabel);

  const buttons = [];
  for (const spec of TRANSFORM_TOOLS) {
    const button = doc.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-pressed', String(spec.id === active || spec.mapId === active));
    upgradeTransformButton(button, spec, { useMapId, doc });
    if (typeof onSelect === 'function') {
      const targetId = useMapId ? spec.mapId : spec.id;
      button.addEventListener('click', () => onSelect(targetId, spec));
    }
    group.append(button);
    buttons.push(button);
  }
  return {
    element: group,
    buttons,
    setActive(next) {
      syncTransformToolButtons(group, next);
    },
  };
}

// Upgrade an existing list of transform buttons and wrap them into a canonical
// .es-transform-group in exact V / G / R / S order inside parent.
export function mountTransformRailGroup(rail, existingButtons, { useMapId = false, doc = globalThis.document } = {}) {
  if (!rail) return null;
  const group = doc.createElement('div');
  group.className = EDITOR_SHELL_CLASSES.transformGroup;
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Transformations (V / G / R / S)');
  const byId = new Map();
  for (const btn of existingButtons ?? []) {
    const spec = findTransformTool(btn?.dataset?.tool ?? btn?.dataset?.esTransform);
    if (spec) byId.set(spec.id, btn);
  }
  const mounted = [];
  for (const spec of TRANSFORM_TOOLS) {
    const btn = byId.get(spec.id);
    if (!btn) continue;
    upgradeTransformButton(btn, spec, { useMapId, doc });
    group.append(btn);
    mounted.push(btn);
  }
  if (!mounted.length) return null;
  if (typeof rail.prepend === 'function') rail.prepend(group);
  else rail.append?.(group);
  return {
    element: group,
    buttons: mounted,
    setActive(next) {
      syncTransformToolButtons(group, next);
    },
  };
}

export function createHistoryControls({
  undoId = 'undo',
  redoId = 'redo',
  undoLabel = 'Annuler',
  redoLabel = 'Rétablir',
  compact = false,
  onUndo = null,
  onRedo = null,
  doc = globalThis.document,
} = {}) {
  const wrap = doc.createElement('div');
  wrap.className = EDITOR_SHELL_CLASSES.historyPair;
  wrap.setAttribute('role', 'group');
  wrap.setAttribute('aria-label', 'Historique');

  const undoBtn = doc.createElement('button');
  undoBtn.type = 'button';
  if (undoId) undoBtn.id = undoId;
  undoBtn.disabled = true;
  undoBtn.title = undoLabel + ' · Ctrl Z';
  undoBtn.textContent = compact ? '↶' : '↶ ' + undoLabel;
  if (typeof onUndo === 'function') undoBtn.addEventListener('click', onUndo);

  const redoBtn = doc.createElement('button');
  redoBtn.type = 'button';
  if (redoId) redoBtn.id = redoId;
  redoBtn.disabled = true;
  redoBtn.title = redoLabel + ' · Ctrl Y / Ctrl Maj Z';
  redoBtn.textContent = compact ? '↷' : '↷ ' + redoLabel;
  if (typeof onRedo === 'function') redoBtn.addEventListener('click', onRedo);

  wrap.append(undoBtn, redoBtn);
  return {
    element: wrap,
    undoButton: undoBtn,
    redoButton: redoBtn,
    sync({ canUndo = false, canRedo = false } = {}) {
      undoBtn.disabled = !canUndo;
      redoBtn.disabled = !canRedo;
    },
  };
}

// --- R150: Shared View Settings Popover & Persistence ---

export const VIEW_SETTINGS_STORAGE_KEY = 'gorilla-lab-view-settings-v1';

export const DEFAULT_VIEW_SETTINGS = Object.freeze({
  workLight: true,
  workLightPower: 1,
  grid: true,
  wireframe: false,
  showTextures: true,
  mask: 'all',
  snap: 0.05,
});

export const SHARED_VIEW_SETTING_KEYS = Object.freeze([
  'workLight',
  'workLightPower',
  'grid',
  'wireframe',
  'showTextures',
]);

export const DEFAULT_MASK_OPTIONS = Object.freeze([
  Object.freeze({ value: 'all', label: 'Principal (tout afficher)' }),
  Object.freeze({ value: 'A', label: 'Vue A' }),
  Object.freeze({ value: 'B', label: 'Vue B' }),
  Object.freeze({ value: 'C', label: 'Vue C' }),
]);

export const DEFAULT_SNAP_OPTIONS = Object.freeze([
  Object.freeze({ value: '0', label: 'Libre' }),
  Object.freeze({ value: '0.01', label: '1 cm' }),
  Object.freeze({ value: '0.05', label: '5 cm' }),
  Object.freeze({ value: '0.1', label: '10 cm' }),
  Object.freeze({ value: '0.25', label: '25 cm' }),
]);

function clampNumber(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function normalizeViewSettings(raw = {}, defaults = DEFAULT_VIEW_SETTINGS) {
  const base = { ...DEFAULT_VIEW_SETTINGS, ...(defaults ?? {}) };
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    workLight: typeof source.workLight === 'boolean' ? source.workLight : Boolean(base.workLight),
    workLightPower: Math.round(clampNumber(source.workLightPower, 0, 2.5, base.workLightPower) * 100) / 100,
    grid: typeof source.grid === 'boolean' ? source.grid : Boolean(base.grid),
    wireframe: typeof source.wireframe === 'boolean' ? source.wireframe : Boolean(base.wireframe),
    showTextures: typeof source.showTextures === 'boolean' ? source.showTextures : Boolean(base.showTextures),
    mask: typeof source.mask === 'string' && source.mask.trim() ? source.mask : String(base.mask ?? 'all'),
    snap: clampNumber(source.snap, 0, 16, Number(base.snap) || 0),
  };
}

function resolveStorage(explicit) {
  if (explicit !== undefined) return explicit;
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function readViewSettings({
  storageKey = VIEW_SETTINGS_STORAGE_KEY,
  scope = '',
  defaults = DEFAULT_VIEW_SETTINGS,
  storage,
} = {}) {
  const store = resolveStorage(storage);
  let shared = {};
  let scoped = {};
  if (store?.getItem) {
    try {
      const rawShared = store.getItem(storageKey);
      if (rawShared) shared = JSON.parse(rawShared) ?? {};
    } catch {}
    if (scope) {
      try {
        const rawScoped = store.getItem(storageKey + ':' + scope);
        if (rawScoped) scoped = JSON.parse(rawScoped) ?? {};
      } catch {}
    }
  }
  const merged = { ...defaults };
  for (const key of SHARED_VIEW_SETTING_KEYS) {
    if (shared && typeof shared === 'object' && key in shared) merged[key] = shared[key];
  }
  if (!scope) {
    if (shared && typeof shared === 'object') {
      if ('mask' in shared) merged.mask = shared.mask;
      if ('snap' in shared) merged.snap = shared.snap;
    }
  } else if (scoped && typeof scoped === 'object') {
    if ('mask' in scoped) merged.mask = scoped.mask;
    if ('snap' in scoped) merged.snap = scoped.snap;
  }
  return normalizeViewSettings(merged, defaults);
}

export function writeViewSettings(state, {
  storageKey = VIEW_SETTINGS_STORAGE_KEY,
  scope = '',
  storage,
} = {}) {
  const store = resolveStorage(storage);
  if (!store?.setItem) return false;
  const normalized = normalizeViewSettings(state);
  try {
    const shared = {};
    for (const key of SHARED_VIEW_SETTING_KEYS) shared[key] = normalized[key];
    if (!scope) {
      shared.mask = normalized.mask;
      shared.snap = normalized.snap;
    }
    store.setItem(storageKey, JSON.stringify(shared));
    if (scope) {
      store.setItem(storageKey + ':' + scope, JSON.stringify({
        mask: normalized.mask,
        snap: normalized.snap,
      }));
    }
    return true;
  } catch {
    return false;
  }
}

function formatPower(value) {
  return Math.round(clampNumber(value, 0, 2.5, 1) * 100) + '%';
}

function makeSelectOption(doc, value, label) {
  const opt = doc.createElement('option');
  opt.value = String(value);
  opt.textContent = String(label);
  return opt;
}

function resolveSelectOptionValue(select, value, { numeric = false } = {}) {
  const list = select?.options ?? select?.children;
  if (!list || typeof list[Symbol.iterator] !== 'function') return String(value);
  const opts = [...list];
  const str = String(value);
  if (opts.some(opt => String(opt?.value) === str)) return str;
  if (numeric) {
    const num = Number(value);
    if (Number.isFinite(num)) {
      const match = opts.find(opt => {
        const raw = String(opt?.value ?? '').trim();
        return raw !== '' && Number.isFinite(Number(raw)) && Math.abs(Number(raw) - num) < 1e-6;
      });
      if (match) return String(match.value);
    }
  }
  return str;
}

function replaceSelectOptions(select, options, doc) {
  const nodes = options.map(item =>
    typeof item === 'string'
      ? makeSelectOption(doc, item, item)
      : makeSelectOption(doc, item.value, item.label)
  );
  if (typeof select.replaceChildren === 'function') {
    select.replaceChildren(...nodes);
  } else {
    select.textContent = '';
    for (const node of nodes) select.append?.(node);
  }
}

export function createViewSettingsPopover({
  id = 'view-settings-popover',
  buttonLabel = '⚙ Paramètres',
  title = 'Paramètres de vue',
  storageKey = VIEW_SETTINGS_STORAGE_KEY,
  scope = '',
  storage,
  defaults = DEFAULT_VIEW_SETTINGS,
  initial = null,
  persist = true,
  masks = DEFAULT_MASK_OPTIONS,
  snapOptions = DEFAULT_SNAP_OPTIONS,
  supports = {},
  onChange = null,
  doc = globalThis.document,
  win = globalThis.window,
} = {}) {
  const features = {
    workLight: true,
    workLightPower: true,
    grid: true,
    wireframe: true,
    showTextures: true,
    mask: true,
    snap: true,
    ...supports,
  };

  const persisted = persist
    ? readViewSettings({ storageKey, scope, defaults, storage })
    : normalizeViewSettings(defaults, defaults);
  let state = normalizeViewSettings({ ...persisted, ...(initial ?? {}) }, defaults);

  // Ensure initial mask and snap stay valid for this editor's option list.
  const validMasks = masks.map(m => (typeof m === 'string' ? m : String(m.value)));
  if (validMasks.length && !validMasks.includes(state.mask)) {
    state.mask = validMasks[0];
  }
  const validSnaps = snapOptions.map(s => (typeof s === 'string' ? Number(s) : Number(s.value)));
  if (validSnaps.length && !validSnaps.some(v => Math.abs(v - state.snap) < 1e-6)) {
    state.snap = Number(defaults?.snap ?? validSnaps[0]);
  }

  const root = doc.createElement('details');
  root.className = EDITOR_SHELL_CLASSES.viewSettings + ' precision-menu';
  if (id) root.id = id;

  const trigger = doc.createElement('summary');
  trigger.className = EDITOR_SHELL_CLASSES.viewSettingsBtn;
  trigger.setAttribute('aria-label', title);
  trigger.title = title;
  trigger.textContent = buttonLabel;

  const panel = doc.createElement('div');
  panel.className = EDITOR_SHELL_CLASSES.viewSettingsPanel + ' precision-options';
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', title);

  const heading = doc.createElement('div');
  heading.className = 'es-vs-heading';
  heading.textContent = title;
  panel.append(heading);

  const controls = {};
  let powerReadout = null;

  const addCheckboxRow = (key, labelText, rowTitle = '') => {
    const row = doc.createElement('label');
    row.className = 'es-vs-row es-vs-check';
    if (rowTitle) row.title = rowTitle;
    row.dataset.vsRow = key;
    const text = doc.createElement('span');
    text.textContent = labelText;
    const input = doc.createElement('input');
    input.type = 'checkbox';
    input.dataset.vs = key;
    input.checked = Boolean(state[key]);
    input.disabled = !features[key];
    row.hidden = !features[key];
    row.append(text, input);
    panel.append(row);
    controls[key] = input;
    return input;
  };

  const addDivider = () => {
    const div = doc.createElement('div');
    div.className = 'es-vs-divider';
    panel.append(div);
  };

  // Lighting section
  addCheckboxRow('workLight', 'Éclairage de travail', 'Active ou désactive l’éclairage de travail de la vue');

  const powerRow = doc.createElement('label');
  powerRow.className = 'es-vs-row es-vs-range';
  powerRow.dataset.vsRow = 'workLightPower';
  const powerHead = doc.createElement('span');
  powerHead.className = 'es-vs-range-head';
  const powerLabel = doc.createElement('span');
  powerLabel.textContent = 'Puissance de l’éclairage';
  powerReadout = doc.createElement('output');
  powerReadout.className = 'es-vs-value';
  powerReadout.textContent = formatPower(state.workLightPower);
  powerHead.append(powerLabel, powerReadout);
  const powerInput = doc.createElement('input');
  powerInput.type = 'range';
  powerInput.min = '0';
  powerInput.max = '2.5';
  powerInput.step = '0.05';
  powerInput.value = String(state.workLightPower);
  powerInput.dataset.vs = 'workLightPower';
  powerInput.disabled = !features.workLightPower || !state.workLight;
  powerRow.hidden = !features.workLightPower;
  powerRow.append(powerHead, powerInput);
  panel.append(powerRow);
  controls.workLightPower = powerInput;

  addDivider();

  // Display section
  addCheckboxRow('grid', 'Grille', 'Afficher ou masquer la grille de repère');
  addCheckboxRow('wireframe', 'Fil de fer / Wireframe', 'Afficher ou masquer le maillage triangulaire');
  addCheckboxRow('showTextures', 'Afficher les textures', 'Afficher les textures des surfaces dans la vue');

  addDivider();

  // Mask & Snap section
  const addSelectRow = (key, labelText, options) => {
    const row = doc.createElement('label');
    row.className = 'es-vs-row es-vs-select';
    row.dataset.vsRow = key;
    const text = doc.createElement('span');
    text.textContent = labelText;
    const select = doc.createElement('select');
    select.dataset.vs = key;
    replaceSelectOptions(select, options, doc);
    select.value = resolveSelectOptionValue(select, state[key], { numeric: key === 'snap' });
    select.disabled = !features[key];
    row.hidden = !features[key];
    row.append(text, select);
    panel.append(row);
    controls[key] = select;
    return select;
  };

  addSelectRow('mask', 'Afficher un masque', masks);
  addSelectRow('snap', 'Aimant', snapOptions);

  const resetBtn = doc.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'es-vs-reset';
  resetBtn.textContent = 'Réinitialiser la vue';
  panel.append(resetBtn);

  root.append(trigger, panel);

  const syncDom = () => {
    if (controls.workLight) controls.workLight.checked = state.workLight;
    if (controls.workLightPower) {
      controls.workLightPower.value = String(state.workLightPower);
      controls.workLightPower.disabled = !features.workLightPower || !state.workLight;
    }
    if (powerReadout) powerReadout.textContent = formatPower(state.workLightPower);
    if (controls.grid) controls.grid.checked = state.grid;
    if (controls.wireframe) controls.wireframe.checked = state.wireframe;
    if (controls.showTextures) controls.showTextures.checked = state.showTextures;
    if (controls.mask) controls.mask.value = resolveSelectOptionValue(controls.mask, state.mask);
    if (controls.snap) controls.snap.value = resolveSelectOptionValue(controls.snap, state.snap, { numeric: true });
  };

  const emitChange = (changedKeys, { silent = false, save = persist } = {}) => {
    syncDom();
    if (save) writeViewSettings(state, { storageKey, scope, storage });
    if (!silent && typeof onChange === 'function') {
      onChange({ ...state }, changedKeys);
    }
  };

  const setState = (patch, options = {}) => {
    if (!patch || typeof patch !== 'object') return { ...state };
    const next = normalizeViewSettings({ ...state, ...patch }, defaults);
    const changed = Object.keys(patch).filter(k => k in state && next[k] !== state[k]);
    state = next;
    emitChange(changed, options);
    return { ...state };
  };

  controls.workLight?.addEventListener('change', () => setState({ workLight: Boolean(controls.workLight.checked) }));
  controls.workLightPower?.addEventListener('input', () => setState({ workLightPower: Number(controls.workLightPower.value) }));
  controls.grid?.addEventListener('change', () => setState({ grid: Boolean(controls.grid.checked) }));
  controls.wireframe?.addEventListener('change', () => setState({ wireframe: Boolean(controls.wireframe.checked) }));
  controls.showTextures?.addEventListener('change', () => setState({ showTextures: Boolean(controls.showTextures.checked) }));
  controls.mask?.addEventListener('change', () => setState({ mask: String(controls.mask.value) }));
  controls.snap?.addEventListener('change', () => setState({ snap: Number(controls.snap.value) }));
  resetBtn.addEventListener('click', () => setState(normalizeViewSettings(defaults, defaults)));

  const onOutsidePointer = event => {
    if (!root.open) return;
    if (typeof root.contains === 'function' && root.contains(event?.target)) return;
    root.open = false;
  };
  const onKeyDown = event => {
    if (!root.open || event?.key !== 'Escape') return;
    root.open = false;
    trigger.focus?.({ preventScroll: true });
  };
  win?.addEventListener?.('pointerdown', onOutsidePointer);
  win?.addEventListener?.('keydown', onKeyDown);

  return {
    element: root,
    trigger,
    panel,
    controls,
    getState: () => ({ ...state }),
    setState,
    setMaskOptions(nextOptions) {
      replaceSelectOptions(controls.mask, nextOptions, doc);
      const values = nextOptions.map(m => (typeof m === 'string' ? m : String(m.value)));
      if (values.length && !values.includes(state.mask)) state.mask = values[0];
      syncDom();
    },
    open() { root.open = true; },
    close() { root.open = false; },
    reset() { return setState(normalizeViewSettings(defaults, defaults)); },
    destroy() {
      win?.removeEventListener?.('pointerdown', onOutsidePointer);
      win?.removeEventListener?.('keydown', onKeyDown);
      root.remove?.();
    },
  };
}

// --- R155: Shared Office-Style Suite Chrome (Cartes / Modèles / Entités) ---

export const SUITE_APPS = Object.freeze([
  Object.freeze({ id: 'cards', label: 'Cartes', file: 'editor.html' }),
  Object.freeze({ id: 'models', label: 'Modèles', file: 'model-editor.html' }),
  Object.freeze({ id: 'entities', label: 'Entités', file: 'model-editor.html', sculpt: '1' }),
]);

const SUITE_PRESERVED_PARAMS = Object.freeze(['project', 'card', 'exercise']);

export function buildSuiteHref(target = 'cards', search) {
  const key = String(target ?? 'cards').toLowerCase();
  const app = SUITE_APPS.find(item => item.id === key) ?? SUITE_APPS[0];
  const rawSearch = search === undefined
    ? (globalThis.location?.search ?? '')
    : search;
  const source = rawSearch instanceof URLSearchParams
    ? rawSearch
    : new URLSearchParams(String(rawSearch ?? '').replace(/^\?/, ''));
  const next = new URLSearchParams();
  if (app.sculpt) next.set('sculpt', app.sculpt);
  for (const param of SUITE_PRESERVED_PARAMS) {
    const value = source.get(param);
    if (value !== null && value !== '') next.set(param, value);
  }
  const qs = next.toString();
  return qs ? app.file + '?' + qs : app.file;
}

export function syncSuiteSwitcher(root, activeTarget = 'cards', search) {
  if (!root?.querySelectorAll) return;
  const key = String(activeTarget ?? 'cards').toLowerCase();
  const tabs = root.querySelectorAll('.' + EDITOR_SHELL_CLASSES.suiteTab + ', [data-suite-tab]');
  for (const tab of tabs) {
    const tabId = String(tab.dataset?.suiteTab ?? '').toLowerCase();
    if (!tabId) continue;
    const isActive = tabId === key;
    tab.classList?.toggle?.('is-active', isActive);
    if (isActive) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute?.('aria-current');
    if (tab.tagName === 'A' || typeof tab.setAttribute === 'function') {
      tab.setAttribute('href', buildSuiteHref(tabId, search));
    }
  }
}

function buildFileMenuItem(item, { close, doc }) {
  if (!item) return null;
  if (item === '---' || item.type === 'separator') {
    const sep = doc.createElement('div');
    sep.className = 'es-file-menu-sep';
    sep.setAttribute('role', 'separator');
    return sep;
  }
  if (item.type === 'heading') {
    const heading = doc.createElement('div');
    heading.className = 'es-file-menu-heading';
    heading.setAttribute('role', 'presentation');
    heading.textContent = String(item.label ?? '');
    return heading;
  }
  if (item.type === 'row') {
    const row = doc.createElement('div');
    row.className = 'es-file-menu-row';
    if (item.label) {
      const text = doc.createElement('span');
      text.className = 'es-file-menu-row-label';
      text.textContent = String(item.label);
      row.append(text);
    }
    if (item.element) {
      row.append(item.element);
      if (item.closeOnClick) {
        item.element.addEventListener?.('click', () => close(false));
      }
    }
    return row;
  }
  if (item.element) {
    const el = item.element;
    if (item.className) el.classList?.add?.(item.className);
    if (item.disabled !== undefined) el.disabled = Boolean(item.disabled);
    if (item.closeOnClick !== false) {
      const tag = String(el.tagName ?? '').toUpperCase();
      if (tag === 'BUTTON' || tag === 'A') {
        el.addEventListener?.('click', () => close(false));
      } else if (tag === 'LABEL') {
        el.addEventListener?.('change', () => close(false));
      }
    }
    return el;
  }
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.className = 'es-file-menu-item' + (item.danger ? ' is-danger' : '');
  btn.setAttribute('role', 'menuitem');
  if (item.id) btn.id = item.id;
  if (item.title) btn.title = item.title;
  if (item.disabled) btn.disabled = true;

  const labelSpan = doc.createElement('span');
  labelSpan.className = 'es-file-menu-label';
  labelSpan.textContent = String(item.label ?? '');
  btn.append(labelSpan);

  if (item.shortcut) {
    const kbd = doc.createElement('kbd');
    kbd.className = 'es-file-menu-shortcut';
    kbd.setAttribute('aria-hidden', 'true');
    kbd.textContent = String(item.shortcut);
    btn.append(kbd);
  }

  btn.addEventListener('click', event => {
    if (btn.disabled) return;
    if (item.closeOnClick !== false) close(false);
    if (typeof item.onClick === 'function') item.onClick(event);
  });
  return btn;
}

export function createFileMenu({
  id = 'file-menu',
  button = null,
  label = 'Fichier ▾',
  items = [],
  align = 'left',
  panelClassName = '',
  onOpenChange = null,
  doc = globalThis.document,
  win = globalThis.window,
} = {}) {
  const root = doc.createElement('div');
  root.className = EDITOR_SHELL_CLASSES.suiteFileMenu;
  if (id) root.id = id;
  if (!root.dataset) root.dataset = {};
  root.dataset.open = 'false';

  const trigger = button ?? doc.createElement('button');
  if (!button) {
    trigger.type = 'button';
    trigger.textContent = label;
  } else if (label && !trigger.textContent) {
    trigger.textContent = label;
  }
  trigger.classList?.add?.(EDITOR_SHELL_CLASSES.suiteMenuBtn);
  trigger.setAttribute('aria-haspopup', 'menu');
  trigger.setAttribute('aria-expanded', 'false');

  const panel = doc.createElement('div');
  panel.className = [
    EDITOR_SHELL_CLASSES.suiteFilePanel,
    align === 'right' ? 'is-right' : '',
    panelClassName,
  ].filter(Boolean).join(' ');
  panel.setAttribute('role', 'menu');
  panel.hidden = true;

  let isOpenState = false;
  const setOpen = (next, { focusTrigger = false } = {}) => {
    const open = Boolean(next);
    if (open === isOpenState) return;
    isOpenState = open;
    panel.hidden = !open;
    root.dataset.open = String(open);
    root.classList?.toggle?.('is-open', open);
    trigger.classList?.toggle?.('is-open', open);
    trigger.setAttribute('aria-expanded', String(open));
    if (!open && focusTrigger) trigger.focus?.({ preventScroll: true });
    if (typeof onOpenChange === 'function') onOpenChange(open);
  };

  const close = (focusTrigger = false) => setOpen(false, { focusTrigger });
  const open = () => setOpen(true);
  const toggle = () => setOpen(!isOpenState);

  const setItems = nextItems => {
    const nodes = [];
    for (const item of nextItems ?? []) {
      const node = buildFileMenuItem(item, { close, doc });
      if (node) nodes.push(node);
    }
    if (typeof panel.replaceChildren === 'function') {
      panel.replaceChildren(...nodes);
    } else {
      panel.textContent = '';
      for (const node of nodes) panel.append?.(node);
    }
  };

  setItems(items);
  root.append(trigger, panel);

  const onTriggerClick = event => {
    event?.stopPropagation?.();
    toggle();
  };
  const onOutsidePointer = event => {
    if (!isOpenState) return;
    const target = event?.target;
    if (typeof root.contains === 'function' && root.contains(target)) return;
    if (target === trigger || (typeof panel.contains === 'function' && panel.contains(target))) return;
    close(false);
  };
  const onKeyDown = event => {
    if (!isOpenState || event?.key !== 'Escape') return;
    close(true);
  };

  trigger.addEventListener?.('click', onTriggerClick);
  win?.addEventListener?.('pointerdown', onOutsidePointer);
  win?.addEventListener?.('keydown', onKeyDown);

  return {
    element: root,
    trigger,
    panel,
    isOpen: () => isOpenState,
    open,
    close,
    toggle,
    setItems,
    destroy() {
      trigger.removeEventListener?.('click', onTriggerClick);
      win?.removeEventListener?.('pointerdown', onOutsidePointer);
      win?.removeEventListener?.('keydown', onKeyDown);
      root.remove?.();
    },
  };
}
