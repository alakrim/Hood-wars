import type { TimeOfDay } from '../sim/types';
import { NOITE, type LightPreset } from './lighting';

export { NOITE };

/**
 * Afternoon (15h): harsh Rio sun beating on exposed brick and blue water tanks, crisp shadows,
 * pale humid haze over the bay, streetlamps off and indoor windows dark against the daylight.
 * Uses AgX so the bright sky and sunlit lajes roll off without clipping.
 */
export const TARDE: LightPreset = {
  sunDir: [16, 26, 20],
  sunColor: '#fff4dc',
  sunIntensity: 3.1,
  hemiSky: '#98cbff',
  hemiGround: '#7a583f',
  hemiIntensity: 1.75,
  ambient: '#899bb3',
  ambientIntensity: 0.48,
  fogColor: '#bfd5e8',
  fogDensity: 0.0052,
  exposure: 1.18,
  toneMapping: 'agx',
  sky: { top: '#2466ad', horizon: '#8bc0e8', glow: '#e0d6be' },
  disc: 'sun',
  windowsLit: 0.12,
  lampsOn: false,
  bloom: 0.16,
};

/**
 * Madrugada (03h): deepest pre-dawn hush before an Operação. Weak cold moon, heavy dark-blue mist,
 * most windows asleep, sodium lamps carving lonely pools out of the becos.
 */
export const MADRUGADA: LightPreset = {
  sunDir: [-18, 16, 12],
  sunColor: '#7a92cc',
  sunIntensity: 0.82,
  hemiSky: '#31446e',
  hemiGround: '#1a120d',
  hemiIntensity: 1.08,
  ambient: '#21273b',
  ambientIntensity: 0.42,
  fogColor: '#05070e',
  fogDensity: 0.0175,
  exposure: 1.18,
  toneMapping: 'aces',
  sky: { top: '#020408', horizon: '#0d1122', glow: '#1e1928' },
  disc: 'moon',
  windowsLit: 0.42,
  lampsOn: true,
  bloom: 0.9,
};

/**
 * Manhã (06h): early sun raking low across the morro through coastal mist. Soft peach-gold highlights,
 * cool slate shadows in the becos, streetlamps just clicked off, a few kitchen windows still warm.
 */
export const MANHA: LightPreset = {
  sunDir: [24, 13, 14],
  sunColor: '#ffc285',
  sunIntensity: 2.35,
  hemiSky: '#adc2de',
  hemiGround: '#63493b',
  hemiIntensity: 1.48,
  ambient: '#777b94',
  ambientIntensity: 0.46,
  fogColor: '#cfb6a4',
  fogDensity: 0.014,
  exposure: 1.12,
  toneMapping: 'agx',
  sky: { top: '#3c5a8a', horizon: '#cf9e84', glow: '#f3cb9e' },
  disc: 'sun',
  windowsLit: 0.28,
  lampsOn: false,
  bloom: 0.34,
};

export const TOD_PRESETS: Record<TimeOfDay, LightPreset> = {
  tarde: TARDE,
  noite: NOITE,
  madrugada: MADRUGADA,
  manha: MANHA,
};

export function presetFor(tod: TimeOfDay): LightPreset {
  return TOD_PRESETS[tod];
}
