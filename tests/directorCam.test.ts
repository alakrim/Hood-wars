import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Battle, buildGrid, type BattleEvent } from '../src/sim/index';
import { KITS } from '../src/content/kits';
import { UMA_LAJE } from '../src/content/maps/umaLaje';
import { aiAttackPlan, defensePlan } from '../src/content/plans';
import {
  DirectorCam,
  DirectorPlanner,
  LULL_REFRAME_DELAY,
  MIN_CUT_LOCK,
  shotForEvent,
} from '../src/render/directorCam';
import type { Stage } from '../src/render/stage';

function makeStubStage(): { stage: Stage; fireControlStart(): void } {
  const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 400);
  camera.position.set(10, 12, 20);
  const listeners = new Map<string, Set<() => void>>();
  const controls = {
    target: new THREE.Vector3(0, 2, -1),
    minDistance: 7,
    maxDistance: 38,
    minPolarAngle: 0.25,
    maxPolarAngle: 1.22,
    addEventListener(type: string, fn: () => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: () => void) {
      listeners.get(type)?.delete(fn);
    },
  };
  const g = buildGrid(UMA_LAJE);
  const coords = {
    wx: (cx: number) => cx - g.w / 2,
    wz: (cy: number) => g.h / 2 - cy,
    node: (idx: number, out = new THREE.Vector3()) => {
      const n = g.nodes[idx];
      return out.set(n.cx - g.w / 2, n.level, g.h / 2 - n.cy);
    },
  };
  const stage = { camera, controls, world: { coords } } as unknown as Stage;
  return {
    stage,
    fireControlStart() {
      for (const fn of listeners.get('start') ?? []) fn();
    },
  };
}

