import type { Grid } from '../sim/grid';
import type { Dir8, HeroDef, KitId, Plan, Posture, SquadPlan, Trigger } from '../sim/types';
import { HEROES } from './heroes';

export type DefTemplateId = 'fechaEntrada' | 'lajesAltas' | 'defesaElastica';
export const DEF_TEMPLATES: DefTemplateId[] = ['fechaEntrada', 'lajesAltas', 'defesaElastica'];

const N: Dir8 = 0;
const S: Dir8 = 4;
const SE: Dir8 = 3;
const SW: Dir8 = 5;

function at(g: Grid, x: number, y: number): number {
  const n = g.nodeOfCell[y * g.w + x];
  if (n < 0) throw new Error(`plan: ${x},${y} is not standable`);
  return n;
}

function sq(
  g: Grid, id: string, kit: KitId, x: number, y: number, facing: Dir8, posture: Posture,
  extra: { trigger?: Trigger; heroes?: HeroDef[]; reserve?: boolean; barricade?: [number, number] } = {},
): SquadPlan {
  return {
    id, kit, anchor: at(g, x, y), facing, posture, trigger: extra.trigger, heroes: extra.heroes,
    reserve: extra.reserve, barricadeCell: extra.barricade ? extra.barricade[1] * g.w + extra.barricade[0] : undefined,
  };
}

/** The defender's offline Planos de Defesa (design bible §5.4). The AI runs them exactly as written. */
export function defensePlan(g: Grid, id: DefTemplateId): Plan {
  switch (id) {
    case 'fechaEntrada':
      return {
        side: 'def',
        squads: [
          sq(g, 'd-barr', 'barricadeiro', 6, 13, S, 'segurar', {
            heroes: [HEROES.muralha], barricade: [6, 12], trigger: { cond: 'sup70', action: 'momento' },
          }),
          sq(g, 'd-cont1', 'contencao', 4, 14, SE, 'segurar', { heroes: [HEROES.tubarao] }),
          sq(g, 'd-cont2', 'contencao', 9, 13, SW, 'segurar'),
          sq(g, 'd-cria', 'cria', 3, 14, S, 'emboscar', { trigger: { cond: 'enemyClose', action: 'flanquear' } }),
          sq(g, 'd-olh', 'olheiro', 10, 17, S, 'segurar'),
          sq(g, 'd-res', 'cria', 4, 18, S, 'avancar', { reserve: true }),
        ],
        schedule: [{ when: 'firstContact', do: 'segura' }, { when: 'pontoContested', do: 'reforco' }],
      };
    case 'lajesAltas':
      return {
        side: 'def',
        squads: [
          sq(g, 'd-cont1', 'contencao', 2, 12, SE, 'segurar', {
            heroes: [HEROES.tubarao], trigger: { cond: 'enemyClose', action: 'momento' },
          }),
          sq(g, 'd-cont2', 'contencao', 9, 13, S, 'segurar'),
          sq(g, 'd-olh', 'olheiro', 9, 12, S, 'segurar'),
          sq(g, 'd-barr', 'barricadeiro', 6, 16, S, 'segurar', {
            heroes: [HEROES.muralha], barricade: [3, 16], trigger: { cond: 'sup70', action: 'momento' },
          }),
          sq(g, 'd-cria', 'cria', 10, 15, S, 'emboscar'),
        ],
        schedule: [{ at: 40, do: 'segura' }],
      };
    case 'defesaElastica':
      return {
        side: 'def',
        squads: [
          sq(g, 'd-cria', 'cria', 6, 13, S, 'segurar', { trigger: { cond: 'losses50', action: 'recuar' } }),
          sq(g, 'd-cont1', 'contencao', 7, 14, S, 'segurar', { heroes: [HEROES.tubarao] }),
          sq(g, 'd-cont2', 'contencao', 11, 13, S, 'segurar', { trigger: { cond: 'sup70', action: 'recuar' } }),
          sq(g, 'd-barr', 'barricadeiro', 7, 16, S, 'segurar', {
            heroes: [HEROES.muralha], barricade: [3, 16], trigger: { cond: 'enemyClose', action: 'momento' },
          }),
          sq(g, 'd-olh', 'olheiro', 10, 17, S, 'segurar'),
        ],
        schedule: [{ at: 45, do: 'segura' }],
      };
  }
}

/** Attacker roster the player deploys (anchors chosen in the deploy UI). */
export interface RosterEntry {
  id: string;
  kit: KitId;
  posture: Posture;
  heroes: HeroDef[];
  trigger?: Trigger;
}

