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
