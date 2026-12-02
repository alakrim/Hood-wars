import * as THREE from 'three';
import {
  linkOtherEnd,
  MORRO_LADEIRA_TORTA,
  type FactionId,
  type LinkKind,
  type MorroGraph,
  type MorroState,
  type SectorDef,
  type StrategicOrder,
} from '../sim/strategic/index';
import { Builder } from './proc/geometry';
import { PAL, visRng } from './palette';

/**
 * B2 · 3D Strategic Morro Renderer & Dive (design bible §5.1, §12.3, §13).
 *
 * Renders the 12-sector Morro da Ladeira Torta as a stepped 3D hillside inside a single `THREE.Group`
 * so it shares the existing `Stage` WebGLRenderer, Lighting, Sky, Fog, and TimeOfDay presets (no second context).
 *
 * Draw-call budget (<= 12 calls total):
 *   1. Merged hillside plinth + asfalto + mata backdrop + Valão gully + Topo antenna (`hillMesh`)
 *   2. 12 stepped sector terraces (`terraceMesh`, InstancedMesh — raycast pick target)
 *   3. ~72 miniature favela buildings & blue caixas d'água (`housesMesh`, InstancedMesh — grows with Puxadinho!)
 *   4. 12 sector border / Heat / selection rings (`ringMesh`, InstancedMesh)
 *   5. 12 animated Rio pipas (diamond kites) floating over owned sectors (`kiteMesh`, InstancedMesh)
 *   6. Kite strings (`kiteLines`, LineSegments)
 *   7. Typed sector links (`linkLines`, LineSegments, vertex-colored by LinkKind)
 *   8. Dynamic secret-order arrows (`orderLines`, LineSegments, rebuilt on order change)
 */

export const MORRO_SCALE_X = 2.05;
export const MORRO_SCALE_Z = 1.95;
export const TIER_STEP_Y = 1.18;

const FACTION_COLOR: Record<FactionId, THREE.Color> = {
  bonde: new THREE.Color('#c86438'), // terracotta-sodium (matches atk bandana)
  firma: new THREE.Color('#3f82b8'), // cold steel-blue (matches def bandana)
};
const NEUTRAL_COLOR = new THREE.Color('#5a5852');
const OCCUPIED_COLOR = new THREE.Color('#2c2e35');

const LINK_COLOR: Record<LinkKind, THREE.Color> = {
  acesso: new THREE.Color('#e0a952'),
  beco: new THREE.Color('#9a968c'),
  pinguela: new THREE.Color('#c78348'),
  laje: new THREE.Color('#6cc4e8'),
  trilha: new THREE.Color('#5ea862'),
};

const ORDER_BAQUE_COLOR = new THREE.Color('#ff6a3d');
const ORDER_MOVE_COLOR = new THREE.Color('#6ec8ff');

/** Deterministic world coordinates of a strategic sector center on the 3D hillside. */
export function sectorWorldPos(def: SectorDef, out = new THREE.Vector3()): THREE.Vector3 {
  const x = def.pos[0] * MORRO_SCALE_X;
  const y = 0.6 + def.tier * TIER_STEP_Y;
  // pos[1] runs 0 (asfalto/south) .. 8.8 (topo/north). Camera looks uphill toward -Z.
  const z = (4.4 - def.pos[1]) * MORRO_SCALE_Z;
  return out.set(x, y, z);
}

/** Pure cubic ease-in-out curve for the strategic → tactical camera dive. */
export function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export interface DiveState {
  active: boolean;
  sectorId: string | null;
  progress: number;
  duration: number;
}

/**
 * Pure camera dive interpolator (unit-testable without WebGL).
 * Smoothly dives from the wide morro overview straight onto a chosen sector before entering tactical battle.
 */
export class DiveController {
  private sectorId: string | null = null;
  private elapsed = 0;
  private duration = 0.85;
  private startPos = new THREE.Vector3();
  private endPos = new THREE.Vector3();
  private startTarget = new THREE.Vector3();
  private endTarget = new THREE.Vector3();
  private startFov = 38;
  private endFov = 30;
  private onDone: (() => void) | null = null;

  get state(): DiveState {
    return {
      active: this.sectorId !== null,
      sectorId: this.sectorId,
      progress: this.sectorId ? Math.min(1, this.elapsed / this.duration) : 0,
      duration: this.duration,
    };
  }

