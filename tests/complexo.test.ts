import { describe, expect, it } from 'vitest';
import { HEROES } from '../src/content/heroes';
import {
  activeFactions,
  autoResolveConfronto,
  baqueCap,
  COMPLEXO_LADEIRA_TORTA,
  createCampaign,
  deserializeMorroState,
  donoTargetOf,
  graphOf,
  hashMorroState,
  migrateMorroState,
  MORRO_LADEIRA_TORTA,
  offscreenOdds,
  planAiOrders,
  resolveOrders,
  sectorsHeld,
  serializeMorroState,
  submitOrders,
  validateMorroGraph,
  validateOrder,
  type FactionId,
  type MorroGraph,
  type MorroState,
} from '../src/sim/strategic/index';

const G = COMPLEXO_LADEIRA_TORTA;
const newGame = (seed = 7) =>
  createCampaign({ seed, graph: G, heroes: { bonde: [HEROES.mira, HEROES.gato], firma: [HEROES.muralha, HEROES.tubarao] } });

/** One whole turn where every crew still standing plays the AI and nobody watches the fights. */
function aiTurn(s: MorroState, graph: MorroGraph = graphOf(s)): void {
  for (const f of activeFactions(s)) submitOrders(s, f, planAiOrders(s, f, graph), graph);
  for (const c of resolveOrders(s, graph)) if (s.phase === 'baque') autoResolveConfronto(s, c.id, graph);
}

