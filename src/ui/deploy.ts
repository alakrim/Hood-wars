import * as THREE from 'three';
import { Battle } from '../sim/battle';
import type { Grid } from '../sim/grid';
import { DIR_VEC, type Dir8, type HeroDef, type KitId, type Plan, type Posture, type ScheduledCall, type Side, type Trigger, type TriggerAction, type TriggerCond } from '../sim/types';
import { KITS } from '../content/kits';
import { aiAttackPlan, ATK_TEMPLATES, DEF_TEMPLATES, defensePlan, type AtkTemplateId, type DefTemplateId } from '../content/plans';
import { PAL } from '../render/palette';
import { t } from '../i18n';
import { h } from './dom';
import { kitAbbr } from './labels';
import type { App } from './app';

export interface DeploySquad {
  id: string;
  kit: KitId;
  heroes: HeroDef[];
  anchor: number;
  facing: Dir8;
  posture: Posture;
  trigger?: Trigger;
  reserve: boolean;
  barricadeCell?: number;
}

export interface DeployOptions {
  side: Side;
  squads: DeploySquad[];
  enemy: Plan;
  schedule?: ScheduledCall[];
  timer?: number;
  onDone(plan: Plan): void;
  /** Backing out (✕, or the timer running out with nobody placed). Default: the main menu. */
  onCancel?(): void;
  /** T1 · Someone at your shoulder (Tio Nando): reads the screen after every change and lights tiles up. */
  guide?: DeployGuide;
}

/** What a guide sees of the deploy screen. */
export interface DeployView {
  selected: number;
  squads: readonly DeploySquad[];
  autoTpl: string | null;
  /** Enemies the placement already spots (the intel chip). */
  seen: number;
  root: HTMLElement;
  /** Repaint the tiles (after the guide's `glow` changed). */
  repaint(): void;
}

export interface DeployGuide {
  /** Tiles to light up as a suggestion. */
  glow(): ReadonlySet<number>;
  /** Auto leaves the squads the player put down by hand where they are, and lays the plan around them. */
  autoKeepsPlaced?: boolean;
  /** After every change on the screen (and once at the start). */
  onChange(view: DeployView): void;
}

const NO_GLOW: ReadonlySet<number> = new Set();

const POSTURES: Posture[] = ['segurar', 'avancar', 'flanquear', 'emboscar'];
const CONDS: TriggerCond[] = ['sup70', 'losses50', 'enemyClose', 'signal', 't30', 't60'];
const ACTS: TriggerAction[] = ['recuar', 'avancar', 'segurar', 'flanquear', 'momento'];
const COMPASS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];
const HINT_DEPLOY = 'vulgo.hint.deploy';

type SquadPlan = Plan['squads'][number];

/**
 * C4 · Auto-posicionar: match the player's squads to a house plan's spots. Same kit first (with `byId`, the squad's
 * own spot before that), then any spot the kit can use (`fits`: in the zone, not blocked, a way down for
 * non-climbers, not already taken). Spots are claimed in order, so two squads never share one. `null` = no spot left (the caller sends them as Reforço).
 */
export function assignTemplate(
  squads: readonly { kit: KitId; id?: string }[],
  tpl: readonly SquadPlan[],
  fits: (p: SquadPlan, kit: KitId, taken: ReadonlySet<number>) => boolean,
  byId = false,
): (SquadPlan | null)[] {
  const used = new Set<number>();
  const taken = new Set<number>();
  const out: (SquadPlan | null)[] = squads.map(() => null);
  const passes: ('id' | 'kit' | 'any')[] = byId ? ['id', 'kit', 'any'] : ['kit', 'any'];
  for (const pass of passes) {
    squads.forEach((sq, si) => {
      if (out[si]) return;
      const match = (p: SquadPlan) => pass === 'any' || (pass === 'kit' ? p.kit === sq.kit : p.kit === sq.kit && p.id === sq.id);
      const i = tpl.findIndex((p, pi) => !used.has(pi) && match(p) && fits(p, sq.kit, taken));
      if (i < 0) return;
      used.add(i);
      if (!tpl[i].reserve) taken.add(tpl[i].anchor);
      out[si] = tpl[i];
    });
  }
  return out;
}

