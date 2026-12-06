import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createCampaign, MORRO_LADEIRA_TORTA, planAiOrders } from '../src/sim/strategic/index';
import { DiveController, easeInOutCubic, PAD_R, sectorWorldPos, StrategicView } from '../src/render/strategic';
import { NOITE } from '../src/render/lighting';
import { TARDE } from '../src/render/timeOfDay';

describe('B2 strategic morro renderer & dive', () => {
  it('builds the 12-sector 3D hillside within the <20 draw call budget and syncs state cleanly', () => {
    const view = new StrategicView(MORRO_LADEIRA_TORTA);
    // 14 objects; with the sky disc and the houses' shadow pass that's 16 scene calls at q=high (budget: 20)
    expect(view.drawCalls).toBeLessThanOrEqual(16);

    const state = createCampaign({ seed: 12 });
    state.sectors['boca-sul'].puxadinho = 2;
    state.sectors['boca-leste'].heat = 75;
    state.sectors['feira'].occupiedUntilTurn = state.turn + 2;
    const orders = planAiOrders(state, 'bonde');

    view.sync(state, { viewer: 'bonde', selectedSectorId: 'boca-sul', orders });
    view.update(1.5);
    view.update(3.2);

    // Elevation increases monotonically with tier (asfalto < topo)
    const ent = sectorWorldPos(MORRO_LADEIRA_TORTA.sectors.find((s) => s.id === 'entrada-sul')!);
    const topo = sectorWorldPos(MORRO_LADEIRA_TORTA.sectors.find((s) => s.id === 'topo')!);
    expect(topo.y).toBeGreaterThan(ent.y + 3);
    expect(topo.z).toBeLessThan(ent.z);

    view.dispose();
  });

  it('picks sectors via raycasting from the overview camera', () => {
    const view = new StrategicView(MORRO_LADEIRA_TORTA);
    const cam = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 400);
    const pose = view.overviewPose();
    cam.position.copy(pose.position);
    cam.lookAt(pose.target);
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();
    view.group.updateMatrixWorld(true);

    // Project Topo's world center into NDC and verify raycast hits 'topo'
    const topoPos = view.sectorPosition('topo');
    const ndc = topoPos.clone().project(cam);
    expect(view.pickSector(ndc.x, ndc.y, cam)).toBe('topo');

    // Empty sky corner returns null
    expect(view.pickSector(-0.98, 0.98, cam)).toBeNull();
    view.dispose();
  });

  it('dives smoothly from overview onto a target sector and fires onDone at completion', () => {
    const dive = new DiveController();
    const cam = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 400);
    cam.position.set(0.5, 16.5, 22.5);
    const target = new THREE.Vector3(0, 2.6, -0.5);
    const dest = new THREE.Vector3(-7.8, 1.8, 4.3);
    const onDone = vi.fn();

    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(0.5)).toBe(0.5);
    expect(easeInOutCubic(1)).toBe(1);

    dive.start('boca-sul', dest, cam.position, target, cam.fov, onDone, 0.8);
    expect(dive.state.active).toBe(true);

    // Mid-dive: camera is closer and lens tightened, callback not yet fired
    dive.update(0.4, cam, target);
    expect(dive.state.active).toBe(true);
    expect(cam.fov).toBeLessThan(38);
    expect(onDone).not.toHaveBeenCalled();

    // Finish dive: reaches target, deactivates, fires onDone once
    dive.update(0.5, cam, target);
    expect(dive.state.active).toBe(false);
    expect(target.distanceTo(dest)).toBeLessThan(0.5);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('C1: plazas sit on their plateaus, and the favela never builds on a plaza', () => {
    const view = new StrategicView(MORRO_LADEIRA_TORTA);
    const centers = MORRO_LADEIRA_TORTA.sectors.map((s) => sectorWorldPos(s));
    for (const c of centers) {
      // the plateau is just under the plaza's paved top, so the plaza reads as a lip, never floats or sinks
      const g = view.ground.at(c.x, c.z);
      expect(g).toBeLessThan(c.y);
      expect(c.y - g).toBeLessThan(0.25);
    }
    expect(view.houseCount).toBeGreaterThan(600);
    for (const h of view.houses) {
      if (h.sector >= 0) continue;
      for (const c of centers) expect(Math.hypot(h.x - c.x, h.z - c.z)).toBeGreaterThan(PAD_R);
    }
    // plaza houses stay on their plaza
    for (const h of view.houses) {
      if (h.sector < 0) continue;
      const c = centers[h.sector];
      expect(Math.hypot(h.x - c.x, h.z - c.z)).toBeLessThan(PAD_R);
    }
    view.dispose();
  });

  it('C1: the layout is deterministic (same morro every boot)', () => {
    const a = new StrategicView(MORRO_LADEIRA_TORTA);
    const b = new StrategicView(MORRO_LADEIRA_TORTA);
    expect(a.houseCount).toBe(b.houseCount);
    expect(a.houses.slice(0, 50).map((h) => [h.x, h.z, h.sy])).toEqual(b.houses.slice(0, 50).map((h) => [h.x, h.z, h.sy]));
    a.dispose();
    b.dispose();
  });

  it('C1: convoys, bailes, Ocupações, orders and the time of day all show on the hill', () => {
    const view = new StrategicView(MORRO_LADEIRA_TORTA);
    const state = createCampaign({ seed: 4 });
    expect(view.live.kombis).toBe(0);
    expect(view.live.orderArcs).toBe(false);

    state.sectors['quadra'].baileUntilTurn = state.turn + 1;
    state.sectors['associacao'].occupiedUntilTurn = state.turn + 2;
    state.convoys = [
      { id: 'cv1', faction: 'bonde', sectorId: 'entrada-sul', destinationId: 'boca-sul', route: ['entrada-sul', 'boca-sul'], rifles: 2, cash: 55, spawnedTurn: 1 },
    ];
    const orders = [
      { type: 'baque' as const, faction: 'bonde' as const, from: 'boca-sul', to: 'feira', linkId: 'l-boca-s-feira', squadIds: [] },
      { type: 'ambush' as const, faction: 'bonde' as const, from: 'boca-sul', convoyId: 'cv1', linkId: 'l-ent-s-boca-s', squadIds: [] },
    ];
    view.sync(state, { viewer: 'bonde', selectedSectorId: 'quadra', orders });
    view.update(2.5);
    expect(view.live.kombis).toBe(1);
    expect(view.live.bailes).toBe(1);
    expect(view.live.searchlights).toBe(1);
    expect(view.live.orderArcs).toBe(true);

    // a rival convoy the bonde can't see stays off the hill
    state.convoys[0].faction = 'firma';
    state.convoys[0].sectorId = 'entrada-leste';
    state.convoys[0].route = ['entrada-leste', 'boca-leste'];
    view.sync(state, { viewer: 'bonde', selectedSectorId: null, orders: [] });
    expect(view.live.kombis).toBe(0);
    expect(view.live.orderArcs).toBe(false);

    view.setPreset(TARDE);
    expect(view.live.night).toBe(false);
    expect(view.live.lit).toBeLessThan(0.2);
    view.setPreset(NOITE);
    expect(view.live.night).toBe(true);
    expect(view.live.lit).toBe(1);
    view.dispose();
  });

  it('C1: Puxadinho floors raise the plaza houses', () => {
    const view = new StrategicView(MORRO_LADEIRA_TORTA);
    const state = createCampaign({ seed: 5 });
    const mesh = view.group.children.find((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).count === view.houseCount) as THREE.InstancedMesh;
    const boca = MORRO_LADEIRA_TORTA.sectors.findIndex((s) => s.id === 'boca-sul');
    const grows = view.houses.findIndex((h) => h.sector === boca && h.grow);
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    view.sync(state, {});
    mesh.getMatrixAt(grows, m);
    m.decompose(p, q, sc);
    const before = sc.y;
    state.sectors['boca-sul'].puxadinho = 2;
    view.sync(state, {});
    mesh.getMatrixAt(grows, m);
    m.decompose(p, q, sc);
    expect(sc.y).toBeGreaterThan(before + 0.4);
    view.dispose();
  });

  it('C1: dispose lets go of every geometry and material', () => {
    const view = new StrategicView(MORRO_LADEIRA_TORTA);
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    view.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) geos.add(m.geometry);
      if (m.material) mats.add(m.material as THREE.Material);
    });
    const disposedG = new Set<unknown>();
    const disposedM = new Set<unknown>();
    for (const g of geos) g.addEventListener('dispose', () => disposedG.add(g));
    for (const m of mats) m.addEventListener('dispose', () => disposedM.add(m));
    view.dispose();
    expect(disposedG.size).toBe(geos.size);
    expect(disposedM.size).toBe(mats.size);
  });

  it('D1: supports AoC map modes, reachable highlights, and full-province picking at zero extra draw calls', () => {
    const view = new StrategicView(MORRO_LADEIRA_TORTA);
    expect(view.drawCalls).toBeLessThanOrEqual(16);
    expect(view.mapMode).toBe('political');
    const state = createCampaign({ seed: 9 });
    for (const mode of ['political', 'heat', 'community', 'economy'] as const) {
      view.sync(state, {
        viewer: 'bonde',
        selectedSectorId: 'boca-sul',
        mapMode: mode,
        moveTargets: new Set(['quadra']),
        attackTargets: new Set(['feira']),
      });
      expect(view.mapMode).toBe(mode);
    }
    view.setMapMode('heat');
    expect(view.mapMode).toBe('heat');

    // Terrain point just outside the hex pad (distance ~2.1 > PAD_R=1.7) still selects its owning province.
    const cam = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 400);
    const pose = view.overviewPose();
    cam.position.copy(pose.position);
    cam.lookAt(pose.target);
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();
    view.group.updateMatrixWorld(true);
    const boca = view.sectorPosition('boca-sul');
    const near = new THREE.Vector3(boca.x + 2.0, view.ground.at(boca.x + 2.0, boca.z), boca.z);
    const ndc = near.project(cam);
    expect(view.pickSector(ndc.x, ndc.y, cam)).toBe('boca-sul');
    expect(view.pickSector(-0.98, 0.98, cam)).toBeNull();
    view.dispose();
  });
});
