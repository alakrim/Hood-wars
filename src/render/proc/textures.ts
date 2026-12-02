import * as THREE from 'three';
import { hash2, TileNoise } from './noise';

/** Canvas textures generated at boot. No image files ship with the game. */
export function radialTexture(inner: string, outer: string, size = 128): THREE.CanvasTexture {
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

/** Soft white disc for glows, pools and sparks. */
export const GLOW_TEX = () => radialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)');

/**
 * The morro's surface detail, generated at boot: one tileable RGBA texture covering 1 world unit (3 m) per repeat.
 * Each channel is a greyscale detail layer; the vertex colour keeps the hue, the AO and the grime.
 *   R  brick: running bond, tijolos drawn at 2× real size (19 × 38 cm) so the courses still read at game zoom.
 *      Mortar < 0.2, brick faces 0.35..1.
 *   G  reboco: stucco grain with hairline cracks.
 *   B  concrete: grit and stains.
 *   A  large, soft mask: where reboco fell off, rain streaks, dirt.
 */
export function surfaceTexture(size: number, seed = 1): THREE.DataTexture {
  const px = new Uint8Array(size * size * 4);
  const n = new TileNoise(256, seed);
  const bw = size / 8; // 8 bricks across a 3 m tile
  const bh = size / 16; // 16 courses
  const mortar = Math.max(1.2, size / 256);
  const inv = 1 / size;
  for (let y = 0; y < size; y++) {
    const v = y * inv;
    const row = Math.floor(y / bh);
    const off = (row & 1) * bw * 0.5;
    const ly = y - row * bh;
    for (let x = 0; x < size; x++) {
      const u = x * inv;
      const grit = n.value(u * 128, v * 128, 128);
      // brick
      const xs = (x + off) % size;
      const col = Math.floor(xs / bw);
      const lx = xs - col * bw;
      const edge = Math.min(lx, bw - lx, ly, bh - ly);
      const wobble = n.value(u * 64, v * 64, 64) * 1.2;
      let r: number;
      if (edge < mortar + wobble) r = 0.05 + 0.1 * grit;
      else {
        const chip = edge < mortar + wobble + 1.4 && grit > 0.72;
        const shade = 0.5 + 0.45 * hash2(row, col % 8, seed) + 0.12 * (grit - 0.5);
        r = chip ? 0.12 : Math.max(0.36, Math.min(1, shade));
      }
      // reboco: stucco + hairline cracks
      const stucco = n.fbm(u, v, 32, 3);
      const crack = Math.abs(n.fbm(u + 0.31, v + 0.17, 8, 3) - 0.5);
      let g = 0.45 + 0.55 * stucco;
      if (crack < 0.011) g *= 0.45;
      // concrete: grit + stains
      const stain = n.fbm(u + 0.5, v + 0.5, 4, 3);
      const b = Math.max(0, Math.min(1, 0.35 + 0.35 * grit + 0.55 * (stain - 0.25)));
      // mask
      const m = n.fbm(u + 0.73, v + 0.11, 4, 4);
      const a = Math.max(0, Math.min(1, (m - 0.28) * 2.3));
      const k = (y * size + x) * 4;
      px[k] = r * 255;
      px[k + 1] = g * 255;
      px[k + 2] = b * 255;
      px[k + 3] = a * 255;
    }
  }
  const tex = new THREE.DataTexture(px, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}
