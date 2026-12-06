import * as THREE from 'three';
import { K, type Grid } from '../sim/grid';
import { PAL, pick, visRng } from './palette';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Builder, SURF } from './proc/geometry';
import { GLOW_TEX } from './proc/textures';
import { makeMaterials, SECTION, SECTION_EARTH, type Materials } from './materials';
import { buildDecor, type Decor, type DecorView } from './decor';
import { buildScars, type Scars } from './scars';
import type { PontoState } from '../sim/battle';

export { GLOW_TEX };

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

export interface World {
  group: THREE.Group;
  coords: Coords;
  tiles: THREE.InstancedMesh;
  clip: THREE.Plane;
  maxLevel: number;
  materials: Materials;
  decor: Decor;
  setBarricades(cells: number[]): void;
  /** Top of whatever is solid at world (x, z): ground, laje, roof (−50 off the map). For impacts and debris. */
  heightAt(x: number, z: number): number;
  /** Where the barricade fires burn (world positions), for their smoke. */
  fireSpots(): THREE.Vector3[];
  lampLights: THREE.PointLight[];
  /** Time of day: lit-window brightness (1 = night) and whether the streetlights are on. */
  setLights(windowsLit: number, lampsOn: boolean): void;
  /** Boot cost: surface texture and the world mesh bake (with AO), in ms. */
  timings: { surfaceMs: number; bakeMs: number };
  /** What decor reacts to (phase, time of day, the battle, who holds the block, campaign scars). */
  setView(view: Partial<DecorView>): void;
  /** C3 · Campaign murals and the ambush kombi (hidden outside the campaign). */
  scars: Scars;
  /** C3 · The Ponto's ground ring: current tint (hex) and strength, for tests and screenshots. */
  readonly ponto: { readonly colorHex: number; readonly strength: number; readonly state: PontoState };
  /** @param calm "reduzir flashes": no pulsing or blinking. */
  update(t: number, calm?: boolean): void;
  /** Free GPU geometries, materials and textures when switching tactical blocks on the shared renderer. */
  dispose(): void;
}

