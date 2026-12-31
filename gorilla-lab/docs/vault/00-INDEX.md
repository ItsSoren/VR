# Gorilla Lab — Technical Vault Index (v0.154.0 / `R154`)

> **How AI agents should use this Vault:** Read this index first to jump directly to the exact file, exported symbol, and verified line number. Every file path is relative to the repository root (`C:\Users\jquer\.gemini\antigravity\scratch\VR`). Line numbers were verified against `HEAD b2092d7` (`R153.1`; Vault bumped to `package.json` version `0.154.0`). Always confirm live lines before editing if newer commits exist.

## 1. Vault Map & Rapid AI Routing Table

| Looking for… | Primary File(s) | Key Symbol(s) & Verified Lines | Vault Doc |
| :--- | :--- | :--- | :--- |
| Auto-quality / VR FPS target | `gorilla-lab/auto-quality.js` | `targetMinFps` (L13), `createAutoQuality` (L21), `stepAutoQuality` (L63) | [`01-RENDER-PERF.md`](./01-RENDER-PERF.md) |
| Terrain vegetation chunks / LOD / regolith shader | `gorilla-lab/terrain-edit.js` | `applyTerrainProjection` (L447), `enforceCutoutFoliage` (L858), `simplifyVegetationMaterial` (L939), `resolveVegetationChunks` (L1087), `updateVegetationVisibility` (L1101) | [`01-RENDER-PERF.md`](./01-RENDER-PERF.md) |
| Cutout / alpha detection | `gorilla-lab/texture-alpha.js` | `classifyAlphaPixels` (L3), `detectImageAlpha` (L22), `applyTextureAlpha` (L59) | [`01-RENDER-PERF.md`](./01-RENDER-PERF.md) |
| Debug HUD (`Ctrl+Alt+D`) | `gorilla-lab/debug-view.js` | `createDebugView` (L6) | [`01-RENDER-PERF.md`](./01-RENDER-PERF.md) |
| VR locomotion, slaps, wall-run, `reachAssist` | `gorilla-lab/locomotion.js` | `FAST_SLAP_SECONDS` (L19), `STICK_DISTANCE` (L23), `GorillaLocomotion` (L37), `horizontalFloorStroke` (L504) | [`02-VR-LOCOMOTION-PHYSICS.md`](./02-VR-LOCOMOTION-PHYSICS.md) |
| Physics, SAT, heightfield one-sided collision | `gorilla-lab/physics.js` | `penetration` (L25), `solve` (L54), `handContact` (L188), `palmContact` (L599), `solveObjects` (L974), `heightContact` (L1096) | [`02-VR-LOCOMOTION-PHYSICS.md`](./02-VR-LOCOMOTION-PHYSICS.md) |
| `proxyDrag`/`solveDrag` & `reachPad` visual clamp | `gorilla-lab/main.js` | `proxyDrag`/`solveDrag` (L2270–L2277), `reachPad` (L2355–L2376) | [`02-VR-LOCOMOTION-PHYSICS.md`](./02-VR-LOCOMOTION-PHYSICS.md) |
| Map schema, parsing & limits | `gorilla-lab/map-format.js` | `parseMap` (L45), `makePiece` (L177), `snapPlacement` (L181) | [`03-MAPS-FORMATS.md`](./03-MAPS-FORMATS.md) |
| IndexedDB persistence & progressive loading | `gorilla-lab/map-storage.js`, `gorilla-lab/progressive-map.js` | `readLocalMap` (L23), `writeLocalMap` (L28); `splitMapImages` (L3), `prepareProgressiveMap` (L18) | [`03-MAPS-FORMATS.md`](./03-MAPS-FORMATS.md) |
| Entity scale & audio slots | `gorilla-lab/entity-format.js` | `normalizeEntities` (L21), `scale` `[0.1, 10]` (L46), `audioSlots` (L27, L34) | [`03-MAPS-FORMATS.md`](./03-MAPS-FORMATS.md) |
| Sculpt format, subparts, `scaleSculpt`, `avatarMeta` | `gorilla-lab/sculpt-format.js` | `normalizeSculptSubparts` (L107), `normalizeSculpt` (L133), `scaleSculpt` (L279) | [`03-MAPS-FORMATS.md`](./03-MAPS-FORMATS.md) |
| Paint stamp spatial bin cache (`WeakMap`) | `gorilla-lab/sculpt-surface-paint.js` | `stampBins` (L6), `buildSculptPaintLayers` (L14) | [`03-MAPS-FORMATS.md`](./03-MAPS-FORMATS.md) |
| Shared editor design system, `V/G/R/S`, popover | `gorilla-lab/editor-shell.css`, `gorilla-lab/editor-shell.js` | `TRANSFORM_TOOLS` (L24), `createTransformToolGroup` (L130), `createHistoryControls` (L198), `createViewSettingsPopover` (L416) | [`04-EDITORS-SHARED-UI.md`](./04-EDITORS-SHARED-UI.md) |
| Map Editor Undo/Redo, guards & round-trips | `gorilla-lab/editor.js` | `gizmoReady` (L122, L797), `attachGizmo` (L1276), `undoStack`/`redoStack` (L143–L147), `applyEditedEntity` (L1632), `applyEditedModel` (L1680) | [`04-EDITORS-SHARED-UI.md`](./04-EDITORS-SHARED-UI.md) |
| Foundry / Model Editor | `gorilla-lab/model-editor.js` | `#models` list (L416–L418, L1843), `#avatar-display` (L2050, L2078, L2129) | [`04-EDITORS-SHARED-UI.md`](./04-EDITORS-SHARED-UI.md) |
| Entity IDB edit round-trip & `safeUuid` | `gorilla-lab/editor-entities.js` | `entityEditKey` (L10), `safeUuid` (L11), `sculptStyle` (L22) | [`04-EDITORS-SHARED-UI.md`](./04-EDITORS-SHARED-UI.md) |
| Entity Sculptor UI, sub-tabs, Kit Monstre, gizmo | `gorilla-lab/entity-sculptor.js` | `openEntitySculptor` (L42), sub-tabs (L87–L92), `activeBrush='snakeHook'` (L534), `TransformControls` (L621), `selectBrush` (L846), `strokeSampler` (L510, L2532, L2644) | [`05-ENTITY-SCULPTOR.md`](./05-ENTITY-SCULPTOR.md) |
| Sculpt brushes v2, Taubin, `snakeHook`, delta undo | `gorilla-lab/sculpt-brush.js` | `sculptFalloffNames` (L38), `sculptToolNames` (L39), `taubinSmooth` (L314), `shapeSculpt` (L385), `createStrokeSampler` (L580), `createSculptDeltaHistory` (L646) | [`05-ENTITY-SCULPTOR.md`](./05-ENTITY-SCULPTOR.md) |
| CSR adjacency, in-place updates, QEM, brush ring | `gorilla-lab/sculpt-topology.js` | `buildSculptAdjacency` (L10), `applySculptPositionsInPlace` (L214), `flipSculptEdges` (L396), `simplifySculptQEM` (L598), `createBrushRingPreview` (L921) | [`05-ENTITY-SCULPTOR.md`](./05-ENTITY-SCULPTOR.md) |
| Unified avatars, rig & 4k VR budget | `gorilla-lab/sculpt-rig.js`, `gorilla-lab/character-rig.js` | `attachSculptSubparts` (L136), `sculptRig` (L184); `vrAvatarBudgetReport` (L47), `encodeAvatarPose` (L309) | [`05-ENTITY-SCULPTOR.md`](./05-ENTITY-SCULPTOR.md) |
| Audio DSP, Audio Studio, clip sounds & `larry-audio` | `gorilla-lab/audio-dsp.js`, `gorilla-lab/audio-studio.js`, `gorilla-lab/larry-audio.js` | `processAudioPipeline` (L234), `openAudioStudio` (L55), `sculptSlotForPose` (L39), `soundTracks` (L75) | [`06-AUDIO-MULTIPLAYER.md`](./06-AUDIO-MULTIPLAYER.md) |
| Creature runtime, reactions, contacts, visuals | `gorilla-lab/creature-runtime.js`, `gorilla-lab/creature-visuals.js` | `entityState` (L9), `createEntitySimulation` (L69), `12*entityScale(e)` (L415), `createEntityVisuals` (L118) | [`06-AUDIO-MULTIPLAYER.md`](./06-AUDIO-MULTIPLAYER.md) |
| Multiplayer relay / TurboWarp / avatar sync | `gorilla-lab/cloud-link.js` | `createCloudClient` (L40), `encodeAvatar` (L503), `decodeAvatar` (L539) | [`06-AUDIO-MULTIPLAYER.md`](./06-AUDIO-MULTIPLAYER.md) |
| Mining props, atlas batching, colliders, excavation | `gorilla-lab/model-assets.js`, `gorilla-lab/model-pack.js`, `gorilla-lab/excavation.js` | `spawn-pickaxe` (L26, L181), `surfaceAtlas` (L297), `canBatchPart` (L567), `createExcavation` (L14) | [`07-MINING-PROPS-COLLISIONS.md`](./07-MINING-PROPS-COLLISIONS.md) |
| Test suite (`446` tests) & build caveats | `tests/*.test.js` | `npm.cmd test`, `npm.cmd run build` | [`08-TESTS-VALIDATION.md`](./08-TESTS-VALIDATION.md) |

