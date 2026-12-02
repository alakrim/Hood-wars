import * as THREE from 'three';
import type { Battle, BattleEvent, Soldier } from '../sim/battle';
import type { Side } from '../sim/types';
import type { Stage } from './stage';
import { soldierPos } from './units';

/**
 * Documentary Director Cam (PLAN A13, design bible §11 & §13).
 *
 * Purely visual and read-only on the battle (never touches `battle.rng` or sim state).
 * - Toggleable during battle; always off during deploy and refacing.
 * - Frames dramatic beats: Momentos, hero rescues/downs, rojões (calls), routs, Ponto flips and reinforcements,
 *   drifting to active skirmishes during lulls.
 * - Documentary feel: slightly longer lens pull, gentle handheld sway, smooth damped tracking of moving squads.
 * - Any touch, drag, pinch or wheel gesture on the 3D view hands control straight back to the player.
 */

export type DirectorCueKind =
  | 'momento'
  | 'rescue'
  | 'heroDown'
  | 'rojao'
  | 'rout'
  | 'reforco'
  | 'ponto'
  | 'action';

export interface DirectorShot {
  kind: DirectorCueKind;
  priority: number;
  /** World-space focus point (used when no live subject is tracked, or as fallback). */
  focus: { x: number; y: number; z: number };
  /** Optional live soldier id to follow smoothly while active. */
  soldierId?: number;
  /** Optional live squad index to follow smoothly while active. */
  squadIdx?: number;
  /** Camera orbit distance (clamped to OrbitControls limits). */
  dist: number;
  /** Camera polar angle in radians (higher = lower, more street-level angle). */
  polar: number;
  /** Preferred azimuth offset in radians relative to the uphill (+Z→-Z) viewing axis. */
  azimuth: number;
  /** Lens pull in degrees relative to the stage's base FOV (negative = tighter telephoto). */
  fovDelta: number;
  /** Vertical target offset (positive lifts aim toward the sky for rojões). */
  lookUpY: number;
  /** Seconds when this shot began and when its hold expires. */
  startedAt: number;
  until: number;
}

export interface DirectorStyle {
  priority: number;
  hold: number;
  dist: number;
  polar: number;
  fovDelta: number;
  lookUpY: number;
}

export const DIRECTOR_STYLES: Readonly<Record<DirectorCueKind, DirectorStyle>> = {
  momento: { priority: 5, hold: 3.2, dist: 8.8, polar: 1.06, fovDelta: -5, lookUpY: 0.45 },
  rescue: { priority: 4, hold: 2.9, dist: 9.4, polar: 1.04, fovDelta: -4, lookUpY: 0.4 },
  heroDown: { priority: 4, hold: 2.7, dist: 9.8, polar: 1.02, fovDelta: -4, lookUpY: 0.35 },
  rojao: { priority: 3, hold: 2.6, dist: 12.6, polar: 1.12, fovDelta: -2, lookUpY: 1.25 },
  rout: { priority: 3, hold: 2.6, dist: 11.8, polar: 1.0, fovDelta: -3, lookUpY: 0.4 },
  reforco: { priority: 2, hold: 2.3, dist: 13.0, polar: 0.96, fovDelta: -2, lookUpY: 0.4 },
  ponto: { priority: 2, hold: 2.2, dist: 13.6, polar: 0.92, fovDelta: -1, lookUpY: 0.4 },
  action: { priority: 1, hold: 4.2, dist: 14.4, polar: 0.94, fovDelta: 0, lookUpY: 0.35 },
};

/** Minimum seconds between cuts even when a higher-priority beat arrives (prevents strobe cuts). */
export const MIN_CUT_LOCK = 0.6;
/** Seconds after a shot expires before the camera drifts to an active lull subject. */
export const LULL_REFRAME_DELAY = 1.4;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

function visibleSoldier(b: Battle, s: Soldier, viewer: Side | null): boolean {
  if (s.node < 0 || s.status === 'reserve' || s.status === 'fled' || s.status === 'evacuated') return false;
  if (viewer === null || s.side === viewer) return true;
  if (s.status === 'dead') return false;
  return b.spotted[viewer][s.id] === 1;
}

function nodeWorld(b: Battle, nodeIdx: number): { x: number; y: number; z: number } {
  const n = b.g.nodes[nodeIdx];
  return { x: n.cx - b.g.w / 2, y: n.level, z: b.g.h / 2 - n.cy };
}

