import { levelOf, memorialOf, type HeroRecord, type HeroRoster } from '../sim/heroes';
import { t } from '../i18n';
import { h } from './dom';

/**
 * The Memorial (design bible §9.5, §5.12): one card for every hero who died, was taken, or got out of the life.
 * Documentary and plain: a name, where they lived, how it ended. No jokes here, ever (the Resenha jokes; this
 * doesn't).
 */
export function memorialCard(r: HeroRecord): HTMLElement {
  const g = r.def.gender;
  const status = r.status === 'dead' ? 'memorial.status.dead' : r.status === 'captured' ? 'memorial.status.captured' : 'memorial.status.retired';
  const ep = r.epitaph;
  const also = r.earnedVulgos.map((v) => t(`vulgo.${v}`, { g }));
  return h('div', { class: `memorial-card ${r.status}` },
    h('div', { class: 'top' },
      h('b', {}, r.def.vulgo),
      h('span', { class: 'status' }, t(status, { g }))),
    h('div', { class: 'name' }, r.def.name),
    h('div', { class: 'who' }, t('memorial.who', { age: r.def.age, home: r.def.home, g })),
    ep ? h('div', { class: 'epitaph' }, t(ep.causeKey, { sector: ep.sectorName, turn: ep.turn, g })) : null,
    h('div', { class: 'facts' },
      t('memorial.facts', { battles: r.battles, rank: t(`rank.${r.rank}`, { g }), level: levelOf(r.xp) }),
      also.length ? h('div', {}, t('memorial.also', { names: also.join(', '), g })) : null));
}

/** Show the Memorial over `host`. */
export function showMemorial(host: HTMLElement, roster: HeroRoster, onClose: () => void = () => {}): void {
  const cards = memorialOf(roster).map(memorialCard);
  const close = () => {
    el.remove();
    onClose();
  };
  const el = h('div', { class: 'memorial', onclick: (e: Event) => { if (e.target === el) close(); } },
    h('div', { class: 'card' },
      h('div', { class: 'head' },
        h('h2', {}, t('memorial.title')),
        h('button', { class: 'iconbtn', onclick: close, 'aria-label': t('resenha.close') }, '✕')),
      h('div', { class: 'sub' }, t('memorial.sub')),
      cards.length ? h('div', { class: 'list' }, ...cards) : h('div', { class: 'empty' }, t('memorial.empty'))));
  host.append(el);
}
