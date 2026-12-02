import { describe, expect, it } from 'vitest';
import { Battle, buildGrid, type BattleResult } from '../src/sim/index';
import { KITS } from '../src/content/kits';
import { HEROES } from '../src/content/heroes';
import { UMA_LAJE } from '../src/content/maps/umaLaje';
import { aiAttackPlan, defensePlan } from '../src/content/plans';
import { allBanterKeys, Banter, GRIEF_LINES, resenha, type ResenhaInput, type Voice } from '../src/content/banter';
import { DICTS } from '../src/i18n/index';
import { VOICE_PT } from '../src/i18n/voice.pt';

const PT = DICTS.pt;
const EN = DICTS.en;

const grid = buildGrid(UMA_LAJE);
const heroes = Object.fromEntries(Object.entries(HEROES).map(([id, h]) => [id, { vulgo: h.vulgo, g: h.gender }]));

function battle(seed: number) {
  return new Battle({ grid, kits: KITS, atk: aiAttackPlan(grid), def: defensePlan(grid, 'lajesAltas'), seed });
}

function voicesOf(b: Battle, side: 'atk' | 'def'): Voice[] {
  return b.squads
    .filter((q) => q.side === side && !q.reserve)
    .map((q) => ({ squad: q.idx, name: q.plan.heroes?.[0]?.vulgo ?? `${q.kit.id} ${q.idx}`, heroId: q.plan.heroes?.[0]?.id ?? null, g: q.plan.heroes?.[0]?.gender ?? 'm', kit: q.kit.id }));
}

function input(b: Battle, r: BattleResult, side: 'atk' | 'def', seed: number): ResenhaInput {
  return {
    result: r, side, seed, heroes,
    soldiers: b.soldiers.map((s) => ({ id: s.id, side: s.side, squad: s.squad, heroId: s.hero?.id ?? null, g: s.hero?.gender ?? 'm' })),
    squadNames: b.squads.map((q) => q.plan.heroes?.[0]?.vulgo ?? `${q.kit.id} ${q.idx}`),
  };
}

describe('banter (content/banter)', () => {
  it('is deterministic for a seed', () => {
    const b = battle(7);
    const v = voicesOf(b, 'atk');
    const run = (seed: number) => {
      const x = new Banter(seed);
      return [x.lull(v), x.morro('firstShot'), x.lull(v), x.morro('rojao'), x.lull(v)].map((l) => l && `${l.who}|${l.key}`);
    };
    expect(run(42)).toEqual(run(42));
    expect(run(42)).not.toEqual(run(43));
  });

  it('never repeats a line within a battle', () => {
    const x = new Banter(1);
    const v = voicesOf(battle(1), 'def');
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const l = x.lull(v);
      if (!l) break;
      expect(seen.has(l.key)).toBe(false);
      seen.add(l.key);
    }
  });

  it("doesn't change the battle: same hash and result with banter running alongside", () => {
    const plain = battle(11);
    const chatty = battle(11);
    const x = new Banter(5);
    while (!plain.result) plain.step();
    while (!chatty.result) {
      chatty.step();
      for (const e of chatty.drainEvents()) if (e.t === 'call') x.morro('rojao', 0.5);
      if (chatty.tick % 240 === 0) x.lull(voicesOf(chatty, 'atk'));
    }
    resenha(input(chatty, chatty.result!, 'atk', 3));
    resenha(input(chatty, chatty.result!, 'def', 3));
    expect(chatty.hash()).toBe(plain.hash());
    expect(chatty.result).toEqual(plain.result);
  });
});