describe('E2 · Complexo da Ladeira Torta', () => {
  it('is a valid, connected 33-sector graph with one Topo, five crews and a Boca Principal each', () => {
    expect(validateMorroGraph(G)).toEqual({ ok: true, errors: [] });
    expect(G.sectors.length).toBe(33);
    expect(G.sectors.filter((s) => s.kind === 'topo').length).toBe(1);
    const crews = G.setup!.factions.map((f) => f.id);
    expect(crews).toEqual(['bonde', 'areal', 'novo', 'velha', 'firma']);
    for (const f of crews) {
      expect(G.sectors.filter((s) => s.bocaPrincipal === f).length, f).toBe(1);
      const bp = G.sectors.find((s) => s.bocaPrincipal === f)!;
      expect(bp.startOwner, f).toBe(f);
    }
    // The player's Largo da Boca is the tutorial's block
    expect(G.sectors.find((s) => s.id === 'boca-sul')!.mapId).toBe('uma-laje');
    // Sectors stand apart on the hill (renderer pads never overlap): world spacing ≥ 4.4
    for (const a of G.sectors) {
      for (const b of G.sectors) {
        if (a === b) continue;
        const d = Math.hypot((a.pos[0] - b.pos[0]) * 2.05, (a.pos[1] - b.pos[1]) * 1.95);
        expect(d, `${a.id}–${b.id}`).toBeGreaterThanOrEqual(4.4);
      }
    }
    // Every spawn stands on its own crew's ground
    for (const fs of G.setup!.factions) {
      for (const [sector] of fs.squads) expect(G.sectors.find((s) => s.id === sector)?.startOwner, `${fs.id}@${sector}`).toBe(fs.id);
    }
  });

  it('starts the bonde as nobody: two sectors, four squads, smaller than every other crew', () => {
    const s = newGame();
    expect(s.graphId).toBe('complexo');
    expect(s.factionOrder).toEqual(['bonde', 'areal', 'novo', 'velha', 'firma']);
    expect(sectorsHeld(s, 'bonde')).toBe(2);
    expect(s.squads.filter((q) => q.faction === 'bonde').length).toBe(4);
    for (const f of ['areal', 'novo', 'velha', 'firma'] as FactionId[]) {
      expect(sectorsHeld(s, f), f).toBeGreaterThan(2);
    }
    const neutral = G.sectors.filter((d) => s.sectors[d.id].owner === null).length;
    expect(neutral).toBeGreaterThanOrEqual(10);
    // Heroes ride with their crews
    expect(s.squads.find((q) => q.heroes.some((h) => h.id === 'mira'))?.faction).toBe('bonde');
    expect(s.squads.find((q) => q.heroes.some((h) => h.id === 'muralha'))?.faction).toBe('firma');
    // A bigger crew runs more fronts; the Dono target scales with the morro
    expect(baqueCap(s, 'bonde')).toBe(2);
    expect(baqueCap(s, 'firma')).toBe(3);
    expect(donoTargetOf(G)).toBe(15);
    expect(s.maxTurns).toBe(60);
  });

  it('keeps the old morro as the default, and brings pre-E1 saves up to date', () => {
    const legacy = createCampaign({ seed: 3 });
    expect(legacy.graphId).toBe('ladeira-torta');
    expect(legacy.factionOrder).toEqual(['bonde', 'firma']);
    expect(graphOf(legacy)).toBe(MORRO_LADEIRA_TORTA);
    expect(legacy.squads.map((q) => q.id)).toEqual(
      ['bonde-1', 'bonde-2', 'bonde-3', 'bonde-4', 'bonde-5', 'bonde-6', 'firma-7', 'firma-8', 'firma-9', 'firma-10', 'firma-11', 'firma-12'],
    );
    // A save written before E1: no graph, two crews only
    const old = JSON.parse(serializeMorroState(legacy));
    delete old.graphId;
    delete old.factionOrder;
    for (const f of ['areal', 'novo', 'velha']) {
      delete old.factions[f];
      delete old.pendingOrders[f];
      delete old.ordersSubmitted[f];
    }
    for (const f of ['bonde', 'firma']) {
      delete old.factions[f].eliminatedTurn;
      delete old.factions[f].grudge;
    }
    const up = migrateMorroState(old);
    expect(up.graphId).toBe('ladeira-torta');
    expect(up.factionOrder).toEqual(['bonde', 'firma']);
    expect(up.factions.velha.eliminatedTurn).toBe(0);
    expect(up.factions.bonde.grudge).toEqual({});
    expect(up).toEqual(legacy);
  });

  it('plays a whole AI campaign deterministically, and a save mid-war carries on bit for bit', () => {
    const a = newGame(91);
    const b = newGame(91);
    for (let t = 0; t < 12; t++) {
      aiTurn(a);
      aiTurn(b);
    }
    expect(hashMorroState(a)).toBe(hashMorroState(b));
    const back = deserializeMorroState(serializeMorroState(b));
    for (let t = 0; t < 12; t++) {
      aiTurn(a);
      aiTurn(back);
    }
    expect(hashMorroState(back)).toBe(hashMorroState(a));
    // The war actually happened: fights between AI crews, captures, grudges
    expect(a.nextConfrontoSeq).toBeGreaterThan(10);
    expect(a.chronicle.some((e) => e.kind === 'capture' && e.faction !== 'bonde')).toBe(true);
    expect(activeFactions(a).some((f) => Object.keys(a.factions[f].grudge).length > 0)).toBe(true);
  });

  it('lets a Denúncia hit any rival crew, and the crew that was sold out remembers', () => {
    const s = newGame(5);
    // The Firma's Posto is visible from nowhere the bonde holds…
    expect(validateOrder(s, { type: 'denuncia', faction: 'bonde', sectorId: 'posto' }).reason).toBe('noVision');
    // …but the Areal's Largo is next door
    expect(validateOrder(s, { type: 'denuncia', faction: 'bonde', sectorId: 'areal' }).ok).toBe(true);
    expect(validateOrder(s, { type: 'denuncia', faction: 'bonde', sectorId: 'feira' }).reason).toBe('notRivalSector');
    // Traced every time (trust at zero): the Areal holds a grudge
    for (const d of G.sectors) if (s.sectors[d.id].owner === 'bonde') s.sectors[d.id].comunidade = 0;
    let traced = false;
    for (let i = 0; i < 6 && !traced; i++) {
      const t = newGame(100 + i);
      for (const d of G.sectors) if (t.sectors[d.id].owner === 'bonde') t.sectors[d.id].comunidade = 0;
      submitOrders(t, 'bonde', [{ type: 'denuncia', faction: 'bonde', sectorId: 'areal' }]);
      for (const f of activeFactions(t)) if (f !== 'bonde') submitOrders(t, f, []);
      const heat0 = t.sectors.areal.heat;
      resolveOrders(t);
      expect(t.sectors.areal.heat).toBeGreaterThan(heat0);
      if (t.chronicle.some((e) => e.kind === 'denunciaTraced')) {
        traced = true;
        expect(t.factions.areal.grudge.bonde).toBeGreaterThan(0);
        expect(t.factions.areal.vengeanceUntilTurn).toBeGreaterThan(t.turn - 1);
      }
    }
    expect(traced).toBe(true);
  });

  it('wipes out a crew that loses its last sector, and the last crew standing takes the morro', () => {
    const s = newGame(11);
    for (const d of G.sectors) if (s.sectors[d.id].owner === 'areal') s.sectors[d.id].owner = 'bonde';
    for (const f of activeFactions(s)) submitOrders(s, f, []);
    resolveOrders(s);
    expect(s.factions.areal.eliminatedTurn).toBeGreaterThan(0);
    expect(activeFactions(s)).not.toContain('areal');
    expect(s.squads.some((q) => q.faction === 'areal')).toBe(false);
    expect(s.chronicle.some((e) => e.kind === 'eliminated' && e.faction === 'areal')).toBe(true);
    expect(planAiOrders(s, 'areal')).toEqual([]);
    expect(s.win).toBeNull();

    // The bonde wiped out while three crews remain: the war goes on without it
    const t = newGame(12);
    for (const d of G.sectors) if (t.sectors[d.id].owner === 'bonde') t.sectors[d.id].owner = 'novo';
    for (const f of activeFactions(t)) submitOrders(t, f, []);
    resolveOrders(t);
    expect(t.factions.bonde.eliminatedTurn).toBeGreaterThan(0);
    expect(t.win).toBeNull();

    // One crew left: Domínio
    const u = newGame(13);
    for (const d of G.sectors) if (u.sectors[d.id].owner !== null) u.sectors[d.id].owner = 'velha';
    for (const f of activeFactions(u)) submitOrders(u, f, []);
    resolveOrders(u);
    expect(u.win).toMatchObject({ winner: 'velha', reason: 'dominio' });
  });

  it('fights one Confronto per sector per turn: a second crew waits, the same crew joins in', () => {
    const s = newGame(21);
    // The bonde and the Areal both go for the Ponto Final, held by a Firma Cria
    s.sectors['ponto-final'].owner = 'firma';
    const firmaCria = s.squads.find((q) => q.faction === 'firma' && q.kit === 'cria')!;
    firmaCria.sectorId = 'ponto-final';
    const bondeIds = s.squads.filter((q) => q.faction === 'bonde' && q.sectorId === 'boca-sul').map((q) => q.id);
    const arealIds = s.squads.filter((q) => q.faction === 'areal' && q.sectorId === 'ent-areal').map((q) => q.id);
    submitOrders(s, 'bonde', [{ type: 'baque', faction: 'bonde', from: 'boca-sul', to: 'ponto-final', linkId: 'l-ponto-final-boca-sul', squadIds: bondeIds }]);
    submitOrders(s, 'areal', [{ type: 'baque', faction: 'areal', from: 'ent-areal', to: 'ponto-final', linkId: 'l-ent-areal-ponto-final', squadIds: arealIds }]);
    for (const f of ['novo', 'velha', 'firma'] as FactionId[]) submitOrders(s, f, []);
    const confs = resolveOrders(s);
    const here = confs.filter((c) => c.sectorId === 'ponto-final');
    expect(here.length).toBe(1);
    const loser = here[0].attacker === 'bonde' ? arealIds : bondeIds;
    for (const id of loser) expect(s.squads.find((q) => q.id === id)!.sectorId).not.toBe('ponto-final');
    expect(s.factions.firma.grudge[here[0].attacker]).toBeGreaterThan(0);
  });

  it('resolves off-screen fights with odds that follow the numbers, and closes the turn', () => {
    const s = newGame(31);
    s.sectors['ponto-final'].owner = 'firma';
    const def = s.squads.find((q) => q.faction === 'firma' && q.kit === 'cria')!;
    def.sectorId = 'ponto-final';
    const areal = s.squads.filter((q) => q.faction === 'areal' && q.sectorId === 'areal').map((q) => q.id);
    submitOrders(s, 'areal', [{ type: 'baque', faction: 'areal', from: 'areal', to: 'ponto-final', linkId: 'l-ent-areal-ponto-final', squadIds: areal }]);
    // that link isn't from 'areal': the order is refused, so fight from the Entrada instead
    const ent = s.squads.filter((q) => q.faction === 'areal' && q.sectorId === 'ent-areal').map((q) => q.id);
    submitOrders(s, 'areal', [{ type: 'baque', faction: 'areal', from: 'ent-areal', to: 'ponto-final', linkId: 'l-ent-areal-ponto-final', squadIds: ent }]);
    for (const f of ['bonde', 'novo', 'velha', 'firma'] as FactionId[]) submitOrders(s, f, []);
    const [c] = resolveOrders(s);
    expect(c).toBeDefined();
    const p1 = offscreenOdds(s, c.id);
    // One more squad on the attack is nearly decisive
    const extra = s.squads.find((q) => q.faction === 'areal' && q.sectorId === 'areal')!;
    c.atkSquadIds.push(extra.id);
    const p2 = offscreenOdds(s, c.id);
    expect(p2).toBeGreaterThan(p1 + 0.2);
    c.atkSquadIds.pop();
    c.attackEdge = 'uphill';
    expect(offscreenOdds(s, c.id)).toBeGreaterThan(p1);
    c.attackEdge = 'downhill';
    for (const p of [p1, p2]) {
      expect(p).toBeGreaterThanOrEqual(0.17);
      expect(p).toBeLessThanOrEqual(0.985);
    }
    const turn = s.turn;
    const res = autoResolveConfronto(s, c.id);
    expect(res.winner === 'areal' || res.winner === 'firma').toBe(true);
    expect(s.turn).toBe(turn + 1);
    expect(s.phase).toBe('orders');
  });

  it('keeps a small crew off the milícia\'s radar until it bites', () => {
    // A three-sector morro: the Firma next to a one-sector bonde, the Velha bigger and out of reach
    const g: MorroGraph = {
      id: 'radar',
      name: 'Radar',
      sectors: [
        { id: 'a', name: 'A', kind: 'boca', archetype: 'boca', tier: 1, pos: [0, 0], yieldCash: 50, yieldManpower: 1, baseHeat: 0, seed: 1, startOwner: 'firma', bocaPrincipal: 'firma' },
        { id: 'b', name: 'B', kind: 'residencial', archetype: 'residencial', tier: 1, pos: [3, 0], yieldCash: 30, yieldManpower: 1, baseHeat: 0, seed: 2, startOwner: 'bonde' },
        { id: 'v1', name: 'V1', kind: 'residencial', archetype: 'residencial', tier: 2, pos: [6, 0], yieldCash: 30, yieldManpower: 1, baseHeat: 0, seed: 3, startOwner: 'velha' },
        { id: 'v2', name: 'V2', kind: 'residencial', archetype: 'residencial', tier: 2, pos: [9, 0], yieldCash: 30, yieldManpower: 1, baseHeat: 0, seed: 4, startOwner: 'velha' },
      ],
      links: [
        { id: 'ab', a: 'a', b: 'b', kind: 'beco', cap: 3 },
        { id: 'bv', a: 'b', b: 'v1', kind: 'beco', cap: 3 },
        { id: 'vv', a: 'v1', b: 'v2', kind: 'beco', cap: 3 },
      ],
      setup: {
        factions: [
          { id: 'bonde', cash: 50, manpower: 0, squads: [['b', 'cria']] },
          { id: 'firma', cash: 0, manpower: 0, personality: 'milicia', squads: [['a', 'contencao'], ['a', 'contencao'], ['a', 'cria'], ['a', 'cria'], ['a', 'barricadeiro']] },
          { id: 'velha', cash: 0, manpower: 0, personality: 'territorial', squads: [['v1', 'contencao'], ['v2', 'contencao']] },
        ],
        donoTarget: 3,
        maxTurns: 24,
      },
    };
    const hits = (grudge: number) => {
      let n = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const s = createCampaign({ seed, graph: g });
        if (grudge) s.factions.firma.grudge.bonde = grudge;
        if (planAiOrders(s, 'firma', g).some((o) => o.type === 'baque' && o.to === 'b')) n++;
      }
      return n;
    };
    expect(hits(0)).toBe(0);
    expect(hits(40)).toBe(12);
  });
});
