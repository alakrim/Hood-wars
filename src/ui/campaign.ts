import * as THREE from 'three';
import { HEROES } from '../content/heroes';
import { KITS } from '../content/kits';
import { getMap } from '../content/maps/index';
import { aiAttackPlan, defensePlan } from '../content/plans';
import { LEGENDARY_NICKNAMES } from '../content/weapons';
import { Battle, buildGrid, Rng, type BattleResult, type KitId, type Plan } from '../sim/index';
import {
  applyBattleToHeroes,
  availableHeroes,
  createStarterRoster,
  healHeroes,
  heroForBattle,
  type HeroRoster,
} from '../sim/heroes';
import {
  applyBattleToArsenal,
  createStarterArsenal,
  issueWeapon,
  type ArsenalState,
} from '../sim/strategic/arsenal';
import {
  applyConfrontoResult,
  arregoCost,
  availableSquadsInSector,
  buildConfrontoBrief,
  computeIntel,
  comunidadeTier,
  COSTS,
  createCampaign,
  denunciaTraceChance,
  linkOtherEnd,
  linksOfSector,
  MORRO_LADEIRA_TORTA,
  planAiOrders,
  resolveOrders,
  sectorDefById,
  squadsInSector,
  submitOrders,
  validateOrder,
  visibleConvoys,
  type Confronto,
  type ConfrontoBrief,
  type FactionId,
  type MorroState,
  type OperacaoPosture,
  type StrategicOrder,
} from '../sim/strategic/index';
import { StrategicView } from '../render/strategic';
import { presetFor } from '../render/timeOfDay';
import { t } from '../i18n';
import { h } from './dom';
import { showArsenalModal } from './arsenal';
import { showHeroesModal } from './heroesModal';
import { showMemorial } from './memorial';
import { loadCampaign, saveCampaign, type CampaignSave } from './storage';
import type { App } from './app';

export const AUTOSAVE_SLOT = 'autosave';
const PLAYER_FACTION: FactionId = 'bonde';
const AI_FACTION: FactionId = 'firma';
const RECRUIT_KITS: readonly KitId[] = ['cria', 'olheiro', 'contencao', 'barricadeiro'];
const POSTURES: readonly OperacaoPosture[] = ['entocar', 'dispersar', 'segurar'];

export interface CampaignBundle {
  morro: MorroState;
  arsenal: ArsenalState;
  heroes: HeroRoster;
}

export function createNewCampaignBundle(seed: number): CampaignBundle {
  const sectorNames: Record<string, string> = {};
  for (const s of MORRO_LADEIRA_TORTA.sectors) sectorNames[s.id] = s.name;
  const heroes = createStarterRoster(HEROES);
  const morro = createCampaign({
    seed,
    heroes: {
      bonde: [HEROES.mira, HEROES.gato],
      firma: [HEROES.muralha, HEROES.tubarao],
    },
  });
  const arsenal = createStarterArsenal(morro, sectorNames);
  return { morro, arsenal, heroes };
}

export async function loadSavedCampaignBundle(): Promise<CampaignBundle | null> {
  const save: CampaignSave | null = await loadCampaign(AUTOSAVE_SLOT);
  if (!save) return null;
  const heroes = (save.heroes as HeroRoster | undefined) ?? createStarterRoster(HEROES);
  return { morro: save.morro, arsenal: save.arsenal, heroes };
}

/**
 * B7 · M1 Strategic Campaign screen (`Morro da Ladeira Torta`).
 * Drives the 3D `StrategicView` on the shared `Stage`, secret order drafting, AI resolution,
 * smooth 3D dive into live tactical battles, Arsenal gun wall, Hero Ficha + Memorial, and IndexedDB auto-save.
 */
export class CampaignScreen {
  private root = h('div', { class: 'passthru', style: 'position:absolute;inset:0' });
  private badgesEl = h('div', { class: 'labels' });
  private badgeById = new Map<string, HTMLElement>();
  private hudTop = h('div', { class: 'topbar camp-top' });
  private inspector = h('div', { class: 'camp-panel' });
  private orderBar = h('div', { class: 'camp-orders' });
  private actionBar = h('div', { class: 'camp-actions' });
  private bannerHost = h('div', { class: 'camp-banner-host' });

