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
 * One memorial, painted straight on the wall: weathered twilight-sky whitewash, subtle masonry bleed,
 * crisp double-line stencil tribute framing, a gold star flanked by horizontal rules, the vulgo,
 * `SAUDADE ETERNA`, and quiet painted vigil candles with soft warm halos. Restrained, dignified, never cute.
 */
function paintMural(ctx: CanvasRenderingContext2D, ox: number, vulgo: string, seed: number): void {
  const rnd = visRng(seed);
  const W = SLOT_W;
  const H = SLOT_H;
  const cx = ox + W / 2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, 0, W, H);
  ctx.clip();

  // Hand-brushed plaster patch: muted slate-blue sky fading softly to warm lime whitewash at the base.
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#6f92ab');
  sky.addColorStop(0.42, '#a9c1ce');
  sky.addColorStop(0.78, '#dcd6c8');
  sky.addColorStop(1, '#e6dfd0');
  ctx.fillStyle = sky;
  ctx.beginPath();
  const n = 38;
  const edge = (top: boolean) => (top ? 8 : H - 8) + (rnd() - 0.5) * 11 * (top ? 1 : 0.65);
  for (let i = 0; i <= n; i++) ctx.lineTo(ox + 8 + (i / n) * (W - 16) + (rnd() - 0.5) * 4, edge(true));
  for (let i = 0; i <= 7; i++) ctx.lineTo(ox + W - 8 + (rnd() - 0.5) * 8, 8 + (i / 7) * (H - 16));
  for (let i = n; i >= 0; i--) ctx.lineTo(ox + 8 + (i / n) * (W - 16) + (rnd() - 0.5) * 4, edge(false));
  for (let i = 7; i >= 0; i--) ctx.lineTo(ox + 8 + (rnd() - 0.5) * 8, 8 + (i / 7) * (H - 16));
  ctx.closePath();
  ctx.fill();

  // Faint brick-course mortar bleed so the mural sits organically on hillside masonry.
  ctx.fillStyle = 'rgba(42,34,26,0.045)';
  for (let row = 0; row < 12; row++) {
    const ry = row * 28 + 6;
    ctx.fillRect(ox + 10, ry, W - 20, 2);
    const stag = (row % 2) * 32;
    for (let bx = stag; bx < W; bx += 64) {
      ctx.fillRect(ox + bx, ry, 2, 28);
    }
  }

  // Soft faint radial light behind the tribute star (low contrast, respectful).
  const halo = ctx.createRadialGradient(cx, 66, 8, cx, 66, 130);
  halo.addColorStop(0, 'rgba(255,248,230,0.34)');
  halo.addColorStop(1, 'rgba(255,248,230,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(ox + 20, 14, W - 40, 180);

  // Crisp double-bordered stencil tribute frame with notched corner ticks.
  ctx.strokeStyle = 'rgba(24,33,56,0.78)';
  ctx.lineWidth = 4;
  ctx.strokeRect(ox + 20, 18, W - 40, H - 36);
  ctx.strokeStyle = 'rgba(182,138,54,0.82)';
  ctx.lineWidth = 1.8;
  ctx.strokeRect(ox + 27, 25, W - 54, H - 50);
  ctx.fillStyle = 'rgba(24,33,56,0.78)';
  for (const [kx, ky] of [[20, 18], [W - 20, 18], [20, H - 18], [W - 20, H - 18]]) {
    ctx.fillRect(ox + kx - 5, ky - 5, 10, 10);
  }

  // Horizontal stencil divider rules flanking the five-point gold star.
  ctx.strokeStyle = 'rgba(24,33,56,0.55)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(ox + 58, 66); ctx.lineTo(cx - 46, 66);
  ctx.moveTo(cx + 46, 66); ctx.lineTo(ox + W - 58, 66);
  ctx.stroke();
  ctx.fillStyle = '#c49334';
  for (const dx of [-54, 54]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx, 61); ctx.lineTo(cx + dx + 5, 66); ctx.lineTo(cx + dx, 71); ctx.lineTo(cx + dx - 5, 66);
    ctx.closePath();
    ctx.fill();
  }

  // Stenciled gold tribute star with inner highlight & bridge strokes.
  ctx.fillStyle = '#c99838';
  ctx.strokeStyle = 'rgba(28,24,18,0.68)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 28 : 11.5;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    ctx.lineTo(cx + Math.cos(a) * r, 66 + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,244,205,0.45)';
  ctx.beginPath();
  ctx.arc(cx, 66, 5.5, 0, Math.PI * 2);
  ctx.fill();

  // The vulgo: crisp dark navy stencil typography with soft shadow & cream painted outline.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const name = vulgo.toUpperCase();
  let size = 90;
  const font = (px: number) => `800 ${px}px "Barlow Condensed", "Arial Narrow", sans-serif`;
  ctx.font = font(size);
  while (ctx.measureText(name).width > W - 96 && size > 36) ctx.font = font((size -= 4));
  ctx.lineJoin = 'round';
  ctx.fillStyle = 'rgba(18,22,32,0.22)';
  ctx.fillText(name, cx + 4, 152);
  ctx.lineWidth = 9;
  ctx.strokeStyle = '#f3efe5';
  ctx.strokeText(name, cx, 148);
  ctx.fillStyle = '#172038';
  ctx.fillText(name, cx, 148);

  // Quiet Portuguese epitaph banner line + flanking diamonds.
  ctx.font = '700 26px "Barlow Condensed", "Arial Narrow", sans-serif';
  const lineW = ctx.measureText(MURAL_LINE).width;
  ctx.fillStyle = '#7b2220';
  ctx.fillText(MURAL_LINE, cx, 206);
  ctx.fillStyle = 'rgba(123,34,32,0.7)';
  for (const s of [-1, 1]) {
    const dx = cx + s * (lineW * 0.5 + 16);
    ctx.beginPath();
    ctx.moveTo(dx, 202); ctx.lineTo(dx + 4, 206); ctx.lineTo(dx, 210); ctx.lineTo(dx - 4, 206);
    ctx.closePath();
    ctx.fill();
  }

  // Subtle painted sill + three quiet vigil candles with layered amber/cream flames & warm aura.
  ctx.fillStyle = 'rgba(32,28,24,0.22)';
  ctx.fillRect(cx - 88, H - 35, 176, 4);
  for (const dx of [-48, 0, 48]) {
    const x = cx + dx;
    const ch = dx === 0 ? 38 : 28;
    const topY = H - 35 - ch;
    const glow = ctx.createRadialGradient(x, topY - 10, 2, x, topY - 10, 22);
    glow.addColorStop(0, 'rgba(248,186,78,0.42)');
    glow.addColorStop(1, 'rgba(248,186,78,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, topY - 10, 22, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f1ebdc';
    ctx.fillRect(x - 7, topY, 14, ch);
    ctx.fillStyle = 'rgba(60,44,28,0.28)';
    ctx.fillRect(x + 2.5, topY, 4.5, ch);
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.fillRect(x - 5.5, topY, 2.5, ch * 0.7);
    ctx.fillStyle = '#241c14';
    ctx.fillRect(x - 0.8, topY - 4, 1.6, 4);
    ctx.fillStyle = '#e4922e';
    ctx.beginPath();
    ctx.ellipse(x, topY - 10, 4.6, 8.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff2be';
    ctx.beginPath();
    ctx.ellipse(x, topY - 8.5, 2.1, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Authentic weathering: grime specks, subtle vertical rain streaks, chipped plaster edges.
  for (let i = 0; i < 180; i++) {
    ctx.fillStyle = `rgba(38,30,22,${(0.04 + rnd() * 0.12).toFixed(2)})`;
    ctx.fillRect(ox + rnd() * W, rnd() * H, 1 + rnd() * 3, 1 + rnd() * 3);
  }
  for (let i = 0; i < 8; i++) {
    const x = ox + 18 + rnd() * (W - 36);
    const g = ctx.createLinearGradient(x, 0, x, H);
    g.addColorStop(0, 'rgba(46,36,26,0.2)');
    g.addColorStop(1, 'rgba(46,36,26,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 1.8 + rnd() * 2.4, H * (0.35 + rnd() * 0.52));
  }
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 42; i++) {
    const side = rnd() < 0.5;
    ctx.fillRect(side ? ox + 5 + rnd() * 22 : ox + W - 27 + rnd() * 22, rnd() * H, 3 + rnd() * 7, 2 + rnd() * 5);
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

/** Boxes & tapered wheels with colour and a blinker flag, for one merged mesh. */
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
      const shade = n[1] > 0 ? 1 : n[1] < 0 ? 0.5 : 0.86;
      for (const k of [0, 1, 2, 0, 2, 3]) {
        this.pos.push(q[k * 3], q[k * 3 + 1], q[k * 3 + 2]);
        this.nor.push(n[0], n[1], n[2]);
        this.col.push(color.r * shade, color.g * shade, color.b * shade);
        this.blink.push(blink);
      }
    }
  }
  /** 8-sided cylindrical wheel along Z axis for authentic rounded tyres & hubcaps. */
  wheel(cx: number, cy: number, z0: number, z1: number, rx: number, ry: number, color: THREE.Color): void {
    const seg = 8;
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2 + Math.PI / seg;
      pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
    }
    const push = (x: number, y: number, z: number, nx: number, ny: number, nz: number, shade: number) => {
      this.pos.push(x, y, z);
      this.nor.push(nx, ny, nz);
      this.col.push(color.r * shade, color.g * shade, color.b * shade);
      this.blink.push(0);
    };
    for (let i = 0; i < seg; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[(i + 1) % seg];
      // Outer tread
      const mx = (ax + bx) * 0.5 - cx, my = (ay + by) * 0.5 - cy;
      const ml = Math.hypot(mx, my) || 1;
      const nx = mx / ml, ny = my / ml;
      const sh = 0.65 + 0.3 * Math.max(0, ny);
      push(ax, ay, z1, nx, ny, 0, sh); push(bx, by, z1, nx, ny, 0, sh); push(bx, by, z0, nx, ny, 0, sh);
      push(ax, ay, z1, nx, ny, 0, sh); push(bx, by, z0, nx, ny, 0, sh); push(ax, ay, z0, nx, ny, 0, sh);
      // Side caps (+Z, -Z)
      push(cx, cy, z1, 0, 0, 1, 0.88); push(ax, ay, z1, 0, 0, 1, 0.88); push(bx, by, z1, 0, 0, 1, 0.88);
      push(cx, cy, z0, 0, 0, -1, 0.75); push(bx, by, z0, 0, 0, -1, 0.75); push(ax, ay, z0, 0, 0, -1, 0.75);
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

/**
 * Tired two-tone split-window Brazilian Kombi, long axis along X (front = +X), parked on the asfalto;
 * steel roof rack, tinted split windshield, subtle rust trim, open street-side door, hazard blinkers going.
 */
function kombiGeometry(): THREE.BufferGeometry {
  const b = new BlinkBuilder();
  const L = 0.72; // half length (≈ 4.3 m)
  const Wd = 0.29; // half width
  const cream = new THREE.Color('#dbd3c1');
  const creamShade = new THREE.Color('#c2baa8');
  const body = new THREE.Color('#5f7d6e');
  const rust = new THREE.Color('#6f472d');
  const rustHi = new THREE.Color('#825437');
  const glass = new THREE.Color('#1d2c36');
  const glassGlint = new THREE.Color('#354f5e');
  const tyre = new THREE.Color('#141517');
  const chrome = new THREE.Color('#a6acb3');
  const rackWood = new THREE.Color('#7a5b3b');
  const dark = new THREE.Color('#0c0e11');
  const lamp = new THREE.Color('#d9d4c2');
  const tail = new THREE.Color('#8c221b');
  const amber = new THREE.Color('#ffb347');
  const cardboard = new THREE.Color('#8d6c46');
  const tarp = new THREE.Color('#3b556e');

  // Lower body (sun-bleached coastal green), upper greenhouse (weathered cream), stepped domed roof crown.
  b.box(-L, 0.11, -Wd, L, 0.36, Wd, body);
  b.box(-L + 0.015, 0.36, -Wd + 0.008, L - 0.025, 0.59, Wd - 0.008, cream);
  // Dripping rain-gutter belt molding
  b.box(-L + 0.006, 0.584, -Wd - 0.004, L - 0.012, 0.602, Wd + 0.004, rust);
  // Rounded stepped roof cap
  b.box(-L + 0.045, 0.60, -Wd + 0.024, L - 0.05, 0.634, Wd - 0.024, cream);
  b.box(-L + 0.09, 0.634, -Wd + 0.058, L - 0.10, 0.652, Wd - 0.058, creamShade);
  // Subtle chrome-grey beltline trim separating lower teal from cream upper
  b.box(-L - 0.003, 0.348, -Wd - 0.004, L + 0.004, 0.365, Wd + 0.004, chrome);

  // Authentic rust along rocker sills, rear quarter, and front brow
  b.box(-L - 0.004, 0.105, -Wd - 0.004, L + 0.004, 0.145, Wd + 0.004, rust);
  b.box(-L - 0.005, 0.145, Wd - 0.002, -0.52, 0.185, Wd + 0.005, rustHi);
  b.box(0.32, 0.145, -Wd - 0.005, 0.54, 0.175, -Wd + 0.002, rustHi);

  // Iconic split-window tinted front windshield (+X) with painted center divider bar & brow visor
  for (const [z0, z1] of [[-Wd + 0.036, -0.014], [0.014, Wd - 0.036]] as const) {
    b.box(L - 0.032, 0.398, z0, L - 0.018, 0.562, z1, glass);
    // Subtle diagonal-feel upper sky reflection tint band
    b.box(L - 0.020, 0.515, z0 + 0.012, L - 0.015, 0.554, z1 - 0.024, glassGlint);
  }
  b.box(L - 0.030, 0.392, -0.014, L - 0.016, 0.57, 0.014, cream); // center split pillar
  b.box(L - 0.025, 0.578, -Wd + 0.02, L + 0.032, 0.594, Wd - 0.02, creamShade); // steel sun visor brow

  // Classic two-tone stepped V-nose panel + blank circular emblem ring (zero real-world trademarks)
  b.box(L - 0.012, 0.27, -0.22, L + 0.006, 0.352, 0.22, cream);
  b.box(L - 0.012, 0.215, -0.14, L + 0.006, 0.272, 0.14, cream);
  b.box(L - 0.008, 0.175, -0.06, L + 0.006, 0.218, 0.06, cream);
  b.box(L + 0.004, 0.275, -0.042, L + 0.013, 0.342, 0.042, chrome);
  b.box(L + 0.008, 0.288, -0.028, L + 0.015, 0.329, 0.028, body);
  // Front air-intake brow grille right above windshield? Classic mid-panel nose grille slit
  b.box(L - 0.026, 0.564, -0.14, L - 0.016, 0.578, 0.14, dark);

  // Twin round headlights & front/rear license plate bars
  for (const hz of [-0.19, 0.19]) {
    b.box(L - 0.004, 0.20, hz - 0.044, L + 0.012, 0.282, hz + 0.044, chrome);
    b.box(L + 0.006, 0.21, hz - 0.034, L + 0.016, 0.272, hz + 0.034, lamp);
  }
  b.box(L + 0.016, 0.125, -0.072, L + 0.024, 0.165, 0.072, chrome);
  b.box(-L - 0.024, 0.195, -0.068, -L - 0.014, 0.235, 0.068, chrome);

  // Side windows (4 bay panes per flank with subtle specular bar) + rear window + rear engine intake louvres
  for (const z of [-Wd - 0.002, Wd + 0.002]) {
    for (const x0 of [-0.57, -0.29, -0.01, 0.30]) {
      b.box(x0, 0.402, z - 0.008, x0 + 0.22, 0.558, z + 0.008, glass);
      b.box(x0 + 0.015, 0.525, z - 0.010, x0 + 0.16, 0.550, z + 0.010, glassGlint);
    }
    // Engine cooling louvre slats on rear flank
    for (let li = 0; li < 4; li++) {
      const ly = 0.21 + li * 0.024;
      b.box(-0.66, ly, z - 0.008, -0.51, ly + 0.011, z + 0.008, dark);
    }
  }
  b.box(-L - 0.004, 0.408, -Wd + 0.065, -L + 0.008, 0.548, Wd - 0.065, glass);
  // Subtle wing mirrors
  for (const s of [-1, 1]) {
    const mz = s * (Wd + 0.036);
    b.box(0.47, 0.40, s * Wd, 0.49, 0.415, mz, chrome);
    b.box(0.46, 0.41, mz - 0.016, 0.49, 0.465, mz + 0.016, dark);
  }

  // Open street-side cargo door (+Z): dark recessed cabin interior with empty wooden floor + door slid back
  b.box(-0.08, 0.13, Wd - 0.04, 0.29, 0.575, Wd + 0.012, dark);
  b.box(-0.07, 0.13, Wd - 0.04, 0.28, 0.155, Wd + 0.004, rackWood);
  b.box(-0.44, 0.125, Wd + 0.014, -0.05, 0.578, Wd + 0.036, body);
  b.box(-0.44, 0.36, Wd + 0.014, -0.05, 0.578, Wd + 0.038, cream);
  b.box(-0.39, 0.405, Wd + 0.024, -0.10, 0.552, Wd + 0.042, glass);

  // Tubular steel roof rack (bagageiro) with 6 wooden slats, perimeter rail, 6 gutter legs & rolled tarp bundle
  const ry = 0.688;
  const rx0 = -0.54, rx1 = 0.38, rz0 = -Wd + 0.05, rz1 = Wd - 0.05;
  for (const px of [rx0 + 0.04, -0.08, rx1 - 0.04]) {
    for (const pz of [rz0, rz1]) {
      b.box(px - 0.01, 0.60, pz - 0.01, px + 0.01, ry + 0.022, pz + 0.01, chrome);
    }
  }
  b.box(rx0, ry + 0.016, rz0 - 0.008, rx1, ry + 0.030, rz0 + 0.008, chrome);
  b.box(rx0, ry + 0.016, rz1 - 0.008, rx1, ry + 0.030, rz1 + 0.008, chrome);
  b.box(rx0 - 0.008, ry + 0.016, rz0, rx0 + 0.008, ry + 0.030, rz1, chrome);
  b.box(rx1 - 0.008, ry + 0.016, rz0, rx1 + 0.008, ry + 0.030, rz1, chrome);
  for (let si = 0; si < 6; si++) {
    const sx = rx0 + 0.06 + (si / 5) * (rx1 - rx0 - 0.12);
    b.box(sx - 0.022, ry - 0.008, rz0 + 0.008, sx + 0.022, ry + 0.006, rz1 - 0.008, rackWood);
  }
  // Strapped folded blue tarp roll sitting on the rear of the bagageiro
  b.box(-0.46, ry + 0.006, -0.15, -0.14, ry + 0.072, 0.08, tarp);
  b.box(-0.40, ry + 0.004, -0.156, -0.38, ry + 0.076, 0.086, dark);
  b.box(-0.22, ry + 0.004, -0.156, -0.20, ry + 0.076, 0.086, dark);

  // Wrapped front & rear steel bumpers with dark rubber end caps
  for (const bx of [L - 0.01, -L - 0.022]) {
    b.box(bx, 0.118, -Wd - 0.018, bx + 0.032, 0.174, Wd + 0.018, creamShade);
    b.box(bx - 0.002, 0.126, -Wd - 0.022, bx + 0.034, 0.166, -Wd + 0.015, dark);
    b.box(bx - 0.002, 0.126, Wd - 0.015, bx + 0.034, 0.166, Wd + 0.022, dark);
  }

  // Recessed wheel arches + 8-sided rounded tyres + classic painted/chrome hubcaps (front-right tyre flat)
  for (const x of [-0.45, 0.45]) {
    for (const s of [-1, 1]) {
      const flat = x > 0 && s > 0;
      const ryW = flat ? 0.076 : 0.105;
      const wz0 = s > 0 ? Wd - 0.056 : -Wd - 0.004;
      const wz1 = s > 0 ? Wd + 0.004 : -Wd + 0.056;
      b.box(x - 0.128, 0.095, wz0 - 0.004, x + 0.128, 0.228, wz1 + 0.004, dark);
      b.wheel(x, ryW, wz0, wz1, 0.108, ryW, tyre);
      const hz0 = s > 0 ? wz1 - 0.002 : wz0 - 0.010;
      const hz1 = s > 0 ? wz1 + 0.010 : wz0 + 0.002;
      b.wheel(x, ryW, hz0, hz1, 0.054, ryW * 0.54, chrome);
    }
  }

  // Rear red tail lamp lenses + glowing amber hazard blinkers (2 front high-mount bullets, 2 rear corners)
  for (const z of [-Wd + 0.025, Wd - 0.068]) {
    b.box(-L - 0.012, 0.20, z, -L + 0.002, 0.246, z + 0.042, tail);
    b.box(-L - 0.014, 0.248, z, -L + 0.002, 0.296, z + 0.044, amber, 1);
    b.box(L + 0.002, 0.305, z, L + 0.018, 0.348, z + 0.044, amber, 1);
  }

  // What's left of the load, dumped on the asfalto beside the open cargo door (within safe offset).
  b.box(0.0, 0, Wd + 0.09, 0.16, 0.105, Wd + 0.23, cardboard);
  b.box(0.01, 0.102, Wd + 0.10, 0.15, 0.112, Wd + 0.22, dark); // opened box top flaps
  b.box(0.18, 0, Wd + 0.06, 0.30, 0.072, Wd + 0.18, cardboard.clone().multiplyScalar(0.84));
  b.box(-0.14, 0, Wd + 0.11, -0.04, 0.052, Wd + 0.20, cardboard.clone().multiplyScalar(0.76));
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
