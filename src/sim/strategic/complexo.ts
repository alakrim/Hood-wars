/**
 * E2 · The big morro: *Complexo da Ladeira Torta*, 33 sectors over seven tiers, five crews (design bible §5.1, §8).
 *
 * You start as nobody: the Bonde da Ladeira holds the Largo da Boca and the Beco do Sapo and has four squads. The
 * Turma do Areal is a crew your size next door. Above, the Bonde Novo wants everything. On the high morro the Velha
 * Guarda holds the Caixa d'Água, the Praça do Samba and the Topo. Along the avenue the Firma, the milícia, owns the
 * Posto, the gas and the Associação. Eleven sectors belong to nobody yet.
 *
 * Fictional names only. Pure static data.
 */

import type { GraphSetup, LinkDef, MorroGraph, SectorDef, SectorKind } from './types';
import type { SectorArchetype } from '../mapgen';

const YIELD: Record<SectorKind, { cash: number; mp: number; heat: number }> = {
  entrada: { cash: 35, mp: 1, heat: 2 },
  boca: { cash: 85, mp: 2, heat: 5 },
  feira: { cash: 55, mp: 1, heat: 1 },
  quadra: { cash: 45, mp: 3, heat: 2 },
  instituicao: { cash: 45, mp: 3, heat: 0 },
  residencial: { cash: 30, mp: 3, heat: 1 },
  valao: { cash: 30, mp: 1, heat: 1 },
  mirante: { cash: 25, mp: 1, heat: 1 },
  topo: { cash: 40, mp: 1, heat: 2 },
};

const ARCH: Record<SectorKind, SectorArchetype> = {
  entrada: 'entrada',
  boca: 'boca',
  feira: 'feira',
  quadra: 'quadra',
  instituicao: 'feira',
  residencial: 'residencial',
  valao: 'valao',
  mirante: 'topo',
  topo: 'topo',
};

let seed = 200;
function sector(
  id: string,
  name: string,
  kind: SectorKind,
  tier: number,
  x: number,
  y: number,
  startOwner: SectorDef['startOwner'],
  extra: Partial<SectorDef> = {},
): SectorDef {
  const y0 = YIELD[kind];
  return {
    id,
    name,
    kind,
    archetype: ARCH[kind],
    tier,
    pos: [x, y],
    yieldCash: y0.cash,
    yieldManpower: y0.mp,
    baseHeat: y0.heat,
    seed: ++seed,
    startOwner,
    ...extra,
  };
}

export const COMPLEXO_SECTORS: readonly SectorDef[] = [
  // Tier 0 · the avenue on the asfalto (Entradas: fighting here doubles Heat; Carregamentos come in here)
  sector('ent-areal', 'Entrada do Areal', 'entrada', 0, -10.2, 0.2, 'areal'),
  sector('ponto-final', 'Ponto Final', 'entrada', 0, -5.4, 0.0, null),
  sector('ent-curva', 'Entrada da Curva', 'entrada', 0, -0.4, 0.1, null),
  sector('posto', 'Posto da Avenida', 'entrada', 0, 4.8, 0.0, 'firma'),
  sector('ent-linha', 'Entrada da Linha', 'entrada', 0, 10.0, 0.3, 'firma'),

  // Tier 1 · a Baixa
  sector('areal', 'Largo do Areal', 'boca', 1, -10.8, 2.7, 'areal', { bocaPrincipal: 'areal' }),
  sector('boca-sul', 'Largo da Boca', 'boca', 1, -6.6, 2.4, 'bonde', { mapId: 'uma-laje', bocaPrincipal: 'bonde' }),
  sector('feira', 'Feira do Meio', 'feira', 1, -2.4, 2.3, null),
  sector('kombis', 'Ponto das Kombis', 'feira', 1, 2.0, 2.4, null),
  sector('boca-curva', 'Largo da Curva', 'boca', 1, 6.4, 2.5, 'firma', { bocaPrincipal: 'firma' }),
  sector('gas', 'Depósito do Gás', 'feira', 1, 10.6, 2.8, 'firma'),

  // Tier 2 · o Meio
  sector('rua-areal', 'Rua do Areal', 'residencial', 2, -11.4, 5.3, 'areal'),
  sector('beco-sapo', 'Beco do Sapo', 'residencial', 2, -8.2, 4.9, 'bonde'),
  sector('quadra', 'Quadra do Baile', 'quadra', 2, -4.4, 4.9, null, { mapId: 'quadra' }),
  sector('valao', 'Escadaria do Valão', 'valao', 2, -0.4, 4.7, null, { mapId: 'valao' }),
  sector('assoc', 'Largo da Associação', 'instituicao', 2, 3.6, 4.9, 'firma'),
  sector('vila-operaria', 'Vila Operária', 'residencial', 2, 7.8, 5.0, 'firma'),

  // Tier 3 · a Alta
  sector('pipa', 'Lajes do Beco da Pipa', 'residencial', 3, -10.0, 7.6, null),
  sector('cruzeiro', 'Largo do Cruzeiro', 'instituicao', 3, -6.0, 7.4, 'novo'),
  sector('sabao', 'Ladeira do Sabão', 'residencial', 3, -2.0, 7.2, null),
  sector('escadao', 'Escadão de Cima', 'residencial', 3, 2.2, 7.3, null),
  sector('campinho', 'Campinho', 'quadra', 3, 6.2, 7.4, null),
  sector('vila-nova', 'Vila Nova', 'residencial', 3, 10.2, 7.6, 'firma'),

  // Tier 4 · o Alto
  sector('jaqueira', 'Largo da Jaqueira', 'boca', 4, -8.2, 9.9, 'novo', { bocaPrincipal: 'novo' }),
  sector('beco-gato', 'Beco do Gato', 'residencial', 4, -4.2, 9.7, 'novo'),
  sector('mirante', "Caixa d'Água", 'mirante', 4, 0.0, 9.8, 'velha'),
  sector('bica', 'Rua da Bica', 'residencial', 4, 4.2, 9.7, 'velha'),
  sector('pedreira', 'Pedreira', 'residencial', 4, 8.4, 10.0, null),

  // Tier 5 · o Cume
  sector('lajes-jaqueira', 'Lajes da Jaqueira', 'residencial', 5, -6.0, 12.3, 'novo'),
  sector('boca-cume', 'Boca do Cume', 'boca', 5, -2.0, 12.4, 'velha', { bocaPrincipal: 'velha' }),
  sector('samba', 'Praça do Samba', 'quadra', 5, 2.2, 12.3, 'velha'),
  sector('lajes-cume', 'Lajes do Cume', 'residencial', 5, 6.2, 12.4, 'velha'),

  // Tier 6 · the summit: global vision and the Dono do Morro crown
  sector('topo', 'Topo da Antena', 'topo', 6, 0.0, 14.8, 'velha'),
];