describe('A13 Director Cam', () => {
  const grid = buildGrid(UMA_LAJE);
  const atk = aiAttackPlan(grid, 'becos');
  const def = defensePlan(grid, 'defesaElastica');

  it('frames rojões, routs, rescues, and Momentos with proper priority and anti-whiplash lock', () => {
    const b = new Battle({ grid, kits: KITS, atk, def, seed: 7 });
    const ownHero = b.soldiers.find((s) => s.side === 'atk' && s.hero)!;
    const ownOlheiro = b.soldiers.find((s) => s.side === 'atk' && s.kit.id === 'olheiro') ?? b.soldiers[0];
    const planner = new DirectorPlanner();

    // 1. Rojão (call) frames the caller.
    const callEv: BattleEvent = { t: 'call', tick: 10, side: 'atk', call: 'avanca', squad: ownHero.squad, olheiro: ownOlheiro.id };
    const s1 = planner.consider(b, callEv, 'atk', 1.0);
    expect(s1?.kind).toBe('rojao');
    expect(planner.current?.kind).toBe('rojao');

    // 2. Equal-priority rout during hold does NOT cut away mid-rojão.
    const routEv: BattleEvent = { t: 'rout', tick: 15, squad: ownHero.squad };
    expect(planner.consider(b, routEv, 'atk', 1.5)).toBeNull();
    expect(planner.current?.kind).toBe('rojao');

    // 3. Higher-priority Momento inside MIN_CUT_LOCK queues in pending, then promotes once lock clears.
    const momEv: BattleEvent = { t: 'momento', tick: 18, side: 'atk', soldier: ownHero.id, momento: 'pulaLaje' };
    expect(planner.consider(b, momEv, 'atk', 1.2)).toBeNull();
    expect(planner.pending?.kind).toBe('momento');

    const promoted = planner.tick(b, 'atk', 1.0 + MIN_CUT_LOCK + 0.05);
    expect(promoted?.kind).toBe('momento');
    expect(planner.current?.soldierId).toBe(ownHero.id);

    // 4. After Momento hold expires, a hero rescue takes the frame.
    const afterMomento = planner.current!.until + 0.1;
    const rescueEv: BattleEvent = { t: 'heroSaved', tick: 200, soldier: ownHero.id };
    const sRescue = planner.consider(b, rescueEv, 'atk', afterMomento);
    expect(sRescue?.kind).toBe('rescue');
    expect(planner.current?.soldierId).toBe(ownHero.id);

    // 5. After rescue hold + lull delay, planner picks an active lull shot.
    const afterLull = planner.current!.until + LULL_REFRAME_DELAY + 0.1;
    const lull = planner.tick(b, 'atk', afterLull);
    expect(lull?.kind).toBe('action');
  });

  it('respects fog of war in live view while framing public rojões and replay events', () => {
    const b = new Battle({ grid, kits: KITS, atk, def, seed: 11 });
    const hiddenEnemyHero = b.soldiers.find((s) => s.side === 'def' && s.hero && b.spotted.atk[s.id] === 0);
    expect(hiddenEnemyHero).toBeDefined();

    const hiddenMom: BattleEvent = { t: 'momento', tick: 1, side: 'def', soldier: hiddenEnemyHero!.id, momento: 'muralha' };
    // Live attacker must NOT peek at an unspotted defender's Momento.
    expect(shotForEvent(b, hiddenMom, 'atk', 1, 0)).toBeNull();
    // Replay viewer (null) sees both sides.
    expect(shotForEvent(b, hiddenMom, null, 1, 0)?.kind).toBe('momento');

    // Enemy rojões are visible in the sky even when the caller is hidden.
    const enemyRojao: BattleEvent = { t: 'call', tick: 2, side: 'def', call: 'segura', squad: hiddenEnemyHero!.squad, olheiro: -1 };
    expect(shotForEvent(b, enemyRojao, 'atk', 2, 0)?.kind).toBe('rojao');
  });

  it('defaults off, toggles cleanly, steers camera inside control limits, and hands back on user touch', () => {
    const b = new Battle({ grid, kits: KITS, atk, def, seed: 5 });
    const ownHero = b.soldiers.find((s) => s.side === 'atk' && s.hero)!;
    const { stage, fireControlStart } = makeStubStage();
    const onChange = vi.fn();
    const cam = new DirectorCam(stage, { onChange });

    // Starts off (e.g., during deploy).
    expect(cam.enabled).toBe(false);
    const startPos = stage.camera.position.clone();
    cam.onEvent(b, { t: 'momento', tick: 5, side: 'atk', soldier: ownHero.id, momento: 'pulaLaje' }, 'atk', 1);
    cam.update(b, 0, 'atk', 0.1, 1.1);
    expect(stage.camera.position.equals(startPos)).toBe(true);

    // Toggle on -> frames the Momento, tightens lens, stays inside OrbitControls limits.
    expect(cam.toggle()).toBe(true);
    expect(onChange).toHaveBeenLastCalledWith(true);
    cam.onEvent(b, { t: 'momento', tick: 6, side: 'atk', soldier: ownHero.id, momento: 'pulaLaje' }, 'atk', 2);
    for (let i = 0; i < 30; i++) cam.update(b, 0, 'atk', 0.05, 2 + i * 0.05);
    expect(stage.camera.position.equals(startPos)).toBe(false);
    expect(stage.camera.fov).toBeLessThan(38);
    const dist = stage.camera.position.distanceTo(stage.controls.target);
    expect(dist).toBeGreaterThanOrEqual(stage.controls.minDistance - 0.5);
    expect(dist).toBeLessThanOrEqual(stage.controls.maxDistance + 0.5);

    // Any user touch/drag on OrbitControls immediately hands control straight back and restores base FOV.
    fireControlStart();
    expect(cam.enabled).toBe(false);
    expect(onChange).toHaveBeenLastCalledWith(false);
    expect(stage.camera.fov).toBe(38);

    // After handback, further updates do not fight the user's camera.
    const manualPos = stage.camera.position.clone();
    cam.update(b, 0, 'atk', 0.1, 5);
    expect(stage.camera.position.equals(manualPos)).toBe(true);

    cam.dispose();
  });

  it('never touches battle.rng or changes simulation outcomes', () => {
    const a = new Battle({ grid, kits: KITS, atk, def, seed: 21 });
    const b = new Battle({ grid, kits: KITS, atk, def, seed: 21 });
    const planner = new DirectorPlanner();

    while (!a.result) {
      a.step();
      a.drainEvents();
    }
    while (!b.result) {
      b.step();
      const now = b.tick / 30;
      for (const ev of b.drainEvents()) planner.consider(b, ev, 'atk', now);
      planner.tick(b, 'atk', now);
    }
    expect(b.hash()).toBe(a.hash());
  });
});
