import { describe, expect, it } from 'vitest';
import { Battle, buildGrid, validateMap } from '../src/sim/index';
import {
  applyConfrontoResult,
  buildConfrontoBrief,
  computeIntel,
  COSTS,
  createCampaign,
  denunciaTraceChance,
  deserializeMorroState,
  hashMorroState,
  MORRO_LADEIRA_TORTA,
  planAiOrders,
  resolveOrders,
  serializeMorroState,
  squadsInSector,
  submitOrders,
  validateMorroGraph,
  validateOrder,
  visibleConvoys,
} from '../src/sim/strategic/index';
import { KITS } from '../src/content/kits';
import { HEROES } from '../src/content/heroes';
import { getMap } from '../src/content/maps/index';
import { aiAttackPlan, defensePlan } from '../src/content/plans';

describe('B1 strategic sim (Morro da Ladeira Torta)', () => {
  it('defines a valid, connected 12-sector graph with all 5 link kinds and symmetric starts', () => {
    const v = validateMorroGraph(MORRO_LADEIRA_TORTA);
    expect(v.ok, v.errors.join('; ')).toBe(true);
    expect(MORRO_LADEIRA_TORTA.sectors).toHaveLength(12);

    const linkKinds = new Set(MORRO_LADEIRA_TORTA.links.map((l) => l.kind));
    for (const k of ['acesso', 'beco', 'laje', 'pinguela', 'trilha'] as const) {
      expect(linkKinds).toContain(k);
    }

    const bondeStart = MORRO_LADEIRA_TORTA.sectors.filter((s) => s.startOwner === 'bonde');
    const firmaStart = MORRO_LADEIRA_TORTA.sectors.filter((s) => s.startOwner === 'firma');
    expect(bondeStart).toHaveLength(4);
    expect(firmaStart).toHaveLength(4);
  });

  it('enforces link caps, laje light-kit rules, baque caps, and revoltada recruitment blocks', () => {
    const state = createCampaign({ seed: 10 });
    const lajesContencao = squadsInSector(state, 'lajes-oeste', 'bonde').find((s) => s.kit === 'contencao')!;

    // Contencao cannot cross a laje-a-laje rooftop link
    expect(
      validateOrder(state, {
        type: 'baque',
        faction: 'bonde',
        from: 'lajes-oeste',
        to: 'mirante',
        linkId: 'l-lajes-o-mirante',
        squadIds: [lajesContencao.id],
      }),
    ).toEqual({ ok: false, reason: 'lajeLightKitsOnly' });

    // Exceeding a link cap (pinguela cap = 2) is rejected
    const quadraSq = squadsInSector(state, 'quadra', 'bonde');
    expect(
      validateOrder(state, {
        type: 'baque',
        faction: 'bonde',
        from: 'quadra',
        to: 'valao',
        linkId: 'l-quadra-valao',
        squadIds: [quadraSq[0].id, quadraSq[1].id, lajesContencao.id],
      }),
    ).toEqual({ ok: false, reason: 'exceedsLinkCap' });

    // Revoltada Comunidade blocks recruitment
    state.sectors['boca-sul'].comunidade = 15;
    expect(
      validateOrder(state, { type: 'recruit', faction: 'bonde', sectorId: 'boca-sul', kit: 'cria' }),
    ).toEqual({ ok: false, reason: 'comunidadeRevoltada' });

    // Occupied sector blocks moves/baques
    state.sectors['quadra'].occupiedUntilTurn = state.turn + 2;
    expect(
      validateOrder(state, {
        type: 'baque',
        faction: 'bonde',
        from: 'quadra',
        to: 'valao',
        linkId: 'l-quadra-valao',
        squadIds: [quadraSq[0].id],
      }),
    ).toEqual({ ok: false, reason: 'sectorOccupied' });
  });

  it('cycles through Tarde -> Noite -> Madrugada -> Manhã and pays Manhã economy', () => {
    const state = createCampaign({ seed: 22 });
    expect(state.tod).toBe('tarde');
    expect(state.day).toBe(1);
    const startCash = state.factions.bonde.cash;

    // 4 quiet turns complete one full day cycle
    const seenTods: string[] = [state.tod];
    for (let i = 0; i < 4; i++) {
      submitOrders(state, 'bonde', []);
      submitOrders(state, 'firma', []);
      resolveOrders(state);
      seenTods.push(state.tod);
    }
    expect(seenTods).toEqual(['tarde', 'noite', 'madrugada', 'manha', 'tarde']);
    expect(state.day).toBe(2);
    expect(state.factions.bonde.cash).toBeGreaterThan(startCash);
  });

  it('computes Comunidade intel, Topo global vision, and X9 leaks accurately', () => {
    const state = createCampaign({ seed: 3 });

    // Initially bonde cannot see firma's backline boca-leste
    const i0 = computeIntel(state, 'bonde');
    expect(i0['boca-leste'].squadCountMin).toBeNull();
    expect(i0['boca-leste'].intelLevel).toBe('none');

    // Capturing the Topo gives global troop-count range visibility everywhere
    state.sectors['topo'].owner = 'bonde';
    const iTopo = computeIntel(state, 'bonde');
    expect(iTopo['boca-leste'].squadCountMin).not.toBeNull();
    expect(iTopo['boca-leste'].squadCountMax).toBeGreaterThanOrEqual(iTopo['boca-leste'].squadCountMin!);

    // Enemy sector with Revoltada Comunidade (<25) leaks its full plan via X9
    state.sectors['boca-leste'].comunidade = 18;
    const iLeak = computeIntel(state, 'bonde');
    expect(iLeak['boca-leste'].intelLevel).toBe('full');
  });

  it('bridges ConfrontoBrief -> tactical Battle -> applyConfrontoResult (with uphill trilha, puxadinho & mural)', () => {
    const state = createCampaign({
      seed: 9,
      heroes: { bonde: [HEROES.mira, HEROES.gato], firma: [HEROES.muralha, HEROES.tubarao] },
    });
    // Put firma on Topo with puxadinho=1, and launch bonde's uphill raid via hidden Trilha da Mata!
    state.sectors['topo'].owner = 'firma';
    state.sectors['topo'].puxadinho = 1;
    const firmaHeroSq = state.squads.find((s) => s.faction === 'firma' && s.heroes.length > 0)!;
    firmaHeroSq.sectorId = 'topo';
    const bondeSq = squadsInSector(state, 'lajes-oeste', 'bonde');

    const sub = submitOrders(state, 'bonde', [
      {
        type: 'baque',
        faction: 'bonde',
        from: 'lajes-oeste',
        to: 'topo',
        linkId: 'l-trilha-o-topo',
        squadIds: bondeSq.map((s) => s.id),
      },
    ]);
    expect(sub.accepted).toHaveLength(1);
    submitOrders(state, 'firma', []);
    const confs = resolveOrders(state);
    expect(confs).toHaveLength(1);
    expect(state.phase).toBe('baque');

    const brief = buildConfrontoBrief(state, confs[0].id, MORRO_LADEIRA_TORTA, (id) => getMap(id));
    expect(brief.uphillRaid).toBe(true);
    expect(brief.puxadinho).toBe(1);
    expect(brief.tod).toBe('tarde');

    // Generated diorama is valid & runs a full real tactical Battle cleanly
    const grid = buildGrid(brief.mapDef);
    expect(validateMap(grid).ok).toBe(true);
    const battle = new Battle({
      grid,
      kits: KITS,
      atk: aiAttackPlan(grid, 'becos'),
      def: defensePlan(grid, brief.defTemplate),
      seed: brief.seed,
      tod: brief.tod,
    });
    const result = battle.runToEnd();

    // Force a defender hero death in the applied result to test the mural rule (§5.12)
    const resultWithHeroDeath = {
      ...result,
      heroes: [
        ...result.heroes,
        { heroId: HEROES.muralha.id, soldier: 0, side: 'def' as const, fate: 'morto' as const, kills: 1, xp: 10 },
      ],
    };
    const res = applyConfrontoResult(state, {
      confrontoId: confs[0].id,
      result: resultWithHeroDeath,
      newScarCells: [14, 15],
    });
    expect(res.heatAdded).toBeGreaterThan(15); // Tarde ×1.5 multiplier applied
    expect(res.comunidadeDelta).toBeLessThan(-8);
    expect(state.sectors['topo'].scarCells).toEqual([14, 15]);
    expect(state.sectors['topo'].muralVulgos).toContain(HEROES.muralha.vulgo);
    expect(state.phase).toBe('orders'); // Single confronto done -> advanced to Noite
    expect(state.tod).toBe('noite');
  });

  it('resolves Madrugada Operações (Entocar & Ocupação freeze at Heat >= 90)', () => {
    const state = createCampaign({ seed: 13 });
    state.tod = 'madrugada';
    state.sectors['boca-sul'].heat = 72;
    state.sectors['boca-sul'].operacaoPosture = 'entocar';
    state.sectors['boca-leste'].heat = 95;
    state.atencao = 45;

    submitOrders(state, 'bonde', []);
    submitOrders(state, 'firma', []);
    resolveOrders(state);

    // boca-sul squads hid (entocados for next turn) and Heat cooled down
    const bondeBoca = squadsInSector(state, 'boca-sul', 'bonde');
    expect(bondeBoca.every((q) => q.entocadoUntilTurn >= state.turn)).toBe(true);
    expect(state.sectors['boca-sul'].heat).toBeLessThan(65);

    // boca-leste hit 90+ Heat -> frozen in Ocupação and cleared of owner
    expect(state.sectors['boca-leste'].owner).toBeNull();
    expect(state.sectors['boca-leste'].occupiedUntilTurn).toBeGreaterThan(state.turn);
    expect(state.chronicle.some((e) => e.kind === 'ocupacao' && e.sectorId === 'boca-leste')).toBe(true);
  });

  it('triggers Dono do Morro after holding Topo + 7 sectors across 2 consecutive Manhãs', () => {
    const state = createCampaign({ seed: 5 });
    for (const id of ['entrada-sul', 'boca-sul', 'feira', 'quadra', 'valao', 'lajes-oeste', 'mirante', 'topo']) {
      state.sectors[id].owner = 'bonde';
    }
    // Step through 2 full day cycles (8 turns -> crosses 2 Manhãs)
    for (let i = 0; i < 8 && !state.win; i++) {
      submitOrders(state, 'bonde', []);
      submitOrders(state, 'firma', []);
      resolveOrders(state);
    }
    expect(state.win?.winner).toBe('bonde');
    expect(state.win?.reason).toBe('donoDoMorro');
    expect(state.phase).toBe('ended');
  });

  it('runs a deterministic multi-turn AI-vs-AI campaign and survives JSON save/reload identically', () => {
    const runTurns = (start: ReturnType<typeof createCampaign>, turns: number) => {
      for (let t = 0; t < turns && start.phase !== 'ended'; t++) {
        submitOrders(start, 'bonde', planAiOrders(start, 'bonde'));
        submitOrders(start, 'firma', planAiOrders(start, 'firma'));
        const confs = resolveOrders(start);
        for (const c of confs) {
          const brief = buildConfrontoBrief(start, c.id);
          const grid = buildGrid(brief.mapDef);
          const b = new Battle({
            grid,
            kits: KITS,
            atk: aiAttackPlan(grid, 'becos'),
            def: defensePlan(grid, brief.defTemplate),
            seed: brief.seed,
            tod: brief.tod,
          });
          applyConfrontoResult(start, { confrontoId: c.id, result: b.runToEnd() });
        }
      }
      return start;
    };

    const a = createCampaign({ seed: 77 });
    const b = createCampaign({ seed: 77 });
    runTurns(a, 3);
    runTurns(b, 3);
    expect(hashMorroState(a)).toBe(hashMorroState(b));

    // Save/reload mid-campaign via JSON and continue 3 more turns: must stay bit-for-bit identical!
    const reloaded = deserializeMorroState(serializeMorroState(b));
    runTurns(a, 3);
    runTurns(reloaded, 3);
    expect(hashMorroState(reloaded)).toBe(hashMorroState(a));
    expect(a.chronicle.length).toBeGreaterThan(0);
  });

  it('B5 Denúncia spikes rival Heat, requires vision, and crashes Respeito when traced', () => {
    const state = createCampaign({ seed: 42 });
    // Blind rival sector cannot be targeted
    const blind = validateOrder(state, { type: 'denuncia', faction: 'bonde', sectorId: 'boca-leste' });
    expect(blind.ok).toBe(false);
    expect(blind.reason).toBe('noVision');

    // Give Bonde Topo vision -> boca-leste becomes visible
    state.sectors['topo'].owner = 'bonde';
    const highTrustTrace = denunciaTraceChance(state, 'bonde');
    for (const id of Object.keys(state.sectors)) {
      if (state.sectors[id].owner === 'bonde') state.sectors[id].comunidade = 15;
    }
    const lowTrustTrace = denunciaTraceChance(state, 'bonde');
    expect(lowTrustTrace).toBeGreaterThan(highTrustTrace);

    // Search deterministic seeds to verify both clean and traced outcomes exist
    let sawClean = false;
    let sawTraced = false;
    for (let s = 1; s <= 40 && !(sawClean && sawTraced); s++) {
      const sim = createCampaign({ seed: s });
      sim.sectors['topo'].owner = 'bonde';
      const heatBefore = sim.sectors['boca-leste'].heat;
      const respBefore = sim.factions.bonde.respeito;
      const comBefore = sim.sectors['boca-sul'].comunidade;
      const cashBefore = sim.factions.bonde.cash;

      submitOrders(sim, 'bonde', [{ type: 'denuncia', faction: 'bonde', sectorId: 'boca-leste' }]);
      submitOrders(sim, 'firma', []);
      resolveOrders(sim);

      expect(sim.factions.bonde.cash).toBe(cashBefore - COSTS.denuncia);
      expect(sim.sectors['boca-leste'].heat).toBeGreaterThanOrEqual(heatBefore + 20);
      expect(sim.sectors['boca-sul'].comunidade).toBeLessThan(comBefore + 2);
      if (sim.chronicle.some((e) => e.kind === 'denunciaTraced')) {
        sawTraced = true;
        expect(sim.factions.bonde.respeito).toBeLessThan(respBefore - 10);
        expect(sim.factions.firma.vengeanceUntilTurn).toBeGreaterThan(1);
      } else if (sim.chronicle.some((e) => e.kind === 'denuncia')) {
        sawClean = true;
        expect(sim.factions.bonde.respeito).toBe(respBefore);
      }
    }
    expect(sawClean).toBe(true);
    expect(sawTraced).toBe(true);
  });

  it('B5 Carregamento spawns every 3rd Manhã, delivers rifles to Boca Principal, and can be ambushed', () => {
    // 1. Spawn on Day 3 Manhã and deliver along acessos to Boca Principal
    const state = createCampaign({ seed: 19 });
    // Advance quietly until Day 3 Manhã (7 turns: Day 1 tarde -> Day 3 manha)
    for (let i = 0; i < 7; i++) {
      submitOrders(state, 'bonde', []);
      submitOrders(state, 'firma', []);
      resolveOrders(state);
    }
    expect(state.day).toBe(3);
    expect(state.tod).toBe('manha');
    expect(state.convoys.length).toBe(2);
    expect(state.convoys.some((c) => c.faction === 'bonde' && c.sectorId === 'entrada-sul')).toBe(true);
    expect(state.chronicle.some((e) => e.kind === 'convoySpawn')).toBe(true);

    // One quiet turn moves convoys from Entrada -> Boca Principal and delivers rifles + cash!
    const cashBefore = state.factions.bonde.cash;
    submitOrders(state, 'bonde', []);
    submitOrders(state, 'firma', []);
    resolveOrders(state);
    expect(state.convoys.length).toBe(0);
    expect(state.factions.bonde.cash).toBe(cashBefore + 55);
    expect(state.pendingConvoyLoot.some((g) => g.faction === 'bonde' && g.how === 'convoy' && g.rifles === 2)).toBe(true);
    expect(state.chronicle.some((e) => e.kind === 'convoyArrived')).toBe(true);

    // 2. Rival convoy ambush (adjacent visible sector)
    const amb = createCampaign({ seed: 23 });
    amb.sectors['feira'].owner = 'bonde';
    amb.squads.push({
      id: 'bonde-ambush-1',
      faction: 'bonde',
      kit: 'cria',
      sectorId: 'feira',
      strength: 1,
      heroes: [],
      prontidao: false,
      entocadoUntilTurn: 0,
    });
    // Place an unguarded Firma convoy at entrada-leste (linked to feira via l-ent-e-feira)
    amb.squads = amb.squads.filter((s) => s.sectorId !== 'entrada-leste');
    amb.convoys.push({
      id: 'convoy-99',
      faction: 'firma',
      sectorId: 'entrada-leste',
      destinationId: 'boca-leste',
      route: ['entrada-leste', 'boca-leste'],
      rifles: 2,
      cash: 55,
      spawnedTurn: amb.turn,
    });
    expect(visibleConvoys(amb, 'bonde').some((c) => c.id === 'convoy-99')).toBe(true);

    const ambOrder = {
      type: 'ambush' as const,
      faction: 'bonde' as const,
      from: 'feira',
      convoyId: 'convoy-99',
      linkId: 'l-ent-e-feira',
      squadIds: ['bonde-ambush-1'],
    };
    expect(validateOrder(amb, ambOrder).ok).toBe(true);
    submitOrders(amb, 'bonde', [ambOrder]);
    submitOrders(amb, 'firma', []);
    resolveOrders(amb);

    expect(amb.convoys.length).toBe(0);
    expect(amb.pendingConvoyLoot.some((g) => g.faction === 'bonde' && g.how === 'looted' && g.rifles === 2)).toBe(true);
    expect(amb.chronicle.some((e) => e.kind === 'convoyAmbushed' && e.faction === 'bonde')).toBe(true);
  });

  it('B9a Quadra Baile grants buffs & truce, AI respects it, and raiding it breaks proceder across the morro', () => {
    const state = createCampaign({ seed: 31 });
    // Non-quadra sector cannot host a baile
    expect(validateOrder(state, { type: 'baile', faction: 'bonde', sectorId: 'boca-sul' }).reason).toBe('notQuadra');
    // Quadra during tarde is valid
    expect(validateOrder(state, { type: 'baile', faction: 'bonde', sectorId: 'quadra' }).ok).toBe(true);

    const cash0 = state.factions.bonde.cash;
    const mp0 = state.factions.bonde.manpower;
    const com0 = state.sectors['quadra'].comunidade;

    submitOrders(state, 'bonde', [{ type: 'baile', faction: 'bonde', sectorId: 'quadra' }]);
    submitOrders(state, 'firma', []);
    resolveOrders(state);

    expect(state.factions.bonde.cash).toBe(cash0 + 40);
    expect(state.factions.bonde.manpower).toBe(mp0 + 2);
    expect(state.sectors['quadra'].comunidade).toBeGreaterThan(com0 + 10);
    expect(state.sectors['quadra'].baileUntilTurn).toBeGreaterThanOrEqual(state.turn);
    expect(state.chronicle.some((e) => e.kind === 'baile')).toBe(true);

    // Put Firma right next to Quadra (owning valao with 3 squads): AI should respect proceder and NOT raid Quadra!
    state.sectors['valao'].owner = 'firma';
    state.squads.push(
      { id: 'f-v1', faction: 'firma', kit: 'contencao', sectorId: 'valao', strength: 1, heroes: [], prontidao: false, entocadoUntilTurn: 0 },
      { id: 'f-v2', faction: 'firma', kit: 'cria', sectorId: 'valao', strength: 1, heroes: [], prontidao: false, entocadoUntilTurn: 0 },
    );
    const aiOrders = planAiOrders(state, 'firma');
    expect(aiOrders.some((o) => o.type === 'baque' && o.to === 'quadra')).toBe(false);

    // If Firma deliberately breaks proceder and attacks Quadra during the Baile:
    const firmaRespBefore = state.factions.firma.respeito;
    const firmaComBefore = state.sectors['boca-leste'].comunidade;
    submitOrders(state, 'bonde', []);
    submitOrders(state, 'firma', [
      { type: 'baque', faction: 'firma', from: 'valao', to: 'quadra', linkId: 'l-quadra-valao', squadIds: ['f-v1', 'f-v2'] },
    ]);
    resolveOrders(state);

    expect(state.factions.firma.respeito).toBeLessThanOrEqual(firmaRespBefore - 20);
    expect(state.sectors['boca-leste'].comunidade).toBeLessThanOrEqual(firmaComBefore - 20);
    expect(state.sectors['quadra'].baileUntilTurn).toBe(0);
    expect(state.chronicle.some((e) => e.kind === 'baileBroken' && e.faction === 'firma')).toBe(true);
  });
});
