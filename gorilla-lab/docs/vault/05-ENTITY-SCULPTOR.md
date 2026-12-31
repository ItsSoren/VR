# 05 — Entity Sculptor, Brush Engine v2, Topology v2 & Unified Avatars

## 1. Entity Sculptor (`gorilla-lab/entity-sculptor.js`, 2851 lines)

Primary export: `openEntitySculptor({canvas, renderer, onClose, onOpenAvatar})` (L42).

- **Top-level modes** (L79–L85): `Sculpture`, `Squelette`, `Animations`, `Textures`.
- **5 Sculpture sub-tabs** (L87–L92, `nav.es-sculpt-subtabs`):
  1. `Brosse` (`subtab-brush`) — radius, spacing, strength, falloff, lazy-mouse
  2. `Objets / Kit` (`subtab-objects`) — **Kit Monstre** (L175–L186: `+ Tête`, `+ Bras ×2`, `+ Cornes ×2`, `+ Yeux ×2`, `+ Mâchoire`, `+ Épines`, `+ Queue`) + independent subparts
  3. `Maillage` (`subtab-mesh`) — vertex count, **Échelle globale (permanente)** (L199–L209: `×0.5`, `×2`, factor `[0.1, 10]`, `Appliquer` via `scaleSculpt`), simplify-all
  4. `Identité` (`subtab-identity`) — entity name, usage (`entity` / `avatar` / `both`), audio slots
  5. `Textures` (`subtab-textures`) — per-subpart textures & Texture Studio paint (preventing paint-through)
- **Shared popover (`R153.1`):** `.es-sculpt-view-settings-slot` moved into `.sculpt-views` inside `.viewport-head` (L374, L453); mounted via `createViewSettingsPopover` (L454). `material` and `sculptPreviewDirty` are declared before popover init (L421–L422) to prevent startup TDZ crashes.
- **Brush defaults & fallback (`R153.1`):** `let activeBrush='snakeHook'` (L534, replacing stale `'hook'`); `selectBrush` (L846–L848) falls back via `brushes.find(([name])=>name===key)??brushes[0]`.
- **3D subpart gizmo:** `const subGizmo = new TransformControls(camera, canvas)` (L621); checked before sculpt hit handling (L2434).
- **Stroke sampler, delta undo & scratch pool:** `strokeSampler = createStrokeSampler({spacing: .02, lazyRadius: 0})` (L510), `deltaHistory = createSculptDeltaHistory({maxSteps: 40})` (L511), `sculptScratch = createSculptScratch()` (L512); reset on pointer down (L2532), sampled with normalized `stroke.tangent` (L2644–L2657), passed into `stamp()` → `apply()` (L2312–L2316, L2407–L2421). Note: `apply()` explicitly passes `maxExtent: 3` (L2314), overriding `sculpt-brush.js`'s `DEFAULT_SCULPT_MAX_EXTENT = 8`.
- **Live brush ring preview:** updated via `createBrushRingPreview(found.point, brushNormal, r, {mirror, out: brushRingPreviewOut})` (L2222).
- **Map round-trip prompt:** displays `'Édition de « … » depuis la carte — clique « Appliquer à la carte » pour sauvegarder.'` (L2839).

## 2. Sculpt Brush Engine v2 (`gorilla-lab/sculpt-brush.js`, 783 lines)

