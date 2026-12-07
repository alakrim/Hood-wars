import * as THREE from 'three';
import { Battle, TICK_HZ, type BattleEvent, type BattleResult, type Soldier } from '../sim/battle';
import { DIR_VEC, type CallId, type Dir8, type Side } from '../sim/types';
import { PAL } from '../render/palette';
import { DirectorCam } from '../render/directorCam';
import { soldierPos } from '../render/units';
import { t } from '../i18n';
import { h, vibrate } from './dom';
import { Labels, squadNames, type Rect } from './labels';
import { Banter, CarameloWatch, type Line, type Lurker, type Voice } from '../content/banter';
import { audio, barkCue, rojaoCue, shotCue, squelchCue } from '../audio';
import type { App } from './app';

export interface BattleScreenOptions {
  battle: Battle;
  side: Side;
  /** The person makes calls live. */
  live: boolean;
  /** Watching the plan play out (offline defense): speed controls, no calls. */
  replay?: boolean;
  /** Defesa ao vivo: seconds to turn squads before the fight starts. */
  refacing?: number;
  onEnd(result: BattleResult, battle: Battle): void;
  /** Campaign (C2): ✕ doesn't erase the fight. The screen closes and this decides what happens to the battle. */
  onQuit?(battle: Battle): void;
  /** T1 · Someone on the radio walking you through it (Tio Nando). */
  guide?: BattleGuide;
}

/**
 * T1 · A guide reads the fight and may hold the clock while it talks (the same stop as Space: no ticks run, so the
 * rules never notice). It never issues commands; it hears the ones the player gives.
 */
export interface BattleGuide {
  /** While true the clock stands still and the radio's small talk waits. */
  readonly holding: boolean;
  /** Every frame of the fight, held or not, and again before every tick. `root` is the HUD layer. */
  frame(b: Battle, root: HTMLElement): void;
  onEvent?(e: BattleEvent, b: Battle): void;
  /** The player gave an order on the radio. */
  onCommand?(c: CallId | 'reforco'): void;
}

const CALLS: CallId[] = ['avanca', 'segura', 'recua', 'sinal'];
const COMPASS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];

export class BattleScreen {
  private b: Battle;
  private root = h('div', { class: 'passthru', style: 'position:absolute;inset:0' });
  private labels: Labels;
  private names: string[];
  private radio = h('div', { class: 'radio' });
  private timer = h('div', { class: 'timer' });
  private ponto = h('div', { class: 'ponto-chip' });
  private rojoes = h('div', { class: 'rojao-count' });
  private callBtns: HTMLButtonElement[] = [];
  private momBtns: Array<{ el: HTMLButtonElement; s: Soldier }> = [];
  private reforcoBtn: HTMLButtonElement | null = null;
  private directorBtn: HTMLButtonElement | null = null;
  private director: DirectorCam;
  private targetChip = h('button', { class: 'target-chip', style: 'display:none' });
  private refaceBox: HTMLElement | null = null;
  private acc = 0;
  private speed = 1;
  private now = 0;
  private selected = -1;
  private paused = false;
  private pauseEl = h('div', { class: 'pause-veil nohit' }, t('hud.paused'));
  private refacing: number;
  private endAt = -1;
  private lastRadio: Record<string, number> = {};
  /** Radio banter and the morro's reactions (cosmetic, its own RNG). */
  private banter = new Banter(Math.floor(Math.random() * 1e9));
  private lastSaid = 0;
  private lullGap = 10;
  private heardFirstShot = false;
  /** After one of yours dies: no banter until then, and the first line after is grief, not a joke. */
  private griefUntil = -1;
  private griefPending = false;
  /** C6 · B9b: Caramelo running from somebody you can't see (cosmetic, its own RNG; reads the battle, never writes). */
  private caramelo = new CarameloWatch(Math.floor(Math.random() * 1e9));
  private lurkers: Lurker[] = [];
  private unhook: () => void;
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  private top: HTMLElement | null = null;
  private callsEl: HTMLElement | null = null;
  private momsEl: HTMLElement | null = null;
  private safeAt = -99;
  /** C3 · Momento beat: a 350 ms vignette and a short dip of the presentation clock (the sim's ticks don't change). */
  private beat = h('div', { class: 'momento-beat' });
  private beatAt = -99;
  /** C3 · Callouts: what each soldier's plate has soaked so far, and when each (soldier, perk) last spoke up. */
  private plateSeen: number[] = [];
  private rescuesSeen: number[] = [];
  private calloutAt: Record<string, number> = {};
  private lastCallout = -99;

