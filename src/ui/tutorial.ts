import { Battle, type BattleEvent } from '../sim/battle';
import type { Grid } from '../sim/grid';
import type { CallId, Plan, TimeOfDay } from '../sim/types';
import { KITS } from '../content/kits';
import { ATTACK_ROSTER, type AtkTemplateId, type DefTemplateId } from '../content/plans';
import { t } from '../i18n';
import { h } from './dom';
import type { DeployGuide, DeploySquad, DeployView } from './deploy';
import type { BattleGuide } from './battle';

/**
 * T1 · Primeiro Baque: Tio Nando (design bible §1.2, the mentor who talks papo reto) walks a new cria through one
 * attack, and every beat waits for the player's own tap. He reads the deploy screen and the fight, lights up what
 * to touch, and holds the battle clock while he talks: the same stop as Space, so the rules never change.
 *
 * The fight is fixed so it teaches instead of punishing: Largo da Boca à tarde (daylight reads best) against Fecha a
 * Entrada, the softest house defense. His beats start on exact ticks (`FightCoach` runs before every sim step), so
 * the fight plays out the same for everyone who follows him. The seed was picked by playing the coach through the
 * sim, with players early, off-script and freelancing afterwards; tests/tutorial.test.ts keeps it honest. Skipping
 * his calls still loses: that's the lesson.
 */
export const TUTORIAL = {
  map: 'uma-laje',
  tod: 'tarde' as TimeOfDay,
  defense: 'fechaEntrada' as DefTemplateId,
  auto: 'escadaria' as AtkTemplateId,
  seed: 180,
  /**
   * Where Tio Nando lights up the laje for the Olheiro, as map cells (x, y): two storeys up with a way down, five of
   * the enemy in sight, and a parapet that keeps him alive through the fight. Hand-picked, like the house plans: the
   * roofs next to it see as much (the top ones one more), but leave him in the open or the bonde stranded.
   */
  lookout: [[8, 3]] as ReadonlyArray<readonly [number, number]>,
} as const;

/** When the fight beats come (seconds of battle clock): Sinal, Reforço after the Sinal, Avança unless pinned first. */
export const BEATS = { sinal: 3, reforcoAfter: 6, avanca: 28, soloFor: 8 } as const;

const DONE_KEY = 'vulgo.tutorial';
const DEPLOY_HINT_KEY = 'vulgo.hint.deploy';
/** Ten beats in all: five on the deploy screen, five in the fight. */
const TOTAL = 10;

/** Done or dismissed. Storage blocked counts as done: no nagging on every launch. */
export function tutorialDone(): boolean {
  try {
    return localStorage.getItem(DONE_KEY) === 'done';
  } catch {
    return true;
  }
}

export function markTutorialDone(): void {
  try {
    localStorage.setItem(DONE_KEY, 'done');
    // Tio Nando already taught the deploy screen: its one-line first-time hint would only repeat him.
    localStorage.setItem(DEPLOY_HINT_KEY, '1');
  } catch {
    /* storage blocked */
  }
}

/** The attack roster with the Olheiro first: the first card he points at is the first in the tray. */
export function tutorialSquads(): DeploySquad[] {
  const olh = ATTACK_ROSTER.filter((r) => r.kit === 'olheiro');
  const rest = ATTACK_ROSTER.filter((r) => r.kit !== 'olheiro');
  return [...olh, ...rest].map((r) => ({
    id: r.id, kit: r.kit, heroes: r.heroes, anchor: -1, facing: 0, posture: r.posture,
    trigger: r.trigger ? { ...r.trigger } : undefined, reserve: false,
  }));
}

/** The lookout laje's standable nodes (the roof, not the beco under it). */
export function lookoutNodes(g: Grid): Set<number> {
  return new Set(TUTORIAL.lookout.map(([x, y]) => g.nodeOfCell[y * g.w + x]).filter((n) => n >= 0));
}

