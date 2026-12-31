# 02 — VR Locomotion, Hand Contacts & Thin-Terrain Physics

## 1. Gorilla Locomotion (`gorilla-lab/locomotion.js`, 546 lines)

| Symbol | Lines | Purpose |
| :--- | :--- | :--- |
| `FAST_SLAP_SECONDS = .0115` | L19 | Minimum push duration for fast 1–2 frame hard slaps so they are never dropped |
| `TRACKING_GAP_SECONDS = .12` | L22 | Max tolerated controller tracking gap before clearing anchor state |
| `STICK_DISTANCE = .040` | L23 | Anchor stick threshold for resting/climbing hands |
| `UNSTICK_DISTANCE = .55` | L24 | Overstretch tangential limit before forcibly releasing an anchor |
| `updateUnderSurfaceCrouch(...)` | L30 | Smoothly adjusts crouch offset under low ceilings |
| `class GorillaLocomotion` | L37 | Core two-hand VR locomotion solver |

Key R116–R147 mechanisms inside `GorillaLocomotion`:
- **`reachAssist` tracking** (L51, L85, L146, L173–L190, L216, L271, L328, L341–L342, L393):
  - Extends virtual palm downward based on arm length/stature (`lowered * (.02 + (settings.arms ?? 5) * .016) + statureReach`).
  - Tracks `previousReachAssist` and `contactReachAssistBase` so `reachAssistDelta` is **subtracted** from `pushDelta.y` (L277) and `intent.y` (L342), preventing artificial upward bounce or feedback loops (R147.3).
- **Resting stability & `idleWallDrift`** (L297–L298):
  - Low-speed hand drift on walls uses `const idleWallDrift = pushSpeed < .12 ? wall * .15 : 0;`, blended into `slideFactor` so resting hands settle gently without phantom launches (R147.6).
- **`horizontalFloorStroke`** (L504–L513):
  - Detects natural diagonal Gorilla Tag floor strides (`!hasWallContact`) so forward horizontal pushes launch cleanly instead of being swallowed by vertical breakaway gating (R147.4).

## 2. Physics & Thin Heightfield Collisions (`gorilla-lab/physics.js`, 1171 lines)

| Export / Helper | Lines | Purpose |
| :--- | :--- | :--- |
| `penetration(position, radius, box, normal, allowUnderside)` | L25 | Dispatches heightfields directly to `heightContact` (L26) |
| `solve(position, radius, boxes, velocity, bounce, drag, dt, support)` | L54 | Iterative sphere-vs-box/heightfield solver with `dt`-independent exponential damping |
| `handContact(from, to, radius, boxes, out, hitNormal)` | L188 | Swept sphere anti-tunneling contact for hands & head |
| `colliderFor(geometry, sphereRadius)` | L265 | Builds convex hull / edge set with signed-zero-safe `edgeKey` (L296) |
| `boxCollider(half)` | L401 | Compact box collider (3 normals, 3 edges — no coplanar face diagonals) |
| `palmContact(from, to, rotation, boxes, out, hitNormal, shape, previousRotation)` | L599 | Swept palm hull contact; adaptive stride (L607) & one-sided `allowUnderside` rule for `thickness: 0` heightfields (L672) |
| `placeObject` / `moveKinematic` | L699 / L728 | Rigid placement and swept kinematic body movement |
| `solveObjects(...)` | L974 | Multi-body solver with connected-sweep cluster substepping (L1054–L1055) and `objectPhysicsStats` (L948) |
| `heightContact(...)` | L1096 | Heightfield collision (clamped edge queries, single-sided upward for `thickness: 0`) |

- Floor normal evaluation uses `floorNormal(field, x, z, outNormal)` (referenced at L349, L593).
- When `field.thickness === 0`, heightfields act as single-sided upward planes with zero extra underside triangles (R146); `allowUnderside` only permits recovery when moving upward beneath the surface within the sweep guard.

## 3. Runtime Coupling in `gorilla-lab/main.js`

| Area | Lines | Behavior |
| :--- | :--- | :--- |
| `proxyDrag` / `solveDrag` | L2270–L2277 | On VR Gorilla takeoff (`inVR && settings.vrTravel === 1`), zeros `solveDrag` when `launching` so foot proxy drag does not kill horizontal launch velocity (R147.5) |
| `reachPad` visual hand clamp | L2355–L2376 | Computes `reachPad = Math.max(.65, (state?.reachAssist || 0) + .40)` and clamps visual hand position against surface top (`top - Math.max(reachPad, (field.thickness||0)+.1)`) so hands stay on the surface during reach assist |
| Head & body placement | L2088, L2233–L2255, L2389 | Sweeps head with `sweepHeadSlide`, updates `avatarHead` decoupled from pitch spikes |

## 4. Regression Invariants Enforced by Tests

- **`tests/r116-locomotion.test.js` (5 tests):** Fast 1–2 frame hard slaps never dropped; proportional medium hop; resting wall slide / zero phantom jump; water swim vs solid grab/rim launch; two-hand climbing.
- **`tests/r117-gtag-hitboxes.test.js` (6 tests):** Anti-tunneling at 45/72/120 Hz; flush-seam no-snagging; 90°/60° corner iterative slide; `dt`-independent damping; rotated palm hull & L/R symmetry; `tryPlayerStep`.
- **`tests/r117-gtag-framerate.test.js` (5 tests):** Exact Verlet jump arcs (30–120 Hz); frame-rate-invariant slaps/pushes, ice glide, wall climbs, and pinch climbs; `maxStep` scaling with `dt`.
- **`tests/r118-body-head.test.js` (4 tests):** Auto-calibration (1.15–1.95 m); outlier/jump rejection; proportional reach/body proxies; drift-free head tracking under low ceilings.
- **`tests/r118-wall-hands.test.js` (4 tests):** 180° wrist flips with zero phantom drift; vertical wall-run breakaway; alternating wall-to-wall jumps; frame-rate-independent arm swing.
- **`tests/r146-thin-terrain-collision.test.js` (8 tests):** Single-sided `thickness: 0` heightfield upward contact, zero extra triangles, clamped heightfield edge queries.
- **`tests/r147-vr-locomotion-fix.test.js` (6 tests):** No `reachAssistDelta` bounce leak; diagonal Gorilla floor strides launch forward at 72/90/120 Hz; VR takeoff preserves horizontal velocity (no `proxyDrag` kill); resting stability calms idle wall drift.
