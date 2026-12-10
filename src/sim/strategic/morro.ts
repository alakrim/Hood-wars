/**
 * The 12-sector M1 morro graph: Morro da Ladeira Torta (design bible §5.1–§5.2, §15).
 * Fictional Carioca names only. Pure static data + graph validator.
 */

import type { GraphSetup, LinkDef, MorroGraph, SectorDef } from './types';

export const MORRO_SECTORS: readonly SectorDef[] = [
  // Tier 0: Pé do Morro (Asfalto edge — fighting here doubles Heat)
  {
    id: 'entrada-sul',
    name: 'Entrada do Ponto Final',
    kind: 'entrada',
    archetype: 'entrada',
    tier: 0,
    pos: [-4.4, 0.0],
    yieldCash: 35,
    yieldManpower: 1,
    baseHeat: 2,
    seed: 101,
    startOwner: 'bonde',
  },
  {
    id: 'entrada-leste',
    name: 'Entrada da Curva',
    kind: 'entrada',
    archetype: 'entrada',
    tier: 0,
    pos: [4.4, 0.0],
    yieldCash: 35,
    yieldManpower: 1,
    baseHeat: 2,
    seed: 102,
    startOwner: 'firma',
  },

  // Tier 1: Baixa (Bocas Principais + central Feira)
  {
    id: 'boca-sul',
    name: 'Largo da Boca',
    kind: 'boca',
    archetype: 'boca',
    mapId: 'uma-laje',
    tier: 1,
    pos: [-3.8, 2.2],
    yieldCash: 85,
    yieldManpower: 2,
    baseHeat: 5,
    seed: 103,
    startOwner: 'bonde',
    bocaPrincipal: 'bonde',
  },
  {
    id: 'feira',
    name: 'Feira do Meio',
    kind: 'feira',
    archetype: 'feira',
    tier: 1,
    pos: [0.0, 2.0],
    yieldCash: 55,
    yieldManpower: 1,
    baseHeat: 1,
    seed: 104,
    startOwner: null,
  },
  {
    id: 'boca-leste',
    name: 'Largo da Curva',
    kind: 'boca',
    archetype: 'boca',
    tier: 1,
    pos: [3.8, 2.2],
    yieldCash: 85,
    yieldManpower: 2,
    baseHeat: 5,
    seed: 105,
    startOwner: 'firma',
    bocaPrincipal: 'firma',
  },

  // Tier 2: Meio do Morro (Quadra, Valão, Associação)
  {
    id: 'quadra',
    name: 'Quadra do Baile',
    kind: 'quadra',
    archetype: 'quadra',
    mapId: 'quadra',
    tier: 2,
    pos: [-4.1, 4.4],
    yieldCash: 45,
    yieldManpower: 3,
    baseHeat: 2,
    seed: 106,
    startOwner: 'bonde',
  },
  {
    id: 'valao',
    name: 'Escadaria do Valão',
    kind: 'valao',
    archetype: 'valao',
    mapId: 'valao',
    tier: 2,
    pos: [0.0, 4.3],
    yieldCash: 30,
    yieldManpower: 1,
    baseHeat: 1,
    seed: 107,
    startOwner: null,
  },
  {
    id: 'associacao',
    name: 'Largo da Associação',
    kind: 'instituicao',
    archetype: 'feira',
    tier: 2,
    pos: [4.1, 4.4],
    yieldCash: 45,
    yieldManpower: 3,
    baseHeat: 0,
    seed: 108,
    startOwner: 'firma',
  },

  // Tier 3: Alta (Lajes + Caixa d'Água Mirante)
  {
    id: 'lajes-oeste',
    name: 'Lajes do Beco da Pipa',
    kind: 'residencial',
    archetype: 'residencial',
    tier: 3,
    pos: [-3.2, 6.6],
    yieldCash: 30,
    yieldManpower: 3,
    baseHeat: 1,
    seed: 109,
    startOwner: 'bonde',
  },
  {
    id: 'mirante',
    name: "Caixa d'Água",
    kind: 'mirante',
    archetype: 'topo',
    tier: 3,
    pos: [0.0, 6.7],
    yieldCash: 25,
    yieldManpower: 1,
    baseHeat: 1,
    seed: 110,
    startOwner: null,
  },
  {
    id: 'lajes-leste',
    name: 'Escadão de Cima',
    kind: 'residencial',
    archetype: 'residencial',
    tier: 3,
    pos: [3.2, 6.6],
    yieldCash: 30,
    yieldManpower: 3,
    baseHeat: 1,
    seed: 111,
    startOwner: 'firma',
  },

  // Tier 4: Cume (Topo da Antena — global vision + Dono do Morro crown)
  {
    id: 'topo',
    name: 'Topo da Antena',
    kind: 'topo',
    archetype: 'topo',
    tier: 4,
    pos: [0.0, 8.8],
    yieldCash: 40,
    yieldManpower: 1,
    baseHeat: 2,
    seed: 112,
    startOwner: null,
  },
];

