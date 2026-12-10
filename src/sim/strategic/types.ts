/**
 * Pure strategic simulation types (Phase B · M1 Um Morro, design bible §5).
 * No DOM, no three.js, no trig, seeded Rng only.
 */

import type { BattleResult } from '../battle';
import type { MapDef } from '../grid';
import type { AttackEdge, SectorArchetype } from '../mapgen';
import type { HeroDef, KitId, Plan, TimeOfDay } from '../types';

/**
 * Every crew that can hold ground on a morro. A graph's `setup` says which of them play (`MorroState.factionOrder`);
 * the 12-sector Ladeira Torta is the old two-way war, the big Complexo has all five.
 * - `bonde`: Bonde da Ladeira, the player's crew.
 * - `firma`: Firma do Valão, the milícia.
 * - `areal`: Turma do Areal, a small crew next door.
 * - `novo`: Bonde Novo, young and hungry.
 * - `velha`: Velha Guarda, the old crew on the high morro.
 */
export type FactionId = 'bonde' | 'firma' | 'areal' | 'novo' | 'velha';
export const FACTIONS: readonly FactionId[] = ['bonde', 'firma', 'areal', 'novo', 'velha'];

/** How an AI crew thinks (E1). `classic` is the M1 opponent, unchanged. */
export type AiPersonalityId = 'classic' | 'milicia' | 'territorial' | 'expansionista' | 'oportunista';

/** One crew's start on a graph: purse, people, and its squads as `[sectorId, kit, hero index?]`. */
export interface FactionSetup {
  id: FactionId;
  cash: number;
  manpower: number;
  respeito?: number;
  squads: ReadonlyArray<readonly [string, KitId, number?]>;
  personality?: AiPersonalityId;
}

/** How a match on a graph starts and ends. */
export interface GraphSetup {
  /** The crews in play, in turn order (squad ids are numbered in this order). */
  factions: readonly FactionSetup[];
  /** Sectors (with the Topo) to hold across `DONO_STREAK_TARGET` Manhãs for Dono do Morro. */
  donoTarget: number;
  maxTurns: number;
  /** Baques per turn: `base`, +1 for every `perSectors` held, up to `max`. Omitted = the M1 flat cap. */
  baques?: { base: number; perSectors: number; max: number };
}

export type SectorKind =
  | 'entrada'
  | 'boca'
  | 'feira'
  | 'quadra'
  | 'instituicao'
  | 'residencial'
  | 'valao'
  | 'mirante'
  | 'topo';

export type LinkKind = 'acesso' | 'beco' | 'laje' | 'pinguela' | 'trilha';

export interface SectorDef {
  id: string;
  /** Fictional Carioca place name (proper noun; stays Portuguese in both locales). */
  name: string;
  kind: SectorKind;
  /** Mapgen archetype used when generating this sector's tactical diorama. */
  archetype: SectorArchetype;
  /** Optional hand-authored map id ('uma-laje' | 'quadra' | 'valao') when undamaged/base. */
  mapId?: string;
  /** Elevation tier on the hillside (0 = asfalto edge, 4 = summit). */
  tier: number;
  /** 2D hillside coordinates for the B2 3D morro renderer (x left..right, y uphill). */
  pos: readonly [number, number];
  /** Base cash paid each Manhã when held. */
  yieldCash: number;
  /** Base manpower gained each Manhã when held. */
  yieldManpower: number;
  /** Passive Heat added each turn while active. */
  baseHeat: number;
  /** Fixed deterministic diorama seed for this sector. */
  seed: number;
  /** Starting owner in a standard M1 match (null = neutral). */
  startOwner: FactionId | null;
  /** True if this sector is a faction's Boca Principal (Domínio win target). */
  bocaPrincipal?: FactionId;
}

export interface LinkDef {
  id: string;
  a: string;
  b: string;
  kind: LinkKind;
  /** Maximum squads that can cross this link in a single turn. */
  cap: number;
  /** Hidden from rivals until used or revealed by Topo / high Comunidade. */
  hidden?: boolean;
}

export interface MorroGraph {
  id: string;
  name: string;
  sectors: readonly SectorDef[];
  links: readonly LinkDef[];
  setup?: GraphSetup;
}

export type DefTemplateName = 'fechaEntrada' | 'lajesAltas' | 'defesaElastica';
export type OperacaoPosture = 'entocar' | 'dispersar' | 'segurar';
export type IntelLevel = 'none' | 'partial' | 'full';
export type ComunidadeTier = 'fechada' | 'neutra' | 'desconfiada' | 'revoltada';