/** A non-climber on this node can't get down (no plain walk/stairs/ladder edge out): the "Sem descida" warning. */
export function stuckAt(g: Grid, node: number, kit: KitId): boolean {
  if (KITS[kit].climber) return false;
  return !g.edges[node].some((e) => !e.climberOnly && !g.blocked[e.to]);
}

/**
 * C4 · Auto-posicionar onto the squads, in place: anchor, facing, posture, trigger and barricade from a house plan.
 * Squads the plan has no spot for wait as Reforço. T1 · `keep` names squads the player put down by hand: they stay
 * where they are, and the plan's spots work around them.
 */
export function autoFill(
  g: Grid, zone: ReadonlySet<number>, squads: DeploySquad[], tpl: Plan, keep: ReadonlySet<string> | null = null,
): void {
  const kept = squads.filter((s) => !!keep?.has(s.id) && s.anchor >= 0);
  const held = new Set(kept.map((s) => s.anchor));
  const free = squads.filter((s) => !kept.includes(s));
  // T1 · around squads placed by hand, each squad first takes its own spot on the plan (same id), so moving one
  // squad doesn't reshuffle the rest of the plan.
  const pick = assignTemplate(free, tpl.squads, (p, kit, taken) =>
    !!p.reserve || (zone.has(p.anchor) && !g.blocked[p.anchor] && !stuckAt(g, p.anchor, kit) && !taken.has(p.anchor) && !held.has(p.anchor)),
    !!keep);
  free.forEach((sq, si) => {
    const p = pick[si];
    if (!p) {
      // Nowhere left on this plan: they wait as Reforço.
      sq.anchor = -1;
      sq.reserve = true;
      return;
    }
    sq.reserve = !!p.reserve;
    sq.anchor = p.reserve ? -1 : p.anchor;
    sq.facing = p.facing;
    sq.posture = p.posture;
    const hero = sq.heroes[0];
    sq.trigger = p.trigger && (p.trigger.action !== 'momento' || hero?.momento) ? { ...p.trigger } : undefined;
    sq.barricadeCell = sq.kit === 'barricadeiro' ? p.barricadeCell : undefined;
  });
}

/** The plan the deploy screen hands over: squads on the ground or in reserve, in tray order. */
export function deployPlan(g: Grid, side: Side, squads: readonly DeploySquad[], schedule?: ScheduledCall[]): Plan {
  return {
    side,
    squads: squads.filter((s) => s.anchor >= 0 || s.reserve).map((s) => ({
      id: s.id, kit: s.kit, anchor: s.anchor >= 0 ? s.anchor : (side === 'atk' ? g.atkSpawn[0] : g.defSpawn[0]),
      facing: s.facing, posture: s.posture, trigger: s.trigger, heroes: s.heroes, reserve: s.reserve, barricadeCell: s.barricadeCell,
    })),
    schedule,
  };
}

/** The planning screen: Plano de Ataque or Plano de Defesa. */
export class DeployScreen {
  private sel = -1;
  private preview!: Battle;
  private root = h('div', { class: 'passthru', style: 'position:absolute;inset:0' });
  private tray = h('div', { class: 'tray' });
  private panel = h('div', { class: 'panel', style: 'display:none' });
  private intel = h('span', { class: 'chip intel' });
  private hint = h('div', { class: 'hint' });
  private timerEl = h('div', { class: 'timer' });
  private autoRow = h('div', { class: 'auto-row' });
  private autoTpl: string | null = null;
  /** T1 · squads the player put on the ground with their own tap (a guide's Auto works around them). */
  private byHand = new Set<string>();
  /** T1 · a bouncing marker over what the guide lights up, so it reads even half under the HUD. */
  private pin = h('div', { class: 'coach-pin nohit', 'aria-hidden': 'true' });
  private pinAt = new THREE.Vector3();
  private pinTmp = new THREE.Vector3();
  private firstHint: HTMLElement | null = null;
  /** Enemies the current placement spots (the intel chip). */
  private seen = 0;
  private goBtn!: HTMLButtonElement;
  private left: number;
  private zone: Set<number>;
  private unhook: () => void;
  private ended = false;

