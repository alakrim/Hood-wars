/**
 * B4 · Arsenal com História (design bible §5.6).
 * Every rifle-class weapon is a serialized entity with battle history, ownership lineage,
 * legendary nicknames, looting intact across factions, and Madrugada Operação seizures.
 *
 * Pure TypeScript: no DOM, no three.js, no trig, seeded Rng only.
 */

import type { BattleResult, BattleStats } from '../battle';
import { Rng } from '../rng';
import type { KitId } from '../types';
import type { ConfrontoBrief, FactionId, MorroState } from './types';

export type WeaponTransferKind = 'issued' | 'looted' | 'convoy' | 'mercado' | 'seized';

export interface WeaponOwnerEntry {
  faction: FactionId | 'seized';
  turn: number;
  sectorName: string;
  how: WeaponTransferKind;
}

export interface WeaponRecord {
  serial: string;
  modelId: string;
  faction: FactionId | 'seized';
  /** Currently equipped strategic squad id, or null when stored in armory / seized. */
  squadId: string | null;
  sectorId: string | null;
  battles: number;
  shots: number;
  hits: number;
  nickname?: string;
  legendary: boolean;
  owners: WeaponOwnerEntry[];
}

export interface ArsenalState {
  nextSerial: number;
  weapons: Record<string, WeaponRecord>;
}

export interface WeaponEvent {
  kind: 'legendary' | 'looted' | 'seized';
  serial: string;
  nickname?: string;
  fromFaction?: FactionId;
  toFaction?: FactionId | 'seized';
  sectorName: string;
  handCount: number;
}

export interface MarketOffer {
  id: string;
  modelId: string;
  price: number;
}

export interface WeaponCatalogInput {
  models: Readonly<Record<string, { id: string; basePrice: number; legendMorale: number; serialPrefix: string; kits: readonly KitId[] }>>;
  nicknames: readonly string[];
}

const DEFAULT_PREFIX: Record<string, string> = {
  'fuzil-762': 'FZ76',
  'carabina-556': 'CB55',
  'sub-9': 'SB09',
  'luneta-308': 'LN30',
  'ponto-50': 'P50L',
};

const DEFAULT_NICKNAMES: readonly string[] = [
  'O Pregador',
  'Sete Vidas',
  'Menina Rosa',
  'Bico Fino',
  'Dona Encrenca',
  'Corta-Luz',
  'Trovoada',
  'Sem Conversa',
  'Papo Reto',
  'Relíquia',
  'Velha Guarda',
  'Fogo Baixo',
];

function makeSerial(prefix: string, seq: number): string {
  const num = String(seq).padStart(4, '0');
  return `${prefix}-${num}`;
}

export function defaultModelForKit(kit: KitId): string | null {
  if (kit === 'contencao') return 'fuzil-762';
  if (kit === 'barricadeiro') return 'carabina-556';
  if (kit === 'cria') return 'sub-9';
  return null; // Olheiros travel unarmed
}

/** Issue a new serialized weapon into the arsenal and optionally bind it to a squad. */
export function issueWeapon(
  arsenal: ArsenalState,
  opts: {
    modelId: string;
    faction: FactionId;
    sectorId: string | null;
    sectorName: string;
    squadId?: string | null;
    turn: number;
    how?: WeaponTransferKind;
    serialPrefix?: string;
  },
): WeaponRecord {
  const prefix = opts.serialPrefix ?? DEFAULT_PREFIX[opts.modelId] ?? 'VL00';
  const serial = makeSerial(prefix, arsenal.nextSerial++);
  const rec: WeaponRecord = {
    serial,
    modelId: opts.modelId,
    faction: opts.faction,
    squadId: opts.squadId ?? null,
    sectorId: opts.sectorId,
    battles: 0,
    shots: 0,
    hits: 0,
    legendary: false,
    owners: [{ faction: opts.faction, turn: opts.turn, sectorName: opts.sectorName, how: opts.how ?? 'issued' }],
  };
  arsenal.weapons[serial] = rec;
  return rec;
}

/**
 * Create the starting serialized Arsenal for every armed starting squad in `state`,
 * writing each rifle's `weaponSerial` onto its `StrategicSquad`.
 */
export function createStarterArsenal(
  state: MorroState,
  sectorNames: Readonly<Record<string, string>> = {},
): ArsenalState {
  const arsenal: ArsenalState = { nextSerial: 101, weapons: {} };
  for (const sq of state.squads) {
    const modelId = defaultModelForKit(sq.kit);
    if (!modelId) continue;
    const rec = issueWeapon(arsenal, {
      modelId,
      faction: sq.faction,
      sectorId: sq.sectorId,
      sectorName: sectorNames[sq.sectorId] ?? sq.sectorId,
      squadId: sq.id,
      turn: state.turn,
      how: 'issued',
    });
    sq.weaponSerial = rec.serial;
  }
  return arsenal;
}

