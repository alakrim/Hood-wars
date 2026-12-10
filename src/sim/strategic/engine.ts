/**
 * Pure deterministic strategic engine for M1 · Um Morro (design bible §5).
 * No DOM, no three.js, no trig, seeded integer PRNG only.
 *
 * Cycle per turn:
 *   Tarde -> Noite -> Madrugada (+ Operação) -> Manhã (+ Economy, Upkeep, Victory check)
 * Inside each turn:
 *   orders (secret per faction) -> resolution (speed class, link caps, Confrontos)
 *   -> Hora do Baque (each Confronto fought via tactical Battle or auto-resolved)
 *   -> aftermath -> next time of day.
 */

import type { MapDef } from '../grid';
import { generateSectorMap, type AttackEdge } from '../mapgen';
import { TIME_OF_DAY_ORDER, type HeroDef, type KitId, type TimeOfDay } from '../types';
import { graphOf, setupOf } from './graphs';
import {
  linkDefById,
  linkOtherEnd,
  linksOfSector,
  MORRO_LADEIRA_TORTA,
  neighborsOf,
  sectorDefById,
  topoIdOf,
} from './morro';
import {
  FACTIONS,
  type ApplyBattleInput,
  type CarregamentoConvoy,
  type ComunidadeTier,
  type Confronto,
  type ConfrontoBrief,
  type ConfrontoResolution,
  type FactionId,
  type FactionState,
  type IntelLevel,
  type LinkDef,
  type MorroGraph,
  type MorroState,
  type OrderValidation,
  type SectorIntel,
  type StrategicOrder,
  type StrategicSquad,
} from './types';

export const MAX_BAQUES_PER_TURN = 2;
export const DEFAULT_MAX_TURNS = 24;
/** Ladeira Torta's Dono target (7 of 12 sectors + Topo for 2 consecutive Manhãs); other graphs set their own. */
export const DONO_SECTOR_TARGET = 7;
export const DONO_STREAK_TARGET = 2;
export const CONVOY_INTERVAL_DAYS = 3;

export const COSTS = {
  mutirao: 45,
  arregoBase: 40,
  puxadinho: 75,
  denuncia: 40,
  baile: 30,
  recruitCash: { cria: 35, olheiro: 30, contencao: 55, barricadeiro: 60 } as Record<KitId, number>,
  recruitManpower: { cria: 2, olheiro: 1, contencao: 2, barricadeiro: 2 } as Record<KitId, number>,
};

const SPEED_CLASS: Record<KitId, number> = {
  cria: 3,
  olheiro: 3,
  contencao: 2,
  barricadeiro: 1,
};

