import { describe, expect, it } from 'vitest';
import { Battle, buildGrid, MORALE_BONUS_CAP } from '../src/sim/index';
import type { HeroDef, Plan } from '../src/sim/types';
import {
  applyConfrontoResult,
  buildConfrontoBrief,
  confrontoMorale,
  createCampaign,
  mapDefKey,
  MORRO_LADEIRA_TORTA,
  planFromSquads,
  resolveOrders,
  sectorMapDef,
  squadsInSector,
  submitOrders,
  survivingSquadIds,
  syncSquadHeroes,
  type BridgeSquad,
  type MorroState,
} from '../src/sim/strategic/index';
import { createStarterArsenal } from '../src/sim/strategic/arsenal';
import { canRetire, createStarterRoster, retireHero, memorialOf } from '../src/sim/heroes';
import { KITS } from '../src/content/kits';
import { HEROES } from '../src/content/heroes';
import { getMap } from '../src/content/maps/index';
import { aiAttackPlan, defensePlan } from '../src/content/plans';
import { WEAPON_MODELS } from '../src/content/weapons';
import { DICTS, placeIn } from '../src/i18n/index';
import { copyCampaignSave, createMemoryStore, loadCampaign, saveCampaign } from '../src/ui/storage';

const laje = buildGrid(getMap('uma-laje'));
const sq = (id: string, kit: BridgeSquad['kit'], heroes: HeroDef[] = []): BridgeSquad => ({ id, kit, heroes });

/** A morro with one live Confronto: bonde (from Boca Sul) hits a firma-held Feira. */
function feiraConfronto(): MorroState {
  const state = createCampaign({
    seed: 31,
    heroes: { bonde: [HEROES.mira, HEROES.gato], firma: [HEROES.muralha, HEROES.tubarao] },
  });
  state.sectors.feira.owner = 'firma';
  const firmaHero = state.squads.find((s) => s.faction === 'firma' && s.heroes.length > 0)!;
  firmaHero.sectorId = 'feira';
  const atk = squadsInSector(state, 'boca-sul', 'bonde');
  submitOrders(state, 'bonde', [
    { type: 'baque', faction: 'bonde', from: 'boca-sul', to: 'feira', linkId: 'l-boca-s-feira', squadIds: atk.map((s) => s.id) },
  ]);
  submitOrders(state, 'firma', []);
  resolveOrders(state);
  return state;
}

