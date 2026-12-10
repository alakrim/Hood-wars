import type { ChronicleEntry, MorroState } from '../sim/strategic/index';
import { h } from './dom';

/**
 * C4 · Stingers: a 1.3–1.8 s film-bar title when the morro turns over (a new day part, an Operação coming up, a
 * Carregamento on the asfalto, the Hora do Baque). Queued, at most STING_MAX at once, gone at the first touch
 * (the touch still goes through). Under "reduzir flashes" they just fade.
 */

export type StingKind = 'day' | 'baque' | 'operacao' | 'ocupacao' | 'convoy' | 'baile' | 'baileBroken';

export interface Sting {
  kind: StingKind;
  /** i18n params for the title (`sting.<kind>`) and the sub-line. */
  params: Record<string, string | number>;
  /** Where it happened (sector names), shown under the title. */
  where?: string[];
}

/** What the screen last showed the player, kept on the in-memory campaign bundle. */
export interface StingSnapshot {
  day: number;
  tod: string;
  phase: string;
  chron: number;
}

export const STING_MAX = 3;

const EVENT_KIND: Partial<Record<ChronicleEntry['kind'], StingKind>> = {
  ocupacao: 'ocupacao',
  operacao: 'operacao',
  baileBroken: 'baileBroken',
  convoySpawn: 'convoy',
  baile: 'baile',
};
/** The kinds that are local news: on the Complexo they only play when they're the bonde's or happen near it. */
const LOCAL: ReadonlySet<StingKind> = new Set<StingKind>(['convoy', 'baile', 'baileBroken']);
/** Most serious first: when there's no room, the lighter news waits for the Crônica. */
const PRIORITY: readonly StingKind[] = ['ocupacao', 'operacao', 'baileBroken', 'convoy', 'baile'];

export function stingSnapshot(m: MorroState): StingSnapshot {
  return { day: m.day, tod: m.tod, phase: m.phase, chron: m.chronicle.length };
}

/**
 * The stingers owed between what the player last saw (`prev`) and the morro now. With no `prev` (the campaign was
 * just opened) only the day card plays, and the Hora do Baque if the night is already on.
 * Pure: no DOM, no i18n.
 */
export function stingersFor(
  prev: StingSnapshot | undefined, m: MorroState, near?: (e: ChronicleEntry) => boolean,
): Sting[] {
  const head: Sting[] = [];
  if (m.phase === 'ended') return head;
  if (!prev || prev.day !== m.day || prev.tod !== m.tod) head.push({ kind: 'day', params: { day: m.day, tod: m.tod } });

  const events: Sting[] = [];
  if (prev) {
    const byKind = new Map<StingKind, Sting>();
    for (const e of m.chronicle.slice(prev.chron)) {
      const kind = EVENT_KIND[e.kind];
      if (!kind) continue;
      if (near && LOCAL.has(kind) && !near(e)) continue;
      let s = byKind.get(kind);
      if (!s) {
        s = { kind, params: {}, where: [] };
        byKind.set(kind, s);
      }
      const sector = e.params.sector;
      if (typeof sector === 'string' && !s.where!.includes(sector)) s.where!.push(sector);
    }
    for (const k of PRIORITY) {
      const s = byKind.get(k);
      if (s) events.push(s);
    }
  }

  const baque: Sting[] =
    m.phase === 'baque' && (!prev || prev.phase !== 'baque')
      ? [{ kind: 'baque', params: { n: m.confrontos.filter((c) => !c.resolved).length } }]
      : [];
  const room = Math.max(0, STING_MAX - head.length - baque.length);
  return [...head, ...events.slice(0, room), ...baque];
}

export interface StingView {
  kind: StingKind;
  title: string;
  sub?: string;
}

/** The film bars and the title, on top of everything but never in the way of a touch. */
export class StingerHost {
  readonly el = h('div', { class: 'stinger-host' });
  private queue: StingView[] = [];
  private cur: HTMLElement | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private calm: () => boolean) {
    window.addEventListener('pointerdown', this.onDown, true);
  }

  push(items: StingView[]): void {
    for (const it of items) if (this.queue.length < STING_MAX) this.queue.push(it);
    if (!this.cur) this.next();
  }

  get showing(): boolean {
    return !!this.cur;
  }

  private next(): void {
    const it = this.queue.shift();
    if (!it) return;
    const dur = it.kind === 'day' ? 1300 : it.kind === 'baque' ? 1800 : 1600;
    const el = h('div', { class: `stinger ${it.kind} ${this.calm() ? 'calm' : ''}`, style: `--dur:${dur}ms` },
      h('div', { class: 'bar top' }),
      h('div', { class: 'bar bottom' }),
      h('div', { class: 'st-text' },
        h('b', {}, it.title),
        it.sub ? h('span', {}, it.sub) : null));
    // Timed by the animation itself, so a long first frame (shader compiles) can't eat the card before it's seen.
    el.addEventListener('animationend', (e) => {
      if (e.target === el && this.cur === el) this.finish();
    });
    this.el.append(el);
    this.cur = el;
    this.timer = setTimeout(() => this.finish(), dur + 2500);
  }

  private finish(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.cur?.remove();
    this.cur = null;
    this.next();
  }

  /** Any touch skips the whole queue; the touch itself carries on to whatever is under it. */
  private onDown = (): void => {
    if (!this.cur) return;
    this.queue.length = 0;
    this.finish();
  };

  destroy(): void {
    window.removeEventListener('pointerdown', this.onDown, true);
    if (this.timer) clearTimeout(this.timer);
    this.queue.length = 0;
    this.el.remove();
  }
}
