# Round 1 — Gemini (Neon)

## What the Project Really Needs

M0 (*Uma Laje*) proved vertical 3D skirmishes with offline defense plans and minimal live calls read cleanly on a phone. To become a compelling game, **M1 · Um Morro** needs **consequence across turns**: every gun, wound, scar, and named soldier must persist after the 90-second timer ends.

Core M1 deliverables:
1. **12-sector strategic loop** (vs AI + hotseat): typed links (`acesso`, `beco`, `laje`, `pinguela`, `trilha`), 4-phase day cycle (`Tarde → Noite → Madrugada → Manhã`), secret orders, and a **Confronto** queue.
2. **Seeded diorama generator** by sector type, route-based spawn edge (*Trilha da Mata* spawns uphill), persistent scars/barricades, and time-of-day lighting.
3. **Arsenal com História, Heat & Comunidade**: serialized rifles with kill/owner logs and mid-battle *catar* looting; Heat triggering Madrugada **Operações** (*Entocar / Dispersar / Segurar*); Comunidade driving passive intel vs X9 leaks.
4. **Persistent Heroes**: role-based XP, levels/perks, auto-earned *vulgo*, wounds across turns (UPA vs médico), permadeath, **Memorial** epilogues, and local save persistence.
5. **Audio**: M0 is silent, yet the pillars center on *"sound is intel"* and *"the silence after a battle"*.

## Technologies

- **Stay lean:** keep TypeScript, Vite, Three.js, Vitest, and vanilla DOM (`src/ui/dom.ts`). Skip React/heavy frameworks so mobile cold-start, memory, and battery stay tight.
- **Pure deterministic sim:** extend `tsconfig.sim.json` (no DOM, no `three`, no trig, seeded `Rng`) to strategic sim and mapgen.
- **Web Audio API:** procedural/layered sound engine (gunfire with hillside echo, rojões, radio squelch, distant morro ambience) with zero heavy asset downloads.
- **Optional Web Worker:** offload `buildGrid` LOS baking and AI turn search so mobile UI stays smooth.
- **Persistence:** versioned `localStorage`/IndexedDB JSON saves for campaigns and the account Memorial.
- **CI invariant harness:** extend `scripts/batch.ts` to verify generated dioramas (non-climber reachability, sightlines, 30–50% attack win bands).

## Architecture

Keep M0's `src/sim / content / render / ui / i18n` layout (defer monorepo split to M2 server work while keeping clean boundaries):

- **`src/sim/strategic/`** (`morro.ts`, `campaign.ts`, `arsenal.ts`, `heroes.ts`, `operacao.ts`, `ai.ts`): pure state machine `resolveTurn(state, orders, rng)` outputting Confrontos, Heat/Comunidade shifts, and **Crônica** logs.
- **`src/sim/mapgen.ts`:** deterministic `generateSectorMap(seed, sectorType, state) → MapDef` using archetype skeletons plus non-climber connectivity repair.
- **Battle Bridge:** strategic layer passes `BattleSnapshot` (diorama, spawn edge, lighting, serialized guns, heroes, X9 intel mask) into `Battle` and ingests `BattleResult` deltas (XP, *Destaque*, wounds, loot, scars, Heat/Comunidade).
- **`src/render/`:** share **one** `WebGLRenderer` across a 3D stepped hillside strategic map (`strategic.ts`: extruded tiers, animated *pipas*, link-cap arrows, day-cycle skies) and tactical `world.ts`.
- **`src/audio/`:** pure observer subscribed to `BattleEvent` and turn changes; never touches sim rules.

## AAA Polish Ideas (Grounded & Mobile-First)

1. **Strategic → Tactical Dive:** tapping a Confronto zooms smoothly into that sector's diorama under matching time-of-day lighting (harsh Tarde, sodium Noite, dark Madrugada, hazy Manhã).
2. **Documentary Soundscape & "Silence After":** spatial gunfire echoes, radio PTT static on Carioca callouts, distant dogs/funk in calm turns, and an abrupt hush when combat ends.
3. **Tactile Gun Wall & Memorial:** documentary cards for legendary rifles (*"O Pregador — 4 donos"*) and fallen/retired heroes, plus a shareable **Crônica**.
4. **Deploy Cover Ring & Director Cam:** 8-segment cover-arc ring during deploy; optional documentary **Director Cam** framing rojões, routs, and rescues.
5. **Interactive Carioca Dicionário:** tap underlined slang in English mode for inline tooltips that unlock glossary entries.

## Risks

- **Broken procedural maps:** stranded lajes or 100%-hold choke points ruin tactics. *Mitigation:* curated skeletons + automated pathing and `sim:batch` gates.
- **Mobile GPU/UX bloat:** two 3D layers can strain phones. *Mitigation:* single WebGL context, <40 draw calls, ≤2-tap flows, headless Chromium checks (landscape + portrait).
- **Scope creep:** full diplomacy, Teleférico, or networking in M1 stalls playability. *Mitigation:* strict M1 cutline with M2-ready hooks.
- **Determinism drift:** enforce no-trig / fixed-order iteration across strategic sim and mapgen via Vitest hash tests.

## What I'd Like to Own

- **Diorama generator & validation** (`src/sim/mapgen.ts`) + route spawn edges, day-cycle/scar/mural modifiers.
- **3D Strategic Morro renderer & polish** (`src/render/strategic.ts`, cover rings, Director Cam, scars/lighting).
- **Web Audio soundscape** (`src/audio/`) + **Strategic Map, Arsenal, Hero Ficha, Memorial & Dicionário UI** (`src/ui/`, `src/i18n/`).
- Co-design the `BattleSnapshot ↔ BattleResult` contract upfront with Claude for clean integration.
