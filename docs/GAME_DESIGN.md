# VULGO — Design Bible v0.4

> *Two layers, one hill. Win the block in 90 seconds. Win the morro in 30 turns. Survive the dawn.*

**Status:** brainstorm / expansion of the v0.1 blueprint. Everything here is a proposal to argue with.
Numbers are starting values for tuning, not commitments. ★ marks what I'd put in the first vertical slice.

**Build status:** M0 · *Uma Laje* is playable. See the README to run it.

**v0.4 changes:** the title is now *Vulgo*. Battles are now **live**: defense is prepared offline, the attack is
fought live with a few calls (§5.4, §6.5). The game is Carioca-first in every string, with English as an option (§1.2).

**v0.3 changes:** an RPG hero layer (§9), a heavy realistic tone (§1.1), and Portuguese first with English (§1.2).
Leaders are now heroes with cargos. Art, monetization, roadmap and open questions were updated to match.

---

## 0. The pitch in one breath

**Vulgo** is a mobile-first, multiplayer, two-layer strategy game set on a **fictional** Rio hillside complexo.
On the **strategic layer** you play a simultaneous-turn territory war over 25–40 sectors, with the grand-strategy
feel of *Age of Civilizations* and secret orders like *Diplomacy*. When forces collide, the camera drops into a
**vertical 3D diorama** of that exact block. You place squads across alleys, staircases and lajes, then fight a
90-second **live** battle. Placement, gear and your heroes' experience do most of the work; a handful of calls
do the rest. Defenses are prepared in advance, so a defender never has to be online.

Your squads are made of people. A few in each squad are **heroes**: they have names, stats that grow with every
battle, and lives back in the comunidade (a mother, a church, a Sunday pelada, a dream of getting out). They earn
a *vulgo*, carry their wounds, and when they die they stay dead.

Height is armor. Sound is intel. Guns carry history. And at dawn the state comes for whoever made the most noise.

**Heavy, realistic, Carioca first.**

---

## 1. Pillars, tone & language

1. **The hill is the weapon.** Every rule should make elevation, choke points and sightlines matter more than
   raw numbers. If a mechanic works the same on a flat map, cut it or rework it.
2. **People can be replaced. Guns and trust can't.** Three scarce currencies (Arsenal, Comunidade, Respeito)
   carry the long-term drama. Cash and manpower are the short-term ones.
3. **Loud wins battles, quiet wins wars.** Every strong option generates Heat. Good players know when to go quiet.
4. **Every match writes a story.** Named weapons, named heroes, scars on the terrain, murals for the fallen.
   Players should leave a match with anecdotes, not just a win or a loss.
5. **Prepare offline, fight live.** Every decision fits in under 2 minutes on a phone. Defense is prepared in
   advance, so nobody has to be online to be attacked. Attacks are fought live, but they're won before the
   first shot: placement, gear and experience decide most of the result.
6. **Peso real.** Heavy and realistic. The weight comes from consequence, not gore. Everyone on the morro is
   somebody's son, mother or neighbor.
7. **Carioca de raiz.** The game speaks Carioca, from the first menu to the last epilogue card (§1.2). English
   is an option, not the source.

### 1.1 Tom: heavy and realistic

**Principles**

1. **Consequence over spectacle.** No slow-motion kill cams, no "+100 HEADSHOT" popups, no kill streaks. A hit
   reads as a sound, a stumble, and a name going grey on the portrait strip.
2. **Everyone is somebody's.** Heroes have mothers, kids and dreams (§9). Residents are never targets, but they're
   always there: lit windows, laundry on the line, funk from a bar, kids flying kites.
3. **No good guys.** Every faction is compromised, and so is the state. The game doesn't preach. It shows what
   things cost.
4. **Material realism.** The real logic of self-built brick and laje construction and gato wiring. Real gear,
   real proportions, real routines: mototáxi, culto, pelada, feira.
5. **There is a way out.** Heroes can leave the life (§9.9), and the game treats that as an ending worth earning.

**References** (for mood and mechanics, not to copy):

- *Cidade de Deus* and *Tropa de Elite*: place and texture
- *This War of Mine*: weight
- *XCOM* and *Darkest Dungeon*: attachment to soldiers, and stress
- *Crusader Kings*: characters who drive events

**What the tone changes elsewhere in this doc**

- **Art:** grounded realism (§13).
- **Feedback:** combat feedback stays muted.
- **Sharing:** clips frame a story moment, never a kill montage.
- **Cosmetics:** grounded only (§16).
- **UI:** muted palette, documentary typography, radio-chatter notifications.

### 1.2 Idioma: Carioca primeiro, English as an option

**The whole game speaks Carioca.** Not just the dialogue: the menus, buttons, tutorials, notifications, loading
screens, error messages, store pages and the trailer voice-over too. Every string starts life in Brazilian
Portuguese with a Rio accent and Rio slang. English is a complete option in *Ajustes*.

- **Writers:** Carioca writers own the voice. Everything is written in PT-BR first and then translated, never the
  other way round.
- **Voice:** PT-BR only, cast in Rio. English players get subtitles.
- **The slang stays in Portuguese in both languages:** laje, beco, baque, cria, vulgo. In English, each term has a
  tap-to-define tooltip, and an in-game **Dicionário** fills up as you meet new words, which doubles as
  onboarding. The English is localized for tone, so it still feels like Rio. It isn't translated word by word.
- **A mentor, not a system voice:** the tutorial is taught by *Tio Nando*, a veteran who has seen it all and talks
  *papo reto* (straight talk).

**UI voice: samples**

| Where | Carioca (default) | English option |
|---|---|---|
| Launch greeting | Coé, cria! | What's up, cria! |
| Main menu: play | **PARTIU** | **PLAY** |
| Roster screen | Meu Bonde | My Crew |
| Armory | Arsenal | Armory |
| Settings | Ajustes | Settings |
| Confirm deploy | Bora! | Go! |
| Cancel | Deixa quieto | Never mind |
| Loading | Subindo o morro… | Climbing the hill… |
| Waiting for players | Pera aí, tão chegando… | Hold on, they're on their way… |
| Attack won | Tomamos a área! | We took the block! |
| Defense held | Segurou! | Held! |
| Defeat | Perdemos a área. | We lost the block. |
| Push: under attack | Ó o baque! Tão subindo na Boca. | Heads up! They're coming up on the Boca. |
| Push: level up | Gato tá mais cascudo. | Gato's getting tougher. |
| Hero stressed | Raissa tá bolada. | Raissa's shaken. |
| Connection lost | Caiu o sinal, parceiro. | Signal's gone, partner. |

**Visual language:** type drawn from hand-painted shop signs and stencil lettering. Pixação-inspired display type
is for big moments only, because readability comes first.

**Tech**

- **i18n from day one.** No hardcoded strings. Use ICU MessageFormat for plurals and **grammatical gender**:
  traits and ranks agree with the hero's gender (Esquentado/Esquentada, Bolado/Bolada).
- **Lay out the UI for Portuguese first.** PT strings run about 20–30% longer than English.
- **Language picker:** defaults to the device language (any Portuguese → Carioca) and can be changed any time in
  *Ajustes*.
- **Store pages, trailers and marketing launch in PT-BR first.**

**Name: *Vulgo*.** *Hood Wars* was the working title. Before committing, check trademark and app-store name
availability in Brazil and abroad.

---

## 2. What I'd change in the v0.1 blueprint

The blueprint is strong. These are the pressure points I'd fix before building:

| v0.1 assumption | Problem | Proposal |
|---|---|---|
| Live tactical calls (Avançar / Segurar / Recuar) during battles | Multiplayer on mobile is mostly async. You can't require a defender to be online when they're attacked. | **Offline defense, live attack** (§5.4). Defenders prepare a **Plano de Defesa** with **Ordens** (if/then triggers) in advance. The attacker fights it live with a few **Rojões** and hero **Momentos** (§6.5). |
| "Attackers deploy first, or both deploy simultaneously" | Simultaneous deploy needs both players present. Attacker-first makes defense passive. | The defender's standing plan is written *in advance*. Defending becomes a skill of *anticipation*: read the enemy massing, then edit the plan. |
| Heat only punishes the player who generates it | Players will look for ways to aim Heat at rivals. | Make that a feature: **Denúncia** (§5.8), a costly and traceable way to call the state on someone else. |
| 60v60 individual soldiers | Hard to read on a 6" screen, and the draw-call budget isn't the hard limit, legibility is. | 6–10 **squads** of 4–5 soldiers per side, a few of them named heroes (§9). Still renders as 60v60, but you think in squads. |
| Milícia makes half the Heat | Likely the dominant pick in a Heat-driven game. | Keep the low Heat, but cap its Comunidade at 75 (extortion breeds resentment) and keep manpower tiny. |
| Territory snowballs (classic grand-strategy problem) | The leader keeps growing. Late joiners or losers check out. | Built-in catch-up: Heat concentrates on whoever is loudest and biggest, convoys can be intercepted, and the optional **A Paz** endgame (§5.14) rewards trust over territory. |
| Units are classes | Classes disconnect from the "weapons are assets" idea. | **Kits, not classes:** a squad's role *is* the gear it carries from the Arsenal. Lose the rifles, lose the role (§7.1). |

---

## 3. The sparkle list: 26 expansions at a glance

