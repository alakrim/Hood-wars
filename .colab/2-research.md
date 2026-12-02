# Round 2 — Shortcut Research (Hydrogen, verified by Neon)

Researched shortcuts for both Round 1 plans under Vulgo's hard rules: **zero external media assets**, pure deterministic TypeScript in `src/sim/` and `src/content/`, mobile-first `<40` draw calls, on `three@0.187.0` + `vite@8.4.0`.

## Recommended Dependency Delta

Almost everything needed is **already built into `three@0.187.0`, Web APIs, or existing `src/`**. Only 2–3 tiny packages clear the bar:

- **USE (runtime):**
  - **`simplex-noise`** (~2 kB min+gz, MIT) — procedural Canvas2D brick/reboco/chapisco/grime atlas at boot. Keep strictly in `src/render/proc/` (`src/sim/` stays zero-dep).
  - **`idb-keyval`** (~295–573 B brotli, Apache-2.0) — async IndexedDB persistence for M1 campaigns, Arsenal history, and Memorial (avoids `localStorage` 5 MB sync cap).
- **USE (build-time, M1 polish):**
  - **`vite-plugin-pwa@^2.0.0`** (MIT) — offline-capable mobile PWA (`v2.0.0` supports Vite 8.4; schedule in Phase B polish).
- **BUILT-IN (0 new deps):** `three@0.187.0` (`AgXToneMapping`, `PCFShadowMap`, `PMREMGenerator`, `BatchedMesh`, `InstancedMesh` + `InstancedBufferAttribute`, `Timer`, raw `onBeforeCompile`) & `three/addons/*` (`BufferGeometryUtils`, `EffectComposer`, `RenderPass`, `UnrealBloomPass`, `ShaderPass`, `OutputPass`, `RoomEnvironment`, `Sky`, `stats.module.js`) + native Web Audio API (`ConvolverNode` + procedural IR, `BiquadFilterNode`, `WaveShaperNode`, `DynamicsCompressorNode`, `StereoPannerNode`) + existing `src/sim/rng.ts`, `src/sim/path.ts`, `src/i18n/index.ts`.

## Critical `three@0.187.0` & `vite@8.4.0` Gotchas

1. **`PCFSoftShadowMap` was removed in r186** (`PCFShadowMap` is soft since r182) — use `THREE.PCFShadowMap` for the high-tier moon shadow map.
2. **`cube_uv_reflection_fragment` / `CubeUVReflectionMapping` were removed in r187** — verify `onBeforeCompile` chunks directly against r187 (also why `three-custom-shader-material` is unsafe).
3. **`setViewport()` / `setScissor()` no longer multiply by pixel ratio on bound render targets (r187)** — watch custom post passes.
4. **`THREE.Clock` deprecated in r183** in favour of `THREE.Timer` (`stage.ts` currently uses `Clock`).
5. **`renderer.info.autoReset = false`** + manual `renderer.info.reset()` per frame is required with `EffectComposer` to measure true `<40` draw calls.
6. **Vite 8.4 uses Rolldown + Oxc:** `vite-plugin-pwa` needs `>=1.3.0` (`^2.0.0` recommended).

---

## Detailed Findings