  start(
    sectorId: string,
    sectorCenter: THREE.Vector3,
    cameraPos: THREE.Vector3,
    controlsTarget: THREE.Vector3,
    cameraFov: number,
    onDone: () => void,
    duration = 0.85,
  ): void {
    this.sectorId = sectorId;
    this.elapsed = 0;
    this.duration = Math.max(0.1, duration);
    this.startPos.copy(cameraPos);
    this.startTarget.copy(controlsTarget);
    this.endTarget.copy(sectorCenter).add(new THREE.Vector3(0, 0.3, 0));
    this.endPos.copy(sectorCenter).add(new THREE.Vector3(1.2, 3.2, 4.2));
    this.startFov = cameraFov;
    this.endFov = Math.max(26, cameraFov - 8);
    this.onDone = onDone;
  }

  cancel(): void {
    this.sectorId = null;
    this.onDone = null;
  }

  /** Step dive animation; returns true while actively driving the camera. */
  update(
    dt: number,
    camera: { position: THREE.Vector3; fov: number; updateProjectionMatrix(): void },
    controlsTarget: THREE.Vector3,
  ): boolean {
    if (!this.sectorId) return false;
    this.elapsed += Math.max(0, dt);
    const u = easeInOutCubic(this.elapsed / this.duration);
    camera.position.lerpVectors(this.startPos, this.endPos, u);
    controlsTarget.lerpVectors(this.startTarget, this.endTarget, u);
    camera.fov = this.startFov + (this.endFov - this.startFov) * u;
    camera.updateProjectionMatrix();

    if (this.elapsed >= this.duration) {
      const done = this.onDone;
      this.sectorId = null;
      this.onDone = null;
      done?.();
    }
    return true;
  }
}

interface MiniHouse {
  sectorIdx: number;
  ox: number;
  oy: number;
  oz: number;
  sx: number;
  sy: number;
  sz: number;
  /** True if this miniature block rises taller when the sector builds Puxadinho floors. */
  expandable: boolean;
  color: THREE.Color;
}

export class StrategicView {
  readonly group = new THREE.Group();
  readonly graph: MorroGraph;
  readonly dive = new DiveController();
  readonly drawCalls: number;

  private sectorCenters: THREE.Vector3[] = [];
  private sectorIndexById = new Map<string, number>();
  private terraceMesh: THREE.InstancedMesh;
  private housesMesh: THREE.InstancedMesh;
  private ringMesh: THREE.InstancedMesh;
  private kiteMesh: THREE.InstancedMesh;
  private kiteLineGeo: THREE.BufferGeometry;
  private kiteLinePos: Float32Array;
  private linkLines: THREE.LineSegments;
  private orderLines: THREE.LineSegments;
  private miniHouses: MiniHouse[] = [];
  private kiteOwner: Array<FactionId | null> = [];
  private sectorHeat: number[] = [];
  private sectorOccupied: boolean[] = [];
  private selectedSectorId: string | null = null;
  private raycaster = new THREE.Raycaster();
  private tmpMat = new THREE.Matrix4();
  private tmpPos = new THREE.Vector3();
  private tmpQuat = new THREE.Quaternion();
  private tmpScale = new THREE.Vector3();
  private tmpEuler = new THREE.Euler();
  private tmpColor = new THREE.Color();