## 2. Architecture Overview

Source modules live **directly in `gorilla-lab/`** (no `gorilla-lab/src/` directory). Three entry points are bundled to the repo root as self-contained IIFE bundles via `esbuild`:

| Source Entry | Source HTML | Generated Root Bundle |
| :--- | :--- | :--- |
| `gorilla-lab/main.js` | `gorilla-lab/index.html` | `game-lab-r39.js` + `index.html` |
| `gorilla-lab/editor.js` | `gorilla-lab/editor.html` | `gorilla-editor-r39.js` + `editor.html` |
| `gorilla-lab/model-editor.js` | `gorilla-lab/model-editor.html` | `gorilla-model-editor-r39.js` + `model-editor.html` |

`gorilla-lab/floor-plan.html` is copied verbatim to root. `package.json` uses Node `>=20`, `three@0.180.0`, and `esbuild@0.25.10`.

## 3. Build, Test, CI & Untracked Root Artifacts

- **Test command:** `npm.cmd test` (`node --test tests/*.test.js`) → currently **446 / 446 passing** in ~9.7 s.
- **Build command:** `npm.cmd run build` (`node scripts/build.mjs`), or non-destructive staging via `node scripts/build.mjs --out <dir>`.
  - `scripts/build.mjs` (L12–L14) derives `release` (e.g. `R154`) from `package.json` (`0.154.0`).
  - L27–L30 replaces `{{LAB_RELEASE}}`, **inlines `gorilla-lab/editor-shell.css`** as `<style data-editor-shell>`, and cache-busts script URLs with `?v=R154`.
  - L33–L46 generates `Aqueduc_<minor>.gorilla.json`, `Lune_<minor>.gorilla.json`, and `Aqueduc_Lune_<release>_essais.md`.
