import { PT } from './pt';
import { EN } from './en';

export type Lang = 'pt' | 'en';
export type Dict = Record<string, string>;
const DICTS: Record<Lang, Dict> = { pt: PT, en: EN };

const KEY = 'vulgo.lang';
let lang: Lang = detect();

function detect(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'pt' || saved === 'en') return saved;
  } catch {
    /* storage can be unavailable */
  }
  // Carioca first: any Portuguese device (and anything we can't read) gets Portuguese.
  const nav = typeof navigator !== 'undefined' ? navigator.language || 'pt' : 'pt';
  return nav.toLowerCase().startsWith('en') ? 'en' : 'pt';
}

export function getLang(): Lang {
  return lang;
}

export function setLang(l: Lang): void {
  lang = l;
  document.documentElement.lang = l === 'pt' ? 'pt-BR' : 'en';
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* ignore */
  }
}

/**
 * t('heroDown', { name: 'Mira', g: 'f' })
 * - {name} placeholders
 * - [o|a] picks by grammatical gender (g: 'm' | 'f'); Portuguese needs it, English mostly not.
 */
export function t(key: string, p: Record<string, string | number> = {}): string {
  const raw = DICTS[lang][key] ?? DICTS.pt[key] ?? key;
  const fem = p.g === 'f';
  return raw
    .replace(/\[([^|\]]*)\|([^\]]*)\]/g, (_m, m, f) => (fem ? f : m))
    .replace(/\{(\w+)\}/g, (_m, k) => (p[k] !== undefined ? String(p[k]) : `{${k}}`));
}
