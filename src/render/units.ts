import * as THREE from 'three';
import type { Battle, Soldier } from '../sim/battle';
import type { Side } from '../sim/types';
import type { Coords } from './world';
import { PAL, pick, visRng } from './palette';
import { ANIM, CROUCH_AIM_OFFSET, FLAG, humanoidGeometry, MUZZLE, patchHumanoid } from './proc/humanoid';

const MAX = 96;
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();

/** Interpolated world position of a soldier's feet. */
export function soldierPos(b: Battle, s: Soldier, alpha: number, coords: Coords, out: THREE.Vector3): THREE.Vector3 {
  if (s.node < 0) return out.set(0, -100, 0);
  coords.node(s.node, out);
  if (s.to >= 0) {
    const t = Math.min(1, (s.moveT + alpha) / s.moveDur);
    coords.node(s.to, tmpB);
    const horiz = Math.hypot(tmpB.x - out.x, tmpB.z - out.z);
    out.lerp(tmpB, t);
    if (horiz > 1.5) out.y += Math.sin(Math.PI * t) * 0.45; // gap-jump arc
  }
  void b;
  return out;
}

/** Kit → the gear id the humanoid shows (see `GEAR` in proc/humanoid). */
const KIT_GEAR: Record<string, number> = { cria: 1, contencao: 2, barricadeiro: 3, olheiro: 4 };

interface Look {
  skin: THREE.Color;
  shirt: THREE.Color;
  shorts: THREE.Color;
  flags: number;
  /** Build: width/depth and height scale. */
  w: number;
  h: number;
}

/** The heroes stand out by clothes and build, never by a glow (design bible §13). */
const HERO_LOOKS: Record<string, Omit<Look, 'flags'> & { flags: number }> = {
  gato: { skin: new THREE.Color('#8d5a3b'), shirt: new THREE.Color('#d6b23c'), shorts: new THREE.Color('#202429'), flags: FLAG.CAP | FLAG.CAP_BACK | FLAG.REGATA, w: 0.9, h: 0.97 },
  mira: { skin: new THREE.Color('#6e4329'), shirt: new THREE.Color('#5b5f66'), shorts: new THREE.Color('#2b3a55'), flags: FLAG.PONYTAIL, w: 0.92, h: 0.94 },
  muralha: { skin: new THREE.Color('#4f2f1f'), shirt: new THREE.Color('#1d1f22'), shorts: new THREE.Color('#3a3a32'), flags: FLAG.VEST, w: 1.16, h: 1.04 },
  tubarao: { skin: new THREE.Color('#b07b55'), shirt: new THREE.Color('#e4e1da'), shorts: new THREE.Color('#2f6b45'), flags: FLAG.CAP, w: 1.0, h: 1.0 },
};
const SHORTS = ['#2b3a55', '#1d1f22', '#7a6a4f', '#4a4d52', '#34425e', '#5b4a3a'].map((c) => new THREE.Color(c));

/**
 * Instanced soldiers: one procedural humanoid mesh for everybody (posed in the vertex shader) and the faction
 * ground ring. 2 draw calls (+1 in the shadow pass).
 */
export class UnitsView {
  readonly group = new THREE.Group();
  private body: THREE.InstancedMesh;
  private ring: THREE.InstancedMesh;
  private aAnim: THREE.InstancedBufferAttribute;
  private aAnim2: THREE.InstancedBufferAttribute;
  private aSkin: THREE.InstancedBufferAttribute;
  private aShirt: THREE.InstancedBufferAttribute;
  private aShorts: THREE.InstancedBufferAttribute;
  private looks: Look[] = [];
  private seenDead = new Set<number>();
  private phase = new Float32Array(1024);
  private lastTime = -1;
  selectedSquad = -1;