/** How many of the enemy an Olheiro alone spots from `node`: the same preview the deploy screen's intel chip runs. */
export function seesFrom(g: Grid, enemy: Plan, node: number): number {
  const atk: Plan = { side: 'atk', squads: [{ id: 'a-olh', kit: 'olheiro', anchor: node, facing: 0, posture: 'segurar', heroes: [] }] };
  const b = new Battle({ grid: g, kits: KITS, atk, def: enemy, seed: 1, preview: true });
  return b.soldiers.filter((s) => s.side === 'def' && b.spotted.atk[s.id]).length;
}

interface CoachButton {
  label: string;
  primary?: boolean;
  onclick(): void;
}

/** Tio Nando's card: who's talking, what he says, sometimes a button. Marks the thing to touch with a pulse. */
class CoachCard {
  readonly el = h('div', { class: 'coach', role: 'status', 'aria-live': 'polite' });
  private marked: Element[] = [];
  private key = '';

  constructor(place: 'deploy' | 'battle') {
    this.el.classList.add(`at-${place}`);
  }

  /** Re-renders only when the words change, so the pulse and focus don't flicker on every frame. */
  say(step: number, text: string, buttons: CoachButton[] = []): void {
    const key = `${step}|${text}|${buttons.map((b) => b.label).join('|')}`;
    if (key === this.key) return;
    this.key = key;
    this.el.hidden = false;
    const parts: HTMLElement[] = [
      h('div', { class: 'coach-who' },
        h('i', { class: 'coach-av', 'aria-hidden': 'true' }, 'TN'),
        h('b', {}, t('tut.name')),
        h('span', {}, t('tut.role')),
        h('small', {}, t('tut.step', { n: step, total: TOTAL }))),
      h('p', {}, text),
    ];
    if (buttons.length) {
      parts.push(h('div', { class: 'coach-btns' }, ...buttons.map((b) =>
        h('button', { class: b.primary ? 'primary' : '', onclick: () => b.onclick() }, b.label))));
    }
    this.el.replaceChildren(...parts);
  }

  mark(els: Array<Element | null | undefined>): void {
    const next = els.filter((e): e is Element => !!e);
    for (const e of this.marked) if (!next.includes(e)) e.classList.remove('coach-pulse');
    for (const e of next) e.classList.add('coach-pulse');
    this.marked = next;
  }

  hide(): void {
    this.mark([]);
    this.el.hidden = true;
    this.key = '';
  }
}

type DeployStep = 'pick' | 'place' | 'low' | 'seen' | 'auto' | 'wrongAuto' | 'bora';

/**
 * The deploy beats, read off the screen's state rather than counted, so any order of taps lands on the right one:
 * 1 tap the Olheiro · 2 put him on the glowing laje · 3 see what he sees · 4 Auto · Pela Escadaria · 5 BORA!
 */
export class TutorialDeploy implements DeployGuide {
  readonly autoKeepsPlaced = true;
  readonly spots: Set<number>;
  private card = new CoachCard('deploy');
  private step: DeployStep = 'pick';
  private seenAck = false;
  private view: DeployView | null = null;

  constructor(g: Grid, private onSkip: () => void) {
    this.spots = lookoutNodes(g);
  }

  glow(): ReadonlySet<number> {
    return this.step === 'pick' || this.step === 'place' || this.step === 'low' ? this.spots : new Set();
  }

  /** Where the player is, from what's on screen. */
  static stepFor(v: Pick<DeployView, 'selected' | 'squads' | 'autoTpl'>, spots: ReadonlySet<number>, seenAck: boolean): DeployStep {
    const oi = v.squads.findIndex((s) => s.kit === 'olheiro');
    const olh = v.squads[oi];
    if (!olh || olh.anchor < 0 || !spots.has(olh.anchor)) {
      if (olh && olh.anchor >= 0) return 'low';
      return v.selected === oi ? 'place' : 'pick';
    }
    if (!seenAck) return 'seen';
    if (v.autoTpl === TUTORIAL.auto) return 'bora';
    return v.autoTpl ? 'wrongAuto' : 'auto';
  }