| Export | Lines | Details |
| :--- | :--- | :--- |
| `DEFAULT_SCULPT_MAX_EXTENT = 8` | L37 | Configurable extent bound replacing legacy silent `[-3, 3]` clamp |
| `sculptFalloffNames` | L38 | `['smooth', 'sharp', 'sphere', 'flat', 'tip', 'linear']` |
| `sculptToolNames` | L39–L41 | `draw`, `carve`, `clay`, `clayStrips`, `inflate`, `flatten`, `scrape`, `crease`, `pinch`, `grab`, `snakeHook`, `smooth` (plus French aliases in `TOOL_ALIASES`, L43–L56) |
| `normalizeSculptTool` / `evaluateFalloff` | L58, L65 | Canonical tool name & bounded monotonic falloff curves |
| `sculptNeighbors` / `refineSculpt` | L80, L85 | Legacy neighbor lookup & adaptive stroke refinement |
| `sculptInfluence` / `snapSeamX` | L205, L239 | BFS/falloff influence with mask weights & X-mirror seam snapping |
| `taubinSmooth(pos, adjacency, weights, options)` | L314 | Volume-preserving Taubin smoothing (replaces shrinking Laplacian) |
| `shapeSculpt(...)` | L385 | Unified brush deformation dispatcher supporting `strength = 0` no-op, scale-invariant `clayStrips` (using `tangent`), mirror plane, clamped `pinch`/`crease`, and tapered `snakeHook` |
| `createStrokeSampler({spacing, lazyRadius, minStep, maxStamps})` | L580 | World-space even dab spacing & lazy-mouse deadzone |
| `createSculptDeltaHistory({maxSteps = 40})` | L646 | Sparse vertex-delta undo/redo history with topology snapshot round-trip |
| `simplifySculpt(...)` | L780 | Simplification wrapper delegating to topology v2 |

## 3. Dynamic Topology v2 (`gorilla-lab/sculpt-topology.js`, 1021 lines)

| Export | Lines | Details |
| :--- | :--- | :--- |
| `buildSculptAdjacency` / `updateSculptAdjacency` | L10, L152 | Compressed Sparse Row (CSR) vertex/edge adjacency matching reference Set output, with boundary detection |
| `getCachedAdjacency` / `invalidateAdjacencyCache` | L160, L173 | `WeakMap`-backed cache (`adjacencyCache`, L4) |
| `createSculptScratch` | L180 | Reusable typed-array scratch pool (avoids per-stroke GC spikes) |
| `applySculptPositionsInPlace` | L214 | Partial dirty-vertex position/normal updates without `dispose()` |
| `updateTopologyBuffers` | L329 | In-place topology buffer reuse |
| `flipSculptEdges` | L396 | Removes sliver diagonals while preserving manifold winding, creases, and center seam |
| `simplifySculptQEM` | L598 | Scale-invariant QEM-lite edge collapse preserving silhouettes, boundaries, seam, and manifoldness |
| `createBrushRingPreview` / `createBrushRingGeometry` / `updateBrushRingGeometry` | L921, L999, L1010 | Oriented outer/inner brush ring, normal/tangent rays, and mirror twin with buffer reuse |

## 4. Rigging & Unified Avatars

| File | Export | Lines | Purpose |
| :--- | :--- | :--- | :--- |
| `gorilla-lab/sculpt-rig.js` (324 lines) | `sculptGeometry` / `sculptVertices` / `sculptBones` | L80, L101, L104 | Builds Three.js BufferGeometry and bone hierarchy |
| `gorilla-lab/sculpt-rig.js` | `makeSubpartGeometry` / `attachSculptSubparts` | L124, L136 | Creates & attaches independent bone-mounted subparts |
| `gorilla-lab/sculpt-rig.js` | `sculptRig` / `materializeSculpt` | L184, L210 | Complete runtime rig & material setup |
| `gorilla-lab/sculpt-rig.js` | `applySculptPose` / `playSculptClip` | L305, L320 | Pose blending & clip playback |
| `gorilla-lab/character-rig.js` (335 lines) | `equippedSculptAvatarKey` | L17 | `'gorilla-lab-equipped-avatar'` |
| `gorilla-lab/character-rig.js` | `vrAvatarBudgetReport(sculpt)` | L47 | Validates sculpted avatar against the **4,000-vertex VR budget** (`maxAvatarVrVertices`) |
| `gorilla-lab/character-rig.js` | `avatarPartsToSculpt(model)` | L89 | Converts legacy Foundry avatar parts into unified sculpt format |
| `gorilla-lab/character-rig.js` | `poseCharacterFromHands` / `createSculptedAvatarInstance` | L150, L239 | Hand/head IK posing & instanced runtime avatar (FP head mask + Gorilla mode) |
| `gorilla-lab/character-rig.js` | `encodeAvatarPose` / `decodeAvatarPose` | L309, L323 | Compact networked pose codec |
