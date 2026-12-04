import * as THREE from 'three';
import type { Battle } from '../sim/battle';
import { K, type Grid } from '../sim/grid';
import type { Side, TimeOfDay } from '../sim/types';
import { PIXACAO_TAGS, SIGNS } from '../content/signs';
import { PAL, visRng } from './palette';
import { Builder } from './proc/geometry';
import type { Quality } from './stage';
import type { Coords } from './world';
import type { Materials } from './materials';

/**
 * Decor: everything on the morro that is life, not structure (PLAN A10).
 * - Gato wiring & rebar (2 existing line draw calls; laundry cords reuse the wire buffer).
 * - +1 draw call: merged kitbash props (AC units, parabólicas, grilles, VOID-edge chairs/churrasqueira/lona).
 * - +1 draw call: hand-painted Portuguese shop signs + live owner-tinted pixação on one Canvas2D atlas.
 * - +1 draw call: wind-animated laundry (varal) that the tia pulls indoors after the first shot.
 * - +1 draw call: Caramelo, the vira-lata who wanders quiet alleys and bolts from gunfire, never hurt.
 *
 * Rules (PLAN §3): purely cosmetic, never touches `battle.rng`; never suggests cover the sim doesn't have;
 * preserves the Tier Slicer's clipping planes (`ctx.materials.clipping`) on everything above the ground.
 */

export type DecorTimeOfDay = TimeOfDay;

export interface DecorView {
  phase: 'deploy' | 'battle' | 'result';
  tod: TimeOfDay;
  battle: Battle | null;
  /** Who holds this block (pixação colour). */
  owner: Side;
  /** C3 · Campaign scars: vulgos painted on this sector's walls for the ones who fell holding it (newest last). */
  muralVulgos?: string[];
  /** C3 · This fight is a Carregamento ambush: the kombi is parked, blinkers on, at the foot of the block. */
  convoyAmbush?: boolean;
  /** "Reduzir flashes": no pulses or blinking (set by the world from the stage every frame). */
  calm?: boolean;
}

export interface DecorCtx {
  grid: Grid;
  coords: Coords;
  quality: Quality;
  /** The world's visual RNG (kept for gato wires; A10 decor uses its own seeded visRng). */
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
  /** Where the signs, tags and props went (so later wall art never lands on top of them). */
  layout: DecorLayout;
  update(t: number, view: DecorView): void;
  /** Exposed for automated verification (Vitest). */
  readonly state: DecorDebugState;
}

export interface DecorDebugState {
  readonly laundryPull: number;
  readonly laundryVisible: boolean;
  readonly ownerColorHex: number;
  readonly caramelo: CarameloController;
  readonly drawCalls: number;
}

export interface Box3Spec {
  x0: number; y0: number; z0: number;
  x1: number; y1: number; z1: number;
}

export interface WallQuadSpec {
  /** Center on exterior facade, slightly offset along outward normal. */
  cx: number; cy: number; cz: number;
  /** Outward unit normal in XZ: (+-1, 0) or (0, +-1). */
  nx: number; nz: number;
  width: number;
  height: number;
  /** Atlas slot index (0..7 for signs, 0..3 for pixação). */
  slot: number;
  isPixo: boolean;
  box: Box3Spec;
}

export interface LaundryLineSpec {
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
  garments: Array<{
    t: number;
    width: number;
    drop: number;
    colorHex: string;
    box: Box3Spec;
  }>;
}

export interface PropSpec {
  kind: 'ac' | 'dish' | 'grille' | 'chair' | 'grill' | 'lona';
  /** Outward facade normal for wall props, or 0,0 for roof/edge props. */
  nx: number; nz: number;
  box: Box3Spec;
  accentHex: string;
}

export interface DecorLayout {
  props: PropSpec[];
  quads: WallQuadSpec[];
  laundry: LaundryLineSpec[];
  carameloCells: number[];
  carameloStart: number;
}

/** Soldier standing volume around a standable node center (world units; 1 unit = 3 m). */
export const SOLDIER_RADIUS = 0.32;
export const SOLDIER_HEIGHT = 0.78;

export function boxesOverlap(a: Box3Spec, b: Box3Spec): boolean {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0 && a.z0 < b.z1 && a.z1 > b.z0;
}

export function soldierBox(g: Grid, nodeIdx: number): Box3Spec {
  const nd = g.nodes[nodeIdx];
  const wx = nd.cx - g.w / 2;
  const wz = -(nd.cy - g.h / 2);
  return {
    x0: wx - SOLDIER_RADIUS,
    y0: nd.level,
    z0: wz - SOLDIER_RADIUS,
    x1: wx + SOLDIER_RADIUS,
    y1: nd.level + SOLDIER_HEIGHT,
    z1: wz + SOLDIER_RADIUS,
  };
}

function hashMapSeed(g: Grid): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < g.def.id.length; i++) {
    h = Math.imul(h ^ g.def.id.charCodeAt(i), 16777619) >>> 0;
  }
  return (h ^ (g.w * 73856093) ^ (g.h * 19349663)) >>> 0;
}

