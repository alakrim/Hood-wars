import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  Battle, buildGrid, findPath, generateSectorMap, SECTOR_ARCHETYPES, validateMap,
} from '../src/sim/index';
import { KITS } from '../src/content/kits';
import { MAP_ORDER, MAPS, QUADRA, VALAO } from '../src/content/maps/index';
import { aiAttackPlan, ATK_TEMPLATES, defensePlan, DEF_TEMPLATES } from '../src/content/plans';

describe('mapgen & new blocks (Quadra + Valão)', () => {
  it('validates Quadra and Valão: zero stranded non-Cria nodes, Ponto reachable from every spawn', () => {
    for (const def of [QUADRA, VALAO]) {
      const t0 = performance.now();
      const g = buildGrid(def);
      expect(performance.now() - t0, def.id).toBeLessThan(500);
      const v = validateMap(g);
      expect(v.errors, `${def.id}: ${v.errors.join('; ')}`).toEqual([]);
      expect(v.strandedNodes, def.id).toHaveLength(0);
      expect(v.unreachableSpawns, def.id).toHaveLength(0);
      expect(v.ok, def.id).toBe(true);

      // Every kit reaches the Ponto from every attacker spawn.
      for (const spawn of g.atkSpawn) {
        for (const kit of Object.values(KITS)) {
          const p = findPath(g, spawn, g.pontoNodes[0], (_f, e) => (e.climberOnly && !kit.climber ? Infinity : 1));
          expect(p, `${def.id} ${kit.id} from spawn ${spawn}`).not.toBeNull();
        }
      }
    }
  });

  it('Valão features a sunken level-0 canal between elevated banks', () => {
    const g = buildGrid(VALAO);
    const bandAt = (y: number) => g.band[y * g.w + 6];
    expect(bandAt(4)).toBe(1);
    expect(bandAt(7)).toBe(0); // sunken Valão channel
    expect(bandAt(10)).toBe(1);
    expect(bandAt(16)).toBe(3);
  });

  it('generates valid, non-stranded dioramas across every archetype and seed', () => {
    for (const archetype of SECTOR_ARCHETYPES) {
      for (const seed of [1, 7, 42]) {
        const def = generateSectorMap({ seed, archetype, puxadinho: seed === 42 ? 1 : 0 });
        const g = buildGrid(def);
        const v = validateMap(g);
        expect(v.ok, `${archetype}#${seed}: ${v.errors.join('; ')}`).toBe(true);
        expect(v.strandedNodes, `${archetype}#${seed}`).toHaveLength(0);
        expect(v.unreachableSpawns, `${archetype}#${seed}`).toHaveLength(0);
      }
    }
  });

  it('supports scars and uphill attackEdge (Trilha da Mata) without breaking invariants', () => {
    const def = generateSectorMap({
      seed: 19,
      archetype: 'residencial',
      attackEdge: 'uphill',
      scars: [6 * 14 + 5, 10 * 14 + 6, 14 * 14 + 4],
    });
    const g = buildGrid(def);
    expect(validateMap(g).ok).toBe(true);
    // Uphill attack spawns sit near the top of the hill.
    expect(g.nodes[g.atkSpawn[0]].y).toBeGreaterThanOrEqual(15);
  });

  it('is deterministic: same seed + options produce identical MapDefs', () => {
    const a = generateSectorMap({ seed: 77, archetype: 'quadra', puxadinho: 1 });
    const b = generateSectorMap({ seed: 77, archetype: 'quadra', puxadinho: 1 });
    const c = generateSectorMap({ seed: 78, archetype: 'quadra', puxadinho: 1 });
    expect(a).toEqual(b);
    expect(a.rows).not.toEqual(c.rows);
  });

  it('runs all AI attack and defense plans cleanly on every registered map', () => {
    for (const id of MAP_ORDER) {
      const g = buildGrid(MAPS[id]);
      for (const atk of ATK_TEMPLATES) {
        for (const def of DEF_TEMPLATES) {
          const b = new Battle({ grid: g, kits: KITS, atk: aiAttackPlan(g, atk), def: defensePlan(g, def), seed: 3 });
          const r = b.runToEnd();
          expect(r.seconds, `${id} ${atk} vs ${def}`).toBeLessThanOrEqual(105.1);
        }
      }
    }
  });

  it('fallback procedural AI plans work on arbitrary generated sector maps', () => {
    for (const archetype of ['residencial', 'entrada', 'feira', 'topo'] as const) {
      const g = buildGrid(generateSectorMap({ seed: 11, archetype }));
      const b = new Battle({
        grid: g, kits: KITS,
        atk: aiAttackPlan(g, 'escadaria'),
        def: defensePlan(g, 'lajesAltas'),
        seed: 5,
      });
      const r = b.runToEnd();
      expect(r.seconds, archetype).toBeLessThanOrEqual(105.1);
    }
  });

  it('mapgen obeys cross-engine determinism rules (no trig)', () => {
    const src = readFileSync('src/sim/mapgen.ts', 'utf8');
    expect(src).not.toMatch(/Math\.(sin|cos|tan|atan2|exp|pow)\b/);
  });
});
