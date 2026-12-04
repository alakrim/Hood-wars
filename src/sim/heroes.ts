import type { Battle, BattleResult, SoldierTally } from './battle';
import type { Rng } from './rng';
import type { FactionId } from './strategic/types';
import type { HeroDef, HeroStats, KitId } from './types';
import { earnVulgo } from '../content/vulgos';

/**
 * B3 · Persistent heroes (design bible §9.3, §9.5; PLAN §7 `HeroRoster` contract).
 *
 * Pure and deterministic (sim rules): all chance comes from the `rng` the caller passes, and the input roster is
 * never mutated (every call returns a new one). It reads a finished battle's `BattleResult` + `BattleStats` and
 * writes what it did to the people in it: XP for doing their job (never for kills), ranks, perks, wounds that
 * outlast the turn, vulgos earned the embarrassing way, and the Memorial's epitaphs.
 */

export type HeroRank = 'moleque' | 'cascudo' | 'brabo';
export type HeroStatus = 'active' | 'wounded' | 'dead' | 'captured' | 'retired';
export type WoundId = 'maoBaleada' | 'joelho' | 'estilhaco' | 'cicatriz';

export interface Epitaph {
  turn: number;
  sectorName: string;
  /** i18n key of how it ended (`memorial.cause.*`). */
  causeKey: string;
}

export interface HeroRecord {
  def: HeroDef;
  faction: FactionId;
  xp: number;
  rank: HeroRank;
  perks: string[];
  woundedUntilTurn: number;
  status: HeroStatus;
  battles: number;
  /** Vulgos the morro gave them, in order (`content/vulgos.ts` ids). */
  earnedVulgos: string[];
  epitaph?: Epitaph;
  /** Every wound they've carried (`joelho` and `cicatriz` are for life). */
  wounds?: WoundId[];
  /** Level-ups waiting for the player to pick 1 perk of 2 (`choosePerk`). */
  perkOffers?: Array<[string, string]>;
}

/** Hero id → record. Plain JSON: it goes into `CampaignSave.heroes` as is. */
export type HeroRoster = Record<string, HeroRecord>;

export const XP_PER_LEVEL = 100;
export const MAX_LEVEL = 10;
/** XP one battle can give a hero, at most. */
export const XP_CAP_PER_BATTLE = 45;

export function levelOf(xp: number): number {
  return Math.min(MAX_LEVEL, 1 + Math.floor(Math.max(0, xp) / XP_PER_LEVEL));
}

export function rankOf(level: number): HeroRank {
  return level >= 7 ? 'brabo' : level >= 4 ? 'cascudo' : 'moleque';
}

/** Perks by the kit a hero carried when they levelled up (design bible §9.3 affinities). i18n: `perk.<id>`. */
export const PERKS: Readonly<Record<KitId, readonly string[]>> = {
  contencao: ['tiroDeLaje', 'rajadaCurta', 'paciencia'],
  cria: ['pesLeves', 'sombra', 'catador'],
  barricadeiro: ['costasLargas', 'vozDeComando', 'furoRapido'],
  olheiro: ['ouvido', 'olhoDeGato', 'vozDeComando'],
};

const STAT_KEYS: ReadonlyArray<keyof HeroStats> = ['mira', 'sangueFrio', 'disposicao', 'agilidade', 'malicia'];

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/**
 * The starting roster. Default: the four M0 heroes, Gato and Mira with the bonde, Muralha and Tubarão with the
 * firma. XP starts at their M0 level.
 */
export function createStarterRoster(heroes: Record<string, HeroDef> | HeroDef[] = [], factions: Record<string, FactionId> = {}): HeroRoster {
  const list = Array.isArray(heroes) ? heroes : Object.values(heroes);
  const defaultFaction: Record<string, FactionId> = { gato: 'bonde', mira: 'bonde', muralha: 'firma', tubarao: 'firma' };
  const roster: HeroRoster = {};
  for (const def of list) {
    const level = Math.max(1, Math.min(MAX_LEVEL, def.level));
    roster[def.id] = {
      def: clone(def),
      faction: factions[def.id] ?? defaultFaction[def.id] ?? 'bonde',
      xp: (level - 1) * XP_PER_LEVEL,
      rank: rankOf(level),
      perks: [],
      woundedUntilTurn: -1,
      status: 'active',
      battles: 0,
      earnedVulgos: [],
      wounds: [],
    };
  }
  return roster;
}

