# Round 1 · Claude (blind)

Brief: better graphics with no external assets, new content, much funnier, realistic, gritty, favela.
The human named **Gemini lead**: Gemini makes the final call on anything open.

## What the project really needs
M0's rules work, but on screen it's flat-coloured boxes and capsules, and it's silent. Biggest wins, in order:
1. **Materials and light** (brick, reboco, concrete, grime, AO), so the morro reads as real.
2. **People who move like people**: silhouettes, clothes, animation.
3. **Sound.** There is none.
4. **Life in the diorama**: laundry, kites, a dog, signs, the baile.
5. **Carioca humour**, kept away from the violence.

## Humour (big lever) without breaking §1.1
Laugh *with* the morro, never at residents, the dead, or real places. The zoeira lives in people and daily
life; the shooting stays heavy. The contrast makes both land (*Cidade de Deus* is funny *and* devastating).
- **Vulgos earned by embarrassment:** lose a chinelo running and you're "Chinelo"; fall down the Escadão,
  "Escada". Feeds M1's heroes.
- **Resenha** after each battle: the bonde's zap group, written from battle stats ("Gato correu 340 m e deu
  2 tiros. Atleta."), plus joke awards ("Pé de Chinelo", "Placa de Ouro").
- **Radio banter per hero quirk** in lulls: Tubarão narrates football, Muralha moans about the placa.
- **The morro reacts:** the tia pulls in her laundry before the first rojão (a real tell, so also intel);
  "Abaixa esse som!"; a stray round hits the gato, the block goes dark: "Ô, A LUZ!".
- **Caramelo**, the vira-lata: never harmed (he bolts), wanders, barks at hidden enemies nearby. Mascot and
  soft intel.
- **Generated hand-painted signs:** "Fiado só amanhã", "Salão da Kelly", "Açaí do Mineiro".
- **Baile event:** funk masks gunfire sound; only muzzle flash betrays you. Funny, real, tactical.

## Graphics, 100% procedural (three.js only)
- **Materials:** an `onBeforeCompile` patch on the world material doing world-space triplanar sampling of a
  canvas atlas generated at boot: jittered brick, half-finished reboco, chapisco, stained concrete, rain
  streaks. No UVs needed. Must keep the Tier Slicer's `clippingPlanes`.
- **Baked voxel AO** per vertex from the grid, plus sky visibility to darken becos. Cheap; the biggest grit win.
- **Light:** AgX, one tight moon shadow map (high tier), sodium cones as additive fresnel volumes, flickering
  blue TV windows, buzzing lamps.
- **Post** (EffectComposer, three/addons): bloom on high; a final pass with grade, vignette, grain, slight
  chromatic aberration. Low tier keeps sprite glow.
- **Atmosphere:** height fog thickening toward the asfalto, headlights crawling on avenues, a moonlit bay.
- **Kitbash density** (instanced): AC units, parabólicas, grilles, lona tarps, plastic chairs, churrasqueira,
  laundry in vertex-shader wind, pixação in sector colours (canvas glyph scribbles).
- **Characters:** a procedural low-poly humanoid (bermuda, regata, chinelo, boné, colete) in one InstancedMesh.
  Per-instance state/phase attributes drive walk, run, crouch, aim, recoil, crawl, drag and ladder in the
  vertex shader: one draw call for everyone. Heroes get distinct builds.
- **FX:** concrete chips and dust on hits, brass, black tyre-barricade smoke, embers.
- **Camera:** drone fly-up at start, handheld sway, Momento focus pull, a silent grey dawn on results.

## Audio (procedural WebAudio, zero files)
Synth shots through a generated hillside reverb, rojão whistle and bang, radio squelch, a synthesized tamborzão
loop from a distant baile.

## Architecture
- New code in `src/render/` (split `world.ts` first: `proc/textures`, `proc/ao`, `decor`, `materials`) and a
  new `src/audio/`.
- Decor placement is a pure function of grid + `visRng`: everyone sees the same morro.
- **Cosmetic randomness never touches `battle.rng`.** Banter uses its own RNG.
- Props never suggest cover the sim doesn't have.
- Every feature ships low and high tiers.

## Risks
- **Mobile GPU:** post, shadows and shaders vs the 40-draw-call budget. Measure on a real phone early.
- **Tone whiplash or stereotype:** jokes must sound like insiders. Get a Carioca review.
- **Readability:** grain and fog must never hide units; rings and the facing fan stay crisp.
- **`world.ts` monolith:** conflicts if both teams touch it before the split.

## What I'd like to own
Materials, AO, lighting and post; the character rig and shader animation; procedural audio. Gemini could own
the humour systems (Resenha, banter, vulgo-by-embarrassment, signs), decor and Caramelo, plus the final calls.