describe('the Resenha', () => {
  const awards = (msgs: ReturnType<typeof resenha>) => msgs.filter((m) => m.key.startsWith('award.') && !m.key.endsWith('.r'));

  it('gives 3+ awards from the tallies (no kill counts) when nobody on your side died', () => {
    let checked = 0;
    for (const seed of [2, 3, 4, 5, 6, 8, 9, 10]) {
      const b = battle(seed);
      const r = b.runToEnd();
      for (const side of ['atk', 'def'] as const) {
        if (r.heroes.some((h) => h.side === side && h.fate === 'morto')) continue;
        const msgs = resenha(input(b, r, side, seed));
        expect(awards(msgs).length).toBeGreaterThanOrEqual(3);
        for (const m of msgs) {
          expect(m.key).not.toMatch(/kill/);
          expect(Object.keys(m.p)).not.toContain('kills');
        }
        expect(msgs[0].key).toMatch(new RegExp(`^resenha\\.open\\.${side}\\.(win|loss)\\.`));
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(4);
  });

  it('stops joking when one of yours died: "saiu do grupo", a goodbye, nothing else', () => {
    const b = battle(3);
    const r = b.runToEnd();
    const mine = r.heroes.find((h) => h.side === 'atk')!;
    const dead: BattleResult = { ...r, heroes: r.heroes.map((h) => (h === mine ? { ...h, fate: 'morto' as const } : h)) };
    const msgs = resenha(input(b, dead, 'atk', 1));
    expect(msgs.map((m) => m.key)).toContain('resenha.left');
    expect(msgs[msgs.length - 1].key).toMatch(/^resenha\.rip\.\d$/);
    expect(awards(msgs)).toHaveLength(0);
    expect(msgs.some((m) => m.kind === 'mom')).toBe(false);
  });

  it('never posts from, or jokes about, a squad with nobody left alive', () => {
    for (const seed of [2, 3, 5, 8, 13, 21]) {
      const b = battle(seed);
      const r = b.runToEnd();
      for (const side of ['atk', 'def'] as const) {
        const inp = input(b, r, side, seed);
        inp.soldiers = b.soldiers.map((s) => ({ id: s.id, side: s.side, squad: s.squad, heroId: s.hero?.id ?? null, g: s.hero?.gender ?? 'm', alive: s.status !== 'dead' }));
        const wiped = new Set(b.squads.filter((q) => q.side === side && q.soldiers.every((id) => b.soldiers[id].status === 'dead')).map((q) => inp.squadNames[q.idx]));
        for (const m of resenha(inp)) {
          if (m.kind !== 'msg') continue;
          expect(wiped.has(m.who), `${m.who} posted`).toBe(false);
          if (m.key.startsWith('award.') && !m.key.endsWith('.r')) expect(wiped.has(String(m.p.name)), `${m.p.name} awarded`).toBe(false);
        }
      }
    }
  });

  it('is the same thread for the same seed', () => {
    const b = battle(4);
    const r = b.runToEnd();
    expect(resenha(input(b, r, 'def', 9))).toEqual(resenha(input(b, r, 'def', 9)));
  });
});

describe('banter i18n', () => {
  it('every key exists in pt and en, with the same placeholders', () => {
    const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
    for (const k of allBanterKeys()) {
      expect(PT[k], `pt ${k}`).toBeTypeOf('string');
      expect(EN[k], `en ${k}`).toBeTypeOf('string');
      expect(ph(EN[k]), k).toBe(ph(PT[k]));
    }
  });
});

describe('the voice: dark, heavy, gritty (the human\'s direction)', () => {
  const swear = /\b(porra|caralho|puta que pariu)\b/i;
  const joke = /(kkk|lol|lmao|🙏|😂)/i;

  it('swears now and then, not in every line', () => {
    const lines = Object.values(VOICE_PT);
    const ratio = lines.filter((l) => swear.test(l)).length / lines.length;
    expect(ratio).toBeGreaterThan(0.1);
    expect(ratio).toBeLessThan(0.4);
  });

  it('never laughs at the dead: goodbyes, grief and the Memorial carry no jokes and no swearing beyond grief', () => {
    for (const [k, v] of Object.entries(PT)) {
      if (k.startsWith('memorial.') || k === 'resenha.left' || k === 'resenha.rip.1' || k === 'resenha.rip.3') {
        expect(v, k).not.toMatch(swear);
        expect(v, k).not.toMatch(joke);
      }
      if (k.startsWith('banter.grief.') || k.startsWith('resenha.rip.')) expect(v, k).not.toMatch(joke);
    }
  });

  it('grief comes from someone still standing, and is deterministic', () => {
    const v = voicesOf(battle(4), 'def');
    const a = new Banter(7).grief(v);
    const b = new Banter(7).grief(v);
    expect(a).toEqual(b);
    expect(a!.key).toMatch(new RegExp(`^banter\\.grief\\.[1-${GRIEF_LINES}]$`));
    expect(v.map((x) => x.name)).toContain(a!.who);
    expect(new Banter(1).grief([])).toBeNull();
  });
});
