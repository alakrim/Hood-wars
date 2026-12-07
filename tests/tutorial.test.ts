import { describe, expect, it } from 'vitest';
import { KITS } from '../src/content/kits';
import { getMap } from '../src/content/maps/index';
import { aiAttackPlan, ATTACK_ROSTER, defensePlan } from '../src/content/plans';
import { EN } from '../src/i18n/en';
import { PT } from '../src/i18n/pt';
import { Battle, type BattleResult } from '../src/sim/battle';
import { buildGrid } from '../src/sim/grid';
import type { CallId, Plan } from '../src/sim/types';
import { autoFill, deployPlan, stuckAt, type DeploySquad } from '../src/ui/deploy';
import {
  BEATS, FightCoach, lookoutNodes, seesFrom, TUTORIAL, TutorialDeploy, tutorialSquads,
} from '../src/ui/tutorial';

const g = buildGrid(getMap(TUTORIAL.map));
const enemy = defensePlan(g, TUTORIAL.defense);
const house = aiAttackPlan(g, TUTORIAL.auto);
const lookout = [...lookoutNodes(g)];

/** The deploy beats as a player does them: Olheiro by hand on the laje, then Auto · Pela Escadaria keeps him there. */
function tutorialPlan(spot: number): { squads: DeploySquad[]; plan: Plan } {
  const squads = tutorialSquads();
  squads[0].anchor = spot;
  autoFill(g, new Set(g.atkDeploy), squads, house, new Set([squads[0].id]));
  return { squads, plan: deployPlan(g, 'atk', squads) };
}

type Tap = CallId | 'reforco' | 'gato';
interface Player {
  /** Tapped while Tio Nando is still on the Ponto beat, before "Partiu". */
  early?: Tap[];
  /** Freelancing once he lets go: [battle second, tap]. */
  later?: Array<[number, Tap]>;
}

/** The fight as the battle screen runs it: the coach looks before every tick, and a held clock waits for the tap. */
function play(atk: Plan, p: Player = {}, watch?: (b: Battle) => void): BattleResult {
  const b = new Battle({ grid: g, kits: KITS, atk, def: enemy, seed: TUTORIAL.seed, tod: TUTORIAL.tod, live: { atk: true } });
  const coach = new FightCoach();
  const tap = (c: Tap) => {
    if (c === 'gato') return b.issue('atk', { type: 'momento', heroId: 'gato' });
    b.issue('atk', c === 'reforco' ? { type: 'reforco' } : { type: 'call', call: c });
    coach.onCommand(c, b);
  };
  coach.update(b);
  expect(coach.asks).toBe('go');
  for (const c of p.early ?? []) tap(c);
  coach.go(b);
  const later = [...(p.later ?? [])];
  while (!b.result && b.seconds < 300) {
    coach.update(b);
    if (coach.asks) {
      tap(coach.asks as Tap);
      continue;
    }
    while (later.length && b.seconds >= later[0][0]) tap(later.shift()![1]);
    b.step();
    for (const e of b.drainEvents()) coach.onEvent(e, b);
    watch?.(b);
  }
  return b.result!;
}

/** The same plan with nobody on the radio: no Sinal, no Reforço, no Avança. */
function deaf(atk: Plan): BattleResult {
  const b = new Battle({ grid: g, kits: KITS, atk, def: enemy, seed: TUTORIAL.seed, tod: TUTORIAL.tod, live: { atk: true } });
  while (!b.result && b.seconds < 300) b.step();
  return b.result!;
}

describe('T1 · Primeiro Baque: strings', () => {
  const keys = Object.keys(PT).filter((k) => k.startsWith('tut.'));
  it('has every Tio Nando line in Carioca and in English, with the same {params}', () => {
    expect(keys.length).toBeGreaterThanOrEqual(25);
    const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    const en = EN as Record<string, string>;
    const pt = PT as Record<string, string>;
    for (const k of keys) {
      expect(en[k], k).toBeTruthy();
      expect(params(en[k]), k).toEqual(params(pt[k]));
    }
  });

  it('keeps his swearing rare: papo reto, not a show', () => {
    const pt = PT as Record<string, string>;
    const swears = keys.filter((k) => /porra|caralho|puta que pariu/i.test(pt[k]));
    expect(swears.length).toBeLessThanOrEqual(2);
  });
});

