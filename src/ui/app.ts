import * as THREE from 'three';
import { Battle, type BattleResult } from '../sim/battle';
import { buildGrid, type Grid, type MapDef } from '../sim/grid';
import type { Plan, Side, TimeOfDay } from '../sim/types';
import { isTimeOfDay, TIME_OF_DAY_ORDER } from '../sim/types';
import type { ConfrontoBrief } from '../sim/strategic/index';
import { KITS } from '../content/kits';
import { getMap, MAP_ORDER, type MapId } from '../content/maps/index';
import { aiAttackPlan, ATK_TEMPLATES, ATTACK_ROSTER, defensePlan, DEF_TEMPLATES } from '../content/plans';
import { Stage, type Quality } from '../render/stage';
import { presetFor } from '../render/timeOfDay';
import { audio } from '../audio';
import { getLang, setLang, t } from '../i18n';
import { h, vibrate } from './dom';
import { DeployScreen, type DeploySquad } from './deploy';
import { BattleScreen } from './battle';
import { showResult, type CampaignResultInfo } from './result';
import { lookoutNodes, markTutorialDone, TUTORIAL, TutorialBattle, TutorialDeploy, tutorialDone, tutorialSquads } from './tutorial';
import {
  AUTOSAVE_SLOT,
  CampaignScreen,
  createNewCampaignBundle,
  loadSavedCampaignBundle,
  type CampaignBundle,
} from './campaign';
import { copyCampaignSave, deleteCampaignSave, listCampaignSaves, type SaveSummary } from './storage';

/** C2 · One campaign Confronto played live: the plans, what's at stake, and how the morro takes the result. */
export interface CampaignFight {
  brief: ConfrontoBrief;
  playerSide: Side;
  atk(grid: Grid): Plan;
  def(grid: Grid): Plan;
  moraleBonus?: Partial<Record<Side, number>>;
  /** C3 · What the campaign left on this block: murals for the fallen, the ambushed kombi. Cosmetic only. */
  scene?: { muralVulgos?: string[]; convoyAmbush?: boolean };
  /** The fight is on (after deploy): from here a reload or ✕ can't erase it. */
  onStart(): void;
  /** Backed out of the deploy screen, before a shot was fired. */
  onCancel(): void;
  /** Apply the fight to the morro (deaths, Arsenal, sector, autosave) before the result card shows. */
  finalize(result: BattleResult, battle: Battle, quit: boolean): CampaignResultInfo;
}

/** Manual save slots, besides the autosave that always holds the game in progress. */
export const SAVE_SLOTS = ['slot-1', 'slot-2', 'slot-3'] as const;

interface Settings {
  quality: Quality;
  flashes: boolean;
}

function loadSettings(): Settings {
  const mobile = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  const s: Settings = { quality: mobile ? 'low' : 'high', flashes: false };
  try {
    const raw = localStorage.getItem('vulgo.settings');
    if (raw) Object.assign(s, JSON.parse(raw));
  } catch {
    /* ignore */
  }
  const q = new URLSearchParams(location.search).get('q');
  if (q === 'low' || q === 'high') s.quality = q;
  return s;
}

function loadMapId(): MapId {
  const fromUrl = new URLSearchParams(location.search).get('map');
  if (fromUrl) return getMap(fromUrl).id as MapId;
  try {
    const saved = localStorage.getItem('vulgo.map');
    if (saved) return getMap(saved).id as MapId;
  } catch {
    /* ignore */
  }
  return 'uma-laje';
}

function loadTod(): TimeOfDay {
  const fromUrl = new URLSearchParams(location.search).get('tod');
  if (isTimeOfDay(fromUrl)) return fromUrl;
  try {
    const saved = localStorage.getItem('vulgo.tod');
    if (isTimeOfDay(saved)) return saved;
  } catch {
    /* ignore */
  }
  return 'noite';
}

const rand = () => Math.floor(Math.random() * 1e9);
const pickOne = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];

export class App {
  mapId: MapId;
  tod: TimeOfDay;
  grid: Grid;
  stage: Stage;
  readonly ui: HTMLElement;
  settings: Settings;
  onTap: ((x: number, y: number) => void) | null = null;
  private current: { destroy(): void; onKey?(e: KeyboardEvent): boolean } | null = null;

