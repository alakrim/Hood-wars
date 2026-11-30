# HOOD WARS — Design Bible v0.2

> *Two layers, one hill. Win the block in 90 seconds. Win the morro in 30 turns. Survive the dawn.*

**Status:** brainstorm / expansion of the v0.1 blueprint. Everything here is a proposal to argue with.
Numbers are starting values for tuning, not commitments. ★ marks what I'd put in the first vertical slice.

---

## 0. The pitch in one breath

Hood Wars is a mobile-first, multiplayer, two-layer strategy game set on a **fictional** Rio hillside complexo.
On the **strategic layer** you play a simultaneous-turn territory war over 25–40 sectors, with the grand-strategy
feel of *Age of Civilizations* and secret orders like *Diplomacy*. When forces collide, the camera drops into a
**vertical 3D diorama** of that exact block. You place squads across alleys, staircases and lajes, then watch a
60–120 second deterministic auto-battle play out.

Height is armor. Sound is intel. Guns carry history. And at dawn the state comes for whoever made the most noise.

---

## 1. Design pillars

1. **The hill is the weapon.** Every rule should make elevation, choke points and sightlines matter more than
   raw numbers. If a mechanic works the same on a flat map, cut it or rework it.
2. **People can be replaced. Guns and trust can't.** Three scarce currencies (Arsenal, Comunidade, Respeito)
   carry the long-term drama. Cash and manpower are the short-term ones.
3. **Loud wins battles, quiet wins wars.** Every strong option generates Heat. Good players know when to go quiet.
4. **Every match writes a story.** Named weapons, named leaders, scars on the terrain, murals for the fallen.
   Players should leave a match with anecdotes, not just a win or a loss.
5. **Thumb-first, async-native.** Every decision fits in under 2 minutes on a phone. Nothing in the core loop
   needs both players online at the same time.

---

## 2. What I'd change in the v0.1 blueprint

The blueprint is strong. These are the pressure points I'd fix before building:

| v0.1 assumption | Problem | Proposal |
|---|---|---|
| Live tactical calls (Avançar / Segurar / Recuar) during battles | Multiplayer on mobile is mostly async. You can't require a defender to be online when they're attacked. | **Planos de Defesa** + **Ordens** (if/then triggers) + **Rojões** as pre-programmable calls. The same system works live and async (§5.4, §6.5). |
| "Attackers deploy first, or both deploy simultaneously" | Simultaneous deploy needs both players present. Attacker-first makes defense passive. | The defender's standing plan is written *in advance*. Defending becomes a skill of *anticipation*: read the enemy massing, then edit the plan. |
| Heat only punishes the player who generates it | Players will look for ways to aim Heat at rivals. | Make that a feature: **Denúncia** (§5.8), a costly and traceable way to call the state on someone else. |
| 60v60 individual soldiers | Hard to read on a 6" screen, and the draw-call budget isn't the hard limit, legibility is. | 6–10 **squads** of 3–5 soldiers per side. Still renders as 60v60, but you think in squads. |
| Milícia makes half the Heat | Likely the dominant pick in a Heat-driven game. | Keep the low Heat, but cap its Comunidade at 75 (extortion breeds resentment) and keep manpower tiny. |
| Territory snowballs (classic grand-strategy problem) | The leader keeps growing. Late joiners or losers check out. | Built-in catch-up: Heat concentrates on whoever is loudest and biggest, convoys can be intercepted, and the optional **A Paz** endgame (§5.14) rewards trust over territory. |
| Units are classes | Classes disconnect from the "weapons are assets" idea. | **Kits, not classes:** a squad's role *is* the gear it carries from the Arsenal. Lose the rifles, lose the role (§7.1). |

---

## 3. The sparkle list: 20 expansions at a glance