function pickUnusedNickname(arsenal: ArsenalState, rng: Rng, pool: readonly string[]): string {
  const used = new Set<string>();
  for (const w of Object.values(arsenal.weapons)) {
    if (w.nickname) used.add(w.nickname);
  }
  const free = pool.filter((n) => !used.has(n));
  if (free.length > 0) return free[rng.int(free.length)];
  const base = pool[rng.int(pool.length)];
  return `${base} II`;
}

export interface ApplyArsenalInput {
  arsenal: ArsenalState;
  brief: ConfrontoBrief;
  result: BattleResult;
  stats: BattleStats;
  /** Per-soldier side alignment (e.g. `battle.soldiers.map(s => s.side)`). */
  soldierSides: readonly ('atk' | 'def')[];
  sectorName: string;
  turn: number;
  seed: number;
  nicknames?: readonly string[];
}

/**
 * Update Arsenal history after a tactical Confronto:
 * - Attributes side shots/hits across participating weapons.
 * - Promotes seasoned weapons to Lendária with a Carioca nickname.
 * - Transfers fallen/losing side weapons intact to the victor as loot (history preserved!).
 */
export function applyBattleToArsenal(input: ApplyArsenalInput): WeaponEvent[] {
  const { arsenal, brief, result, stats, soldierSides, sectorName, turn } = input;
  const rng = new Rng(input.seed ^ (turn * 0x9e3779b1));
  const nicknames = input.nicknames ?? DEFAULT_NICKNAMES;
  const events: WeaponEvent[] = [];

  // Aggregate shots & hits per side from pure BattleStats
  let atkShots = 0;
  let atkHits = 0;
  let defShots = 0;
  let defHits = 0;
  for (let i = 0; i < stats.length; i++) {
    const t = stats[i];
    if (soldierSides[i] === 'atk') {
      atkShots += t.shots;
      atkHits += t.hits;
    } else if (soldierSides[i] === 'def') {
      defShots += t.shots;
      defHits += t.hits;
    }
  }

  const atkWeapons = brief.atkSquads
    .map((sq) => (sq.weaponSerial ? arsenal.weapons[sq.weaponSerial] : undefined))
    .filter((w): w is WeaponRecord => w !== undefined && w.faction !== 'seized');
  const defWeapons = [...brief.defSquads, ...brief.reserveDefSquads]
    .map((sq) => (sq.weaponSerial ? arsenal.weapons[sq.weaponSerial] : undefined))
    .filter((w): w is WeaponRecord => w !== undefined && w.faction !== 'seized');

  const credit = (list: WeaponRecord[], totalShots: number, totalHits: number) => {
    if (list.length === 0) return;
    const perShots = Math.max(1, Math.round(totalShots / list.length));
    const perHits = Math.round(totalHits / list.length);
    for (const w of list) {
      w.battles++;
      w.shots += perShots;
      w.hits += perHits;
      w.sectorId = brief.confronto.sectorId;
      // Legendary threshold: 25+ cumulative hits, or 3+ battles with 16+ hits, or 12+ hits in one decisive fight
      if (!w.legendary && (w.hits >= 25 || (w.battles >= 3 && w.hits >= 16) || perHits >= 12)) {
        w.legendary = true;
        w.nickname = pickUnusedNickname(arsenal, rng, nicknames);
        events.push({
          kind: 'legendary',
          serial: w.serial,
          nickname: w.nickname,
          toFaction: w.faction,
          sectorName,
          handCount: w.owners.length,
        });
      }
    }
  };

  credit(atkWeapons, atkShots, atkHits);
  credit(defWeapons, defShots, defHits);

  // Looting: victor can capture up to 1–2 rifles from the defeated side's casualties, keeping history intact!
  const winnerSide = result.winner;
  const winnerFaction: FactionId | null =
    winnerSide === 'atk' ? brief.confronto.attacker : brief.confronto.defender;
  const loserWeapons = winnerSide === 'atk' ? defWeapons : atkWeapons;
  const loserCasualties = winnerSide === 'atk' ? result.casualties.def : result.casualties.atk;

  if (winnerFaction && loserWeapons.length > 0 && loserCasualties.dead > 0) {
    const lossRatio = loserCasualties.start > 0 ? loserCasualties.dead / loserCasualties.start : 0;
    const lootCount = lossRatio >= 0.65 ? Math.min(2, loserWeapons.length) : lossRatio >= 0.25 ? 1 : 0;
    // Legendary rifles draw attention first when looted
    const sorted = [...loserWeapons].sort((a, b) => Number(b.legendary) - Number(a.legendary) || b.hits - a.hits);
    for (let i = 0; i < lootCount; i++) {
      const w = sorted[i];
      if (w.faction === winnerFaction || w.faction === 'seized') continue;
      const fromFaction = w.faction;
      w.faction = winnerFaction;
      w.squadId = null; // Goes into victor's gun wall ready to be reassigned
      w.sectorId = brief.confronto.sectorId;
      w.owners.push({ faction: winnerFaction, turn, sectorName, how: 'looted' });
      events.push({
        kind: 'looted',
        serial: w.serial,
        nickname: w.nickname,
        fromFaction,
        toFaction: winnerFaction,
        sectorName,
        handCount: w.owners.length,
      });
    }
  }

  return events;
}