  constructor(stageEl: HTMLElement, ui: HTMLElement) {
    this.ui = ui;
    this.settings = loadSettings();
    setLang(getLang());
    this.mapId = loadMapId();
    this.tod = loadTod();
    this.grid = buildGrid(getMap(this.mapId));
    this.stage = new Stage(stageEl, this.grid, this.settings.quality);
    let lostBanner: HTMLElement | null = null;
    this.stage.onContextChange = (lost) => {
      if (lost) {
        if (!lostBanner) {
          lostBanner = h('div', { class: 'gl-lost' },
            h('span', {}, t('gl.lost')),
            h('button', { class: 'btn small-btn', onclick: () => location.reload() }, t('gl.reload')));
          document.body.append(lostBanner);
        }
      } else {
        lostBanner?.remove();
        lostBanner = null;
      }
    };
    this.stage.fx.intensity = this.settings.flashes ? 0.35 : 1;
    this.stage.applyPreset(presetFor(this.tod));
    this.stage.world.setView({ tod: this.tod });
    this.listenTaps(stageEl);
    window.addEventListener('keydown', (e) => this.onKey(e));
    // C5 · the menu and the morro have sound too: the context is created on the first tap or key, never before.
    audio.installUnlock();
    if (new URLSearchParams(location.search).get('mode') === 'campaign') {
      void this.startCampaign(false);
    } else {
      this.menu();
    }
  }

  /**
   * C4 · Keyboard: Escape closes the topmost dismissable window — a modal, the Memorial or the Resenha — by its ✕,
   * or a tap on its backdrop; a `.sticky` modal stays. Everything else goes to the screen. Typing is left alone.
   */
  private onKey(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tgt = e.target as HTMLElement | null;
    const typing = !!tgt && ((tgt.tagName === 'INPUT' && !/^(range|checkbox|radio|button)$/.test((tgt as HTMLInputElement).type))
      || tgt.tagName === 'TEXTAREA' || tgt.tagName === 'SELECT' || tgt.isContentEditable);
    if (typing) return;
    if (e.key === 'Escape') {
      const modals = this.ui.querySelectorAll<HTMLElement>('.modal:not(.sticky), .memorial, .resenha');
      const top = modals[modals.length - 1];
      if (top) {
        const x = top.querySelector<HTMLElement>('.modal-head .iconbtn, .head .iconbtn');
        if (x) x.click();
        else top.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        e.preventDefault();
        return;
      }
    }
    if (this.current?.onKey?.(e)) e.preventDefault();
  }

  /** Switch playable block without creating a second live WebGL context. */
  setMap(id: MapId): void {
    const next = getMap(id).id as MapId;
    if (next === this.mapId) return;
    this.mapId = next;
    try { localStorage.setItem('vulgo.map', next); } catch { /* ignore */ }
    this.clear();
    this.rebuildStage(getMap(next), this.tod);
    this.menu();
  }

  private rebuildStage(mapDef: MapDef, tod: TimeOfDay): void {
    this.grid = buildGrid(mapDef);
    this.stage.setGrid(this.grid);
    this.stage.fx.intensity = this.settings.flashes ? 0.35 : 1;
    this.stage.applyPreset(presetFor(tod));
    this.stage.world.setView({ tod });
  }

  /** Switch time of day immediately (lighting, sky, fog, lamps, windows, decor, next battle). */
  setTod(tod: TimeOfDay): void {
    if (tod === this.tod) return;
    this.tod = tod;
    try { localStorage.setItem('vulgo.tod', tod); } catch { /* ignore */ }
    this.stage.applyPreset(presetFor(tod));
    this.stage.world.setView({ tod });
  }

  private listenTaps(el: HTMLElement): void {
    let down: { x: number; y: number; t: number; id: number } | null = null;
    el.addEventListener('pointerdown', (e) => {
      down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
    });
    el.addEventListener('pointerup', (e) => {
      if (!down || down.id !== e.pointerId) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      const dt = performance.now() - down.t;
      down = null;
      if (moved < 10 && dt < 450) this.onTap?.(e.clientX, e.clientY);
    });
  }

  private clear(): void {
    this.current?.destroy();
    this.current = null;
    this.onTap = null;
    this.ui.innerHTML = '';
    this.stage.setStrategic(null);
    this.stage.setSlice(null);
    this.stage.clearFan();
    this.stage.fx.clear();
  }

