import * as THREE from 'three';
import { TICK_HZ, type Battle, type Soldier } from '../sim/battle';
import type { Side } from '../sim/types';
import type { Stage } from '../render/stage';
import { soldierPos } from '../render/units';
import { t } from '../i18n';
import { h } from './dom';

/** A paw, drawn in code (no image files): four toes and a pad. */
const PAW_SVG =
  '<svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true"><ellipse cx="10" cy="13.6" rx="4.6" ry="3.8"/>' +
  '<circle cx="4.1" cy="8.4" r="1.9"/><circle cx="8" cy="5.1" r="2"/><circle cx="12" cy="5.1" r="2"/><circle cx="15.9" cy="8.4" r="1.9"/></svg>';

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

/** A screen rectangle (CSS px). */
export interface Rect { x0: number; y0: number; x1: number; y1: number }

/** One label to place: its anchor (bottom-centre, the squad's projected head) and size. Lower `prio` places first. */
export interface LabelBox { ax: number; ay: number; w: number; h: number; prio: number }

const GAP = 2;
/** A label pushed further than this from its squad gets a leader tick back to it. */
export const LEADER_MIN = 12;

/**
 * C3 · Place labels so none covers another or the HUD. Greedy, in priority order (selected → heroes → the rest):
 * each label tries its own anchor (clamped inside the safe band), then the spots just above and just below every
 * label or HUD box it shares columns with, nearest first, and takes the first that's free. Returns each label's
 * vertical offset from its anchor, in px. Pure (no DOM), so it's tested directly.
 */
export function declutter(boxes: readonly LabelBox[], safeTop: number, safeBottom: number, obstacles: readonly Rect[] = []): number[] {
  const order = boxes.map((_, i) => i).sort((a, b) => boxes[a].prio - boxes[b].prio || a - b);
  const placed: Rect[] = [...obstacles];
  const out = new Array<number>(boxes.length).fill(0);
  const cands: number[] = [];
  for (const i of order) {
    const b = boxes[i];
    // A squad off the top or bottom of the screen keeps its label off-screen too (no pile-up under the top bar).
    if (b.ay < 0 || b.ay - b.h > safeBottom) continue;
    const x0 = b.ax - b.w / 2;
    const x1 = b.ax + b.w / 2;
    const lo = safeTop + b.h;
    const home = Math.max(lo, Math.min(safeBottom, b.ay));
    cands.length = 0;
    cands.push(home);
    for (const p of placed) {
      if (x0 >= p.x1 || x1 <= p.x0) continue;
      cands.push(p.y0 - GAP, p.y1 + GAP + b.h);
    }
    cands.sort((u, v) => Math.abs(u - home) - Math.abs(v - home) || u - v);
    let bottom = home;
    for (const c of cands) {
      if (c < lo || c > safeBottom) continue;
      const y0 = c - b.h;
      if (placed.some((p) => x0 < p.x1 && x1 > p.x0 && y0 < p.y1 && c > p.y0)) continue;
      bottom = c;
      break;
    }
    placed.push({ x0, x1, y0: bottom - b.h, y1: bottom });
    out[i] = bottom - b.ay;
  }
  return out;
}

interface LabelEls {
  root: HTMLElement; nm: HTMLElement; sup: HTMLElement; mor: HTMLElement; tag: HTMLElement; lead: HTMLElement;
  w: number; h: number;
}

interface Ring { root: HTMLElement; arc: SVGCircleElement }

interface Callout { el: HTMLElement; pos: THREE.Vector3; born: number; busy: boolean }

const RING_C = 2 * Math.PI * 14;
const SVG_NS = 'http://www.w3.org/2000/svg';
const MAX_CALLOUTS = 6;
const CALLOUT_LIFE = 0.9;

/**
 * DOM labels floating over squads, plus "?" markers where unseen gunfire was heard.
 * C3: decluttered against each other and the HUD, bleed-out/rescue rings over downed heroes, and a small pool of
 * floating callouts for the moments that matter (a placa soaking fire, a perk paying off).
 */