  onChange(v: DeployView): void {
    this.view = v;
    if (!this.card.el.isConnected) v.root.append(this.card.el);
    const glowed = this.glow().size > 0;
    this.step = TutorialDeploy.stepFor(v, this.spots, this.seenAck);
    if (glowed !== this.glow().size > 0) v.repaint();
    this.render(v);
  }

  private render(v: DeployView): void {
    const q = (sel: string) => v.root.querySelector(sel);
    const oi = v.squads.findIndex((s) => s.kit === 'olheiro');
    const olhCard = v.root.querySelectorAll('.tray .sqcard')[oi] ?? null;
    const p = {
      kit: t('kit.olheiro'), n: v.seen, auto: t('deploy.auto'), tpl: t(`tpl.${TUTORIAL.auto}`),
      sinal: t('call.sinal'), go: t('deploy.go'),
    };
    const skip: CoachButton = { label: t('tut.skip'), onclick: () => this.onSkip() };
    switch (this.step) {
      case 'pick':
        this.card.say(1, t('tut.olh.pick', p), [skip]);
        this.card.mark([olhCard]);
        break;
      case 'place':
        this.card.say(2, t('tut.olh.place', p), [skip]);
        this.card.mark([]);
        break;
      case 'low':
        this.card.say(2, t('tut.olh.low', p), [skip]);
        this.card.mark(v.selected === oi ? [] : [olhCard]);
        break;
      case 'seen':
        this.card.say(3, t('tut.olh.seen', p), [{ label: t('tut.ok'), primary: true, onclick: () => this.ackSeen() }]);
        this.card.mark([q('.chip.intel')]);
        break;
      case 'auto':
      case 'wrongAuto':
        this.card.say(4, `${this.step === 'wrongAuto' ? `${t('tut.auto.wrong', p)} ` : ''}${t('tut.auto', p)}`, [skip]);
        this.card.mark([q(`.auto-row button[data-tpl="${TUTORIAL.auto}"]`)]);
        break;
      case 'bora':
        this.card.say(5, t('tut.bora', p));
        this.card.mark([q('.topbar .btn.go')]);
        break;
    }
  }

  private ackSeen(): void {
    this.seenAck = true;
    if (this.view) this.onChange(this.view);
  }
}

export type FightStep = 'ponto' | 'wait1' | 'sinal' | 'wait2' | 'reforco' | 'wait3' | 'avanca' | 'solo' | 'done';
/** What Tio Nando asks for while the clock is held: his "Partiu" button, or a call on the HUD. */
export type CoachAsk = 'go' | 'sinal' | 'reforco' | 'avanca';

/**
 * The fight beats, with no DOM. 6 the Ponto (clock held) · 7 fire the Sinal (held until you do) · 8 call the Reforço
 * (held) · 9 Avança! when a squad gets pinned or at 28 s (held) · 10 you're on your own. A call the player already
 * made skips its beat; no rojões left skips the calls.
 *
 * `update` runs before every sim step, so a beat always starts on the same tick however the frames fall, and the
 * tests play the tutorial through the real sim with this very machine.
 */
export class FightCoach {
  step: FightStep = 'ponto';
  pinned = false;
  private called = new Set<CallId | 'reforco'>();
  private sinalAt = 0;
  private soloAt = 0;

  get holding(): boolean {
    return this.asks !== null;
  }

  get asks(): CoachAsk | null {
    switch (this.step) {
      case 'ponto': return 'go';
      case 'sinal': case 'reforco': case 'avanca': return this.step;
      default: return null;
    }
  }

  /** Starts every beat that's due. True when the step changed. */
  update(b: Battle): boolean {
    const was = this.step;
    for (let i = 0; i < 8; i++) {
      const s = b.seconds;
      const before = this.step;
      if (this.step === 'wait1' && s >= BEATS.sinal) this.enter('sinal', b);
      else if (this.step === 'wait2' && s >= this.sinalAt + BEATS.reforcoAfter) this.enter('reforco', b);
      else if (this.step === 'wait3' && (this.pinned || s >= BEATS.avanca)) this.enter('avanca', b);
      else if (this.step === 'solo' && s >= this.soloAt + BEATS.soloFor) this.enter('done', b);
      if (this.step === before) break;
    }
    return this.step !== was;
  }