  private camera(preset: 'menu' | 'atk' | 'def'): void {
    const c = this.stage.controls;
    c.autoRotate = preset === 'menu';
    c.autoRotateSpeed = 0.35;
    const scale = Math.max(1, Math.max(this.grid.w, this.grid.h) / 18);
    const maxL = this.stage.world.maxLevel;
    const tgt = preset === 'def'
      ? new THREE.Vector3(0.5, Math.max(3.6, maxL * 0.48), -4.2 * scale)
      : preset === 'atk'
        ? new THREE.Vector3(0.5, Math.max(1.8, maxL * 0.28), 2.1 * scale)
        : new THREE.Vector3(0, Math.max(2.2, maxL * 0.32), -1);
    const pos = preset === 'def'
      ? new THREE.Vector3(4.5 * scale, Math.max(11, maxL + 4.4), 6.0 * scale)
      : preset === 'atk'
        ? new THREE.Vector3(4 * scale, Math.max(9.8, maxL + 3.8), 13.4 * scale)
        : new THREE.Vector3(10 * scale, Math.max(12, maxL + 5.0), 20 * scale);
    // Keep the camera and its sightline safely above any tall Puxadinho / VOID mass on procedural blocks.
    for (let i = 0; i <= 4; i++) {
      const u = i * 0.16; // camera to 64% toward target
      const sx = pos.x + (tgt.x - pos.x) * u;
      const sz = pos.z + (tgt.z - pos.z) * u;
      const sy = pos.y + (tgt.y - pos.y) * u;
      const hHere = this.stage.world.heightAt(sx, sz);
      const minClear = i === 0 ? 3.4 : 1.4;
      if (hHere > sy - minClear) {
        pos.y += (hHere + minClear - sy) / Math.max(0.36, 1 - u);
      }
    }
    const prevDamp = c.enableDamping;
    c.enableDamping = false;
    c.target.copy(tgt);
    this.stage.camera.position.copy(pos);
    c.update();
    c.enableDamping = prevDamp;
    this.stage.camera.updateMatrixWorld();
  }

  /** The Tier Slicer: peel floors away to see and place in the becos (§11). */
  slicer(): HTMLElement {
    const max = Math.ceil(this.stage.world.maxLevel);
    const valEl = h('span', { class: 'sl-val' }, t('slicer.all'));
    const input = h('input', { type: 'range', min: '0', max: String(max), step: '1', value: String(max), 'aria-label': t('slicer') }) as HTMLInputElement;
    input.addEventListener('input', () => {
      const v = Number(input.value);
      const all = v >= max;
      valEl.textContent = all ? t('slicer.all') : t('slicer.lvl', { n: v });
      this.stage.setSlice(all ? null : v + 0.5);
    });
    return h('div', { class: 'slicer', title: t('slicer.d') }, valEl, input, h('span', {}, t('slicer')));
  }

  // ------------------------------------------------------------------ menu, guide & settings

  menu(): void {
    this.clear();
    if (this.grid.def.id !== this.mapId) {
      this.rebuildStage(getMap(this.mapId), this.tod);
    } else {
      this.stage.applyPreset(presetFor(this.tod));
    }
    this.camera('menu');
    audio.setMood({ scene: 'menu', tod: this.tod });
    this.stage.world.setBarricades([]);
    this.stage.world.setView({ phase: 'deploy', tod: this.tod, battle: null, owner: 'def', muralVulgos: [], convoyAmbush: false });
    this.previewMenuBattle();
    const mapPick = h('div', { class: 'map-pick', role: 'group', 'aria-label': t('menu.map') },
      ...MAP_ORDER.map((id) => h('button', {
        class: id === this.mapId ? 'on' : '',
        onclick: () => this.setMap(id),
      }, t(`map.${id}`))));
    const todDesc = h('div', { class: 'tod-desc' }, t(`tod.${this.tod}.d`));
    const todBtns = TIME_OF_DAY_ORDER.map((tod) => {
      const btn = h('button', {
        class: tod === this.tod ? 'on' : '',
        'data-tod': tod,
        onclick: () => {
          this.setTod(tod);
          audio.setMood({ scene: 'menu', tod });
          for (const b of todBtns) b.classList.toggle('on', b.dataset.tod === tod);
          todDesc.textContent = t(`tod.${tod}.d`);
        },
      }, t(`tod.${tod}`));
      return btn;
    });
    const todPick = h('div', { class: 'tod-pick', role: 'group', 'aria-label': t('menu.tod') }, ...todBtns);
    const campBtn = h('button', { class: 'big camp', onclick: () => { void this.startCampaign(false); } },
      h('b', {}, t('menu.campaign')), h('span', {}, t('menu.campaign.sub')));
    const campRow = h('div', { class: 'camp-row', style: 'display:none' });
    void this.upgradeCampaignButton(campBtn, campRow);
    // T1 · First launch: Tio Nando offers the Primeiro Baque until it's played or waved off (then it lives in the guide).
    const tut = tutorialDone() ? null : h('div', { class: 'tut-strip' },
      h('button', { class: 'tut-go', onclick: () => this.tutorial() },
        h('b', {}, `▶ ${t('tut.menu')}`), h('span', {}, t('tut.menu.sub'))),
      h('button', {
        class: 'tut-x', title: t('tut.menu.skip'), 'aria-label': t('tut.menu.skip'),
        onclick: () => { markTutorialDone(); tut?.remove(); },
      }, '✕'));
    const el = h('div', { class: 'menu' },
      h('div', { class: 'brand' },
        h('div', { class: 'greet' }, t('menu.greeting')),
        h('h1', {}, 'VULGO'),
        h('div', { class: 'tagline' }, t('menu.tagline')),
        h('div', { class: 'setup-box' },
          h('div', { class: 'sec-eyebrow' }, t('menu.previewLbl')),
          mapPick,
          h('div', { class: 'map-desc' }, t(`map.${this.mapId}.d`)),
          todPick,
          todDesc)),
      h('div', { class: 'actions' },
        tut,
        h('div', { class: 'sec-eyebrow camp-eye' }, t('menu.sec.campaign')),
        campBtn,
        campRow,
        h('div', { class: 'sec-eyebrow skir-eye' }, t('menu.sec.skirmish')),
        h('button', { class: 'big', onclick: () => this.attack() }, h('b', {}, t('menu.attack')), h('span', {}, t('menu.attack.sub'))),
        h('button', { class: 'big def', onclick: () => this.defend() }, h('b', {}, t('menu.defend')), h('span', {}, t('menu.defend.sub'))),
        h('div', { class: 'util-row' },
          h('button', { class: 'small', onclick: () => this.guideModal() }, `? ${t('menu.guide')}`),
          h('button', { class: 'small', onclick: () => this.settingsModal() }, `⚙ ${t('menu.settings')}`))),
      h('div', { class: 'footer' }, `${t('menu.footer')} · ${t('menu.place', { place: t(`map.${this.mapId}`) })}`),
      h('div', { class: 'rotate-hint' }, t('menu.rotate')),
    );
    this.ui.append(el);
  }

