import * as THREE from 'three';
import { K, type Grid } from '../sim/grid';
import { MURAL_LINE } from '../content/signs';
import { visRng } from './palette';
import { boxesOverlap, soldierBox, type Box3Spec, type DecorView } from './decor';

/**
 * C3 · The campaign leaves marks on the block you fight in.
 * - Murals: up to 2 vulgos of the ones who fell holding this sector, painted low on a street wall near the Ponto.
 *   Restrained: whitewash, a star, the vulgo, one line. One atlas, one draw call.
 * - The Carregamento ambush: the kombi parked on the asfalto at the foot of the block, blinkers going.
 *   Off the map entirely (so it never reads as cover the sim doesn't have), one draw call.
 * Both stay hidden (0 draws) outside the campaign.
 */

export interface MuralSpot {
  cx: number; cy: number; cz: number;
  nx: number; nz: number;
  width: number; height: number;
  box: Box3Spec;
}

export const MURAL_W = 0.96;
export const MURAL_H = 0.6;
export const MAX_MURALS = 2;

/**
 * Pure: the best street walls for murals, nearest the Ponto first, at least 3 cells apart, clear of every soldier
 * volume and of `avoid` (the decor's signs, tags and props). Faces toward the camera side (+Z, then ±X).
 */
export function computeMuralSpots(g: Grid, avoid: readonly Box3Spec[], max = MAX_MURALS): MuralSpot[] {
  const W = g.w;
  const H = g.h;
  const inb = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;
  const cellX0 = (x: number) => x - W / 2;
  const cellZ0 = (y: number) => -(y + 1 - H / 2);
  const soldiers = g.nodes.map((_n, i) => soldierBox(g, i));
  let px = 0;
  let py = 0;
  let pn = 0;
  for (let c = 0; c < W * H; c++) {
    if (!g.ponto[c]) continue;
    px += c % W;
    py += Math.floor(c / W);
    pn++;
  }
  if (pn) { px /= pn; py /= pn; } else { px = W / 2; py = H / 2; }

  const cands: Array<MuralSpot & { score: number; x: number; y: number }> = [];
  // [dx, dy, nx, nz]: the street is at (x+dx, y+dy); +Z faces the default camera.
  const dirs: Array<[number, number, number, number]> = [[0, -1, 0, 1], [1, 0, 1, 0], [-1, 0, -1, 0]];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const c = y * W + x;
      const k = g.kind[c];
      if (k !== K.BUILDING && k !== K.TANK) continue;
      const roof = g.band[c] + g.floors[c];
      for (const [dx, dy, nx, nz] of dirs) {
        const ax = x + dx;
        const ay = y + dy;
        if (!inb(ax, ay)) continue;
        const ac = ay * W + ax;
        const ak = g.kind[ac];
        if (ak !== K.OPEN && ak !== K.STAIRS) continue;
        if (g.ladder[ac] || g.lamps.includes(ac)) continue;
        const ground = g.solid[ac];
        if (roof - ground < 1.0) continue;
        const cy = ground + 0.28 + MURAL_H / 2;
        const off = 0.519;
        const cx = cellX0(x) + 0.5 + nx * off;
        const cz = cellZ0(y) + 0.5 + nz * off;
        const t = 0.03;
        const hw = MURAL_W / 2;
        const hh = MURAL_H / 2;
        const box: Box3Spec = nx !== 0
          ? { x0: cx - t, y0: cy - hh, z0: cz - hw, x1: cx + t, y1: cy + hh, z1: cz + hw }
          : { x0: cx - hw, y0: cy - hh, z0: cz - t, x1: cx + hw, y1: cy + hh, z1: cz + t };
        if (soldiers.some((s) => boxesOverlap(box, s))) continue;
        // A little slack around what's already on the wall, so the mural never butts into a sign.
        const padded: Box3Spec = { x0: box.x0 - 0.05, y0: box.y0 - 0.05, z0: box.z0 - 0.05, x1: box.x1 + 0.05, y1: box.y1 + 0.05, z1: box.z1 + 0.05 };
        if (avoid.some((a) => boxesOverlap(padded, a))) continue;
        const d = Math.abs(ax - px) + Math.abs(ay - py);
        const score = d + (nz === 1 ? 0 : 1.5);
        cands.push({ cx, cy, cz, nx, nz, width: MURAL_W, height: MURAL_H, box, score, x: ax, y: ay });
      }
    }
  }
  cands.sort((a, b) => a.score - b.score || a.y - b.y || a.x - b.x);
  const out: Array<MuralSpot & { x: number; y: number }> = [];
  for (const c of cands) {
    if (out.length >= max) break;
    if (out.some((o) => Math.abs(o.x - c.x) + Math.abs(o.y - c.y) < 3)) continue;
    out.push(c);
  }
  return out.map(({ cx, cy, cz, nx, nz, width, height, box }) => ({ cx, cy, cz, nx, nz, width, height, box }));
}

