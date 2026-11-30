import * as THREE from 'three';
import type { Battle, Soldier } from '../sim/battle';
import type { Side } from '../sim/types';
import type { Coords } from './world';
import { PAL, pick, visRng } from './palette';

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

/** Instanced soldiers: body, head, ground ring (faction), and kit gear. ~4 draw calls. */
export class UnitsView {
  readonly group = new THREE.Group();
  private body: THREE.InstancedMesh;
  private head: THREE.InstancedMesh;
  private ring: THREE.InstancedMesh;
  private gear: THREE.InstancedMesh;
  private cloth: THREE.Color[] = [];
  private skin: THREE.Color[] = [];
  private seenDead = new Set<number>();
  selectedSquad = -1;

  constructor(private coords: Coords) {
    const bodyGeo = new THREE.CapsuleGeometry(0.1, 0.28, 3, 8);
    this.body = new THREE.InstancedMesh(bodyGeo, new THREE.MeshLambertMaterial(), MAX);
    this.head = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 10, 8), new THREE.MeshLambertMaterial(), MAX);
    const ringGeo = new THREE.RingGeometry(0.15, 0.2, 24);
    ringGeo.rotateX(-Math.PI / 2);
    this.ring = new THREE.InstancedMesh(ringGeo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }), MAX);
    this.ring.renderOrder = 3;
    this.gear = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), MAX);
    for (const m of [this.body, this.head, this.ring, this.gear]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.count = 0;
      this.group.add(m);
    }
    const r = visRng(99);
    for (let i = 0; i < MAX; i++) {
      this.cloth.push(pick(PAL.cloth, r));
      this.skin.push(pick(PAL.skin, r));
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

  /** @param viewer the side whose fog of war applies (null = see everything, e.g. replays). */
  sync(b: Battle, alpha: number, viewer: Side | null, time: number): void {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const qLie = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
    const one = new THREE.Vector3(1, 1, 1);
    const zero = new THREE.Vector3(0, 0, 0);
    const up = new THREE.Vector3(0, 1, 0);
    const pos = new THREE.Vector3();
    const p = new THREE.Vector3();
    const c = new THREE.Color();
    let n = 0;
    for (const s of b.soldiers) {
      if (n >= MAX) break;
      if (viewer && s.side !== viewer && s.status === 'dead' && b.spotted[viewer][s.id]) this.seenDead.add(s.id);
      const show = this.visible(b, s, viewer);
      const i = n++;
      if (!show) {
        m.compose(zero, q, zero);
        this.body.setMatrixAt(i, m); this.head.setMatrixAt(i, m); this.ring.setMatrixAt(i, m); this.gear.setMatrixAt(i, m);
        continue;
      }
      soldierPos(b, s, alpha, this.coords, pos);
      const yaw = Math.atan2(s.fx, -s.fy);
      q.setFromAxisAngle(up, yaw);
      const down = s.status === 'downed' || s.status === 'dead';
      const moving = s.to >= 0;
      const bob = moving ? Math.abs(Math.sin(time * 11 + s.id)) * 0.035 : 0;

      // body
      if (down) {
        const ql = q.clone().multiply(qLie);
        m.compose(p.copy(pos).add(new THREE.Vector3(0, 0.1, 0)), ql, one);
      } else m.compose(p.copy(pos).add(new THREE.Vector3(0, 0.27 + bob, 0)), q, one);
      this.body.setMatrixAt(i, m);
      c.copy(this.cloth[s.id % MAX]);
      if (s.kit.id === 'contencao' || s.kit.id === 'barricadeiro') c.multiplyScalar(0.45);
      if (s.status === 'dead') c.multiplyScalar(0.35);
      this.body.setColorAt(i, c);

      // head
      const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      if (down) m.compose(p.copy(pos).addScaledVector(fwd, 0.3).add(new THREE.Vector3(0, 0.08, 0)), q, one);
      else m.compose(p.copy(pos).add(new THREE.Vector3(0, 0.6 + bob, 0)), q, one);
      this.head.setMatrixAt(i, m);
      c.copy(this.skin[(s.id * 7) % MAX]);
      if (s.status === 'dead') c.multiplyScalar(0.4);
      this.head.setColorAt(i, c);

      // ring
      const hero = !!s.hero;
      const sel = s.squad === this.selectedSquad;
      const scale = hero ? 1.3 : 1;
      if (s.status === 'dead') m.compose(zero, q, zero);
      else m.compose(p.copy(pos).add(new THREE.Vector3(0, 0.035, 0)), q, new THREE.Vector3(scale, 1, scale));
      this.ring.setMatrixAt(i, m);
      if (s.status === 'downed') c.setRGB(1, 0.15, 0.1).multiplyScalar(0.6 + 0.4 * Math.abs(Math.sin(time * 6)));
      else if (sel) c.setRGB(1, 1, 1);
      else c.copy(s.side === 'atk' ? PAL.atk : PAL.def).multiplyScalar(hero ? 1.35 : 1);
      this.ring.setColorAt(i, c);

      // gear
      if (down) m.compose(zero, q, zero);
      else {
        const k = s.kit.id;
        const local =
          k === 'barricadeiro' ? new THREE.Vector3(0, 0.3 + bob, 0.17)
          : k === 'olheiro' ? new THREE.Vector3(0.11, 0.42 + bob, 0.04)
          : new THREE.Vector3(0.09, 0.36 + bob, k === 'contencao' ? 0.2 : 0.14);
        const size =
          k === 'barricadeiro' ? new THREE.Vector3(0.36, 0.46, 0.03)
          : k === 'olheiro' ? new THREE.Vector3(0.04, 0.09, 0.03)
          : k === 'contencao' ? new THREE.Vector3(0.035, 0.035, 0.44)
          : new THREE.Vector3(0.03, 0.045, 0.18);
        local.applyQuaternion(q);
        m.compose(p.copy(pos).add(local), q, size);
      }
      this.gear.setMatrixAt(i, m);
      this.gear.setColorAt(i, s.kit.id === 'barricadeiro' ? PAL.shield : PAL.metal);
    }
    for (const mesh of [this.body, this.head, this.ring, this.gear]) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  /** World position of the muzzle, for tracers. */
  muzzle(b: Battle, s: Soldier, alpha: number, out: THREE.Vector3): THREE.Vector3 {
    soldierPos(b, s, alpha, this.coords, out);
    const yaw = Math.atan2(s.fx, -s.fy);
    const reach = s.kit.id === 'contencao' ? 0.42 : 0.24;
    return out.add(tmpA.set(Math.sin(yaw) * reach + Math.cos(yaw) * 0.09, 0.37, Math.cos(yaw) * reach - Math.sin(yaw) * 0.09));
  }
}
