import { K, type Grid } from '../sim/grid';
import { isValidBarricadeCell } from '../sim/mapgen';
import type { Dir8, HeroDef, KitId, Plan, Posture, SquadPlan, Trigger } from '../sim/types';
import { HEROES } from './heroes';

export type DefTemplateId = 'fechaEntrada' | 'lajesAltas' | 'defesaElastica';
export const DEF_TEMPLATES: DefTemplateId[] = ['fechaEntrada', 'lajesAltas', 'defesaElastica'];

const N: Dir8 = 0;
const NE: Dir8 = 1;
const SE: Dir8 = 3;
const S: Dir8 = 4;
const SW: Dir8 = 5;
const NW: Dir8 = 7;

function at(g: Grid, x: number, y: number): number {
  const n = g.nodeOfCell[y * g.w + x];
  if (n < 0) throw new Error(`plan(${g.def.id}): ${x},${y} is not standable`);
  return n;
}

function sq(
  g: Grid, id: string, kit: KitId, x: number, y: number, facing: Dir8, posture: Posture,
  extra: { trigger?: Trigger; heroes?: HeroDef[]; reserve?: boolean; barricade?: [number, number] } = {},
): SquadPlan {
  const bar = extra.barricade && isValidBarricadeCell(g, extra.barricade[0], extra.barricade[1])
    ? extra.barricade[1] * g.w + extra.barricade[0]
    : undefined;
  return {
    id, kit, anchor: at(g, x, y), facing, posture, trigger: extra.trigger, heroes: extra.heroes,
    reserve: extra.reserve, barricadeCell: bar,
  };
}

/** Pick the best unused standable node from a candidate pool, scoring deterministically. */
function pickNode(pool: number[], used: Set<number>, score: (nodeIdx: number) => number): number {
  let best = -1;
  let bestScore = -1e9;
  for (const n of pool) {
    if (used.has(n)) continue;
    const sc = score(n);
    if (sc > bestScore) {
      bestScore = sc;
      best = n;
    }
  }
  if (best < 0) best = pool[0];
  used.add(best);
  return best;
}

/** Find a valid open barricade cell near an anchor (south-facing preferred). */
function pickBarricade(g: Grid, anchor: number): number | undefined {
  const nd = g.nodes[anchor];
  const candidates: Array<[number, number]> = [
    [nd.x, nd.y - 1], [nd.x - 1, nd.y - 1], [nd.x + 1, nd.y - 1],
    [nd.x - 1, nd.y], [nd.x + 1, nd.y], [nd.x, nd.y - 2],
  ];
  for (const [x, y] of candidates) {
    if (isValidBarricadeCell(g, x, y)) return y * g.w + x;
  }
  return undefined;
}

// ------------------------------------------------------------------ Uma Laje (M0 baseline — keep exact)