describe('T1 · the deploy beats', () => {
  it('puts the Olheiro first in the tray, with the same bonde as a normal attack', () => {
    const sq = tutorialSquads();
    expect(sq[0].kit).toBe('olheiro');
    expect(sq.map((s) => s.id).sort()).toEqual(ATTACK_ROSTER.map((r) => r.id).sort());
    expect(sq.every((s) => s.anchor === -1 && !s.reserve)).toBe(true);
  });

  it('lights up one laje an Olheiro can stand on, climb down from, and see the enemy from', () => {
    expect(lookout.length).toBe(TUTORIAL.lookout.length);
    for (const n of lookout) {
      expect(g.atkDeploy).toContain(n);
      expect(g.blocked[n]).toBeFalsy();
      expect(stuckAt(g, n, 'olheiro')).toBe(false);
      expect(g.nodes[n].level).toBeGreaterThanOrEqual(2);
      expect(seesFrom(g, enemy, n)).toBeGreaterThanOrEqual(4);
    }
  });

  it('Auto keeps him on the laje and lays the rest of the escadaria around him, one squad per spot', () => {
    for (const spot of lookout) {
      const { squads, plan } = tutorialPlan(spot);
      expect(squads[0].anchor).toBe(spot);
      const anchors = squads.filter((s) => s.anchor >= 0).map((s) => s.anchor);
      expect(new Set(anchors).size).toBe(anchors.length);
      // Everyone who can stand on their own house spot is on it, with its Sinal trigger.
      for (const p of house.squads) {
        if (p.reserve || p.kit === 'olheiro' || stuckAt(g, p.anchor, p.kit)) continue;
        const sq = squads.find((s) => s.id === p.id)!;
        expect(sq.anchor, p.id).toBe(p.anchor);
        expect(sq.trigger, p.id).toEqual(p.trigger);
      }
      expect(plan.squads.filter((s) => s.trigger?.cond === 'signal').length).toBe(4);
      expect(plan.squads.filter((s) => s.reserve).length).toBeGreaterThanOrEqual(1);
    }
  });

  it('lands on the same plan when the wrong Auto came first, or the Olheiro was moved after Auto', () => {
    const zone = new Set(g.atkDeploy);
    const want = JSON.stringify(tutorialPlan(lookout[0]).plan);
    const wrongFirst = tutorialSquads();
    wrongFirst[0].anchor = lookout[0];
    autoFill(g, zone, wrongFirst, aiAttackPlan(g, 'lajes'), new Set(['a-olh']));
    autoFill(g, zone, wrongFirst, house, new Set(['a-olh']));
    expect(JSON.stringify(deployPlan(g, 'atk', wrongFirst))).toBe(want);
    const autoFirst = tutorialSquads();
    autoFill(g, zone, autoFirst, house, new Set());
    autoFirst[0].anchor = lookout[0];
    autoFill(g, zone, autoFirst, house, new Set(['a-olh']));
    expect(JSON.stringify(deployPlan(g, 'atk', autoFirst))).toBe(want);
  });

  it('reads the step off the screen, whatever order the taps come in', () => {
    const spots = new Set(lookout);
    const off = g.atkDeploy.find((n) => !spots.has(n) && !g.blocked[n])!;
    const sq = tutorialSquads();
    const view = (selected: number, autoTpl: string | null = null) => ({ selected, squads: sq, autoTpl });
    expect(TutorialDeploy.stepFor(view(-1), spots, false)).toBe('pick');
    expect(TutorialDeploy.stepFor(view(0), spots, false)).toBe('place');
    sq[0].anchor = off;
    expect(TutorialDeploy.stepFor(view(0), spots, false)).toBe('low');
    sq[0].anchor = lookout[0];
    expect(TutorialDeploy.stepFor(view(0), spots, false)).toBe('seen');
    expect(TutorialDeploy.stepFor(view(0), spots, true)).toBe('auto');
    expect(TutorialDeploy.stepFor(view(0, 'lajes'), spots, true)).toBe('wrongAuto');
    expect(TutorialDeploy.stepFor(view(0, TUTORIAL.auto), spots, true)).toBe('bora');
    // Auto before the Olheiro: the house plan moves him off the laje, and Nando sends him back.
    sq[0].anchor = house.squads.find((s) => s.kit === 'olheiro')!.anchor;
    expect(TutorialDeploy.stepFor(view(-1, TUTORIAL.auto), spots, true)).toBe('low');
  });
});

