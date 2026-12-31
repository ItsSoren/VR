# 07 — Mining Assets, Prop Batching, Collisions & Excavation

## 1. Mining & Built-in Assets (`gorilla-lab/model-assets.js`, 218 lines)

| Export / Asset | Lines | Details |
| :--- | :--- | :--- |
| `spawnAssetIds` | L5 | Registry of spawnable built-in prop IDs |
| `isRetiredArenaAsset` / `isRetiredArenaModel` | L13, L16 | Compatibility filters for retired arena props |
| `spawn-pickaxe` | L26, L181–L182 | Built-in mining pickaxe (`CapsuleGeometry` handle + wood matte template) |
| `ore-*` / `vein-*` (`copper`, `quartz`) & `quartz-prism` | L28–L40, L41 | Procedural ore/vein icosahedra loop (`oreDropAsset(id)`, `'vein-'+id`) + `quartz-prism` lathe; referenced in `mining-course.js` (L30–L32: `spawn-pickaxe`, `vein-copper`, `vein-quartz`) |
| `workshop-button` / `workshop-terminal` / `chrome-sphere` | L44–L48 | Interactive workshop assets |
| `isBuiltinAsset` / `getBuiltinAsset` | L54–L55 | Lazy registry lookup |
| `createBuiltinModelTemplates()` | L164 | Generates Foundry model templates for built-in assets |

- Strike detection in `gorilla-lab/mining.js` (L34) checks `assetId === 'spawn-pickaxe' && Number.isFinite(speed) && speed >= strikeThreshold(hardness)`.

## 2. Atlas Batching & Hitboxes (`gorilla-lab/model-pack.js`, 882 lines)

| Export / Helper | Lines | Details |
| :--- | :--- | :--- |
| `modelStorageKey` / `modelLimits` | L73–L74 | `'gorilla-lab-models-v1'`; limits: 24 models, 64 parts (256 structure), 2.5 MB file, 160 KB texture |
| `normalizeModelPack` / `readModelPack` | L148, L225 | Validation and localStorage loader |
| `surfaceAtlas()` | L297 | Shared procedural atlas texture for multi-part draw-call batching (with UV clamping from R146.1) |
| `canBatchPart(part)` | L567 | Guards batching compatibility so identical multi-part materials collapse to `<= 2` draw calls |
| `createModelMaterial` / `disposeModelMaterial` | L606, L619 | Shared material factory & cleanup |
| `createModelUnitGeometry` / `modelHitboxGeometry` | L678, L731 | Builds merged visual and collision geometries |
| `modelCollisionGeometry` / `modelStaticCollisionGeometries` | L757, L779 | Dynamic & static solid collider extraction |
| `createModelPropDefinitions(pack)` | L853 | **R146.1 non-uniform sphere guard** (L858): only creates a sphere collider when `maxAxis - minAxis <= maxAxis * .05`; otherwise falls back to exact convex/box hull |

## 3. Physics Solver Optimizations (`gorilla-lab/physics.js`, 1171 lines)

- **`edgeKey(p, q)`** (L296): normalizes signed zero (`-0` → `0`) so duplicate convex hull edges never inflate SAT edge-pair checks.
- **`boxCollider(half)`** (L401): emits **3 normals and 3 edges** (no coplanar face diagonals), cutting SAT work dramatically on box-heavy mining props.
- **Cluster substepping in `solveObjects`** (L974, L1007, L1054–L1055): scopes high substep counts strictly to the connected sweep cluster of a fast/thin body (e.g. a 15 m/s thrown pickaxe) so unrelated resting objects do not pay 15–96× substeps per frame.
- Live counters exported via `objectPhysicsStats` (L948): `{ substeps, active, free, sleeping }`.

## 4. Prop Registration & Spawning (`gorilla-lab/main.js`)

| Function | Lines | Behavior |
| :--- | :--- | :--- |
| `registerProps(specs, types, first)` | L255–L275 | Stores both full `shape` and compact **`lowShape`** (using `boxCollider` when appropriate, L264) |
| Shape selection | L358 | Picks `settings.preciseHitboxes ? spec.shape : (spec.lowShape ?? spec.shape)` |
| `spawnPlacedModels()` | L906–L931, L979 | Instantiates map-placed models with real `shape` and `lowShape` colliders |

## 5. Excavation (`gorilla-lab/excavation.js`, 196 lines)

| Export | Lines | Purpose |
| :--- | :--- | :--- |
| `normalizeExcavation(raw)` | L5 | Normalizes diggable volume dimensions and grid config |
| `createExcavation(piece)` | L14 | Creates voxel/box excavation volume supporting sideways gallery cuts while keeping roofs solid |
