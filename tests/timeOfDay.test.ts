import { describe, expect, it } from 'vitest';
import { Battle, buildGrid, isTimeOfDay, TIME_OF_DAY_ORDER, TOD_RULES, type TimeOfDay } from '../src/sim/index';
import { KITS } from '../src/content/kits';
import { UMA_LAJE } from '../src/content/maps/umaLaje';
import { aiAttackPlan, defensePlan } from '../src/content/plans';
import { NOITE } from '../src/render/lighting';
import { presetFor, TOD_PRESETS } from '../src/render/timeOfDay';

describe('time of day', () => {
  const grid = buildGrid(UMA_LAJE);
  const atk = aiAttackPlan(grid, 'becos');
  const def = defensePlan(grid, 'defesaElastica');

  it('keeps noite bit-for-bit identical to the default BattleOptions (M0 baseline)', () => {
    const a = new Battle({ grid, kits: KITS, atk, def, seed: 17 });
    const b = new Battle({ grid, kits: KITS, atk, def, seed: 17, tod: 'noite' });
    a.runToEnd();
    b.runToEnd();
    expect(a.tod).toBe('noite');
    expect(b.tod).toBe('noite');
    expect(a.hash()).toBe(b.hash());
  });

  it('is deterministic across all four times of day and distinguishes daylight from madrugada', () => {
    const hashes = new Map<TimeOfDay, number>();
    for (const tod of TIME_OF_DAY_ORDER) {
      const a = new Battle({ grid, kits: KITS, atk, def, seed: 42, tod });
      const b = new Battle({ grid, kits: KITS, atk, def, seed: 42, tod });
      a.runToEnd();
      b.runToEnd();
      expect(a.hash()).toBe(b.hash());
      hashes.set(tod, a.hash());
    }
    expect(hashes.get('tarde')).not.toBe(hashes.get('madrugada'));
    expect(isTimeOfDay('tarde')).toBe(true);
    expect(isTimeOfDay('meio-dia')).toBe(false);
  });

  it('lets soldiers spot farther in unlit alleys during tarde than madrugada', () => {
    // Open flat strip: one unlit viewer at (2, 1) facing N toward an unlit enemy 8 cells away at (2, 9).
    // Contencao base vision = 9 cells: tarde (1.02 -> 9.18) spots at 8 cells; madrugada (0.62 -> 5.58) does not.
    const strip = buildGrid({
      id: 'tod-strip',
      name: 'TOD Strip',
      rows: [
        '.....',
        '..P..',
        '.....',
        '.....',
        '.....',
        '.....',
        '.....',
        '.....',
        '.....',
        '.....',
        '.....',
      ],
      bands: [[0, 10, 0]],
      atkDeployMaxY: 2,
      defDeployMinY: 8,
      defExits: [[2, 10]],
      atkSpawn: [[2, 0]],
      defSpawn: [[2, 10]],
    });
    const south = strip.nodes.findIndex((n) => n.x === 2 && n.y === 1);
    const north = strip.nodes.findIndex((n) => n.x === 2 && n.y === 9);
    expect(strip.lit[south]).toBe(0);
    expect(strip.lit[north]).toBe(0);

    const makePlan = (side: 'atk' | 'def', anchor: number, facing: 0 | 4) => ({
      side,
      squads: [{ id: side, kit: 'contencao' as const, anchor, facing, posture: 'segurar' as const }],
    });
    const tarde = new Battle({ grid: strip, kits: KITS, atk: makePlan('atk', south, 0), def: makePlan('def', north, 4), seed: 1, tod: 'tarde' });
    const madr = new Battle({ grid: strip, kits: KITS, atk: makePlan('atk', south, 0), def: makePlan('def', north, 4), seed: 1, tod: 'madrugada' });

    const defSoldiersTarde = tarde.soldiers.filter((s) => s.side === 'def');
    const defSoldiersMadr = madr.soldiers.filter((s) => s.side === 'def');
    expect(defSoldiersTarde.some((s) => tarde.spotted.atk[s.id] === 1)).toBe(true);
    expect(defSoldiersMadr.some((s) => madr.spotted.atk[s.id] === 1)).toBe(false);
    expect(TOD_RULES.tarde.darkMult).toBeGreaterThan(TOD_RULES.manha.darkMult);
    expect(TOD_RULES.manha.darkMult).toBeGreaterThan(TOD_RULES.noite.darkMult);
    expect(TOD_RULES.noite.darkMult).toBeGreaterThan(TOD_RULES.madrugada.darkMult);
    expect(TOD_RULES.madrugada.soundJitter).toBeLessThan(TOD_RULES.noite.soundJitter);
  });

  it('provides four distinct LightPresets where lamps and lit windows follow the time of day', () => {
    expect(presetFor('noite')).toBe(NOITE);
    expect(Object.keys(TOD_PRESETS).sort()).toEqual([...TIME_OF_DAY_ORDER].sort());

    const tarde = presetFor('tarde');
    const noite = presetFor('noite');
    const madrugada = presetFor('madrugada');
    const manha = presetFor('manha');

    // Streetlamps are off in daytime/dawn and on at night/madrugada.
    expect(tarde.lampsOn).toBe(false);
    expect(manha.lampsOn).toBe(false);
    expect(noite.lampsOn).toBe(true);
    expect(madrugada.lampsOn).toBe(true);

    // Lit windows are bright at night, dim in madrugada/dawn, and nearly off in harsh afternoon daylight.
    expect(noite.windowsLit).toBe(1);
    expect(madrugada.windowsLit).toBeLessThan(noite.windowsLit);
    expect(tarde.windowsLit).toBeLessThan(madrugada.windowsLit);
    expect(manha.windowsLit).toBeLessThan(noite.windowsLit);

    // Sky disc matches sun vs moon.
    expect(tarde.disc).toBe('sun');
    expect(manha.disc).toBe('sun');
    expect(noite.disc).toBe('moon');
    expect(madrugada.disc).toBe('moon');
  });
});
