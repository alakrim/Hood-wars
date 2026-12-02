import * as THREE from 'three';
import { GLOW_TEX } from './world';
import { radialTexture } from './proc/textures';

interface Tracer { a: THREE.Vector3; b: THREE.Vector3; age: number; life: number; color: THREE.Color }
interface Particle { p: THREE.Vector3; v: THREE.Vector3; age: number; life: number; color: THREE.Color; drag: number; g: number }
interface Rocket { p: THREE.Vector3; v: THREE.Vector3; age: number; boom: number; color: THREE.Color; big: boolean }
/** Smoke, dust and debris: normal-blended, sized in world units, landing on whatever is solid below. */
interface Puff {
  p: THREE.Vector3; v: THREE.Vector3; age: number; life: number;
  size0: number; size1: number; r: number; g: number; b: number; a: number;
  drag: number; grav: number; rise: number;
  /** Debris (brass, chips) lands and rests; smoke doesn't. */
  solid: boolean;
  /** Fire smoke: lit warm by the flames at the base, black as it climbs. */
  firelit?: boolean;
}

const MAX_TRACERS = 220;
const MAX_PARTICLES = 1600;
const MAX_PUFFS = 900;
const BRASS = new THREE.Color('#b08a3e');
const CHIPS = [new THREE.Color('#6d6a63'), new THREE.Color('#7b4a34'), new THREE.Color('#57544e')];
const DUST = new THREE.Color('#8f8676');
const CLOTH = new THREE.Color('#6f6c66');
const SMOKE = new THREE.Color('#0d0c0b');
const FIRELIT = new THREE.Color('#5a3018');
const MUZZLE_SMOKE = new THREE.Color('#8b8780');

/**
 * Gunfire and fireworks. 4 draw calls + one reusable flash light: tracers, glowing sparks (flashes, embers,
 * rojões), and smoke/dust/debris (muzzle smoke, impact dust, concrete chips, brass, the tyre barricades' black
 * smoke). No blood: a hit on a person is a puff of dust off their clothes (design bible §1.1).
 */
export class Fx {
  readonly group = new THREE.Group();
  private tracers: Tracer[] = [];
  private particles: Particle[] = [];
  private rockets: Rocket[] = [];
  private tPos = new Float32Array(MAX_TRACERS * 6);
  private tCol = new Float32Array(MAX_TRACERS * 6);
  private tGeo = new THREE.BufferGeometry();
  private pPos = new Float32Array(MAX_PARTICLES * 3);
  private pCol = new Float32Array(MAX_PARTICLES * 3);
  private pGeo = new THREE.BufferGeometry();
  private puffs: Puff[] = [];
  private sPos = new Float32Array(MAX_PUFFS * 3);
  private sCol = new Float32Array(MAX_PUFFS * 4);
  private sSize = new Float32Array(MAX_PUFFS);
  private sGeo = new THREE.BufferGeometry();
  private smokeSpots: THREE.Vector3[] = [];
  private emitAcc = 0;
  /** Top of the solid at world (x, z): where impacts land and debris rests. Set by the stage (world.heightAt). */
  ground: (x: number, z: number) => number = () => -50;
  private light = new THREE.PointLight('#ffffff', 0, 14, 1.5);
  private lightLife = 0;
  /** 0..1: photosensitivity setting dims flashes and bursts. */
  intensity = 1;

