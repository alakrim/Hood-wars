/**
 * Pure deterministic strategic AI opponent (design bible §5, M1).
 * Uses ONLY `computeIntel(state, faction)` — never peeks at fogged enemy sectors.
 * Seeded integer PRNG only (no platform RNG, no DOM, no three.js).
 */

import { Rng } from '../rng';
import type { KitId } from '../types';
import {
  arregoCost,
  availableSquadsInSector,
  baqueCap,
  computeIntel,
  COSTS,
  sectorsHeld,
  validateOrder,
} from './engine';
import { graphOf, setupOf } from './graphs';
import { linkOtherEnd, linksOfSector, sectorDefById } from './morro';
import type { AiPersonalityId, FactionId, MorroGraph, MorroState, StrategicOrder } from './types';

const RECRUIT_ROTATION: readonly KitId[] = ['contencao', 'cria', 'barricadeiro', 'olheiro'];

/**
 * E1 · How a crew thinks. Every knob is added to (or scales) the M1 opponent's own scoring, so `classic` with all
 * zeros is that opponent exactly.
 */
export interface AiPersonality {
  /** Added to every Baque's score before the cut (negative = picks its fights). */
  boldness: number;
  /** Score per point of grudge against the target's owner. */
  grudgeWeight: number;
  /** Not worth the trouble: a crew this small (≤ `smallCrew` sectors) that never hit us. */
  smallCrewPenalty: number;
  smallCrew: number;
  /** Keep the biggest crew on the morro in check. */
  leaderBonus: number;
  /** Extra for empty ground. */
  neutralBonus: number;
  /** Extra for a rival Carregamento. */
  convoyBonus: number;
  /** Squads kept home on a border sector, on top of the M1 rule. */
  keepHome: number;
  /** Recruit while under `squadBase + held × squadPerSector` squads. */
  squadBase: number;
  squadPerSector: number;
  recruit: readonly KitId[];
}

export const AI_PERSONALITIES: Record<AiPersonalityId, AiPersonality> = {
  classic: {
    boldness: 0, grudgeWeight: 0, smallCrewPenalty: 0, smallCrew: 0, leaderBonus: 0, neutralBonus: 0, convoyBonus: 0,
    keepHome: 0, squadBase: 9, squadPerSector: 0, recruit: RECRUIT_ROTATION,
  },
  /** A Firma: patient, protects the avenue and its money, leans on whoever grows too big. */
  milicia: {
    boldness: 0, grudgeWeight: 0.6, smallCrewPenalty: 34, smallCrew: 4, leaderBonus: 16, neutralBonus: 0,
    convoyBonus: 10, keepHome: 1, squadBase: 7, squadPerSector: 0.75,
    recruit: ['contencao', 'contencao', 'barricadeiro', 'cria', 'olheiro'],
  },
  /** A Velha Guarda: the morro is theirs; it rarely comes down, and it never forgets. */
  territorial: {
    boldness: -4, grudgeWeight: 1.2, smallCrewPenalty: 40, smallCrew: 4, leaderBonus: 8, neutralBonus: -6,
    convoyBonus: 0, keepHome: 2, squadBase: 7, squadPerSector: 0.9,
    recruit: ['contencao', 'barricadeiro', 'olheiro', 'cria'],
  },
  /** O Bonde Novo: takes first, holds later. */
  expansionista: {
    boldness: 0, grudgeWeight: 0.4, smallCrewPenalty: 20, smallCrew: 3, leaderBonus: 0, neutralBonus: 6,
    convoyBonus: 5, keepHome: 0, squadBase: 6, squadPerSector: 0.6,
    recruit: ['cria', 'contencao', 'cria', 'olheiro'],
  },
  /** A Turma do Areal: small, quick, goes for the soft spot and the Carregamento. */
  oportunista: {
    boldness: 0, grudgeWeight: 0.8, smallCrewPenalty: 0, smallCrew: 0, leaderBonus: 0, neutralBonus: 4,
    convoyBonus: 25, keepHome: 0, squadBase: 4, squadPerSector: 0.8,
    recruit: ['cria', 'olheiro', 'contencao', 'cria'],
  },
};