export function buildWorld(g: Grid, quality: 'low' | 'high'): World {
  const coords = new Coords(g);
  const rnd = visRng(7);
  const clip = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1000);
  const clipping = [clip];
  const mats = makeMaterials(clipping, quality);
  let bakeMs = 0;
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
          b.box(x0, FOUND, z0, x1, top, z1, PAL.concreteDark, col, 0.5, SURF.CONCRETE, SURF.REBOCO);
          addWindows(x, y, band, Math.floor(top), 0.6);
          break;
        }
        case K.OPEN: case K.BARRICADE: {
          const top = g.ponto[c] ? PAL.ponto : PAL.ground.clone().multiplyScalar(0.85 + rnd() * 0.25);
          b.box(x0, FOUND, z0, x1, band, z1, top, PAL.concrete, 0.45, SURF.CONCRETE, SURF.CONCRETE);
          break;
        }
        case K.STAIRS: {
          let dir: [number, number] | null = null;
          for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as Array<[number, number]>) {
            const nk = kindAt(x + dx, y + dy);
            if ((nk === K.OPEN || nk === K.STAIRS) && g.band[(y + dy) * W + (x + dx)] === band - 1) { dir = [dx, dy]; break; }
          }
          b.box(x0, FOUND, z0, x1, band - (dir ? 1 : 0), z1, PAL.stairs, PAL.concrete, 0.45, SURF.CONCRETE, SURF.CONCRETE);
          if (dir) {
            for (let i = 0; i < 4; i++) {
              const h = band - 1 + (i + 1) / 4;
              const f = i / 4;
              let sx0 = x0, sx1 = x1, sz0 = z0, sz1 = z1;
              if (dir[1] === -1) sz1 = z1 - f; // lower side is +Z (downhill)
              else if (dir[1] === 1) sz0 = z0 + f;
              else if (dir[0] === -1) sx0 = x0 + f;
              else sx1 = x1 - f;
              b.box(sx0, band - 1, sz0, sx1, h, sz1, PAL.stairs.clone().multiplyScalar(0.9 + i * 0.04), PAL.concrete, 0.8, SURF.CONCRETE, SURF.CONCRETE);
            }
          }
          break;
        }
        case K.WALL: {
          b.box(x0, FOUND, z0, x1, band, z1, PAL.ground, PAL.concrete, 0.45, SURF.CONCRETE, SURF.CONCRETE);
          b.box(x0 + 0.06, band, z0 + 0.06, x1 - 0.06, band + 0.35, z1 - 0.06, PAL.wall, PAL.wall, 0.75, SURF.REBOCO, SURF.REBOCO);
          break;
        }
        case K.BUILDING: case K.TANK: {
          const roof = band + g.floors[c];
          maxLevel = Math.max(maxLevel, roof + (k === K.TANK ? 1 : 0));
          const plastered = rnd() < 0.35;
          const col = plastered ? pick(PAL.plaster, rnd) : pick(PAL.brick, rnd);
          b.box(x0, FOUND, z0, x1, roof, z1, PAL.slab, col.clone().multiplyScalar(0.85 + rnd() * 0.2), 0.5, SURF.CONCRETE, plastered ? SURF.REBOCO : SURF.BRICK);
          b.box(x0 - 0.04, roof - 0.1, z0 - 0.04, x1 + 0.04, roof + 0.03, z1 + 0.04, PAL.slab, PAL.concreteDark, 0.9, SURF.CONCRETE, SURF.CONCRETE);
          // C3 · A pale, weathered curb lip where the laje drops off, so roofs read against the becos at night.
          // 5 cm high (0.05 of a 3 m level): a kerb, never a parapet, so it never looks like cover.
          for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as Array<[number, number]>) {
            if (solidAt(x + dx, y + dy) > roof - 0.5) continue;
            const lip = PAL.curb.clone().multiplyScalar(0.9 + rnd() * 0.15);
            const lx0 = dx === 1 ? x1 - 0.05 : x0 - 0.04;
            const lx1 = dx === -1 ? x0 + 0.05 : x1 + 0.04;
            const lz0 = dy === -1 ? z1 - 0.05 : z0 - 0.04;
            const lz1 = dy === 1 ? z0 + 0.05 : z1 + 0.04;
            b.box(lx0, roof + 0.03, lz0, lx1, roof + 0.05, lz1, lip, lip.clone().multiplyScalar(0.8), 0.6, SURF.CONCRETE, SURF.CONCRETE);
          }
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
        b.box(x0, FOUND, z0, x0 + 1, lvl, z0 + 1, pick(PAL.mata, rnd), pick(PAL.mata, rnd), 0.6, SURF.MATA, SURF.MATA);
        continue;
      }
      if (y < 0) {
        b.box(x0, FOUND, z0, x0 + 1, -0.02, z0 + 1, PAL.asphalt, PAL.asphalt, 0.8, SURF.ASPHALT, SURF.ASPHALT);
        continue;
      }
      const edge = x < 0 ? -x : x - W + 1;
      const base = bandOf(y) - edge * 0.25;
      if (rnd() < 0.12) {
        b.box(x0, FOUND, z0, x0 + 1, base, z0 + 1, PAL.ground, PAL.concrete, 0.4, SURF.CONCRETE, SURF.CONCRETE);
        continue;
      }
      const floors = 1 + Math.floor(rnd() * 3);
      const plastered = rnd() < 0.3;
      const col = (plastered ? pick(PAL.plaster, rnd) : pick(PAL.brick, rnd)).clone().multiplyScalar(0.8);
      b.box(x0, FOUND, z0, x0 + 1, base + floors, z0 + 1, PAL.slab.clone().multiplyScalar(0.7), col, 0.5, SURF.CONCRETE, plastered ? SURF.REBOCO : SURF.BRICK);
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

  const t0 = performance.now();
  const worldMesh = new THREE.Mesh(b.geometry({ ao: true }), mats.world);
  bakeMs = performance.now() - t0;
  worldMesh.userData.shadow = true; // casts and receives the sun or moon's shadow on q=high
  group.add(worldMesh);

  // ---- Tier Slicer section caps: a flat plate over every solid the cut passes through, so a sliced block reads
  // like a floor plan (not the inside of its boxes). Rebuilt when the slice level changes.
  const solids = b.footprints();
  const hf = b.heightfield;
  const heightAt = (x: number, z: number) => (hf ? hf.at(x, z) : -50);
  const capMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true }));
  capMesh.visible = false;
  group.add(capMesh);
  let capAt = clip.constant;
  const updateCap = () => {
    if (clip.constant === capAt) return;
    capAt = clip.constant;
    capMesh.geometry.dispose();
    capMesh.visible = capAt < 999;
    if (!capMesh.visible) return;
    const y = capAt - 0.003;
    const pos: number[] = [];
    const col: number[] = [];
    for (const s of solids) {
      if (s.y0 >= y || s.y1 <= y + 0.01) continue;
      // Earth caps sit a hair lower, so where a building stands on the hill its section wins.
      const yy = s.building ? y : y - 0.002;
      pos.push(s.x0, yy, s.z0, s.x0, yy, s.z1, s.x1, yy, s.z1, s.x0, yy, s.z0, s.x1, yy, s.z1, s.x1, yy, s.z0);
      const c = s.building ? SECTION : SECTION_EARTH;
      for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    capMesh.geometry = geo;
  };

  // ---- windows
  {
    const geo = new THREE.PlaneGeometry(0.2, 0.28);
    const mesh = new THREE.InstancedMesh(geo, mats.windows, windows.length);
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

  // ---- caixas d'água (C3): a lathed fibreglass tank with stiffening ribs and an overflow pipe, on a low concrete
  // plinth under a bevelled lid. Still 2 instanced draws: the blue body, and lid + plinth (vertex-coloured).
  if (tanks.length) {
    const mesh = new THREE.InstancedMesh(tankBodyGeometry(), mats.tank, tanks.length);
    mesh.userData.shadow = true;
    tanks.forEach((p, i) => mesh.setMatrixAt(i, new THREE.Matrix4().makeRotationY(i * 1.7).setPosition(p.x, p.y, p.z)));
    group.add(mesh);
    mats.tankLid.vertexColors = true;
    mats.tankLid.color.set('#ffffff');
    const lid = new THREE.InstancedMesh(tankLidGeometry(), mats.tankLid, tanks.length);
    tanks.forEach((p, i) => lid.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z)));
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
    group.add(new THREE.Mesh(lb.geometry(), mats.prop));
  }

  // ---- streetlights: pole, sodium head, glow, light pool, light cone (+ a few real lights on q=high).
  // Glows are one Points batch and pools one merged mesh, so the lamps cost a few draw calls in total.
  const glowTex = GLOW_TEX();
  const lampLights: THREE.PointLight[] = [];
  const lampHeads: THREE.Vector3[] = [];
  const lampFx: THREE.Object3D[] = [];
  /** One lamp on the block buzzes on and off, like they do. */
  const faulty = g.lamps.length > 1 ? 1 : -1;
  {
    const lb = new Builder();
    const pools: THREE.BufferGeometry[] = [];
    const cones: THREE.BufferGeometry[] = [];
    const glows: Array<{ p: THREE.Vector3; size: number; flick: number }> = [];
    g.lamps.forEach((lc, li) => {
      const x = lc % W;
      const y = Math.floor(lc / W);
      const base = g.band[lc];
      const px = cellX0(x) + 0.85;
      const pz = cellZ0(y) + 0.15;
      lb.box(px - 0.03, base, pz - 0.03, px + 0.03, base + 1.35, pz + 0.03, PAL.metal, PAL.metal, 1);
      lb.box(px - 0.25, base + 1.3, pz - 0.03, px + 0.03, base + 1.36, pz + 0.03, PAL.metal, PAL.metal, 1);
      const head = new THREE.Vector3(px - 0.22, base + 1.26, pz);
      lampHeads.push(head);
      glows.push({ p: head, size: 0.9, flick: li === faulty ? 1 : 0 });
      const pool = new THREE.PlaneGeometry(4.6, 4.6);
      pool.rotateX(-Math.PI / 2);
      pool.translate(head.x, base + 0.02, head.z);
      pools.push(pool);
      const h = head.y - base;
      const cone = new THREE.ConeGeometry(1.25, h, 20, 1, true);
      cone.translate(head.x, base + h / 2, head.z);
      cones.push(cone);
      if (quality === 'high') {
        const pl = new THREE.PointLight(PAL.sodium, 2.2, 5.5, 1.6);
        pl.position.copy(head);
        pl.userData.flick = li === faulty;
        group.add(pl);
        lampLights.push(pl);
      }
    });
    group.add(new THREE.Mesh(lb.geometry(), mats.prop));
    if (glows.length) {
      lampFx.push(glowPoints(glows, glowTex, clipping, mats.lights.uTime));
      const poolMesh = new THREE.Mesh(mergeGeometries(pools), new THREE.MeshBasicMaterial({
        map: glowTex, color: PAL.sodium, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending,
        depthWrite: false, clippingPlanes: clipping, toneMapped: false,
      }));
      const coneMesh = new THREE.Mesh(mergeGeometries(cones), coneMaterial(clipping));
      coneMesh.renderOrder = 1;
      lampFx.push(poolMesh, coneMesh);
    }
  }

  // ---- decor (Gemini's from A1 on): gato wiring and rebar today; signs, laundry, pixação, Caramelo next
  const decor = buildDecor({ grid: g, coords, quality, rnd, roofCorners, lampHeads, rebar, materials: mats, heightAt });
  group.add(decor.group);
  const view: DecorView = { phase: 'deploy', tod: 'noite', battle: null, owner: 'def' };
  const scars = buildScars({
    grid: g, clipping, avoid: [...decor.layout.quads.map((q) => q.box), ...decor.layout.props.map((p) => p.box)],
  });
  group.add(scars.group);

  // ---- C3 · the Ponto's ground ring: who's on it, readable in the scene itself (1 draw call).
  const pontoRing = buildPontoRing(g, clipping);
  if (pontoRing) group.add(pontoRing.mesh);

  // ---- the asfalto's streetlights and the city below
  {
    const lb = new Builder();
    const pools: THREE.BufferGeometry[] = [];
    const glows: Array<{ p: THREE.Vector3; size: number; flick: number }> = [];
    for (let x = -8; x < W + 8; x += 3) {
      const px = cellX0(x) + 0.5;
      const pz = cellZ0(-2) + 0.5;
      lb.box(px - 0.03, 0, pz - 0.03, px + 0.03, 1.6, pz + 0.03, PAL.metal, PAL.metal, 1);
      glows.push({ p: new THREE.Vector3(px, 1.6, pz), size: 1.1, flick: 0 });
      const pool = new THREE.PlaneGeometry(4, 4);
      pool.rotateX(-Math.PI / 2);
      pool.translate(px, 0.01, pz);
      pools.push(pool);
    }
    group.add(new THREE.Mesh(lb.geometry(), mats.propFree));
    lampFx.push(glowPoints(glows, glowTex, [], mats.lights.uTime));
    lampFx.push(new THREE.Mesh(mergeGeometries(pools), new THREE.MeshBasicMaterial({
      map: glowTex, color: PAL.sodium, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    })));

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
  for (const o of lampFx) group.add(o);

  // ---- pick / highlight tiles, one per standable node
  const tileGeo = new THREE.PlaneGeometry(0.92, 0.92);
  tileGeo.rotateX(-Math.PI / 2);
  const tileMat = new THREE.MeshBasicMaterial({
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, clippingPlanes: clipping, toneMapped: false,
  });
  const tileUniforms = applyTileLook(tileMat);
  const tiles = new THREE.InstancedMesh(tileGeo, tileMat, g.nodes.length);
  {
    const p = new THREE.Vector3();
    const black = new THREE.Color(0, 0, 0);
    g.nodes.forEach((_, i) => {
      coords.node(i, p);
      // Above the roof rims (+0.03) so the zone tiles never z-fight with them.
      tiles.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y + 0.055, p.z));
      tiles.setColorAt(i, black);
    });
    tiles.renderOrder = 2;
    group.add(tiles);
  }

  // ---- barricades (rebuilt per battle)
  const barricadeGroup = new THREE.Group();
  group.add(barricadeGroup);
  const fires: THREE.Sprite[] = [];
  const fireSpots: THREE.Vector3[] = [];
  const disposeBarricades = () => {
    for (const ch of barricadeGroup.children) {
      const m = ch as THREE.Mesh | THREE.Sprite;
      if ((m as THREE.Mesh).geometry && !(ch as THREE.Sprite).isSprite) (m as THREE.Mesh).geometry.dispose();
      if ((m as THREE.InstancedMesh).isInstancedMesh) (m as THREE.InstancedMesh).dispose();
      const mat = m.material;
      if (mat && mat !== mats.tire) {
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat.dispose();
      }
    }
    barricadeGroup.clear();
  };
  const setBarricades = (cells: number[]) => {
    fireSpots.length = 0;
    disposeBarricades();
    fires.length = 0;
    if (!cells.length) return;
    const tire = new THREE.TorusGeometry(0.17, 0.08, 6, 12);
    tire.rotateX(Math.PI / 2);
    const mesh = new THREE.InstancedMesh(tire, mats.tire, cells.length * 5);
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
      fireSpots.push(new THREE.Vector3(cx, base + 0.3, cz));
    }
    mesh.count = k;
    barricadeGroup.add(mesh);
  };

  let lampsOn = true;
  const setLights = (windowsLit: number, on: boolean) => {
    mats.lights.uLit.value = windowsLit;
    lampsOn = on;
    for (const o of lampFx) o.visible = on;
    for (const l of lampLights) l.visible = on;
  };

  let lastT = -1;
  let pontoState: PontoState = 'empty';
  const update = (t: number, calm = false) => {
    const dt = lastT < 0 ? 0 : Math.max(0, Math.min(0.1, t - lastT));
    lastT = t;
    view.calm = calm;
    mats.lights.uTime.value = t;
    tileUniforms.uTime.value = t;
    tileUniforms.uCalm.value = calm ? 1 : 0;
    if (pontoRing) {
      pontoState = view.phase === 'result' ? view.owner : view.battle?.ponto ?? 'def';
      pontoRing.update(t, dt, pontoState, calm);
    }
    if (lampsOn) {
      const f = buzz(t);
      for (const l of lampLights) if (l.userData.flick) l.intensity = 2.2 * f;
    }
    fires.forEach((f, i) => {
      const flick = 0.85 + 0.15 * Math.sin(t * 13 + i * 3) + 0.1 * Math.sin(t * 29 + i);
      f.scale.set(0.8 * flick, 1.15 * flick, 1);
    });
    decor.update(t, view);
    scars.update(t, view);
    updateCap();
  };
  const setView = (v: Partial<DecorView>) => Object.assign(view, v);

  const dispose = () => {
    const geos = new Set<THREE.BufferGeometry>();
    const mset = new Set<THREE.Material>();
    const texs = new Set<THREE.Texture>([mats.surface, glowTex]);
    group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && !(o as THREE.Sprite).isSprite) geos.add(m.geometry);
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
      const mat = m.material;
      if (mat) {
        const list = Array.isArray(mat) ? mat : [mat];
        for (const x of list) {
          mset.add(x);
          const map = (x as THREE.MeshBasicMaterial).map;
          if (map) texs.add(map);
        }
      }
    });
    geos.forEach((geo) => geo.dispose());
    mset.forEach((mat) => mat.dispose());
    texs.forEach((tex) => tex.dispose());
  };

  const timings = { surfaceMs: mats.surfaceMs, bakeMs };
  return {
    group, coords, tiles, clip, maxLevel, materials: mats, decor, timings, setBarricades, lampLights, setLights, setView, update, dispose,
    heightAt, fireSpots: () => fireSpots, scars,
    ponto: {
      get colorHex() { return pontoRing ? pontoRing.color.getHex() : 0; },
      get strength() { return pontoRing ? pontoRing.uniforms.uStrength.value : 0; },
      get state() { return pontoState; },
    },
  };
}

