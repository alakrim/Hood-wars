/**
 * C2 · The tactical↔strategic bridge (pure, deterministic sim code: no DOM, no three, no unseeded chance).
 *
 * The morro decides who goes up the hill; the battle has to be fought by exactly those people. These helpers fit
 * the strategic squads of a Confronto onto a template `Plan`'s anchors (kit first), carry the right heroes, read
 * back which squads walked away, keep heroes attached to squads on the morro, and sum the morale the Arsenal and the
 * mural give each side.
 */

import type { Battle, BattleResult } from '../battle';
import type { HeroDef, KitId, Plan, ScheduledCall, Side, SquadPlan } from '../types';
import { KITS } from '../../content/kits';
import { arsenalMoraleDelta, type ArsenalState, type WeaponCatalogInput } from './arsenal';
import type { AtkTemplateId } from '../../content/plans';
import type { ConfrontoBrief, FactionId, LinkKind, MorroState, StrategicSquad } from './types';

/** The way the attackers come up decides which plan they run (C2). */
export const ATTACK_BY_LINK: Record<LinkKind, AtkTemplateId> = {
  acesso: 'escadaria',
  beco: 'becos',
  pinguela: 'becos',
  laje: 'lajes',
  trilha: 'becos',
};

/** What the bridge needs from a strategic squad. */
export interface BridgeSquad {
  id: string;
  kit: KitId;
  heroes: readonly HeroDef[];
}

export interface SquadsPlan {
  plan: Plan;
  /** Tactical squad id → strategic squad id. Template holdouts (an empty garrison) have no entry. */
  squadMap: Record<string, string>;
}

/** Mural resolve: +2 starting morale per fallen defender of this faction painted on the sector's walls, up to +6. */
export const MURAL_MORALE_PER_VULGO = 2;
export const MURAL_MORALE_CAP = 6;

const climber = (k: KitId) => KITS[k].climber;
/** A squad can hold a template slot if it can get to the anchor: only climbers take a climber's laje. */
const fits = (kit: KitId, slot: SquadPlan) => slot.kit === kit || climber(kit) || !climber(slot.kit);

function copySlot(slot: SquadPlan, sq: BridgeSquad, heroes: HeroDef[], id = slot.id, reserve = !!slot.reserve): SquadPlan {
  const out: SquadPlan = {
    id,
    kit: sq.kit,
    anchor: slot.anchor,
    facing: slot.facing,
    posture: slot.posture,
    heroes,
  };
  if (slot.trigger) out.trigger = { ...slot.trigger };
  if (reserve) out.reserve = true;
  if (slot.barricadeCell !== undefined && sq.kit === 'barricadeiro') out.barricadeCell = slot.barricadeCell;
  return out;
}

/**
 * Fit the squads a faction actually committed onto a template plan.
 *
 * - `main` squads take the template's standing slots: the same kit first, then any slot they can reach. Overflow
 *   goes to the template's reserve slots (they arrive on Reforço), then to extra reserve squads.
 * - `reserves` (Prontidão from next door) take reserve slots the same way. If nobody stands in the sector, the first
 *   reserve to arrive holds the line instead.
 * - Heroes ride with their own squad. `heroFor` resolves each to its battle self (level, perks, wounds) or `null`
 *   when they can't fight this turn; nobody appears twice.
 * - An empty garrison keeps the template's first squad as holdouts (no heroes, not mapped back).
 * - Schedule calls aimed at a dropped slot are dropped; a plan with reserves always has a Reforço call.
 */
