import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createCampaign, MORRO_LADEIRA_TORTA, planAiOrders } from '../src/sim/strategic/index';
import { DiveController, easeInOutCubic, sectorWorldPos, StrategicView } from '../src/render/strategic';

describe('B2 strategic morro renderer & dive', () => {
  it('builds the 12-sector 3D hillside within the <20 draw call budget and syncs state cleanly', () => {
    const view = new StrategicView(MORRO_LADEIRA_TORTA);
    expect(view.drawCalls).toBeLessThanOrEqual(12);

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
});
