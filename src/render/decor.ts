import * as THREE from 'three';
import type { Battle } from '../sim/battle';
import type { Grid } from '../sim/grid';
import type { Side } from '../sim/types';
import type { Quality } from './stage';
import type { Coords } from './world';
import type { Materials } from './materials';

/**
 * Decor: everything on the morro that is life, not structure. Owned by Gemini from A1 on (PLAN A10): signs,
 * laundry and the tia's tell, pixação, props, Caramelo. A1 moved the gato wiring and the rebar in here.
 *
 * Rules (PLAN §3): purely cosmetic, never `battle.rng`; never suggest cover the sim doesn't have; keep the
 * slicer's clipping planes (`ctx.materials.clipping`) on anything above the ground.
 */

/** Matches the PLAN's `TimeOfDay` (A11 moves it into `sim/types.ts`). */
export type DecorTimeOfDay = 'tarde' | 'noite' | 'madrugada' | 'manha';

export interface DecorView {
  phase: 'deploy' | 'battle' | 'result';
  tod: DecorTimeOfDay;
  battle: Battle | null;
  /** Who holds this block (pixação colour). */
  owner: Side;
}

export interface DecorCtx {
  grid: Grid;
  coords: Coords;
  quality: Quality;
  /** The world's visual RNG. Decor should move to its own `visRng(seed)` so its changes don't reshuffle the world. */
  rnd: () => number;
  /** A random top corner of each building, at roof height. */
  roofCorners: THREE.Vector3[];
  /** Streetlight heads (sodium lamps) on the block. */
  lampHeads: THREE.Vector3[];
  /** Line segments (x0,y0,z0,x1,y1,z1, …) for the rebar sticking up from unfinished lajes. */
  rebar: number[];
  materials: Materials;
}

export interface Decor {
  group: THREE.Group;
  update(t: number, view: DecorView): void;
}

export function buildDecor(ctx: DecorCtx): Decor {
  const { rnd, roofCorners, lampHeads, materials } = ctx;
  const group = new THREE.Group();

  // ---- gato wiring and rebar
  const pts: number[] = [];
  const sagLine = (a: THREE.Vector3, c: THREE.Vector3, sag: number) => {
    const n = 7;
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n;
      const p0 = a.clone().lerp(c, t0); p0.y -= sag * 4 * t0 * (1 - t0);
      const p1 = a.clone().lerp(c, t1); p1.y -= sag * 4 * t1 * (1 - t1);
      pts.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
    }
  };
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rnd() * arr.length) % arr.length];
  for (const h of lampHeads) {
    const near = roofCorners.filter((r) => r.distanceTo(h) < 4 && r.distanceTo(h) > 1).slice(0, 3);
    for (const r of near) sagLine(h.clone().add(new THREE.Vector3(0.2, 0.08, 0)), r, 0.35 + rnd() * 0.3);
  }
  for (let i = 0; i < 22 && roofCorners.length > 2; i++) {
    const a = pick(roofCorners);
    const c = pick(roofCorners);
    const d = a.distanceTo(c);
    if (d > 1.5 && d < 4.5) sagLine(a.clone().setY(a.y + 0.5), c.clone().setY(c.y + 0.5), 0.3 + rnd() * 0.4);
  }
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  group.add(new THREE.LineSegments(wg, materials.wire));
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(ctx.rebar, 3));
  group.add(new THREE.LineSegments(rg, materials.rebar));

  return {
    group,
    update: () => {},
  };
}
