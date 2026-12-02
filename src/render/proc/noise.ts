/**
 * Tileable value noise for boot-time textures. Pure TS, no DOM.
 *
 * Every sample wraps its lattice at a period you pick (≤ `period`), so a texture made from it tiles seamlessly,
 * which is the one thing a stock simplex 2D can't do. Deterministic for a given seed.
 */
export class TileNoise {
  private lattice: Float32Array;

  constructor(readonly period: number, seed: number) {
    this.lattice = new Float32Array(period * period);
    let s = seed >>> 0;
    for (let i = 0; i < this.lattice.length; i++) {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      this.lattice[i] = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
  }

  private at(x: number, y: number, p: number): number {
    return this.lattice[(((y % p) + p) % p) * this.period + (((x % p) + p) % p)];
  }

  /** Smooth value noise in [0, 1]. `x`, `y` in lattice units; wraps every `wrap` units (default `period`). */
  value(x: number, y: number, wrap = this.period): number {
    const p = Math.min(this.period, Math.round(wrap));
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const a = this.at(xi, yi, p);
    const b = this.at(xi + 1, yi, p);
    const c = this.at(xi, yi + 1, p);
    const d = this.at(xi + 1, yi + 1, p);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  /**
   * Fractal sum over `octaves`, in [0, 1], for tile coordinates `u`, `v` in [0, 1). `freq` is the base frequency in
   * lattice cells per tile; each octave doubles it and wraps at its own frequency, so the result tiles at 1.
   * Keep integer frequencies and `freq · 2^(octaves−1) ≤ period`.
   */
  fbm(u: number, v: number, freq: number, octaves: number, gain = 0.5): number {
    let sum = 0;
    let amp = 1;
    let norm = 0;
    let f = freq;
    for (let o = 0; o < octaves; o++) {
      sum += amp * this.value(u * f, v * f, f);
      norm += amp;
      amp *= gain;
      f *= 2;
    }
    return sum / norm;
  }
}

/** Deterministic hash of two ints to [0, 1). */
export function hash2(x: number, y: number, seed = 0): number {
  let t = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b9)) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