/** Pure, deterministic decor placement. Filters every candidate against all soldier standing volumes. */
export function computeDecorLayout(g: Grid, seed = hashMapSeed(g)): DecorLayout {
  const rnd = visRng(seed ^ 0x51a7b3);
  const W = g.w;
  const H = g.h;
  const cellX0 = (x: number) => x - W / 2;
  const cellZ0 = (y: number) => -(y + 1 - H / 2);
  const inb = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;
  const kindAt = (x: number, y: number) => (inb(x, y) ? g.kind[y * W + x] : -1);
  const solidAt = (x: number, y: number) => (inb(x, y) ? g.solid[y * W + x] : -99);

  // Precompute all soldier volumes on standable nodes for strict intersection rejection.
  const soldierBoxes: Box3Spec[] = g.nodes.map((_nd, i) => soldierBox(g, i));
  const clearOfSoldiers = (box: Box3Spec): boolean => {
    for (let i = 0; i < soldierBoxes.length; i++) {
      if (boxesOverlap(box, soldierBoxes[i])) return false;
    }
    return true;
  };

  const props: PropSpec[] = [];
  const quads: WallQuadSpec[] = [];
  const laundry: LaundryLineSpec[] = [];
  const usedFace = new Set<string>();

  const DIRS: Array<[number, number, number, number]> = [
    // [dx, dy, worldNormalX, worldNormalZ]
    [0, -1, 0, 1],   // south face (faces camera most clearly!)
    [1, 0, 1, 0],    // east face
    [-1, 0, -1, 0],  // west face
    [0, 1, 0, -1],   // north face
  ];

  // Helper: test if a facade quad or box is clear of existing wall placements and soldiers.
  const placeWallQuad = (
    x: number, y: number, dx: number, dy: number, nx: number, nz: number,
    cy: number, width: number, height: number, slot: number, isPixo: boolean,
  ): boolean => {
    const key = `${x},${y},${dx},${dy},${Math.floor(cy)}`;
    if (usedFace.has(key)) return false;
    const x0 = cellX0(x), z0 = cellZ0(y);
    const offset = 0.518;
    const cx = x0 + 0.5 + nx * offset;
    const cz = z0 + 0.5 + nz * offset;
    const halfW = width * 0.5;
    const halfH = height * 0.5;
    const thick = 0.03;
    const box: Box3Spec = nx !== 0
      ? { x0: cx - thick, y0: cy - halfH, z0: cz - halfW, x1: cx + thick, y1: cy + halfH, z1: cz + halfW }
      : { x0: cx - halfW, y0: cy - halfH, z0: cz - thick, x1: cx + halfW, y1: cy + halfH, z1: cz + thick };
    if (!clearOfSoldiers(box)) return false;
    usedFace.add(key);
    quads.push({ cx, cy, cz, nx, nz, width, height, slot, isPixo, box });
    return true;
  };

  // 1. Scan building walls facing open ground/streets for signs, pixação, AC units, grilles & parabólicas.
  let signIdx = 0;
  let pixoIdx = 0;
  const maxSigns = 12;
  const maxPixo = 10;

  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const c = y * W + x;
      const k = g.kind[c];
      if (k !== K.BUILDING && k !== K.TANK) continue;
      const band = g.band[c];
      const roof = band + g.floors[c];
      const x0 = cellX0(x), z0 = cellZ0(y);

      for (const [dx, dy, nx, nz] of DIRS) {
        const ax = x + dx, ay = y + dy;
        if (!inb(ax, ay)) continue;
        const ak = kindAt(ax, ay);
        const adjH = solidAt(ax, ay);
        const exposedH = roof - adjH;
        if (exposedH < 0.95) continue;

        const facingStreet = ak === K.OPEN || ak === K.STAIRS || ak === K.WALL;
        const roll = rnd();
        const signChance = dy === -1 ? 0.3 : 0.14;

        // Hand-painted shop sign (prefer south-facing streets visible to camera, above soldier volume).
        if (facingStreet && dy <= 0 && signIdx < maxSigns && exposedH >= 1.2 && roll < signChance) {
          const cy = Math.min(roof - 0.3, adjH + 1.05);
          if (placeWallQuad(x, y, dx, dy, nx, nz, cy, 0.82, 0.36, signIdx % SIGNS.length, false)) {
            signIdx++;
            continue;
          }
        }

        // Owner-tinted pixação tag high on exposed masonry walls.
        if (facingStreet && pixoIdx < maxPixo && exposedH >= 1.3 && roll >= 0.16 && roll < 0.33) {
          const cy = roof - 0.34;
          if (placeWallQuad(x, y, dx, dy, nx, nz, cy, 0.72, 0.38, pixoIdx % PIXACAO_TAGS.length, true)) {
            pixoIdx++;
            continue;
          }
        }

        // High-mounted AC box unit (above head height on exposed walls).
        if (exposedH >= 1.35 && roll >= 0.33 && roll < 0.45) {
          const key = `${x},${y},${dx},${dy},ac`;
          if (!usedFace.has(key)) {
            const cy = Math.min(roof - 0.25, adjH + 1.08);
            const depth = 0.14;
            const span = 0.28;
            const hgt = 0.19;
            const cx = x0 + 0.5 + nx * (0.5 + depth * 0.5);
            const cz = z0 + 0.5 + nz * (0.5 + depth * 0.5);
            const box: Box3Spec = nx !== 0
              ? { x0: cx - depth * 0.5, y0: cy - hgt * 0.5, z0: cz - span * 0.5, x1: cx + depth * 0.5, y1: cy + hgt * 0.5, z1: cz + span * 0.5 }
              : { x0: cx - span * 0.5, y0: cy - hgt * 0.5, z0: cz - depth * 0.5, x1: cx + span * 0.5, y1: cy + hgt * 0.5, z1: cz + depth * 0.5 };
            if (clearOfSoldiers(box)) {
              usedFace.add(key);
              props.push({ kind: 'ac', nx, nz, box, accentHex: rnd() < 0.5 ? '#c7c2b6' : '#9c988e' });
              continue;
            }
          }
        }

        // Wall-mounted satellite dish (parabólica) near upper eaves.
        if (exposedH >= 1.5 && roll >= 0.45 && roll < 0.53) {
          const key = `${x},${y},${dx},${dy},dish`;
          if (!usedFace.has(key)) {
            const cy = roof - 0.14;
            const depth = 0.18;
            const r = 0.15;
            const cx = x0 + 0.5 + nx * (0.5 + depth * 0.5);
            const cz = z0 + 0.5 + nz * (0.5 + depth * 0.5);
            const box: Box3Spec = {
              x0: cx - r, y0: cy - r, z0: cz - r,
              x1: cx + r, y1: cy + r, z1: cz + r,
            };
            if (clearOfSoldiers(box)) {
              usedFace.add(key);
              props.push({ kind: 'dish', nx, nz, box, accentHex: '#b8bfc7' });
              continue;
            }
          }
        }

        // Flush iron grille (grade) on ground-floor facing wall.
        if (facingStreet && exposedH >= 1.1 && roll >= 0.53 && roll < 0.62) {
          const cy = Math.min(roof - 0.35, adjH + 0.96);
          const cx = x0 + 0.5 + nx * 0.515;
          const cz = z0 + 0.5 + nz * 0.515;
          const box: Box3Spec = nx !== 0
            ? { x0: cx - 0.02, y0: cy - 0.18, z0: cz - 0.18, x1: cx + 0.02, y1: cy + 0.18, z1: cz + 0.18 }
            : { x0: cx - 0.18, y0: cy - 0.18, z0: cz - 0.02, x1: cx + 0.18, y1: cy + 0.18, z1: cz + 0.02 };
          if (clearOfSoldiers(box)) {
            props.push({ kind: 'grille', nx, nz, box, accentHex: '#2c3038' });
          }
        }
      }
    }
  }

  // Guarantee at least 3 signs and 4 pixação tags even on unusual generated maps.
  if (signIdx < 3 || pixoIdx < 4) {
    for (let y = 2; y < H - 2 && (signIdx < 3 || pixoIdx < 4); y++) {
      for (let x = 1; x < W - 1 && (signIdx < 3 || pixoIdx < 4); x++) {
        const c = y * W + x;
        if (g.kind[c] !== K.BUILDING) continue;
        const roof = g.band[c] + g.floors[c];
        for (const [dx, dy, nx, nz] of DIRS) {
          if (!inb(x + dx, y + dy)) continue;
          const adjH = solidAt(x + dx, y + dy);
          if (roof - adjH < 1.15) continue;
          if (signIdx < 3 && placeWallQuad(x, y, dx, dy, nx, nz, roof - 0.35, 0.76, 0.34, signIdx % SIGNS.length, false)) {
            signIdx++;
          } else if (pixoIdx < 4 && placeWallQuad(x, y, dx, dy, nx, nz, roof - 0.35, 0.7, 0.36, pixoIdx % PIXACAO_TAGS.length, true)) {
            pixoIdx++;
          }
        }
      }
    }
  }

  // 2. Non-playable VOID rim rooftops: plastic chairs, churrasqueira drum, blue/orange lona tarps.
  // VOID cells are never standable nodes, so clutter here brings life without ever suggesting fake cover.
  for (let y = 2; y < H - 1; y++) {
    for (let x = 0; x < W; x++) {
      const c = y * W + x;
      if (g.kind[c] !== K.VOID) continue;
      // Only decorate VOID cells right beside the playable block.
      const nearPlay = DIRS.some(([dx, dy]) => inb(x + dx, y + dy) && g.kind[(y + dy) * W + (x + dx)] !== K.VOID);
      if (!nearPlay || !rnd || rnd() > 0.36) continue;
      const topY = g.band[c] + 2.55;
      const cx = cellX0(x) + 0.5;
      const cz = cellZ0(y) + 0.5;
      const pick = rnd();
      if (pick < 0.4) {
        const box: Box3Spec = { x0: cx - 0.18, y0: topY, z0: cz - 0.18, x1: cx + 0.18, y1: topY + 0.26, z1: cz + 0.18 };
        if (clearOfSoldiers(box)) props.push({ kind: 'chair', nx: 0, nz: 0, box, accentHex: rnd() < 0.65 ? '#e6e4de' : '#c9382b' });
      } else if (pick < 0.72) {
        const box: Box3Spec = { x0: cx - 0.42, y0: topY, z0: cz - 0.38, x1: cx + 0.42, y1: topY + 0.08, z1: cz + 0.38 };
        if (clearOfSoldiers(box)) props.push({ kind: 'lona', nx: 0, nz: 0, box, accentHex: rnd() < 0.65 ? '#26619c' : '#d66824' });
      } else {
        const box: Box3Spec = { x0: cx - 0.16, y0: topY, z0: cz - 0.16, x1: cx + 0.16, y1: topY + 0.3, z1: cz + 0.16 };
        if (clearOfSoldiers(box)) props.push({ kind: 'grill', nx: 0, nz: 0, box, accentHex: '#2a2d33' });
      }
    }
  }

  // 3. Clotheslines (varais) strung high across open becos/escadão between opposing buildings (well above soldiers!).
  const LAUNDRY_PAL = ['#f5f0e4', '#4d8fd6', '#f2bf38', '#d9483b', '#6ab064', '#e384a6', '#e0ddd2'];
  const maxLines = 9;
  for (let y = 2; y < H - 2 && laundry.length < maxLines; y++) {
    for (let x = 2; x < W - 2 && laundry.length < maxLines; x++) {
      const c = y * W + x;
      if ((g.kind[c] !== K.OPEN && g.kind[c] !== K.STAIRS) || g.ponto[c]) continue;
      const gLvl = g.band[c];
      // Look for buildings on both W & E sides (span 1..3 cells across a beco or escadão).
      for (const span of [1, 2, 3]) {
        const lx = x - 1, rx = x + span;
        if (!inb(lx, y) || !inb(rx, y)) continue;
        let openSpan = true;
        for (let ox = 0; ox < span; ox++) {
          const sk = g.kind[y * W + (x + ox)];
          if ((sk !== K.OPEN && sk !== K.STAIRS) || g.ponto[y * W + (x + ox)]) { openSpan = false; break; }
        }
        if (!openSpan) continue;
        const lk = g.kind[y * W + lx], rk = g.kind[y * W + rx];
        if ((lk !== K.BUILDING && lk !== K.TANK) || (rk !== K.BUILDING && rk !== K.TANK)) continue;
        const lRoof = g.band[y * W + lx] + g.floors[y * W + lx];
        const rRoof = g.band[y * W + rx] + g.floors[y * W + rx];
        const lineY = Math.min(lRoof, rRoof) - 0.16;
        if (lineY < gLvl + 1.25) continue; // well above SOLDIER_HEIGHT (0.78) + drop (0.32)
        if (laundry.length > 1 && rnd() > 0.5) continue;

        const ax = cellX0(lx) + 1.0;
        const bx = cellX0(rx);
        const cz = cellZ0(y) + 0.28 + rnd() * 0.44;
        const count = span === 1 ? 3 : span === 2 ? 5 : 6;
        const garments: LaundryLineSpec['garments'] = [];
        let ok = true;
        for (let i = 0; i < count; i++) {
          const t = (i + 0.5) / count;
          const gx = ax + (bx - ax) * t;
          const sag = 0.08 * 4 * t * (1 - t);
          const width = 0.16 + rnd() * 0.09;
          const drop = 0.2 + rnd() * 0.12;
          const topY = lineY - sag;
          const box: Box3Spec = {
            x0: gx - width * 0.5,
            y0: topY - drop,
            z0: cz - 0.06,
            x1: gx + width * 0.5,
            y1: topY,
            z1: cz + 0.06,
          };
          if (!clearOfSoldiers(box)) { ok = false; break; }
          garments.push({
            t,
            width,
            drop,
            colorHex: LAUNDRY_PAL[Math.floor(rnd() * LAUNDRY_PAL.length) % LAUNDRY_PAL.length],
            box,
          });
        }
        if (ok && garments.length > 0) {
          laundry.push({ ax, ay: lineY, az: cz, bx, by: lineY, bz: cz, garments });
          break;
        }
      }
    }
  }

  // 4. Caramelo's valid safe ground cells (K.OPEN, not Ponto, not ladder).
  const carameloCells: number[] = [];
  for (let c = 0; c < W * H; c++) {
    if (g.kind[c] === K.OPEN && !g.ponto[c] && !g.ladder[c]) carameloCells.push(c);
  }
  const midCells = carameloCells.filter((c) => {
    const cy = Math.floor(c / W);
    return cy >= 3 && cy <= H - 5;
  });
  const pool = midCells.length > 0 ? midCells : carameloCells;
  const carameloStart = pool.length > 0 ? pool[Math.floor(rnd() * pool.length) % pool.length] : -1;

  return { props, quads, laundry, carameloCells, carameloStart };
}

