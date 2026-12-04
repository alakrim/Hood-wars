import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildGrid } from '../src/sim/index';
import { MAP_ORDER, MAPS } from '../src/content/maps/index';
import { MURAL_LINE } from '../src/content/signs';
import { declutter, LEADER_MIN, type LabelBox, type Rect } from '../src/ui/labels';
import { boxesOverlap, computeDecorLayout, soldierBox, type DecorView } from '../src/render/decor';
import { buildScars, computeMuralSpots, kombiSpot, MAX_MURALS } from '../src/render/scars';
import { buildPontoRing, PONTO_TINT, tankBodyGeometry, tankLidGeometry } from '../src/render/world';
import { PT } from '../src/i18n/pt';
import { EN } from '../src/i18n/en';

const overlaps = (a: Rect, b: Rect) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
const rectOf = (b: LabelBox, dy: number): Rect => ({ x0: b.ax - b.w / 2, x1: b.ax + b.w / 2, y0: b.ay + dy - b.h, y1: b.ay + dy });

describe('C3 · label declutter', () => {
  it('leaves no two labels overlapping, even when a whole bonde stacks on one spot', () => {
    const boxes: LabelBox[] = [];
    for (let i = 0; i < 8; i++) boxes.push({ ax: 400 + (i % 3) * 10, ay: 200 + (i % 2) * 6, w: 96, h: 26, prio: i });
    const dys = declutter(boxes, 44, 386);
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        expect(overlaps(rectOf(boxes[i], dys[i]), rectOf(boxes[j], dys[j])), `${i}×${j}`).toBe(false);
      }
    }
  });

  it('keeps labels below the top bar (timer, Ponto chip) and inside the screen', () => {
    const boxes: LabelBox[] = [{ ax: 422, ay: 20, w: 90, h: 26, prio: 0 }, { ax: 100, ay: 395, w: 90, h: 26, prio: 1 }];
    const dys = declutter(boxes, 48, 386);
    expect(rectOf(boxes[0], dys[0]).y0).toBeGreaterThanOrEqual(48);
    expect(rectOf(boxes[1], dys[1]).y1).toBeLessThanOrEqual(386);
    // Pushed down past the top bar: far enough to earn a leader tick back to the squad.
    expect(Math.abs(dys[0])).toBeGreaterThan(LEADER_MIN);
  });

  it('leaves squads off the top of the screen off-screen (no pile-up under the top bar)', () => {
    const boxes: LabelBox[] = [{ ax: 300, ay: -40, w: 90, h: 26, prio: 1 }, { ax: 305, ay: -12, w: 90, h: 26, prio: 2 }];
    expect(declutter(boxes, 48, 386)).toEqual([0, 0]);
  });

  it('places by priority: the selected squad keeps its spot, the rest make room', () => {
    const boxes: LabelBox[] = [
      { ax: 300, ay: 200, w: 90, h: 26, prio: 4 },
      { ax: 305, ay: 202, w: 90, h: 26, prio: 0 },
      { ax: 298, ay: 199, w: 90, h: 26, prio: 1 },
    ];
    const dys = declutter(boxes, 40, 380);
    expect(dys[1]).toBe(0);
    expect(dys[2]).not.toBe(0);
    expect(dys[0]).not.toBe(0);
  });

  it('steers around HUD obstacles (the calls dock)', () => {
    const dock: Rect = { x0: 250, y0: 320, x1: 600, y1: 390 };
    const boxes: LabelBox[] = [{ ax: 420, ay: 350, w: 90, h: 26, prio: 2 }];
    const dys = declutter(boxes, 44, 386, [dock]);
    expect(overlaps(rectOf(boxes[0], dys[0]), dock)).toBe(false);
  });

  it('leaves well-spaced labels exactly where they are', () => {
    const boxes: LabelBox[] = [{ ax: 100, ay: 200, w: 80, h: 26, prio: 3 }, { ax: 400, ay: 220, w: 80, h: 26, prio: 3 }];
    expect(declutter(boxes, 44, 386)).toEqual([0, 0]);
  });
});