describe('C2 · squads → tactical plan (planFromSquads)', () => {
  const base = defensePlan(laje, 'fechaEntrada');

  it('puts each committed squad on a template slot of its own kit first, and only them', () => {
    const { plan, squadMap } = planFromSquads(base, [sq('s1', 'contencao'), sq('s2', 'cria')]);
    expect(plan.squads).toHaveLength(2);
    const bySid = Object.fromEntries(Object.entries(squadMap).map(([pid, sid]) => [sid, plan.squads.find((p) => p.id === pid)!]));
    expect(bySid.s1.kit).toBe('contencao');
    expect(base.squads.find((p) => p.id === bySid.s1.id)!.kit).toBe('contencao');
    expect(bySid.s2.kit).toBe('cria');
    expect(base.squads.find((p) => p.id === bySid.s2.id)!.kit).toBe('cria');
    expect(plan.squads.every((p) => !p.reserve)).toBe(true);
  });

  it('never strands a non-climber on a climber slot', () => {
    const many = [sq('b1', 'barricadeiro'), sq('b2', 'barricadeiro'), sq('b3', 'barricadeiro'), sq('b4', 'barricadeiro')];
    const { plan } = planFromSquads(base, many);
    for (const p of plan.squads) {
      const slot = base.squads.find((b) => b.id === p.id);
      if (slot && !p.reserve) expect(KITS[slot.kit].climber && !KITS[p.kit].climber).toBe(false);
    }
    expect(plan.squads).toHaveLength(4);
  });

  it('sends overflow and Prontidão squads in on Reforço, and always schedules one', () => {
    const tpl = defensePlan(laje, 'lajesAltas'); // no reserve slot, no reforço call
    const main = ['contencao', 'contencao', 'olheiro', 'barricadeiro', 'cria', 'contencao'] as const;
    const { plan, squadMap } = planFromSquads(tpl, main.map((k, i) => sq(`m${i}`, k)), [sq('r1', 'cria')]);
    expect(plan.squads).toHaveLength(7);
    expect(Object.values(squadMap).sort()).toEqual(['m0', 'm1', 'm2', 'm3', 'm4', 'm5', 'r1']);
    const reserves = plan.squads.filter((p) => p.reserve);
    expect(reserves.map((p) => squadMap[p.id]).sort()).toEqual(['m5', 'r1']);
    expect(plan.schedule!.some((c) => c.do === 'reforco')).toBe(true);
    expect(new Set(plan.squads.map((p) => p.id)).size).toBe(plan.squads.length);
  });

  it('lets the first reserve hold the line when nobody stands in the sector, and keeps holdouts when nobody comes', () => {
    const only = planFromSquads(base, [], [sq('r1', 'contencao'), sq('r2', 'cria')]);
    expect(only.plan.squads.filter((p) => !p.reserve).map((p) => only.squadMap[p.id])).toEqual(['r1']);
    expect(only.plan.squads.filter((p) => p.reserve).map((p) => only.squadMap[p.id])).toEqual(['r2']);

    const empty = planFromSquads(base, []);
    expect(empty.plan.squads).toHaveLength(1);
    expect(empty.squadMap).toEqual({});
    expect(empty.plan.squads[0].heroes).toEqual([]);
  });

  it('carries each squad its own heroes, as they are this turn, and nobody twice', () => {
    const leveled: HeroDef = { ...HEROES.mira, level: 7 };
    const heroFor = (h: HeroDef) => (h.id === 'gato' ? null : h.id === 'mira' ? leveled : h);
    const { plan, squadMap } = planFromSquads(
      base,
      [sq('s1', 'contencao', [HEROES.mira]), sq('s2', 'cria', [HEROES.gato]), sq('s3', 'contencao', [HEROES.mira])],
      [],
      heroFor,
    );
    const of = (sid: string) => plan.squads.find((p) => squadMap[p.id] === sid)!;
    expect(of('s1').heroes!.map((h) => h.level)).toEqual([7]);
    expect(of('s2').heroes).toEqual([]); // wounded: stays home this turn
    expect(of('s3').heroes).toEqual([]); // already in the fight with s1
  });

  it('drops schedule calls aimed at a slot nobody took, and is deterministic', () => {
    const withTargeted: Plan = { ...base, schedule: [...base.schedule!, { at: 5, do: 'avanca', squad: 'd-olh' }] };
    const a = planFromSquads(withTargeted, [sq('s1', 'contencao')]);
    expect(a.plan.schedule!.some((c) => c.squad === 'd-olh')).toBe(false);
    const withOlh = planFromSquads(withTargeted, [sq('s1', 'olheiro')]);
    expect(withOlh.plan.schedule!.some((c) => c.squad === 'd-olh')).toBe(true);
    expect(JSON.stringify(planFromSquads(withTargeted, [sq('s1', 'contencao')]))).toBe(JSON.stringify(a));
  });

  it('fights a real Confronto with exactly the committed squads, and reads back who walked away', () => {
    const state = feiraConfronto();
    const conf = state.confrontos[0];
    const brief = buildConfrontoBrief(state, conf.id, MORRO_LADEIRA_TORTA, (id) => getMap(id));
    const grid = buildGrid(brief.mapDef);
    const atk = planFromSquads(aiAttackPlan(grid, 'escadaria'), brief.atkSquads);
    const def = planFromSquads(defensePlan(grid, brief.defTemplate), brief.defSquads, brief.reserveDefSquads);
    expect(atk.plan.squads).toHaveLength(brief.atkSquads.length);
    expect(def.plan.squads).toHaveLength(brief.defSquads.length + brief.reserveDefSquads.length);
    const battle = new Battle({ grid, kits: KITS, atk: atk.plan, def: def.plan, seed: brief.seed, tod: brief.tod });
    const kitsIn = battle.squads.filter((q) => q.side === 'atk').map((q) => q.kit.id).sort();
    expect(kitsIn).toEqual(brief.atkSquads.map((s) => s.kit).sort());
    const result = battle.runToEnd();

    const atkAlive = survivingSquadIds(battle, result, 'atk', atk.squadMap, conf.atkSquadIds);
    const defAll = [...conf.defSquadIds, ...conf.reserveDefSquadIds];
    const defAlive = survivingSquadIds(battle, result, 'def', def.squadMap, defAll);
    for (const id of atkAlive) expect(conf.atkSquadIds).toContain(id);
    for (const id of defAlive) expect(defAll).toContain(id);
    const winnerAlive = result.winner === 'atk' ? atkAlive : defAlive;
    expect(winnerAlive.length).toBeGreaterThan(0);

    // A squad left unplaced in deploy never took the field, so it can't have died there.
    const fewer = { ...atk.squadMap };
    const dropped = Object.keys(fewer)[0];
    const droppedSid = fewer[dropped];
    delete fewer[dropped];
    expect(survivingSquadIds(battle, result, 'atk', fewer, conf.atkSquadIds)).toContain(droppedSid);

    applyConfrontoResult(state, { confrontoId: conf.id, result, survivingAtkIds: atkAlive, survivingDefIds: defAlive });
    for (const id of conf.atkSquadIds) expect(state.squads.some((s) => s.id === id)).toBe(atkAlive.includes(id));
  });
});