/** True once combat has broken out (first shot, rojão, or casualty) so the tia pulls the laundry in. */
export function shouldRetractLaundry(view: DecorView): boolean {
  if (view.phase === 'deploy') return false;
  if (view.phase === 'result') return true;
  const b = view.battle;
  if (!b) return false;
  for (let i = 0; i < b.soldiers.length; i++) {
    const s = b.soldiers[i];
    if (s.lastFired >= 0 || s.status === 'downed' || s.status === 'dead') return true;
  }
  for (let i = 0; i < b.squads.length; i++) {
    if (b.squads[i].lastFiredAt >= 0 || b.squads[i].signal) return true;
  }
  return false;
}

/** Maps block owner side to the pixação tint colour. */
export function ownerTintColor(owner: Side): THREE.Color {
  return (owner === 'atk' ? PAL.atk : PAL.def).clone();
}

export type CarameloMode = 'idle' | 'wander' | 'flee' | 'hidden';

/**
 * Pure, deterministic controller for Caramelo, the morro's vira-lata mascot.
 * Uses its own visRng (never `battle.rng`). Wanders quiet ground alleys, bolts on gunfire,
 * never shares a cell with any active/downed soldier, and is never shown hurt.
 */
export class CarameloController {
  readonly rnd: () => number;
  cell: number;
  targetCell: number;
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  mode: CarameloMode = 'idle';
  trot = 0;
  private moveT = 0;
  private moveDur = 1;
  private fromX = 0;
  private fromY = 0;
  private fromZ = 0;
  private toX = 0;
  private toY = 0;
  private toZ = 0;
  private pauseLeft = 0.6;
  private validSet: Set<number>;
  private validList: number[];
  private lastT = -1;

