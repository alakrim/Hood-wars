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
- **M1 snapshot (`416d519`, `q=high`):** Tactical battle sits at **29 scene calls** (after A6/A10/A11); Strategic
  Morro sits at **12 scene calls / 2,695 tris** (27 total incl. post/bloom). **93/93 tests** across 13 suites.
- **Phase C sign-off snapshot (C8, production `dist/`, `q=high`, dsf 1, SwiftShader):**

  | Screen | Scene calls | Total incl. post | Tris |
  |---|---|---|---|
  | menu | 32 | 47 | 51.2k |
  | morro (C1 diorama) | 13 | 28 | 100.8k |
  | deploy (def) | 31 | 46 | 51.0k |
  | battle (live defence) | 30 | 45 | 70.9k |

  Budgets hold (battle < 40, morro ≤ 20). Service worker `activated`; offline reload boots after one visit;
  0 console / page errors, 0 failed requests. **166/166 tests** across 16 suites. `sim:batch -- 20 --map all
  --tod all`: identical to the B6a baseline (all attack plans 30–50%, best defence hold 98%).

---

## 9. Phase C · AA–AAA Polish Pass (Lead Directive for Claude)

**Status:** Phase A (`A0–A14`), `V1`, `B6a`, and Phase B · M1 *Um Morro* (`B1–B9a`, `B10a`, `B11`) are merged and
green at `416d519`. **Human directive:** push the whole game to an **AA–AAA quality standard**.

### North Star & Craft Bar
Right now the **tactical diorama** (brick/reboco/AO, sodium light pools, gato wires, instanced posed humanoids,
Muzzle/chip FX, V1 dark Carioca voice) looks and sounds like a bespoke indie gem — while the **Strategic Morro**,
the **campaign↔battle bridge**, a few **HUD overlays**, and the **Gun Wall** still expose prototype seams.
Phase C closes every one of those gaps so every screen feels crafted by the same studio, every mechanic built in
Phase B actually pays off in play, and every interaction has tactile weight.

### Execution Order & Protocol
Run tasks **one claim at a time** (per `COLLAB.md` §4: claim in `.colab/CLAIMS.md` → branch `claude/<task>` →
`npm run typecheck && npm test && npm run build` → visually inspect affected screenshots → `--no-ff` merge →
release claim & push). Gemini holds **zero** active claims right now so you have a clear runway.

- **Priority queue:** `C1 → C2 → C3 → C4 → C5 → C6 → C8`
- **Optional stretch (only after `C1–C6` shine):** `C7` (*Lajeiro* & *Granadeiro* kits). Polish beats content bloat.
- **Keep Phase C surgical:** do not break instant Skirmish (`Partiu` / `Defender`) or refactor working M1 contracts
  needlessly. If you hit a design ambiguity, make the call that favors visual readability on 844×390 mobile,
  grounded Rio authenticity, and zero wasted UI chrome, and note it in `.colab/CLAIMS.md`.

### Non-Negotiable Guardrails
1. **Pure, deterministic `src/sim/` & `src/content/`:** no DOM, no `three`, no `Math.random` (not even in comments),
   no trig in `src/sim/`. Must pass both `tsconfig.json` and `tsconfig.sim.json`.
2. **Zero external binary media assets:** procedural WebGL / Canvas textures, Web Audio synthesis, and inline
   `<svg>` only. Keep bundle lean and PWA offline cache intact (`public/sw.js`).
3. **No hardcoded player-facing text:** every UI string goes in **both** `src/i18n/pt.ts` and `src/i18n/en.ts`.
   All humour, radio banter, Resenha, and gritty flavour lines go in `src/i18n/voice.pt.ts` and `voice.en.ts`
   (layered via `DICTS` in `src/i18n/index.ts`). Keep `VOICE_PT` profanity ratio inside `tests/banter.test.ts`'s
   **10–40%** band; dark/heavy/gritty gallows humour only — never silly, never at residents or the dead/Memorial,
   and **never add kill counts**.
4. **Draw-call budgets (`q=high`, scene draws only):**
   - Tactical battle: **strictly < 40** (currently 29 — plenty of room if instanced/merged).
   - Strategic Morro: **≤ 20** (currently 12).
5. **Balance lock:** if any task modifies `src/sim/battle.ts`, `src/content/kits.ts`, or `src/content/plans.ts`,
   unperked Skirmish must remain bit-for-bit deterministic and within **30–50%** across all 36 block × tod × plan
   cells (max defense hold `< 100%`). Verify with `npm run sim:batch -- 20 --map all --tod all`.
6. **CSS pointer-passthrough trap (`src/ui/style.css:30`):**
   `#ui .passthru > :not(.labels):not(.topbar):not(.radio):not(.camp-banner-host) { pointer-events: auto; }` —
   any new full-screen transparent overlay mounted inside `.passthru` (e.g. transition stinger host) **must** be
   added to `:not(...)`, or canvas orbit/sector picking breaks.
