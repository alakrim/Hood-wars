import * as THREE from 'three';
import { K, type Grid } from '../sim/grid';
import { PAL, pick, visRng } from './palette';

/** Bottom of every column (well below the lowest terrace). */
const FOUND = -2.5;

/** Sim cell space → world space. 1 cell = 1 unit = 3 m. Uphill = −Z. */
export class Coords {
  constructor(public g: Grid) {}
  wx(cx: number): number {
    return cx - this.g.w / 2;
  }
  wz(cy: number): number {
    return -(cy - this.g.h / 2);
  }
  node(n: number, out = new THREE.Vector3()): THREE.Vector3 {
    const nd = this.g.nodes[n];
    return out.set(this.wx(nd.cx), nd.level, this.wz(nd.cy));
  }
}

/** Emits flat-shaded boxes into one buffer, with a cheap vertical grime gradient on the sides. */
class Builder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];

  private quad(p: number[][], n: number[], c: THREE.Color[]): void {
    const [a, b, d] = [p[0], p[1], p[2]];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const order = cx * n[0] + cy * n[1] + cz * n[2] >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    for (const i of order) {
      this.pos.push(p[i][0], p[i][1], p[i][2]);
      this.nor.push(n[0], n[1], n[2]);
      this.col.push(c[i].r, c[i].g, c[i].b);
    }
  }

  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, top: THREE.Color, side: THREE.Color, grime = 0.55): void {
    const lo = side.clone().multiplyScalar(grime);
    const hi = side;
    this.quad([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]], [0, 1, 0], [top, top, top, top]);
    this.quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], [lo, lo, hi, hi]);
    this.quad([[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], [1, 0, 0], [lo, lo, hi, hi]);
    this.quad([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], [0, 0, -1], [lo, lo, hi, hi]);
    this.quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], [lo, lo, hi, hi]);
  }

  geometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    geo.computeBoundingSphere();
    return geo;
  }
}

function radialTexture(inner: string, outer: string, size = 128): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export const GLOW_TEX = () => radialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)');

export interface World {
  group: THREE.Group;
  coords: Coords;
  tiles: THREE.InstancedMesh;
  clip: THREE.Plane;
  maxLevel: number;
  setBarricades(cells: number[]): void;
  lampLights: THREE.PointLight[];
  update(t: number): void;
}

