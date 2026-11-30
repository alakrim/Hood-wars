/**
 * The diorama as data: cells, standable nodes, the vertical nav graph, baked line of
 * sight + cover, and light. One cell = 3 m. One level = one floor = 3 m.
 *
 * Map legend (one char per cell):
 *   ~  void (dense houses / mata beyond the block: blocks sight)
 *   .  open ground (beco, landing, plaza)
 *   =  stairs (connects to ground one level up/down)
 *   H  open ground with a ladder up to the adjacent lajes
 *   L  open ground with a streetlight
 *   P  open ground, part of the Ponto (objective)
 *   w  low wall (~1 m): cover, not standable, Crias hop it
 *   1-3 building with N floors; its laje (roof) is standable
 *   T  building (2 floors) with a caixa d'água on top: standable on the tank
 */

export const K = {
  VOID: 0,
  OPEN: 1,
  STAIRS: 2,
  BUILDING: 3,
  TANK: 4,
  WALL: 5,
  BARRICADE: 6,
} as const;

export type EdgeType = 'walk' | 'stairs' | 'vault' | 'ladder' | 'gap' | 'hop' | 'tank';

export interface Edge {
  to: number;
  type: EdgeType;
  /** Only climbers (Crias) can use it. */
  climberOnly: boolean;
  /** Horizontal distance in cells. */
  dist: number;
}

export interface GridNode {
  cell: number;
  x: number;
  y: number;
  /** Standing surface height in levels. */
  level: number;
  /** World-ish centre (cells). */
  cx: number;
  cy: number;
}

export interface MapDef {
  id: string;
  name: string;
  /** Top row = highest y (uphill). All rows must have equal length. */
  rows: string[];
  /** [fromY, toY, level]: terrace level of ground by row band. */
  bands: Array<[number, number, number]>;
  atkDeployMaxY: number;
  defDeployMinY: number;
  defExits: Array<[number, number]>;
  atkSpawn: Array<[number, number]>;
  defSpawn: Array<[number, number]>;
}

export interface Grid {
  def: MapDef;
  w: number;
  h: number;
  kind: Uint8Array;
  band: Int8Array;
  floors: Uint8Array;
  ladder: Uint8Array;
  lamp: Uint8Array;
  ponto: Uint8Array;
  solid: Float64Array;
  nodeOfCell: Int32Array;
  nodes: GridNode[];
  edges: Edge[][];
  /** los[a * N + b]: 0 none, 1 partial (head only: target in cover), 2 clear. */
  los: Uint8Array;
  lit: Uint8Array;
  blocked: Uint8Array;
  atkDeploy: number[];
  defDeploy: number[];
  atkExit: number[];
  defExit: number[];
  pontoNodes: number[];
  atkSpawn: number[];
  defSpawn: number[];
  lamps: number[];
}

export const LOS_RANGE = 18;
const EYE = 0.55;
const TORSO = 0.3;
const HEAD = 0.52;

export function cellIndex(g: { w: number }, x: number, y: number): number {
  return y * g.w + x;
}