/** RNG salt per crew (bonde and firma keep M1's). */
const AI_SALT: Record<FactionId, number> = {
  bonde: 0x10101,
  firma: 0x51f15e,
  areal: 0x2a3e41,
  novo: 0x40b0e0,
  velha: 0x7e1a6a,
};

export function personalityOf(graph: MorroGraph, faction: FactionId): AiPersonality {
  const id = setupOf(graph).factions.find((f) => f.id === faction)?.personality ?? 'classic';
  return AI_PERSONALITIES[id];
}

/**
 * Plan a full turn of valid secret orders for `faction`.
 * Deterministic for a given `(state, faction)`.
 */
export function planAiOrders(
  state: MorroState,
  faction: FactionId,
  graph: MorroGraph = graphOf(state),
): StrategicOrder[] {
  if (state.phase !== 'orders' || state.factions[faction].eliminatedTurn) return [];
  const rng = new Rng((state.seed ^ (state.turn * 2654435761) ^ AI_SALT[faction]) >>> 0);
  const intel = computeIntel(state, faction, graph);
  const persona = personalityOf(graph, faction);
  const isEnemy = (owner: FactionId | null): owner is FactionId => owner !== null && owner !== faction;
  const orders: StrategicOrder[] = [];

  const tryPush = (o: StrategicOrder): boolean => {
    if (!validateOrder(state, o, orders, graph).ok) return false;
    orders.push(o);
    return true;
  };

  const ownedIds = graph.sectors
    .map((d) => d.id)
    .filter((id) => state.sectors[id].owner === faction && state.sectors[id].occupiedUntilTurn < state.turn);

  // 1. Set Operação posture on hot sectors (prefer Entocar when Comunidade is solid, else Dispersar)
  for (const id of ownedIds) {
    const st = state.sectors[id];
    if (st.heat >= 55) {
      const posture = st.comunidade >= 55 ? 'entocar' : 'dispersar';
      if (st.operacaoPosture !== posture) {
        tryPush({ type: 'operacaoPosture', faction, sectorId: id, posture });
      }
    }
  }

  // 2. Heat & Comunidade care: Arrego before Operação threshold, Mutirão when Comunidade dips
  const hottest = [...ownedIds]
    .filter((id) => state.sectors[id].heat >= 56)
    .sort((a, b) => state.sectors[b].heat - state.sectors[a].heat);
  if (hottest.length > 0 && state.factions[faction].cash >= arregoCost(state) + 30) {
    tryPush({ type: 'arrego', faction, sectorId: hottest[0] });
  }

  const distrusted = [...ownedIds]
    .filter((id) => state.sectors[id].comunidade < 48)
    .sort((a, b) => state.sectors[a].comunidade - state.sectors[b].comunidade);
  if (distrusted.length > 0 && state.factions[faction].cash >= COSTS.mutirao + 35) {
    tryPush({ type: 'mutirao', faction, sectorId: distrusted[0] });
  }

  // 2b. Throw a Baile on an owned Quadra during tarde/noite for cash, trust, manpower & a protected turn
  if (state.tod === 'tarde' || state.tod === 'noite') {
    const quadraId = ownedIds.find((id) => {
      const def = sectorDefById(graph, id);
      const st = state.sectors[id];
      return def.kind === 'quadra' && st.baileUntilTurn < state.turn && st.heat < 48;
    });
    if (quadraId && state.factions[faction].cash >= COSTS.baile) {
      tryPush({ type: 'baile', faction, sectorId: quadraId });
    }
  }

  // 2c. Opportunistic Denúncia on a visible hot rival sector when flush with cash and trust
  const avgOwnCom = ownedIds.length
    ? ownedIds.reduce((a, id) => a + state.sectors[id].comunidade, 0) / ownedIds.length
    : 40;
  if (state.factions[faction].cash >= COSTS.denuncia + 70 && avgOwnCom >= 58) {
    const snitchTarget = graph.sectors.find((d) => {
      const st = state.sectors[d.id];
      const info = intel[d.id];
      return (
        isEnemy(st.owner) &&
        st.occupiedUntilTurn < state.turn &&
        info?.squadCountMin !== null &&
        info.heatVisible &&
        st.heat >= 38 &&
        st.heat <= 75
      );
    });
    if (snitchTarget) {
      tryPush({ type: 'denuncia', faction, sectorId: snitchTarget.id });
    }
  }

  // 3. Recruit squads on Boca / Quadra / Residencial while short-handed (M1: under 9)
  const mySquadCount = state.squads.filter((q) => q.faction === faction).length;
  const squadCap = Math.floor(persona.squadBase + ownedIds.length * persona.squadPerSector);
  if (mySquadCount < squadCap && ownedIds.length > 0) {
    const recruitHub =
      ownedIds.find((id) => sectorDefById(graph, id).bocaPrincipal === faction) ??
      ownedIds.find((id) => state.sectors[id].comunidade >= 50) ??
      ownedIds[0];
    const kit = persona.recruit[(state.turn + mySquadCount) % persona.recruit.length];
    tryPush({ type: 'recruit', faction, sectorId: recruitHub, kit });
  }

  // 4. Build Puxadinho on rich frontline sectors when flush with cash
  if (state.factions[faction].cash >= COSTS.puxadinho + 90) {
    const fort = ownedIds.find(
      (id) => state.sectors[id].puxadinho < 2 && (sectorDefById(graph, id).kind === 'boca' || sectorDefById(graph, id).tier >= 2),
    );
    if (fort) tryPush({ type: 'puxadinho', faction, sectorId: fort });
  }

  // 5. Evaluate candidate Baques & Convoy Ambushes (up to the crew's Baque cap)
  interface Candidate {
    from: string;
    to: string;
    linkId: string;
    squadIds: string[];
    convoyId?: string;
    score: number;
  }
  const candidates: Candidate[] = [];
  const usedSquads = new Set<string>();
  const rivalConvoys = (state.convoys ?? []).filter(
    (c) => c.faction !== faction && intel[c.sectorId]?.squadCountMin !== null,
  );
  // Who matters on this morro: the size of every crew, and the biggest one.
  const size: Partial<Record<FactionId, number>> = {};
  let leader: FactionId | null = null;
  for (const f of state.factionOrder) {
    if (state.factions[f].eliminatedTurn) continue;
    size[f] = sectorsHeld(state, f, graph);
    if (f !== faction && (leader === null || (size[f] ?? 0) > (size[leader] ?? 0))) leader = f;
  }
  const grudge = state.factions[faction].grudge ?? {};

  for (const from of ownedIds) {
    const avail = availableSquadsInSector(state, from, faction);
    // Keep at least 1 squad at home if this is our Boca Principal or borders a hostile sector
    const border = persona.keepHome > 0 && linksOfSector(graph, from).some((l) => isEnemy(state.sectors[linkOtherEnd(l, from) ?? '']?.owner ?? null));
    const keepHome = (sectorDefById(graph, from).bocaPrincipal === faction ? 1 : avail.length > 2 ? 1 : 0) + (border ? persona.keepHome : 0);
    if (avail.length - keepHome <= 0) continue;

    for (const link of linksOfSector(graph, from)) {
      const to = linkOtherEnd(link, from);
      if (!to) continue;
      const toSt = state.sectors[to];
      if (toSt.owner === faction || toSt.occupiedUntilTurn >= state.turn) continue;

      const eligible = avail.filter((sq) => link.kind !== 'laje' || sq.kit === 'cria' || sq.kit === 'olheiro');
      const maxSend = Math.min(link.cap, Math.max(0, eligible.length - keepHome));
      if (maxSend <= 0) continue;

      const info = intel[to];
      const estDef = info?.squadCountMax ?? 2;
      const toDef = sectorDefById(graph, to);
      const convoyHere = rivalConvoys.find((c) => c.sectorId === to);

      let score = 0;
      if (toSt.owner === null) score += 40; // Neutral expansion is high-value & low-risk
      if (toDef.kind === 'topo') score += 35;
      if (toDef.kind === 'mirante') score += 22;
      if (toDef.bocaPrincipal !== undefined && toDef.bocaPrincipal !== faction) score += 30;
      if (toDef.kind === 'boca') score += 18;
      if (link.kind === 'trilha') score += 15; // Uphill raid advantage!
      if (convoyHere) score += 45; // High-value Carregamento ambush!
      if (toSt.baileUntilTurn >= state.turn) score -= 90; // Respect proceder — don't raid a Baile!
      if (state.tod === 'tarde' && toDef.kind === 'instituicao') score -= 25; // Avoid brutal daytime trust hit
      if (isEnemy(toSt.owner)) {
        score += (maxSend - estDef) * 18;
        const owner = toSt.owner;
        const g = grudge[owner] ?? 0;
        score += g * persona.grudgeWeight;
        if (persona.smallCrewPenalty && (size[owner] ?? 0) <= persona.smallCrew && g < 10) score -= persona.smallCrewPenalty;
        if (owner === leader) score += persona.leaderBonus;
      } else if (toSt.owner === null) {
        score += persona.neutralBonus;
      }
      if (convoyHere) score += persona.convoyBonus;
      score += persona.boldness;
      score += rng.range(0, 6);

      if (score > 0 && (toSt.owner === null || convoyHere || maxSend >= Math.max(1, estDef))) {
        candidates.push({
          from,
          to,
          linkId: link.id,
          squadIds: eligible.slice(0, maxSend).map((s) => s.id),
          convoyId: convoyHere?.id,
          score,
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const maxBaques = baqueCap(state, faction, graph);
  let baques = 0;
  const targeted = new Set<string>();
  for (const c of candidates) {
    if (baques >= maxBaques) break;
    if (targeted.has(c.to)) continue;
    const freeIds = c.squadIds.filter((id) => !usedSquads.has(id));
    if (freeIds.length === 0) continue;
    const order: StrategicOrder = c.convoyId
      ? { type: 'ambush', faction, from: c.from, convoyId: c.convoyId, linkId: c.linkId, squadIds: freeIds }
      : { type: 'baque', faction, from: c.from, to: c.to, linkId: c.linkId, squadIds: freeIds };
    if (tryPush(order)) {
      for (const id of freeIds) usedSquads.add(id);
      targeted.add(c.to);
      baques++;
    }
  }

  // 6. Reinforce frontline sectors from safe rear sectors (move 1 spare squad forward)
  for (const from of ownedIds) {
    const hasEnemyNeighbor = linksOfSector(graph, from).some((l) => {
      const nb = linkOtherEnd(l, from);
      return nb ? state.sectors[nb].owner !== faction : false;
    });
    if (hasEnemyNeighbor) continue;
    const spare = availableSquadsInSector(state, from, faction).filter((s) => !usedSquads.has(s.id));
    if (spare.length <= 1) continue;

    for (const link of linksOfSector(graph, from)) {
      const to = linkOtherEnd(link, from);
      if (!to || state.sectors[to].owner !== faction) continue;
      const toIsFront = linksOfSector(graph, to).some((l2) => {
        const nb2 = linkOtherEnd(l2, to);
        return nb2 ? state.sectors[nb2].owner !== faction : false;
      });
      if (!toIsFront) continue;
      const candidate = spare.find((sq) => link.kind !== 'laje' || sq.kit === 'cria' || sq.kit === 'olheiro');
      if (candidate && tryPush({ type: 'move', faction, from, to, linkId: link.id, squadIds: [candidate.id] })) {
        usedSquads.add(candidate.id);
        break;
      }
    }
  }

  return orders;
}