  /** Concise 4-tab visual guide explaining the campaign map, kits, live battle tools, and Arsenal/Heroes. */
  guideModal(): void {
    type Tab = 'morro' | 'kits' | 'battle' | 'gear';
    let tab: Tab = 'morro';
    const modal = h('div', { class: 'modal', onclick: (e: Event) => { if (e.target === modal) modal.remove(); } });
    const render = () => {
      modal.innerHTML = '';
      const tabs = h('div', { class: 'seg', style: 'margin-bottom:10px;flex-wrap:wrap' },
        ...(['morro', 'kits', 'battle', 'gear'] as Tab[]).map((k) =>
          h('button', { class: tab === k ? 'on' : '', onclick: () => { tab = k; render(); } }, t(`guide.tab.${k}`)),
        ));
      const body = h('div', { class: 'guide-grid' });
      if (tab === 'kits') {
        for (const id of ['cria', 'contencao', 'barricadeiro', 'olheiro'] as const) {
          const kit = KITS[id];
          body.append(h('div', { class: 'guide-card' },
            h('div', { class: 'guide-head' },
              h('span', { class: `badge ${id}` }, id === 'cria' ? 'CR' : id === 'contencao' ? 'FZ' : id === 'barricadeiro' ? 'BR' : 'OL'),
              h('b', {}, t(`kit.${id}`)),
              h('small', {}, `×${kit.squadSize}`)),
            h('p', {}, t(`kit.${id}.d`))));
        }
      } else {
        for (const n of [1, 2, 3, 4]) {
          body.append(h('div', { class: 'guide-card' },
            h('b', {}, t(`guide.${tab}.${n}.t`)),
            h('p', {}, t(`guide.${tab}.${n}.b`))));
        }
      }
      modal.append(
        h('div', { class: 'card wide-card' },
          h('div', { class: 'modal-head' },
            h('h2', {}, t('guide.title')),
            h('button', { class: 'iconbtn', onclick: () => modal.remove(), 'aria-label': t('set.close') }, '✕')),
          tabs,
          body,
          h('div', { class: 'guide-foot' },
            h('button', { class: 'btn tut-again', onclick: () => { modal.remove(); this.tutorial(); } }, t('tut.guide')))));
    };
    render();
    this.ui.append(modal);
  }

