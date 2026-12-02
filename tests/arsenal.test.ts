import { describe, expect, it } from 'vitest';
import { Battle, buildGrid } from '../src/sim/index';
import {
  buildConfrontoBrief,
  createCampaign,
  resolveOrders,
  squadsInSector,
  submitOrders,
} from '../src/sim/strategic/index';
import {
  applyBattleToArsenal,
  arsenalMoraleDelta,
  blackMarketOffers,
  createStarterArsenal,
  equipWeapon,
  issueWeapon,
  listWeapons,
  seizeWeaponsOnOperacao,
} from '../src/sim/strategic/arsenal';
import { KITS } from '../src/content/kits';
import { LEGENDARY_NICKNAMES, WEAPON_MODELS } from '../src/content/weapons';
import { aiAttackPlan, defensePlan } from '../src/content/plans';

describe('B4 Arsenal com História', () => {
  it('issues serialized starter weapons to armed squads and leaves Olheiros unarmed', () => {
    const state = createCampaign({ seed: 1 });
    const arsenal = createStarterArsenal(state);

    for (const sq of state.squads) {
      if (sq.kit === 'olheiro') {
        expect(sq.weaponSerial).toBeUndefined();
      } else {
        expect(sq.weaponSerial).toBeTypeOf('string');
        const rec = arsenal.weapons[sq.weaponSerial!];
        expect(rec.faction).toBe(sq.faction);
        expect(rec.squadId).toBe(sq.id);
        expect(rec.owners).toHaveLength(1);
      }
    }
    expect(listWeapons(arsenal, 'bonde').length).toBe(5);
    expect(listWeapons(arsenal, 'firma').length).toBe(5);
  });

  it('tracks battle stats, promotes Lendária rifles with nicknames, and preserves history when looted', () => {
    const state = createCampaign({ seed: 4 });
    const arsenal = createStarterArsenal(state);

    // Stage a battle at Topo
    state.sectors['topo'].owner = 'firma';
    const firmaSq = squadsInSector(state, 'lajes-leste', 'firma')[0];
    firmaSq.sectorId = 'topo';
    arsenal.weapons[firmaSq.weaponSerial!].sectorId = 'topo';

    // Give firma's rifle veteran hits so it turns Lendária right in this fight
    const firmaRifle = arsenal.weapons[firmaSq.weaponSerial!];
    firmaRifle.battles = 2;
    firmaRifle.hits = 22;

    const bondeSq = squadsInSector(state, 'lajes-oeste', 'bonde');
    submitOrders(state, 'bonde', [
      { type: 'baque', faction: 'bonde', from: 'lajes-oeste', to: 'topo', linkId: 'l-trilha-o-topo', squadIds: bondeSq.map((s) => s.id) },
    ]);
    submitOrders(state, 'firma', []);
    const confs = resolveOrders(state);
    const brief = buildConfrontoBrief(state, confs[0].id);

    const grid = buildGrid(brief.mapDef);
    const battle = new Battle({
      grid,
      kits: KITS,
      atk: aiAttackPlan(grid, 'becos'),
      def: defensePlan(grid, brief.defTemplate),
      seed: brief.seed,
      tod: brief.tod,
    });
    const rawResult = battle.runToEnd();
    // Ensure attacker wins with defender casualties so looting triggers deterministically
    const forcedAtkWin = {
      ...rawResult,
      winner: 'atk' as const,
      casualties: {
        atk: rawResult.casualties.atk,
        def: { ...rawResult.casualties.def, dead: Math.max(8, rawResult.casualties.def.dead), start: Math.max(12, rawResult.casualties.def.start) },
      },
    };

    const events = applyBattleToArsenal({
      arsenal,
      brief,
      result: forcedAtkWin,
      stats: battle.stats,
      soldierSides: battle.soldiers.map((s) => s.side),
      sectorName: 'Topo da Antena',
      turn: state.turn,
      seed: brief.seed,
      nicknames: LEGENDARY_NICKNAMES,
    });

    // Veteran rifle earned Lendária nickname AND changed hands to bonde intact!
    expect(firmaRifle.legendary).toBe(true);
    expect(LEGENDARY_NICKNAMES).toContain(firmaRifle.nickname);
    expect(firmaRifle.faction).toBe('bonde');
    expect(firmaRifle.owners.map((o) => o.faction)).toEqual(['firma', 'bonde']);
    expect(firmaRifle.owners[1].how).toBe('looted');
    expect(events.some((e) => e.kind === 'legendary' && e.serial === firmaRifle.serial)).toBe(true);
    expect(events.some((e) => e.kind === 'looted' && e.serial === firmaRifle.serial && e.handCount === 2)).toBe(true);

    // Equipping the looted Lendária grants a morale bonus to its new side and penalty to rivals
    expect(equipWeapon(arsenal, state, bondeSq[0].id, firmaRifle.serial)).toBe(true);
    expect(arsenalMoraleDelta(arsenal, [firmaRifle.serial], [], WEAPON_MODELS)).toBeGreaterThan(0);
    expect(arsenalMoraleDelta(arsenal, [], [firmaRifle.serial], WEAPON_MODELS)).toBeLessThan(0);
  });

  it('seizes rifles in Madrugada Operações less often when Comunidade is Fechada, and scales Mercado Negro by Heat', () => {
    const runSeizures = (comunidade: number) => {
      let seized = 0;
      for (let seed = 1; seed <= 30; seed++) {
        const s = createCampaign({ seed });
        const a = createStarterArsenal(s);
        // Stock 4 extra guns in boca-sul
        for (let i = 0; i < 4; i++) {
          issueWeapon(a, { modelId: 'fuzil-762', faction: 'bonde', sectorId: 'boca-sul', sectorName: 'Largo da Boca', turn: 1 });
        }
        const ev = seizeWeaponsOnOperacao(a, {
          sectorId: 'boca-sul',
          sectorName: 'Largo da Boca',
          owner: 'bonde',
          comunidade,
          posture: 'entocar',
          turn: 3,
          seed,
        });
        seized += ev.length;
      }
      return seized;
    };

    const lowTrustSeizures = runSeizures(20);
    const highTrustSeizures = runSeizures(85);
    expect(lowTrustSeizures).toBeGreaterThan(highTrustSeizures);

    // Mercado Negro prices scale up with global Atenção
    const cool = createCampaign({ seed: 7 });
    cool.atencao = 10;
    const hot = createCampaign({ seed: 7 });
    hot.atencao = 80;
    const coolOffers = blackMarketOffers(cool, WEAPON_MODELS);
    const hotOffers = blackMarketOffers(hot, WEAPON_MODELS);
    expect(coolOffers).toHaveLength(3);
    expect(hotOffers[0].modelId).toBe(coolOffers[0].modelId);
    expect(hotOffers[0].price).toBeGreaterThan(coolOffers[0].price);
  });
});