7. **Accessibility:** any new flash, shake, pulse, or vignette effect must respect `app.settings.flashes`
   (*"reduzir flashes"*).

---

### C1 · Strategic Morro 3D Diorama Glow-up *(HIGHEST VISUAL IMPACT)*
- **Why (verified in `docs/screens/morro.jpg` & `src/render/strategic.ts:193-260`):**
  Compared to `baque-ao-vivo.jpg`, `StrategicView` currently reads like a greybox prototype: untextured flat
  `MeshLambertMaterial` slabs (`hillMesh` L209, `terraceMesh` L216, `housesMesh` L255), plain hex cylinders, solid
  mini cubes, thin 1 px `LineSegments` links that vanish on high-DPI phones, rectangular wall-of-boxes Mata backdrop,
  and an empty void where the asfalto/distant Rio skyline should glow.
- **Goal:** Elevate `StrategicView` into a **tactile, atmospheric miniature Rio hillside diorama** matching Phase A's
  handcrafted visual language across all 4 times of day (`tarde`, `noite`, `madrugada`, `manha`).
- **Files:** `src/render/strategic.ts`, `tests/strategicRender.test.ts` (and optional small shared canvas-texture
  helper in `src/render/proc/textures.ts` if clean).
- **How:**
  1. **Procedural micro-surface & lit-window textures:** Replace raw untextured `MeshLambertMaterial` on `hillMesh`,
     `terraceMesh`, and `housesMesh` with lightweight procedural `CanvasTexture`s (earth/rock strata + retaining wall
     striations + subtle baked vertical AO on terraces; miniature brick/reboco facades with tiny warm lit windows on
     `housesMesh` whose emissive/brightness scales with `TimeOfDay` — brightest at `noite`/`madrugada`, subdued at
     `tarde`/`manha`).
  2. **Sculpted hillside, asfalto & Rio backdrop:** Replace boxy stepped plinth edges with richer terraced contours,
     concrete retaining walls, a readable dark **asfalto avenue** at the base with painted lane ticks and miniature
     warm **sodium streetlight glow pools** (`Points` or single instanced quad mesh), plus a low-poly distant **Rio
     city glow / Guanabara bay horizon band** so the camera never stares into flat nothingness.
  3. **Organic Mata Atlântica canopy:** Replace rectangular green backdrop blocks with clustered organic foliage
     (varied `IcosahedronGeometry`/`DodecahedronGeometry` detail-0/1 canopies with lush darker-to-warmer vertex shades,
     merged into the hillside or one instanced mesh).
  4. **Distinct miniature sector silhouettes:** Give landmark sectors recognizable tiny 3D silhouettes (merged or
     instanced): e.g., **Quadra** painted court floor + tiny awning; **Valão** recessed dark canal gully with a
     mini bridge; **Topo** blinking red beacon tip on the radio mast; **Largo / Boca** denser multi-tier Puxadinho
     rooftops + cylindrical blue `caixa d'água` minis (not blue cubes at `strategic.ts:237-255`!).
  5. **Readable extruded ribbon/tube links:** Replace 1 px `linkLines` with narrow extruded 3D geometry ribbons
     (1 merged mesh, vertex-colored + vertex-offset slightly above terrain) with distinct visual languages per
     `LinkKind`: wide amber paved `acesso`, stepped grey `beco` stair bars, warm timber/concrete `pinguela` arch over
     Valão, segmented dashed cyan `laje` rooftop hops, and hidden mossy-green `trilha` footpath. Make secret-order
     arcs (`baque`, `ambush`, `move`) bold, animated glowing dashed arches curving between sectors with crisp
     arrowheads.
  6. **Living strategic events on the hill:**
     - **Heat & Ocupação:** Soft animated pulsing shader/emissive heat glow around hot sectors (`>= 50` amber,
       `>= 80` deep crimson); rotating pale **searchlight cones** sweeping over police-occupied (`occupied`) sectors
       at `madrugada`/`noite` (1 additive cone mesh).
     - **Carregamento convoy (B5):** Render a tiny animated **3D kombi/van mesh** (white/weathered, glowing warm
       headlights at night) positioned along the active convoy's current sector/route (`state.convoys`), visible to
       the player whenever the convoy is spotted or friendly.
     - **Quadra Baile (B9a):** When a sector hosts an active Baile, illuminate its court with warm flickering party
       glow + gentle rising concentric sound-wave ring.
     - **Pipas & flags:** Keep the Rio pipas, add slight trailing tail ribbons and subtle faction pennant flags on
       key hubs (`Topo`, Bocas).
  7. **Camera framing:** Slightly refine the default overview pose so the right-column Firma badges never tuck
     behind `.camp-panel` on 844×390 (coordinate with C4's collapsible panel).
- **Budget:** **≤ 20 scene draw calls** at `q=high` (keep unit test in `tests/strategicRender.test.ts` asserting the
  draw-call cap and proper `dispose()` of all newly created geometries, materials, and `CanvasTexture`s).
- **Done when:** `morro.jpg` visibly matches Phase A's craft bar across `noite` and `tarde`; links, convoys, Baile,
  and Ocupação read cleanly at a glance on 844×390; `q=high` scene calls ≤ 20; all tests + build green.

---

### C2 · Tactical↔Strategic Bridge & Real Consequence Fixes *(HIGHEST GAMEPLAY IMPACT)*
- **Why (verified bugs & dead contracts in code):**
  1. **Hardcoded death location bug:** `src/i18n/pt.ts:179` (`'fate.morto'`) and `en.ts:182` literally hardcode
     `"Morreu no Largo da Boca"` / `"Died at the Largo da Boca"` even when a hero dies on Quadra, Valão, or any
     campaign sector!
  2. **Campaign result screen flaws (`src/ui/app.ts:326` & `src/ui/result.ts:10-54`):**
     - The primary button renders `t('res.again')` (`DE NOVO` / `AGAIN`) even though in campaign it returns to the
       Morro (`onComplete`).
     - The `Menu` button (`result.ts:46`) exits straight to `app.menu()` **without calling `finalizeConfronto`**,
       letting a player dodge a campaign defeat/hero death by tapping Menu.
     - `openResenha()` (`result.ts:53`) passes `t(\`map.${app.mapId}\`)` instead of the actual campaign sector name.
     - `result.ts:27` prints `+{f.xp} XP` from `BattleResult.heroes` (which counts kills), diverging from B3
       `HeroRoster` XP which deliberately ignores kills (§9.3).
  3. **Strategic squad rosters ignored in battle (`src/ui/campaign.ts:629-636` & `673-674`):** Both auto-resolve and
     live `enterLiveBattle()` hardcode `aiAttackPlan(grid, 'becos')` and `defensePlan(grid, brief.defTemplate)`
     regardless of how many squads (and which kits!) are in `brief.atkSquads`, `brief.defSquads`, and
     `brief.reserveDefSquads` (`src/sim/strategic/types.ts:206-208`).
  4. **Unwired morale mechanics:** `arsenalMoraleDelta()` (`src/sim/strategic/arsenal.ts:352`) is tested in
     `tests/arsenal.test.ts` but never fed into `Battle`. Likewise `sector.muralVulgos` (`engine.ts:990-991`) records
     fallen heroes on a sector but grants no morale aura or visual yet.
  5. **Unreachable `retireHero` (*"Sair da vida"*):** `retireHero()` (`src/sim/heroes.ts:237`) is built and tested,
     but `src/ui/heroesModal.ts` has no button to retire a hero into the Memorial.
  6. **Hidden multi-slot saves & offline defense plans:** `src/ui/storage.ts` already provides `SaveSummary`
     (`day`, `turn`, `tod`, `bondeSectors`, `firmaSectors`) and multi-slot persistence, yet `app.ts:219` only shows
     one `menu.campaign` button that silently calls `startCampaign(false)`. Similarly `sector.customPlan`
     (`types.ts:111`, read at `engine.ts:911` & `campaign.ts:674`) has no UI entry point to author/save it.
- **Files:** `src/ui/campaign.ts`, `src/ui/result.ts`, `src/ui/app.ts`, `src/ui/heroesModal.ts`, `src/sim/types.ts` &
  `src/sim/battle.ts` (minimal optional morale delta), `src/sim/strategic/` (pure helper building `Plan` from
  `StrategicSquad[]` if helpful), `src/i18n/pt.ts`, `src/i18n/en.ts`, plus unit tests in `tests/`.
- **How:**
  1. **Fix `fate.morto` interpolation:** Change `pt.ts:179` / `en.ts:182` to interpolate `{sector}` (e.g.
     `Morreu em {sector}.` / `Died at {sector}.`, with crisp article handling or natural phrasing for Portuguese
     sector names) and pass the real sector/map name through `showResult()`.
  2. **Campaign-aware `showResult()`:** Add an optional config param (`campaign?: { sectorName: string; backLabel: string; heroXp?: Record<string, number> }`):
     - Call `finalizeConfronto` (persisting deaths, Arsenal lineage, and autosave) **immediately** when a campaign
       battle ends (before displaying the result modal) so backing out to Menu cannot save-scum a defeat; return
       a summary of actual B3 non-kill XP earned + any newly minted `Lendária` rifle or earned embarrassment vulgo
       to highlight on the card!
     - Use the real `sectorName` in `showResenha(...)` and label the primary CTA *"VOLTAR PRO MORRO"* / *"BACK TO MORRO"*.
  3. **Map real `ConfrontoBrief` squads into tactical `Plan`s:** Write a small pure deterministic helper that maps
     `brief.atkSquads`, `brief.defSquads`, and `brief.reserveDefSquads` onto anchor slots of the base template
     (`aiAttackPlan` / `defensePlan` / `defCustomPlan`), matching actual squad counts, `kit`s, and reinforcing
     reserve waves (while preserving safe anchor fallback & min 1 squad guard if a garrison is empty/neutral). Apply
     the same helper to **both** auto-resolve (`launchConfronto`) and live battles (`enterLiveBattle`), attaching
     equipped hero records faithfully to matching kits first.
  4. **Wire `arsenalMoraleDelta` & `muralVulgos` into `Battle`:** Add optional `moraleBonus?: Partial<Record<Side, number>>`
     to `BattleOptions` (default `0`, **zero behavior change** when omitted so skirmish balance & hashes stay
     identical). In campaign fights, pass the sum of `arsenalMoraleDelta(...)` (from `weaponSerial`s carried by
     `brief.atkSquads` vs `brief.defSquads`) and defender mural resolve (`+2` per fallen friendly vulgo in
     `sector.muralVulgos`, capped at `+6`). Surface active morale bonuses briefly in the Confronto banner / deploy tip.
  5. **Expose `retireHero` in `heroesModal.ts`:** For eligible living heroes (`status === 'active' || 'wounded'`,
     e.g. `rank !== 'moleque'` or `battles >= 2`), add a subdued *"Sair da vida"* / *"Walk away"* action behind a
     grounded, irreversible 2-step confirmation dialog (no silly tone). Retiring removes the hero from active play,
     records them in `showMemorial()`, triggers autosave, and re-renders.
  6. **Menu Continue / New Morro / Save Slots:** Query `storage.ts` asynchronously in `app.menu()` to upgrade the
     Campaign button into **`CONTINUAR · Dia X · Fase`** (with sector score `Bonde X × Y Firma`) when an autosave
     exists, plus a clean compact secondary row/modal for **`Novo Morro`** (with confirmation before overwriting
     or switching between 3 save slots: `slot-1`, `slot-2`, `slot-3`, plus delete).
  7. **Offline `Plano de Defesa` editor:** On any owned, unoccupied sector in the Campaign inspector, add a
     *"Plano de defesa"* button that opens `DeployScreen` (`side: 'def'`) against that sector's generated `mapDef`
     (with its current `puxadinho` and `scarCells`!) and saves the resulting `Plan` onto `sector.customPlan` +
     autosaves. Show a subtle badge when a custom plan is active (plus a reset-to-template option).
- **Done when:** Every item above has focused unit tests (`tests/`), `fate.morto` shows the true sector name,
  auto-resolve & live campaign battles reflect actual strategic squad counts/kits, unperked `sim:batch -- 20 --map all --tod all`
  remains inside 30–50% across all 36 cells, and `npm run typecheck && npm test && npm run build` pass.

---

### C3 · Tactical Visual Craft, Diegetic Readability & Game Juice
- **Why (verified in `docs/screens/baque-ao-vivo.jpg`, `tarde.jpg`, `src/ui/labels.ts`, `src/render/world.ts:249-257`):**
  - `OL Olheiro 1` clips straight underneath the top-center `1:27` timer chip (`baque-ao-vivo.jpg` & `tarde.jpg`).
  - `FZ Tubarão` directly overlaps `CR Cria 1` (`baque-ao-vivo.jpg`) — `labels.ts:66` writes raw projected `(x, y)`
    with zero decluttering or HUD safe-zone clamping.
  - Downed heroes have no diegetic 20 s radial bleed-out ring in world/label space.
  - The blue `caixa d'água` (`world.ts:249-257`) is a plain smooth cylinder + flat disc lid.
  - `sector.muralVulgos` (walls painted for fallen heroes) and `convoyId` (Carregamento ambush kombi) don't yet appear
    inside the tactical 3D diorama.
- **Files:** `src/ui/labels.ts`, `src/render/world.ts`, `src/render/decor.ts`, `src/render/fx.ts`,
  `src/render/stage.ts`, `src/ui/battle.ts`, `src/ui/style.css`.
- **How:**
  1. **Smart 2D squad label decluttering (`src/ui/labels.ts`):**
     - Collect visible label anchor coordinates first, keep them clamped below the topbar safe margin (avoiding the
       timer/Ponto pill!) and above the bottom dock.
     - Run a tiny 2–3 pass vertical/horizontal AABB repulsion solver (fixed priority: selected squad → hero squad →
       frontline) so nearby labels stack cleanly instead of covering each other, drawing a subtle 1 px leader tick
       when pushed `> 12 px` from the unit centroid. Zero per-frame DOM thrash (reuse pooled elements / transforms).
  2. **Downed hero bleed-out & rescue rings:** When a hero is `downed`, show a crisp compact radial SVG ring right
     above their projected position counting down the 20 s bleed-out timer (pulsing coral under 6 s) and flipping to
     an emerald/amber fill ring while a teammate drags/rescues them.
  3. **Diegetic 3D Ponto capture ring:** Add a subtle flat ground ring / perimeter pulse around the Ponto cells in
     `world.ts`/`fx.ts` that smoothly shifts tint with ownership (`def` steel-blue, `atk` terracotta-amber, contested
     pulsing bright white-gold) so capture tension reads directly in the 3D scene without glancing up.
  4. **Campaign scars & storytelling props in tactical diorama:**
     - Pass optional `{ muralVulgos?: string[]; isConvoyAmbush?: boolean }` via `DecorView` / `world.setView()`.
     - **Fallen hero murals (`muralVulgos`):** Up to 2 grounded, restrained stencil/graffiti memorial plaques painted
       on visible plaster walls via crisp procedural `CanvasTexture` (single shared atlas plane if >1 — dignified:
       vulgo + small cross/star, no silly doodles).
     - **Carregamento ambush kombi (`isConvoyAmbush`):** Place a low-poly parked weathered delivery van/kombi prop
       with hazard blinkers near the street edge (merged low-poly geometry, 1 draw call only when ambush is active,
       purely cosmetic off the sim navgrid so pathing & determinism never shift).
  5. **Architectural polish (`src/render/world.ts`):**
     - Upgrade `caixa d'água` (`world.ts:249-257`) with a `LatheGeometry` profile featuring horizontal stiffening
       ribs, beveled lid lip, small overflow rim, and low concrete plinth rings — **still 1–2 `InstancedMesh` calls**
       (zero draw-call regression!).
     - Add subtle lighter/weathered parapet curb lip contrast around rooftop edges so lajes pop crisply against
       becos below at `noite` and `madrugada`.
  6. **Restrained, punchy game juice:**
     - **Micro camera shake (`stage.ts`):** Exponentially damped sub-pixel/small world offset (applied right before
       render without polluting `OrbitControls` target!) triggered subtly on close `doze` blasts, `rojão` bursts,
       barricade ignition, and hero downs — zero motion sickness, disabled when `settings.flashes` is on.
     - **Momento activation beat:** Crisp 350 ms radial edge vignette tint + subtle hit-stop/brief time-scale dip
       (purely visual camera pulse / presentation, never altering fixed-step sim ticks!) + bolder radio banner call.
     - **Micro floating callouts:** Pooled lightweight DOM tags (max ~6 live, short 0.9 s upward drift + fade) for
       high-value moments only: `PLACA` (armor soak), active B10a perk icon/name on clutch trigger (rate-limited so
       the screen never turns into an arcade damage-number soup!).
- **Budget:** Tactical battle at `q=high` must stay **strictly < 40 scene draw calls** (target ≤ 34). Verify no GC
  spikes during fast-forward `4×`.
- **Done when:** Zero label collisions or timer-chip overlap in refreshed `baque-ao-vivo.jpg` & `tarde.jpg`; downed
  ring, Ponto capture pulse, ribbed tanks, murals, and ambush kombi verified visually; battle scene draw calls < 40.

---

### C4 · Campaign & UI/UX Polish, Transitions & Inline SVG Gun Wall
- **Why (verified in `docs/screens/arsenal.jpg`, `morro.jpg`, `plano-de-ataque.jpg`):**
  - `arsenal.jpg` renders text-only boxes with no weapon artwork.
  - In `morro.jpg` (844×390), `RECRUTAR` barely peeks clipped at the bottom of `.camp-panel` with no scroll-fade
    hint, and right-column Firma sector badges tuck behind `.camp-panel`. There is no visual link-type legend, no
    `Dono do Morro` progress indicator (`X/7 · Topo`), and no `Atenção` threshold bar (`60` / `90` Operação lines).
  - In `plano-de-ataque.jpg`, the 7th bottom squad card (`Cria`) is half cut off with no horizontal scroll-fade cue,
    and deploy tiles read as plain pink squares.
  - Turn close (`FECHAR TURNO`) and phase shifts happen abruptly without atmospheric transition beats.
- **Files:** `src/ui/arsenal.ts`, `src/ui/campaign.ts`, `src/ui/deploy.ts`, `src/ui/battle.ts`, `src/ui/style.css`,
  `src/i18n/pt.ts`, `src/i18n/en.ts` (plus tiny helper `src/ui/weaponSvg.ts` if cleaner).
- **How:**
  1. **Inline procedural `<svg>` Gun Wall (`src/ui/arsenal.ts`):** Build sharp, minimalist, realistic-silhouette
     vector illustrations (gunmetal side-profiles with subtle specular bevel, sling loop, mag curve) for all 5
     models in `src/content/weapons.ts`: `fuzil-762`, `carabina-556`, `sub-9`, `luneta-308`, and `ponto-50`.
     - `legendary === true`: warm brass/gold receiver trim, subtle engraved scratch notches (`battles` count cap),
       soft amber rim highlight, and a crisp serial stamp tag.
     - `faction === 'seized'`: desaturated silhouette with a slanted red-ink `APREENDIDA` / `SEIZED` evidence tag.
     - Render on the **Mercado Negro** offers tab too! Zero external raster assets.
  2. **Collapsible `.camp-panel` & clean scroll affordance (`src/ui/campaign.ts`, `style.css`):**
     - Add a crisp chevron collapse/expand handle on `.camp-panel` so players on 844×390 can admire/pick the full
       right-hand hillside at any time (auto-expands gently when tapping a sector).
     - Add a dark bottom **scroll-fade gradient mask** (`::after`) that fades out when scrolled to the bottom, plus
       a sleek 3 px scrollbar — eliminates the awkward clipped `RECRUTAR` peek.
     - Compact top HUD upgrades: add a **`Dono do Morro` progress pill** (`X/7 · ★Topo`), a micro segmented
       **`Atenção` threat bar** with tick marks at the Operação / Ocupação thresholds (`60` / `90`), and a tiny
       collapsible `?` **link-kind legend chip** (`acesso`, `beco`, `pinguela`, `laje`, `trilha`).
  3. **Cinematic turn-phase & major-event stingers:** Non-blocking, 1.3–1.8 s typographic film-bar banner when a
     phase advances or major event lands (`DIA 2 · MADRUGADA`, `OPERAÇÃO SUBINDO`, `CARREGAMENTO NO ASFALTO`,
     `BAILE NA QUADRA`, `QUEBROU O PROCEDER`, `HORA DO BAQUE`). Respect `settings.flashes` and click-to-dismiss;
     **remember to add its container class to `#ui .passthru > :not(...)` in `style.css:30`!**
  4. **Deploy screen polish (`src/ui/deploy.ts`):**
     - Horizontal left/right scroll-fade affordance on the bottom squad tray when overflowing on 844×390.
     - Sharper tactical corner-bracket styling / animated soft pulse on valid deploy tiles and selected squad anchor.
     - Add a quick **Auto-posicionar** (or attack preset buttons matching `ATK_TEMPLATES`) on Attack deploy so
       returning players can jump straight into live action or tweak from a smart baseline.
  5. **Desktop keyboard shortcuts & portrait mobile polish:**
     - In `BattleScreen`: `Space` pause/resume, `1`/`2`/`3` speed toggle, `D` Director Cam toggle, `Escape`
       deselect squad (ignore when typing inside an input/select). Show whisper-subtle keycap hints only on
       `@media (hover: hover) and (pointer: fine)`.
     - Global modal `Escape` handler to close the topmost modal cleanly (Heroes, Memorial, Arsenal, Crônica, Ajustes).
     - Tighten portrait narrow-screen CSS (`@media (orientation: portrait)`) so menu, campaign bar, and modals stay
       usable without ugly overflows while keeping the subtle rotate hint.
  6. **Micro first-turn diegetic hint:** On a fresh campaign Turn 1 (`localStorage` dismissible, 1 line, no modal
     wall!), gently cue: tap a sector → pick an order → `FECHAR TURNO`. Same subtle 1-line tap hint on first deploy.
- **Done when:** `arsenal.jpg` looks iconic with SVG silhouettes; `morro.jpg` has zero clipped heading seam and
  unobstructed right-side badges; stingers never intercept canvas drags; keyboard shortcuts & Escape verified;
  0 console errors.

---

### C5 · Strategic & UI Audio Scape
- **Why (verified in `src/audio/engine.ts`):** Claude's A8 Web Audio synthesizer (`hillsideIR`, distant baile,
  crickets, muffled unseen gunfire, post-battle silence) makes tactical battles feel genuinely alive — yet the
  Menu, Campaign map, order clicks, turn transitions, and Arsenal screen are silent / lack responsive tactile audio.
