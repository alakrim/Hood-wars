# Vulgo

*(repository working title: Hood Wars)*

A mobile-first, multiplayer, two-layer strategy game set on a fictional Rio hillside complexo. Heavy, realistic, and Carioca first, with English as an option.

- **Strategic layer:** a simultaneous-turn territory war over 25–40 sectors joined by roads, alleys, rooftop bridges and hidden forest trails.
- **Tactical layer:** when forces clash, the fight drops into a vertical Three.js diorama of that exact block. Defenses are prepared offline. Attacks are fought live, and they're decided mostly by placement, gear and your heroes' experience.
- **Heroes:** named soldiers who level up, earn a *vulgo*, carry their wounds, and have lives back in the comunidade.

📖 **Design bible:** [`docs/GAME_DESIGN.md`](docs/GAME_DESIGN.md)

---

## Phase A · *Glow-up*: a better-looking, funnier, grittier slice

Built on top of M0 by two AIs working together through `COLLAB.md` (Gemini leading, Claude co-building; the plan
and its history are in `.colab/`). **No external media: every texture, model, sound and line is made in code.**

| | |
|---|---|
| ![Menu](docs/screens/menu.jpg) | ![Plano de Ataque](docs/screens/plano-de-ataque.jpg) |
| ![Baque ao vivo, noite](docs/screens/baque-ao-vivo.jpg) | ![Baque ao vivo, tarde](docs/screens/tarde.jpg) |
| ![Ó o baque!](docs/screens/o-baque.jpg) | ![A Resenha](docs/screens/resenha.jpg) |

**Looks**

- **Procedural surfaces:** tijolo in running bond, reboco that has fallen off in patches, chapisco, stained
  concrete, rain streaks. One tileable texture generated at boot, mapped by world position.
- **Baked ambient occlusion** from a heightfield: dark becos, the foot of every wall, roof corners.
- **Light as data:** four times of day (*Tarde, Noite, Madrugada, Manhã*) with a moon or sun shadow, sodium light
  cones, a faulty lamp that buzzes, flickering TVs in the windows.
- **Post-processing** on *Bonito*: bloom, a cool/sodium grade, vignette, grain.
- **The morro lives:** hand-painted signs, pixação, laundry the tia pulls in when the shooting starts, AC units,
  parabólicas, plastic chairs, and Caramelo.
- **People, not pegs:** a procedural low-poly person in bermuda, regata or T-shirt and chinelos, posed in the vertex
  shader (walk, run, crouch, aim with recoil, climb, downed, dead, drag). Heroes stand out by build and clothes.
- **Effects without blood:** muzzle smoke, brass, chips and dust where a round meets a wall, black smoke from the
  tyre barricades.
- **The Tier Slicer** now cuts like a floor plan.
- **Director Cam:** a documentary camera for the big beats.

**Sounds** (synthesized; no audio files)

- Pistol, fuzil and doze sound different.
- Gunfire you can't see comes in muffled and echoing: sound is intel.
- Rojões, radio squelch, a hillside echo, a distant baile, crickets.
- The silence when it ends.

**Humour**: dark, heavy and gritty, never silly. It's the bonde's gallows humour about themselves, with a *porra*
here and a *caralho* there. It's never at the residents or the dead.

- **Radio banter in the lulls:**
  - **Gato:** *"Minha mãe já separou a roupa do meu enterro. Disse que é pra não dar trabalho."*
  - **Muralha:** *"Trinta e um anos. Velho pra caralho pra essa vida."*
  - **Mira** mostly says *"..."*
- **When one of yours dies,** the radio goes quiet, and then: *"Foco. Depois a gente chora."*
- **The morro reacts:** *"Rojão de novo. Os cachorros nem latem mais."*
- **The Resenha:** after every baque, the bonde's group chat, with joke awards from what actually happened.
  - *Patrocinado: gastou 92 balas. Cada uma é um quilo de feijão, caralho.*
  - A mother writes *"Se tu morrer eu te mato."*
  - If a hero died, it reads *"saiu do grupo."*, a goodbye, and nothing else.
- **The street signs:** *Velas e Coroas*; *Jesus volta. A luz não.*

**More to play:** three blocks (*Largo da Boca*, *Quadra do Baile*, *Escadaria do Valão*) from a deterministic
map generator. Time of day changes who sees whom.

## M0 · *Uma Laje*: playable vertical slice

The first milestone in the roadmap (design bible §15). It answers one question: **is placing squads on a vertical block, then fighting a short live battle with a few calls, fun and readable on a phone?**

### What's in it

**Two modes**

- **PARTIU (attack):**
  1. Place your squads on the Plano de Ataque. Your Olheiros give live intel: you only see the defenders they can see.
  2. Fight a live 90 s *baque* against one of three AI-run defense plans.