/** Wounded heroes whose time is up are back on their feet. */
export function healHeroes(roster: HeroRoster, turn: number): HeroRoster {
  const out = clone(roster);
  for (const r of Object.values(out)) if (r.status === 'wounded' && r.woundedUntilTurn <= turn) r.status = 'active';
  return out;
}

/** Who can be put in a squad this turn. */
export function availableHeroes(roster: HeroRoster, faction: FactionId, turn: number): HeroRecord[] {
  return Object.values(roster)
    .filter((r) => r.faction === faction && (r.status === 'active' || (r.status === 'wounded' && r.woundedUntilTurn <= turn)))
    .sort((a, b) => (a.def.id < b.def.id ? -1 : 1));
}

/** The HeroDef to put in a battle this turn: level from XP, earned perks, and a shot hand still costs 2 Mira while it heals. */
export function heroForBattle(r: HeroRecord, turn: number): HeroDef {
  const def = clone(r.def);
  def.level = levelOf(r.xp);
  if (r.perks.length > 0) def.perks = [...r.perks];
  if (r.wounds?.includes('maoBaleada') && r.woundedUntilTurn > turn - 3) def.stats.mira = Math.max(1, def.stats.mira - 2);
  return def;
}

/**
 * XP for one battle, from what the hero did: their job, holding their nerve, getting people out, winning and
 * walking away. Kills are deliberately not an input (design bible §9.3).
 */
export function battleXp(st: SoldierTally, kit: KitId, won: boolean, fate: string): number {
  let xp = 10; // they showed up
  if (won) xp += 10;
  if (fate === 'ok') xp += 6;
  switch (kit) {
    case 'contencao': xp += Math.min(10, st.hits); break;                              // fire that landed
    case 'barricadeiro': xp += Math.min(12, Math.floor(st.plateHits * 0.8)); break;    // fire soaked on the placa
    case 'cria': xp += Math.min(8, Math.floor((st.ladders + st.jumps) * 1.5)) + Math.min(6, Math.floor(st.cells / 10)); break;
    case 'olheiro': xp += 8; break;                                                     // eyes on the hill
  }
  xp += st.rescues * 8;
  xp += st.momentos * 4;
  if (!st.routed && st.closeCalls >= 5) xp += 4; // held under fire
  if (st.fled) xp -= 5;
  return Math.max(0, Math.min(XP_CAP_PER_BATTLE, xp));
}

/** The stat a level grows: weighted toward what they did this battle; ties broken by the rng. */
function growthStat(st: SoldierTally, rng: Rng): keyof HeroStats {
  const w: Record<keyof HeroStats, number> = {
    mira: st.hits + st.shots * 0.1,
    sangueFrio: st.plateHits + st.closeCalls * 0.5 + st.pinnedTicks / 60,
    disposicao: st.rescues * 6 + st.momentos * 3,
    agilidade: st.cells / 6 + (st.ladders + st.jumps) * 2,
    malicia: st.firstShotTick >= 0 ? 2 : 0,
  };
  let best: Array<keyof HeroStats> = [];
  let top = -1;
  for (const k of STAT_KEYS) {
    if (w[k] > top + 1e-9) { top = w[k]; best = [k]; } else if (Math.abs(w[k] - top) <= 1e-9) best.push(k);
  }
  return best[rng.int(best.length)];
}

/**
 * Apply a finished battle to the roster (pure: returns a new roster). Only heroes who were in it change.
 * The dead and the taken stay as they are, with an epitaph for the Memorial.
 */