| # | Idea | One-liner | Layer |
|---|---|---|---|
| 1 ★ | **Planos de Defesa** | Every sector stores a standing defensive deployment. Attackers deploy when they give the order. This makes battles fully async. | Both |
| 2 ★ | **Arsenal com História** | Every rifle is a named entity with a serial number, kill count and owner history. Legendary guns swing morale and become war objectives. | Strategic |
| 3 ★ | **Comunidade é Informação** | Community Control *is* fog of war. High trust gives you a free early-warning network. Low trust means an X9 leaks your deployment. | Both |
| 4 ★ | **The day cycle** | Each turn is a time of day: Tarde → Noite → Madrugada → Manhã. Operations hit at Madrugada. Battles inherit the lighting. | Both |
| 5 ★ | **Som do Baque** | Gunfire, engines and rojões make sound, and sound reveals fuzzy positions through the fog. | Tactical |
| 6 ★ | **Ordens** | One-line if/then triggers per squad ("if the Gerente falls → fall back to the caixa d'água") replace live micro. | Tactical |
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
| 20 | **Highlight replays** | A deterministic sim makes replay files tiny, so the game can auto-cut a 15 s clip of the best sniper shot or rout to share. | Meta |

---

## 4. The core loop

```mermaid
flowchart LR
  A["Strategic turn<br/>secret orders"] --> B["Resolution<br/>moves by speed class"]
  B --> C{"Contact?"}
  C -- no --> E["Heat & Comunidade<br/>update"]
  C -- yes --> D["Tactical battle<br/>Plano de Ataque vs Plano de Defesa"]
  D --> L["Loot, routs, scars"]
  L --> E
  E --> F{"Madrugada?"}
  F -- yes --> G["Operação hits<br/>the hottest sectors"]
  F -- no --> A
  G --> A
```

| Unit of play | Target length |
|---|---|
| Strategic orders | 60–120 s |
| Attack deployment | 30–60 s |
| Battle playback | 60–120 s (2×/4× speed, or skip to the result) |
| Live Blitz match | 25–35 min |
| Async war | 20–30 turns over 3–10 days |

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
| **Manhã** | Dawn haze | Convoys arrive. Income and upkeep are paid. |

So the rhythm teaches itself: hit hard at night, go quiet before dawn, restock in the morning.

**Phases inside a turn** (all players at once):

1. **Intel:** olheiros, the Topo and your community network reveal what they can. Enemy troop counts show as
   ranges ("4–6 squads"), not exact numbers.
2. **Orders** (secret, on a timer): move, baque (attack, with a Plano de Ataque), reinforce, build, recruit,
   diplomacy, events.
3. **Resolution:** moves resolve by speed class (Moto > Cria > infantry > heavy). Then link caps and collisions.
   Then battles run on the server.
4. **Aftermath:** loot changes hands, routed squads move, scars are applied, Heat and Comunidade update.
5. **Madrugada only:** the Operação (§5.8).

### 5.4 Async-native battles ★

**The problem:** real-time battles need both players present. Async turns don't have that.

**The solution:**

- **Defender:** each owned sector stores a **Plano de Defesa**, a saved deployment of placements, facings and
  Ordens. You can edit it at any time. The AI builds a default from templates (*Fecha a Entrada*, *Lajes Altas*,
  *Defesa Elástica*), so a new player is never defenseless.
- **Attacker:** you place your **Plano de Ataque** on the spawn edge when you issue the baque. You see only what
  your intel shows of the defense.
- **Server** runs the battle. Both players get the replay and a push notification: *"Sua Boca foi atacada na
  madrugada — assista."*
- **Prontidão:** mark squads in a sector as reserve. They join battles in adjacent friendly sectors 30 s in,
  entering from the edge they'd arrive on.
- **Live mode** uses the same flow: both sides deploy against a 45 s timer and can call rojões live.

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
- When a named Frente falls defending a sector, a **mural** appears on a wall there. Defenders of that sector get
  +morale for the rest of the match.
- At the end of the match, a **Crônica** recaps the story: *"Turno 7, Madrugada: 'O Pregador' changed hands on the
  Escadão…"* It's shareable.

### 5.13 Leaders

- **Chefe** (one per faction, your avatar): global buffs. Never on the battlefield, except through the risky
  *Presença do Chefe* event (huge morale, huge risk).
- **Frentes / Gerentes:** 3–5 named leaders per faction, with traits:
  - *Cria do Topo*: +vision when attacking uphill
  - *Estrategista*: +1 Ordem slot for the squads around them
  - *Pavio Curto*: +attack, −morale stability
  - *Querido na Comunidade*: +trust where stationed
  They gain XP. Death is permanent unless they're evacuated (Logística kit).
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

