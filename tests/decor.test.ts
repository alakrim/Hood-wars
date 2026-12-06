import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Battle, buildGrid } from '../src/sim/index';
import { KITS } from '../src/content/kits';
import { MAP_ORDER, MAPS } from '../src/content/maps/index';
import { aiAttackPlan, defensePlan } from '../src/content/plans';
import { PIXACAO_TAGS, SIGNS } from '../src/content/signs';
import {
  boxesOverlap, buildDecor, computeDecorLayout, ownerTintColor, shouldRetractLaundry, soldierBox,
  type DecorView,
} from '../src/render/decor';
import { makeMaterials } from '../src/render/materials';
import { PAL, visRng } from '../src/render/palette';
import { Coords } from '../src/render/world';

describe('A10 decor', () => {
  it('places props, signs, pixação, and laundry with zero soldier-volume intersections on every block', () => {
    for (const mapId of MAP_ORDER) {
      const g = buildGrid(MAPS[mapId]);
      const layout = computeDecorLayout(g);
      expect(layout.props.length, `${mapId} props`).toBeGreaterThan(5);
      expect(layout.quads.some((q) => !q.isPixo), `${mapId} signs`).toBe(true);
      expect(layout.quads.some((q) => q.isPixo), `${mapId} pixação`).toBe(true);
      expect(layout.laundry.length, `${mapId} laundry`).toBeGreaterThan(0);
      expect(layout.carameloStart, `${mapId} Caramelo spawn`).toBeGreaterThanOrEqual(0);

      const sBoxes = g.nodes.map((_n, i) => soldierBox(g, i));
      const allDecorBoxes = [
        ...layout.props.map((p) => p.box),
        ...layout.quads.map((q) => q.box),
        ...layout.laundry.flatMap((l) => l.garments.map((gm) => gm.box)),
      ];
      for (const db of allDecorBoxes) {
        for (let i = 0; i < sBoxes.length; i++) {
          expect(boxesOverlap(db, sBoxes[i]), `${mapId} decor box hit node ${i}`).toBe(false);
        }
      }
    }
  });

  it('costs at most +4 draw calls over the A1 wire+rebar baseline (<= 6 total in decor.group)', () => {
    const g = buildGrid(MAPS['uma-laje']);
    const clip = [new THREE.Plane(new THREE.Vector3(0, -1, 0), 1000)];
    const materials = makeMaterials(clip, 'low');
    const decor = buildDecor({
      grid: g,
      coords: new Coords(g),
      quality: 'low',
      rnd: visRng(7),
      roofCorners: [new THREE.Vector3(0, 3, 0), new THREE.Vector3(2, 3, 0), new THREE.Vector3(0, 3, 2)],
      lampHeads: [new THREE.Vector3(1, 2, 1)],
      rebar: [0, 2, 0, 0, 2.3, 0],
      materials,
    });
    // Baseline A1 had 2 draw calls (wire + rebar); A10 adds at most +4 (props, signs+pixo, laundry, Caramelo).
    expect(decor.state.drawCalls).toBeLessThanOrEqual(6);
    expect(decor.group.children.length).toBeLessThanOrEqual(6);
  });

  it('keeps laundry out during deploy and retracts it completely after the first shot', () => {
    const g = buildGrid(MAPS['uma-laje']);
    const clip = [new THREE.Plane(new THREE.Vector3(0, -1, 0), 1000)];
    const materials = makeMaterials(clip, 'low');
    const decor = buildDecor({
      grid: g,
      coords: new Coords(g),
      quality: 'low',
      rnd: visRng(7),
      roofCorners: [],
      lampHeads: [],
      rebar: [],
      materials,
    });

    const deployView: DecorView = { phase: 'deploy', tod: 'noite', battle: null, owner: 'def' };
    expect(shouldRetractLaundry(deployView)).toBe(false);
    decor.update(0.1, deployView);
    decor.update(0.5, deployView);
    expect(decor.state.laundryVisible).toBe(true);
    expect(decor.state.laundryPull).toBe(0);

    // Advance a real battle until the first shot fires.
    const b = new Battle({
      grid: g,
      kits: KITS,
      atk: aiAttackPlan(g, 'escadaria'),
      def: defensePlan(g, 'fechaEntrada'),
      seed: 1,
    });
    const battleView: DecorView = { phase: 'battle', tod: 'noite', battle: b, owner: 'def' };
    let shotSeen = false;
    for (let i = 0; i < 600 && !shotSeen; i++) {
      b.step();
      if (b.soldiers.some((s) => s.lastFired >= 0)) shotSeen = true;
    }
    expect(shotSeen).toBe(true);
    expect(shouldRetractLaundry(battleView)).toBe(true);

    // Step animation ~1 second: laundry pulls all the way indoors and hides.
    for (let t = 0.6; t <= 2.0; t += 0.08) {
      decor.update(t, battleView);
    }
    expect(decor.state.laundryPull).toBe(1);
    expect(decor.state.laundryVisible).toBe(false);
  });

  it('tints pixação by the current block owner', () => {
    const g = buildGrid(MAPS['quadra']);
    const clip = [new THREE.Plane(new THREE.Vector3(0, -1, 0), 1000)];
    const decor = buildDecor({
      grid: g,
      coords: new Coords(g),
      quality: 'low',
      rnd: visRng(7),
      roofCorners: [],
      lampHeads: [],
      rebar: [],
      materials: makeMaterials(clip, 'low'),
    });

    decor.update(0.1, { phase: 'deploy', tod: 'noite', battle: null, owner: 'def' });
    expect(decor.state.ownerColorHex).toBe(ownerTintColor('def').getHex());
    expect(decor.state.ownerColorHex).toBe(PAL.def.getHex());

    decor.update(0.2, { phase: 'result', tod: 'noite', battle: null, owner: 'atk' });
    expect(decor.state.ownerColorHex).toBe(ownerTintColor('atk').getHex());
    expect(decor.state.ownerColorHex).toBe(PAL.atk.getHex());
  });

  it('Caramelo wanders during deploy, flees from gunfire, never shares a soldier cell, and never affects battle determinism', () => {
    const g = buildGrid(MAPS['uma-laje']);
    const clip = [new THREE.Plane(new THREE.Vector3(0, -1, 0), 1000)];
    const decor = buildDecor({
      grid: g,
      coords: new Coords(g),
      quality: 'low',
      rnd: visRng(7),
      roofCorners: [],
      lampHeads: [],
      rebar: [],
      materials: makeMaterials(clip, 'low'),
    });

    // 1. Wanders across multiple open cells during calm deploy.
    const deployView: DecorView = { phase: 'deploy', tod: 'noite', battle: null, owner: 'def' };
    const visited = new Set<number>([decor.state.caramelo.cell]);
    for (let t = 0; t <= 12; t += 0.08) {
      decor.update(t, deployView);
      visited.add(decor.state.caramelo.cell);
    }
    expect(visited.size).toBeGreaterThan(1);

    // 2. During a live battle, Caramelo flees on gunfire, never shares a cell with any soldier,
    //    and leaves the battle hash 100% identical to a battle run without decor.
    const b1 = new Battle({
      grid: g,
      kits: KITS,
      atk: aiAttackPlan(g, 'escadaria'),
      def: defensePlan(g, 'lajesAltas'),
      seed: 12,
    });
    const b2 = new Battle({
      grid: g,
      kits: KITS,
      atk: aiAttackPlan(g, 'escadaria'),
      def: defensePlan(g, 'lajesAltas'),
      seed: 12,
    });
    const battleView: DecorView = { phase: 'battle', tod: 'noite', battle: b1, owner: 'def' };
    let fled = false;
    let simT = 12.1;
    for (let tick = 0; tick < 900 && !b1.result; tick++) {
      b1.step();
      b2.step();
      simT += 1 / 30;
      decor.update(simT, battleView);
      const dog = decor.state.caramelo;
      if (dog.mode === 'flee' || dog.mode === 'hidden') fled = true;
      if (dog.mode !== 'hidden') {
        const occupied = new Set<number>();
        for (const s of b1.soldiers) {
          if (s.status === 'reserve' || s.status === 'fled' || s.status === 'evacuated' || s.node < 0) continue;
          occupied.add(b1.g.nodes[s.node].cell);
        }
        expect(occupied.has(dog.cell), `tick ${tick}: Caramelo shared soldier cell`).toBe(false);
      }
    }
    expect(fled).toBe(true);
    expect(b1.hash()).toBe(b2.hash());
  });

  it('ships fictional Portuguese Carioca signs and pixação tags', () => {
    expect(SIGNS.length).toBeGreaterThanOrEqual(8);
    expect(PIXACAO_TAGS.length).toBeGreaterThanOrEqual(4);
  });

  it('keeps merged decor-props vertices tight inside layout vertical bounds on every block', () => {
    const clip = [new THREE.Plane(new THREE.Vector3(0, -1, 0), 1000)];
    const materials = makeMaterials(clip, 'low');
    for (const mapId of MAP_ORDER) {
      const g = buildGrid(MAPS[mapId]);
      const decor = buildDecor({
        grid: g,
        coords: new Coords(g),
        quality: 'low',
        rnd: visRng(7),
        roofCorners: [],
        lampHeads: [],
        rebar: [],
        materials,
      });
      const mesh = decor.group.getObjectByName('decor-props') as THREE.Mesh | undefined;
      expect(mesh, `${mapId} decor-props`).toBeTruthy();
      const pos = mesh!.geometry.getAttribute('position');
      let maxY = -Infinity;
      let minY = Infinity;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        if (y > maxY) maxY = y;
        if (y < minY) minY = y;
      }
      const boxMaxY = Math.max(...decor.layout.props.map((p) => p.box.y1));
      const boxMinY = Math.min(...decor.layout.props.map((p) => p.box.y0));
      expect(maxY, `${mapId} maxY overshoot`).toBeLessThanOrEqual(boxMaxY + 0.25);
      expect(minY, `${mapId} minY undershoot`).toBeGreaterThanOrEqual(boxMinY - 0.15);
    }
  });
});
