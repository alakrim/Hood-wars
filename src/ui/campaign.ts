import * as THREE from 'three';
import { campHeard, MorroRadio, type CampHeard, type CampVoice } from '../content/banter';
import { HEROES } from '../content/heroes';
import { KITS } from '../content/kits';
import { getMap } from '../content/maps/index';
import { aiAttackPlan, defensePlan, type AtkTemplateId } from '../content/plans';
import { LEGENDARY_NICKNAMES, WEAPON_MODELS } from '../content/weapons';
import { Battle, buildGrid, Rng, type BattleResult, type Grid, type HeroDef, type KitId, type Plan } from '../sim/index';
import {
  applyBattleToHeroes,
  createStarterRoster,
  healHeroes,
  heroForBattle,
  levelOf,
  retireHero,
  type HeroRoster,
} from '../sim/heroes';
import {
  applyBattleToArsenal,
  createStarterArsenal,
  issueWeapon,
  type ArsenalState,
} from '../sim/strategic/arsenal';
import {
  confrontoMorale,
  planFromSquads,
  survivingSquadIds,
  syncSquadHeroes,
  type LivingHero,
  type MoraleBreakdown,
} from '../sim/strategic/bridge';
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
  DONO_SECTOR_TARGET,
  DONO_STREAK_TARGET,
  linkOtherEnd,
  linksOfSector,
  mapDefKey,
  MORRO_LADEIRA_TORTA,
  planAiOrders,
  resolveOrders,
  sectorDefById,
  sectorMapDef,
  squadsInSector,
  submitOrders,
  validateOrder,
  visibleConvoys,
  type Confronto,
  type ConfrontoBrief,
  type FactionId,
  type LinkKind,
  type MorroState,
  type OperacaoPosture,
  type StrategicOrder,
} from '../sim/strategic/index';
import { audio } from '../audio';
import { LINK_HEX, StrategicView } from '../render/strategic';
import { presetFor } from '../render/timeOfDay';
import { t } from '../i18n';
import { h } from './dom';
import { showArsenalModal } from './arsenal';
import { showHeroesModal } from './heroesModal';
import { showMemorial } from './memorial';
import { loadCampaign, saveCampaign, type CampaignSave } from './storage';
import { RadioTicker } from './radioTicker';
import { StingerHost, stingersFor, stingSnapshot, type Sting, type StingSnapshot } from './stinger';
import type { App } from './app';
import type { CampaignResultInfo } from './result';

export const AUTOSAVE_SLOT = 'autosave';
const PLAYER_FACTION: FactionId = 'bonde';
const AI_FACTION: FactionId = 'firma';
const RECRUIT_KITS: readonly KitId[] = ['cria', 'olheiro', 'contencao', 'barricadeiro'];
const POSTURES: readonly OperacaoPosture[] = ['entocar', 'dispersar', 'segurar'];
const LINK_KINDS: readonly LinkKind[] = ['acesso', 'beco', 'pinguela', 'laje', 'trilha'];

/** C4 · A thin meter with threshold ticks (Atenção 20/45, Calor 60/90). */
function meter(v: number, ticks: readonly number[]): HTMLElement {
  const pct = Math.max(0, Math.min(100, v));
  return h('span', { class: 'meter' },
    h('i', { style: `width:${pct}%` }),
    ...ticks.map((x) => h('u', { class: v >= x ? 'past' : '', style: `left:${x}%` })));
}

/** C4 · A route's look on the morro, as a little line for the legend. */
function linkSwatch(k: LinkKind): HTMLElement {
  const st = LINK_HEX[k];
  const w = Math.max(2, Math.round(st.width * 16));
  const span = h('span', { class: 'leg-sw' });
  span.innerHTML = `<svg width="34" height="10" viewBox="0 0 34 10" aria-hidden="true">${st.alt ? `<line x1="1" y1="5" x2="33" y2="5" stroke="${st.alt}" stroke-width="${w}"/>` : ''}<line x1="1" y1="5" x2="33" y2="5" stroke="${st.color}" stroke-width="${w}" stroke-dasharray="${st.alt ? '5 2' : '4 3'}"/></svg>`;
  return span;
}

const HINT_CAMP = 'vulgo.hint.camp';
const hintSeen = (key: string): boolean => {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return true;
  }
};
const markHint = (key: string): void => {
  try {
    localStorage.setItem(key, '1');
  } catch {
    /* ignore */
  }
};