/** Lathe profile (radius, height) of the tank body, bottom to top: ribbed, flaring a little toward the lid. */
const TANK_PROFILE: Array<[number, number]> = [
  [0.29, 0.07], [0.305, 0.09], [0.31, 0.24], [0.326, 0.255], [0.326, 0.285], [0.313, 0.3],
  [0.318, 0.5], [0.334, 0.515], [0.334, 0.545], [0.321, 0.56], [0.327, 0.74], [0.343, 0.755],
  [0.343, 0.785], [0.33, 0.8], [0.338, 0.92], [0.352, 0.925], [0.352, 0.94],
];

export function tankBodyGeometry(): THREE.BufferGeometry {
  const body = new THREE.LatheGeometry(TANK_PROFILE.map(([r, y]) => new THREE.Vector2(r, y)), 18);
  // The overflow pipe, sticking out under the lid.
  const pipe = new THREE.CylinderGeometry(0.022, 0.022, 0.14, 6);
  pipe.rotateZ(Math.PI / 2);
  pipe.translate(0.37, 0.86, 0);
  const geo = mergeGeometries([body, pipe])!;
  body.dispose();
  pipe.dispose();
  return geo;
}

/** The lid (bevelled, slightly domed) and the concrete plinth it all sits on: vertex colours, one draw. */
export function tankLidGeometry(): THREE.BufferGeometry {
  const lid = new THREE.LatheGeometry([
    new THREE.Vector2(0.355, 0.932), new THREE.Vector2(0.372, 0.938), new THREE.Vector2(0.374, 0.955),
    new THREE.Vector2(0.36, 0.968), new THREE.Vector2(0.26, 0.985), new THREE.Vector2(0.1, 0.996), new THREE.Vector2(0.0, 0.998),
  ], 18);
  const plinth = new THREE.CylinderGeometry(0.38, 0.41, 0.07, 18);
  plinth.translate(0, 0.035, 0);
  const paint = (geo: THREE.BufferGeometry, c: THREE.Color) => {
    const n = geo.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  };
  paint(lid, new THREE.Color('#1f4f7c'));
  paint(plinth, PAL.curb.clone().multiplyScalar(0.8));
  const geo = mergeGeometries([lid, plinth])!;
  lid.dispose();
  plinth.dispose();
  return geo;
}

