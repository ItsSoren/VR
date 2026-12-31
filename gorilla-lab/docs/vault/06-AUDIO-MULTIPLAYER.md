# 06 — Audio Studio, Creature Runtime & Multiplayer

## 1. Audio DSP & Built-in Studio

### `gorilla-lab/audio-dsp.js` (373 lines)
Pure JS audio processing and WAV encoding pipeline:
- `audioEffectPresets` (L3)
- `downmixToMono` (L45), `resampleChannel` (L59), `trimSamples` (L88), `cutSamples` (L97), `reverseSamples` (L108)
- `applyFades` (L114), `applyLowHighFilter` (L130), `applySoftClip` (L159), `applyBitcrush` (L171), `applyDelayEcho` (L182), `applyCompressor` (L200), `normalizeSamples` (L221)
- `processAudioPipeline(channels, inputRate, options)` (L234) — end-to-end FX chain
- `estimateWavBytes` (L254), `encodeWavBuffer` (L260), `encodeWavDataUrl` (L311)
- `computeWaveformPeaks` (L319), `generateSynthTone` (L340)

### `gorilla-lab/audio-studio.js` (595 lines) & `gorilla-lab/editor-audio.js` (278 lines)
- `openAudioStudio({ initialName, initialDataUrl, initialFile, onSave })` (L55) — modal UI for mic recording, waveform trimming, FX presets, and compressed WAV export (also edits/deletes embedded animation sounds in-place, R142.1).
- `createAudioEditor({ container, scene, getMap, getPiece, getCenter, remember, save, render })` (L52) — map ambient/emitter audio placement editor.

## 2. Entity & Clip Audio (`gorilla-lab/larry-audio.js`, 150 lines)

| Export / Helper | Lines | Details |
| :--- | :--- | :--- |
| `larryClips` | L1 | Built-in fallback clip descriptors |
| `larryBuffer(context, clip)` | L7 | Synthesizes/decodes clip `AudioBuffer` |
| `createLarryAudio(audio)` | L28 | Runtime entity spatial audio controller |
| `sculptSlotForPose(pose, isMoving)` | L39 | **R144.3 fix:** maps `entityState` (`patrol=0`, `chase=1`, `search=2`, `caught=3`) cleanly to `sculptStates` clip slots (e.g. `chase=1` → `Poursuite=2`) |
| Multi-track `soundTracks` | L73–L86 | Reads `clipOpt?.soundTracks` (supports `mode`, `delay`, `rate`, `rateVariation`, `pitch`, **`pitchVariation` in cents** defaulting to `55`, `volume`, `volumeVariation`) and retriggers looped tracks cleanly on `onended` with fresh random variations |

## 3. Creature Runtime, Contacts, Reactions & Visuals

| File | Export / Line | Purpose |
| :--- | :--- | :--- |
| `gorilla-lab/creature-runtime.js` (505 lines) | `entityState` (L9) | `Object.freeze({ patrol: 0, chase: 1, search: 2, caught: 3 })` |
| `gorilla-lab/creature-runtime.js` | `createEntitySimulation(onCapture)` (L69) | Entity AI state machine, patrol, chase, capture & pose updates |
| `gorilla-lab/creature-runtime.js` | Broadphase cutoff (L415) | Scales player detection cutoff by **`12 * entityScale(e)`** |
| `gorilla-lab/creature-visuals.js` (310 lines) | `createEntityVisuals(scene)` (L118) | Spawns/updates entity rigs and applies uniform `entity.scale` in `make()` and preview `draw(animate=false)` |
| `gorilla-lab/sculpt-contacts.js` (58 lines) | `maxSculptContacts = 12` (L6), `normalizeSculptContacts` (L8), `createSculptContactQueries` (L22) | Bone-attached contact spheres/zones (scaled with `entity.scale`) |
| `gorilla-lab/sculpt-reactions.js` (59 lines) | `maxReactions = 8` (L5), `normalizeSculptReactions` (L12), `reactionDirection` (L37), `reactionInZone` (L43), `reactionEnd` (L51), `reactionSlotOptions` (L55) | Proximity/contact/enter/signal/use reaction triggers |
| `gorilla-lab/sculpt-motion.js` | `sculptStates` (L1), `sculptGroups` (L9), `maxSculptVariants = 24` (L10), `pickSculptVariant` (L23) | State/slot/variant clip organization |

## 4. Multiplayer Relay (`gorilla-lab/cloud-link.js`, 692 lines)

| Export | Lines | Purpose |
| :--- | :--- | :--- |
| `maxRoomPlayers = 6`, `optimalRoomPlayers = 4` | L5 | Room capacity & optimal sizing |
| `roomLatencyBudget(count)` | L6 | Latency budget helper (`(count - 1) * 50 ms`) |
| `publicRooms` | L9 | `['ARENE1', 'ARENE2', 'ARENE3']` |
| `maxRoomSourceLength = 4096`, `maxSyncedHinges = 512` | L12 | Relay payload caps |
| `roomCode` / `mapCode` | L17–L18 | Sanitized room/map codes |
| `encodePose` / `decodePose` | L23, L30 | Compact player pose packet codec |
| `createCloudClient({...})` | L40 | TurboWarp / WebSocket relay client with pose/peer/action/shot/map sync |
| `encodeObjectState` / `objectRemoval` | L372, L383 | Dynamic prop sync packets |
| `encodeAvatar` / `decodeAvatar` | L503, L539 | Syncs sculpted avatar appearance & poses (`encodeAvatarPose`/`decodeAvatarPose` in `character-rig.js` L309/L323) |
| `createObjectFeed({...})` | L648 | Throttled object delta feed (`fullInterval = 1600`, `repeatFor = 420`) |
