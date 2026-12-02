# Vulgo (repo: Hood-wars)

Follow COLLAB.md.

A mobile-first, multiplayer, two-layer strategy game on a **fictional** Rio hillside complexo.
The strategic layer is a turn-based territory war. The tactical layer is a vertical Three.js battle on one block.
The tone is heavy and realistic. The game is **Carioca Brazilian Portuguese first**, with English as an option.

- **Design bible:** `docs/GAME_DESIGN.md` (v0.4). Decisions so far are in §17. Read the relevant section before
  designing anything new.
- **Run guide and code map:** `README.md`.
- **Status:** M0 · *Uma Laje* is playable, and **Phase A · Glow-up** is done. Phase A was built with Gemini through
  `COLLAB.md`; the plan and history are in `.colab/`, and Gemini leads. Next is **Phase B = M1 · Um Morro** (see
  "Where we left off").

## Commands

| Command | Use |
|---|---|
| `npm install` | Deps (Node 20+; developed on 22) |
| `npm run dev` | Vite dev server on :5173 (`--host`, so phones on the LAN can open it) |
| `npm test` | Vitest: sim rules, cover, determinism, purity (~2 s) |
| `npm run typecheck` | App tsconfig, then `tsconfig.sim.json`, which has **no DOM lib** |
| `npm run sim:batch -- 20` | Balance harness: 3 AI attack plans × 3 defense plans × N seeds (~40 ms/battle). `--map all`, `--tod all` |
| `npm run shots` | Headless screenshots of every screen at both tiers into `shots/`, with draw calls and boot timings. Seeded, so before/after diffs are exact |
| `npm run build` | Typecheck + production build to `dist/` |

Before committing: `npm run typecheck && npm test`. If you touched kits, combat numbers, the map or plans, also run
`npm run sim:batch -- 20` and report the matrix.

## Hard rules

1. **`src/sim/` and `src/content/` are pure TypeScript.** No DOM, no `three`, no `Math.random`. Three guards
   enforce this:
   - `tsconfig.sim.json` (no DOM types);
   - the `architecture` test in `tests/sim.test.ts`;
   - code review.
2. **Determinism.** The sim must produce identical results on JavaScriptCore (iOS), V8 (Android) and Node (the
   future server):
   - Use only `+ − × ÷`, `Math.sqrt`, `Math.floor/abs/min/max/round`, `Math.imul`.
   - **Never `Math.sin/cos/atan2/exp/pow`** in the sim. Directions are the literal `DIR_VEC` table; cones are dot
     products.
   - All randomness comes from `battle.rng` (`src/sim/rng.ts`).
   - Iterate arrays in a fixed order.
   - The determinism test hashes the world tick by tick.
3. **The render and UI read the sim; they don't change the rules.** Live input goes through
   `battle.issue(side, cmd)`, applied at the next tick. The one allowed pre-fight mutation is Defesa ao vivo:
   turning squads, in `src/ui/battle.ts`.
4. **Never hardcode UI text.** Add a key to `src/i18n/pt.ts` (the source, written in Carioca) **and**
   `src/i18n/en.ts`.
   - Gender agreement: `[o|a]` with param `g: 'm' | 'f'`, e.g. `t('radio.pinned', { squad, g })`.
   - Slang stays in Portuguese in English too: laje, beco, baque, cria, vulgo, rojão.