describe('C2 · campaign morale (opt-in, skirmish untouched)', () => {
  const atk = aiAttackPlan(laje, 'becos');
  const def = defensePlan(laje, 'lajesAltas');
  const run = (opts: object) => {
    const b = new Battle({ grid: laje, kits: KITS, atk, def, seed: 77, tod: 'noite', ...opts });
    for (let i = 0; i < 400 && !b.result; i++) b.step();
    return b.hash();
  };

  it('changes nothing when omitted or zero (balance lock)', () => {
    const plain = run({});
    expect(run({ moraleBonus: {} })).toBe(plain);
    expect(run({ moraleBonus: { atk: 0, def: 0 } })).toBe(plain);
  });

  it('shifts starting morale and the ceiling, clamped', () => {
    const b = new Battle({ grid: laje, kits: KITS, atk, def, seed: 1, moraleBonus: { atk: 10, def: -6 } });
    for (const q of b.squads) {
      expect(q.morale).toBe(q.side === 'atk' ? 110 : 94);
      expect(q.moraleMax).toBe(q.side === 'atk' ? 110 : 94);
    }
    const c = new Battle({ grid: laje, kits: KITS, atk, def, seed: 1, moraleBonus: { atk: 500, def: -500 } });
    expect(c.moraleBonus).toEqual({ atk: MORALE_BONUS_CAP, def: -MORALE_BONUS_CAP });
    expect(run({ moraleBonus: { atk: 12 } })).not.toBe(run({}));
  });

  it('sums Lendária rifles (carried and faced) and the defenders\' own mural', () => {
    const state = feiraConfronto();
    const conf = state.confrontos[0];
    const arsenal = createStarterArsenal(state);
    const brief = buildConfrontoBrief(state, conf.id, MORRO_LADEIRA_TORTA, (id) => getMap(id));
    const none = confrontoMorale(state, brief, arsenal, WEAPON_MODELS);
    expect(none.atk.total).toBe(0);
    expect(none.def.total).toBe(0);

    const carrier = brief.atkSquads.find((s) => s.weaponSerial)!;
    arsenal.weapons[carrier.weaponSerial!].legendary = true;
    const model = WEAPON_MODELS[arsenal.weapons[carrier.weaponSerial!].modelId];
    const legend = confrontoMorale(state, brief, arsenal, WEAPON_MODELS);
    expect(legend.atk.arsenal).toBe(model.legendMorale);
    expect(legend.def.arsenal).toBe(-Math.max(3, Math.round(model.legendMorale * 0.75)));

    // Their own fallen on the walls: +2 each, up to +6. Someone else's dead don't count.
    const st = state.sectors.feira;
    const paint = (vulgo: string, faction: 'bonde' | 'firma') => {
      st.muralVulgos.push(vulgo);
      state.chronicle.push({ turn: 1, day: 1, tod: 'tarde', kind: 'mural', sectorId: 'feira', faction, params: { vulgo, sector: 'Feira do Meio' } });
    };
    paint('Zé Grosso', 'firma');
    paint('Pirulito', 'bonde');
    expect(confrontoMorale(state, brief, arsenal, WEAPON_MODELS).def.mural).toBe(2);
    paint('Sapão', 'firma');
    paint('Bolinha', 'firma');
    paint('Tico', 'firma');
    expect(confrontoMorale(state, brief, arsenal, WEAPON_MODELS).def.mural).toBe(6);
  });
});

describe('C2 · heroes on the morro', () => {
  it('drops the dead from their squads and rehomes a hero whose squad was wiped out', () => {
    const state = createCampaign({ seed: 4, heroes: { bonde: [HEROES.mira, HEROES.gato], firma: [HEROES.muralha, HEROES.tubarao] } });
    const roster = createStarterRoster(HEROES);
    roster.gato.status = 'dead';
    const miraSquad = state.squads.find((s) => s.heroes.some((h) => h.id === 'mira'))!;
    state.squads = state.squads.filter((s) => s !== miraSquad); // wiped out; Mira got out
    const living = Object.values(roster)
      .filter((r) => r.status === 'active' || r.status === 'wounded')
      .map((r) => ({ def: r.def, faction: r.faction }));
    syncSquadHeroes(state, living);
    const carrying = (id: string) => state.squads.filter((s) => s.heroes.some((h) => h.id === id));
    expect(carrying('gato')).toHaveLength(0);
    expect(carrying('mira')).toHaveLength(1);
    expect(carrying('mira')[0].faction).toBe('bonde');
    expect(carrying('muralha')).toHaveLength(1);
    // idempotent
    const snap = JSON.stringify(state.squads);
    syncSquadHeroes(state, living);
    expect(JSON.stringify(state.squads)).toBe(snap);
  });

  it('lets only those who have been through it walk away, into the Memorial', () => {
    const roster = createStarterRoster(HEROES);
    const r = roster.gato;
    r.rank = 'moleque';
    r.battles = 1;
    expect(canRetire(r)).toBe(false);
    r.battles = 2;
    expect(canRetire(r)).toBe(true);
    r.status = 'dead';
    expect(canRetire(r)).toBe(false);
    const out = retireHero(createStarterRoster(HEROES), 'mira', 9, 'Largo da Boca');
    expect(out.mira.status).toBe('retired');
    expect(memorialOf(out).map((x) => x.def.id)).toEqual(['mira']);
  });
});

