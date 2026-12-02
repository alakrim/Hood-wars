import { describe, expect, it } from 'vitest';
import { Battle, buildGrid, Rng, type BattleResult, type SoldierTally } from '../src/sim/index';
import {
  applyBattleToHeroes, battleXp, choosePerk, createStarterRoster, healHeroes, heroForBattle, levelOf, memorialOf,
  PERKS, rankOf, retireHero, type HeroRoster,
} from '../src/sim/heroes';
import { earnVulgo, VULGO_IDS } from '../src/content/vulgos';
import { KITS } from '../src/content/kits';
import { HEROES } from '../src/content/heroes';
import { UMA_LAJE } from '../src/content/maps/umaLaje';
import { aiAttackPlan, defensePlan } from '../src/content/plans';
import { DICTS } from '../src/i18n/index';

const PT = DICTS.pt;
const EN = DICTS.en;

const grid = buildGrid(UMA_LAJE);
const fight = (seed: number) => {
  const b = new Battle({ grid, kits: KITS, atk: aiAttackPlan(grid), def: defensePlan(grid, 'lajesAltas'), seed });
  return { b, r: b.runToEnd() };
};
const tally = (o: Partial<SoldierTally> = {}): SoldierTally => ({
  cells: 0, ladders: 0, jumps: 0, shots: 0, hits: 0, hitsTaken: 0, plateHits: 0, closeCalls: 0, pinnedTicks: 0,
  routed: false, fled: false, downed: false, rescues: 0, momentos: 0, firstShotTick: -1, ...o,
});

