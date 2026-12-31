# 01 — Rendering, VR Performance & Vegetation

## 1. Auto-Quality & Render Presets

| File | Export / Symbol | Lines | Purpose |
| :--- | :--- | :--- | :--- |
| `gorilla-lab/auto-quality.js` | `targetMinFps({inVR, refreshRate, mobile})` | L13 | Computes minimum target FPS floor for VR / mobile / desktop |
| `gorilla-lab/auto-quality.js` | `createAutoQuality(initial = 7)` | L21 | Initializes adaptive quality controller state |
| `gorilla-lab/auto-quality.js` | `resetAutoQuality(state, caps, inVR)` | L38 | Resets hysteresis / cooldown when switching VR or caps |
| `gorilla-lab/auto-quality.js` | `stepAutoQuality(state, {fps, inVR, refreshRate, mobile, caps, now})` | L63 | Steps quality level based on sustained FPS vs target |
| `gorilla-lab/auto-quality.js` | `autoQualitySummary(state)` | L165 | Formats compact telemetry summary |
| `gorilla-lab/game-settings.js` | `createSettings(mobileScreen)` | L2 | Default settings incl. quality & render flags |
| `gorilla-lab/game-settings.js` | `visualPresets` | L37 | Named visual presets (shared by screen/VR settings) |
| `gorilla-lab/vr-effects.js` | `createVrEffects(renderer)` | L7 | VR post/visual effects controller |
| `gorilla-lab/main.js` | `const autoQuality = createAutoQuality(settings.quality)` | L161 | Live game loop binding |

## 2. Terrain Vegetation Chunking, LOD & Lazy Buffers (`gorilla-lab/terrain-edit.js`)

Verified size: **1357 lines**.

| Function / Constant | Lines | Behavior |
| :--- | :--- | :--- |
| `normalizeTerrain(value, area)` | L97 | Normalizes terrain config, `projection` (`'flat'`, `'triplanar'`, `'regolith'`), and regolith params (`scale2`, `blend`, `contrast`, `veinScale`, `scale3`, `tintNoise`, `tintColor`) |
| `isGrassLikeRule(rule, scaledHeight)` | L831 | Heuristic separating low grass/foliage rules from tall trees for VR culling |
| `enforceCutoutFoliage(material, model)` | L858 | Converts misclassified translucent grass into depth-writing cutout foliage |
| `simplifyVegetationMaterial(material, model)` | L939 | Downgrades matte PBR vegetation (`Standard`) to `MeshLambertMaterial` while preserving async cutout |
| `resolveVegetationChunks(rule, count, terrainSize)` | L1087 | Upgrades auto chunk grid on large terrains (`>=128 m`, up to 20×20) while keeping legacy 2-arg API compatible |
| `updateVegetationVisibility(group, cameraWorldPos, terrainObject, fogFar, stats, lodScale, inVR, maxChunks)` | L1101 | Real-time distance culling (`fogFar + 1 m`), VR grass cap (28 m), and dynamic `chunk.count` density LOD |
| `terrainVegetation(piece, options)` | L1191 | Builds chunked instanced foliage; applies `enforceCutoutFoliage` (L1221) and `simplifyVegetationMaterial` (L1222); uses lazy per-chunk `Float32Array` positions (L1261, L1286) instead of retaining a full terrain array |
| `updateTerrainVegetation(group, piece)` | L1310 | Rebuilds/syncs vegetation after terrain edits |
| `terrainInstanceBoxes(piece, group)` | L1319 | Extracts collider boxes for vegetation instances |
| `disposeVegetation(group)` | L1341 | Disposes instanced geometries and materials |

### Regolith 3-Layer Shader (`applyTerrainProjection`, L447)
- Supports `fastRegolith` mode (L454): skips redundant slope fetches (`terrain-regolith-fast` cache key at L564).
- Full triplanar/regolith path (L490–L557) guards X/Z projections with `weight.x > 0.02` / `weight.z > 0.02` using **`textureGrad`** (fixing undefined behavior when branching around implicit derivatives) and mixes 3 rotated scales (`regolithScale2`, `regolithScale3`, `regolithVeins`, `regolithVeins3`) plus clamped macro `tintNoise`.
- Program cache key (L564): appends `|terrain-regolith-fast`, `|terrain-regolith`, or `|terrain-triplanar`.

## 3. Cutout / Alpha Utility (`gorilla-lab/texture-alpha.js`, 82 lines)

| Export | Lines | Purpose |
| :--- | :--- | :--- |
| `classifyAlphaPixels(pixels)` | L3 | Classifies RGBA pixels as opaque / cutout / translucent |
| `detectImageAlpha(image)` | L22 | Samples image via offscreen canvas |
| `findAlphaBounds(pixels, width, height, threshold = 8)` | L43 | Finds tight non-transparent bounding box |
| `applyTextureAlpha(material, mode, doubleSide = 2)` | L59 | Configures `alphaTest`, `transparent`, `depthWrite`, `side` |

## 4. Map Integration (`gorilla-lab/custom-maps.js`, 1060 lines)

- `connectMaps(...)` (L27) owns scene terrain/vegetation rows and exposes `fogDistance` (L1056).
- Spawns vegetation via `terrainVegetation(piece)` (L502) and disposes via `disposeVegetation(row.vegetation)` (L83).
- `updateVegetation(cameraPos, fogFar, lodScale, inVR)` (L600) calls `updateVegetationVisibility` (L602) every frame from `main.js` (L2939).

## 5. Debug HUD (`gorilla-lab/debug-view.js`, 171 lines)

- `createDebugView(scene)` (L6) provides the live `Ctrl+Alt+D` telemetry HUD (p50/p95/p99 frame times, CPU, draw calls, tris, memory, player pose, and vegetation chunk/instance counters).
- Instantiated in `gorilla-lab/main.js` at L133.