  private view: StrategicView;
  private selectedId: string | null = 'boca-sul';
  private draftOrders: StrategicOrder[] = [];
  private unhook: () => void;
  private diving = false;
  private tmpPos = new THREE.Vector3();

  constructor(private app: App, private bundle: CampaignBundle) {
    this.view = new StrategicView(MORRO_LADEIRA_TORTA);
    this.app.stage.setStrategic(this.view);
    this.app.stage.applyPreset(presetFor(this.morro.tod));

    const pose = this.view.overviewPose();
    this.app.stage.controls.autoRotate = false;
    this.app.stage.controls.target.copy(pose.target).add(new THREE.Vector3(2.4, 0, 0));
    this.app.stage.camera.position.copy(pose.position).add(new THREE.Vector3(2.8, 2.0, 2.5));
    this.app.stage.controls.update();
    this.app.stage.camera.updateMatrixWorld();

    this.buildBadges();
    this.root.append(this.badgesEl, this.hudTop, this.inspector, this.orderBar, this.actionBar, this.bannerHost);
    this.app.ui.append(this.root);

    this.app.onTap = (x, y) => this.onTapCanvas(x, y);
    this.unhook = this.app.stage.onFrame((dt) => this.frame(dt));
    this.syncAll();
    void this.autosave();
  }

  private get morro(): MorroState {
    return this.bundle.morro;
  }

  private async autosave(): Promise<void> {
    try {
      await saveCampaign(AUTOSAVE_SLOT, {
        morro: this.bundle.morro,
        arsenal: this.bundle.arsenal,
        heroes: this.bundle.heroes as unknown as Record<string, unknown>,
      });
    } catch {
      /* storage unavailable */
    }
  }

  private buildBadges(): void {
    this.badgesEl.innerHTML = '';
    this.badgeById.clear();
    for (const def of MORRO_LADEIRA_TORTA.sectors) {
      const btn = h('button', {
        class: 'sec-badge',
        onclick: (e: Event) => {
          e.stopPropagation();
          if (this.diving) return;
          this.selectedId = def.id;
          this.syncAll();
        },
      });
      this.badgesEl.append(btn);
      this.badgeById.set(def.id, btn);
    }
  }

  private onTapCanvas(clientX: number, clientY: number): void {
    if (this.diving || this.morro.phase !== 'orders') return;
    const r = this.app.stage.renderer.domElement.getBoundingClientRect();
    const ndcX = ((clientX - r.left) / r.width) * 2 - 1;
    const ndcY = -((clientY - r.top) / r.height) * 2 + 1;
    const hit = this.view.pickSector(ndcX, ndcY, this.app.stage.camera);
    if (hit) {
      this.selectedId = hit;
      this.syncAll();
    }
  }

  private frame(dt: number): void {
    if (this.diving) {
      this.view.dive.update(dt, this.app.stage.camera, this.app.stage.controls.target);
    }
    this.projectBadges();
  }

  private projectBadges(): void {
    const intel = computeIntel(this.morro, PLAYER_FACTION);
    const visConvoySectors = new Set(visibleConvoys(this.morro, PLAYER_FACTION).map((c) => c.sectorId));
    const targeted = new Set<string>();
    for (const o of this.draftOrders) {
      if (o.type === 'baque' || o.type === 'move') targeted.add(o.to);
      else if (o.type === 'ambush') {
        const c = (this.morro.convoys ?? []).find((x) => x.id === o.convoyId);
        if (c) targeted.add(c.sectorId);
      }
    }
    for (const def of MORRO_LADEIRA_TORTA.sectors) {
      const el = this.badgeById.get(def.id);
      if (!el) continue;
      this.view.sectorPosition(def.id, this.tmpPos);
      this.tmpPos.y += 1.05;
      const p = this.app.stage.project(this.tmpPos);
      if (p.behind || this.diving) {
        el.style.display = 'none';
        continue;
      }
      el.style.display = '';
      el.style.left = `${p.x}px`;
      el.style.top = `${p.y}px`;
      const st = this.morro.sectors[def.id];
      const info = intel[def.id];
      const occ = st.occupiedUntilTurn >= this.morro.turn;
      const baileOn = (st.baileUntilTurn ?? 0) >= this.morro.turn;
      const cls = ['sec-badge', occ ? 'occ' : st.owner ?? 'neutral'];
      if (def.id === this.selectedId) cls.push('sel');
      if (st.heat >= 60 && !occ) cls.push('hot');
      el.className = cls.join(' ');

      const countStr =
        info.exactSquads !== null
          ? String(info.exactSquads)
          : info.squadCountMin !== null
            ? `${info.squadCountMin}–${info.squadCountMax}`
            : '?';
      const icon = occ
        ? '⛔'
        : targeted.has(def.id)
          ? '⚔'
          : visConvoySectors.has(def.id)
            ? '🚐'
            : baileOn
              ? '🎵'
              : st.heat >= 60
                ? '🔥'
                : '';
      el.textContent = `${icon ? `${icon} ` : ''}${def.name} · ${countStr}`;
    }
  }