export class Labels {
  readonly el = h('div', { class: 'labels' });
  private map = new Map<number, LabelEls>();
  private rings = new Map<number, Ring>();
  private callouts: Callout[] = [];
  private sounds: Array<{ el: HTMLElement; pos: THREE.Vector3; until: number; pin?: boolean }> = [];
  private p = new THREE.Vector3();
  private acc = new THREE.Vector3();
  private measuredAt = -99;
  private safeTop = 0;
  private safeBottom = 1e9;
  private obstacles: Rect[] = [];
  private items: LabelEls[] = [];
  private boxes: LabelBox[] = [];

  constructor(private stage: Stage, private onTap: (squad: number) => void) {}

  /** The band labels may use (below the top bar, above the bottom of the screen) and HUD boxes to keep clear of. */
  setSafe(top: number, bottom: number, obstacles: Rect[] = []): void {
    this.safeTop = top;
    this.safeBottom = bottom;
    this.obstacles = obstacles;
  }

  /** "Reduzir flashes": no pulsing rings. */
  set calm(on: boolean) {
    this.el.classList.toggle('calm', on);
  }

  update(b: Battle, alpha: number, viewer: Side | null, own: Side, now: number, selected: number, names: string[]): void {
    // Once a second, re-read every label's size in one batch before this frame writes anything (fonts landing,
    // page zoom): one layout, never one per label.
    if (now - this.measuredAt > 1) {
      this.measuredAt = now;
      for (const els of this.map.values()) {
        if (els.root.style.display === 'none') continue;
        els.w = els.root.offsetWidth;
        els.h = els.root.offsetHeight;
      }
    }
    this.items.length = 0;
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
      els.root.classList.toggle('sel', q.idx === selected);
      els.sup.style.width = `${Math.min(100, q.sup).toFixed(0)}%`;
      els.mor.style.width = `${Math.max(0, Math.min(100, q.morale)).toFixed(0)}%`;
      els.mor.style.background = q.morale > 55 ? '#7ee07a' : q.morale > 25 ? '#ffd24a' : '#ff5a4a';
      const tag = q.routing ? 'run' : q.sup >= 50 ? 'pin' : '';
      const tagText = q.routing ? '↓↓' : q.sup >= 90 ? '▼▼' : q.sup >= 50 ? '▼' : '';
      if (els.tag.textContent !== tagText) {
        els.tag.className = `tag ${tag}`;
        els.tag.textContent = tagText;
        els.w = 0; // its width changed: measure again
      }
      if (!els.w) {
        els.w = els.root.offsetWidth;
        els.h = els.root.offsetHeight;
      }
      const prio = q.idx === selected ? 0 : q.plan.heroes?.length ? (q.side === own ? 1 : 2) : q.side === own ? 3 : 4;
      const k = this.items.length;
      this.items.push(els);
      const bx = this.boxes[k] ?? (this.boxes[k] = { ax: 0, ay: 0, w: 0, h: 0, prio: 0 });
      bx.ax = sp.x;
      bx.ay = sp.y;
      bx.w = els.w;
      bx.h = els.h;
      bx.prio = prio;
    }

    // Declutter (sizes are cached), then one transform write per label.
    this.boxes.length = this.items.length;
    const dys = declutter(this.boxes, this.safeTop, this.safeBottom, this.obstacles);
    for (let i = 0; i < this.items.length; i++) {
      const els = this.items[i];
      const bx = this.boxes[i];
      const dy = dys[i];
      els.root.style.transform = `translate(${bx.ax.toFixed(1)}px, ${(bx.ay + dy).toFixed(1)}px) translate(-50%, -100%)`;
      const lead = els.lead;
      if (Math.abs(dy) > LEADER_MIN) {
        lead.style.display = '';
        lead.style.height = `${Math.abs(dy).toFixed(0)}px`;
        lead.className = dy < 0 ? 'lead down' : 'lead up';
      } else lead.style.display = 'none';
    }

