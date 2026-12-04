/**
 * C4 · The Gun Wall's art: minimalist side profiles drawn as inline SVG at runtime (no image files).
 * Fictional, generic silhouettes; gunmetal with a thin specular bevel, a sling loop, the mag's curve.
 * - Lendária: brass trim, a warm rim light and a stamped serial tag. Wear (scuffs, never tallies: the game doesn't
 *   count kills) builds with the battles it's been through.
 * - Apreendida: drained of colour, a slanted red evidence stamp.
 * Pure string building (no DOM), so it's tested in Node.
 */

export interface WeaponArtOpts {
  legendary?: boolean;
  seized?: boolean;
  /** Battles fought: more of them, more wear. */
  battles?: number;
  /** Stamped on the receiver tag (legendary) or the evidence stamp (seized). */
  serial?: string;
  /** The evidence stamp's word (i18n'd by the caller). */
  stamp?: string;
}

export const WEAPON_ART_IDS = ['fuzil-762', 'carabina-556', 'sub-9', 'luneta-308', 'ponto-50'] as const;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

let uid = 0;

/** Shapes for each model, in a 240×72 box, muzzle to the right. `M` metal, `P` polymer, `D` dark fill, `L` dark line. */
const SHAPES: Record<string, string> = {
  'fuzil-762': `
    <path class="P" d="M10 28 L58 25 L60 41 L44 41 L18 47 L10 46 Z M22 31 L48 29 L48 37 L24 41 Z" fill-rule="evenodd"/>
    <rect class="M" x="58" y="23" width="84" height="18" rx="2"/>
    <path class="P" d="M98 41 L110 41 L106 60 L95 60 Z"/>
    <path class="M" d="M117 41 L132 41 L134 52 Q136 62 142 67 L128 69 Q121 60 119 52 Z"/>
    <rect class="P" x="142" y="25" width="44" height="14" rx="2"/>
    <rect class="M" x="186" y="29" width="38" height="5"/>
    <rect class="M" x="176" y="17" width="4" height="9"/>
    <rect class="D" x="222" y="27" width="11" height="9" rx="1"/>
    <rect class="M" x="70" y="19" width="56" height="4"/>
    <path class="L" d="M172 39 Q176 47 182 39" stroke-width="2.4"/>`,
  'carabina-556': `
    <rect class="M" x="40" y="29" width="24" height="5"/>
    <path class="P" d="M14 24 L44 24 L44 44 L18 46 L14 42 Z"/>
    <rect class="M" x="62" y="24" width="68" height="17" rx="2"/>
    <rect class="D" x="66" y="18" width="58" height="5"/>
    <path class="P" d="M92 41 L103 41 L99 60 L88 60 Z"/>
    <path class="M" d="M108 41 L121 41 Q122 54 131 64 L119 68 Q109 56 108 45 Z"/>
    <rect class="P" x="130" y="25" width="44" height="14" rx="3"/>
    <rect class="M" x="174" y="29" width="34" height="5"/>
    <path class="M" d="M166 25 L170 13 L174 25 Z"/>
    <rect class="D" x="206" y="27.5" width="9" height="8" rx="1"/>
    <path class="L" d="M150 39 Q154 47 160 39" stroke-width="2.4"/>`,
  'sub-9': `
    <path class="L" d="M34 30 L84 30 M34 30 L34 44 L52 44 M40 44 L84 36" stroke-width="3"/>
    <rect class="M" x="82" y="24" width="72" height="17" rx="3"/>
    <path class="P" d="M100 41 L112 41 L108 61 L96 61 Z"/>
    <rect class="M" x="132" y="41" width="10" height="27" rx="1"/>
    <rect class="P" x="152" y="25" width="26" height="14" rx="2"/>
    <rect class="M" x="178" y="29" width="18" height="5"/>
    <rect class="D" x="194" y="28" width="6" height="7" rx="1"/>
    <rect class="D" x="90" y="20" width="44" height="4"/>`,
  'luneta-308': `
    <path class="P" d="M6 30 L40 27 L100 27 L104 40 L82 40 Q78 52 66 52 L60 44 L40 44 L10 50 L6 48 Z M66 34 Q72 33 74 40 L68 44 Z" fill-rule="evenodd"/>
    <rect class="M" x="100" y="25" width="52" height="15" rx="2"/>
    <rect class="M" x="120" y="40" width="12" height="11" rx="1"/>
    <path class="M" d="M106 25 L106 21 L110 21 L110 25 Z"/>
    <circle class="D" cx="140" cy="23" r="3"/>
    <rect class="D" x="98" y="12" width="62" height="7" rx="3"/>
    <path class="D" d="M92 9 L102 11 L102 20 L92 22 Z M156 11 L168 8 L168 23 L156 20 Z"/>
    <rect class="P" x="150" y="26" width="34" height="12" rx="2"/>
    <rect class="M" x="184" y="30" width="44" height="4"/>
    <rect class="D" x="226" y="28.5" width="7" height="7" rx="1"/>
    <path class="L" d="M178 38 L170 60 M182 38 L188 60" stroke-width="2.4"/>`,
  'ponto-50': `
    <path class="L" d="M12 24 L26 24 M12 40 L26 40 M24 22 L24 42" stroke-width="5" stroke-linecap="round"/>
    <rect class="M" x="26" y="20" width="118" height="24" rx="2"/>
    <rect class="D" x="40" y="14" width="88" height="6"/>
    <rect class="M" x="88" y="44" width="30" height="18" rx="1"/>
    <path class="L" d="M118 47 Q130 50 134 44" stroke-width="3"/>
    <rect class="M" x="144" y="25" width="50" height="14" rx="2"/>
    <circle class="D" cx="152" cy="32" r="2.2"/><circle class="D" cx="162" cy="32" r="2.2"/>
    <circle class="D" cx="172" cy="32" r="2.2"/><circle class="D" cx="182" cy="32" r="2.2"/>
    <rect class="M" x="194" y="29" width="28" height="6"/>
    <rect class="M" x="220" y="25" width="14" height="14" rx="1"/>
    <rect class="D" x="223" y="27" width="2.5" height="10"/><rect class="D" x="228.5" y="27" width="2.5" height="10"/>
    <path class="L" d="M118 44 L100 70 M122 44 L142 70 M120 44 L120 66" stroke-width="3" stroke-linecap="round"/>`,
};