  constructor(private app: App, private o: BattleScreenOptions) {
    this.b = o.battle;
    this.refacing = o.refacing ?? 0;
    // ?speed=N fast-forwards (dev/testing aid).
    const dev = Number(new URLSearchParams(location.search).get('speed')) || 1;
    this.speed = (o.replay ? 2 : 1) * dev;
    this.names = squadNames(this.b);
    this.labels = new Labels(app.stage, (idx) => this.tapSquad(idx));
    this.labels.calm = app.settings.flashes;
    this.plateSeen = this.b.soldiers.map(() => 0);
    this.rescuesSeen = this.b.soldiers.map(() => 0);
    this.director = new DirectorCam(app.stage, { onChange: (on) => this.syncDirectorBtn(on) });
    app.stage.world.setBarricades(this.b.barricades);
    app.stage.world.setView({ phase: 'battle', battle: this.b, owner: 'def' });
    app.stage.units.reset();
    app.stage.fx.clear();
    app.stage.fx.ground = app.stage.world.heightAt;
    app.stage.fx.setSmoke(app.stage.world.fireSpots());
    this.build();
    // We're inside the tap that started the baque: a fine moment to wake the audio up.
    audio.installUnlock();
    audio.unlock();
    audio.battleStart();
    app.onTap = (x, y) => this.tapWorld(x, y);
    this.unhook = app.stage.onFrame((dt, time) => this.frame(dt, time));
    if (!this.refacing) this.say(t('radio.start'), 'good');
  }

  private get side(): Side {
    return this.o.side;
  }