/** Pure: where the ambushed kombi is parked. On the asfalto below the block, off every standable cell. */
export function kombiSpot(g: Grid): { x: number; z: number; ry: number } {
  return { x: Math.round(g.w * 0.28) - g.w / 2 + 0.5, z: g.h / 2 + 0.78, ry: 0.06 };
}

// ------------------------------------------------------------------ murals

const SLOT_W = 512;
const SLOT_H = 320;

function muralCanvas(): { tex: THREE.Texture; draw: (vulgos: string[]) => void } {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    tex.needsUpdate = true;
    return { tex, draw: () => {} };
  }
  const canvas = document.createElement('canvas');
  canvas.width = SLOT_W * MAX_MURALS;
  canvas.height = SLOT_H;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const ctx = canvas.getContext('2d')!;
  const draw = (vulgos: string[]) => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    vulgos.forEach((v, i) => paintMural(ctx, i * SLOT_W, v, 7919 + i * 31 + v.length));
    tex.needsUpdate = true;
  };
  return { tex, draw };
}

/**
 * One memorial, painted straight on the wall: a faded sky-blue patch, a gold star, the vulgo, one line, three
 * painted candles. Weathered, quiet, never cute.
 */
function paintMural(ctx: CanvasRenderingContext2D, ox: number, vulgo: string, seed: number): void {
  const rnd = visRng(seed);
  const W = SLOT_W;
  const H = SLOT_H;
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, 0, W, H);
  ctx.clip();
  // The patch: brushed edges, sky fading to whitewash toward the bottom.
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#8fb3c9');
  sky.addColorStop(0.55, '#c9d8dc');
  sky.addColorStop(1, '#e6e1d4');
  ctx.fillStyle = sky;
  ctx.beginPath();
  const n = 36;
  const edge = (top: boolean) => (top ? 10 : H - 10) + (rnd() - 0.5) * 14 * (top ? 1 : 0.6);
  for (let i = 0; i <= n; i++) ctx.lineTo(ox + 10 + (i / n) * (W - 20) + (rnd() - 0.5) * 5, edge(true));
  for (let i = 0; i <= 6; i++) ctx.lineTo(ox + W - 10 + (rnd() - 0.5) * 10, 10 + (i / 6) * (H - 20));
  for (let i = n; i >= 0; i--) ctx.lineTo(ox + 10 + (i / n) * (W - 20) + (rnd() - 0.5) * 5, edge(false));
  for (let i = 6; i >= 0; i--) ctx.lineTo(ox + 10 + (rnd() - 0.5) * 10, 10 + (i / 6) * (H - 20));
  ctx.closePath();
  ctx.fill();
  // The star.
  const cx = ox + W / 2;
  ctx.fillStyle = '#c99a3a';
  ctx.strokeStyle = 'rgba(40,30,20,0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 30 : 12;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    ctx.lineTo(cx + Math.cos(a) * r, 62 + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // The vulgo: dark navy with a painted white outline.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const name = vulgo.toUpperCase();
  let size = 92;
  const font = (px: number) => `800 ${px}px "Barlow Condensed", "Arial Narrow", sans-serif`;
  ctx.font = font(size);
  while (ctx.measureText(name).width > W - 80 && size > 36) ctx.font = font((size -= 4));
  ctx.lineJoin = 'round';
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#f2eee4';
  ctx.strokeText(name, cx, 150);
  ctx.fillStyle = '#18203a';
  ctx.fillText(name, cx, 150);
  ctx.font = '700 30px "Barlow Condensed", "Arial Narrow", sans-serif';
  ctx.fillStyle = '#7a1f1f';
  ctx.fillText(MURAL_LINE, cx, 214);
  // Three painted candles.
  for (const dx of [-46, 0, 46]) {
    const x = cx + dx;
    const h = dx === 0 ? 42 : 32;
    ctx.fillStyle = '#efe9da';
    ctx.fillRect(x - 7, H - 26 - h, 14, h);
    ctx.fillStyle = 'rgba(60,40,20,0.35)';
    ctx.fillRect(x + 3, H - 26 - h, 4, h);
    ctx.fillStyle = '#e8a33a';
    ctx.beginPath();
    ctx.ellipse(x, H - 26 - h - 11, 5, 10, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Weather: grime specks, a couple of rain streaks, the paint flaking at the edges.
  for (let i = 0; i < 170; i++) {
    ctx.fillStyle = `rgba(40,32,24,${(0.05 + rnd() * 0.13).toFixed(2)})`;
    ctx.fillRect(ox + rnd() * W, rnd() * H, 1 + rnd() * 3, 1 + rnd() * 3);
  }
  for (let i = 0; i < 7; i++) {
    const x = ox + 20 + rnd() * (W - 40);
    const g = ctx.createLinearGradient(x, 0, x, H);
    g.addColorStop(0, 'rgba(50,40,30,0.2)');
    g.addColorStop(1, 'rgba(50,40,30,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 2 + rnd() * 2, H * (0.4 + rnd() * 0.5));
  }
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 40; i++) {
    const side = rnd() < 0.5;
    ctx.fillRect(side ? ox + 6 + rnd() * 26 : ox + W - 32 + rnd() * 26, rnd() * H, 3 + rnd() * 8, 2 + rnd() * 6);
  }
  ctx.restore();
}

function muralGeometry(spots: readonly MuralSpot[], n: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < Math.min(n, spots.length); i++) {
    const s = spots[i];
    // Tangent along the wall (right-handed when looking at the wall from the street).
    const tx = s.nz !== 0 ? s.nz : 0;
    const tz = s.nx !== 0 ? -s.nx : 0;
    const hw = s.width / 2;
    const hh = s.height / 2;
    const u0 = i / MAX_MURALS;
    const u1 = (i + 1) / MAX_MURALS;
    const b = pos.length / 3;
    const corners: Array<[number, number, number, number]> = [[-1, -1, u0, 0], [1, -1, u1, 0], [1, 1, u1, 1], [-1, 1, u0, 1]];
    for (const [a, v, uu, vv] of corners) {
      pos.push(s.cx + tx * hw * a, s.cy + hh * v, s.cz + tz * hw * a);
      nor.push(s.nx, 0, s.nz);
      uv.push(uu, vv);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

// ------------------------------------------------------------------ the kombi

/** Boxes with colour and a blinker flag, for one merged mesh. */
class BlinkBuilder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  blink: number[] = [];
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: THREE.Color, blink = 0): void {
    const faces: Array<[number[], number[]]> = [
      [[0, 1, 0], [x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0]],
      [[0, -1, 0], [x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1]],
      [[0, 0, 1], [x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1]],
      [[0, 0, -1], [x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0]],
      [[1, 0, 0], [x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1]],
      [[-1, 0, 0], [x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0]],
    ];
    for (const [n, q] of faces) {
      const shade = n[1] > 0 ? 1 : n[1] < 0 ? 0.5 : 0.85;
      for (const k of [0, 1, 2, 0, 2, 3]) {
        this.pos.push(q[k * 3], q[k * 3 + 1], q[k * 3 + 2]);
        this.nor.push(n[0], n[1], n[2]);
        this.col.push(color.r * shade, color.g * shade, color.b * shade);
        this.blink.push(blink);
      }
    }
  }
  geometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    geo.setAttribute('aBlink', new THREE.Float32BufferAttribute(this.blink, 1));
    return geo;
  }
}