/**
 * Madrugada Operação seizure check (design bible §5.6, §5.7):
 * Rifles in a raided sector risk permanent seizure, lowered strongly when Comunidade is Fechada (70+).
 */
export function seizeWeaponsOnOperacao(
  arsenal: ArsenalState,
  opts: {
    sectorId: string;
    sectorName: string;
    owner: FactionId;
    comunidade: number;
    posture: 'entocar' | 'dispersar' | 'segurar';
    turn: number;
    seed: number;
  },
): WeaponEvent[] {
  const rng = new Rng(opts.seed ^ (opts.turn * 2654435761));
  const here = Object.values(arsenal.weapons).filter(
    (w) => w.faction === opts.owner && w.sectorId === opts.sectorId,
  );
  if (here.length === 0) return [];

  let baseChance = opts.posture === 'entocar' ? 0.22 : opts.posture === 'dispersar' ? 0.3 : 0.42;
  if (opts.comunidade >= 70) baseChance *= 0.45; // Residents hide your guns!
  else if (opts.comunidade < 30) baseChance *= 1.4;

  const events: WeaponEvent[] = [];
  for (const w of here) {
    if (rng.chance(Math.min(0.85, baseChance))) {
      w.faction = 'seized';
      w.squadId = null;
      w.sectorId = null;
      w.owners.push({ faction: 'seized', turn: opts.turn, sectorName: opts.sectorName, how: 'seized' });
      events.push({
        kind: 'seized',
        serial: w.serial,
        nickname: w.nickname,
        fromFaction: opts.owner,
        toFaction: 'seized',
        sectorName: opts.sectorName,
        handCount: w.owners.length,
      });
    }
  }
  return events;
}

/** Equip a stored friendly weapon onto a strategic squad (unequipping its previous rifle back to the wall). */
export function equipWeapon(
  arsenal: ArsenalState,
  state: MorroState,
  squadId: string,
  serial: string,
): boolean {
  const sq = state.squads.find((s) => s.id === squadId);
  const w = arsenal.weapons[serial];
  if (!sq || !w || w.faction !== sq.faction) return false;
  if (sq.weaponSerial && arsenal.weapons[sq.weaponSerial]) {
    arsenal.weapons[sq.weaponSerial].squadId = null;
  }
  if (w.squadId) {
    const prev = state.squads.find((s) => s.id === w.squadId);
    if (prev && prev.weaponSerial === w.serial) prev.weaponSerial = undefined;
  }
  w.squadId = sq.id;
  w.sectorId = sq.sectorId;
  sq.weaponSerial = w.serial;
  return true;
}

/**
 * Morale aura for tactical battles: +morale for own Lendária rifles, -morale when facing enemy Lendária rifles.
 */
export function arsenalMoraleDelta(
  arsenal: ArsenalState,
  ownSerials: readonly (string | undefined)[],
  enemySerials: readonly (string | undefined)[],
  catalog?: WeaponCatalogInput['models'],
): number {
  let delta = 0;
  for (const s of ownSerials) {
    if (!s) continue;
    const w = arsenal.weapons[s];
    if (w && w.legendary && w.faction !== 'seized') {
      delta += catalog?.[w.modelId]?.legendMorale ?? 6;
    }
  }
  for (const s of enemySerials) {
    if (!s) continue;
    const w = arsenal.weapons[s];
    if (w && w.legendary && w.faction !== 'seized') {
      delta -= Math.max(3, Math.round((catalog?.[w.modelId]?.legendMorale ?? 6) * 0.75));
    }
  }
  return delta;
}

/** Deterministic Mercado Negro offers for the current turn, priced up by global Atenção (§5.6). */
export function blackMarketOffers(
  state: MorroState,
  catalog: WeaponCatalogInput['models'],
): MarketOffer[] {
  const rng = new Rng((state.seed ^ (state.turn * 1597334677)) >>> 0);
  const ids = Object.keys(catalog);
  if (ids.length === 0) return [];
  const heatScale = 1 + state.atencao / 80;
  const offers: MarketOffer[] = [];
  const count = Math.min(3, ids.length);
  const picked = new Set<string>();
  for (let i = 0; i < count; i++) {
    let modelId = ids[rng.int(ids.length)];
    while (picked.has(modelId)) modelId = ids[(ids.indexOf(modelId) + 1) % ids.length];
    picked.add(modelId);
    const m = catalog[modelId];
    offers.push({
      id: `mkt-t${state.turn}-${i}`,
      modelId,
      price: Math.round(m.basePrice * heatScale),
    });
  }
  return offers;
}

/** List all weapons belonging to a faction (or 'seized' archive), legendary first. */
export function listWeapons(arsenal: ArsenalState, faction?: FactionId | 'seized'): WeaponRecord[] {
  return Object.values(arsenal.weapons)
    .filter((w) => faction === undefined || w.faction === faction)
    .sort((a, b) => Number(b.legendary) - Number(a.legendary) || b.hits - a.hits || a.serial.localeCompare(b.serial));
}
