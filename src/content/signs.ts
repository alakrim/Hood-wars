/**
 * Fictional Carioca shop signs and wall tags (pixação) for procedural world decor (PLAN A10).
 * Pure TypeScript: no DOM, no three.js, no platform RNG.
 *
 * Per PLAN §3 rule 6:
 * - Signs painted on the morro always stay in Portuguese in both languages.
 * - Everything is fictional: no real factions, people, brands, or favelas.
 * - Tone: grounded, everyday Rio de Janeiro hillside commerce beside the quiet weight of the place.
 */

export interface SignSpec {
  id: string;
  line1: string;
  line2?: string;
  bg: string;
  fg: string;
  accent: string;
  /** Optional tiny painted street emblem drawn beside/above text by the decor atlas. */
  icon?: 'mug' | 'candle' | 'flame' | 'moto' | 'cut' | 'eye' | 'dish' | 'key';
  /** Slight hand-painted tilt in thousandths of a radian (pure data). */
  tilt: number;
}

export const SIGNS: ReadonlyArray<SignSpec> = [
  { id: 'fiado', line1: 'FIADO SÓ', line2: 'AMANHÃ', bg: '#d6b261', fg: '#1a130b', accent: '#96281e', icon: 'mug', tilt: -20 },
  { id: 'velas', line1: 'VELAS E', line2: 'COROAS', bg: '#25221e', fg: '#e6ddcc', accent: '#752020', icon: 'candle', tilt: 15 },
  { id: 'bar', line1: 'BIROSCA', line2: 'DO SEU ZÉ', bg: '#234366', fg: '#f2ece0', accent: '#d99838', icon: 'mug', tilt: 11 },
  { id: 'mototaxi', line1: 'MOTOTÁXI', line2: 'PONTO 24H', bg: '#dfb038', fg: '#141414', accent: '#242424', icon: 'moto', tilt: -14 },
  { id: 'gas', line1: 'DEPÓSITO', line2: 'GÁS E ÁGUA', bg: '#2a5f8c', fg: '#f5f2ea', accent: '#c43e30', icon: 'flame', tilt: 18 },
  { id: 'sorria', line1: 'SORRIA, TÁ', line2: 'SENDO FILMADO', bg: '#dec02e', fg: '#141414', accent: '#141414', icon: 'eye', tilt: -9 },
  { id: 'neide', line1: 'QUENTINHA', line2: 'TIA NEIDE', bg: '#e3d9c3', fg: '#85221a', accent: '#365c3b', icon: 'dish', tilt: 14 },
  { id: 'corte', line1: 'CORTE NA', line2: 'RÉGUA · R$15', bg: '#202630', fg: '#f0ebe0', accent: '#c93c32', icon: 'cut', tilt: -16 },
  { id: 'chaveiro', line1: 'CHAVEIRO', line2: 'E CÓPIAS', bg: '#e5dfd0', fg: '#1d2d4f', accent: '#b87e28', icon: 'key', tilt: 10 },
  { id: 'acai', line1: 'AÇAÍ DA', line2: 'LADEIRA', bg: '#3e2144', fg: '#f4ede0', accent: '#d9a432', icon: 'dish', tilt: -12 },
  { id: 'celular', line1: 'CONSERTO', line2: 'DE CELULAR', bg: '#1e4247', fg: '#edf2f0', accent: '#e09b36', tilt: 16 },
  { id: 'culto', line1: 'CULTO ÀS 19H', line2: 'PORTA ABERTA', bg: '#ece5d4', fg: '#1e2c52', accent: '#a87d2e', tilt: -8 },
];

/**
 * Fictional angular pixação crew tags tied to Morro da Ladeira Torta (zero real-world faction acronyms).
 * Rendered in white-alpha on the decor atlas and tinted live by the block's current owner colour.
 */
export const PIXACAO_TAGS: ReadonlyArray<string> = [
  'LDT·01',
  'TORTA',
  'B·D·L',
  'V·L·O',
];

/**
 * C3 · The one line under a fallen cria's vulgo on a campaign mural. Painted on the morro, so Portuguese in both
 * languages, like the signs. Quiet on purpose: the wall remembers, it doesn't joke.
 */
export const MURAL_LINE = 'SAUDADE ETERNA';
