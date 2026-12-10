import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  FACTIONS,
  linkOtherEnd,
  MORRO_LADEIRA_TORTA,
  topoIdOf,
  visibleConvoys,
  type FactionId,
  type LinkDef,
  type LinkKind,
  type MorroGraph,
  type MorroState,
  type SectorDef,
  type StrategicOrder,
} from '../sim/strategic/index';
import { Builder } from './proc/geometry';
import { hash2 } from './proc/noise';
import type { LightPreset } from './lighting';
import { PAL, visRng } from './palette';
import { FACTION_STYLE } from '../content/factions';

/**
 * B2 + C1 · the 3D strategic morro (design bible §5.1, §12.3, §13).
 *
 * The Morro da Ladeira Torta as a miniature diorama, inside one `THREE.Group` on the shared `Stage` (same renderer,
 * lights, sky, fog and time-of-day presets). The hill is a terraced heightfield; the 12 sectors are paved plazas cut
 * into it, and the favela fills everything in between: ~700 instanced houses whose facades (floor slabs, windows,
 * lit at night, TVs flickering) are drawn by one shader. Mata on the crest, the asfalto and the city at the foot,
 * other morros twinkling on the horizon.
 *
 * Draw calls (14 objects; the houses also cast the one shadow): terrain + props, plazas (pick target), houses,
 * caixas d'água, mata, territory overlay, glow rings (heat, selection, baile), link ribbons, order arcs, pipas +
 * flags, their strings, light points (lamps, city, beacon, sirens, headlights, baile), searchlights, kombis.
 * Under 20 scene calls at q=high with the sky disc and the shadow pass.
 */

export const MORRO_SCALE_X = 2.05;
export const MORRO_SCALE_Z = 1.95;
export const TIER_STEP_Y = 1.18;
/** Outer radius of a sector's hex plaza (its pick target). */
export const PAD_R = 1.7;
/** The plateau under a plaza sits this far below its top: the plaza reads as a paved lip. */
const PAD_LIP = 0.14;
/** Filler houses keep this far from a sector's centre. */
const PAD_CLEAR = 1.95;

const FACTION_COLOR = Object.fromEntries(
  Object.entries(FACTION_STYLE).map(([f, s]) => [f, new THREE.Color(s.map)]),
) as Record<FactionId, THREE.Color>;
const NEUTRAL_RING = new THREE.Color('#8f8a80');
const OCCUPIED_RING = new THREE.Color('#ff4d4d');
const SELECTED_RING = new THREE.Color('#ffd666');
const HEAT_AMBER = new THREE.Color('#ff9a2e');
const HEAT_CRIMSON = new THREE.Color('#e2301f');
const BLACK = new THREE.Color(0, 0, 0);

interface LinkStyle {
  color: THREE.Color;
  /** Second colour for the gaps (stair rungs, planks); null = the gaps are empty (dashes). */
  alt: THREE.Color | null;
  width: number;
  on: number;
  off: number;
  /** Sodium lamps hang along it at night. */
  lamps: boolean;
}

/** C4 · Each route kind's colours on the morro, shared with the HUD legend (`alt` null = empty gaps: dashes). */
export const LINK_HEX: Record<LinkKind, { color: string; alt: string | null; width: number }> = {
  acesso: { color: '#dca552', alt: '#b9853d', width: 0.3 },
  beco: { color: '#bdb7aa', alt: '#5e5a53', width: 0.18 },
  pinguela: { color: '#cf8d4c', alt: '#8a5a30', width: 0.17 },
  laje: { color: '#72cdf0', alt: null, width: 0.12 },
  trilha: { color: '#78c070', alt: null, width: 0.1 },
};
const linkAlt = (k: LinkKind) => (LINK_HEX[k].alt ? new THREE.Color(LINK_HEX[k].alt!) : null);

const LINK_STYLE: Record<LinkKind, LinkStyle> = {
  acesso: { color: new THREE.Color(LINK_HEX.acesso.color), alt: linkAlt('acesso'), width: LINK_HEX.acesso.width, on: 0.5, off: 0.08, lamps: true },
  beco: { color: new THREE.Color(LINK_HEX.beco.color), alt: linkAlt('beco'), width: LINK_HEX.beco.width, on: 0.13, off: 0.09, lamps: true },
  pinguela: { color: new THREE.Color(LINK_HEX.pinguela.color), alt: linkAlt('pinguela'), width: LINK_HEX.pinguela.width, on: 0.09, off: 0.05, lamps: true },
  laje: { color: new THREE.Color(LINK_HEX.laje.color), alt: linkAlt('laje'), width: LINK_HEX.laje.width, on: 0.2, off: 0.14, lamps: false },
  trilha: { color: new THREE.Color(LINK_HEX.trilha.color), alt: linkAlt('trilha'), width: LINK_HEX.trilha.width, on: 0.08, off: 0.13, lamps: false },
};

const ORDER_COLOR = {
  baque: new THREE.Color('#ff6a3d'),
  move: new THREE.Color('#6ec8ff'),
  ambush: new THREE.Color('#ffd24a'),
};

/** Wall colours: mostly raw tijolo, some painted reboco, some bare block. */
const HOUSE_TONES: THREE.Color[] = [
  ...PAL.brick,
  ...PAL.brick,
  ...['#b9b2a1', '#9fb3a0', '#c99b8a', '#8fa6bd', '#d1b77a', '#a8a39a', '#c4bfb2'].map((c) => new THREE.Color(c)),
  new THREE.Color('#8b877d'),
];
const CITY_TONES = ['#c9c4b8', '#a9a49a', '#b8ae9c', '#8f949a', '#d6cfbf', '#9c958a'].map((c) => new THREE.Color(c));
const TARP_TONES = ['#b8342c', '#2f63a8', '#d6a929', '#3f8a4a', '#d9d4c8'].map((c) => new THREE.Color(c));
const TANK_BLUE = PAL.tank;

/**
 * Deterministic world coordinates of a strategic sector center on the 3D hillside. `cy` is the graph's uphill
 * midpoint (`HillFrame.cy`; 4.4 on the Ladeira Torta), so every morro sits centred on the origin.
 */
export function sectorWorldPos(def: SectorDef, out = new THREE.Vector3(), cy = 4.4): THREE.Vector3 {
  const x = def.pos[0] * MORRO_SCALE_X;
  const y = 0.6 + def.tier * TIER_STEP_Y;
  // pos[1] runs 0 (asfalto/south) .. the summit (north). Camera looks uphill toward -Z.
  const z = (cy - def.pos[1]) * MORRO_SCALE_Z;
  return out.set(x, y, z);
}

/** Pure cubic ease-in-out curve for the strategic → tactical camera dive. */
export function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export interface DiveState {
  active: boolean;
  sectorId: string | null;
  progress: number;
  duration: number;
}

/**
 * Pure camera dive interpolator (unit-testable without WebGL).
 * Smoothly dives from the wide morro overview straight onto a chosen sector before entering tactical battle.
 */
export class DiveController {
  private sectorId: string | null = null;
  private elapsed = 0;
  private duration = 0.85;
  private startPos = new THREE.Vector3();
  private endPos = new THREE.Vector3();
  private startTarget = new THREE.Vector3();
  private endTarget = new THREE.Vector3();
  private startFov = 38;
  private endFov = 30;
  private onDone: (() => void) | null = null;

  get state(): DiveState {
    return {
      active: this.sectorId !== null,
      sectorId: this.sectorId,
      progress: this.sectorId ? Math.min(1, this.elapsed / this.duration) : 0,
      duration: this.duration,
    };
  }

  start(
    sectorId: string,
    sectorCenter: THREE.Vector3,
    cameraPos: THREE.Vector3,
    controlsTarget: THREE.Vector3,
    cameraFov: number,
    onDone: () => void,
    duration = 0.85,
  ): void {
    this.sectorId = sectorId;
    this.elapsed = 0;
    this.duration = Math.max(0.1, duration);
    this.startPos.copy(cameraPos);
    this.startTarget.copy(controlsTarget);
    this.endTarget.copy(sectorCenter).add(new THREE.Vector3(0, 0.3, 0));
    this.endPos.copy(sectorCenter).add(new THREE.Vector3(1.2, 3.2, 4.2));
    this.startFov = cameraFov;
    this.endFov = Math.max(26, cameraFov - 8);
    this.onDone = onDone;
  }

  cancel(): void {
    this.sectorId = null;
    this.onDone = null;
  }