  constructor(private app: App, private o: DeployOptions) {
    const g = app.grid;
    this.zone = new Set(o.side === 'atk' ? g.atkDeploy : g.defDeploy);
    this.left = o.timer ?? 0;
    this.build();
    this.rebuild();
    app.stage.world.setView({ phase: 'deploy', battle: null, owner: 'def' });
    app.onTap = (x, y) => this.tap(x, y);
    this.unhook = app.stage.onFrame((dt, time) => this.frame(dt, time));
    this.notify();
  }

  private build(): void {
    const o = this.o;
    const top = h('div', { class: 'topbar' },
      h('div', { class: `title-chip ${o.side === 'def' ? 'def' : ''}` }, t(o.side === 'atk' ? 'deploy.atk.title' : 'deploy.def.title')),
      this.intel,
      h('div', { class: 'spacer' }),
      o.timer ? this.timerEl : null,
      null,
      h('button', { class: 'iconbtn', onclick: () => this.cancel(), 'aria-label': 'menu' }, '✕'),
    );
    this.hint.textContent = t(o.side === 'atk' ? 'deploy.hint.atk' : 'deploy.hint.def');
    this.goBtn = h('button', { class: `btn go ${o.side === 'def' ? 'def' : ''}`, onclick: () => this.finish() },
      t(o.side === 'atk' ? 'deploy.go' : 'deploy.save'));
    top.insertBefore(this.goBtn, top.lastElementChild);
    // T1 · With a guide at your shoulder, the generic hints step aside.
    this.root.append(top, ...(o.guide ? [] : [this.hint]), this.panel, this.autoRow, this.tray, this.app.slicer());
    this.app.ui.append(this.root);
    this.tray.addEventListener('scroll', () => this.trayFade(), { passive: true });
    this.renderAuto();
    this.renderTray();
    let seen = !!o.guide;
    try {
      seen ||= localStorage.getItem(HINT_DEPLOY) === '1';
    } catch {
      /* storage blocked: skip the hint */
    }
    if (!seen) {
      this.firstHint = h('div', { class: 'deploy-hint1' },
        h('span', {}, t('deploy.hint.first')),
        h('button', { class: 'hint-ok', onclick: () => this.dropFirstHint() }, t('hint.dismiss')));
      this.root.append(this.firstHint);
    }
  }

  private dropFirstHint(): void {
    if (!this.firstHint) return;
    try {
      localStorage.setItem(HINT_DEPLOY, '1');
    } catch {
      /* ignore */
    }
    this.firstHint.remove();
    this.firstHint = null;
  }

