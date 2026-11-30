import * as THREE from 'three';
import type { Battle } from '../sim/battle';
import type { Side } from '../sim/types';
import type { Stage } from '../render/stage';
import { soldierPos } from '../render/units';
import { t } from '../i18n';
import { h } from './dom';

const ABBR: Record<string, string> = { cria: 'CR', contencao: 'FZ', barricadeiro: 'BR', olheiro: 'OL' };
export const kitAbbr = (k: string) => ABBR[k] ?? k.slice(0, 2).toUpperCase();

/** Display names: a hero squad goes by its hero's vulgo; others by kit + number. */
export function squadNames(b: Battle): string[] {
  const counts: Record<string, number> = {};
  return b.squads.map((q) => {
    const hero = q.plan.heroes?.[0];
    if (hero) return hero.vulgo;
    const key = `${q.side}:${q.kit.id}`;
    counts[key] = (counts[key] ?? 0) + 1;
    return `${t(`kit.${q.kit.id}`)} ${counts[key]}`;
  });
}

interface LabelEls { root: HTMLElement; nm: HTMLElement; sup: HTMLElement; mor: HTMLElement; tag: HTMLElement }

/** DOM labels floating over squads, plus "?" markers where unseen gunfire was heard. */
export class Labels {
  readonly el = h('div', { class: 'labels' });
  private map = new Map<number, LabelEls>();
  private sounds: Array<{ el: HTMLElement; pos: THREE.Vector3; until: number }> = [];
  private p = new THREE.Vector3();
  private acc = new THREE.Vector3();

  constructor(private stage: Stage, private onTap: (squad: number) => void) {}

  update(b: Battle, alpha: number, viewer: Side | null, own: Side, now: number, selected: number, names: string[]): void {
    for (const q of b.squads) {
      let n = 0;
      let seen = viewer === null || q.side === viewer;
      this.acc.set(0, 0, 0);
      for (const id of q.soldiers) {
        const s = b.soldiers[id];
        if (s.status !== 'active' && s.status !== 'downed') continue;
        if (!seen && b.spotted[viewer!][s.id]) seen = true;
        soldierPos(b, s, alpha, this.stage.world.coords, this.p);
        this.acc.add(this.p);
        n++;
      }
      let els = this.map.get(q.idx);
      if (n === 0 || !seen || q.reserve) {
        if (els) els.root.style.display = 'none';
        continue;
      }
      if (!els) {
        els = this.make(q.idx, q.side, q.kit.id, names[q.idx], q.side === own);
        this.map.set(q.idx, els);
      }
      this.acc.multiplyScalar(1 / n);
      this.acc.y += 0.95;
      const sp = this.stage.project(this.acc);
      if (sp.behind) {
        els.root.style.display = 'none';
        continue;
      }
      els.root.style.display = '';
      els.root.style.transform = `translate(${sp.x.toFixed(1)}px, ${sp.y.toFixed(1)}px) translate(-50%, -100%)`;
      els.root.classList.toggle('sel', q.idx === selected);
      els.sup.style.width = `${Math.min(100, q.sup).toFixed(0)}%`;
      els.mor.style.width = `${Math.max(0, q.morale).toFixed(0)}%`;
      els.mor.style.background = q.morale > 55 ? '#7ee07a' : q.morale > 25 ? '#ffd24a' : '#ff5a4a';
      const tag = q.routing ? 'run' : q.sup >= 50 ? 'pin' : '';
      els.tag.className = `tag ${tag}`;
      els.tag.textContent = q.routing ? '↓↓' : q.sup >= 90 ? '▼▼' : q.sup >= 50 ? '▼' : '';
    }
    for (let i = this.sounds.length - 1; i >= 0; i--) {
      const s = this.sounds[i];
      const left = s.until - now;
      if (left <= 0) {
        s.el.remove();
        this.sounds.splice(i, 1);
        continue;
      }
      const sp = this.stage.project(s.pos);
      s.el.style.left = `${sp.x}px`;
      s.el.style.top = `${sp.y}px`;
      s.el.style.opacity = sp.behind ? '0' : String(Math.min(1, left / 1.2));
    }
  }

  private make(idx: number, side: Side, kit: string, name: string, own: boolean): LabelEls {
    const sup = h('i', { style: 'background:#ffd24a;width:0' });
    const mor = h('i', { style: 'background:#7ee07a;width:100%' });
    const tag = h('span', { class: 'tag' });
    const nm = h('div', { class: 'nm' }, h('span', { class: `badge ${kit}` }, kitAbbr(kit)), name, tag);
    const root = h('div', { class: `sqlabel ${side}`, style: 'left:0;top:0' }, nm,
      h('div', { class: 'bars' }, h('div', { class: 'bar' }, sup), h('div', { class: 'bar' }, mor)));
    if (own) {
      root.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        this.onTap(idx);
      });
    } else root.style.pointerEvents = 'none';
    this.el.append(root);
    return { root, nm, sup, mor, tag };
  }

  sound(pos: THREE.Vector3, now: number): void {
    const el = h('div', { class: 'sound' }, '?');
    this.el.append(el);
    this.sounds.push({ el, pos: pos.clone(), until: now + 3 });
  }

  clear(): void {
    this.el.innerHTML = '';
    this.map.clear();
    this.sounds = [];
  }
}
