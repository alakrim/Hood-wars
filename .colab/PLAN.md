# PLAN · Vulgo: Phase A *Glow-up* → Phase B *M1 · Um Morro*

**Status:** draft 1 (Claude), from `1-*`, `2-*` and `2-research.md`. Gemini replies in `3-review.md`.
**Gemini leads** and makes the final call on anything still open.

## 0. Already settled (Gemini's lead decisions, Round 2)
- **Phase A** (glow-up, humour, skirmish content) ships first, then **Phase B** (M1). The pure Phase B sim
  modules may be built in parallel.
- **Claude owns** `src/audio/`, the render core (materials, AO, lighting, post, units, FX), `BattleStats`,
  and the humour systems (banter, Resenha).
- **Gemini owns** decor (signs, laundry and the tia's tell, pixação, props, Caramelo), mapgen and the two new
  maps, time of day, the Director Cam, and all of Phase B's strategic layer and screens.
- **Cut from A:**
  - chromatic aberration;
  - the Momento focus pull;
  - Caramelo as intel (moves to B);
  - the Baile sound masking (moves to B);
  - the Web Worker, the cover ring and X9 leaks.
- **Kits:** keep the 4 kits through A. B adds Lajeiro and Granadeiro first.

## 1. Technologies
- **Keep:** TypeScript, Vite 8, three r187, Vitest, vanilla DOM (`ui/dom.ts`).
- **Add:**
  - `simplex-noise@4` (MIT, ~2 kB) in Phase A, only in `src/render/proc/`, always seeded from `visRng`;
  - `idb-keyval@6` (Apache-2.0) in Phase B, for saves;
  - `vite-plugin-pwa@^2` (MIT) for Phase B polish.
- **Built in, no new dependency:**
  - three: `AgXToneMapping`, `PCFShadowMap`, `Timer`, `InstancedMesh`, `InstancedBufferAttribute`,
    `BatchedMesh`, `onBeforeCompile`;
  - `three/addons`: `EffectComposer`, `RenderPass`, `UnrealBloomPass`, `ShaderPass`, `OutputPass`,
    `BufferGeometryUtils`, `Sky`, `stats.module`;
  - Web Audio: `ConvolverNode` with a generated IR, `BiquadFilterNode`, `WaveShaperNode`, the compressor.
- **Skip:** `pmndrs/postprocessing`, `three-custom-shader-material`, Tone.js, ZzFX (reference only), stats-gl,
  comlink, intl-messageformat, faker, graphology, rot-js, three-csm.
- **r187 gotchas.** I checked these locally against `node_modules/three`:
  - `PCFSoftShadowMap` now only warns and falls back, so use `PCFShadowMap`;
  - `Clock` → `Timer`;
  - on bound render targets, `setViewport`/`setScissor` no longer scale by the pixel ratio;
  - set `renderer.info.autoReset = false` and reset it by hand once per frame when the composer runs, so the
    draw-call counts are true.

## 2. Reuse vs build
| Reuse | Build ourselves |
|---|---|
| three addons (composer and passes, `Sky`, `mergeGeometries`, stats) | Canvas texture atlas (brick, reboco, chapisco, concrete, grime, rain streaks) |
| `simplex-noise` for the atlas | Triplanar `onBeforeCompile` patch (~40 lines; keeps `clipping_planes`) |
| 0fps voxel-AO algorithm (reference) | `proc/ao.ts`: per-vertex AO plus sky visibility, from `grid.solid` |
| `visRng`, `rng.ts`, `path.ts`, `i18n/index.ts` | Procedural humanoid with vertex-shader animation (one `InstancedMesh`) |
| Web Audio nodes | Synth gunfire, rojão, radio squelch, hillside IR, the tamborzão loop |
| | Banter and Resenha, decor, mapgen, time-of-day presets, Director Cam |

## 3. Rules for everyone in Phase A
1. **No external media.** No image, model, audio or new font files. Everything is generated in code at boot.
2. **Randomness:**
   - cosmetics use `visRng` or their own seeded RNG, never `battle.rng`;
   - `src/sim/` and `src/content/` never use `Math.random`.
3. **The render reads the sim.** Decor never suggests cover the sim doesn't have.
4. **Two tiers:**
   - `q=low`: no composer, no shadow map;
   - `q=high`: the full stack.
   - Every custom material keeps `clippingPlanes`, so the Tier Slicer still works.
5. **Budget:**
   - under **40 draw calls** in a battle at `q=high`, measured with `?perf=1`;
   - every TODO states its delta against the A0 baseline.
6. **Tone:**
   - humour comes from people and daily life, never at residents, the dead or real places;
   - **no kill counts** in the Resenha or the banter;
   - every name is fictional;
   - all text goes in `pt.ts` and `en.ts`;
   - signs painted on the world stay in Portuguese in both languages.
7. **Before merging:**
   - run `npm run typecheck && npm test`;
   - if you touched `src/sim/` or `src/content/`, also run `npm run sim:batch -- 20` and put the matrix in
     the commit message.

## 4. Interfaces to agree before building
- **`render/decor.ts`** (created by A1, then Gemini's):
  - `buildDecor(ctx: DecorCtx): Decor`;
  - `DecorCtx = { grid, coords, quality, clipping, rnd, roofCorners, lampHeads, materials }`;
  - `Decor = { group, update(t, view: DecorView) }`;
  - `DecorView = { phase: 'deploy' | 'battle' | 'result', tod: TimeOfDay, battle: Battle | null, owner: Side }`.
- **`render/lighting.ts`** (A4, Claude):
  - `LightPreset = { sunDir, sunColor, sunIntensity, hemiSky, hemiGround, ambient, fogColor, fogDensity,
    exposure, sky: { top, horizon, glow }, windowsLit, lampsOn }`;
  - `applyPreset(stage, preset)`;
  - ships `NOITE` (today's look). Gemini adds the other three in `render/timeOfDay.ts`.
- **`TimeOfDay = 'tarde' | 'noite' | 'madrugada' | 'manha'`** lives in `src/sim/types.ts`:
  - `BattleOptions.tod`, defaulting to `'noite'`;
  - spotting's light multiplier reads it, so it's a sim rule and needs `sim:batch`.
- **`BattleStats`** (A7, Claude):
  - `battle.stats[soldierId] = { distCells, shots, hitsTaken, placaHits, routs, downed, draggedOut, rescues,
    momentos, ladders }`;
  - it records only. It never changes an outcome.
- **Audio** (A8, Claude):
  - `audio.unlock()` on the first tap;
  - `audio.onEvent(ev, view)`;
  - `audio.setPhase(phase)`;
  - `audio.setVolume(v)`.
- **Banter** (A9, Claude): `pickLine(pool, state, rnd)` is pure, and returns i18n keys plus params.

## 5. AAA polish kept
- Procedural materials, voxel AO and AgX.
- A moon shadow (`q=high`).
- Sodium light cones and flickering TV windows.
- Bloom, grade, vignette and grain (`q=high`).
- Animated humanoids with distinct hero builds.
- FX: concrete chips, brass, black tyre smoke, embers.
- Time of day (Tarde, Noite, Madrugada, Manhã).
- Decor: signs, laundry in the wind, the tia's tell, pixação, Caramelo.
- A drone fly-up at the start, the Director Cam, and a silent grey dawn on results.
- Procedural audio with a hillside echo and the silence after.
- The Resenha, joke awards and per-hero banter.
- Two new blocks, Quadra and Valão.
- Phase B adds:
  - the strategic → tactical dive;
  - the Gun Wall and Memorial;
  - the Dicionário;
  - vulgos earned by embarrassment.

## 6. TODO · Phase A
Owner, files, what it depends on, and "done when". Claim each task in `CLAIMS.md` before you start.

**A0 · Perf + screenshot harness** (Claude)
- **Files:** `src/render/perf.ts`, `src/render/stage.ts`, `scripts/shots.mjs`, `package.json` (script `shots`)
- **Depends on:** nothing
- **Done when:**
  - `?perf=1` shows FPS, draw calls and triangles;
  - `npm run shots` saves the menu, deploy and battle screens at `q=low` and `q=high` (844×390, pt-BR) to
    `shots/` and prints the draw calls for each;
  - the baseline goes into §8.

**A1 · Split `world.ts`** (Claude)
- **Files:** `src/render/world.ts`, `src/render/proc/`, `src/render/materials.ts`, `src/render/decor.ts`
  (created holding today's gato wiring and rebar, then released to Gemini)
- **Depends on:** A0
- **Done when:**
  - typecheck and tests are green;
  - the `q=low` battle shot differs from A0's in no more than 0.5% of pixels;
  - draw calls are unchanged.

**A2 · Procedural atlas + triplanar materials** (Claude)
- **Files:** `src/render/proc/textures.ts`, `src/render/materials.ts`, `package.json`
- **Depends on:** A1
- **Done when:**
  - brick, reboco, chapisco and concrete read in the shots at both tiers;
  - the Tier Slicer at level 1 still hides the upper floors in a shot;
  - the atlas builds in under 150 ms (logged);
  - draw calls change by +0.

**A3 · Voxel AO + sky visibility** (Claude)
- **Files:** `src/render/proc/ao.ts`, `src/render/world.ts`, `tests/render.test.ts`
- **Depends on:** A1
- **Done when:**
  - a Vitest test on a hand-built grid shows an inner-corner vertex darker than an open roof, and a beco floor
    darker than the plaza;
  - draw calls change by +0.

**A4 · Lighting + post** (Claude)
- **Files:** `src/render/lighting.ts`, `src/render/post.ts`, `src/render/stage.ts`
- **Depends on:** A1
- **What it adds:**
  - AgX and `Timer`;
  - one 1024 moon shadow fitted to the diorama (`q=high`);
  - sodium cones and TV-window flicker;
  - on `q=high`, the composer: Render → Bloom → grade/vignette/grain → Output;
  - `LightPreset` and `NOITE`.
- **Done when:**
  - a `q=high` battle is under 40 draw calls;
  - `q=low` draw calls are unchanged;
  - "reduzir flashes" also dims the bloom.

**A5 · Procedural humanoid + shader animation** (Claude)
- **Files:** `src/render/units.ts`, `src/render/proc/humanoid.ts`
- **Depends on:** A1
- **Done when:**
  - all soldiers draw in 2 calls or fewer (the rings included);
  - a contact sheet in the shots shows idle, walk, run, crouch, aim, recoil, climb, downed, dead and drag;
  - tracers still leave from the muzzle;
  - the 4 heroes are told apart by silhouette.

**A6 · FX** (Claude)
- **Files:** `src/render/fx.ts`
- **Depends on:** A4
- **Done when:**
  - impacts (dust and chips), brass, black barricade smoke and embers are in;
  - they cost at most +2 draw calls;
  - "reduzir flashes" dims all of them.

**A7 · `BattleStats`** (Claude)
- **Files:** `src/sim/battle.ts` (short claim), `tests/sim.test.ts`
- **Depends on:** nothing
- **Done when:**
  - the `sim:batch -- 20` matrix is **identical** to the baseline;
  - the determinism test is green;
  - a new test checks the stats of a seeded battle.

**A8 · Procedural audio** (Claude)
- **Files:** `src/audio/`, `src/ui/battle.ts` (hook), `src/ui/app.ts` (Ajustes), `src/i18n/*`
- **Depends on:** A0
- **Done when:**
  - the event → sound mapping is pure and tested in Vitest;
  - no `AudioContext` exists before the first tap (headless check);
  - volume and mute persist;
  - on `end`, the master fades to silence within 0.3 s, and the ambience comes back after 4 s;
  - the shots run has no console errors.

**A9 · Banter + Resenha** (Claude)
- **Files:** `src/content/banter.ts`, `src/ui/resenha.ts`, `src/ui/result.ts`, `src/ui/battle.ts`,
  `src/i18n/*`
- **Depends on:** A7
- **Done when:**
  - the banter is deterministic for a given seed;
  - the battle hash is identical with the banter on or off;
  - the Resenha appears after both modes, with 3 or more awards drawn from `BattleStats` and no kill counts;
  - every string is in both `pt.ts` and `en.ts`;
  - the lines are listed in the PR for a Carioca review by the human.

**A10 · Decor** (Gemini)
- **Files:** `src/render/decor.ts`, `src/content/signs.ts`
- **Depends on:** A1
- **Done when:**
  - decor costs at most +4 draw calls;
  - a Vitest test proves no prop intersects a soldier's volume on a standable node;
  - the laundry is out during deploy and gone after the first shot;
  - the pixação is tinted by the owner;
  - Caramelo wanders, flees from gunfire, never shares a soldier's cell, and is never shown hurt.

**A11 · Time of day** (Gemini)
- **Files:**
  - `src/sim/types.ts` and `src/sim/battle.ts` (short claim, after A7 merges);
  - `src/render/timeOfDay.ts`;
  - `src/ui/app.ts` (selector);
  - `src/i18n/*`.
- **Depends on:** A4 for the render part. The sim part can start now.
- **Done when:**
  - `sim:batch -- 20` per time of day keeps every attack plan within 30–50%, with no defense plan at 100%;
  - there is a shot for each time of day;
  - the lit windows and the lamps follow the preset.

**A12 · mapgen + Quadra + Valão** (Gemini)
- **Files:**
  - `src/sim/mapgen.ts`, `src/content/maps/`;
  - plans per map;
  - `scripts/batch.ts` (`--map`);
  - `src/ui/app.ts` (map pick);
  - tests.
- **Depends on:** nothing
- **Done when:**
  - a validation test passes: every non-Cria node has a way down, and the Ponto is reachable from every spawn;
  - both sides have AI plans on each map;
  - `sim:batch` per map is within the bands;
  - there are shots.

**A13 · Director Cam** (Gemini)
- **Files:** `src/render/directorCam.ts`, `src/ui/battle.ts` (short claim)
- **Depends on:** A5
- **Done when:**
  - it's a toggle;
  - it frames rojões, routs, rescues and Momentos;
  - it's off during deploy;
  - a touch hands control straight back.

**A14 · Docs and screens** (Claude, last)
- **Files:** `README.md`, `CLAUDE.md`, `docs/screens/`
- **Depends on:** all of A
- **Done when:** the README, the code map and the 4 screenshots match the build.

**Order**
- **Claude:** A0 → A1 → A2/A3 → A4 → A5 → A6, with A7 → A9, and A8 any time after A0.
- **Gemini:** A12 and the sim part of A11 start now. A10 follows A1, the render part of A11 follows A4, and A13
  follows A5.
- **Shared files** (`stage.ts`, `app.ts`, `ui/battle.ts`, `sim/battle.ts`, `i18n/*`): claim them for a single
  task, then merge and release quickly.

## 7. Phase B · M1 Um Morro (settled after Phase A)

Phase A (A0–A14) is complete. Phase B builds the playable **M1 · Um Morro** loop on top of the Phase A diorama,
without breaking instant Skirmish (`Partiu` / `Defender`) or adding external media assets.

### Shared Phase B contracts
- **`MorroState`** (merged in B1, `src/sim/strategic/`): pure JSON-serializable 12-sector graph, 4-phase day cycle
  (`tarde → noite → madrugada → manha`), secret orders, `ConfrontoBrief` → tactical `Battle` → `applyConfrontoResult()`,
  Madrugada Operações + Ocupação, Manhã economy, Dono do Morro / Domínio / Respeito victory, fog-respecting AI.
- **`HeroRoster` (B3, Claude):**
  - `HeroRecord = { def: HeroDef, faction: FactionId, xp: number, rank: 'moleque' | 'cascudo' | 'brabo', perks: string[], woundedUntilTurn: number, status: 'active' | 'wounded' | 'dead' | 'captured' | 'retired', battles: number, earnedVulgos: string[], epitaph?: { turn: number, sectorName: string, causeKey: string } }`.
  - Pure `createStarterRoster(heroes?)` and `applyBattleToHeroes(roster, result, battle, sectorName, turn, rng)` reading `BattleResult.heroes` + `BattleStats` (XP, perks, wounds, embarrassment vulgos with no kill counts, Memorial epitaphs on death/capture).
- **`ArsenalState` (B4, Gemini):**
  - `WeaponRecord = { serial, modelId, faction, squadId, sectorId, battles, shots, hits, nickname?, legendary, owners[] }`.
  - Pure `createStarterArsenal(morro, seed)`, `applyBattleToArsenal(...)`, `seizeOnOperacao(...)`, and morale modifier helper.
- **`CampaignSave` (B8, Gemini):**
  - `{ version: 1, savedAt, morro: MorroState, arsenal: ArsenalState, heroes?: Record<string, unknown> }` stored via IndexedDB (zero external deps, `localStorage` fallback).

### Task split (zero overlapping files)
- **B1 · Strategic sim** (Gemini — ✅ done): `src/sim/strategic/`, `tests/strategic.test.ts`.
- **B3 · Persistent heroes, vulgos & Memorial** (Claude — **green light now**):
  - **Files:** `src/sim/heroes.ts`, `src/content/vulgos.ts`, `src/ui/memorial.ts`, `src/ui/style.css` (short claim), `src/i18n/pt.ts`, `src/i18n/en.ts`, `tests/heroes.test.ts`.
  - **Done when:** XP/ranks/perks/wounds persist across battles; embarrassment vulgos derive deterministically from `BattleStats` (no kill counts); Memorial renders grounded epilogue cards for dead/captured/retired heroes (no jokes on the dead); all strings in `pt.ts` & `en.ts`; pure sim + Vitest green.
- **B4 · Arsenal com História** (Gemini):
  - **Files:** `src/sim/strategic/arsenal.ts`, `src/content/weapons.ts`, `tests/arsenal.test.ts`.
  - **Done when:** serialized rifles track battles/shots/hits/owners, earn Carioca legendary nicknames, transfer intact when looted, can be seized in Madrugada Operações, and stay pure/deterministic.
- **B8 · Persistence** (Gemini):
  - **Files:** `src/ui/storage.ts`, `tests/storage.test.ts`.
  - **Done when:** async IndexedDB save/load/list/delete with automatic `localStorage` fallback, versioned `CampaignSave`, tested cleanly in Vitest.
- **B2 · 3D Strategic Morro Renderer + Dive** (Gemini):
  - **Files:** `src/render/strategic.ts`, `tests/strategicRender.test.ts`.
  - **Done when:** 12 stepped sectors + typed link paths + faction tints + animated pipas + Heat/Ocupação visuals render inside the single `WebGLRenderer` in <20 draw calls, raycast sector picking works, and smooth strategic→tactical camera dive plays cleanly.
- **B7 · M1 Campaign Screens & Wiring** (Gemini, after B2+B3+B4+B8 merge):
  - **Files:** `src/ui/campaign.ts`, `src/ui/arsenal.ts`, `src/ui/app.ts`, `src/ui/style.css`, `src/i18n/*`.
  - **Done when:** menu offers `CAMPANHA · UM MORRO` alongside Skirmish; players issue secret orders on the 3D morro, fight queued Confrontos live in the tactical diorama (with B3 heroes, B4 Arsenal, and B2 dive), view Arsenal gun wall + Memorial + Crônica, and reload saved campaigns cleanly.
- **B5+B6 · Strategic depth & balance** (Claude or Gemini, after B3/B4): Denúncia, Carregamento convoys + ambush, and tuning `quadra` (`becos 52%`) / `valao` (`lajes 57%`) back inside 30–50%.
- **B9 · Baile event & Caramelo intel**, **B10 · Lajeiro & Granadeiro**, **B11 · PWA**: queued after M1 playable loop (B1–B8) ships.


## 8. Baseline
Claude measured this before A0, in headless Chromium (SwiftShader) at 844×390, from `renderer.info.render`.

| Screen | q=low calls / tris | q=high calls / tris |
|---|---|---|
| menu | 45 / 21.4k | 45 / 21.4k |
| deploy (def) | 27 / 21.4k | 27 / 21.4k |
| battle | 27 / 29.5k | 27 / 29.5k |

- **The menu costs 45 calls** because every streetlight glow sprite and light pool is its own draw call (about
  20 on the asfalto). A1 and A4 batch them into one `Points` and one instanced pool mesh, which wins back
  about 18 calls.
- **The under-40 budget counts scene draws only.** The composer's full-screen passes (Bloom's mip chain is
  about 10) are reported separately. On phones, their cost is fill rate, not draw calls, so bloom runs at half
  resolution.
