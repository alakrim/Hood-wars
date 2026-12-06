import * as THREE from 'three';
import type { Battle, Soldier } from '../sim/battle';
import type { Side } from '../sim/types';
import type { Coords } from './world';
import { PAL, pick, visRng } from './palette';
import { ANIM, CROUCH_AIM_OFFSET, FLAG, humanoidGeometry, MUZZLE, patchHumanoid } from './proc/humanoid';

const MAX = 96;
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpUp = new THREE.Vector3(0, 1, 0);
const tmpZero = new THREE.Vector3(0, 0, 0);
const tmpScl = new THREE.Vector3();
const tmpPos = new THREE.Vector3();
const tmpCol = new THREE.Color();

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

/** The heroes stand out by clothes, headwear and build, never by a glow (design bible §13). */
const HERO_LOOKS: Record<string, Look> = {
  // Gato (19, Beco da Pipa): lean laje-jumper in mustard-gold regata, dark tactel shorts, backward cap & sneakers
  gato: {
    skin: new THREE.Color('#8d5a3b'),
    shirt: new THREE.Color('#e0b83e'),
    shorts: new THREE.Color('#1c2026'),
    flags: FLAG.CAP | FLAG.CAP_BACK | FLAG.REGATA | FLAG.SNEAKER,
    w: 0.9,
    h: 0.97,
  },
  // Mira (24, Escadão): composed marksman in muted eucalyptus-slate top, indigo denim, ponytail & sneakers
  mira: {
    skin: new THREE.Color('#6a3f26'),
    shirt: new THREE.Color('#63706a'),
    shorts: new THREE.Color('#253754'),
    flags: FLAG.PONYTAIL | FLAG.SNEAKER,
    w: 0.91,
    h: 0.95,
  },
  // Muralha (31, Largo da Boca): broad immovable anchor in washed charcoal tee, khaki cargo, heavy plate carrier & boots
  muralha: {
    skin: new THREE.Color('#4a2b1c'),
    shirt: new THREE.Color('#24272c'),
    shorts: new THREE.Color('#4c493b'),
    flags: FLAG.VEST | FLAG.SNEAKER,
    w: 1.18,
    h: 1.05,
  },
  // Tubarão (22, Caixa d'Água): proud striker in crisp off-white jersey, deep emerald shorts, forward cap & clean sneakers
  tubarao: {
    skin: new THREE.Color('#b47e57'),
    shirt: new THREE.Color('#ebe7df'),
    shorts: new THREE.Color('#23614a'),
    flags: FLAG.CAP | FLAG.SNEAKER,
    w: 1.03,
    h: 1.01,
  },
};

/** Broadened authentic Rio street clothing palette (muted everyday cotton/tactel; faction colour stays on ground rings). */
const SKINS = [
  '#4a2b1c', '#5d3724', '#6e4329', '#7f4f33', '#8d5a3b', '#a8724e', '#be8b67',
].map((c) => new THREE.Color(c));

const SHIRTS = [
  '#dcd8cf', // washed white tee
  '#23262b', // faded black cotton
  '#62666d', // heather grey
  '#2c3c56', // dusty navy
  '#cbb44f', // sun-bleached mustard
  '#356849', // eucalyptus green
  '#7e322e', // faded wine / brick
  '#c7bfa9', // warm bone / sand
  '#415c67', // weathered coastal teal
  '#565d47', // washed olive drab
  '#9c6844', // dusty terracotta
  '#4c5670', // faded denim-slate
].map((c) => new THREE.Color(c));

const SHORTS = [
  '#2b3a55', // dark denim
  '#1c1f24', // black tactel
  '#76674e', // khaki cargo
  '#474b52', // graphite nylon
  '#34435f', // rinsed indigo
  '#584838', // earth chino
  '#3c4438', // muted olive cargo
  '#615f59', // faded stone grey
].map((c) => new THREE.Color(c));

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
    // Everyday clothes for the rank and file: bermudas, T-shirts or regatas, chinelos or sneakers, bonés (design bible §13).
    const r = visRng(99);
    for (let i = 0; i < 1024; i++) {
      let flags = 0;
      if (r() < 0.36) flags |= FLAG.CAP | (r() < 0.34 ? FLAG.CAP_BACK : 0);
      if (r() < 0.32) flags |= FLAG.REGATA;
      if (r() < 0.45) flags |= FLAG.SNEAKER;
      this.looks.push({
        skin: pick(SKINS, r),
        shirt: pick(SHIRTS, r),
        shorts: pick(SHORTS, r),
        flags,
        w: 0.94 + r() * 0.13,
        h: 0.95 + r() * 0.09,
      });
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
    // Contenção and Barricadeiro wear the plate carrier (colete) and sturdy footwear; Barricadeiro reads broader.
    const heavy = s.kit.id === 'barricadeiro';
    const vest = s.kit.id === 'contencao' || heavy ? FLAG.VEST | FLAG.SNEAKER : 0;
    return {
      ...base,
      flags: base.flags | vest,
      w: heavy ? base.w * 1.07 : s.kit.id === 'olheiro' ? base.w * 0.94 : base.w,
    };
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
    let n = 0;
    for (const s of b.soldiers) {
      if (n >= MAX) break;
      if (viewer && s.side !== viewer && s.status === 'dead' && b.spotted[viewer][s.id]) this.seenDead.add(s.id);
      const i = n++;
      if (!this.visible(b, s, viewer)) {
        tmpM.compose(tmpZero, tmpQ, tmpZero);
        this.body.setMatrixAt(i, tmpM);
        this.ring.setMatrixAt(i, tmpM);
        continue;
      }
      soldierPos(b, s, alpha, this.coords, tmpPos);
      tmpQ.setFromAxisAngle(tmpUp, Math.atan2(s.fx, -s.fy));
      const lk = this.look(s);
      tmpM.compose(tmpPos, tmpQ, tmpScl.set(lk.w, lk.h, lk.w));
      this.body.setMatrixAt(i, tmpM);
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
      const rs = hero ? 1.32 : 1;
      if (s.status === 'dead') tmpM.compose(tmpZero, tmpQ, tmpZero);
      else tmpM.compose(tmpA.set(tmpPos.x, tmpPos.y + 0.035, tmpPos.z), tmpQ, tmpScl.set(rs, 1, rs));
      this.ring.setMatrixAt(i, tmpM);
      if (s.status === 'downed') tmpCol.setRGB(1, 0.15, 0.1).multiplyScalar(0.6 + 0.4 * Math.abs(Math.sin(time * 6)));
      else if (sel) tmpCol.setRGB(1, 1, 1);
      else tmpCol.copy(s.side === 'atk' ? PAL.atk : PAL.def).multiplyScalar(hero ? 1.35 : 1);
      this.ring.setColorAt(i, tmpCol);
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
