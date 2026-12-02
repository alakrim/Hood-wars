import type { MapDef } from '../../sim/grid';
import { UMA_LAJE } from './umaLaje';
import { QUADRA } from './quadra';
import { VALAO } from './valao';

export type MapId = 'uma-laje' | 'quadra' | 'valao';

export const MAPS: Record<MapId, MapDef> = {
  'uma-laje': UMA_LAJE,
  quadra: QUADRA,
  valao: VALAO,
};

export const MAP_ORDER: MapId[] = ['uma-laje', 'quadra', 'valao'];

export function getMap(id: string | null | undefined): MapDef {
  if (id && id in MAPS) return MAPS[id as MapId];
  return UMA_LAJE;
}

export { UMA_LAJE, QUADRA, VALAO };
