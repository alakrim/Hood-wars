/**
 * E1 · Every morro the game knows, by id, so a save names its graph and every engine call finds it again.
 * Pure data lookup.
 */

import { COMPLEXO_LADEIRA_TORTA } from './complexo';
import { MORRO_LADEIRA_TORTA } from './morro';
import type { GraphSetup, MorroGraph, MorroState } from './types';

export const MORRO_GRAPHS: Readonly<Record<string, MorroGraph>> = {
  [MORRO_LADEIRA_TORTA.id]: MORRO_LADEIRA_TORTA,
  [COMPLEXO_LADEIRA_TORTA.id]: COMPLEXO_LADEIRA_TORTA,
};

/** The graph a new campaign starts on. */
export const DEFAULT_CAMPAIGN_GRAPH = COMPLEXO_LADEIRA_TORTA;

/** The graph a match is played on (legacy saves, and graphs nobody registered, fall back to Ladeira Torta). */
export function graphOf(state: Pick<MorroState, 'graphId'>): MorroGraph {
  return MORRO_GRAPHS[state.graphId] ?? MORRO_LADEIRA_TORTA;
}

/** A graph's setup; a bare graph (tests) gets its starting owners with M1's purse and nobody in the streets. */
export function setupOf(graph: MorroGraph): GraphSetup {
  if (graph.setup) return graph.setup;
  const ids = [...new Set(graph.sectors.map((s) => s.startOwner).filter((f): f is NonNullable<typeof f> => f !== null))];
  return {
    factions: ids.map((id) => ({ id, cash: 140, manpower: 8, squads: [] })),
    donoTarget: 7,
    maxTurns: 24,
  };
}