  /** Mint rifles from delivered or ambushed Carregamento convoys directly onto the Arsenal gun wall. */
  private drainConvoyLoot(): void {
    const grants = this.morro.pendingConvoyLoot;
    if (!grants || grants.length === 0) return;
    for (const g of grants) {
      for (let i = 0; i < g.rifles; i++) {
        issueWeapon(this.bundle.arsenal, {
          modelId: i % 2 === 0 ? 'fz762' : 'carabina556',
          faction: g.faction,
          sectorId: g.sectorId,
          sectorName: g.sectorName,
          turn: g.turn,
          how: g.how,
        });
      }
    }
    this.morro.pendingConvoyLoot = [];
  }

  private syncAll(): void {
    this.drainConvoyLoot();
    this.app.stage.applyPreset(presetFor(this.morro.tod));
    this.view.sync(this.morro, {
      viewer: PLAYER_FACTION,
      selectedSectorId: this.selectedId,
      orders: this.draftOrders,
    });
    this.renderTopBar();
    this.renderInspector();
    this.renderOrderBar();
    this.renderActionBar();
    this.renderBanner();
    this.projectBadges();
  }

  private renderTopBar(): void {
    const f = this.morro.factions[PLAYER_FACTION];
    const pendingPerks = Object.values(this.bundle.heroes).some(
      (r) => r.faction === PLAYER_FACTION && (r.perkOffers?.length ?? 0) > 0,
    );
    this.hudTop.innerHTML = '';
    this.hudTop.append(
      h('div', { class: 'title-chip' }, t('camp.dayTod', { day: this.morro.day, tod: t(`tod.${this.morro.tod}`) })),
      h('div', { class: 'chip camp-res' }, `R$ ${f.cash} · ${t('camp.mp', { n: f.manpower })} · 🔥 ${this.morro.atencao} · ★ ${f.respeito}`),
      h('div', { class: 'spacer' }),
      h('button', {
        class: 'cam-toggle',
        onclick: () => showArsenalModal(this.app.ui, this.morro, this.bundle.arsenal, PLAYER_FACTION, () => {
          this.syncAll();
          void this.autosave();
        }),
      }, t('camp.btn.arsenal')),
      h('button', {
        class: `cam-toggle ${pendingPerks ? 'on' : ''}`,
        onclick: () => showHeroesModal(
          this.app.ui,
          () => this.bundle.heroes,
          (next) => {
            this.bundle.heroes = next;
            this.syncAll();
            void this.autosave();
          },
          PLAYER_FACTION,
          this.morro.turn,
        ),
      }, pendingPerks ? `${t('camp.btn.heroes')} ★` : t('camp.btn.heroes')),
      h('button', { class: 'cam-toggle', onclick: () => this.showChronicle() }, t('camp.btn.chronicle')),
      h('button', { class: 'iconbtn', onclick: () => this.app.menu(), 'aria-label': 'menu' }, '✕'),
    );
  }

  private addOrder(o: StrategicOrder): void {
    const check = validateOrder(this.morro, o, this.draftOrders);
    if (!check.ok) return;
    this.draftOrders.push(o);
    this.syncAll();
  }