export interface StrategicSquad {
  id: string;
  faction: FactionId;
  kit: KitId;
  sectorId: string;
  /** Readiness 0..1 (recovers at Manhã when not fighting). */
  strength: number;
  /** Persistent heroes attached to this squad (B3 builds on this). */
  heroes: HeroDef[];
  /** Prontidão: held ready to reinforce adjacent battles via Reforço. */
  prontidao: boolean;
  /** Skipping the next turn (e.g. after Entocar in an Operação). */
  entocadoUntilTurn: number;
  /** Optional serialized rifle id (B4 Arsenal com História). */
  weaponSerial?: string;
}

export interface SectorState {
  id: string;
  owner: FactionId | null;
  /** 0..100 local Heat (Calor). 60+ risks Madrugada Operação; 90+ freezes via Ocupação. */
  heat: number;
  /** 0..100 local Comunidade trust (drives intel, recruitment and X9 leaks). */
  comunidade: number;
  /** Vertical floor upgrades built here (0..2). Inherited by whoever captures the sector. */
  puxadinho: number;
  /** Cell indices scarred by previous battles (passed straight into mapgen). */
  scarCells: number[];
  /** Turn number until which an Ocupação freezes this sector (0 = active). */
  occupiedUntilTurn: number;
  /** Offline Plano de Defesa fallback template. */
  defenseTemplate: DefTemplateName;
  /** Optional player-edited tactical Plano de Defesa. */
  customPlan?: Plan;
  /** `mapDefKey` of the diorama `customPlan` was drawn on (it is ignored on any other layout). */
  customPlanKey?: string;
  /** Vulgos of fallen defender heroes commemorated on walls here (design bible §5.12). */
  muralVulgos: string[];
  /** Chosen posture if an Operação hits this sector at Madrugada. */
  operacaoPosture: OperacaoPosture;
  /** Turn of the last battle in this sector (0 = none). */
  lastBattleTurn: number;
  /** Turn number until which a Quadra Baile protects this sector (0 = none; §5.11). */
  baileUntilTurn: number;
}

export interface FactionState {
  id: FactionId;
  cash: number;
  manpower: number;
  respeito: number;
  /** Consecutive Manhãs holding the Topo + majority threshold (2 = Dono do Morro). */
  donoStreak: number;
  /** Turn until which this faction holds a grudge bonus after a traced enemy Denúncia (§5.8). */
  vengeanceUntilTurn: number;
  /** Turn this crew lost its last sector (0 = still standing). */
  eliminatedTurn: number;
  /** Who hit us and how hard (decays each turn). The AI remembers; a small crew is ignored until it bites. */
  grudge: Partial<Record<FactionId, number>>;
}

export type TurnPhase = 'orders' | 'baque' | 'ended';

export type StrategicOrder =
  | { type: 'move'; faction: FactionId; from: string; to: string; linkId: string; squadIds: string[] }
  | { type: 'baque'; faction: FactionId; from: string; to: string; linkId: string; squadIds: string[] }
  | { type: 'ambush'; faction: FactionId; from: string; convoyId: string; linkId: string; squadIds: string[] }
  | { type: 'prontidao'; faction: FactionId; squadId: string; enabled: boolean }
  | { type: 'recruit'; faction: FactionId; sectorId: string; kit: KitId }
  | { type: 'mutirao'; faction: FactionId; sectorId: string }
  | { type: 'arrego'; faction: FactionId; sectorId: string }
  | { type: 'puxadinho'; faction: FactionId; sectorId: string }
  | { type: 'baile'; faction: FactionId; sectorId: string }
  | { type: 'denuncia'; faction: FactionId; sectorId: string }
  | { type: 'operacaoPosture'; faction: FactionId; sectorId: string; posture: OperacaoPosture };

export interface OrderValidation {
  ok: boolean;
  reason?: string;
}

/** Active Carregamento convoy moving from an Entrada along acessos to a Boca Principal (§5.10). */
export interface CarregamentoConvoy {
  id: string;
  faction: FactionId;
  sectorId: string;
  destinationId: string;
  /** Remaining ordered sector ids including current sector -> destinationId. */
  route: string[];
  rifles: number;
  cash: number;
  spawnedTurn: number;
}