const LIGHT_KITS: ReadonlySet<KitId> = new Set(['cria', 'olheiro']);

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Mulberry32 step operating directly on `state.rngState` so the entire campaign is JSON-serializable. */
function nextRand(state: MorroState): number {
  let t = (state.rngState = (state.rngState + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function nextInt(state: MorroState, maxExclusive: number): number {
  return Math.floor(nextRand(state) * maxExclusive);
}

export function comunidadeTier(value: number): ComunidadeTier {
  if (value >= 70) return 'fechada';
  if (value >= 50) return 'neutra';
  if (value >= 25) return 'desconfiada';
  return 'revoltada';
}

export function nextTimeOfDay(tod: TimeOfDay): { tod: TimeOfDay; newDay: boolean } {
  const idx = TIME_OF_DAY_ORDER.indexOf(tod);
  const next = TIME_OF_DAY_ORDER[(idx + 1) % TIME_OF_DAY_ORDER.length];
  return { tod: next, newDay: next === 'manha' };
}

export interface NewCampaignOptions {
  seed?: number;
  graph?: MorroGraph;
  maxTurns?: number;
  /** Optional starting heroes per faction (e.g. Gato/Mira for bonde, Muralha/Tubarão for firma). */
  heroes?: Partial<Record<FactionId, HeroDef[]>>;
}

export function createCampaign(opts: NewCampaignOptions = {}): MorroState {
  const graph = opts.graph ?? MORRO_LADEIRA_TORTA;
  const seed = (opts.seed ?? 1) >>> 0 || 0x9e3779b9;
  const sectors: MorroState['sectors'] = {};
  for (const s of graph.sectors) {
    sectors[s.id] = {
      id: s.id,
      owner: s.startOwner,
      heat: s.kind === 'boca' ? 18 : 8,
      comunidade: s.kind === 'instituicao' ? 72 : 58,
      puxadinho: 0,
      scarCells: [],
      occupiedUntilTurn: 0,
      defenseTemplate: s.kind === 'boca' ? 'defesaElastica' : s.tier >= 3 ? 'lajesAltas' : 'fechaEntrada',
      muralVulgos: [],
      operacaoPosture: 'entocar',
      lastBattleTurn: 0,
      baileUntilTurn: 0,
    };
  }

  const setup = setupOf(graph);
  let seq = 1;
  const squads: StrategicSquad[] = [];
  const spawn = (faction: FactionId, sectorId: string, kit: KitId, hero?: HeroDef) => {
    squads.push({
      id: `${faction}-${seq++}`,
      faction,
      kit,
      sectorId,
      strength: 1,
      heroes: hero ? [{ ...hero, stats: { ...hero.stats }, traits: [...hero.traits] }] : [],
      prontidao: false,
      entocadoUntilTurn: 0,
    });
  };
  for (const fs of setup.factions) {
    const heroes = opts.heroes?.[fs.id] ?? [];
    for (const [sectorId, kit, hero] of fs.squads) spawn(fs.id, sectorId, kit, hero === undefined ? undefined : heroes[hero]);
  }

  const factions = {} as Record<FactionId, FactionState>;
  const pendingOrders = {} as MorroState['pendingOrders'];
  const ordersSubmitted = {} as MorroState['ordersSubmitted'];
  for (const f of FACTIONS) {
    const fs = setup.factions.find((x) => x.id === f);
    factions[f] = newFactionState(f, fs?.cash ?? 0, fs?.manpower ?? 0, fs?.respeito ?? 50);
    pendingOrders[f] = [];
    ordersSubmitted[f] = false;
  }

  const state: MorroState = {
    graphId: graph.id,
    factionOrder: setup.factions.map((x) => x.id),
    seed,
    rngState: seed,
    turn: 1,
    day: 1,
    tod: 'tarde',
    phase: 'orders',
    maxTurns: opts.maxTurns ?? setup.maxTurns ?? DEFAULT_MAX_TURNS,
    atencao: 12,
    factions,
    sectors,
    squads,
    convoys: [],
    pendingConvoyLoot: [],
    nextSquadSeq: seq,
    nextConfrontoSeq: 1,
    nextConvoySeq: 1,
    pendingOrders,
    ordersSubmitted,
    confrontos: [],
    chronicle: [],
    win: null,
  };
  recomputeAtencao(state, graph);
  return state;
}

function newFactionState(id: FactionId, cash: number, manpower: number, respeito: number): FactionState {
  return { id, cash, manpower, respeito, donoStreak: 0, vengeanceUntilTurn: 0, eliminatedTurn: 0, grudge: {} };
}

/** The crews still standing, in turn order. */
export function activeFactions(state: MorroState): FactionId[] {
  return state.factionOrder.filter((f) => !state.factions[f]?.eliminatedTurn);
}

/** Sectors `faction` holds right now. */
export function sectorsHeld(state: MorroState, faction: FactionId, graph: MorroGraph = graphOf(state)): number {
  let n = 0;
  for (const d of graph.sectors) if (state.sectors[d.id]?.owner === faction) n++;
  return n;
}

/** Sectors (with the Topo) to hold for Dono do Morro on this graph. */
export function donoTargetOf(graph: MorroGraph): number {
  return setupOf(graph).donoTarget;
}

/** How many Baques (and convoy ambushes) `faction` may launch this turn: a bigger crew runs more fronts. */
export function baqueCap(state: MorroState, faction: FactionId, graph: MorroGraph = graphOf(state)): number {
  const rule = setupOf(graph).baques;
  if (!rule) return MAX_BAQUES_PER_TURN;
  return Math.min(rule.max, rule.base + Math.floor(sectorsHeld(state, faction, graph) / rule.perSectors));
}

/** `victim` remembers that `offender` hit them (the AI weighs it; it fades a little every turn). */
export function addGrudge(state: MorroState, victim: FactionId | null, offender: FactionId, amount: number): void {
  if (!victim || victim === offender) return;
  const g = state.factions[victim].grudge;
  g[offender] = Math.min(100, (g[offender] ?? 0) + amount);
}

export function squadsInSector(state: MorroState, sectorId: string, faction?: FactionId): StrategicSquad[] {
  return state.squads.filter((q) => q.sectorId === sectorId && (faction === undefined || q.faction === faction));
}

export function availableSquadsInSector(state: MorroState, sectorId: string, faction: FactionId): StrategicSquad[] {
  return state.squads.filter(
    (q) => q.sectorId === sectorId && q.faction === faction && q.entocadoUntilTurn < state.turn,
  );
}

export function recomputeAtencao(state: MorroState, graph: MorroGraph = graphOf(state)): number {
  let sum = 0;
  let weight = 0;
  for (const def of graph.sectors) {
    const st = state.sectors[def.id];
    const w = def.kind === 'entrada' ? 1.8 : def.kind === 'boca' ? 1.4 : 1;
    sum += st.heat * w;
    weight += w;
  }
  state.atencao = Math.round(clamp(sum / Math.max(1, weight), 0, 100));
  return state.atencao;
}

export function arregoCost(state: MorroState): number {
  return Math.round(COSTS.arregoBase * (1 + state.atencao / 100));
}

/** Trace probability (0.12..0.50) when `faction` calls in an anonymous Denúncia (§5.8). Higher where trust is low. */
export function denunciaTraceChance(state: MorroState, faction: FactionId, graph: MorroGraph = graphOf(state)): number {
  const own = graph.sectors.filter((d) => state.sectors[d.id]?.owner === faction);
  const avgCom = own.length
    ? own.reduce((acc, d) => acc + state.sectors[d.id].comunidade, 0) / own.length
    : 40;
  return clamp(0.55 - avgCom / 200, 0.12, 0.5);
}

/** Return convoys currently visible to `viewer` (own convoys + rival convoys in visible sectors). */
export function visibleConvoys(
  state: MorroState,
  viewer: FactionId,
  graph: MorroGraph = graphOf(state),
): CarregamentoConvoy[] {
  const intel = computeIntel(state, viewer, graph);
  return (state.convoys ?? []).filter(
    (c) => c.faction === viewer || intel[c.sectorId]?.squadCountMin !== null,
  );
}

/**
 * Compute what `faction` legitimately knows about every sector (design bible §5.3, §5.7).
 * - Own sectors: full info.
 * - Topo holder: sees troop count ranges everywhere + hidden trilhas.
 * - Mirante or Fechada Comunidade (70+) or adjacent Olheiro: reveals neighboring sectors.
 * - Enemy sectors with Desconfiada/Revoltada Comunidade leak partial/full Plano de Defesa intel!
 */
export function computeIntel(
  state: MorroState,
  faction: FactionId,
  graph: MorroGraph = graphOf(state),
): Record<string, SectorIntel> {
  const topoId = topoIdOf(graph);
  const ownsTopo = topoId !== null && state.sectors[topoId]?.owner === faction;
  const visible = new Set<string>();
  const deepVisible = new Set<string>();

  for (const def of graph.sectors) {
    const st = state.sectors[def.id];
    if (st.owner !== faction) continue;
    visible.add(def.id);
    deepVisible.add(def.id);
    const hasOlheiro = squadsInSector(state, def.id, faction).some((q) => q.kit === 'olheiro');
    const fechada = st.comunidade >= 70;
    const isMirante = def.kind === 'mirante';
    for (const nb of neighborsOf(graph, def.id)) {
      visible.add(nb);
      if (hasOlheiro || fechada || isMirante) deepVisible.add(nb);
    }
  }
  if (ownsTopo) {
    for (const def of graph.sectors) visible.add(def.id);
  }

  const out: Record<string, SectorIntel> = {};
  for (const def of graph.sectors) {
    const st = state.sectors[def.id];
    const isOwn = st.owner === faction;
    const totalHere = squadsInSector(state, def.id).length;
    const canSee = visible.has(def.id);
    const canDeep = deepVisible.has(def.id);

    let intelLevel: IntelLevel = 'none';
    if (isOwn) {
      intelLevel = 'full';
    } else if (st.owner !== null) {
      // Enemy Comunidade leaks their defense plan (§5.7)
      const tier = comunidadeTier(st.comunidade);
      if (tier === 'revoltada') intelLevel = 'full';
      else if (tier === 'desconfiada' || canDeep) intelLevel = 'partial';
    } else if (canSee) {
      intelLevel = 'partial';
    }

    const exactSquads = isOwn || canDeep || intelLevel === 'full' ? totalHere : null;
    const bandMin = canSee ? Math.max(0, totalHere - 1) : null;
    const bandMax = canSee ? totalHere + 1 : null;

    const operacaoWarning =
      isOwn && st.heat >= 55 && (st.comunidade >= 70 || state.tod === 'noite' || state.tod === 'madrugada');

    out[def.id] = {
      sectorId: def.id,
      owner: st.owner,
      squadCountMin: exactSquads !== null ? exactSquads : bandMin,
      squadCountMax: exactSquads !== null ? exactSquads : bandMax,
      exactSquads,
      heatVisible: isOwn || canDeep,
      operacaoWarning,
      intelLevel,
    };
  }
  return out;
}

/** Validate a single strategic order against the current state (before turn resolution). */
export function validateOrder(
  state: MorroState,
  order: StrategicOrder,
  existingOrders: readonly StrategicOrder[] = [],
  graph: MorroGraph = graphOf(state),
): OrderValidation {
  if (state.phase !== 'orders') return { ok: false, reason: 'notOrdersPhase' };
  const fac = state.factions[order.faction];

  if (order.type === 'move' || order.type === 'baque' || order.type === 'ambush') {
    const fromSt = state.sectors[order.from];
    const targetSectorId =
      order.type === 'ambush'
        ? (state.convoys ?? []).find((c) => c.id === order.convoyId)?.sectorId ?? ''
        : order.to;
    const toSt = state.sectors[targetSectorId];
    if (!fromSt || !toSt) return { ok: false, reason: order.type === 'ambush' ? 'unknownConvoy' : 'unknownSector' };
    if (fromSt.owner !== order.faction) return { ok: false, reason: 'notOwner' };
    if (fromSt.occupiedUntilTurn >= state.turn || toSt.occupiedUntilTurn >= state.turn) {
      return { ok: false, reason: 'sectorOccupied' };
    }
    const link = linkDefById(graph, order.linkId);
    if (!link || linkOtherEnd(link, order.from) !== targetSectorId) return { ok: false, reason: 'invalidLink' };
    if (order.squadIds.length === 0) return { ok: false, reason: 'noSquads' };
    if (order.squadIds.length > link.cap) return { ok: false, reason: 'exceedsLinkCap' };

    if (order.type === 'move' && toSt.owner !== order.faction) {
      return { ok: false, reason: 'moveMustTargetOwnSector' };
    }
    if (order.type === 'baque' || order.type === 'ambush') {
      if (order.type === 'baque' && toSt.owner === order.faction) {
        return { ok: false, reason: 'baqueCannotTargetOwnSector' };
      }
      if (order.type === 'ambush') {
        const convoy = (state.convoys ?? []).find((c) => c.id === order.convoyId);
        if (!convoy || convoy.faction === order.faction) return { ok: false, reason: 'invalidConvoy' };
        const info = computeIntel(state, order.faction, graph)[convoy.sectorId];
        if (!info || info.squadCountMin === null) return { ok: false, reason: 'noVision' };
      }
      const prevBaques = existingOrders.filter(
        (o) => (o.type === 'baque' || o.type === 'ambush') && o.faction === order.faction,
      ).length;
      if (prevBaques >= baqueCap(state, order.faction, graph)) return { ok: false, reason: 'baqueCapReached' };
    }

    const usedSquads = new Set<string>();
    for (const prev of existingOrders) {
      if (prev.faction !== order.faction) continue;
      if (prev.type === 'move' || prev.type === 'baque' || prev.type === 'ambush') {
        for (const id of prev.squadIds) usedSquads.add(id);
      }
    }
    for (const id of order.squadIds) {
      if (usedSquads.has(id)) return { ok: false, reason: 'squadAlreadyOrdered' };
      const sq = state.squads.find((s) => s.id === id);
      if (!sq || sq.faction !== order.faction || sq.sectorId !== order.from) {
        return { ok: false, reason: 'invalidSquad' };
      }
      if (sq.entocadoUntilTurn >= state.turn) return { ok: false, reason: 'squadEntocado' };
      if (link.kind === 'laje' && !LIGHT_KITS.has(sq.kit)) {
        return { ok: false, reason: 'lajeLightKitsOnly' };
      }
      usedSquads.add(id);
    }
    return { ok: true };
  }

  if (order.type === 'prontidao') {
    const sq = state.squads.find((s) => s.id === order.squadId);
    if (!sq || sq.faction !== order.faction) return { ok: false, reason: 'invalidSquad' };
    return { ok: true };
  }

  if (order.type === 'operacaoPosture') {
    const st = state.sectors[order.sectorId];
    if (!st || st.owner !== order.faction) return { ok: false, reason: 'notOwner' };
    return { ok: true };
  }

  let spentCash = 0;
  let spentManpower = 0;
  for (const prev of existingOrders) {
    if (prev.faction !== order.faction) continue;
    if (prev.type === 'mutirao') spentCash += COSTS.mutirao;
    else if (prev.type === 'arrego') spentCash += arregoCost(state);
    else if (prev.type === 'puxadinho') spentCash += COSTS.puxadinho;
    else if (prev.type === 'denuncia') spentCash += COSTS.denuncia;
    else if (prev.type === 'baile') spentCash += COSTS.baile;
    else if (prev.type === 'recruit') {
      spentCash += COSTS.recruitCash[prev.kit];
      spentManpower += COSTS.recruitManpower[prev.kit];
    }
  }

  // Denúncia targets a visible rival sector (§5.8)
  if (order.type === 'denuncia') {
    const target = state.sectors[order.sectorId];
    if (!target || target.owner === null || target.owner === order.faction) return { ok: false, reason: 'notRivalSector' };
    if (target.occupiedUntilTurn >= state.turn) return { ok: false, reason: 'sectorOccupied' };
    const info = computeIntel(state, order.faction, graph)[order.sectorId];
    if (!info || info.squadCountMin === null) return { ok: false, reason: 'noVision' };
    if (existingOrders.some((o) => o.type === 'denuncia' && o.faction === order.faction)) {
      return { ok: false, reason: 'alreadyOrdered' };
    }
    if (fac.cash - spentCash < COSTS.denuncia) return { ok: false, reason: 'insufficientCash' };
    return { ok: true };
  }

  // Own-sector economy/event orders
  const st = state.sectors[order.sectorId];
  if (!st || st.owner !== order.faction) return { ok: false, reason: 'notOwner' };
  if (st.occupiedUntilTurn >= state.turn) return { ok: false, reason: 'sectorOccupied' };

  if (order.type === 'baile') {
    const def = sectorDefById(graph, order.sectorId);
    if (def.kind !== 'quadra') return { ok: false, reason: 'notQuadra' };
    if (state.tod !== 'tarde' && state.tod !== 'noite') return { ok: false, reason: 'wrongTimeOfDay' };
    if (st.baileUntilTurn >= state.turn) return { ok: false, reason: 'baileActive' };
    if (existingOrders.some((o) => o.type === 'baile' && o.faction === order.faction && o.sectorId === order.sectorId)) {
      return { ok: false, reason: 'alreadyOrdered' };
    }
    if (fac.cash - spentCash < COSTS.baile) return { ok: false, reason: 'insufficientCash' };
    return { ok: true };
  }

  if (order.type === 'mutirao') {
    if (fac.cash - spentCash < COSTS.mutirao) return { ok: false, reason: 'insufficientCash' };
    return { ok: true };
  }
  if (order.type === 'arrego') {
    if (fac.cash - spentCash < arregoCost(state)) return { ok: false, reason: 'insufficientCash' };
    return { ok: true };
  }
  if (order.type === 'puxadinho') {
    if (st.puxadinho >= 2) return { ok: false, reason: 'maxPuxadinho' };
    if (fac.cash - spentCash < COSTS.puxadinho) return { ok: false, reason: 'insufficientCash' };
    return { ok: true };
  }
  if (order.type === 'recruit') {
    if (comunidadeTier(st.comunidade) === 'revoltada') return { ok: false, reason: 'comunidadeRevoltada' };
    if (fac.cash - spentCash < COSTS.recruitCash[order.kit]) return { ok: false, reason: 'insufficientCash' };
    if (fac.manpower - spentManpower < COSTS.recruitManpower[order.kit]) {
      return { ok: false, reason: 'insufficientManpower' };
    }
    return { ok: true };
  }
  return { ok: false, reason: 'unknownOrder' };
}

/** Submit secret orders for one faction. Invalid orders are skipped (strictly validated). */
export function submitOrders(
  state: MorroState,
  faction: FactionId,
  orders: readonly StrategicOrder[],
  graph: MorroGraph = graphOf(state),
): { accepted: StrategicOrder[]; rejected: Array<{ order: StrategicOrder; reason: string }> } {
  const accepted: StrategicOrder[] = [];
  const rejected: Array<{ order: StrategicOrder; reason: string }> = [];
  for (const order of orders) {
    if (order.faction !== faction) {
      rejected.push({ order, reason: 'wrongFaction' });
      continue;
    }
    const check = validateOrder(state, order, accepted, graph);
    if (check.ok) accepted.push(order);
    else rejected.push({ order, reason: check.reason ?? 'invalid' });
  }
  state.pendingOrders[faction] = accepted;
  state.ordersSubmitted[faction] = true;
  return { accepted, rejected };
}

function squadSpeed(state: MorroState, squadIds: readonly string[]): number {
  let minSpeed = 3;
  for (const id of squadIds) {
    const sq = state.squads.find((s) => s.id === id);
    if (sq) minSpeed = Math.min(minSpeed, SPEED_CLASS[sq.kit]);
  }
  return minSpeed;
}

/**
 * Resolve all submitted orders for the current turn:
 * 1. Immediate prep/economy orders (Prontidão, Operação posture, Mutirão, Arrego, Puxadinho, Recruit).
 * 2. Movement & Baque orders sorted by speed class (Crias/Olheiros > Contenção > Barricadeiro), enforcing link caps.
 * 3. Neutral undefended sectors are claimed cleanly; contested/defended attacks become queued Confrontos.
 * If no Confrontos occur, automatically finishes aftermath and advances to the next time of day.
 */
export function resolveOrders(state: MorroState, graph: MorroGraph = graphOf(state)): Confronto[] {
  if (state.phase !== 'orders') return [];
  const allOrders: StrategicOrder[] = state.factionOrder.flatMap((f) => state.pendingOrders[f] ?? []);
  for (const f of FACTIONS) {
    state.pendingOrders[f] = [];
    state.ordersSubmitted[f] = false;
  }

  // 1. Apply non-movement orders first
  for (const o of allOrders) {
    if (o.type === 'prontidao') {
      const sq = state.squads.find((s) => s.id === o.squadId && s.faction === o.faction);
      if (sq) sq.prontidao = o.enabled;
    } else if (o.type === 'operacaoPosture') {
      const st = state.sectors[o.sectorId];
      if (st && st.owner === o.faction) st.operacaoPosture = o.posture;
    } else if (o.type === 'mutirao') {
      const fac = state.factions[o.faction];
      const st = state.sectors[o.sectorId];
      if (st && st.owner === o.faction && fac.cash >= COSTS.mutirao) {
        fac.cash -= COSTS.mutirao;
        st.comunidade = clamp(st.comunidade + 16, 0, 100);
        if (st.scarCells.length > 0) st.scarCells = st.scarCells.slice(Math.min(4, st.scarCells.length));
        state.chronicle.push({
          turn: state.turn,
          day: state.day,
          tod: state.tod,
          kind: 'mutirao',
          sectorId: o.sectorId,
          faction: o.faction,
          params: { sector: sectorDefById(graph, o.sectorId).name },
        });
      }
    } else if (o.type === 'arrego') {
      const fac = state.factions[o.faction];
      const st = state.sectors[o.sectorId];
      const cost = arregoCost(state);
      if (st && st.owner === o.faction && fac.cash >= cost) {
        fac.cash -= cost;
        st.heat = clamp(st.heat - 24, 0, 100);
      }
    } else if (o.type === 'puxadinho') {
      const fac = state.factions[o.faction];
      const st = state.sectors[o.sectorId];
      if (st && st.owner === o.faction && st.puxadinho < 2 && fac.cash >= COSTS.puxadinho) {
        fac.cash -= COSTS.puxadinho;
        st.puxadinho++;
        state.chronicle.push({
          turn: state.turn,
          day: state.day,
          tod: state.tod,
          kind: 'puxadinho',
          sectorId: o.sectorId,
          faction: o.faction,
          params: { sector: sectorDefById(graph, o.sectorId).name, floors: st.puxadinho },
        });
      }
    } else if (o.type === 'recruit') {
      const fac = state.factions[o.faction];
      const st = state.sectors[o.sectorId];
      const cash = COSTS.recruitCash[o.kit];
      const mp = COSTS.recruitManpower[o.kit];
      if (st && st.owner === o.faction && fac.cash >= cash && fac.manpower >= mp) {
        fac.cash -= cash;
        fac.manpower -= mp;
        state.squads.push({
          id: `${o.faction}-${state.nextSquadSeq++}`,
          faction: o.faction,
          kit: o.kit,
          sectorId: o.sectorId,
          strength: 1,
          heroes: [],
          prontidao: false,
          entocadoUntilTurn: 0,
        });
      }
    } else if (o.type === 'baile') {
      const fac = state.factions[o.faction];
      const st = state.sectors[o.sectorId];
      const def = sectorDefById(graph, o.sectorId);
      if (st && st.owner === o.faction && def.kind === 'quadra' && st.baileUntilTurn < state.turn && fac.cash >= COSTS.baile) {
        fac.cash -= COSTS.baile;
        fac.cash += 70; // bar & sound yield (net +40)
        fac.manpower += 2;
        st.comunidade = clamp(st.comunidade + 14, 0, 100);
        st.heat = clamp(st.heat + 8, 0, 100);
        st.baileUntilTurn = state.turn + 1;
        state.chronicle.push({
          turn: state.turn,
          day: state.day,
          tod: state.tod,
          kind: 'baile',
          sectorId: o.sectorId,
          faction: o.faction,
          params: { sector: def.name },
        });
      }
    } else if (o.type === 'denuncia') {
      const fac = state.factions[o.faction];
      const target = state.sectors[o.sectorId];
      const rival = target?.owner;
      if (target && rival && rival !== o.faction && target.occupiedUntilTurn < state.turn && fac.cash >= COSTS.denuncia) {
        fac.cash -= COSTS.denuncia;
        // Calling the state burns trust at home
        const home =
          graph.sectors.find((d) => d.bocaPrincipal === o.faction && state.sectors[d.id]?.owner === o.faction) ??
          graph.sectors.find((d) => state.sectors[d.id]?.owner === o.faction);
        if (home) {
          state.sectors[home.id].comunidade = clamp(state.sectors[home.id].comunidade - 6, 0, 100);
        }
        const traceChance = denunciaTraceChance(state, o.faction, graph);
        target.heat = clamp(target.heat + 26, 0, 100);
        const traced = nextRand(state) < traceChance;
        const targetName = sectorDefById(graph, o.sectorId).name;
        if (traced) {
          fac.respeito = clamp(fac.respeito - 18, 0, 100);
          state.factions[rival].vengeanceUntilTurn = state.turn + 2;
          addGrudge(state, rival, o.faction, 25);
          state.chronicle.push({
            turn: state.turn,
            day: state.day,
            tod: state.tod,
            kind: 'denunciaTraced',
            sectorId: o.sectorId,
            faction: o.faction,
            params: { sector: targetName },
          });
        } else {
          state.chronicle.push({
            turn: state.turn,
            day: state.day,
            tod: state.tod,
            kind: 'denuncia',
            sectorId: o.sectorId,
            params: { sector: targetName },
          });
        }
        recomputeAtencao(state, graph);
      }
    }
  }

  // 2. Sort movement, baque, and ambush orders by speed class descending (tie-break deterministically)
  const moves = allOrders
    .filter(
      (o): o is Extract<StrategicOrder, { type: 'move' | 'baque' | 'ambush' }> =>
        o.type === 'move' || o.type === 'baque' || o.type === 'ambush',
    )
    .map((o) => ({
      order: o,
      speed: squadSpeed(state, o.squadIds),
      tie: nextRand(state),
    }))
    .sort((a, b) => b.speed - a.speed || a.tie - b.tie);

  const linkUsed = new Map<string, number>();
  const newConfrontos: Confronto[] = [];
  // One fight per sector per turn: a second crew of the same side joins it, anyone else waits for the dust to settle.
  const fightAt = new Map<string, Confronto>();

  for (const { order } of moves) {
    const link: LinkDef | undefined = linkDefById(graph, order.linkId);
    if (!link) continue;
    const used = linkUsed.get(link.id) ?? 0;
    const remCap = Math.max(0, link.cap - used);
    if (remCap === 0) continue;

    // Filter squads still alive and in `order.from`
    const validIds = order.squadIds
      .filter((id) => {
        const sq = state.squads.find((s) => s.id === id);
        return sq && sq.faction === order.faction && sq.sectorId === order.from && sq.entocadoUntilTurn < state.turn;
      })
      .slice(0, remCap);
    if (validIds.length === 0) continue;

    const convoy =
      order.type === 'ambush' ? (state.convoys ?? []).find((c) => c.id === order.convoyId) : undefined;
    if (order.type === 'ambush' && !convoy) continue;
    const targetSectorId = convoy ? convoy.sectorId : (order as { to: string }).to;

    linkUsed.set(link.id, used + validIds.length);

    const toSt = state.sectors[targetSectorId];
    if (order.type === 'move' && toSt.owner === order.faction) {
      for (const id of validIds) {
        const sq = state.squads.find((s) => s.id === id)!;
        sq.sectorId = targetSectorId;
        sq.prontidao = false;
      }
      continue;
    }

    // Baque / Ambush (or move into a sector whose owner just flipped!)
    const targetOwner = toSt.owner;
    if (!convoy && targetOwner === order.faction) {
      for (const id of validIds) {
        const sq = state.squads.find((s) => s.id === id)!;
        sq.sectorId = targetSectorId;
      }
      continue;
    }

    // One fight per sector per turn: more of the same crew join it; another crew waits for the dust to settle.
    const already = fightAt.get(targetSectorId);
    if (already) {
      if (already.attacker === order.faction && already.convoyId === convoy?.id) {
        for (const id of validIds) if (!already.atkSquadIds.includes(id)) already.atkSquadIds.push(id);
      }
      continue;
    }

    // Attacking a sector during its Baile breaks proceder (§5.11): Comunidade crashes across the whole map!
    if (toSt.baileUntilTurn >= state.turn && targetOwner !== order.faction) {
      penalizeBrokenBaile(state, order.faction, targetSectorId, graph);
    }

    const defenderFaction = convoy ? convoy.faction : targetOwner;
    const defenders = defenderFaction ? availableSquadsInSector(state, targetSectorId, defenderFaction) : [];
    const reserveDefenders = defenderFaction ? findProntidaoReserves(state, targetSectorId, defenderFaction, graph) : [];

    // Undefended neutral sector: claimed peacefully without a full tactical battle!
    if (!convoy && targetOwner === null && defenders.length === 0) {
      toSt.owner = order.faction;
      for (const id of validIds) {
        const sq = state.squads.find((s) => s.id === id)!;
        sq.sectorId = targetSectorId;
        sq.prontidao = false;
      }
      state.chronicle.push({
        turn: state.turn,
        day: state.day,
        tod: state.tod,
        kind: 'capture',
        sectorId: targetSectorId,
        faction: order.faction,
        params: { sector: sectorDefById(graph, targetSectorId).name },
      });
      continue;
    }

    // Undefended enemy sector / unguarded convoy: unopposed takeover or instant ambush!
    if (defenders.length === 0 && reserveDefenders.length === 0) {
      if (convoy) {
        seizeConvoy(state, convoy.id, order.faction, graph);
      }
      if (targetOwner !== order.faction) {
        addGrudge(state, targetOwner, order.faction, 20);
        toSt.owner = order.faction;
        toSt.heat = clamp(toSt.heat + 6, 0, 100);
        for (const id of validIds) {
          const sq = state.squads.find((s) => s.id === id)!;
          sq.sectorId = targetSectorId;
          sq.prontidao = false;
        }
        state.factions[order.faction].respeito = clamp(state.factions[order.faction].respeito + 3, 0, 100);
        if (!convoy) {
          state.chronicle.push({
            turn: state.turn,
            day: state.day,
            tod: state.tod,
            kind: 'capture',
            sectorId: targetSectorId,
            faction: order.faction,
            params: { sector: sectorDefById(graph, targetSectorId).name },
          });
        }
      }
      continue;
    }

    // Contested fight -> queue a Confronto!
    const conf: Confronto = {
      id: `c-${state.nextConfrontoSeq++}`,
      turn: state.turn,
      tod: state.tod,
      sectorId: targetSectorId,
      fromSectorId: order.from,
      linkId: link.id,
      linkKind: link.kind,
      attacker: order.faction,
      defender: defenderFaction,
      atkSquadIds: validIds,
      defSquadIds: defenders.map((s) => s.id),
      reserveDefSquadIds: reserveDefenders.map((s) => s.id),
      attackEdge: link.kind === 'trilha' ? 'uphill' : 'downhill',
      seed: nextInt(state, 0x7fffffff) + 1,
      resolved: false,
      convoyId: convoy?.id,
    };
    addGrudge(state, defenderFaction, order.faction, 12);
    fightAt.set(targetSectorId, conf);
    newConfrontos.push(conf);
  }

  state.confrontos = newConfrontos;
  if (newConfrontos.length > 0) {
    state.phase = 'baque';
  } else {
    finishTurn(state, graph);
  }
  return newConfrontos;
}

function penalizeBrokenBaile(
  state: MorroState,
  attacker: FactionId,
  targetSectorId: string,
  graph: MorroGraph,
): void {
  const target = state.sectors[targetSectorId];
  target.baileUntilTurn = 0;
  target.heat = clamp(target.heat + 20, 0, 100);
  state.factions[attacker].respeito = clamp(state.factions[attacker].respeito - 20, 0, 100);
  for (const def of graph.sectors) {
    const st = state.sectors[def.id];
    if (st.owner === attacker) {
      st.comunidade = clamp(st.comunidade - 22, 0, 100);
    }
  }
  state.chronicle.push({
    turn: state.turn,
    day: state.day,
    tod: state.tod,
    kind: 'baileBroken',
    sectorId: targetSectorId,
    faction: attacker,
    params: { sector: sectorDefById(graph, targetSectorId).name },
  });
  recomputeAtencao(state, graph);
}

function seizeConvoy(
  state: MorroState,
  convoyId: string,
  raider: FactionId,
  graph: MorroGraph,
): boolean {
  const list = state.convoys ?? [];
  const idx = list.findIndex((c) => c.id === convoyId);
  if (idx < 0) return false;
  const convoy = list[idx];
  list.splice(idx, 1);
  state.convoys = list;

  const secDef = sectorDefById(graph, convoy.sectorId);
  state.factions[raider].cash += convoy.cash;
  state.factions[raider].respeito = clamp(state.factions[raider].respeito + 6, 0, 100);
  state.sectors[convoy.sectorId].heat = clamp(state.sectors[convoy.sectorId].heat + 10, 0, 100);
  state.pendingConvoyLoot = state.pendingConvoyLoot ?? [];
  state.pendingConvoyLoot.push({
    turn: state.turn,
    faction: raider,
    sectorId: convoy.sectorId,
    sectorName: secDef.name,
    rifles: convoy.rifles,
    how: 'looted',
  });
  state.chronicle.push({
    turn: state.turn,
    day: state.day,
    tod: state.tod,
    kind: 'convoyAmbushed',
    sectorId: convoy.sectorId,
    faction: raider,
    params: { sector: secDef.name, rifles: convoy.rifles, cash: convoy.cash },
  });
  return true;
}

function findProntidaoReserves(
  state: MorroState,
  targetSectorId: string,
  defender: FactionId,
  graph: MorroGraph,
): StrategicSquad[] {
  const out: StrategicSquad[] = [];
  for (const nb of neighborsOf(graph, targetSectorId)) {
    if (state.sectors[nb]?.owner !== defender) continue;
    for (const sq of availableSquadsInSector(state, nb, defender)) {
      if (sq.prontidao) out.push(sq);
    }
  }
  return out.slice(0, 2);
}

/**
 * The tactical diorama a sector stands as right now, seen from one attack edge: the hand-authored block when it is
 * untouched and approached from below; otherwise mapgen with its puxadinho floors and battle scars.
 */
export function sectorMapDef(
  state: MorroState,
  sectorId: string,
  attackEdge: AttackEdge = 'downhill',
  graph: MorroGraph = graphOf(state),
  mapLookup?: (mapId: string) => MapDef | undefined,
): MapDef {
  const def = sectorDefById(graph, sectorId);
  const st = state.sectors[sectorId];
  const useHandAuthored =
    def.mapId && mapLookup && st.puxadinho === 0 && st.scarCells.length === 0 && attackEdge === 'downhill';
  return (
    (useHandAuthored ? mapLookup(def.mapId!) : undefined) ??
    generateSectorMap({
      seed: def.seed,
      archetype: def.archetype,
      id: `${def.id}-t${state.turn}`,
      name: def.name,
      attackEdge,
      puxadinho: st.puxadinho,
      scars: st.scarCells,
    })
  );
}

/**
 * Fingerprint of a diorama's layout (rows, bands, deploy zones, exits, spawns), so a saved Plano de Defesa is only
 * used on the block, and the approach, it was drawn for. An uphill raid flips the zones and gets the template.
 */
export function mapDefKey(m: MapDef): string {
  let h = 0x811c9dc5;
  const mix = (v: number) => {
    h = Math.imul(h ^ (v | 0), 0x01000193) >>> 0;
  };
  for (const row of m.rows) {
    for (let i = 0; i < row.length; i++) mix(row.charCodeAt(i));
    mix(10);
  }
  for (const [a, b, l] of m.bands) {
    mix(a);
    mix(b);
    mix(l);
  }
  mix(m.atkDeployMaxY);
  mix(m.defDeployMinY);
  for (const list of [m.defExits, m.atkSpawn, m.defSpawn]) {
    mix(list.length);
    for (const [x, y] of list) {
      mix(x);
      mix(y);
    }
  }
  return `${m.rows.length}x${m.rows[0]?.length ?? 0}:${h.toString(16)}`;
}

/**
 * Build the tactical ConfrontoBrief for a queued Confronto, linking strategic sector state
 * (`puxadinho`, `scarCells`, `attackEdge`, `tod`, `intelLevel`) straight into `mapgen` / `Battle`.
 */
export function buildConfrontoBrief(
  state: MorroState,
  confrontoId: string,
  graph: MorroGraph = graphOf(state),
  mapLookup?: (mapId: string) => MapDef | undefined,
): ConfrontoBrief {
  const conf = state.confrontos.find((c) => c.id === confrontoId);
  if (!conf) throw new Error(`unknown confronto: ${confrontoId}`);
  const st = state.sectors[conf.sectorId];
  const mapDef = sectorMapDef(state, conf.sectorId, conf.attackEdge, graph, mapLookup);

  const intel = computeIntel(state, conf.attacker, graph)[conf.sectorId];
  const byId = (ids: readonly string[]) =>
    ids.map((id) => state.squads.find((s) => s.id === id)).filter((s): s is StrategicSquad => s !== undefined);

  return {
    confronto: conf,
    mapDef,
    tod: conf.tod,
    seed: conf.seed,
    atkSquads: byId(conf.atkSquadIds),
    defSquads: byId(conf.defSquadIds),
    reserveDefSquads: byId(conf.reserveDefSquadIds),
    defTemplate: st.defenseTemplate,
    // A Plano de Defesa is drawn on one diorama: if the block changed (puxadinho, scars, an uphill raid), it no longer fits.
    defCustomPlan: st.customPlan && st.customPlanKey === mapDefKey(mapDef) ? st.customPlan : undefined,
    puxadinho: st.puxadinho,
    scarCells: [...st.scarCells],
    attackEdge: conf.attackEdge,
    intelLevel: intel?.intelLevel ?? 'none',
    uphillRaid: conf.attackEdge === 'uphill',
  };
}

/**
 * Apply a completed tactical `BattleResult` back into strategic state.
 * Handles ownership flip, squad survival/attrition, hero mural on defender death,
 * Heat (with Tarde ×1.5 and Entrada ×2), Comunidade hits, and automatic turn wrap once all Confrontos finish.
 */
export function applyConfrontoResult(
  state: MorroState,
  input: ApplyBattleInput,
  graph: MorroGraph = graphOf(state),
): ConfrontoResolution {
  const r = input.result;
  return applyOutcome(
    state,
    {
      confrontoId: input.confrontoId,
      atkWon: r.winner === 'atk',
      atk: r.casualties.atk,
      def: r.casualties.def,
      heroes: r.heroes,
      survivingAtkIds: input.survivingAtkIds,
      survivingDefIds: input.survivingDefIds,
      newScarCells: input.newScarCells,
    },
    graph,
  );
}

/** What a fight left behind, however it was fought (tactical `Battle` or the off-screen auto-resolve). */
interface ConfrontoOutcome {
  confrontoId: string;
  atkWon: boolean;
  atk: { dead: number; start: number };
  def: { dead: number; start: number };
  heroes: ReadonlyArray<{ heroId: string; side: 'atk' | 'def'; fate: string }>;
  survivingAtkIds?: string[];
  survivingDefIds?: string[];
  newScarCells?: number[];
}

function applyOutcome(state: MorroState, out: ConfrontoOutcome, graph: MorroGraph): ConfrontoResolution {
  const conf = state.confrontos.find((c) => c.id === out.confrontoId);
  if (!conf || conf.resolved) throw new Error(`confronto not active: ${out.confrontoId}`);
  const def = sectorDefById(graph, conf.sectorId);
  const st = state.sectors[conf.sectorId];

  const atkWon = out.atkWon;
  const winner: FactionId | null = atkWon ? conf.attacker : conf.defender;
  const loser: FactionId | null = atkWon ? conf.defender : conf.attacker;
  conf.resolved = true;
  st.lastBattleTurn = state.turn;

  // 1. Update surviving squads
  const atkSurvived =
    out.survivingAtkIds ?? survivingIdsFromCasualties(conf.atkSquadIds, out.atk.dead, out.atk.start, atkWon);
  const defAll = [...conf.defSquadIds, ...conf.reserveDefSquadIds];
  const defSurvived =
    out.survivingDefIds ?? survivingIdsFromCasualties(defAll, out.def.dead, out.def.start, !atkWon);

  const atkKeep = new Set(atkSurvived);
  const defKeep = new Set(defSurvived);
  const atkLost = conf.atkSquadIds.length - atkKeep.size;
  const defLost = defAll.length - defKeep.size;

  // Remove eliminated squads
  const involved = new Set([...conf.atkSquadIds, ...defAll]);
  state.squads = state.squads.filter((sq) => {
    if (!involved.has(sq.id)) return true;
    return sq.faction === conf.attacker ? atkKeep.has(sq.id) : defKeep.has(sq.id);
  });

  // Relocate survivors based on outcome
  if (atkWon) {
    st.owner = conf.attacker;
    for (const sq of state.squads) {
      if (atkKeep.has(sq.id)) {
        sq.sectorId = conf.sectorId;
        sq.prontidao = false;
      } else if (defKeep.has(sq.id) && sq.sectorId === conf.sectorId) {
        // Routed defenders fall back to a friendly neighbor if one exists, else are scattered/lost.
        const retreat = neighborsOf(graph, conf.sectorId).find((nb) => state.sectors[nb]?.owner === conf.defender);
        if (retreat) sq.sectorId = retreat;
        else sq.strength = 0;
      }
    }
    state.squads = state.squads.filter((sq) => sq.strength > 0);
  } else {
    // Failed attack: attackers stay at `fromSectorId`, reserves return home.
    for (const sq of state.squads) {
      if (atkKeep.has(sq.id)) sq.sectorId = conf.fromSectorId;
    }
  }

  // Hero mural when a defender hero falls defending this sector (design bible §5.12)
  for (const h of out.heroes) {
    if (h.side === 'def' && h.fate === 'morto') {
      const heroSquad = state.squads.find((s) => s.heroes.some((x) => x.id === h.heroId));
      const heroObj = heroSquad?.heroes.find((x) => x.id === h.heroId);
      const vulgo = heroObj?.vulgo ?? h.heroId;
      if (!st.muralVulgos.includes(vulgo)) {
        st.muralVulgos.push(vulgo);
        state.chronicle.push({
          turn: state.turn,
          day: state.day,
          tod: state.tod,
          kind: 'mural',
          sectorId: conf.sectorId,
          faction: conf.defender ?? undefined,
          params: { vulgo, sector: def.name },
        });
      }
    }
  }

  // 2. Heat & Comunidade updates (design bible §5.3, §5.7, §5.8)
  const totalDead = out.atk.dead + out.def.dead;
  let heatAdded = 12 + Math.round(totalDead * 0.6);
  if (conf.tod === 'tarde') heatAdded = Math.round(heatAdded * 1.5);
  if (def.kind === 'entrada') heatAdded = Math.round(heatAdded * 2);
  st.heat = clamp(st.heat + heatAdded, 0, 100);

  let comDelta = -8;
  if (conf.tod === 'tarde') comDelta = Math.round(comDelta * 1.5);
  if (def.kind === 'instituicao') comDelta -= 14;
  else if (def.kind === 'feira') comDelta -= 6;
  st.comunidade = clamp(st.comunidade + comDelta, 0, 100);

  // Scars persist into future dioramas
  if (out.newScarCells && out.newScarCells.length > 0) {
    const merged = new Set([...st.scarCells, ...out.newScarCells]);
    st.scarCells = [...merged].slice(0, 16);
  }

  // Respeito swing (+ vengeance momentum if attacking a faction that got caught snitching)
  if (winner) {
    const vengeanceBonus = atkWon && state.factions[winner].vengeanceUntilTurn >= state.turn ? 4 : 0;
    state.factions[winner].respeito = clamp(state.factions[winner].respeito + 6 + vengeanceBonus, 0, 100);
  }
  if (loser) state.factions[loser].respeito = clamp(state.factions[loser].respeito - 4, 0, 100);
  if (atkWon) addGrudge(state, conf.defender, conf.attacker, 15);

  // If this Confronto was a Carregamento ambush and the attacker won, seize the convoy!
  if (conf.convoyId && atkWon) {
    seizeConvoy(state, conf.convoyId, conf.attacker, graph);
  }

  state.chronicle.push({
    turn: state.turn,
    day: state.day,
    tod: state.tod,
    kind: atkWon ? 'capture' : 'held',
    sectorId: conf.sectorId,
    faction: winner ?? undefined,
    params: { sector: def.name },
  });

  recomputeAtencao(state, graph);

  // If all Confrontos for this turn are resolved, close the turn!
  if (state.confrontos.every((c) => c.resolved)) {
    finishTurn(state, graph);
  }

  return {
    confrontoId: conf.id,
    winner,
    sectorCaptured: atkWon,
    heatAdded,
    comunidadeDelta: comDelta,
    atkLost,
    defLost,
  };
}

/**
 * What a squad is worth in an off-screen fight, attacking and defending. Fitted to 2,325 tactical Confrontos from
 * whole campaigns (`npm run camp:batch -- 12 --calibrate`): a Contenção holds, a lone Cria or Olheiro doesn't.
 */
const ATK_WEIGHT: Record<KitId, number> = { contencao: 1.25, cria: 0.93, barricadeiro: 1, olheiro: 1 };
const DEF_WEIGHT: Record<KitId, number> = { contencao: 1.25, cria: 0.72, barricadeiro: 1.12, olheiro: 0.05 };
/** Men per squad for the casualty count of an off-screen fight. */
const OFFSCREEN_SQUAD_SIZE = 4;

/**
 * The odds the attacker wins a Confronto nobody plays (pure, no chance spent). Piecewise linear in the weight gap
 * (no `exp` in the sim), matching the tactical sim: an extra squad on the attack is nearly decisive, one short is
 * nearly hopeless, and an even fight tilts to the defenders the bigger it gets.
 */
export function offscreenOdds(state: MorroState, confrontoId: string, graph: MorroGraph = graphOf(state)): number {
  void graph;
  const conf = state.confrontos.find((c) => c.id === confrontoId);
  if (!conf) return 0;
  let heroes = 0;
  const weigh = (ids: readonly string[], table: Record<KitId, number>, k: number, side: 1 | -1) => {
    let w = 0;
    for (const id of ids) {
      const sq = state.squads.find((s) => s.id === id);
      if (!sq) continue;
      w += table[sq.kit] * k;
      heroes += side * sq.heroes.length;
    }
    return w;
  };
  const atk = weigh(conf.atkSquadIds, ATK_WEIGHT, 1, 1);
  let dfn = weigh(conf.defSquadIds, DEF_WEIGHT, 1, -1) + weigh(conf.reserveDefSquadIds, DEF_WEIGHT, 0.8, -1);
  const nAtk = conf.atkSquadIds.length;
  let nDef = conf.defSquadIds.length + conf.reserveDefSquadIds.length;
  if (nDef === 0) {
    dfn = 1; // the convoy's own drivers, or holdouts
    nDef = 1;
  }
  let edge = 0.016 - 0.165 * (Math.min(nAtk, nDef) - 1) + 0.03 * heroes;
  if (conf.attackEdge === 'uphill') edge += 0.12;
  if (state.factions[conf.attacker].vengeanceUntilTurn >= state.turn) edge += 0.03;
  const gap = atk - dfn;
  const p = 0.5 + edge + (gap >= 0 ? 0.35 : 1.87) * gap;
  return clamp(p, 0.17, 0.985);
}

/**
 * E1 · Fight a Confronto nobody is watching (AI against AI): the odds from who was sent and where, one roll of the
 * morro's own chance, casualties to match, then the same aftermath as a fought battle.
 */
export function autoResolveConfronto(
  state: MorroState,
  confrontoId: string,
  graph: MorroGraph = graphOf(state),
): ConfrontoResolution {
  const conf = state.confrontos.find((c) => c.id === confrontoId);
  if (!conf || conf.resolved) throw new Error(`confronto not active: ${confrontoId}`);
  const p = offscreenOdds(state, confrontoId, graph);
  const atkWon = nextRand(state) < p;
  const atkStart = conf.atkSquadIds.length * OFFSCREEN_SQUAD_SIZE;
  const defStart = (conf.defSquadIds.length + conf.reserveDefSquadIds.length) * OFFSCREEN_SQUAD_SIZE;
  const loss = (won: boolean) => (won ? 0.1 + 0.25 * nextRand(state) : 0.45 + 0.4 * nextRand(state));
  const atkLoss = loss(atkWon);
  const defLoss = loss(!atkWon);
  return applyOutcome(
    state,
    {
      confrontoId,
      atkWon,
      atk: { dead: Math.round(atkStart * atkLoss), start: atkStart },
      def: { dead: Math.round(defStart * defLoss), start: defStart },
      heroes: [],
    },
    graph,
  );
}

function survivingIdsFromCasualties(
  squadIds: readonly string[],
  dead: number,
  start: number,
  won: boolean,
): string[] {
  if (squadIds.length === 0) return [];
  const lossFrac = start > 0 ? clamp(dead / start, 0, 1) : 0;
  let lost = Math.floor(squadIds.length * lossFrac);
  if (won && lost >= squadIds.length) lost = squadIds.length - 1;
  return squadIds.slice(0, Math.max(0, squadIds.length - lost));
}

/**
 * End-of-turn processing:
 * - Passive Heat & natural quiet-turn Heat decay / Comunidade recovery.
 * - Advance surviving Carregamento convoys 1 step along acessos toward their Boca Principal.
 * - Madrugada: Operações on hottest sectors (heat >= 60) + Ocupação freeze (heat >= 90).
 * - Manhã: Cash + manpower income, squad recovery, every-3rd-Manhã Carregamento spawns, victory checks.
 */
function finishTurn(state: MorroState, graph: MorroGraph): void {
  // Passive Heat and calm recovery
  for (const def of graph.sectors) {
    const st = state.sectors[def.id];
    const quiet = st.lastBattleTurn < state.turn;
    if (st.owner !== null && st.occupiedUntilTurn < state.turn) {
      st.heat = clamp(st.heat + def.baseHeat - (quiet ? 5 : 0), 0, 100);
      if (quiet) st.comunidade = clamp(st.comunidade + 2, 0, 100);
    } else if (st.occupiedUntilTurn >= state.turn) {
      st.heat = clamp(st.heat - 10, 0, 100);
    }
  }
  recomputeAtencao(state, graph);

  // Advance surviving convoys 1 step along their route (§5.10)
  advanceConvoys(state, graph);

  // Madrugada Operações (design bible §5.8)
  if (state.tod === 'madrugada') {
    resolveMadrugadaOperacoes(state, graph);
  }

  // Advance clock
  const next = nextTimeOfDay(state.tod);
  state.turn++;
  state.tod = next.tod;
  if (next.newDay) {
    state.day++;
    resolveManhaEconomy(state, graph);
  }

  decayGrudges(state);
  eliminateFallen(state, graph);

  const win = checkVictory(state, graph, next.newDay);
  if (win) {
    state.win = win;
    state.phase = 'ended';
    state.chronicle.push({
      turn: state.turn,
      day: state.day,
      tod: state.tod,
      kind: 'victory',
      faction: win.winner,
      params: { reason: win.reason },
    });
  } else {
    state.confrontos = [];
    state.phase = 'orders';
  }
}

function decayGrudges(state: MorroState): void {
  for (const f of state.factionOrder) {
    const g = state.factions[f].grudge;
    for (const k of Object.keys(g) as FactionId[]) {
      const v = (g[k] ?? 0) - 2;
      if (v > 0) g[k] = v;
      else delete g[k];
    }
  }
}

/** A crew with no sector left is finished: its people scatter, its Carregamentos stop coming. */
function eliminateFallen(state: MorroState, graph: MorroGraph): void {
  for (const f of state.factionOrder) {
    const fac = state.factions[f];
    if (fac.eliminatedTurn) continue;
    if (graph.sectors.some((d) => state.sectors[d.id]?.owner === f)) continue;
    fac.eliminatedTurn = state.turn;
    fac.donoStreak = 0;
    state.squads = state.squads.filter((q) => q.faction !== f);
    state.convoys = (state.convoys ?? []).filter((c) => c.faction !== f);
    state.chronicle.push({ turn: state.turn, day: state.day, tod: state.tod, kind: 'eliminated', faction: f, params: {} });
  }
}

function findConvoyRoute(
  state: MorroState,
  fromId: string,
  destId: string,
  faction: FactionId,
  graph: MorroGraph,
): string[] {
  if (fromId === destId) return [fromId];
  const bfs = (ownOnly: boolean): string[] | null => {
    const visited = new Set<string>([fromId]);
    const queue: string[][] = [[fromId]];
    while (queue.length > 0) {
      const path = queue.shift()!;
      const cur = path[path.length - 1];
      for (const link of linksOfSector(graph, cur)) {
        if (link.kind === 'laje' || link.kind === 'trilha') continue;
        const nb = linkOtherEnd(link, cur);
        if (!nb || visited.has(nb)) continue;
        if (ownOnly && state.sectors[nb]?.owner !== faction) continue;
        const nextPath = [...path, nb];
        if (nb === destId) return nextPath;
        visited.add(nb);
        queue.push(nextPath);
      }
    }
    return null;
  };
  return bfs(true) ?? bfs(false) ?? [fromId, destId];
}

function spawnCarregamentoConvoys(state: MorroState, graph: MorroGraph): void {
  state.convoys = state.convoys ?? [];
  for (const faction of activeFactions(state)) {
    const entrada = graph.sectors.find(
      (d) =>
        d.kind === 'entrada' &&
        state.sectors[d.id]?.owner === faction &&
        state.sectors[d.id].occupiedUntilTurn < state.turn,
    );
    if (!entrada) continue;
    const boca =
      graph.sectors.find((d) => d.bocaPrincipal === faction && state.sectors[d.id]?.owner === faction) ??
      graph.sectors.find((d) => d.kind === 'boca' && state.sectors[d.id]?.owner === faction) ??
      entrada;
    const route = findConvoyRoute(state, entrada.id, boca.id, faction, graph);
    const convoy: CarregamentoConvoy = {
      id: `convoy-${state.nextConvoySeq++}`,
      faction,
      sectorId: entrada.id,
      destinationId: boca.id,
      route,
      rifles: 2,
      cash: 55,
      spawnedTurn: state.turn,
    };
    state.convoys.push(convoy);
    state.chronicle.push({
      turn: state.turn,
      day: state.day,
      tod: state.tod,
      kind: 'convoySpawn',
      sectorId: entrada.id,
      faction,
      params: { sector: entrada.name, dest: boca.name },
    });
  }
}

function advanceConvoys(state: MorroState, graph: MorroGraph): void {
  const snapshot = [...(state.convoys ?? [])];
  const keep: CarregamentoConvoy[] = [];
  for (const c of snapshot) {
    // If sector flipped to rival (without explicit ambush), convoy is intercepted automatically!
    const curSt = state.sectors[c.sectorId];
    if (curSt && curSt.owner && curSt.owner !== c.faction) {
      seizeConvoy(state, c.id, curSt.owner, graph);
      continue;
    }
    // Deliver if already at destination
    if (c.sectorId === c.destinationId || c.route.length <= 1) {
      deliverConvoy(state, c, graph);
      continue;
    }
    const nextSector = c.route[1];
    const nextSt = state.sectors[nextSector];
    if (nextSt && nextSt.owner === c.faction && nextSt.occupiedUntilTurn < state.turn) {
      c.sectorId = nextSector;
      c.route = c.route.slice(1);
      if (c.sectorId === c.destinationId || c.route.length <= 1) {
        deliverConvoy(state, c, graph);
        continue;
      }
    }
    keep.push(c);
  }
  state.convoys = keep;
}

function deliverConvoy(state: MorroState, convoy: CarregamentoConvoy, graph: MorroGraph): void {
  const destDef = sectorDefById(graph, convoy.sectorId);
  state.factions[convoy.faction].cash += convoy.cash;
  state.pendingConvoyLoot = state.pendingConvoyLoot ?? [];
  state.pendingConvoyLoot.push({
    turn: state.turn,
    faction: convoy.faction,
    sectorId: convoy.sectorId,
    sectorName: destDef.name,
    rifles: convoy.rifles,
    how: 'convoy',
  });
  state.chronicle.push({
    turn: state.turn,
    day: state.day,
    tod: state.tod,
    kind: 'convoyArrived',
    sectorId: convoy.sectorId,
    faction: convoy.faction,
    params: { sector: destDef.name, rifles: convoy.rifles, cash: convoy.cash },
  });
}

function resolveMadrugadaOperacoes(state: MorroState, graph: MorroGraph): void {
  const hot = graph.sectors
    .map((d) => ({ def: d, st: state.sectors[d.id] }))
    .filter(({ st }) => st.owner !== null && st.occupiedUntilTurn < state.turn && st.heat >= 60)
    .sort((a, b) => b.st.heat - a.st.heat);

  const maxOps = state.atencao >= 45 ? 3 : state.atencao >= 20 ? 2 : 1;
  const targets = hot.slice(0, maxOps);

  for (const { def, st } of targets) {
    const owner = st.owner!;
    const here = squadsInSector(state, def.id, owner);

    // Extreme Heat (90+) triggers multi-turn Ocupação freeze!
    if (st.heat >= 90) {
      st.occupiedUntilTurn = state.turn + 4;
      st.owner = null;
      st.heat = 40;
      const retreat = neighborsOf(graph, def.id).find((nb) => state.sectors[nb]?.owner === owner);
      for (const sq of here) {
        if (retreat) sq.sectorId = retreat;
        else sq.strength = 0;
      }
      state.squads = state.squads.filter((sq) => sq.strength > 0);
      state.chronicle.push({
        turn: state.turn,
        day: state.day,
        tod: state.tod,
        kind: 'ocupacao',
        sectorId: def.id,
        faction: owner,
        params: { sector: def.name },
      });
      continue;
    }

    // Standard Operação: resolve owner's posture (entocar / dispersar / segurar)
    const posture = st.operacaoPosture;
    if (posture === 'entocar') {
      // Squads hide and skip next turn; high Comunidade protects them.
      for (const sq of here) sq.entocadoUntilTurn = state.turn + 1;
      st.heat = clamp(st.heat - 22, 0, 100);
      st.comunidade = clamp(st.comunidade - 4, 0, 100);
    } else if (posture === 'dispersar') {
      const retreat = neighborsOf(graph, def.id).find((nb) => state.sectors[nb]?.owner === owner);
      for (const sq of here) {
        if (retreat) sq.sectorId = retreat;
      }
      state.factions[owner].manpower = Math.max(0, state.factions[owner].manpower - 1);
      st.heat = clamp(st.heat - 18, 0, 100);
      st.comunidade = clamp(st.comunidade - 5, 0, 100);
    } else {
      // Segurar: stand ground against the armored push -> big Heat/Comunidade cost, +Respeito, risk 1 squad
      st.heat = clamp(st.heat + 12, 0, 100);
      st.comunidade = clamp(st.comunidade - 12, 0, 100);
      state.factions[owner].respeito = clamp(state.factions[owner].respeito + 8, 0, 100);
      if (here.length > 1 && nextRand(state) < 0.45) {
        const lostId = here[here.length - 1].id;
        state.squads = state.squads.filter((sq) => sq.id !== lostId);
      }
    }

    state.chronicle.push({
      turn: state.turn,
      day: state.day,
      tod: state.tod,
      kind: 'operacao',
      sectorId: def.id,
      faction: owner,
      params: { sector: def.name, posture },
    });
  }
  recomputeAtencao(state, graph);
}

function resolveManhaEconomy(state: MorroState, graph: MorroGraph): void {
  for (const def of graph.sectors) {
    const st = state.sectors[def.id];
    if (!st.owner || st.occupiedUntilTurn >= state.turn) continue;
    const fac = state.factions[st.owner];
    const scarPenalty = st.scarCells.length > 0 ? 0.8 : 1;
    const comMult = st.comunidade >= 70 ? 1.15 : st.comunidade < 25 ? 0.5 : st.comunidade < 50 ? 0.75 : 1;
    fac.cash += Math.round(def.yieldCash * scarPenalty);
    fac.manpower += Math.max(0, Math.round(def.yieldManpower * comMult));
  }
  // Upkeep: small per-squad maintenance, plus readiness recovery
  for (const f of activeFactions(state)) {
    const count = state.squads.filter((q) => q.faction === f).length;
    state.factions[f].cash = Math.max(0, state.factions[f].cash - count * 8);
  }
  for (const sq of state.squads) {
    sq.strength = clamp(sq.strength + 0.25, 0, 1);
  }
  // Every third Manhã: Carregamento convoys arrive at controlled Entradas (§5.10)
  if (state.day % CONVOY_INTERVAL_DAYS === 0) {
    spawnCarregamentoConvoys(state, graph);
  }
}

function checkVictory(state: MorroState, graph: MorroGraph, isManha: boolean): MorroState['win'] {
  const alive = activeFactions(state);
  const held = (f: FactionId) => graph.sectors.filter((s) => state.sectors[s.id].owner === f).length;

  // 1. Domínio: the last crew standing, or one crew holding every Boca Principal
  if (alive.length === 1 && state.factionOrder.length > 1) return { winner: alive[0], reason: 'dominio', turn: state.turn };
  const bocas = graph.sectors.filter((s) => s.bocaPrincipal !== undefined);
  for (const f of alive) {
    if (bocas.length > 0 && bocas.every((b) => state.sectors[b.id].owner === f)) {
      return { winner: f, reason: 'dominio', turn: state.turn };
    }
  }

  // 2. Dono do Morro: hold the Topo + the graph's target across 2 consecutive Manhãs
  if (isManha) {
    const topoId = topoIdOf(graph);
    const topoOwner = topoId ? state.sectors[topoId]?.owner ?? null : null;
    const target = donoTargetOf(graph);
    for (const f of alive) {
      if (topoOwner === f && held(f) >= target) {
        state.factions[f].donoStreak++;
        if (state.factions[f].donoStreak >= DONO_STREAK_TARGET) {
          return { winner: f, reason: 'donoDoMorro', turn: state.turn };
        }
      } else {
        state.factions[f].donoStreak = 0;
      }
    }
  }

  // 3. Turn limit -> Respeito (must average Comunidade >= 50 to qualify, else highest sectors); ties go first in order
  if (state.turn > state.maxTurns && alive.length > 0) {
    const score = (f: FactionId) => {
      const owned = graph.sectors.filter((s) => state.sectors[s.id].owner === f);
      const avgCom = owned.length
        ? owned.reduce((a, s) => a + state.sectors[s.id].comunidade, 0) / owned.length
        : 0;
      const eligible = avgCom >= 50 ? 1000 : 0;
      return eligible + state.factions[f].respeito * 10 + owned.length;
    };
    let winner = alive[0];
    for (const f of alive) if (score(f) > score(winner)) winner = f;
    return { winner, reason: 'respeito', turn: state.turn };
  }

  return null;
}

/** Deterministic FNV-1a hash of the strategic state (mirrors Battle.hash()). */
export function hashMorroState(state: MorroState): number {
  const s = JSON.stringify(state);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** JSON round-trip helpers for B8 (`idb-keyval` persistence). */
export function serializeMorroState(state: MorroState): string {
  return JSON.stringify(state);
}

export function deserializeMorroState(raw: string): MorroState {
  return migrateMorroState(JSON.parse(raw) as MorroState);
}

/** Bring a save from any earlier build up to date (in place). Pre-E1 saves are the two-way Ladeira Torta. */
export function migrateMorroState(parsed: MorroState): MorroState {
  parsed.graphId = parsed.graphId ?? MORRO_LADEIRA_TORTA.id;
  parsed.factionOrder = parsed.factionOrder ?? ['bonde', 'firma'];
  parsed.convoys = parsed.convoys ?? [];
  parsed.pendingConvoyLoot = parsed.pendingConvoyLoot ?? [];
  parsed.nextConvoySeq = parsed.nextConvoySeq ?? 1;
  for (const f of FACTIONS) {
    const fac = (parsed.factions[f] = parsed.factions[f] ?? newFactionState(f, 0, 0, 50));
    fac.vengeanceUntilTurn = fac.vengeanceUntilTurn ?? 0;
    fac.eliminatedTurn = fac.eliminatedTurn ?? 0;
    fac.grudge = fac.grudge ?? {};
    parsed.pendingOrders[f] = parsed.pendingOrders[f] ?? [];
    parsed.ordersSubmitted[f] = parsed.ordersSubmitted[f] ?? false;
  }
  for (const st of Object.values(parsed.sectors)) {
    st.baileUntilTurn = st.baileUntilTurn ?? 0;
  }
  return parsed;
}