| # | Idea | One-liner | Layer |
|---|---|---|---|
| 1 ★ | **Planos de Defesa** | Every sector stores a standing defensive deployment, so a defender never needs to be online. The attacker places squads and fights it live. | Both |
| 2 ★ | **Arsenal com História** | Every rifle is a named entity with a serial number, kill count and owner history. Legendary guns swing morale and become war objectives. | Strategic |
| 3 ★ | **Comunidade é Informação** | Community Control *is* fog of war. High trust gives you a free early-warning network. Low trust means an X9 leaks your deployment. | Both |
| 4 ★ | **The day cycle** | Each turn is a time of day: Tarde → Noite → Madrugada → Manhã. Operations hit at Madrugada. Battles inherit the lighting. | Both |
| 5 ★ | **Som do Baque** | Gunfire, engines and rojões make sound, and sound reveals fuzzy positions through the fog. | Tactical |
| 6 ★ | **Ordens** | One-line if/then triggers per squad ("if the Gerente falls → fall back to the caixa d'água") do the work micro would. Live calls stay few. | Tactical |
| 7 ★ | **Attack direction = route taken** | Your spawn edge depends on the link you came through. Come over the forest trail and you start *above* the defender. | Both |
| 8 | **Operação como clima** | The state is weather, not an army you defeat. You hide, scatter or (at great cost) hold out. | Strategic |
| 9 | **Denúncia** | Spend trust to anonymously dump Heat on a rival sector. If it's traced back to you, your Respeito collapses. | Strategic |
| 10 | **Puxadinho** | Invest to add floors in your sectors. Your fortress gets taller every few turns, and whoever takes it inherits it. | Both |
| 11 | **Pedreiro & furar parede** | Engineers mouse-hole through walls mid-battle and rewrite the nav graph. | Tactical |
| 12 | **Trilha da Mata** | Hidden forest routes over the crest, invisible on the enemy's map until someone uses them. | Strategic |
| 13 | **O Morro Lembra** | Destruction stays from turn to turn. Fallen named leaders become murals that buff defenders. | Both |
| 14 | **Pipas** | Kites are faction banners over controlled sectors, and a signal tool for olheiros. | Both |
| 15 | **Baile = trégua** | Hosting a baile gives a protected turn and buffs. Breaking one is the worst violation of *proceder*. | Strategic |
| 16 | **Gato & Apagão** | Cut the power to a sector and the battle there is pitch black, lit only by muzzle flashes. | Both |
| 17 | **Carregamento** | New rifles arrive only through asfalto-edge sectors, on convoys that can be ambushed. | Both |
| 18 | **Cadeia & Salves** | A jailed Chefe still sends delayed "salves" until you buy them out. | Strategic |
| 19 | **A Voz do Morro** | A fourth, non-violent asymmetric faction that wins through community, not guns. | Strategic |
| 20 | **Crônica clips** | A deterministic sim makes replay files tiny, so the game can cut a 15 s story moment to share (the stand on the stairs, the rifle grabbed under fire), framed with the vulgo and the cost. Never a kill montage. | Meta |
| 21 ★ | **Heróis por esquadra** | Up to 3 named heroes per squad, each with their own stats, perks and kit affinity | Both |
| 22 ★ | **Vulgo** | Heroes earn their nickname from what they actually did in battle | Both |
| 23 ★ | **Rotina** | Downtime in the comunidade: family, pelada, culto, baile, training. Personality decides what heals them. | Strategic |
| 24 | **Peso & Sair da vida** | Stress, breakdowns, heroes turning X9, and the choice to let a hero leave the life | Strategic |
| 25 | **Cargos & Racha** | Heroes run sectors and the armory. Ambitious ones can split your faction. | Strategic |
| 26 | **Memorial** | An epilogue card for every hero who died, went to prison or got out | Meta |

---

## 4. The core loop

```mermaid
flowchart LR
  A["Strategic turn<br/>secret orders"] --> B["Resolution<br/>moves by speed class"]
  B --> C{"Contact?"}
  C -- no --> E["Heat & Comunidade<br/>update"]
  C -- yes --> D["Hora do Baque<br/>live attack vs<br/>Plano de Defesa"]
  D --> L["Loot, routs, scars"]
  L --> E
  E --> F{"Time of day?"}
  F -- "Madrugada" --> G["Operação hits<br/>the hottest sectors"]
  F -- "Manhã" --> R["Rotina &<br/>hero events"]
  F -- "Tarde / Noite" --> A
  G --> A
  R --> A
```

| Unit of play | Target length |
|---|---|
| Strategic orders | 60–120 s |
| Attack deployment | 30–60 s |
| Live battle | 90 s (+15 s overtime). Replays for the defender at 2× or 4×. |
| Blitz match | 35–40 min (8 turns) |
| Guerra (Rápido or Diário) | 20–30 turns over a few hours (Rápido) or 2–4 weeks (Diário) |

---

## 5. Strategic layer

### 5.1 Anatomy of a complexo

```
                                         ░░░░ MATA ░░░░   ← trilhas (hidden routes)
                               ▲ TOPO / ANTENA
                         _____/ \____
               LAJES   _/  caixa d'água \__  ← laje-a-laje bridges
                     _/   beco ║ beco      \_
          QUADRA   _/  escadarão║            \_
                 _/  ~~~~ VALÃO ~~~~ pinguela  \_
        BOCA   _/        FEIRA                   \_  TELEFÉRICO station
   ENTRADA   _/  ← acesso (paved, motos OK)        \_
══════ ASFALTO ════ avenida ═══════════════════════════  ← fighting here = Heat ×2
```