export interface CampaignBundle {
  morro: MorroState;
  arsenal: ArsenalState;
  heroes: HeroRoster;
  /** A Confronto the player went into live and hasn't finished (C2: a reload can't erase it). */
  liveConfronto?: string;
  /** C4 · What the stingers last announced (in memory only: a fresh load replays just the day card). */
  sting?: StingSnapshot;
  /** C6 · News for the morro radio that didn't come from the Crônica (a rifle crowned, a hero walking away). */
  radioDue?: CampHeard[];
  /** C6 · The radio's memory, so it doesn't repeat itself across screens (in memory only). */
  radio?: MorroRadio;
}

/** The way the attackers come up decides which plan they run (C2). */
const ATTACK_BY_LINK: Record<LinkKind, AtkTemplateId> = {
  acesso: 'escadaria',
  beco: 'becos',
  pinguela: 'becos',
  laje: 'lajes',
  trilha: 'becos',
};

/** Living heroes (standing or wounded) of a roster, in id order: who the morro's squads should be carrying. */
export function livingHeroes(roster: HeroRoster): LivingHero[] {
  return Object.values(roster)
    .filter((r) => r.status === 'active' || r.status === 'wounded')
    .sort((a, b) => (a.def.id < b.def.id ? -1 : 1))
    .map((r) => ({ def: r.def, faction: r.faction }));
}

/** Everything a Confronto needs on the tactical side: the two plans, who maps to whom, and the morale at stake. */
export interface ConfrontoSetup {
  atk(grid: Grid): Plan;
  def(grid: Grid): Plan;
  maps: { atk: Record<string, string>; def: Record<string, string> };
  morale: Record<'atk' | 'def', MoraleBreakdown>;
  customDefense: boolean;
}

/**
 * C2 · Build a Confronto's battle from the morro: the squads actually committed (kits first onto the template's
 * anchors, Prontidão reserves on Reforço), their own heroes as they are this turn, and the morale the Arsenal and
 * the mural lend each side. Pure apart from reading the bundle.
 */
