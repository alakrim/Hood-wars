import { WEAPON_MODELS } from '../content/weapons';
import {
  blackMarketOffers,
  equipWeapon,
  issueWeapon,
  listWeapons,
  type ArsenalState,
  type WeaponRecord,
} from '../sim/strategic/arsenal';
import { MORRO_LADEIRA_TORTA, sectorDefById, type FactionId, type MorroState } from '../sim/strategic/index';
import { getLang, t } from '../i18n';
import { h } from './dom';
import { weaponSvg } from './weaponSvg';
import { audio } from '../audio';

/**
 * B7 · Arsenal com História gun-wall modal (design bible §5.6).
 * Displays serialized weapons, Lendária nicknames, owner lineages, squad equipping,
 * Seized archive, and Atenção-scaled Mercado Negro offers.
 */
export function showArsenalModal(
  host: HTMLElement,
  morro: MorroState,
  arsenal: ArsenalState,
  faction: FactionId,
  onMutate: () => void,
): void {
  let tab: 'own' | 'market' | 'seized' = 'own';
  const modal = h('div', { class: 'modal', onclick: (e: Event) => { if (e.target === modal) modal.remove(); } });

  const modelLabel = (modelId: string) => {
    const m = WEAPON_MODELS[modelId];
    if (!m) return modelId;
    return getLang() === 'en' ? m.labelEn : m.labelPt;
  };

  /** C4 · The gun's silhouette, drawn at runtime (inline SVG, no image files). */
  const art = (svg: string) => {
    const wrap = h('div', { class: 'gun-art-wrap' });
    wrap.innerHTML = svg;
    return wrap;
  };

  const renderWeaponCard = (w: WeaponRecord) => {
    const model = WEAPON_MODELS[w.modelId];
    const mySquads = morro.squads.filter((sq) =>
      sq.faction === faction
      && sq.kit !== 'olheiro'
      && (!model || model.kits.includes(sq.kit) || w.squadId === sq.id));
    const history = w.owners
      .map((o) =>
        t('arsenal.ownerStep', {
          who: o.faction === 'seized' ? t('arsenal.seized') : t(`faction.${o.faction}`),
          how: t(`arsenal.how.${o.how}`),
          sector: o.sectorName,
          turn: o.turn,
        }),
      )
      .join(' → ');

    let equipCtrl: HTMLElement | null = null;
    if (w.faction === faction && mySquads.length > 0) {
      const sel = h('select', { class: 'arsenal-sel' }) as HTMLSelectElement;
      sel.append(h('option', { value: '' }, t('arsenal.unassigned')));
      for (const sq of mySquads) {
        const sec = sectorDefById(MORRO_LADEIRA_TORTA, sq.sectorId).name;
        const heroTag = sq.heroes[0] ? ` (${sq.heroes[0].vulgo})` : '';
        const opt = h('option', { value: sq.id }, `${t(`kit.${sq.kit}`)}${heroTag} · ${sec}`) as HTMLOptionElement;
        if (w.squadId === sq.id) opt.selected = true;
        sel.append(opt);
      }
      sel.onchange = () => {
        if (sel.value) {
          equipWeapon(arsenal, morro, sel.value, w.serial);
        } else if (w.squadId) {
          const prev = morro.squads.find((s) => s.id === w.squadId);
          if (prev && prev.weaponSerial === w.serial) prev.weaponSerial = undefined;
          w.squadId = null;
        }
        onMutate();
        render();
      };
      equipCtrl = sel;
    }

    const specLine = model
      ? h('div', { class: 'gun-specs' },
          h('span', {}, t('arsenal.kits', { kits: model.kits.map((k) => t(`kit.${k}`)).join(', ') })),
          h('span', {}, t('arsenal.spec', { heat: model.heatBonus, morale: model.legendMorale })))
      : null;

    return h('div', { class: `gun-card ${w.legendary ? 'legend' : ''} ${w.faction === 'seized' ? 'seized' : ''}` },
      h('div', { class: 'gun-top' },
        h('b', {}, w.nickname ? `★ ${w.nickname}` : modelLabel(w.modelId)),
        h('span', { class: 'serial' }, w.legendary ? `${t('arsenal.legendBadge')} · ${w.serial}` : w.serial)),
      art(weaponSvg(w.modelId, {
        legendary: w.legendary,
        seized: w.faction === 'seized',
        battles: w.battles,
        serial: w.serial,
        stamp: t('arsenal.stamp'),
      })),
      w.nickname ? h('div', { class: 'gun-sub' }, modelLabel(w.modelId)) : null,
      specLine,
      h('div', { class: 'gun-stats' }, t('arsenal.stats', { battles: w.battles, shots: w.shots, hits: w.hits })),
      h('div', { class: 'gun-hist' }, history),
      equipCtrl);
  };

  const render = () => {
    modal.innerHTML = '';
    const ownList = listWeapons(arsenal, faction);
    const seizedList = listWeapons(arsenal, 'seized');
    const offers = blackMarketOffers(morro, WEAPON_MODELS);
    const cash = morro.factions[faction].cash;

    const tabs = h('div', { class: 'seg', style: 'margin-bottom:8px' },
      h('button', { class: tab === 'own' ? 'on' : '', onclick: () => { tab = 'own'; render(); } }, `${t('arsenal.tab.wall')} (${ownList.length})`),
      h('button', { class: tab === 'market' ? 'on' : '', onclick: () => { tab = 'market'; render(); } }, t('arsenal.tab.market')),
      h('button', { class: tab === 'seized' ? 'on' : '', onclick: () => { tab = 'seized'; render(); } }, `${t('arsenal.tab.seized')} (${seizedList.length})`),
    );

    const body = h('div', { class: 'gun-grid' });
    if (tab === 'own') {
      body.append(h('div', { class: 'note modal-note', style: 'grid-column:1/-1;margin:0 0 2px' }, t('arsenal.wallNote')));
      if (ownList.length === 0) body.append(h('div', { class: 'note' }, t('arsenal.empty')));
      for (const w of ownList) body.append(renderWeaponCard(w));
    } else if (tab === 'seized') {
      if (seizedList.length === 0) body.append(h('div', { class: 'note' }, t('arsenal.noSeized')));
      for (const w of seizedList) body.append(renderWeaponCard(w));
    } else {
      body.append(h('div', { class: 'note modal-note', style: 'grid-column:1/-1;margin:0 0 2px' }, t('arsenal.marketHint', { cash, heat: morro.atencao })));
      const hubSector =
        Object.values(morro.sectors).find((s) => s.owner === faction)?.id ?? 'boca-sul';
      const hubName = sectorDefById(MORRO_LADEIRA_TORTA, hubSector).name;
      for (const o of offers) {
        const m = WEAPON_MODELS[o.modelId];
        const canBuy = cash >= o.price;
        body.append(
          h('div', { class: 'gun-card market' },
            h('div', { class: 'gun-top' }, h('b', {}, modelLabel(o.modelId)), h('span', { class: 'serial' }, `R$ ${o.price}`)),
            art(weaponSvg(o.modelId)),
            h('div', { class: 'gun-specs' },
              h('span', {}, t('arsenal.kits', { kits: m.kits.map((k) => t(`kit.${k}`)).join(', ') })),
              h('span', {}, t('arsenal.heatBonus', { heat: m.heatBonus, morale: m.legendMorale }))),
            h('button', {
              class: 'btn small-btn',
              disabled: !canBuy,
              onclick: () => {
                if (morro.factions[faction].cash < o.price) return;
                morro.factions[faction].cash -= o.price;
                issueWeapon(arsenal, {
                  modelId: o.modelId,
                  faction,
                  sectorId: hubSector,
                  sectorName: hubName,
                  turn: morro.turn,
                  how: 'mercado',
                  serialPrefix: m.serialPrefix,
                });
                audio.ui('buy');
                onMutate();
                tab = 'own';
                render();
              },
            }, t('arsenal.buy'))),
        );
      }
    }

    modal.append(
      h('div', { class: 'card wide-card' },
        h('div', { class: 'modal-head' },
          h('h2', {}, t('arsenal.title')),
          h('button', { class: 'iconbtn', onclick: () => modal.remove(), 'aria-label': t('set.close') }, '✕')),
        tabs,
        body),
    );
  };

  render();
  host.append(modal);
}