export const ATTACK_ROSTER: RosterEntry[] = [
  { id: 'a-cria1', kit: 'cria', posture: 'flanquear', heroes: [HEROES.gato] },
  { id: 'a-cont1', kit: 'contencao', posture: 'segurar', heroes: [HEROES.mira], trigger: { cond: 't30', action: 'avancar' } },
  { id: 'a-cont2', kit: 'contencao', posture: 'avancar', heroes: [] },
  { id: 'a-barr', kit: 'barricadeiro', posture: 'avancar', heroes: [] },
  { id: 'a-cria2', kit: 'cria', posture: 'flanquear', heroes: [] },
  { id: 'a-olh', kit: 'olheiro', posture: 'segurar', heroes: [] },
  { id: 'a-cria3', kit: 'cria', posture: 'avancar', heroes: [] },
];

export type AtkTemplateId = 'escadaria' | 'becos' | 'lajes';
export const ATK_TEMPLATES: AtkTemplateId[] = ['escadaria', 'becos', 'lajes'];

/** The AI's attacks (used when you defend, and by the balance harness). */
export function aiAttackPlan(g: Grid, id: AtkTemplateId = 'escadaria'): Plan {
  const reserve = sq(g, 'a-cria3', 'cria', 9, 0, N, 'avancar', { reserve: true });
  switch (id) {
    case 'escadaria':
      return {
        side: 'atk',
        squads: [
          sq(g, 'a-olh', 'olheiro', 9, 3, N, 'segurar'),
          sq(g, 'a-cont1', 'contencao', 8, 4, N, 'segurar', { heroes: [HEROES.mira] }),
          sq(g, 'a-cont2', 'contencao', 5, 4, N, 'segurar', { trigger: { cond: 'signal', action: 'avancar' } }),
          sq(g, 'a-barr', 'barricadeiro', 6, 4, N, 'segurar', { trigger: { cond: 'signal', action: 'avancar' } }),
          sq(g, 'a-cria1', 'cria', 2, 4, N, 'segurar', { heroes: [HEROES.gato], trigger: { cond: 'signal', action: 'flanquear' } }),
          sq(g, 'a-cria2', 'cria', 11, 4, N, 'segurar', { trigger: { cond: 'signal', action: 'flanquear' } }),
          reserve,
        ],
        schedule: [{ at: 6, do: 'sinal' }, { at: 20, do: 'reforco' }, { at: 35, do: 'avanca' }],
      };
    case 'becos':
      return {
        side: 'atk',
        squads: [
          sq(g, 'a-olh', 'olheiro', 3, 4, N, 'segurar'),
          sq(g, 'a-cont1', 'contencao', 11, 3, N, 'avancar', { heroes: [HEROES.mira], trigger: { cond: 'sup70', action: 'segurar' } }),
          sq(g, 'a-cont2', 'contencao', 2, 3, N, 'avancar', { trigger: { cond: 'sup70', action: 'segurar' } }),
          sq(g, 'a-barr', 'barricadeiro', 2, 2, N, 'avancar'),
          sq(g, 'a-cria1', 'cria', 2, 4, N, 'flanquear', { heroes: [HEROES.gato], trigger: { cond: 'enemyClose', action: 'momento' } }),
          sq(g, 'a-cria2', 'cria', 11, 4, N, 'flanquear'),
          reserve,
        ],
        schedule: [{ at: 15, do: 'reforco' }, { at: 25, do: 'segura' }, { at: 40, do: 'avanca' }],
      };
    case 'lajes':
      return {
        side: 'atk',
        squads: [
          sq(g, 'a-olh', 'olheiro', 10, 4, N, 'segurar'),
          sq(g, 'a-cont1', 'contencao', 3, 4, N, 'segurar', { heroes: [HEROES.mira] }),
          sq(g, 'a-cont2', 'contencao', 8, 4, N, 'segurar'),
          sq(g, 'a-barr', 'barricadeiro', 6, 3, N, 'avancar'),
          sq(g, 'a-cria1', 'cria', 4, 4, N, 'flanquear', { heroes: [HEROES.gato], trigger: { cond: 'sup70', action: 'momento' } }),
          sq(g, 'a-cria2', 'cria', 9, 4, N, 'flanquear'),
          reserve,
        ],
        schedule: [{ at: 10, do: 'reforco' }, { at: 35, do: 'avanca' }],
      };
  }
}
