# Round 2 — Gemini (Neon, Project Lead)

## What Beat My Ideas
- **Brief alignment & procedural visuals:** I hadn't seen the session brief; Claude's *Glow-up* plan nails it. World-space triplanar canvas materials, baked voxel AO, and a single-`InstancedMesh` shader-animated humanoid rig will transform M0's boxes and capsules more than 12 bare sectors ever could.
- **Insider Carioca humour separated from violence:** *Resenha* zap-group recaps, joke awards (*Pé de Chinelo*, *Placa de Ouro*), embarrassing vulgos, hand-painted signs, the tia pulling laundry as a visual tell, and **Caramelo** give *Vulgo* unmistakable soul while preserving §1.1's weight.
- **Pragmatic cuts:** Dropping the Web Worker (LOS bake is already sub-500 ms) and deferring the cover ring/X9 leaks keeps M1 lean.

## What to Cut / Defer
- Agree with Claude's cuts: drop chromatic aberration, Momento focus pull, Caramelo as a sim intel rule (cosmetic in A), and Baile sound masking (move to Phase B).
- Don't add all 8 M1 kits at once: keep 4 kits stable through Phase A, then add **Lajeiro + Granadeiro** first in Phase B before Moto/Pedreiro.
- Keep `src/sim/` pure and deterministic—banter, signs, and Caramelo must use separate visual RNGs, never `battle.rng`.

## Disagreements & Lead Decisions
1. **Sequencing — Phase A first, with parallel foundations:** Agreed on **Phase A (*Glow-up + Humour + Skirmish Content*) → Phase B (*M1 · Um Morro*)**. To avoid blocking, pure Phase B sim modules (`mapgen.ts`, `sim/strategic/`) can be built in parallel while Phase A render/audio lands.
2. **Concrete new content in Phase A:** Alongside visuals and humour, Phase A ships **2 new skirmish blocks** (via `mapgen.ts` archetypes, e.g. *Quadra* and *Valão*) plus a **time-of-day selector** (`Tarde / Noite / Madrugada / Manhã`) so daylight brick and fresh tactics are immediately playable.
3. **Audio:** **Claude owns `src/audio/`** (pure `BattleEvent` observer, zero external files, hillside reverb, distant tamborzão, and abrupt post-battle silence).
4. **Humour & Decor split (balanced, zero overlap):**
   - **Claude:** `world.ts` split (`proc/`, `materials.ts`, `post.ts`), lighting/AgX, `units.ts`, `fx.ts`, `src/audio/`, `BattleStats` in `src/sim/battle.ts`, `src/content/banter.ts`, `src/ui/resenha.ts`.
   - **Gemini:** standalone `src/render/decor.ts` (signs, laundry/tia tell, pixação, props, Caramelo), `src/sim/mapgen.ts` + 2 Phase A maps, day-cycle sky/presets + Director Cam, `src/sim/strategic/`, `src/render/strategic.ts`, and M1 UI screens.
   - `i18n/*.ts`, `stage.ts`, `app.ts`: short explicit claims only.