  /** When a morro is in progress the campaign button becomes CONTINUAR, with New Morro and the save slots beside it. */
  private async upgradeCampaignButton(btn: HTMLElement, row: HTMLElement): Promise<void> {
    let saves: SaveSummary[] = [];
    try {
      saves = await listCampaignSaves();
    } catch {
      return;
    }
    if (!btn.isConnected) return;
    const auto = saves.find((s) => s.slot === AUTOSAVE_SLOT);
    const anySlot = saves.some((s) => (SAVE_SLOTS as readonly string[]).includes(s.slot));
    if (auto) {
      btn.replaceChildren(h('b', {}, t('menu.continue')), h('span', {}, this.saveLine(auto)));
      row.append(h('button', { class: 'small', onclick: () => this.confirm(t('menu.newMorro.ask'), () => { void this.startCampaign(true); }) }, `＋ ${t('menu.newMorro')}`));
    }
    if (auto || anySlot) row.append(h('button', { class: 'small', onclick: () => { void this.savesModal(); } }, `▤ ${t('menu.saves')}`));
    row.style.display = row.childElementCount ? '' : 'none';
  }

  private saveLine(s: SaveSummary): string {
    return t('menu.continue.sub', { day: s.day, tod: t(`tod.${s.tod}`), b: s.bondeSectors, n: s.totalSectors });
  }

  /** A grounded yes/no on top of whatever is showing. */
  private confirm(text: string, yes: () => void): void {
    const modal = h('div', { class: 'modal', onclick: (e: Event) => { if (e.target === modal) modal.remove(); } },
      h('div', { class: 'card' },
        h('p', { style: 'margin:0 0 14px;line-height:1.4' }, text),
        h('div', { class: 'row2' },
          h('button', { class: 'btn ghost', onclick: () => modal.remove() }, t('menu.cancel')),
          h('button', { class: 'btn', onclick: () => { modal.remove(); yes(); } }, t('menu.confirm')))));
    this.ui.append(modal);
  }

  /** The game in progress plus 3 slots to keep it in, load it from or clear. */
  private async savesModal(): Promise<void> {
    const modal = h('div', { class: 'modal', onclick: (e: Event) => { if (e.target === modal) modal.remove(); } });
    const render = async () => {
      let saves: SaveSummary[] = [];
      try {
        saves = await listCampaignSaves();
      } catch {
        /* storage unavailable: show empty slots */
      }
      const by = new Map(saves.map((s) => [s.slot, s]));
      const auto = by.get(AUTOSAVE_SLOT);
      const slotRow = (slot: string, n: number) => {
        const s = by.get(slot);
        const name = t('menu.slot', { n });
        return h('div', { class: 'save-row' },
          h('div', { class: 'save-info' }, h('b', {}, name), h('span', {}, s ? this.saveLine(s) : t('menu.slot.empty'))),
          h('div', { class: 'save-acts' },
            h('button', {
              disabled: !auto,
              onclick: () => {
                const go = async () => { await copyCampaignSave(AUTOSAVE_SLOT, slot); await render(); };
                if (s) this.confirm(t('menu.slot.saveAsk', { slot: name }), () => { void go(); });
                else void go();
              },
            }, t('menu.slot.save')),
            h('button', {
              disabled: !s,
              onclick: () => this.confirm(t('menu.slot.loadAsk', { slot: name }), () => {
                void (async () => {
                  if (await copyCampaignSave(slot, AUTOSAVE_SLOT)) {
                    modal.remove();
                    await this.startCampaign(false);
                  }
                })();
              }),
            }, t('menu.slot.load')),
            h('button', {
              class: 'danger',
              disabled: !s,
              onclick: () => this.confirm(t('menu.slot.deleteAsk', { slot: name }), () => { void deleteCampaignSave(slot).then(render); }),
            }, t('menu.slot.delete'))));
      };
      modal.replaceChildren(
        h('div', { class: 'card wide-card' },
          h('div', { class: 'modal-head' },
            h('h2', {}, t('menu.saves.title')),
            h('button', { class: 'iconbtn', onclick: () => { modal.remove(); this.menu(); }, 'aria-label': t('set.close') }, '✕')),
          h('div', { class: 'save-row current' },
            h('div', { class: 'save-info' }, h('b', {}, t('menu.saves.current')), h('span', {}, auto ? this.saveLine(auto) : t('menu.slot.empty')))),
          ...SAVE_SLOTS.map((slot, i) => slotRow(slot, i + 1))));
    };
    await render();
    this.ui.append(modal);
  }

  /** Behind the menu: a defense standing guard on the morro. */
  private previewMenuBattle(): void {
    const b = new Battle({ grid: this.grid, kits: KITS, atk: { side: 'atk', squads: [] }, def: defensePlan(this.grid, 'defesaElastica'), seed: 3, tod: this.tod, preview: true });
    this.stage.world.setBarricades(b.barricades);
    const unhook = this.stage.onFrame((_dt, time) => this.stage.units.sync(b, 0, null, time));
    this.current = { destroy: unhook };
  }