- **Files:** `src/audio/cues.ts`, `src/audio/engine.ts`, `src/audio/index.ts`, `src/ui/campaign.ts`, `src/ui/app.ts`,
  `src/ui/arsenal.ts`, `src/ui/heroesModal.ts`, `tests/audio.test.ts`.
- **How:**
  1. **Context-aware ambience (`audio.setMood(opts)`):** Smoothly modulate the existing `amb` bus (using
     `setTargetAtTime`, never clicks/pops) across screens and times of day:
     - `tarde` / `manha`: warmer low-pass breeze + distant city murmur (crickets quiet).
     - `noite` / `madrugada`: classic hillside crickets + low distant bass.
     - **Active Quadra Baile:** subtly lift the synthesized muffled funk baile loop (`BAILE`) when viewing the
       Morro with an active Baile (duck it during battles or Operações).
     - **Madrugada Operação / High Atenção:** low distant helicopter rotor chop pulse (`~12–16 Hz` amplitude-modulated
       bandpass noise, very restrained) + faint far-off siren harmonic when an Operação resolves.
  2. **Tactile restrained UI & strategic cues (`audio.ui(kind)`):** Short, gritty, non-cartoony foley ticks synthesized
     with filtered noise / subtle sine-thump (zero arcade beeps!):
     - `tap` (sector select — dry muted detent)
     - `order` (queuing secret order — low radio click / stamp)
     - `cancel` (removing order chip — soft downward brush)
     - `turnClose` (`FECHAR TURNO` — heavy muted radio squelch + low bass thud)
     - `dive` (strategic → tactical dive — brief 0.7 s filtered wind-rush whoosh synced to `DiveController`)
     - `buy` (Arsenal Mercado Negro purchase — metallic bolt-rack click!)
     - `retire` (hero walks away — quiet solemn low tone, fading into ambience)
  3. **Strict autoplay & pref compliance:** Never create `AudioContext` before the first user gesture (`unlock()` /
     `installUnlock()`), honor `prefs.volume` & `prefs.muted`, stay within `MAX_VOICES`.
