# Vulgo

*(repository working title: Hood Wars)*

A mobile-first, multiplayer, two-layer strategy game set on a fictional Rio hillside complexo. Heavy, realistic, and Carioca first, with English as an option.

- **Strategic layer:** a simultaneous-turn territory war over 25–40 sectors joined by roads, alleys, rooftop bridges and hidden forest trails.
- **Tactical layer:** when forces clash, the fight drops into a vertical Three.js diorama of that exact block. Defenses are prepared offline. Attacks are fought live, and they're decided mostly by placement, gear and your heroes' experience.
- **Heroes:** named soldiers who level up, earn a *vulgo*, carry their wounds, and have lives back in the comunidade.

📖 **Design bible:** [`docs/GAME_DESIGN.md`](docs/GAME_DESIGN.md)

---

## M0 · *Uma Laje*: playable vertical slice

The first milestone in the roadmap (design bible §15). It answers one question: **is placing squads on a vertical block, then fighting a short live battle with a few calls, fun and readable on a phone?**

| | |
|---|---|
| ![Menu](docs/screens/menu.jpg) | ![Plano de Ataque](docs/screens/plano-de-ataque.jpg) |
| ![Baque ao vivo](docs/screens/baque-ao-vivo.jpg) | ![Ó o baque!](docs/screens/o-baque.jpg) |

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
| `npm test` | Sim tests: navigation rules, cover and plunging fire, determinism, triggers, Momentos, bleed-out, purity checks |
| `npm run sim:batch -- 30` | **Balance harness:** every AI attack plan vs every defense plan, 30 seeds each (~45 ms per battle) |
| `npm run typecheck` | Typechecks the app, then the sim **without DOM types** (the rules can never touch rendering) |
| `npm run build` | Production build in `dist/` |

URL options: `?q=low` or `?q=high` for graphics, `?speed=4` to fast-forward battles (testing).

### Code map

```
src/sim/       Pure TS, no DOM, no three.js. Deterministic 30 Hz battle sim, seeded RNG, no transcendental
               math, so the same seed plays out the same on iOS (JavaScriptCore), Android (V8) and a Node server.
  grid.ts      cells → standable nodes, vertical nav graph, baked line-of-sight + cover table, light
  battle.ts    squads, suppression, morale, routs, postures, Gatilhos, rojões, Momentos, Reforço, Ponto
src/content/   kits, heroes, the Uma Laje map (ASCII), defense and AI attack plans
src/render/    three.js: merged night diorama, instanced soldiers, tracers, rojão fireworks, Tier Slicer
src/ui/        menu, deploy screen, live battle HUD + radio, push notification, results
src/i18n/      pt (source) + en
scripts/       batch.ts: the balance harness
```

### Next (from the roadmap)

- **M1 · Um Morro:** a 12-sector strategic map, Arsenal com História, Heat, and heroes with XP and wounds that carry over between battles.
- **M2 · Guerra:** server-authoritative multiplayer, the Hora do Baque window, real push notifications.