export function applyBattleToHeroes(
  roster: HeroRoster, result: BattleResult, battle: Battle, sectorName: string, turn: number, rng: Rng,
): HeroRoster {
  const out = clone(roster);
  for (const h of result.heroes) {
    const r = out[h.heroId];
    if (!r || r.status === 'dead' || r.status === 'captured' || r.status === 'retired') continue;
    const s = battle.soldiers[h.soldier];
    const st = result.stats[h.soldier];
    if (!s || !st) continue;
    r.battles++;
    r.wounds ??= [];
    const won = h.side === result.winner;

    if (h.fate === 'morto' || h.fate === 'capturado') {
      r.status = h.fate === 'morto' ? 'dead' : 'captured';
      let cause = 'memorial.cause.sangrou';
      if (h.fate === 'capturado') cause = 'memorial.cause.capturado';
      else if (st.routed) cause = 'memorial.cause.ficou';
      else if (battle.g.pontoNodes.includes(s.node)) cause = 'memorial.cause.ponto';
      r.epitaph = { turn, sectorName, causeKey: cause };
      continue;
    }

    // XP, levels, a stat and a perk offer per level
    const before = levelOf(r.xp);
    r.xp += battleXp(st, s.kit.id, won, h.fate);
    const after = levelOf(r.xp);
    for (let L = before; L < after; L++) {
      const k = growthStat(st, rng);
      r.def.stats[k] = Math.min(10, r.def.stats[k] + 1);
      const pool = PERKS[s.kit.id].filter((p) => !r.perks.includes(p));
      if (pool.length >= 2) {
        const a = rng.int(pool.length);
        let b = rng.int(pool.length - 1);
        if (b >= a) b++;
        (r.perkOffers ??= []).push([pool[a], pool[b]]);
      } else if (pool.length === 1) r.perks.push(pool[0]);
    }
    r.def.level = after;
    r.rank = rankOf(after);

    // wounds: dragged out alive, they carry it for a few turns, and some carry it for good
    if (h.fate === 'ferido') {
      const roll = rng.next();
      const w: WoundId = roll < 0.4 ? 'maoBaleada' : roll < 0.6 ? 'joelho' : roll < 0.85 ? 'estilhaco' : 'cicatriz';
      r.wounds.push(w);
      if (w === 'joelho') r.def.stats.agilidade = Math.max(1, r.def.stats.agilidade - 1);
      r.status = 'wounded';
      r.woundedUntilTurn = turn + (w === 'cicatriz' ? 1 : 2 + rng.int(3));
    }

    // a vulgo, if the morro saw something worth one
    const v = earnVulgo(st, { kit: s.kit.id, fate: h.fate, won }, r.earnedVulgos);
    if (v) r.earnedVulgos.push(v);
  }
  return out;
}

/** The player picks 1 of the 2 perks offered at a level-up (the oldest pending offer). */
export function choosePerk(roster: HeroRoster, heroId: string, perkId: string): HeroRoster {
  const out = clone(roster);
  const r = out[heroId];
  const offer = r?.perkOffers?.[0];
  if (!r || !offer || !offer.includes(perkId)) return out;
  r.perks.push(perkId);
  r.perkOffers!.shift();
  return out;
}

/** Who can choose to walk away (C2): the living who have been through enough to choose it, not a fresh moleque. */
export function canRetire(r: HeroRecord): boolean {
  return (r.status === 'active' || r.status === 'wounded') && (r.rank !== 'moleque' || r.battles >= 2);
}

/** Leaving the life (design bible §1.1, §9.9): an ending worth earning. */
export function retireHero(roster: HeroRoster, heroId: string, turn: number, sectorName: string): HeroRoster {
  const out = clone(roster);
  const r = out[heroId];
  if (!r || r.status === 'dead' || r.status === 'captured') return out;
  r.status = 'retired';
  r.epitaph = { turn, sectorName, causeKey: 'memorial.cause.saiu' };
  return out;
}

/** Heroes for the Memorial: the dead, the taken and the ones who got out, oldest story first. */
export function memorialOf(roster: HeroRoster): HeroRecord[] {
  return Object.values(roster)
    .filter((r) => r.status === 'dead' || r.status === 'captured' || r.status === 'retired')
    .sort((a, b) => (a.epitaph?.turn ?? 0) - (b.epitaph?.turn ?? 0) || (a.def.id < b.def.id ? -1 : 1));
}