  private settingsModal(): void {
    const seg = (opts: Array<[string, string]>, cur: string, set: (v: string) => void) => {
      const wrap = h('div', { class: 'seg' });
      for (const [v, label] of opts) {
        wrap.append(h('button', { class: v === cur ? 'on' : '', onclick: () => { set(v); modal.remove(); this.settingsModal(); } }, label));
      }
      return wrap;
    };
    const save = () => {
      try { localStorage.setItem('vulgo.settings', JSON.stringify(this.settings)); } catch { /* ignore */ }
    };
    const volSlider = h('input', {
      type: 'range', min: '0', max: '100', step: '5',
      value: String(Math.round(audio.prefs.volume * 100)),
      'aria-label': t('set.sound'),
    }) as HTMLInputElement;
    volSlider.addEventListener('input', () => {
      const v = Number(volSlider.value) / 100;
      audio.setVolume(v);
      if (v > 0 && audio.prefs.muted) {
        audio.setMuted(false);
        modal.remove();
        this.settingsModal();
      }
    });
    const soundRow = h('div', { class: 'row' },
      h('span', {}, t('set.sound')),
      h('div', { class: 'vol-ctrl' },
        volSlider,
        seg([['0', t('set.on')], ['1', t('set.mute')]], audio.prefs.muted ? '1' : '0', (v) => audio.setMuted(v === '1'))));
    const qualityDirty = this.settings.quality !== this.stage.quality;
    const close = () => { modal.remove(); if (this.ui.querySelector('.menu')) this.menu(); };
    const modal = h('div', { class: 'modal', onclick: (e: Event) => { if (e.target === modal) close(); } },
      h('div', { class: 'card' },
        h('h2', {}, t('set.title')),
        h('div', { class: 'row' }, h('span', {}, t('set.lang')), seg([['pt', 'Português (Carioca)'], ['en', 'English']], getLang(), (v) => setLang(v as 'pt' | 'en'))),
        soundRow,
        h('div', { class: 'row' }, h('span', {}, t('set.quality')), seg([['low', t('set.quality.low')], ['high', t('set.quality.high')]], this.settings.quality, (v) => { this.settings.quality = v as Quality; save(); })),
        h('div', { class: 'row' }, h('span', {}, t('set.flashes')), seg([['1', t('set.on')], ['0', t('set.off')]], this.settings.flashes ? '1' : '0', (v) => {
          this.settings.flashes = v === '1';
          this.stage.fx.intensity = this.settings.flashes ? 0.35 : 1;
          save();
        })),
        h('div', { class: 'note' }, t('set.reload')),
        h('div', { style: 'margin-top:12px;display:flex;gap:8px;justify-content:flex-end' },
          qualityDirty ? h('button', { class: 'btn ghost', style: 'font-size:16px;padding:8px 14px', onclick: () => location.reload() }, t('set.reloadNow')) : null,
          h('button', { class: 'btn', onclick: close }, t('set.close')))));
    this.ui.append(modal);
  }

  // ------------------------------------------------------------------ M1 campaign (Um Morro)

  async startCampaign(forceNew = false): Promise<void> {
    const saved = forceNew ? null : await loadSavedCampaignBundle();
    const bundle = saved ?? createNewCampaignBundle(rand());
    this.resumeCampaign(bundle);
  }

  resumeCampaign(bundle: CampaignBundle): void {
    this.clear();
    this.current = new CampaignScreen(this, bundle);
  }

