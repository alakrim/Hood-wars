import type { Battle, BattleResult } from '../sim/battle';
import type { Side } from '../sim/types';
import { HEROES } from '../content/heroes';
import { t } from '../i18n';
import { h } from './dom';
import type { App } from './app';
import { resenhaFor, showResenha } from './resenha';

/** After the fight: who held the block, what it cost, and what happened to the names. */
export function showResult(app: App, r: BattleResult, b: Battle, side: Side, enemyTpl: string, again: () => void): void {
  const won = r.winner === side;
  const title = side === 'atk' ? (won ? 'res.atk.win' : 'res.atk.loss') : won ? 'res.def.win' : 'res.def.loss';
  const enemy: Side = side === 'atk' ? 'def' : 'atk';
  const row = (label: string, a: number, b: number) => h('tr', {}, h('td', {}, label), h('td', { class: 'n' }, a), h('td', { class: 'n' }, b));
  const ours = r.casualties[side];
  const theirs = r.casualties[enemy];

  const fates = r.heroes
    .slice()
    .sort((a, b) => (a.side === side ? 0 : 1) - (b.side === side ? 0 : 1))
    .map((f) => {
      const hero = HEROES[f.heroId];
      const p = { vulgo: hero.vulgo, age: hero.age, home: hero.home, g: hero.gender };
      const line = t(`fate.${f.fate}`, p);
      const mine = f.side === side;
      return h('div', { class: `fate ${f.fate}`, style: mine ? '' : 'opacity:0.6' },
        h('b', {}, hero.vulgo), mine && f.fate !== 'morto' ? h('span', { class: 'xp' }, `+${f.xp} XP`) : null,
        h('div', {}, f.fate === 'morto' ? line : `${hero.name}. ${line}`));
    });

  const el = h('div', { class: 'result' },
    h('div', { class: 'card' },
      h('h2', { class: won ? 'win' : 'loss' }, t(title)),
      h('div', { class: 'why' }, `${t(`res.reason.${r.reason}`)} ${t('res.template', { name: t(`tpl.${enemyTpl}`) })}`),
      h('div', { class: 'cols' },
        h('div', {},
          h('div', { class: 'lbl' }, t('res.losses')),
          h('table', {},
            h('tr', {}, h('td', {}), h('td', { class: 'n', style: 'font-size:12px' }, t('res.ours')), h('td', { class: 'n', style: 'font-size:12px' }, t('res.theirs'))),
            row(t('res.dead'), ours.dead, theirs.dead),
            row(t('res.wounded'), ours.wounded, theirs.wounded),
            row(t('res.fled'), ours.fled, theirs.fled))),
        h('div', {}, h('div', { class: 'lbl' }, t('res.heroes')), ...fates)),
      h('div', { class: 'btns' },
        h('button', { class: 'btn ghost resenha-btn', onclick: () => openResenha() }, `${t('resenha.open')} 💬`),
        h('button', { class: 'btn ghost', onclick: () => { el.remove(); app.menu(); } }, t('res.menu')),
        h('button', { class: `btn ${side === 'def' ? 'def' : ''}`, onclick: () => { el.remove(); again(); } }, t('res.again')))));
  app.ui.append(el);

  // The Resenha: the bonde's group chat about the baque you just had. Cosmetic, so its seed is just random.
  const msgs = resenhaFor(r, b, side, Math.floor(Math.random() * 1e9));
  const members = b.soldiers.filter((s) => s.side === side).length;
  const openResenha = () => showResenha(app.ui, msgs, t(`map.${app.mapId}`), members, () => {});
}