export const MORRO_LINKS: readonly LinkDef[] = [
  // Paved acessos at the bottom
  { id: 'l-ent-s-boca-s', a: 'entrada-sul', b: 'boca-sul', kind: 'acesso', cap: 6 },
  { id: 'l-ent-s-feira', a: 'entrada-sul', b: 'feira', kind: 'acesso', cap: 6 },
  { id: 'l-ent-e-boca-e', a: 'entrada-leste', b: 'boca-leste', kind: 'acesso', cap: 6 },
  { id: 'l-ent-e-feira', a: 'entrada-leste', b: 'feira', kind: 'acesso', cap: 6 },
  { id: 'l-boca-s-feira', a: 'boca-sul', b: 'feira', kind: 'acesso', cap: 4 },
  { id: 'l-boca-e-feira', a: 'boca-leste', b: 'feira', kind: 'acesso', cap: 4 },

  // Becos & staircases climbing mid-hill
  { id: 'l-boca-s-quadra', a: 'boca-sul', b: 'quadra', kind: 'beco', cap: 3 },
  { id: 'l-boca-e-assoc', a: 'boca-leste', b: 'associacao', kind: 'beco', cap: 3 },
  { id: 'l-feira-valao', a: 'feira', b: 'valao', kind: 'beco', cap: 3 },

  // Pinguela footbridges across the Valão
  { id: 'l-quadra-valao', a: 'quadra', b: 'valao', kind: 'pinguela', cap: 2 },
  { id: 'l-assoc-valao', a: 'associacao', b: 'valao', kind: 'pinguela', cap: 2 },

  // Upper climbs
  { id: 'l-quadra-lajes-o', a: 'quadra', b: 'lajes-oeste', kind: 'beco', cap: 3 },
  { id: 'l-assoc-lajes-e', a: 'associacao', b: 'lajes-leste', kind: 'beco', cap: 3 },
  { id: 'l-valao-mirante', a: 'valao', b: 'mirante', kind: 'beco', cap: 3 },

  // Laje-a-laje rooftop links (Crias and Olheiros only)
  { id: 'l-lajes-o-mirante', a: 'lajes-oeste', b: 'mirante', kind: 'laje', cap: 2 },
  { id: 'l-lajes-e-mirante', a: 'lajes-leste', b: 'mirante', kind: 'laje', cap: 2 },

  // Approaches to the summit
  { id: 'l-mirante-topo', a: 'mirante', b: 'topo', kind: 'beco', cap: 3 },
  // Hidden Trilhas da Mata along the crest: uphill spawn edge!
  { id: 'l-trilha-o-topo', a: 'lajes-oeste', b: 'topo', kind: 'trilha', cap: 2, hidden: true },
  { id: 'l-trilha-e-topo', a: 'lajes-leste', b: 'topo', kind: 'trilha', cap: 2, hidden: true },
];

