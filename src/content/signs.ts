/**
 * Fictional Carioca shop signs and wall tags (pixação) for procedural world decor (PLAN A10).
 * Pure TypeScript: no DOM, no three.js, no platform RNG.
 *
 * Per PLAN §3 rule 6:
 * - Signs painted on the morro always stay in Portuguese in both languages.
 * - Everything is fictional: no real factions, people, brands, or favelas.
 * - Tone (the human's direction after Phase A): gritty, not cute. Everyday commerce next to the everyday cost:
 *   the bar, the gas, the mototáxi, and the candles-and-wreaths shop; the church banner that knows the power cuts.
 */

export interface SignSpec {
  id: string;
  line1: string;
  line2?: string;
  bg: string;
  fg: string;
  accent: string;
  /** Slight hand-painted tilt in thousandths of a radian (pure data). */
  tilt: number;
}

export const SIGNS: ReadonlyArray<SignSpec> = [
  { id: 'fiado', line1: 'FIADO SÓ', line2: 'AMANHÃ', bg: '#d9b566', fg: '#1d150c', accent: '#9e2b20', tilt: -22 },
  { id: 'velas', line1: 'VELAS E', line2: 'COROAS', bg: '#2a2622', fg: '#e8dfcf', accent: '#7a1f1f', tilt: 18 },
  { id: 'jesus', line1: 'JESUS VOLTA.', line2: 'A LUZ NÃO.', bg: '#f1ead8', fg: '#1d2a55', accent: '#b8862b', tilt: -14 },
  { id: 'ze', line1: 'BAR DO', line2: 'SEU ZÉ', bg: '#284a6e', fg: '#f5efe2', accent: '#e09f3e', tilt: 12 },
  { id: 'mototaxi', line1: 'MOTO TÁXI', line2: '24 HORAS', bg: '#e3b23c', fg: '#161616', accent: '#2b2b2b', tilt: -16 },
  { id: 'gas', line1: 'GÁS & ÁGUA', line2: 'ENTREGA JÁ', bg: '#326896', fg: '#f7f4ec', accent: '#c94032', tilt: 20 },
  { id: 'sorria', line1: 'SORRIA, TÁ', line2: 'SENDO VIGIADO', bg: '#e2c22e', fg: '#151515', accent: '#151515', tilt: -10 },
  { id: 'neide', line1: 'LANCHE DA', line2: 'TIA NEIDE', bg: '#e6dcc5', fg: '#8f241c', accent: '#3d6342', tilt: 15 },
];

/**
 * Fictional angular pixação crew tags rendered in white-alpha on the decor atlas
 * and tinted live by the block's current owner colour.
 */
export const PIXACAO_TAGS: ReadonlyArray<string> = [
  'VLG·01',
  'CRIA·ZN',
  'MORRO·R',
  'B·N·24',
];

/**
 * C3 · The one line under a fallen cria's vulgo on a campaign mural. Painted on the morro, so Portuguese in both
 * languages, like the signs. Quiet on purpose: the wall remembers, it doesn't joke.
 */
export const MURAL_LINE = 'SAUDADE ETERNA';
