import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { COMPLEXO_LADEIRA_TORTA, createCampaign, MORRO_LADEIRA_TORTA, planAiOrders } from '../src/sim/strategic/index';
import { HillFrame, MAX_SECS, PAD_R, sectorWorldPos, StrategicView } from '../src/render/strategic';

const G = COMPLEXO_LADEIRA_TORTA;

function camAt(pose: { position: THREE.Vector3; target: THREE.Vector3 }): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(38, 844 / 390, 0.1, 400);
  cam.position.copy(pose.position);
  cam.lookAt(pose.target);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  return cam;
}

describe('E3 · the renderer draws any morro (the Complexo)', () => {
  it('the Ladeira Torta keeps its frame: same centre, same scale', () => {
    const f = new HillFrame(MORRO_LADEIRA_TORTA);
    expect(f.cy).toBeCloseTo(4.4, 6);
    expect(f.kx).toBeCloseTo(1, 1);
    expect(f.kz).toBeCloseTo(1, 2);
    expect(f.zFoot).toBeCloseTo(8.58, 2);
    expect(f.zCrest).toBeCloseTo(-8.58, 2);
  });

  it('builds the big hill within the same draw budget, every province in the shader', () => {
    expect(G.sectors.length).toBeLessThanOrEqual(MAX_SECS);
    const view = new StrategicView(G);
    expect(view.drawCalls).toBeLessThanOrEqual(16);
    expect(view.scale).toBeGreaterThan(1.2);
    // a bigger favela than the M1 hill's, but still one instanced draw
    expect(view.houseCount).toBeGreaterThan(1200);
    expect(view.houseCount).toBeLessThan(6000);

    const state = createCampaign({ seed: 3, graph: G });
    state.sectors['boca-sul'].puxadinho = 1;
    state.sectors['feira'].occupiedUntilTurn = state.turn + 2;
    const orders = planAiOrders(state, 'bonde', G);
    for (const mode of ['political', 'heat', 'community', 'economy'] as const) {
      view.sync(state, { viewer: 'bonde', selectedSectorId: 'boca-sul', orders, mapMode: mode });
      view.update(1.2);
    }
    expect(view.live.searchlights).toBe(1);
    view.dispose();
  });

  it('plazas sit on their plateaus and the favela keeps off them', () => {
    const view = new StrategicView(G);
    const centers = G.sectors.map((s) => sectorWorldPos(s, new THREE.Vector3(), view.frame.cy));
    for (const c of centers) {
      const g = view.ground.at(c.x, c.z);
      expect(g).toBeLessThan(c.y);
      expect(c.y - g).toBeLessThan(0.25);
    }
    for (const h of view.houses) {
      if (h.sector >= 0) {
        const c = centers[h.sector];
        expect(Math.hypot(h.x - c.x, h.z - c.z)).toBeLessThan(PAD_R);
        continue;
      }
      for (const c of centers) expect(Math.hypot(h.x - c.x, h.z - c.z)).toBeGreaterThan(PAD_R);
    }
    view.dispose();
  });

  it('every plaza can be tapped from the overview, and the opening shot frames the crew’s own corner', () => {
    const view = new StrategicView(G);
    view.group.updateMatrixWorld(true);
    const over = view.overviewPose();
    const cam = camAt(over);
    const missed: string[] = [];
    for (const s of G.sectors) {
      const ndc = view.sectorPosition(s.id).project(cam);
      expect(Math.abs(ndc.x)).toBeLessThan(1);
      expect(Math.abs(ndc.y)).toBeLessThan(1);
      if (view.pickSector(ndc.x, ndc.y, cam) !== s.id) missed.push(s.id);
    }
    expect(missed).toEqual([]);

    const turf = ['boca-sul', 'beco-sapo'];
    const focus = view.focusPose(turf);
    expect(focus.position.distanceTo(focus.target)).toBeLessThan(over.position.distanceTo(over.target) * 0.7);
    const fcam = camAt(focus);
    for (const id of turf) {
      const ndc = view.sectorPosition(id).project(fcam);
      expect(Math.abs(ndc.x)).toBeLessThan(0.8);
      expect(view.pickSector(ndc.x, ndc.y, fcam)).toBe(id);
    }
    view.dispose();
  });

  it('is the same Complexo every boot', () => {
    const a = new StrategicView(G);
    const b = new StrategicView(G);
    expect(a.houseCount).toBe(b.houseCount);
    expect(a.houses.slice(0, 80).map((h) => [h.x, h.z, h.sy])).toEqual(b.houses.slice(0, 80).map((h) => [h.x, h.z, h.sy]));
    a.dispose();
    b.dispose();
  });
});