  /**
   * C2 · A campaign Confronto played live. The morro takes the result in (`finalize`) before the card shows, so
   * Menu, ✕ or a reload can't undo a defeat: ✕ mid-fight hands the radio back and the fight plays out to the end.
   */
  playCampaignBattle(f: CampaignFight): void {
    const { brief, playerSide } = f;
    this.clear();
    this.rebuildStage(brief.mapDef, brief.tod);
    this.stage.world.setView({ muralVulgos: f.scene?.muralVulgos ?? [], convoyAmbush: !!f.scene?.convoyAmbush });
    const atkPlan = f.atk(this.grid);
    const defPlan = f.def(this.grid);
    let done = false;
    const finish = (r: BattleResult, b: Battle, quit: boolean) => {
      if (done) return;
      done = true;
      this.current = null;
      const info = f.finalize(r, b, quit);
      const enemyTpl = playerSide === 'atk' ? brief.defTemplate : 'becos';
      showResult(this, r, b, playerSide, enemyTpl, () => info.onBack(), info);
    };
    const launchFight = (atk: Plan, def: Plan, refacing = 0) => {
      const battle = new Battle({
        grid: this.grid,
        kits: KITS,
        atk,
        def,
        seed: brief.seed,
        tod: brief.tod,
        live: { [playerSide]: true },
        moraleBonus: f.moraleBonus,
      });
      f.onStart();
      this.ui.innerHTML = '';
      audio.setMood({ scene: 'battle', tod: brief.tod });
      this.current = new BattleScreen(this, {
        battle,
        side: playerSide,
        live: true,
        replay: false,
        refacing,
        onEnd: (r, b) => finish(r, b, false),
        onQuit: (b) => {
          // Off the radio: the bonde carries on with the plan, without you.
          b.live[playerSide] = false;
          finish(b.result ?? b.runToEnd(), b, true);
        },
      });
    };

    if (playerSide === 'atk') {
      this.camera('atk');
      const squads: DeploySquad[] = atkPlan.squads.map((s) => ({
        id: s.id,
        kit: s.kit,
        heroes: s.heroes ?? [],
        anchor: -1,
        facing: 0,
        posture: s.posture,
        trigger: s.trigger ? { ...s.trigger } : undefined,
        reserve: false,
      }));
      this.current = new DeployScreen(this, {
        side: 'atk',
        squads,
        enemy: defPlan,
        schedule: atkPlan.schedule,
        timer: 90,
        onDone: (plan) => launchFight(plan, defPlan, 0),
        onCancel: () => { this.current = null; f.onCancel(); },
      });
    } else {
      this.camera('def');
      launchFight(atkPlan, defPlan, 15);
    }
  }

  /** C2 · The campaign's Plano de Defesa editor: the deploy screen on one sector's diorama, nobody attacking. */
  editCampaignDefense(o: {
    mapDef: MapDef;
    tod: TimeOfDay;
    plan(grid: Grid): Plan;
    onSave(plan: Plan): void;
    onCancel(): void;
  }): void {
    this.clear();
    this.rebuildStage(o.mapDef, o.tod);
    this.camera('def');
    const base = o.plan(this.grid);
    const squads: DeploySquad[] = base.squads.map((s) => ({
      id: s.id, kit: s.kit, heroes: s.heroes ?? [], anchor: s.reserve ? -1 : s.anchor, facing: s.facing, posture: s.posture,
      trigger: s.trigger ? { ...s.trigger } : undefined, reserve: !!s.reserve, barricadeCell: s.barricadeCell,
    }));
    this.current = new DeployScreen(this, {
      side: 'def', squads, enemy: { side: 'atk', squads: [] }, schedule: base.schedule,
      onDone: (plan) => { this.current = null; o.onSave(plan); },
      onCancel: () => { this.current = null; o.onCancel(); },
    });
  }

  // ------------------------------------------------------------------ T1 · Primeiro Baque: Tio Nando's guided first fight

  /** The guided attack: Largo da Boca à tarde against Fecha a Entrada. Doesn't touch the menu's map or time. */
  tutorial(): void {
    this.clear();
    const mapDef = getMap(TUTORIAL.map);
    if (this.grid.def.id !== mapDef.id) this.rebuildStage(mapDef, TUTORIAL.tod);
    else {
      this.stage.applyPreset(presetFor(TUTORIAL.tod));
      this.stage.world.setView({ tod: TUTORIAL.tod });
    }
    this.camera('atk');
    // Nudge the view down the hill, so the laje he lights up sits mid-screen, clear of the tray and the Auto row.
    const look = [...lookoutNodes(this.grid)];
    if (look.length) {
      const shift = this.stage.world.coords.node(look[0]).sub(this.stage.controls.target).multiplyScalar(0.5);
      shift.y = 0;
      this.stage.focus(this.stage.controls.target.clone().add(shift));
      this.stage.camera.updateMatrixWorld();
    }
    audio.setMood({ scene: 'menu', tod: TUTORIAL.tod });
    this.stage.world.setBarricades([]);
    this.stage.world.setView({ muralVulgos: [], convoyAmbush: false });
    const enemy = defensePlan(this.grid, TUTORIAL.defense);
    const guide = new TutorialDeploy(this.grid, () => {
      markTutorialDone();
      this.menu();
    });
    this.current = new DeployScreen(this, {
      side: 'atk', squads: tutorialSquads(), enemy, guide,
      onDone: (plan) => this.tutorialFight(plan, enemy),
    });
  }