/** Small deterministic hash so the same serial always wears the same way. */
function seed(s: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return () => {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Inline SVG markup for a weapon model (unknown models fall back to the rifle). */
export function weaponSvg(modelId: string, o: WeaponArtOpts = {}): string {
  const id = `vg${++uid}`;
  const shapes = SHAPES[modelId] ?? SHAPES['fuzil-762'];
  const seized = !!o.seized;
  const legend = !!o.legendary && !seized;
  const metalTop = seized ? '#6d6d6d' : '#59606b';
  const metalBot = seized ? '#2e2e2e' : '#1f232a';
  const polyTop = seized ? '#4a4a4a' : '#353a42';
  const polyBot = seized ? '#232323' : '#181b20';
  const parts: string[] = [];
  parts.push(`<defs>
    <linearGradient id="${id}m" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${metalTop}"/><stop offset="0.18" stop-color="${seized ? '#8a8a8a' : '#7d8591'}"/><stop offset="0.32" stop-color="${metalTop}"/><stop offset="1" stop-color="${metalBot}"/></linearGradient>
    <linearGradient id="${id}p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${polyTop}"/><stop offset="1" stop-color="${polyBot}"/></linearGradient>
    <linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3d58a"/><stop offset="0.5" stop-color="#c99a3a"/><stop offset="1" stop-color="#7a5a1c"/></linearGradient>
    ${legend ? `<filter id="${id}g" x="-10%" y="-30%" width="120%" height="160%"><feDropShadow dx="0" dy="0" stdDeviation="2.2" flood-color="#ffb84d" flood-opacity="0.55"/></filter>` : ''}
  </defs>`);
  parts.push(`<g class="gun" ${legend ? `filter="url(#${id}g)"` : ''}>`);
  parts.push(shapes
    .replace(/class="M"/g, `fill="url(#${id}m)" stroke="${metalBot}" stroke-width="0.6"`)
    .replace(/class="P"/g, `fill="url(#${id}p)" stroke="#0c0e11" stroke-width="0.6"`)
    .replace(/class="D"/g, 'fill="#101216" stroke="#101216"')
    .replace(/class="L"/g, 'fill="none" stroke="#101216"'));
  parts.push('</g>');
  // Wear: light scuffs on the metal, more with every battle (capped), placed the same way for the same serial.
  const wear = Math.min(12, Math.max(0, Math.floor((o.battles ?? 0) * 1.5)));
  if (wear > 0) {
    const rnd = seed(o.serial ?? modelId);
    const marks: string[] = [];
    for (let i = 0; i < wear; i++) {
      const x = 64 + rnd() * 120;
      const y = 26 + rnd() * 12;
      const l = 3 + rnd() * 6;
      const a = (rnd() - 0.5) * 4;
      marks.push(`M${x.toFixed(1)} ${y.toFixed(1)} l${l.toFixed(1)} ${a.toFixed(1)}`);
    }
    parts.push(`<path class="wear" d="${marks.join(' ')}" stroke="rgba(220,226,232,0.28)" stroke-width="0.8" fill="none"/>`);
  }
  if (legend) {
    // Brass trim along the receiver and a ring at the muzzle; the serial stamped on a brass tag.
    parts.push(`<rect class="brass" x="66" y="39" width="64" height="2.4" fill="url(#${id}b)"/>`);
    parts.push(`<rect class="brass" x="${modelId === 'sub-9' ? 188 : 210}" y="28" width="3" height="8" fill="url(#${id}b)"/>`);
    if (o.serial) {
      parts.push(`<g class="tag"><rect x="70" y="27" width="${Math.max(36, o.serial.length * 5.2 + 6)}" height="9" rx="1.5" fill="url(#${id}b)" stroke="#5a4214" stroke-width="0.5"/>` +
        `<text x="73" y="34" font-family="ui-monospace, Menlo, monospace" font-size="6.6" font-weight="700" fill="#3a2a0c">${esc(o.serial)}</text></g>`);
    }
  }
  if (seized) {
    const word = esc((o.stamp ?? 'APREENDIDA').toUpperCase());
    parts.push(`<g class="stamp" transform="rotate(-9 150 36)"><rect x="104" y="24" width="${word.length * 8.4 + 16}" height="22" rx="2" fill="rgba(160,20,20,0.08)" stroke="#b3261e" stroke-width="2.2"/>` +
      `<text x="112" y="40" font-family="'Barlow Condensed', 'Arial Narrow', sans-serif" font-size="15" font-weight="800" letter-spacing="1" fill="#b3261e">${word}</text></g>`);
  }
  return `<svg class="gun-art ${legend ? 'legend' : ''} ${seized ? 'seized' : ''}" viewBox="0 0 240 72" role="img" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
}