### 6.5 Ordens & Rojões ★

The system is the same in async and live play.

Each squad gets:

- a **Postura:** Segurar, Avançar, Flanquear, or Emboscar (hold fire until the enemy is within X tiles), and
- **Gatilho** slots: 1 base, +1 from a Gerente or a trait. A trigger is a condition plus an action:
  - **Conditions:** *if suppression > 70%*, *if the Gerente falls*, *if an enemy appears on laje X*, *on the
    rojão signal*, *after T seconds*, *if a moto is spotted*.
  - **Actions:** *fall back to [tile]*, *advance to [tile]*, *change posture*, *throw a grenade at [area]*,
    *open fire*.

**Rojões** are your command tokens: 3 per battle, +1 per Olheiro squad.

- **Live:** tap to fire one. It's a global call: everyone advance, everyone hold, everyone fall back, or "signal"
  (which sets off the *on rojão* triggers).
- **Async:** you schedule them ahead of time: *rojão at T+40 s*, or *rojão when a moto is spotted*.
- **The cost:** every rojão reveals the Olheiro who fired it to *everyone* for 3 s. Commanding means exposing
  your eyes.

### 6.6 Catar o fuzil

- Squads that are killed or rout drop their kit as glowing pickups on the tile.
- Any adjacent infantry squad can spend 2 s to *catar* (grab) it. If your side holds the field at the end, the gun
  goes into your Arsenal with its history. Crias grab fastest.
- This creates mini-objectives and small stories in the middle of a battle.

### 6.7 Objective & timer

- Every map has a **Ponto**: the boca's door, the top of the stairs, the caixa d'água.
- Battles last 90 s in live play and 120 s in async play. Attackers win if they hold the Ponto uncontested when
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

A squad is 3–5 soldiers, one kit, and optionally a Frente. The kit decides the role.

| Role | Kit (from the Arsenal) | Cost | Tweaks on top of v0.1 |
|---|---|---|---|
| **Olheiro / Fogueteiro** | Radio + rojões | Cheap | Carries the battle's command rojões (§6.5). Sees 360°. |
| **Cria / Vapor** | Pistol / SMG | Cheap | Fastest *catar*. Gap-jumps. Silent when walking. |
| **Contenção** | 4× fuzil + ammo | 4 rifles | The backbone. Burns ammo fastest. |
| **Barricadeiro** | Steel plate + shotgun | 1 shield | Sets a barricade during deployment. Can push a **mobile shield up stairs**, a vertical breach. |
| **Lajeiro** | Precision rifle | Rare | Targets Gerentes, Olheiros, then Ponto 50 crews. |
| **Granadeiro** | Grenades / molotovs | Consumable | Molotovs are cheap and craftable. Grenades only come by convoy. High Heat. |
| **Bonde de Moto** | 2 motos + SMGs | 2 motos | Acessos only. Very loud (heard 8 tiles away), so it can be countered. |
| **Gerente / Frente** | Named leader | — | Aura. Traits. Permadeath. |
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

Fictional names suggested. **Never use real faction names** (§13).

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

## 9. Modes & multiplayer

| Mode | Players | Cadence | Notes |
|---|---|---|---|
| **Guerra** (async) ★ | 2–6 | Turns every 5 min, 1 h or 24 h, or "when everyone is ready" | The flagship mode. Planos de Defesa make it work. |
| **Blitz** (live strategic) | 2–4 | 90 s orders, 45 s live deploys | A full war in 25–35 min |
| **Baque** (live tactical skirmish) | 1v1, 2v2 | ~5 min | Draft from a fixed budget on a fixed diorama. Ranked. The best onboarding and esports-lite mode. |
| **Operação** (co-op PvE) | 1–3 | One session | Survival and extraction: get the guns out before the sweep closes the ring |
| **Campanha** | 1 | Story | A Cria's rise. Teaches the systems one at a time. |
| **Temporada** (meta) | Clans (*Bondes*) | 6–8 weeks | A city map of fictional complexos that clans claim through Guerras. Each season ends with a Réveillon or Carnaval event. |

### 9.1 Netcode