  private renderInspector(): void {
    this.inspector.innerHTML = '';
    if (!this.selectedId || this.morro.phase !== 'orders') {
      this.inspector.style.display = 'none';
      return;
    }
    this.inspector.style.display = '';
    const def = sectorDefById(MORRO_LADEIRA_TORTA, this.selectedId);
    const st = this.morro.sectors[def.id];
    const intel = computeIntel(this.morro, PLAYER_FACTION)[def.id];
    const occ = st.occupiedUntilTurn >= this.morro.turn;
    const isOwn = st.owner === PLAYER_FACTION;

    const ownerText = occ
      ? t('camp.occupied', { n: st.occupiedUntilTurn - this.morro.turn + 1 })
      : st.owner
        ? t(`faction.${st.owner}`)
        : t('camp.neutral');

    const sqList = isOwn ? squadsInSector(this.morro, def.id, PLAYER_FACTION) : [];
    const baileOn = (st.baileUntilTurn ?? 0) >= this.morro.turn;
    const convoysHere = visibleConvoys(this.morro, PLAYER_FACTION).filter((c) => c.sectorId === def.id);
    const meta = h('div', { class: 'camp-meta' },
      h('span', {}, `${t('camp.heat')}: ${intel.heatVisible ? st.heat : '?'}`),
      h('span', {}, `${t('camp.com')}: ${isOwn ? t(`camp.com.${comunidadeTier(st.comunidade)}`) : t(`camp.intel.${intel.intelLevel}`)}`),
      h('span', {}, `${t('camp.pux')}: ${st.puxadinho}/2`));
    if (baileOn) meta.append(h('span', { style: 'color:#f2a33a' }, `🎵 ${t('camp.baileActive')}`));
    for (const c of convoysHere) {
      meta.append(h('span', { style: 'color:#7ee07a' }, `🚐 ${t('camp.convoyHere', { dest: sectorDefById(MORRO_LADEIRA_TORTA, c.destinationId).name })}`));
    }
    const header = h('div', {},
      h('h3', {}, def.name),
      h('div', { class: 'desc' }, `${ownerText} · ${t(`camp.kind.${def.kind}`)}`),
      meta);

    this.inspector.append(header);

    if (isOwn && !occ) {
      this.inspector.append(
        h('div', { class: 'lbl' }, `${t('camp.squadsHere')} (${sqList.length})`),
        h('div', { class: 'camp-sqlist' },
          ...(sqList.length
            ? sqList.map((sq) => h('span', { class: `badge ${sq.kit}` }, `${t(`kit.${sq.kit}`)}${sq.heroes[0] ? ` · ${sq.heroes[0].vulgo}` : ''}`))
            : [h('span', { class: 'desc' }, t('camp.none'))])),
      );

      // Economy / sector actions
      const econ = h('div', { class: 'camp-grid' });
      if (def.kind === 'quadra') {
        const baileOrder: StrategicOrder = { type: 'baile', faction: PLAYER_FACTION, sectorId: def.id };
        econ.append(h('button', {
          disabled: !validateOrder(this.morro, baileOrder, this.draftOrders).ok,
          onclick: () => this.addOrder(baileOrder),
        }, `🎵 ${t('camp.act.baile')} (R$${COSTS.baile})`));
      }
      const mutOrder: StrategicOrder = { type: 'mutirao', faction: PLAYER_FACTION, sectorId: def.id };
      econ.append(h('button', {
        disabled: !validateOrder(this.morro, mutOrder, this.draftOrders).ok,
        onclick: () => this.addOrder(mutOrder),
      }, `${t('camp.act.mutirao')} (R$${COSTS.mutirao})`));

      const arrOrder: StrategicOrder = { type: 'arrego', faction: PLAYER_FACTION, sectorId: def.id };
      econ.append(h('button', {
        disabled: !validateOrder(this.morro, arrOrder, this.draftOrders).ok,
        onclick: () => this.addOrder(arrOrder),
      }, `${t('camp.act.arrego')} (R$${arregoCost(this.morro)})`));

      const puxOrder: StrategicOrder = { type: 'puxadinho', faction: PLAYER_FACTION, sectorId: def.id };
      econ.append(h('button', {
        disabled: !validateOrder(this.morro, puxOrder, this.draftOrders).ok,
        onclick: () => this.addOrder(puxOrder),
      }, `${t('camp.act.puxadinho')} (R$${COSTS.puxadinho})`));
      this.inspector.append(h('div', { class: 'lbl' }, t('camp.actionsLbl')), econ);

      // Recruit
      const rec = h('div', { class: 'camp-grid' });
      for (const kit of RECRUIT_KITS) {
        const ro: StrategicOrder = { type: 'recruit', faction: PLAYER_FACTION, sectorId: def.id, kit };
        rec.append(h('button', {
          disabled: !validateOrder(this.morro, ro, this.draftOrders).ok,
          onclick: () => this.addOrder(ro),
        }, `+ ${t(`kit.${kit}`)} (R$${COSTS.recruitCash[kit]})`));
      }
      this.inspector.append(h('div', { class: 'lbl' }, t('camp.recruitLbl')), rec);

      // Move to adjacent owned sector
      const adjOwn = linksOfSector(MORRO_LADEIRA_TORTA, def.id)
        .map((l) => ({ link: l, nb: linkOtherEnd(l, def.id)! }))
        .filter(({ nb }) => this.morro.sectors[nb]?.owner === PLAYER_FACTION);
      const avail = availableSquadsInSector(this.morro, def.id, PLAYER_FACTION);
      if (adjOwn.length > 0 && avail.length > 0) {
        const mv = h('div', { class: 'camp-grid' });
        for (const { link, nb } of adjOwn) {
          const eligible = avail.filter((sq) => link.kind !== 'laje' || sq.kit === 'cria' || sq.kit === 'olheiro');
          if (eligible.length === 0) continue;
          const mo: StrategicOrder = {
            type: 'move',
            faction: PLAYER_FACTION,
            from: def.id,
            to: nb,
            linkId: link.id,
            squadIds: [eligible[0].id],
          };
          mv.append(h('button', {
            disabled: !validateOrder(this.morro, mo, this.draftOrders).ok,
            onclick: () => this.addOrder(mo),
          }, `→ ${sectorDefById(MORRO_LADEIRA_TORTA, nb).name}`));
        }
        if (mv.children.length > 0) this.inspector.append(h('div', { class: 'lbl' }, t('camp.moveLbl')), mv);
      }

      // Operação posture when Heat is elevated
      if (st.heat >= 50) {
        const posWrap = h('div', { class: 'seg', style: 'margin-top:4px;width:100%' });
        const draftPosture = this.draftOrders.find(
          (o): o is Extract<StrategicOrder, { type: 'operacaoPosture' }> =>
            o.type === 'operacaoPosture' && o.sectorId === def.id,
        );
        for (const p of POSTURES) {
          const active = draftPosture ? draftPosture.posture === p : st.operacaoPosture === p;
          posWrap.append(h('button', {
            class: active ? 'on' : '',
            style: 'flex:1;font-size:12px;padding:5px 4px',
            onclick: () => {
              this.draftOrders = this.draftOrders.filter((o) => !(o.type === 'operacaoPosture' && o.sectorId === def.id));
              this.addOrder({ type: 'operacaoPosture', faction: PLAYER_FACTION, sectorId: def.id, posture: p });
            },
          }, t(`camp.posture.${p}`)));
        }
        this.inspector.append(h('div', { class: 'lbl' }, t('camp.operacaoLbl')), posWrap);
      }
    } else if (!occ) {
      // Hostile or neutral sector -> show Baque / Convoy Ambush / Denúncia options!
      const approaches = linksOfSector(MORRO_LADEIRA_TORTA, def.id)
        .map((l) => ({ link: l, from: linkOtherEnd(l, def.id)! }))
        .filter(({ from }) => this.morro.sectors[from]?.owner === PLAYER_FACTION);
      const rivalConvoy = convoysHere.find((c) => c.faction !== PLAYER_FACTION);

      if (baileOn) {
        this.inspector.append(h('div', { class: 'note', style: 'color:#ff9c92' }, `⚠ ${t('camp.baileWarn')}`));
      }

      if (approaches.length === 0) {
        this.inspector.append(h('div', { class: 'note' }, t('camp.noRoute')));
      } else {
        const list = h('div', { class: 'camp-grid' });
        for (const { link, from } of approaches) {
          const avail = availableSquadsInSector(this.morro, from, PLAYER_FACTION).filter(
            (sq) => link.kind !== 'laje' || sq.kit === 'cria' || sq.kit === 'olheiro',
          );
          const send = avail.slice(0, link.cap).map((s) => s.id);
          const fromName = sectorDefById(MORRO_LADEIRA_TORTA, from).name;
          if (rivalConvoy) {
            const ao: StrategicOrder = {
              type: 'ambush',
              faction: PLAYER_FACTION,
              from,
              convoyId: rivalConvoy.id,
              linkId: link.id,
              squadIds: send,
            };
            list.append(h('button', {
              class: 'baque-btn',
              disabled: !(send.length > 0 && validateOrder(this.morro, ao, this.draftOrders).ok),
              onclick: () => this.addOrder(ao),
            }, `🚐 ${t('camp.ambushFrom', { from: fromName, n: send.length })}`));
          }
          const bo: StrategicOrder = {
            type: 'baque',
            faction: PLAYER_FACTION,
            from,
            to: def.id,
            linkId: link.id,
            squadIds: send,
          };
          const ok = send.length > 0 && validateOrder(this.morro, bo, this.draftOrders).ok;
          const uphillTag = link.kind === 'trilha' ? ' ↑' : '';
          list.append(h('button', {
            class: 'baque-btn',
            disabled: !ok,
            onclick: () => this.addOrder(bo),
          }, `⚔ ${t('camp.baqueFrom', { from: fromName, n: send.length })} (${t(`camp.link.${link.kind}`)}${uphillTag})`));
        }
        this.inspector.append(h('div', { class: 'lbl' }, t('camp.baqueLbl')), list);
      }

      // Denúncia on visible rival sector (§5.8)
      if (st.owner !== null && st.owner !== PLAYER_FACTION && intel.squadCountMin !== null) {
        const denOrder: StrategicOrder = { type: 'denuncia', faction: PLAYER_FACTION, sectorId: def.id };
        const tracePct = Math.round(denunciaTraceChance(this.morro, PLAYER_FACTION) * 100);
        const denBox = h('div', { class: 'camp-grid' },
          h('button', {
            disabled: !validateOrder(this.morro, denOrder, this.draftOrders).ok,
            onclick: () => this.addOrder(denOrder),
          }, `📞 ${t('camp.act.denuncia', { cost: COSTS.denuncia, pct: tracePct })}`));
        this.inspector.append(h('div', { class: 'lbl' }, t('camp.covertLbl')), denBox);
      }
    }
  }