export function buildWorld(g: Grid, quality: 'low' | 'high'): World {
  const coords = new Coords(g);
  const rnd = visRng(7);
  const clip = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1000);
  const clipping = [clip];
  const group = new THREE.Group();
  const b = new Builder();
  const W = g.w;
  const H = g.h;
  const cellX0 = (x: number) => x - W / 2;
  const cellZ0 = (y: number) => -(y + 1 - H / 2);
  const kindAt = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? -1 : g.kind[y * W + x]);
  const solidAt = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? -99 : g.solid[y * W + x]);

  const windows: Array<{ p: THREE.Vector3; ry: number; lit: boolean }> = [];
  const tanks: THREE.Vector3[] = [];
  const rebar: number[] = [];
  const roofCorners: THREE.Vector3[] = [];
  let maxLevel = 0;

  const addWindows = (x: number, y: number, fromL: number, toL: number, dim = 1) => {
    const dirs: Array<[number, number, number]> = [[0, 1, 0], [1, 0, Math.PI / 2], [0, -1, Math.PI], [-1, 0, -Math.PI / 2]];
    for (const [dx, dy, ry] of dirs) {
      const nh = solidAt(x + dx, y + dy);
      for (let L = Math.max(Math.floor(nh), fromL); L < toL; L++) {
        const cy = L + 0.55;
        if (cy < nh + 0.3 || rnd() < 0.25) continue;
        const px = cellX0(x) + 0.5 + dx * 0.505 + (rnd() - 0.5) * 0.3;
        const pz = cellZ0(y) + 0.5 - dy * 0.505 + (rnd() - 0.5) * 0.3;
        windows.push({ p: new THREE.Vector3(dx !== 0 ? cellX0(x) + 0.5 + dx * 0.505 : px, cy, dy !== 0 ? cellZ0(y) + 0.5 - dy * 0.505 : pz), ry, lit: rnd() < 0.33 * dim });
      }
    }
  };

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const c = y * W + x;
      const k = g.kind[c];
      const band = g.band[c];
      const x0 = cellX0(x), x1 = x0 + 1, z0 = cellZ0(y), z1 = z0 + 1;
      switch (k) {
        case K.VOID: {
          const top = band + 2 + rnd() * 0.9;
          const col = pick(PAL.voidMass, rnd);
          b.box(x0, FOUND, z0, x1, top, z1, PAL.concreteDark, col, 0.5);
          addWindows(x, y, band, Math.floor(top), 0.6);
          break;
        }
        case K.OPEN: case K.BARRICADE: {
          const top = g.ponto[c] ? PAL.ponto : PAL.ground.clone().multiplyScalar(0.85 + rnd() * 0.25);
          b.box(x0, FOUND, z0, x1, band, z1, top, PAL.concrete, 0.45);
          break;
        }
        case K.STAIRS: {
          let dir: [number, number] | null = null;
          for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as Array<[number, number]>) {
            const nk = kindAt(x + dx, y + dy);
            if ((nk === K.OPEN || nk === K.STAIRS) && g.band[(y + dy) * W + (x + dx)] === band - 1) { dir = [dx, dy]; break; }
          }
          b.box(x0, FOUND, z0, x1, band - (dir ? 1 : 0), z1, PAL.stairs, PAL.concrete, 0.45);
          if (dir) {
            for (let i = 0; i < 4; i++) {
              const h = band - 1 + (i + 1) / 4;
              const f = i / 4;
              let sx0 = x0, sx1 = x1, sz0 = z0, sz1 = z1;
              if (dir[1] === -1) sz1 = z1 - f; // lower side is +Z (downhill)
              else if (dir[1] === 1) sz0 = z0 + f;
              else if (dir[0] === -1) sx0 = x0 + f;
              else sx1 = x1 - f;
              b.box(sx0, band - 1, sz0, sx1, h, sz1, PAL.stairs.clone().multiplyScalar(0.9 + i * 0.04), PAL.concrete, 0.8);
            }
          }
          break;
        }
        case K.WALL: {
          b.box(x0, FOUND, z0, x1, band, z1, PAL.ground, PAL.concrete, 0.45);
          b.box(x0 + 0.06, band, z0 + 0.06, x1 - 0.06, band + 0.35, z1 - 0.06, PAL.wall, PAL.wall, 0.75);
          break;
        }
        case K.BUILDING: case K.TANK: {
          const roof = band + g.floors[c];
          maxLevel = Math.max(maxLevel, roof + (k === K.TANK ? 1 : 0));
          const col = rnd() < 0.35 ? pick(PAL.plaster, rnd) : pick(PAL.brick, rnd);
          b.box(x0, FOUND, z0, x1, roof, z1, PAL.slab, col.clone().multiplyScalar(0.85 + rnd() * 0.2), 0.5);
          b.box(x0 - 0.04, roof - 0.1, z0 - 0.04, x1 + 0.04, roof + 0.03, z1 + 0.04, PAL.slab, PAL.concreteDark, 0.9);
          addWindows(x, y, band - 2, roof);
          if (k === K.TANK) tanks.push(new THREE.Vector3(x0 + 0.5, roof, z0 + 0.5));
          else if (rnd() < 0.45) {
            for (const [ox, oz] of [[0.08, 0.08], [0.92, 0.08], [0.08, 0.92], [0.92, 0.92]]) {
              if (rnd() < 0.3) continue;
              rebar.push(x0 + ox, roof + 0.03, z0 + oz, x0 + ox + (rnd() - 0.5) * 0.04, roof + 0.25 + rnd() * 0.2, z0 + oz);
            }
          }
          roofCorners.push(new THREE.Vector3(x0 + (rnd() < 0.5 ? 0.1 : 0.9), roof + 0.05, z0 + (rnd() < 0.5 ? 0.1 : 0.9)));
          break;
        }
      }
    }
  }

  // ---- the rest of the morro: favela down both sides, mata above, asfalto below.
  const bandOf = (y: number) => g.band[Math.max(0, Math.min(H - 1, y)) * W];
  for (let y = -3; y < H + 4; y++) {
    for (let x = -8; x < W + 8; x++) {
      if (x >= 0 && x < W && y >= 0 && y < H) continue;
      const x0 = cellX0(x), z0 = cellZ0(y);
      if (y >= H) {
        const lvl = bandOf(H - 1) + 1.2 + (y - H) * 1.3 + rnd() * 0.8;
        b.box(x0, FOUND, z0, x0 + 1, lvl, z0 + 1, pick(PAL.mata, rnd), pick(PAL.mata, rnd), 0.6);
        continue;
      }
      if (y < 0) {
        b.box(x0, FOUND, z0, x0 + 1, -0.02, z0 + 1, PAL.asphalt, PAL.asphalt, 0.8);
        continue;
      }
      const edge = x < 0 ? -x : x - W + 1;
      const base = bandOf(y) - edge * 0.25;
      if (rnd() < 0.12) {
        b.box(x0, FOUND, z0, x0 + 1, base, z0 + 1, PAL.ground, PAL.concrete, 0.4);
        continue;
      }
      const floors = 1 + Math.floor(rnd() * 3);
      const col = (rnd() < 0.3 ? pick(PAL.plaster, rnd) : pick(PAL.brick, rnd)).clone().multiplyScalar(0.8);
      b.box(x0, FOUND, z0, x0 + 1, base + floors, z0 + 1, PAL.slab.clone().multiplyScalar(0.7), col, 0.5);
      for (const [dx, ry] of [[1, Math.PI / 2], [-1, -Math.PI / 2]] as Array<[number, number]>) {
        for (let L = 0; L < floors; L++) {
          if (rnd() < 0.45) continue;
          windows.push({ p: new THREE.Vector3(x0 + 0.5 + dx * 0.505, base + L + 0.55, z0 + 0.5), ry, lit: rnd() < 0.18 });
        }
      }
      for (let L = 0; L < floors; L++) {
        if (rnd() < 0.5) continue;
        windows.push({ p: new THREE.Vector3(x0 + 0.5, base + L + 0.55, z0 + 1.005), ry: 0, lit: rnd() < 0.18 });
      }
    }
  }

  const worldMat = new THREE.MeshLambertMaterial({ vertexColors: true, clippingPlanes: clipping, side: THREE.DoubleSide });
  const worldMesh = new THREE.Mesh(b.geometry(), worldMat);
  worldMesh.receiveShadow = true;
  group.add(worldMesh);

  // ---- windows
  {
    const geo = new THREE.PlaneGeometry(0.2, 0.28);
    const mat = new THREE.MeshBasicMaterial({ clippingPlanes: clipping, toneMapped: false });
    const mesh = new THREE.InstancedMesh(geo, mat, windows.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3(1, 1, 1);
    windows.forEach((w, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), w.ry);
      mesh.setMatrixAt(i, m.compose(w.p, q, s));
      const c = w.lit ? pick(PAL.windowLit, rnd).clone().multiplyScalar(0.75 + rnd() * 0.5) : PAL.windowDark;
      mesh.setColorAt(i, c);
    });
    group.add(mesh);
  }

  // ---- caixas d'água
  if (tanks.length) {
    const geo = new THREE.CylinderGeometry(0.34, 0.3, 0.92, 14);
    geo.translate(0, 0.46, 0);
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: PAL.tank, clippingPlanes: clipping }), tanks.length);
    tanks.forEach((p, i) => mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z)));
    group.add(mesh);
    const lid = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.36, 0.36, 0.06, 14), new THREE.MeshLambertMaterial({ color: '#1f4f7c', clippingPlanes: clipping }), tanks.length);
    tanks.forEach((p, i) => lid.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y + 0.95, p.z)));
    group.add(lid);
  }

  // ---- ladders on H cells: rails + rungs against each adjacent laje
  {
    const lb = new Builder();
    const wood = new THREE.Color('#5b4632');
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const c = y * W + x;
      if (!g.ladder[c]) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nk = kindAt(x + dx, y + dy);
        if (nk !== K.BUILDING) continue;
        const top = solidAt(x + dx, y + dy);
        const base = g.band[c];
        const cx = cellX0(x) + 0.5 + dx * 0.46;
        const cz = cellZ0(y) + 0.5 - dy * 0.46;
        const along = dx !== 0 ? [0, 1] : [1, 0];
        for (const side of [-0.14, 0.14]) {
          lb.box(cx + along[0] * side - 0.02, base, cz + along[1] * side - 0.02, cx + along[0] * side + 0.02, top + 0.3, cz + along[1] * side + 0.02, wood, wood, 0.8);
        }
        for (let r = base + 0.25; r < top + 0.2; r += 0.25) {
          lb.box(cx - along[0] * 0.14 - 0.015, r, cz - along[1] * 0.14 - 0.015, cx + along[0] * 0.14 + 0.015, r + 0.03, cz + along[1] * 0.14 + 0.015, wood, wood, 1);
        }
      }
    }
    group.add(new THREE.Mesh(lb.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, clippingPlanes: clipping })));
  }

  // ---- streetlights: pole, sodium head, glow, light pool (+ a few real lights)
  const glowTex = GLOW_TEX();
  const lampLights: THREE.PointLight[] = [];
  const lampHeads: THREE.Vector3[] = [];
  {
    const lb = new Builder();
    const poolMat = new THREE.MeshBasicMaterial({
      map: glowTex, color: PAL.sodium, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending,
      depthWrite: false, clippingPlanes: clipping, toneMapped: false,
    });
    for (const lc of g.lamps) {
      const x = lc % W;
      const y = Math.floor(lc / W);
      const base = g.band[lc];
      const px = cellX0(x) + 0.85;
      const pz = cellZ0(y) + 0.15;
      lb.box(px - 0.03, base, pz - 0.03, px + 0.03, base + 1.35, pz + 0.03, PAL.metal, PAL.metal, 1);
      lb.box(px - 0.25, base + 1.3, pz - 0.03, px + 0.03, base + 1.36, pz + 0.03, PAL.metal, PAL.metal, 1);
      const head = new THREE.Vector3(px - 0.22, base + 1.26, pz);
      lampHeads.push(head);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: PAL.sodium, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      glow.position.copy(head);
      glow.scale.setScalar(0.9);
      group.add(glow);
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.6), poolMat);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(head.x, base + 0.02, head.z);
      group.add(pool);
      if (quality === 'high') {
        const pl = new THREE.PointLight(PAL.sodium, 2.2, 5.5, 1.6);
        pl.position.copy(head);
        group.add(pl);
        lampLights.push(pl);
      }
    }
    group.add(new THREE.Mesh(lb.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, clippingPlanes: clipping })));
  }

  // ---- gato wiring and rebar
  {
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
    for (const h of lampHeads) {
      const near = roofCorners.filter((r) => r.distanceTo(h) < 4 && r.distanceTo(h) > 1).slice(0, 3);
      for (const r of near) sagLine(h.clone().add(new THREE.Vector3(0.2, 0.08, 0)), r, 0.35 + rnd() * 0.3);
    }
    for (let i = 0; i < 22 && roofCorners.length > 2; i++) {
      const a = pick(roofCorners, rnd);
      const c = pick(roofCorners, rnd);
      const d = a.distanceTo(c);
      if (d > 1.5 && d < 4.5) sagLine(a.clone().setY(a.y + 0.5), c.clone().setY(c.y + 0.5), 0.3 + rnd() * 0.4);
    }
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    group.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: PAL.wire, clippingPlanes: clipping })));
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(rebar, 3));
    group.add(new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: PAL.rebar, clippingPlanes: clipping })));
  }

  // ---- the asfalto's streetlights and the city below
  {
    const lb = new Builder();
    for (let x = -8; x < W + 8; x += 3) {
      const px = cellX0(x) + 0.5;
      const pz = cellZ0(-2) + 0.5;
      lb.box(px - 0.03, 0, pz - 0.03, px + 0.03, 1.6, pz + 0.03, PAL.metal, PAL.metal, 1);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: PAL.sodium, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      glow.position.set(px, 1.6, pz);
      glow.scale.setScalar(1.1);
      group.add(glow);
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial({ map: glowTex, color: PAL.sodium, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(px, 0.01, pz);
      group.add(pool);
    }
    group.add(new THREE.Mesh(lb.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true })));

    const n = 2600;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const cityCols = [PAL.sodium, new THREE.Color('#ffe2b8'), new THREE.Color('#ffffff'), new THREE.Color('#8fd0ff'), new THREE.Color('#ff8f5a')];
    for (let i = 0; i < n; i++) {
      const r = rnd();
      const z = H / 2 + 6 + Math.pow(r, 0.7) * 90;
      const x = (rnd() - 0.5) * (60 + z * 2.2);
      pos.set([x, -4 - rnd() * 3 - z * 0.04, z], i * 3);
      const c = pick(cityCols, rnd);
      col.set([c.r, c.g, c.b], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 0.28, map: glowTex, vertexColors: true, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
    }));
    group.add(pts);
  }

  // ---- pick / highlight tiles, one per standable node
  const tileGeo = new THREE.PlaneGeometry(0.92, 0.92);
  tileGeo.rotateX(-Math.PI / 2);
  const tiles = new THREE.InstancedMesh(tileGeo, new THREE.MeshBasicMaterial({
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, clippingPlanes: clipping, toneMapped: false,
  }), g.nodes.length);
  {
    const p = new THREE.Vector3();
    const black = new THREE.Color(0, 0, 0);
    g.nodes.forEach((_, i) => {
      coords.node(i, p);
      tiles.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y + 0.03, p.z));
      tiles.setColorAt(i, black);
    });
    tiles.renderOrder = 2;
    group.add(tiles);
  }

  // ---- barricades (rebuilt per battle)
  const barricadeGroup = new THREE.Group();
  group.add(barricadeGroup);
  const fires: THREE.Sprite[] = [];
  const setBarricades = (cells: number[]) => {
    barricadeGroup.clear();
    fires.length = 0;
    if (!cells.length) return;
    const tire = new THREE.TorusGeometry(0.17, 0.08, 6, 12);
    tire.rotateX(Math.PI / 2);
    const mesh = new THREE.InstancedMesh(tire, new THREE.MeshLambertMaterial({ color: '#141414', clippingPlanes: clipping }), cells.length * 5);
    let k = 0;
    for (const c of cells) {
      const x = c % W;
      const y = Math.floor(c / W);
      const base = g.band[c];
      const cx = cellX0(x) + 0.5;
      const cz = cellZ0(y) + 0.5;
      for (let i = 0; i < 5; i++) {
        const ox = (i % 3) * 0.3 - 0.3;
        const oy = i < 3 ? 0.08 : 0.24;
        mesh.setMatrixAt(k++, new THREE.Matrix4().makeTranslation(cx + ox + (i >= 3 ? 0.15 : 0), base + oy, cz + (rnd() - 0.5) * 0.15));
      }
      const fire = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#ff7a2a', blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      fire.position.set(cx, base + 0.45, cz);
      fire.scale.set(0.9, 1.2, 1);
      barricadeGroup.add(fire);
      fires.push(fire);
    }
    mesh.count = k;
    barricadeGroup.add(mesh);
  };

  const update = (t: number) => {
    fires.forEach((f, i) => {
      const flick = 0.85 + 0.15 * Math.sin(t * 13 + i * 3) + 0.1 * Math.sin(t * 29 + i);
      f.scale.set(0.8 * flick, 1.15 * flick, 1);
    });
  };

  return { group, coords, tiles, clip, maxLevel, setBarricades, lampLights, update };
}
