import * as THREE from 'three';
import type { Battle } from '../sim/battle';
import { K, type Grid } from '../sim/grid';
import type { Side, TimeOfDay } from '../sim/types';
import { PIXACAO_TAGS, SIGNS, type SignSpec } from '../content/signs';
import { PAL, visRng } from './palette';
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
  /** Optional baked world heightfield sampler so VOID-rim rooftop props sit flush on varied roof heights. */
  heightAt?: (x: number, z: number) => number;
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
  kind:
    | 'ac'
    | 'dish'
    | 'antenna'
    | 'awning'
    | 'meter'
    | 'pipe'
    | 'grille'
    | 'chair'
    | 'table'
    | 'crates'
    | 'bricks'
    | 'grill'
    | 'lona';
  /** Outward facade normal for wall props, or 0,0 for roof/edge props. */
  nx: number; nz: number;
  box: Box3Spec;
  accentHex: string;
  /** Optional deterministic variation scalar (0..1) for slight organic yaw or stack count. */
  variant?: number;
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
export function computeDecorLayout(
  g: Grid,
  seed = hashMapSeed(g),
  heightAt?: (x: number, z: number) => number,
): DecorLayout {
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

  // Find Ponto centroid so low wall props (pipes, meters) stay sparse near it and leave mural walls open.
  let pontoX = W * 0.5;
  let pontoY = H * 0.5;
  {
    let sx = 0, sy = 0, sn = 0;
    for (let c = 0; c < W * H; c++) {
      if (!g.ponto[c]) continue;
      sx += c % W;
      sy += Math.floor(c / W);
      sn++;
    }
    if (sn > 0) { pontoX = sx / sn; pontoY = sy / sn; }
  }

  const AWNING_PAL = ['#8d949c', '#989286', '#8a4839', '#3d5e7a', '#6d7569'];
  const CRATE_PAL = ['#d6a62c', '#b8352a', '#2c5f9e', '#347348'];

  // Track placed wall boxes so new props never clip through each other.
  const wallBoxes: Box3Spec[] = [];
  const clearWall = (box: Box3Spec): boolean => {
    if (!clearOfSoldiers(box)) return false;
    for (let i = 0; i < wallBoxes.length; i++) {
      if (boxesOverlap(box, wallBoxes[i])) return false;
    }
    return true;
  };

  // 1. Scan building walls facing open ground/streets for signs, awnings, pixação, AC, dishes, antennas, meters, pipes & grilles.
  let signIdx = 0;
  let pixoIdx = 0;
  let pipeCount = 0;
  let meterCount = 0;
  let awningCount = 0;
  let antennaCount = 0;
  const maxSigns = 12;
  const maxPixo = 10;
  const maxPipes = 12;
  const maxMeters = 8;
  const maxAwnings = 11;
  const maxAntennas = 9;

  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const c = y * W + x;
      const k = g.kind[c];
      if (k !== K.BUILDING && k !== K.TANK) continue;
      const band = g.band[c];
      const roof = band + g.floors[c];
      const x0 = cellX0(x), z0 = cellZ0(y);
      const distPonto = Math.abs(x - pontoX) + Math.abs(y - pontoY);

      for (const [dx, dy, nx, nz] of DIRS) {
        const ax = x + dx, ay = y + dy;
        if (!inb(ax, ay)) continue;
        const ak = kindAt(ax, ay);
        const adjH = solidAt(ax, ay);
        const exposedH = roof - adjH;
        if (exposedH < 0.95) continue;

        const facingStreet = ak === K.OPEN || ak === K.STAIRS || ak === K.WALL;
        const roll = rnd();
        const signChance = dy === -1 ? 0.31 : 0.14;

        // Hand-painted shop sign (prefer south-facing streets visible to camera, above soldier volume).
        if (facingStreet && dy <= 0 && signIdx < maxSigns && exposedH >= 1.2 && roll < signChance) {
          const cy = Math.min(roof - 0.34, adjH + 1.02);
          if (placeWallQuad(x, y, dx, dy, nx, nz, cy, 0.82, 0.36, signIdx % SIGNS.length, false)) {
            const placed = quads[quads.length - 1];
            wallBoxes.push(placed.box);
            signIdx++;
            // Often mount a sloped corrugated rain-hood awning high directly over the shop sign (clear of camera view).
            if (awningCount < maxAwnings && cy + 0.33 <= roof + 0.04 && rnd() < 0.58) {
              const depth = 0.25;
              const span = 0.86;
              const ay0 = cy + 0.19;
              const ay1 = cy + 0.32;
              const acx = x0 + 0.5 + nx * (0.5 + depth * 0.5);
              const acz = z0 + 0.5 + nz * (0.5 + depth * 0.5);
              const abox: Box3Spec = nx !== 0
                ? { x0: acx - depth * 0.5, y0: ay0, z0: acz - span * 0.5, x1: acx + depth * 0.5, y1: ay1, z1: acz + span * 0.5 }
                : { x0: acx - span * 0.5, y0: ay0, z0: acz - depth * 0.5, x1: acx + span * 0.5, y1: ay1, z1: acz + depth * 0.5 };
              if (clearWall(abox)) {
                wallBoxes.push(abox);
                props.push({
                  kind: 'awning', nx, nz, box: abox,
                  accentHex: AWNING_PAL[Math.floor(rnd() * AWNING_PAL.length) % AWNING_PAL.length],
                  variant: rnd(),
                });
                awningCount++;
              }
            }
            continue;
          }
        }

        // Owner-tinted pixação tag high on exposed masonry walls.
        if (facingStreet && pixoIdx < maxPixo && exposedH >= 1.3 && roll >= 0.16 && roll < 0.32) {
          const cy = roof - 0.34;
          if (placeWallQuad(x, y, dx, dy, nx, nz, cy, 0.72, 0.38, pixoIdx % PIXACAO_TAGS.length, true)) {
            wallBoxes.push(quads[quads.length - 1].box);
            pixoIdx++;
            continue;
          }
        }

        // Standalone corrugated shop awning above doorways (strictly high above soldier head height).
        if (facingStreet && dy <= 0 && awningCount < maxAwnings && exposedH >= 1.28 && roll >= 0.32 && roll < 0.38) {
          const depth = 0.27;
          const span = 0.82;
          const ay0 = Math.min(roof - 0.18, adjH + 0.94);
          const ay1 = ay0 + 0.14;
          if (ay0 >= adjH + 0.88) {
            const acx = x0 + 0.5 + nx * (0.5 + depth * 0.5);
            const acz = z0 + 0.5 + nz * (0.5 + depth * 0.5);
            const abox: Box3Spec = nx !== 0
              ? { x0: acx - depth * 0.5, y0: ay0, z0: acz - span * 0.5, x1: acx + depth * 0.5, y1: ay1, z1: acz + span * 0.5 }
              : { x0: acx - span * 0.5, y0: ay0, z0: acz - depth * 0.5, x1: acx + span * 0.5, y1: ay1, z1: acz + depth * 0.5 };
            if (clearWall(abox)) {
              wallBoxes.push(abox);
              props.push({
                kind: 'awning', nx, nz, box: abox,
                accentHex: AWNING_PAL[Math.floor(rnd() * AWNING_PAL.length) % AWNING_PAL.length],
                variant: rnd(),
              });
              awningCount++;
              continue;
            }
          }
        }

        // High-mounted louvered AC condenser unit (above head height on exposed walls).
        if (exposedH >= 1.35 && roll >= 0.38 && roll < 0.49) {
          const key = `${x},${y},${dx},${dy},ac`;
          if (!usedFace.has(key)) {
            const cy = Math.min(roof - 0.24, adjH + 1.12);
            const depth = 0.14;
            const span = 0.29;
            const hgt = 0.20;
            const cx = x0 + 0.5 + nx * (0.5 + depth * 0.5);
            const cz = z0 + 0.5 + nz * (0.5 + depth * 0.5);
            const box: Box3Spec = nx !== 0
              ? { x0: cx - depth * 0.5, y0: cy - hgt * 0.5, z0: cz - span * 0.5, x1: cx + depth * 0.5, y1: cy + hgt * 0.5, z1: cz + span * 0.5 }
              : { x0: cx - span * 0.5, y0: cy - hgt * 0.5, z0: cz - depth * 0.5, x1: cx + span * 0.5, y1: cy + hgt * 0.5, z1: cz + depth * 0.5 };
            if (clearWall(box)) {
              usedFace.add(key);
              wallBoxes.push(box);
              props.push({ kind: 'ac', nx, nz, box, accentHex: rnd() < 0.55 ? '#cbc5b8' : '#a19d92', variant: rnd() });
              continue;
            }
          }
        }

        // Wall-mounted satellite dish (parabólica) near upper eaves — prefer south/east faces matching uniform azimuth.
        if ((nz >= 0 && nx >= 0) && exposedH >= 1.4 && roll >= 0.49 && roll < 0.60) {
          const key = `${x},${y},${dx},${dy},dish`;
          if (!usedFace.has(key)) {
            const cy = roof - 0.12;
            const r = 0.14;
            const cx = x0 + 0.5 + nx * (0.5 + r + 0.01);
            const cz = z0 + 0.5 + nz * (0.5 + r + 0.01);
            const box: Box3Spec = {
              x0: cx - r, y0: cy - r, z0: cz - r,
              x1: cx + r, y1: cy + r, z1: cz + r,
            };
            if (clearWall(box)) {
              usedFace.add(key);
              wallBoxes.push(box);
              props.push({ kind: 'dish', nx, nz, box, accentHex: rnd() < 0.7 ? '#c2c8cf' : '#9ca5ae', variant: rnd() });
              continue;
            }
          }
        }

        // Yagi TV antenna clamped to upper wall eaves (reaches skyward clear of playable roof nodes).
        if (antennaCount < maxAntennas && exposedH >= 1.5 && roll >= 0.60 && roll < 0.66) {
          const key = `${x},${y},${dx},${dy},ant`;
          if (!usedFace.has(key)) {
            const corner = rnd() < 0.5 ? -0.34 : 0.34;
            const tx = nz !== 0 ? corner : 0;
            const tz = nx !== 0 ? corner : 0;
            const cx = x0 + 0.5 + nx * 0.58 + tx;
            const cz = z0 + 0.5 + nz * 0.58 + tz;
            const box: Box3Spec = {
              x0: cx - 0.16, y0: roof - 0.12, z0: cz - 0.16,
              x1: cx + 0.16, y1: roof + 0.52, z1: cz + 0.16,
            };
            if (clearWall(box)) {
              usedFace.add(key);
              wallBoxes.push(box);
              props.push({ kind: 'antenna', nx, nz, box, accentHex: '#9da4ad', variant: rnd() });
              antennaCount++;
              continue;
            }
          }
        }

        // Flush iron grille (grade) on ground-floor facing wall.
        if (facingStreet && exposedH >= 1.1 && roll >= 0.66 && roll < 0.74) {
          const cy = Math.min(roof - 0.35, adjH + 0.98);
          const cx = x0 + 0.5 + nx * 0.515;
          const cz = z0 + 0.5 + nz * 0.515;
          const box: Box3Spec = nx !== 0
            ? { x0: cx - 0.02, y0: cy - 0.17, z0: cz - 0.17, x1: cx + 0.02, y1: cy + 0.17, z1: cz + 0.17 }
            : { x0: cx - 0.17, y0: cy - 0.17, z0: cz - 0.02, x1: cx + 0.17, y1: cy + 0.17, z1: cz + 0.02 };
          if (clearWall(box)) {
            wallBoxes.push(box);
            props.push({ kind: 'grille', nx, nz, box, accentHex: '#2c3038' });
            continue;
          }
        }

        // Flush wall electric meter box (relógio de luz) — away from Ponto to preserve mural walls.
        if (facingStreet && distPonto >= 3 && meterCount < maxMeters && exposedH >= 1.1 && roll >= 0.74 && roll < 0.79) {
          const side = rnd() < 0.5 ? -0.26 : 0.26;
          const tx = nz !== 0 ? side : 0;
          const tz = nx !== 0 ? side : 0;
          const depth = 0.052;
          const span = 0.15;
          const hgt = 0.22;
          const cy = Math.min(roof - 0.28, adjH + 0.64);
          const cx = x0 + 0.5 + nx * (0.5 + depth * 0.5) + tx;
          const cz = z0 + 0.5 + nz * (0.5 + depth * 0.5) + tz;
          const box: Box3Spec = nx !== 0
            ? { x0: cx - depth * 0.5, y0: cy - hgt * 0.5, z0: cz - span * 0.5, x1: cx + depth * 0.5, y1: cy + hgt * 0.5, z1: cz + span * 0.5 }
            : { x0: cx - span * 0.5, y0: cy - hgt * 0.5, z0: cz - depth * 0.5, x1: cx + span * 0.5, y1: cy + hgt * 0.5, z1: cz + depth * 0.5 };
          if (clearWall(box)) {
            wallBoxes.push(box);
            props.push({ kind: 'meter', nx, nz, box, accentHex: rnd() < 0.6 ? '#8c908b' : '#b2aba0', variant: rnd() });
            meterCount++;
            continue;
          }
        }

        // Flush vertical PVC drainpipe tucked at the building corner — away from Ponto to preserve mural walls.
        if (distPonto >= 3.2 && pipeCount < maxPipes && exposedH >= 1.25 && roll >= 0.79 && roll < 0.86) {
          const corner = rnd() < 0.5 ? -0.43 : 0.43;
          const tx = nz !== 0 ? corner : 0;
          const tz = nx !== 0 ? corner : 0;
          const pr = 0.022;
          const cx = x0 + 0.5 + nx * (0.5 + pr + 0.002) + tx;
          const cz = z0 + 0.5 + nz * (0.5 + pr + 0.002) + tz;
          const box: Box3Spec = {
            x0: cx - pr, y0: adjH + 0.05, z0: cz - pr,
            x1: cx + pr, y1: roof - 0.04, z1: cz + pr,
          };
          if (clearWall(box)) {
            wallBoxes.push(box);
            props.push({ kind: 'pipe', nx, nz, box, accentHex: rnd() < 0.65 ? '#d4cfc4' : '#858a90', variant: rnd() });
            pipeCount++;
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

  // 2. Non-playable VOID rim rooftops: lived-in laje culture (bar tables, monobloc chairs, stacked beer crates,
  // unfinished brick stacks, churrasqueira drum, tarps, dishes & Yagi TV antennas).
  // VOID cells are never standable nodes, so clutter here brings dense life without ever suggesting fake cover.
  for (let y = 2; y < H - 1; y++) {
    for (let x = 0; x < W; x++) {
      const c = y * W + x;
      if (g.kind[c] !== K.VOID) continue;
      // Only decorate VOID cells right beside the playable block.
      const nearPlay = DIRS.some(([dx, dy]) => inb(x + dx, y + dy) && g.kind[(y + dy) * W + (x + dx)] !== K.VOID);
      if (!nearPlay || rnd() > 0.54) continue;
      const sampled = heightAt ? heightAt(cellX0(x) + 0.5, cellZ0(y) + 0.5) : -99;
      const topY = sampled > -10 ? sampled : g.band[c] + 2.55;
      const cx = cellX0(x) + 0.5 + (rnd() - 0.5) * 0.16;
      const cz = cellZ0(y) + 0.5 + (rnd() - 0.5) * 0.16;
      const pick = rnd();
      const variant = rnd();
      if (pick < 0.17) {
        const box: Box3Spec = { x0: cx - 0.16, y0: topY, z0: cz - 0.16, x1: cx + 0.16, y1: topY + 0.26, z1: cz + 0.16 };
        if (clearOfSoldiers(box)) props.push({ kind: 'chair', nx: 0, nz: 0, box, accentHex: rnd() < 0.62 ? '#e6e3dc' : '#c4372b', variant });
      } else if (pick < 0.33) {
        // Monobloc plastic bar table + flanking stools
        const box: Box3Spec = { x0: cx - 0.32, y0: topY, z0: cz - 0.28, x1: cx + 0.32, y1: topY + 0.26, z1: cz + 0.28 };
        if (clearOfSoldiers(box)) props.push({ kind: 'table', nx: 0, nz: 0, box, accentHex: rnd() < 0.58 ? '#e6e3dc' : '#c9382b', variant });
      } else if (pick < 0.49) {
        // Stacked plastic beer crates (engradados)
        const box: Box3Spec = { x0: cx - 0.16, y0: topY, z0: cz - 0.14, x1: cx + 0.16, y1: topY + 0.29, z1: cz + 0.14 };
        if (clearOfSoldiers(box)) props.push({ kind: 'crates', nx: 0, nz: 0, box, accentHex: CRATE_PAL[Math.floor(rnd() * CRATE_PAL.length) % CRATE_PAL.length], variant });
      } else if (pick < 0.66) {
        // Unfinished hillside roof brick stack (obra inacabada: tijolo baiano + cement bag)
        const box: Box3Spec = { x0: cx - 0.28, y0: topY, z0: cz - 0.20, x1: cx + 0.28, y1: topY + 0.24, z1: cz + 0.20 };
        if (clearOfSoldiers(box)) props.push({ kind: 'bricks', nx: 0, nz: 0, box, accentHex: '#a55436', variant });
      } else if (pick < 0.79) {
        const box: Box3Spec = { x0: cx - 0.40, y0: topY, z0: cz - 0.36, x1: cx + 0.40, y1: topY + 0.11, z1: cz + 0.36 };
        if (clearOfSoldiers(box)) props.push({ kind: 'lona', nx: 0, nz: 0, box, accentHex: rnd() < 0.62 ? '#26619c' : '#cf6624', variant });
      } else if (pick < 0.89) {
        const box: Box3Spec = { x0: cx - 0.16, y0: topY, z0: cz - 0.16, x1: cx + 0.16, y1: topY + 0.30, z1: cz + 0.16 };
        if (clearOfSoldiers(box)) props.push({ kind: 'grill', nx: 0, nz: 0, box, accentHex: '#2a2d33', variant });
      } else if (pick < 0.95) {
        const box: Box3Spec = { x0: cx - 0.16, y0: topY, z0: cz - 0.16, x1: cx + 0.16, y1: topY + 0.32, z1: cz + 0.16 };
        if (clearOfSoldiers(box)) props.push({ kind: 'dish', nx: 0, nz: 0, box, accentHex: '#bcc3cb', variant });
      } else {
        const box: Box3Spec = { x0: cx - 0.18, y0: topY, z0: cz - 0.18, x1: cx + 0.18, y1: topY + 0.62, z1: cz + 0.18 };
        if (clearOfSoldiers(box)) props.push({ kind: 'antenna', nx: 0, nz: 0, box, accentHex: '#9da4ad', variant });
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

/** Tiny hand-painted emblem icon rendered on the left flank of Carioca shop signs. */
function drawSignIcon(ctx: CanvasRenderingContext2D, icon: NonNullable<SignSpec['icon']>, cx: number, cy: number, color: string, accent: string): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color;
  ctx.fillStyle = accent;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  switch (icon) {
    case 'mug':
      ctx.fillRect(-11, -9, 18, 22);
      ctx.strokeRect(-11, -9, 18, 22);
      ctx.beginPath();
      ctx.arc(7, 2, 6, -Math.PI / 2, Math.PI / 2);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.fillRect(-12, -13, 20, 5);
      break;
    case 'candle':
      ctx.fillStyle = color;
      ctx.fillRect(-5, -2, 10, 17);
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.ellipse(0, -10, 4.5, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'flame':
      ctx.beginPath();
      ctx.moveTo(0, -16);
      ctx.quadraticCurveTo(13, -2, 9, 11);
      ctx.quadraticCurveTo(0, 18, -9, 11);
      ctx.quadraticCurveTo(-13, -2, 0, -16);
      ctx.fill();
      ctx.stroke();
      break;
    case 'moto':
      ctx.beginPath();
      ctx.arc(-10, 9, 6, 0, Math.PI * 2);
      ctx.arc(10, 9, 6, 0, Math.PI * 2);
      ctx.moveTo(-10, 9); ctx.lineTo(-2, -3); ctx.lineTo(8, -3); ctx.lineTo(10, 9);
      ctx.moveTo(6, -9); ctx.lineTo(11, -9);
      ctx.stroke();
      break;
    case 'cut':
      ctx.beginPath();
      ctx.arc(-7, 9, 5, 0, Math.PI * 2);
      ctx.arc(7, 9, 5, 0, Math.PI * 2);
      ctx.moveTo(-4, 5); ctx.lineTo(9, -13);
      ctx.moveTo(4, 5); ctx.lineTo(-9, -13);
      ctx.stroke();
      break;
    case 'eye':
      ctx.beginPath();
      ctx.moveTo(-15, 0);
      ctx.quadraticCurveTo(0, -14, 15, 0);
      ctx.quadraticCurveTo(0, 14, -15, 0);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'dish':
      ctx.beginPath();
      ctx.arc(0, 6, 13, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-15, 9); ctx.lineTo(15, 9);
      ctx.moveTo(-5, -10); ctx.lineTo(-5, -15);
      ctx.moveTo(0, -11); ctx.lineTo(0, -17);
      ctx.moveTo(5, -10); ctx.lineTo(5, -15);
      ctx.stroke();
      break;
    case 'key':
      ctx.beginPath();
      ctx.arc(-8, 0, 7, 0, Math.PI * 2);
      ctx.moveTo(-1, 0); ctx.lineTo(14, 0);
      ctx.moveTo(9, 0); ctx.lineTo(9, 6);
      ctx.moveTo(14, 0); ctx.lineTo(14, 5);
      ctx.stroke();
      break;
  }
  ctx.restore();
}

function makeSignPixoAtlas(): THREE.Texture {
  if (typeof document === 'undefined') {
    const data = new Uint8Array([255, 255, 255, 255]);
    const tex = new THREE.DataTexture(data, 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  // 1024×512 power-of-two atlas: 4 cols × 3 rows = 12 crisp 256×128 signs, bottom row = 4× 256×128 pixação tags.
  const W = 1024;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);
  const rnd = visRng(9091);

  const sw = 256;
  const sh = 128;
  SIGNS.slice(0, 12).forEach((s, i) => {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const ox = col * sw;
    const oy = row * sh;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, sw, sh);
    ctx.clip();

    // Weathered painted board background with subtle top-to-bottom sun fade
    const bgGrad = ctx.createLinearGradient(0, oy, 0, oy + sh);
    bgGrad.addColorStop(0, s.bg);
    bgGrad.addColorStop(1, s.bg);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(ox + 3, oy + 3, sw - 6, sh - 6);
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(ox + 3, oy + sh - 22, sw - 6, 19);

    // Double accent border frame & top painted header band
    ctx.strokeStyle = s.accent;
    ctx.lineWidth = 6;
    ctx.strokeRect(ox + 8, oy + 8, sw - 16, sh - 16);
    ctx.fillStyle = s.accent;
    ctx.fillRect(ox + 8, oy + 8, sw - 16, 11);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(ox + 13, oy + 21, sw - 26, sh - 34);

    // Corner mounting screw/rust dots
    ctx.fillStyle = 'rgba(30,22,16,0.55)';
    for (const [rx, ry] of [[16, 16], [sw - 16, 16], [16, sh - 16], [sw - 16, sh - 16]]) {
      ctx.beginPath();
      ctx.arc(ox + rx, oy + ry, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Optional painted emblem on the left flank
    const hasIcon = !!s.icon;
    if (s.icon) {
      drawSignIcon(ctx, s.icon, ox + 39, oy + sh / 2 + 5, s.fg, s.accent);
    }

    // Hand-painted lettering (slightly tilted)
    const tx = ox + (hasIcon ? sw * 0.575 : sw * 0.5);
    const maxW = hasIcon ? sw - 84 : sw - 38;
    ctx.translate(tx, oy + sh / 2 + 5);
    ctx.rotate(s.tilt * 0.001);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const fitText = (text: string, startPx: number, y: number) => {
      let px = startPx;
      ctx.font = `800 ${px}px "Barlow Condensed", "Arial Narrow", sans-serif`;
      while (ctx.measureText(text).width > maxW && px > 18) {
        px -= 2;
        ctx.font = `800 ${px}px "Barlow Condensed", "Arial Narrow", sans-serif`;
      }
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.fillText(text, 2, y + 2);
      ctx.fillStyle = s.fg;
      ctx.fillText(text, 0, y);
    };

    if (s.line2) {
      fitText(s.line1, 35, -17);
      fitText(s.line2, 37, 20);
    } else {
      fitText(s.line1, 42, 0);
    }
    ctx.restore();

    // Subtle vertical rain grime & chipped-paint speckles
    for (let k = 0; k < 4; k++) {
      const gx = ox + 18 + rnd() * (sw - 36);
      const rg = ctx.createLinearGradient(gx, oy, gx, oy + sh);
      rg.addColorStop(0, 'rgba(24,18,12,0.18)');
      rg.addColorStop(1, 'rgba(24,18,12,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(gx, oy + 4, 2 + rnd() * 3, sh * (0.4 + rnd() * 0.45));
    }
    for (let k = 0; k < 36; k++) {
      ctx.fillStyle = rnd() < 0.55 ? 'rgba(20,16,12,0.2)' : 'rgba(255,245,230,0.12)';
      ctx.fillRect(ox + 6 + rnd() * (sw - 12), oy + 6 + rnd() * (sh - 12), 2 + rnd() * 6, 1.5 + rnd() * 3);
    }
  });

  // Bottom row (y = 384..512): 4 cols × 1 row = 4 angular white-alpha pixação tags (256×128 each).
  const pw = 256;
  const ph = 128;
  PIXACAO_TAGS.slice(0, 4).forEach((tag, i) => {
    const ox = i * pw;
    const oy = 384;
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

/**
 * Lightweight merged vertex-colored mesh builder supporting both axis-aligned and oriented boxes
 * (for uniform-azimuth satellite dishes, sloped corrugated awnings, Yagi antennas & rotated bar stools).
 */
class PropBuilder {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private mat: number[] = [];

  private pushQuad(p: number[][], n: readonly number[], cTop: THREE.Color, cBot: THREE.Color): void {
    const [a, b, d] = [p[0], p[1], p[2]];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const order = cx * n[0] + cy * n[1] + cz * n[2] >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    const cols = [cBot, cBot, cTop, cTop];
    for (const i of order) {
      this.pos.push(p[i][0], p[i][1], p[i][2]);
      this.nor.push(n[0], n[1], n[2]);
      this.col.push(cols[i].r, cols[i].g, cols[i].b);
      this.mat.push(0);
    }
  }

  /** Axis-aligned box with vertical grime gradient (top + 4 sides + optional bottom). */
  box(
    x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
    top: THREE.Color, side: THREE.Color, grime = 0.72, includeBottom = false,
  ): void {
    this.pushQuad([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]], [0, 1, 0], top, top);
    if (includeBottom) {
      const bot = side.clone().multiplyScalar(0.55);
      this.pushQuad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], bot, bot);
    }
    const lo = side.clone().multiplyScalar(grime);
    this.pushQuad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], side, lo);
    this.pushQuad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], side, lo);
    this.pushQuad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], side, lo);
    this.pushQuad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], side, lo);
  }

  /** Arbitrary oriented box centered at `c` with orthogonal basis `(ux, uy, uz)` and half-extents `(hx, hy, hz)`. */
  obox(
    cx: number, cy: number, cz: number,
    ux: readonly [number, number, number],
    uy: readonly [number, number, number],
    uz: readonly [number, number, number],
    hx: number, hy: number, hz: number,
    color: THREE.Color,
  ): void {
    const pt = (sx: number, sy: number, sz: number): number[] => [
      cx + ux[0] * sx * hx + uy[0] * sy * hy + uz[0] * sz * hz,
      cy + ux[1] * sx * hx + uy[1] * sy * hy + uz[1] * sz * hz,
      cz + ux[2] * sx * hx + uy[2] * sy * hy + uz[2] * sz * hz,
    ];
    const faces: Array<[readonly number[], number[][], number]> = [
      [uy, [pt(-1, 1, -1), pt(-1, 1, 1), pt(1, 1, 1), pt(1, 1, -1)], 1.0],
      [[-uy[0], -uy[1], -uy[2]], [pt(-1, -1, -1), pt(1, -1, -1), pt(1, -1, 1), pt(-1, -1, 1)], 0.58],
      [uz, [pt(-1, -1, 1), pt(1, -1, 1), pt(1, 1, 1), pt(-1, 1, 1)], 0.88],
      [[-uz[0], -uz[1], -uz[2]], [pt(1, -1, -1), pt(-1, -1, -1), pt(-1, 1, -1), pt(1, 1, -1)], 0.78],
      [ux, [pt(1, -1, 1), pt(1, -1, -1), pt(1, 1, -1), pt(1, 1, 1)], 0.84],
      [[-ux[0], -ux[1], -ux[2]], [pt(-1, -1, -1), pt(-1, -1, 1), pt(-1, 1, 1), pt(-1, 1, -1)], 0.76],
    ];
    for (const [n, q, sh] of faces) {
      const c = color.clone().multiplyScalar(sh);
      this.pushQuad(q, n, c, c);
    }
  }

  /** Yaw-rotated axis-level box centered horizontally at `(cx, cz)` spanning `y0..y1`. */
  yawBox(
    cx: number, y0: number, cz: number, sx: number, sy: number, sz: number, yaw: number, color: THREE.Color,
  ): void {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    this.obox(cx, y0 + sy * 0.5, cz, [c, 0, -s], [0, 1, 0], [s, 0, c], sx * 0.5, sy * 0.5, sz * 0.5, color);
  }

  geometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    geo.setAttribute('aMat', new THREE.Float32BufferAttribute(this.mat, 1));
    geo.computeBoundingSphere();
    return geo;
  }
}

/** Uniform geostationary dish azimuth basis — every parabólica on the morro points the exact same sky arc. */
const DISH_BASIS = (() => {
  const fwd = new THREE.Vector3(0.46, 0.54, 0.70).normalize();
  const right = new THREE.Vector3(0, 1, 0).cross(fwd).normalize();
  const up = fwd.clone().cross(right).normalize();
  return {
    u: [right.x, right.y, right.z] as readonly [number, number, number],
    v: [up.x, up.y, up.z] as readonly [number, number, number],
    n: [fwd.x, fwd.y, fwd.z] as readonly [number, number, number],
  };
})();

/** Uniform broadcast transmitter azimuth for Yagi TV antennas across the hillside. */
const ANT_YAW = 0.58;

function addMonoblocChair(b: PropBuilder, cx: number, y0: number, cz: number, size: number, hgt: number, yaw: number, col: THREE.Color): void {
  const seatY = y0 + hgt * 0.46;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const off = (lx: number, lz: number): [number, number] => [cx + lx * c + lz * s, cz - lx * s + lz * c];
  const half = size * 0.5;
  // Seat slab
  b.yawBox(cx, seatY - 0.024, cz, size, 0.026, size, yaw, col);
  // Slightly inset backrest + twin side armrests
  const [bx, bz] = off(0, -half + 0.018);
  b.yawBox(bx, seatY, bz, size * 0.96, hgt * 0.52, 0.028, yaw, col);
  for (const sx of [-1, 1]) {
    const [ax, az] = off(sx * (half - 0.015), -0.01);
    b.yawBox(ax, seatY + hgt * 0.16, az, 0.024, 0.022, size * 0.76, yaw, col.clone().multiplyScalar(0.95));
  }
  // 4 slim legs
  const darkCol = col.clone().multiplyScalar(0.86);
  for (const lx of [-half + 0.018, half - 0.018]) {
    for (const lz of [-half + 0.018, half - 0.018]) {
      const [px, pz] = off(lx, lz);
      b.yawBox(px, y0, pz, 0.026, seatY - y0 - 0.02, 0.026, yaw, darkCol);
    }
  }
}

function buildPropsMesh(layout: DecorLayout, mat: THREE.MeshLambertMaterial): THREE.Mesh {
  const b = new PropBuilder();
  const dark = new THREE.Color('#23262c');
  const glass = new THREE.Color('#19222b');
  const metal = new THREE.Color('#6f7782');
  const metalDark = new THREE.Color('#464c54');
  const ember = new THREE.Color('#c84e22');
  const brickDark = new THREE.Color('#863e24');
  const cement = new THREE.Color('#9e978b');
  const bottle = new THREE.Color('#5a3d1e');
  const stone = new THREE.Color('#696762');

  for (const p of layout.props) {
    const col = new THREE.Color(p.accentHex);
    const colDark = col.clone().multiplyScalar(0.82);
    const { x0, y0, z0, x1, y1, z1 } = p.box;
    const cx = (x0 + x1) * 0.5;
    const cy = (y0 + y1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    const v = p.variant ?? 0.5;

    switch (p.kind) {
      case 'ac': {
        // Condenser cabinet + twin underside wall brackets + side pipe stub + horizontal louver slats + fan recess
        b.box(x0, y0 + 0.022, z0, x1, y1, z1, col, colDark, 0.72, true);
        // Subtle top drip lip
        b.box(x0 - 0.004, y1 - 0.014, z0 - 0.004, x1 + 0.004, y1, z1 + 0.004, colDark, colDark, 0.85);
        // Underside L-brackets
        for (const s of [-0.32, 0.32]) {
          if (p.nx !== 0) {
            const bz = cz + s * dz;
            b.box(x0, y0, bz - 0.012, x1 - 0.01, y0 + 0.024, bz + 0.012, metalDark, metalDark, 0.85, true);
          } else {
            const bx = cx + s * dx;
            b.box(bx - 0.012, y0, z0, bx + 0.012, y0 + 0.024, z1 - 0.01, metalDark, metalDark, 0.85, true);
          }
        }
        // Recessed dark fan louver grille with 4 crisp horizontal slats
        const inset = 0.028;
        const gy0 = y0 + 0.045;
        const gy1 = y1 - 0.028;
        const slats = 4;
        if (p.nx !== 0) {
          const fx = p.nx > 0 ? x1 - 0.01 : x0 - 0.006;
          b.box(fx, gy0, z0 + inset, fx + 0.016, gy1, z1 - inset * 2.2, dark, dark, 0.9);
          for (let i = 0; i < slats; i++) {
            const sy = gy0 + ((i + 0.5) / slats) * (gy1 - gy0);
            b.box(fx + (p.nx > 0 ? 0.004 : -0.003), sy - 0.005, z0 + inset, fx + (p.nx > 0 ? 0.019 : 0.012), sy + 0.005, z1 - inset * 2.2, colDark, colDark, 0.9);
          }
          // Service valve cover block on right flank
          b.box(cx - 0.025, y0 + 0.04, z1 - 0.01, cx + 0.025, y0 + 0.11, z1 + 0.014, metalDark, metalDark, 0.85);
        } else {
          const fz = p.nz > 0 ? z1 - 0.01 : z0 - 0.006;
          b.box(x0 + inset, gy0, fz, x1 - inset * 2.2, gy1, fz + 0.016, dark, dark, 0.9);
          for (let i = 0; i < slats; i++) {
            const sy = gy0 + ((i + 0.5) / slats) * (gy1 - gy0);
            b.box(x0 + inset, sy - 0.005, fz + (p.nz > 0 ? 0.004 : -0.003), x1 - inset * 2.2, sy + 0.005, fz + (p.nz > 0 ? 0.019 : 0.012), colDark, colDark, 0.9);
          }
          b.box(x1 - 0.01, y0 + 0.04, cz - 0.025, x1 + 0.014, y0 + 0.11, cz + 0.025, metalDark, metalDark, 0.85);
        }
        break;
      }

      case 'dish': {
        // Uniform-azimuth angled parabolic satellite dish (back rim, bright concave plate, LNB feed horn & arm)
        const { u, v: bv, n } = DISH_BASIS;
        const rad = Math.min(dx, dy, dz) * 0.44;
        // Support mast / wall L-arm
        if (p.nx !== 0 || p.nz !== 0) {
          const wx = cx - p.nx * (dx * 0.48);
          const wz = cz - p.nz * (dz * 0.48);
          b.box(Math.min(wx, cx) - 0.012, cy - 0.06, Math.min(wz, cz) - 0.012, Math.max(wx, cx) + 0.012, cy - 0.036, Math.max(wz, cz) + 0.012, metalDark, metalDark, 0.85, true);
        }
        b.box(cx - 0.013, p.nx === 0 && p.nz === 0 ? y0 : cy - 0.06, cz - 0.013, cx + 0.013, cy + 0.01, cz + 0.013, metalDark, metalDark, 0.85);
        // Stepped octagonal-feel dish bowl facing uniform DISH_BASIS.n
        const rimCol = col.clone().multiplyScalar(0.76);
        b.obox(cx, cy + 0.01, cz, u, bv, n, rad * 0.86, rad * 0.86, 0.014, rimCol);
        // Slightly rotated second square makes a crisp 8-point circular parabolic silhouette!
        const r45 = Math.SQRT1_2;
        const u45: readonly [number, number, number] = [u[0] * r45 + bv[0] * r45, u[1] * r45 + bv[1] * r45, u[2] * r45 + bv[2] * r45];
        const v45: readonly [number, number, number] = [-u[0] * r45 + bv[0] * r45, -u[1] * r45 + bv[1] * r45, -u[2] * r45 + bv[2] * r45];
        b.obox(cx + n[0] * 0.008, cy + 0.01 + n[1] * 0.008, cz + n[2] * 0.008, u45, v45, n, rad * 0.78, rad * 0.78, 0.010, col);
        // Feed arm + LNB receiver head projecting forward along dish normal
        b.obox(cx + n[0] * (rad * 0.48), cy + 0.01 + n[1] * (rad * 0.48) - bv[1] * 0.018, cz + n[2] * (rad * 0.48), u, bv, n, 0.008, 0.008, rad * 0.46, dark);
        b.obox(cx + n[0] * (rad * 0.92), cy + 0.01 + n[1] * (rad * 0.92), cz + n[2] * (rad * 0.92), u, bv, n, 0.017, 0.017, 0.022, dark);
        break;
      }

      case 'antenna': {
        // Yagi TV antenna: galvanized vertical mast + horizontal boom on uniform broadcast azimuth + 5 graduated dipoles
        const mastH = dy * 0.88;
        const boomY = y0 + mastH;
        // Clamp bracket to wall if wall-mounted
        if (p.nx !== 0 || p.nz !== 0) {
          const wx = cx - p.nx * 0.09;
          const wz = cz - p.nz * 0.09;
          b.box(Math.min(wx, cx) - 0.01, y0 + 0.02, Math.min(wz, cz) - 0.01, Math.max(wx, cx) + 0.01, y0 + 0.04, Math.max(wz, cz) + 0.01, metalDark, metalDark, 0.9);
        }
        // Vertical mast
        b.box(cx - 0.009, y0, cz - 0.009, cx + 0.009, boomY + 0.04, cz + 0.009, metal, metalDark, 0.8);
        // Horizontal boom + graduated reflector/director cross-elements
        const yaw = ANT_YAW + (v - 0.5) * 0.08;
        const cs = Math.cos(yaw), sn = Math.sin(yaw);
        b.yawBox(cx, boomY, cz, 0.012, 0.012, 0.28, yaw, col);
        const elems: Array<[number, number]> = [[-0.125, 0.25], [-0.065, 0.22], [0.0, 0.18], [0.065, 0.15], [0.125, 0.12]];
        for (const [ez, ew] of elems) {
          b.yawBox(cx + sn * ez, boomY + 0.002, cz + cs * ez, ew, 0.009, 0.009, yaw, col);
        }
        break;
      }

      case 'awning': {
        // Sloped corrugated metal / fibrocimento shop awning (pitched down away from wall) + side brace struts
        const slope = 0.28; // rad (~16° pitch)
        const cs = Math.cos(slope), sn = Math.sin(slope);
        const span = p.nx !== 0 ? dz : dx;
        const depth = p.nx !== 0 ? dx : dz;
        const halfSpan = span * 0.5;
        const halfDepth = depth * 0.52;
        const ribs = 6;
        // Outward normal `out` = (p.nx, 0, p.nz), tangent `tan` = (p.nz, 0, -p.nx)
        const tan: readonly [number, number, number] = [p.nz, 0, -p.nx];
        const roofFwd: readonly [number, number, number] = [p.nx * cs, -sn, p.nz * cs];
        const roofUp: readonly [number, number, number] = [p.nx * sn, cs, p.nz * sn];
        const midY = (y0 + y1) * 0.5 + 0.01;
        // Base corrugated sheet
        b.obox(cx, midY, cz, tan, roofUp, roofFwd, halfSpan, 0.010, halfDepth, colDark);
        // Alternating raised corrugation ridges for crisp light catch from overview
        const ribW = span / (ribs * 2.1);
        for (let i = 0; i < ribs; i++) {
          const u = ((i + 0.5) / ribs - 0.5) * (span - ribW * 1.4);
          const rc = i % 2 === 0 ? col : col.clone().multiplyScalar(0.92);
          b.obox(
            cx + tan[0] * u + roofUp[0] * 0.011,
            midY + roofUp[1] * 0.011,
            cz + tan[2] * u + roofUp[2] * 0.011,
            tan, roofUp, roofFwd, ribW * 0.55, 0.007, halfDepth * 0.99, rc,
          );
        }
        // Thin dark front drip fascia lip
        const fx = cx + roofFwd[0] * halfDepth;
        const fy = midY + roofFwd[1] * halfDepth - 0.012;
        const fz = cz + roofFwd[2] * halfDepth;
        b.obox(fx, fy, fz, tan, [0, 1, 0], [p.nx, 0, p.nz], halfSpan, 0.016, 0.008, metalDark);
        // Two slim underside wall strut brackets (strictly inside p.box height y0..y1)
        for (const s of [-0.42, 0.42]) {
          const u = s * span;
          b.obox(
            cx + tan[0] * u, y0 + 0.018, cz + tan[2] * u,
            tan, [0, 1, 0], [p.nx, 0, p.nz], 0.010, 0.010, halfDepth * 0.85, dark,
          );
        }
        break;
      }

      case 'meter': {
        // Wall electric meter box (relógio de luz): steel cabinet, rain lip, dark reading window, vertical conduit
        b.box(x0, y0, z0, x1, y1 - 0.012, z1, col, colDark, 0.78, true);
        // Sloped top rain cap
        b.box(x0 - 0.005, y1 - 0.014, z0 - 0.005, x1 + 0.005, y1, z1 + 0.005, metalDark, metalDark, 0.88);
        // Dark viewing window pane on outer face
        if (p.nx !== 0) {
          const fx = p.nx > 0 ? x1 - 0.004 : x0 - 0.006;
          b.box(fx, cy + 0.005, cz - 0.036, fx + 0.010, cy + 0.062, cz + 0.036, glass, glass, 1.0);
          b.box(fx + (p.nx > 0 ? 0.002 : -0.002), cy + 0.025, cz - 0.02, fx + (p.nx > 0 ? 0.009 : 0.005), cy + 0.042, cz + 0.02, col, col, 0.95);
        } else {
          const fz = p.nz > 0 ? z1 - 0.004 : z0 - 0.006;
          b.box(cx - 0.036, cy + 0.005, fz, cx + 0.036, cy + 0.062, fz + 0.010, glass, glass, 1.0);
          b.box(cx - 0.02, cy + 0.025, fz + (p.nz > 0 ? 0.002 : -0.002), cx + 0.02, cy + 0.042, fz + (p.nz > 0 ? 0.009 : 0.005), col, col, 0.95);
        }
        // Short conduit collar out top & bottom
        b.box(cx - 0.012, y1, cz - 0.012, cx + 0.012, y1 + 0.14, cz + 0.012, metalDark, metalDark, 0.85);
        break;
      }

      case 'pipe': {
        // Flush vertical PVC drainpipe with dark iron wall-clamp rings and bottom splash elbow
        b.box(x0 + 0.004, y0 + 0.04, z0 + 0.004, x1 - 0.004, y1, z1 - 0.004, col, colDark, 0.72);
        // Clamp straps every ~0.52 units
        for (let sy = y0 + 0.24; sy < y1 - 0.12; sy += 0.52) {
          b.box(x0, sy - 0.012, z0, x1, sy + 0.012, z1, dark, dark, 0.9);
        }
        // Top collector collar
        b.box(x0 - 0.004, y1 - 0.04, z0 - 0.004, x1 + 0.004, y1, z1 + 0.004, colDark, colDark, 0.85);
        // Short bottom splash elbow kick outward
        b.box(
          x0 + Math.min(0, p.nx * 0.026), y0, z0 + Math.min(0, p.nz * 0.026),
          x1 + Math.max(0, p.nx * 0.026), y0 + 0.048, z1 + Math.max(0, p.nz * 0.026),
          col, colDark, 0.7, true,
        );
        break;
      }

      case 'grille': {
        // Slim iron window bars + double frame
        const bars = 4;
        for (let i = 0; i < bars; i++) {
          const u = (i + 0.5) / bars - 0.5;
          if (p.nx !== 0) {
            const bz = cz + u * (dz - 0.03);
            b.box(x0, y0, bz - 0.009, x1, y1, bz + 0.009, col, col, 0.9);
          } else {
            const bx = cx + u * (dx - 0.03);
            b.box(bx - 0.009, y0, z0, bx + 0.009, y1, z1, col, col, 0.9);
          }
        }
        b.box(x0, y0, z0, x1, y0 + 0.018, z1, col, col, 0.9);
        b.box(x0, cy - 0.008, z0, x1, cy + 0.008, z1, col, col, 0.9);
        b.box(x0, y1 - 0.018, z0, x1, y1, z1, col, col, 0.9);
        break;
      }

      case 'chair': {
        addMonoblocChair(b, cx, y0, cz, Math.min(dx, dz) * 0.82, dy, v * Math.PI * 2, col);
        break;
      }

      case 'table': {
        // Classic Brazilian monobloc plastic bar table flanked by 2 slightly rotated stools/chairs
        const yaw = (v - 0.5) * 0.7;
        const cs = Math.cos(yaw), sn = Math.sin(yaw);
        const topY = y0 + dy * 0.84;
        const tw = 0.28;
        b.yawBox(cx, topY - 0.026, cz, tw, 0.028, tw, yaw, col);
        const legCol = col.clone().multiplyScalar(0.86);
        for (const lx of [-tw * 0.42, tw * 0.42]) {
          for (const lz of [-tw * 0.42, tw * 0.42]) {
            b.yawBox(cx + lx * cs + lz * sn, y0, cz - lx * sn + lz * cs, 0.026, topY - y0 - 0.022, 0.026, yaw, legCol);
          }
        }
        // Two brown 600ml garrafas resting on top
        b.box(cx - 0.04, topY, cz - 0.02, cx - 0.015, topY + 0.055, cz + 0.005, bottle, bottle, 0.85);
        b.box(cx + 0.03, topY, cz + 0.02, cx + 0.052, topY + 0.048, cz + 0.042, bottle, bottle, 0.85);
        // Two flanking stools / chairs
        const off = 0.22;
        addMonoblocChair(b, cx - off * cs, y0, cz + off * sn, 0.14, dy * 0.92, yaw + Math.PI * 0.52, col);
        addMonoblocChair(b, cx + off * cs, y0, cz - off * sn, 0.14, dy * 0.92, yaw - Math.PI * 0.44, col);
        break;
      }

      case 'crates': {
        // Stacked plastic beer crates (engradados) with dark interior lattice & subtle bottle tops
        const tiers = v > 0.45 ? 3 : 2;
        const cw = 0.21, cd = 0.16, ch = 0.09;
        for (let t = 0; t < tiers; t++) {
          const ty = y0 + t * ch;
          const yaw = (v - 0.5) * 0.8 + (t === tiers - 1 ? 0.18 : t * -0.07);
          const shade = col.clone().multiplyScalar(0.9 + t * 0.05);
          b.yawBox(cx, ty, cz, cw, ch - 0.005, cd, yaw, shade);
          // Darker open top rim with amber bottle-neck grid on topmost crate
          if (t === tiers - 1) {
            b.yawBox(cx, ty + ch - 0.007, cz, cw - 0.032, 0.008, cd - 0.032, yaw, dark);
            b.yawBox(cx, ty + ch - 0.003, cz, cw - 0.06, 0.012, cd - 0.06, yaw, bottle);
          } else {
            b.yawBox(cx, ty + ch - 0.012, cz, cw + 0.004, 0.010, cd + 0.004, yaw, colDark);
          }
        }
        break;
      }

      case 'bricks': {
        // Unfinished hillside roof masonry stack (obra inacabada): staggered tijolo baiano tiers + cement sack
        const yaw = (v - 0.5) * 0.55;
        const cs = Math.cos(yaw), sn = Math.sin(yaw);
        const bw = 0.095, bh = 0.056, bd = 0.062;
        for (let tier = 0; tier < 3; tier++) {
          const cols = tier === 2 ? 2 : 3;
          const rows = tier === 2 ? 2 : 2;
          for (let ix = 0; ix < cols; ix++) {
            for (let iz = 0; iz < rows; iz++) {
              const lx = -0.14 + ix * (bw + 0.008) + (tier % 2) * 0.015;
              const lz = -0.04 + iz * (bd + 0.008);
              const bx = cx + lx * cs + lz * sn;
              const bz = cz - lx * sn + lz * cs;
              const bc = (ix + iz + tier) % 2 === 0 ? col : brickDark;
              b.yawBox(bx, y0 + tier * bh, bz, bw, bh - 0.004, bd, yaw, bc);
            }
          }
        }
        // Weathered grey kraft cement bag leaned beside the brick pallet
        const sx = cx + 0.16 * cs, sz = cz - 0.16 * sn;
        b.yawBox(sx, y0, sz, 0.16, 0.058, 0.12, yaw + 0.25, cement);
        b.yawBox(sx, y0 + 0.054, sz, 0.14, 0.048, 0.11, yaw + 0.14, cement.clone().multiplyScalar(0.92));
        break;
      }

      case 'lona': {
        // Weighted rooftop lona tarp with low center ridge fold & corner concrete blocks
        const midX = (x0 + x1) * 0.5;
        const hLow = y0 + dy * 0.55;
        b.box(x0, y0, z0, x1, hLow, z1, colDark, colDark, 0.72);
        b.box(midX - dx * 0.22, hLow, z0 + 0.02, midX + dx * 0.22, y1, z1 - 0.02, col, colDark, 0.85);
        // Corner cinder-block weights keeping the tarp from blowing off the morro
        for (const wx of [x0 + 0.02, x1 - 0.08]) {
          for (const wz of [z0 + 0.02, z1 - 0.08]) {
            b.box(wx, hLow, wz, wx + 0.06, hLow + 0.036, wz + 0.05, stone, stone, 0.8);
          }
        }
        break;
      }

      case 'grill': {
        // Oil-drum churrasqueira on 4 thin legs with warm coals & chrome grate bars
        const drumY = y0 + dy * 0.45;
        b.box(x0, drumY, z0, x1, y1 - 0.032, z1, col, col, 0.65, true);
        b.box(x0 + 0.028, y1 - 0.034, z0 + 0.028, x1 - 0.028, y1 - 0.008, z1 - 0.028, ember, ember, 0.92);
        // Grate bars across the embers
        for (let i = 0; i < 4; i++) {
          const gz = z0 + 0.035 + (i / 3) * (dz - 0.07);
          b.box(x0 + 0.015, y1 - 0.008, gz - 0.006, x1 - 0.015, y1, gz + 0.006, metal, metal, 0.95);
        }
        // Lower cross-shelf & 4 steel legs
        b.box(x0 + 0.02, y0 + dy * 0.16, z0 + 0.02, x1 - 0.02, y0 + dy * 0.18, z1 - 0.02, metalDark, metalDark, 0.8);
        for (const lx of [x0 + 0.012, x1 - 0.038]) {
          for (const lz of [z0 + 0.012, z1 - 0.038]) {
            b.box(lx, y0, lz, lx + 0.026, drumY, lz + 0.026, metal, metalDark, 0.8);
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

    // 1024×512 atlas (flipY = true): rows 0..2 (v = 0.25..1.0) = 12 signs (4×3); row 3 (v = 0..0.25) = 4 pixação tags.
    let u0: number, u1: number, v0: number, v1: number;
    if (!q.isPixo) {
      const s = q.slot % 12;
      const col = s % 4;
      const row = Math.floor(s / 4);
      u0 = col * 0.25 + 0.003;
      u1 = (col + 1) * 0.25 - 0.003;
      v1 = 1.0 - row * 0.25 - 0.005;
      v0 = 1.0 - (row + 1) * 0.25 + 0.005;
    } else {
      const col = q.slot % 4;
      u0 = col * 0.25 + 0.003;
      u1 = (col + 1) * 0.25 - 0.003;
      v1 = 0.25 - 0.005;
      v0 = 0.005;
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
  const b = new PropBuilder();
  const coat = new THREE.Color('#c9863d');
  const belly = new THREE.Color('#e3b874');
  const cream = new THREE.Color('#f0dec0');
  const ear = new THREE.Color('#8c5320');
  const collar = new THREE.Color('#8a2c24');
  const nose = new THREE.Color('#1c1714');

  // Local origin at paws (y=0), facing +Z (matches Math.atan2(dx, dz)).
  // Torso + subtle light chest tuft + red string collar
  b.box(-0.072, 0.12, -0.15, 0.072, 0.245, 0.135, coat, belly, 0.82, true);
  b.box(-0.052, 0.135, 0.115, 0.052, 0.225, 0.155, cream, cream, 0.9);
  b.box(-0.062, 0.195, 0.11, 0.062, 0.23, 0.145, collar, collar, 0.9);
  // Four paws & legs
  for (const lx of [-0.062, 0.028]) {
    for (const lz of [-0.13, 0.085]) {
      b.box(lx, 0.022, lz, lx + 0.034, 0.13, lz + 0.034, coat, coat, 0.72);
      b.box(lx - 0.002, 0, lz, lx + 0.036, 0.024, lz + 0.044, cream, belly, 0.85);
    }
  }
  // Head, muzzle & dark nose
  b.box(-0.058, 0.205, 0.115, 0.058, 0.312, 0.232, coat, coat, 0.86);
  b.box(-0.036, 0.205, 0.23, 0.036, 0.262, 0.302, belly, coat, 0.88);
  b.box(-0.017, 0.238, 0.296, 0.017, 0.264, 0.318, nose, nose, 1.0);
  // Dark expressive eyes
  b.box(-0.046, 0.265, 0.228, -0.028, 0.283, 0.238, nose, nose, 1.0);
  b.box(0.028, 0.265, 0.228, 0.046, 0.283, 0.238, nose, nose, 1.0);
  // Floppy vira-lata ears
  b.box(-0.08, 0.225, 0.132, -0.054, 0.31, 0.192, ear, ear, 0.85);
  b.box(0.054, 0.225, 0.132, 0.08, 0.31, 0.192, ear, ear, 0.85);
  // Curled upright tail with light tip
  b.box(-0.018, 0.225, -0.178, 0.018, 0.318, -0.132, coat, ear, 0.85);
  b.box(-0.016, 0.315, -0.164, 0.016, 0.352, -0.118, cream, coat, 0.9);

  const mesh = new THREE.Mesh(b.geometry(), mat);
  mesh.name = 'decor-caramelo';
  return mesh;
}

// ------------------------------------------------------------------ Public entry point

export function buildDecor(ctx: DecorCtx): Decor {
  const { grid, rnd, roofCorners, lampHeads, materials, heightAt } = ctx;
  const group = new THREE.Group();
  const layout = computeDecorLayout(grid, hashMapSeed(grid), heightAt);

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