/** Pending rifle shipment delivered or ambushed — drained into ArsenalState by the UI/campaign loop. */
export interface ConvoyWeaponGrant {
  turn: number;
  faction: FactionId;
  sectorId: string;
  sectorName: string;
  rifles: number;
  how: 'convoy' | 'looted';
}

export interface Confronto {
  id: string;
  turn: number;
  tod: TimeOfDay;
  sectorId: string;
  fromSectorId: string;
  linkId: string;
  linkKind: LinkKind;
  attacker: FactionId;
  /** Null when taking a neutral/unclaimed sector (auto-claims if undefended or fights local holdouts). */
  defender: FactionId | null;
  atkSquadIds: string[];
  defSquadIds: string[];
  reserveDefSquadIds: string[];
  attackEdge: AttackEdge;
  seed: number;
  resolved: boolean;
  /** Optional Carregamento convoy being ambushed in this Confronto (§5.10). */
  convoyId?: string;
}

/**
 * Snapshot handed from the strategic layer into tactical deploy/battle.
 * Bridges B1 strategic state to existing tactical `Battle` + `mapgen`.
 */
export interface ConfrontoBrief {
  confronto: Confronto;
  mapDef: MapDef;
  tod: TimeOfDay;
  seed: number;
  atkSquads: StrategicSquad[];
  defSquads: StrategicSquad[];
  reserveDefSquads: StrategicSquad[];
  defTemplate: DefTemplateName;
  defCustomPlan?: Plan;
  puxadinho: number;
  scarCells: number[];
  attackEdge: AttackEdge;
  intelLevel: IntelLevel;
  /** True if attacker gets the uphill surprise edge (Trilha da Mata). */
  uphillRaid: boolean;
}

export interface ConfrontoResolution {
  confrontoId: string;
  /** Null when local holdouts beat the attacker off a neutral sector. */
  winner: FactionId | null;
  sectorCaptured: boolean;
  heatAdded: number;
  comunidadeDelta: number;
  atkLost: number;
  defLost: number;
}

export interface SectorIntel {
  sectorId: string;
  owner: FactionId | null;
  /** Visible troop count band: exact if own/high-intel, range if adjacent/Topo, null if blind. */
  squadCountMin: number | null;
  squadCountMax: number | null;
  exactSquads: number | null;
  heatVisible: boolean;
  operacaoWarning: boolean;
  intelLevel: IntelLevel;
}

export interface ChronicleEntry {
  turn: number;
  day: number;
  tod: TimeOfDay;
  kind:
    | 'capture'
    | 'held'
    | 'operacao'
    | 'ocupacao'
    | 'mutirao'
    | 'puxadinho'
    | 'mural'
    | 'denuncia'
    | 'denunciaTraced'
    | 'convoySpawn'
    | 'convoyArrived'
    | 'convoyAmbushed'
    | 'baile'
    | 'baileBroken'
    | 'eliminated'
    | 'victory';
  sectorId?: string;
  faction?: FactionId;
  params: Record<string, string | number>;
}

export type WinReason = 'donoDoMorro' | 'dominio' | 'respeito';

export interface WinResult {
  winner: FactionId;
  reason: WinReason;
  turn: number;
}

export interface MorroState {
  /** The `MorroGraph` this match is played on (legacy saves: `'ladeira-torta'`). */
  graphId: string;
  /** The crews in play, in turn order. Every `FactionId` has a `factions` entry; only these play. */
  factionOrder: FactionId[];
  seed: number;
  rngState: number;
  turn: number;
  day: number;
  tod: TimeOfDay;
  phase: TurnPhase;
  maxTurns: number;
  atencao: number;
  factions: Record<FactionId, FactionState>;
  sectors: Record<string, SectorState>;
  squads: StrategicSquad[];
  convoys: CarregamentoConvoy[];
  pendingConvoyLoot: ConvoyWeaponGrant[];
  nextSquadSeq: number;
  nextConfrontoSeq: number;
  nextConvoySeq: number;
  pendingOrders: Record<FactionId, StrategicOrder[]>;
  ordersSubmitted: Record<FactionId, boolean>;
  confrontos: Confronto[];
  chronicle: ChronicleEntry[];
  win: WinResult | null;
}

export interface ApplyBattleInput {
  confrontoId: string;
  result: BattleResult;
  /** Optional explicit surviving squad IDs (if omitted, computed from BattleResult casualties). */
  survivingAtkIds?: string[];
  survivingDefIds?: string[];
  /** Optional cell indices scarred during the fight. */
  newScarCells?: number[];
}
