# 03 — Maps, Storage & Data Formats

## 1. Map Format (`gorilla-lab/map-format.js`, 207 lines)

| Export | Lines | Details |
| :--- | :--- | :--- |
| `mapMaterials` / `materialColors` | L19–L20 | Built-in material names and base hex colors |
| `surfacePresets` | L21 | Physics presets (`normal`, `ice`, `rubber` with `grip`, `gravity`, `bounce`) |
| Limits | L22–L27 | `maxMapBytes` (`roomMapImportBytes`), `maxPieces = 512`, `maxWorldReach = 1024`, `maxWorldHeight = 20_000`, `maxObjectSize = 512`, `maxTerrainSize = 1024` |
| `parseMap(input)` | L45 | Validates, normalizes, and returns canonical map JSON |
| `arenaMap(boxes)` | L120 | Converts arena boxes to map format |
| Built-in sample courses | L133–L163 | `exampleMap`, `sphereTestCourse`, `thinSurfaceCourse` |
| `makePiece(fields)` | L177 | Piece factory |
| `snapPlacement(hit, normal, shape, step)` | L181 | Grid-snaps placed pieces |
| `storageKey` / `downloadMap(map)` | L195–L196 | Default key `'gorilla-lab-custom-map-v1'` & browser download helper |

## 2. Persistence & Progressive Loading

| File | Export | Lines | Purpose |
| :--- | :--- | :--- | :--- |
| `gorilla-lab/map-storage.js` (36 lines) | `readLocalMap(key)` | L23 | Async IndexedDB read (used for large maps and entity round-trip drafts) |
| `gorilla-lab/map-storage.js` | `writeLocalMap(key, json)` | L28 | Async IndexedDB write |
| `gorilla-lab/map-storage.js` | `clearLocalMap(key)` | L32 | Async IndexedDB delete |
| `gorilla-lab/progressive-map.js` (70 lines) | `splitMapImages(map)` | L3 | Separates embedded image data URLs for incremental transfer |
| `gorilla-lab/progressive-map.js` | `prepareProgressiveMap(map)` | L18 | Produces core payload + ordered image chunks |
| `gorilla-lab/progressive-map.js` | `decodeMapCore(source, maxBytes)` | L39 | Decodes core map JSON safely under size limit |
| `gorilla-lab/progressive-map.js` | `putMapImage(map, index, source)` | L57 | Reattaches decoded image chunk by index |

## 3. Entity Format (`gorilla-lab/entity-format.js`, 70 lines)

| Export | Lines | Contract |
| :--- | :--- | :--- |
| `maxMapEntities = 16`, `maxPatrolPoints = 12` | L3 | Map entity limits |
| `creatureLooks` | L4 | `['sentinelle', 'vigie', 'larry']` |
| `creaturePalette(entity)` | L11 | Resolves base fur/face palette |
| `normalizeEntities(input)` | L21 | Normalizes patrol points, look, sculpt, **`audioSlots`** (L27, L34), and uniform **`scale` clamped to `[0.1, 10]`** (omitted when default `1`, rounded to 3 decimals, L46) |
| `entityExercise()` | L57 | Demo map preset for `?exercise=entites` |

## 4. Sculpt Format (`gorilla-lab/sculpt-format.js`, 370 lines)

| Export | Lines | Contract & Bounds |
| :--- | :--- | :--- |
| `sculptTextureZones` / `maxPaintZones = 4` | L8–L9 | Paint zone keys (`all`, `head`, `body`, `arms`, `legs`) |
| `sculptTexturePlacement` / `sculptTextureScale` | L10, L22 | Scale clamped `[0.01, 16]` |
| `maxSculptTextureLength = 160000` | L23 | Data URL length cap per texture |
| `sculptStorage` | L60 | `'gorilla-lab-entity-models-v1'` (localStorage key) |
| Geometry & asset limits | L61–L66 | `maxSculptVertices = 12000`, `maxSculptSubparts = 32`, `maxAvatarVrVertices = 4000`, `maxExtraBones = 12` (L86), `sculptSubpartShapes` (`sphere`, `box`, `capsule`, `cone`, `cylinder`, `torus`, `ring`), `characterUsages` (`entity`, `avatar`, `both`), `audioSlotKeys` (`idle`, `alert`, `attack`, `step`) |
| `normalizeAvatarMeta(raw)` | L87 | Normalizes avatar metadata (hand grip offsets, FP head mask, mode) |
| `normalizeAudioSlots(raw)` | L99 | Filters audio slot map to valid keys |
| `normalizeSculptSubparts(raw, jointCount)` | L107 | Validates up to 32 independent bone-attached subparts |
| `sculptRigJoints(data)` / `sculptPose(data)` | L131–L132 | Joint list incl. extra bones & zeroed pose array |
| `normalizeSculpt(raw)` | L133 | Full validation: vertex bounds (4–12,000), index bounds (`% 3 === 0`, `<= maxSculptVertices * 7`), `clipOptions` (L173–L207), `embeddedSounds` capped at 6 (L209), `avatarMeta` (L218), `subparts` (L220) |
| `readSculpts(storage)` | L255 | Safe JSON parse + normalize from storage |
| `sculptBounds(sculpt)` | L266 | Axis-aligned dimensions helper |
| `scaleSculpt(raw, factor)` | L279 | **Immutable** permanent global scale: scales vertices, `subparts.pos` clamped `[-4, 4]` (L319), `avatarMeta.handGripOffset` clamped `[-0.5, 0.5]` (L363–L365), and returns new arrays + clamp report |

## 5. Paint Stamp Spatial Bin Cache (`gorilla-lab/sculpt-surface-paint.js`, 98 lines)

> **Verified correction:** `stampBins` (`WeakMap`) lives in **`gorilla-lab/sculpt-surface-paint.js`**, NOT `sculpt-format.js`.

- `stampBins = new WeakMap()` (L6) caches incremental spatial hash bins (`cellSize = 0.18`) keyed by the `zone.stamps` array reference.
- `buildSculptPaintLayers(zones, slots)` (L14) assumes strokes append **immutable** stamp entries; if `cached.count > stamps.length || stamps[cached.count - 1] !== cached.last` (L21), the cache invalidates cleanly.