- **The server owns the truth for everything.** Clients submit orders. A scheduler resolves turns, and worker
  processes run battles with the *same* `sim` package the client uses.
- **Hidden information never leaves the server.** Clients only receive what their side can see. A maphack has
  nothing to read. After a battle, the full replay is unlocked for both sides.
- **Live Baque:** the server streams fog-filtered snapshots at 10 Hz and clients smooth between them. An
  auto-battler with occasional commands doesn't need client prediction; ~200 ms of command latency is fine.
- **Replays** = `{ simVersion, seed, dioramaState, plans, liveCommands[] }`, a few kilobytes. The client re-runs
  the sim to play the replay back and to cut highlight clips.

### 9.2 Social

Friends, invite codes, Bondes (clans), spectating live Blitz matches, and push notifications
(*"Sua Boca tá sendo atacada!"*, *"Faltam 2h pro fim do turno"*). The Crônica and highlight clips are the
sharing hooks.

---

## 10. Mobile UX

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
- **Battle playback:** 1×, 2× or 4× speed, skip to result, tap a squad to follow it. A **director cam** option cuts
  to the dramatic moments: rojões, routs, sniper shots, a legendary gun changing hands.
- **Haptics:** a double pulse for a rojão, a long buzz for a rout, a special pattern when you loot a legendary gun.
- **Performance modes:** *Bateria* (30 FPS, DPR 1, no bloom), *Equilíbrio*, *Qualidade*.
- **Accessibility:** faction **patterns** on top of colors (bandanas, kites), text scaling, and a
  **reduce-flashes** setting for muzzle flashes and fireworks, which matters for photosensitive players.

---

## 11. Tech blueprint v2

### 11.1 Monorepo

```
hood-wars/
  packages/
    sim/        # pure TS, zero deps: strategic rules, 30 Hz tactical sim, seeded PRNG, deterministic math
    content/    # kits, units, factions, doctrines as data (JSON + schema validation)
    mapgen/     # complexo generator + per-sector diorama generator (deterministic from seed)
    render/     # three.js: strategic map, tactical diorama, effects, cameras
    ui/         # HUD overlay (lightweight framework; DOM over canvas)
    net/        # protocol types + client SDK
  apps/
    client/     # Vite → PWA + Capacitor (iOS / Android)
    server/     # Node: lobby, async turn scheduler, authoritative sim workers, Postgres + Redis
    balance/    # headless CLI: thousands of AI-vs-AI battles → win-rate matrices
    editor/     # in-browser dev tool to author sectors and tune dioramas
```

### 11.2 Simulation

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

### 11.3 Rendering budget

- **Strategic map:** a hillside heightfield with sector polygons extruded and stepped by elevation, crisp borders,
  faction-tinted fills, animated kite sprites over each sector, and troop counters as DOM or SDF-text sprites.
- **Tactical static geometry:** kitbash modules (brick cube, slab, stair, ladder, low and high wall, caixa d'água,
  antenna, power pole) **merged into a few large geometries per material**, with vertex colors and one texture
  atlas. Static scenery costs about 5–10 draw calls.
- **Units:** one `InstancedMesh` per silhouette (6–8 meshes), with faction color per instance. Animation comes
  from vertex animation textures, or a simple procedural sway in the vertex shader.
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

### 11.4 Backend & tooling

- Node, Postgres for durable state, Redis for timers and queues. Push via FCM and APNs. The sim version is pinned
  per match, and content updates only take effect between matches.
- **Balance harness ★:** for every pair of compositions on every diorama archetype, run N seeds. Output win-rate
  heatmaps, time to kill, battle length and rout rate. Run it in CI so a balance regression fails the build.

---

## 12. Art & audio direction

- **Palette:**
  - a dusk sky in purple and blue;
  - warm sodium orange in the becos;
  - cool moonlight cyan on the lajes;
  - terracotta brick and raw concrete;
  - the iconic **blue of the caixas d'água**.
  Faction color appears **only on cloth**: bandanas, kites, flags. That keeps the world coherent and the factions
  readable.
- **Shapes:** stylized low-poly with chunky silhouettes. Buildings are about 1.3× taller than real, so the tiers
  read clearly.