  constructor(private readonly g: Grid, validCells: number[], startCell: number, seed: number) {
    this.rnd = visRng(seed ^ 0xca4a3e10);
    this.validList = validCells;
    this.validSet = new Set(validCells);
    this.cell = startCell;
    this.targetCell = startCell;
    if (startCell >= 0) {
      const p = this.cellPos(startCell);
      this.x = this.fromX = this.toX = p[0];
      this.y = this.fromY = this.toY = p[1];
      this.z = this.fromZ = this.toZ = p[2];
    } else {
      this.mode = 'hidden';
    }
  }

  private cellPos(c: number): [number, number, number] {
    const gx = c % this.g.w;
    const gy = (c - gx) / this.g.w;
    return [gx + 0.5 - this.g.w / 2, this.g.band[c], -(gy + 0.5 - this.g.h / 2)];
  }

  private cellXY(c: number): [number, number] {
    const gx = c % this.g.w;
    return [gx, (c - gx) / this.g.w];
  }

  private neighbors(c: number): number[] {
    const [gx, gy] = this.cellXY(c);
    const b = this.g.band[c];
    const out: number[] = [];
    for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) {
      const nx = gx + dx, ny = gy + dy;
      if (nx < 0 || ny < 0 || nx >= this.g.w || ny >= this.g.h) continue;
      const nc = ny * this.g.w + nx;
      if (!this.validSet.has(nc)) continue;
      if (Math.abs(this.g.band[nc] - b) <= 1) out.push(nc);
    }
    return out;
  }

  /** Advance Caramelo by `dt` seconds against the current DecorView. */
  step(dt: number, view: DecorView): void {
    if (this.cell < 0 || this.validList.length === 0) {
      this.mode = 'hidden';
      return;
    }
    const clampedDt = Math.max(0, Math.min(0.15, dt));
    const b = view.battle;

    // Collect occupied cells and active threat positions from the battle (read-only).
    const occupied = new Set<number>();
    const gunfire: Array<[number, number]> = [];
    const threats: Array<[number, number]> = [];
    if (b) {
      for (let i = 0; i < b.soldiers.length; i++) {
        const s = b.soldiers[i];
        if (s.status === 'reserve' || s.status === 'fled' || s.status === 'evacuated' || s.node < 0) continue;
        const sc = b.g.nodes[s.node].cell;
        occupied.add(sc);
        if (s.to >= 0) occupied.add(b.g.nodes[s.to].cell);
        const [sx, sy] = this.cellXY(sc);
        if (s.status === 'active') threats.push([sx, sy]);
        if (s.lastFired >= 0 && b.tick - s.lastFired <= 120) gunfire.push([sx, sy]);
      }
    }

    const heardShots = gunfire.length > 0;
    const [cx, cy] = this.cellXY(this.cell);
    const minDist = (pts: Array<[number, number]>, px: number, py: number): number => {
      let best = Infinity;
      for (let i = 0; i < pts.length; i++) {
        const d = Math.hypot(px - pts[i][0], py - pts[i][1]);
        if (d < best) best = d;
      }
      return best;
    };

    const nearSoldier = minDist(threats, cx, cy) < 2.3;
    const dangerNow = heardShots || nearSoldier;

    // Never share a cell with any soldier: immediately evacuate to a free neighbor or hide safely.
    if (occupied.has(this.cell) || occupied.has(this.targetCell)) {
      const freeNbrs = this.neighbors(this.cell).filter((nc) => !occupied.has(nc));
      if (freeNbrs.length > 0) {
        freeNbrs.sort((a, c2) => {
          const [ax, ay] = this.cellXY(a);
          const [bx, by] = this.cellXY(c2);
          return minDist(threats, bx, by) - minDist(threats, ax, ay);
        });
        this.snapTo(freeNbrs[0]);
        this.mode = dangerNow ? 'flee' : 'wander';
      } else {
        // Completely boxed in by soldiers: duck safely out of sight inside a doorway.
        this.mode = 'hidden';
        return;
      }
    }

    // Re-emerge gently if hidden and danger has passed (deploy / calm result).
    if (this.mode === 'hidden') {
      if (!dangerNow && view.phase === 'deploy') {
        const safe = this.validList.filter((c) => !occupied.has(c));
        if (safe.length > 0) {
          this.snapTo(safe[Math.floor(this.rnd() * safe.length) % safe.length]);
          this.mode = 'idle';
          this.pauseLeft = 0.8;
        }
      }
      return;
    }

    if (dangerNow) {
      if (this.mode !== 'flee') {
        this.mode = 'flee';
        this.pauseLeft = 0;
        // Pick an immediate escape step away from gunfire/threats.
        this.pickEscapeStep(occupied, gunfire.length ? gunfire : threats);
      }
    } else if (this.mode === 'flee') {
      this.mode = 'idle';
      this.pauseLeft = 0.9;
    }

    // Move along current segment.
    if (this.targetCell !== this.cell) {
      this.moveT += clampedDt / this.moveDur;
      this.trot += clampedDt * (this.mode === 'flee' ? 18 : 8);
      if (this.moveT >= 1) {
        this.cell = this.targetCell;
        this.x = this.fromX = this.toX;
        this.y = this.fromY = this.toY;
        this.z = this.fromZ = this.toZ;
        this.moveT = 0;
        if (this.mode === 'flee') {
          // If safely far from gunfire on the edge, tuck into a doorway; otherwise keep running.
          const [nx, ny] = this.cellXY(this.cell);
          const dist = minDist(gunfire.length ? gunfire : threats, nx, ny);
          const atEdge = ny <= 1 || nx <= 1 || nx >= this.g.w - 2;
          if (dist >= 9 && atEdge) {
            this.mode = 'hidden';
          } else {
            this.pickEscapeStep(occupied, gunfire.length ? gunfire : threats);
          }
        } else {
          this.mode = 'idle';
          this.pauseLeft = 0.7 + this.rnd() * 1.4;
        }
      } else {
        const u = this.moveT;
        this.x = this.fromX + (this.toX - this.fromX) * u;
        this.y = this.fromY + (this.toY - this.fromY) * u;
        this.z = this.fromZ + (this.toZ - this.fromZ) * u;
      }
      return;
    }

    // Idle pause before picking next wander cell.
    this.pauseLeft -= clampedDt;
    if (this.pauseLeft <= 0) {
      if (this.mode === 'flee') {
        this.pickEscapeStep(occupied, gunfire.length ? gunfire : threats);
      } else {
        const free = this.neighbors(this.cell).filter((nc) => !occupied.has(nc) && minDist(threats, ...this.cellXY(nc)) >= 2.2);
        if (free.length > 0) {
          const next = free[Math.floor(this.rnd() * free.length) % free.length];
          this.startMove(next, 0.75);
          this.mode = 'wander';
        } else {
          this.pauseLeft = 0.8;
        }
      }
    }
  }

  /** Convenience frame updater taking elapsed time `t`. */
  updateAt(t: number, view: DecorView): void {
    const dt = this.lastT < 0 ? 0.016 : Math.max(0, Math.min(0.1, t - this.lastT));
    this.lastT = t;
    this.step(dt, view);
  }

  private snapTo(c: number): void {
    this.cell = c;
    this.targetCell = c;
    this.moveT = 0;
    const [x, y, z] = this.cellPos(c);
    this.x = this.fromX = this.toX = x;
    this.y = this.fromY = this.toY = y;
    this.z = this.fromZ = this.toZ = z;
  }

  private startMove(nextCell: number, speedCellsPerSec: number): void {
    this.fromX = this.x;
    this.fromY = this.y;
    this.fromZ = this.z;
    const [tx, ty, tz] = this.cellPos(nextCell);
    this.toX = tx;
    this.toY = ty;
    this.toZ = tz;
    const dist = Math.max(0.2, Math.hypot(tx - this.x, tz - this.z));
    this.moveDur = dist / speedCellsPerSec;
    this.moveT = 0;
    this.targetCell = nextCell;
    this.yaw = Math.atan2(tx - this.x, tz - this.z);
  }

  private pickEscapeStep(occupied: Set<number>, threats: Array<[number, number]>): void {
    const free = this.neighbors(this.cell).filter((nc) => !occupied.has(nc));
    if (free.length === 0) {
      this.mode = 'hidden';
      return;
    }
    const score = (c: number) => {
      const [px, py] = this.cellXY(c);
      let minD = Infinity;
      for (let i = 0; i < threats.length; i++) {
        const d = Math.hypot(px - threats[i][0], py - threats[i][1]);
        if (d < minD) minD = d;
      }
      // Prefer moving away from threats and slightly toward the quiet downhill/side edges.
      return minD + (py <= 2 ? 0.4 : 0);
    };
    let best = free[0];
    let bestSc = score(best);
    for (let i = 1; i < free.length; i++) {
      const sc = score(free[i]);
      if (sc > bestSc) { bestSc = sc; best = free[i]; }
    }
    this.startMove(best, 3.4);
  }
}

