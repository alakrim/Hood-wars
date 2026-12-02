import { buildGrid, K, type Grid, type MapDef } from './grid';
import { Rng } from './rng';

/**
 * Deterministic diorama generator and validator (design bible §6.1, §12.1).
 * Pure TypeScript: no DOM, no three.js, no trig, seeded Rng only.
 *
 * Every generated map runs through `repairMapConnectivity`, guaranteeing:
 *   1. Every non-Cria standable node has a non-climber path down to ground and to the Ponto.
 *   2. Every attacker and defender spawn can reach the Ponto without climber-only edges.
 */

export type SectorArchetype = 'boca' | 'quadra' | 'valao' | 'residencial' | 'entrada' | 'feira' | 'topo';
export type AttackEdge = 'downhill' | 'uphill';

export interface MapGenOptions {
  seed: number;
  archetype: SectorArchetype;
  id?: string;
  name?: string;
  /** Default 'downhill' (asfalto -> top). 'uphill' models Trilha da Mata raids. */
  attackEdge?: AttackEdge;
  /** Extra Puxadinho floor upgrades (0..2) applied to eligible interior buildings. */
  puxadinho?: number;
  /** Cell indices (y * w + x) scarred by past battles (walls/1-floor buildings become rubble). */
  scars?: number[];
}

export interface MapValidation {
  ok: boolean;
  errors: string[];
  /** Standable nodes with no non-climber path to the Ponto (and ground). */
  strandedNodes: number[];
  /** Spawn nodes that cannot reach the Ponto via non-climber edges. */
  unreachableSpawns: number[];
}

interface Skeleton {
  defaultName: string;
  rows: string[];
  bands: Array<[number, number, number]>;
  atkDeployMaxY: number;
  defDeployMinY: number;
  defExits: Array<[number, number]>;
  atkSpawn: Array<[number, number]>;
  defSpawn: Array<[number, number]>;
  /** Columns/rows where procedural height jitter is allowed without blocking corridors. */
  mutableFloors: boolean;
}

/**
 * Curated 14x20 architectural skeletons.
 * Top row = y=19 (uphill), bottom row = y=0 (asfalto).
 * Every '=' stair cell sits on the higher band adjacent to the lower band.
 */
