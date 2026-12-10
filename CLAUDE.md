# Vulgo (repo: Hood-wars)

Follow COLLAB.md.

A mobile-first, multiplayer, two-layer strategy game on a **fictional** Rio hillside complexo.
The strategic layer is a turn-based territory war. The tactical layer is a vertical Three.js battle on one block.
The tone is heavy and realistic. The game is **Carioca Brazilian Portuguese first**, with English as an option.

- **Design bible:** `docs/GAME_DESIGN.md` (v0.4). Decisions so far are in §17. Read the relevant section before
  designing anything new.
- **Run guide and code map:** `README.md`.
- **Status:** M0 · *Uma Laje*, **Phase A · Glow-up**, **Phase B · M1 *Um Morro*** and **Phase C · AA–AAA polish**
  (C1–C6 + C8 sign-off), Gemini's **D1** AAA pass, **T1 · *Primeiro Baque*** (the guided first fight) and **Phase E ·
  *O Complexo*** (the campaign on a 33-sector morro with five crews, the bonde starting smallest) are playable and
  green (built with Gemini leading and Claude co-building through `COLLAB.md`; history in `.colab/`).
  Next is **M2 · Guerra** (and the optional C7 / B10b specialist kits).

## Commands

| Command | Use |
|---|---|
| `npm install` | Deps (Node 20+; developed on 22) |
| `npm run dev` | Vite dev server on :5173 (`--host`, so phones on the LAN can open it) |
| `npm test` | Vitest: 199 tests across 20 suites (sim, heroes, strategic, complexo, bridge, arsenal, storage, banter, render, readability, polish, audio, tutorial) |
| `npm run typecheck` | App tsconfig, then `tsconfig.sim.json`, which has **no DOM lib** |
| `npm run sim:batch -- 20` | Balance harness: 3 AI attack plans × 3 defense plans × N seeds (~40 ms/battle). `--map all`, `--tod all` |
| `npm run camp:batch -- 60` | Campaign harness: whole AI-only campaigns on the Complexo (~23 ms each). `--graph=ladeira-torta`, `--calibrate`, `--tactical`, `--dump=file` |
| `npm run shots` | Headless screenshots of every screen (incl. `morro`, `complexo`, `arsenal`) at both tiers into `shots/`, with draw calls |
| `npm run shots -- --docs` | The README gallery: 10 retina (844×390 @2×) JPEGs at `q=high` into `docs/screens/` (`--fight=N` picks the Resenha's night) |
| `npm run build` | Typecheck + production build + PWA assets to `dist/` |
| `npm run apk` | Build, then pack `dist/` into `apk/vulgo.apk` (needs JDK 17+, Gradle 8.13+, Android SDK platform 36 + build-tools 35; `--no-build` reuses `dist/`) |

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
   - All randomness comes from `battle.rng` (`src/sim/rng.ts`) or `state.rngState` (`src/sim/strategic/`).
   - Iterate arrays in a fixed order.
   - The determinism tests hash the battle and strategic worlds tick by tick / turn by turn.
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
   - **No external media.** No raster image, model, audio or new font files. Generate it in code at boot (vector SVG
     PWA icon only).
   - **Cosmetic randomness never touches `battle.rng`.** Use `visRng`, `BanterRng` or `Math.random` outside the sim.
   - **Decor never suggests cover the sim doesn't have.**
   - **Two tiers.** `q=low` has no composer and no shadows. Keep `clippingPlanes` on custom materials so the Tier
     Slicer works.
   - **Budget:** under 40 scene draw calls in battle at `q=high` (`?perf=1` or `npm run shots`); strategic morro is 8.
   - **No kill counts** in banter or the Resenha, and **no blood** in the FX.

## Architecture

```
src/sim/grid.ts      ASCII map → cells, standable nodes (ground, lajes, tank tops), vertical nav graph
                     (walk/stairs/ladder; Cria-only vault/gap/hop), baked node×node LOS table (0 none,
                     1 partial = head only / in cover, 2 clear), light, zones. Map legend is at the top of the file.
src/sim/path.ts      A* + slot picking
src/sim/battle.ts    Battle: squads, suppression, morale/rout (Segura! rallies), spotting (cones, olheiro 360°,
                     light × time of day, muzzle flash), danger map, postures, Gatilhos, rojão calls, Momentos,
                     Reforço, downed heroes (20 s bleed-out / dragged out), 11 hero perks (B10a), Ponto + 90 s +
                     15 s overtime, events, result. `battle.stats` / `result.stats`: per-soldier tallies (read-only).
src/sim/mapgen.ts    Deterministic block generator (7 archetypes, puxadinho, scars, uphill raids) with validation.
src/sim/heroes.ts    B3 persistent heroes: HeroRoster, applyBattleToHeroes, wounds, perks, Memorial epitaphs.
src/sim/strategic/   Strategic layer for any number of crews (B1, B4, B5, B9a, E1): complexo.ts (E2: the 33-sector
                     Complexo, 5 crews, the default) and morro.ts (the 12-sector M1 hill, kept for old saves);
                     graphs.ts (`graphOf(state)`, `setupOf(graph)`: engine defaults always read the state's graph);
                     engine.ts (4-phase cycle, orders, intel/X9, Operações/Ocupação, Denúncia, Carregamento convoys +
                     ambush, Quadra Baile, grudges, one fight per sector per turn, elimination, N-crew victory,
                     `autoResolveConfronto` on odds fitted to the tactical sim, `migrateMorroState`), arsenal.ts
                     (serialized weapons, legends, looting, seizures, Mercado Negro), ai.ts (5 personalities).
src/content/         kits.ts, heroes.ts, maps/, plans.ts, signs.ts, vulgos.ts, weapons.ts, factions.ts (each crew's
                     map/UI colours and gender); banter.ts (lull banter,
                     grief, the morro reacting, resenha, C6 morro radio `campHeard` + `MorroRadio`, C6 Caramelo
                     `CarameloWatch` — pure, own seeded RNG, i18n keys out).
src/i18n/            pt.ts (source) + en.ts UI strings; voice.pt.ts + voice.en.ts: the bonde's voice, layered on top.
src/render/          stage.ts (renderer, camera, Timer, Tier Slicer, applyPreset, setStrategic, dispose), world.ts,
                     strategic.ts (3D stepped morro for any graph, 14 objects: E3 `HillFrame` shapes the ground,
                     favela, mata, avenue and horizon from the sectors; province shader up to 40 sectors / 5 crews;
                     `overviewPose`/`focusPose`, `scale`/`viewScale` for the stage; raycast pick; DiveController), proc/ (noise,
                     surfaceTexture, ao Heightfield, box Builder, humanoid), materials.ts, lighting.ts,
                     timeOfDay.ts (4 presets), post.ts (q=high), decor.ts, scars.ts (campaign murals + ambush kombi),
                     directorCam.ts, units.ts, fx.ts, perf.ts.
src/audio/           cues.ts (pure: event → gain/pan/low-pass/wet; C5 `moodMix` for the menu/morro/battle
                     ambience by time of day, baile and Operação, `UI_CUES` foley specs) + engine.ts (Web Audio
                     synthesis, no files; `setMood`, `ui(kind)`, `siren()`, C6 `barkCue`; the context is created only on the
                     first tap or key, via `installUnlock()` in `App`).
src/ui/              app.ts (menu + ?mode=campaign + flows), campaign.ts (3D morro on the save's graph, orders,
                     every AI crew's orders, off-screen fights, Confrontos, dive, Crônica, Atenção/Dono meters + route
                     legend, N-crew Balanço, home/whole-morro camera (V), defeat card, folding sector panel / portrait
                     bottom sheet),
                     arsenal.ts (Gun Wall + Mercado Negro), weaponSvg.ts (C4 inline-SVG gun art, pure string),
                     stinger.ts (C4 film-bar stingers: pure `stingersFor` diff + `StingerHost`), radioTicker.ts
                     (C6 morro radio lines under the top bar; waits for stingers, dives, modals), heroesModal.ts
                     (Ficha + perk picker), memorial.ts (B3 Memorial), storage.ts (IndexedDB + localStorage
                     fallback), deploy.ts (Auto-posicionar via `assignTemplate`), battle.ts (HUD, radio + banter,
                     audio + FX, Director Cam, desktop keys, C6 Caramelo intel), labels.ts, result.ts, resenha.ts,
                     tutorial.ts (T1 Primeiro Baque: `TutorialDeploy` reads the planning screen through a
                     `DeployGuide`; `FightCoach` is the pure beat machine `TutorialBattle` wraps as a `BattleGuide`,
                     checked before every tick so it can hold the clock on an exact tick).
public/              B11 offline PWA: manifest.webmanifest, sw.js (zero-dep cache worker), icon.svg (vector).
android/             APK shell: MainActivity.java (one full-screen WebView, no libraries; serves dist/ from the APK's
                     assets on https://appassets.androidplatform.net; Back = Escape, else to background; notch bars),
                     icon.svg as an adaptive vector icon. The app skips the service worker on that host.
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
  - `?mode=campaign` jumps straight into *Um Morro*;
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
- **Time of day counts too.** After B6a (and unchanged after B10a perk wiring), every attack plan on every block is
  within 30–50% at all four times (`npm run sim:batch -- 20 --map all --tod all`). Highest defense hold is 98%.
- **B6a's changes** are AI attack-plan timing only:
  - Quadra becos Reforço at 24 s, Quadra lajes Reforço at 6 s;
  - Valão lajes Reforço at 18 s, Valão becos second Contenção holds until 30 s;
  - Valão escadaria's second wave (Contenção + Cria) waits until 30 s.
- **Uma Laje is unchanged.**
- **`BattleStats` (A7) and unperked hero slots (B10a) changed nothing:** the entire 36-cell matrix is byte-identical.

### Campaign baseline (Complexo, 60 seeds, every crew AI: `npm run camp:batch -- 60`)

| Crew | Wins | Wiped out (avg turn) | Peak / final sectors |
|---|---|---|---|
| Bonde da Ladeira | 12% | 58% (24.7) | 7.5 / 2.4 |
| Turma do Areal | 12% | 45% (29.4) | 8.6 / 3.4 |
| Bonde Novo | 38% | 5% (43.0) | 14.2 / 9.9 |
| Velha Guarda | 12% | 0% | 8.6 / 4.6 |
| Firma do Valão | 27% | 0% | 14.4 / 11.2 |

- Endings: Dono ~day 12, Respeito at day 16 (turn limit 60), Domínio rare. The bonde fights 0/1/2/3/4+ times a turn
  11/31/33/17/7% of the time.
- **Off-screen fights** use `offscreenOdds`, a piecewise-linear model fitted to 2,325 tactical fights
  (`--calibrate --tactical --dump`): predicted 59.7% vs tactical 62% attacker wins. Refit it if kits, plans or
  combat numbers move the `sim:batch` matrix.
- **The legacy hill** (`--graph=ladeira-torta`) plays byte-for-byte as before E1 (checked against the old build).

## Where we left off

**Done**

- **Design bible:** v0.4.
- **M0 · Uma Laje:** full tactical sim and phone client (`PARTIU` / `DEFENDER`).
- **Phase A · Glow-up (A0–A14) + V1:** procedural textures + AO, 4 time-of-day presets + post, shader humanoids, FX,
  Web Audio, dark/gritty Carioca voice (`voice.pt.ts`/`voice.en.ts`) + grief silence + Resenha, decor + Caramelo,
  mapgen + Quadra/Valão, Director Cam.
- **Phase B · M1 Um Morro (B1–B9a, B10a, B11):**
  - B1 strategic sim (12-sector *Morro da Ladeira Torta*, 4-phase day cycle, secret orders, X9 intel, Operações,
    Ocupação, victory conditions, fog-respecting AI);
  - B2 3D Strategic Morro renderer (8 draw calls) + smooth camera dive;
  - B3 persistent heroes, XP without kill counts, wounds, embarrassment vulgos, Memorial;
  - B4 Arsenal com História + B8 IndexedDB persistence;
  - B5+B9a Denúncia (with trace-back), Carregamento convoys + ambush + rifle minting, Quadra Baile + *proceder*;
  - B6a 36-cell balance calibration (all within 30–50%);
  - B7 full M1 Campaign UI (`UM MORRO`, Arsenal Gun Wall, Hero Ficha + perk picker, Crônica, live tactical dives);
  - B10a all 11 hero perks wired into tactical `Battle`;
  - B11 offline PWA (`manifest.webmanifest`, `sw.js`, `icon.svg`) + M1 `docs/screens/` & docs.
- **Phase C · AA–AAA polish (C1–C6 + C8):** C1 diorama morro; C2 bridge & consequences; C3 tactical readability
  (label declutter, bleed rings, callouts, shake, Ponto ring, murals + kombi); C4 menus & campaign UX (SVG Gun Wall,
  Atenção/Dono meters, route legend, Calor bar, stingers, Auto-posicionar, bracket deploy tiles, first-time hints,
  keyboard: Space/1·2·3/D/Esc + global Escape for modals, portrait bottom sheet); C5 audio scape (ambience that
  follows screen, time of day, baile and Operação: day murmur, night crickets, far helicopter, one siren; tactile
  noise/thump foley for tap, order, cancel, turn close, dive, buy, retire); C6 gritty campaign voice (a morro radio
  ticker after each turn: Denúncia clean vs X9 traced, Carregamento arrived vs taken, baile vs proceder broken, the
  madrugada warning, Operação/Ocupação and the quiet after, a rifle crowned Lendária, a somber line when a hero
  leaves the life) and B9b Caramelo intel (when the dog bolts near an enemy you can't see: a paw `?` held on screen,
  two muffled barks, a radio line; 22 s cooldown, silent in grief, battle hash untouched); C8 sign-off (fresh retina
  gallery incl. `heroes.jpg` + `memorial.jpg`; a captured hero no longer posts or gets joked about in the Resenha;
  desktop key hints fade after 12 s and labels steer clear of them; the service worker precaches the hashed bundle
  and fonts, so one visit is enough to play offline).
- **T1 · Primeiro Baque** (Claude): Tio Nando's guided first attack, ten beats that each wait for the player's tap.
  The menu strip shows until it's played or dismissed (`vulgo.tutorial` in localStorage), and it's also in the guide.
  Planning screen: Olheiro → the lit laje (cell 8,3, pin + glow) → what he sees → Auto · Pela Escadaria → BORA!. Fight
  (Largo da Boca à tarde vs Fecha a Entrada, seed 180): Ponto → Sinal → Reforço → Avança! → on your own, with the
  clock held at each call. Auto in the tutorial keeps hand-placed squads and matches the rest by squad id first. Calls
  made during a hold go to the whole bonde. Following him wins on the Ponto and the Olheiro lives; skipping the calls
  loses. Changing the map, plans, kits or combat numbers can change that fight: if `tests/tutorial.test.ts` fails,
  re-pick `TUTORIAL.seed` (and maybe `lookout`).
- **Phase E · O Complexo** (Claude, the human's direction: a BIG morro with many factions and areas, the player a
  small gang that grows):
  - E1 N-crew sim (any number of crews, per-graph setup, grudges, elimination, N-crew victory, fitted off-screen
    fights, AI personalities, save migration);
  - E2 the 33-sector *Complexo da Ladeira Torta* over 7 tiers with Bonde da Ladeira (2 sectors), Turma do Areal,
    Bonde Novo, Velha Guarda and Firma do Valão, plus 11 neutral sectors;
  - E3 a renderer for any graph (`HillFrame`);
  - E4 the campaign UI for five crews (home/whole-morro camera, Balanço table with rixa, defeat card, quieter
    stingers);
  - E5 `camp:batch`.
  - Old saves migrate and stay on the 12-sector hill.
- **Checks:** 199 tests green across 20 suites, `typecheck` (app + sim) clean, Vite build clean, the 36-cell
  `sim:batch` matrix identical to the baseline above. Production build at `q=high` (C8 audit): menu 32 scene draws,
  morro 13, deploy 31, battle 30; service worker `activated`, offline reload boots, 0 console errors, 0 failed
  requests. The Complexo morro is also 13 scene draws at `q=high` (~4,200 houses, 245k triangles).
- **Android APK** (`npm run apk`, `android/`): a 0.7 MB debug-signed WebView shell (minSdk 26, targetSdk 36). Checked
  headless by serving `dist/` exactly as `MainActivity` does: boots with 0 errors, no request leaves the app, no
  service worker, and Back closes the top window. The audio engine now suspends while the page is hidden (APK and
  PWA alike).

**Known gaps**

- **Not tested on a real phone:** real-device FPS and audio mix remain unmeasured. Run `?perf=1` and listen. The APK
  has only been verified headless, not on a device.
- **APK signing:** builds are signed with the building machine's debug key, so an APK from another machine or session
  can't update an installed one without an uninstall, which wipes the campaign save. A fixed sideload key would fix
  it, but it hasn't been decided where that key would live.
- **The Carioca voice** (`src/i18n/voice.pt.ts`) needs a native review.
- **Portrait** works (campaign panel is a bottom sheet since C4) but stays landscape-first by design.
- **The Complexo on a real phone:** ~4,200 instanced houses and a 33-province shader loop are unmeasured on device.
  If it's slow, thin `fillFavela` on big frames before touching the shader.
- **Rival crews have no named heroes** yet (only the bonde's and the Firma's four), and AI-vs-AI fights don't touch
  the Arsenal.
- **Optional remaining M1 item:** C7 / B10b (Lajeiro & Granadeiro specialist kits) and ammo counters.
- **Next milestone — M2 · Guerra:** server-authoritative multiplayer, Hora do Baque window, real push notifications.