/** M1's symmetric two-way war: 6 squads each across their 4 starting sectors (spawn order is the old hardcoded one). */
export const MORRO_SETUP: GraphSetup = {
  factions: [
    {
      id: 'bonde',
      cash: 140,
      manpower: 8,
      squads: [
        ['boca-sul', 'contencao', 0],
        ['boca-sul', 'barricadeiro'],
        ['quadra', 'cria', 1],
        ['quadra', 'olheiro'],
        ['lajes-oeste', 'contencao'],
        ['entrada-sul', 'cria'],
      ],
    },
    {
      id: 'firma',
      cash: 140,
      manpower: 8,
      squads: [
        ['boca-leste', 'contencao', 0],
        ['boca-leste', 'barricadeiro'],
        ['associacao', 'cria', 1],
        ['associacao', 'olheiro'],
        ['lajes-leste', 'contencao'],
        ['entrada-leste', 'cria'],
      ],
    },
  ],
  donoTarget: 7,
  maxTurns: 24,
};

export const MORRO_LADEIRA_TORTA: MorroGraph = {
  id: 'ladeira-torta',
  name: 'Morro da Ladeira Torta',
  sectors: MORRO_SECTORS,
  links: MORRO_LINKS,
  setup: MORRO_SETUP,
};

/** The summit sector (Topo global vision, the Dono do Morro crown), if the graph has one. */
export function topoIdOf(graph: MorroGraph): string | null {
  return graph.sectors.find((s) => s.kind === 'topo')?.id ?? null;
}

export function sectorDefById(graph: MorroGraph, id: string): SectorDef {
  const s = graph.sectors.find((x) => x.id === id);
  if (!s) throw new Error(`unknown sector: ${id}`);
  return s;
}

export function linkDefById(graph: MorroGraph, id: string): LinkDef | undefined {
  return graph.links.find((x) => x.id === id);
}

export function linksOfSector(graph: MorroGraph, sectorId: string): LinkDef[] {
  return graph.links.filter((l) => l.a === sectorId || l.b === sectorId);
}

export function linkOtherEnd(link: LinkDef, fromSectorId: string): string | null {
  if (link.a === fromSectorId) return link.b;
  if (link.b === fromSectorId) return link.a;
  return null;
}

export function neighborsOf(graph: MorroGraph, sectorId: string): string[] {
  const out: string[] = [];
  for (const l of graph.links) {
    if (l.a === sectorId) out.push(l.b);
    else if (l.b === sectorId) out.push(l.a);
  }
  return out;
}

/** Validate a strategic morro graph: unique ids, valid endpoints, full connectivity, positive caps. */
export function validateMorroGraph(graph: MorroGraph): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const sectorIds = new Set<string>();
  for (const s of graph.sectors) {
    if (sectorIds.has(s.id)) errors.push(`duplicate sector id: ${s.id}`);
    sectorIds.add(s.id);
  }
  const linkIds = new Set<string>();
  for (const l of graph.links) {
    if (linkIds.has(l.id)) errors.push(`duplicate link id: ${l.id}`);
    linkIds.add(l.id);
    if (!sectorIds.has(l.a)) errors.push(`link ${l.id} missing endpoint ${l.a}`);
    if (!sectorIds.has(l.b)) errors.push(`link ${l.id} missing endpoint ${l.b}`);
    if (l.a === l.b) errors.push(`self-link ${l.id}`);
    if (l.cap < 1) errors.push(`link ${l.id} cap < 1`);
  }
  if (graph.sectors.length > 0) {
    const seen = new Set<string>([graph.sectors[0].id]);
    const q = [graph.sectors[0].id];
    while (q.length) {
      const cur = q.shift()!;
      for (const nb of neighborsOf(graph, cur)) {
        if (!seen.has(nb)) {
          seen.add(nb);
          q.push(nb);
        }
      }
    }
    for (const s of graph.sectors) {
      if (!seen.has(s.id)) errors.push(`disconnected sector: ${s.id}`);
    }
  }
  return { ok: errors.length === 0, errors };
}