  /** C4 · Fades on whichever side of the tray has more cards out of view. */
  private trayFade(): void {
    const el = this.tray;
    el.classList.toggle('fade-l', el.scrollLeft > 2);
    el.classList.toggle('fade-r', el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }

  /** C4 · Auto-posicionar: lay the bonde out the way the house plans do, then tweak by hand. */
  private renderAuto(): void {
    const ids: readonly (AtkTemplateId | DefTemplateId)[] = this.o.side === 'atk' ? ATK_TEMPLATES : DEF_TEMPLATES;
    this.autoRow.replaceChildren(
      h('span', { class: 'k' }, t('deploy.auto')),
      ...ids.map((id) => h('button', {
        class: this.autoTpl === id ? 'on' : '',
        'data-tpl': id,
        onclick: () => this.autoPlace(id),
      }, t(`tpl.${id}`))));
  }

  private autoPlace(id: AtkTemplateId | DefTemplateId): void {
    const g = this.app.grid;
    const tpl = this.o.side === 'atk' ? aiAttackPlan(g, id as AtkTemplateId) : defensePlan(g, id as DefTemplateId);
    autoFill(g, this.zone, this.o.squads, tpl, this.o.guide?.autoKeepsPlaced ? this.byHand : null);
    this.autoTpl = id;
    this.dropFirstHint();
    this.renderAuto();
    this.changed();
  }

  private renderTray(): void {
    this.tray.innerHTML = '';
    this.o.squads.forEach((sq, i) => {
      const placed = sq.anchor >= 0;
      const card = h('button', {
        class: `sqcard ${i === this.sel ? 'sel' : ''}`,
        style: `border-top-color:${this.o.side === 'atk' ? '#d65a3a' : '#4b93c9'}`,
        onclick: () => this.select(i),
      },
      h('div', { class: 'k' }, h('span', { class: 'kn' }, t(`kit.${sq.kit}`)), h('span', { class: `badge ${sq.kit}` }, kitAbbr(sq.kit))),
      sq.heroes[0] ? h('div', { class: 'hero-tag', title: t(`kit.${sq.kit}.d`) }, `★ ${sq.heroes[0].vulgo}`) : null,
      h('div', { class: 's', title: t(`kit.${sq.kit}.d`) }, t(`kit.${sq.kit}.d`)),
      h('div', { class: `state ${placed ? 'placed' : sq.reserve ? 'res' : ''}` },
        sq.reserve ? t('deploy.reserve') : placed ? `${t('deploy.placed')} ${COMPASS[sq.facing]}` : '—'),
      );
      this.tray.append(card);
    });
    this.goBtn.disabled = !this.o.squads.some((s) => s.anchor >= 0);
    this.trayFade();
  }

  private select(i: number): void {
    this.sel = this.sel === i ? -1 : i;
    this.renderTray();
    this.renderPanel();
    this.paint();
    this.notify();
  }

  /** T1 · Tell the guide what the screen looks like now. */
  private notify(): void {
    this.o.guide?.onChange({
      selected: this.sel, squads: this.o.squads, autoTpl: this.autoTpl, seen: this.seen, root: this.root,
      repaint: () => this.paint(),
    });
  }

  private renderPanel(): void {
    const sq = this.o.squads[this.sel];
    if (!sq) {
      this.panel.style.display = 'none';
      this.hint.textContent = t(this.o.side === 'atk' ? 'deploy.hint.atk' : 'deploy.hint.def');
      return;
    }
    this.panel.style.display = '';
    this.hint.textContent = sq.anchor < 0 && !sq.reserve ? t('deploy.place') : '';
    this.hint.style.display = this.hint.textContent ? '' : 'none';
    const hero = sq.heroes[0];
    const postures = h('div', { class: 'postures' }, ...POSTURES.map((p) =>
      h('button', { class: sq.posture === p ? 'on' : '', title: t(`posture.${p}.d`), onclick: () => { sq.posture = p; this.changed(); } }, t(`posture.${p}`))));
    const cond = h('select', { onchange: (e: Event) => {
      const v = (e.target as HTMLSelectElement).value;
      sq.trigger = v ? { cond: v as TriggerCond, action: sq.trigger?.action ?? 'recuar' } : undefined;
      this.changed();
    } }, h('option', { value: '' }, t('deploy.trigger.none')), ...CONDS.map((c) => h('option', { value: c, selected: sq.trigger?.cond === c }, `${t('deploy.trigger.if')} ${t(`cond.${c}`)}`)));
    const act = h('select', { disabled: !sq.trigger, onchange: (e: Event) => {
      if (sq.trigger) sq.trigger.action = (e.target as HTMLSelectElement).value as TriggerAction;
      this.changed();
    } }, ...ACTS.filter((a) => a !== 'momento' || hero?.momento).map((a) => h('option', { value: a, selected: sq.trigger?.action === a }, `${t('deploy.trigger.then')} ${t(`act.${a}`)}`)));
    const stuck = sq.anchor >= 0 && this.stuck(sq.anchor, sq.kit);
    this.panel.scrollTop = 0;
    this.panel.replaceChildren(
      h('h3', {}, hero ? `${hero.vulgo}` : t(`kit.${sq.kit}`)),
      h('div', { class: 'desc' }, hero ? `${t(`kit.${sq.kit}`)} · ${hero.name}, ${hero.age}` : t(`kit.${sq.kit}.d`)),
      hero?.momento ? h('div', { class: 'desc', style: 'color:#f0c47a' }, `★ ${t(`momento.${hero.momento}`)} — ${t(`momento.${hero.momento}.d`)}`) : '',
      h('div', { class: 'acts' },
        h('button', { disabled: sq.anchor < 0, onclick: () => { sq.facing = ((sq.facing + 1) % 8) as Dir8; this.changed(); } }, `${t('deploy.turn')} ${COMPASS[sq.facing]}`),
        h('button', { class: sq.reserve ? 'on' : '', onclick: () => {
          sq.reserve = !sq.reserve;
          if (sq.reserve) {
            sq.anchor = -1;
            this.byHand.delete(sq.id);
          }
          this.changed();
        } }, t('deploy.reserve')),
        h('button', { disabled: sq.anchor < 0, onclick: () => { sq.anchor = -1; this.byHand.delete(sq.id); this.changed(); } }, t('deploy.remove')),
      ),
      h('div', { class: 'lbl' }, t('deploy.posture')), postures,
      h('div', { class: 'desc', style: 'margin-top:3px' }, t(`posture.${sq.posture}.d`)),
      h('div', { class: 'lbl' }, t('deploy.trigger')),
      h('div', { class: 'desc' }, t('deploy.trigger.d')),
      cond, act,
      stuck ? h('div', { class: 'warn' }, t('deploy.stuck')) : '',
    );
  }

  private stuck(node: number, kit: KitId): boolean {
    return stuckAt(this.app.grid, node, kit);
  }

  private changed(): void {
    this.rebuild();
    this.renderTray();
    this.renderPanel();
    this.notify();
  }

  private plan(): Plan {
    return deployPlan(this.app.grid, this.o.side, this.o.squads, this.o.schedule);
  }

  /** Rebuild the preview battle: real placement + real intel, no time passing. */
  private rebuild(): void {
    const mine = this.plan();
    const atk = this.o.side === 'atk' ? mine : this.o.enemy;
    const def = this.o.side === 'atk' ? this.o.enemy : mine;
    this.preview = new Battle({ grid: this.app.grid, kits: KITS, atk, def, seed: 1, preview: true });
    const side = this.o.side;
    const seen = this.preview.soldiers.filter((s) => s.side !== side && this.preview.spotted[side][s.id]).length;
    this.seen = seen;
    this.intel.textContent = seen > 0 ? t('deploy.intel', { n: seen }) : t('deploy.intel.none');
    this.intel.style.display = side === 'atk' ? '' : 'none';
    // Barricades: yours always; theirs only if one of your people can see the spot.
    const N = this.app.grid.nodes.length;
    const visible = this.preview.barricades.filter((cell) => {
      if (side === 'def') return true;
      const bn = this.app.grid.nodeOfCell[cell];
      return this.preview.soldiers.some((s) => s.side === side && s.node >= 0 && this.preview.g.los[s.node * N + bn] > 0);
    });
    this.app.stage.world.setBarricades(visible);
    this.paint();
  }

  private paint(): void {
    const g = this.app.grid;
    const sideCol = this.o.side === 'atk' ? PAL.atk : PAL.def;
    const sel = this.o.squads[this.sel];
    const selNodes = new Set<number>();
    if (sel && sel.anchor >= 0) {
      const q = this.preview.squads.find((x) => x.id === sel.id);
      q?.soldiers.forEach((id) => selNodes.add(this.preview.soldiers[id].node));
    }
    const ponto = new Set(g.pontoNodes);
    const glow = this.o.guide?.glow() ?? NO_GLOW;
    this.app.stage.paintTiles((n, c) => {
      if (selNodes.has(n)) c.setRGB(0.55, 0.55, 0.5);
      else if (glow.has(n)) c.setRGB(1, 0.74, 0.2);
      else if (ponto.has(n)) c.setRGB(0.35, 0.12, 0.06);
      else if (this.zone.has(n) && !g.blocked[n]) c.copy(sideCol).multiplyScalar(sel && sel.anchor < 0 ? 0.32 : 0.14);
    });
    if (sel && sel.anchor >= 0) {
      const kit = KITS[sel.kit];
      const [fx, fy] = DIR_VEC[sel.facing];
      this.app.stage.setFan(sel.anchor, fx, fy, kit.omni ? kit.vision : kit.range, kit.omni, sideCol);
    } else this.app.stage.clearFan();
    this.app.stage.units.selectedSquad = sel ? (this.preview.squads.find((x) => x.id === sel.id)?.idx ?? -1) : -1;
  }

  private tap(x: number, y: number): void {
    const node = this.app.stage.pickNode(x, y);
    if (node < 0) return;
    // Tapping one of your soldiers selects their squad.
    const hit = this.preview.soldiers.find((s) => s.side === this.o.side && s.node === node);
    const sq = this.o.squads[this.sel];
    if (sq && this.zone.has(node) && !this.app.grid.blocked[node]) {
      const clash = this.o.squads.some((o, i) => i !== this.sel && o.anchor === node);
      if (!clash) {
        sq.anchor = node;
        sq.reserve = false;
        this.byHand.add(sq.id);
        this.dropFirstHint();
        if (this.autoTpl) {
          this.autoTpl = null;
          this.renderAuto();
        }
        this.changed();
        return;
      }
    }
    if (hit) {
      const idx = this.o.squads.findIndex((s) => s.id === this.preview.squads[hit.squad].id);
      if (idx >= 0 && idx !== this.sel) this.select(idx);
      return;
    }
    if (sq && !this.zone.has(node)) {
      this.hint.style.display = '';
      this.hint.textContent = t('deploy.invalid');
    }
  }

  private frame(dt: number, time: number): void {
    if (this.ended) return;
    this.app.stage.units.sync(this.preview, 0, this.o.side, time);
    if (this.o.guide) this.placePin();
    if (this.o.timer) {
      this.left -= dt;
      this.timerEl.textContent = `${Math.max(0, Math.ceil(this.left))}s`;
      this.timerEl.classList.toggle('ot', this.left < 10);
      if (this.left <= 0) {
        // Out of time: anything unplaced stays home.
        if (this.o.squads.some((s) => s.anchor >= 0)) this.finish();
        else this.cancel();
      }
    }
  }

  private placePin(): void {
    const glow = this.o.guide!.glow();
    if (!glow.size) {
      this.pin.hidden = true;
      return;
    }
    const { coords } = this.app.stage.world;
    this.pinAt.set(0, 0, 0);
    for (const n of glow) this.pinAt.add(coords.node(n, this.pinTmp));
    this.pinAt.multiplyScalar(1 / glow.size);
    this.pinAt.y += 0.35;
    const p = this.app.stage.project(this.pinAt);
    if (!this.pin.isConnected) this.root.append(this.pin);
    this.pin.hidden = p.behind;
    this.pin.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
  }

  private cancel(): void {
    if (!this.o.onCancel) {
      this.app.menu();
      return;
    }
    if (this.ended) return;
    this.destroy();
    this.o.onCancel();
  }

  private finish(): void {
    if (this.ended) return;
    this.ended = true;
    const plan = this.plan();
    this.destroy();
    this.o.onDone(plan);
  }

  destroy(): void {
    this.ended = true;
    this.unhook();
    this.app.onTap = null;
    this.app.stage.clearFan();
    this.app.stage.paintTiles(() => undefined);
    this.app.stage.units.selectedSquad = -1;
    this.root.remove();
  }
}