export function planFromSquads(
  base: Plan,
  main: readonly BridgeSquad[],
  reserves: readonly BridgeSquad[] = [],
  heroFor: (h: HeroDef) => HeroDef | null = (h) => h,
): SquadsPlan {
  let mainList = [...main];
  let resList = [...reserves];
  if (mainList.length === 0 && resList.length > 0) {
    mainList = [resList[0]];
    resList = resList.slice(1);
  }

  const standing = base.squads.filter((s) => !s.reserve);
  const reserveSlots = base.squads.filter((s) => s.reserve);
  if (mainList.length === 0) {
    const hold = standing[0] ?? base.squads[0];
    const squads = hold ? [copySlot(hold, { id: hold.id, kit: hold.kit, heroes: [] }, [], hold.id, false)] : [];
    return { plan: { side: base.side, squads, schedule: filterSchedule(base.schedule, squads) }, squadMap: {} };
  }

  const seenHeroes = new Set<string>();
  const heroesOf = (sq: BridgeSquad): HeroDef[] => {
    const out: HeroDef[] = [];
    for (const h of sq.heroes) {
      if (seenHeroes.has(h.id) || out.length >= KITS[sq.kit].squadSize) continue;
      const def = heroFor(h);
      if (!def) continue;
      seenHeroes.add(h.id);
      out.push(def);
    }
    return out;
  };

  const taken = new Set<SquadPlan>();
  const assigned = new Map<SquadPlan, BridgeSquad>();
  const extras: Array<{ slot: SquadPlan; sq: BridgeSquad }> = [];

  /** Pass 1 takes the same kit; pass 2 any slot the kit can reach. */
  const place = (list: BridgeSquad[], pools: SquadPlan[][]): BridgeSquad[] => {
    let left = list;
    for (const pool of pools) {
      for (const exact of [true, false]) {
        const next: BridgeSquad[] = [];
        for (const sq of left) {
          const slot = pool.find((p) => !taken.has(p) && (exact ? p.kit === sq.kit : fits(sq.kit, p)));
          if (slot) {
            taken.add(slot);
            assigned.set(slot, sq);
          } else next.push(sq);
        }
        left = next;
      }
    }
    return left;
  };

  const mainLeft = place(mainList, [standing, reserveSlots]);
  const resLeft = place(resList, [reserveSlots]);
  let extraN = 0;
  for (const sq of [...mainLeft, ...resLeft]) {
    const like = base.squads.find((p) => p.kit === sq.kit) ?? base.squads.find((p) => fits(sq.kit, p)) ?? base.squads[0];
    if (!like) continue;
    extras.push({ slot: like, sq });
  }

  const squads: SquadPlan[] = [];
  const squadMap: Record<string, string> = {};
  const used = new Set(base.squads.map((s) => s.id));
  for (const slot of base.squads) {
    const sq = assigned.get(slot);
    if (!sq) continue;
    squads.push(copySlot(slot, sq, heroesOf(sq)));
    squadMap[slot.id] = sq.id;
  }
  for (const { slot, sq } of extras) {
    let id = `x${++extraN}`;
    while (used.has(id)) id = `x${++extraN}`;
    used.add(id);
    squads.push(copySlot(slot, sq, heroesOf(sq), id, true));
    squadMap[id] = sq.id;
  }

  const schedule = filterSchedule(base.schedule, squads);
  if (squads.some((s) => s.reserve) && !schedule.some((c) => c.do === 'reforco')) {
    schedule.push({ when: 'pontoContested', do: 'reforco' });
  }
  return { plan: { side: base.side, squads, schedule }, squadMap };
}

function filterSchedule(schedule: readonly ScheduledCall[] | undefined, squads: readonly SquadPlan[]): ScheduledCall[] {
  const ids = new Set(squads.map((s) => s.id));
  return (schedule ?? []).filter((c) => !c.squad || ids.has(c.squad)).map((c) => ({ ...c }));
}

/**
 * Which of a side's committed strategic squads walked away from the battle: any of theirs still standing, run off,
 * dragged out or never called up. Soldiers left down on the ground only count for the side that kept the block.
 * Committed squads that never took the field (left unplaced in deploy) were never in danger. The winner always
 * keeps at least one squad.
 */