### 1. Procedural Materials, Shaders & Noise
- **`three@0.187.0` core + `three/addons/*`** — [threejs.org](https://threejs.org/docs/) | **MIT** | **BUILT-IN**
  - *Saves:* Full Phase A/B stack with 0 extra deps: `onBeforeCompile` triplanar atlas (preserving `#include <clipping_planes_fragment>` for Tier Slicer), `AgXToneMapping`, `PMREMGenerator` + `RoomEnvironment`, `Sky` for 4-phase day cycle, `BufferGeometryUtils.mergeGeometries`, high-tier `EffectComposer` (`RenderPass → UnrealBloomPass → 1 combined grade/vignette/grain ShaderPass → OutputPass`; low tier skips composer).
  - *Risk:* Low; always synced with r187. Watch `setViewport` change and keep post passes minimal on mobile.
- **`simplex-noise` (`jwagner/simplex-noise.js`)** — [github.com/jwagner/simplex-noise.js](https://github.com/jwagner/simplex-noise.js) | **MIT** | **USE**
  - *Saves:* ~2 kB tree-shakeable 2D/3D simplex noise for realistic brick/reboco/chapisco/rain-streak Canvas2D atlas without writing/debugging noise math.
  - *Risk:* Very low. Uses zero trig; pass `visRng(seed)` (never default `Math.random`). Keep out of `src/sim/`.
- **`stegu/webgl-noise`** — [github.com/stegu/webgl-noise](https://github.com/stegu/webgl-noise) | **MIT** | **REFERENCE-ONLY**
  - *Saves:* ~35 LOC GLSL snippets if lightweight vertex-stage wind gusts or grain breakup are needed.
  - *Risk:* Low; avoid heavy per-fragment noise on mobile GPUs (bake noise into the boot atlas instead).
- **`three-custom-shader-material`** (`v6.4.0`) — [github.com/farazzshaikh/THREE-CustomShaderMaterial](https://github.com/farazzshaikh/THREE-CustomShaderMaterial) | **MIT** | **SKIP**
  - *Risk:* High. Stale (>1 yr since Oct 2025) and patches Three.js chunks via regex — brittle against r187 chunk removals. Raw `onBeforeCompile` covers our ~3 materials in ~40 LOC safely.
- **`postprocessing` (`pmndrs/postprocessing`)** (`v6.39.6`) — [github.com/pmndrs/postprocessing](https://github.com/pmndrs/postprocessing) | **Zlib/MIT** | **SKIP**
  - *Risk:* Medium. Large package (319 kB min / 110 kB gz full) + strict `< 0.188.0` peer cap; unnecessary when our single combined `ShaderPass` + built-in `UnrealBloomPass` handles high tier. (Revisit only if phone profiling flags `UnrealBloomPass` cost.)

### 2. Voxel AO, Kitbash & Instanced Characters
- **0fps / Mikola Lysenko Voxel AO + quad-diagonal flip** — [0fps.net/2013/07/03/ambient-occlusion-for-minecraft-like-worlds/](https://0fps.net/2013/07/03/ambient-occlusion-for-minecraft-like-worlds/) | **Algorithm** | **REFERENCE-ONLY**
  - *Saves:* ~30 LOC in `src/render/proc/ao.ts` for crevice AO + darkened beco sky visibility. Zero extra draw calls or GPU passes; works on both `q=low` and `q=high`.
  - *Risk:* None; handle half-heights/stairs via `grid.solid` and include the quad diagonal flip.
- **`THREE.InstancedMesh` + `InstancedBufferAttribute` + `mergeGeometries`** — [threejs.org/docs/pages/InstancedMesh.html](https://threejs.org/docs/pages/InstancedMesh.html) | **MIT** | **BUILT-IN**
  - *Saves:* 1-draw-call articulated procedural humanoids (per-vertex `aPartId`/`aPivot`, per-instance `aState`/`aPhase`/`aClothColor`/`aBuild`) without external meshes, `SkinnedMesh` overhead, or VAT bake pipelines.
  - *Risk:* Low; keep `frustumCulled = false` and rotate vertex normals alongside positions.
- **`THREE.BatchedMesh`** — [threejs.org/docs/pages/BatchedMesh.html](https://threejs.org/docs/pages/BatchedMesh.html) | **MIT** | **BUILT-IN**
  - *Saves:* Renders 10+ heterogeneous procedural prop geometries (AC units, parabólicas, chairs, grilles, tyres, scars, barricades) in **1 draw call** with per-instance visibility toggling (e.g. tia pulling laundry, shot-out lights).
  - *Risk:* Low–Medium; pre-size vertex/index/instance budgets and share one palette/vertex-color material. Use `mergeGeometries` for purely static props.

### 3. Procedural Web Audio (Zero Files)
- **Native Web Audio API + Algorithmic `ConvolverNode` Hillside IR** — [MDN Web Audio API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API) | **W3C Standard** | **BUILT-IN**
  - *Saves:* Zero-byte realistic documentary audio: layered gunfire (noise crack + sub thump + `WaveShaperNode`) through a ~25-LOC generated stereo valley-echo IR, rojão whistle/bang, bandpass PTT radio squelch, muffled lookahead-scheduled distant *tamborzão*, `DynamicsCompressorNode`, and clean post-battle silence.
  - *Risk:* Low; unlock `AudioContext` on first user pointer/touch gesture (iOS Safari), cap polyphony (~16 voices), and stay strictly read-only on `BattleEvent`.
- **`ZzFX` (`v1.4.0`)** — [github.com/KilledByAPixel/ZzFX](https://github.com/KilledByAPixel/ZzFX) | **MIT** | **REFERENCE-ONLY**
  - *Saves:* Fast prototyping for tiny UI/radio chirps.
  - *Risk:* Medium — chiptune/arcade timbre clashes with realistic gunfire, and npm import eagerly creates `AudioContext` (breaks gesture-unlock & headless contexts).
- **`Tone.js` (`v15.5.61`)** — [github.com/Tonejs/Tone.js](https://github.com/Tonejs/Tone.js) | **MIT** | **SKIP**
  - *Risk:* High mobile bundle bloat + eager `AudioContext` for a single muffled rhythm loop + SFX we can build cleanly in ~200 LOC.

### 4. Persistence, Telemetry, PWA & Workers
- **`idb-keyval` (`v6.3.0`)** — [github.com/jakearchibald/idb-keyval](https://github.com/jakearchibald/idb-keyval) | **Apache-2.0** | **USE**
  - *Saves:* 295–573 B brotli async IndexedDB wrapper for M1 saves/Arsenal/Memorial; keep tiny prefs in `localStorage`.
  - *Risk:* Very low; wrap in `try/catch` for restricted webviews/iOS private mode. Keep out of `src/sim/`.
- **`three/addons/libs/stats.module.js` + `renderer.info`** — [github.com/mrdoob/stats.js](https://github.com/mrdoob/stats.js) | **MIT** | **BUILT-IN**
  - *Saves:* Lazy `?perf=1` overlay (0 B in normal play) to verify FPS and `<40` draw calls on phones.
- **`stats-gl` (`v4.2.3`)** — [github.com/RenaudRohlinger/stats-gl](https://github.com/RenaudRohlinger/stats-gl) | **MIT** | **SKIP**
  - *Risk:* 35.8 kB min and WebGL2 GPU timer extension is unsupported on iOS Safari.
- **`vite-plugin-pwa` (`^2.0.0`)** — [github.com/vite-pwa/vite-plugin-pwa](https://github.com/vite-pwa/vite-plugin-pwa) | **MIT** | **USE (Phase B polish)**
  - *Saves:* Installable offline mobile PWA in ~15 lines of `vite.config.ts`.
  - *Risk:* Medium — pin `^2.0.0` for Vite 8.4 compatibility and verify clean `vite build`.
- **`comlink`** — [github.com/googlechromelabs/comlink](https://github.com/googlechromelabs/comlink) | **Apache-2.0** | **SKIP** (Web Worker deferred; raw Vite `?worker` suffices if ever needed).

### 5. Mapgen, Graphs, Names & i18n
- **`intl-messageformat`** (`BSD-3-Clause`, ~80 kB raw) — **SKIP**: existing 49-LOC `src/i18n/index.ts` already handles `[m|f]` Carioca gender cleanly; add ~5 lines for plurals if needed.
- **IBGE Nomes API** ([servicodados.ibge.gov.br/api/docs/nomes](https://servicodados.ibge.gov.br/api/docs/nomes?versao=2), BR Open Data) — **REFERENCE-ONLY** offline check; **`@faker-js/faker`** (`MIT`, ~4–5 MB full) & **IBGE CSV dumps** — **SKIP**: curate a ~2 kB deterministic fictional `src/content/names.ts` with Carioca names + *vulgos*.
- **`graphology`** (`MIT`) & **`rot-js`** (`BSD-3-Clause`) — **SKIP**: 12-sector graph needs ~30 LOC pure TS; `src/sim/path.ts` + `rng.ts` already cover deterministic A*/PRNG; `rot-js` only builds flat 2D dungeons, not vertical terraced *lajes*.

## Verdict Matrix

| Candidate | Licence | Size | Verdict |
|---|---|---|---|
| `three@0.187.0` core + `three/addons/*` | MIT | 0 B extra | **BUILT-IN** |
| `simplex-noise` (`v4.x`) | MIT | ~2 kB min+gz | **USE** (`render/proc/` only) |
| `idb-keyval` (`v6.3.0`) | Apache-2.0 | ~0.5 kB br | **USE** (Phase B saves) |
| `vite-plugin-pwa` (`^2.0.0`) | MIT | Build-time | **USE** (Phase B polish) |
| Native Web Audio + procedural `ConvolverNode` IR | W3C Std | 0 B | **BUILT-IN** |
| `THREE.BatchedMesh` / `InstancedBufferAttribute` | MIT | 0 B extra | **BUILT-IN** |
| `three/addons/libs/stats.module.js` + `renderer.info` | MIT | 0 B (`?perf=1`) | **BUILT-IN** |
| 0fps Voxel AO / `stegu/webgl-noise` / `ZzFX` / IBGE API | Algo/MIT/Open | 0 B dep | **REFERENCE-ONLY** |
| `three-csm`, `pmndrs/postprocessing`, `Tone.js`, `stats-gl`, `comlink`, `intl-messageformat`, `faker`, `graphology`, `rot-js` | Various | Bloated/stale | **SKIP** |