const L = (a: string, b: string, kind: LinkDef['kind'], cap: number, hidden = false): LinkDef => ({
  id: `l-${a}-${b}`,
  a,
  b,
  kind,
  cap,
  ...(hidden ? { hidden } : {}),
});

export const COMPLEXO_LINKS: readonly LinkDef[] = [
  // The avenue along the asfalto
  L('ent-areal', 'ponto-final', 'acesso', 4),
  L('ponto-final', 'ent-curva', 'acesso', 4),
  L('ent-curva', 'posto', 'acesso', 4),
  L('posto', 'ent-linha', 'acesso', 4),
  // Up from the avenue
  L('ent-areal', 'areal', 'acesso', 6),
  L('ponto-final', 'boca-sul', 'acesso', 6),
  L('ponto-final', 'feira', 'acesso', 6),
  L('ent-curva', 'feira', 'acesso', 6),
  L('ent-curva', 'kombis', 'acesso', 6),
  L('posto', 'kombis', 'acesso', 4),
  L('posto', 'boca-curva', 'acesso', 6),
  L('ent-linha', 'boca-curva', 'acesso', 4),
  L('ent-linha', 'gas', 'acesso', 6),
  // Across a Baixa
  L('areal', 'boca-sul', 'beco', 3),
  L('boca-sul', 'feira', 'acesso', 4),
  L('feira', 'kombis', 'acesso', 4),
  L('kombis', 'boca-curva', 'acesso', 4),
  L('boca-curva', 'gas', 'beco', 3),
  // Into o Meio
  L('areal', 'rua-areal', 'beco', 3),
  L('boca-sul', 'beco-sapo', 'beco', 3),
  L('boca-sul', 'quadra', 'beco', 3),
  L('feira', 'valao', 'beco', 3),
  L('kombis', 'assoc', 'beco', 3),
  L('boca-curva', 'vila-operaria', 'beco', 3),
  L('gas', 'vila-operaria', 'beco', 3),
  // Across o Meio
  L('rua-areal', 'beco-sapo', 'laje', 2),
  L('beco-sapo', 'quadra', 'beco', 2),
  L('quadra', 'valao', 'pinguela', 2),
  L('valao', 'assoc', 'pinguela', 2),
  L('assoc', 'vila-operaria', 'beco', 3),
  // Into a Alta
  L('rua-areal', 'pipa', 'trilha', 2, true),
  L('beco-sapo', 'pipa', 'beco', 3),
  L('quadra', 'cruzeiro', 'beco', 3),
  L('valao', 'sabao', 'beco', 3),
  L('assoc', 'escadao', 'beco', 3),
  L('vila-operaria', 'campinho', 'beco', 3),
  L('vila-operaria', 'vila-nova', 'beco', 3),
  // Across a Alta
  L('pipa', 'cruzeiro', 'laje', 2),
  L('cruzeiro', 'sabao', 'beco', 3),
  L('sabao', 'escadao', 'laje', 2),
  L('escadao', 'campinho', 'beco', 3),
  L('campinho', 'vila-nova', 'beco', 3),
  // Into o Alto
  L('pipa', 'jaqueira', 'beco', 3),
  L('cruzeiro', 'beco-gato', 'beco', 3),
  L('sabao', 'mirante', 'beco', 3),
  L('escadao', 'mirante', 'laje', 2),
  L('escadao', 'bica', 'beco', 3),
  L('campinho', 'bica', 'beco', 2),
  L('vila-nova', 'pedreira', 'beco', 3),
  // Across o Alto
  L('jaqueira', 'beco-gato', 'beco', 3),
  L('beco-gato', 'mirante', 'laje', 2),
  L('mirante', 'bica', 'beco', 3),
  L('bica', 'pedreira', 'beco', 3),
  // Into o Cume
  L('jaqueira', 'lajes-jaqueira', 'beco', 3),
  L('beco-gato', 'lajes-jaqueira', 'laje', 2),
  L('beco-gato', 'boca-cume', 'beco', 3),
  L('mirante', 'boca-cume', 'beco', 3),
  L('mirante', 'samba', 'beco', 3),
  L('bica', 'samba', 'beco', 3),
  L('bica', 'lajes-cume', 'beco', 3),
  L('pedreira', 'lajes-cume', 'trilha', 2, true),
  // Across o Cume
  L('lajes-jaqueira', 'boca-cume', 'beco', 2),
  L('boca-cume', 'samba', 'acesso', 4),
  L('samba', 'lajes-cume', 'beco', 3),
  // The summit
  L('boca-cume', 'topo', 'beco', 3),
  L('samba', 'topo', 'beco', 3),
  L('lajes-jaqueira', 'topo', 'trilha', 2, true),
  L('lajes-cume', 'topo', 'trilha', 2, true),
];