function squadWorldCenter(b: Battle, squadIdx: number, viewer: Side | null): { x: number; y: number; z: number } | null {
  const q = b.squads[squadIdx];
  if (!q) return null;
  let sx = 0;
  let sy = 0;
  let sz = 0;
  let count = 0;
  for (const id of q.soldiers) {
    const s = b.soldiers[id];
    if (!visibleSoldier(b, s, viewer)) continue;
    const p = nodeWorld(b, s.node);
    sx += p.x;
    sy += p.y;
    sz += p.z;
    count++;
  }
  if (!count) return null;
  return { x: sx / count, y: sy / count, z: sz / count };
}

function sideWorldCenter(b: Battle, side: Side, viewer: Side | null): { x: number; y: number; z: number } | null {
  let sx = 0;
  let sy = 0;
  let sz = 0;
  let count = 0;
  for (const s of b.soldiers) {
    if (s.side !== side || !visibleSoldier(b, s, viewer)) continue;
    const p = nodeWorld(b, s.node);
    sx += p.x;
    sy += p.y;
    sz += p.z;
    count++;
  }
  if (!count) return null;
  return { x: sx / count, y: sy / count, z: sz / count };
}

function pontoWorldCenter(b: Battle): { x: number; y: number; z: number } {
  const nodes = b.g.pontoNodes;
  if (!nodes.length) return { x: 0, y: 2, z: 0 };
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (const n of nodes) {
    const p = nodeWorld(b, n);
    sx += p.x;
    sy += p.y;
    sz += p.z;
  }
  return { x: sx / nodes.length, y: sy / nodes.length, z: sz / nodes.length };
}

/**
 * Pure event → candidate shot mapper (no WebGL / DOM needed).
 * Respects `viewer` fog-of-war in live play (`viewer = null` in replay sees both sides).
 */
export function shotForEvent(
  b: Battle,
  ev: BattleEvent,
  viewer: Side | null,
  now: number,
  cutIndex: number,
): DirectorShot | null {
  // Alternate gentle left/right documentary azimuths so consecutive cuts feel composed, never static.
  const azim = cutIndex % 2 === 0 ? 0.32 : -0.34;
  const make = (
    kind: DirectorCueKind,
    focus: { x: number; y: number; z: number },
    extra: Partial<Pick<DirectorShot, 'soldierId' | 'squadIdx' | 'azimuth'>> = {},
  ): DirectorShot => {
    const st = DIRECTOR_STYLES[kind];
    return {
      kind,
      priority: st.priority,
      focus,
      dist: st.dist,
      polar: st.polar,
      azimuth: extra.azimuth ?? azim,
      fovDelta: st.fovDelta,
      lookUpY: st.lookUpY,
      startedAt: now,
      until: now + st.hold,
      ...extra,
    };
  };

  switch (ev.t) {
    case 'momento': {
      const s = b.soldiers[ev.soldier];
      if (!s || !visibleSoldier(b, s, viewer)) return null;
      return make('momento', nodeWorld(b, s.node), { soldierId: s.id });
    }
    case 'heroSaved': {
      const s = b.soldiers[ev.soldier];
      if (!s || !visibleSoldier(b, s, viewer)) return null;
      return make('rescue', nodeWorld(b, s.node), { soldierId: s.id });
    }
    case 'heroDown': {
      const s = b.soldiers[ev.soldier];
      if (!s || !visibleSoldier(b, s, viewer)) return null;
      return make('heroDown', nodeWorld(b, s.node), { soldierId: s.id });
    }
    case 'call': {
      // Rojões explode high over the block and are visible to everyone on the morro.
      if (ev.olheiro >= 0) {
        const s = b.soldiers[ev.olheiro];
        if (s && s.node >= 0) {
          return make('rojao', nodeWorld(b, s.node), { soldierId: visibleSoldier(b, s, viewer) ? s.id : undefined });
        }
      }
      const fromSq = ev.squad >= 0 ? squadWorldCenter(b, ev.squad, null) : null;
      const fromSide = fromSq ?? sideWorldCenter(b, ev.side, null);
      if (!fromSide) return null;
      return make('rojao', fromSide, { squadIdx: ev.squad >= 0 ? ev.squad : undefined });
    }
    case 'rout': {
      const center = squadWorldCenter(b, ev.squad, viewer);
      if (!center) return null;
      return make('rout', center, { squadIdx: ev.squad });
    }
    case 'reforcoArrived': {
      if (viewer !== null && ev.side !== viewer) return null;
      const center = sideWorldCenter(b, ev.side, viewer);
      if (!center) return null;
      return make('reforco', center);
    }
    case 'ponto': {
      if (ev.state === 'empty') return null;
      return make('ponto', pontoWorldCenter(b));
    }
    default:
      return null;
  }
}