  private renderOrderBar(): void {
    this.orderBar.innerHTML = '';
    if (this.morro.phase !== 'orders' || this.draftOrders.length === 0) return;
    this.draftOrders.forEach((o, idx) => {
      const label =
        o.type === 'baque'
          ? `⚔ ${sectorDefById(MORRO_LADEIRA_TORTA, o.to).name} (${o.squadIds.length})`
          : o.type === 'ambush'
            ? `🚐 ${t('camp.ord.ambush')} (${o.squadIds.length})`
            : o.type === 'move'
              ? `→ ${sectorDefById(MORRO_LADEIRA_TORTA, o.to).name}`
              : o.type === 'recruit'
                ? `+ ${t(`kit.${o.kit}`)}`
                : o.type === 'mutirao'
                  ? t('camp.act.mutirao')
                  : o.type === 'arrego'
                    ? t('camp.act.arrego')
                    : o.type === 'puxadinho'
                      ? t('camp.act.puxadinho')
                      : o.type === 'baile'
                        ? `🎵 ${t('camp.act.baile')}`
                        : o.type === 'denuncia'
                          ? `📞 ${t('camp.ord.denuncia')} · ${sectorDefById(MORRO_LADEIRA_TORTA, o.sectorId).name}`
                          : o.type === 'operacaoPosture'
                            ? `${t(`camp.posture.${o.posture}`)}`
                            : o.type;
      this.orderBar.append(
        h('button', {
          class: `ord-chip ${o.type === 'baque' || o.type === 'ambush' || o.type === 'denuncia' ? 'baque' : ''}`,
          onclick: () => {
            this.draftOrders.splice(idx, 1);
            this.syncAll();
          },
        }, `${label} ✕`),
      );
    });
  }