  private tutorialFight(atk: Plan, def: Plan): void {
    const battle = new Battle({ grid: this.grid, kits: KITS, atk, def, seed: TUTORIAL.seed, tod: TUTORIAL.tod, live: { atk: true } });
    this.ui.innerHTML = '';
    audio.setMood({ scene: 'battle', tod: TUTORIAL.tod });
    this.current = new BattleScreen(this, {
      battle, side: 'atk', live: true, replay: false, guide: new TutorialBattle(),
      onEnd: (r, b) => {
        this.current = null;
        markTutorialDone();
        showResult(this, r, b, 'atk', TUTORIAL.defense, () => this.tutorial(), undefined, {
          text: t(r.winner === 'atk' ? 'tut.end.win' : 'tut.end.loss'),
          cta: t('tut.end.camp', { camp: t('menu.campaign') }),
          go: () => { void this.startCampaign(false); },
        });
      },
    });
  }

  // ------------------------------------------------------------------ attack: you plan, you fight live

  attack(): void {
    this.clear();
    this.camera('atk');
    const tpl = pickOne(DEF_TEMPLATES);
    const enemy = defensePlan(this.grid, tpl);
    const squads: DeploySquad[] = ATTACK_ROSTER.map((r) => ({
      id: r.id, kit: r.kit, heroes: r.heroes, anchor: -1, facing: 0, posture: r.posture, trigger: r.trigger ? { ...r.trigger } : undefined, reserve: false,
    }));
    this.current = new DeployScreen(this, {
      side: 'atk', squads, enemy, timer: 90,
      onDone: (plan) => this.fight(plan, enemy, 'atk', true, tpl, () => this.attack()),
    });
  }

  // ------------------------------------------------------------------ defense: plan offline, get the push, maybe join live

  defend(): void {
    this.clear();
    this.camera('def');
    const tpl = pickOne(DEF_TEMPLATES);
    const base = defensePlan(this.grid, tpl);
    const squads: DeploySquad[] = base.squads.map((s) => ({
      id: s.id, kit: s.kit, heroes: s.heroes ?? [], anchor: s.reserve ? -1 : s.anchor, facing: s.facing, posture: s.posture,
      trigger: s.trigger ? { ...s.trigger } : undefined, reserve: !!s.reserve, barricadeCell: s.barricadeCell,
    }));
    this.current = new DeployScreen(this, {
      side: 'def', squads, enemy: { side: 'atk', squads: [] }, schedule: base.schedule,
      onDone: (plan) => this.night(plan),
    });
  }

  private night(defPlan: Plan): void {
    this.clear();
    this.camera('def');
    const atkTpl = pickOne(ATK_TEMPLATES);
    const atk = aiAttackPlan(this.grid, atkTpl);
    const overlay = h('div', { class: 'night' }, h('div', { class: 'clock' }, t('push.time'), h('small', {}, t('push.wait'))));
    this.ui.append(overlay);
    const push = h('div', { class: 'push' },
      h('div', { class: 'app' }, h('i', {}, 'V'), t('push.app')),
      h('h4', {}, `📻 ${t('push.title')}`),
      h('p', {}, t(`push.body.${this.mapId}`)),
      h('div', { class: 'row2' },
        h('button', { onclick: () => go(false) }, t('push.later')),
        h('button', { class: 'primary', onclick: () => go(true) }, t('push.enter'))));
    const timer = setTimeout(() => {
      this.ui.append(push);
      requestAnimationFrame(() => push.classList.add('in'));
      vibrate([60, 80, 60, 80, 200]);
    }, 1800);
    const go = (live: boolean) => {
      clearTimeout(timer);
      overlay.remove();
      push.remove();
      this.fight(atk, defPlan, 'def', live, atkTpl, () => this.defend(), live ? 15 : 0);
    };
    this.current = { destroy: () => clearTimeout(timer) };
  }

  // ------------------------------------------------------------------ the fight

  private fight(atk: Plan, def: Plan, side: Side, live: boolean, enemyTpl: string, again: () => void, refacing = 0): void {
    const battle = new Battle({ grid: this.grid, kits: KITS, atk, def, seed: rand(), tod: this.tod, live: { [side]: live } });
    this.ui.innerHTML = '';
    audio.setMood({ scene: 'battle', tod: this.tod });
    this.current = new BattleScreen(this, {
      battle, side, live, replay: !live, refacing,
      onEnd: (r, b) => {
        this.current = null;
        showResult(this, r, b, side, enemyTpl, again);
      },
    });
  }
}