export function survivingSquadIds(
  battle: Battle,
  result: BattleResult,
  side: Side,
  squadMap: Record<string, string>,
  committed: readonly string[],
): string[] {
  const won = result.winner === side;
  const fought = new Set<string>();
  const alive = new Set<string>();
  for (const q of battle.squads) {
    if (q.side !== side) continue;
    const sid = squadMap[q.id];
    if (!sid) continue;
    fought.add(sid);
    const standing = q.soldiers.some((id) => {
      const st = battle.soldiers[id].status;
      return st === 'active' || st === 'fled' || st === 'evacuated' || st === 'reserve' || (st === 'downed' && won);
    });
    if (standing) alive.add(sid);
  }
  const out = committed.filter((id) => alive.has(id) || !fought.has(id));
  if (won && out.length === 0 && committed.length > 0) out.push(committed[0]);
  return out;
}

/** A living hero of the roster, as the morro needs to know them. */
export interface LivingHero {
  def: HeroDef;
  faction: FactionId;
}

/**
 * Keep heroes and squads honest on the morro (mutates `state.squads`): the dead, the taken and those who walked
 * away leave their squads; every living hero rides with exactly one squad of their faction (a squad wiped out
 * under a hero who got out sends them to the squad with the fewest names, oldest first). Hero defs are refreshed
 * from the roster.
 */
export function syncSquadHeroes(state: MorroState, living: readonly LivingHero[]): void {
  const byId = new Map(living.map((l) => [l.def.id, l]));
  const placed = new Set<string>();
  for (const sq of state.squads) {
    const keep: HeroDef[] = [];
    for (const h of sq.heroes) {
      const l = byId.get(h.id);
      if (!l || l.faction !== sq.faction || placed.has(h.id)) continue;
      placed.add(h.id);
      keep.push(cloneHero(l.def));
    }
    sq.heroes = keep;
  }
  for (const l of living) {
    if (placed.has(l.def.id)) continue;
    let best: StrategicSquad | null = null;
    for (const sq of state.squads) {
      if (sq.faction !== l.faction || sq.heroes.length >= KITS[sq.kit].squadSize) continue;
      if (!best || sq.heroes.length < best.heroes.length) best = sq;
    }
    if (!best) continue;
    best.heroes.push(cloneHero(l.def));
    placed.add(l.def.id);
  }
}

function cloneHero(h: HeroDef): HeroDef {
  return JSON.parse(JSON.stringify(h)) as HeroDef;
}

export interface MoraleBreakdown {
  arsenal: number;
  mural: number;
  total: number;
}

/**
 * Starting morale each side brings to a Confronto: Lendária rifles carried (and faced), plus, for the defenders, the
 * names of their own fallen painted on the walls here.
 */
export function confrontoMorale(
  state: MorroState,
  brief: ConfrontoBrief,
  arsenal: ArsenalState,
  catalog?: WeaponCatalogInput['models'],
): Record<Side, MoraleBreakdown> {
  const atkSerials = brief.atkSquads.map((s) => s.weaponSerial);
  const defSerials = [...brief.defSquads, ...brief.reserveDefSquads].map((s) => s.weaponSerial);
  const atkArs = arsenalMoraleDelta(arsenal, atkSerials, defSerials, catalog);
  const defArs = arsenalMoraleDelta(arsenal, defSerials, atkSerials, catalog);
  const conf = brief.confronto;
  let mural = 0;
  if (conf.defender) {
    const names = new Set<string>();
    for (const e of state.chronicle) {
      if (e.kind === 'mural' && e.sectorId === conf.sectorId && e.faction === conf.defender) names.add(String(e.params.vulgo));
    }
    const painted = (state.sectors[conf.sectorId]?.muralVulgos ?? []).filter((v) => names.has(v)).length;
    mural = Math.min(MURAL_MORALE_CAP, painted * MURAL_MORALE_PER_VULGO);
  }
  return {
    atk: { arsenal: atkArs, mural: 0, total: atkArs },
    def: { arsenal: defArs, mural, total: defArs + mural },
  };
}