/** Pick an interesting active squad during quiet stretches (prefer recent shooters, then heroes, then Ponto). */
export function pickLullShot(b: Battle, viewer: Side | null, now: number, cutIndex: number): DirectorShot {
  const azim = cutIndex % 2 === 0 ? 0.24 : -0.26;
  const st = DIRECTOR_STYLES.action;
  let best: Soldier | null = null;
  let bestScore = -Infinity;

  for (const s of b.soldiers) {
    if (s.status !== 'active' || !visibleSoldier(b, s, viewer)) continue;
    const recentFire = Math.max(0, 120 - (b.tick - s.lastFired));
    const heroBonus = s.hero ? 35 : 0;
    const ownBonus = viewer !== null && s.side === viewer ? 15 : 0;
    const score = recentFire + heroBonus + ownBonus;
    if (score > bestScore) {
      bestScore = score;
      best = s;
    }
  }

  if (best) {
    return {
      kind: 'action',
      priority: st.priority,
      focus: nodeWorld(b, best.node),
      squadIdx: best.squad,
      dist: st.dist,
      polar: st.polar,
      azimuth: azim,
      fovDelta: st.fovDelta,
      lookUpY: st.lookUpY,
      startedAt: now,
      until: now + st.hold,
    };
  }
  return {
    kind: 'action',
    priority: st.priority,
    focus: pontoWorldCenter(b),
    dist: st.dist,
    polar: st.polar,
    azimuth: azim,
    fovDelta: st.fovDelta,
    lookUpY: st.lookUpY,
    startedAt: now,
    until: now + st.hold,
  };
}

/**
 * Pure shot scheduler (state machine): manages shot holds, priority interrupts, minimum cut lock,
 * and pending promotion without any Three.js or DOM dependency.
 */
export class DirectorPlanner {
  current: DirectorShot | null = null;
  pending: DirectorShot | null = null;
  private cutIndex = 0;

  reset(): void {
    this.current = null;
    this.pending = null;
    this.cutIndex = 0;
  }

  /** Offer a battle event; updates `current` or queues in `pending` if a cut lock is active. */
  consider(b: Battle, ev: BattleEvent, viewer: Side | null, now: number): DirectorShot | null {
    const candidate = shotForEvent(b, ev, viewer, now, this.cutIndex);
    if (!candidate) return null;
    return this.propose(candidate, now);
  }

  /** Propose a pre-built shot according to priority and hold/lock timing. */
  propose(candidate: DirectorShot, now: number): DirectorShot | null {
    const cur = this.current;
    if (!cur || now >= cur.until) {
      this.activate(candidate, now);
      return this.current;
    }
    if (candidate.priority > cur.priority) {
      if (now - cur.startedAt >= MIN_CUT_LOCK) {
        this.activate(candidate, now);
        return this.current;
      }
      if (!this.pending || candidate.priority >= this.pending.priority) {
        this.pending = candidate;
      }
    }
    return null;
  }

  /** Advance planner clock: promote queued high-priority beats once lock clears, or reframe on quiet lulls. */
  tick(b: Battle, viewer: Side | null, now: number): DirectorShot | null {
    if (this.pending && this.current && now - this.current.startedAt >= MIN_CUT_LOCK) {
      const next = this.pending;
      this.pending = null;
      this.activate(next, now);
      return this.current;
    }
    if (!this.current || now >= this.current.until + LULL_REFRAME_DELAY) {
      const lull = pickLullShot(b, viewer, now, this.cutIndex);
      this.activate(lull, now);
      return this.current;
    }
    return null;
  }

  private activate(shot: DirectorShot, now: number): void {
    const hold = DIRECTOR_STYLES[shot.kind].hold;
    this.current = { ...shot, startedAt: now, until: now + hold };
    this.pending = null;
    this.cutIndex++;
  }
}

export interface DirectorCamOptions {
  /** Called whenever enabled state changes (including immediate handback on user touch/drag). */
  onChange?: (enabled: boolean) => void;
}

/**
 * Three.js camera driver wrapping `DirectorPlanner`.
 * Shares the Stage's `PerspectiveCamera` and `OrbitControls`, never fighting user input.
 */
export class DirectorCam {
  readonly planner = new DirectorPlanner();
  private _enabled = false;
  private onChange?: (enabled: boolean) => void;
  private desiredTarget = new THREE.Vector3();
  private desiredPos = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private spherical = new THREE.Spherical();
  private onControlStart: () => void;

  constructor(private stage: Stage, opts: DirectorCamOptions = {}) {
    this.onChange = opts.onChange;
    // OrbitControls fires 'start' on the very first touch, mouse drag, or wheel interaction on the canvas,
    // never on programmatic controls.update() calls: guaranteed zero-latency handback.
    this.onControlStart = () => {
      if (this._enabled) this.handback();
    };
    this.stage.controls.addEventListener('start', this.onControlStart);
  }

