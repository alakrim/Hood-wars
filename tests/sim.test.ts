import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Battle, BASE_ROJOES, buildGrid, findPath, type BattleEvent, type MapDef } from '../src/sim/index';
import { KITS } from '../src/content/kits';
import { UMA_LAJE } from '../src/content/maps/umaLaje';
import { aiAttackPlan, ATK_TEMPLATES, defensePlan, DEF_TEMPLATES } from '../src/content/plans';

const grid = buildGrid(UMA_LAJE);
const N = grid.nodes.length;
const at = (x: number, y: number) => grid.nodeOfCell[y * grid.w + x];

describe('Uma Laje map', () => {
  it('parses into a vertical nav graph', () => {
    expect(grid.nodes.length).toBeGreaterThan(200);
    expect(grid.pontoNodes).toHaveLength(4);
    const types = new Set(grid.edges.flat().map((e) => e.type));
    for (const t of ['walk', 'stairs', 'vault', 'ladder', 'gap', 'tank']) expect(types).toContain(t);
  });

  it('lets every kit reach the Ponto from the asfalto, and only climbers use climber edges', () => {
    for (const kit of Object.values(KITS)) {
      const p = findPath(grid, at(6, 0), grid.pontoNodes[0], (_f, e) => (e.climberOnly && !kit.climber ? Infinity : 1));
      expect(p, kit.id).not.toBeNull();
    }
    const vault = grid.edges.flat().find((e) => e.type === 'vault')!;
    expect(vault.climberOnly).toBe(true);
    const ladder = grid.edges.flat().find((e) => e.type === 'ladder')!;
    expect(ladder.climberOnly).toBe(false);
  });

  it('builds a ladder from H cells to the adjacent lajes', () => {
    const fromH = grid.edges[at(9, 2)].filter((e) => e.type === 'ladder').map((e) => grid.nodes[e.to]);
    expect(fromH.some((n) => n.x === 9 && n.y === 3)).toBe(true);
  });
});

describe('line of sight & cover', () => {
  // A low wall in front of the target: covered from the street, exposed from a laje.
  const mini: MapDef = {
    id: 'mini', name: 'mini',
    rows: ['..P..', '..w..', '.....', '.....', '.....', '.....', '.....', '.....', '..3..'],
    bands: [[0, 8, 0]],
    atkDeployMaxY: 1, defDeployMinY: 7, defExits: [[0, 8]], atkSpawn: [[0, 0]], defSpawn: [[4, 8]],
  };
  const g = buildGrid(mini);
  const n = (x: number, y: number) => g.nodeOfCell[y * g.w + x];
  const los = (a: number, b: number) => g.los[a * g.nodes.length + b];

  it('a low wall gives partial cover against fire from the same level', () => {
    expect(los(n(2, 1), n(2, 8))).toBe(1);
  });

  it('plunging fire from a laje ignores the low wall', () => {
    expect(g.nodes[n(2, 0)].level).toBe(3);
    expect(los(n(2, 0), n(2, 8))).toBe(2);
  });

  it('the hill blocks sight between the asfalto and the top', () => {
    expect(grid.los[at(1, 0) * N + at(4, 18)]).toBe(0);
    expect(grid.los[at(6, 0) * N + at(6, 7)]).toBe(2); // up the Escadão: next flight visible
    expect(grid.los[at(6, 0) * N + at(6, 9)]).toBe(0); // ...the landing behind its lip is not
  });

  it('bakes the full table fast enough for phones', () => {
    const t0 = performance.now();
    buildGrid(UMA_LAJE);
    expect(performance.now() - t0).toBeLessThan(500);
    expect(grid.los.length).toBe(N * N);
  });
});

function run(seed: number, atk = ATK_TEMPLATES[0], def = DEF_TEMPLATES[1]) {
  const b = new Battle({ grid, kits: KITS, atk: aiAttackPlan(grid, atk), def: defensePlan(grid, def), seed });
  const events: BattleEvent[] = [];
  while (!b.result) {
    b.step();
    events.push(...b.drainEvents());
  }
  return { b, events };
}

