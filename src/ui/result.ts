import type { Battle, BattleResult } from '../sim/battle';
import type { Side } from '../sim/types';
import { battleXp } from '../sim/heroes';
import type { WeaponEvent } from '../sim/strategic/arsenal';
import type { FactionId } from '../sim/strategic/types';
import { HEROES } from '../content/heroes';
import { FACTION_STYLE } from '../content/factions';
import { placeIn, t } from '../i18n';
import { h } from './dom';
import type { App } from './app';
import { resenhaFor, showResenha } from './resenha';

/**
 * C2 · A campaign fight's result. By the time this card shows, the morro has already taken it in (deaths,
 * Arsenal, the sector, autosave), so leaving this screen any way you like changes nothing.
 */
export interface CampaignResultInfo {
  sectorName: string;
  playerFaction: FactionId;
  /** Who holds the sector now (null: nobody), and whether it changed hands. */
  owner: FactionId | null;
  captured: boolean;
  /** Hero id → new level, for those who levelled up. */
  levelUps: Record<string, number>;
  /** Hero id → vulgo id earned in this fight. */
  newVulgos: Record<string, string>;
  weapons: WeaponEvent[];
  /** The player walked off the radio and the fight was played out without them. */
  quit?: boolean;
  onBack(): void;
}

const FACTION_G = (f: FactionId): 'm' | 'f' => FACTION_STYLE[f].g;

/** T1 · Tio Nando's last word after the Primeiro Baque, with the way on to the campaign. */
export interface CoachOutro {
  text: string;
  cta: string;
  go(): void;
}