describe('C2 · Plano de Defesa, death lines and save slots', () => {
  it('uses a saved Plano de Defesa only on the diorama it was drawn on', () => {
    const state = feiraConfronto();
    const conf = state.confrontos[0];
    const st = state.sectors.feira;
    const mapDef = sectorMapDef(state, 'feira', 'downhill', MORRO_LADEIRA_TORTA, (id) => getMap(id));
    const plan = defensePlan(buildGrid(mapDef), 'lajesAltas');
    st.customPlan = plan;
    st.customPlanKey = mapDefKey(mapDef);
    expect(buildConfrontoBrief(state, conf.id, MORRO_LADEIRA_TORTA, (id) => getMap(id)).defCustomPlan).toBe(plan);
    st.puxadinho = 1; // a new floor changes the block: the old plan no longer fits
    expect(buildConfrontoBrief(state, conf.id, MORRO_LADEIRA_TORTA, (id) => getMap(id)).defCustomPlan).toBeUndefined();
    st.puxadinho = 0;
    state.turn += 3; // a generated diorama's id carries the turn; its layout, and so the key, doesn't
    expect(mapDefKey(sectorMapDef(state, 'feira', 'downhill', MORRO_LADEIRA_TORTA, (id) => getMap(id)))).toBe(st.customPlanKey);
    expect(mapDefKey(sectorMapDef(state, 'feira', 'uphill', MORRO_LADEIRA_TORTA, (id) => getMap(id)))).not.toBe(st.customPlanKey);
  });

  it('says where they died, with the right preposition, in both languages', () => {
    expect(DICTS.pt['fate.morto']).not.toContain('Largo da Boca');
    expect(DICTS.en['fate.morto']).not.toContain('Largo da Boca');
    expect(placeIn('Largo da Boca', 'pt')).toBe('no Largo da Boca');
    expect(placeIn('Quadra do Baile', 'pt')).toBe('na Quadra do Baile');
    expect(placeIn('Lajes do Beco da Pipa', 'pt')).toBe('nas Lajes do Beco da Pipa');
    expect(placeIn("Caixa d'Água", 'pt')).toBe("na Caixa d'Água");
    expect(placeIn('Escadão de Cima', 'pt')).toBe('no Escadão de Cima');
    expect(placeIn('Largo da Boca', 'en')).toBe('at the Largo da Boca');
    for (const s of MORRO_LADEIRA_TORTA.sectors) {
      expect(placeIn(s.name, 'pt'), s.name).not.toMatch(/^em /);
    }
  });

  it('keeps an unfinished live fight in the save, and copies slots', async () => {
    const store = createMemoryStore();
    const state = createCampaign({ seed: 2 });
    const arsenal = createStarterArsenal(state);
    await saveCampaign('autosave', { morro: state, arsenal, liveConfronto: 'c-3' }, store);
    expect((await loadCampaign('autosave', store))!.liveConfronto).toBe('c-3');
    expect(await copyCampaignSave('autosave', 'slot-2', store)).toBe(true);
    const copy = await loadCampaign('slot-2', store);
    expect(copy!.slot).toBe('slot-2');
    expect(copy!.morro.seed).toBe(2);
    expect(await copyCampaignSave('slot-3', 'autosave', store)).toBe(false);
  });

  it('has every new C2 string in both languages', () => {
    const keys = Object.keys(DICTS.pt).filter((k) => /^(res\.(back|camp|quit|levelUp|newVulgo|morro|wpn|sector|tpl)|menu\.(continue|newMorro|saves|slot|confirm|cancel)|heroes\.retire|camp\.(morale|defPlan)|place\.in)/.test(k));
    expect(keys.length).toBeGreaterThan(30);
    for (const k of keys) expect(DICTS.en[k], k).toBeTruthy();
  });
});