5. **Tone and content** (design bible §1.1, §14):
   - Everything fictional: no real faction, favela, person or police-unit names.
   - Residents are never targets. Collateral is shown through lit windows and Comunidade.
   - Weight comes from consequence (named heroes, permadeath, epilogues), never gore or kill-feed glamour.
   - **Humour is dark, heavy and gritty, never silly** (the human's direction after Phase A). It's gallows humour from
     the bonde about themselves: their bodies, their mothers, the money, the state, the life.
     - Profanity now and then (porra, caralho, puta que pariu), never in every line. A test keeps it between 10% and
       40% of the voice lines.
     - Never at residents as targets, never at the dead, no kill counts.
     - Right after one of yours dies, the radio goes quiet, then grieves. The Resenha says goodbye and stops. The
       Memorial never jokes.
     - The voice lives in `src/i18n/voice.pt.ts` (source) and `voice.en.ts`, layered over `pt.ts`/`en.ts`. In English
       the swearing stays Portuguese, like the slang.
6. **Don't use `npx playwright install`.** Chromium is preinstalled; `require('playwright')` works as is. From ESM
   (`scripts/*.mjs`), load it through `createRequire`.
7. **Render, audio and banter rules** (PLAN §3):
   - **No external media.** No image, model, audio or new font files. Generate it in code at boot.
   - **Cosmetic randomness never touches `battle.rng`.** Use `visRng`, `BanterRng` or `Math.random` outside the sim.
   - **Decor never suggests cover the sim doesn't have.**
   - **Two tiers.** `q=low` has no composer and no shadows. Keep `clippingPlanes` on custom materials so the Tier
     Slicer works.
   - **Budget:** under 40 scene draw calls in battle at `q=high` (`?perf=1` or `npm run shots`).
   - **No kill counts** in banter or the Resenha, and **no blood** in the FX.

## Architecture

```
src/sim/grid.ts      ASCII map → cells, standable nodes (ground, lajes, tank tops), vertical nav graph
                     (walk/stairs/ladder; Cria-only vault/gap/hop), baked node×node LOS table (0 none,
                     1 partial = head only / in cover, 2 clear), light, zones. Map legend is at the top of the file.
src/sim/path.ts      A* + slot picking
src/sim/battle.ts    Battle: squads, suppression, morale/rout (Segura! rallies), spotting (cones, olheiro 360°,
                     light × time of day, muzzle flash), danger map, postures, Gatilhos, rojão calls, Momentos,
                     Reforço, downed heroes (20 s bleed-out / dragged out), Ponto + 90 s + 15 s overtime, events,
                     result. `battle.stats` / `result.stats`: per-soldier tallies, written by the sim, never read.
src/sim/mapgen.ts    Deterministic block generator (Quadra, Valão) with validation. sim/strategic/: M1 (Gemini, B1).
src/content/         kits.ts, heroes.ts, maps/, plans.ts, signs.ts, vulgos.ts; banter.ts: lull banter, grief, the
                     morro reacting, resenha() (pure, own seeded RNG, i18n keys out)
src/sim/heroes.ts    B3 persistent heroes: HeroRoster, applyBattleToHeroes, wounds, perks, Memorial epitaphs
src/i18n/            pt.ts (source) + en.ts UI strings; voice.pt.ts + voice.en.ts: the bonde's voice, layered on top
src/render/          stage.ts (renderer, camera, Timer, Tier Slicer, applyPreset, dispose), world.ts (the diorama,
                     lamps batched, section caps, heightAt), proc/ (noise, surfaceTexture, ao Heightfield, box
                     Builder with SURF ids + AO + hidden-face culling, humanoid), materials.ts (surfaces via
                     onBeforeCompile, TV windows), lighting.ts (LightPreset, NOITE), timeOfDay.ts (4 presets),
                     post.ts (q=high: bloom → OutputPass → grade), decor.ts (Gemini), directorCam.ts (Gemini),
                     units.ts (instanced humanoids posed in the vertex shader + rings: 2 draws), fx.ts (tracers,
                     sparks, smoke/dust/chips/brass, barricade smoke), perf.ts (?perf=1)
src/audio/           cues.ts (pure: event → gain/pan/low-pass/wet) + engine.ts (Web Audio synthesis, no files;
                     the context is created only inside a tap)
src/ui/              app.ts (menu with block + time pickers, Ajustes incl. sound, flows), deploy.ts, battle.ts
                     (HUD, radio + banter, audio + FX hooks, Director Cam toggle), labels.ts, result.ts, resenha.ts
```

**Coordinates:** a cell is 1 world unit (3 m), and a level is 1 unit. World X = cx − w/2, Z = −(cy − h/2), so
uphill is −Z. Sim facing `(fx, fy)` maps to world `(fx, 0, −fy)`.

### Map authoring gotchas

- Lajes where non-climbers stand need a way down: an `H` ladder cell next to them, or a same-level neighbour. The
  deploy screen warns "Sem descida". A wrongly placed overwatch squad swung one attack plan's win rate from 43% to 5%.
- Stairs (`=`) only connect ground one level apart. Terrace lips hide the landing behind them; that's intended.
- Barricades only go on plain `OPEN` cells (not stairs, ladders or Ponto), and only defenders build them.

## Visual verification (headless)

Chromium is preinstalled. Launch it with
`chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })`, and use a
phone-landscape viewport like 844×390 (`locale: 'pt-BR'` to see Carioca).

- **Dev URL params:**
  - `?speed=8` fast-forwards battles;
  - `?q=low|high` sets graphics. Use `q=low` with `deviceScaleFactor: 2`, because SwiftShader is slow.
- **Debug handle:** `window.vulgo` (the App).
- **To tap a cell:** `vulgo.stage.project(vulgo.stage.world.coords.node(vulgo.grid.nodeOfCell[y*vulgo.grid.w+x]))`
  gives screen x/y, then `page.mouse.click`.
- **Output:** write screenshots to `shots/` (gitignored). README images live in `docs/screens/`.
- **`npm run shots`** does all of this for you and seeds `Math.random`. At `q=high` with `--dsf=2`, SwiftShader is slow
  enough that Playwright's real clicks time out, so click through the DOM (`el.click()`) instead.

## Balance baseline (20 seeds, AI vs AI)

**Noite**

| Block | Attack plans (win) | Defense plans (hold) |
|---|---|---|
| Largo da Boca (uma-laje) | escadaria 38%, becos 37%, lajes 43% | fechaEntrada 22%, lajesAltas 70%, defesaElastica 90% |
| Quadra do Baile | escadaria 35%, becos 38%, lajes 35% | fechaEntrada 22%, lajesAltas 87%, defesaElastica 83% |
| Escadaria do Valão | escadaria 37%, becos 35%, lajes 42% | fechaEntrada 17%, lajesAltas 80%, defesaElastica 90% |

- **Placement matters a lot, by design.** Keep each attack plan within roughly 30–50%, and don't let any defense
  plan reach 100%.
- **Time of day counts too.** After B6a, every attack plan on every block is within 30–50% at all four times
  (`npm run sim:batch -- 20 --map all --tod all`). The highest defense hold is 98% (Quadra defesaElastica, tarde).
- **B6a's changes** are AI attack-plan timing only:
  - Quadra becos Reforço at 24 s, Quadra lajes Reforço at 6 s;
  - Valão lajes Reforço at 18 s, Valão becos second Contenção holds until 30 s;
  - Valão escadaria's second wave (Contenção + Cria) waits until 30 s.
- **Uma Laje is unchanged.**
- **`BattleStats` changed nothing:** A7 left the Uma Laje matrix byte-identical.

## Where we left off

**Done**

- **Design bible:** v0.4.
- **M0:** the sim and client, both modes.
- **Phase A · Glow-up (PLAN A0–A14):**
  - procedural surfaces + AO;
  - lighting presets + post;
  - humanoids;
  - FX;
  - audio;
  - banter + Resenha;
  - BattleStats;
  - perf/shots harness;
  - decor;
  - mapgen + Quadra/Valão;
  - time of day;
  - Director Cam.
- **Checks:** 67 tests green. Verified headless with `npm run shots` on all three blocks and all four times of day.

**Known gaps**

- **Not tested on a real phone:** performance and the audio mix are unmeasured and unheard. Run `?perf=1` and listen.
- **The Carioca voice** (`src/i18n/voice.pt.ts`) needs a native review.
- **Portrait** works but is cramped.
- **Still missing:** ammo, persistent heroes. The defense push is simulated in-app.

**Next: Phase B = M1 · Um Morro** (PLAN §7, design bible §15). Gemini leads.

1. **B1 strategic sim** (Gemini, in progress) and **B2 strategic renderer + dive.**
2. **B3 persistent heroes** (Claude):
   - XP, perks, wounds;
   - vulgos earned by embarrassment, from `BattleStats`;
   - the Memorial.
3. **B4–B6:** Arsenal com História, Heat → Operações, Comunidade as intel.
4. **B7 screens, B8 `idb-keyval` saves.** B9 is the Baile event and Caramelo as intel. B10 adds Lajeiro and Granadeiro.
   B11 is the PWA.
5. **Hotseat / vs-AI play before any networking (M2).**

**Open design questions:** baque cap per turn; campaign shape (linear vs event-driven); business model (deferred).