/** After the fight: who held the block, what it cost, and what happened to the names. */
export function showResult(
  app: App, r: BattleResult, b: Battle, side: Side, enemyTpl: string, again: () => void, camp?: CampaignResultInfo,
  coach?: CoachOutro,
): void {
  const won = r.winner === side;
  const title = side === 'atk' ? (won ? 'res.atk.win' : 'res.atk.loss') : won ? 'res.def.win' : 'res.def.loss';
  const enemy: Side = side === 'atk' ? 'def' : 'atk';
  const row = (label: string, a: number, b: number) => h('tr', {}, h('td', {}, label), h('td', { class: 'n' }, a), h('td', { class: 'n' }, b));
  const ours = r.casualties[side];
  const theirs = r.casualties[enemy];
  const place = camp?.sectorName ?? t(`map.${app.mapId}`);

  const fates = r.heroes
    .slice()
    .sort((a, b) => (a.side === side ? 0 : 1) - (b.side === side ? 0 : 1))
    .map((f) => {
      const hero = HEROES[f.heroId];
      const p = { vulgo: hero.vulgo, age: hero.age, home: hero.home, g: hero.gender, at: placeIn(place) };
      const line = t(`fate.${f.fate}`, p);
      const mine = f.side === side;
      const st = r.stats[f.soldier];
      const soldier = b.soldiers[f.soldier];
      // B3 XP: the job, the nerve, the rescues. Never the kills.
      const xp = st && soldier ? battleXp(st, soldier.kit.id, f.side === r.winner, f.fate) : 0;
      const lvl = camp?.levelUps[f.heroId];
      const vul = camp?.newVulgos[f.heroId];
      const alive = f.fate !== 'morto' && f.fate !== 'capturado';
      return h('div', { class: `fate ${f.fate}`, style: mine ? '' : 'opacity:0.6' },
        h('b', {}, hero.vulgo),
        mine && alive ? h('span', { class: 'xp' }, `+${xp} XP`) : null,
        mine && alive && lvl ? h('span', { class: 'xp up' }, `▲ ${t('res.levelUp', { n: lvl })}`) : null,
        h('div', {}, f.fate === 'morto' ? line : `${hero.name}. ${line}`),
        mine && alive && vul ? h('div', { class: 'fate-vulgo' }, t('res.newVulgo', { v: t(`vulgo.${vul}`, { g: hero.gender }) })) : null);
    });

  const why = camp
    ? t('res.camp.why', { sector: camp.sectorName, reason: t(`res.reason.${r.reason}`) })
    : `${t(`res.reason.${r.reason}`)} ${t('res.template', { name: t(`tpl.${enemyTpl}`) })}`;

  let morro: HTMLElement | null = null;
  if (camp) {
    const lines: HTMLElement[] = [];
    if (camp.owner) {
      lines.push(h('div', { class: camp.captured ? 'res-line hot' : 'res-line' },
        t(camp.captured ? 'res.sector.taken' : 'res.sector.held', {
          sector: camp.sectorName, faction: t(`faction.${camp.owner}`), g: FACTION_G(camp.owner),
        })));
    }
    for (const e of camp.weapons) {
      if (e.kind === 'legendary') {
        lines.push(h('div', { class: 'res-line legend' }, `★ ${t('res.wpn.legendary', { serial: e.serial, nick: e.nickname ?? '' })}`));
      } else if (e.kind === 'looted' && (e.toFaction === camp.playerFaction || e.fromFaction === camp.playerFaction)) {
        const inbound = e.toFaction === camp.playerFaction;
        lines.push(h('div', { class: `res-line ${inbound ? '' : 'hot'}` }, t(inbound ? 'res.wpn.lootedIn' : 'res.wpn.lootedOut', { serial: e.nickname ? `"${e.nickname}"` : e.serial })));
      }
    }
    if (camp.quit) lines.unshift(h('div', { class: 'res-line hot' }, t('res.quit')));
    morro = h('div', { class: 'res-morro' }, h('div', { class: 'lbl' }, t('res.morro')), ...lines);
  }

  const btns = camp
    ? h('div', { class: 'btns' },
        h('button', { class: 'btn ghost resenha-btn', onclick: () => openResenha() }, `${t('resenha.open')} 💬`),
        h('button', { class: 'btn ghost', onclick: () => { el.remove(); app.menu(); } }, t('res.menu')),
        h('button', { class: `btn ${side === 'def' ? 'def' : ''}`, onclick: () => { el.remove(); camp.onBack(); } }, t('res.back')))
    : h('div', { class: 'btns' },
        h('button', { class: 'btn ghost resenha-btn', onclick: () => openResenha() }, `${t('resenha.open')} 💬`),
        h('button', { class: 'btn ghost', onclick: () => { el.remove(); app.menu(); } }, t('res.menu')),
        h('button', { class: `btn ${side === 'def' ? 'def' : ''}`, onclick: () => { el.remove(); again(); } }, t('res.again')));

  const outro = coach
    ? h('div', { class: 'res-coach' },
        h('i', { class: 'coach-av', 'aria-hidden': 'true' }, 'TN'),
        h('div', {}, h('b', {}, t('tut.name')), h('p', {}, coach.text)),
        h('button', { class: 'btn camp-go', onclick: () => { el.remove(); coach.go(); } }, coach.cta))
    : null;

  const el = h('div', { class: 'result' },
    h('div', { class: 'card' },
      h('h2', { class: won ? 'win' : 'loss' }, t(title)),
      h('div', { class: 'why' }, why),
      outro,
      h('div', { class: 'cols' },
        h('div', {},
          h('div', { class: 'lbl' }, t('res.losses')),
          h('table', {},
            h('tr', {}, h('td', {}), h('td', { class: 'n', style: 'font-size:12px' }, t('res.ours')), h('td', { class: 'n', style: 'font-size:12px' }, t('res.theirs'))),
            row(t('res.dead'), ours.dead, theirs.dead),
            row(t('res.wounded'), ours.wounded, theirs.wounded),
            row(t('res.fled'), ours.fled, theirs.fled)),
          morro),
        h('div', {}, h('div', { class: 'lbl' }, t('res.heroes')), ...fates)),
      btns));
  app.ui.append(el);

  // The Resenha: the bonde's group chat about the baque you just had. Cosmetic, so its seed is just random.
  const msgs = resenhaFor(r, b, side, Math.floor(Math.random() * 1e9));
  const members = b.soldiers.filter((s) => s.side === side).length;
  const openResenha = () => showResenha(app.ui, msgs, place, members, () => {});
}