  constructor(graph: MorroGraph = MORRO_LADEIRA_TORTA) {
    this.graph = graph;
    const rnd = visRng(701);

    graph.sectors.forEach((s, i) => {
      this.sectorCenters.push(sectorWorldPos(s));
      this.sectorIndexById.set(s.id, i);
      this.kiteOwner.push(s.startOwner);
      this.sectorHeat.push(10);
      this.sectorOccupied.push(false);
    });

    // 1. Stepped hillside landmass + Asfalto avenue + Mata backdrop + Topo radio mast (1 merged draw call)
    const hillGeo = this.buildHillside(rnd);
    const hillMesh = new THREE.Mesh(
      hillGeo,
      new THREE.MeshLambertMaterial({ vertexColors: true }),
    );
    hillMesh.receiveShadow = true;
    this.group.add(hillMesh);

    // 2. 12 extruded hexagonal sector terraces (1 InstancedMesh draw call; raycast pick target)
    const terraceGeo = new THREE.CylinderGeometry(1.52, 1.78, 0.72, 6);
    const terraceMat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
    this.terraceMesh = new THREE.InstancedMesh(terraceGeo, terraceMat, graph.sectors.length);
    this.terraceMesh.castShadow = true;
    this.terraceMesh.receiveShadow = true;
    graph.sectors.forEach((s, i) => {
      const c = this.sectorCenters[i];
      this.tmpMat.makeTranslation(c.x, c.y - 0.36, c.z);
      this.terraceMesh.setMatrixAt(i, this.tmpMat);
      this.terraceMesh.setColorAt(i, s.startOwner ? FACTION_COLOR[s.startOwner] : NEUTRAL_COLOR);
    });
    this.terraceMesh.instanceMatrix.needsUpdate = true;
    if (this.terraceMesh.instanceColor) this.terraceMesh.instanceColor.needsUpdate = true;
    this.group.add(this.terraceMesh);

    // 3. Miniature procedural favela clusters on each sector terrace (1 InstancedMesh draw call)
    const brickTones = [...PAL.brick, ...PAL.plaster, PAL.concrete];
    graph.sectors.forEach((s, idx) => {
      const count = s.kind === 'topo' ? 3 : s.kind === 'quadra' || s.kind === 'valao' ? 4 : 6;
      for (let k = 0; k < count; k++) {
        const ang = (k / count) * Math.PI * 2 + rnd() * 0.5;
        const rad = 0.42 + rnd() * 0.72;
        const isTank = k === count - 1 && (s.kind === 'mirante' || s.kind === 'boca' || s.kind === 'residencial');
        const sx = isTank ? 0.24 : 0.32 + rnd() * 0.28;
        const sz = isTank ? 0.24 : 0.32 + rnd() * 0.28;
        const sy = isTank ? 0.32 : 0.32 + rnd() * 0.42 + (s.kind === 'boca' ? 0.16 : 0);
        this.miniHouses.push({
          sectorIdx: idx,
          ox: Math.cos(ang) * rad,
          oy: 0,
          oz: Math.sin(ang) * rad,
          sx,
          sy,
          sz,
          expandable: !isTank && k % 2 === 0,
          color: isTank ? PAL.tank : brickTones[Math.floor(rnd() * brickTones.length)],
        });
      }
    });
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    this.housesMesh = new THREE.InstancedMesh(boxGeo, new THREE.MeshLambertMaterial({ color: '#ffffff' }), this.miniHouses.length);
    this.housesMesh.castShadow = true;
    this.housesMesh.receiveShadow = true;
    this.updateHouseMatrices(new Array(graph.sectors.length).fill(0));
    this.miniHouses.forEach((h, i) => this.housesMesh.setColorAt(i, h.color));
    if (this.housesMesh.instanceColor) this.housesMesh.instanceColor.needsUpdate = true;
    this.group.add(this.housesMesh);

    // 4. Sector border / Heat / Selection rings (1 InstancedMesh draw call)
    const ringGeo = new THREE.RingGeometry(1.56, 1.76, 6);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      toneMapped: false,
    });
    this.ringMesh = new THREE.InstancedMesh(ringGeo, ringMat, graph.sectors.length);
    graph.sectors.forEach((s, i) => {
      const c = this.sectorCenters[i];
      this.tmpMat.makeTranslation(c.x, c.y + 0.03, c.z);
      this.ringMesh.setMatrixAt(i, this.tmpMat);
      this.ringMesh.setColorAt(i, s.startOwner ? FACTION_COLOR[s.startOwner] : NEUTRAL_COLOR);
    });
    this.ringMesh.instanceMatrix.needsUpdate = true;
    if (this.ringMesh.instanceColor) this.ringMesh.instanceColor.needsUpdate = true;
    this.group.add(this.ringMesh);

    // 5. Animated Rio pipas (diamond kites) over owned sectors (1 InstancedMesh + 1 LineSegments)
    const kiteGeo = new THREE.PlaneGeometry(0.44, 0.56);
    // Diamond rotation baked into geometry
    kiteGeo.rotateZ(Math.PI / 4);
    const kiteMat = new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide, toneMapped: false });
    this.kiteMesh = new THREE.InstancedMesh(kiteGeo, kiteMat, graph.sectors.length);
    this.group.add(this.kiteMesh);

    this.kiteLinePos = new Float32Array(graph.sectors.length * 6);
    this.kiteLineGeo = new THREE.BufferGeometry();
    this.kiteLineGeo.setAttribute('position', new THREE.BufferAttribute(this.kiteLinePos, 3));
    const kiteLines = new THREE.LineSegments(
      this.kiteLineGeo,
      new THREE.LineBasicMaterial({ color: '#d8d4cc', transparent: true, opacity: 0.45 }),
    );
    this.group.add(kiteLines);

    // 6. Typed sector links (1 LineSegments draw call)
    this.linkLines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, toneMapped: false }),
    );
    this.rebuildLinks(null);
    this.group.add(this.linkLines);

    // 7. Queued strategic order arrows (1 LineSegments draw call)
    this.orderLines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false }),
    );
    this.group.add(this.orderLines);

    this.update(0);
    // Count actual renderable children for budget testing
    this.drawCalls = this.group.children.length;
  }

  private buildHillside(rnd: () => number): THREE.BufferGeometry {
    const b = new Builder();
    const earth = new THREE.Color('#2b251f');
    const earthDark = new THREE.Color('#1d1915');
    const asfalto = new THREE.Color('#23252b');
    const valaoCol = new THREE.Color('#141c24');
    const mata = PAL.mata;

    // Wide Asfalto base slab at the south edge
    b.box(-14, -1.2, 6.2, 14, 0.0, 12.2, asfalto, earthDark);
    // Stepped hillside body rising tier by tier toward the summit
    b.box(-12.5, -1.2, 1.8, 12.5, 1.15, 7.2, earth, earthDark);
    b.box(-11.5, -1.2, -2.5, 11.5, 2.35, 2.4, earth, earthDark);
    b.box(-10.2, -1.2, -6.8, 10.2, 3.55, -2.0, earth, earthDark);
    b.box(-6.8, -1.2, -11.0, 6.8, 4.75, -6.2, earth, earthDark);

    // Valão dark drainage crease cutting across mid-hill
    b.box(-5.2, 1.8, -0.35, 5.2, 2.42, 0.55, valaoCol, valaoCol);

    // Lush stepped Mata tree wall behind the Topo crest
    for (let x = -11; x <= 11; x += 1.6) {
      const h = 5.4 + rnd() * 2.2;
      const baseMata = mata[Math.floor(rnd() * mata.length)];
      const shade = baseMata.clone().multiplyScalar(0.85 + rnd() * 0.3);
      b.box(x - 0.85, 2.2, -12.8 + rnd() * 1.4, x + 0.85, h, -9.6, shade, shade);
    }

    // Iconic radio antenna tower on Topo da Antena
    const topoIdx = this.sectorIndexById.get('topo');
    if (topoIdx !== undefined) {
      const tc = this.sectorCenters[topoIdx];
      const mast = new THREE.Color('#9ea4b0');
      const beacon = new THREE.Color('#ff5544');
      b.box(tc.x - 0.08, tc.y, tc.z - 0.08, tc.x + 0.08, tc.y + 2.1, tc.z + 0.08, mast, mast);
      b.box(tc.x - 0.45, tc.y + 1.55, tc.z - 0.04, tc.x + 0.45, tc.y + 1.62, tc.z + 0.04, mast, mast);
      b.box(tc.x - 0.12, tc.y + 2.08, tc.z - 0.12, tc.x + 0.12, tc.y + 2.28, tc.z + 0.12, beacon, beacon);
    }

    return b.geometry();
  }

  private updateHouseMatrices(puxadinhos: readonly number[]): void {
    this.miniHouses.forEach((h, i) => {
      const c = this.sectorCenters[h.sectorIdx];
      const extra = h.expandable ? (puxadinhos[h.sectorIdx] ?? 0) * 0.24 : 0;
      const sy = h.sy + extra;
      this.tmpPos.set(c.x + h.ox, c.y + sy * 0.5, c.z + h.oz);
      this.tmpQuat.identity();
      this.tmpScale.set(h.sx, sy, h.sz);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.housesMesh.setMatrixAt(i, this.tmpMat);
    });
    this.housesMesh.instanceMatrix.needsUpdate = true;
  }

  private rebuildLinks(viewer: FactionId | null, state?: MorroState): void {
    const pos: number[] = [];
    const col: number[] = [];
    const ownsTopo = viewer && state ? state.sectors['topo']?.owner === viewer : true;

    for (const l of this.graph.links) {
      // Hidden Trilhas da Mata only render if viewer owns Topo or one of the linked endpoints
      if (l.hidden && viewer && state && !ownsTopo) {
        const ownsEnd = state.sectors[l.a]?.owner === viewer || state.sectors[l.b]?.owner === viewer;
        if (!ownsEnd) continue;
      }
      const ia = this.sectorIndexById.get(l.a);
      const ib = this.sectorIndexById.get(l.b);
      if (ia === undefined || ib === undefined) continue;
      const a = this.sectorCenters[ia];
      const b = this.sectorCenters[ib];
      const lift = l.kind === 'laje' ? 0.55 : l.kind === 'trilha' ? 0.35 : 0.14;
      const c = LINK_COLOR[l.kind];
      // Two-segment slight arch over the hillside
      const mx = (a.x + b.x) * 0.5;
      const my = Math.max(a.y, b.y) * 0.5 + Math.min(a.y, b.y) * 0.5 + lift + 0.22;
      const mz = (a.z + b.z) * 0.5;
      pos.push(a.x, a.y + lift, a.z, mx, my, mz, mx, my, mz, b.x, b.y + lift, b.z);
      for (let k = 0; k < 4; k++) col.push(c.r, c.g, c.b);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.linkLines.geometry.dispose();
    this.linkLines.geometry = geo;
  }

  /** Sync visual ownership, Heat, Ocupação, Puxadinho height, selected ring, and queued order arrows. */
  sync(
    state: MorroState,
    opts: { viewer?: FactionId | null; selectedSectorId?: string | null; orders?: readonly StrategicOrder[] } = {},
  ): void {
    this.selectedSectorId = opts.selectedSectorId ?? null;
    const puxadinhos: number[] = [];

    this.graph.sectors.forEach((def, i) => {
      const st = state.sectors[def.id];
      const occupied = st.occupiedUntilTurn >= state.turn;
      this.sectorOccupied[i] = occupied;
      this.sectorHeat[i] = st.heat;
      this.kiteOwner[i] = occupied ? null : st.owner;
      puxadinhos.push(st.puxadinho);

      const baseCol = occupied
        ? OCCUPIED_COLOR
        : st.owner
          ? FACTION_COLOR[st.owner]
          : NEUTRAL_COLOR;
      // Subtle warm glow tint on terrace when Heat is critical (60+)
      this.tmpColor.copy(baseCol);
      if (!occupied && st.heat >= 60) {
        this.tmpColor.lerp(new THREE.Color('#d94626'), Math.min(0.45, (st.heat - 55) / 80));
      }
      this.terraceMesh.setColorAt(i, this.tmpColor);

      const selected = def.id === this.selectedSectorId;
      const ringCol = selected
        ? new THREE.Color('#ffd666')
        : occupied
          ? new THREE.Color('#ff4d4d')
          : st.owner
            ? FACTION_COLOR[st.owner].clone().offsetHSL(0, 0.08, 0.14)
            : new THREE.Color('#807d75');
      this.ringMesh.setColorAt(i, ringCol);
    });

    if (this.terraceMesh.instanceColor) this.terraceMesh.instanceColor.needsUpdate = true;
    if (this.ringMesh.instanceColor) this.ringMesh.instanceColor.needsUpdate = true;

    this.updateHouseMatrices(puxadinhos);
    this.rebuildLinks(opts.viewer ?? null, state);
    this.rebuildOrderArrows(opts.orders ?? []);
  }

  private rebuildOrderArrows(orders: readonly StrategicOrder[]): void {
    const pos: number[] = [];
    const col: number[] = [];
    for (const o of orders) {
      if (o.type !== 'move' && o.type !== 'baque') continue;
      const ia = this.sectorIndexById.get(o.from);
      const ib = this.sectorIndexById.get(o.to);
      if (ia === undefined || ib === undefined) continue;
      const a = this.sectorCenters[ia];
      const b = this.sectorCenters[ib];
      const c = o.type === 'baque' ? ORDER_BAQUE_COLOR : ORDER_MOVE_COLOR;
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5 + 1.25;
      const mz = (a.z + b.z) * 0.5;
      // Arched trajectory + arrowhead chevrons near destination
      pos.push(a.x, a.y + 0.55, a.z, mx, my, mz, mx, my, mz, b.x, b.y + 0.65, b.z);
      for (let k = 0; k < 4; k++) col.push(c.r, c.g, c.b);
      const dx = b.x - mx;
      const dz = b.z - mz;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      const tipX = b.x;
      const tipY = b.y + 0.65;
      const tipZ = b.z;
      pos.push(
        tipX, tipY, tipZ, tipX - ux * 0.55 - uz * 0.3, tipY + 0.18, tipZ - uz * 0.55 + ux * 0.3,
        tipX, tipY, tipZ, tipX - ux * 0.55 + uz * 0.3, tipY + 0.18, tipZ - uz * 0.55 - ux * 0.3,
      );
      for (let k = 0; k < 4; k++) col.push(c.r, c.g, c.b);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.orderLines.geometry.dispose();
    this.orderLines.geometry = geo;
  }

  /** Animate Rio pipas swaying over owned sectors and gentle pulse on selected/hot rings. */
  update(t: number): void {
    this.graph.sectors.forEach((_s, i) => {
      const c = this.sectorCenters[i];
      const owner = this.kiteOwner[i];
      if (!owner) {
        this.tmpScale.set(0, 0, 0);
        this.tmpMat.compose(c, this.tmpQuat.identity(), this.tmpScale);
        this.kiteMesh.setMatrixAt(i, this.tmpMat);
        this.kiteLinePos.set([c.x, c.y, c.z, c.x, c.y, c.z], i * 6);
        return;
      }
      const phase = i * 1.37;
      const kx = c.x + Math.sin(t * 1.15 + phase) * 0.42;
      const ky = c.y + 2.05 + Math.sin(t * 1.8 + phase * 1.7) * 0.22;
      const kz = c.z + Math.cos(t * 0.95 + phase) * 0.28;
      this.tmpPos.set(kx, ky, kz);
      this.tmpEuler.set(-0.25, Math.sin(t * 0.8 + phase) * 0.45, Math.cos(t * 1.4 + phase) * 0.22);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpScale.set(1, 1, 1);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.kiteMesh.setMatrixAt(i, this.tmpMat);
      this.kiteMesh.setColorAt(i, FACTION_COLOR[owner].clone().offsetHSL(0, 0.1, 0.18));
      this.kiteLinePos.set([c.x, c.y + 0.35, c.z, kx, ky - 0.15, kz], i * 6);
    });
    this.kiteMesh.instanceMatrix.needsUpdate = true;
    if (this.kiteMesh.instanceColor) this.kiteMesh.instanceColor.needsUpdate = true;
    (this.kiteLineGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  /** Raycast screen NDC (-1..1) onto the 12 sector terraces. Returns sector id or null. */
  pickSector(ndcX: number, ndcY: number, camera: THREE.Camera): string | null {
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
    const hits = this.raycaster.intersectObject(this.terraceMesh, false);
    if (hits.length === 0 || hits[0].instanceId === undefined) return null;
    return this.graph.sectors[hits[0].instanceId]?.id ?? null;
  }

  /** World center of a sector by id (for camera dive or DOM label projection). */
  sectorPosition(sectorId: string, out = new THREE.Vector3()): THREE.Vector3 {
    const idx = this.sectorIndexById.get(sectorId);
    if (idx === undefined) return out.set(0, 2, 0);
    return out.copy(this.sectorCenters[idx]);
  }

  /** Recommended strategic overview camera pose for framing the full 12-sector hillside. */
  overviewPose(): { position: THREE.Vector3; target: THREE.Vector3 } {
    return {
      position: new THREE.Vector3(0.5, 16.5, 22.5),
      target: new THREE.Vector3(0, 2.6, -0.5),
    };
  }

  /** Start the smooth strategic → tactical dive into a sector. */
  diveTo(
    sectorId: string,
    camera: THREE.PerspectiveCamera,
    controlsTarget: THREE.Vector3,
    onDone: () => void,
  ): void {
    const center = this.sectorPosition(sectorId);
    this.dive.start(sectorId, center, camera.position, controlsTarget, camera.fov, onDone);
  }

  /** Utility: resolve adjacent link between two sectors (used by UI when dragging orders). */
  linkBetween(fromId: string, toId: string): string | null {
    for (const l of this.graph.links) {
      if (linkOtherEnd(l, fromId) === toId) return l.id;
    }
    return null;
  }

  dispose(): void {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (m.material) {
        if (Array.isArray(m.material)) m.material.forEach((x) => x.dispose());
        else m.material.dispose();
      }
    });
  }
}