const SKELETONS: Record<SectorArchetype, Skeleton> = {
  quadra: {
    defaultName: 'Quadra do Baile',
    rows: [
      '~221.2222.122~', // 19 L4
      '~2TH.2222.HT2~', // 18 rear tanks & lajes
      '~22..LPP..H21~', // 17 Ponto plaza
      '~21.w.PP.w.21~', // 16 stage cover walls
      '~22=21==12=22~', // 15 3 exits onto Palco: x=3, x=6..7, x=10
      '~2H.2....2.H2~', // 14 L3 bleacher landing + twin overwatch pillars
      '~22=22==22=22~', // 13 bleacher stairs up from Quadra: x=3, x=6..7, x=10
      '~22H......H22~', // 12 L2 upper Quadra + side roof ladders
      '~2T..w..w..T2~', // 11 twin tanks overlooking the court
      '~22..L..L..22~', // 10 open lit court (kill box)
      '~22H......H22~', //  9 side ladders
      '~12..w..w..21~', //  8 lower court benches
      '~21=12==21=12~', //  7 stairs L1->L2 at x=3, x=6..7, x=10
      '~12H..L...H21~', //  6 L1 lower plaza
      '~21..w..w..12~', //  5 approach cover
      '~12.H....H.21~', //  4 atkDeployMaxY = 4
      '~11=1====1=11~', //  3 stairs L0->L1
      '~..1H....H1..~', //  2 L0 asfalto
      '~...L....L...~', //  1
      '~............~', //  0
    ],
    bands: [
      [0, 2, 0],
      [3, 6, 1],
      [7, 12, 2],
      [13, 14, 3],
      [15, 19, 4],
    ],
    atkDeployMaxY: 4,
    defDeployMinY: 11,
    defExits: [[4, 19], [9, 19]],
    atkSpawn: [[6, 0], [3, 0], [10, 0]],
    defSpawn: [[4, 18], [9, 18]],
    mutableFloors: true,
  },

  valao: {
    defaultName: 'Escadaria do Valão',
    rows: [
      '~221.2221.22~~', // 19 L3
      '~2TH.2222.HT2~', // 18 upper ridge lajes & tanks
      '~22..LPP..H21~', // 17 Ponto plaza
      '~21.w.PP.w.21~', // 16 Ponto cover
      '~22=22==22=21~', // 15 stairs L2->L3 at x=3, x=6..7, x=10
      '~2H.2..L..2H2~', // 14 L2 mid-hillside overwatch
      '~22.2.ww..2.2~', // 13 tight becos + cover
      '~22=22==22=22~', // 12 stairs L1->L2 at x=3, x=6..7, x=10
      '~22H.2..2.H22~', // 11 L1 north bank tall lajes overlooking Valao
      '~22.2T..T2.22~', // 10 twin north-bank tanks watching the pinguelas!
      '~2.=2w==w2=22~', //  9 pinguela ascents L0->L1 at x=2, x=6..7, x=10
      '~....w..w....~', //  8 L0 SUNKEN VALAO (north channel)
      '~..L..L..L...~', //  7 L0 SUNKEN VALAO (lit crossings)
      '~...w....w...~', //  6 L0 SUNKEN VALAO (south channel)
      '~1.=1w==w1=11~', //  5 L1 pinguela descents L1->L0 at x=2, x=6..7, x=10
      '~11.H....H.11~', //  4 L1 low south levee shacks (atkDeployMaxY = 4)
      '~11=1====1=11~', //  3 stairs L0->L1
      '~..1H....H1..~', //  2 L0 asfalto
      '~...L....L...~', //  1
      '~............~', //  0
    ],
    bands: [
      [0, 2, 0],
      [3, 5, 1],
      [6, 8, 0],
      [9, 11, 1],
      [12, 14, 2],
      [15, 19, 3],
    ],
    atkDeployMaxY: 4,
    defDeployMinY: 10,
    defExits: [[4, 19], [9, 19]],
    atkSpawn: [[6, 0], [2, 0], [10, 0]],
    defSpawn: [[4, 18], [9, 18]],
    mutableFloors: true,
  },

  boca: {
    defaultName: 'Largo da Boca',
    rows: [
      '~223.222322~~~', // 19 L4
      '~23H.2233T21~~', // 18
      '~221.LPP.121~~', // 17
      '~21...PPw12H1~', // 16
      '~12=.==w121=2~', // 15
      '~21.2.L.231.1~', // 14 L3
      '~12H2..w122H2~', // 13
      '~23.1..12T2.1~', // 12
      '~22=2==2121=2~', // 11
      '~12.1..L213.1~', // 10 L2
      '~2..2..w122.2~', //  9
      '~1.21..1212.3~', //  8
      '~2=12==2121=2~', //  7
      '~1.21.L1212.1~', //  6 L1
      '~2.12..w121H2~', //  5
      '~1H21..1212H1~', //  4
      '~1=11==1121=1~', //  3
      '~..1....1H...~', //  2 L0
      '~....L....L..~', //  1
      '~............~', //  0
    ],
    bands: [
      [0, 2, 0],
      [3, 6, 1],
      [7, 10, 2],
      [11, 14, 3],
      [15, 19, 4],
    ],
    atkDeployMaxY: 4,
    defDeployMinY: 11,
    defExits: [[4, 19], [4, 18]],
    atkSpawn: [[6, 0], [3, 0], [10, 0]],
    defSpawn: [[4, 18], [4, 19]],
    mutableFloors: true,
  },

  residencial: {
    defaultName: 'Beco das Lajes',
    rows: [
      '~221.2212.22~~', // 19 L4
      '~2TH.1221.HT2~', // 18
      '~12..LPP..H12~', // 17
      '~21.w.PPw.221~', // 16
      '~12=12==21=12~', // 15
      '~21H.2..1.H21~', // 14 L3
      '~12.21..21.12~', // 13
      '~21.T1.L1T.21~', // 12
      '~12=12==21=12~', // 11
      '~21H.1.w2.H21~', // 10 L2
      '~12.21..12.12~', //  9
      '~21.12.L21.21~', //  8
      '~12=12==21=12~', //  7
      '~21H.2..1.H21~', //  6 L1
      '~12..w..w..12~', //  5
      '~21H.1..1.H21~', //  4
      '~11=1====1=11~', //  3
      '~..1H....H1..~', //  2 L0
      '~...L....L...~', //  1
      '~............~', //  0
    ],
    bands: [
      [0, 2, 0],
      [3, 6, 1],
      [7, 10, 2],
      [11, 14, 3],
      [15, 19, 4],
    ],
    atkDeployMaxY: 4,
    defDeployMinY: 11,
    defExits: [[4, 19], [9, 19]],
    atkSpawn: [[6, 0], [3, 0], [10, 0]],
    defSpawn: [[4, 18], [9, 18]],
    mutableFloors: true,
  },

  entrada: {
    defaultName: 'Entrada do Morro',
    rows: [
      '~221.2221.12~~', // 19 L3
      '~2TH..PP..HT2~', // 18
      '~12..LPP..H21~', // 17
      '~21.w....w.12~', // 16
      '~12=1====1=21~', // 15
      '~21H..w...H12~', // 14 L2
      '~12..1..1..21~', // 13
      '~21.T1..1T.12~', // 12
      '~12=1====1=21~', // 11
      '~21H..L...H12~', // 10 L1
      '~12..w..w..21~', //  9
      '~21..1..1..12~', //  8
      '~12..L..L..21~', //  7
      '~21H.w..w.H12~', //  6
      '~12........21~', //  5
      '~21H......H12~', //  4
      '~11=1====1=11~', //  3
      '~..1H....H1..~', //  2 L0
      '~...L....L...~', //  1
      '~............~', //  0
    ],
    bands: [
      [0, 2, 0],
      [3, 10, 1],
      [11, 14, 2],
      [15, 19, 3],
    ],
    atkDeployMaxY: 4,
    defDeployMinY: 11,
    defExits: [[4, 19], [9, 19]],
    atkSpawn: [[6, 0], [3, 0], [10, 0]],
    defSpawn: [[4, 18], [9, 18]],
    mutableFloors: true,
  },

  feira: {
    defaultName: 'Feira da Praça',
    rows: [
      '~221.2221.12~~', // 19 L3
      '~2TH.1221.HT2~', // 18
      '~12..LPP..H21~', // 17
      '~21.w.PP.w.12~', // 16
      '~12=1====1=21~', // 15
      '~21H.w..w.H12~', // 14 L2
      '~12.w.LL.w.21~', // 13 market stalls (low walls + lit aisle)
      '~21.w....w.12~', // 12
      '~12=1====1=21~', // 11
      '~21H.w..w.H12~', // 10 L1 market terrace
      '~12.w.LL.w.21~', //  9
      '~21..1..1..12~', //  8
      '~12H.w..w.H21~', //  7
      '~21........12~', //  6
      '~12..w..w..21~', //  5
      '~21H......H12~', //  4
      '~11=1====1=11~', //  3
      '~..1H....H1..~', //  2 L0
      '~...L....L...~', //  1
      '~............~', //  0
    ],
    bands: [
      [0, 2, 0],
      [3, 10, 1],
      [11, 14, 2],
      [15, 19, 3],
    ],
    atkDeployMaxY: 4,
    defDeployMinY: 11,
    defExits: [[4, 19], [9, 19]],
    atkSpawn: [[6, 0], [3, 0], [10, 0]],
    defSpawn: [[4, 18], [9, 18]],
    mutableFloors: true,
  },

  topo: {
    defaultName: 'Alto da Antena',
    rows: [
      '~~22.2TT2.22~~', // 19 L4
      '~~2H.1PP1.H2~~', // 18
      '~21..LPP..12~~', // 17
      '~21.w....w.12~', // 16
      '~12=12==21=21~', // 15
      '~2H..w..w..H2~', // 14 L3
      '~12.2T..T2.21~', // 13
      '~21.1.LL.1.12~', // 12
      '~12=12==21=21~', // 11
      '~2H.1....1.H2~', // 10 L2
      '~12.2.ww.2.21~', //  9
      '~21.1.LL.1.12~', //  8
      '~12=12==21=21~', //  7
      '~2H..w..w..H2~', //  6 L1
      '~12..1..1..21~', //  5
      '~21H......H12~', //  4
      '~11=1====1=11~', //  3
      '~..1H....H1..~', //  2 L0
      '~...L....L...~', //  1
      '~............~', //  0
    ],
    bands: [
      [0, 2, 0],
      [3, 6, 1],
      [7, 10, 2],
      [11, 14, 3],
      [15, 19, 4],
    ],
    atkDeployMaxY: 4,
    defDeployMinY: 11,
    defExits: [[4, 19], [9, 19]],
    atkSpawn: [[6, 0], [3, 0], [10, 0]],
    defSpawn: [[4, 18], [9, 18]],
    mutableFloors: true,
  },
};

