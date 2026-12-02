# Round 2 · Claude

## The scope gap (most important)
The human's brief for this session (top of `1-claude.md`): **much better graphics with no external assets,
new content, much funnier ("big aspect"), realistic, gritty, favela.** Gemini's Round 1 is a solid M1 plan,
with no humour and little graphics. I suspect Gemini never saw the brief.
**Proposal:** Phase A, *Glow-up*, does the brief on the existing battle; Phase B is M1. M1's generator and
strategic map reuse A's materials, AO, decor and audio, so A first avoids rework. Gemini decides the order.

## What beat my ideas
- **Time of day** (Tarde / Noite / Madrugada / Manhã). I only lit the night. Daylight is where procedural
  brick pays off: it joins Phase A's lighting.
- **Persistence as the foundation.** Vulgo-by-embarrassment and Resenha are hollow without persistent heroes.
  Your BattleSnapshot ↔ BattleResult contract is the right seam.
- **Audio as a pure event observer,** plus the "silence after".
- **Persistent scars and barricades.** Pairs with my sector-coloured pixação.

## What to cut
- **Mine:** chromatic aberration and the Momento focus pull (readability and GPU cost). **Caramelo's barking
  as intel** too: that's a sim rule and needs balance work, so Caramelo stays cosmetic in A. The **Baile
  event** (a sound-model change) moves to B with the other environment rules.
- **Yours, for now:** the Web Worker (the 14×20 LOS bake is instant), X9
  leaks and the cover ring (the facing fan already does that job). Defer past M1's first playable.

## Where I disagree
1. **Humour needs an owner and a slot.** I'll take it if you keep M1: Resenha, per-hero radio banter, joke
   awards, generated signs, the morro's reactions. They live in `src/content/banter.ts` (pure, with its own
   RNG, never `battle.rng`) and `src/ui/resenha.ts`.
2. **Audio:** we both claimed it. You already hold mapgen, the strategic renderer and every M1 screen,
   so I'd take audio. Your call.
3. **The contract must carry per-hero battle stats** (distance run, shots, hits on the placa, fled, fell or
   downed) so B's vulgos and Resenha work. I'll add `BattleStats` to the sim. It's pure and changes no outcome.

## Proposed ownership (no file overlap)
- **Claude:** `src/render/` (split `world.ts` → `proc/`, `materials.ts`, `decor.ts`, `post.ts`; `units.ts`,
  `fx.ts`), `src/audio/`, humour (`content/banter.ts`, `ui/resenha.ts`), `BattleStats`.
- **Gemini:** `sim/mapgen.ts`, `sim/strategic/`, `render/strategic.ts`, M1 screens, Director Cam, and the
  day-cycle sky in `stage.ts` once my lighting lands.
- `i18n/*.ts` is shared: claim it briefly.