describe('C3 · campaign scars', () => {
  it('finds mural walls on every block: clear of soldiers and the decor, near the Ponto, apart from each other', () => {
    for (const id of MAP_ORDER) {
      const g = buildGrid(MAPS[id]);
      const layout = computeDecorLayout(g);
      const avoid = [...layout.quads.map((q) => q.box), ...layout.props.map((p) => p.box)];
      const spots = computeMuralSpots(g, avoid);
      expect(spots.length, `${id} murals`).toBe(MAX_MURALS);
      const soldiers = g.nodes.map((_n, i) => soldierBox(g, i));
      for (const s of spots) {
        expect(soldiers.some((b) => boxesOverlap(s.box, b)), `${id} mural vs soldier`).toBe(false);
        expect(avoid.some((b) => boxesOverlap(s.box, b)), `${id} mural vs decor`).toBe(false);
      }
      expect(computeMuralSpots(g, avoid)).toEqual(spots);
    }
  });

  it('parks the kombi on the asfalto, off the map: never a cover the sim does not have', () => {
    for (const id of MAP_ORDER) {
      const g = buildGrid(MAPS[id]);
      const k = kombiSpot(g);
      // The block's cells span z ∈ [−h/2, h/2]; the kombi (half width 0.29 + door junk) sits past its front edge.
      expect(k.z - 0.35, id).toBeGreaterThan(g.h / 2);
      for (let n = 0; n < g.nodes.length; n++) {
        const nd = g.nodes[n];
        const dx = nd.cx - g.w / 2 - k.x;
        const dz = -(nd.cy - g.h / 2) - k.z;
        expect(Math.abs(dx) < 0.8 && Math.abs(dz) < 0.6, `${id} node ${n} under the kombi`).toBe(false);
      }
    }
  });

  it('shows murals and the kombi only when the campaign asks (0 draws otherwise), and calms the blinkers', () => {
    const g = buildGrid(MAPS[MAP_ORDER[0]]);
    const scars = buildScars({ grid: g, clipping: [], avoid: [] });
    const view: DecorView = { phase: 'battle', tod: 'noite', battle: null, owner: 'def' };
    scars.update(0, view);
    expect(scars.state.drawCalls).toBe(0);
    scars.update(0.1, { ...view, muralVulgos: ['Tubarão', 'Neguinho', 'Tubarão', 'Pardal'], convoyAmbush: true });
    expect(scars.state.murals).toEqual(['Neguinho', 'Pardal']);
    expect(scars.state.kombiVisible).toBe(true);
    expect(scars.state.drawCalls).toBe(2);
    const blinks = new Set<number>();
    for (let t = 0; t < 2; t += 0.05) {
      scars.update(t, { ...view, convoyAmbush: true });
      blinks.add(scars.state.blink);
    }
    expect(blinks.size).toBeGreaterThan(1);
    scars.update(3, { ...view, convoyAmbush: true, calm: true });
    const calm = scars.state.blink;
    scars.update(3.37, { ...view, convoyAmbush: true, calm: true });
    expect(scars.state.blink).toBe(calm);
    scars.update(4, view);
    expect(scars.state.drawCalls).toBe(0);
  });

  it('keeps the mural line quiet and in Portuguese', () => {
    expect(MURAL_LINE).toBe('SAUDADE ETERNA');
  });
});

describe('C3 · Ponto ring and caixas d\'água', () => {
  it('outlines the Ponto on every block and takes the colour of whoever holds it', () => {
    for (const id of MAP_ORDER) {
      const g = buildGrid(MAPS[id]);
      const ring = buildPontoRing(g, [])!;
      expect(ring, id).not.toBeNull();
      expect(ring.mesh.geometry.getAttribute('position').count, id).toBeGreaterThan(0);
      for (const st of ['def', 'atk', 'contested', 'empty'] as const) {
        ring.update(1, 5, st, false);
        expect(ring.color.getHex(), `${id} ${st}`).toBe(PONTO_TINT[st].getHex());
      }
    }
  });

  it('faces the ring up, so it is never culled from the camera', () => {
    const ring = buildPontoRing(buildGrid(MAPS[MAP_ORDER[0]]), [])!;
    const p = ring.mesh.geometry.getAttribute('position');
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i);
      b.fromBufferAttribute(p, i + 1).sub(a);
      c.fromBufferAttribute(p, i + 2).sub(a);
      expect(b.cross(c).y, `triangle ${i / 3}`).toBeGreaterThan(0);
    }
  });

  it('pulses a contested Ponto, and holds it steady under "reduzir flashes"', () => {
    const ring = buildPontoRing(buildGrid(MAPS[MAP_ORDER[0]]), [])!;
    const live = new Set<number>();
    const calm = new Set<number>();
    for (let t = 0; t < 1; t += 0.07) {
      ring.update(t, 0.07, 'contested', false);
      live.add(Number(ring.uniforms.uStrength.value.toFixed(3)));
      ring.update(t, 0.07, 'contested', true);
      calm.add(Number(ring.uniforms.uStrength.value.toFixed(3)));
    }
    expect(live.size).toBeGreaterThan(3);
    expect(calm.size).toBe(1);
  });

  it('builds the tank inside its cell and under the standable tank top (level +1)', () => {
    for (const geo of [tankBodyGeometry(), tankLidGeometry()]) {
      geo.computeBoundingBox();
      const bb = geo.boundingBox!;
      expect(bb.max.y).toBeLessThan(1.0);
      expect(bb.min.y).toBeGreaterThan(-1e-6);
      expect(Math.max(-bb.min.x, bb.max.x, -bb.min.z, bb.max.z)).toBeLessThan(0.5);
    }
    // Lid + plinth carry their own colours (one draw for both).
    expect(tankLidGeometry().getAttribute('color')).toBeInstanceOf(THREE.BufferAttribute);
  });
});

describe('C3 · i18n', () => {
  it('has the PLACA callout in both languages', () => {
    expect(PT['callout.placa']).toBeTruthy();
    expect(EN['callout.placa']).toBeTruthy();
  });
});
