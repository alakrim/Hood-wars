import type { Edge, Grid } from './grid';

/** Minimal binary min-heap keyed by number. */
class Heap {
  private keys: number[] = [];
  private vals: number[] = [];

  get size(): number {
    return this.vals.length;
  }

  push(val: number, key: number): void {
    const k = this.keys;
    const v = this.vals;
    k.push(key);
    v.push(val);
    let i = v.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= k[i]) break;
      [k[p], k[i]] = [k[i], k[p]];
      [v[p], v[i]] = [v[i], v[p]];
      i = p;
    }
  }

  pop(): number {
    const k = this.keys;
    const v = this.vals;
    const top = v[0];
    const lk = k.pop()!;
    const lv = v.pop()!;
    if (v.length > 0) {
      k[0] = lk;
      v[0] = lv;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < v.length && k[l] < k[m]) m = l;
        if (r < v.length && k[r] < k[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]];
        [v[m], v[i]] = [v[i], v[m]];
        i = m;
      }
    }
    return top;
  }
}

/** Seconds to traverse an edge, or Infinity if not allowed. */
export type CostFn = (from: number, e: Edge) => number;

/**
 * A* over the vertical nav graph. Returns the node sequence excluding `start`,
 * or null if unreachable. Deterministic: ties break by insertion order.
 */
export function findPath(g: Grid, start: number, goal: number, cost: CostFn, maxSpeed = 3): number[] | null {
  if (start === goal) return [];
  const N = g.nodes.length;
  const gScore = new Float64Array(N).fill(Infinity);
  const came = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const goalNode = g.nodes[goal];
  const hfn = (n: number) => {
    const nd = g.nodes[n];
    const dx = nd.cx - goalNode.cx;
    const dy = nd.cy - goalNode.cy;
    const dz = nd.level - goalNode.level;
    return Math.sqrt(dx * dx + dy * dy + dz * dz) / maxSpeed;
  };
  const open = new Heap();
  gScore[start] = 0;
  open.push(start, hfn(start));
  while (open.size > 0) {
    const cur = open.pop();
    if (cur === goal) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    for (const e of g.edges[cur]) {
      if (g.blocked[e.to] && e.to !== goal) continue;
      const c = cost(cur, e);
      if (!(c < Infinity)) continue;
      const ng = gScore[cur] + c;
      if (ng < gScore[e.to]) {
        gScore[e.to] = ng;
        came[e.to] = cur;
        open.push(e.to, ng + hfn(e.to));
      }
    }
  }
  if (came[goal] < 0) return null;
  const path: number[] = [];
  for (let n = goal; n !== start; n = came[n]) path.push(n);
  path.reverse();
  return path;
}

/**
 * Picks `count` standable nodes around `goal` for a squad to occupy, spreading through
 * edges the kit can use. `taken` nodes are skipped.
 */
export function pickSlots(
  g: Grid,
  goal: number,
  count: number,
  canUse: (e: Edge) => boolean,
  taken: Set<number>,
  prefer?: (n: number) => boolean,
): number[] {
  const out: number[] = [];
  const seen = new Set<number>([goal]);
  let frontier = [goal];
  const second: number[] = [];
  while (frontier.length > 0 && out.length < count) {
    const next: number[] = [];
    for (const n of frontier) {
      if (out.length >= count) break;
      if (!g.blocked[n] && !taken.has(n)) {
        if (!prefer || prefer(n)) out.push(n);
        else second.push(n);
      }
      for (const e of g.edges[n]) {
        if (seen.has(e.to) || !canUse(e)) continue;
        seen.add(e.to);
        next.push(e.to);
      }
    }
    frontier = next;
    if (seen.size > 60) break;
  }
  for (const n of second) if (out.length < count) out.push(n);
  while (out.length < count) out.push(out.length > 0 ? out[out.length - 1] : goal);
  return out;
}