  private renderActionBar(): void {
    this.actionBar.innerHTML = '';
    if (this.morro.phase !== 'orders') return;
    this.actionBar.append(
      h('button', {
        class: 'btn go',
        onclick: () => this.endTurn(),
      }, t('camp.endTurn')),
    );
  }

  private endTurn(): void {
    if (this.morro.phase !== 'orders') return;
    submitOrders(this.morro, PLAYER_FACTION, this.draftOrders);
    submitOrders(this.morro, AI_FACTION, planAiOrders(this.morro, AI_FACTION));
    this.draftOrders = [];
    const confs = resolveOrders(this.morro);
    if (confs.length === 0) {
      this.bundle.heroes = healHeroes(this.bundle.heroes, this.morro.turn);
    }
    this.syncAll();
    void this.autosave();
  }

  private renderBanner(): void {
    this.bannerHost.innerHTML = '';
    if (this.morro.phase === 'ended' && this.morro.win) {
      const w = this.morro.win;
      const won = w.winner === PLAYER_FACTION;
      this.bannerHost.append(
        h('div', { class: 'modal' },
          h('div', { class: 'card' },
            h('h2', {}, won ? t('camp.win.title') : t('camp.loss.title')),
            h('p', {}, t(`camp.win.${w.reason}`, { winner: t(`faction.${w.winner}`), turn: w.turn })),
            h('div', { class: 'row2', style: 'margin-top:12px' },
              h('button', { class: 'btn ghost', onclick: () => showMemorial(this.app.ui, this.bundle.heroes) }, t('memorial.title')),
              h('button', { class: 'btn', onclick: () => this.app.startCampaign(true) }, t('camp.newGame')),
              h('button', { class: 'btn ghost', onclick: () => this.app.menu() }, t('result.menu'))))),
      );
      return;
    }

    if (this.morro.phase === 'baque') {
      const next = this.morro.confrontos.find((c) => !c.resolved);
      if (!next) return;
      const secName = sectorDefById(MORRO_LADEIRA_TORTA, next.sectorId).name;
      const isPlayerAtk = next.attacker === PLAYER_FACTION;
      this.bannerHost.append(
        h('div', { class: 'camp-confronto' },
          h('div', { class: 'cf-head' },
            h('b', {}, next.convoyId ? `🚐 ${t('camp.confronto.ambushTitle')}: ${secName}` : `⚔ ${t('camp.confronto.title')}: ${secName}`),
            h('span', {}, `${t(`faction.${next.attacker}`)} → ${next.defender ? t(`faction.${next.defender}`) : t('camp.neutral')} · ${t(`camp.link.${next.linkKind}`)}${next.attackEdge === 'uphill' ? ` · ${t('camp.uphill')}` : ''}`)),
          h('div', { class: 'cf-acts' },
            h('button', {
              class: 'btn',
              onclick: () => this.launchConfronto(next, true),
            }, isPlayerAtk ? t('camp.confronto.playAtk') : t('camp.confronto.playDef')),
            h('button', {
              class: 'btn ghost',
              onclick: () => this.launchConfronto(next, false),
            }, t('camp.confronto.auto')))),
      );
    }
  }

