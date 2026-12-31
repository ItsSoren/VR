# 08 — Tests, Build Verification & Known Caveats

## 1. Current Suite Status (`HEAD b2092d7` / Vault `v0.154.0`)

- **Command:** `npm.cmd test` (`node --test tests/*.test.js`)
- **Result:** **446 / 446 passing** (`0` failed, `0` cancelled, `0` skipped, **64 test files**, ~9.7 s total runtime).
- **Build command:** `npm.cmd run build` (`node scripts/build.mjs`), or stage to a temporary folder via `node scripts/build.mjs --out <dir>`.

## 2. Key Regression Tests Mapped by Feature

| Test File | Tests | Feature / Invariants Covered |
| :--- | :--- | :--- |
| `tests/r116-locomotion.test.js` | 5 | Hard 1–2 frame slaps, proportional hop, resting wall slide, water swim/grab, two-hand climbing |
| `tests/r117-gtag-hitboxes.test.js` | 6 | Thin-wall anti-tunneling (45/72/120 Hz), flush seams, 90°/60° corners, `dt`-independent damping, rotated palm hull, `tryPlayerStep` |
| `tests/r117-gtag-framerate.test.js` | 5 | Verlet jump arcs (30–120 Hz), frame-rate-invariant slaps/ice/wall climbs/pinch climbs |
| `tests/r118-body-head.test.js` | 4 | Auto-calibration (1.15–1.95 m), outlier rejection, reach/proxy scaling, drift-free head tracking |
| `tests/r118-wall-hands.test.js` | 4 | 180° wrist flip zero drift, wall-run breakaway, alternating wall jumps, arm swing transfer |
| `tests/r145-mining-collision-perf.test.js` | 6 | Mining assets batching (`<= 2` draw calls), 3-normal/3-edge `boxCollider`, `< 5 ms/frame` shards + 15 m/s pickaxe, scoped cluster substeps |
| `tests/r146-thin-terrain-collision.test.js` | 8 | Single-sided `thickness: 0` heightfield upward contact, zero extra triangles, clamped heightfield edge queries |
| `tests/r147-vr-locomotion-fix.test.js` | 6 | No `reachAssistDelta` bounce leak, diagonal floor strides (72/90/120 Hz), no `proxyDrag` takeoff kill, resting stability |
| `tests/r148-vegetation-perf.test.js` | 10 | Auto-chunks (`>= 128 m`, 20×20), `isGrassLikeRule`, 28 m VR grass cap, lazy chunk `Float32Array`, regolith fast-path & `textureGrad`, cutout foliage & Lambert downgrade |
| `tests/r149-r150-editor-shell.test.js` | 10 | `V/G/R/S` transform tools, fake-DOM SVG fallback, Undo/Redo controls, 7-setting popover persistence, Escape/outside-click, decimal Aimant values, build inlining |
| `tests/r151-entity-scale-edit-sculptor.test.js` | 9 | Entity uniform `scale` `[0.1, 10]`, immutable `scaleSculpt`, scaled contacts/reactions/visuals/broadphase, `safeUuid` & `entityEditKey`, 5 sub-tabs (no `style.cssText`), `strokeSampler`, `R153.1` startup guards (`gizmoReady`, TDZ order, popover in `.viewport-head`, `Objets / Kit`, `activeBrush='snakeHook'` & `selectBrush` fallback) |
| `tests/r152-sculpt-brushes.test.js` | 9 | 6 falloffs, mask weights, Taubin smooth, all 12 tools + aliases, `snakeHook`, configurable `maxExtent`, `strokeSampler`, sparse delta history, review regressions |
| `tests/r153-sculpt-topology.test.js` | 6 | CSR adjacency + caching, in-place buffer updates, `flipSculptEdges`, scale-invariant QEM-lite simplify, brush ring preview + buffer reuse, review regressions |
| `tests/excavation.test.js` | 2 | Sideways gallery cut with solid roof, rotated/translated strike orientation (GC-sensitive benchmark area for `4x3x4` digging) |

## 3. Known Pitfalls & Testing Conventions

- **Fake-DOM `style.cssText` pitfall:** Lightweight fake DOMs used in Node unit tests do not always implement `style.cssText` or `document.createElementNS`. Shared helpers (`editor-shell.js`, `entity-sculptor.js`) use explicit fallback checks so tests run cleanly without jsdom.
- **Immutable stamp arrays:** `sculpt-surface-paint.js` caches spatial bins in a `WeakMap` keyed by `zone.stamps` reference (`stampBins`, L6). Never mutate stamp arrays in place without updating count/reference semantics.
- **Untracked generated root files:** Local `npm.cmd run build` generates `Aqueduc_*.gorilla.json`, `Lune_*.gorilla.json`, and `Aqueduc_Lune_R*_essais.md` at the repo root, which `.github/workflows/build-bundles.yml` does **not** stage or commit.
- **Real-device VR checks:** Automated tests cover math, determinism, and DOM contracts; physical headset/controller feel (slap launch, wrist flip, grass density at 72/90 Hz on Quest 3) must still be checked manually via the `Aqueduc_Lune_R154_essais.md` checklist.
- **Current working tree note:** At verification time (`HEAD b2092d7`, Vault `v0.154.0`), root bundles (`game-lab-r39.js`, `gorilla-editor-r39.js`, `gorilla-model-editor-r39.js`, `index.html`, `editor.html`, `model-editor.html`) have local uncommitted modifications from build output. Do **not** overwrite or revert them blindly.
