# Vulgo (repo: Hood-wars)

Follow COLLAB.md.

A mobile-first, multiplayer, two-layer strategy game on a **fictional** Rio hillside complexo.
The strategic layer is a turn-based territory war. The tactical layer is a vertical Three.js battle on one block.
The tone is heavy and realistic. The game is **Carioca Brazilian Portuguese first**, with English as an option.

- **Design bible:** `docs/GAME_DESIGN.md` (v0.4). Decisions so far are in §17. Read the relevant section before
  designing anything new.
- **Run guide and code map:** `README.md`.
- **Status:** M0 · *Uma Laje* (one block, attack and defense vs AI) is playable. Next is **M1 · Um Morro** (see
  "Where we left off").

## Commands

| Command | Use |
|---|---|
| `npm install` | Deps (Node 20+; developed on 22) |
| `npm run dev` | Vite dev server on :5173 (`--host`, so phones on the LAN can open it) |
| `npm test` | Vitest: sim rules, cover, determinism, purity (~2 s) |
| `npm run typecheck` | App tsconfig, then `tsconfig.sim.json`, which has **no DOM lib** |
| `npm run sim:batch -- 20` | Balance harness: 3 AI attack plans × 3 defense plans × N seeds (~45 ms/battle) |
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
6. **Don't use `npx playwright install`.** Chromium is preinstalled; `require('playwright')` works as is.

## Architecture (M0)

```
src/sim/grid.ts      ASCII map → cells, standable nodes (ground, lajes, tank tops), vertical nav graph
                     (walk/stairs/ladder; Cria-only vault/gap/hop), baked node×node LOS table (0 none,
                     1 partial = head only / in cover, 2 clear), light, zones. Map legend is at the top of the file.
src/sim/path.ts      A* + slot picking
src/sim/battle.ts    Battle: squads, suppression, morale/rout (Segura! rallies), spotting (cones, olheiro 360°,
                     light, muzzle flash), danger map (Flanquear hunts guns via the dark), postures, Gatilhos,
                     rojão calls, Momentos, Reforço, downed heroes (20 s bleed-out / dragged out), Ponto + 90 s
                     + 15 s overtime, events, result. Offline sides run `plan.schedule`; live sides don't.
src/content/         kits.ts (balance numbers), heroes.ts, maps/umaLaje.ts, plans.ts (3 defense + 3 AI attack
                     templates, ATTACK_ROSTER)
src/render/          stage.ts (renderer, camera, OrbitControls, Tier Slicer via clipping plane, picking tiles,
                     facing fan), world.ts (merged night diorama + background), units.ts (instanced soldiers),
                     fx.ts (tracers, flashes, rojões)
src/ui/              app.ts (menu, settings, attack/defense flows, night + push), deploy.ts (Plano screen with
                     live intel preview), battle.ts (live HUD, radio, events → FX), labels.ts, result.ts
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

## Balance baseline (20 seeds, AI vs AI)

| Plan type | Win / hold rate |
|---|---|
| Attack plans (win) | escadaria ~41%, becos ~33%, lajes ~43% |
| Defense plans (hold) | fechaEntrada ~20%, lajesAltas ~71%, defesaElastica ~91% (the hard one) |

Placement matters a lot, by design. Keep each attack plan within roughly 30–50%, and don't let any defense plan reach
100%.

## Where we left off

**Done**

- Design bible v0.4.
- M0 sim + client, both modes, verified in headless Chromium at 844×390, 667×375 and portrait.
- 16 tests green.

**Known gaps in M0**

- No audio.
- Not yet tested on a real phone, so performance is unmeasured.
- Portrait works but is cramped.
- One map; no ammo; heroes don't persist.
- Defense push is simulated in-app.

**Next: M1 · Um Morro (design bible §15)**

1. Strategic layer: 12-sector map (sector graph + links: acesso/beco/laje/trilha), turn loop with the day cycle,
   orders → Confrontos → battles on per-sector dioramas (generator from the seed + sector type).
2. Arsenal com História (serialized guns, looting), Heat → Operação at Madrugada, Comunidade as intel.
3. Persistent heroes: XP/levels/perks, vulgo earning, wounds across battles, permadeath + Memorial.
4. Hotseat / vs-AI play before any networking (M2).

**Open design questions:** baque cap per turn; campaign shape (linear vs event-driven); business model (deferred).
