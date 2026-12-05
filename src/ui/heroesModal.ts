import {
  canRetire,
  choosePerk,
  levelOf,
  memorialOf,
  XP_PER_LEVEL,
  type HeroRecord,
  type HeroRoster,
} from '../sim/heroes';
import type { FactionId } from '../sim/strategic/index';
import { t } from '../i18n';
import { h } from './dom';
import { showMemorial } from './memorial';
import { audio } from '../audio';

export interface HeroesModalOptions {
  /** C2 · "Sair da vida": returns the roster with this hero retired into the Memorial. */
  retire?(roster: HeroRoster, heroId: string): HeroRoster;
}

/**
 * B7 · Hero Ficha modal integrating Claude's B3 HeroRoster:
 * - Shows rank, XP, 5 stats, wounds, earned embarrassment vulgos (with stories),
 *   pending 1-of-2 level-up perk choices (`choosePerk`), and a direct link to the Memorial.
 * - C2: "Sair da vida", behind two quiet confirmations; there is no undo.
 */
export function showHeroesModal(
  host: HTMLElement,
  getRoster: () => HeroRoster,
  setRoster: (next: HeroRoster) => void,
  faction: FactionId,
  turn: number,
  opts: HeroesModalOptions = {},
): void {
  const modal = h('div', { class: 'modal', onclick: (e: Event) => { if (e.target === modal) modal.remove(); } });
  /** Hero id → how far into walking away the player has gone (1: asked, 2: last word). */
  const leaving = new Map<string, 1 | 2>();

  const renderCard = (r: HeroRecord) => {
    const g = r.def.gender;
    const lvl = levelOf(r.xp);
    const xpInLvl = r.xp % XP_PER_LEVEL;
    const statusKey =
      r.status === 'active'
        ? 'heroes.status.active'
        : r.status === 'wounded'
          ? 'heroes.status.wounded'
          : `memorial.status.${r.status}`;
    const woundLeft = Math.max(0, r.woundedUntilTurn - turn);
    const statusText =
      r.status === 'wounded' ? t(statusKey, { n: woundLeft, g }) : t(statusKey, { g });

    const offer = r.perkOffers?.[0];
    const offerEl = offer
      ? h('div', { class: 'perk-offer' },
          h('div', { class: 'lbl' }, t('heroes.pickPerk')),
          h('div', { class: 'perk-row' },
            ...offer.map((pid) =>
              h('button', {
                class: 'perk-btn',
                onclick: () => {
                  setRoster(choosePerk(getRoster(), r.def.id, pid));
                  render();
                },
              }, h('b', {}, t(`perk.${pid}`, { g })), h('small', {}, t(`perk.${pid}.d`, { g }))),
            ),
          ))
      : null;

    const vulgoEls = r.earnedVulgos.map((vid) =>
      h('div', { class: 'vulgo-line' },
        h('b', {}, `“${t(`vulgo.${vid}`, { g })}”`),
        ` — ${t(`vulgo.${vid}.why`, { g })}`),
    );

    const wounds = r.wounds ?? [];

    let retireEl: HTMLElement | null = null;
    if (opts.retire && canRetire(r)) {
      const step = leaving.get(r.def.id);
      const stay = h('button', { class: 'btn ghost small-btn', onclick: () => { leaving.delete(r.def.id); render(); } }, t('heroes.retire.stay'));
      retireEl = !step
        ? h('div', { class: 'retire-row' },
            h('button', { class: 'retire-btn', onclick: () => { leaving.set(r.def.id, 1); render(); } }, t('heroes.retire')))
        : h('div', { class: 'retire-ask' },
            h('p', {}, t(step === 1 ? 'heroes.retire.ask' : 'heroes.retire.sure', { vulgo: r.def.vulgo, g })),
            h('div', { class: 'retire-acts' },
              stay,
              h('button', {
                class: 'btn small-btn retire-go',
                onclick: () => {
                  if (step === 1) {
                    leaving.set(r.def.id, 2);
                  } else {
                    leaving.delete(r.def.id);
                    setRoster(opts.retire!(getRoster(), r.def.id));
                    audio.ui('retire');
                  }
                  render();
                },
              }, t(step === 1 ? 'heroes.retire.go' : 'heroes.retire.confirm', { g }))));
    }

    return h('div', { class: `hero-card ${r.status}` },
      h('div', { class: 'hero-top' },
        h('b', {}, r.def.vulgo),
        h('span', { class: `hero-st ${r.status}` }, statusText)),
      h('div', { class: 'hero-sub' }, `${r.def.name} · ${t(`rank.${r.rank}`, { g })} · Lv.${lvl} (${xpInLvl}/${XP_PER_LEVEL} XP)`),
      h('div', { class: 'hero-stats' },
        `MIR ${r.def.stats.mira} · SF ${r.def.stats.sangueFrio} · DIS ${r.def.stats.disposicao} · AGI ${r.def.stats.agilidade} · MAL ${r.def.stats.malicia}`),
      r.perks.length
        ? h('div', { class: 'hero-tags' }, ...r.perks.map((p) => h('span', { class: 'ptag' }, t(`perk.${p}`, { g }))))
        : null,
      wounds.length
        ? h('div', { class: 'hero-tags' }, ...wounds.map((w) => h('span', { class: 'wtag' }, t(`wound.${w}`))))
        : null,
      vulgoEls.length ? h('div', { class: 'vulgo-box' }, ...vulgoEls) : null,
      offerEl,
      retireEl);
  };

  const render = () => {
    modal.innerHTML = '';
    const roster = getRoster();
    const mine = Object.values(roster)
      .filter((r) => r.faction === faction)
      .sort((a, b) => Number(a.status !== 'active') - Number(b.status !== 'active') || b.xp - a.xp);
    const memorialCount = memorialOf(roster).length;

    modal.append(
      h('div', { class: 'card wide-card' },
        h('div', { class: 'modal-head' },
          h('h2', {}, t('heroes.title')),
          h('div', { style: 'display:flex;gap:8px;align-items:center' },
            h('button', {
              class: 'btn ghost small-btn',
              onclick: () => showMemorial(host, getRoster()),
            }, `${t('memorial.title')} (${memorialCount})`),
            h('button', { class: 'iconbtn', onclick: () => modal.remove(), 'aria-label': t('set.close') }, '✕'))),
        h('div', { class: 'hero-grid' }, ...mine.map(renderCard))),
    );
  };

  render();
  host.append(modal);
}