/** A tired kombi, long axis along X, parked; sliding door open on the street side, the load gone. */
function kombiGeometry(): THREE.BufferGeometry {
  const b = new BlinkBuilder();
  const L = 0.72; // half length (≈ 4.3 m)
  const Wd = 0.29; // half width
  const white = new THREE.Color('#d9d2c2');
  const body = new THREE.Color('#6f8a7a');
  const rust = new THREE.Color('#6b4a32');
  const glass = new THREE.Color('#1a2026');
  const tyre = new THREE.Color('#151515');
  const dark = new THREE.Color('#0d0f12');
  const cardboard = new THREE.Color('#8a6a45');
  // Lower body (faded green), upper (dirty white), roof.
  b.box(-L, 0.1, -Wd, L, 0.36, Wd, body);
  b.box(-L + 0.02, 0.36, -Wd + 0.01, L - 0.04, 0.6, Wd - 0.01, white);
  b.box(-L + 0.06, 0.6, -Wd + 0.03, L - 0.08, 0.63, Wd - 0.03, white);
  // Rust along the sills and the wheel arches.
  b.box(-L - 0.003, 0.1, -Wd - 0.003, L + 0.003, 0.14, Wd + 0.003, rust);
  // Windscreen (front = +X), side windows, rear window.
  b.box(L - 0.045, 0.39, -Wd + 0.04, L - 0.035, 0.57, Wd - 0.04, glass);
  for (const z of [-Wd - 0.004, Wd + 0.004]) {
    for (const x0 of [-0.58, -0.3, -0.02, 0.3]) b.box(x0, 0.4, z - 0.006, x0 + 0.22, 0.56, z + 0.006, glass);
  }
  b.box(-L - 0.006, 0.4, -Wd + 0.06, -L + 0.004, 0.55, Wd - 0.06, glass);
  // The sliding door, open: a dark gap on the street side (+Z), the door pushed back over the rear.
  b.box(-0.08, 0.12, Wd - 0.01, 0.3, 0.58, Wd + 0.002, dark);
  b.box(-0.42, 0.12, Wd + 0.01, -0.04, 0.58, Wd + 0.035, white);
  // Bumpers, the VW-ish nose panel.
  b.box(L - 0.02, 0.13, -Wd - 0.01, L + 0.02, 0.18, Wd + 0.01, white);
  b.box(-L - 0.02, 0.13, -Wd - 0.01, -L + 0.02, 0.18, Wd + 0.01, white);
  b.box(L - 0.02, 0.22, -0.12, L + 0.004, 0.34, 0.12, white);
  // Wheels (blocky, tyres), one front tyre flat.
  for (const x of [-0.46, 0.46]) {
    for (const z of [-Wd + 0.02, Wd - 0.06]) {
      const flat = x > 0 && z > 0 ? 0.04 : 0;
      b.box(x - 0.11, 0, z - 0.005, x + 0.11, 0.2 - flat, z + 0.045, tyre);
    }
  }
  // Hazard blinkers: two front, two rear corners.
  for (const x of [L + 0.005, -L - 0.012]) {
    for (const z of [-Wd + 0.02, Wd - 0.07]) b.box(x - 0.007, 0.25, z, x + 0.007, 0.3, z + 0.05, new THREE.Color('#ffb347'), 1);
  }
  // What's left of the load, dumped on the asfalto by the door.
  b.box(0.0, 0, Wd + 0.1, 0.16, 0.1, Wd + 0.24, cardboard);
  b.box(0.18, 0, Wd + 0.06, 0.3, 0.07, Wd + 0.18, cardboard.clone().multiplyScalar(0.85));
  return b.geometry();
}

