import { describe, expect, it } from 'vitest';
import { Battle, buildGrid, type BattleResult } from '../src/sim/index';
import { KITS } from '../src/content/kits';
import { HEROES } from '../src/content/heroes';
import { UMA_LAJE } from '../src/content/maps/umaLaje';
import { aiAttackPlan, defensePlan } from '../src/content/plans';
import {
  allBanterKeys, Banter, CAMP_MAX, CAMP_RADIO, campHeard, campRadioKeys, CARAMELO_COOLDOWN, CARAMELO_LINES, CARAMELO_RANGE,
  CarameloWatch, GRIEF_LINES, MorroRadio, OPERACAO_HEAT, resenha, type CampHeard, type Lurker, type ResenhaInput, type Voice,
} from '../src/content/banter';
import { createCampaign, type ChronicleEntry, type MorroState } from '../src/sim/strategic/index';
import { MAPS } from '../src/content/maps/index';
import { CarameloController, computeDecorLayout } from '../src/render/decor';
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

  it('never has a captured hero post, reply or get an award (their phone is off)', () => {
    let checked = 0;
    for (const seed of [2, 3, 4, 5, 6, 8, 9, 10, 11, 12]) {
      const b = battle(seed);
      const r = b.runToEnd();
      for (const side of ['atk', 'def'] as const) {
        const mine = r.heroes.filter((x) => x.side === side);
        if (!mine.length || mine.some((x) => x.fate === 'morto')) continue;
        // Take the first hero, whatever happened to them.
        const gone = mine[0];
        const taken: BattleResult = { ...r, heroes: r.heroes.map((x) => (x === gone ? { ...x, fate: 'capturado' as const } : x)) };
        const vulgo = heroes[gone.heroId].vulgo;
        const msgs = resenha(input(b, taken, side, seed));
        expect(msgs.map((m) => m.key)).toContain('resenha.captured');
        for (const m of msgs) {
          expect(m.who, m.key).not.toBe(vulgo);
          if (m.key.startsWith('award.') && !m.key.endsWith('.r')) expect(m.p.name, m.key).not.toBe(vulgo);
        }
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(3);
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

// ---------------------------------------------------------------- C6 · the morro radio

describe('C6 · the morro radio (campHeard + MorroRadio)', () => {
  const morro = (): MorroState => createCampaign({ seed: 7 });
  const seen = (m: MorroState) => ({ tod: m.tod, chron: m.chronicle.length });
  const push = (m: MorroState, kind: ChronicleEntry['kind'], sectorId: string, faction?: 'bonde' | 'firma', turn = m.turn) =>
    m.chronicle.push({ turn, day: m.day, tod: m.tod, kind, sectorId, faction, params: { sector: `S:${sectorId}` } });
  const cues = (h: CampHeard[]) => h.map((x) => `${x.cue}.${x.side}`);

  it('says nothing when the campaign was just opened, or when nothing happened', () => {
    const m = morro();
    push(m, 'operacao', 'boca-sul', 'bonde');
    expect(campHeard(undefined, m, 'bonde')).toEqual([]);
    expect(campHeard(seen(m), m, 'bonde')).toEqual([]);
  });

  it('knows whose news it is: a clean Denúncia names nobody, so it is theirs when it lands on ours', () => {
    const m = morro();
    const prev = seen(m);
    push(m, 'denuncia', 'boca-sul'); // ours: somebody called the asfalto on us
    push(m, 'denuncia', 'boca-leste'); // theirs: that call was ours
    push(m, 'denunciaTraced', 'boca-leste', 'bonde'); // and ours got traced
    push(m, 'convoyAmbushed', 'feira', 'firma'); // they took our load
    expect(cues(campHeard(prev, m, 'bonde')).sort()).toEqual(['convoyAmbushed.them', 'denuncia.them', 'x9.us'].sort());
    // The same night from the other side (four pieces of news: the lightest, their own clean call, waits).
    expect(cues(campHeard(prev, m, 'firma'))).toEqual(['convoyAmbushed.us', 'denuncia.them', 'x9.them']);
  });

  it(`puts the heaviest news first, one line per kind and side, never more than ${CAMP_MAX}`, () => {
    const m = morro();
    const prev = seen(m);
    push(m, 'baile', 'quadra', 'bonde');
    push(m, 'operacao', 'boca-sul', 'bonde');
    push(m, 'operacao', 'lajes-oeste', 'bonde');
    push(m, 'convoyArrived', 'boca-sul', 'bonde');
    push(m, 'denunciaTraced', 'boca-sul', 'bonde');
    const h = campHeard(prev, m, 'bonde');
    expect(h).toHaveLength(CAMP_MAX);
    expect(cues(h)).toEqual(['x9.us', 'operacao.us', 'convoyArrived.us']);
    expect(h[1].p.sector).toBe('S:boca-sul');
  });

  it('warns when the madrugada starts with one of ours hot enough for an Operação, by name', () => {
    const m = morro();
    const prev = { tod: 'noite', chron: m.chronicle.length };
    m.tod = 'madrugada';
    m.sectors['boca-sul'].heat = OPERACAO_HEAT;
    m.sectors['boca-leste'].heat = 99; // theirs: not our worry
    const h = campHeard(prev, m, 'bonde', (id) => `name:${id}`);
    expect(cues(h)).toEqual(['warn.all']);
    expect(h[0].p.sector).toBe('name:boca-sul');
    m.sectors['boca-sul'].heat = OPERACAO_HEAT - 1;
    expect(campHeard(prev, m, 'bonde')).toEqual([]);
  });

  it('hears the quiet after an Operação on the next turn, and only then', () => {
    const m = morro();
    push(m, 'operacao', 'boca-leste', 'firma', m.turn - 2);
    const prev = { tod: 'manha', chron: m.chronicle.length };
    m.tod = 'tarde';
    expect(cues(campHeard(prev, m, 'bonde'))).toEqual(['aftermath.all']);
    expect(campHeard({ tod: 'tarde', chron: m.chronicle.length }, m, 'bonde')).toEqual([]);
  });

  it("doesn't repeat itself until a pool runs dry, and never has a hero announce their own leaving", () => {
    const r = new MorroRadio(3);
    const voices = [{ name: 'Gato', g: 'm' as const }, { name: 'Mira', g: 'f' as const }];
    const heard: CampHeard = { cue: 'retire', side: 'us', p: { name: 'Gato', g: 'm' } };
    const n = CAMP_RADIO['retire.us'];
    const keys = Array.from({ length: n }, () => r.say(heard, voices)!);
    expect(new Set(keys.map((l) => l.key)).size).toBe(n);
    for (const l of keys) {
      expect(l.who).toBe('Mira');
      expect(l.p).toEqual({ name: 'Gato', g: 'm' });
    }
    expect(r.say(heard, voices)).not.toBeNull(); // then it starts over
    expect(new MorroRadio(1).say(heard, [{ name: 'Gato', g: 'm' }])!.who).toBe(''); // nobody else: the morro says it
  });

  it('is the same radio for the same seed', () => {
    const h: CampHeard[] = [{ cue: 'operacao', side: 'us', p: { sector: 'X' } }, { cue: 'baile', side: 'them', p: { sector: 'Y' } }];
    const v = [{ name: 'Gato', g: 'm' as const }, { name: 'Mira', g: 'f' as const }];
    expect(new MorroRadio(9).lines(h, v)).toEqual(new MorroRadio(9).lines(h, v));
  });
});

describe('C6 · the campaign voice keeps the line', () => {
  const swear = /\b(porra|caralho|puta que pariu)\b/i;
  const joke = /(kkk|lol|lmao|🙏|😂|🏅)/i;

  it('has every morro radio pool written, in Carioca and in English, with the same placeholders', () => {
    expect(campRadioKeys().length).toBeGreaterThanOrEqual(50);
    for (const k of campRadioKeys()) {
      expect(VOICE_PT[k], k).toBeTruthy();
      expect(EN[k], k).toBeTruthy();
      // Names, sectors and rifles only: nothing on the radio counts bodies.
      for (const m of PT[k].matchAll(/\{(\w+)\}/g)) expect(['sector', 'name', 'nick'], k).toContain(m[1]);
      expect(PT[k], k).not.toMatch(/\b(mat(ou|amos|aram)|kill)/i);
    }
  });

  it('says goodbye to a hero who walks away with no joke and no swearing', () => {
    for (let i = 1; i <= CAMP_RADIO['retire.us']; i++) {
      for (const d of [PT, EN]) {
        const v = d[`radio.camp.retire.us.${i}`];
        expect(v).not.toMatch(swear);
        expect(v).not.toMatch(joke);
      }
    }
  });

  it('keeps swearing now-and-then across the whole voice, the new lines included', () => {
    const camp = campRadioKeys().map((k) => VOICE_PT[k]);
    const r = camp.filter((l) => swear.test(l)).length / camp.length;
    expect(r).toBeGreaterThan(0.1);
    expect(r).toBeLessThan(0.4);
  });
});

// ---------------------------------------------------------------- C6 · B9b Caramelo

describe('C6 · Caramelo as intel (CarameloWatch)', () => {
  const dog = (mode: string, cx = 10, cy = 10) => ({ mode, cx, cy });
  const hidden: Lurker = { cx: 12, cy: 11, seen: false };

  it('speaks when he bolts with someone unseen close by, and points at the lurker', () => {
    const w = new CarameloWatch(1);
    expect(w.update(0, dog('idle'), [hidden], false)).toBeNull();
    const r = w.update(0.1, dog('flee'), [hidden], false, [{ name: 'Mira', g: 'f' }]);
    expect(r).not.toBeNull();
    expect(r!.line.key).toMatch(new RegExp(`^banter\\.caramelo\\.[1-${CARAMELO_LINES}]$`));
    expect(r!.line.who).toBe('Mira');
    expect(r!.at).toEqual({ cx: 12, cy: 11 });
    expect(w.update(0.2, dog('flee'), [hidden], false)).toBeNull(); // still running: already said
  });

  it('stays quiet for someone you already see, someone far, or a dog that just wanders', () => {
    const run = (lurkers: Lurker[], mode = 'flee') => {
      const w = new CarameloWatch(2);
      w.update(0, dog('idle'), lurkers, false);
      return w.update(1, dog(mode), lurkers, false);
    };
    expect(run([{ ...hidden, seen: true }])).toBeNull();
    expect(run([{ cx: 10 + CARAMELO_RANGE + 0.5, cy: 10, seen: false }])).toBeNull();
    expect(run([hidden], 'wander')).toBeNull();
    expect(run([])).toBeNull();
  });

  it(`waits ${CARAMELO_COOLDOWN} s between warnings, and says nothing in the silence after a death`, () => {
    const w = new CarameloWatch(3);
    const bolt = (t: number, quiet = false) => {
      w.update(t - 0.05, dog('idle'), [hidden], quiet);
      return w.update(t, dog('flee'), [hidden], quiet);
    };
    expect(bolt(1)).not.toBeNull();
    expect(bolt(1 + CARAMELO_COOLDOWN - 1)).toBeNull();
    expect(bolt(1 + CARAMELO_COOLDOWN + 0.5, true)).toBeNull(); // grief
    expect(bolt(1 + CARAMELO_COOLDOWN + 1)).not.toBeNull();
  });

  it("runs alongside a real fight and a real dog without changing the battle, and speaks up on a flank", () => {
    let fired = 0;
    for (const id of ['uma-laje', 'quadra'] as const) {
      const g = buildGrid(MAPS[id]);
      const lay = computeDecorLayout(g);
      for (const seed of [1, 2]) {
        const mk = () => new Battle({ grid: g, kits: KITS, atk: aiAttackPlan(g, 'becos'), def: defensePlan(g, 'fechaEntrada'), seed });
        const plain = mk();
        const watched = mk();
        const dg = new CarameloController(g, lay.carameloCells, lay.carameloStart, seed);
        const w = new CarameloWatch(seed);
        plain.runToEnd();
        while (!watched.result) {
          watched.step();
          dg.step(1 / 30, { phase: 'battle', tod: 'noite', battle: watched, owner: 'def' });
          const lk: Lurker[] = [];
          for (const s of watched.soldiers) {
            if (s.side === 'def' || s.status !== 'active' || s.node < 0) continue;
            const c = watched.g.nodes[s.node].cell;
            lk.push({ cx: c % g.w, cy: Math.floor(c / g.w), seen: watched.spotted.def[s.id] === 1 });
          }
          const at = dg.cell >= 0 ? { mode: dg.mode, cx: dg.cell % g.w, cy: Math.floor(dg.cell / g.w) } : null;
          if (w.update(watched.tick / 30, at, lk, false)) fired++;
        }
        expect(watched.hash(), `${id} ${seed}`).toBe(plain.hash());
        expect(watched.result).toEqual(plain.result);
      }
    }
    expect(fired).toBeGreaterThan(0);
  });
});