- **CI workflow:** `.github/workflows/build-bundles.yml` runs on push to `main` (skipping `chore(build):` commits), executes `npm install`, `npm test`, `npm run build`, and auto-commits ONLY `game-lab-r*.js`, `gorilla-editor-r*.js`, `gorilla-model-editor-r*.js`, `index.html`, `editor.html`, `model-editor.html`, and `floor-plan.html`.
- **Untracked local artifacts:** Generated `Aqueduc_*.gorilla.json`, `Lune_*.gorilla.json`, and `Aqueduc_Lune_R*_essais.md` files at the repo root are NOT committed by CI and are safe to leave untracked.

## 4. Release Map (`R113`–`R154`)

| Range | Key Milestone |
| :--- | :--- |
| `R113`–`R115` | Foundry updates, pool room, water perf & regressions |
| `R116`–`R118` | Gorilla locomotion slaps/wall-run, anti-tunneling & frame-rate invariant hitboxes, body/head calibration |
| `R119`–`R124` | Auto-quality VR scaling, horizontal arena, normal mapping, cutout/transparent textures |
| `R125`–`R128` | Vegetation chunking, `fogFar+1m` culling, VR 28 m grass cap, 3-layer regolith shader, balanced tint noise |
| `R129`–`R131` | Built-in Audio Studio (DSP/WAV), Aspect tabs, Entités & Avatars hub |
| `R132`–`R136.1` | Unified sculpted avatars (4k VR budget, FP head mask, Gorilla mode), audio slots, pose codec |
| `R137`–`R141` | Foundry direct modeling (snap/VCB/bevel/UV/palette), Monster Kit, subparts + 3D `TransformControls` + per-subpart textures |
| `R142`–`R144.3` | Embedded per-clip audio, multi-track `soundTracks`, pitch/rate/vol variation, `sculptSlotForPose` fix |
| `R145`–`R147` | Mining props batching/SAT budget/cluster substeps, single-sided heightfield (`thickness: 0`), VR pitch/reachAssist/forward launch fixes |
| `R148` | VR grass culling, cutout alpha guard, 20×20 chunks, lazy `Float32Array`, regolith fast-path & `textureGrad` UB fix |
| `R149`–`R150` | Shared `editor-shell.css`/`.js`, unified `V/G/R/S`, Map redo, Foundry `#models` fix, shared view settings popover |
| `R151`–`R153` | Entity sculptor 5 sub-tabs, permanent `scaleSculpt`, IDB edit round-trip, brush engine v2, CSR topology v2 & QEM-lite (`4a94a5e`) |
| `R153.1` | Startup crash fixes: `editor.js` `gizmoReady`/`!map` guard in `attachGizmo()`, `entity-sculptor.js` TDZ fix (`material`/`sculptPreviewDirty`), `.es-sculpt-view-settings-slot` moved into `.viewport-head` (`views`), `Objets / Kit` label, `activeBrush='snakeHook'` + `selectBrush` fallback (`7e36407`, `b2092d7`) |
| `R154` | Vault refreshed against `R153.1` (`b2092d7`) & `package.json` bumped to `0.154.0` |