describe('hero roster (sim/heroes)', () => {
  it('starts the four M0 heroes at their level, split between the bonde and the firma', () => {
    const r = createStarterRoster(HEROES);
    expect(Object.keys(r).sort()).toEqual(['gato', 'mira', 'muralha', 'tubarao']);
    expect(r.gato.faction).toBe('bonde');
    expect(r.muralha.faction).toBe('firma');
    expect(levelOf(r.muralha.xp)).toBe(HEROES.muralha.level);
    expect(r.muralha.rank).toBe(rankOf(HEROES.muralha.level));
    expect(rankOf(2)).toBe('moleque');
    expect(rankOf(5)).toBe('cascudo');
    expect(rankOf(8)).toBe('brabo');
  });

  it('applies a battle: XP, battles, wounds, the dead stay dead (and the input is never mutated)', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { b, r } = fight(seed);
      const before = createStarterRoster(HEROES);
      const snapshot = JSON.stringify(before);
      const after = applyBattleToHeroes(before, r, b, 'Largo da Boca', 3, new Rng(seed));
      expect(JSON.stringify(before)).toBe(snapshot);
      for (const h of r.heroes) {
        const rec = after[h.heroId];
        expect(rec.battles).toBe(1);
        if (h.fate === 'morto' || h.fate === 'capturado') {
          expect(rec.status).toBe(h.fate === 'morto' ? 'dead' : 'captured');
          expect(rec.epitaph).toMatchObject({ turn: 3, sectorName: 'Largo da Boca' });
          expect(rec.xp).toBe(before[h.heroId].xp);
        } else {
          expect(rec.xp).toBeGreaterThan(before[h.heroId].xp);
        }
        if (h.fate === 'ferido') {
          expect(rec.status).toBe('wounded');
          expect(rec.woundedUntilTurn).toBeGreaterThan(3);
          expect(rec.wounds!.length).toBe(1);
        }
      }
      // a second battle never brings anyone back
      const again = applyBattleToHeroes(after, r, b, 'Largo da Boca', 4, new Rng(seed + 1));
      for (const rec of Object.values(after)) if (rec.status === 'dead') expect(again[rec.def.id]).toEqual(rec);
    }
  });

  it('is deterministic for the same battle and rng seed', () => {
    const { b, r } = fight(9);
    const a = applyBattleToHeroes(createStarterRoster(HEROES), r, b, 'X', 1, new Rng(42));
    const c = applyBattleToHeroes(createStarterRoster(HEROES), r, b, 'X', 1, new Rng(42));
    expect(JSON.stringify(a)).toBe(JSON.stringify(c));
  });

  it('pays XP for the job, never for kills', () => {
    const { b, r } = fight(2);
    const bloody: BattleResult = { ...r, heroes: r.heroes.map((h) => ({ ...h, kills: h.kills + 9, xp: h.xp + 72 })) };
    const one = applyBattleToHeroes(createStarterRoster(HEROES), r, b, 'X', 1, new Rng(1));
    const two = applyBattleToHeroes(createStarterRoster(HEROES), bloody, b, 'X', 1, new Rng(1));
    expect(JSON.stringify(two)).toBe(JSON.stringify(one));
    // the Barricadeiro earns by taking fire on the placa; the Olheiro by being there
    expect(battleXp(tally({ plateHits: 20 }), 'barricadeiro', false, 'ok')).toBeGreaterThan(battleXp(tally(), 'barricadeiro', false, 'ok'));
    expect(battleXp(tally(), 'olheiro', false, 'ok')).toBeGreaterThan(battleXp(tally(), 'cria', false, 'ok'));
    expect(battleXp(tally({ hits: 999, shots: 999, rescues: 9 }), 'contencao', true, 'ok')).toBeLessThanOrEqual(45);
  });

  it('levels up with a stat that fits what they did, and offers 1 perk of 2', () => {
    let roster: HeroRoster = createStarterRoster(HEROES);
    roster.gato.xp = 299; // one point short of level 4
    // a battle Gato walks away from
    let found: ReturnType<typeof fight> | null = null;
    for (let seed = 1; seed < 30 && !found; seed++) {
      const f = fight(seed);
      const g = f.r.heroes.find((h) => h.heroId === 'gato');
      if (g && g.fate !== 'morto' && g.fate !== 'capturado') found = f;
    }
    expect(found).not.toBeNull();
    const { b, r } = found!;
    roster = applyBattleToHeroes(roster, r, b, 'X', 1, new Rng(5));
    expect(levelOf(roster.gato.xp)).toBeGreaterThanOrEqual(4);
    const offer = roster.gato.perkOffers?.[0];
    expect(offer).toBeDefined();
    expect(PERKS.cria).toContain(offer![0]);
    const picked = choosePerk(roster, 'gato', offer![1]);
    expect(picked.gato.perks).toContain(offer![1]);
    expect(picked.gato.perkOffers!.length).toBe(roster.gato.perkOffers!.length - 1);
  });

  it('heals on time; a shot hand costs Mira until then', () => {
    const roster = createStarterRoster(HEROES);
    roster.mira.status = 'wounded';
    roster.mira.woundedUntilTurn = 5;
    roster.mira.wounds = ['maoBaleada'];
    expect(heroForBattle(roster.mira, 4).stats.mira).toBe(HEROES.mira.stats.mira - 2);
    expect(healHeroes(roster, 4).mira.status).toBe('wounded');
    expect(healHeroes(roster, 5).mira.status).toBe('active');
  });

  it('the Memorial holds the dead, the taken and the ones who got out', () => {
    let roster = createStarterRoster(HEROES);
    roster = retireHero(roster, 'tubarao', 7, 'Valão');
    roster.gato.status = 'dead';
    roster.gato.epitaph = { turn: 2, sectorName: 'Boca', causeKey: 'memorial.cause.sangrou' };
    const m = memorialOf(roster);
    expect(m.map((r) => r.def.id)).toEqual(['gato', 'tubarao']);
    expect(m[1].epitaph!.causeKey).toBe('memorial.cause.saiu');
  });
});

describe('vulgos (content/vulgos)', () => {
  const ctx = { kit: 'cria' as const, fate: 'ok', won: false };
  it('come from what happened, deterministically, one at a time, never twice', () => {
    expect(earnVulgo(tally({ routed: true, cells: 30 }), ctx, [])).toBe('chinelo');
    expect(earnVulgo(tally({ plateHits: 20 }), ctx, [])).toBe('porta');
    expect(earnVulgo(tally({ closeCalls: 14 }), ctx, [])).toBe('benzido');
    expect(earnVulgo(tally({ closeCalls: 14, hitsTaken: 1 }), ctx, [])).toBeNull();
    expect(earnVulgo(tally({ ladders: 3, jumps: 2 }), ctx, [])).toBe('lagartixa');
    expect(earnVulgo(tally({ pinnedTicks: 600 }), ctx, [])).toBe('tapete');
    expect(earnVulgo(tally({ shots: 60, hits: 3 }), ctx, [])).toBe('pipoca');
    expect(earnVulgo(tally(), { ...ctx, fate: 'ferido' }, [])).toBe('seteVidas');
    expect(earnVulgo(tally({ routed: true, cells: 30 }), ctx, ['chinelo'])).toBeNull();
    expect(earnVulgo(tally(), ctx, [])).toBeNull();
  });
});

