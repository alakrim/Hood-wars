/**
 * Baked ambient occlusion for the diorama, from a heightfield. Pure TS (no three, no DOM) so it's unit-tested.
 *
 * The morro is columns: every box stands on the ground, so a 2D field of "how high is the solid here" is enough
 * to ask, for any surface point, how much open sky it sees. Becos between tall walls see a sliver; open lajes see
 * it all. Plus a contact term where a wall meets the ground or a laje in front of it.
 */

/** Samples per world unit (one unit = one cell = 3 m). */
const RES = 4;
const LOW = -50;

export class Heightfield {
  readonly w: number;
  readonly h: number;
  readonly data: Float32Array;

  /** Covers world X in [x0, x0 + width) and world Z in [z0, z0 + depth). */
  constructor(readonly x0: number, readonly z0: number, width: number, depth: number) {
    this.w = Math.ceil(width * RES);
    this.h = Math.ceil(depth * RES);
    this.data = new Float32Array(this.w * this.h).fill(LOW);
  }

  /** A solid box footprint [xa, xb] × [za, zb] up to `top`. Only samples strictly inside count. */
  raise(xa: number, za: number, xb: number, zb: number, top: number): void {
    const i0 = Math.max(0, Math.ceil((xa - this.x0) * RES - 0.5));
    const i1 = Math.min(this.w - 1, Math.floor((xb - this.x0) * RES - 0.5));
    const j0 = Math.max(0, Math.ceil((za - this.z0) * RES - 0.5));
    const j1 = Math.min(this.h - 1, Math.floor((zb - this.z0) * RES - 0.5));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = j * this.w + i;
        if (top > this.data[k]) this.data[k] = top;
      }
    }
  }

  /** Height of the solid at world (x, z): nearest sample. */
  at(x: number, z: number): number {
    const i = Math.floor((x - this.x0) * RES);
    const j = Math.floor((z - this.z0) * RES);
    if (i < 0 || j < 0 || i >= this.w || j >= this.h) return LOW;
    return this.data[j * this.w + i];
  }
}

const STEPS = [0.2, 0.45, 0.8, 1.3, 2, 3];
// Unit directions: 8 around for tops; for walls, the normal swept ±70°. Literal tables, as in the sim.
const AROUND: ReadonlyArray<readonly [number, number]> = [
  [1, 0], [0.7071, 0.7071], [0, 1], [-0.7071, 0.7071], [-1, 0], [-0.7071, -0.7071], [0, -1], [0.7071, -0.7071],
];
const FAN: ReadonlyArray<readonly [number, number]> = [
  // [along normal, along tangent] for 0°, ±35°, ±70°
  [1, 0], [0.8192, 0.5736], [0.8192, -0.5736], [0.342, 0.9397], [0.342, -0.9397],
];

/** Fraction of the sky (0..1) a point sees, horizon-based, marching the heightfield along `dirs`. */
function skyVisibility(hf: Heightfield, px: number, py: number, pz: number, dirs: Array<[number, number]>): number {
  let occ = 0;
  for (const [dx, dz] of dirs) {
    let tmax = 0;
    for (const d of STEPS) {
      const t = (hf.at(px + dx * d, pz + dz * d) - py) / d;
      if (t > tmax) tmax = t;
    }
    occ += tmax / Math.sqrt(1 + tmax * tmax); // sin of the horizon angle
  }
  return 1 - occ / dirs.length;
}

/**
 * Light factor in [0, 1] for a surface point with an axis-aligned normal (the diorama only has those).
 * 1 = open laje under the sky; lower = crevice, beco floor, foot of a wall.
 */
export function occlusion(hf: Heightfield, px: number, py: number, pz: number, nx: number, ny: number, nz: number): number {
  if (ny > 0.5) {
    return skyVisibility(hf, px, py + 0.01, pz, AROUND.map(([a, b]) => [a, b]));
  }
  if (ny < -0.5) return 0.5;
  // Wall: march out of it, fanned around the normal (tangent = normal turned 90° in XZ).
  const ox = px + nx * 0.06;
  const oz = pz + nz * 0.06;
  const vis = skyVisibility(hf, ox, py, oz, FAN.map(([a, b]) => [nx * a - nz * b, nz * a + nx * b]));
  // Contact: the foot of a wall, where the ground (or a laje) in front meets it.
  const ground = hf.at(px + nx * 0.3, pz + nz * 0.3);
  const above = py - ground;
  const t = Math.max(0, Math.min(1, above / 0.7));
  const contact = above < -0.02 ? 1 : 0.55 + 0.45 * t * t * (3 - 2 * t);
  return vis * contact;
}