  /** "Partiu": off the Ponto beat, the clock runs. */
  go(b: Battle): void {
    if (this.step === 'ponto') this.enter('wait1', b);
  }

  onEvent(e: BattleEvent, b: Battle): void {
    if (e.t === 'pinned' && b.squads[e.squad].side === 'atk') this.pinned = true;
  }

  /** The player made a call. True when that moved a beat on. */
  onCommand(c: CallId | 'reforco', b: Battle): boolean {
    this.called.add(c);
    const was = this.step;
    if (this.step === 'sinal' && c === 'sinal') this.enter('wait2', b);
    else if (this.step === 'reforco' && c === 'reforco') this.enter('wait3', b);
    else if (this.step === 'avanca' && c === 'avanca') this.enter('solo', b);
    return this.step !== was;
  }

  private enter(step: FightStep, b: Battle): void {
    const noRojoes = b.rojoes.atk <= 0;
    // Already done, or can't be done: move straight on.
    if (step === 'sinal' && (this.called.has('sinal') || noRojoes)) step = 'wait2';
    if (step === 'wait2') this.sinalAt = b.seconds;
    if (step === 'reforco' && (this.called.has('reforco') || !b.canReforco('atk'))) step = 'wait3';
    if (step === 'avanca' && (this.called.has('avanca') || noRojoes)) step = 'solo';
    if (step === 'solo') this.soloAt = b.seconds;
    this.step = step;
  }
}

/** Tio Nando in the fight: `FightCoach` for the beats, his card and the pulse on what to tap. */
export class TutorialBattle implements BattleGuide {
  readonly coach = new FightCoach();
  private card = new CoachCard('battle');
  private b: Battle | null = null;
  private root: HTMLElement | null = null;

  get holding(): boolean {
    return this.coach.holding;
  }

  frame(b: Battle, root: HTMLElement): void {
    this.b = b;
    this.root = root;
    if (!this.card.el.isConnected) root.append(this.card.el);
    if (this.coach.update(b) || !this.card.el.childElementCount) this.render();
  }

  onEvent(e: BattleEvent, b: Battle): void {
    this.coach.onEvent(e, b);
  }

  onCommand(c: CallId | 'reforco'): void {
    if (this.b && this.coach.onCommand(c, this.b)) this.render();
  }

  private render(): void {
    const root = this.root;
    const b = this.b;
    if (!root || !b) return;
    const q = (sel: string) => root.querySelector(sel);
    const p = {
      n: b.rojoes.atk, sinal: t('call.sinal'), auto: t('deploy.auto'), reforco: t('call.reforco'),
      avanca: t('call.avanca'), segura: t('call.segura'),
    };
    switch (this.coach.step) {
      case 'ponto':
        this.card.say(6, t('tut.ponto'), [{
          label: t('tut.go'), primary: true, onclick: () => {
            this.coach.go(b);
            this.render();
          },
        }]);
        this.card.mark([q('.ponto-chip')]);
        break;
      case 'sinal':
        this.card.say(7, t('tut.sinal', p));
        this.card.mark([q('.call.sinal'), q('.rojao-count')]);
        break;
      case 'reforco':
        this.card.say(8, t('tut.reforco', p));
        this.card.mark([q('.reforco')]);
        break;
      case 'avanca':
        this.card.say(9, t(this.coach.pinned ? 'tut.avanca.pinned' : 'tut.avanca.time', p));
        this.card.mark([q('.call.avanca')]);
        break;
      case 'solo':
        this.card.say(10, t('tut.solo', p));
        this.card.mark([]);
        break;
      default:
        this.card.hide();
    }
  }
}