describe('B3 i18n', () => {
  it('every rank, perk, wound, vulgo and Memorial key exists in pt and en with the same placeholders', () => {
    const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
    const keys = [
      'rank.moleque', 'rank.cascudo', 'rank.brabo',
      ...Object.values(PERKS).flat().flatMap((p) => [`perk.${p}`, `perk.${p}.d`]),
      ...['maoBaleada', 'joelho', 'estilhaco', 'cicatriz'].map((w) => `wound.${w}`),
      ...VULGO_IDS.flatMap((v) => [`vulgo.${v}`, `vulgo.${v}.why`]),
      'memorial.title', 'memorial.sub', 'memorial.empty', 'memorial.status.dead', 'memorial.status.captured',
      'memorial.status.retired', 'memorial.who', 'memorial.facts', 'memorial.also',
      ...['sangrou', 'ficou', 'ponto', 'capturado', 'saiu'].map((c) => `memorial.cause.${c}`),
    ];
    for (const k of keys) {
      expect(PT[k], `pt ${k}`).toBeTypeOf('string');
      expect(EN[k], `en ${k}`).toBeTypeOf('string');
      expect(ph(EN[k]), k).toBe(ph(PT[k]));
    }
    // vulgos are names: identical in both languages
    for (const v of VULGO_IDS) expect(EN[`vulgo.${v}`]).toBe(PT[`vulgo.${v}`]);
  });
});

describe('B10a tactical perk wiring', () => {
  it('propagates earned perks through heroForBattle and leaves unperked heroes untouched', () => {
    const r = createStarterRoster(HEROES);
    expect(heroForBattle(r.gato, 1).perks).toBeUndefined();
    r.gato.perks.push('pesLeves', 'sombra');
    expect(heroForBattle(r.gato, 1).perks).toEqual(['pesLeves', 'sombra']);
  });

  it('applies pesLeves and catador movement bonuses in Battle.edgeSeconds', () => {
    const atkBase = aiAttackPlan(grid);
    const atkPerked = aiAttackPlan(grid);
    for (const sq of atkPerked.squads) {
      if (sq.heroes) sq.heroes = sq.heroes.map((h) => ({ ...h, perks: ['pesLeves', 'catador'] }));
    }
    const b0 = new Battle({ grid, kits: KITS, atk: atkBase, def: defensePlan(grid, 'lajesAltas'), seed: 7 });
    const b1 = new Battle({ grid, kits: KITS, atk: atkPerked, def: defensePlan(grid, 'lajesAltas'), seed: 7 });
    const h0 = b0.heroSoldiers('atk')[0];
    const h1 = b1.heroSoldiers('atk')[0];
    expect(h0 && h1).toBeTruthy();
    const walkEdge = { to: h0.node, dist: 1, type: 'walk' as const, climberOnly: false };
    const gapEdge = { to: h0.node, dist: 1, type: 'gap' as const, climberOnly: true };
    expect(b1.edgeSeconds(h1, h1.node, walkEdge)).toBeLessThan(b0.edgeSeconds(h0, h0.node, walkEdge));
    expect(b1.edgeSeconds(h1, h1.node, gapEdge)).toBeLessThan(b0.edgeSeconds(h0, h0.node, gapEdge));
  });

  it('deterministically applies combat/vision/morale/sound perks while keeping default battles reproducible', () => {
    const withPerks = (perks: string[]) => {
      const atk = aiAttackPlan(grid);
      for (const sq of atk.squads) {
        if (sq.heroes) sq.heroes = sq.heroes.map((h) => ({ ...h, perks }));
      }
      return atk;
    };
    const base = new Battle({ grid, kits: KITS, atk: aiAttackPlan(grid), def: defensePlan(grid, 'lajesAltas'), seed: 11, tod: 'madrugada' });
    const perkA = new Battle({
      grid, kits: KITS,
      atk: withPerks(['tiroDeLaje', 'paciencia', 'olhoDeGato', 'sombra', 'vozDeComando', 'costasLargas', 'ouvido', 'rajadaCurta', 'furoRapido']),
      def: defensePlan(grid, 'lajesAltas'), seed: 11, tod: 'madrugada',
    });
    const perkB = new Battle({
      grid, kits: KITS,
      atk: withPerks(['tiroDeLaje', 'paciencia', 'olhoDeGato', 'sombra', 'vozDeComando', 'costasLargas', 'ouvido', 'rajadaCurta', 'furoRapido']),
      def: defensePlan(grid, 'lajesAltas'), seed: 11, tod: 'madrugada',
    });
    base.runToEnd();
    perkA.runToEnd();
    perkB.runToEnd();
    expect(perkA.hash()).toBe(perkB.hash());
    expect(perkA.hash()).not.toBe(base.hash());
  });
});