function kombiMaterial(clipping: THREE.Plane[], uBlink: { value: number }): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, clippingPlanes: clipping });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uBlink = uBlink;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aBlink;\nvarying float vBlink;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBlink = aBlink;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uBlink;\nvarying float vBlink;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.55, 0.12) * vBlink * uBlink * 3.0;');
  };
  mat.customProgramCacheKey = () => 'vulgo-kombi-v1';
  return mat;
}

// ------------------------------------------------------------------ public

export interface ScarsCtx {
  grid: Grid;
  clipping: THREE.Plane[];
  /** Boxes already taken on the walls (signs, tags, props). */
  avoid: readonly Box3Spec[];
}

export interface Scars {
  group: THREE.Group;
  update(t: number, view: DecorView): void;
  readonly state: {
    /** Vulgos on the walls right now (newest last). */
    readonly murals: readonly string[];
    readonly spots: readonly MuralSpot[];
    readonly kombiVisible: boolean;
    /** 0..1 blinker emission this frame. */
    readonly blink: number;
    readonly drawCalls: number;
  };
}

export function buildScars(ctx: ScarsCtx): Scars {
  const group = new THREE.Group();
  group.name = 'scars';
  const spots = computeMuralSpots(ctx.grid, ctx.avoid);
  const canvas = muralCanvas();
  const muralMat = new THREE.MeshLambertMaterial({
    map: canvas.tex, transparent: true, alphaTest: 0.05, depthWrite: false, clippingPlanes: ctx.clipping,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const mural = new THREE.Mesh(new THREE.BufferGeometry(), muralMat);
  mural.name = 'scars-murals';
  mural.visible = false;
  mural.renderOrder = 1;
  group.add(mural);

  const uBlink = { value: 0 };
  const kombi = new THREE.Mesh(kombiGeometry(), kombiMaterial(ctx.clipping, uBlink));
  kombi.name = 'scars-kombi';
  const ks = kombiSpot(ctx.grid);
  kombi.position.set(ks.x, 0, ks.z);
  kombi.rotation.y = ks.ry;
  kombi.visible = false;
  group.add(kombi);

  let shown: string[] = [];
  let key = '';
  const update = (t: number, view: DecorView): void => {
    const want = [...new Set(view.muralVulgos ?? [])].slice(-Math.min(MAX_MURALS, spots.length));
    const k = want.join('\u0001');
    if (k !== key) {
      key = k;
      shown = want;
      mural.geometry.dispose();
      mural.geometry = muralGeometry(spots, want.length);
      mural.visible = want.length > 0;
      if (want.length) canvas.draw(want);
    }
    kombi.visible = !!view.convoyAmbush;
    if (kombi.visible) {
      // Hazards: a steady 1.4 Hz on/off; under "reduzir flashes" they just glow.
      uBlink.value = view.calm ? 0.45 : (t * 1.4) % 1 < 0.5 ? 1 : 0.06;
    }
  };

  return {
    group,
    update,
    state: {
      get murals() { return shown; },
      spots,
      get kombiVisible() { return kombi.visible; },
      get blink() { return uBlink.value; },
      get drawCalls() { return group.children.filter((c) => c.visible).length; },
    },
  };
}