export function confrontoSetup(bundle: CampaignBundle, brief: ConfrontoBrief): ConfrontoSetup {
  const turn = bundle.morro.turn;
  const heroFor = (h: HeroDef): HeroDef | null => {
    const r = bundle.heroes[h.id];
    if (!r) return null;
    const ready = r.status === 'active' || (r.status === 'wounded' && r.woundedUntilTurn <= turn);
    return ready ? heroForBattle(r, turn) : null;
  };
  const maps = { atk: {} as Record<string, string>, def: {} as Record<string, string> };
  const tpl = ATTACK_BY_LINK[brief.confronto.linkKind] ?? 'becos';
  return {
    atk: (grid) => {
      const r = planFromSquads(aiAttackPlan(grid, tpl), brief.atkSquads, [], heroFor);
      maps.atk = r.squadMap;
      return r.plan;
    },
    def: (grid) => {
      const base = brief.defCustomPlan ?? defensePlan(grid, brief.defTemplate);
      const r = planFromSquads(base, brief.defSquads, brief.reserveDefSquads, heroFor);
      maps.def = r.squadMap;
      return r.plan;
    },
    maps,
    morale: confrontoMorale(bundle.morro, brief, bundle.arsenal, WEAPON_MODELS),
    customDefense: !!brief.defCustomPlan,
  };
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
  return { morro: save.morro, arsenal: save.arsenal, heroes, liveConfronto: save.liveConfronto };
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
  private pop = h('div', { class: 'camp-pop' });
  private popKey: 'atc' | 'dono' | 'legend' | null = null;
  private panelOpen = true;
  private stingers: StingerHost;
  private ticker: RadioTicker;
  private hint: HTMLElement | null = null;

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
    // C4 (C1 framing): slide the morro left by the share of the screen the sector panel covers, so the badges on
    // the right (the Firma's side) clear it. Tuned at 844 px wide, where the panel takes ~31%.
    // In portrait the panel is a bottom sheet instead: no slide, but step back so more of the morro is in frame.
    const w = Math.max(320, this.app.ui.clientWidth || window.innerWidth);
    const hgt = Math.max(320, this.app.ui.clientHeight || window.innerHeight);
    const portrait = hgt > w;
    const k = portrait ? 0 : Math.min(1.15, ((Math.min(256, w * 0.33) + 10) / w) / 0.315);
    const ctl = this.app.stage.controls;
    const cam = this.app.stage.camera;
    ctl.target.copy(pose.target).add(new THREE.Vector3(5.0 * k, 0, 0));
    cam.position.copy(pose.position).add(new THREE.Vector3(5.4 * k, 2.6, 3.2));
    if (portrait) {
      // The sheet starts folded so the whole morro shows; tapping a sector opens it.
      this.panelOpen = false;
      ctl.target.z += 2.5;
      cam.position.sub(ctl.target).multiplyScalar(Math.min(1.9, 1.05 / (w / hgt))).add(ctl.target);
    }
    this.app.stage.controls.update();
    this.app.stage.camera.updateMatrixWorld();

    this.buildBadges();
    this.stingers = new StingerHost(() => this.app.settings.flashes);
    // C6 · The radio waits for whatever has the player's eyes: a stinger, the dive, a modal.
    this.ticker = new RadioTicker(
      () => this.stingers.showing || this.diving || !!this.app.ui.querySelector('.modal, .memorial, .resenha'),
      () => audio.ui('radio'),
    );
    this.root.append(this.badgesEl, this.hudTop, this.inspector, this.orderBar, this.actionBar, this.bannerHost, this.pop,
      this.ticker.el, this.stingers.el);
    this.app.ui.append(this.root);
    window.addEventListener('pointerdown', this.onDocDown, true);
    if (this.morro.turn === 1 && this.morro.phase === 'orders' && !hintSeen(HINT_CAMP)) this.showHint();

    this.app.onTap = (x, y) => this.onTapCanvas(x, y);
    this.unhook = this.app.stage.onFrame((dt) => this.frame(dt));
    syncSquadHeroes(this.morro, livingHeroes(this.bundle.heroes));
    // A live fight that never finished (closed tab, crash) is fought out without the player: no reload dodges it.
    const pending = this.bundle.liveConfronto;
    this.bundle.liveConfronto = undefined;
    const open = pending ? this.morro.confrontos.find((c) => c.id === pending && !c.resolved) : undefined;
    if (open && this.morro.phase === 'baque') this.launchConfronto(open, false);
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
        liveConfronto: this.bundle.liveConfronto,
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
          this.panelOpen = true;
          audio.ui('tap');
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
      this.panelOpen = true;
      audio.ui('tap');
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
          modelId: i % 2 === 0 ? 'fuzil-762' : 'carabina-556',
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
    this.announce();
  }

  /** C4 · Stingers for whatever changed since the player last looked. */
  private announce(): void {
    const due = stingersFor(this.bundle.sting, this.morro);
    const heard = campHeard(this.bundle.sting, this.morro, PLAYER_FACTION, (id) => sectorDefById(MORRO_LADEIRA_TORTA, id).name);
    this.bundle.sting = stingSnapshot(this.morro);
    this.hearRadio(heard);
    // C5 · the morro's sound follows the board: day or night, a baile on, an Operação up.
    const m = this.morro;
    const lastOp = m.chronicle.reduce((acc, e) => (e.kind === 'operacao' || e.kind === 'ocupacao' ? Math.max(acc, e.turn) : acc), -1);
    audio.setMood({
      scene: 'morro',
      tod: m.tod,
      baile: Object.values(m.sectors).some((st) => (st.baileUntilTurn ?? 0) >= m.turn),
      operacao: lastOp >= m.turn - 1 && lastOp >= 0,
      atencao: m.atencao,
    });
    if (due.some((s) => s.kind === 'operacao' || s.kind === 'ocupacao')) audio.siren();
    if (due.length === 0 || this.diving) return;
    this.stingers.push(due.map((s) => this.stingView(s)));
  }

  /** C6 · Put the night's news on the morro radio, said by somebody still standing. */
  private hearRadio(heard: CampHeard[]): void {
    const all = [...heard, ...(this.bundle.radioDue ?? [])];
    this.bundle.radioDue = [];
    if (!all.length) return;
    this.bundle.radio ??= new MorroRadio(Math.floor(Math.random() * 1e9));
    const voices: CampVoice[] = Object.values(this.bundle.heroes)
      .filter((r) => r.faction === PLAYER_FACTION && (r.status === 'active' || r.status === 'wounded'))
      .sort((a, b) => (a.def.id < b.def.id ? -1 : 1))
      .map((r) => ({ name: r.def.vulgo, g: r.def.gender }));
    this.ticker.push(this.bundle.radio.lines(all, voices).map((l) => ({ who: l.who, text: t(l.key, l.p) })));
  }

  private stingView(s: Sting): { kind: Sting['kind']; title: string; sub?: string } {
    if (s.kind === 'day') return { kind: 'day', title: t('sting.day', { day: s.params.day, tod: t(`tod.${s.params.tod}`) }) };
    if (s.kind === 'baque') return { kind: 'baque', title: t('sting.baque'), sub: t('sting.baque.sub', { n: s.params.n }) };
    return { kind: s.kind, title: t(`sting.${s.kind}`), sub: s.where?.length ? s.where.join(' · ') : undefined };
  }

  /** C4 · First turn ever: one line on how a turn works, until it's dismissed or the turn is closed. */
  private showHint(): void {
    const close = () => {
      markHint(HINT_CAMP);
      this.hint?.remove();
      this.hint = null;
    };
    this.hint = h('div', { class: 'camp-hint' },
      h('span', {}, t('camp.hint.first')),
      h('button', { class: 'hint-ok', onclick: close }, t('hint.dismiss')));
    this.root.append(this.hint);
  }

  /** Closes the popover on a touch anywhere else (the touch still lands). */
  private onDocDown = (e: PointerEvent): void => {
    if (!this.popKey) return;
    const tgt = e.target as Element | null;
    if (tgt && (this.pop.contains(tgt) || tgt.closest?.('[data-pop]'))) return;
    // Don't rebuild the bar here: the button under this touch must survive until its click.
    this.popKey = null;
    for (const b of this.hudTop.querySelectorAll('[data-pop]')) {
      b.classList.remove('open');
      b.setAttribute('aria-expanded', 'false');
    }
    this.renderPop();
  };

  /** C4 · Escape folds the popover away first. */
  onKey(e: KeyboardEvent): boolean {
    if (e.key === 'Escape' && this.popKey) {
      this.popKey = null;
      this.renderTopBar();
      return true;
    }
    return false;
  }

  private togglePop(key: 'atc' | 'dono' | 'legend'): void {
    this.popKey = this.popKey === key ? null : key;
    this.renderTopBar();
  }

  private renderPop(): void {
    const key = this.popKey;
    this.pop.innerHTML = '';
    this.pop.className = `camp-pop ${key ? `on ${key}` : ''}`;
    if (!key) return;
    const f = this.morro.factions[PLAYER_FACTION];
    if (key === 'legend') {
      this.pop.append(h('b', {}, t('camp.legend')),
        ...LINK_KINDS.map((k) => h('div', { class: 'leg-row' }, linkSwatch(k),
          h('span', {}, h('b', {}, t(`camp.link.${k}`)), ' ', t(`camp.link.${k}.d`)))));
    } else if (key === 'atc') {
      this.pop.append(h('b', {}, t('camp.atencao')), h('p', {}, t('camp.atencao.d', { n: this.morro.atencao })));
    } else {
      this.pop.append(h('b', {}, t('camp.dono', { n: this.heldCount(), target: DONO_SECTOR_TARGET })),
        h('p', {}, t('camp.dono.d', { target: DONO_SECTOR_TARGET, streak: Math.min(f.donoStreak, DONO_STREAK_TARGET), need: DONO_STREAK_TARGET })));
    }
    const trig = this.hudTop.querySelector<HTMLElement>(`[data-pop="${key}"]`);
    if (trig) {
      const rr = this.root.getBoundingClientRect();
      const tr = trig.getBoundingClientRect();
      const w = this.pop.offsetWidth || 260;
      const left = Math.max(8, Math.min(rr.width - w - 8, tr.left - rr.left));
      this.pop.style.left = `${left}px`;
      this.pop.style.top = `${tr.bottom - rr.top + 6}px`;
    }
  }

  private heldCount(): number {
    return MORRO_LADEIRA_TORTA.sectors.filter((s) => this.morro.sectors[s.id]?.owner === PLAYER_FACTION).length;
  }

  private renderTopBar(): void {
    const f = this.morro.factions[PLAYER_FACTION];
    const pendingPerks = Object.values(this.bundle.heroes).some(
      (r) => r.faction === PLAYER_FACTION && (r.perkOffers?.length ?? 0) > 0,
    );
    const atc = this.morro.atencao;
    const held = this.heldCount();
    const topo = this.morro.sectors['topo']?.owner === PLAYER_FACTION;
    const streak = Math.min(f.donoStreak, DONO_STREAK_TARGET);
    this.hudTop.innerHTML = '';
    this.hudTop.append(
      h('div', { class: 'title-chip' }, t('camp.dayTod', { day: this.morro.day, tod: t(`tod.${this.morro.tod}`) })),
      h('div', { class: 'chip camp-res' }, t('camp.res', { cash: f.cash, mp: t('camp.mp', { n: f.manpower }), resp: f.respeito })),
      this.popBtn('atc', `camp-atc ${atc >= 45 ? 'hi' : atc >= 20 ? 'mid' : ''}`, t('camp.atencao.d', { n: atc }),
        h('span', { class: 'k' }, t('camp.atencao')), meter(atc, [20, 45]), h('b', {}, String(atc))),
      this.popBtn('dono', `camp-dono ${held >= DONO_SECTOR_TARGET && topo ? 'near' : ''}`,
        t('camp.dono.d', { target: DONO_SECTOR_TARGET, streak, need: DONO_STREAK_TARGET }),
        h('span', { class: 'k' }, t('camp.dono', { n: held, target: DONO_SECTOR_TARGET })),
        h('span', { class: `topo ${topo ? 'on' : ''}` }, topo ? `★ ${t('camp.topo')}` : t('camp.topo')),
        h('span', { class: 'dots' }, ...Array.from({ length: DONO_STREAK_TARGET }, (_, i) => h('i', { class: i < streak ? 'on' : '' })))),
      this.popBtn('legend', 'camp-leg', t('camp.legend'), '?'),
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
            syncSquadHeroes(this.morro, livingHeroes(next));
            this.syncAll();
            void this.autosave();
          },
          PLAYER_FACTION,
          this.morro.turn,
          {
            retire: (roster, heroId) => {
              const sq = this.morro.squads.find((x) => x.heroes.some((hh) => hh.id === heroId));
              const where = sq ? sectorDefById(MORRO_LADEIRA_TORTA, sq.sectorId).name : '';
              const r = roster[heroId];
              if (r && (r.status === 'active' || r.status === 'wounded')) (this.bundle.radioDue ??= []).push({ cue: 'retire', side: 'us', p: { name: r.def.vulgo, g: r.def.gender } });
              return retireHero(roster, heroId, this.morro.turn, where);
            },
          },
        ),
      }, pendingPerks ? `${t('camp.btn.heroes')} ★` : t('camp.btn.heroes')),
      h('button', { class: 'cam-toggle', onclick: () => this.showChronicle() }, t('camp.btn.chronicle')),
      h('button', { class: 'iconbtn', onclick: () => this.app.menu(), 'aria-label': 'menu' }, '✕'),
    );
    this.root.style.setProperty('--camp-top-h', `${this.hudTop.offsetHeight}px`);
    this.renderPop();
  }

  private popBtn(key: 'atc' | 'dono' | 'legend', cls: string, title: string, ...kids: (Node | string)[]): HTMLElement {
    return h('button', {
      class: `chip pop-btn ${cls} ${this.popKey === key ? 'open' : ''}`,
      'data-pop': key,
      title,
      'aria-expanded': this.popKey === key ? 'true' : 'false',
      onclick: () => this.togglePop(key),
    }, ...kids);
  }

  private addOrder(o: StrategicOrder): void {
    const check = validateOrder(this.morro, o, this.draftOrders);
    if (!check.ok) return;
    this.draftOrders.push(o);
    audio.ui('order');
    this.syncAll();
  }

  /** C4 · The sector panel: a header that folds it away, a body that scrolls (keeping its place between taps). */
  private renderInspector(): void {
    const prevBody = this.inspector.querySelector<HTMLElement>('.camp-panel-body');
    const keep = prevBody && this.inspector.dataset.sector === this.selectedId ? prevBody.scrollTop : 0;
    this.inspector.innerHTML = '';
    if (!this.selectedId || this.morro.phase !== 'orders') {
      this.inspector.style.display = 'none';
      return;
    }
    this.inspector.style.display = '';
    this.inspector.dataset.sector = this.selectedId;
    this.inspector.classList.toggle('collapsed', !this.panelOpen);
    const body = h('div', { class: 'camp-panel-body' });
    body.addEventListener('scroll', () => this.panelFade(body), { passive: true });
    this.fillInspector(body);
    body.scrollTop = keep;
    this.panelFade(body);
  }

  private panelFade(body: HTMLElement): void {
    this.inspector.classList.toggle('more', this.panelOpen && body.scrollHeight - body.scrollTop - body.clientHeight > 4);
  }

  private fillInspector(body: HTMLElement): void {
    if (!this.selectedId) return;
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
      intel.heatVisible ? null : h('span', {}, `${t('camp.heat')}: ?`),
      h('span', {}, `${t('camp.com')}: ${isOwn ? t(`camp.com.${comunidadeTier(st.comunidade)}`) : t(`camp.intel.${intel.intelLevel}`)}`),
      h('span', {}, `${t('camp.pux')}: ${st.puxadinho}/2`));
    if (baileOn) meta.append(h('span', { style: 'color:#f2a33a' }, `🎵 ${t('camp.baileActive')}`));
    for (const c of convoysHere) {
      meta.append(h('span', { style: 'color:#7ee07a' }, `🚐 ${t('camp.convoyHere', { dest: sectorDefById(MORRO_LADEIRA_TORTA, c.destinationId).name })}`));
    }
    const head = h('div', { class: 'camp-panel-head' },
      h('div', { class: 'ph-text' },
        h('h3', {}, def.name),
        h('div', { class: 'desc' }, `${ownerText} · ${t(`camp.kind.${def.kind}`)}`)),
      h('button', {
        class: 'panel-tog',
        'aria-label': this.panelOpen ? t('camp.panel.hide') : t('camp.panel.show'),
        'aria-expanded': this.panelOpen ? 'true' : 'false',
        onclick: () => {
          this.panelOpen = !this.panelOpen;
          this.renderInspector();
        },
      }, this.panelOpen ? '▴' : '▾'));
    // Calor against the two lines that matter: 60 brings the Operação, 90 the Ocupação.
    const heatRow = intel.heatVisible
      ? h('div', { class: `heat-row ${st.heat >= 90 ? 'occ' : st.heat >= 60 ? 'op' : ''}`, title: t('camp.heatBar.d', { n: st.heat }) },
          h('span', { class: 'k' }, t('camp.heat')),
          meter(st.heat, [60, 90]),
          h('b', {}, String(st.heat)))
      : null;
    this.inspector.append(head, body);
    body.append(meta);
    if (heatRow) body.append(heatRow, h('div', { class: 'heat-cap' }, t('camp.heatBar.ticks')));

    if (isOwn && !occ) {
      body.append(
        h('div', { class: 'lbl' }, `${t('camp.squadsHere')} (${sqList.length})`),
        h('div', { class: 'camp-sqlist' },
          ...(sqList.length
            ? sqList.map((sq) => h('span', { class: `badge ${sq.kit}` }, `${t(`kit.${sq.kit}`)}${sq.heroes[0] ? ` · ${sq.heroes[0].vulgo}` : ''}`))
            : [h('span', { class: 'desc' }, t('camp.none'))])),
      );

      // Plano de Defesa (C2): drawn on this block as it stands, used whenever it's hit from below.
      const key = mapDefKey(sectorMapDef(this.morro, def.id, 'downhill', MORRO_LADEIRA_TORTA, (id) => getMap(id)));
      const custom = !!st.customPlan && st.customPlanKey === key;
      const planRow = h('div', { class: 'camp-grid' },
        h('button', {
          disabled: sqList.length === 0,
          onclick: () => this.editDefensePlan(def.id),
        }, `🛡 ${t('camp.defPlan')}`));
      if (st.customPlan) {
        planRow.append(h('button', {
          onclick: () => {
            st.customPlan = undefined;
            st.customPlanKey = undefined;
            this.syncAll();
            void this.autosave();
          },
        }, t('camp.defPlan.reset')));
      }
      body.append(
        h('div', { class: 'lbl' }, custom
          ? h('span', { class: 'plan-badge' }, `✎ ${t('camp.defPlan.custom')}`)
          : t('camp.defPlan.template', { name: t(`tpl.${st.defenseTemplate}`) })),
        planRow);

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
      body.append(h('div', { class: 'lbl' }, t('camp.actionsLbl')), econ);

      // Recruit
      const rec = h('div', { class: 'camp-grid' });
      for (const kit of RECRUIT_KITS) {
        const ro: StrategicOrder = { type: 'recruit', faction: PLAYER_FACTION, sectorId: def.id, kit };
        rec.append(h('button', {
          disabled: !validateOrder(this.morro, ro, this.draftOrders).ok,
          onclick: () => this.addOrder(ro),
        }, `+ ${t(`kit.${kit}`)} (R$${COSTS.recruitCash[kit]})`));
      }
      body.append(h('div', { class: 'lbl' }, t('camp.recruitLbl')), rec);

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
        if (mv.children.length > 0) body.append(h('div', { class: 'lbl' }, t('camp.moveLbl')), mv);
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
        body.append(h('div', { class: 'lbl' }, t('camp.operacaoLbl')), posWrap);
      }
    } else if (!occ) {
      // Hostile or neutral sector -> show Baque / Convoy Ambush / Denúncia options!
      const approaches = linksOfSector(MORRO_LADEIRA_TORTA, def.id)
        .map((l) => ({ link: l, from: linkOtherEnd(l, def.id)! }))
        .filter(({ from }) => this.morro.sectors[from]?.owner === PLAYER_FACTION);
      const rivalConvoy = convoysHere.find((c) => c.faction !== PLAYER_FACTION);

      if (baileOn) {
        body.append(h('div', { class: 'note', style: 'color:#ff9c92' }, `⚠ ${t('camp.baileWarn')}`));
      }

      if (approaches.length === 0) {
        body.append(h('div', { class: 'note' }, t('camp.noRoute')));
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
        body.append(h('div', { class: 'lbl' }, t('camp.baqueLbl')), list);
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
        body.append(h('div', { class: 'lbl' }, t('camp.covertLbl')), denBox);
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
            audio.ui('cancel');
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
    audio.ui('turnClose');
    if (this.hint) {
      markHint(HINT_CAMP);
      this.hint.remove();
      this.hint = null;
    }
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
        h('div', { class: 'modal sticky' },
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
      const brief = buildConfrontoBrief(this.morro, next.id, MORRO_LADEIRA_TORTA, (id) => getMap(id));
      const morale = confrontoMorale(this.morro, brief, this.bundle.arsenal, WEAPON_MODELS);
      const us = isPlayerAtk ? morale.atk : morale.def;
      const them = isPlayerAtk ? morale.def : morale.atk;
      const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
      const why = [
        us.arsenal ? t('camp.morale.arsenal', { n: signed(us.arsenal) }) : '',
        us.mural ? t('camp.morale.mural', { n: signed(us.mural) }) : '',
      ].filter(Boolean).join(' · ');
      const moraleLine = us.total || them.total
        ? h('span', { class: 'cf-morale' }, `${t('camp.morale', { us: signed(us.total), them: signed(them.total) })}${why ? ` (${why})` : ''}`)
        : null;
      this.bannerHost.append(
        h('div', { class: 'camp-confronto' },
          h('div', { class: 'cf-head' },
            h('b', {}, next.convoyId ? `🚐 ${t('camp.confronto.ambushTitle')}: ${secName}` : `⚔ ${t('camp.confronto.title')}: ${secName}`),
            h('span', {}, `${t(`faction.${next.attacker}`)} → ${next.defender ? t(`faction.${next.defender}`) : t('camp.neutral')} · ${t(`camp.link.${next.linkKind}`)}${next.attackEdge === 'uphill' ? ` · ${t('camp.uphill')}` : ''}`),
            moraleLine),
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
    const setup = confrontoSetup(this.bundle, brief);
    if (!playLive) {
      const grid = buildGrid(brief.mapDef);
      const b = new Battle({
        grid,
        kits: KITS,
        atk: setup.atk(grid),
        def: setup.def(grid),
        seed: brief.seed,
        tod: brief.tod,
        moraleBonus: { atk: setup.morale.atk.total, def: setup.morale.def.total },
      });
      const result = b.runToEnd();
      this.finalizeConfronto(brief, b, result, setup);
      return;
    }

    // Play smooth 3D dive into the sector, then swap Stage seamlessly into the tactical battle!
    this.diving = true;
    this.bannerHost.innerHTML = '';
    audio.ui('dive');
    this.view.diveTo(conf.sectorId, this.app.stage.camera, this.app.stage.controls.target, () => {
      this.diving = false;
      this.enterLiveBattle(brief, setup);
    });
  }

  private enterLiveBattle(brief: ConfrontoBrief, setup: ConfrontoSetup): void {
    const playerSide = brief.confronto.attacker === PLAYER_FACTION ? 'atk' : 'def';
    const back = () => this.app.resumeCampaign(this.bundle);
    this.app.playCampaignBattle({
      brief,
      playerSide,
      atk: setup.atk,
      def: setup.def,
      moraleBonus: { atk: setup.morale.atk.total, def: setup.morale.def.total },
      scene: {
        muralVulgos: [...(this.bundle.morro.sectors[brief.confronto.sectorId]?.muralVulgos ?? [])],
        convoyAmbush: !!brief.confronto.convoyId,
      },
      onStart: () => {
        this.bundle.liveConfronto = brief.confronto.id;
        void this.autosave();
      },
      onCancel: back,
      finalize: (result, battle, quit) => ({ ...this.finalizeConfronto(brief, battle, result, setup), quit, onBack: back }),
    });
  }

  /**
   * Take a finished Confronto into the morro: heroes (XP, wounds, deaths, vulgos), the Arsenal, who walked away,
   * the sector, the heroes' squads, autosave. Returns what the result card should say about it.
   */
  private finalizeConfronto(
    brief: ConfrontoBrief, battle: Battle, result: BattleResult, setup: ConfrontoSetup,
  ): Omit<CampaignResultInfo, 'onBack'> {
    const conf = brief.confronto;
    const sectorName = sectorDefById(MORRO_LADEIRA_TORTA, conf.sectorId).name;
    const turnBefore = this.morro.turn;
    const before = this.bundle.heroes;
    const heroRng = new Rng(brief.seed ^ (turnBefore * 0x517cc1b7));
    this.bundle.heroes = applyBattleToHeroes(before, result, battle, sectorName, turnBefore, heroRng);
    const weapons = applyBattleToArsenal({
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
    // C6 · A rifle that earned a name gets talked about on the morro radio, whoever's side it's on.
    for (const w of weapons) {
      if (w.kind !== 'legendary' || !w.nickname) continue;
      (this.bundle.radioDue ??= []).push({ cue: 'lendaria', side: w.toFaction === PLAYER_FACTION ? 'us' : 'them', p: { nick: w.nickname } });
    }
    applyConfrontoResult(this.morro, {
      confrontoId: conf.id,
      result,
      survivingAtkIds: survivingSquadIds(battle, result, 'atk', setup.maps.atk, conf.atkSquadIds),
      survivingDefIds: survivingSquadIds(battle, result, 'def', setup.maps.def, [...conf.defSquadIds, ...conf.reserveDefSquadIds]),
    });
    syncSquadHeroes(this.morro, livingHeroes(this.bundle.heroes));
    if (this.morro.phase === 'orders') {
      this.bundle.heroes = healHeroes(this.bundle.heroes, this.morro.turn);
    }
    if (this.bundle.liveConfronto === conf.id) this.bundle.liveConfronto = undefined;
    void this.autosave();
    if (this.root.isConnected) this.syncAll();

    const levelUps: Record<string, number> = {};
    const newVulgos: Record<string, string> = {};
    for (const hr of result.heroes) {
      const a = before[hr.heroId];
      const b = this.bundle.heroes[hr.heroId];
      if (!a || !b) continue;
      if (levelOf(b.xp) > levelOf(a.xp)) levelUps[hr.heroId] = levelOf(b.xp);
      if (b.earnedVulgos.length > a.earnedVulgos.length) newVulgos[hr.heroId] = b.earnedVulgos[b.earnedVulgos.length - 1];
    }
    const owner = this.morro.sectors[conf.sectorId].owner;
    return {
      sectorName,
      playerFaction: PLAYER_FACTION,
      owner,
      captured: result.winner === 'atk' && !conf.convoyId,
      levelUps,
      newVulgos,
      weapons,
    };
  }

  /** C2 · Draw this sector's Plano de Defesa on its diorama, with the squads standing in it now. */
  private editDefensePlan(sectorId: string): void {
    const mapDef = sectorMapDef(this.morro, sectorId, 'downhill', MORRO_LADEIRA_TORTA, (id) => getMap(id));
    const key = mapDefKey(mapDef);
    const st = this.morro.sectors[sectorId];
    const turn = this.morro.turn;
    const squads = squadsInSector(this.morro, sectorId, PLAYER_FACTION);
    const back = () => this.app.resumeCampaign(this.bundle);
    this.app.editCampaignDefense({
      mapDef,
      tod: this.morro.tod,
      plan: (grid) => {
        const base = st.customPlan && st.customPlanKey === key ? st.customPlan : defensePlan(grid, st.defenseTemplate);
        return planFromSquads(base, squads, [], (hd) => {
          const r = this.bundle.heroes[hd.id];
          return r && (r.status === 'active' || r.status === 'wounded') ? heroForBattle(r, turn) : null;
        }).plan;
      },
      onSave: (plan) => {
        // Heroes are resolved again on the night of the fight; the plan keeps only the ground.
        st.customPlan = { ...plan, squads: plan.squads.map((sq) => ({ ...sq, heroes: [] })) };
        st.customPlanKey = key;
        void this.autosave();
        back();
      },
      onCancel: back,
    });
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
    window.removeEventListener('pointerdown', this.onDocDown, true);
    this.stingers.destroy();
    this.ticker.destroy();
    this.view.dive.cancel();
    this.app.stage.setStrategic(null);
    this.view.dispose();
    this.app.onTap = null;
    this.root.remove();
  }
}