function defenseUmaLaje(g: Grid, id: DefTemplateId): Plan {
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

// ------------------------------------------------------------------ Quadra do Baile

function defenseQuadra(g: Grid, id: DefTemplateId): Plan {
  switch (id) {
    case 'fechaEntrada':
      return {
        side: 'def',
        squads: [
          sq(g, 'd-barr', 'barricadeiro', 6, 16, S, 'segurar', {
            heroes: [HEROES.muralha], barricade: [3, 16], trigger: { cond: 'sup70', action: 'momento' },
          }),
          sq(g, 'd-cont1', 'contencao', 4, 14, SE, 'segurar', { heroes: [HEROES.tubarao] }),
          sq(g, 'd-cont2', 'contencao', 11, 15, SW, 'segurar'),
          sq(g, 'd-cria', 'cria', 3, 14, S, 'emboscar', { trigger: { cond: 'enemyClose', action: 'flanquear' } }),
          sq(g, 'd-olh', 'olheiro', 11, 18, S, 'segurar'),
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
          sq(g, 'd-cont2', 'contencao', 11, 15, SW, 'segurar'),
          sq(g, 'd-olh', 'olheiro', 2, 11, SE, 'segurar'),
          sq(g, 'd-barr', 'barricadeiro', 6, 16, S, 'segurar', {
            heroes: [HEROES.muralha], barricade: [3, 16], trigger: { cond: 'sup70', action: 'momento' },
          }),
          sq(g, 'd-cria', 'cria', 10, 16, S, 'emboscar'),
        ],
        schedule: [{ at: 40, do: 'segura' }],
      };
    case 'defesaElastica':
      return {
        side: 'def',
        squads: [
          sq(g, 'd-cria', 'cria', 7, 14, S, 'segurar', { trigger: { cond: 'losses50', action: 'recuar' } }),
          sq(g, 'd-cont1', 'contencao', 2, 16, SE, 'segurar', { heroes: [HEROES.tubarao] }),
          sq(g, 'd-cont2', 'contencao', 11, 16, SW, 'segurar', { trigger: { cond: 'sup70', action: 'recuar' } }),
          sq(g, 'd-barr', 'barricadeiro', 7, 16, S, 'segurar', {
            heroes: [HEROES.muralha], barricade: [10, 16], trigger: { cond: 'enemyClose', action: 'momento' },
          }),
          sq(g, 'd-olh', 'olheiro', 11, 18, S, 'segurar'),
        ],
        schedule: [{ at: 45, do: 'segura' }],
      };
  }
}

// ------------------------------------------------------------------ Escadaria do Valão

function defenseValao(g: Grid, id: DefTemplateId): Plan {
  switch (id) {
    case 'fechaEntrada':
      return {
        side: 'def',
        squads: [
          sq(g, 'd-barr', 'barricadeiro', 6, 11, S, 'segurar', {
            heroes: [HEROES.muralha], barricade: [6, 10], trigger: { cond: 'sup70', action: 'momento' },
          }),
          sq(g, 'd-cont1', 'contencao', 5, 10, SE, 'segurar', { heroes: [HEROES.tubarao] }),
          sq(g, 'd-cont2', 'contencao', 8, 10, SW, 'segurar'),
          sq(g, 'd-cria', 'cria', 3, 11, S, 'emboscar', { trigger: { cond: 'enemyClose', action: 'flanquear' } }),
          sq(g, 'd-olh', 'olheiro', 11, 18, S, 'segurar'),
          sq(g, 'd-res', 'cria', 4, 18, S, 'avancar', { reserve: true }),
        ],
        schedule: [{ when: 'firstContact', do: 'segura' }, { when: 'pontoContested', do: 'reforco' }],
      };
    case 'lajesAltas':
      return {
        side: 'def',
        squads: [
          sq(g, 'd-cont1', 'contencao', 2, 13, SE, 'segurar', {
            heroes: [HEROES.tubarao], trigger: { cond: 'enemyClose', action: 'momento' },
          }),
          sq(g, 'd-cont2', 'contencao', 10, 11, SW, 'segurar'),
          sq(g, 'd-olh', 'olheiro', 5, 10, S, 'segurar'),
          sq(g, 'd-barr', 'barricadeiro', 6, 16, S, 'segurar', {
            heroes: [HEROES.muralha], barricade: [3, 16], trigger: { cond: 'sup70', action: 'momento' },
          }),
          sq(g, 'd-cria', 'cria', 10, 14, S, 'emboscar'),
        ],
        schedule: [{ at: 40, do: 'segura' }],
      };
    case 'defesaElastica':
      return {
        side: 'def',
        squads: [
          sq(g, 'd-cria', 'cria', 6, 14, S, 'segurar', { trigger: { cond: 'losses50', action: 'recuar' } }),
          sq(g, 'd-cont1', 'contencao', 2, 16, SE, 'segurar', { heroes: [HEROES.tubarao] }),
          sq(g, 'd-cont2', 'contencao', 11, 16, SW, 'segurar', { trigger: { cond: 'sup70', action: 'recuar' } }),
          sq(g, 'd-barr', 'barricadeiro', 7, 16, S, 'segurar', {
            heroes: [HEROES.muralha], barricade: [10, 16], trigger: { cond: 'enemyClose', action: 'momento' },
          }),
          sq(g, 'd-olh', 'olheiro', 11, 18, S, 'segurar'),
          sq(g, 'd-res', 'cria', 4, 18, S, 'avancar', { reserve: true }),
        ],
        schedule: [{ when: 'pontoContested', do: 'reforco' }, { at: 40, do: 'segura' }],
      };
  }
}

// ------------------------------------------------------------------ Generic procedural fallback (for any mapgen sector)

function autoDefensePlan(g: Grid, id: DefTemplateId): Plan {
  const used = new Set<number>();
  const def = g.defDeploy;
  const cx = g.w / 2;
  const ground = def.filter((n) => g.kind[g.nodes[n].cell] === K.OPEN);
  const roofs = def.filter((n) => g.kind[g.nodes[n].cell] === K.BUILDING || g.kind[g.nodes[n].cell] === K.TANK);
  const highPool = roofs.length >= 3 ? roofs : def;
  const groundPool = ground.length >= 2 ? ground : def;

  const midY = id === 'fechaEntrada' ? g.def.defDeployMinY + 2 : g.def.defDeployMinY + 4;
  const barrN = pickNode(groundPool, used, (n) => {
    const nd = g.nodes[n];
    return -Math.abs(nd.y - midY) * 2 - Math.abs(nd.x - cx);
  });
  const c1 = pickNode(highPool, used, (n) => {
    const nd = g.nodes[n];
    return nd.level * 3 - Math.abs(nd.x - 3) * 1.5 - Math.abs(nd.y - (g.def.defDeployMinY + 2));
  });
  const c2 = pickNode(highPool, used, (n) => {
    const nd = g.nodes[n];
    return nd.level * 3 - Math.abs(nd.x - (g.w - 4)) * 1.5 - Math.abs(nd.y - (g.def.defDeployMinY + 2));
  });
  const criaN = pickNode(def, used, (n) => {
    const nd = g.nodes[n];
    return -Math.abs(nd.y - (g.def.defDeployMinY + 2)) - (g.lit[n] ? 3 : 0);
  });
  const olhN = pickNode(highPool, used, (n) => g.nodes[n].level * 4 + g.nodes[n].y);
  const resN = g.defSpawn[0];

  const squads: SquadPlan[] = [
    {
      id: 'd-barr', kit: 'barricadeiro', anchor: barrN, facing: S, posture: 'segurar',
      heroes: [HEROES.muralha], barricadeCell: pickBarricade(g, barrN),
      trigger: { cond: id === 'defesaElastica' ? 'enemyClose' : 'sup70', action: 'momento' },
    },
    {
      id: 'd-cont1', kit: 'contencao', anchor: c1, facing: SE, posture: 'segurar',
      heroes: [HEROES.tubarao], trigger: id === 'lajesAltas' ? { cond: 'enemyClose', action: 'momento' } : undefined,
    },
    {
      id: 'd-cont2', kit: 'contencao', anchor: c2, facing: SW, posture: 'segurar',
      trigger: id === 'defesaElastica' ? { cond: 'sup70', action: 'recuar' } : undefined,
    },
    {
      id: 'd-cria', kit: 'cria', anchor: criaN, facing: S,
      posture: id === 'defesaElastica' ? 'segurar' : 'emboscar',
      trigger: id === 'defesaElastica' ? { cond: 'losses50', action: 'recuar' } : { cond: 'enemyClose', action: 'flanquear' },
    },
    { id: 'd-olh', kit: 'olheiro', anchor: olhN, facing: S, posture: 'segurar' },
  ];
  if (id === 'fechaEntrada') {
    squads.push({ id: 'd-res', kit: 'cria', anchor: resN, facing: S, posture: 'avancar', reserve: true });
  }
  return {
    side: 'def',
    squads,
    schedule: id === 'fechaEntrada'
      ? [{ when: 'firstContact', do: 'segura' }, { when: 'pontoContested', do: 'reforco' }]
      : [{ at: id === 'lajesAltas' ? 40 : 45, do: 'segura' }],
  };
}

/** The defender's offline Planos de Defesa (design bible §5.4). The AI runs them exactly as written. */
export function defensePlan(g: Grid, id: DefTemplateId): Plan {
  if (g.def.id === 'uma-laje') return defenseUmaLaje(g, id);
  if (g.def.id === 'quadra') return defenseQuadra(g, id);
  if (g.def.id === 'valao') return defenseValao(g, id);
  return autoDefensePlan(g, id);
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

function attackUmaLaje(g: Grid, id: AtkTemplateId): Plan {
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

function attackQuadra(g: Grid, id: AtkTemplateId): Plan {
  const reserve = sq(g, 'a-cria3', 'cria', 9, 0, N, 'avancar', { reserve: true });
  switch (id) {
    case 'escadaria':
      return {
        side: 'atk',
        squads: [
          sq(g, 'a-olh', 'olheiro', 11, 4, N, 'segurar'),
          sq(g, 'a-cont1', 'contencao', 2, 4, NE, 'segurar', { heroes: [HEROES.mira], trigger: { cond: 't30', action: 'avancar' } }),
          sq(g, 'a-cont2', 'contencao', 11, 4, NW, 'segurar', { trigger: { cond: 'signal', action: 'avancar' } }),
          sq(g, 'a-barr', 'barricadeiro', 6, 4, N, 'avancar'),
          sq(g, 'a-cria1', 'cria', 3, 4, N, 'flanquear', { heroes: [HEROES.gato], trigger: { cond: 'enemyClose', action: 'momento' } }),
          sq(g, 'a-cria2', 'cria', 10, 4, N, 'segurar', { trigger: { cond: 'signal', action: 'flanquear' } }),
          reserve,
        ],
        schedule: [{ at: 4, do: 'sinal' }, { at: 15, do: 'reforco' }, { at: 28, do: 'avanca' }],
      };
    case 'becos':
      return {
        side: 'atk',
        squads: [
          sq(g, 'a-olh', 'olheiro', 2, 4, N, 'segurar'),
          sq(g, 'a-cont1', 'contencao', 10, 3, N, 'avancar', { heroes: [HEROES.mira], trigger: { cond: 'sup70', action: 'segurar' } }),
          sq(g, 'a-cont2', 'contencao', 3, 3, N, 'avancar', { trigger: { cond: 'sup70', action: 'segurar' } }),
          sq(g, 'a-barr', 'barricadeiro', 3, 2, N, 'avancar'),
          sq(g, 'a-cria1', 'cria', 3, 4, N, 'flanquear', { heroes: [HEROES.gato], trigger: { cond: 'enemyClose', action: 'momento' } }),
          sq(g, 'a-cria2', 'cria', 10, 4, N, 'flanquear'),
          reserve,
        ],
        // B6a: the Reforço comes later (was 14 s): becos had been winning 54%.
        schedule: [{ at: 24, do: 'reforco' }, { at: 26, do: 'segura' }, { at: 38, do: 'avanca' }],
      };
    case 'lajes':
      return {
        side: 'atk',
        squads: [
          sq(g, 'a-olh', 'olheiro', 12, 4, NW, 'segurar'),
          sq(g, 'a-cont1', 'contencao', 1, 4, NE, 'segurar', { heroes: [HEROES.mira], trigger: { cond: 't30', action: 'avancar' } }),
          sq(g, 'a-cont2', 'contencao', 11, 4, NW, 'segurar', { trigger: { cond: 't30', action: 'avancar' } }),
          sq(g, 'a-barr', 'barricadeiro', 6, 3, N, 'avancar'),
          sq(g, 'a-cria1', 'cria', 4, 4, N, 'flanquear', { heroes: [HEROES.gato], trigger: { cond: 'sup70', action: 'momento' } }),
          sq(g, 'a-cria2', 'cria', 9, 4, N, 'flanquear'),
          reserve,
        ],
        // B6a: the Reforço comes earlier (was 10 s): lajes had been winning under 30%.
        schedule: [{ at: 6, do: 'reforco' }, { at: 32, do: 'avanca' }],
      };
  }
}

function attackValao(g: Grid, id: AtkTemplateId): Plan {
  const reserve = sq(g, 'a-cria3', 'cria', 9, 0, N, 'avancar', { reserve: true });
  switch (id) {
    case 'escadaria':
      return {
        side: 'atk',
        squads: [
          sq(g, 'a-olh', 'olheiro', 1, 4, N, 'segurar'),
          sq(g, 'a-cont1', 'contencao', 2, 4, NE, 'segurar', { heroes: [HEROES.mira], trigger: { cond: 'signal', action: 'avancar' } }),
          // B6a: a second wave at 30 s (it had been winning 62-77% outside the noite).
          sq(g, 'a-cont2', 'contencao', 11, 4, NW, 'segurar', { trigger: { cond: 't30', action: 'avancar' } }),
          sq(g, 'a-barr', 'barricadeiro', 6, 4, N, 'avancar'),
          sq(g, 'a-cria1', 'cria', 3, 4, N, 'flanquear', { heroes: [HEROES.gato], trigger: { cond: 'enemyClose', action: 'momento' } }),
          sq(g, 'a-cria2', 'cria', 10, 4, N, 'segurar', { trigger: { cond: 't30', action: 'flanquear' } }),
          reserve,
        ],
        schedule: [{ at: 8, do: 'sinal' }, { at: 14, do: 'reforco' }, { at: 28, do: 'avanca' }],
      };
    case 'becos':
      return {
        side: 'atk',
        squads: [
          sq(g, 'a-olh', 'olheiro', 1, 4, N, 'segurar'),
          sq(g, 'a-cont1', 'contencao', 10, 3, N, 'avancar', { heroes: [HEROES.mira] }),
          // B6a: the second Contenção waits for 30 s (becos had been winning 63% at manhã).
          sq(g, 'a-cont2', 'contencao', 3, 3, N, 'segurar', { trigger: { cond: 't30', action: 'avancar' } }),
          sq(g, 'a-barr', 'barricadeiro', 3, 2, N, 'avancar'),
          sq(g, 'a-cria1', 'cria', 3, 4, N, 'flanquear', { heroes: [HEROES.gato], trigger: { cond: 'enemyClose', action: 'momento' } }),
          sq(g, 'a-cria2', 'cria', 10, 4, N, 'flanquear'),
          reserve,
        ],
        schedule: [{ at: 10, do: 'reforco' }, { at: 25, do: 'avanca' }, { at: 40, do: 'avanca' }],
      };
    case 'lajes':
      return {
        side: 'atk',
        squads: [
          sq(g, 'a-olh', 'olheiro', 12, 4, NW, 'segurar'),
          sq(g, 'a-cont1', 'contencao', 2, 4, NE, 'segurar', { heroes: [HEROES.mira], trigger: { cond: 'signal', action: 'avancar' } }),
          sq(g, 'a-cont2', 'contencao', 11, 4, NW, 'avancar'),
          sq(g, 'a-barr', 'barricadeiro', 6, 3, N, 'avancar'),
          sq(g, 'a-cria1', 'cria', 4, 4, N, 'flanquear', { heroes: [HEROES.gato], trigger: { cond: 'sup70', action: 'momento' } }),
          sq(g, 'a-cria2', 'cria', 9, 4, N, 'flanquear'),
          reserve,
        ],
        // B6a: the Reforço comes later (was 14 s): lajes had been winning 57% at noite.
        schedule: [{ at: 8, do: 'sinal' }, { at: 18, do: 'reforco' }, { at: 30, do: 'avanca' }],
      };
  }
}

function autoAttackPlan(g: Grid, id: AtkTemplateId): Plan {
  const used = new Set<number>();
  const atk = g.atkDeploy;
  const cx = g.w / 2;
  const topY = g.def.atkDeployMaxY;
  const roofs = atk.filter((n) => g.kind[g.nodes[n].cell] === K.BUILDING);
  const ground = atk.filter((n) => g.kind[g.nodes[n].cell] === K.OPEN || g.kind[g.nodes[n].cell] === K.STAIRS);
  const highPool = roofs.length >= 2 ? roofs : atk;
  const groundPool = ground.length >= 4 ? ground : atk;

  const olhN = pickNode(highPool, used, (n) => g.nodes[n].level * 3 + g.nodes[n].y);
  const c1 = pickNode(id === 'becos' ? groundPool : highPool, used, (n) => g.nodes[n].y * 2 - Math.abs(g.nodes[n].x - 3));
  const c2 = pickNode(id === 'lajes' ? highPool : groundPool, used, (n) => g.nodes[n].y * 2 - Math.abs(g.nodes[n].x - (g.w - 4)));
  const barrN = pickNode(groundPool, used, (n) => g.nodes[n].y - Math.abs(g.nodes[n].x - (id === 'becos' ? 3 : cx)));
  const cr1 = pickNode(atk, used, (n) => -Math.abs(g.nodes[n].y - topY) * 2 - Math.abs(g.nodes[n].x - 3));
  const cr2 = pickNode(atk, used, (n) => -Math.abs(g.nodes[n].y - topY) * 2 - Math.abs(g.nodes[n].x - (g.w - 4)));
  const resN = g.atkSpawn[0];

  return {
    side: 'atk',
    squads: [
      { id: 'a-olh', kit: 'olheiro', anchor: olhN, facing: N, posture: 'segurar' },
      {
        id: 'a-cont1', kit: 'contencao', anchor: c1, facing: N,
        posture: id === 'becos' ? 'avancar' : 'segurar',
        heroes: [HEROES.mira],
        trigger: id === 'becos' ? { cond: 'sup70', action: 'segurar' } : { cond: 't30', action: 'avancar' },
      },
      {
        id: 'a-cont2', kit: 'contencao', anchor: c2, facing: N,
        posture: id === 'becos' ? 'avancar' : 'segurar',
        trigger: id === 'escadaria' ? { cond: 'signal', action: 'avancar' } : { cond: 't30', action: 'avancar' },
      },
      {
        id: 'a-barr', kit: 'barricadeiro', anchor: barrN, facing: N,
        posture: id === 'escadaria' ? 'segurar' : 'avancar',
        trigger: id === 'escadaria' ? { cond: 'signal', action: 'avancar' } : undefined,
      },
      {
        id: 'a-cria1', kit: 'cria', anchor: cr1, facing: N,
        posture: id === 'escadaria' ? 'segurar' : 'flanquear',
        heroes: [HEROES.gato],
        trigger: id === 'escadaria' ? { cond: 'signal', action: 'flanquear' } : { cond: 'enemyClose', action: 'momento' },
      },
      {
        id: 'a-cria2', kit: 'cria', anchor: cr2, facing: N,
        posture: id === 'escadaria' ? 'segurar' : 'flanquear',
        trigger: id === 'escadaria' ? { cond: 'signal', action: 'flanquear' } : undefined,
      },
      { id: 'a-cria3', kit: 'cria', anchor: resN, facing: N, posture: 'avancar', reserve: true },
    ],
    schedule: id === 'escadaria'
      ? [{ at: 6, do: 'sinal' }, { at: 18, do: 'reforco' }, { at: 32, do: 'avanca' }]
      : [{ at: 12, do: 'reforco' }, { at: 32, do: 'avanca' }],
  };
}

/** The AI's attacks (used when you defend, and by the balance harness). */
export function aiAttackPlan(g: Grid, id: AtkTemplateId = 'escadaria'): Plan {
  if (g.def.id === 'uma-laje') return attackUmaLaje(g, id);
  if (g.def.id === 'quadra') return attackQuadra(g, id);
  if (g.def.id === 'valao') return attackValao(g, id);
  return autoAttackPlan(g, id);
}