// ------------------------------------------------------------------ Procedural Canvas2D Atlas (Signs + Pixação)

function makeSignPixoAtlas(): THREE.Texture {
  if (typeof document === 'undefined') {
    const data = new Uint8Array([255, 255, 255, 255]);
    const tex = new THREE.DataTexture(data, 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  const W = 512;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);
  const rnd = visRng(9091);

  // Top half (y = 0..256): 2 cols x 4 rows = 8 hand-painted Carioca shop signs (256x64 each).
  const sw = 256;
  const sh = 64;
  SIGNS.slice(0, 8).forEach((s, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const ox = col * sw;
    const oy = row * sh;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, sw, sh);
    ctx.clip();

    // Weathered painted board background
    ctx.fillStyle = s.bg;
    ctx.fillRect(ox + 2, oy + 2, sw - 4, sh - 4);

    // Accent border frame & top stripe
    ctx.strokeStyle = s.accent;
    ctx.lineWidth = 4;
    ctx.strokeRect(ox + 5, oy + 5, sw - 10, sh - 10);
    ctx.fillStyle = s.accent;
    ctx.fillRect(ox + 5, oy + 5, sw - 10, 6);

    // Hand-painted lettering (slightly crooked)
    ctx.translate(ox + sw / 2, oy + sh / 2 + 2);
    ctx.rotate(s.tilt * 0.001);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.font = '800 21px "Barlow Condensed", "Arial Narrow", sans-serif';
    if (s.line2) {
      ctx.fillText(s.line1, 1.5, -9.5);
      ctx.fillText(s.line2, 1.5, 13.5);
      ctx.fillStyle = s.fg;
      ctx.fillText(s.line1, 0, -11);
      ctx.font = '800 23px "Barlow Condensed", "Arial Narrow", sans-serif';
      ctx.fillText(s.line2, 0, 12);
    } else {
      ctx.fillText(s.line1, 1.5, 1.5);
      ctx.fillStyle = s.fg;
      ctx.fillText(s.line1, 0, 0);
    }
    ctx.restore();

    // Grime & chipped-paint speckles
    for (let k = 0; k < 28; k++) {
      ctx.fillStyle = rnd() < 0.5 ? 'rgba(20,16,12,0.22)' : 'rgba(255,245,230,0.12)';
      ctx.fillRect(ox + 4 + rnd() * (sw - 8), oy + 4 + rnd() * (sh - 8), 2 + rnd() * 5, 1 + rnd() * 3);
    }
  });

  // Bottom half (y = 256..512): 2 cols x 2 rows = 4 angular white-alpha pixação tags (256x128 each).
  const pw = 256;
  const ph = 128;
  PIXACAO_TAGS.slice(0, 4).forEach((tag, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const ox = col * pw;
    const oy = 256 + row * ph;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, pw, ph);
    ctx.clip();

    // Draw angular tall condensed pixo-inspired strokes in pure white (tinted by uOwnerColor in shader).
    ctx.translate(ox + pw / 2, oy + ph / 2);
    ctx.rotate((i % 2 === 0 ? -1 : 1) * 0.04);
    ctx.scale(0.72, 1.45);
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.lineJoin = 'miter';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 46px "Barlow Condensed", "Arial Narrow", sans-serif';
    ctx.fillText(tag, 0, 0);
    // Angular underline slash + crown spike (classic pixo flourish)
    ctx.beginPath();
    ctx.moveTo(-115, 28);
    ctx.lineTo(108, 22);
    ctx.lineTo(86, 33);
    ctx.moveTo(-88, -28);
    ctx.lineTo(-65, -36);
    ctx.lineTo(-42, -26);
    ctx.stroke();
    ctx.restore();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// ------------------------------------------------------------------ Geometry builders

function buildPropsMesh(layout: DecorLayout, mat: THREE.MeshLambertMaterial): THREE.Mesh {
  const b = new Builder();
  const dark = new THREE.Color('#25282e');
  const metal = new THREE.Color('#6b727c');
  const ember = new THREE.Color('#c84e22');

  for (const p of layout.props) {
    const col = new THREE.Color(p.accentHex);
    const { x0, y0, z0, x1, y1, z1 } = p.box;
    const cx = (x0 + x1) * 0.5;
    const cy = (y0 + y1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;

    switch (p.kind) {
      case 'ac': {
        b.box(x0, y0, z0, x1, y1, z1, col, col.clone().multiplyScalar(0.85), 0.7);
        // Dark louver grill face on the outer side
        const inset = 0.03;
        if (p.nx !== 0) {
          const fx = p.nx > 0 ? x1 - 0.015 : x0;
          b.box(fx, y0 + inset, z0 + inset, fx + 0.018, y1 - inset, z1 - inset, dark, dark, 0.9);
        } else {
          const fz = p.nz > 0 ? z1 - 0.015 : z0;
          b.box(x0 + inset, y0 + inset, fz, x1 - inset, y1 - inset, fz + 0.018, dark, dark, 0.9);
        }
        break;
      }
      case 'dish': {
        // Mounting arm + flat-shaded dish plate + LNB tip
        b.box(cx - 0.02, y0, cz - 0.02, cx + 0.02, cy + 0.06, cz + 0.02, dark, dark, 0.8);
        b.box(cx - dx * 0.42, cy - dy * 0.25, cz - dz * 0.42, cx + dx * 0.42, cy + dy * 0.25, cz + dz * 0.42, col, metal, 0.75);
        b.box(cx - 0.025, cy + dy * 0.22, cz - 0.025, cx + 0.025, cy + dy * 0.36, cz + 0.025, dark, dark, 0.9);
        break;
      }
      case 'grille': {
        // Slim iron window bars
        const bars = 3;
        for (let i = 0; i < bars; i++) {
          const u = (i + 0.5) / bars - 0.5;
          if (p.nx !== 0) {
            const bz = cz + u * dz;
            b.box(x0, y0, bz - 0.012, x1, y1, bz + 0.012, col, col, 0.9);
          } else {
            const bx = cx + u * dx;
            b.box(bx - 0.012, y0, z0, bx + 0.012, y1, z1, col, col, 0.9);
          }
        }
        b.box(x0, y0, z0, x1, y0 + 0.02, z1, col, col, 0.9);
        b.box(x0, y1 - 0.02, z0, x1, y1, z1, col, col, 0.9);
        break;
      }
      case 'chair': {
        // White/red monobloc plastic chair
        const seatY = y0 + dy * 0.48;
        b.box(x0, seatY - 0.03, z0, x1, seatY, z1, col, col, 0.8);
        b.box(x0, seatY, z0, x1, y1, z0 + 0.04, col, col, 0.8);
        for (const lx of [x0, x1 - 0.035]) {
          for (const lz of [z0, z1 - 0.035]) {
            b.box(lx, y0, lz, lx + 0.035, seatY - 0.02, lz + 0.035, col, col, 0.7);
          }
        }
        break;
      }
      case 'lona': {
        b.box(x0, y0, z0, x1, y1, z1, col, col.clone().multiplyScalar(0.75), 0.7);
        break;
      }
      case 'grill': {
        // Oil-drum churrasqueira on 4 thin legs with warm coals on top
        const drumY = y0 + dy * 0.45;
        b.box(x0, drumY, z0, x1, y1 - 0.03, z1, col, col, 0.65);
        b.box(x0 + 0.03, y1 - 0.03, z0 + 0.03, x1 - 0.03, y1, z1 - 0.03, ember, ember, 0.9);
        for (const lx of [x0 + 0.01, x1 - 0.04]) {
          for (const lz of [z0 + 0.01, z1 - 0.04]) {
            b.box(lx, y0, lz, lx + 0.03, drumY, lz + 0.03, metal, metal, 0.8);
          }
        }
        break;
      }
    }
  }

  const mesh = new THREE.Mesh(b.geometry(), mat);
  mesh.name = 'decor-props';
  return mesh;
}

function buildSignPixoMesh(
  layout: DecorLayout,
  clipping: THREE.Plane[],
): { mesh: THREE.Mesh; uOwnerColor: { value: THREE.Color } } {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const pixo: number[] = [];

  for (const q of layout.quads) {
    // Tangent right vector so outward normal points along (nx, 0, nz).
    // Cross(right, up=(0,1,0)) = (-right.z, 0, right.x) = (nx, 0, nz) => right = (nz, 0, -nx).
    const rx = q.nz;
    const rz = -q.nx;
    const hw = q.width * 0.5;
    const hh = q.height * 0.5;

    const bl = [q.cx - rx * hw, q.cy - hh, q.cz - rz * hw];
    const br = [q.cx + rx * hw, q.cy - hh, q.cz + rz * hw];
    const tr = [q.cx + rx * hw, q.cy + hh, q.cz + rz * hw];
    const tl = [q.cx - rx * hw, q.cy + hh, q.cz - rz * hw];

    // CanvasTexture has flipY = true by default: canvas y=0 -> v=1, canvas y=512 -> v=0.
    let u0: number, u1: number, v0: number, v1: number;
    if (!q.isPixo) {
      const col = q.slot % 2;
      const row = Math.floor(q.slot / 2);
      u0 = col * 0.5 + 0.004;
      u1 = (col + 1) * 0.5 - 0.004;
      v1 = 1.0 - row * 0.125 - 0.004;
      v0 = 1.0 - (row + 1) * 0.125 + 0.004;
    } else {
      const col = q.slot % 2;
      const row = Math.floor(q.slot / 2);
      u0 = col * 0.5 + 0.004;
      u1 = (col + 1) * 0.5 - 0.004;
      v1 = 0.5 - row * 0.25 - 0.004;
      v0 = 0.5 - (row + 1) * 0.25 + 0.004;
    }

    const verts: Array<[number[], [number, number]]> = [
      [bl, [u0, v0]], [br, [u1, v0]], [tr, [u1, v1]],
      [bl, [u0, v0]], [tr, [u1, v1]], [tl, [u0, v1]],
    ];
    for (const [p, t] of verts) {
      pos.push(p[0], p[1], p[2]);
      nor.push(q.nx, 0, q.nz);
      uv.push(t[0], t[1]);
      pixo.push(q.isPixo ? 1 : 0);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aPixo', new THREE.Float32BufferAttribute(pixo, 1));
  geo.computeBoundingSphere();

  const uOwnerColor = { value: ownerTintColor('def') };
  const mat = new THREE.MeshLambertMaterial({
    map: makeSignPixoAtlas(),
    alphaTest: 0.35,
    side: THREE.FrontSide,
    clippingPlanes: clipping,
  });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uOwnerColor = uOwnerColor;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPixo;\nvarying float vPixo;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvPixo = aPixo;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uOwnerColor;\nvarying float vPixo;')
      .replace('#include <map_fragment>', `#include <map_fragment>\ndiffuseColor.rgb *= mix(vec3(1.0), uOwnerColor, step(0.5, vPixo));`);
  };
  mat.customProgramCacheKey = () => 'vulgo-sign-pixo-v1';

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'decor-signs-pixo';
  return { mesh, uOwnerColor };
}

function buildLaundryMesh(
  layout: DecorLayout,
  clipping: THREE.Plane[],
): { mesh: THREE.Mesh; uTime: { value: number }; uPull: { value: number } } {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const pin: number[] = [];
  const anchor: number[] = [];

  for (const line of layout.laundry) {
    for (const g of line.garments) {
      const c = new THREE.Color(g.colorHex);
      const { x0, y0, z0, x1, y1, z1 } = g.box;
      const cz = (z0 + z1) * 0.5;
      // Two vertical strips per garment so the lower hem bends smoothly in the breeze.
      const ym = (y0 + y1) * 0.5;
      const pushTri = (p: number[][], wPin: number[]) => {
        for (let i = 0; i < 3; i++) {
          pos.push(p[i][0], p[i][1], p[i][2]);
          nor.push(0, 0, 1);
          col.push(c.r, c.g, c.b);
          pin.push(wPin[i]);
          // Pull anchor is the left wall endpoint (ax, ay, az) where the tia reels the varal in.
          anchor.push(line.ax, line.ay, line.az);
        }
      };
      // Upper half (pin 0 -> 0.45)
      pushTri([[x0, ym, cz], [x1, ym, cz], [x1, y1, cz]], [0.45, 0.45, 0]);
      pushTri([[x0, ym, cz], [x1, y1, cz], [x0, y1, cz]], [0.45, 0, 0]);
      // Lower half (pin 0.45 -> 1.0)
      pushTri([[x0, y0, cz], [x1, y0, cz], [x1, ym, cz]], [1, 1, 0.45]);
      pushTri([[x0, y0, cz], [x1, ym, cz], [x0, ym, cz]], [1, 0.45, 0.45]);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aPin', new THREE.Float32BufferAttribute(pin, 1));
  geo.setAttribute('aAnchor', new THREE.Float32BufferAttribute(anchor, 3));
  geo.computeBoundingSphere();

  const uTime = { value: 0 };
  const uPull = { value: 0 };
  const mat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    clippingPlanes: clipping,
  });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.uniforms.uPull = uPull;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uPull;\nattribute float aPin;\nattribute vec3 aAnchor;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
float gust = sin(uTime * 2.8 + position.x * 3.1 + position.z * 2.4) * 0.085
           + sin(uTime * 5.1 + position.x * 6.0) * 0.025;
transformed.z += gust * aPin * (1.0 - uPull);
transformed = mix(transformed, aAnchor, uPull);`);
  };
  mat.customProgramCacheKey = () => 'vulgo-laundry-v1';

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'decor-laundry';
  return { mesh, uTime, uPull };
}

function buildCarameloMesh(mat: THREE.MeshLambertMaterial): THREE.Mesh {
  const b = new Builder();
  const coat = new THREE.Color('#c9863d');
  const belly = new THREE.Color('#dfae68');
  const ear = new THREE.Color('#8c5320');
  const nose = new THREE.Color('#1c1714');

  // Local origin at paws (y=0), facing +Z (matches Math.atan2(dx, dz)).
  // Torso
  b.box(-0.075, 0.12, -0.15, 0.075, 0.25, 0.14, coat, belly, 0.8);
  // Four legs
  for (const lx of [-0.065, 0.03]) {
    for (const lz of [-0.13, 0.085]) {
      b.box(lx, 0, lz, lx + 0.035, 0.13, lz + 0.035, coat, coat, 0.7);
    }
  }
  // Head & snout
  b.box(-0.06, 0.2, 0.11, 0.06, 0.31, 0.23, coat, coat, 0.85);
  b.box(-0.038, 0.2, 0.23, 0.038, 0.26, 0.3, belly, coat, 0.85);
  b.box(-0.018, 0.235, 0.295, 0.018, 0.26, 0.315, nose, nose, 1.0);
  // Floppy vira-lata ears
  b.box(-0.08, 0.22, 0.13, -0.055, 0.31, 0.19, ear, ear, 0.85);
  b.box(0.055, 0.22, 0.13, 0.08, 0.31, 0.19, ear, ear, 0.85);
  // Curled upright tail
  b.box(-0.02, 0.23, -0.18, 0.02, 0.34, -0.13, coat, ear, 0.85);

  const mesh = new THREE.Mesh(b.geometry(), mat);
  mesh.name = 'decor-caramelo';
  return mesh;
}

// ------------------------------------------------------------------ Public entry point

export function buildDecor(ctx: DecorCtx): Decor {
  const { grid, rnd, roofCorners, lampHeads, materials } = ctx;
  const group = new THREE.Group();
  const layout = computeDecorLayout(grid);

  // ---- 1 & 2 (existing): gato wiring (+ laundry cords at 0 extra draw calls) and rebar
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
  // Add clothesline cords into the existing wire buffer (0 extra draw calls).
  for (const line of layout.laundry) {
    sagLine(new THREE.Vector3(line.ax, line.ay, line.az), new THREE.Vector3(line.bx, line.by, line.bz), 0.08);
  }
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  group.add(new THREE.LineSegments(wg, materials.wire));

  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(ctx.rebar, 3));
  group.add(new THREE.LineSegments(rg, materials.rebar));

  // ---- +1: Merged static kitbash props
  const propsMesh = buildPropsMesh(layout, materials.prop);
  if (layout.props.length > 0) group.add(propsMesh);

  // ---- +1: Hand-painted Portuguese signs + live owner-tinted pixação
  const { mesh: signPixoMesh, uOwnerColor } = buildSignPixoMesh(layout, materials.clipping);
  if (layout.quads.length > 0) group.add(signPixoMesh);

  // ---- +1: Wind-animated laundry (pulled in by the tia on the first shot)
  const { mesh: laundryMesh, uTime: laundryTime, uPull: laundryPull } = buildLaundryMesh(layout, materials.clipping);
  if (layout.laundry.length > 0) group.add(laundryMesh);

  // ---- +1: Caramelo, the vira-lata
  const caramelo = new CarameloController(grid, layout.carameloCells, layout.carameloStart, hashMapSeed(grid));
  const carameloMesh = buildCarameloMesh(materials.prop);
  carameloMesh.position.set(caramelo.x, caramelo.y, caramelo.z);
  carameloMesh.visible = caramelo.mode !== 'hidden';
  group.add(carameloMesh);

  let lastOwner: Side = 'def';
  let lastT = -1;

  const update = (t: number, view: DecorView): void => {
    const dt = lastT < 0 ? 0.016 : Math.max(0, Math.min(0.1, t - lastT));
    lastT = t;

    // 1. Pixação tint tracks current block owner.
    if (view.owner !== lastOwner) {
      lastOwner = view.owner;
      uOwnerColor.value.copy(ownerTintColor(view.owner));
    }

    // 2. Laundry waves in breeze during deploy and zips indoors after first shot.
    laundryTime.value = t;
    const retract = shouldRetractLaundry(view);
    const target = retract ? 1 : 0;
    const rate = retract ? 3.2 : 3.5;
    if (laundryPull.value < target) laundryPull.value = Math.min(1, laundryPull.value + dt * rate);
    else if (laundryPull.value > target) laundryPull.value = Math.max(0, laundryPull.value - dt * rate);
    laundryMesh.visible = layout.laundry.length > 0 && laundryPull.value < 0.99;

    // 3. Caramelo wanders quiet alleys and bolts from gunfire, never hurt.
    caramelo.updateAt(t, view);
    carameloMesh.visible = caramelo.mode !== 'hidden';
    if (carameloMesh.visible) {
      const bob = caramelo.mode === 'idle' ? 0 : Math.abs(Math.sin(caramelo.trot)) * (caramelo.mode === 'flee' ? 0.055 : 0.025);
      carameloMesh.position.set(caramelo.x, caramelo.y + bob, caramelo.z);
      carameloMesh.rotation.y = caramelo.yaw;
      carameloMesh.rotation.z = caramelo.mode === 'idle' ? Math.sin(t * 6) * 0.03 : Math.sin(caramelo.trot) * 0.07;
    }
  };

  const state: DecorDebugState = {
    get laundryPull() { return laundryPull.value; },
    get laundryVisible() { return laundryMesh.visible; },
    get ownerColorHex() { return uOwnerColor.value.getHex(); },
    caramelo,
    get drawCalls() { return group.children.length; },
  };

  return { group, layout, update, state };
}
