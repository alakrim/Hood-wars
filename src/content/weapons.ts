/**
 * Weapon catalog and fictional Carioca legendary nicknames for Arsenal com História (design bible §5.6).
 * Pure TypeScript data: no DOM, no three.js, fictional names only.
 */

import type { KitId } from '../sim/types';

export interface WeaponModelDef {
  id: string;
  /** Fictional grounded model name (no real-world brand trademarks). */
  labelPt: string;
  labelEn: string;
  /** Kits that can field this weapon class. */
  kits: readonly KitId[];
  /** Base black-market price before global Atenção multiplier. */
  basePrice: number;
  /** Extra Heat added when fired in a battle. */
  heatBonus: number;
  /** Morale bonus to its squad once Lendária. */
  legendMorale: number;
  /** Serial prefix (e.g. 'FZ76'). */
  serialPrefix: string;
}

export const WEAPON_MODELS: Readonly<Record<string, WeaponModelDef>> = {
  'fuzil-762': {
    id: 'fuzil-762',
    labelPt: 'Fuzil 762 Dobrável',
    labelEn: 'Folding 7.62 Rifle',
    kits: ['contencao'],
    basePrice: 85,
    heatBonus: 4,
    legendMorale: 6,
    serialPrefix: 'FZ76',
  },
  'carabina-556': {
    id: 'carabina-556',
    labelPt: 'Carabina 556 Curta',
    labelEn: 'Short 5.56 Carbine',
    kits: ['contencao', 'barricadeiro'],
    basePrice: 75,
    heatBonus: 3,
    legendMorale: 5,
    serialPrefix: 'CB55',
  },
  'sub-9': {
    id: 'sub-9',
    labelPt: 'Sub 9mm de Beco',
    labelEn: 'Alley 9mm SMG',
    kits: ['cria', 'barricadeiro'],
    basePrice: 50,
    heatBonus: 1,
    legendMorale: 4,
    serialPrefix: 'SB09',
  },
  'luneta-308': {
    id: 'luneta-308',
    labelPt: 'Fuzil de Luneta',
    labelEn: 'Scoped Roof Rifle',
    kits: ['contencao'],
    basePrice: 110,
    heatBonus: 5,
    legendMorale: 7,
    serialPrefix: 'LN30',
  },
  'ponto-50': {
    id: 'ponto-50',
    labelPt: 'Ponto 50 de Laje',
    labelEn: 'Rooftop .50 Heavy',
    kits: ['contencao'],
    basePrice: 210,
    heatBonus: 18,
    legendMorale: 10,
    serialPrefix: 'P50L',
  },
};

export const WEAPON_MODEL_ORDER: readonly string[] = [
  'fuzil-762',
  'carabina-556',
  'sub-9',
  'luneta-308',
  'ponto-50',
];

/**
 * Fictional Carioca street nicknames earned by rifles that survive decisive fights (design bible §5.6).
 * Kept in Portuguese in both locales (proper nicknames).
 */
export const LEGENDARY_NICKNAMES: readonly string[] = [
  'O Pregador',
  'Sete Vidas',
  'Menina Rosa',
  'Bico Fino',
  'Dona Encrenca',
  'Corta-Luz',
  'Trovoada',
  'Sem Conversa',
  'Papo Reto',
  'Relíquia',
  'Velha Guarda',
  'Fogo Baixo',
  'Madrinha',
  'Cantadeira',
];
