import { h } from './dom';

/** One line on the morro radio, already in words. */
export interface TickerLine {
  who: string;
  text: string;
}

/** Lines waiting to be heard; past this, the oldest news gives way (it's all in the Crônica anyway). */
export const TICKER_QUEUE = 6;
/** How long one line stays up, and the gap before the next one keys in (ms). */
export const TICKER_LIFE = 7600;
export const TICKER_GAP = 2600;

/**
 * C6 · The morro radio: a short stack of lines under the top bar after a turn closes. It waits while a stinger,
 * a dive or a modal has the player's eyes, then keys in one line at a time. Never takes a touch.
 */
export class RadioTicker {
  readonly el = h('div', { class: 'camp-radio nohit', 'aria-live': 'polite' });
  private queue: TickerLine[] = [];
  private lastAt = -1e9;
  private timer: ReturnType<typeof setInterval>;
  private fades: Array<ReturnType<typeof setTimeout>> = [];

  constructor(private busy: () => boolean, private onLine?: () => void) {
    this.timer = setInterval(() => this.tick(), 250);
  }

  push(lines: readonly TickerLine[]): void {
    for (const l of lines) {
      this.queue.push(l);
      if (this.queue.length > TICKER_QUEUE) this.queue.shift();
    }
  }

  /** Lines still waiting (tests and the E2E check). */
  get pending(): number {
    return this.queue.length;
  }

  private tick(): void {
    if (!this.queue.length) return;
    const now = performance.now();
    if (now - this.lastAt < TICKER_GAP || this.busy()) return;
    const l = this.queue.shift()!;
    this.lastAt = now;
    const el = h('div', { class: 'rt-line' },
      h('i', { class: 'rt-dot' }),
      l.who ? h('b', {}, l.who) : null,
      h('span', {}, l.text));
    this.el.append(el);
    while (this.el.children.length > 3) this.el.firstElementChild?.remove();
    this.onLine?.();
    this.fades.push(setTimeout(() => el.classList.add('out'), TICKER_LIFE));
    this.fades.push(setTimeout(() => el.remove(), TICKER_LIFE + 700));
    if (this.fades.length > 24) this.fades.splice(0, this.fades.length - 24);
  }

  destroy(): void {
    clearInterval(this.timer);
    for (const f of this.fades) clearTimeout(f);
    this.queue.length = 0;
    this.el.remove();
  }
}
