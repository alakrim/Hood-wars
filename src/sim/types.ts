/** Shared sim types. No DOM, no three.js. */

export type Side = 'atk' | 'def';
export const otherSide = (s: Side): Side => (s === 'atk' ? 'def' : 'atk');

export type KitId = 'cria' | 'contencao' | 'barricadeiro' | 'olheiro';
export type Posture = 'segurar' | 'avancar' | 'flanquear' | 'emboscar' | 'recuar';
export type CallId = 'avanca' | 'segura' | 'recua' | 'sinal';
export type TriggerCond = 'sup70' | 'losses50' | 'signal' | 't30' | 't60' | 'enemyClose';
export type TriggerAction = 'recuar' | 'avancar' | 'segurar' | 'flanquear' | 'momento';
export type MomentoId = 'tiroCerteiro' | 'pulaLaje' | 'muralha';

/** 0 = N (uphill, +y), clockwise: 1 NE, 2 E, 3 SE, 4 S (downhill), 5 SW, 6 W, 7 NW. */
export type Dir8 = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

const D = 0.7071067811865476;
/** Unit vectors for Dir8. Literal constants: no trig in the sim (cross-engine determinism). */
export const DIR_VEC: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [D, D], [1, 0], [D, -D], [0, -1], [-D, -D], [-1, 0], [-D, D],
];

export interface KitDef {
  id: KitId;
  squadSize: number;
  hp: number;
  /** Effective range in cells (3 m each). 0 = unarmed. */
  range: number;
  /** Shots per second per soldier. */
  rof: number;
  dmg: number;
  /** Base hit chance at point-blank-ish range, exposed target. */
  acc: number;
  /** Suppression added to the target squad per shot (hit = full, near miss = 60%). */
  sup: number;
  /** Vision range in cells (before light). */
  vision: number;
  /** 360° vision (olheiros) instead of a 120° cone. */
  omni: boolean;
  /** Cells per second on flat ground. */
  speed: number;
  /** Can vault 1 level, gap-jump between lajes, hop low walls. */
  climber: boolean;
  /** Accuracy multiplier while moving. */
  movingAcc: number;
  /** Accuracy multiplier at ≤1.5 cells. */
  pointBlankAcc: number;
  /** Damage & suppression multiplier for shots from the front arc (shield). 1 = none. */
  shieldFront: number;
  /** Halts to shoot when it has a target (rifles), instead of shooting on the move. */
  haltsToFire: boolean;
  /** Extra rojões this kit's squad adds to the side's total. */
  rojaoBonus: number;
}

export interface HeroStats {
  mira: number;
  sangueFrio: number;
  disposicao: number;
  agilidade: number;
  malicia: number;
}

export interface HeroDef {
  id: string;
  name: string;
  vulgo: string;
  gender: 'm' | 'f';
  age: number;
  home: string;
  stats: HeroStats;
  traits: string[];
  momento?: MomentoId;
  level: number;
}

export interface Trigger {
  cond: TriggerCond;
  action: TriggerAction;
}

export interface SquadPlan {
  id: string;
  kit: KitId;
  /** Node index where the squad is placed (ignored for reserves). */
  anchor: number;
  facing: Dir8;
  posture: Posture;
  trigger?: Trigger;
  heroes?: HeroDef[];
  /** Prontidão: held off-map, enters on a Reforço call. */
  reserve?: boolean;
  /** Barricadeiro: explicit barricade cell. If absent, the cell in front of the anchor is used. */
  barricadeCell?: number;
}

export type ScheduledAction = CallId | 'reforco';
export interface ScheduledCall {
  /** Seconds into the battle. */
  at?: number;
  /** Or a condition. */
  when?: 'pontoContested' | 'firstContact';
  do: ScheduledAction;
  squad?: string;
}

export interface Plan {
  side: Side;
  squads: SquadPlan[];
  /** The offline toolkit: what the side does when nobody is there to call it live. */
  schedule?: ScheduledCall[];
}

export type LiveCommand =
  | { type: 'call'; call: CallId; squad?: string }
  | { type: 'momento'; heroId: string }
  | { type: 'reforco' };