  private launchConfronto(conf: Confronto, playLive: boolean): void {
    const brief = buildConfrontoBrief(this.morro, conf.id, MORRO_LADEIRA_TORTA, (id) => getMap(id));
    if (!playLive) {
      const grid = buildGrid(brief.mapDef);
      const b = new Battle({
        grid,
        kits: KITS,
        atk: aiAttackPlan(grid, 'becos'),
        def: defensePlan(grid, brief.defTemplate),
        seed: brief.seed,
        tod: brief.tod,
      });
      const result = b.runToEnd();
      this.finalizeConfronto(brief, b, result);
      return;
    }

    // Play smooth 3D dive into the sector, then swap Stage seamlessly into the tactical battle!
    this.diving = true;
    this.bannerHost.innerHTML = '';
    this.view.diveTo(conf.sectorId, this.app.stage.camera, this.app.stage.controls.target, () => {
      this.diving = false;
      this.enterLiveBattle(brief);
    });
  }

  private enterLiveBattle(brief: ConfrontoBrief): void {
    const playerSide = brief.confronto.attacker === PLAYER_FACTION ? 'atk' : 'def';
    const bondeAvail = availableHeroes(this.bundle.heroes, PLAYER_FACTION, this.morro.turn).map((r) =>
      heroForBattle(r, this.morro.turn),
    );
    const firmaAvail = availableHeroes(this.bundle.heroes, AI_FACTION, this.morro.turn).map((r) =>
      heroForBattle(r, this.morro.turn),
    );
    const atkHeroes = brief.confronto.attacker === PLAYER_FACTION ? bondeAvail : firmaAvail;
    const defHeroes = brief.confronto.defender === PLAYER_FACTION ? bondeAvail : firmaAvail;

    const attachHeroes = (plan: Plan, heroes: ReturnType<typeof heroForBattle>[]): Plan => ({
      ...plan,
      squads: plan.squads.map((sq, i) => ({
        ...sq,
        heroes: i < heroes.length ? [heroes[i]] : [],
      })),
    });

    this.app.playCampaignBattle(
      brief,
      playerSide,
      (grid) => attachHeroes(aiAttackPlan(grid, 'becos'), atkHeroes),
      (grid) => attachHeroes(brief.defCustomPlan ?? defensePlan(grid, brief.defTemplate), defHeroes),
      (result, battle) => {
        this.finalizeConfronto(brief, battle, result);
        this.app.resumeCampaign(this.bundle);
      },
    );
  }