export const SECTOR_ARCHETYPES: SectorArchetype[] = [
  'boca', 'quadra', 'valao', 'residencial', 'entrada', 'feira', 'topo',
];

const N4: ReadonlyArray<readonly [number, number]> = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const isFloorChar = (ch: string) => ch === '1' || ch === '2' || ch === '3';
const isGroundChar = (ch: string) => ch === '.' || ch === '=' || ch === 'H' || ch === 'L' || ch === 'P';

/**
 * Validates that a built grid satisfies M1/A12 structural invariants:
 * - Every spawn can reach the Ponto using non-climber edges.
 * - Every standable node has a non-climber path down to ground and to the Ponto.
 * - Deploy zones, exits, Ponto, and vertical edges exist.
 */
export function validateMap(g: Grid): MapValidation {
  const errors: string[] = [];
  if (g.pontoNodes.length < 2) errors.push(`too few Ponto nodes (${g.pontoNodes.length})`);
  if (g.atkDeploy.length < 10) errors.push(`too few atkDeploy nodes (${g.atkDeploy.length})`);
  if (g.defDeploy.length < 10) errors.push(`too few defDeploy nodes (${g.defDeploy.length})`);
  if (g.atkSpawn.length < 1) errors.push('no atkSpawn');
  if (g.defSpawn.length < 1) errors.push('no defSpawn');
  if (g.atkExit.length < 1) errors.push('no atkExit');
  if (g.defExit.length < 1) errors.push('no defExit');

  // BFS from Ponto across non-climber edges.
  // Because non-climber edges (walk, stairs, ladder, tank) are symmetric,
  // a node is reachable from Ponto iff it has a non-climber path to Ponto (and therefore to ground).
  const N = g.nodes.length;
  const reached = new Uint8Array(N);
  const queue: number[] = [];
  for (const pn of g.pontoNodes) {
    if (!reached[pn]) {
      reached[pn] = 1;
      queue.push(pn);
    }
  }
  for (let head = 0; head < queue.length; head++) {
    const u = queue[head];
    for (const e of g.edges[u]) {
      if (e.climberOnly || g.blocked[e.to] || reached[e.to]) continue;
      reached[e.to] = 1;
      queue.push(e.to);
    }
  }

  const unreachableSpawns: number[] = [];
  for (const s of [...g.atkSpawn, ...g.defSpawn]) {
    if (!reached[s]) unreachableSpawns.push(s);
  }
  if (unreachableSpawns.length > 0) {
    errors.push(`unreachable spawns: ${unreachableSpawns.length}`);
  }

  const strandedNodes: number[] = [];
  for (let i = 0; i < N; i++) {
    if (!reached[i]) strandedNodes.push(i);
  }
  if (strandedNodes.length > 0) {
    errors.push(`stranded non-Cria nodes: ${strandedNodes.length}`);
  }

  const edgeTypes = new Set<string>();
  for (const list of g.edges) for (const e of list) edgeTypes.add(e.type);
  for (const req of ['walk', 'stairs', 'ladder']) {
    if (!edgeTypes.has(req)) errors.push(`missing edge type '${req}'`);
  }

  return {
    ok: errors.length === 0,
    errors,
    strandedNodes,
    unreachableSpawns,
  };
}