  get enabled(): boolean {
    return this._enabled;
  }

  /** Toggle Director Cam on or off. Safe during battle; callers keep it off during deploy/refacing. */
  setEnabled(on: boolean): void {
    if (this._enabled === on) return;
    this._enabled = on;
    if (!on) {
      this.planner.reset();
      this.restoreFov();
    }
    this.onChange?.(on);
  }

  toggle(): boolean {
    this.setEnabled(!this._enabled);
    return this._enabled;
  }

  /** Immediate release back to manual camera control on user touch/drag. */
  handback(): void {
    if (!this._enabled) return;
    this._enabled = false;
    this.planner.reset();
    this.restoreFov();
    this.onChange?.(false);
  }

  /** Feed a drained sim event; ignored when disabled. */
  onEvent(b: Battle, ev: BattleEvent, viewer: Side | null, now: number): void {
    if (!this._enabled) return;
    this.planner.consider(b, ev, viewer, now);
  }

  /** Smoothly steer the documentary lens toward the active shot. No-op when disabled. */
  update(b: Battle, alpha: number, viewer: Side | null, dt: number, now: number): void {
    if (!this._enabled) return;
    this.planner.tick(b, viewer, now);
    const shot = this.planner.current;
    if (!shot) return;

    this.resolveTarget(b, alpha, viewer, shot, this.desiredTarget);
    // Subtle handheld documentary breathing sway (never fights readability).
    this.desiredTarget.x += Math.sin(now * 0.73) * 0.06 + Math.sin(now * 1.61) * 0.025;
    this.desiredTarget.y += shot.lookUpY + Math.cos(now * 0.59) * 0.04;
    this.desiredTarget.z += Math.cos(now * 0.67) * 0.05;

    const c = this.stage.controls;
    const dist = clamp(shot.dist, c.minDistance, c.maxDistance);
    const polar = clamp(shot.polar, c.minPolarAngle, c.maxPolarAngle);
    // Gentle slow documentary drift around the chosen framing angle.
    const azim = shot.azimuth + Math.sin((now - shot.startedAt) * 0.28) * 0.14;
    this.spherical.set(dist, polar, azim);
    this.desiredPos.setFromSpherical(this.spherical).add(this.desiredTarget);
    this.desiredPos.y = Math.max(this.desiredTarget.y + 1.4, this.desiredPos.y);

    const kTarget = 1 - Math.exp(-4.6 * dt);
    const kPos = 1 - Math.exp(-3.4 * dt);
    c.target.lerp(this.desiredTarget, kTarget);
    this.stage.camera.position.lerp(this.desiredPos, kPos);

    const targetFov = clamp(this.baseFov() + shot.fovDelta, 28, 60);
    if (Math.abs(this.stage.camera.fov - targetFov) > 0.05) {
      this.stage.camera.fov += (targetFov - this.stage.camera.fov) * (1 - Math.exp(-4.0 * dt));
      this.stage.camera.updateProjectionMatrix();
    }
  }

  dispose(): void {
    this.stage.controls.removeEventListener('start', this.onControlStart);
    this._enabled = false;
    this.planner.reset();
    this.restoreFov();
  }

  private baseFov(): number {
    return this.stage.camera.aspect < 1 ? 55 : 38;
  }

  private restoreFov(): void {
    const base = this.baseFov();
    if (Math.abs(this.stage.camera.fov - base) > 0.05) {
      this.stage.camera.fov = base;
      this.stage.camera.updateProjectionMatrix();
    }
  }

  private resolveTarget(b: Battle, alpha: number, viewer: Side | null, shot: DirectorShot, out: THREE.Vector3): THREE.Vector3 {
    const coords = this.stage.world.coords;
    if (shot.soldierId !== undefined) {
      const s = b.soldiers[shot.soldierId];
      if (s && s.node >= 0 && (s.status === 'active' || s.status === 'downed') && (viewer === null || s.side === viewer || b.spotted[viewer][s.id] === 1)) {
        return soldierPos(b, s, alpha, coords, out);
      }
    }
    if (shot.squadIdx !== undefined) {
      const q = b.squads[shot.squadIdx];
      if (q) {
        out.set(0, 0, 0);
        let n = 0;
        for (const id of q.soldiers) {
          const s = b.soldiers[id];
          if (!visibleSoldier(b, s, viewer)) continue;
          out.add(soldierPos(b, s, alpha, coords, this.tmp2));
          n++;
        }
        if (n > 0) return out.multiplyScalar(1 / n);
      }
    }
    return out.set(shot.focus.x, shot.focus.y, shot.focus.z);
  }
}