export const COMPLEXO_SETUP: GraphSetup = {
  factions: [
    {
      id: 'bonde',
      cash: 120,
      manpower: 6,
      squads: [
        ['boca-sul', 'contencao', 0],
        ['boca-sul', 'barricadeiro'],
        ['beco-sapo', 'cria', 1],
        ['beco-sapo', 'olheiro'],
      ],
    },
    {
      id: 'areal',
      cash: 110,
      manpower: 6,
      personality: 'oportunista',
      squads: [
        ['areal', 'contencao'],
        ['areal', 'olheiro'],
        ['ent-areal', 'cria'],
        ['rua-areal', 'cria'],
      ],
    },
    {
      id: 'novo',
      cash: 150,
      manpower: 8,
      personality: 'expansionista',
      squads: [
        ['jaqueira', 'contencao'],
        ['jaqueira', 'cria'],
        ['beco-gato', 'cria'],
        ['lajes-jaqueira', 'olheiro'],
        ['cruzeiro', 'contencao'],
        ['cruzeiro', 'cria'],
      ],
    },
    {
      id: 'velha',
      cash: 170,
      manpower: 8,
      respeito: 60,
      personality: 'territorial',
      squads: [
        ['boca-cume', 'contencao'],
        ['boca-cume', 'barricadeiro'],
        ['topo', 'contencao'],
        ['mirante', 'olheiro'],
        ['mirante', 'contencao'],
        ['samba', 'cria'],
        ['bica', 'contencao'],
        ['lajes-cume', 'cria'],
      ],
    },
    {
      id: 'firma',
      cash: 220,
      manpower: 6,
      personality: 'milicia',
      squads: [
        ['boca-curva', 'contencao', 0],
        ['boca-curva', 'barricadeiro'],
        ['posto', 'cria'],
        ['ent-linha', 'contencao'],
        ['gas', 'contencao'],
        ['assoc', 'cria', 1],
        ['assoc', 'olheiro'],
        ['vila-operaria', 'contencao'],
        ['vila-nova', 'cria'],
      ],
    },
  ],
  donoTarget: 15,
  maxTurns: 60,
  baques: { base: 2, perSectors: 6, max: 4 },
};

export const COMPLEXO_LADEIRA_TORTA: MorroGraph = {
  id: 'complexo',
  name: 'Complexo da Ladeira Torta',
  sectors: COMPLEXO_SECTORS,
  links: COMPLEXO_LINKS,
  setup: COMPLEXO_SETUP,
};
