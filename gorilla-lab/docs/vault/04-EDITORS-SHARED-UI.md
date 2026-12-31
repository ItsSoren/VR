# 04 — Shared Editor UI, Map Editor & Foundry

## 1. Shared Design System (`gorilla-lab/editor-shell.css` & `editor-shell.js`)

### `gorilla-lab/editor-shell.css` (706 lines)
- Defines shared CSS custom properties (`--es-bg`, `--es-panel`, `--es-accent`, `--es-topbar-h: 52px`, `--es-rail-w: 108px`, `--es-side-w: 320px`) used by Map Editor, Foundry, and Entity Sculptor.
- **Inlined at build time** by `scripts/build.mjs` (L27–L28) into `<style data-editor-shell>` so built HTML pages stay self-contained.

### `gorilla-lab/editor-shell.js` (649 lines)

| Export | Lines | Purpose |
| :--- | :--- | :--- |
| `EDITOR_SHELL_CLASSES` | L4 | Frozen class-name contract |
| `TRANSFORM_TOOLS` | L24 | Canonical unified **`V / G / R / S`** transform tool specs, labels, icons & `mapId` aliases |
| `findTransformTool(id)` / `createTransformIcon(id, doc)` | L59, L64 | Lookup and SVG icon factory (safe without `createElementNS` for fake-DOM tests) |
| `upgradeTransformButton(...)` / `syncTransformToolButtons(root, activeId)` | L104, L119 | Decorates existing buttons and syncs active state |
| `createTransformToolGroup(...)` / `mountTransformRailGroup(...)` | L130, L167 | Builds or reorders rail buttons to `V/G/R/S` while preserving listeners |
| `createHistoryControls(...)` | L198 | Undo/Redo button pair with disabled-state sync |
| `VIEW_SETTINGS_STORAGE_KEY` / `DEFAULT_VIEW_SETTINGS` | L243–L245 | `'gorilla-lab-view-settings-v1'` |
| `SHARED_VIEW_SETTING_KEYS` | L255 | Display keys shared across editors while scoping mask and snap per editor |
| `normalizeViewSettings` / `readViewSettings` / `writeViewSettings` | L284, L307, L344 | Safe clamping and localStorage persistence |
| `createViewSettingsPopover(...)` | L416 | Shared 7-setting popover with Escape/outside-click handling, shorthand decimal Aimant preservation, and `destroy()` |

## 2. Map Editor (`gorilla-lab/editor.html` & `editor.js`, 3779 lines)

| Feature | Lines in `editor.js` | Details |
| :--- | :--- | :--- |
| URL params (`exercise`, `project`, `card`) | L63–L65, L171–L172, L338–L339, L1620, L1809–L1811 | Preserves `?exercise=` (`signal`, `lunar`, `validation`, `entites`) and `?project=1&card=...` across links between Map Editor and Foundry |
| Startup `gizmoReady` guard | L122, L797, L1276–L1277 | `R153.1`: `attachGizmo()` exits early when `!gizmoReady \|\| !map`; `gizmoReady = true` set only after `scene.add(spawn)` |
| Undo / Redo stacks | L143–L147, L1430–L1451, L1581–L1583 | Bounded at 35 snapshots; tracks `{ map, selected, pieceViewIds }` |
| Entity round-trip | L1632 | `async function applyEditedEntity()` reads edited entity payload from IndexedDB (`entityEditKey`) and applies it back to the map |
| Model round-trip | L1680 | `function applyEditedModel()` applies model edited in Foundry back to the selected map piece |
| Regolith projection UI | L1878–L1882 | Binds `#terrain-projection` (`flat` / `triplanar` / `regolith`) and `#regolith-*` params |

## 3. Foundry / Model Editor (`gorilla-lab/model-editor.html` & `model-editor.js`)

| Feature | Lines in `model-editor.js` | Details |
| :--- | :--- | :--- |
| Topbar `#models` selector & `[Avatar]` tag | L416–L418, L1843 | Lists models with `'[Avatar] '` prefix when `model.kind === 'avatar'`; binds `onchange` to `switchModel` |
| Model count & duplicate guards | L423–L424, L1575–L1608 | Enforces `modelLimits.models` (24) |
| Apply-to-cards return link (`#go-cards`) | L526–L530, L1922 | Switches label to `'Appliquer à la pièce et revenir'` during instance edits |
| Avatar display override (`#avatar-display`) | L2050, L2078, L2129, L2134 | Modes: `model`, `bones`, `overlay` controlling `skeletonGuide.visible` and mesh visibility |
| Part UV controls | L542, L2213–L2216, L2506, L2512 | `projection` (`metric` / `native`), `repeat`, `angle`, `u`, `v` |
| Quick palette (`Space`) | L2519 | `.foundry-palette-card` searchable command dialog |

## 4. Entity Editor Panel (`gorilla-lab/editor-entities.js`, 452 lines)

| Export / Symbol | Lines | Details |
| :--- | :--- | :--- |
| `entityEditKey` | L10 | `'gorilla-lab-edit-map-entity'` (IndexedDB round-trip key via `writeLocalMap`, L115) |
| `safeUuid` | L11 | Uses `crypto.randomUUID()` with deterministic fallback when unavailable |
| `createEntityEditor({...})` | L14 | Mounts entity list, patrol/scale/look controls, and round-trip edit trigger |
| `sculptStyles` (`WeakMap`) / `sculptStyle(sculpt)` | L21–L24 | Caches style signature per sculpt object to avoid unnecessary mesh rebuilds |
| `audioSlots` binding | L155–L157, L351 | Normalizes per-entity `audioSlots` overrides, falling back to `d.sculpt?.audioSlots?.[slot]` |