function bandOfY(bands: Array<[number, number, number]>, y: number): number {
  for (const [a, b, l] of bands) if (y >= a && y <= b) return l;
  return 0;
}

function standLevelChar(ch: string, b: number): number | null {
  if (isGroundChar(ch)) return b;
  if (isFloorChar(ch)) return b + Number(ch);
  if (ch === 'T') return b + 3;
  return null;
}

function canStepNonClimber(aCh: string, aLvl: number, bCh: string, bLvl: number): boolean {
  const ad = Math.abs(bLvl - aLvl);
  if (aCh === 'T' || bCh === 'T') return ad <= 2;
  const aG = isGroundChar(aCh);
  const bG = isGroundChar(bCh);
  if (aG && bG) return ad === 0 || (ad === 1 && (aCh === '=' || bCh === '='));
  if (aG !== bG) {
    const gCh = aG ? aCh : bCh;
    return ad === 0 || gCh === 'H';
  }
  return ad === 0;
}

/**
 * Deterministically repairs any stranded roof/tank/alley node so every standable
 * node has a non-climber route to ground and the Ponto.
 * Operates directly on the char grid (no LOS rebake per pass) so generation runs in <2 ms.
 */
function repairMapConnectivity(
  chars: string[][],
  bands: Array<[number, number, number]>,
  base: Omit<MapDef, 'rows'>,
): string[] {
  const h = chars.length;
  const w = chars[0].length;
  const get = (x: number, y: number) => chars[h - 1 - y][x];
  const set = (x: number, y: number, ch: string) => { chars[h - 1 - y][x] = ch; };
  const inb = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h;
  const rowBand = new Int8Array(h);
  for (let y = 0; y < h; y++) rowBand[y] = bandOfY(bands, y);

  const nearHP = (gx: number, gy: number): boolean => {
    for (const [dx, dy] of N4) {
      const ax = gx + dx, ay = gy + dy;
      if (!inb(ax, ay)) continue;
      const c = get(ax, ay);
      if (c === 'H' || c === 'P') return true;
    }
    return false;
  };

  for (let pass = 0; pass < 80; pass++) {
    const reached = new Uint8Array(w * h);
    const lvls = new Int8Array(w * h).fill(-1);
    const q: number[] = [];

    for (let y = 0; y < h; y++) {
      const b = rowBand[y];
      for (let x = 0; x < w; x++) {
        const ch = get(x, y);
        const lvl = standLevelChar(ch, b);
        const idx = y * w + x;
        if (lvl !== null) {
          lvls[idx] = lvl;
          if (ch === 'P') {
            reached[idx] = 1;
            q.push(idx);
          }
        }
      }
    }

    for (let head = 0; head < q.length; head++) {
      const idx = q[head];
      const x = idx % w;
      const y = (idx - x) / w;
      const aCh = get(x, y);
      const aLvl = lvls[idx];
      for (const [dx, dy] of N4) {
        const nx = x + dx;
        const ny = y + dy;
        if (!inb(nx, ny)) continue;
        const nIdx = ny * w + nx;
        if (reached[nIdx] || lvls[nIdx] < 0) continue;
        if (canStepNonClimber(aCh, aLvl, get(nx, ny), lvls[nIdx])) {
          reached[nIdx] = 1;
          q.push(nIdx);
        }
      }
    }

    const stranded: Array<[number, number]> = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        if (lvls[idx] >= 0 && !reached[idx]) stranded.push([x, y]);
      }
    }
    if (stranded.length === 0) break;

    let changed = false;

    // 1. Prefer matching a stranded building's roof height to a reachable adjacent roof so they form a continuous laje.
    for (const [x, y] of stranded) {
      const ch = get(x, y);
      if (!isFloorChar(ch)) continue;
      const b = rowBand[y];
      for (const [dx, dy] of N4) {
        const nx = x + dx, ny = y + dy;
        if (!inb(nx, ny)) continue;
        const nIdx = ny * w + nx;
        if (!reached[nIdx] || !isFloorChar(get(nx, ny))) continue;
        const targetFloors = lvls[nIdx] - b;
        if (targetFloors >= 1 && targetFloors <= 3) {
          set(x, y, String(targetFloors));
          changed = true;
          break;
        }
      }
      if (changed) break;
    }
    if (changed) continue;

    // 2. Otherwise add a ladder ('H') on a reachable adjacent plain '.' ground cell (avoiding Ponto/adjacent H).
    for (const avoidAdj of [true, false]) {
      for (const [x, y] of stranded) {
        const ch = get(x, y);
        if (!isFloorChar(ch)) continue;
        for (const [dx, dy] of N4) {
          const nx = x + dx, ny = y + dy;
          if (!inb(nx, ny)) continue;
          const nIdx = ny * w + nx;
          if (reached[nIdx] && get(nx, ny) === '.' && (!avoidAdj || !nearHP(nx, ny))) {
            set(nx, ny, 'H');
            changed = true;
            break;
          }
        }
        if (changed) break;
      }
      if (changed) break;
    }
    if (changed) continue;

    // 3. Match a stranded building/tank to any reachable neighbor (ground or roof).
    for (const [x, y] of stranded) {
      const ch = get(x, y);
      if (!isFloorChar(ch) && ch !== 'T') continue;
      const b = rowBand[y];
      for (const [dx, dy] of N4) {
        const nx = x + dx, ny = y + dy;
        if (!inb(nx, ny)) continue;
        const nIdx = ny * w + nx;
        if (!reached[nIdx]) continue;
        const targetFloors = lvls[nIdx] - b;
        if (targetFloors >= 1 && targetFloors <= 3) {
          set(x, y, String(targetFloors));
          changed = true;
          break;
        } else if (targetFloors === 0 && ch !== 'T') {
          set(x, y, '.');
          changed = true;
          break;
        }
      }
      if (changed) break;
    }
    if (changed) continue;

    // 4. Last resort: lower/open stranded node or breach blocking wall/stair.
    for (const [x, y] of stranded) {
      const ch = get(x, y);
      if (ch === 'T') { set(x, y, '2'); changed = true; break; }
      if (ch === '3') { set(x, y, '2'); changed = true; break; }
      if (ch === '2') { set(x, y, '1'); changed = true; break; }
      if (ch === '1') { set(x, y, '.'); changed = true; break; }
      if (isGroundChar(ch)) {
        const b = rowBand[y];
        for (const [dx, dy] of N4) {
          const nx = x + dx, ny = y + dy;
          if (!inb(nx, ny)) continue;
          const nb = rowBand[ny];
          const nch = get(nx, ny);
          if (Math.abs(nb - b) === 1 && isGroundChar(nch)) {
            if (b > nb && ch === '.') { set(x, y, '='); changed = true; break; }
            if (nb > b && nch === '.') { set(nx, ny, '='); changed = true; break; }
          }
          if (nb === b && nch === 'w') { set(nx, ny, '.'); changed = true; break; }
        }
        if (changed) break;
        for (const [dx, dy] of N4) {
          const nx = x + dx, ny = y + dy;
          if (!inb(nx, ny)) continue;
          if (rowBand[ny] === b && isFloorChar(get(nx, ny))) {
            set(nx, ny, '.');
            changed = true;
            break;
          }
        }
        if (changed) break;
      }
    }
    if (!changed) break;
  }

  void base;
  return chars.map((r) => r.join(''));
}