describe('battle', () => {
  it('is deterministic: same seed, same world, tick by tick', () => {
    const a = new Battle({ grid, kits: KITS, atk: aiAttackPlan(grid), def: defensePlan(grid, 'lajesAltas'), seed: 42 });
    const b = new Battle({ grid, kits: KITS, atk: aiAttackPlan(grid), def: defensePlan(grid, 'lajesAltas'), seed: 42 });
    for (let i = 0; i < 1800; i++) {
      a.step();
      b.step();
      if (i % 300 === 0) expect(a.hash()).toBe(b.hash());
    }
    expect(a.runToEnd()).toEqual(b.runToEnd());
  });

  it('different seeds play out differently', () => {
    const hashes = new Set([1, 2, 3, 4].map((s) => run(s).b.hash()));
    expect(hashes.size).toBeGreaterThan(1);
  });

  it('always ends by the timer plus overtime', () => {
    for (const atk of ATK_TEMPLATES) {
      for (const def of DEF_TEMPLATES) {
        const { b } = run(7, atk, def);
        expect(b.result!.seconds).toBeLessThanOrEqual(105.1);
      }
    }
  });

  it('gives each side base rojões plus one per Olheiro squad', () => {
    const b = new Battle({ grid, kits: KITS, atk: aiAttackPlan(grid), def: defensePlan(grid, 'lajesAltas'), seed: 1 });
    expect(b.rojoes.atk).toBe(BASE_ROJOES + 1);
    expect(b.rojoes.def).toBe(BASE_ROJOES + 1);
  });

  it('a downed hero is either dragged out or bleeds out within 20 s', () => {
    let checked = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const { events, b } = run(seed);
      for (const e of events) {
        if (e.t !== 'heroDown') continue;
        const after = events.find(
          (x) => (x.t === 'heroSaved' || x.t === 'heroDead') && 'soldier' in x && x.soldier === e.soldier && x.tick > e.tick,
        );
        if (after) {
          expect(after.tick - e.tick).toBeLessThanOrEqual(20 * 30);
          checked++;
        } else {
          expect(['downed', 'dead', 'evacuated']).toContain(b.soldiers[e.soldier].status);
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('runs the offline toolkit: scheduled rojões and Gatilhos fire', () => {
    const { events } = run(3);
    expect(events.some((e) => e.t === 'call' && e.side === 'atk')).toBe(true);
    expect(events.some((e) => e.t === 'trigger')).toBe(true);
  });

  it('a live Momento "Tiro Certeiro" makes the next shot land', () => {
    const b = new Battle({
      grid, kits: KITS, atk: aiAttackPlan(grid), def: defensePlan(grid, 'fechaEntrada'), seed: 5, live: { atk: true },
    });
    const mira = b.soldiers.find((s) => s.hero?.id === 'mira')!;
    let fired = false;
    for (let i = 0; i < 2400 && !b.result && !fired; i++) {
      if (!mira.momentoUsed && b.spotted.atk.some((v) => v === 1)) b.issue('atk', { type: 'momento', heroId: 'mira' });
      b.step();
      for (const e of b.drainEvents()) {
        if (e.t === 'shot' && e.from === mira.id && e.momento) {
          expect(e.hit).toBe(true);
          fired = true;
        }
      }
    }
    expect(mira.momentoUsed).toBe(true);
  });

  it('tallies what each soldier did, in step with the events', () => {
    for (const seed of [3, 11, 29]) {
      const { b, events } = run(seed);
      const st = b.result!.stats;
      expect(st).toBe(b.stats);
      expect(st).toHaveLength(b.soldiers.length);
      const sum = (f: (x: (typeof st)[number]) => number) => st.reduce((a, x) => a + f(x), 0);
      const shots = events.filter((e) => e.t === 'shot') as Array<Extract<BattleEvent, { t: 'shot' }>>;
      expect(sum((x) => x.shots)).toBe(shots.length);
      expect(sum((x) => x.hits)).toBe(shots.filter((e) => e.hit).length);
      expect(sum((x) => x.hitsTaken)).toBe(shots.filter((e) => e.hit).length);
      expect(sum((x) => x.closeCalls)).toBe(shots.filter((e) => !e.hit).length);
      expect(sum((x) => x.plateHits)).toBeLessThanOrEqual(sum((x) => x.hitsTaken));
      expect(sum((x) => (x.downed ? 1 : 0))).toBe(events.filter((e) => e.t === 'heroDown').length);
      expect(sum((x) => x.rescues)).toBe(events.filter((e) => e.t === 'heroSaved').length);
      expect(sum((x) => x.momentos)).toBe(events.filter((e) => e.t === 'momento').length);
      for (const s of b.soldiers) {
        expect(st[s.id].fled).toBe(s.status === 'fled');
        if (st[s.id].shots > 0) expect(st[s.id].firstShotTick).toBeGreaterThanOrEqual(0);
      }
      expect(b.soldiers.some((s) => s.side === 'atk' && st[s.id].cells > 3)).toBe(true);
      expect(JSON.stringify(run(seed).b.stats)).toBe(JSON.stringify(st));
    }
  });

  it('a live side ignores its schedule (the person calls it)', () => {
    const b = new Battle({ grid, kits: KITS, atk: aiAttackPlan(grid), def: defensePlan(grid, 'lajesAltas'), seed: 9, live: { atk: true } });
    const events: BattleEvent[] = [];
    while (!b.result) { b.step(); events.push(...b.drainEvents()); }
    expect(events.some((e) => e.t === 'call' && e.side === 'atk')).toBe(false);
  });
});

describe('architecture', () => {
  it('sim and content never import three.js or touch the DOM', () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((f) => {
        const p = join(dir, f);
        return statSync(p).isDirectory() ? walk(p) : [p];
      });
    for (const file of [...walk('src/sim'), ...walk('src/content')]) {
      const src = readFileSync(file, 'utf8');
      expect(src, file).not.toMatch(/from ['"]three/);
      expect(src, file).not.toMatch(/\b(window|document)\./);
      expect(src, file).not.toMatch(/Math\.random/);
    }
  });
});