  constructor(private coords: Coords) {
    const geo = humanoidGeometry();
    this.aAnim = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
    this.aAnim2 = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
    this.aSkin = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    this.aShirt = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    this.aShorts = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    for (const a of [this.aAnim, this.aAnim2, this.aSkin, this.aShirt, this.aShorts]) a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aAnim', this.aAnim);
    geo.setAttribute('aAnim2', this.aAnim2);
    geo.setAttribute('aSkin', this.aSkin);
    geo.setAttribute('aShirt', this.aShirt);
    geo.setAttribute('aShorts', this.aShorts);
    const mat = new THREE.MeshLambertMaterial();
    const depth = patchHumanoid(mat);
    this.body = new THREE.InstancedMesh(geo, mat, MAX);
    this.body.customDepthMaterial = depth;
    const ringGeo = new THREE.RingGeometry(0.15, 0.2, 24);
    ringGeo.rotateX(-Math.PI / 2);
    this.ring = new THREE.InstancedMesh(ringGeo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }), MAX);
    this.ring.renderOrder = 3;
    for (const m of [this.body, this.ring]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.count = 0;
      this.group.add(m);
    }
    // Everyday clothes for the rank and file: bermudas, T-shirts or regatas, some bonés (design bible §13).
    const r = visRng(99);
    for (let i = 0; i < 1024; i++) {
      let flags = 0;
      if (r() < 0.35) flags |= FLAG.CAP | (r() < 0.3 ? FLAG.CAP_BACK : 0);
      if (r() < 0.3) flags |= FLAG.REGATA;
      this.looks.push({ skin: pick(PAL.skin, r), shirt: pick(PAL.cloth, r), shorts: pick(SHORTS, r), flags, w: 0.95 + r() * 0.12, h: 0.96 + r() * 0.08 });
      this.phase[i] = r() * 6.28;
    }
  }

  reset(): void {
    this.seenDead.clear();
  }

  private visible(b: Battle, s: Soldier, viewer: Side | null): boolean {
    if (s.status === 'reserve' || s.status === 'fled' || s.status === 'evacuated' || s.node < 0) return false;
    if (viewer === null || s.side === viewer) return true;
    if (s.status === 'dead') return this.seenDead.has(s.id);
    return b.spotted[viewer][s.id] === 1;
  }

  private look(s: Soldier): Look {
    const base = this.looks[s.id % this.looks.length];
    const hero = s.hero ? HERO_LOOKS[s.hero.id] : undefined;
    if (hero) return hero;
    // Contenção and Barricadeiro wear the colete.
    const vest = s.kit.id === 'contencao' || s.kit.id === 'barricadeiro' ? FLAG.VEST : 0;
    return { ...base, flags: base.flags | vest };
  }

  /** What the body is doing, for the shader. */
  private anim(b: Battle, s: Soldier): { state: number; rate: number; recoil: number } {
    if (s.status === 'dead') return { state: ANIM.DEAD, rate: 0, recoil: 0 };
    if (s.status === 'downed') return { state: ANIM.DOWNED, rate: 2.2, recoil: 0 };
    const q = b.squads[s.squad];
    const low = q.sup >= 50;
    if (s.to >= 0) {
      const e = b.g.edges[s.node]?.find((x) => x.to === s.to);
      if (e && (e.type === 'ladder' || e.type === 'tank')) return { state: ANIM.CLIMB, rate: 7, recoil: 0 };
      if (s.rescueTarget >= 0) return { state: ANIM.DRAG, rate: 7, recoil: 0 };
      if (q.sup >= 90) return { state: ANIM.CROUCH, rate: 4, recoil: 0 };
      const fast = q.routing || q.posture === 'avancar' || q.posture === 'flanquear' || (e && e.type !== 'walk' && e.type !== 'stairs');
      return fast ? { state: ANIM.RUN, rate: 12, recoil: 0 } : { state: ANIM.WALK, rate: 8, recoil: 0 };
    }
    if (s.rescueTarget >= 0) return { state: ANIM.CROUCH, rate: 1, recoil: 0 };
    if (s.target >= 0 && s.kit.range > 0) {
      const since = b.tick - s.lastFired;
      const recoil = since >= 0 && since < 4 ? 1 - since / 4 : 0;
      return { state: low ? ANIM.CROUCH_AIM : ANIM.AIM, rate: 1, recoil };
    }
    return { state: low ? ANIM.CROUCH : ANIM.IDLE, rate: 1, recoil: 0 };
  }

  /** @param viewer the side whose fog of war applies (null = see everything, e.g. replays). */
  sync(b: Battle, alpha: number, viewer: Side | null, time: number): void {
    const dt = this.lastTime < 0 ? 0 : Math.max(0, Math.min(0.1, time - this.lastTime));
    this.lastTime = time;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const zero = new THREE.Vector3(0, 0, 0);
    const scl = new THREE.Vector3();
    const pos = new THREE.Vector3();
    const c = new THREE.Color();
    let n = 0;
    for (const s of b.soldiers) {
      if (n >= MAX) break;
      if (viewer && s.side !== viewer && s.status === 'dead' && b.spotted[viewer][s.id]) this.seenDead.add(s.id);
      const i = n++;
      if (!this.visible(b, s, viewer)) {
        m.compose(zero, q, zero);
        this.body.setMatrixAt(i, m);
        this.ring.setMatrixAt(i, m);
        continue;
      }
      soldierPos(b, s, alpha, this.coords, pos);
      q.setFromAxisAngle(up, Math.atan2(s.fx, -s.fy));
      const lk = this.look(s);
      m.compose(pos, q, scl.set(lk.w, lk.h, lk.w));
      this.body.setMatrixAt(i, m);
      const a = this.anim(b, s);
      const ph = (this.phase[s.id % 1024] += dt * a.rate);
      this.aAnim.setXYZW(i, a.state, ph, KIT_GEAR[s.kit.id] ?? 0, lk.flags);
      this.aAnim2.setXYZW(i, a.recoil, s.status === 'dead' ? 0.38 : 1, 0, 0);
      this.aSkin.setXYZ(i, lk.skin.r, lk.skin.g, lk.skin.b);
      this.aShirt.setXYZ(i, lk.shirt.r, lk.shirt.g, lk.shirt.b);
      this.aShorts.setXYZ(i, lk.shorts.r, lk.shorts.g, lk.shorts.b);

      // ring: faction on the ground (UI, not cloth); bigger for heroes, white when selected, pulsing red when downed
      const hero = !!s.hero;
      const sel = s.squad === this.selectedSquad;
      const rs = hero ? 1.3 : 1;
      if (s.status === 'dead') m.compose(zero, q, zero);
      else m.compose(tmpA.copy(pos).add(new THREE.Vector3(0, 0.035, 0)), q, scl.set(rs, 1, rs));
      this.ring.setMatrixAt(i, m);
      if (s.status === 'downed') c.setRGB(1, 0.15, 0.1).multiplyScalar(0.6 + 0.4 * Math.abs(Math.sin(time * 6)));
      else if (sel) c.setRGB(1, 1, 1);
      else c.copy(s.side === 'atk' ? PAL.atk : PAL.def).multiplyScalar(hero ? 1.35 : 1);
      this.ring.setColorAt(i, c);
    }
    for (const mesh of [this.body, this.ring]) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    for (const a of [this.aAnim, this.aAnim2, this.aSkin, this.aShirt, this.aShorts]) a.needsUpdate = true;
  }

  /** World position of the muzzle in the aim pose, for tracers. */
  muzzle(b: Battle, s: Soldier, alpha: number, out: THREE.Vector3): THREE.Vector3 {
    soldierPos(b, s, alpha, this.coords, out);
    const yaw = Math.atan2(s.fx, -s.fy);
    const gun = s.kit.id === 'contencao' ? 'rifle' : s.kit.id === 'barricadeiro' ? 'shotgun' : 'pistol';
    const [lx, ly, lz] = MUZZLE[gun];
    const lk = this.look(s);
    const low = b.squads[s.squad].sup >= 50 && s.to < 0;
    const x = lx * lk.w;
    const z = (lz + (low ? CROUCH_AIM_OFFSET[1] : 0)) * lk.w;
    const y = (ly + (low ? CROUCH_AIM_OFFSET[0] : 0)) * lk.h;
    // local (x right, z forward) → world, yaw about +Y: forward = (sin yaw, 0, cos yaw), right = (cos yaw, 0, −sin yaw)
    return out.add(tmpA.set(Math.sin(yaw) * z + Math.cos(yaw) * x, y, Math.cos(yaw) * z - Math.sin(yaw) * x));
  }
}
