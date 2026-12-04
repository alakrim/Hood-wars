import { Color } from 'three';

/** Grounded night palette (design bible §13). Faction colour lives only on cloth/markers. */
export const PAL = {
  sky: '#05070d',
  skyHorizon: '#1d1830',
  cityGlow: '#3a2433',
  fog: '#0a0c14',
  brick: ['#8a4b32', '#94553a', '#7b452f', '#a0633f', '#86503a'].map((c) => new Color(c)),
  plaster: ['#a89f8f', '#8b968a', '#a8907a', '#7d8a96', '#9a8c7a', '#7f7566'].map((c) => new Color(c)),
  concrete: new Color('#77756f'),
  concreteDark: new Color('#5d5b56'),
  slab: new Color('#6b6862'),
  /** C3 · pale weathered kerb on laje edges and the caixa d'água plinths. */
  curb: new Color('#b3ab9c'),
  ground: new Color('#5a5852'),
  stairs: new Color('#807d76'),
  ponto: new Color('#6e3b33'),
  wall: new Color('#9a9488'),
  voidMass: ['#24262a', '#2a2a2c', '#202326'].map((c) => new Color(c)),
  mata: ['#13201a', '#162619', '#101b15'].map((c) => new Color(c)),
  asphalt: new Color('#1c1d20'),
  tank: new Color('#2f6fa8'),
  rebar: new Color('#6b3a22'),
  windowLit: ['#ffc777', '#ffd49a', '#f2b45e', '#ffdfb0', '#9fc4ff'].map((c) => new Color(c)),
  windowDark: new Color('#14171c'),
  sodium: new Color('#ffa63d'),
  wire: new Color('#0c0c0e'),
  atk: new Color('#d65a3a'),
  def: new Color('#4b93c9'),
  skin: ['#8d5a3b', '#6e4329', '#b07b55', '#4f2f1f', '#c69472'].map((c) => new Color(c)),
  cloth: ['#d9d6cf', '#1d1f22', '#5b5f66', '#2b3a55', '#c9b44a', '#2f6b45', '#8c2a2a', '#c7c2b4'].map((c) => new Color(c)),
  metal: new Color('#1a1a1c'),
  shield: new Color('#3d4247'),
  tracerAtk: new Color('#ffcf73'),
  tracerDef: new Color('#fff0c9'),
  call: {
    avanca: new Color('#7ee07a'),
    segura: new Color('#ffd24a'),
    recua: new Color('#ff5a4a'),
    sinal: new Color('#ffffff'),
  } as Record<string, Color>,
  momento: new Color('#ffb347'),
};

/** Tiny deterministic RNG for visuals (so the morro looks the same every time). */
export function visRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick<T>(arr: T[], r: () => number): T {
  return arr[Math.floor(r() * arr.length) % arr.length];
}