  private syncDirectorBtn(on: boolean): void {
    if (!this.directorBtn) return;
    this.directorBtn.classList.toggle('on', on);
    this.directorBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  private build(): void {
    const own = this.side;
    this.directorBtn = h('button', {
      class: 'cam-toggle',
      'aria-pressed': 'false',
      onclick: () => {
        if (this.refacing > 0 || this.b.result) return;
        this.director.toggle();
      },
    }, `◉ ${t('hud.director')}`) as HTMLButtonElement;
    const top = h('div', { class: 'topbar' },
      h('div', { class: `title-chip ${own === 'def' ? 'def' : ''}` }, this.o.replay ? t('hud.replay') : t(own === 'atk' ? 'hud.live.atk' : 'hud.live.def')),
      this.ponto,
      h('div', { class: 'spacer' }),
      this.timer,
      h('div', { class: 'spacer' }),
      this.directorBtn,
      this.o.replay ? h('div', { class: 'speed' }, ...[1, 2, 4].map((s) => h('button', { class: s === this.speed ? 'on' : '', onclick: (e: Event) => this.setSpeed(s, e.target as HTMLElement) }, `${s}×`)),
        h('button', { onclick: () => this.skip() }, '⏭')) : null,
      h('button', { class: 'iconbtn', onclick: () => this.quit(), 'aria-label': 'menu' }, '✕'),
    );
    this.top = top;
    this.root.append(this.labels.el, this.beat, top, this.radio, this.app.slicer(), this.pauseEl,
      h('div', { class: 'kbd-hints nohit' }, t(this.o.replay ? 'kbd.hints' : 'kbd.hints.live')));

    if (this.o.live) {
      this.rojoes.title = t('call.rojoes.d');
      const calls = h('div', { class: 'calls' }, this.rojoes);
      for (const c of CALLS) {
        const btn = h('button', { class: `call ${c}`, title: t(`call.${c}.d`), onclick: () => this.call(c) }, t(`call.${c}`), h('small', {}, t('call.all')));
        this.callBtns.push(btn);
        calls.append(btn);
      }
      this.targetChip.onclick = () => { this.selected = -1; };
      calls.prepend(this.targetChip);
      this.callsEl = calls;
      this.root.append(calls);
      const moms = h('div', { class: 'momentos' });
      for (const s of this.b.soldiers) {
        if (s.side !== own || !s.hero?.momento) continue;
        const el = h('button', {
          class: 'mom',
          title: t(`momento.${s.hero.momento}.d`),
          onclick: () => this.b.issue(own, { type: 'momento', heroId: s.hero!.id }),
        },
          h('b', {}, s.hero.vulgo), h('small', {}, `★ ${t(`momento.${s.hero.momento}`)}`));
        this.momBtns.push({ el, s });
        moms.append(el);
      }
      if (this.b.reserveCount(own) > 0) {
        this.reforcoBtn = h('button', { class: 'reforco', onclick: () => {
          this.b.issue(own, { type: 'reforco' });
          this.o.guide?.onCommand?.('reforco');
        } }, `+ ${t('call.reforco')}`);
        moms.append(this.reforcoBtn);
      }
      this.momsEl = moms;
      this.root.append(moms);
    }
    if (this.refacing) {
      this.refaceBox = h('div', { class: 'refacing' }, h('b', {}), h('span', {}, t('refacing.hint')),
        h('div', { style: 'margin-top:6px;display:flex;gap:6px;justify-content:center' },
          h('button', { class: 'btn ghost', style: 'font-size:16px;padding:6px 12px', onclick: () => this.turnSelected() }, `${t('deploy.turn')} ↻`),
          h('button', { class: 'btn def', style: 'font-size:16px;padding:6px 12px', onclick: () => { this.refacing = 0; this.startFight(); } }, t('deploy.go'))));
      this.root.append(this.refaceBox);
    }
    this.app.ui.append(this.root);
  }

  /** C4 · Desktop keys: Space pause, 1/2/3 speed (replays), D Director Cam, Esc lets go of the selected squad. */
  onKey(e: KeyboardEvent): boolean {
    if (e.repeat) return false;
    const k = e.key;
    if (k === ' ' || k === 'Spacebar') {
      if (this.b.result) return false;
      this.paused = !this.paused;
      this.pauseEl.classList.toggle('on', this.paused);
      return true;
    }
    if ((k === '1' || k === '2' || k === '3') && this.o.replay) {
      const i = Number(k) - 1;
      const btn = this.top?.querySelectorAll<HTMLElement>('.speed button')[i];
      if (btn) this.setSpeed([1, 2, 4][i], btn);
      return true;
    }
    if (k === 'd' || k === 'D') {
      if (!this.directorBtn || this.directorBtn.disabled) return false;
      this.directorBtn.click();
      return true;
    }
    if (k === 'Escape' && this.selected >= 0) {
      this.selected = -1;
      return true;
    }
    return false;
  }

  private setSpeed(s: number, el: HTMLElement): void {
    this.speed = s;
    el.parentElement?.querySelectorAll('button').forEach((b) => b.classList.remove('on'));
    el.classList.add('on');
  }

  private skip(): void {
    while (!this.b.result) {
      this.b.step();
      this.b.drainEvents();
    }
    this.endAt = this.now;
  }

  private call(c: CallId): void {
    // While the guide holds the clock it asked for a call to the whole bonde, whoever is selected.
    const sq = this.selected >= 0 && !this.o.guide?.holding ? this.b.squads[this.selected].id : undefined;
    this.b.issue(this.side, { type: 'call', call: c, squad: sq });
    this.o.guide?.onCommand?.(c);
  }

  private tapSquad(idx: number): void {
    const q = this.b.squads[idx];
    if (q.side !== this.side) return;
    this.selected = this.selected === idx ? -1 : idx;
  }

  private tapWorld(x: number, y: number): void {
    const node = this.app.stage.pickNode(x, y);
    const s = this.b.soldiers.find((z) => z.side === this.side && (z.node === node || z.to === node) && z.status === 'active');
    if (s) this.tapSquad(s.squad);
    else this.selected = -1;
  }

  /** Defesa ao vivo: you can turn squads during the attacker's deploy, not move them. */
  private turnSelected(): void {
    if (this.selected < 0) return;
    const q = this.b.squads[this.selected];
    q.facing = ((q.facing + 1) % 8) as Dir8;
    const [fx, fy] = DIR_VEC[q.facing];
    for (const id of q.soldiers) {
      this.b.soldiers[id].fx = fx;
      this.b.soldiers[id].fy = fy;
    }
    this.b.updateSpotting();
  }

  private startFight(): void {
    this.refaceBox?.remove();
    this.refaceBox = null;
    this.app.stage.clearFan();
    this.say(t('radio.start'), 'good');
  }

  private frame(dt: number, time: number): void {
    this.now = time;
    const b = this.b;
    if (this.refacing > 0) {
      this.refacing -= dt;
      (this.refaceBox?.querySelector('b') as HTMLElement).textContent = t('refacing', { s: Math.max(0, Math.ceil(this.refacing)) });
      if (this.refacing <= 0) this.startFight();
      const q = b.squads[this.selected];
      if (q) {
        const s = b.soldiers[q.soldiers[0]];
        const [fx, fy] = DIR_VEC[q.facing];
        this.app.stage.setFan(s.node, fx, fy, q.kit.omni ? q.kit.vision : q.kit.range, q.kit.omni, PAL.def);
        if (this.refaceBox) (this.refaceBox.querySelector('button') as HTMLButtonElement).textContent = `${t('deploy.turn')} ${COMPASS[q.facing]} · ${this.names[q.idx]}`;
      }
    } else if (!b.result) {
      const guide = this.o.guide;
      if (guide) guide.frame(b, this.root);
      const held = !!guide?.holding;
      if (!this.paused && !held) this.acc += dt * this.speed * this.timeScale(time);
      let steps = 0;
      while (this.acc >= 1 / TICK_HZ && steps < 8 * Math.ceil(this.speed) && !b.result) {
        // The guide looks before every tick, so its beats land on the same tick however the frames fall.
        if (guide) {
          guide.frame(b, this.root);
          if (guide.holding) {
            this.acc = 0;
            break;
          }
        }
        b.step();
        this.acc -= 1 / TICK_HZ;
        steps++;
        for (const e of b.drainEvents()) {
          this.onEvent(e);
          guide?.onEvent?.(e, b);
        }
      }
      if (guide) this.root.classList.toggle('coach-hold', guide.holding);
      if (guide?.holding) this.lastSaid = time;
      else if (!b.result && time - this.lastSaid > this.lullGap) this.lull();
      if (!b.result) this.watchCaramelo();
    } else if (this.endAt < 0) {
      for (const e of b.drainEvents()) this.onEvent(e);
      this.endAt = time;
    }
    const alpha = b.result ? 0 : Math.min(1, this.acc * TICK_HZ);
    const viewer = this.o.replay ? null : this.side;
    if (this.refacing <= 0 && !b.result) this.director.update(b, alpha, viewer, dt, time);
    this.app.stage.units.selectedSquad = this.selected;
    this.app.stage.units.sync(b, alpha, viewer, time);
    if (time - this.safeAt > 0.5) this.measureSafe(time);
    this.labels.update(b, alpha, viewer, this.side, time, this.selected, this.names);
    this.hud();
    if (this.endAt >= 0 && time - this.endAt > 2.2) {
      const r = b.result!;
      this.destroy();
      this.o.onEnd(r, b);
    }
  }

  private hud(): void {
    const b = this.b;
    const left = b.secondsLeft;
    this.timer.textContent = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
    this.timer.classList.toggle('ot', b.overtime || left < 10);
    const st = b.ponto;
    this.ponto.className = `ponto-chip ${st}`;
    this.ponto.textContent = b.overtime ? `${t('hud.overtime')} · ${t(`hud.ponto.${st}`)}` : t(`hud.ponto.${st}`);
    const fighting = this.refacing <= 0 && !b.result;
    if (this.directorBtn) this.directorBtn.disabled = !fighting;
    if (!this.o.live) return;
    const own = this.side;
    const rCount = b.rojoes[own];
    if (this.rojoes.dataset.n !== String(rCount)) {
      this.rojoes.dataset.n = String(rCount);
      this.rojoes.replaceChildren(`✺ ${rCount}`, h('small', {}, t('call.rojoes')));
    }
    const target = this.selected >= 0 ? this.names[this.selected] : t('call.all');
    for (const btn of this.callBtns) {
      btn.disabled = !fighting || b.rojoes[own] <= 0;
      (btn.querySelector('small') as HTMLElement).textContent = target;
    }
    this.targetChip.style.display = this.selected >= 0 ? '' : 'none';
    this.targetChip.textContent = `${t('hud.target', { name: target })} ✕`;
    for (const m of this.momBtns) {
      const ok = fighting && b.canMomento(m.s);
      m.el.disabled = !ok;
      m.el.classList.toggle('used', m.s.momentoUsed);
    }
    if (this.reforcoBtn) this.reforcoBtn.disabled = !fighting || !b.canReforco(own);
  }

  /**
   * C3 · Where labels may go: below the top bar (timer, Ponto chip) and clear of the calls dock, the Momentos and the
   * slicer. Read twice a second, at the top of the frame, so it never interleaves with the labels' writes.
   */
  private measureSafe(time: number): void {
    this.safeAt = time;
    const r = (el: Element | null): Rect | null => {
      if (!el || !(el as HTMLElement).offsetParent) return null;
      const b = el.getBoundingClientRect();
      return b.width > 0 ? { x0: b.left, y0: b.top, x1: b.right, y1: b.bottom } : null;
    };
    const chips = this.top ? [...this.top.children].map(r).filter((x): x is Rect => !!x) : [];
    const safeTop = chips.length ? Math.max(...chips.map((c) => c.y1)) + 4 : 0;
    // The radio's lines, one by one (they're as wide as their text), so labels don't slide under the chatter.
    const radio = [...this.radio.children].filter((el) => (el as HTMLElement).style.opacity !== '0').map(r);
    // The desktop key hints (C4) until they fade out: a label under them reads as garbage.
    const kbd = this.root.querySelector('.kbd-hints');
    const kbdOn = kbd && getComputedStyle(kbd).opacity !== '0' ? r(kbd) : null;
    const obstacles = [r(this.callsEl), r(this.momsEl), r(this.root.querySelector('.slicer')), r(this.refaceBox), kbdOn, ...radio]
      .filter((x): x is Rect => !!x)
      .map((o) => ({ x0: o.x0 - 4, y0: o.y0 - 4, x1: o.x1 + 4, y1: o.y1 + 4 }));
    this.labels.setSafe(safeTop, window.innerHeight - 4, obstacles);
  }

  /** The presentation clock: a Momento dips it to ~30% for a beat, then eases back. Never touches the sim's step. */
  private timeScale(time: number): number {
    const k = (time - this.beatAt) / 0.35;
    if (k < 0 || k >= 1) return 1;
    return k < 0.45 ? 0.3 : 0.3 + 0.7 * ((k - 0.45) / 0.55);
  }

  private momentoBeat(own: boolean): void {
    this.beatAt = this.now;
    this.beat.className = 'momento-beat';
    void this.beat.offsetWidth; // restart the animation
    this.beat.className = `momento-beat on ${own ? 'own' : 'enemy'} ${this.app.settings.flashes ? 'calm' : ''}`;
  }

  /** Shown to the person watching? Their own side, or an enemy they can see. */
  private visible(s: Soldier): boolean {
    return this.o.replay || s.side === this.side || this.b.spotted[this.side][s.id] === 1;
  }

  /** A word over someone's head, at most one every 0.4 s overall and one per (soldier, kind) every `every` s. */
  private callout(s: Soldier, key: string, text: string, kind: 'placa' | 'perk', every: number): void {
    if (!this.visible(s)) return;
    const k = `${s.id}:${key}`;
    if (this.now - (this.calloutAt[k] ?? -99) < every || this.now - this.lastCallout < 0.4) return;
    this.calloutAt[k] = this.now;
    this.lastCallout = this.now;
    this.pos(s, this.v).y += 0.95;
    this.labels.callout(this.v, text, kind, this.now);
  }

  /** The perks worth a callout when they actually decide a shot (B10a's rules, read back from the hit). */
  private perkCallout(e: Extract<BattleEvent, { t: 'shot' }>): void {
    if (!e.hit) return;
    const b = this.b;
    const s = b.soldiers[e.from];
    const perks = s.hero?.perks;
    if (!perks?.length) return;
    const g = b.g;
    const sn = g.nodes[s.node];
    const tn = g.nodes[b.soldiers[e.to].node];
    if (!sn || !tn) return;
    if (perks.includes('tiroDeLaje') && sn.level - tn.level >= 1) {
      this.callout(s, 'tiroDeLaje', t('perk.tiroDeLaje'), 'perk', 6);
      return;
    }
    if (perks.includes('furoRapido') && g.los[s.node * g.nodes.length + b.soldiers[e.to].node] === 1) {
      const dx = sn.cx - tn.cx;
      const dy = sn.cy - tn.cy;
      const dl = sn.level - tn.level;
      if (Math.sqrt(dx * dx + dy * dy + dl * dl) <= 4.5) this.callout(s, 'furoRapido', t('perk.furoRapido'), 'perk', 6);
    }
  }

  // ------------------------------------------------------------------ events → FX + radio

  private pos(s: Soldier, out: THREE.Vector3): THREE.Vector3 {
    return soldierPos(this.b, s, 0, this.app.stage.world.coords, out);
  }

  private onEvent(e: BattleEvent): void {
    const b = this.b;
    const own = this.side;
    const fx = this.app.stage.fx;
    this.director.onEvent(b, e, this.o.replay ? null : own, this.now);
    switch (e.t) {
      case 'shot': {
        this.hear(e.from, e.momento);
        if (!this.heardFirstShot) {
          this.heardFirstShot = true;
          this.chat(this.banter.morro('firstShot', 0.85), 'morro');
        }
        const s = b.soldiers[e.from];
        const tg = b.soldiers[e.to];
        this.app.stage.units.muzzle(b, s, 0, this.v);
        this.pos(tg, this.w).y += 0.35;
        fx.shot(this.v, this.w, e.hit, s.side === 'atk' ? PAL.tracerAtk : PAL.tracerDef, s.kit.id === 'contencao' || e.momento);
        if (e.hit) {
          const plate = b.stats[e.to]?.plateHits ?? 0;
          if (plate > this.plateSeen[e.to]) {
            this.plateSeen[e.to] = plate;
            this.callout(tg, 'placa', t('callout.placa'), 'placa', 2.5);
          }
          this.perkCallout(e);
          // A doze going off close to where you're looking.
          if (s.kit.id === 'barricadeiro' && this.v.distanceTo(this.app.stage.controls.target) < 7) this.app.stage.shake(0.22);
        }
        break;
      }
      case 'kill': {
        const v = b.soldiers[e.victim];
        if (v.side === own) this.throttled('lossOwn', 2, t('radio.killOwn', { squad: this.names[v.squad] }), 'bad');
        else this.throttled('killEnemy', 2.5, t('radio.killEnemy'), 'good');
        break;
      }
      case 'heroDown': {
        const s = b.soldiers[e.soldier];
        if (s.side === own) { this.say(t('radio.heroDownOwn', { name: s.hero!.vulgo, g: s.hero!.gender }), 'bad'); vibrate([90, 60, 90]); }
        else this.say(t('radio.heroDownEnemy', { name: s.hero!.vulgo, g: s.hero!.gender }), 'good');
        if (this.visible(s)) this.app.stage.shake(s.side === own ? 0.5 : 0.3);
        break;
      }
      case 'heroSaved': {
        const s = b.soldiers[e.soldier];
        if (s.side === own) this.say(t('radio.heroSaved', { name: s.hero!.vulgo, g: s.hero!.gender }), 'good');
        // Catador: the one who dragged them out, if they're quick at it.
        for (const r of b.soldiers) {
          if (r.side !== s.side) continue;
          const n = b.stats[r.id]?.rescues ?? 0;
          if (n > this.rescuesSeen[r.id]) {
            this.rescuesSeen[r.id] = n;
            if (r.hero?.perks?.includes('catador')) this.callout(r, 'catador', t('perk.catador'), 'perk', 6);
          }
        }
        break;
      }
      case 'heroDead': {
        const s = b.soldiers[e.soldier];
        this.say(t(s.side === own ? 'radio.heroDead' : 'radio.heroDeadEnemy', { name: s.hero!.vulgo, g: s.hero!.gender }), s.side === own ? 'bad' : 'enemy');
        if (s.side === own) {
          this.griefUntil = this.now + 25;
          this.griefPending = true;
        }
        break;
      }
      case 'pinned': {
        const q = b.squads[e.squad];
        if (q.side === own) this.say(t('radio.pinned', { squad: this.names[q.idx], g: q.plan.heroes?.[0]?.gender ?? 'm' }), 'bad');
        break;
      }
      case 'rout': {
        const q = b.squads[e.squad];
        if (q.side === own) { this.say(t('radio.routOwn', { squad: this.names[q.idx] }), 'bad'); vibrate(180); }
        else this.say(t('radio.routEnemy'), 'good');
        break;
      }
      case 'rally': {
        const q = b.squads[e.squad];
        if (q.side === own) this.say(t('radio.rally', { squad: this.names[q.idx] }), 'good');
        break;
      }
      case 'call': {
        const from = e.olheiro >= 0 ? this.pos(b.soldiers[e.olheiro], this.v) : this.centroid(e.side, this.v);
        fx.rojao(from, PAL.call[e.call]);
        this.app.stage.shake(0.3);
        this.hearRojao(e.side, e.squad);
        if (e.side === own) { this.say(t('radio.callOwn', { call: t(`call.${e.call}`) })); vibrate([25, 40, 25]); }
        else this.say(t('radio.callEnemy'), 'enemy');
        this.chat(this.banter.morro('rojao', 0.3), 'morro');
        break;
      }
      case 'momento': {
        const s = b.soldiers[e.soldier];
        fx.momento(this.pos(s, this.v), PAL.momento);
        const key = s.side === own ? 'radio.momento' : 'radio.momentoEnemy';
        this.say(t(key, { name: s.hero!.vulgo, momento: t(`momento.${e.momento}`) }), `momento ${s.side === own ? 'good' : 'enemy'}`);
        this.momentoBeat(s.side === own);
        this.app.stage.shake(0.4);
        break;
      }
      case 'reforco':
        if (e.side === own) this.say(t('radio.reforcoOwn'), 'good');
        break;
      case 'reforcoArrived':
        if (e.side !== own) this.say(t('radio.reforcoEnemy'), 'enemy');
        else this.chat(this.banter.morro('reforco', 0.6), 'morro');
        break;
      case 'sound':
        if (!this.o.replay && e.forSide === own) {
          const c = this.app.stage.world.coords;
          this.labels.sound(this.v.set(c.wx(e.x), e.level + 0.5, c.wz(e.y)), this.now);
        }
        break;
      case 'ponto':
        if (e.state === 'atk') this.say(t('radio.pontoAtk'), own === 'atk' ? 'good' : 'bad');
        else if (e.state === 'contested') this.throttled('ponto', 4, t('radio.pontoContested'));
        break;
      case 'overtime':
        this.say(t('radio.overtime'), 'bad');
        this.chat(this.banter.morro('overtime', 0.9), 'morro');
        break;
      case 'trigger': {
        const q = b.squads[e.squad];
        if (q.side === own) this.say(t('radio.trigger', { squad: this.names[q.idx], action: t(`act.${e.action}`) }));
        break;
      }
      case 'end':
        audio.silence();
        this.app.stage.world.setView({ phase: 'result', owner: e.winner });
        break;
    }
  }

  private centroid(side: Side, out: THREE.Vector3): THREE.Vector3 {
    out.set(0, 0, 0);
    let n = 0;
    for (const s of this.b.soldiers) {
      if (s.side !== side || s.status !== 'active') continue;
      out.add(this.pos(s, this.w));
      n++;
    }
    return n ? out.multiplyScalar(1 / n) : out;
  }

  private throttled(key: string, secs: number, text: string, tone = ''): void {
    if ((this.lastRadio[key] ?? -99) > this.now - secs) return;
    this.lastRadio[key] = this.now;
    this.say(text, tone);
  }

  /** Where a world point sits for the ear: distance from what the camera looks at, and left/right on screen. */
  private ear(p: THREE.Vector3): { dist: number; pan: number } {
    const st = this.app.stage;
    const sp = st.project(p);
    // Drawing-buffer width over pixel ratio = CSS width, without asking the DOM for a layout mid-frame.
    const w = st.renderer.domElement.width / st.renderer.getPixelRatio() || 1;
    return { dist: p.distanceTo(st.controls.target), pan: (sp.x / w) * 2 - 1 };
  }

  /** A shot, as heard by your side: if you can't see the shooter, it comes muffled through the walls. */
  private hear(shooter: number, momento: boolean): void {
    const s = this.b.soldiers[shooter];
    const { dist, pan } = this.ear(this.pos(s, this.w));
    const viewer = this.o.replay ? null : this.side;
    const seen = viewer === null || s.side === viewer || this.b.spotted[viewer][s.id] === 1;
    audio.play(shotCue({ kit: s.kit.id, momento, dist, pan, seen }));
  }

  private hearRojao(side: Side, squad: number): void {
    const q = squad >= 0 ? this.b.squads[squad] : null;
    const s = q ? this.b.soldiers[q.soldiers[0]] : null;
    const p = s && s.node >= 0 ? this.pos(s, new THREE.Vector3()) : this.centroid(side, new THREE.Vector3());
    const { dist, pan } = this.ear(p);
    audio.play(rojaoCue(dist, pan));
  }

  /** Your squads still on their feet, as the banter sees them. */
  private voices(): Voice[] {
    const voices: Voice[] = [];
    for (const q of this.b.squads) {
      if (q.side !== this.side || q.reserve || q.routing) continue;
      if (!q.soldiers.some((id) => this.b.soldiers[id].status === 'active')) continue;
      const hero = q.plan.heroes?.[0];
      voices.push({ squad: q.idx, name: this.names[q.idx], heroId: hero?.id ?? null, g: hero?.gender ?? 'm', kit: q.kit.id });
    }
    return voices;
  }

  /**
   * C6 · B9b: when Caramelo bolts and someone your side can't see is close to him, a `?` and a paw over the dog, two
   * muffled barks, and a line on the radio. Only ever points at the dog, never at the lurker: it's a hunch, not a spot.
   * Not in a replay, and not in the silence after a death.
   */
  private watchCaramelo(): void {
    if (this.o.replay) return;
    const dog = this.app.stage.world.decor.state.caramelo;
    const b = this.b;
    const w = b.g.w;
    const own = this.side;
    this.lurkers.length = 0;
    for (const s of b.soldiers) {
      if (s.side === own || s.status !== 'active' || s.node < 0) continue;
      const cell = b.g.nodes[s.node].cell;
      this.lurkers.push({ cx: cell % w, cy: Math.floor(cell / w), seen: b.spotted[own][s.id] === 1 });
    }
    const view = dog.cell >= 0 ? { mode: dog.mode, cx: dog.cell % w, cy: Math.floor(dog.cell / w) } : null;
    const hit = this.caramelo.update(this.now, view, this.lurkers, this.now < this.griefUntil, this.voices());
    if (!hit) return;
    const at = this.v.set(dog.x, dog.y + 0.7, dog.z);
    this.labels.sound(at, this.now, 'paw');
    const { dist, pan } = this.ear(at);
    audio.play(barkCue(dist, pan));
    this.chat(hit.line, 'chat');
  }

  /** A quiet stretch: someone on your side talks. Not while the bonde is taking in a death. */
  private lull(): void {
    if (this.now < this.griefUntil) return;
    const voices = this.voices();
    if (this.griefPending) {
      this.griefPending = false;
      this.chat(this.banter.grief(voices), 'chat');
    } else this.chat(this.banter.lull(voices), 'chat');
    this.lullGap = 9 + Math.random() * 7;
  }

  private chat(line: Line | null, tone: string): void {
    if (!line) return;
    const text = t(line.key, line.p);
    this.say(line.who ? `${line.who}: ${text}` : text, tone);
  }

  private say(text: string, tone = ''): void {
    this.lastSaid = this.now;
    if (tone !== 'morro') audio.play(squelchCue());
    const line = h('div', { class: tone }, text);
    this.radio.append(line);
    while (this.radio.children.length > 4) this.radio.firstElementChild?.remove();
    this.safeAt = -99; // the radio changed shape: labels re-measure their safe zones next frame
    setTimeout(() => { line.style.opacity = '0'; this.safeAt = -99; }, 5200);
    setTimeout(() => line.remove(), 6000);
  }

  private quit(): void {
    if (!this.o.onQuit) {
      this.app.menu();
      return;
    }
    this.destroy();
    this.o.onQuit(this.b);
  }

  destroy(): void {
    this.unhook();
    this.director.dispose();
    this.app.onTap = null;
    this.app.stage.clearFan();
    this.labels.clear();
    this.root.remove();
  }
}
