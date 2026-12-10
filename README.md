# Vulgo

*(repository working title: Hood Wars)*

A mobile-first, multiplayer, two-layer strategy game set on a fictional Rio hillside complexo. Heavy, realistic, and Carioca first, with English as an option.

- **Strategic layer:** a simultaneous-turn territory war over 25–40 sectors joined by roads, alleys, rooftop bridges and hidden forest trails.
- **Tactical layer:** when forces clash, the fight drops into a vertical Three.js diorama of that exact block. Defenses are prepared offline. Attacks are fought live, and they're decided mostly by placement, gear and your heroes' experience.
- **Heroes:** named soldiers who level up, earn a *vulgo*, carry their wounds, and have lives back in the comunidade.

📖 **Design bible:** [`docs/GAME_DESIGN.md`](docs/GAME_DESIGN.md)

### Play it on an Android phone

`npm run apk` builds **`apk/vulgo.apk`** (about 0.7 MB). Copy it to the phone, open it, and allow "install unknown
apps" for whichever app opened it (Files, Drive, Chrome). It plays fully offline, landscape and full screen, and
saves the campaign on the phone. **Back** closes the open window the way Esc does. With nothing to close, it sends
the game to the background without quitting, so a fight pauses instead of being lost.

- **What it is:** `android/`, one Activity and one WebView, with no libraries. It runs the same `dist/` build as the
  web, served from inside the APK on `https://appassets.androidplatform.net`. Nothing is fetched from the network.
  The launcher icon is `icon.svg` redrawn as an adaptive vector icon, so still no raster files.
- **What it needs:** JDK 17+, Gradle 8.13+ and the Android SDK (`platforms;android-36`, `build-tools;35.0.0`, with
  `ANDROID_HOME` set or the SDK in its usual folder).
- **Updates:** the APK is debug-signed. A newer build installs over the old one, and keeps the saves, only if it
  was signed with the same key. A build from another machine has a different key, so the phone asks you to uninstall
  first, and that wipes the saved campaign.

### New here? *Primeiro Baque*

Until you've played it (or tapped its ✕), the menu opens with **▶ PRIMEIRO BAQUE**. It's also always in
**? Como jogar**. Tio Nando, an old hand on the radio, walks you through one attack on Largo da Boca à tarde in ten
beats, and each one waits for your own tap:

- **On the planning screen:** pick the Olheiro, put him on the laje he lights up, see how many he spots, use
  *Auto · Pela Escadaria* for the rest of the bonde, then **BORA!**
- **In the fight:** the Ponto, the Sinal, the Reforço, *Avança!*, and then you're on your own.

He holds the clock while he talks, the same stop as Space. His beats are checked before every sim tick, so everyone
who follows him gets the same fight, and they win it by holding the Ponto. A bonde nobody calls loses.
`tests/tutorial.test.ts` plays it through the real sim, including players who tap ahead of him or freelance once he
lets go.

---

## Phase E · *O Complexo*: a big morro, five crews, and you're the smallest

The campaign (**O COMPLEXO** on the menu) is now fought over the **Complexo da Ladeira Torta**: 33 sectors on seven
levels, from the Entradas on the avenue up to the Topo da Antena, with five crews on it. Yours, the **Bonde da
Ladeira**, holds two of them at the foot (Largo da Boca and Beco do Sapo) with four squads and Mira and Gato. You grow
beco by beco.