  /** Step dive animation; returns true while actively driving the camera. */
  update(
    dt: number,
    camera: { position: THREE.Vector3; fov: number; updateProjectionMatrix(): void },
    controlsTarget: THREE.Vector3,
  ): boolean {
    if (!this.sectorId) return false;
    this.elapsed += Math.max(0, dt);
    const u = easeInOutCubic(this.elapsed / this.duration);
    camera.position.lerpVectors(this.startPos, this.endPos, u);
    controlsTarget.lerpVectors(this.startTarget, this.endTarget, u);
    camera.fov = this.startFov + (this.endFov - this.startFov) * u;
    camera.updateProjectionMatrix();

    if (this.elapsed >= this.duration) {
      const done = this.onDone;
      this.sectorId = null;
      this.onDone = null;
      done?.();
    }
    return true;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The ground

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
function smooth(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
function vnoise(x: number, z: number, seed: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fz = z - zi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = hash2(xi, zi, seed);
  const b = hash2(xi + 1, zi, seed);
  const c = hash2(xi, zi + 1, seed);
  const d = hash2(xi + 1, zi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/**
 * E3 · The shape of a morro, read off its graph: where the foot meets the avenue, where the crest is, how far the
 * favela spreads either side at every height, where the Valão runs and where the Entradas meet the asfalto. The
 * Ladeira Torta comes out as the hill C1 hand-tuned; the Complexo, wider and taller, gets its own.
 */
export class HillFrame {
  /** The graph's uphill midpoint (pos units): world z = (cy − pos.y) · `MORRO_SCALE_Z`. */
  readonly cy: number;
  /** World z of the lowest sectors (the asfalto side, +Z) and of the summit (−Z). */
  readonly zFoot: number;
  readonly zCrest: number;
  /** Ground height at the foot and on the crest (a plaza's top minus its lip). */
  readonly hFoot = 0.6 - 0.12;
  readonly hTop: number;
  /** The heightfield's extent. */
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
  /** Size against the M1 hill (1 on the Ladeira Torta), for the horizon, the city and the camera. */
  readonly kx: number;
  readonly kz: number;
  /** How far the favela itself reaches either side of the middle, and that against the M1 hill's 11.22. */
  readonly halfWidth: number;
  readonly kw: number;
  /** How far past the favela's reach the hill takes to fall to its flank, and the flank to the asfalto. */
  readonly flankIn: number;
  readonly flankOut: number;
  /** The Valão's sector, with its drains either side (null: no Valão on this morro). */
  readonly valao: { x: number; z: number } | null;
  /** Where the Entradas meet the avenue (zebra crossings). */
  readonly entradaX: number[];
  private readonly ez0: number;
  private readonly eStep = 0.25;
  private readonly left: Float32Array;
  private readonly right: Float32Array;

  constructor(graph: MorroGraph) {
    let minY = Infinity;
    let maxY = -Infinity;
    let maxTier = 0;
    for (const s of graph.sectors) {
      minY = Math.min(minY, s.pos[1]);
      maxY = Math.max(maxY, s.pos[1]);
      maxTier = Math.max(maxTier, s.tier);
    }
    this.cy = (minY + maxY) / 2;
    const c = graph.sectors.map((s) => sectorWorldPos(s, new THREE.Vector3(), this.cy));
    this.zFoot = Math.max(...c.map((v) => v.z));
    this.zCrest = Math.min(...c.map((v) => v.z));
    this.hTop = 0.6 + maxTier * TIER_STEP_Y - 0.12;
    const vi = graph.sectors.findIndex((s) => s.kind === 'valao');
    this.valao = vi >= 0 ? { x: c[vi].x, z: c[vi].z } : null;
    this.entradaX = graph.sectors.flatMap((s, i) => (s.kind === 'entrada' ? [c[i].x] : []));

    // How far the favela reaches either side at every height: each plaza holds ground 2.6 past its centre,
    // narrowing away from its own row, then smoothed so the outline winds instead of stepping.
    this.ez0 = this.zCrest;
    const n = Math.ceil((this.zFoot - this.zCrest) / this.eStep) + 1;
    let L = new Float32Array(n);
    let R = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const z = this.ez0 + k * this.eStep;
      let l = Infinity;
      let r = -Infinity;
      for (const v of c) {
        const fall = 0.6 * Math.max(0, Math.abs(z - v.z) - 1.0);
        r = Math.max(r, v.x + 2.6 - fall);
        l = Math.min(l, v.x - 2.6 + fall);
      }
      if (r - l < 6) {
        const m = (l + r) / 2;
        l = m - 3;
        r = m + 3;
      }
      L[k] = l;
      R[k] = r;
    }
    for (let pass = 0; pass < 2; pass++) {
      const L2 = new Float32Array(n);
      const R2 = new Float32Array(n);
      for (let k = 0; k < n; k++) {
        let sl = 0;
        let sr = 0;
        let w = 0;
        for (let j = Math.max(0, k - 8); j <= Math.min(n - 1, k + 8); j++) {
          sl += L[j];
          sr += R[j];
          w++;
        }
        L2[k] = sl / w;
        R2[k] = sr / w;
      }
      L = L2;
      R = R2;
    }
    this.left = L;
    this.right = R;

    // a wider favela gets gentler flanks (and the room for them): the M1 hill keeps C1's
    const halfW = Math.max(-Math.min(...L), Math.max(...R));
    const kw = Math.max(1, halfW / 11.22);
    this.flankIn = 3.0 + 1.6 * (kw - 1);
    this.flankOut = 6.5 + 3.0 * (kw - 1);
    const step = 0.4;
    const xl = Math.min(...L) - this.flankOut - 0.5;
    const xr = Math.max(...R) + this.flankOut + 0.5;
    this.x0 = Math.floor(xl / step) * step;
    this.x1 = Math.ceil(xr / step) * step;
    this.z0 = this.zCrest - 10.2;
    this.z1 = this.zFoot + 2.2;
    this.kx = Math.max(1, Math.max(-this.x0, this.x1) / 19.2);
    this.halfWidth = halfW;
    this.kw = kw;
    this.kz = Math.max(1, (this.zFoot - this.zCrest) / 17.16);
  }

  /** Uphill share: 0 at the foot, 1 on the crest. */
  s(z: number): number {
    return clamp01((this.zFoot - z) / Math.max(1, this.zFoot - this.zCrest));
  }

  /** The favela's left and right reach at `z` (held level past the foot and the crest). */
  edges(z: number): [number, number] {
    const g = clamp01((z - this.ez0) / (this.eStep * (this.left.length - 1))) * (this.left.length - 1);
    const k = Math.min(this.left.length - 2, Math.floor(g));
    const f = g - k;
    if (this.left.length < 2) return [this.left[0], this.right[0]];
    return [this.left[k] + (this.left[k + 1] - this.left[k]) * f, this.right[k] + (this.right[k + 1] - this.right[k]) * f];
  }

  /** How far outside the favela's reach a point is (negative inside). */
  outside(x: number, z: number): number {
    const [l, r] = this.edges(z);
    return Math.max(x - r, l - x);
  }

  /** The Valão's two open drains run downhill either side of the Escadaria do Valão; the pinguelas cross them. */
  channelX(side: -1 | 1, z: number): number {
    const v = this.valao;
    return (v ? v.x : 0) + side * (2.75 + 0.35 * Math.sin((z - (v ? v.z - 0.195 : 0)) * 0.8 + side));
  }

  /** The stretch of z (relative to the Valão) its drains run along. */
  channelAlong(z: number): number {
    if (!this.valao) return 0;
    const dz = z - this.valao.z;
    return smooth(-3.5, -2.5, dz) * (1 - smooth(1.8, 2.8, dz));
  }

  /** 0..1: how deep into a Valão drain a point is. */
  channelWeight(x: number, z: number): number {
    const along = this.channelAlong(z);
    if (along <= 0) return 0;
    const w = Math.max(
      1 - smooth(0.2, 0.75, Math.abs(x - this.channelX(-1, z))),
      1 - smooth(0.2, 0.75, Math.abs(x - this.channelX(1, z))),
    );
    return w * along;
  }

  /** Near a drain's banks (houses keep off them). */
  nearDrain(x: number, z: number, pad: number): boolean {
    if (!this.valao) return false;
    const dz = z - this.valao.z;
    if (dz <= -3.7 || dz >= 3.0) return false;
    return Math.abs(this.channelX(-1, z) - x) < pad || Math.abs(this.channelX(1, z) - x) < pad;
  }
}

/**
 * The morro's ground as a heightfield. The same function places the plazas, the houses, the mata and the paths, and
 * `at()` answers for the triangulated surface exactly as it's drawn, so nothing floats or sinks.
 */
export class MorroGround {
  readonly x0: number;
  readonly z0: number;
  readonly step = 0.4;
  readonly nx: number;
  readonly nz: number;
  readonly h: Float32Array;

  constructor(private centers: readonly THREE.Vector3[], readonly frame: HillFrame) {
    this.x0 = frame.x0;
    this.z0 = frame.z0;
    this.nx = Math.round((frame.x1 - frame.x0) / this.step);
    this.nz = Math.round((frame.z1 - frame.z0) / this.step);
    this.h = new Float32Array((this.nx + 1) * (this.nz + 1));
    for (let j = 0; j <= this.nz; j++) {
      for (let i = 0; i <= this.nx; i++) this.h[j * (this.nx + 1) + i] = this.raw(this.x0 + i * this.step, this.z0 + j * this.step);
    }
  }

  /** Inside the hill's outline (0 on the asfalto and far flanks). */
  hill(x: number, z: number): number {
    return 1 - smooth(-0.6, this.frame.flankIn, this.frame.outside(x, z));
  }

  /** 1 where the favela stands: inside the outline, below the mata on the crest, above the asfalto. */
  inhabited(x: number, z: number): number {
    const f = this.frame;
    return this.hill(x, z) * smooth(f.zCrest - 2.4, f.zCrest - 1.0, z) * (1 - smooth(f.zFoot + 1.2, f.zFoot + 1.8, z));
  }

  /** 0..1: how much of a sector's plaza a point is on (for paving). */
  plaza(x: number, z: number): number {
    let w = 0;
    for (const c of this.centers) w = Math.max(w, 1 - smooth(1.5, 2.3, Math.hypot(x - c.x, z - c.z)));
    return w;
  }

  private raw(x: number, z: number): number {
    const fr = this.frame;
    const s = fr.s(z);
    let h: number;
    if (z >= fr.zFoot) h = fr.hFoot * (1 - smooth(fr.zFoot, fr.zFoot + 1.6, z));
    else if (z >= fr.zCrest) h = fr.hFoot + (fr.hTop - fr.hFoot) * s;
    else {
      // the crest behind the Topo, then the far side falls away
      const k = fr.zCrest - z;
      h = fr.hTop + 1.5 * smooth(0, 4, k) - (fr.hTop + 1.5) * smooth(4.5, 10, k);
    }
    const f = this.hill(x, z);
    const flank = h * 0.34 * (1 - smooth(1.5, fr.flankOut, fr.outside(x, z)));
    h = flank + (h - flank) * f;
    const rough = smooth(0, 0.4, h) * (1 - smooth(fr.zFoot + 0.8, fr.zFoot + 1.6, z));
    h += ((vnoise(x * 0.45 + 3.1, z * 0.45 - 1.7, 11) - 0.5) * 0.4 * f + (vnoise(x * 1.3, z * 1.3, 12) - 0.5) * 0.1) * rough;
    // terraces: retaining walls step the inhabited hill
    const inh = this.inhabited(x, z);
    if (inh > 0) {
      const st = 0.42;
      const q = h / st;
      const k = Math.floor(q);
      h += (st * (k + smooth(0.62, 0.9, q - k)) - h) * inh;
    }
    // the plazas
    for (const c of this.centers) {
      const d = Math.hypot(x - c.x, z - c.z);
      if (d < 2.6) h += (c.y - PAD_LIP - h) * (1 - smooth(1.6, 2.6, d));
    }
    h -= 0.36 * fr.channelWeight(x, z);
    h *= 1 - smooth(fr.zFoot + 1.6, fr.zFoot + 2.2, z);
    return Math.max(0, h);
  }

  private sample(i: number, j: number): number {
    return this.h[j * (this.nx + 1) + i];
  }

  /** Height of the drawn surface (two triangles per cell, split along the 00–11 diagonal). */
  at(x: number, z: number): number {
    const gx = (x - this.x0) / this.step;
    const gz = (z - this.z0) / this.step;
    if (gx < 0 || gz < 0 || gx >= this.nx || gz >= this.nz) return 0;
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const fx = gx - i;
    const fz = gz - j;
    const h00 = this.sample(i, j);
    const h10 = this.sample(i + 1, j);
    const h01 = this.sample(i, j + 1);
    const h11 = this.sample(i + 1, j + 1);
    return fx >= fz ? h00 + (h10 - h00) * fx + (h11 - h10) * fz : h00 + (h11 - h01) * fx + (h01 - h00) * fz;
  }

  /** Flat-shaded terrain: terraces, retaining walls, paving, the Valão's sludge, the mata floor. */
  geometry(): THREE.BufferGeometry {
    const pos: number[] = [];
    const nor: number[] = [];
    const col: number[] = [];
    const C = {
      riser: new THREE.Color('#6d6961'),
      riserDark: new THREE.Color('#545049'),
      rock: new THREE.Color('#4d4237'),
      paving: new THREE.Color('#5c5850'),
      floorA: new THREE.Color('#4f473e'),
      floorB: new THREE.Color('#57524b'),
      mata: new THREE.Color('#1f2b1c'),
      scrub: new THREE.Color('#3d3a2a'),
    };
    const tmp = new THREE.Color();
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const n = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const tri = (p: THREE.Vector3, q: THREE.Vector3, r: THREE.Vector3): void => {
      e1.subVectors(q, p);
      e2.subVectors(r, p);
      n.crossVectors(e1, e2).normalize();
      const cx = (p.x + q.x + r.x) / 3;
      const cz = (p.z + q.z + r.z) / 3;
      const cy = (p.y + q.y + r.y) / 3;
      const inh = this.inhabited(cx, cz);
      const ch = this.frame.channelWeight(cx, cz);
      const zf = this.frame.zFoot;
      const nz = vnoise(cx * 2.1, cz * 2.1, 5);
      if (ch > 0.3) tmp.copy(C.riserDark);
      else if (n.y < 0.72) tmp.copy(inh > 0.4 ? C.riser : C.rock).lerp(C.riserDark, nz * 0.7);
      else if (this.plaza(cx, cz) > 0.5) tmp.copy(C.paving);
      else if (inh > 0.5) tmp.copy(C.floorA).lerp(C.floorB, nz);
      else tmp.copy(cz > zf - 4.6 ? C.scrub : C.mata).lerp(C.mata, cz > zf - 4.6 ? 1 - smooth(zf - 4.6, zf - 1.6, cz) : 0);
      // the foot of each retaining wall sits in its shade
      if (n.y >= 0.72 && this.at(cx, cz - 0.45) - cy > 0.22) tmp.multiplyScalar(0.72);
      tmp.multiplyScalar(0.95 + 0.1 * vnoise(cx * 5.3, cz * 5.3, 6));
      for (const v of [p, q, r]) {
        pos.push(v.x, v.y, v.z);
        nor.push(n.x, n.y, n.z);
        col.push(tmp.r, tmp.g, tmp.b);
      }
    };
    for (let j = 0; j < this.nz; j++) {
      for (let i = 0; i < this.nx; i++) {
        const x0 = this.x0 + i * this.step;
        const z0 = this.z0 + j * this.step;
        const x1 = x0 + this.step;
        const z1 = z0 + this.step;
        a.set(x0, this.sample(i, j), z0);
        b.set(x1, this.sample(i + 1, j + 1), z1);
        c.set(x1, this.sample(i + 1, j), z0);
        tri(a, b, c);
        c.set(x0, this.sample(i, j + 1), z1);
        tri(a, c, b);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return geo;
  }
}

/** Low-poly domes on the horizon: the other morros, hazy by day, studded with lights at night. */
function moundGeometry(cx: number, cz: number, r: number, hgt: number, rnd: () => number, color: THREE.Color): THREE.BufferGeometry {
  const seg = 12;
  const rings = 4;
  const ring: THREE.Vector3[][] = [];
  for (let k = 0; k <= rings; k++) {
    const t = k / rings;
    const row: THREE.Vector3[] = [];
    for (let s = 0; s < seg; s++) {
      const ang = (s / seg) * Math.PI * 2;
      const rr = r * (1 - t) * (0.85 + rnd() * 0.3);
      const y = hgt * (1 - (1 - t) * (1 - t)) * (k === rings ? 1 : 0.9 + rnd() * 0.2);
      row.push(new THREE.Vector3(cx + Math.sin(ang) * rr, y - 0.2, cz + Math.cos(ang) * rr * 0.7));
    }
    ring.push(row);
  }
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const n = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const tri = (p: THREE.Vector3, q: THREE.Vector3, w: THREE.Vector3): void => {
    e1.subVectors(q, p);
    e2.subVectors(w, p);
    n.crossVectors(e1, e2).normalize();
    if (n.y < 0) n.negate();
    const shade = 0.8 + 0.4 * rnd();
    for (const v of [p, q, w]) {
      pos.push(v.x, v.y, v.z);
      nor.push(n.x, n.y, n.z);
      col.push(color.r * shade, color.g * shade, color.b * shade);
    }
  };
  for (let k = 0; k < rings; k++) {
    for (let s = 0; s < seg; s++) {
      const s1 = (s + 1) % seg;
      tri(ring[k][s], ring[k][s1], ring[k + 1][s1]);
      tri(ring[k][s], ring[k + 1][s1], ring[k + 1][s]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

/** A Builder's boxes as plain position/normal/colour (no surface ids), to merge with the terrain. */
function builderGeometry(b: Builder): THREE.BufferGeometry {
  const geo = b.geometry();
  geo.deleteAttribute('aMat');
  return geo;
}

// ---------------------------------------------------------------------------------------------------------------
// Materials and textures (all generated here: no image files, and nothing needs a DOM, so tests can build it)

/** Soft white disc for the light points. */
function glowTexture(size = 64): THREE.DataTexture {
  const px = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size - 0.5;
      const dy = (y + 0.5) / size - 0.5;
      const r = Math.min(1, Math.sqrt(dx * dx + dy * dy) * 2);
      const a = (1 - r) * (1 - r);
      const k = (y * size + x) * 4;
      px[k] = px[k + 1] = px[k + 2] = 255;
      px[k + 3] = Math.round(a * 255);
    }
  }
  const tex = new THREE.DataTexture(px, size, size, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** Map overlay modes for the strategic morro (Age of Civilizations-style choropleth). */
export type StrategicMapMode = 'political' | 'heat' | 'community' | 'economy';

/** Province slots in the shader (the Complexo has 33). */
export const MAX_SECS = 40;
/** Owner code for an Ocupação in the province shader (crews are 1..5, by `FACTIONS` order). */
const OCC_CODE = 9;

interface MorroUniforms {
  uTime: { value: number };
  /** Lit windows (the preset's `windowsLit`). */
  uLit: { value: number };
  /** Street lamps and city lights, 0 by day. */
  uNight: { value: number };
  /** Marching dashes on the order arcs (slowed by "reduzir flashes"). */
  uDash: { value: number };
  /** Calm mode ("reduzir flashes"): 1 stops frontline border pulse. */
  uCalm: { value: number };
  /** 1.0 on political map, stronger on data overlays (heat / community / economy). */
  uModeMix: { value: number };
  /**
   * Per province: XZ centre, owner code (0 neutral, 1..5 the crew by `FACTIONS` order, `OCC_CODE` occupied) and
   * highlight (0 normal, 1 reachable friendly move, 2 reachable attack/ambush, 3 selected), packed in one vec4 so 40
   * provinces fit any phone's uniform budget (0 extra draw calls).
   */
  uSec: { value: THREE.Vector4[] };
  /** Linear RGB fill colour for each province under the active map mode. */
  uSecCol: { value: THREE.Vector3[] };
  /** Where the favela stops: z of the foot's fade (outer, inner) and of the crest's fade (outer, inner). */
  uZB: { value: THREE.Vector4 };
  /** The viewer's owner code (0 for a spectator): only their frontlines pulse. */
  uViewer: { value: number };
  /** How many province slots are in use (the loop stops there). */
  uSecN: { value: number };
}

function makeMorroUniforms(): MorroUniforms {
  return {
    uTime: { value: 0 },
    uLit: { value: 1 },
    uNight: { value: 1 },
    uDash: { value: 0 },
    uCalm: { value: 0 },
    uModeMix: { value: 1 },
    uSec: { value: Array.from({ length: MAX_SECS }, () => new THREE.Vector4(999, 999, 0, 0)) },
    uSecCol: { value: Array.from({ length: MAX_SECS }, () => new THREE.Vector3(0.3, 0.28, 0.25)) },
    uZB: { value: new THREE.Vector4(10.8, 9.0, -10.5, -8.6) },
    uViewer: { value: 0 },
    uSecN: { value: MAX_SECS },
  };
}

/** Shared GLSL Voronoi evaluator: paints contiguous provinces + crisp faction/frontline/selection borders. */
const PROVINCE_GLSL = /* glsl */ `
uniform vec4 uSec[${MAX_SECS}];
uniform vec3 uSecCol[${MAX_SECS}];
uniform vec4 uZB;
uniform float uViewer;
uniform int uSecN;
uniform float uModeMix;
uniform float uCalm;

void evalProvince(
  vec2 p,
  float time,
  out vec3 fillCol,
  out float fillA,
  out vec3 borderCol,
  out float borderA,
  out float mask
) {
  // Subtle organic ridge warp so borders wind naturally across the hillside instead of straight lines.
  vec2 wp = p + vec2(sin(p.y * 0.72 + p.x * 0.34), cos(p.x * 0.68 - p.y * 0.36)) * 0.26;
  float d1 = 1e6;
  float d2 = 1e6;
  vec3 c1 = vec3(0.25);
  float o1 = 0.0;
  float o2 = 0.0;
  float h1 = 0.0;
  float h2 = 0.0;
  for (int i = 0; i < ${MAX_SECS}; i++) {
    if (i >= uSecN) break;
    vec4 sc = uSec[i];
    vec2 diff = wp - sc.xy;
    // Slightly compress Z distance so horizontal neighbour terraces meet cleanly.
    diff.y *= 1.06;
    float d = length(diff);
    if (d < d1) {
      d2 = d1; o2 = o1; h2 = h1;
      d1 = d; c1 = uSecCol[i]; o1 = sc.z; h1 = sc.w;
    } else if (d < d2) {
      d2 = d; o2 = sc.z; h2 = sc.w;
    }
  }
  mask = (1.0 - smoothstep(2.55, 3.65, d1)) * smoothstep(uZB.x, uZB.y, p.y) * smoothstep(uZB.z, uZB.w, p.y);
  fillCol = c1;
  bool owned1 = o1 > 0.5;
  bool occ1 = o1 > ${OCC_CODE - 0.5};
  bool crew1 = owned1 && !occ1;
  bool crew2 = o2 > 0.5 && o2 < ${OCC_CODE - 0.5};
  bool isData = uModeMix > 1.15;
  float baseFill = isData ? 0.56 : (owned1 ? 0.38 : 0.14);
  if (h1 > 2.5) baseFill = max(baseFill, 0.48);
  else if (h1 > 0.5) baseFill = max(baseFill, 0.34);
  if (occ1) {
    float stripe = step(0.54, fract((p.x + p.y) * 1.65));
    fillCol = mix(fillCol * 0.55, vec3(0.75, 0.12, 0.1), stripe * 0.65);
    baseFill = max(baseFill, 0.44);
  }
  fillA = baseFill * mask;

  // Inner province borders + outer hillside perimeter rim for owned / highlighted provinces.
  float gap = d2 - d1;
  float aa = max(0.035, fwidth(gap) * 1.15);
  bool diffOwner = abs(o1 - o2) > 0.25;
  // Every border between two crews is drawn; the viewer's own frontlines burn and pulse.
  bool frontline = crew1 && crew2 && diffOwner
    && (uViewer < 0.5 || abs(o1 - uViewer) < 0.25 || abs(o2 - uViewer) < 0.25);
  float anyHL = max(h1, h2);
  float bw = (frontline || h1 > 2.5 || h2 > 2.5) ? 0.30 : (diffOwner || anyHL > 0.5) ? 0.22 : 0.10;
  float inner = 1.0 - smoothstep(bw - aa, bw + aa, gap);
  float outerW = (h1 > 2.5) ? 0.32 : (owned1 || h1 > 0.5) ? 0.22 : 0.0;
  float outer = outerW > 0.0
    ? smoothstep(2.45 - outerW, 2.45, d1) * (1.0 - smoothstep(2.62, 2.62 + outerW * 0.9, d1))
      * smoothstep(uZB.x, uZB.y + 0.2, p.y) * smoothstep(uZB.z, uZB.w - 0.2, p.y)
    : 0.0;

  float pulse = mix(0.84 + 0.16 * sin(time * 3.2), 1.0, uCalm);
  vec3 bCol = mix(c1 * 1.35 + vec3(0.08), vec3(0.14, 0.13, 0.12), diffOwner ? 0.0 : 0.68);
  float bAlpha = diffOwner ? 0.88 : 0.42;
  if (frontline) {
    bCol = mix(vec3(0.95, 0.32, 0.16), vec3(1.0, 0.78, 0.28), 0.35 * pulse);
    bAlpha = 0.96 * pulse;
  }
  if (h1 > 2.5) {
    bCol = vec3(1.0, 0.82, 0.32);
    bAlpha = 0.98;
  } else if (h1 > 1.5) {
    bCol = vec3(1.0, 0.44, 0.24);
    bAlpha = 0.92 * pulse;
  } else if (h1 > 0.5) {
    bCol = vec3(0.38, 0.82, 1.0);
    bAlpha = 0.88 * pulse;
  }
  // Outer rim inherits this province's colour directly.
  borderCol = bCol;
  borderA = max(inner * bAlpha * mask, outer * (h1 > 0.5 ? 0.92 : 0.72));
}
`;

/** Patched terrain Lambert material: paints contiguous Voronoi province tints and crisp glowing borders (0 extra draws). */
function terrainMaterial(u: MorroUniforms): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = u.uTime;
    sh.uniforms.uNight = u.uNight;
    sh.uniforms.uCalm = u.uCalm;
    sh.uniforms.uModeMix = u.uModeMix;
    sh.uniforms.uSec = u.uSec;
    sh.uniforms.uSecCol = u.uSecCol;
    sh.uniforms.uZB = u.uZB;
    sh.uniforms.uViewer = u.uViewer;
    sh.uniforms.uSecN = u.uSecN;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTWPos;\nvarying vec3 vTWNor;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vTWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vTWNor = normalize(mat3(modelMatrix) * objectNormal);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uTime;
uniform float uNight;
varying vec3 vTWPos;
varying vec3 vTWNor;
vec3 tBorderGlow = vec3(0.0);
${PROVINCE_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  // Keep vertical retaining walls subtle so elevation terraces still pop, paint flat/sloped ground boldly.
  float slope = smoothstep(0.25, 0.82, vTWNor.y);
  vec3 fCol, bCol;
  float fA, bA, msk;
  evalProvince(vTWPos.xz, uTime, fCol, fA, bCol, bA, msk);
  diffuseColor.rgb = mix(diffuseColor.rgb, fCol, fA * (0.45 + 0.55 * slope));
  diffuseColor.rgb = mix(diffuseColor.rgb, bCol, bA * (0.65 + 0.35 * slope));
  // Subtle emissive lift so borders stay crystal clear at Noite / Madrugada without washing out the scene.
  float glowK = mix(0.22, 0.55, uNight);
  tBorderGlow = bCol * bA * glowK + fCol * fA * (uNight * 0.11);
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += tBorderGlow;`);
  };
  mat.customProgramCacheKey = () => 'vulgo-morro-terrain-aoc-v2';
  return mat;
}

/**
 * Favela facades on instanced boxes, drawn in the shader from the box's own size: a concrete slab line at every floor
 * (13 cm of box per floor, ~3 m), windows on a grid, a share of them lit by the time of day, a few blue TVs. The roof
 * is a bare laje with a lighter parapet lip (or fibre-cement, or telha), gently tinted by its AoC province map mode.
 */
function facadeMaterial(u: MorroUniforms): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uLit = u.uLit;
    sh.uniforms.uTime = u.uTime;
    sh.uniforms.uCalm = u.uCalm;
    sh.uniforms.uModeMix = u.uModeMix;
    sh.uniforms.uSec = u.uSec;
    sh.uniforms.uSecCol = u.uSecCol;
    sh.uniforms.uZB = u.uZB;
    sh.uniforms.uViewer = u.uViewer;
    sh.uniforms.uSecN = u.uSecN;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
varying vec3 vFLocal;
varying vec3 vFNor;
varying vec3 vFSize;
varying vec2 vFWXZ;
varying float vFId;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
vFSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
vFId = float(gl_InstanceID);
vFWXZ = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xz;
#else
vFSize = vec3(1.0);
vFId = 0.0;
vFWXZ = (modelMatrix * vec4(position, 1.0)).xz;
#endif
vFLocal = position * vFSize + vec3(0.0, 0.5 * vFSize.y, 0.0);
vFNor = normal;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uLit;
uniform float uTime;
varying vec3 vFLocal;
varying vec3 vFNor;
varying vec3 vFSize;
varying vec2 vFWXZ;
varying float vFId;
vec3 fLit = vec3(0.0);
${PROVINCE_GLSL}
float fHash(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  float seed = vFId * 7.31 + 0.5;
  float stall = 1.0 - step(0.17, vFSize.y);
  if (vFNor.y > 0.5) {
    vec2 hs = 0.5 * vFSize.xz;
    float edge = min(hs.x - abs(vFLocal.x), hs.y - abs(vFLocal.z));
    float lip = 1.0 - smoothstep(0.012, 0.032, edge);
    float r = fHash(vec3(seed, 1.0, 2.0));
    vec3 roof = mix(vec3(0.105, 0.1, 0.092), vec3(0.2, 0.19, 0.172), r);
    if (r > 0.92) roof = vec3(0.26, 0.085, 0.045);
    else if (r > 0.84) roof = vec3(0.13, 0.148, 0.16);
    roof *= 1.0 + 0.75 * lip;
    // AoC territory wash across favela lajes so faction domains read unmistakably from overview.
    vec3 fCol, bCol;
    float fA, bA, msk;
    evalProvince(vFWXZ, uTime, fCol, fA, bCol, bA, msk);
    float roofTint = uModeMix > 1.15 ? 0.78 : 0.52;
    roof = mix(roof, fCol * (0.72 + 0.35 * lip), fA * roofTint);
    roof = mix(roof, bCol, bA * 0.65);
    diffuseColor.rgb = mix(roof, diffuseColor.rgb, stall);
    fLit = bCol * bA * (0.14 + 0.25 * uLit) + fCol * fA * (uModeMix > 1.15 ? 0.12 : 0.04);
  } else if (vFNor.y < -0.5) {
    diffuseColor.rgb *= 0.2;
  } else if (stall < 0.5) {
    float u = abs(vFNor.x) > 0.5 ? vFLocal.z : vFLocal.x;
    float face = vFNor.x * 2.0 + vFNor.z * 3.0 + 4.0;
    float fy = vFLocal.y / 0.13;
    float cu = u / 0.115 + 0.5;
    float fl = floor(fy);
    float fv = fract(fy);
    float cl = floor(cu);
    float fu = fract(cu);
    float aa = max(fwidth(fy), fwidth(cu));
    float detail = 1.0 - smoothstep(0.3, 0.7, aa);
    float w = min(aa, 0.2);
    vec3 wall = diffuseColor.rgb * (0.84 + 0.3 * fHash(vec3(fl, seed, 3.0)));
    wall *= 0.7 + 0.3 * smoothstep(0.0, 0.2, vFLocal.y);
    // no baked AO on the minis: at night the walls sink back so the lit windows carry them
    wall *= mix(1.0, 0.72, smoothstep(0.3, 1.0, uLit));
    float slab = 1.0 - smoothstep(0.1, 0.1 + w, fv);
    wall = mix(wall, vec3(0.15, 0.145, 0.135), slab * 0.85 * detail);
    float wh = fHash(vec3(cl + face * 17.0, fl, seed));
    float hasWin = step(0.2, fHash(vec3(cl, fl + 5.0, seed + face)));
    float wx = smoothstep(0.27 - w, 0.27 + w, fu) * (1.0 - smoothstep(0.73 - w, 0.73 + w, fu));
    float wy = smoothstep(0.34 - w, 0.34 + w, fv) * (1.0 - smoothstep(0.82 - w, 0.82 + w, fv));
    float win = wx * wy * hasWin * detail;
    float lit = step(wh, uLit * 0.5);
    vec3 warm = mix(vec3(1.0, 0.56, 0.2), vec3(1.0, 0.78, 0.46), fHash(vec3(wh, 2.0, seed)));
    if (wh < uLit * 0.06) warm = vec3(0.42, 0.6, 1.0) * (0.55 + 0.45 * step(0.5, fract(uTime * 1.3 + wh * 37.0)));
    vec3 dark = mix(wall * 0.42, vec3(0.018, 0.02, 0.024), smoothstep(0.1, 0.6, uLit));
    diffuseColor.rgb = mix(wall, dark, win);
    fLit = warm * (win * lit + (1.0 - detail) * uLit * 0.07);
  }
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += fLit * (0.45 + 1.8 * uLit);`);
  };
  mat.customProgramCacheKey = () => 'vulgo-morro-facade-aoc-v3';
  return mat;
}

/** World-sized additive light points; `aNight` points fade out by day. */
function glowMaterial(tex: THREE.Texture, u: MorroUniforms): THREE.PointsMaterial {
  const mat = new THREE.PointsMaterial({
    size: 1,
    map: tex,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    fog: false,
  });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = u.uNight;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;\nattribute float aSize;\nattribute float aNight;\nvarying float vA;')
      .replace('gl_PointSize = size;', 'gl_PointSize = size * aSize * projectionMatrix[1][1];')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvA = mix(1.0, uNight, aNight);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vA;')
      .replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\ndiffuseColor.a *= vA;');
  };
  mat.customProgramCacheKey = () => 'vulgo-morro-glow-v1';
  return mat;
}

/** Order arcs: marching dashes along `aDist` (negative = solid: arrowheads and the dark under-stroke). */
function arcMaterial(u: MorroUniforms): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uDash = u.uDash;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aDist;\nvarying float vDist;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDist = aDist;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uDash;\nvarying float vDist;')
      .replace('#include <color_fragment>', `#include <color_fragment>
if (vDist >= 0.0) {
  float m = fract(vDist * 1.7 - uDash * 1.4);
  diffuseColor.a *= 0.4 + 0.6 * smoothstep(0.0, 0.08, m) * (1.0 - smoothstep(0.55, 0.63, m));
}`);
  };
  mat.customProgramCacheKey = () => 'vulgo-morro-arc-v1';
  return mat;
}

// ---------------------------------------------------------------------------------------------------------------
// Small geometries

function hexCorner(r: number, i: number): [number, number] {
  const a = (i * Math.PI) / 3;
  return [Math.sin(a) * r, Math.cos(a) * r];
}

/** The plaza: a hex slab, paved top and a concrete retaining wall darkening toward its foot. Top at y = 0. */
function padGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(1.66, 1.76, 0.9, 6, 2);
  geo.translate(0, -0.45, 0);
  const top = new THREE.Color('#8f8a80');
  const side = new THREE.Color('#77736a');
  const foot = new THREE.Color('#3f3c37');
  const p = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const col: number[] = [];
  const tmp = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    if (nrm.getY(i) > 0.5) tmp.copy(top);
    else if (nrm.getY(i) < -0.5) tmp.copy(foot);
    else tmp.copy(foot).lerp(side, clamp01(1 + p.getY(i) / 0.45));
    col.push(tmp.r, tmp.g, tmp.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

/** Territory overlay: a translucent fill and a crisp hex border, drawn just above the plaza. RGBA vertex colours. */
function overlayGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const v = (x: number, z: number, a: number): void => {
    pos.push(x, 0, z);
    col.push(1, 1, 1, a);
  };
  for (let i = 0; i < 6; i++) {
    const [ax, az] = hexCorner(1.44, i);
    const [bx, bz] = hexCorner(1.44, i + 1);
    const [cx, cz] = hexCorner(1.64, i);
    const [dx, dz] = hexCorner(1.64, i + 1);
    v(0, 0, 0.05); v(ax, az, 0.32); v(bx, bz, 0.32);
    v(ax, az, 0.95); v(cx, cz, 0.95); v(dx, dz, 0.95);
    v(ax, az, 0.95); v(dx, dz, 0.95); v(bx, bz, 0.95);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  return geo;
}

/** A soft round band (radius 1), for heat halos, the selection glow and the baile's sound waves. */
function softRingGeometry(seg = 40): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const radii = [0.8, 1.0, 1.2];
  const alpha = [0, 1, 0];
  for (let s = 0; s < seg; s++) {
    const a0 = (s / seg) * Math.PI * 2;
    const a1 = ((s + 1) / seg) * Math.PI * 2;
    for (let k = 0; k < 2; k++) {
      const p = (r: number, a: number, al: number): void => {
        pos.push(Math.sin(a) * r, 0, Math.cos(a) * r);
        col.push(1, 1, 1, al);
      };
      p(radii[k], a0, alpha[k]); p(radii[k + 1], a0, alpha[k + 1]); p(radii[k + 1], a1, alpha[k + 1]);
      p(radii[k], a0, alpha[k]); p(radii[k + 1], a1, alpha[k + 1]); p(radii[k], a1, alpha[k]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  return geo;
}

/** A searchlight beam: apex at the origin, a unit-radius mouth at y = −1, brightest near the lamp. */
function beamGeometry(): THREE.BufferGeometry {
  const geo = new THREE.ConeGeometry(1, 1, 18, 1, true);
  geo.translate(0, -0.5, 0);
  const p = geo.attributes.position;
  const col: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const a = 0.05 + 0.5 * clamp01(1 + p.getY(i));
    col.push(1, 1, 1, a);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  return geo;
}

/** A weathered Kombi (front = +X), about 0.6 long: the Carregamento's van. */
function kombiGeometry(): THREE.BufferGeometry {
  const b = new Builder();
  const lower = new THREE.Color('#c9bfa6');
  const upper = new THREE.Color('#e2ddd1');
  const glass = new THREE.Color('#151a20');
  const tyre = new THREE.Color('#111112');
  const rack = new THREE.Color('#6b4a2e');
  const cargo = new THREE.Color('#4f5a3c');
  b.box(-0.3, 0.05, -0.13, 0.3, 0.15, 0.13, lower, lower, 0.8);
  b.box(-0.3, 0.15, -0.13, 0.27, 0.27, 0.13, upper, upper, 0.95);
  b.box(0.26, 0.17, -0.112, 0.3, 0.25, 0.112, glass, glass, 1);
  b.box(-0.25, 0.18, -0.136, 0.2, 0.245, 0.136, glass, glass, 1);
  for (const [x, z] of [[-0.19, -0.13], [0.19, -0.13], [-0.19, 0.13], [0.19, 0.13]] as const) {
    b.box(x - 0.05, 0.0, z - 0.02, x + 0.05, 0.1, z + 0.02, tyre, tyre, 1);
  }
  b.box(-0.22, 0.27, -0.1, 0.18, 0.29, 0.1, rack, rack, 1);
  b.box(-0.18, 0.29, -0.08, 0.08, 0.36, 0.08, cargo, cargo, 0.85);
  return builderGeometry(b);
}

/** A clump of canopy: three low-poly blobs, darker underneath. */
function canopyGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const blobs: Array<[number, number, number, number]> = [
    [0, 0.52, 0, 0.64],
    [0.42, 0.4, -0.1, 0.46],
  ];
  for (const [x, y, z, r] of blobs) {
    const g = new THREE.IcosahedronGeometry(r, 0);
    g.translate(x, y, z);
    parts.push(g);
  }
  const geo = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  const p = geo.attributes.position;
  const col: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const k = 0.55 + 0.45 * clamp01(p.getY(i) / 1.1);
    col.push(k, k, k);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo.index ? geo.toNonIndexed() : geo;
}

function tankGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.5, 0.5, 1, 8, 1);
  geo.translate(0, 0.5, 0);
  const nrm = geo.attributes.normal;
  const p = geo.attributes.position;
  const col: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const k = nrm.getY(i) > 0.5 ? 0.66 : 0.72 + 0.28 * p.getY(i);
    col.push(k, k, k);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

// ---------------------------------------------------------------------------------------------------------------

export interface MiniHouse {
  x: number;
  z: number;
  /** Base height (sunk a little into the slope). */
  y: number;
  sx: number;
  sy: number;
  sz: number;
  rot: number;
  /** Sector index for plaza houses, −1 for the favela in between and the city. */
  sector: number;
  /** Grows a floor per Puxadinho level. */
  grow: boolean;
  /** Stacked on another house (index): follows its roof as it grows. */
  on: number;
  color: THREE.Color;
}

interface MiniTank {
  /** House it sits on (−1: free-standing, at `y`). */
  house: number;
  ox: number;
  oz: number;
  y: number;
  r: number;
  h: number;
  color: THREE.Color;
}

interface KombiSlot {
  pos: THREE.Vector3;
  yaw: number;
  faction: FactionId;
}

/** The neighbouring morros right beside this one (x, z, radius, height): wooded, so the mata grows on them. */
const NEAR_MOUNDS: Array<[number, number, number, number]> = [[-31, -13, 13, 6.5], [31, -11, 13, 7], [-26, -30, 14, 9], [27, -30, 14, 8.5]];

/** A horizon point laid out around the M1 hill, moved out to fit this one (identity on the Ladeira Torta). */
function horizonX(f: HillFrame, x: number): number {
  return x * f.kx;
}
function horizonZ(f: HillFrame, z: number): number {
  const zc = (f.zFoot + f.zCrest) / 2;
  return z <= 8.58 ? zc + z * f.kz : f.zFoot + (z - 8.58);
}

/** The overview camera's offset from its target on the Ladeira Torta (scaled up for a bigger morro). */
const OVERVIEW_OFFSET = new THREE.Vector3(0.5, 13.9, 23);

/** Light points that move or blink, updated every frame after the static ones. */
const DYN_POINTS = 64;
const MAX_KOMBIS = 4;
const BAILE_WAVES = 3;
const MAX_BAILES = 2;

export class StrategicView {
  readonly group = new THREE.Group();
  readonly graph: MorroGraph;
  readonly dive = new DiveController();
  readonly drawCalls: number;
  /** The ground, for anything that needs to stand on the hill. */
  readonly ground: MorroGround;
  /** The hill's shape, read off the graph. */
  readonly frame: HillFrame;
  /** How many houses the favela, the plazas and the city came to (for tests and `?perf=1`). */
  readonly houseCount: number;

  private sectorCenters: THREE.Vector3[] = [];
  private sectorIndexById = new Map<string, number>();
  private uniforms: MorroUniforms = makeMorroUniforms();
  private glowTex: THREE.DataTexture;
  private terrainMesh: THREE.Mesh;
  private terraceMesh: THREE.InstancedMesh;
  private housesMesh: THREE.InstancedMesh;
  private tanksMesh: THREE.InstancedMesh;
  private overlayMesh: THREE.InstancedMesh;
  private ringsMesh: THREE.InstancedMesh;
  private beamMesh: THREE.InstancedMesh;
  private kombiMesh: THREE.InstancedMesh;
  private kiteMesh: THREE.InstancedMesh;
  private kiteLineGeo: THREE.BufferGeometry;
  private kiteLinePos: Float32Array;
  private linkMesh: THREE.Mesh;
  private orderMesh: THREE.Mesh;
  private points: THREE.Points;
  private staticPoints: number;
  /** Every house (plazas, favela, city), in instance order. Read-only outside. */
  readonly houses: MiniHouse[] = [];
  private tanks: MiniTank[] = [];
  private flags: Array<{ sector: number; pole: THREE.Vector3 }> = [];
  private antennaTip = new THREE.Vector3();
  private kiteOwner: Array<FactionId | null> = [];
  private sectorOwner: Array<FactionId | null> = [];
  private sectorHeat: number[] = [];
  private sectorComunidade: number[] = [];
  private sectorOccupied: boolean[] = [];
  private _mapMode: StrategicMapMode = 'political';
  private viewerFaction: FactionId | null = null;
  private moveTargets = new Set<string>();
  private attackTargets = new Set<string>();
  private bailes: number[] = [];
  private kombis: KombiSlot[] = [];
  private selectedSectorId: string | null = null;
  private night = true;
  private calm = false;
  private raycaster = new THREE.Raycaster();
  private tmpMat = new THREE.Matrix4();
  private tmpPos = new THREE.Vector3();
  private tmpQuat = new THREE.Quaternion();
  private tmpScale = new THREE.Vector3();
  private tmpEuler = new THREE.Euler();
  private tmpColor = new THREE.Color();
  private tmpDir = new THREE.Vector3();

  constructor(graph: MorroGraph = MORRO_LADEIRA_TORTA) {
    this.graph = graph;
    const rnd = visRng(701);
    this.frame = new HillFrame(graph);
    const fr = this.frame;
    this.uniforms.uSecN.value = Math.min(MAX_SECS, graph.sectors.length);
    this.uniforms.uZB.value.set(fr.zFoot + 2.22, fr.zFoot + 0.42, fr.zCrest - 1.92, fr.zCrest - 0.02);

    graph.sectors.forEach((s, i) => {
      const c = sectorWorldPos(s, new THREE.Vector3(), fr.cy);
      this.sectorCenters.push(c);
      this.sectorIndexById.set(s.id, i);
      this.kiteOwner.push(s.startOwner);
      this.sectorOwner.push(s.startOwner);
      this.sectorHeat.push(10);
      this.sectorComunidade.push(58);
      this.sectorOccupied.push(false);
      if (i < MAX_SECS) this.uniforms.uSec.value[i].set(c.x, c.z, 0, 0);
    });
    this.ground = new MorroGround(this.sectorCenters, fr);
    this.glowTex = glowTexture();

    // 1. The hill, the asfalto, the horizon and every static prop (one mesh, AoC Voronoi province border shader)
    const lampPoints: Array<{ p: THREE.Vector3; size: number; color: THREE.Color; night: number }> = [];
    const terrain = new THREE.Mesh(this.buildTerrain(rnd, lampPoints), terrainMaterial(this.uniforms));
    terrain.receiveShadow = true;
    this.terrainMesh = terrain;
    this.group.add(terrain);
    this.refreshProvinceUniforms();

    // 2. The plazas: one hex slab per sector, the raycast pick target
    this.terraceMesh = new THREE.InstancedMesh(padGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), graph.sectors.length);
    this.terraceMesh.receiveShadow = true;
    this.sectorCenters.forEach((c, i) => {
      this.terraceMesh.setMatrixAt(i, this.tmpMat.makeTranslation(c.x, c.y, c.z));
      this.terraceMesh.setColorAt(i, this.padTint(graph.sectors[i].startOwner, false));
    });
    this.terraceMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.terraceMesh);

    // 3. Houses: the plazas' landmarks, the favela in between, the city below (one instanced mesh, facade shader)
    graph.sectors.forEach((s, i) => this.plazaHouses(s, i, rnd));
    this.fillFavela(rnd);
    this.fillCity(rnd);
    this.houseCount = this.houses.length;
    this.housesMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), facadeMaterial(this.uniforms), this.houses.length);
    this.housesMesh.castShadow = true;
    this.housesMesh.receiveShadow = true;
    this.houses.forEach((h, i) => this.housesMesh.setColorAt(i, h.color));

    // 4. Caixas d'água on the lajes (and the Mirante's big one)
    this.tanksMesh = new THREE.InstancedMesh(tankGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), Math.max(1, this.tanks.length));
    this.tanksMesh.receiveShadow = true;
    this.tanks.forEach((tk, i) => this.tanksMesh.setColorAt(i, tk.color));
    this.updateHouseMatrices(new Array(graph.sectors.length).fill(0));
    this.group.add(this.housesMesh, this.tanksMesh);

    // 5. Mata Atlântica on the crest and the flanks
    this.group.add(this.buildMata(rnd));

    // 6. Territory overlay (fill + border) and 7. soft glow rings (heat, selection, baile waves)
    this.overlayMesh = new THREE.InstancedMesh(
      overlayGeometry(),
      new THREE.MeshBasicMaterial({
        vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, forceSinglePass: true,
      }),
      graph.sectors.length,
    );
    this.overlayMesh.renderOrder = 1;
    this.sectorCenters.forEach((c, i) => {
      this.overlayMesh.setMatrixAt(i, this.tmpMat.makeTranslation(c.x, c.y + 0.022, c.z));
      this.overlayMesh.setColorAt(i, NEUTRAL_RING);
    });
    this.overlayMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.overlayMesh);

    this.ringsMesh = new THREE.InstancedMesh(
      softRingGeometry(),
      new THREE.MeshBasicMaterial({
        vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending, forceSinglePass: true,
      }),
      graph.sectors.length + MAX_BAILES * BAILE_WAVES,
    );
    this.ringsMesh.renderOrder = 2;
    for (let i = 0; i < this.ringsMesh.count; i++) this.ringsMesh.setColorAt(i, BLACK);
    this.group.add(this.ringsMesh);

    // 8. Link ribbons (rebuilt on sync) and 9. order arcs
    this.linkMesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({
        vertexColors: true, toneMapped: false, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }),
    );
    this.linkMesh.renderOrder = 1;
    this.rebuildLinks(null);
    this.group.add(this.linkMesh);

