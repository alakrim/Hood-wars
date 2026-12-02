import * as THREE from 'three';
import { Heightfield, occlusion } from './ao';

/** Surface ids, per vertex (`aMat`). The world material picks its procedural detail from these. */
export const SURF = { PLAIN: 0, BRICK: 1, REBOCO: 2, CONCRETE: 3, MATA: 4, ASPHALT: 5 } as const;
export type Surf = (typeof SURF)[keyof typeof SURF];

interface BoxSpec {
  x0: number; y0: number; z0: number; x1: number; y1: number; z1: number;
  top: THREE.Color; side: THREE.Color; grime: number; topMat: Surf; sideMat: Surf;
}

export interface BuildOptions {
  /**
   * Bake ambient occlusion into the vertex colours from a heightfield of all the boxes, split walls at every
   * level so the AO has vertices to land on, and drop wall faces that a neighbour hides completely.
   */
  ao?: boolean;
}

/** How dark full occlusion gets. 1 = no AO. */
const AO_FLOOR = 0.34;

/**
 * Collects axis-aligned boxes, then emits one flat-shaded buffer with a vertical grime gradient on the sides,
 * a surface id per vertex and (optionally) baked AO.
 */
export class Builder {
  private boxes: BoxSpec[] = [];
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private mat: number[] = [];
  private hf: Heightfield | null = null;
  private tmp = new THREE.Color();

  box(
    x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
    top: THREE.Color, side: THREE.Color, grime = 0.55, topMat: Surf = SURF.PLAIN, sideMat: Surf = SURF.PLAIN,
  ): void {
    this.boxes.push({ x0, y0, z0, x1, y1, z1, top: top.clone(), side: side.clone(), grime, topMat, sideMat });
  }

  get count(): number {
    return this.boxes.length;
  }

  /** The heightfield built for the AO (after `geometry({ ao: true })`): what's solid where. */
  get heightfield(): Heightfield | null {
    return this.hf;
  }

  /** Every box's extent, for things that need the solid volume (the slicer's section caps). */
  footprints(): Array<{ x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; building: boolean }> {
    return this.boxes.map(({ x0, y0, z0, x1, y1, z1, sideMat }) => ({
      x0, y0, z0, x1, y1, z1, building: sideMat === SURF.BRICK || sideMat === SURF.REBOCO,
    }));
  }

  geometry(opts: BuildOptions = {}): THREE.BufferGeometry {
    if (opts.ao && this.boxes.length) {
      let ax = Infinity, az = Infinity, bx = -Infinity, bz = -Infinity;
      for (const b of this.boxes) {
        ax = Math.min(ax, b.x0); az = Math.min(az, b.z0); bx = Math.max(bx, b.x1); bz = Math.max(bz, b.z1);
      }
      const hf = new Heightfield(ax - 4, az - 4, bx - ax + 8, bz - az + 8);
      for (const b of this.boxes) hf.raise(b.x0, b.z0, b.x1, b.z1, b.y1);
      this.hf = hf;
    }
    for (const b of this.boxes) this.emit(b);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    geo.setAttribute('aMat', new THREE.Float32BufferAttribute(this.mat, 1));
    geo.computeBoundingSphere();
    return geo;
  }

  /** Light factor at a vertex (1 without AO). */
  private ao(x: number, y: number, z: number, n: readonly number[]): number {
    if (!this.hf) return 1;
    return AO_FLOOR + (1 - AO_FLOOR) * occlusion(this.hf, x, y, z, n[0], n[1], n[2]);
  }

  private quad(p: number[][], n: readonly number[], c: THREE.Color[], m: Surf): void {
    const [a, b, d] = [p[0], p[1], p[2]];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const order = cx * n[0] + cy * n[1] + cz * n[2] >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    for (const i of order) {
      this.pos.push(p[i][0], p[i][1], p[i][2]);
      this.nor.push(n[0], n[1], n[2]);
      this.col.push(c[i].r, c[i].g, c[i].b);
      this.mat.push(m);
    }
  }

  private shade(base: THREE.Color, f: number): THREE.Color {
    return base.clone().multiplyScalar(f);
  }

  private emit(b: BoxSpec): void {
    const { x0, y0, z0, x1, y1, z1 } = b;
    // top
    const up = [0, 1, 0] as const;
    const tp = [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]];
    this.quad(tp, up, tp.map((p) => this.shade(b.top, this.ao(p[0], p[1], p[2], up))), b.topMat);
    // sides: [normal, the two bottom corners in XZ]
    const sides: Array<[readonly number[], [number, number], [number, number]]> = [
      [[-1, 0, 0], [x0, z0], [x0, z1]],
      [[1, 0, 0], [x1, z0], [x1, z1]],
      [[0, 0, -1], [x0, z0], [x1, z0]],
      [[0, 0, 1], [x0, z1], [x1, z1]],
    ];
    const lo = this.tmp.copy(b.side).multiplyScalar(b.grime).clone();
    for (const [n, [ax, az], [bx, bz]] of sides) {
      let cuts: number[];
      if (this.hf) {
        // What stands right in front of this face, sampled along it.
        let minH = Infinity;
        let maxH = -Infinity;
        for (const t of [0.15, 0.5, 0.85]) {
          const h = this.hf.at(ax + (bx - ax) * t + n[0] * 0.13, az + (bz - az) * t + n[2] * 0.13);
          minH = Math.min(minH, h);
          maxH = Math.max(maxH, h);
        }
        if (minH >= y1 - 1e-3) continue; // fully buried in a neighbour: never seen, even with the slicer
        cuts = [y0];
        const from = Math.max(y0, minH);
        for (const c of [minH, maxH]) if (c > y0 + 0.02 && c < y1 - 0.02) cuts.push(c);
        for (let L = Math.floor(from) + 1; L < y1 - 0.02; L++) if (L > y0 + 0.02) cuts.push(L);
        cuts.push(y1);
        cuts = [...new Set(cuts)].sort((p, q) => p - q);
      } else cuts = [y0, y1];
      for (let i = 0; i + 1 < cuts.length; i++) {
        const ya = cuts[i];
        const yb = cuts[i + 1];
        const ca = lo.clone().lerp(b.side, (ya - y0) / (y1 - y0));
        const cb = lo.clone().lerp(b.side, (yb - y0) / (y1 - y0));
        const p = [[ax, ya, az], [bx, ya, bz], [bx, yb, bz], [ax, yb, az]];
        const c = [ca, ca, cb, cb].map((cc, k) => this.shade(cc, this.ao(p[k][0], p[k][1], p[k][2], n)));
        this.quad(p, n, c, b.sideMat);
      }
    }
  }
}