export function buildGrid(def: MapDef): Grid {
  const h = def.rows.length;
  const w = def.rows[0].length;
  for (const r of def.rows) if (r.length !== w) throw new Error(`map ${def.id}: ragged row "${r}"`);
  const n = w * h;
  const kind = new Uint8Array(n);
  const band = new Int8Array(n);
  const floors = new Uint8Array(n);
  const ladder = new Uint8Array(n);
  const lamp = new Uint8Array(n);
  const ponto = new Uint8Array(n);

  const bandOf = (y: number): number => {
    for (const [a, b, l] of def.bands) if (y >= a && y <= b) return l;
    throw new Error(`map ${def.id}: no band for row ${y}`);
  };

  for (let r = 0; r < h; r++) {
    const y = h - 1 - r;
    for (let x = 0; x < w; x++) {
      const c = y * w + x;
      const ch = def.rows[r][x];
      band[c] = bandOf(y);
      switch (ch) {
        case '~': kind[c] = K.VOID; break;
        case '.': kind[c] = K.OPEN; break;
        case '=': kind[c] = K.STAIRS; break;
        case 'H': kind[c] = K.OPEN; ladder[c] = 1; break;
        case 'L': kind[c] = K.OPEN; lamp[c] = 1; break;
        case 'P': kind[c] = K.OPEN; ponto[c] = 1; break;
        case 'w': kind[c] = K.WALL; break;
        case 'T': kind[c] = K.TANK; floors[c] = 2; break;
        case '1': case '2': case '3': kind[c] = K.BUILDING; floors[c] = Number(ch); break;
        default: throw new Error(`map ${def.id}: unknown cell '${ch}' at ${x},${y}`);
      }
    }
  }

  const solid = new Float64Array(n);
  const nodeOfCell = new Int32Array(n).fill(-1);
  const nodes: GridNode[] = [];
  for (let c = 0; c < n; c++) {
    solid[c] = solidHeight(kind[c], band[c], floors[c]);
    const lvl = standLevel(kind[c], band[c], floors[c]);
    if (lvl !== null) {
      const x = c % w;
      const y = (c - x) / w;
      nodeOfCell[c] = nodes.length;
      nodes.push({ cell: c, x, y, level: lvl, cx: x + 0.5, cy: y + 0.5 });
    }
  }

  const g: Grid = {
    def, w, h, kind, band, floors, ladder, lamp, ponto, solid, nodeOfCell, nodes,
    edges: [], los: new Uint8Array(0), lit: new Uint8Array(nodes.length),
    blocked: new Uint8Array(nodes.length),
    atkDeploy: [], defDeploy: [], atkExit: [], defExit: [], pontoNodes: [],
    atkSpawn: [], defSpawn: [], lamps: [],
  };

  g.edges = buildEdges(g);

  for (let c = 0; c < n; c++) if (lamp[c]) g.lamps.push(c);
  for (let i = 0; i < nodes.length; i++) {
    const nd = nodes[i];
    for (const lc of g.lamps) {
      const lx = (lc % w) + 0.5;
      const ly = Math.floor(lc / w) + 0.5;
      const dx = nd.cx - lx;
      const dy = nd.cy - ly;
      if (dx * dx + dy * dy <= 2.3 * 2.3 && Math.abs(nd.level - band[lc]) <= 1.5) g.lit[i] = 1;
    }
    if (nd.y <= def.atkDeployMaxY) g.atkDeploy.push(i);
    if (nd.y >= def.defDeployMinY) g.defDeploy.push(i);
    if (nd.y === 0 && (kind[nd.cell] === K.OPEN || kind[nd.cell] === K.STAIRS)) g.atkExit.push(i);
    if (ponto[nd.cell]) g.pontoNodes.push(i);
  }
  const toNodes = (cells: Array<[number, number]>): number[] =>
    cells.map(([x, y]) => {
      const nd = nodeOfCell[y * w + x];
      if (nd < 0) throw new Error(`map ${def.id}: ${x},${y} is not standable`);
      return nd;
    });
  g.defExit = toNodes(def.defExits);
  g.atkSpawn = toNodes(def.atkSpawn);
  g.defSpawn = toNodes(def.defSpawn);

  g.los = computeLos(g);
  return g;
}

function solidHeight(k: number, band: number, floors: number): number {
  switch (k) {
    case K.VOID: return band + 2.5;
    case K.OPEN: case K.STAIRS: return band;
    case K.BUILDING: return band + floors;
    case K.TANK: return band + floors + 1;
    case K.WALL: return band + 0.35;
    case K.BARRICADE: return band + 0.4;
  }
  return band;
}

function standLevel(k: number, band: number, floors: number): number | null {
  switch (k) {
    case K.OPEN: case K.STAIRS: return band;
    case K.BUILDING: return band + floors;
    case K.TANK: return band + floors + 1;
  }
  return null;
}

const isGround = (k: number) => k === K.OPEN || k === K.STAIRS;
const isRoof = (k: number) => k === K.BUILDING;