    this.orderMesh = new THREE.Mesh(new THREE.BufferGeometry(), arcMaterial(this.uniforms));
    this.orderMesh.renderOrder = 10;
    this.orderMesh.frustumCulled = false;
    this.orderMesh.visible = false;
    this.group.add(this.orderMesh);

    // 10. Pipas over owned sectors + faction flags on the Bocas and the Topo, and 11. their strings and tails
    const kiteGeo = new THREE.PlaneGeometry(0.44, 0.56);
    this.kiteMesh = new THREE.InstancedMesh(
      kiteGeo,
      new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide, toneMapped: false }),
      graph.sectors.length + this.flags.length,
    );
    this.kiteMesh.frustumCulled = false;
    this.group.add(this.kiteMesh);
    this.kiteLinePos = new Float32Array(graph.sectors.length * 24);
    this.kiteLineGeo = new THREE.BufferGeometry();
    this.kiteLineGeo.setAttribute('position', new THREE.BufferAttribute(this.kiteLinePos, 3));
    const kiteLines = new THREE.LineSegments(
      this.kiteLineGeo,
      new THREE.LineBasicMaterial({ color: '#d8d4cc', transparent: true, opacity: 0.45 }),
    );
    kiteLines.frustumCulled = false;
    this.group.add(kiteLines);

    // 12. Light points: static lamps, city and far morros, then the dynamic slots
    this.staticPoints = lampPoints.length;
    const total = lampPoints.length + DYN_POINTS;
    const pPos = new Float32Array(total * 3);
    const pCol = new Float32Array(total * 3);
    const pSize = new Float32Array(total);
    const pNight = new Float32Array(total);
    lampPoints.forEach((lp, i) => {
      pPos.set([lp.p.x, lp.p.y, lp.p.z], i * 3);
      pCol.set([lp.color.r, lp.color.g, lp.color.b], i * 3);
      pSize[i] = lp.size;
      pNight[i] = lp.night;
    });
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
    pGeo.setAttribute('aSize', new THREE.BufferAttribute(pSize, 1));
    pGeo.setAttribute('aNight', new THREE.BufferAttribute(pNight, 1));
    this.points = new THREE.Points(pGeo, glowMaterial(this.glowTex, this.uniforms));
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    this.group.add(this.points);

    // 13. Searchlight beams over occupied sectors
    this.beamMesh = new THREE.InstancedMesh(
      beamGeometry(),
      new THREE.MeshBasicMaterial({
        vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending, forceSinglePass: true,
      }),
      graph.sectors.length,
    );
    this.beamMesh.frustumCulled = false;
    this.beamMesh.renderOrder = 4;
    this.beamMesh.count = 0;
    this.beamMesh.visible = false;
    this.group.add(this.beamMesh);

    // 14. Carregamento kombis
    this.kombiMesh = new THREE.InstancedMesh(kombiGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), MAX_KOMBIS);
    this.kombiMesh.frustumCulled = false;
    this.kombiMesh.count = 0;
    this.kombiMesh.visible = false;
    this.group.add(this.kombiMesh);

    this.update(0);
    // Count actual renderable children for budget testing
    this.drawCalls = this.group.children.length;
  }

  // ---- construction ------------------------------------------------------------------------------------------

  private buildTerrain(
    rnd: () => number,
    lamps: Array<{ p: THREE.Vector3; size: number; color: THREE.Color; night: number }>,
  ): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [this.ground.geometry()];
    const b = new Builder();
    const metal = new THREE.Color('#2a2b2e');
    const asphalt = new THREE.Color('#202125');
    const curb = new THREE.Color('#6d6a64');
    const paint = new THREE.Color('#d8cfa8');
    const city = new THREE.Color('#2f2e2b');
    const sodium = PAL.sodium;

    // the city floor under everything, then the avenue at the foot of the morro
    const fr = this.frame;
    const za = fr.zFoot + 2.22;
    const R = 170 * fr.kx;
    b.box(-R, -0.4, -R + fr.zFoot, R, -0.05, R + fr.zFoot, city, city, 1);
    b.box(-R, -0.05, za, R, 0.0, za + 2.6, curb, curb, 1);
    b.box(-R, -0.05, za + 0.2, R, 0.012, za + 2.1, asphalt, asphalt, 1);
    for (let x = -60 * fr.kx; x < 60 * fr.kx; x += 0.9) b.box(x, 0.012, za + 1.12, x + 0.4, 0.016, za + 1.18, paint, paint, 1);
    // zebra crossings where the Entradas meet the avenue
    for (const ex of fr.entradaX) {
      for (let k = 0; k < 6; k++) {
        const x = ex - 0.55 + k * 0.2;
        b.box(x, 0.012, za + 0.25, x + 0.1, 0.016, za + 2.05, paint, paint, 1);
      }
    }
    // avenue lamps on both kerbs
    for (let x = -40 * fr.kx; x <= 40 * fr.kx; x += 2.4) {
      for (const [z, arm] of [[za + 0.12, 0.16], [za + 2.48, -0.16]] as const) {
        b.box(x - 0.025, 0, z - 0.025, x + 0.025, 0.62, z + 0.025, metal, metal, 1);
        b.box(x - 0.02, 0.6, Math.min(z, z + arm), x + 0.02, 0.625, Math.max(z, z + arm), metal, metal, 1);
        lamps.push({ p: new THREE.Vector3(x, 0.6, z + arm), size: 0.95, color: sodium, night: 1 });
        lamps.push({ p: new THREE.Vector3(x, 0.05, z + arm * 3), size: 2.6, color: sodium.clone().multiplyScalar(0.28), night: 1 });
      }
    }

    // the Topo's radio mast, with its crossbars
    const topo = this.sectorIndexById.get(topoIdOf(this.graph) ?? '');
    if (topo !== undefined) {
      const c = this.sectorCenters[topo];
      const mx = c.x + 0.35;
      const mz = c.z - 0.25;
      const mast = new THREE.Color('#9ea4b0');
      const segs = 4;
      for (let k = 0; k < segs; k++) {
        const w = 0.11 - k * 0.022;
        b.box(mx - w, c.y + k * 0.58, mz - w, mx + w, c.y + (k + 1) * 0.58, mz + w, mast, mast, 0.9);
        b.box(mx - w - 0.12, c.y + (k + 1) * 0.58 - 0.03, mz - 0.012, mx + w + 0.12, c.y + (k + 1) * 0.58, mz + 0.012, mast, mast, 1);
      }
      b.box(mx + 0.02, c.y + 1.6, mz - 0.07, mx + 0.1, c.y + 1.78, mz + 0.07, mast, mast, 1);
      this.antennaTip.set(mx, c.y + segs * 0.58 + 0.06, mz);
      this.flags.push({ sector: topo, pole: new THREE.Vector3(c.x - 0.75, c.y, c.z + 0.55) });
    }
    // the Mirantes' water tower legs (the tank itself is a caixa d'água instance)
    for (const ms of this.graph.sectors) {
      if (ms.kind !== 'mirante') continue;
      const c = this.sectorCenters[this.sectorIndexById.get(ms.id)!];
      const leg = new THREE.Color('#77736b');
      for (const [ox, oz] of [[-0.26, -0.26], [0.26, -0.26], [-0.26, 0.26], [0.26, 0.26]] as const) {
        b.box(c.x + ox - 0.045, c.y, c.z + oz - 0.045, c.x + ox + 0.045, c.y + 0.62, c.z + oz + 0.045, leg, leg, 0.8);
      }
      b.box(c.x - 0.3, c.y + 0.3, c.z - 0.3, c.x + 0.3, c.y + 0.34, c.z + 0.3, leg, leg, 1);
      this.tanks.push({ house: -1, ox: c.x, oz: c.z, y: c.y + 0.62, r: 0.42, h: 0.46, color: new THREE.Color('#6d8796') });
    }
    // the Quadra: a painted court with its lines and a two-step arquibancada
    for (const s of this.graph.sectors) {
      if (s.kind !== 'quadra') continue;
      const c = this.sectorCenters[this.sectorIndexById.get(s.id)!];
      const court = new THREE.Color('#2f6a58');
      const line = new THREE.Color('#cfd2c8');
      const y = c.y;
      b.box(c.x - 0.66, y, c.z - 0.36, c.x + 0.66, y + 0.012, c.z + 0.44, court, court, 1);
      const L = (x0: number, z0: number, x1: number, z1: number): void => b.box(c.x + x0, y + 0.012, c.z + z0, c.x + x1, y + 0.016, c.z + z1, line, line, 1);
      L(-0.6, -0.3, 0.6, -0.28); L(-0.6, 0.36, 0.6, 0.38); L(-0.6, -0.3, -0.58, 0.38); L(0.58, -0.3, 0.6, 0.38); L(-0.01, -0.3, 0.01, 0.38);
      L(-0.6, -0.08, -0.48, -0.06); L(-0.6, 0.14, -0.48, 0.16); L(-0.5, -0.08, -0.48, 0.16);
      L(0.48, -0.08, 0.6, -0.06); L(0.48, 0.14, 0.6, 0.16); L(0.48, -0.08, 0.5, 0.16);
      const conc = new THREE.Color('#8a857b');
      b.box(c.x - 0.66, y, c.z - 0.6, c.x + 0.66, y + 0.08, c.z - 0.46, conc, conc, 0.8);
      b.box(c.x - 0.66, y, c.z - 0.74, c.x + 0.66, y + 0.16, c.z - 0.6, conc, conc, 0.8);
    }
    // flag poles on the Bocas
    for (const s of this.graph.sectors) {
      if (s.kind !== 'boca') continue;
      const i = this.sectorIndexById.get(s.id)!;
      const c = this.sectorCenters[i];
      this.flags.push({ sector: i, pole: new THREE.Vector3(c.x + (c.x < 0 ? 1.0 : -1.0), c.y, c.z + 0.8) });
    }
    const poleCol = new THREE.Color('#3a3b3e');
    for (const f of this.flags) b.box(f.pole.x - 0.018, f.pole.y, f.pole.z - 0.018, f.pole.x + 0.018, f.pole.y + 1.0, f.pole.z + 0.018, poleCol, poleCol, 1);

    // sodium lamps hung along the paths
    for (const l of this.graph.links) {
      if (l.hidden || !LINK_STYLE[l.kind].lamps) continue;
      const path = this.linkPath(l);
      if (!path) continue;
      for (let s = 0.7; s < path.len - 0.3; s += 1.5) {
        const p = path.at(s, this.tmpPos);
        lamps.push({ p: new THREE.Vector3(p.x - path.dz * 0.24, p.y + 0.42, p.z + path.dx * 0.24), size: 0.55, color: sodium, night: 1 });
      }
    }
    parts.push(builderGeometry(b));
    parts.push(this.drainGeometry());

    // the horizon: other morros all around, their lights scattered over them at night
    const far = new THREE.Color('#1f2a25');
    const mounds: Array<[number, number, number, number]> = [
      ...NEAR_MOUNDS,
      [-70, -60, 28, 15], [-28, -78, 26, 12], [18, -70, 30, 17], [62, -58, 26, 13], [95, -80, 30, 11],
      [-100, -75, 30, 10], [-55, -18, 14, 7], [52, -12, 15, 8], [-62, 18, 12, 5], [66, 22, 12, 5],
    ];
    const lightCols = [sodium, new THREE.Color('#ffd7a0'), new THREE.Color('#fff2dc'), new THREE.Color('#ff9f5a')];
    for (const [mx0, mz0, r, hgt] of mounds) {
      const cx = horizonX(fr, mx0);
      const cz = horizonZ(fr, mz0);
      parts.push(moundGeometry(cx, cz, r, hgt, rnd, far));
      const n = Math.round(r * 6);
      for (let k = 0; k < n; k++) {
        const ang = rnd() * Math.PI * 2;
        const t = Math.sqrt(rnd()) * 0.85;
        const y = hgt * (1 - t * t) * 0.92 + 0.3;
        if (y < hgt * 0.15) continue;
        lamps.push({
          p: new THREE.Vector3(cx + Math.sin(ang) * r * t, y, cz + Math.cos(ang) * r * t * 0.7 + 2),
          size: 0.4 + rnd() * 0.25,
          color: lightCols[Math.floor(rnd() * lightCols.length)],
          night: 1,
        });
      }
    }
    // the city's street lights, in a grid beyond the hill
    for (let k = 0; k < Math.round(700 * fr.kx); k++) {
      const x = (rnd() - 0.5) * 100 * fr.kx;
      const z = fr.zFoot - 5.58 + rnd() * 40;
      if (z < fr.zFoot + 5.4 && fr.outside(x, z) < 6) continue;
      lamps.push({ p: new THREE.Vector3(Math.round(x / 3) * 3, 0.25 + rnd() * 0.4, z), size: 0.34, color: lightCols[k % lightCols.length], night: 1 });
    }

    const geo = mergeGeometries(parts);
    for (const p of parts) p.dispose();
    return geo;
  }

  /** The Valão's water: a dark, still ribbon down the middle of each drain, with a pale scum line at the edges. */
  private drainGeometry(): THREE.BufferGeometry {
    const pos: number[] = [];
    const nor: number[] = [];
    const col: number[] = [];
    const water = new THREE.Color('#1c2b28');
    const scum = new THREE.Color('#4a5446');
    const fr = this.frame;
    for (const side of fr.valao ? ([-1, 1] as const) : []) {
      for (let z = fr.valao!.z - 3.195; z < fr.valao!.z + 2.505; z += 0.1) {
        const z1 = z + 0.1;
        for (const [w0, w1, c] of [[-0.24, 0.24, water], [-0.3, -0.24, scum], [0.24, 0.3, scum]] as const) {
          const xa = fr.channelX(side, z);
          const xb = fr.channelX(side, z1);
          const ya = this.ground.at(xa, z) + 0.035;
          const yb = this.ground.at(xb, z1) + 0.035;
          const q = [[xa + w0, ya, z], [xa + w1, ya, z], [xb + w1, yb, z1], [xa + w0, ya, z], [xb + w1, yb, z1], [xb + w0, yb, z1]];
          for (const v of q) {
            pos.push(v[0], v[1], v[2]);
            nor.push(0, 1, 0);
            col.push(c.r, c.g, c.b);
          }
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return geo;
  }

  /** Plaza tint: concrete with a hint of the owner's colour (darker under an Ocupação). */
  private padTint(owner: FactionId | null, occupied: boolean): THREE.Color {
    const c = new THREE.Color(1, 1, 1);
    if (occupied) return c.setRGB(0.55, 0.56, 0.6);
    if (owner) c.lerp(FACTION_COLOR[owner], 0.16);
    return c;
  }

  private addHouse(h: Omit<MiniHouse, 'on'> & { on?: number }, tankChance: number, rnd: () => number): number {
    const idx = this.houses.length;
    this.houses.push({ ...h, on: h.on ?? -1 });
    if (h.sy > 0.22 && rnd() < tankChance) {
      const r = 0.06 + rnd() * 0.03;
      this.tanks.push({
        house: idx,
        ox: (rnd() - 0.5) * Math.max(0, h.sx - 2 * r - 0.04),
        oz: (rnd() - 0.5) * Math.max(0, h.sz - 2 * r - 0.04),
        y: 0,
        r,
        h: r * 1.5,
        color: TANK_BLUE,
      });
    }
    return idx;
  }

  /** The houses on a sector's plaza, laid out by what the sector is. */
  private plazaHouses(s: SectorDef, idx: number, rnd: () => number): void {
    const c = this.sectorCenters[idx];
    const tone = (): THREE.Color => HOUSE_TONES[Math.floor(rnd() * HOUSE_TONES.length)];
    const ring = (n: number, r0: number, r1: number, a0: number, a1: number, h0: number, h1: number, s0: number, s1: number, tanks: number): void => {
      for (let k = 0; k < n; k++) {
        const ang = a0 + ((k + 0.5 + (rnd() - 0.5) * 0.5) / n) * (a1 - a0);
        const sx = s0 + rnd() * (s1 - s0);
        const sz = s0 + rnd() * (s1 - s0);
        const rad = Math.min(r0 + rnd() * (r1 - r0), 1.42 - Math.max(sx, sz) * 0.62);
        const sy = h0 + rnd() * (h1 - h0);
        const hi = this.addHouse({
          x: c.x + Math.sin(ang) * rad, z: c.z + Math.cos(ang) * rad, y: c.y, sx, sy, sz,
          rot: (rnd() - 0.5) * 0.3, sector: idx, grow: k % 2 === 0, color: tone(),
        }, tanks, rnd);
        // a puxadinho already stacked on some of them
        if (rnd() < 0.3) {
          this.addHouse({
            x: c.x + Math.sin(ang) * rad + (rnd() - 0.5) * sx * 0.3, z: c.z + Math.cos(ang) * rad + (rnd() - 0.5) * sz * 0.3,
            y: 0, sx: sx * 0.62, sy: 0.13 + rnd() * 0.12, sz: sz * 0.62, rot: (rnd() - 0.5) * 0.3, sector: idx, grow: false,
            on: hi, color: tone(),
          }, tanks, rnd);
        }
      }
    };
    const TAU = Math.PI * 2;
    switch (s.kind) {
      case 'boca':
        ring(3, 0.35, 0.55, 0, TAU, 0.45, 0.85, 0.32, 0.46, 0.3);
        ring(7, 0.95, 1.15, 0.3, TAU + 0.3, 0.35, 0.7, 0.3, 0.48, 0.35);
        break;
      case 'residencial':
        ring(3, 0.3, 0.5, 0, TAU, 0.35, 0.65, 0.32, 0.46, 0.45);
        ring(6, 0.95, 1.15, 0.5, TAU + 0.5, 0.3, 0.6, 0.3, 0.46, 0.45);
        break;
      case 'entrada':
        ring(6, 0.8, 1.12, 0, TAU, 0.25, 0.55, 0.3, 0.46, 0.25);
        break;
      case 'feira': {
        ring(5, 1.0, 1.15, 0.4, TAU + 0.4, 0.28, 0.55, 0.32, 0.46, 0.25);
        // market stalls: low boxes under coloured tarps, two crooked rows
        for (let k = 0; k < 8; k++) {
          const row = k < 4 ? -0.22 : 0.26;
          this.addHouse({
            x: c.x - 0.6 + (k % 4) * 0.4 + (rnd() - 0.5) * 0.06, z: c.z + row + (rnd() - 0.5) * 0.08, y: c.y,
            sx: 0.26, sy: 0.08 + rnd() * 0.04, sz: 0.2, rot: (rnd() - 0.5) * 0.2, sector: idx, grow: false,
            color: TARP_TONES[Math.floor(rnd() * TARP_TONES.length)],
          }, 0, rnd);
        }
        break;
      }
      case 'quadra':
        ring(4, 1.05, 1.2, Math.PI * 0.55, Math.PI * 1.45, 0.3, 0.6, 0.3, 0.42, 0.3);
        ring(2, 1.05, 1.2, -0.5, 0.5, 0.3, 0.5, 0.3, 0.4, 0.3);
        break;
      case 'instituicao':
        this.addHouse({ x: c.x, z: c.z - 0.25, y: c.y, sx: 0.95, sy: 0.32, sz: 0.5, rot: 0, sector: idx, grow: false, color: new THREE.Color('#86a891') }, 0, rnd);
        ring(5, 1.0, 1.15, Math.PI * 0.2, Math.PI * 1.8 + 0.4, 0.3, 0.6, 0.3, 0.44, 0.3);
        break;
      case 'valao':
        ring(5, 0.75, 1.1, 0.5, TAU + 0.5, 0.25, 0.5, 0.3, 0.44, 0.2);
        break;
      case 'mirante':
        ring(5, 0.95, 1.12, 0.3, TAU + 0.3, 0.28, 0.55, 0.3, 0.44, 0.4);
        break;
      case 'topo':
        ring(3, 0.85, 1.05, Math.PI * 0.6, Math.PI * 1.6, 0.25, 0.4, 0.3, 0.4, 0.2);
        break;
    }
  }

  /** Every link's straight run between its plazas, as a parametric path draped over the ground. */
  private linkPath(l: LinkDef): {
    len: number;
    dx: number;
    dz: number;
    x0: number;
    z0: number;
    at: (s: number, out: THREE.Vector3) => THREE.Vector3;
  } | null {
    const ia = this.sectorIndexById.get(l.a);
    const ib = this.sectorIndexById.get(l.b);
    if (ia === undefined || ib === undefined) return null;
    const A = this.sectorCenters[ia];
    const B = this.sectorCenters[ib];
    const full = Math.hypot(B.x - A.x, B.z - A.z);
    const dx = (B.x - A.x) / full;
    const dz = (B.z - A.z) / full;
    const trim = PAD_R - 0.06;
    const x0 = A.x + dx * trim;
    const z0 = A.z + dz * trim;
    const len = Math.max(0.1, full - 2 * trim);
    const kind = l.kind;
    const at = (s: number, out: THREE.Vector3): THREE.Vector3 => {
      const x = x0 + dx * s;
      const z = z0 + dz * s;
      const t = s / len;
      let y = this.ground.at(x, z) + 0.07;
      if (kind === 'pinguela') y += 0.36 * this.frame.channelWeight(x, z) + 0.05 * Math.sin(Math.PI * t);
      else if (kind === 'laje') y += 0.3 + 0.34 * Math.abs(Math.sin(3 * Math.PI * t));
      return out.set(x, y, z);
    };
    return { len, dx, dz, x0, z0, at };
  }

  /** Distance (XZ) from a point to the nearest link run. */
  private linkClearance(x: number, z: number): number {
    let best = Infinity;
    for (const l of this.graph.links) {
      const ia = this.sectorIndexById.get(l.a);
      const ib = this.sectorIndexById.get(l.b);
      if (ia === undefined || ib === undefined) continue;
      const A = this.sectorCenters[ia];
      const B = this.sectorCenters[ib];
      const vx = B.x - A.x;
      const vz = B.z - A.z;
      const t = clamp01(((x - A.x) * vx + (z - A.z) * vz) / (vx * vx + vz * vz));
      const d = Math.hypot(x - (A.x + vx * t), z - (A.z + vz * t)) - LINK_STYLE[l.kind].width * 0.5;
      if (d < best) best = d;
    }
    return best;
  }

  /** Base and height for a box standing on the slope: sunk to its lowest corner, roof level with the highest. */
  private onSlope(x: number, z: number, sx: number, sz: number, sy: number): { y: number; sy: number } {
    const hx = sx * 0.5;
    const hz = sz * 0.5;
    const hs = [this.ground.at(x - hx, z - hz), this.ground.at(x + hx, z - hz), this.ground.at(x - hx, z + hz), this.ground.at(x + hx, z + hz)];
    const lo = Math.min(...hs);
    const hi = Math.max(...hs);
    return { y: lo - 0.04, sy: sy + (hi - lo) + 0.04 };
  }

  /** The favela between the plazas: houses packed along the contours, clear of the plazas, paths and the Valão. */
  private fillFavela(rnd: () => number): void {
    const sp = 0.47;
    const fr = this.frame;
    for (let z = fr.zCrest - 2.42; z < fr.zFoot + 1.62; z += sp) {
      const [l, r] = fr.edges(z);
      for (let x = l - 1.4; x < r + 1.4; x += sp) {
        const px = x + (rnd() - 0.5) * sp * 0.6;
        const pz = z + (rnd() - 0.5) * sp * 0.4;
        const inh = this.ground.inhabited(px, pz);
        if (inh < 0.62 || rnd() > smooth(0.62, 0.9, inh) * 0.94) continue;
        const sx = 0.3 + rnd() * 0.22;
        const sz = 0.28 + rnd() * 0.18;
        const half = Math.max(sx, sz) * 0.5;
        let nearPad = false;
        for (const c of this.sectorCenters) if (Math.hypot(px - c.x, pz - c.z) < PAD_CLEAR + half) nearPad = true;
        if (nearPad || this.linkClearance(px, pz) < 0.2 + half || fr.channelWeight(px, pz) > 0.01) continue;
        if (fr.nearDrain(px, pz, 0.5 + half)) continue;
        const tall = rnd();
        const sy0 = tall > 0.92 ? 0.55 + rnd() * 0.2 : 0.22 + rnd() * 0.3;
        const { y, sy } = this.onSlope(px, pz, sx, sz, sy0);
        const color = HOUSE_TONES[Math.floor(rnd() * HOUSE_TONES.length)].clone().multiplyScalar(0.9);
        this.addHouse({ x: px, z: pz, y, sx, sy, sz, rot: (rnd() - 0.5) * 0.24, sector: -1, grow: false, color }, 0.24, rnd);
      }
    }
  }

  /** The asfalto's city: blocks of prédios beyond the avenue and around the hill's foot. */
  private fillCity(rnd: () => number): void {
    const fr = this.frame;
    const av = fr.zFoot + 2.22;
    const blocks = (xa: number, xb: number, za: number, zb: number, h0: number, h1: number): void => {
      for (let bz = za; bz < zb; bz += 2.6) {
        for (let bx = xa; bx < xb; bx += 2.6) {
          if (bz < av - 0.4 && fr.outside(bx + 1.3, bz + 1.3) < 6.6) continue;
          const n = 1 + Math.floor(rnd() * 3);
          for (let k = 0; k < n; k++) {
            const sx = 0.6 + rnd() * 1.0;
            const sz = 0.6 + rnd() * 0.9;
            const x = bx + 0.3 + rnd() * (2.0 - sx) + sx / 2;
            const z = bz + 0.3 + rnd() * (2.0 - sz) + sz / 2;
            if (z > av - 0.5 && z < av + 3.2) continue;
            const sy = h0 + Math.pow(rnd(), 2) * (h1 - h0);
            const color = CITY_TONES[Math.floor(rnd() * CITY_TONES.length)].clone().multiplyScalar(0.62);
            this.addHouse({ x, z, y: -0.05, sx, sy, sz, rot: 0, sector: -1, grow: false, color }, 0.05, rnd);
          }
        }
      }
    };
    const W = 40 * fr.kx;
    blocks(-W, W, av + 3.4, av + 18.2, 0.35, 1.5);
    blocks(-W, W, fr.zFoot - 5.58, av - 0.4, 0.35, 1.3);
  }

  private buildMata(rnd: () => number): THREE.InstancedMesh {
    const spots: Array<{ x: number; z: number; s: number; c: THREE.Color }> = [];
    const greens = ['#1d3a22', '#24452a', '#2c5030', '#1a3320', '#33582f', '#3d5a2a'].map((c) => new THREE.Color(c));
    const sp = 0.95;
    const fr = this.frame;
    for (let z = fr.z0 + 0.3; z < fr.zFoot + 0.42; z += sp) {
      for (let x = fr.x0 + 0.4; x < fr.x1 - 0.4; x += sp) {
        const px = x + (rnd() - 0.5) * sp;
        const pz = z + (rnd() - 0.5) * sp;
        const inh = this.ground.inhabited(px, pz);
        const forest = pz < fr.zCrest - 1.22 || (inh < 0.6 && pz < fr.zFoot - 3.08) || (inh < 0.35 && pz < fr.zFoot - 0.08);
        const mango = inh > 0.9 && rnd() < 0.018;
        if (!forest && !mango) continue;
        if (this.ground.at(px, pz) < 0.05) continue;
        let nearPad = false;
        for (const c of this.sectorCenters) if (Math.hypot(px - c.x, pz - c.z) < PAD_R + 0.4) nearPad = true;
        if (nearPad || this.linkClearance(px, pz) < 0.3) continue;
        if (mango && fr.channelWeight(px, pz) > 0) continue;
        spots.push({ x: px, z: pz, s: mango ? 0.32 + rnd() * 0.12 : 0.56 + rnd() * 0.6, c: greens[Math.floor(rnd() * greens.length)] });
      }
    }
    const heights: number[] = spots.map((sp2) => this.ground.at(sp2.x, sp2.z));
    for (const [mx0, mz0, r, hgt] of NEAR_MOUNDS) {
      const mx = horizonX(fr, mx0);
      const mz = horizonZ(fr, mz0);
      for (let k = 0; k < r * 5; k++) {
        const ang = rnd() * Math.PI * 2;
        const t = Math.sqrt(rnd()) * 0.8;
        const x = mx + Math.sin(ang) * r * t;
        const z = mz + Math.cos(ang) * r * t * 0.7;
        if (x > fr.x0 - 0.2 && x < fr.x1 + 0.2 && z > fr.z0) continue;
        spots.push({ x, z, s: 1.1 + rnd() * 0.9, c: greens[Math.floor(rnd() * greens.length)] });
        heights.push(hgt * (1 - t * t) * 0.9 - 0.25);
      }
    }
    const mesh = new THREE.InstancedMesh(canopyGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), spots.length);
    mesh.receiveShadow = true;
    spots.forEach((sp2, i) => {
      this.tmpEuler.set(0, rnd() * Math.PI * 2, 0);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpPos.set(sp2.x, heights[i] - 0.08 * sp2.s, sp2.z);
      this.tmpScale.set(sp2.s * (0.9 + rnd() * 0.3), sp2.s * (0.75 + rnd() * 0.4), sp2.s * (0.9 + rnd() * 0.3));
      mesh.setMatrixAt(i, this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale));
      mesh.setColorAt(i, sp2.c.clone().multiplyScalar(0.85 + rnd() * 0.3));
    });
    mesh.instanceMatrix.needsUpdate = true;
    return mesh;
  }

  // ---- state → visuals ---------------------------------------------------------------------------------------

  private updateHouseMatrices(puxadinhos: readonly number[]): void {
    const tops: number[] = [];
    this.houses.forEach((h, i) => {
      const extra = h.grow && h.sector >= 0 ? (puxadinhos[h.sector] ?? 0) * 0.26 : 0;
      const sy = h.sy + extra;
      const base = h.on >= 0 ? tops[h.on] : h.y;
      tops.push(base + sy);
      this.tmpPos.set(h.x, base + sy * 0.5, h.z);
      this.tmpEuler.set(0, h.rot, 0);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpScale.set(h.sx, sy, h.sz);
      this.housesMesh.setMatrixAt(i, this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale));
    });
    this.housesMesh.instanceMatrix.needsUpdate = true;
    this.housesMesh.computeBoundingSphere();
    this.tanks.forEach((tk, i) => {
      if (tk.house >= 0) {
        const h = this.houses[tk.house];
        const c = Math.cos(h.rot);
        const s = Math.sin(h.rot);
        this.tmpPos.set(h.x + tk.ox * c + tk.oz * s, tops[tk.house], h.z - tk.ox * s + tk.oz * c);
      } else this.tmpPos.set(tk.ox, tk.y, tk.oz);
      this.tmpScale.set(tk.r * 2, tk.h, tk.r * 2);
      this.tanksMesh.setMatrixAt(i, this.tmpMat.compose(this.tmpPos, this.tmpQuat.identity(), this.tmpScale));
    });
    this.tanksMesh.count = this.tanks.length;
    this.tanksMesh.instanceMatrix.needsUpdate = true;
    this.tanksMesh.computeBoundingSphere();
  }

  private rebuildLinks(viewer: FactionId | null, state?: MorroState): void {
    const pos: number[] = [];
    const col: number[] = [];
    const ownsTopo = viewer && state ? state.sectors[topoIdOf(this.graph) ?? '']?.owner === viewer : true;
    const sel = this.selectedSectorId;
    const p0 = new THREE.Vector3();
    const p1 = new THREE.Vector3();
    const c = new THREE.Color();

    for (const l of this.graph.links) {
      // Hidden Trilhas da Mata only render if viewer owns Topo or one of the linked endpoints
      if (l.hidden && viewer && state && !ownsTopo) {
        const ownsEnd = state.sectors[l.a]?.owner === viewer || state.sectors[l.b]?.owner === viewer;
        if (!ownsEnd) continue;
      }
      const path = this.linkPath(l);
      if (!path) continue;
      const st = LINK_STYLE[l.kind];
      const touch = sel !== null && (l.a === sel || l.b === sel);
      const dim = sel !== null && !touch ? 0.62 : 1;
      const w = st.width * (touch ? 1.3 : 1) * 0.5;
      const period = st.on + st.off;
      const ds = 0.1;
      for (let s = 0; s < path.len - 1e-3; s += ds) {
        const s1 = Math.min(path.len, s + ds);
        const inOn = ((s + s1) * 0.5) % period < st.on;
        if (!inOn && !st.alt) continue;
        c.copy(inOn ? st.color : st.alt!).multiplyScalar(dim);
        path.at(s, p0);
        path.at(s1, p1);
        const px = -path.dz * w;
        const pz = path.dx * w;
        const quad = [
          [p0.x - px, p0.y, p0.z - pz], [p0.x + px, p0.y, p0.z + pz], [p1.x + px, p1.y, p1.z + pz],
          [p0.x - px, p0.y, p0.z - pz], [p1.x + px, p1.y, p1.z + pz], [p1.x - px, p1.y, p1.z - pz],
        ];
        for (const q of quad) {
          pos.push(q[0], q[1], q[2]);
          col.push(c.r, c.g, c.b);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.linkMesh.geometry.dispose();
    this.linkMesh.geometry = geo;
  }

  /** Active Age-of-Civilizations map overlay mode. */
  get mapMode(): StrategicMapMode {
    return this._mapMode;
  }

  setMapMode(mode: StrategicMapMode): void {
    if (this._mapMode === mode) return;
    this._mapMode = mode;
    this.refreshProvinceUniforms();
  }

  /** Recompute per-province shader colours, ownership ids and highlight states (0 draw calls). */
  private refreshProvinceUniforms(): void {
    const mode = this._mapMode;
    this.uniforms.uModeMix.value = mode === 'political' ? 1.0 : 1.38;
    const cols = this.uniforms.uSecCol.value;
    const sec = this.uniforms.uSec.value;
    const c = this.tmpColor;
    this.uniforms.uViewer.value = this.viewerFaction ? FACTIONS.indexOf(this.viewerFaction) + 1 : 0;
    for (let i = 0; i < MAX_SECS; i++) {
      const def = this.graph.sectors[i];
      if (!def) {
        sec[i].set(999, 999, 0, 0);
        continue;
      }
      const owner = this.sectorOwner[i];
      const occ = this.sectorOccupied[i];
      sec[i].z = occ ? OCC_CODE : owner ? FACTIONS.indexOf(owner) + 1 : 0;
      sec[i].w = def.id === this.selectedSectorId
        ? 3
        : this.attackTargets.has(def.id)
          ? 2
          : this.moveTargets.has(def.id)
            ? 1
            : 0;
      if (mode === 'political') {
        if (occ) c.set('#a82e2b');
        else if (owner) c.set(FACTION_STYLE[owner].ui);
        else c.set('#8f887a');
      } else if (mode === 'heat') {
        const h = this.sectorHeat[i];
        if (occ || h >= 90) c.set('#d92b24');
        else if (h >= 60) c.set('#f06424');
        else if (h >= 30) c.set('#e8b238');
        else c.set('#2e8c57');
      } else if (mode === 'community') {
        const known = !this.viewerFaction || owner === this.viewerFaction || owner === null;
        if (!known) {
          c.set('#4c525f');
        } else {
          const com = this.sectorComunidade[i];
          if (com >= 70) c.set('#2ea866');
          else if (com >= 50) c.set('#cfa93c');
          else if (com >= 25) c.set('#e06c28');
          else c.set('#c92d2d');
        }
      } else {
        // economy: base cash yield scaled against the highest-earning hubs (Bocas / Feira / Quadra / Topo)
        const k = clamp01(def.yieldCash / 45);
        c.set('#39404b').lerp(new THREE.Color('#d49a2a'), Math.min(1, k * 1.15));
        if (def.bocaPrincipal) c.set('#f5b83d');
      }
      cols[i].set(c.r, c.g, c.b);
    }
  }

  /** Sync visual ownership, Heat, Ocupação, Puxadinho height, selection, map mode, reachable targets, convoys, bailes and queued order arcs. */
  sync(
    state: MorroState,
    opts: {
      viewer?: FactionId | null;
      selectedSectorId?: string | null;
      orders?: readonly StrategicOrder[];
      mapMode?: StrategicMapMode;
      moveTargets?: ReadonlySet<string>;
      attackTargets?: ReadonlySet<string>;
    } = {},
  ): void {
    this.selectedSectorId = opts.selectedSectorId ?? null;
    this.viewerFaction = opts.viewer ?? null;
    if (opts.mapMode) this._mapMode = opts.mapMode;
    this.moveTargets = opts.moveTargets ? new Set(opts.moveTargets) : new Set();
    this.attackTargets = opts.attackTargets ? new Set(opts.attackTargets) : new Set();
    const puxadinhos: number[] = [];
    this.bailes = [];

    this.graph.sectors.forEach((def, i) => {
      const st = state.sectors[def.id];
      const occupied = st.occupiedUntilTurn >= state.turn;
      this.sectorOccupied[i] = occupied;
      this.sectorHeat[i] = st.heat;
      this.sectorComunidade[i] = st.comunidade;
      this.sectorOwner[i] = st.owner;
      this.kiteOwner[i] = occupied ? null : st.owner;
      puxadinhos.push(st.puxadinho);
      if ((st.baileUntilTurn ?? 0) >= state.turn && this.bailes.length < MAX_BAILES) this.bailes.push(i);
      this.terraceMesh.setColorAt(i, this.padTint(st.owner, occupied));
    });
    if (this.terraceMesh.instanceColor) this.terraceMesh.instanceColor.needsUpdate = true;

    this.refreshProvinceUniforms();
    this.updateHouseMatrices(puxadinhos);
    this.rebuildLinks(opts.viewer ?? null, state);
    this.syncConvoys(state, opts.viewer ?? null);
    this.rebuildOrderArrows(opts.orders ?? [], state);
    this.update(this.uniforms.uTime.value, this.calm);
  }

  /** Carregamento kombis the viewer can see, parked on the road to their next sector. */
  private syncConvoys(state: MorroState, viewer: FactionId | null): void {
    const convoys = viewer ? visibleConvoys(state, viewer, this.graph) : state.convoys ?? [];
    this.kombis = [];
    for (const cv of convoys) {
      if (this.kombis.length >= MAX_KOMBIS) break;
      const here = this.sectorIndexById.get(cv.sectorId);
      if (here === undefined) continue;
      const next = cv.route[1] ?? (cv.route[0] !== cv.sectorId ? cv.route[0] : undefined);
      const link = next ? this.graph.links.find((l) => linkOtherEnd(l, cv.sectorId) === next) : undefined;
      const path = link ? this.linkPath(link) : null;
      if (link && path) {
        const forward = link.a === cv.sectorId;
        const s = forward ? path.len * 0.32 : path.len * 0.68;
        const p = path.at(s, new THREE.Vector3());
        const dx = forward ? path.dx : -path.dx;
        const dz = forward ? path.dz : -path.dz;
        this.kombis.push({ pos: p.setY(p.y + 0.02), yaw: Math.atan2(-dz, dx), faction: cv.faction });
      } else {
        const c = this.sectorCenters[here];
        this.kombis.push({ pos: new THREE.Vector3(c.x + 0.9, c.y + 0.01, c.z + 0.9), yaw: 0.4, faction: cv.faction });
      }
    }
    this.kombiMesh.count = this.kombis.length;
    this.kombiMesh.visible = this.kombis.length > 0;
    this.kombis.forEach((k, i) => this.kombiMesh.setColorAt(i, new THREE.Color(1, 1, 1).lerp(FACTION_COLOR[k.faction], 0.12)));
    if (this.kombiMesh.instanceColor) this.kombiMesh.instanceColor.needsUpdate = true;
  }

  private rebuildOrderArrows(orders: readonly StrategicOrder[], state?: MorroState): void {
    const pos: number[] = [];
    const col: number[] = [];
    const dist: number[] = [];
    const v = (x: number, y: number, z: number, c: THREE.Color, a: number, d: number): void => {
      pos.push(x, y, z);
      col.push(c.r, c.g, c.b, a);
      dist.push(d);
    };
    const quadStrip = (pts: THREE.Vector3[], dx: number, dz: number, w: number, c: THREE.Color, a: number, dashed: boolean): void => {
      let acc = 0;
      for (let k = 0; k + 1 < pts.length; k++) {
        const p = pts[k];
        const q = pts[k + 1];
        const seg = p.distanceTo(q);
        const da = dashed ? acc : -1;
        const db = dashed ? acc + seg : -1;
        const px = -dz * w;
        const pz = dx * w;
        v(p.x - px, p.y, p.z - pz, c, a, da); v(p.x + px, p.y, p.z + pz, c, a, da); v(q.x + px, q.y, q.z + pz, c, a, db);
        v(p.x - px, p.y, p.z - pz, c, a, da); v(q.x + px, q.y, q.z + pz, c, a, db); v(q.x - px, q.y, q.z - pz, c, a, db);
        acc += seg;
      }
    };
    const head = (tip: THREE.Vector3, dx: number, dz: number, len: number, w: number, c: THREE.Color, a: number): void => {
      const bx = tip.x - dx * len;
      const bz = tip.z - dz * len;
      v(tip.x, tip.y, tip.z, c, a, -1);
      v(bx - dz * w, tip.y + 0.06, bz + dx * w, c, a, -1);
      v(bx + dz * w, tip.y + 0.06, bz - dx * w, c, a, -1);
    };

    for (const o of orders) {
      let fromId: string;
      let toId: string;
      let color: THREE.Color;
      if (o.type === 'move' || o.type === 'baque') {
        fromId = o.from;
        toId = o.to;
        color = ORDER_COLOR[o.type];
      } else if (o.type === 'ambush') {
        const cv = (state?.convoys ?? []).find((x) => x.id === o.convoyId);
        if (!cv) continue;
        fromId = o.from;
        toId = cv.sectorId;
        color = ORDER_COLOR.ambush;
      } else continue;
      const ia = this.sectorIndexById.get(fromId);
      const ib = this.sectorIndexById.get(toId);
      if (ia === undefined || ib === undefined || ia === ib) continue;
      const A = this.sectorCenters[ia];
      const B = this.sectorCenters[ib];
      const full = Math.hypot(B.x - A.x, B.z - A.z);
      const dx = (B.x - A.x) / full;
      const dz = (B.z - A.z) / full;
      const a = new THREE.Vector3(A.x + dx * 1.1, A.y + 0.5, A.z + dz * 1.1);
      const b = new THREE.Vector3(B.x - dx * 1.35, B.y + 0.42, B.z - dz * 1.35);
      const lift = 0.9 + full * 0.06;
      const pts: THREE.Vector3[] = [];
      const N = 32;
      for (let k = 0; k <= N; k++) {
        const t = k / N;
        pts.push(new THREE.Vector3().lerpVectors(a, b, t).setY(a.y + (b.y - a.y) * t + lift * 4 * t * (1 - t)));
      }
      const tip = new THREE.Vector3(b.x + dx * 0.45, b.y - 0.1, b.z + dz * 0.45);
      // the dark under-stroke first, so the colour reads on a bright afternoon
      quadStrip(pts, dx, dz, 0.15, BLACK, 0.42, false);
      head(tip.clone().add(new THREE.Vector3(dx * 0.06, 0, dz * 0.06)), dx, dz, 0.62, 0.36, BLACK, 0.42);
      quadStrip(pts, dx, dz, 0.075, color, 1, true);
      head(tip, dx, dz, 0.5, 0.27, color, 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
    geo.setAttribute('aDist', new THREE.Float32BufferAttribute(dist, 1));
    this.orderMesh.geometry.dispose();
    this.orderMesh.geometry = geo;
    this.orderMesh.visible = pos.length > 0;
  }

  /** What's live on the hill right now (tests, `?perf=1`). */
  get live(): { kombis: number; searchlights: number; bailes: number; orderArcs: boolean; lit: number; night: boolean } {
    return {
      kombis: this.kombiMesh.count,
      searchlights: this.beamMesh.count,
      bailes: this.bailes.length,
      orderArcs: this.orderMesh.visible,
      lit: this.uniforms.uLit.value,
      night: this.night,
    };
  }

  /** Time of day: lit windows, street lamps and city lights, how the searchlights read. */
  setPreset(p: LightPreset): void {
    this.uniforms.uLit.value = p.windowsLit;
    this.uniforms.uNight.value = p.lampsOn ? 1 : 0;
    this.night = p.lampsOn;
  }

  /** Animate pipas, flags, heat and selection glow, baile waves, searchlights, sirens, headlights and the beacon. */
  update(t: number, calm = false): void {
    this.calm = calm;
    this.uniforms.uTime.value = t;
    this.uniforms.uCalm.value = calm ? 1 : 0;
    this.uniforms.uDash.value = t * (calm ? 0.35 : 1);
    this.animateKites(t);
    this.animateTerritory(t);
    this.animateEvents(t);
  }

  private animateKites(t: number): void {
    const n = this.graph.sectors.length;
    for (let i = 0; i < n; i++) {
      const c = this.sectorCenters[i];
      const owner = this.kiteOwner[i];
      const o = i * 24;
      if (!owner) {
        this.tmpScale.set(0, 0, 0);
        this.kiteMesh.setMatrixAt(i, this.tmpMat.compose(c, this.tmpQuat.identity(), this.tmpScale));
        this.kiteLinePos.fill(0, o, o + 24);
        continue;
      }
      const phase = i * 1.37;
      const kx = c.x + Math.sin(t * 1.15 + phase) * 0.42;
      const ky = c.y + 2.05 + Math.sin(t * 1.8 + phase * 1.7) * 0.22;
      const kz = c.z + Math.cos(t * 0.95 + phase) * 0.28;
      this.tmpPos.set(kx, ky, kz);
      this.tmpEuler.set(-0.25, Math.sin(t * 0.8 + phase) * 0.45, Math.cos(t * 1.4 + phase) * 0.22 + Math.PI / 4);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpScale.set(1, 1, 1);
      this.kiteMesh.setMatrixAt(i, this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale));
      this.kiteMesh.setColorAt(i, this.tmpColor.copy(FACTION_COLOR[owner]).offsetHSL(0, 0.1, 0.18));
      // the line down to the laje, then a rabiola fluttering below the pipa
      this.kiteLinePos.set([c.x, c.y + 0.35, c.z, kx, ky - 0.15, kz], o);
      let px = kx;
      let py = ky - 0.36;
      let pz = kz;
      for (let k = 0; k < 3; k++) {
        const nx = px + Math.sin(t * 3.1 + phase + k * 1.3) * 0.07;
        const ny = py - 0.13;
        const nz = pz + Math.cos(t * 2.7 + phase + k) * 0.05;
        this.kiteLinePos.set([px, py, pz, nx, ny, nz], o + 6 + k * 6);
        px = nx;
        py = ny;
        pz = nz;
      }
    }
    this.flags.forEach((f, k) => {
      const owner = this.sectorOwner[f.sector];
      const idx = n + k;
      if (!owner || this.sectorOccupied[f.sector]) {
        this.tmpScale.set(0, 0, 0);
        this.kiteMesh.setMatrixAt(idx, this.tmpMat.compose(f.pole, this.tmpQuat.identity(), this.tmpScale));
        return;
      }
      const wave = Math.sin(t * 2.3 + k * 1.7) * 0.35;
      this.tmpEuler.set(0, wave, 0);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpPos.set(f.pole.x + Math.cos(wave) * 0.15, f.pole.y + 0.9, f.pole.z - Math.sin(wave) * 0.15);
      this.tmpScale.set(0.68, 0.36, 1);
      this.kiteMesh.setMatrixAt(idx, this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale));
      this.kiteMesh.setColorAt(idx, this.tmpColor.copy(FACTION_COLOR[owner]).offsetHSL(0, 0.05, 0.08));
    });
    this.kiteMesh.instanceMatrix.needsUpdate = true;
    if (this.kiteMesh.instanceColor) this.kiteMesh.instanceColor.needsUpdate = true;
    (this.kiteLineGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  /** Border and fill in the owner's colour; heat pulses amber then crimson; the selection glows gold. */
  private animateTerritory(t: number): void {
    const calm = this.calm;
    this.graph.sectors.forEach((def, i) => {
      const occ = this.sectorOccupied[i];
      const owner = this.sectorOwner[i];
      const selected = def.id === this.selectedSectorId;
      const heat = this.sectorHeat[i];
      const pulse = calm ? 0.5 : 0.5 + 0.5 * Math.sin(t * 2.2 + i * 0.9);
      const c = this.tmpColor;
      if (selected) c.copy(SELECTED_RING).multiplyScalar(calm ? 1 : 0.9 + 0.1 * pulse);
      else if (occ) c.copy(OCCUPIED_RING);
      else if (owner) c.copy(FACTION_COLOR[owner]).offsetHSL(0, 0.08, 0.12);
      else c.copy(NEUTRAL_RING);
      this.overlayMesh.setColorAt(i, c);

      // the glow around it
      if (selected) c.copy(SELECTED_RING).multiplyScalar(0.45 + 0.12 * pulse);
      else if (!occ && heat >= 80) c.copy(HEAT_CRIMSON).multiplyScalar(0.55 + 0.4 * pulse);
      else if (!occ && heat >= 50) c.copy(HEAT_AMBER).multiplyScalar(0.3 + 0.25 * pulse);
      else c.copy(BLACK);
      const cc = this.sectorCenters[i];
      const r = selected ? 1.95 : 2.0 + (calm ? 0 : 0.05 * pulse);
      this.tmpScale.set(r, 1, r);
      this.tmpPos.set(cc.x, cc.y + 0.035, cc.z);
      this.ringsMesh.setMatrixAt(i, this.tmpMat.compose(this.tmpPos, this.tmpQuat.identity(), this.tmpScale));
      this.ringsMesh.setColorAt(i, c);
    });
    if (this.overlayMesh.instanceColor) this.overlayMesh.instanceColor.needsUpdate = true;
  }

  /** Baile, Ocupação, Carregamento and the Topo's beacon. */
  private animateEvents(t: number): void {
    const calm = this.calm;
    const n = this.graph.sectors.length;
    const pos = this.points.geometry.attributes.position as THREE.BufferAttribute;
    const col = this.points.geometry.attributes.color as THREE.BufferAttribute;
    const size = this.points.geometry.attributes.aSize as THREE.BufferAttribute;
    let slot = this.staticPoints;
    const end = this.staticPoints + DYN_POINTS;
    const point = (x: number, y: number, z: number, c: THREE.Color, k: number, s: number): void => {
      if (slot >= end) return;
      pos.setXYZ(slot, x, y, z);
      col.setXYZ(slot, c.r * k, c.g * k, c.b * k);
      size.setX(slot, s);
      slot++;
    };
    const c = this.tmpColor;

    // the Topo's aviation light
    const blink = calm ? 0.6 : (t % 1.6) < 0.55 ? 1 : 0.08;
    point(this.antennaTip.x, this.antennaTip.y, this.antennaTip.z, c.set('#ff3b2f'), blink, 0.7);

    // Baile: coloured lights over the court and sound rippling out
    const partyCols = ['#ff3fa4', '#3fe0ff', '#ffb020', '#9a5cff'];
    for (let w = 0; w < MAX_BAILES * BAILE_WAVES; w++) {
      const bi = Math.floor(w / BAILE_WAVES);
      const sector = this.bailes[bi];
      if (sector === undefined) {
        this.ringsMesh.setColorAt(n + w, BLACK);
        continue;
      }
      const cc = this.sectorCenters[sector];
      const period = calm ? 4.8 : 2.4;
      const ph = ((t / period + (w % BAILE_WAVES) / BAILE_WAVES) % 1 + 1) % 1;
      const r = 1.3 + ph * 2.6;
      this.tmpScale.set(r, 1, r);
      this.tmpPos.set(cc.x, cc.y + 0.05, cc.z);
      this.ringsMesh.setMatrixAt(n + w, this.tmpMat.compose(this.tmpPos, this.tmpQuat.identity(), this.tmpScale));
      this.ringsMesh.setColorAt(n + w, c.set('#ff5fb0').lerp(new THREE.Color('#ffb347'), ph).multiplyScalar(0.75 * Math.pow(1 - ph, 1.5)));
    }
    for (const sector of this.bailes) {
      const cc = this.sectorCenters[sector];
      for (let k = 0; k < 4; k++) {
        const a = t * 0.9 + (k * Math.PI) / 2;
        const flick = calm ? 0.75 : 0.45 + 0.55 * ((Math.floor(t * 4 + k * 0.37) % 2) === 0 ? 1 : 0.35);
        point(cc.x + Math.sin(a) * 0.55, cc.y + 0.45, cc.z + Math.cos(a) * 0.4, c.set(partyCols[k]), flick, 1.1);
      }
    }

    // Ocupação: searchlights sweeping from above, sirens turning on the plaza
    let beams = 0;
    for (let i = 0; i < n; i++) {
      if (!this.sectorOccupied[i]) continue;
      const cc = this.sectorCenters[i];
      const sw = calm ? 0.35 : 1;
      const src = this.tmpPos.set(cc.x + Math.sin(t * 0.21 * sw + i) * 1.6, cc.y + 6.2, cc.z + 1.4 + Math.cos(t * 0.17 * sw + i) * 0.9);
      const tx = cc.x + Math.cos(t * 0.7 * sw + i * 2.1) * 1.0;
      const tz = cc.z + Math.sin(t * 0.9 * sw + i * 1.3) * 0.75;
      const ty = cc.y;
      this.tmpDir.set(tx - src.x, ty - src.y, tz - src.z);
      const len = this.tmpDir.length();
      this.tmpDir.divideScalar(len);
      this.tmpQuat.setFromUnitVectors(new THREE.Vector3(0, -1, 0), this.tmpDir);
      const rad = 0.06 * len;
      this.tmpScale.set(rad, len, rad);
      this.beamMesh.setMatrixAt(beams, this.tmpMat.compose(src, this.tmpQuat, this.tmpScale));
      this.beamMesh.setColorAt(beams, c.set('#dfe8ff').multiplyScalar(this.night ? 0.55 : 0.12));
      beams++;
      point(src.x, src.y, src.z, c.set('#ffffff'), this.night ? 0.9 : 0.4, 0.45);
      point(tx, ty + 0.05, tz, c.set('#e8eeff'), this.night ? 0.55 : 0.15, 1.9);
      const alt = calm ? 0.5 : Math.floor(t * 3 + i) % 2;
      point(cc.x - 0.25, cc.y + 0.3, cc.z + 0.9, c.set('#ff2a2a'), calm ? 0.6 : alt ? 1 : 0.15, 0.6);
      point(cc.x + 0.25, cc.y + 0.3, cc.z + 0.9, c.set('#2a6bff'), calm ? 0.6 : alt ? 0.15 : 1, 0.6);
    }
    this.beamMesh.count = beams;
    this.beamMesh.visible = beams > 0;
    this.beamMesh.instanceMatrix.needsUpdate = true;
    if (this.beamMesh.instanceColor) this.beamMesh.instanceColor.needsUpdate = true;

    // Carregamento: the kombi idling on the road, headlights on
    this.kombis.forEach((k, i) => {
      const bob = calm ? 0 : Math.sin(t * 9 + i) * 0.004;
      this.tmpEuler.set(0, k.yaw, 0);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpPos.copy(k.pos).setY(k.pos.y + bob);
      this.tmpScale.set(1.25, 1.25, 1.25);
      this.kombiMesh.setMatrixAt(i, this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale));
      const fx = Math.cos(k.yaw);
      const fz = -Math.sin(k.yaw);
      for (const side of [-1, 1]) {
        point(k.pos.x + fx * 0.39 - fz * side * 0.1, k.pos.y + 0.13, k.pos.z + fz * 0.39 + fx * side * 0.1, c.set('#fff1cf'), this.night ? 1 : 0.3, 0.42);
      }
    });
    if (this.kombis.length) this.kombiMesh.instanceMatrix.needsUpdate = true;

    for (; slot < end; slot++) size.setX(slot, 0);
    pos.needsUpdate = true;
    col.needsUpdate = true;
    size.needsUpdate = true;
    this.ringsMesh.instanceMatrix.needsUpdate = true;
    if (this.ringsMesh.instanceColor) this.ringsMesh.instanceColor.needsUpdate = true;
  }

  /** Raycast screen NDC (-1..1) onto the 12 sector plazas, falling back to full-province terrain picking. */
  pickSector(ndcX: number, ndcY: number, camera: THREE.Camera): string | null {
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
    const hits = this.raycaster.intersectObject(this.terraceMesh, false);
    if (hits.length > 0 && hits[0].instanceId !== undefined) {
      return this.graph.sectors[hits[0].instanceId]?.id ?? null;
    }
    const thits = this.raycaster.intersectObject(this.terrainMesh, false);
    if (thits.length === 0) return null;
    const pt = thits[0].point;
    if (pt.z > this.frame.zFoot + 2.02 || pt.z < this.frame.zCrest - 1.82) return null;
    let best = -1;
    let bestD = 3.25;
    for (let i = 0; i < this.sectorCenters.length; i++) {
      const c = this.sectorCenters[i];
      const d = Math.hypot(pt.x - c.x, (pt.z - c.z) * 1.06);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best >= 0 ? (this.graph.sectors[best]?.id ?? null) : null;
  }

  /** World center of a sector by id (for camera dive or DOM label projection). */
  sectorPosition(sectorId: string, out = new THREE.Vector3()): THREE.Vector3 {
    const idx = this.sectorIndexById.get(sectorId);
    if (idx === undefined) return out.set(0, 2, 0);
    return out.copy(this.sectorCenters[idx]);
  }

  /** How much bigger this morro is than the Ladeira Torta (1 there): the stage widens its zoom and shadow box. */
  get scale(): number {
    return Math.max(this.frame.kx, this.frame.kz);
  }

  /**
   * How much further back the whole-morro shot stands than the M1 one (the favela's width or depth, whichever is
   * more). The stage thins the fog by the same factor, so the crest doesn't sink into it from back there.
   */
  get viewScale(): number {
    return Math.max(this.frame.kw, this.frame.kz);
  }

  /** Recommended strategic overview camera pose, framing the whole hillside. */
  overviewPose(): { position: THREE.Vector3; target: THREE.Vector3 } {
    const f = this.frame;
    const target = new THREE.Vector3(0, (f.hFoot + f.hTop) / 2 - 0.24, (f.zFoot + f.zCrest) / 2 - 0.5);
    return { position: target.clone().add(OVERVIEW_OFFSET.clone().multiplyScalar(this.viewScale)), target };
  }

  /**
   * E3 · A pose framing a handful of sectors (the player's turf and what borders it): on the Complexo the game opens
   * on a small crew's corner of a big morro, with the rest of it rising behind. Never wider than the overview.
   */
  focusPose(sectorIds: readonly string[]): { position: THREE.Vector3; target: THREE.Vector3 } {
    const pts = sectorIds.flatMap((id) => {
      const i = this.sectorIndexById.get(id);
      return i === undefined ? [] : [this.sectorCenters[i]];
    });
    if (pts.length === 0) return this.overviewPose();
    const lo = new THREE.Vector3(Infinity, Infinity, Infinity);
    const hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    for (const p of pts) {
      lo.min(p);
      hi.max(p);
    }
    const target = lo.clone().add(hi).multiplyScalar(0.5);
    target.y -= 0.4;
    // the overview's offset frames a hill ~13 units across its half-diagonal; keep the same margin around the turf
    const r = Math.max(hi.x - lo.x, (hi.z - lo.z) * 1.4) * 0.5 + PAD_R + 2.2;
    const k = Math.min(this.viewScale, Math.max(0.62, r / 13));
    return { position: target.clone().add(OVERVIEW_OFFSET.clone().multiplyScalar(k)), target };
  }

  /** Start the smooth strategic → tactical dive into a sector. */
  diveTo(
    sectorId: string,
    camera: THREE.PerspectiveCamera,
    controlsTarget: THREE.Vector3,
    onDone: () => void,
  ): void {
    const center = this.sectorPosition(sectorId);
    this.dive.start(sectorId, center, camera.position, controlsTarget, camera.fov, onDone);
  }

  /** Utility: resolve adjacent link between two sectors (used by UI when dragging orders). */
  linkBetween(fromId: string, toId: string): string | null {
    for (const l of this.graph.links) {
      if (linkOtherEnd(l, fromId) === toId) return l.id;
    }
    return null;
  }

  dispose(): void {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (m.material) {
        if (Array.isArray(m.material)) m.material.forEach((x) => x.dispose());
        else m.material.dispose();
      }
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
    });
    this.glowTex.dispose();
  }
}
