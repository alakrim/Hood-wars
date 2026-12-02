import { describe, expect, it } from 'vitest';
import { Heightfield, occlusion } from '../src/render/proc/ao';
import { TileNoise } from '../src/render/proc/noise';

// Render helpers that are pure math (no three, no DOM) get unit tests here.

describe('baked AO (proc/ao)', () => {
  // A 16 × 16 patch of ground at height 0, with:
  //  - a tall block (4 high) at x 2..4, z 2..4, and a 1-high laje beside it at x 4..6, z 2..4 → an inner corner
  //  - an open 1-high laje far from everything at x 1..4, z 10..13
  //  - a beco: two 5-high walls at x 12..13 and x 14..15 (z 0..16), ground between them at x 13..14
  //  - open plaza elsewhere
  const hf = new Heightfield(0, 0, 16, 16);
  hf.raise(0, 0, 16, 16, 0);
  hf.raise(2, 2, 4, 4, 4);
  hf.raise(4, 2, 6, 4, 1);
  hf.raise(1, 10, 4, 13, 1);
  hf.raise(12, 0, 13, 16, 5);
  hf.raise(14, 0, 15, 16, 5);
  const up = (x: number, y: number, z: number) => occlusion(hf, x, y, z, 0, 1, 0);

  it('an open laje sees the whole sky', () => {
    expect(up(2.5, 1, 11.5)).toBeGreaterThan(0.95);
  });

  it('the inner corner where a laje meets a taller wall is darker than the open laje', () => {
    const corner = up(4, 1, 3);
    expect(corner).toBeLessThan(up(2.5, 1, 11.5) - 0.25);
    expect(corner).toBeLessThan(up(5.8, 1, 3) - 0.1);
  });

  it('a beco floor is darker than the open plaza', () => {
    const beco = up(13.5, 0, 8);
    const plaza = up(8, 0, 12);
    expect(plaza).toBeGreaterThan(0.85);
    expect(beco).toBeLessThan(plaza - 0.3);
  });

  it('the foot of a wall is darker than the same wall higher up', () => {
    // The tall block's +z face, standing on open ground.
    const foot = occlusion(hf, 3, 0.05, 4, 0, 0, 1);
    const high = occlusion(hf, 3, 3.5, 4, 0, 0, 1);
    expect(foot).toBeLessThan(high - 0.15);
  });

  it('stays in [0, 1]', () => {
    for (let i = 0; i < 200; i++) {
      const x = (i * 37) % 16;
      const z = (i * 53) % 16;
      const v = up(x + 0.5, hf.at(x + 0.5, z + 0.5), z + 0.5);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
});

describe('tileable noise (proc/noise)', () => {
  it('wraps seamlessly at the period and is deterministic per seed', () => {
    const a = new TileNoise(64, 7);
    const b = new TileNoise(64, 7);
    for (const [x, y] of [[0.3, 0.7], [12.5, 40.25], [63.9, 1.1]]) {
      expect(a.value(x, y)).toBeCloseTo(a.value(x + 64, y), 10);
      expect(a.value(x, y)).toBeCloseTo(a.value(x, y + 64), 10);
      expect(a.value(x, y)).toBe(b.value(x, y));
    }
    // fbm over [0,1) tiles when freq · 2^(octaves−1) divides the period
    expect(a.fbm(0.999999, 0.5, 4, 3)).toBeCloseTo(a.fbm(0, 0.5, 4, 3), 4);
  });
});

describe('procedural humanoid (proc/humanoid)', () => {
  it('is one light mesh with every body part and every kit\'s gear', async () => {
    const { humanoidGeometry, PART, GEAR } = await import('../src/render/proc/humanoid');
    const g = humanoidGeometry();
    const pos = g.getAttribute('position');
    const part = g.getAttribute('aPart');
    expect(pos.count / 3).toBeLessThan(450); // triangles per soldier
    const parts = new Set<number>();
    const gears = new Set<number>();
    let top = 0;
    for (let i = 0; i < part.count; i++) {
      parts.add(part.getX(i));
      gears.add(part.getZ(i));
      if (part.getZ(i) === 0) top = Math.max(top, pos.getY(i));
    }
    for (const p of Object.values(PART)) expect(parts.has(p), `part ${p}`).toBe(true);
    for (const id of Object.values(GEAR)) expect(gears.has(id), `gear ${id}`).toBe(true);
    expect(top).toBeGreaterThan(0.6);
    expect(top).toBeLessThan(0.7);
  });
});
