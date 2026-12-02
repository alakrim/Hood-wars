import { generateSectorMap } from '../../sim/mapgen';

/**
 * "Quadra do Baile": wide central paved court ringed by 2–3 story lajes and twin caixas d'água,
 * stepping up via bleachers to the Palco / Ponto (design bible §5.1).
 */
export const QUADRA = generateSectorMap({
  seed: 101,
  archetype: 'quadra',
  id: 'quadra',
  name: 'Quadra do Baile',
});
