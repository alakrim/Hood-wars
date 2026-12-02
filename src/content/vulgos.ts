import type { SoldierTally } from '../sim/battle';
import type { KitId } from '../sim/types';

/**
 * Vulgos the morro gives you (design bible §9.3): earned from what actually happened, and mostly the
 * embarrassing way, the way real nicknames are. Pure and deterministic: the same tally always earns the same
 * vulgo. Kills are never an input.
 *
 * The names stay Portuguese in both languages (they're names); `vulgo.<id>` holds them with gender agreement, and
 * `vulgo.<id>.why` tells the story in the player's language.
 */

export interface VulgoContext {
  kit: KitId;
  /** The hero's fate in this battle (BattleResult.heroes[].fate). */
  fate: string;
  won: boolean;
}

interface VulgoRule {
  id: string;
  when: (st: SoldierTally, c: VulgoContext) => boolean;
}

const TICKS = 30;

/** In priority order: the first one that fits (and isn't already theirs) is the one the morro remembers. */
export const VULGO_RULES: readonly VulgoRule[] = [
  // dragged out of the fire alive
  { id: 'seteVidas', when: (_st, c) => c.fate === 'ferido' },
  // ran so hard they lost a chinelo
  { id: 'chinelo', when: (st) => st.routed && st.cells >= 15 },
  // stood behind the placa and took it
  { id: 'porta', when: (st) => st.plateHits >= 15 },
  // a dozen rounds past them, not one landed
  { id: 'benzido', when: (st) => st.closeCalls >= 12 && st.hitsTaken === 0 },
  // went back for people
  { id: 'enfermeiro', when: (st) => st.rescues >= 2 },
  // up every ladder and over every gap
  { id: 'lagartixa', when: (st) => st.ladders + st.jumps >= 4 },
  // spent the baque face-down
  { id: 'tapete', when: (st) => st.pinnedTicks >= 15 * TICKS },
  // fires a lot, hits little
  { id: 'pipoca', when: (st) => st.shots >= 40 && st.hits * 5 < st.shots },
  // ran the whole morro (and not away)
  { id: 'maratona', when: (st) => st.cells >= 45 && !st.routed },
  // first shot within five seconds of the start
  { id: 'apressado', when: (st) => st.firstShotTick >= 0 && st.firstShotTick <= 5 * TICKS },
];

export const VULGO_IDS: readonly string[] = VULGO_RULES.map((r) => r.id);

/** The vulgo this battle earns, if any (at most one per battle, never one they already have). */
export function earnVulgo(st: SoldierTally, c: VulgoContext, already: readonly string[]): string | null {
  for (const r of VULGO_RULES) if (!already.includes(r.id) && r.when(st, c)) return r.id;
  return null;
}