  constructor() {
    this.tGeo.setAttribute('position', new THREE.BufferAttribute(this.tPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.tGeo.setAttribute('color', new THREE.BufferAttribute(this.tCol, 3).setUsage(THREE.DynamicDrawUsage));
    const lines = new THREE.LineSegments(this.tGeo, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    lines.frustumCulled = false;
    this.group.add(lines);

    this.pGeo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.pGeo.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3).setUsage(THREE.DynamicDrawUsage));
    const pts = new THREE.Points(this.pGeo, new THREE.PointsMaterial({
      size: 0.16, map: GLOW_TEX(), vertexColors: true, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    }));
    pts.frustumCulled = false;
    this.group.add(pts);

    this.sGeo.setAttribute('position', new THREE.BufferAttribute(this.sPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.sGeo.setAttribute('color', new THREE.BufferAttribute(this.sCol, 4).setUsage(THREE.DynamicDrawUsage));
    this.sGeo.setAttribute('aSize', new THREE.BufferAttribute(this.sSize, 1).setUsage(THREE.DynamicDrawUsage));
    const smokeMat = new THREE.PointsMaterial({
      size: 1, map: radialTexture('rgba(255,255,255,0.95)', 'rgba(255,255,255,0)', 64), vertexColors: true,
      transparent: true, depthWrite: false,
    });
    smokeMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aSize;')
        // world-sized points (see world.ts glowPoints)
        .replace('gl_PointSize = size;', 'gl_PointSize = size * aSize * projectionMatrix[1][1];');
    };
    smokeMat.customProgramCacheKey = () => 'vulgo-smoke-v1';
    const smoke = new THREE.Points(this.sGeo, smokeMat);
    smoke.frustumCulled = false;
    smoke.renderOrder = 2;
    this.group.add(smoke);
    this.group.add(this.light);
  }

  /** The barricade fires: they smoke and spit embers for as long as the battle lasts. */
  setSmoke(spots: THREE.Vector3[]): void {
    this.smokeSpots = spots.map((p) => p.clone());
  }

  private puff(p: THREE.Vector3, v: THREE.Vector3, life: number, size0: number, size1: number, c: THREE.Color, a: number, o: Partial<Puff> = {}): void {
    if (this.puffs.length >= MAX_PUFFS) this.puffs.shift();
    this.puffs.push({ p: p.clone(), v, age: 0, life, size0, size1, r: c.r, g: c.g, b: c.b, a, drag: 1.5, grav: 0, rise: 0, solid: false, ...o });
  }

  /** Where a missed round meets the morro: march the line over the heightfield; null if it flies off. */
  private impact(from: THREE.Vector3, dir: THREE.Vector3, maxLen: number): THREE.Vector3 | null {
    const p = new THREE.Vector3();
    for (let d = 0.25; d <= maxLen; d += 0.12) {
      p.copy(from).addScaledVector(dir, d);
      if (p.y <= this.ground(p.x, p.z)) return p.addScaledVector(dir, -0.06);
    }
    return null;
  }

  shot(from: THREE.Vector3, to: THREE.Vector3, hit: boolean, color: THREE.Color, heavy: boolean): void {
    if (this.tracers.length >= MAX_TRACERS) this.tracers.shift();
    const dir = to.clone().sub(from);
    const len = dir.length() || 1;
    dir.multiplyScalar(1 / len);
    let end: THREE.Vector3;
    let wall: THREE.Vector3 | null = null;
    if (hit) end = to.clone();
    else {
      // a miss: scatter around the target, carry on past it, and stop at the first wall or laje in the way
      const aim = to.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.7, (Math.random() - 0.3) * 0.5, (Math.random() - 0.5) * 0.7));
      dir.copy(aim).sub(from).normalize();
      wall = this.impact(from, dir, len * 1.8);
      end = wall ?? from.clone().addScaledVector(dir, len * 1.3);
    }
    this.tracers.push({ a: from.clone(), b: end, age: 0, life: heavy ? 0.1 : 0.07, color });
    // muzzle flash (dimmed by the reduce-flashes setting) and a little smoke
    const flash = new THREE.Color('#ffd27a').multiplyScalar(this.intensity);
    for (let i = 0; i < (heavy ? 3 : 2); i++) this.spark(from, new THREE.Vector3(), 0.06, flash, 0, 0);
    this.puff(from, new THREE.Vector3(dir.x * 0.4, 0.15, dir.z * 0.4), 0.9, 0.06, heavy ? 0.42 : 0.28, MUZZLE_SMOKE, 0.28, { rise: 0.25 });
    // brass, out to the right, bouncing on whatever is underfoot
    const right = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    this.puff(from.clone().addScaledVector(dir, -0.12), right.multiplyScalar(0.7 + Math.random() * 0.4).add(new THREE.Vector3(0, 1.1, 0)),
      2.2, 0.022, 0.022, BRASS, 1, { solid: true, grav: 7, drag: 0.3 });
    if (hit) {
      // a hit on a person: dust off their clothes. Nothing more.
      for (let i = 0; i < 2; i++) this.puff(end, new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.2, (Math.random() - 0.5) * 0.4), 0.7, 0.05, 0.22, CLOTH, 0.35);
    } else if (wall) {
      // the wall answers: chips of reboco and tijolo, and a puff of dust
      const back = dir.clone().multiplyScalar(-1);
      for (let i = 0; i < 4; i++) {
        const v = back.clone().multiplyScalar(0.6 + Math.random()).add(new THREE.Vector3((Math.random() - 0.5) * 1.2, 0.6 + Math.random() * 0.9, (Math.random() - 0.5) * 1.2));
        this.puff(wall, v, 0.9, 0.018, 0.018, CHIPS[i % CHIPS.length], 1, { solid: true, grav: 9, drag: 0.4 });
      }
      for (let i = 0; i < 3; i++) {
        const v = back.clone().multiplyScalar(0.3 + Math.random() * 0.3).add(new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.15, (Math.random() - 0.5) * 0.3));
        this.puff(wall, v, 1.4, 0.06, 0.5, DUST, 0.42, { rise: 0.08 });
      }
    }
  }

  /** A rojão: rocket up, then a burst in the call's colour. */
  rojao(from: THREE.Vector3, color: THREE.Color, big = true): void {
    this.rockets.push({ p: from.clone().add(new THREE.Vector3(0, 0.6, 0)), v: new THREE.Vector3((Math.random() - 0.5) * 0.6, 9, (Math.random() - 0.5) * 0.6), age: 0, boom: 0.75, color, big });
  }

  /** A short golden halo for a hero's Momento. */
  momento(at: THREE.Vector3, color: THREE.Color): void {
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      this.spark(at.clone().add(new THREE.Vector3(0, 0.3, 0)), new THREE.Vector3(Math.cos(a) * 1.6, 0.4 + Math.random() * 0.4, Math.sin(a) * 1.6), 0.7, color.clone().multiplyScalar(this.intensity), 3, 0);
    }
  }

  private spark(p: THREE.Vector3, v: THREE.Vector3, life: number, color: THREE.Color, drag: number, g: number): void {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    this.particles.push({ p: p.clone(), v, age: 0, life, color, drag, g });
  }

  update(dt: number): void {
    // rockets
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.age += dt;
      r.p.addScaledVector(r.v, dt);
      r.v.y -= 6 * dt;
      this.spark(r.p, new THREE.Vector3(0, -0.5, 0), 0.35, new THREE.Color('#ffcc88').multiplyScalar(0.7), 1, 0);
      if (r.age >= r.boom) {
        const n = r.big ? 90 : 50;
        const col = r.color.clone().multiplyScalar(this.intensity);
        for (let k = 0; k < n; k++) {
          const u = Math.random() * 2 - 1;
          const th = Math.random() * Math.PI * 2;
          const s = Math.sqrt(1 - u * u);
          const sp = 3 + Math.random() * 1.8;
          this.spark(r.p, new THREE.Vector3(s * Math.cos(th) * sp, u * sp, s * Math.sin(th) * sp), 1.4 + Math.random() * 0.6, col, 1.6, 2.2);
        }
        this.light.position.copy(r.p);
        this.light.color.copy(r.color);
        this.lightLife = 0.6;
        this.rockets.splice(i, 1);
      }
    }
    this.lightLife = Math.max(0, this.lightLife - dt);
    this.light.intensity = this.lightLife * 40 * this.intensity;

    // the barricades burn: black smoke columns and embers
    if (this.smokeSpots.length) {
      this.emitAcc += dt;
      while (this.emitAcc > 0.16) {
        this.emitAcc -= 0.16;
        for (const sp of this.smokeSpots) {
          const j = new THREE.Vector3((Math.random() - 0.5) * 0.25, 0, (Math.random() - 0.5) * 0.25);
          const base = sp.clone().add(j).add(new THREE.Vector3(0, 0.3, 0));
          this.puff(base, new THREE.Vector3(0.22, 0.5 + Math.random() * 0.3, -0.05), 4.5 + Math.random() * 1.5, 0.3, 1.9, SMOKE, 0.62, { drag: 0.05, rise: 0.06, firelit: true });
          if (Math.random() < 0.35) {
            const ember = new THREE.Color('#ff8a3a').multiplyScalar(this.intensity);
            this.spark(sp.clone().add(j), new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.9 + Math.random() * 0.8, (Math.random() - 0.5) * 0.3), 1.2 + Math.random(), ember, 0.4, -0.2);
          }
        }
      }
    }

    // smoke, dust and debris
    let q = 0;
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const u = this.puffs[i];
      u.age += dt;
      if (u.age >= u.life) { this.puffs.splice(i, 1); continue; }
      u.v.multiplyScalar(Math.max(0, 1 - u.drag * dt));
      u.v.y += (u.rise - u.grav) * dt;
      u.p.addScaledVector(u.v, dt);
      if (u.solid) {
        const floor = this.ground(u.p.x, u.p.z) + 0.01;
        if (u.p.y < floor && u.p.y > floor - 0.5) {
          u.p.y = floor;
          if (Math.abs(u.v.y) > 0.6) u.v.set(u.v.x * 0.4, -u.v.y * 0.3, u.v.z * 0.4); // a little bounce
          else u.v.set(0, 0, 0);
        }
      }
      const f = u.age / u.life;
      this.sPos[q * 3] = u.p.x; this.sPos[q * 3 + 1] = u.p.y; this.sPos[q * 3 + 2] = u.p.z;
      if (u.firelit) {
        const k = Math.min(1, f * 3);
        this.sCol[q * 4] = FIRELIT.r + (u.r - FIRELIT.r) * k;
        this.sCol[q * 4 + 1] = FIRELIT.g + (u.g - FIRELIT.g) * k;
        this.sCol[q * 4 + 2] = FIRELIT.b + (u.b - FIRELIT.b) * k;
      } else {
        this.sCol[q * 4] = u.r; this.sCol[q * 4 + 1] = u.g; this.sCol[q * 4 + 2] = u.b;
      }
      // debris holds, then fades at the end; smoke fades in fast and thins out slowly as it spreads
      this.sCol[q * 4 + 3] = u.solid ? u.a * Math.min(1, (1 - f) * 4) : u.a * Math.min(1, f * 6) * Math.sqrt(1 - f);
      this.sSize[q] = u.size0 + (u.size1 - u.size0) * Math.sqrt(f);
      q++;
    }
    this.sGeo.setDrawRange(0, q);
    for (const k of ['position', 'color', 'aSize']) (this.sGeo.attributes[k] as THREE.BufferAttribute).needsUpdate = true;

    // tracers
    let n = 0;
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.age += dt;
      if (t.age >= t.life) { this.tracers.splice(i, 1); continue; }
      const f = 1 - t.age / t.life;
      // a short streak travelling along the line
      const head = Math.min(1, (t.age / t.life) * 1.6 + 0.25);
      const tail = Math.max(0, head - 0.45);
      const ax = t.a.x + (t.b.x - t.a.x) * tail, ay = t.a.y + (t.b.y - t.a.y) * tail, az = t.a.z + (t.b.z - t.a.z) * tail;
      const bx = t.a.x + (t.b.x - t.a.x) * head, by = t.a.y + (t.b.y - t.a.y) * head, bz = t.a.z + (t.b.z - t.a.z) * head;
      this.tPos.set([ax, ay, az, bx, by, bz], n * 6);
      this.tCol.set([t.color.r * f * 0.3, t.color.g * f * 0.3, t.color.b * f * 0.3, t.color.r * f, t.color.g * f, t.color.b * f], n * 6);
      n++;
    }
    this.tGeo.setDrawRange(0, n * 2);
    (this.tGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.tGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;

    // particles
    let m = 0;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) { this.particles.splice(i, 1); continue; }
      p.v.multiplyScalar(Math.max(0, 1 - p.drag * dt));
      p.v.y -= p.g * dt;
      p.p.addScaledVector(p.v, dt);
      const f = 1 - p.age / p.life;
      this.pPos.set([p.p.x, p.p.y, p.p.z], m * 3);
      this.pCol.set([p.color.r * f, p.color.g * f, p.color.b * f], m * 3);
      m++;
    }
    this.pGeo.setDrawRange(0, m);
    (this.pGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.pGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }

  clear(): void {
    this.tracers.length = 0;
    this.particles.length = 0;
    this.rockets.length = 0;
    this.puffs.length = 0;
    this.smokeSpots = [];
  }
}
