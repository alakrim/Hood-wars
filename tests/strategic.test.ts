import { describe, expect, it } from 'vitest';
import { Battle, buildGrid, validateMap } from '../src/sim/index';
import {
  applyConfrontoResult,
  buildConfrontoBrief,
  computeIntel,
  createCampaign,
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
});