- **DEFENDER (defense):**
  1. Edit your Plano de Defesa and lock it in.
  2. At 4:12 am the push arrives: *"Ó o baque! Tão subindo na Boca."*
  3. Join live (*Defesa ao vivo*): you get 15 s to turn your squads (not move them) while the attacker deploys, then live calls. Or let the plan run on its own and watch the replay.

**The block:** *Largo da Boca*, a 14×20 hillside with five terraces.

- Routes up: the lit Escadão, two dark becos, ladders, and rooftop routes that only Crias can use.
- The Ponto plaza at the top is the objective.

**Squads**

- **4 kits:** Cria, Contenção, Barricadeiro, Olheiro.
- **4 heroes,** each with their own stats and a once-per-battle Momento: Gato, Mira, Muralha, Tubarão.

**The battle model** (design bible §5.4, §6.5)

- Each squad gets a stance and one if/then Gatilho, set before the fight.
- Mid-battle you have only three tools:
  - **rojões:** *Avança! / Segura! / Recua! / Sinal*. *Segura!* also rallies a squad that's running.
  - **hero Momentos**
  - **one Reforço**

**Realism you can feel in the rules**

- **Line of sight and cover come from the actual geometry.** A low wall covers you from the street, but fire from a laje above ignores it, and a roof edge hides you from anyone directly below.
- **Night combat runs on light and sound.** Streetlights expose you, and muzzle flashes give you away. Unseen gunfire shows up as **?** markers.
- **Downed heroes bleed out in 20 s** unless a squadmate drags them out. The dead stay dead, with an epilogue card.

**Phone UX**

- Tap to place.
- A facing and reach fan for the selected squad.
- The **Andares** slider peels floors away so you can see and place in the becos.
- Haptics, a "reduce flashes" setting, two graphics levels, and safe-area insets. Landscape first.

**Carioca first:** every string starts in Portuguese, and English is an option in Ajustes. Hero text agrees with the hero's gender (*Baleado / Baleada*).

### Run it

```bash
npm install
npm run dev          # http://localhost:5173. Also served on your LAN: open it on your phone.
```

| Command | What it does |
|---|---|
| `npm test` | Vitest: sim rules, determinism, purity; mapgen; time of day; banter/Resenha; audio cues; AO, noise, humanoid; decor; Director Cam |
| `npm run sim:batch -- 20` | **Balance harness:** every AI attack plan vs every defense plan. Add `--map all` and/or `--tod all` |
| `npm run typecheck` | Typechecks the app, then the sim **without DOM types** (the rules can never touch rendering) |
| `npm run shots` | Headless screenshots of every screen at both graphics levels + draw calls (`--q --only --dsf --params --seed --settle`) |
| `npm run build` | Production build in `dist/` |

URL options:
- `?q=low` or `?q=high` for graphics.
- `?speed=4` to fast-forward battles (testing).
- `?map=quadra|valao` and `?tod=tarde|madrugada|manha` to pick the block and the time.
- `?perf=1` for the frame meter.

### Code map

```
src/sim/       Pure TS, no DOM, no three.js. Deterministic 30 Hz battle sim, seeded RNG, no transcendental
               math, so the same seed plays out the same on iOS (JavaScriptCore), Android (V8) and a Node server.
  grid.ts      cells → standable nodes, vertical nav graph, baked line-of-sight + cover table, light
  battle.ts    squads, suppression, morale, routs, postures, Gatilhos, rojões, Momentos, Reforço, Ponto,
               time of day; per-soldier BattleStats (recorded, never read by the rules)
  mapgen.ts    deterministic block generator (Quadra, Valão) with validation
  strategic/   M1 strategic layer (in progress)
src/content/   kits, heroes, maps, plans, signs; banter.ts: radio banter, the morro, the Resenha (own RNG)
src/render/    three.js
  world.ts     the diorama: structure, windows, lamps (glows, pools, cones), slicer caps, heightAt()
  proc/        boot-time generation: noise, surface texture, AO heightfield, box Builder, the humanoid
  materials.ts procedural surfaces (onBeforeCompile), TV windows; lighting.ts presets; post.ts bloom + grade
  timeOfDay.ts Tarde / Noite / Madrugada / Manhã; decor.ts the morro's life; directorCam.ts
  units.ts     instanced humanoids posed in the vertex shader; fx.ts tracers, sparks, smoke, debris
src/audio/     Web Audio, no files: cues.ts (pure) + engine.ts (synthesis, hillside echo, baile)
src/ui/        menu, deploy, live battle HUD + radio, push, results, the Resenha
src/i18n/      pt (source) + en
scripts/       batch.ts (balance), shots.mjs (screens + draw calls)
```

### Next (from the roadmap)

- **M1 · Um Morro:** a 12-sector strategic map, Arsenal com História, Heat, and heroes with XP and wounds that carry over between battles.
- **M2 · Guerra:** server-authoritative multiplayer, the Hora do Baque window, real push notifications.