export const PONTO_TINT: Record<PontoState, THREE.Color> = {
  def: new THREE.Color('#5d9be0'),
  atk: new THREE.Color('#e88a44'),
  contested: new THREE.Color('#fff0c0'),
  empty: new THREE.Color('#8f8678'),
};

/**
 * The Ponto's outline as a glowing strip on the ground, fading inward, with a faint fill. Tinted by who's on it;
 * a contested Ponto pulses and its dashes march (both still under "reduzir flashes").
 */
export function buildPontoRing(g: Grid, clipping: THREE.Plane[]): {
  mesh: THREE.Mesh; color: THREE.Color; uniforms: { uStrength: { value: number } };
  update(t: number, dt: number, st: PontoState, calm: boolean): void;
} | null {
  const W = g.w;
  const H = g.h;
  const isP = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && !!g.ponto[y * W + x];
  const pos: number[] = [];
  const edge: number[] = [];
  const run: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[], ea: number, eb: number, ra: number, rb: number) => {
    // a,b on the outer edge (edge weight ea), c,d inner (eb); two triangles wound to face up (+Y).
    for (const [p, e, r] of [[a, ea, ra], [b, ea, rb], [d, eb, ra], [b, ea, rb], [c, eb, rb], [d, eb, ra]] as Array<[number[], number, number]>) {
      pos.push(p[0], p[1], p[2]);
      edge.push(e);
      run.push(r);
    }
  };
  const S = 0.2; // strip width
  let cells = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!isP(x, y)) continue;
      cells++;
      const yy = g.band[y * W + x] + 0.045;
      const x0 = x - W / 2;
      const x1 = x0 + 1;
      const z0 = -(y + 1 - H / 2);
      const z1 = z0 + 1;
      // faint fill
      quad([x0, yy, z1], [x1, yy, z1], [x1, yy, z0], [x0, yy, z0], -1, -1, 0, 0);
      // outline strips where the neighbour isn't Ponto (dy=-1 is the +Z side)
      if (!isP(x, y - 1)) quad([x0, yy, z1], [x1, yy, z1], [x1, yy, z1 - S], [x0, yy, z1 - S], 1, 0, x0, x1);
      if (!isP(x, y + 1)) quad([x1, yy, z0], [x0, yy, z0], [x0, yy, z0 + S], [x1, yy, z0 + S], 1, 0, -x1, -x0);
      if (!isP(x - 1, y)) quad([x0, yy, z0], [x0, yy, z1], [x0 + S, yy, z1], [x0 + S, yy, z0], 1, 0, -z0, -z1);
      if (!isP(x + 1, y)) quad([x1, yy, z1], [x1, yy, z0], [x1 - S, yy, z0], [x1 - S, yy, z1], 1, 0, z1, z0);
    }
  }
  if (!cells) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 1));
  geo.setAttribute('aRun', new THREE.Float32BufferAttribute(run, 1));
  const color = PONTO_TINT.def.clone();
  const uniforms = {
    uColor: { value: color },
    uStrength: { value: 0.6 },
    uTime: { value: 0 },
    uDash: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      #include <common>
      #include <clipping_planes_pars_vertex>
      attribute float aEdge;
      attribute float aRun;
      varying float vEdge;
      varying float vRun;
      void main() {
        vEdge = aEdge;
        vRun = aRun;
        #include <begin_vertex>
        #include <project_vertex>
        #include <clipping_planes_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <clipping_planes_pars_fragment>
      uniform vec3 uColor;
      uniform float uStrength;
      uniform float uTime;
      uniform float uDash;
      varying float vEdge;
      varying float vRun;
      void main() {
        #include <clipping_planes_fragment>
        float a;
        if (vEdge < -0.5) a = 0.07;
        else {
          float e = vEdge * vEdge;
          float dash = mix(1.0, 0.45 + 0.55 * step(0.5, fract(vRun * 2.5 - uTime * 0.9)), uDash);
          a = e * 0.85 * dash;
        }
        gl_FragColor = vec4(uColor * a * uStrength, 1.0);
      }`,
    clipping: true,
    clippingPlanes: clipping,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'ponto-ring';
  mesh.renderOrder = 3;
  const target = new THREE.Color();
  return {
    mesh,
    color,
    uniforms,
    update(t, dt, st, calm) {
      target.copy(PONTO_TINT[st]);
      color.lerp(target, dt > 0 ? 1 - Math.exp(-dt * 5) : 1);
      uniforms.uTime.value = calm ? 0 : t;
      uniforms.uDash.value = st === 'contested' ? 1 : 0;
      const base = st === 'contested' ? 1.05 : st === 'atk' ? 0.9 : st === 'empty' ? 0.45 : 0.65;
      const pulse = calm ? 0 : st === 'contested' ? 0.35 * Math.sin(t * 7) : st === 'atk' ? 0.12 * Math.sin(t * 2.4) : 0;
      uniforms.uStrength.value = base + pulse;
    },
  };
}

/** A faulty sodium lamp: mostly on, with stutters and the odd dropout. Same curve as the glow shader's. */
function buzz(t: number): number {
  const a = Math.sin(t * 23.0) * Math.sin(t * 7.3 + 1.7);
  const drop = Math.sin(t * 0.9) > 0.86 ? 0.15 : 1;
  return Math.max(0.1, Math.min(1, 0.75 + 0.5 * a)) * drop;
}

/** Lamp glows as one Points draw. `flick` marks the faulty lamp. */
function glowPoints(
  glows: Array<{ p: THREE.Vector3; size: number; flick: number }>, tex: THREE.Texture, clipping: THREE.Plane[], uTime: { value: number },
): THREE.Points {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(glows.flatMap((g) => [g.p.x, g.p.y, g.p.z]), 3));
  geo.setAttribute('aSize', new THREE.Float32BufferAttribute(glows.map((g) => g.size), 1));
  geo.setAttribute('aFlick', new THREE.Float32BufferAttribute(glows.map((g) => g.flick), 1));
  const mat = new THREE.PointsMaterial({
    size: 1, map: tex, color: PAL.sodium, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    toneMapped: false, clippingPlanes: clipping,
  });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSize;\nattribute float aFlick;\nvarying float vFlick;')
      // world-size points: undo three's missing 1/tan(fov/2) so a glow is `aSize` units across, like the old sprites
      .replace('gl_PointSize = size;', 'gl_PointSize = size * aSize * projectionMatrix[1][1];')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvFlick = aFlick;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying float vFlick;')
      .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
float bz = clamp(0.75 + 0.5 * sin(uTime * 23.0) * sin(uTime * 7.3 + 1.7), 0.1, 1.0) * (sin(uTime * 0.9) > 0.86 ? 0.15 : 1.0);
diffuseColor.a *= mix(1.0, bz, vFlick);`);
  };
  mat.customProgramCacheKey = () => 'vulgo-glow-v1';
  return new THREE.Points(geo, mat);
}