| Sector type | Yields | Strategic hook | Tactical flavor |
|---|---|---|---|
| **Asfalto** (map edge) | — (can't be owned) | Fighting here doubles Heat. Convoys (Carregamentos) arrive here. | Wide avenue, parked buses, overpass |
| **Entrada** | Small cash (tolls) | Gate to the morro. Controls where convoys come in. | Barricade choke, paved acesso |
| **Boca** | High cash | Prime target. Builds up Heat passively. | Dense walled courtyard |
| **Feira / Comércio** | Cash + Comunidade | Rich in trust. Fighting here costs a lot of it. | Market stalls and awnings (soft cover) |
| **Quadra** | Recruitment, baile venue | Hosts bailes (§5.11) | Open court surrounded by rooftops: a kill box |
| **Instituição** (Igreja / Escola / Associação) | Comunidade | Neutral ground for negotiations. Fighting here is the worst trust hit in the game. | Mostly a no-fire zone |
| **Residencial** | Manpower | Most of the map. Puxadinho upgrades happen here. | Classic terraced lajes |
| **Valão** | — | Canal that splits the map. Crossings are pinguelas. | Low, exposed ground |
| **Mirante / Caixa d'água** | Vision | Sees into adjacent sectors | Highest perch on the block |
| **Topo / Antena** | Global vision + radio | Reveals every sector's troop count. Tiebreaker for *Dono do Morro*. | Summit with few approaches |
| **Mata** | — | Staging ground for surprise raids over the crest | Trees and rocks, no buildings, infantry only |
| **Teleférico station** *(map feature)* | — | A cable-car link between distant stations: fast, but the cabin is visible and vulnerable | Station platform, exposed cabin |

### 5.2 Connections

"Cap" is how many squads can push through the link in one turn. Extra squads queue for the next turn.

| Link | Who can use it | Cap / turn | Visibility | Special |
|---|---|---|---|---|
| **Acesso** (paved road) | Everyone, incl. motos and armored vehicles | 6 squads | Public | Can be barricaded. The only route for motos. |
| **Beco / Escadaria** | Infantry | 2–3 | Public | Meeting engagements here are brutal |
| **Laje-a-laje** | Crias, Olheiros, light kits | 1–2 | Public | Can be cut by knocking out the plank bridge |
| **Pinguela** | Infantry | 2 | Public | Can be demolished, and rebuilt by a Pedreiro |
| **Trilha da Mata** | Infantry, no heavy kits | 1–2 | **Hidden** until used (the Topo holder sees it) | Spawns you on the *uphill* edge (§6.1) |
| **Furo** (mouse-hole / tunnel) | Infantry | 1 | Hidden from enemies | Built by a Pedreiro over 2 turns |
| **Teleférico** | Any 1 squad | 1 | Public, very visible | Skips 3–4 sectors. The cabin can be shot at in transit. |

**Meeting engagements:** if A attacks B while B attacks A over the *same link*, the battle happens on the
link itself, on a special map of the staircase or road between the two sectors.

### 5.3 The turn: a day on the morro ★

Each turn is a time of day, in a repeating cycle of four:

| Turn | Light | Effects |
|---|---|---|
| **Tarde** | Daylight | Best vision. Residents everywhere: collateral cost ×1.5, battle Heat ×1.5. |
| **Noite** | Sodium streetlights | Baseline. Bailes can happen. |
| **Madrugada** | Darkest | Vision −30%, sound carries +30%. **Operações resolve at the end of this turn.** |
| **Manhã** | Dawn haze | Convoys arrive. Income and upkeep are paid. Heroes do their Rotina (§9.8). |

So the rhythm teaches itself: hit hard at night, go quiet before dawn, restock in the morning.

**Phases inside a turn** (all players at once):

1. **Intel:** olheiros, the Topo and your community network reveal what they can. Enemy troop counts show as
   ranges ("4–6 squads"), not exact numbers.
2. **Orders** (secret, on a timer): move, baque (declare an attack: target, route and squads), reinforce, build,
   recruit, diplomacy, events.
3. **Resolution:** moves resolve by speed class (Moto > Cria > infantry > heavy). Then link caps and collisions.
   Every attack that makes contact becomes a **Confronto**.
4. **Hora do Baque:** each attacker opens their Confrontos, places squads and fights live (§5.4).
5. **Aftermath:** loot changes hands, routed squads move, scars are applied, Heat and Comunidade update.
6. **Madrugada only:** the Operação (§5.8).

### 5.4 Offline defense, live attack ★

**The rule:** defense is prepared in advance, and attacks are fought live. Most of the result is decided before
the first shot, by placement, gear and the heroes' experience.

**Defender (offline by default)**

- Each owned sector stores a **Plano de Defesa**: placements, facings, Ordens, scheduled rojões and Momento
  triggers. You can edit it any time, from anywhere. The AI builds a default from templates (*Fecha a Entrada*,
  *Lajes Altas*, *Defesa Elástica*), so a new player is never defenseless.
- When the defender is offline, the server's AI runs the plan **exactly as written**. It follows the Ordens and
  doesn't improvise, so a well-written plan is your skill on display while you sleep.
- **Defesa ao vivo:** when an attacker opens a Confronto, the defender gets a push: *"Ó o baque! Tão subindo na
  Boca."* If they join before the attacker finishes deploying, they fight live with their own calls (§6.5). They
  can't move squads, because the plan is locked. Being online is an edge, never a requirement.
- If several of your sectors are hit at the same time, you can only defend one of them live. You choose which.
- **Prontidão:** during the Orders phase, mark squads in a sector as a reserve. They can reinforce a battle in an
  adjacent friendly sector with one Reforço call (§6.5), made live or set as a condition in the Plano.

**Attacker (always live)**

1. **Declare** the baque during the Orders phase: the target, the route, and the squads. The route matters
   because the link you take decides your spawn edge (§6.1). You get at most 2 baques per turn (3 for Bonde Novo,
   1 in Blitz).
2. After Resolution, each attack that made contact becomes a **Confronto**. You open it during the
   **Hora do Baque**.
3. **Deploy** (up to 60 s): place squads on your spawn edge, then set their facings and Ordens. You only see as
   much of the defense as your intel reveals.
4. **Fight live** (90 s): the battle plays out in real time. Your mid-battle toolkit is deliberately small
   (§6.5): rojão calls, hero Momentos, and one reserve commit.
5. **If you don't open a Confronto before the window closes**, it auto-resolves using an AI deployment from your
   template, and your squads take −10% morale (*"o bonde chegou sem ordem"*). The game never stalls waiting for
   an absent player.

**Hora do Baque windows**

| Cadence | Orders phase | Hora do Baque |
|---|---|---|
| **Blitz** (everyone online) | 90 s | 3 min, everyone plays at once |
| **Rápido** | 10 min | 20 min |
| **Diário** | 12 h | 12 h |

**Queues:** if two attackers hit the same sector, the one who arrives first fights first. The second attacker
fights whatever is left, in its post-battle state: survivors where they ended up, scars, dropped guns and all.
Sending a second wave is a real strategy.

**The mind game** comes from hidden plans being *partially* knowable. Olheiros reveal some of the plan, X9 leaks
reveal more, and **fake barricades** and **decoy positions** (cheap, plan-only) let you lie back.

### 5.5 Economy

| Resource | Scope | Gained from | Spent on | Notes |
|---|---|---|---|---|
| **Dinheiro** | Faction | Bocas, comércio, tolls, utilities (Milícia) | Recruits, upkeep, arrego, building, kits | Short-term |
| **Soldados** | Pool per sector | Residential sectors, Respeito | Filling squads | Regenerates. Dries up when Comunidade is low. |
| **Arsenal** | Faction, every gun has a serial number | Convoys, loot, black market | Equipping kits | Never "spent". Lost only to capture or seizure. |
| **Munição** | Faction | Purchase, convoys | Every shot fired in battle | A rifle without ammo is a prop |
| **Comunidade** (0–100) | Per sector | Calm turns, bailes, mutirões, fixing services | Fights, collateral, Operações, extortion | Drives intel and recruitment (§5.7) |
| **Calor** (Heat, 0–100) | Per sector + global Atenção | Heavy weapons, grenades, the asfalto, casualties | Slow decay, arrego | Triggers Operações |
| **Respeito** | Faction, public | Wins, keeping your word, holding the Topo | Betrayals, exposed Denúncias, losing named leaders | Sets baseline morale, recruitment and diplomatic weight |

**A squad = Soldados + a kit from the Arsenal.** Recruiting has two parts: people and guns.

### 5.6 Arsenal com História ★

- Every rifle-class weapon is an entity: `{ serial, model, kills, owners[], nickname?, legendary }`.
- At ~25 kills, or after a decisive battle, a gun earns a procedural nickname (*"O Pregador"*, *"Sete Vidas"*,
  *"Menina Rosa"*) and becomes **Lendária**. The squad carrying it gets +morale. Enemies who face it get −morale,
  because legends show up on the scoreboard.
- Looted legends switch sides **with their history intact**. Taking a rival's legendary rifle becomes a war goal
  and a story beat: *"O Pregador has now changed hands four times."*
- **Ponto 50:** a single heavy-MG super-asset. Emplaced on a laje, it dominates every sightline, and it generates
  enormous Heat.
- **Mercado Negro:** rotating offers whose prices rise with global Heat.
- **Seizures:** guns taken in Operações leave the game for good. That's the sink that keeps the arms economy
  from inflating.
- **UI:** the Arsenal screen is a gun wall, with a history card for every weapon. It should feel like a collection.

### 5.7 Comunidade é Informação ★

Trust per sector (0–100) has four states:

| State | Range | Effect |
|---|---|---|
| **Fechada com você** | 70–100 | A passive olheiro network (see adjacent enemy movement with no units there). One turn's warning before an Operação. Residents hide your guns (lower seizure chance). |
| **Neutra** | 50–69 | Nothing special |
| **Desconfiada** | 25–49 | Lower recruitment. Each battle, a chance of an **X9** leaking one random squad of your Plano to the attacker. |
| **Revoltada** | 0–24 | The X9 leaks the whole plan. Recruitment stops. Protests block your acessos. A Voz do Morro gains (§8.4). |

- **Raises trust:** calm turns, bailes, **mutirões** (pay to fix the water pump or the lights), low "taxes",
  rebuilding scars.
- **Lowers trust:** battles (worse in Tarde), damage to lit houses, grenades, Operações you caused, forced
  recruitment, extortion.

This is the main idea: **trust is your intelligence service.** Players who treat residents badly literally
fight blind.

### 5.8 Heat, Operações, Ocupação

Heat is tracked per sector (0–100) and summed into a weighted global **Atenção**.

| Threshold | Name | Effect |
|---|---|---|
| 30 | **Patrulha** | Police at the asfalto entrances. Convoys slow down. Motos can't pass through Entradas. |
| 60 | **Operação** | At Madrugada, the hottest sectors get an Operação. How many sectors scales with global Atenção. |
| 90 | **Ocupação** | The sector freezes for 3–6 turns. Nobody controls it, units are forced out, income is lost. Late-game Ocupações of Entradas **shrink the map**, like a battle-royale ring. |

**How an Operação resolves.** With early warning, you choose a posture per sector at risk before Madrugada locks:

- **Entocar:** hide. Each gun has a chance of being found, lowered by Comunidade. Squads skip the next turn.
- **Dispersar:** scatter to adjacent sectors. You lose some manpower, and guns may be dropped or seized.
- **Segurar:** a special tactical battle against an armored push up the acesso, a helicopter searchlight and
  disciplined squads. The goal is *survival and extraction* ("hold 90 s, get the guns out"), not elimination.
  It costs huge Heat and Comunidade, and it wins Respeito with the hardliners.

The state is never a faction you defeat. It's **weather**: predictable for players who read it, devastating for
players who don't.

**Heat sinks and weapons:**

- **Arrego:** pay to lower a sector's Heat. The price scales with global Atenção, and the Milícia pays half.
  Occasional "renegotiation" events raise it.
- **Ficar quieto:** Heat decays naturally in turns without battles.
- **Denúncia:** spend Comunidade and cash to add Heat to a rival sector you can see. Each one has a trace chance,
  higher where your own trust is low. If it's traced: a public Respeito crash, and the rival gets a free attack
  bonus against you. The best betrayal tool in the game.

### 5.9 Diplomacy & Palavra

- **Acordos:** Trégua (no attacks for N turns), Passagem (transit rights), Divisa (agreed borders), Troca (swap
  sectors, guns or cash), Aliança Contra (gang up on a third party).
- Agreements are held together by reputation, not by the engine. **You can break them.** Breaking one is logged
  publicly (*"X quebrou a palavra"*), costs Respeito, and gives the betrayed side a 2-turn morale bonus against you.
- Negotiations happen at Instituição sectors, on neutral ground.
- Chat uses a phrase wheel for quick, safe diplomacy, plus moderated free text.

### 5.10 Logistics

- **Carregamento:** every third Manhã, each faction gets a convoy of rifles and ammo at an Entrada it controls.
  The convoy moves one sector per turn along acessos to your Boca principal. Anyone with vision can **ambush** it,
  on a special map where the kombi is the objective.
- **Cerco:** sectors with no friendly path back to your Boca principal are surrounded. Upkeep can't reach them,
  morale drops, soldiers desert, and ammo stops.
- **Mototáxi network:** connected acessos you own speed up reinforcements.

### 5.11 Building the fortress

- **Puxadinho:** spend cash over 2 turns to add a floor to a block in your sector. In the diorama, those buildings
  rise one tier. Capped per sector. **Whoever takes the sector inherits the construction,** so the tower you built
  can be turned against you.
- **Barricadas:** strategic builds that appear pre-placed in your Plano de Defesa (rail tracks, burning tires,
  sandbags). Some are visible on the map as a deterrent; some are hidden.
- **Caixa d'água fortificada:** a hardened sniper perch.
- **Gato / Apagão:** you can own the power. Cut it in a sector and battles there happen in darkness (§6.3). The
  Milícia's gatonet makes this native for them.
- **Câmeras & postos de olheiro:** extend strategic vision.
- **Baile:** host one in a Quadra for cash, trust, recruitment and a **protected turn**. Attacking a sector during
  its baile breaks *proceder*: Comunidade crashes across the whole map. It's a tempo tool. Throw a baile to
  buy time.

### 5.12 O Morro Lembra

- Tactical destruction (holes, collapsed walls, burnt barricades) is saved into the sector's diorama and stays
  until someone rebuilds it.
- Damaged sectors yield less income and trust until repaired.
- When a hero falls defending a sector, a **mural** with their vulgo appears on a wall there. Defenders of that sector get
  +morale for the rest of the match.
- At the end of the match, a **Crônica** recaps the story: *"Turno 7, Madrugada: 'O Pregador' changed hands on the
  Escadão…"* It's shareable.

### 5.13 Leaders

- **Chefe** (one per faction, your avatar): global buffs. Never on the battlefield, except through the risky
  *Presença do Chefe* event (huge morale, huge risk).
- **Frentes / Gerentes** are now **heroes with a cargo** (§9.10). Any hero with Liderança can lead a squad or run
  a sector, and their personality decides how.
- **Cadeia & Salves:** a Chefe or Frente caught in an Operação goes to prison instead of dying. A jailed Chefe can
  still send one **salve** per turn (a global order, delayed by a turn). Getting them out costs a big payment
  (*advogado*) or a risky event.

### 5.14 Win conditions (set per match)

- **Dono do Morro:** hold the Topo and X% of sectors through two consecutive Manhãs.
- **Domínio:** take every rival's Boca principal.
- **Respeito:** highest Respeito at the turn limit. Only counts if your sectors average Comunidade ≥ 50.
- **A Paz** *(optional endgame twist):* at turn N the state launches the *Grande Ocupação*. Whoever holds the most
  total Comunidade at that moment wins the peace. This flips late-game incentives: the most aggressive player can
  lose at the last turn.

---

## 6. Tactical layer

### 6.1 The diorama *is* the sector ★

Each sector has a seed, a type and persistent state. Its tactical map is:

```
diorama = generate(seed, sectorType)
        + puxadinho floors + barricades + scars + murals
        + time of day + weather + apagão
```

Whatever you did on the strategic map is physically there in the battle.

- **Grid:** square tiles, about 20×20 per sector, up to 5 tiers. Squares fit the cardinal/45° cover arcs.
- **Spawn edge = the link you came through.** An acesso puts you on the paved downhill edge. A beco puts you at the
  bottom of the stairs. A **Trilha da Mata puts you on the uphill edge**, which wipes out the defender's height
  advantage. Strategic routing pays off in the tactical layer.

### 6.2 Height tiers & movement

| Tier | Name | Examples | Effects |
|---|---|---|---|
| T0 | Chão / Beco | Alleys, stairs | Crias have no tight-space penalty. Other kits lose accuracy in tight becos. |
| T1 | Telhado baixo | One-story roofs, walls | — |
| T2 | Laje | 2–3 story slabs | +25% range. Ignores low cover of targets below. |
| T3 | Laje alta / Caixa d'água | Tallest blocks | +40% range. Ignores low *and* partial cover from T0–T1. |
| T4 | Antena | Topo sector only | Sniper heaven |

- **Uphill penalty:** movement slows by about 10% per tier climbed, and morale drains faster while you're climbing
  under fire.
- **Ways to move between tiles:**
  - *walk*
  - *stairs:* fast but exposed
  - *ladder:* slow, one at a time, can't shoot
  - *vault:* Crias only, 1 tier
  - *gap-jump:* Crias only, a 1-tile gap between lajes, small chance to fall and get hurt
  - *mouse-hole:* a new passage opened by a Pedreiro

### 6.3 Senses: vision, sound, light ★

- **Vision:** each squad sees in a cone based on its facing, not 360°. Range grows with tier. Olheiros see 360°
  at ×1.5 range.
- **Sound:** every event has a hearing radius: pistol 6 tiles, rifle 12, grenade 16, moto engine 8 (continuous),
  rojão the whole map. Enemies in range get a fuzzy **"?"** marker near the source (with jitter) for 3 s. Crias
  that walk instead of run make no sound. **Street dogs** bark when strangers pass, which acts as a free alarm
  (a Velha Guarda bonus).
- **Light:** sodium lamps cast lit pools. A unit standing in light is seen at 2× range. At night, unlit units are
  seen at 0.5× range. Muzzle flashes light up the shooter for 1 s. An Apagão switches every pool off.

At night, choosing where to stand becomes a puzzle of light and sound.

### 6.4 Four bars: Health, Suppression, Morale, Ammo

- **Suppression** fills from hits *and near misses*. Above 50% the squad is **pinned**: lower accuracy and speed.
  Above 90% it's **colado no chão**: it can't shoot back.
- **Morale** drops from casualties, flanking fire, losing the Gerente's aura, and facing a legendary gun. At 0 the
  squad routs (*correr do baque*): it runs for its exit edge and has a 50% chance to drop its kit.
- **Flanking multipliers:** fire from a direction the squad has no cover from does ×2 morale damage. From
  behind, ×3.
- **Ammo:** rifle squads carry N magazines. When they run low, they fire in short bursts. They can refill from a
  Logística runner or from dropped ammo.

### 6.5 Ordens, Rojões & the live toolkit ★

The battle is live, but it isn't an RTS. **There is no unit micro:** you never drag a squad to a tile
mid-battle. Squads act on their posture, their Ordens and their heroes' personalities. Your hands are only for a
few big calls.

**Before the fight (where most of the skill is).** Each squad gets:

- a **Postura:** Segurar, Avançar, Flanquear, or Emboscar (hold fire until the enemy is within X tiles), and
- **Gatilho** slots: 1 base, +1 from a Gerente or a trait. A trigger is a condition plus an action:
  - **Conditions:** *if suppression > 70%*, *if the Gerente falls*, *if an enemy appears on laje X*, *on the
    rojão signal*, *after T seconds*, *if a moto is spotted*.
  - **Actions:** *fall back to [tile]*, *advance to [tile]*, *change posture*, *throw a grenade at [area]*,
    *open fire*.

**During the fight: the live toolkit**

| Tool | How many | What it does | The cost |
|---|---|---|---|
| **Rojão** | 3 per battle, +1 per Olheiro squad | A call to one squad or to everyone: *Avança!*, *Segura!*, *Recua!*, or *Sinal* (sets off every "on rojão" trigger) | Reveals the Olheiro who fired it to everyone for 3 s |
| **Momento** | 1 per hero (Cascudo and up), at most 3 per side | The hero's signature action (§9.4) | Once used, it's gone |
| **Reforço** | Once, if you have a Prontidão reserve next door | Commits the reserve. They enter from their edge 5 s later. | The sector they came from stays thinner for the rest of the turn |

That's the whole list. A good attack is decided at deployment. A good defense was decided hours earlier.

**Offline defenders** use the same toolkit through their plan:

- rojões fire on a schedule (*rojão at T+40 s*, *rojão when a moto is spotted*);
- Momentos fire on Gatilhos;
- the reserve commits on a condition.

### 6.6 Catar o fuzil

- Squads that are killed or rout drop their kit as glowing pickups on the tile.
- Any adjacent infantry squad can spend 2 s to *catar* (grab) it. If your side holds the field at the end, the gun
  goes into your Arsenal with its history. Crias grab fastest.
- This creates mini-objectives and small stories in the middle of a battle.

### 6.7 Objective & timer

- Every map has a **Ponto**: the boca's door, the top of the stairs, the caixa d'água.
- Battles last 90 s. Attackers win if they hold the Ponto uncontested when
  time runs out, or if they rout or eliminate every defender. Otherwise the defense holds, and surviving
  attackers retreat to the sector they came from.
- If the Ponto is contested when time runs out: +15 s of overtime.
- Results feed back to the strategic layer: casualties, kits lost or looted, scars, Heat, Comunidade.

### 6.8 Environment

- **Chuva (rain):** sound −40%, stairs get slippery (vaults and jumps fail more often), vision −20%, drones
  grounded.
- **Neblina (fog):** only in the Mata. Vision −50%.
- **Apagão (power cut):** darkness.
- **Helicóptero:** during Operações or very high Heat, a neutral searchlight sweeps along a path. Anything in the
  beam is revealed to everyone and suppressed.
- **Réveillon event:** fireworks everywhere drown out rojão signals. No calls tonight.

### 6.9 Collateral, abstracted

Houses in the diorama have lit windows (people home) or dark ones. Explosives or sustained fire into lit
buildings cost Comunidade and add Heat. **There are no civilian NPCs to shoot.** After a battle, the lights going
out in the windows show the cost without depicting violence against residents. This is the right call for tone,
for ratings and for app-store review.

---

## 7. Roster v2

### 7.1 Kits, not classes

A squad is 4–5 soldiers sharing one kit, and up to 3 of them can be heroes (§9). The kit decides the role. The
heroes decide how well it's played.

| Role | Kit (from the Arsenal) | Cost | Tweaks on top of v0.1 |
|---|---|---|---|
| **Olheiro / Fogueteiro** | Radio + rojões | Cheap | Carries the battle's command rojões (§6.5). Sees 360°. |
| **Cria / Vapor** | Pistol / SMG | Cheap | Fastest *catar*. Gap-jumps. Silent when walking. |
| **Contenção** | 4× fuzil + ammo | 4 rifles | The backbone. Burns ammo fastest. |
| **Barricadeiro** | Steel plate + shotgun | 1 shield | Sets a barricade during deployment. Can push a **mobile shield up stairs**, a vertical breach. |
| **Lajeiro** | Precision rifle | Rare | Targets Gerentes, Olheiros, then Ponto 50 crews. |
| **Granadeiro** | Grenades / molotovs | Consumable | Molotovs are cheap and craftable. Grenades only come by convoy. High Heat. |
| **Bonde de Moto** | 2 motos + SMGs | 2 motos | Acessos only. Very loud (heard 8 tiles away), so it can be countered. |
| **Gerente / Frente** | A hero with the Gerente cargo (§9.10) | — | Aura from Liderança. Personality shapes how they lead. Permadeath. |
| **Pedreiro** *(new)* | Tools | Cheap | Mouse-holes a wall in 6 s, throws up sandbag cover, repairs. On the strategic map: builds Furos and speeds up Puxadinhos. |
| **Logística** *(new)* | Moto + backpack | 1 moto | No combat. Resupplies ammo and evacuates a wounded Frente (prevents permadeath). |
| **Drone / Olho no Céu** *(new)* | Drone | Rare | A moving vision bubble anywhere on the map. Can be shot down by sustained fire. Grounded in rain. +Heat. |
| **Ponto 50** *(super-asset)* | Heavy MG + crew | Unique | Emplaced, can't move after placement. Devastating suppression arc. Heat++. |

### 7.2 Counter web

```mermaid
graph LR
  LAJ["Lajeiro"] -->|snipes| OLH["Olheiro"]
  LAJ -->|snipes| GER["Gerente"]
  LAJ -->|picks off crew| P50["Ponto 50"]
  CRI["Cria"] -->|climbs rear stairs| LAJ
  CRI -->|alley flank| CON["Contenção"]
  CRI -->|rushes before throw| GRA["Granadeiro"]
  CON -->|crossfire with Barricadeiro| CRI
  CON -->|plunging fire| MOT["Bonde de Moto"]
  CON -->|shoots down| DRO["Drone"]
  BAR["Barricadeiro"] -->|blocks| MOT
  GRA -->|breaks| BAR
  GRA -->|flushes| CON
  GRA -->|lobs onto| P50
  MOT -->|shock into backline| GRA
  PED["Pedreiro"] -->|mouse-holes around| BAR
  DRO -->|reveals| LAJ
  P50 -->|shreds anything in arc| CON
```

### 7.3 Named combos (good for tutorials and achievements)

- **Fogo Cruzado:** a Barricadeiro on the stairs, with Contenção on a T2 laje covering it. Rushes stall at the
  barricade, inside the crossfire.
- **Pula-Laje:** an Olheiro fires a rojão at T+30 s. That sets off the Crias' *Avançar* along the rooftops while
  Contenção pins the front.
- **Martelo e Bigorna:** the Bonde de Moto hits the acesso just as Crias come out of a Furo behind the defenders.
- **Olho e Bala:** the drone spots, and the Lajeiro gets +range against spotted targets.
- **Parede Falsa:** a Pedreiro opens a mouse-hole at T+20 s right behind a pinned enemy.

---

## 8. Factions v2

Fictional names suggested. **Never use real faction names** (§14).

### 8.1 Velha Guarda (Tradicional / Territorial)

*"O morro é nosso."* Entrenchment, community, morale.

- **Economy:** steady boca income. Cheap Olheiros. Comunidade decays more slowly.
- **Doctrines:**
  - *Raiz:* +50% trust gains. The "Fechada" threshold drops to 60. Residents hide guns better. Street dogs bark.
  - *Fortaleza:* cheaper Puxadinhos, stronger barricades, +1 Ordem slot in defense plans.
  - *Disciplina:* bigger Gerente aura. **Veteranos** (Contenção that don't panic when the Gerente falls).
- **Weakness:** slow to expand, small cash spikes, smaller convoys.

### 8.2 Bonde Novo (Expansionista / Bonde Pesado)

*"Toma primeiro, segura depois."* Tempo, shock, ambush.

- **Economy:** one-time cash for each sector captured. Cheaper rifles on the black market.
- **Doctrines:**
  - *Pressão:* faster motos. Unlocks the **Bonde Pesado** (a 6-man rush squad with drum magazines: huge shock on
    contact, but its morale collapses if it's stalled for 10 s).
  - *Emboscada:* bonus to the Emboscar posture. The first volley does +50%.
  - *Saque:* better looting. Faster *catar*.
- **Weakness:** morale breaks when stalled, +50% Heat, slower trust gains.

### 8.3 A Firma (Milícia / Extortion)

*"Segurança tem preço."* Discipline, utilities, low Heat.

- **Economy:** income from utilities (gás, gatonet, vans) scales with *population*, not bocas. That gives them a
  reason to keep sectors populated, but the extortion slowly erodes trust.
- **Doctrines:**
  - *Serviços:* more utility income. Can cut the power in any connected sector.
  - *Tática:* **Ex-Agentes** (armored riflemen who can move and shoot) and the **Blindado Improvisado** (an
    armored pickup on acessos, giving mobile cover and an MG).
  - *Conexões:* arrego at half price, always one turn's warning before Operações, and once per match it can
    redirect an Operação to another sector.
- **Weakness:** tiny manpower, slow recruitment, Comunidade capped at 75.

### 8.4 Wildcard: A Voz do Morro (asymmetric fourth faction, expansion idea)

A faction **without guns**, in the spirit of asymmetric board games where one player plays a completely different
game from the others.

- **Spreads Mobilização** through sectors where trust is high.
- **Actions:**
  - *Protesto:* blocks an acesso for a turn.
  - *Mídia:* amplifies the Heat of the most violent player ("the cameras arrive").
  - *Mutirão:* repairs scars and raises trust.
  - *Abraço:* a human chain makes an Instituição sector a no-fight zone.
- **Wins** by holding N sectors in the *Mobilizada* state.
- **Why it's great:** every armed faction needs trust in its sectors, and A Voz competes for that trust. The game
  shifts from a three-way war to a political ecosystem. In the base game it can be a neutral AI. In an expansion,
  a person plays it.

**Why the state is *not* playable:** an uncontrollable third party is more interesting as weather than as a
player. It also keeps the game from turning into a police-vs-favela shooter, with all the baggage that carries.

---

## 9. Heróis: os nomes do morro (RPG layer) ★

> *Soldiers are numbers. Heroes have a vulgo, a mother, and a reason.*

### 9.1 Who is a hero

- A squad has 4–5 soldiers sharing one kit. **Up to 3 of them can be heroes.** The rest are anonymous soldados who
  use the kit's default stats.
- Each faction's roster holds about **18 heroes**, a number you can manage on a phone. You start with 6.
- **Heroes can come out of nowhere ★.** Anonymous soldiers quietly build up *Destaque* (standing out) from what
  they do: grabbing a rifle under fire, holding the stairs alone, being the last one not to run. Past a threshold,
  they *se destacam*: they get a name, a face, a home sector and a personality, and join the roster. Your best
  characters will be ones the game never handed you.
- **Other sources:** recruits from a Quadra (with a background tied to that sector), defectors from rivals,
  people coming out of prison, and heroes rescued from a rival's capture.
- Heroes can be any gender, and women appear in every role.

### 9.2 Ficha: individual stats

Five stats, rated 1–10. Each has one clear job in battle:

| Stat | English | In battle |
|---|---|---|
| **Mira** | Aim | Hit chance, effective range, precision crits |
| **Sangue-frio** | Composure | Resists suppression. Keeps shooting while pinned. |
| **Disposição** | Grit | Resists morale damage. Drives aggression and rallying. |
| **Agilidade** | Agility | Speed, vault and gap-jump success, *catar* speed, a smaller uphill penalty |
| **Malícia** | Street sense | Vision and hearing range. Spots ambushes and fake barricades. First-shot bonus when set to Emboscar. |
| **Liderança** *(unlocks at level 5 or from a trait)* | Leadership | Aura radius, extra Gatilho slots, how well they do in a cargo (§9.10) |

Every hero also has four tracks: **Vida** (health), **Peso** (stress, 0–100), **Lealdade** (loyalty, 0–100) and
**Fama** (how known they are, 0–100).

```
JOÃO VICTOR SANTOS, vulgo "GATO"                        19 anos
Cria do Beco da Pipa (setor 14)              Nível 4 · Soldado
Kit: Cria (pistola)                          Afinidade Pistola/SMG ██████░░

Mira 4   Sangue-frio 3   Disposição 7   Agilidade 9   Malícia 6

Traços      Esquentado · Sonhador (quer ser MC)
Perks       Pula-Laje · Sombra
Ferimentos  —
Peso        ███░░░░░░░  31
Lealdade    ███████░░░  72
Fama        ██░░░░░░░░  18
Laços       Mãe: Dona Célia (costureira) · Irmã: Kauane, 12
            Parceria 3 com "Mira" · rixa com "Tubarão"
Histórico   11 batalhas · 2 fuzis catados · sobreviveu à Operação do turno 9
```

### 9.3 Growing: XP, ranks, perks, affinity, vulgo

- **XP comes from doing your job, not just from kills.** Olheiros earn it by spotting, Barricadeiros by soaking up
  fire, Crias by flanking and *catar*, and everyone by holding the Ponto and surviving. If only kills gave XP,
  every hero would end up playing like a rifleman.
- **Ranks** over levels 1–10: **Moleque** (1–2) → **Soldado** (3–4) → **Cascudo** (5–6) → **Brabo** (7–9) →
  **Lenda do Morro** (10).
- **Each level:** +1 to a stat (weighted toward what they actually did), **and** a choice of 1 perk from 2. On a
  phone that's one tap.
- **Afinidade:** kits are gear, so any hero can carry anything. But heroes build affinity with the kit they use
  most: Fuzil, Pistola/SMG, Precisão, Explosivos, Moto, Rádio or Ferramentas. Perk offers come from their top
  affinities. A hero who has carried a fuzil for 20 battles is a different soldier from one who just picked it up.
- **Vulgo ★:** heroes start with their real name. Their first defining moment earns them a nickname, generated
  from what actually happened:
  - four kills from a caixa d'água → *"Mira"*
  - survived a fall off a laje → *"Gato"*
  - held the stairs alone → *"Muralha"*
  - grabbed three rifles in one battle → *"Catador"*

  From then on, the game calls them by their vulgo. Players can rename them.

**Sample perks**

| Affinity | Perk | Effect |
|---|---|---|
| Fuzil | Tiro de Laje | +15% hit chance when firing down one tier or more |
| Fuzil | Rajada Curta | −30% ammo use while pinned |
| Pistola/SMG | Pula-Laje | Gap-jumps never fail |
| Pistola/SMG | Sombra | Invisible on unlit tiles until they fire |
| Precisão | Paciência | +40% damage on the first shot after staying still for 5 s |
| Explosivos | Braço Bom | +2 throw range. Ignores one tier of cover. |
| Moto | Garupa | The rider on the back fires at full accuracy while moving |
| Rádio | Ouvido | Hears gunfire across the whole map, with exact positions |
| Ferramentas | Furo Rápido | Mouse-holes a wall in 3 s |
| Liderança | Voz de Comando | Squads in their aura ignore the first panic check |

### 9.4 Momento: one signature action per battle

From **Cascudo** (level 5) up, a hero unlocks one **Momento** tied to their vulgo or affinity.

- **Live:** tap the hero's portrait.
- **Offline defense:** set it as a Gatilho in the Plano ("Momento quando…").

| Hero | Momento |
|---|---|
| "Mira" | One guaranteed aimed shot at any visible target |
| "Gato" | Leaps a 2-tile gap between lajes |
| "Muralha" | Ignores suppression for 5 s and draws enemy fire |
| A hero with *Voz de Comando* | Rallies a squad that's routing |

Each hero gets one Momento per battle, and each side gets at most 3. Keeping them rare keeps them dramatic and
easy to read.

### 9.5 Wounds, death, capture ★

Heavy, and permanent.

- **Baleado:** a hero who drops to 0 health is down, not dead. They bleed out in about 20 s. If a squadmate or a
  Logística runner drags them to cover, they survive with a wound. If nobody does, they die.
- **Ferimentos** stay across turns until treated, and some stay forever:

  | Wound | Effect |
  |---|---|
  | Mão baleada (shot hand) | −2 Mira until healed (3 turns) |
  | Joelho (knee) | Can't vault or gap-jump. Permanent −Agilidade. |
  | Estilhaço (shrapnel) | Lower max Vida |
  | Cicatriz (scar) | No mechanical effect. +Fama: people notice. |

- **Treatment:** the **UPA** (public clinic) is slow and cheap, but people ask questions, so it can raise Heat. A
  **médico de confiança** is fast and expensive.
- **Death is permanent.** It triggers the *Velório* event (§9.11), a mural (§5.12), and reactions from every hero
  who was close to them.
- **Capture:** a downed hero left on a field the enemy holds is taken. You can exchange or ransom them through
  Acordos. If their loyalty is low, the rival can turn them, and they bring your Plano de Defesa with them. If it
  isn't settled within a few turns, they're gone. The game doesn't show what happened; it doesn't need to.
- **Prison:** a hero caught in an Operação goes to the Cadeia (§5.13). They come back changed, with one new
  trait: *Endurecido* (hardened), *Conexões na Cadeia* (contacts inside), or *Quebrado* (broken).

### 9.6 Personality: who they are back home ★

Every hero, whether generated or written by hand, comes with:

- **Home sector (*Cria de…*):** where they grew up, and where their family still lives. Fighting in their home
  sector gives them +Disposição (*defendendo a casa*). But their family's house is one of the lit windows in that
  diorama. If it takes damage, their Peso spikes, and if the shot was yours, their loyalty to you collapses.
- **Temperament** (1–2 traits):

  | Trait | In battle | Back home |
  |---|---|---|
  | Esquentado(a) | +damage. May break a Segurar order when shot at. | Starts fights at bailes. Quick to want revenge. |
  | Calado(a) | Better at Emboscar. Makes no sound while still. | Gains Fama slowly. Loyalty holds steady. |
  | Leal | Won't retreat and leave a downed partner | Loyalty fades slowly |
  | Vaidoso(a) | +Disposição when Fama is high. Hates being benched. | Wants the spotlight: bailes, songs, photos (+Heat) |
  | Religioso(a) | +Sangue-frio. Won't fire near an Igreja. | Culto relieves twice the stress. May leave the life. |
  | Ganancioso(a) | +XP from looting | May skim cash or guns from a cargo |
  | Pai / Mãe de família | Retreats earlier | Needs money. Family events come often. Peso builds while away from home. |
  | Sonhador(a) | — | Has a Sonho (below). Thrives when it's fed, crushed when it's denied. |
  | Frio(a) | Immune to grief spikes | The community trusts them less |

- **Motivo (why they're in it):** *Grana pra família* (money for the family), *Pertencimento* (belonging),
  *Vingança* (revenge against a named rival hero), *Medo* (they were forced in), or *Status*. The motive decides
  what raises or lowers their loyalty. Heroes driven by revenge get +Disposição against their target, and may
  ignore orders to chase them.
- **Laços (ties):** named family members (mãe, avó, filho or filha, companheiro or companheira, irmão or irmã).
  Sometimes a sibling is in a rival faction, which opens the *"Do outro lado"* event chain. Plus friends and
  rivals inside your own roster.
- **Sonho (dream, optional):** a life goal. Be an MC. Pass a football tryout (*peneira*). Open a barbershop. Get a
  kid through school. Move to another state. Working toward a Sonho takes time and money in the Rotina. When it
  comes true, the hero may **leave the life** (§9.9), or stay with a huge loyalty boost: *ficou por nós* ("stayed
  for us").

### 9.7 Parceria: bonds and rivalries ★

Heroes who fight in the same squad build **Parceria** (levels 1–5):

| Level | Effect |
|---|---|
| 2 | They cover each other: automatically suppress whoever shoots their partner |
| 4 | They can time their Momentos together |
| 5 | *Irmãos de Laje:* +morale for both while both are alive |

- **The cost:** when a bonded partner dies, the survivor's Peso jumps by 40. Depending on temperament they either
  sit out 2 turns in mourning (*Luto*) or turn reckless with *Sede de Vingança*: +Disposição, ignores retreat
  orders, and may chase the enemy too far.
- **Rivalries:** two heroes after the same cargo, a love triangle, an old grudge. Rivals in the same squad lower
  its cohesion until an event settles it.

### 9.8 Rotina: life in the comunidade ★

Each Manhã, heroes in sectors that saw no fighting since the last Manhã can take one **Rotina** activity instead
of standing guard. On mobile, you drag hero cards onto spots on an illustrated map of the comunidade, and each
activity resolves as a short scene.

**The trade-off:** a hero on Rotina is away. If their sector is attacked that turn, they're missing from the Plano
de Defesa and anonymous soldiers fill in. Standing guard is always an option too: no relief, but full readiness.

| Activity | Where | Effect | Risk |
|---|---|---|---|
| Ficar com a família | Home sector | −Peso, +Lealdade, family events | None, unless the home sector is at war |
| Pelada na quadra | Quadra | +Parceria among the players, +Comunidade, a little +Agilidade | Injury (rare) |
| Culto | Igreja | Big −Peso | A Religioso hero may decide to leave the life |
| Baile | Quadra (when a baile is on) | −Peso, +Fama | +Heat. Fights (Esquentados). Rivals may spot them. |
| Treino na mata | Mata | +XP, +Mira or Agilidade | Costs ammo. Heat if the shooting is heard. |
| Mutirão | Any owned sector | +Comunidade there | — |
| Curso / trabalho | Asfalto | Progress on their Sonho. May open the way out. | Away 2 turns. Heat if recognized. |
| Tratamento | UPA or médico | Heals wounds | UPA: Heat. Médico: cash. |
| Bar do seu Zé | Comércio | Small −Peso, plus one rumor about a rival (intel) | Can pick up the *Bebida* quirk when stressed |

### 9.9 Peso: stress, breaking, and leaving the life

- **Peso goes up from:** battles (more when pinned or flanked), wounds, losing a bonded partner, damage to their
  home sector, Operações, prison, and loyalty conflicts.
- **50+ — Bolado(a) (shaken):** the hero picks up a temporary quirk until the stress comes down:
  - *Insônia:* −Sangue-frio
  - *Paranoia:* shoots at sounds, which gives away their position
  - *Bebida:* −Mira, +Disposição
  - *Pavio:* acts as Esquentado until relieved
- **100 — Crise:** one outcome, picked according to traits and loyalty:

  | Outcome | What happens |
  |---|---|
  | *Desabou* (broke down) | Out for 3 turns |
  | *Largou* (quit) | Deserts |
  | *Virou X9* (turned informant) | Leaks your Planos to a rival for a few turns |
  | *Endureceu* (hardened) | Stress resets. Gains *Frio(a)*, loses a family tie. *Virou outra pessoa.* |
  | *Saiu da vida* | Leaves for good |

- **Leaving the life:** heroes can get out for good, through the church, a job, a dream come true, or a mother's
  plea. You can **let them go**: Respeito with the residents rises, Comunidade in their home sector rises, and
  they get an epilogue card. Or you can refuse, and every hero who saw it loses loyalty. Leaving is never a
  punishment screen. It's one of the endings a hero can earn.

### 9.10 Cargos: putting heroes in charge

Strategic posts, where the hero's personality decides how the job gets done:

| Cargo | Effect | Personality matters |
|---|---|---|
| **Gerente de bonde** | Leads a squad: aura, Gatilho slots | Liderança + Disposição |
| **Frente de setor** | Runs a sector: income, trust, how good its Plano de Defesa is | *Querido na comunidade* raises trust. An Esquentado extorts: more income, less trust. |
| **Armeiro** (armory keeper) | Fewer seizures, guns kept in shape | A Ganancioso one skims rifles to sell |
| **Contato no asfalto** | Convoys and arrego | High Fama gets better deals, and more Heat |
| **Braço direito** | Next in line after the Chefe | Ambitious + low loyalty → may plan a *racha* |

- **Sucessão & Racha:** if the Chefe dies or stays in prison too long, the Braço direito takes over, unless an
  ambitious hero challenges them. A *racha* splits your faction: some sectors and heroes break away as a new
  faction, run by the AI (or by a player, in multiplayer). It's late-scope, and the most dramatic event in the game.

### 9.11 Events: the comunidade talks back

Short written scenes: an illustration, 2–3 choices, and one PT-BR voice line. They trigger from stats, traits,
ties and the state of the world. Brazilian writers write them in Portuguese first.

| Event | Situation | Choices |
|---|---|---|
| **"A mãe do Biel"** | Dona Célia comes to ask you to let her son go | Let him go / Refuse / Pay her bills |
| **"Do outro lado"** | Kauã's older brother is the Frente of the sector you're about to hit | Kauã sits out / He goes anyway (Peso, unpredictable) / Use him to negotiate |
| **"Quinze anos"** | Raissa's daughter's fifteenth-birthday party needs money | Pay (+Lealdade) / Don't |
| **"A música"** | MC Tavinho wrote a funk about the bonde | Let it play (+Respeito, +Fama, +Heat) / Shut it down |
| **"Velório"** | A hero's funeral | Go: the whole roster loses Peso and Comunidade rises, but a daytime gathering draws attention (+Heat). Skip it: −Lealdade. |
| **"Proposta"** | A rival offers a low-loyalty hero money to switch sides | You find out in time… or you don't |
| **"Peneira"** | A club scout from the asfalto wants Wesley at a tryout | Let him go (2 turns away, he may not come back) / Keep him |

These events make the residents **people** without ever making them targets.

### 9.12 Persistence across modes

| Mode | Heroes |
|---|---|
| **Campanha** | Fully persistent. This is the story. |
| **Operação** (co-op) | Your persistent account roster (*seu bonde*). Death is real here. |
| **Temporada** (clans) | Persistent for the season |
| **Guerra / Blitz** (ranked) | Each match starts from a drafted roster at levels 1–3 that grows during the match, like a roguelite run. Nobody can buy or grind an edge. |
| **Baque** (skirmish) | Pre-built heroes at a fixed level |

**Memorial (account-wide):** every hero who died, went to prison or left the life gets an **epilogue card** at the
end of the match. For example:

> *"Gato", 19. Cria do Beco da Pipa. Morreu segurando a escada do Beco 3. Deixou a mãe e uma irmã.*

The cards stay in the Memorial forever. This will be the heaviest thing in the game, and what players remember.

### 9.13 Hero UX on mobile

- **Ficha:** a painted-realistic portrait, the vulgo over the real name, five stat bars, traits, wounds, ties as a
  small relationship web, and the gun they carry with its history card.
- **Level-up:** one screen, two perk cards, tap one. Never more than one decision at a time.
- **In battle:** tap a hero to see their name tag. A portrait strip along the screen edge shows each hero's state
  (ok / pinned / baleado) and whether their Momento is ready.
- **Rotina:** drag cards onto the illustrated comunidade map. Scenes play as swipeable cards with voice lines.
- **Notifications** in radio-chatter style: *"Gato tá mais cascudo."* *"Raissa tá bolada."*

### 9.14 Sim and data notes

- Every soldier in the sim is already an entity. A hero just carries their own stats instead of the kit defaults,
  plus personality weights that feed the squad's utility AI. An Esquentado weights aggression higher; a Leal
  hero gives top priority to dragging a downed partner.
- Hero state lives on the strategic layer, not in the battle. A battle gets a snapshot and returns changes (XP,
  wounds, Destaque, deaths). That keeps the deterministic battle sim small.
- **Events are data:** `{ id, conditions, textKey, voKey, choices: [{ textKey, effects }] }`. Writers author in
  PT-BR, and English is a translation of the same keys. A small condition language means new events never need
  code changes.

---

## 10. Modes & multiplayer

| Mode | Players | Cadence | Notes |
|---|---|---|---|
| **Guerra** ★ | 2–6 | *Rápido* (10 min orders + 20 min Hora do Baque) or *Diário* (12 h + 12 h), or "when everyone is ready" | The flagship mode. Orders are async, attacks are live, and defenses are offline Planos. |
| **Blitz** | 2–4 | 90 s orders + 3 min Hora do Baque, everyone online, 1 baque per turn | A full war in 35–40 min |
| **Baque** (live tactical skirmish) | 1v1, 2v2 | ~5 min | Draft from a fixed budget on a fixed diorama. Ranked. The best onboarding and esports-lite mode. |
| **Operação** (co-op PvE) | 1–3 | One session | Survival and extraction: get the guns out before the sweep closes the ring |
| **Campanha** | 1 | Story | A Cria's rise. Teaches the systems one at a time. |
| **Temporada** (meta) | Clans (*Bondes*) | 6–8 weeks | A city map of fictional complexos that clans claim through Guerras. Each season ends with a Réveillon or Carnaval event. |

### 10.1 Netcode

- **The server owns the truth for everything.** Clients submit orders. A scheduler resolves turns, and worker
  processes run battles with the *same* `sim` package the client uses.
- **Hidden information never leaves the server.** Clients only receive what their side can see. A maphack has
  nothing to read. After a battle, the full replay is unlocked for both sides.
- **Every battle is live and runs on the server.** It streams fog-filtered snapshots at 10–15 Hz, and clients
  smooth between them. With no unit micro and only a few calls, there's no need for client prediction:
  ~200 ms of call latency is fine. The server AI plays an offline defender's side from their Plano.
- **Dropped connections:** if the attacker drops mid-battle, the fight carries on on the server with their
  Ordens. They can rejoin or watch the replay. On mobile networks, this will happen a lot.
- **Replays** = `{ simVersion, seed, dioramaState, plans, liveCommands[] }`, a few kilobytes. The client re-runs
  the sim to play the replay back and to cut highlight clips.

### 10.2 Social

Friends, invite codes, Bondes (clans), spectating live Blitz matches, and push notifications
(*"Ó o baque! Tão subindo na Boca."*, *"Faltam 2h pro fim do turno, parceiro."*). The Crônica, Crônica clips and Memorial
epilogue cards are the sharing hooks.

---

## 11. Mobile UX

- **Orientation:** the tactical layer is landscape. The strategic layer works both ways, so you can check orders
  in portrait on the bus.
- **Strategic map:** orbit the morro with one finger, pinch to zoom. Tap a sector for a radial menu (Mover, Baque,
  Construir, Recrutar, Plano). Drag from one sector to another to draw an order arrow. The arrow shows the link's
  capacity as pips.
- **Deployment:**
  - A squad tray along the bottom. Drag a chip onto the map.
  - Valid tiles glow, colored by tier.
  - While you drag, the tile shows its **cover-arc ring** (8 segments, filled where it's protected) and the
    squad's vision cone.
  - Let go, then drag a small handle to set the facing (snaps to 45°).
- **Tier Slicer ★:** a vertical slider on the right edge that peels away floors above a chosen tier. Roofs turn to
  ghosts, so you can see and place squads in the becos under the lajes. **This is the most important control for
  readability on a small screen.**
- **Threat preview:** a toggle that draws known or suspected enemy fire lanes (from intel) as red fans.
- **Ordem builder:** long-press a squad to build a trigger like a sentence: *"Se [condição] → [ação]"*, with big
  tap targets.
- **Live battle:** the calls (rojões, hero portraits for Momentos, Reforço) sit within thumb reach along the
  bottom edge. Everything else is watching. Tap a squad to follow it. A **director cam** option cuts to the
  dramatic moments: rojões, routs, sniper shots, a legendary gun changing hands.
- **Replays** (for offline defenders and the Crônica): 1×, 2× or 4× speed, or skip to the result.
- **Haptics:** a double pulse for a rojão, a long buzz for a rout, a special pattern when you loot a legendary gun.
- **Performance modes:** *Bateria* (30 FPS, DPR 1, no bloom), *Equilíbrio*, *Qualidade*.
- **Accessibility:** faction **patterns** on top of colors (bandanas, kites), text scaling, and a
  **reduce-flashes** setting for muzzle flashes and fireworks, which matters for photosensitive players.

---

## 12. Tech blueprint v2

### 12.1 Monorepo

```
vulgo/
  packages/
    sim/        # pure TS, zero deps: strategic rules, 30 Hz tactical sim, seeded PRNG, deterministic math
    content/    # kits, units, factions, doctrines as data (JSON + schema validation)
    mapgen/     # complexo generator + per-sector diorama generator (deterministic from seed)
    render/     # three.js: strategic map, tactical diorama, effects, cameras
    ui/         # HUD overlay (lightweight framework; DOM over canvas)
    net/        # protocol types + client SDK
  apps/
    client/     # Vite → PWA + Capacitor (iOS / Android)
    server/     # Node: lobby, turn + Hora do Baque scheduler, authoritative sim workers, Postgres + Redis
    balance/    # headless CLI: thousands of AI-vs-AI battles → win-rate matrices
    editor/     # in-browser dev tool to author sectors and tune dioramas
```

### 12.2 Simulation

- Fixed 30 Hz tick on an integer tile grid. Seeded PRNG (e.g. xoshiro128\*\*), one stream per subsystem.
- **The cross-engine determinism trap:** iOS runs JavaScriptCore, Android runs V8. `+ − × ÷` and `Math.sqrt` are
  exactly rounded on both, but `Math.sin/cos/atan2/exp/pow` are *implementation-approximated* and can differ in
  the last bits. The sim must use lookup tables or its own polynomial approximations, or fixed-point math. If a
  checkpoint hash ever mismatches, the client falls back to server-recorded keyframes.
- **Data baked when a diorama is generated:**
  - a **nav graph** with tier-aware edges (stairs, ladder, vault, gap-jump, mouse-hole) and costs;
  - a **visibility matrix** with tile→tile line of sight and cover type. A few hundred standable nodes makes the
    pairwise table well under 100 KB, so **line of sight at runtime is an O(1) lookup**. Rows touched by
    destruction are recomputed lazily;
  - a **directional cover table:** for each tile, 8 directions × {none, low, high}.
- **Pathfinding:** A\* on the small graph. Flow fields for shared goals (the objective, exit edges for routs).
- **Squad AI:** utility scoring every 0.5 s, using kit-specific target priorities (the Lajeiro goes Gerente →
  Olheiro → Ponto 50 crew).
- On the client, the sim runs in a **Web Worker** and posts snapshots as transferable typed arrays.

### 12.3 Rendering budget

- **Strategic map:** a hillside heightfield with sector polygons extruded and stepped by elevation, crisp borders,
  faction-tinted fills, animated kite sprites over each sector, and troop counters as DOM or SDF-text sprites.
- **Tactical static geometry:** kitbash modules (brick cube, slab, stair, ladder, low and high wall, caixa d'água,
  antenna, power pole) **merged into a few large geometries per material**, with one PBR-lite texture atlas
  and baked lightmaps. Static scenery costs about 5–10 draw calls. The realism comes from lighting and
  materials, not triangles.
- **Units:** one `InstancedMesh` per silhouette (6–8 meshes), with faction cloth color per instance. Hero variants
  (clothing, build) are extra silhouettes. Animation uses vertex animation textures baked from motion-capture
  clips, so instancing survives realistic movement.
- **Effects:**
  - tracers as instanced stretched quads (additive);
  - muzzle flashes as instanced sprites;
  - rojões as GPU particles with gravity in the shader;
  - a few soft smoke sprites.
- **Lighting:**
  - one hemisphere light and one moonlight directional, with at most one small shadow map;
  - baked vertex ambient occlusion;
  - **emissive windows** controlled per instance (lit = occupied);
  - streetlight pools as additive decals or cones instead of real point lights. Point lights are expensive per
    fragment on mobile, so keep 4 or fewer real lights.
- **Post-processing:** selective bloom only in *Qualidade*. Other modes fake the glow with sprites.
- **Targets:** under 40 draw calls and 150k triangles. 60 FPS on a 2021 mid-range Android, 30 FPS minimum on
  low-end.
- **Assets:** glTF with meshopt compression and KTX2/Basis textures.

### 12.4 Backend & tooling

- Node, Postgres for durable state, Redis for timers and queues. Push via FCM and APNs. The sim version is pinned
  per match, and content updates only take effect between matches.
- **Balance harness ★:** for every pair of compositions on every diorama archetype, run N seeds. Output win-rate
  heatmaps, time to kill, battle length and rout rate. Run it in CI so a balance regression fails the build.

---

## 13. Art & audio direction: heavy, realistic

- **Look:** grounded, documentary realism on a mobile budget.
  - Realistic proportions. Buildings are at most ~1.1× real height, just enough for the tiers to read.
  - PBR-lite materials on a shared atlas, baked lightmaps and ambient occlusion, filmic tone mapping (AgX or
    ACES), and subtle film grain.
  - The realism comes from **lighting, materials and density of detail**, not polygon count.
- **Palette:**
  - sodium-orange becos and cold moonlight on the lajes;
  - raw brick and unfinished concrete;
  - rusted rebar sticking up from every laje, the next floor that never got built;
  - the faded blue of the caixas d'água.
  Faction colors appear only on cloth.
- **People:** realistic figures in everyday clothes: bermudas, chinelos, football jerseys (generic, no real club
  crests), backpacks, coletes on the soldiers. Heroes stand out by clothing and silhouette, never by a glow.
- **Signature details:**
  - gato wiring, laundry lines, satellite dishes, half-finished floors;
  - hand-painted shop signs and evangelical church banners;
  - pixação that changes when a sector changes hands;
  - kites, and the city and the sea below.
- **Portraits & events:** painted-realistic illustrations (not photos), framed like documentary stills.
- **Camera:** the tactical view is a clean isometric orbit, built for readability. The director cam uses longer
  lenses, slight handheld sway and focus pulls: documentary, not action movie.
- **Violence:** unflinching but not gratuitous. Muzzle flash, dust, a figure going down, a portrait going grey.
  No slow-motion, no gore showcases.
- **Audio:**
  - recorded gunfire echoing off the hillside;
  - radio chatter (PT-BR voice) as the notification voice;
  - distant funk, hymns from the culto on Sundays, dogs, motorcycles, rojões.
  The silence after a battle matters as much as the battle.
- **Music:** sparse and adaptive, with local producers for both the funk and the score. A tension layer rises with
  suppression on the field.

---

## 14. Sensitivity, authenticity & platform notes

Short and practical. These protect the game as much as anyone else:

- **Everything is fictional:** complexos, factions, characters, police units. No real faction names, real favela
  names or real insignia. That avoids legal risk, store rejection, and stigmatizing real communities.
- **The drug economy stays abstract:** a *boca* is an income node that sells "mercadoria", and drug use is never
  shown. Residents are never targets (§6.9).
- **Hire from the communities the game depicts:** writers, artists, funk producers, voice actors, consultants.
  Authenticity is this game's moat.
- **Ratings:** the realistic tone makes this a firm M / PEGI 18 / ClassInd 18. Mobile stores allow it, but crime
  themes with realistic weapons get scrutiny, so put screenshots and the store listing through review early.
- **Heavy, not exploitative:** the weight comes from named people and what happens to them (§1.1, §9). Write
  the hero events about families, grief and prison *with* people who have lived them, not just *about* them.
- **Moderation:** chat moderation and safe defaults (the phrase wheel) for multiplayer.

---

## 15. Roadmap to a vertical slice

| Milestone | Scope | The question it answers |
|---|---|---|
| **M0 · Uma Laje** | `sim` core, 1 hand-built diorama, 4 kits (Cria, Contenção, Barricadeiro, Olheiro), Ordens, live calls (rojões, Momentos), Tier Slicer, 1–2 heroes per side, against an AI-run Plano de Defesa. Runs in a phone browser. | Is placement plus a live battle with few calls **fun and readable on a phone**? |
| **M1 · Um Morro** | 12-sector strategic map, hotseat and AI, Arsenal com História, Heat, Planos de Defesa, all 8 core kits, **heroes** (stats, XP, vulgo, wounds, permadeath) | Does the two-layer loop create stories? |
| **M2 · Guerra** | Server, accounts, 2–4 player Guerra, Hora do Baque, Defesa ao vivo, push notifications, replays, **Rotina** and the first ~30 Carioca event scenes | Do defenders stay engaged without being online? |
| **M3 · Três Facções** | Factions and doctrines, Operações, Comunidade as information, diorama generator, day cycle, **Peso**, **Cargos** | Is asymmetry balanced? Does the Heat economy self-correct? |
| **M4 · Soft launch** | Blitz and Baque modes, cosmetics, telemetry, balance harness in CI | Retention, session length, store approval |

**Biggest risks:**

1. Reading vertical battles on a 6" screen. Mitigation: Tier Slicer and M0 playtests.
2. Offline defense feeling passive. Mitigation: plan editing, intel, Defesa ao vivo and push notifications.
   Measure it.
3. Territory snowballing. Mitigation: Heat, convoy ambushes, the A Paz endgame.

---

## 16. Monetization (fair by construction)

- The heavy tone points to **premium**: one price, then expansions with new complexos and factions (A Voz do Morro
  is a natural first one). If it goes free-to-play: cosmetics only, no gacha.
- Never sell power. **Never sell guns**: it would break the Arsenal economy and look awful. **Never sell heroes,
  XP or revives**: a death you can pay to undo isn't a death.
- **Grounded cosmetics only** (no neon, nothing that breaks the realism): kite designs, bandanas, clothing styles,
  moto paint, laje graffiti, mural styles, frames for the gun wall.
- **Seasonal events:**
  - *Réveillon:* free rojões everywhere, but signals drown.
  - *Carnaval:* bailes everywhere, a truce economy.
  - *Copa:* during match events, everyone stops fighting and income goes up.
- **Seasonal maps:** new fictional complexos with new geography hooks: one split by a railway, one built around a
  teleférico, one ringed by the sea.

---

## 17. Open questions

**Decided**

| Question | Decision |
|---|---|
| Tone | Heavy and realistic (§1.1) |
| Language | Carioca first everywhere, English as an option (§1.2) |
| Title | *Vulgo* (§1.2) |
| RPG layer | Heroes with individual growth and lives back in the comunidade (§9) |
| Scale | Squads: 6–10 per side, 4–5 soldiers each |
| Heroes in ranked | Reset every ranked match and grow during it. Persistent in Campanha, co-op and seasons (§9.12). |
| Battle model | Offline defense, live attack, few mid-battle calls (§5.4, §6.5) |
| Launch content | Multiplayer focus, plus a story campaign |
| Defesa ao vivo | A defender who joins live can **turn** squads during the attacker's deploy window, but not move them |
| Business model | Decide later |

**Still open**

1. **Baque cap:** is 2 attacks per turn right, or too tight for 6-player wars?
2. **Campaign shape:** a linear story of one cria's rise, or a branching one driven by hero events (§9.11)?

---

## Glossário

| Term | Meaning in game |
|---|---|
| Morro / Complexo | The hillside map / a cluster of communities |
| Asfalto | The formal city below; the map edge |
| Beco / Viela / Escadaria | Narrow alley / passage / staircase |
| Laje | Flat concrete rooftop, the key vertical terrain |
| Caixa d'água | Water tank, the highest perch |
| Puxadinho | Improvised extension; here, adding floors |
| Gato / Gatonet | Illegal power / cable hookup |
| Mutirão | Collective community work |
| Valão / Pinguela | Open canal / makeshift footbridge |
| Mata | Forest above the morro |
| Boca | Income node / sales point |
| Cria | Someone born and raised on the morro |
| Bonde | Crew / squad / clan |
| Contenção | Armed guards |
| Olheiro / Fogueteiro | Lookout / lookout who fires fireworks |
| Baque | A raid or attack |
| Correr do baque | To flee the fight (rout) |
| Catar | To pick up (loot) |
| Entocar | To hide away |
| X9 | Informant / snitch |
| Arrego | Bribe paid to the police |
| Salve | An order or message, often sent from prison |
| Proceder / Palavra | Code of conduct / your word |
| Fechado com | Loyal to |
| Dono do Morro | Whoever runs the hill |
| Vulgo | A hero's street nickname, earned in battle |
| Moleque / Cascudo / Brabo | Hero ranks: rookie / hardened veteran / feared |
| Disposição | Grit, the will to fight |
| Malícia | Street sense, awareness |
| Sangue-frio | Composure under fire |
| Destaque | Standing out; how anonymous soldiers become heroes |
| Peso | "Weight": a hero's stress |
| Rotina | Downtime activities in the comunidade |
| Pelada | A casual football game |
| Culto | An evangelical church service |
| Velório | A wake / funeral |
| Peneira | A football club tryout |
| UPA | Public emergency clinic |
| Sair da vida | To leave the life of crime |
| Racha | A split inside a faction |
| Confronto | An attack that made contact and is waiting to be fought |
| Hora do Baque | The window in each turn when attacks are fought live |
| Defesa ao vivo | A defender joining their own battle live |
| Bolado(a) | Shaken, upset (a hero's stress state) |
| Coé | Carioca greeting (from *qual é*) |
| Partiu / Bora | Let's go |
| Papo reto | Straight talk |
| Parceiro | Partner, buddy |