  private finalizeConfronto(brief: ConfrontoBrief, battle: Battle, result: BattleResult): void {
    const sectorName = sectorDefById(MORRO_LADEIRA_TORTA, brief.confronto.sectorId).name;
    const turnBefore = this.morro.turn;
    const heroRng = new Rng(brief.seed ^ (turnBefore * 0x517cc1b7));
    this.bundle.heroes = applyBattleToHeroes(this.bundle.heroes, result, battle, sectorName, turnBefore, heroRng);
    applyBattleToArsenal({
      arsenal: this.bundle.arsenal,
      brief,
      result,
      stats: battle.stats,
      soldierSides: battle.soldiers.map((s) => s.side),
      sectorName,
      turn: turnBefore,
      seed: brief.seed,
      nicknames: LEGENDARY_NICKNAMES,
    });
    applyConfrontoResult(this.morro, { confrontoId: brief.confronto.id, result });
    if (this.morro.phase === 'orders') {
      this.bundle.heroes = healHeroes(this.bundle.heroes, this.morro.turn);
    }
    void this.autosave();
    if (this.root.isConnected) this.syncAll();
  }

  private showChronicle(): void {
    const entries = [...this.morro.chronicle].reverse().slice(0, 30);
    const modal = h('div', { class: 'modal', onclick: (e: Event) => { if (e.target === modal) modal.remove(); } },
      h('div', { class: 'card wide-card' },
        h('div', { class: 'modal-head' },
          h('h2', {}, t('camp.chronicle.title')),
          h('button', { class: 'iconbtn', onclick: () => modal.remove(), 'aria-label': t('set.close') }, '✕')),
        entries.length
          ? h('div', { class: 'chron-list' },
              ...entries.map((e) =>
                h('div', { class: 'chron-row' },
                  h('span', { class: 'chron-when' }, t('camp.dayTod', { day: e.day, tod: t(`tod.${e.tod}`) })),
                  h('span', {}, t(`camp.chron.${e.kind}`, {
                    ...e.params,
                    faction: e.faction ? t(`faction.${e.faction}`) : '',
                  })))))
          : h('div', { class: 'note' }, t('camp.chronicle.empty'))));
    this.app.ui.append(modal);
  }

  destroy(): void {
    this.unhook();
    this.view.dive.cancel();
    this.app.stage.setStrategic(null);
    this.view.dispose();
    this.app.onTap = null;
    this.root.remove();
  }
}