    this.updateRings(b, alpha, viewer);
    this.updateCallouts(now);

    for (let i = this.sounds.length - 1; i >= 0; i--) {
      const s = this.sounds[i];
      const left = s.until - now;
      if (left <= 0) {
        s.el.remove();
        this.sounds.splice(i, 1);
        continue;
      }
      const sp = this.stage.project(s.pos);
      let { x, y } = sp;
      let behind = sp.behind;
      if (s.pin) {
        // Caramelo's paw stays on screen, held to the edge nearest the dog: it says where to look, not who's there.
        const w = this.el.clientWidth || innerWidth;
        const hh = this.el.clientHeight || innerHeight;
        if (behind) {
          x = w - x;
          y = hh;
        }
        const nx = Math.max(22, Math.min(w - 22, x));
        const ny = Math.max(this.safeTop + 18, Math.min(hh - 22, y));
        s.el.classList.toggle('edge', nx !== x || ny !== y);
        x = nx;
        y = ny;
        behind = false;
      }
      s.el.style.left = `${x}px`;
      s.el.style.top = `${y}px`;
      s.el.style.opacity = behind ? '0' : String(Math.min(1, left / 1.2));
    }
  }

  /** A downed hero's 20 s, counting down over them; emerald while someone is dragging them out. */
  private updateRings(b: Battle, alpha: number, viewer: Side | null): void {
    const live = new Set<number>();
    for (const s of b.soldiers) {
      if (s.status !== 'downed' || !s.hero) continue;
      if (viewer !== null && s.side !== viewer && !b.spotted[viewer][s.id]) continue;
      soldierPos(b, s, alpha, this.stage.world.coords, this.p);
      this.p.y += 0.55;
      const sp = this.stage.project(this.p);
      if (sp.behind) continue;
      live.add(s.id);
      let ring = this.rings.get(s.id);
      if (!ring) {
        ring = this.makeRing();
        this.rings.set(s.id, ring);
      }
      const rescuer = rescuerOf(b, s);
      let frac: number;
      let cls: string;
      if (rescuer) {
        const need = rescuer.hero?.perks?.includes('catador') ? 1.3 * TICK_HZ : 2 * TICK_HZ;
        frac = Math.min(1, rescuer.rescueProgress / need);
        cls = 'bleed-ring saving';
      } else {
        const left = Math.max(0, s.bleedUntil - b.tick) / TICK_HZ;
        frac = left / 20;
        cls = left < 6 ? 'bleed-ring low' : 'bleed-ring';
      }
      ring.root.setAttribute('class', `${cls} ${s.side}`);
      ring.arc.setAttribute('stroke-dashoffset', (RING_C * (1 - frac)).toFixed(1));
      ring.root.style.transform = `translate(${sp.x.toFixed(1)}px, ${sp.y.toFixed(1)}px) translate(-50%, -50%)`;
      ring.root.style.display = '';
    }
    for (const [id, ring] of this.rings) if (!live.has(id)) ring.root.style.display = 'none';
  }

  private makeRing(): Ring {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 36 36');
    const bg = document.createElementNS(SVG_NS, 'circle');
    const arc = document.createElementNS(SVG_NS, 'circle');
    for (const c of [bg, arc]) {
      c.setAttribute('cx', '18');
      c.setAttribute('cy', '18');
      c.setAttribute('r', '14');
    }
    bg.setAttribute('class', 'bg');
    arc.setAttribute('class', 'arc');
    arc.setAttribute('stroke-dasharray', RING_C.toFixed(1));
    arc.setAttribute('transform', 'rotate(-90 18 18)');
    const cross = document.createElementNS(SVG_NS, 'path');
    cross.setAttribute('d', 'M16.2 11h3.6v5.2H25v3.6h-5.2V25h-3.6v-5.2H11v-3.6h5.2z');
    cross.setAttribute('class', 'cross');
    svg.append(bg, arc, cross);
    const root = h('div', { class: 'bleed-ring' });
    root.append(svg);
    this.el.append(root);
    return { root, arc };
  }

  /**
   * A short word drifting up from a spot in the world (pooled, at most 6 alive): the oldest is reused when full.
   * Rate-limiting what's worth saying is the caller's job.
   */
  callout(pos: THREE.Vector3, text: string, kind: 'placa' | 'perk' | 'momento', now: number): void {
    let c = this.callouts.find((x) => !x.busy);
    if (!c && this.callouts.length < MAX_CALLOUTS) {
      c = { el: h('div', { class: 'callout' }), pos: new THREE.Vector3(), born: 0, busy: false };
      this.el.append(c.el);
      this.callouts.push(c);
    }
    if (!c) c = this.callouts.reduce((a, b2) => (a.born <= b2.born ? a : b2));
    c.busy = true;
    c.born = now;
    c.pos.copy(pos);
    c.el.textContent = text;
    c.el.className = `callout ${kind}`;
    c.el.style.display = '';
  }

  private updateCallouts(now: number): void {
    for (const c of this.callouts) {
      if (!c.busy) continue;
      const age = now - c.born;
      if (age >= CALLOUT_LIFE) {
        c.busy = false;
        c.el.style.display = 'none';
        continue;
      }
      const sp = this.stage.project(c.pos);
      const k = age / CALLOUT_LIFE;
      // Starts just above where a squad label sits over the same head, then drifts up 26 px; never under the top bar.
      const y = Math.max(this.safeTop + 22, sp.y - 34 - 26 * k);
      c.el.style.transform = `translate(${sp.x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
      c.el.style.opacity = sp.behind ? '0' : (k < 0.15 ? k / 0.15 : 1 - Math.max(0, k - 0.55) / 0.45).toFixed(2);
    }
  }

  /** How many callouts are on screen (tests and the perf audit). */
  get liveCallouts(): number {
    return this.callouts.filter((c) => c.busy).length;
  }

  private make(idx: number, side: Side, kit: string, name: string, own: boolean): LabelEls {
    const sup = h('i', { style: 'background:#ffd24a;width:0' });
    const mor = h('i', { style: 'background:#7ee07a;width:100%' });
    const tag = h('span', { class: 'tag' });
    const lead = h('b', { class: 'lead', style: 'display:none' });
    const nm = h('div', { class: 'nm' }, h('span', { class: `badge ${kit}` }, kitAbbr(kit)), name, tag);
    const root = h('div', { class: `sqlabel ${side}`, style: 'left:0;top:0' }, nm,
      h('div', { class: 'bars' }, h('div', { class: 'bar' }, sup), h('div', { class: 'bar' }, mor)), lead);
    if (own) {
      root.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        this.onTap(idx);
      });
    } else root.style.pointerEvents = 'none';
    this.el.append(root);
    return { root, nm, sup, mor, tag, lead, w: 0, h: 0 };
  }

  /** A `?` where something was heard and not seen. `paw`: Caramelo ran from something (C6). */
  sound(pos: THREE.Vector3, now: number, kind: 'shot' | 'paw' = 'shot'): void {
    const el = h('div', { class: kind === 'paw' ? 'sound paw' : 'sound' }, '?');
    if (kind === 'paw') el.insertAdjacentHTML('afterbegin', PAW_SVG);
    this.el.append(el);
    this.sounds.push({ el, pos: pos.clone(), until: now + (kind === 'paw' ? 3.6 : 3), pin: kind === 'paw' });
  }

  clear(): void {
    this.el.innerHTML = '';
    this.map.clear();
    this.rings.clear();
    this.callouts = [];
    this.sounds = [];
  }
}

function rescuerOf(b: Battle, downed: Soldier): Soldier | null {
  for (const s of b.soldiers) if (s.rescueTarget === downed.id && s.status === 'active') return s;
  return null;
}