/** Sodium light falling through the night air: brightest at the lamp, fading to the ground and at the edges. */
function coneMaterial(clipping: THREE.Plane[]): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: PAL.sodium.clone() }, uStrength: { value: 0.16 } },
    vertexShader: /* glsl */ `
      #include <common>
      #include <clipping_planes_pars_vertex>
      varying float vH;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vH = uv.y;
        #include <begin_vertex>
        #include <project_vertex>
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mvPosition.xyz);
        #include <clipping_planes_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <clipping_planes_pars_fragment>
      uniform vec3 uColor;
      uniform float uStrength;
      varying float vH;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        #include <clipping_planes_fragment>
        float facing = abs(dot(normalize(vN), normalize(vV)));
        float a = uStrength * pow(vH, 1.6) * facing * facing;
        gl_FragColor = vec4(uColor * a, 1.0);
      }`,
    clipping: true,
    clippingPlanes: clipping,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

/**
 * C4 · Deploy tiles read as a tactical grid: crisp corner brackets over a soft fill that breathes (steady under
 * "reduzir flashes"). The colour still comes from the per-node instance colour (black = off: additive, invisible).
 */
export function applyTileLook(mat: THREE.MeshBasicMaterial): { uTime: { value: number }; uCalm: { value: number } } {
  const uniforms = { uTime: { value: 0 }, uCalm: { value: 0 } };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uCalm = uniforms.uCalm;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vTileUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvTileUv = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vTileUv;\nuniform float uTime;\nuniform float uCalm;')
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec2 d = abs(vTileUv - 0.5) * 2.0;
        float edge = max(d.x, d.y);
        float band = smoothstep(0.76, 0.82, edge) * (1.0 - smoothstep(0.95, 1.0, edge));
        float bracket = band * step(0.46, min(d.x, d.y));
        float pulse = mix(0.78 + 0.22 * sin(uTime * 3.4), 1.0, uCalm);
        diffuseColor.rgb *= bracket * 1.7 + (1.0 - bracket) * 0.6 * pulse;
      }`);
  };
  mat.customProgramCacheKey = () => 'vulgo-tile';
  return uniforms;
}
