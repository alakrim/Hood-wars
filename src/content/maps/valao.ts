import { generateSectorMap } from '../../sim/mapgen';

/**
 * "Escadaria do Valão": a sunken level-0 drainage canal splitting the hillside, crossed by three
 * narrow pinguela stairways beneath terraced north-bank houses and a steep upper escadaria (design bible §5.1).
 */
export const VALAO = generateSectorMap({
  seed: 202,
  archetype: 'valao',
  id: 'valao',
  name: 'Escadaria do Valão',
});