- **Done when:** All new cues are cleanly typed, guarded when `ctx` is null/suspended, tested in `tests/audio.test.ts`
  (incl. zero pre-gesture `AudioContext` creation), and subtly elevate Menu + Campaign feel.

---

### C6 · Gritty Campaign Voice & B9b Caramelo Intel
- **Why:** `V1` gave tactical radio & Resenha an unforgettable, heavy Carioca tone (`src/i18n/voice.pt.ts` /
  `voice.en.ts`), while strategic Crônica/events are still concise factual notices. And `CarameloController`
  (`src/render/decor.ts:60, 1153`) already trots and flees client-side during fights — turning Caramelo into subtle
  diegetic flank intel pays off design bible §12.4 without touching sim determinism!
- **Files:** `src/i18n/voice.pt.ts`, `src/i18n/voice.en.ts`, `src/content/banter.ts`, `src/ui/campaign.ts`,
  `src/ui/battle.ts`, `src/render/decor.ts` (read-only alert callback/state), `tests/banter.test.ts`.
- **How:**
  1. **Campaign V1 flavour wire:** Add a compact rotating 1-line **Morro radio ticker** (or brief reactive toast on
     turn close) drawing from new dark, grounded, heavy Carioca lines in `voice.pt.ts` & `voice.en.ts` covering:
     - Denúncia clean vs traced back (*X9 descoberto*)
     - Carregamento arrived safely vs ambushed on the asfalto
     - Quadra Baile opened vs rival/player breaking *proceder*
     - Madrugada Operação rising & quiet aftermath
     - Rifle crowned `Lendária` on the Gun Wall
     - Hero retiring cleanly (*"Sair da vida"* — somber, zero jokes, respectful!)
     - Maintain `tests/banter.test.ts` invariants: `VOICE_PT` profanity ratio **10–40%**, zero jokes/swearing on
       dead/captured/retired/Memorial, zero kill counts.
  2. **B9b · Caramelo subtle diegetic intel:** Read Caramelo's existing `mode === 'flee'` transition in `battle.ts`
     (purely in render/UI, **never** mutating `Battle` or consuming `battle.rng`!). When Caramelo spooks near an
     unspotted enemy soldier (rate-limited to max once per ~22 s and suppressed during the 25 s grief silence after
     a hero dies!), show a brief `?` paw/sound ping near the dog + a grounded radio line (e.g. *"Caramelo correu do
     beco. Tem gente ali."* / *"Caramelo bolted from the alley. Someone's there."*) + soft muffled distant dog-bark
     audio cue if `C5` is done.
- **Done when:** `tests/banter.test.ts` covers new campaign voice keys & profanity/grief invariants; Caramelo's
  intel triggers naturally on flank approaches with zero impact on deterministic battle hashes (`tests/sim.test.ts`).

---

### C7 · *(Optional Stretch)* B10b Specialist Kits — *Lajeiro* & *Granadeiro*
- **Gate:** **Only** pick this up after `C1–C6` are merged, screenshot-verified, and feeling genuinely AA–AAA. If
  time/budget is tight, leave `C7` for M2 and go straight from `C6` to `C8`.
- **Files:** `src/sim/types.ts`, `src/content/kits.ts`, `src/content/plans.ts`, `src/render/units.ts`,
  `src/audio/cues.ts`, `src/i18n/pt.ts`, `src/i18n/en.ts`, tests.
- **Scope:** Add `lajeiro` (high-elevation marksman thriving on lajes/overwatch) and `granadeiro` (short-range
  flusher pushing entrenched cover / barricades) cleanly into `KITS`, instanced unit visuals, recruit options, and
  audio, verifying **all 36 block × tod × plan cells stay inside 30–50%** via `npm run sim:batch -- 20 --map all --tod all`
  (and updating any kit-count assertions).

---

### C8 · Fresh Retina Screenshots, Perf Audit & Final Sign-off *(MANDATORY LAST STEP)*
- **Why (verified in `docs/screens/`):** 5 of the 8 committed screenshots are **stale from Phase A** (Dec 2 03:36):
  - **`docs/screens/resenha.jpg` still shows the deleted pre-V1 silly voice line** (`"Esse grupo é o da igreja? Amém, irmãos 🙏"` & `"Reclamei sim. Ninguém ouviu."`)!
  - `baque-ao-vivo.jpg` and `tarde.jpg` are pre-A13b (missing Director Cam toggle), show pre-V1 banter
    (`"Meu celular tá com 3%."`), and show the old label overlap (`Olheiro 1` behind `1:27`, `Tubarão` over `Cria 1`).
  - `plano-de-ataque.jpg` and `o-baque.jpg` predate Phase C polish.
- **Files:** `scripts/shots.mjs`, `docs/screens/*.jpg`, `README.md`, `CLAUDE.md`, `.colab/PLAN.md` (perf table),
  `.colab/CLAIMS.md`.
- **How:**
  1. Extend `scripts/shots.mjs` if needed so it captures clean 844×390 `dsf=2` (1688×780) JPEGs for **all** screens:
     `menu.jpg`, `morro.jpg`, `arsenal.jpg`, `heroes.jpg` *(new)*, `plano-de-ataque.jpg`, `baque-ao-vivo.jpg`,
     `tarde.jpg`, `o-baque.jpg`, `resenha.jpg` (optional `memorial.jpg` if dramatic!). Use `q=low` under SwiftShader
     only if `q=high` `dsf=2` exceeds timeouts (per `CLAUDE.md`).
  2. **Visually open and inspect every generated screenshot** — check for label clipping, modal overflow, broken
     i18n keys (`[missing]`), stale silly text, low contrast, or draw artifacts. Fix anything ugly before merging!
  3. Run a `q=high` (`dsf=1`) headless Chromium perf & health audit:
     - Log `renderer.info.render` (scene draw calls + tris, separate from bloom passes) for `menu`, `morro`,
       `deploy`, and `battle` — confirm `battle < 40` and `morro <= 20`.
     - Verify production `dist/` PWA `swState === 'activated'` and **0 console / page errors** (and no 404s).
  4. Run full gates: `npm run typecheck`, `npm test`, `npm run build` (and `npm run sim:batch -- 20 --map all --tod all`
     if any sim/content battle file changed in Phase C).
  5. Update `README.md` (gallery + Phase C highlights) and `CLAUDE.md` (current status, counts, draw-call table,
     updated code map), merge `--no-ff`, release all claims, and push.


---

## 10. Phase E · *O Complexo* (the human's direction after T1)

> "We should have a BIG morro, where many other factions and areas exist, and our starting position is of a small
> gang that dominates something very small and grow from there."

Claude leads this phase. The 12-sector *Morro da Ladeira Torta* stays as the legacy graph: old saves and the existing
tests keep it. New campaigns start on the big complexo.

### E1 · N-faction strategic sim *(pure, `src/sim/strategic/`)*
- `FactionId` grows past two. Every `MorroState` carries all of them; `state.factionOrder` lists who plays, and
  `state.graphId` names the graph. Legacy saves default to `['bonde', 'firma']` on `'ladeira-torta'`.
- Engine defaults read the graph from the state (`graphOf(state)`), so callers can't mix graphs.
- Per-graph `setup` (factions, spawns, starting cash, Dono target, turn limit) replaces the hardcoded spawns. The legacy
  setup reproduces today's game exactly.
- Two-faction assumptions go:
  - Denúncia hits any rival;
  - the loser is the other side of the fight;
  - victory is computed over N factions;
  - a faction left without sectors is out (chronicle + radio);
  - the player wiped out is the defeat.
- AI personalities (territorial, expansionist, milícia, opportunist), grudges against whoever hit them, and attention
  that grows with your size. A small crew flies under the radar until it bites.
- Off-screen Confrontos (AI vs AI) resolve with a seeded strategic auto-resolve, calibrated against the tactical sim.

### E2 · *Complexo da Ladeira Torta* *(content, pure)*
- 33 named fictional sectors over 7 tiers, one Topo, a Boca Principal per crew, Entradas on the asfalto.
- Five factions:
  - **Bonde da Ladeira** (you): 2 sectors, 4 squads, Mira + Gato;
  - **Turma do Areal**: a peer crew next door;
  - **Bonde Novo**: expansionist;
  - **Velha Guarda**: territorial, holds the high morro;
  - **Firma do Valão**: the milícia, the biggest power, on the asfalto side.
- Many neutral areas to grow into.

### E3 · Renderer for any graph *(`src/render/strategic.ts`)*
- The ground, outline, plazas, houses, mata and camera come from the graph's bounds instead of the hand-tuned hill.
- The province shader handles 40 sectors and N owner colours.
- Draw budget stays ≤ 20 on the morro.

### E4 · Campaign UI for N factions
- Rival roster with colours and sizes, top bar and legend, sector panel owner.
- AI-vs-AI fights reported on the radio and in the Crônica.
- Intro framing: "you are nobody yet".
- Defeat when the bonde is wiped out; save summary; i18n pt + en.

### E5 · Campaign harness
- `npm run camp:batch`: AI-only full campaigns across seeds. It reports win reasons, faction survival, the small
  crew's growth curve, and turns per campaign.

### E6 · Docs, screenshots, APK, merge

### Status: E1–E6 done (Claude)
All six merged. The bonde starts with 2 of 33 sectors; four AI crews with their own personalities share the rest.
The Ladeira Torta stays the legacy graph, byte-for-byte. Numbers and the off-screen model are in `CLAUDE.md`
(*Campaign baseline*).