function buildEdges(g: Grid): Edge[][] {
  const { w, h, kind, nodes, nodeOfCell, ladder } = g;
  const edges: Edge[][] = nodes.map(() => []);
  const N4: Array<[number, number]> = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  const inb = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h;

  for (let a = 0; a < nodes.length; a++) {
    const na = nodes[a];
    const ka = kind[na.cell];
    for (const [dx, dy] of N4) {
      const x = na.x + dx;
      const y = na.y + dy;
      if (!inb(x, y)) continue;
      const cb = y * w + x;
      const b = nodeOfCell[cb];
      const kb = kind[cb];

      if (b >= 0) {
        const nb = nodes[b];
        const dl = nb.level - na.level;
        const ad = Math.abs(dl);
        let e: Edge | null = null;
        if (ka === K.TANK || kb === K.TANK) {
          if (ad <= 2) e = { to: b, type: ad === 0 ? 'walk' : 'tank', climberOnly: false, dist: 1 };
        } else if (isGround(ka) && isGround(kb)) {
          if (ad === 0) e = { to: b, type: 'walk', climberOnly: false, dist: 1 };
          else if (ad === 1 && (ka === K.STAIRS || kb === K.STAIRS)) e = { to: b, type: 'stairs', climberOnly: false, dist: 1 };
          else if (ad === 1) e = { to: b, type: 'vault', climberOnly: true, dist: 1 };
        } else if (isGround(ka) !== isGround(kb)) {
          // ground <-> laje
          const groundCell = isGround(ka) ? na.cell : cb;
          if (ad === 0) e = { to: b, type: 'walk', climberOnly: false, dist: 1 };
          else if (ladder[groundCell]) e = { to: b, type: 'ladder', climberOnly: false, dist: 1 };
          else if (ad === 1) e = { to: b, type: 'vault', climberOnly: true, dist: 1 };
        } else if (isRoof(ka) && isRoof(kb)) {
          if (ad === 0) e = { to: b, type: 'walk', climberOnly: false, dist: 1 };
          else if (ad === 1) e = { to: b, type: 'vault', climberOnly: true, dist: 1 };
        }
        if (e) edges[a].push(e);
      }

      // Two-cell moves: gap-jumps between lajes, hops over low walls.
      const x2 = na.x + 2 * dx;
      const y2 = na.y + 2 * dy;
      if (!inb(x2, y2)) continue;
      const c2 = y2 * w + x2;
      const b2 = nodeOfCell[c2];
      if (b2 < 0) continue;
      const n2 = nodes[b2];
      // Gap-jump: two lajes at the same level with something lower in between (a beco, a lower roof).
      if (isRoof(ka) && isRoof(kind[c2]) && n2.level === na.level && g.solid[cb] < na.level - 0.5) {
        edges[a].push({ to: b2, type: 'gap', climberOnly: true, dist: 2 });
      }
      if (isGround(ka) && kb === K.WALL && isGround(kind[c2]) && n2.level === na.level) {
        edges[a].push({ to: b2, type: 'hop', climberOnly: true, dist: 2 });
      }
    }
  }
  return edges;
}

/** Bakes the full node-to-node visibility table. Re-run after barricades change the geometry. */
export function computeLos(g: Grid): Uint8Array {
  const N = g.nodes.length;
  const out = new Uint8Array(N * N);
  for (let a = 0; a < N; a++) {
    const na = g.nodes[a];
    for (let b = 0; b < N; b++) {
      if (a === b) { out[a * N + b] = 2; continue; }
      const nb = g.nodes[b];
      const dx = nb.cx - na.cx;
      const dy = nb.cy - na.cy;
      const dz = nb.level - na.level;
      if (dx * dx + dy * dy + dz * dz > LOS_RANGE * LOS_RANGE) continue;
      const ez = na.level + EYE;
      if (rayClear(g, na.cx, na.cy, ez, nb.cx, nb.cy, nb.level + TORSO)) out[a * N + b] = 2;
      else if (rayClear(g, na.cx, na.cy, ez, nb.cx, nb.cy, nb.level + HEAD)) out[a * N + b] = 1;
    }
  }
  return out;
}

/** Samples the segment against the solid column heights. Both end cells count: a roof edge hides you from below. */
function rayClear(g: Grid, ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const dist = Math.sqrt(dx * dx + dy * dy);
  const steps = Math.max(2, Math.ceil(dist / 0.125));
  const w = g.w;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = ax + dx * t;
    const y = ay + dy * t;
    const z = az + dz * t;
    const c = Math.floor(y) * w + Math.floor(x);
    if (z < g.solid[c] - 1e-6) return false;
  }
  return true;
}

/** Turns a ground cell into a burning-tire barricade: blocks movement, gives low cover. */
export function placeBarricade(g: Grid, cell: number): boolean {
  if (g.kind[cell] !== K.OPEN || g.ponto[cell] || g.ladder[cell]) return false;
  const nd = g.nodeOfCell[cell];
  g.kind[cell] = K.BARRICADE;
  g.solid[cell] = solidHeight(K.BARRICADE, g.band[cell], 0);
  if (nd >= 0) g.blocked[nd] = 1;
  return true;
}

/** Deep-ish copy so a battle can mutate geometry (barricades) without touching the source map. */
export function cloneGrid(g: Grid): Grid {
  return {
    ...g,
    kind: g.kind.slice(),
    solid: g.solid.slice(),
    blocked: g.blocked.slice(),
    los: g.los.slice(),
  };
}

export function dist3(g: Grid, a: number, b: number): number {
  const na = g.nodes[a];
  const nb = g.nodes[b];
  const dx = nb.cx - na.cx;
  const dy = nb.cy - na.cy;
  const dz = nb.level - na.level;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