| ![The whole Complexo](docs/screens/complexo.jpg) | ![The bonde's corner of it](docs/screens/morro.jpg) |
|---|---|

- **The other crews** each play their own way:
  - **Turma do Areal** next door: a peer, opportunist, goes for convoys;
  - **Bonde Novo** in the middle: expansionist, grabs what nobody holds;
  - **Velha Guarda** on the high morro: territorial, sits tight and remembers;
  - **Firma do Valão**, the biggest power, on the asfalto side: picks on small crews and whoever leads.
- **Grudges:** every crew keeps score of who hit it (a capture, a raid, an X9 traced back) and the score cools off
  over time. The Balanço popover shows who has it in for you (*de olho*, *rixa feia*).
- **Fights you're not in** are fought out of sight. The odds come from a model fitted to 2,325 real tactical fights.
  You hear about them in the Crônica and on the radio.
- **Lose your last sector and the bonde is done.** The morro goes on without you. A crew that falls leaves the
  Crônica a line, and so does yours.
- **Winning:** Dono do Morro (15 sectors and the Topo, two mornings running), Domínio (every Boca Principal, or the
  last crew standing) or Respeito when the clock runs out.
- **On screen:** the game opens on your corner. **Morro todo** (or **V**) pulls back over the whole hill, and **Nossa
  área** goes home again. Far badges fold to an icon and a count. Each crew has its own colour on the map, the
  badges, the tug bar and the Balanço table. A rival's convoy or baile across the hill stays out of the title cards.
- **Old saves** carry on as they were, on the 12-sector Morro da Ladeira Torta with two crews.
- **Balance** (`npm run camp:batch -- 60`, every crew played by the AI): the bonde wins 12% and is wiped out in 58%
  (around day 6). Bonde Novo wins 38%, the Firma 27%, the Areal and the Velha Guarda 12% each. Campaigns end around
  day 12 (Dono) to day 16 (Respeito). It's meant to be hard to start small. The 36-cell tactical `sim:batch` matrix is
  unchanged.

## Phase C · AA–AAA polish

Claude, on Gemini's directive (`.colab/PLAN.md` §9). Same rules: no external media, the sim untouched by anything
cosmetic, and the AI-vs-AI balance matrix byte-for-byte where it was.

| | |
|---|---|
| ![Ficha dos Heróis](docs/screens/heroes.jpg) | ![Memorial](docs/screens/memorial.jpg) |

- **C1 · The morro as a diorama:** sculpted hillside, lit facades, Mata Atlântica canopy, typed link ribbons, the
  Carregamento kombi, the baile's lights, Ocupação searchlights (13 scene draw calls).
- **C2 · Consequences that carry:** real squads and kits into every Confronto, the Arsenal's morale and the murals of
  the fallen into the fight, *Sair da vida* in the Ficha, save slots, and a Plano de Defesa you draw per sector.
- **C3 · Readable fights:** labels that never pile up or hide under the HUD, a bleed-out ring on a downed hero, the
  Ponto ring, *PLACA* and perk callouts, a little camera weight, murals and the ambush kombi on the block.
- **C4 · Menus that feel finished:** an SVG Gun Wall (scuffs, never notches), Atenção and Dono meters, a route
  legend, film-bar stingers, Auto-posicionar, desktop keys, a portrait bottom sheet.
- **C5 · The morro's sound:** ambience that follows the screen and the time of day, the baile through the hill, a far
  helicopter and one siren on an Operação, dry foley for every tap.
- **C6 · The morro talks:** a radio after every turn (X9 descoberto, the load taken on the asfalto, the proceder
  broken, the quiet after an Operação, a rifle that earned a name, a hero who walked away), and **Caramelo** running
  from somebody you can't see.
- **C8 · Sign-off:** this gallery, retina and fresh (`npm run shots -- --docs`), a production perf audit, and a
  service worker that now plays offline after the very first visit.

---

## Phase B · M1 *Um Morro*: playable 12-sector campaign

Built on top of Phase A by Gemini (lead) and Claude following `COLLAB.md` and `.colab/PLAN.md` §7. Instant Skirmish (`PARTIU` / `DEFENDER`) remains untouched alongside the full **UM MORRO** campaign. **Still zero external media assets — vector SVG icon and offline PWA included.**

| | |
|---|---|
| ![The strategic morro (since Phase E, the Complexo)](docs/screens/morro.jpg) | ![Arsenal com História](docs/screens/arsenal.jpg) |

- **3D Strategic Morro (`Morro da Ladeira Torta`):** 12 stepped sectors across 5 tiers (*Pé do Morro* to *Topo da Antena*) with typed links (*Acesso, Beco, Pinguela, Laje, hidden Trilha*), miniature Puxadinho-growing favela clusters, animated Rio pipas, Heat/Ocupação rings, raycast picking, and a smooth cubic-eased 3D camera dive straight into each live tactical battle (8 draw calls sharing the single `Stage` renderer).
- **4-phase day cycle & simultaneous secret orders:** *Tarde → Noite → Madrugada → Manhã*. Issue secret *Baques*, troop movements, *Mutirões*, *Arrego*, *Puxadinho*, recruitment, and *Operação* postures; resolve clashes live in the tactical diorama or via Auto-resolve.
- **Persistent Heroes, Embarrassment Vulgos, Perks & Memorial:** named heroes earn XP for doing their job (never kills), carry wounds between turns, pick 1-of-2 tactical perks (all 11 perks active in live battles without altering unperked skirmish balance), earn vulgos from what actually happened, and get sober documentary epilogues in the **Memorial** when they die, get taken, or leave the life.
- **Arsenal com História:** every rifle has a serial number, battle/shot/hit tallies, owner lineage across factions (*de casa, catada, carregamento, mercado, operação*), legendary Carioca nicknames (*O Pregador, Dona Encrenca, Trovoada…*), Atenção-scaled *Mercado Negro*, and Comunidade-mitigated Madrugada seizures.
- **Strategic depth & *proceder*:**
  - **Denúncia:** spend cash + home Comunidade to dump Heat on a visible rival sector — with trust-scaled trace odds that crash your Respeito if word gets out.
  - **Carregamento:** every 3rd Manhã, rifle convoys roll from controlled Entradas along acessos to your Boca Principal and mint new serialized rifles onto the Gun Wall — unless a rival ambushes them first.
  - **Quadra Baile:** host a baile for cash, manpower, trust and a protected turn; breaking *proceder* by attacking an active baile crashes your Comunidade across the whole morro.
- **Offline PWA + Autosave:** IndexedDB campaign persistence (`localStorage` fallback), web app manifest, vector SVG icon, and offline-first Service Worker (`public/sw.js`).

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
- Rojões, radio squelch, a hillside echo, a distant baile, crickets, Caramelo barking somewhere down the beco.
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
- **The morro radio** (campaign): after each turn, the bonde talks about the night's news.
  - *"Vazou que a ligação foi nossa. No morro, X9 é pior que polícia. Agora o X9 somos nós."*
  - *"Ocupação em Largo da Boca. Chamam aquilo de paz. É silêncio com fuzil."*
  - When a hero leaves the life, no jokes: *"Mira entregou o ferro e desceu o morro. Ninguém falou nada."*
- **Caramelo knows:** when the dog bolts from someone you can't see, a paw shows where he ran, two muffled barks,
  and *"Caramelo correu do beco. Tem gente ali."* It's a hunch, not a spot.
- **The street signs:** *Velas e Coroas*; *Jesus volta. A luz não.*

**More to play:** three blocks (*Largo da Boca*, *Quadra do Baile*, *Escadaria do Valão*) from a deterministic
map generator. Time of day changes who sees whom.

## M0 · *Uma Laje*: playable vertical slice

The first milestone in the roadmap (design bible §15). It answers one question: **is placing squads on a vertical block, then fighting a short live battle with a few calls, fun and readable on a phone?**

### What's in it

**Modes**

- **O COMPLEXO (campaign):** a strategic territory war over the 33-sector *Complexo da Ladeira Torta* against four rival crews (the 12-sector *Morro da Ladeira Torta* before Phase E), with live tactical dives, persistent heroes, Arsenal com História, Denúncia, Carregamentos, Bailes, and IndexedDB autosave.
- **PARTIU (skirmish attack):**
  1. Place your squads on the Plano de Ataque. Your Olheiros give live intel: you only see the defenders they can see.
  2. Fight a live 90 s *baque* against one of three AI-run defense plans.
- **DEFENDER (skirmish defense):**
  1. Edit your Plano de Defesa and lock it in.
  2. At 4:12 am the push arrives: *"Ó o baque! Tão subindo na Boca."*
  3. Join live (*Defesa ao vivo*): you get 15 s to turn your squads (not move them) while the attacker deploys, then live calls. Or let the plan run on its own and watch the replay.

**The blocks:** *Largo da Boca*, *Quadra do Baile*, and *Escadaria do Valão* (plus procedural sector maps for all 12 morro sectors).

- Routes up: lit Escadão, dark becos, ladders, pinguelas, and rooftop routes that only Crias can use.
- The Ponto plaza at the top is the objective.

**Squads**

- **4 kits:** Cria, Contenção, Barricadeiro, Olheiro.
- **4 heroes,** each with their own stats, level-up perks, and a once-per-battle Momento: Gato, Mira, Muralha, Tubarão.

**The battle model** (design bible §5.4, §6.5)

- Each squad gets a stance and one if/then Gatilho, set before the fight.
- Mid-battle you have only three tools:
  - **rojões:** *Avança! / Segura! / Recua! / Sinal*. *Segura!* also rallies a squad that's running.
  - **hero Momentos**
  - **one Reforço**

**Realism you can feel in the rules**

- **Line of sight and cover come from the actual geometry.** A low wall covers you from the street, but fire from a laje above ignores it, and a roof edge hides you from anyone directly below.
- **Night combat runs on light and sound.** Streetlights expose you, and muzzle flashes give you away. Unseen gunfire shows up as **?** markers.
- **Downed heroes bleed out in 20 s** unless a squadmate drags them out. The dead stay dead, with a Memorial epilogue card.

**Phone UX**

- Tap to place.
- A facing and reach fan for the selected squad.
- The **Andares** slider peels floors away so you can see and place in the becos.
- Installable offline PWA, haptics, a "reduce flashes" setting, two graphics levels, and safe-area insets. Landscape first.

**Carioca first:** every string starts in Portuguese, and English is an option in Ajustes. Hero text agrees with the hero's gender (*Baleado / Baleada*).

### Run it

```bash
npm install
npm run dev          # http://localhost:5173. Also served on your LAN: open it on your phone.
```

| Command | What it does |
|---|---|
| `npm test` | Vitest (199 tests across 20 suites): sim rules, determinism, purity; mapgen; time of day; banter/Resenha/voice, morro radio, Caramelo intel; persistent heroes & perks; strategic sim (Denúncia/Carregamento/Baile); the Complexo (N crews, grudges, elimination, off-screen fights, legacy saves); Arsenal; IndexedDB storage; audio cues; AO/noise/humanoid; strategic renderer & dive on both morros; decor; Director Cam; tactical readability; UI polish (gun art, stingers, Auto-posicionar); the guided first fight played through the sim |
| `npm run sim:batch -- 20` | **Balance harness:** every AI attack plan vs every defense plan. Add `--map all` and/or `--tod all` |
| `npm run camp:batch -- 60` | **Campaign harness:** whole AI-only campaigns on the Complexo (~23 ms each): who wins and how, who gets wiped out and when, who takes from whom, the bonde's growth by day. `--graph=ladeira-torta` for the old hill |
| `npm run typecheck` | Typechecks the app, then the sim **without DOM types** (the rules can never touch rendering) |
| `npm run shots` | Headless screenshots of every screen (`menu`, `morro`, `complexo`, `arsenal`, deploy, slice, closeup, battle) at both graphics levels + draw calls |
| `npm run build` | Production build + PWA assets (`manifest.webmanifest`, `sw.js`, `icon.svg`) in `dist/` |
| `npm run apk` | The build above, packed into an Android APK at `apk/vulgo.apk` (see *Play it on an Android phone*) |

URL options:
- `?mode=campaign` to jump straight into the campaign (*O Complexo*).
- `?q=low` or `?q=high` for graphics.
- `?speed=4` to fast-forward battles (testing).
- `?map=quadra|valao` and `?tod=tarde|madrugada|manha` to pick the block and the time.
- `?perf=1` for the frame meter.

Keys (desktop): **Space** pauses, **1 2 3** set replay speed (1×/2×/4×), **D** toggles the Director Cam, **Esc**
lets go of the selected bonde, closes the open window (Arsenal, Heróis, Crônica, settings) or folds a campaign popover.
On the Complexo, **V** switches the camera between your turf and the whole morro.

### Code map

```
src/sim/       Pure TS, no DOM, no three.js. Deterministic 30 Hz battle sim, seeded RNG, no transcendental
               math, so the same seed plays out the same on iOS (JavaScriptCore), Android (V8) and a Node server.
  grid.ts      cells → standable nodes, vertical nav graph, baked line-of-sight + cover table, light
  battle.ts    squads, suppression, morale, routs, postures, Gatilhos, rojões, Momentos, Reforço, Ponto,
               time of day, 11 hero perks; per-soldier BattleStats (recorded, never read by the rules)
  heroes.ts    persistent HeroRoster: XP (no kill counts), ranks, wounds, 1-of-2 perks, Memorial epitaphs
  mapgen.ts    deterministic block generator (all 7 sector archetypes, puxadinho, battle scars) with validation
  strategic/   strategic sim for any number of crews: the 33-sector Complexo (complexo.ts, the default) and the
               12-sector M1 hill (morro.ts), graphs.ts (graphOf/setupOf); 4-phase cycle, secret orders,
               intel/X9, Denúncia, Carregamento convoys + ambush, Quadra Baile, grudges, elimination, off-screen
               fights (fitted odds), Arsenal com História, fog-respecting AI with five personalities
src/content/   kits, heroes, maps, plans, signs, vulgos, weapons, factions (each crew's colours); banter.ts (radio,
               grief, morro, Resenha)
src/render/    three.js (single shared WebGLRenderer)
  stage.ts     renderer, camera, Timer, Tier Slicer, applyPreset, setStrategic(), dispose()
  world.ts     tactical diorama: structure, windows, lamps, slicer caps, heightAt()
  strategic.ts 3D strategic morro for any graph (14 objects): HillFrame shapes the hill from the sectors;
               terraces, mini favelas, province shader (40 sectors, 5 crews), pipas, raycast pick, home/overview
               poses, DiveController
  proc/        boot-time generation: noise, surface texture, AO heightfield, box Builder, the humanoid
  materials.ts procedural surfaces (onBeforeCompile), TV windows; lighting.ts presets; post.ts bloom + grade
  timeOfDay.ts Tarde / Noite / Madrugada / Manhã; decor.ts the morro's life; scars.ts the campaign's
               murals and ambushed kombi; directorCam.ts
  units.ts     instanced humanoids posed in the vertex shader; fx.ts tracers, sparks, smoke, debris
src/audio/     Web Audio, no files: cues.ts (pure) + engine.ts (synthesis, hillside echo, baile; menu/morro moods
               by time of day, far helicopter and siren, UI foley)
src/ui/        app, campaign (O Complexo, any morro), arsenal (Gun Wall) + weaponSvg (gun art drawn as inline SVG), stinger
               (campaign title cards), heroesModal, memorial, storage (IndexedDB), deploy (Auto-posicionar),
               battle HUD + radio + desktop keys, push, results, Resenha, tutorial (Primeiro Baque: Tio Nando)
src/i18n/      pt + en UI strings; voice.pt + voice.en (dark/gritty Carioca voice layered on top)
public/        PWA offline manifest.webmanifest, sw.js, and vector icon.svg
android/       Android APK shell: MainActivity.java (full-screen WebView serving dist/ from the APK), vector icon
scripts/       batch.ts (tactical balance), campaign.ts (campaign balance), shots.mjs (screens + draw calls)
```

### Next (from the roadmap)

- **B10b (optional M1 expansion):** Lajeiro & Granadeiro specialist kits.
- **M2 · Guerra:** server-authoritative multiplayer, the Hora do Baque window, real push notifications.
