import * as THREE from 'three';
import { GLOW_TEX } from './world';

interface Tracer { a: THREE.Vector3; b: THREE.Vector3; age: number; life: number; color: THREE.Color }
interface Particle { p: THREE.Vector3; v: THREE.Vector3; age: number; life: number; color: THREE.Color; drag: number; g: number }
interface Rocket { p: THREE.Vector3; v: THREE.Vector3; age: number; boom: number; color: THREE.Color; big: boolean }

const MAX_TRACERS = 220;
const MAX_PARTICLES = 1600;

/** Gunfire and fireworks. 3 draw calls + one reusable flash light. */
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
    this.group.add(this.light);
  }

  shot(from: THREE.Vector3, to: THREE.Vector3, hit: boolean, color: THREE.Color, heavy: boolean): void {
    if (this.tracers.length >= MAX_TRACERS) this.tracers.shift();
    const end = to.clone();
    if (!hit) {
      end.x += (Math.random() - 0.5) * 0.7;
      end.y += (Math.random() - 0.3) * 0.5;
      end.z += (Math.random() - 0.5) * 0.7;
      end.sub(from).multiplyScalar(1.3).add(from);
    }
    this.tracers.push({ a: from.clone(), b: end, age: 0, life: heavy ? 0.1 : 0.07, color });
    // muzzle flash
    const flash = new THREE.Color('#ffd27a').multiplyScalar(this.intensity);
    for (let i = 0; i < (heavy ? 3 : 2); i++) this.spark(from, new THREE.Vector3(), 0.06, flash, 0, 0);
    // impact dust
    const dust = new THREE.Color(hit ? '#a0392e' : '#8a8378').multiplyScalar(0.6);
    for (let i = 0; i < 3; i++) {
      this.spark(end, new THREE.Vector3((Math.random() - 0.5) * 0.8, Math.random() * 0.6, (Math.random() - 0.5) * 0.8), 0.3, dust, 2, 1.5);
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
  }
}