describe('T1 · the fight beats (FightCoach)', () => {
  const plan = tutorialPlan(lookout[0]).plan;
  const fresh = () => new Battle({ grid: g, kits: KITS, atk: plan, def: enemy, seed: TUTORIAL.seed, tod: TUTORIAL.tod, live: { atk: true } });

  it('holds on the Ponto, then holds again on the exact Sinal tick, however often it looks', () => {
    const b = fresh();
    const c = new FightCoach();
    c.update(b);
    expect(c.holding).toBe(true);
    expect(c.asks).toBe('go');
    c.go(b);
    expect(c.holding).toBe(false);
    while (!c.holding) {
      for (let i = 0; i < 3; i++) c.update(b);
      if (!c.holding) b.step();
    }
    expect(c.asks).toBe('sinal');
    expect(b.seconds).toBe(BEATS.sinal);
    expect(c.onCommand('sinal', b)).toBe(true);
    expect(c.holding).toBe(false);
  });

  it('skips a beat the player already did, and the calls when the rojões are gone', () => {
    const b = fresh();
    const c = new FightCoach();
    c.update(b);
    c.onCommand('sinal', b);
    c.go(b);
    while (b.seconds < BEATS.sinal + BEATS.reforcoAfter - 1) {
      c.update(b);
      expect(c.asks).toBeNull();
      b.step();
    }
    const dry = fresh();
    dry.rojoes.atk = 0;
    const d = new FightCoach();
    d.update(dry);
    d.go(dry);
    while (dry.seconds < BEATS.sinal + 1) {
      d.update(dry);
      expect(d.asks).toBeNull();
      dry.step();
    }
  });
});

describe('T1 · the fight itself', () => {
  it('is won by holding the Ponto when you follow Tio Nando, with the Olheiro still up there', () => {
    for (const spot of lookout) {
      let eyes = 0;
      const r = play(tutorialPlan(spot).plan, {}, (b) => {
        const olh = b.soldiers.find((s) => s.side === 'atk' && s.kit.id === 'olheiro')!;
        if (olh.status === 'active') eyes = b.seconds;
      });
      expect(r.winner, `olheiro @${spot}`).toBe('atk');
      expect(r.reason).toBe('ponto');
      // He's the lesson: he sees them coming, and lasts well past the calls.
      expect(eyes).toBeGreaterThan(BEATS.avanca + 20);
    }
  });

  it('forgives a player who taps ahead of him or freelances after he lets go', () => {
    const players: Record<string, Player> = {
      sinalEarly: { early: ['sinal'] },
      reforcoEarly: { early: ['reforco'] },
      bothEarly: { early: ['sinal', 'reforco'] },
      seguraLate: { later: [[60, 'segura']] },
      gatoMomento: { later: [[40, 'gato']] },
      avancaAgain: { later: [[40, 'avanca']] },
    };
    for (const spot of lookout) {
      const plan = tutorialPlan(spot).plan;
      for (const [name, p] of Object.entries(players)) expect(play(plan, p).winner, `${name} @${spot}`).toBe('atk');
    }
  });

  it('is lost by a bonde nobody calls: the calls are the lesson', () => {
    for (const spot of lookout) expect(deaf(tutorialPlan(spot).plan).winner).toBe('def');
  });

  it('plays out the same every time', () => {
    const plan = tutorialPlan(lookout[0]).plan;
    const a = play(plan);
    const b = play(plan);
    expect(b.seconds).toBe(a.seconds);
    expect(b.casualties).toEqual(a.casualties);
  });
});
