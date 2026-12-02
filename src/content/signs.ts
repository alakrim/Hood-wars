/**
 * Fictional Carioca shop signs and wall tags (pixação) for procedural world decor (PLAN A10).
 * Pure TypeScript: no DOM, no three.js, no platform RNG.
 *
 * Per PLAN §3 rule 6:
 * - Signs painted on the morro always stay in Portuguese in both languages.
 * - Everything is fictional: no real factions, people, brands, or favelas.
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
  { id: 'kelly', line1: 'SALÃO DA', line2: 'KELLY', bg: '#d98a7c', fg: '#fff4e6', accent: '#6b2236', tilt: 18 },
  { id: 'acai', line1: 'AÇAÍ DO', line2: 'MINEIRO', bg: '#47224d', fg: '#f4d35e', accent: '#a84cb0', tilt: -14 },
  { id: 'ze', line1: 'BAR DO', line2: 'SEU ZÉ', bg: '#284a6e', fg: '#f5efe2', accent: '#e09f3e', tilt: 12 },
  { id: 'mototaxi', line1: 'MOTO TÁXI', line2: '24 HORAS', bg: '#e3b23c', fg: '#161616', accent: '#2b2b2b', tilt: -16 },
  { id: 'gas', line1: 'GÁS & ÁGUA', line2: 'ENTREGA JÁ', bg: '#326896', fg: '#f7f4ec', accent: '#c94032', tilt: 20 },
  { id: 'dudu', line1: 'LAN HOUSE', line2: 'DO DUDU', bg: '#24585c', fg: '#e8f1ee', accent: '#e6a840', tilt: -10 },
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
