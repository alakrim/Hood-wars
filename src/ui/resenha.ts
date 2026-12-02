import type { Battle, BattleResult } from '../sim/battle';
import type { Side } from '../sim/types';
import { HEROES } from '../content/heroes';
import { resenha, type ResenhaMsg } from '../content/banter';
import { t } from '../i18n';
import { h } from './dom';
import { squadNames } from './labels';

/** Build the Resenha thread for `side` from a finished battle (cosmetic: its own seed, never the battle's RNG). */
export function resenhaFor(r: BattleResult, b: Battle, side: Side, seed: number): ResenhaMsg[] {
  const heroes: Record<string, { vulgo: string; g: 'm' | 'f' }> = {};
  for (const [id, hd] of Object.entries(HEROES)) heroes[id] = { vulgo: hd.vulgo, g: hd.gender };
  return resenha({
    result: r,
    side,
    soldiers: b.soldiers.map((s) => ({ id: s.id, side: s.side, squad: s.squad, heroId: s.hero?.id ?? null, g: s.hero?.gender ?? 'm', alive: s.status !== 'dead' })),
    squadNames: squadNames(b),
    heroes,
    seed,
  });
}

/** Stable colour per sender name, from a small warm/cool set that reads on the dark panel. */
const NAME_COLS = ['#f0a35e', '#7fc4a4', '#8fb4f0', '#e88fa6', '#d9c46a', '#b49cf0', '#7fd0d8'];
function nameColor(name: string): string {
  let x = 0;
  for (let i = 0; i < name.length; i++) x = (Math.imul(x, 31) + name.charCodeAt(i)) >>> 0;
  return NAME_COLS[x % NAME_COLS.length];
}

/**
 * The Resenha: the bonde's group chat after the baque, as a phone-style panel. Messages come in one at a time with a
 * typing indicator; tap anywhere on the panel to skip ahead.
 */
export function showResenha(host: HTMLElement, msgs: ResenhaMsg[], place: string, members: number, onClose: () => void): void {
  const chat = h('div', { class: 'chat' });
  const typing = h('div', { class: 'typing' });
  let timer = 0;
  const close = () => {
    clearTimeout(timer);
    el.remove();
    onClose();
  };
  const panel = h('div', { class: 'phone', role: 'dialog', 'aria-label': t('resenha.open') },
    h('div', { class: 'head' },
      h('div', { class: 'avatar' }, '💬'),
      h('div', { class: 'meta' }, h('b', {}, t('resenha.title', { place })), h('span', {}, t('resenha.members', { n: members }))),
      h('button', { class: 'iconbtn', onclick: close, 'aria-label': t('resenha.close') }, '✕')),
    chat,
    typing);
  const el = h('div', { class: 'resenha' }, panel);
  host.append(el);

  let i = 0;
  const render = (m: ResenhaMsg): HTMLElement => {
    const text = t(m.key, m.p);
    if (m.kind === 'system') return h('div', { class: 'sys' }, text);
    const who = m.kind === 'mom' ? t(m.whoKey!, m.whoP) : m.who;
    // 'mae', not 'mom': .mom is the Momento button's class.
    return h('div', { class: `bubble ${m.kind === 'mom' ? 'mae' : ''}` }, h('div', { class: 'who', style: `color:${nameColor(who)}` }, who), h('div', {}, text));
  };
  const next = () => {
    if (i >= msgs.length) {
      typing.textContent = '';
      return;
    }
    const m = msgs[i];
    const who = m.kind === 'mom' ? t(m.whoKey!, m.whoP) : m.who;
    typing.textContent = m.kind === 'system' ? '' : t('resenha.typing', { name: who });
    timer = window.setTimeout(() => {
      chat.append(render(m));
      chat.scrollTop = chat.scrollHeight;
      i++;
      next();
    }, m.kind === 'system' ? 1400 : 650 + Math.min(1200, t(m.key, m.p).length * 18));
  };
  // Tap to skip: show everything at once.
  chat.addEventListener('click', () => {
    clearTimeout(timer);
    while (i < msgs.length) chat.append(render(msgs[i++]));
    typing.textContent = '';
    chat.scrollTop = chat.scrollHeight;
  });
  next();
}