- **Signature details:**
  - tangled gato wiring hanging between poles;
  - satellite dishes and laundry lines;
  - **pixação tags that change to the new owner's tag when a sector flips**;
  - kites dancing over controlled sectors;
  - the asfalto's city lights below, and the sea on the horizon.
- **Audio:**
  - funk drifting over from bailes. Licensing local producers is both an opportunity and an authenticity win;
  - motorcycle revs;
  - dogs barking when sound events happen near them;
  - each type of rojão call gets its own firework color and sound, so the fireworks double as UI.
- **Music:** adaptive. A tension layer rises with the suppression levels on the field.

---

## 13. Sensitivity, authenticity & platform notes

Short and practical. These protect the game as much as anyone else:

- **Everything is fictional:** complexos, factions, characters, police units. No real faction names, real favela
  names or real insignia. That avoids legal risk, store rejection, and stigmatizing real communities.
- **The drug economy stays abstract:** a *boca* is an income node that sells "mercadoria", and drug use is never
  shown. Residents are never targets (§6.9).
- **Hire from the communities the game depicts:** writers, artists, funk producers, voice actors, consultants.
  Authenticity is this game's moat.
- **Ratings:** expect M / PEGI 18 / ClassInd 18. Mobile stores allow it, but crime themes with realistic weapons
  get scrutiny, so put screenshots and the store listing through review early.
- **Moderation:** chat moderation and safe defaults (the phrase wheel) for multiplayer.

---

## 14. Roadmap to a vertical slice

| Milestone | Scope | The question it answers |
|---|---|---|
| **M0 · Uma Laje** | `sim` core, 1 hand-built diorama, 4 kits (Cria, Contenção, Barricadeiro, Olheiro), Ordens, rojões, Tier Slicer, replay viewer. Runs in a phone browser. | Is placement plus auto-battle **fun and readable on a phone**? |
| **M1 · Um Morro** | 12-sector strategic map, hotseat and AI, Arsenal com História, Heat, Planos de Defesa, all 8 core kits | Does the two-layer loop create stories? |
| **M2 · Guerra Async** | Server, accounts, 2–4 player async, push notifications, replays | Do defenders stay engaged without being online? |
| **M3 · Três Facções** | Factions and doctrines, Operações, Comunidade as information, diorama generator, day cycle | Is asymmetry balanced? Does the Heat economy self-correct? |
| **M4 · Soft launch** | Blitz and Baque modes, cosmetics, telemetry, balance harness in CI | Retention, session length, store approval |

**Biggest risks:**

1. Reading vertical battles on a 6" screen. Mitigation: Tier Slicer and M0 playtests.
2. Async defense feeling passive. Mitigation: plan editing, intel and push notifications. Measure it.
3. Territory snowballing. Mitigation: Heat, convoy ambushes, the A Paz endgame.

---

## 15. Monetization (fair by construction)

- Free-to-play, cosmetics only, or premium. Never sell power, and **never sell guns**: it would break the Arsenal
  economy and look awful.
- **Cosmetics that fit the world:** kite designs, bandanas, moto paint, laje graffiti, rojão colors, mural styles,
  frames for the gun wall.
- **Seasonal events:**
  - *Réveillon:* free rojões everywhere, but signals drown.
  - *Carnaval:* bailes everywhere, a truce economy.
  - *Copa:* during match events, everyone stops fighting and income goes up.
- **Seasonal maps:** new fictional complexos with new geography hooks: one split by a railway, one built around a
  teleférico, one ringed by the sea.

---

## 16. Open questions

1. **Rhythm:** mostly async, with a Diplomacy-like pace, or mostly live, with short competitive sessions? This
   decides whether Planos de Defesa or live deploys are the centerpiece.
2. **Tone:** gritty-realistic or stylized and pulpy (graphic-novel colors, exaggerated shapes)? It affects the
   rating, the store risk and the art budget.
3. **Language:** Portuguese-first or English-first? Using the slang as UI language is a big flavor win.
4. **Scale:** 6–10 readable squads per side, or a true 60v60 swarm?
5. **Launch content:** a PvE campaign at launch, or multiplayer only?
6. **Business model:** premium, cosmetic F2P, or a passion project?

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
