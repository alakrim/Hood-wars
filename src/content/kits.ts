import type { KitDef, KitId } from '../sim/types';

/**
 * M0 kits. A squad's role IS its kit (design bible §7.1).
 * Ranges in cells (3 m). Tuned with `npm run sim:batch`.
 */
export const KITS: Record<KitId, KitDef> = {
  cria: {
    id: 'cria', squadSize: 4, hp: 100, range: 6, rof: 2.2, dmg: 10, acc: 0.42, sup: 2.2,
    vision: 8, omni: false, speed: 2.4, climber: true, movingAcc: 0.9, pointBlankAcc: 1.15,
    shieldFront: 1, haltsToFire: false, rojaoBonus: 0,
  },
  contencao: {
    id: 'contencao', squadSize: 4, hp: 100, range: 12, rof: 1.1, dmg: 22, acc: 0.5, sup: 5.5,
    vision: 9, omni: false, speed: 1.6, climber: false, movingAcc: 0.35, pointBlankAcc: 0.5,
    shieldFront: 1, haltsToFire: true, rojaoBonus: 0,
  },
  barricadeiro: {
    id: 'barricadeiro', squadSize: 4, hp: 130, range: 4, rof: 0.8, dmg: 34, acc: 0.6, sup: 4,
    vision: 7, omni: false, speed: 1.3, climber: false, movingAcc: 0.8, pointBlankAcc: 1.2,
    shieldFront: 0.45, haltsToFire: false, rojaoBonus: 0,
  },
  olheiro: {
    id: 'olheiro', squadSize: 2, hp: 80, range: 0, rof: 0, dmg: 0, acc: 0, sup: 0,
    vision: 16, omni: true, speed: 2.0, climber: false, movingAcc: 1, pointBlankAcc: 1,
    shieldFront: 1, haltsToFire: false, rojaoBonus: 1,
  },
};

export const KIT_ORDER: KitId[] = ['cria', 'contencao', 'barricadeiro', 'olheiro'];