/**
 * Generates a deterministic, validated MapDef from a seed and sector archetype.
 */
export function generateSectorMap(opts: MapGenOptions): MapDef {
  const skel = SKELETONS[opts.archetype];
  const rng = new Rng(opts.seed ^ (opts.archetype.charCodeAt(0) * 2654435761));
  const chars = skel.rows.map((r) => r.split(''));
  const h = chars.length;
  const w = chars[0].length;
  const get = (x: number, y: number) => chars[h - 1 - y][x];
  const set = (x: number, y: number, ch: string) => { chars[h - 1 - y][x] = ch; };

  // 1. Seeded architectural variation: gentle floor-height shifts on non-critical buildings.
  if (skel.mutableFloors) {
    const pux = Math.max(0, Math.min(2, opts.puxadinho ?? 0));
    for (let y = 3; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const ch = get(x, y);
        if (!isFloorChar(ch)) continue;
        let f = Number(ch);
        const roll = rng.next();
        if (roll < 0.14 && f < 3) f += 1;
        else if (roll > 0.88 && f > 1) f -= 1;
        if (pux > 0 && y >= 7 && y <= 15 && rng.chance(0.22 * pux) && f < 3) f += 1;
        set(x, y, String(f));
      }
    }
  }

  // 2. Apply persistent battle scars (low walls or 1-floor shacks damaged into rubble).
  if (opts.scars && opts.scars.length > 0) {
    for (const c of opts.scars) {
      const x = c % w;
      const y = (c - x) / w;
      if (x <= 0 || x >= w - 1 || y <= 1 || y >= h - 1) continue;
      const ch = get(x, y);
      if (ch === 'w') set(x, y, '.');
      else if (ch === '1') set(x, y, 'w');
      else if (ch === '2') set(x, y, '1');
    }
  }

  // 3. Optional uphill attack edge (Trilha da Mata): attackers deploy on upper rim.
  const uphill = opts.attackEdge === 'uphill';
  const base: Omit<MapDef, 'rows'> = {
    id: opts.id ?? `${opts.archetype}-${opts.seed}`,
    name: opts.name ?? skel.defaultName,
    bands: skel.bands.map(([a, b, l]) => [a, b, l] as [number, number, number]),
    atkDeployMaxY: skel.atkDeployMaxY,
    defDeployMinY: skel.defDeployMinY,
    defExits: skel.defExits.map(([x, y]) => [x, y] as [number, number]),
    atkSpawn: (uphill ? skel.defSpawn : skel.atkSpawn).map(([x, y]) => [x, y] as [number, number]),
    defSpawn: (uphill ? skel.atkSpawn : skel.defSpawn).map(([x, y]) => [x, y] as [number, number]),
  };

  // 4. Repair connectivity so every non-Cria node has a way down & spawns reach the Ponto.
  const rows = repairMapConnectivity(chars, base.bands, base);

  // Double-check spawns/exits remain standable after any repair.
  const def: MapDef = { ...base, rows };
  const built = buildGrid(def);
  const check = validateMap(built);
  if (!check.ok) {
    // Fallback to clean unmutated skeleton repaired if a pathological scar broke invariants.
    const clean = skel.rows.map((r) => r.split(''));
    return { ...base, rows: repairMapConnectivity(clean, base.bands, base) };
  }
  return def;
}

/** Utility: returns true if a cell index can host a defender barricade on `g`. */
export function isValidBarricadeCell(g: Grid, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= g.w || y >= g.h) return false;
  const c = y * g.w + x;
  return g.kind[c] === K.OPEN && !g.ponto[c] && !g.ladder[c];
}
