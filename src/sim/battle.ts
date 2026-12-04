import { Rng } from './rng';
import { cloneGrid, computeLos, dist3, placeBarricade, type Edge, type Grid } from './grid';
import { findPath, pickSlots } from './path';
import {
  DIR_VEC, otherSide, TOD_RULES,
  type CallId, type Dir8, type HeroDef, type HeroStats, type KitDef, type KitId, type LiveCommand,
  type MomentoId, type Plan, type Posture, type ScheduledCall, type Side, type SquadPlan, type TimeOfDay, type Trigger,
} from './types';

export const TICK_HZ = 30;
export const BATTLE_SECONDS = 90;
export const OVERTIME_SECONDS = 15;
export const BASE_ROJOES = 3;
export const MAX_MOMENTOS = 3;
const sec = (s: number) => Math.round(s * TICK_HZ);

const DEFAULT_STATS: HeroStats = { mira: 5, sangueFrio: 5, disposicao: 5, agilidade: 5, malicia: 5 };

export type SoldierStatus = 'active' | 'downed' | 'dead' | 'fled' | 'evacuated' | 'reserve';

export interface Soldier {
  id: number;
  side: Side;
  squad: number;
  kit: KitDef;
  hero: HeroDef | null;
  stats: HeroStats;
  hp: number;
  maxHp: number;
  status: SoldierStatus;
  node: number;
  /** Node being moved to, or -1. */
  to: number;
  moveT: number;
  moveDur: number;
  path: number[];
  slot: number;
  blockedTicks: number;
  fx: number;
  fy: number;
  cooldown: number;
  lastFired: number;
  target: number;
  bleedUntil: number;
  rescueTarget: number;
  rescueProgress: number;
  revealUntil: number;
  kills: number;
  momentoUsed: boolean;
  momentoArmedUntil: number;
  /** Consecutive ticks standing still without firing (used by the Paciência perk). */
  stillTicks: number;
}

export interface Squad {
  idx: number;
  id: string;
  side: Side;
  kit: KitDef;
  plan: SquadPlan;
  soldiers: number[];
  posture: Posture;
  facing: Dir8;
  sup: number;
  morale: number;
  /** Morale ceiling: 100 + the side's campaign `moraleBonus` (100 in skirmish). */
  moraleMax: number;
  routing: boolean;
  reserve: boolean;
  trigger: Trigger | null;
  triggerFired: boolean;
  signal: boolean;
  lastFiredAt: number;
  lastCasualty: number;
  pinnedAnnounced: number;
  buff: { type: MomentoId; until: number } | null;
  ambushUntil: number;
  ambushSprung: boolean;
  goalKey: string;
  dirty: boolean;
  sfMean: number;
  dispMean: number;
  startSize: number;
}

/**
 * What one soldier did in a battle, for the Resenha and (Phase B) vulgos earned on the morro.
 * Recording only: the rules never read it, so it can't change an outcome.
 */
export interface SoldierTally {
  /** Horizontal distance moved, in cells (1 cell = 3 m). */
  cells: number;
  ladders: number;
  /** Vaults, gap jumps, hops and climbs onto a caixa d'água. */
  jumps: number;
  shots: number;
  hits: number;
  hitsTaken: number;
  /** Hits that landed on the Barricadeiro's plate (front arc). */
  plateHits: number;
  /** Shots aimed at this soldier that missed. */
  closeCalls: number;
  /** Ticks spent active in a squad at ≥ 90 suppression (flat on the ground). */
  pinnedTicks: number;
  routed: boolean;
  fled: boolean;
  downed: boolean;
  /** Heroes this soldier dragged out of the fire. */
  rescues: number;
  momentos: number;
  /** Tick of this soldier's first shot, or −1. */
  firstShotTick: number;
}
export type BattleStats = SoldierTally[];

const newTally = (): SoldierTally => ({
  cells: 0, ladders: 0, jumps: 0, shots: 0, hits: 0, hitsTaken: 0, plateHits: 0, closeCalls: 0, pinnedTicks: 0,
  routed: false, fled: false, downed: false, rescues: 0, momentos: 0, firstShotTick: -1,
});

type Ev<T extends string, P = object> = { t: T; tick: number } & P;
export type BattleEvent =
  | Ev<'shot', { from: number; to: number; hit: boolean; kill: boolean; momento: boolean }>
  | Ev<'kill', { killer: number; victim: number }>
  | Ev<'heroDown', { soldier: number }>
  | Ev<'heroDead', { soldier: number }>
  | Ev<'heroSaved', { soldier: number }>
  | Ev<'pinned', { squad: number }>
  | Ev<'rout', { squad: number }>
  | Ev<'rally', { squad: number }>
  | Ev<'call', { side: Side; call: CallId; squad: number; olheiro: number }>
  | Ev<'momento', { side: Side; soldier: number; momento: MomentoId }>
  | Ev<'reforco', { side: Side }>
  | Ev<'reforcoArrived', { side: Side }>
  | Ev<'sound', { forSide: Side; x: number; y: number; level: number }>
  | Ev<'ponto', { state: PontoState }>
  | Ev<'trigger', { squad: number; action: string }>
  | Ev<'overtime'>
  | Ev<'end', { winner: Side; reason: EndReason }>;

export type PontoState = 'empty' | 'atk' | 'def' | 'contested';
export type EndReason = 'ponto' | 'held' | 'eliminated' | 'wipedOut';
export type HeroFate = 'ok' | 'fugiu' | 'ferido' | 'morto' | 'capturado';

export interface BattleResult {
  winner: Side;
  reason: EndReason;
  seconds: number;
  casualties: Record<Side, { dead: number; wounded: number; fled: number; start: number }>;
  heroes: Array<{ heroId: string; soldier: number; side: Side; fate: HeroFate; kills: number; xp: number }>;
  /** Per-soldier tally, indexed by soldier id (see `SoldierTally`). */
  stats: BattleStats;
}

export interface BattleOptions {
  grid: Grid;
  kits: Record<KitId, KitDef>;
  atk: Plan;
  def: Plan;
  seed: number;
  /** Time of day: shifts spotting range, night accuracy and sound precision. Defaults to `'noite'`. */
  tod?: TimeOfDay;
  /** Which sides are driven by a person live. The others run their plan's schedule. */
  live?: Partial<Record<Side, boolean>>;
  /** Deployment preview: skip the barricade LOS re-bake (cheap intel while placing). */
  preview?: boolean;
  /**
   * Campaign only (C2): starting morale shift per side, from Lendária rifles and the mural of the fallen.
   * Clamped to ±MORALE_BONUS_CAP. The side's morale ceiling moves with it: a squad facing a Lendária stays shaken.
   * Omitted = 0, which leaves every skirmish and the balance harness bit-for-bit identical.
   */
  moraleBonus?: Partial<Record<Side, number>>;
}

/** Largest starting-morale shift a campaign battle can hand one side. */
export const MORALE_BONUS_CAP = 20;

const FRONT_OFFSET: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1],
];

export class Battle {
  readonly g: Grid;
  readonly rng: Rng;
  readonly tod: TimeOfDay;
  tick = 0;
  soldiers: Soldier[] = [];
  squads: Squad[] = [];
  /** spotted[side][soldierId] = 1 when `side` currently sees that enemy soldier. */
  spotted: Record<Side, Uint8Array>;
  lastKnownNode: Record<Side, Int32Array>;
  lastKnownTick: Record<Side, Int32Array>;
  danger: Record<Side, Float32Array>;
  rojoes: Record<Side, number> = { atk: BASE_ROJOES, def: BASE_ROJOES };
  momentos: Record<Side, number> = { atk: 0, def: 0 };
  reforcoCalled: Record<Side, boolean> = { atk: false, def: false };
  reforcoArrival: Record<Side, number> = { atk: -1, def: -1 };
  live: Record<Side, boolean>;
  /** Clamped campaign morale shift per side (0 in skirmish). */
  readonly moraleBonus: Record<Side, number>;
  ponto: PontoState = 'empty';
  endTick = sec(BATTLE_SECONDS);
  overtime = false;
  firstContact = false;
  result: BattleResult | null = null;
  barricades: number[] = [];
  /** stats[soldierId]: what each soldier did. Written by the sim, never read by it. */
  stats: BattleStats = [];
  private events: BattleEvent[] = [];
  private pending: Array<{ side: Side; cmd: LiveCommand }> = [];
  private schedule: Record<Side, Array<ScheduledCall & { done?: boolean }>>;
  private occ: Int16Array;
  private pontoCenter: number;

  constructor(opts: BattleOptions) {
    this.g = cloneGrid(opts.grid);
    this.rng = new Rng(opts.seed);
    this.tod = opts.tod ?? 'noite';
    this.live = { atk: !!opts.live?.atk, def: !!opts.live?.def };
    const mb = (v: number | undefined) => Math.max(-MORALE_BONUS_CAP, Math.min(MORALE_BONUS_CAP, Math.round(v ?? 0)));
    this.moraleBonus = { atk: mb(opts.moraleBonus?.atk), def: mb(opts.moraleBonus?.def) };
    this.schedule = {
      atk: (opts.atk.schedule ?? []).map((s) => ({ ...s })),
      def: (opts.def.schedule ?? []).map((s) => ({ ...s })),
    };
    const N = this.g.nodes.length;
    this.occ = new Int16Array(N);
    this.pontoCenter = this.g.pontoNodes[0];

    // Barricades go down before anyone is placed: they change the geometry.
    // Only defenders build them; attacking Barricadeiros carry their plate up the hill.
    for (const plan of [opts.def]) {
      for (const sp of plan.squads) {
        if (sp.kit !== 'barricadeiro' || sp.reserve) continue;
        let cell = sp.barricadeCell;
        if (cell === undefined) {
          const nd = this.g.nodes[sp.anchor];
          const [ox, oy] = FRONT_OFFSET[sp.facing];
          const x = nd.x + ox;
          const y = nd.y + oy;
          if (x < 0 || y < 0 || x >= this.g.w || y >= this.g.h) continue;
          cell = y * this.g.w + x;
        }
        if (placeBarricade(this.g, cell)) this.barricades.push(cell);
      }
    }
    if (this.barricades.length > 0 && !opts.preview) this.g.los = computeLos(this.g);

    const taken = new Set<number>();
    for (const plan of [opts.atk, opts.def]) {
      for (const sp of plan.squads) this.addSquad(plan.side, sp, opts.kits[sp.kit], taken);
    }

    const total = this.soldiers.length;
    this.stats = this.soldiers.map(newTally);
    this.spotted = { atk: new Uint8Array(total), def: new Uint8Array(total) };
    this.lastKnownNode = { atk: new Int32Array(total).fill(-1), def: new Int32Array(total).fill(-1) };
    this.lastKnownTick = { atk: new Int32Array(total).fill(-99999), def: new Int32Array(total).fill(-99999) };
    this.danger = { atk: new Float32Array(N), def: new Float32Array(N) };
    for (const sq of this.squads) if (!sq.reserve) this.rojoes[sq.side] += sq.kit.rojaoBonus;
    this.updateSpotting();
    this.updateDanger();
  }

  // ---------------------------------------------------------------- setup

  private addSquad(side: Side, sp: SquadPlan, kit: KitDef, taken: Set<number>): void {
    const idx = this.squads.length;
    const heroes = sp.heroes ?? [];
    const size = kit.squadSize;
    const sq: Squad = {
      idx, id: sp.id, side, kit, plan: sp, soldiers: [], posture: sp.posture, facing: sp.facing,
      sup: 0, morale: 100 + this.moraleBonus[side], moraleMax: 100 + this.moraleBonus[side], routing: false, reserve: !!sp.reserve, trigger: sp.trigger ?? null,
      triggerFired: false, signal: false, lastFiredAt: -9999, lastCasualty: -9999, pinnedAnnounced: -9999,
      buff: null, ambushUntil: -1, ambushSprung: false, goalKey: '', dirty: true, sfMean: 5, dispMean: 5,
      startSize: size,
    };
    const deployZone = new Set(side === 'atk' ? this.g.atkDeploy : this.g.defDeploy);
    const slots = sq.reserve
      ? []
      : pickSlots(this.g, sp.anchor, size, (e) => this.canUse(kit, e), taken, (n) => deployZone.has(n) && this.g.nodes[n].level === this.g.nodes[sp.anchor].level);
    for (const s of slots) taken.add(s);
    const [fx, fy] = DIR_VEC[sp.facing];
    for (let i = 0; i < size; i++) {
      const hero = heroes[i] ?? null;
      const stats = hero ? hero.stats : DEFAULT_STATS;
      const maxHp = kit.hp * (hero ? 1.15 : 1);
      const node = sq.reserve ? -1 : slots[i];
      const s: Soldier = {
        id: this.soldiers.length, side, squad: idx, kit, hero, stats, hp: maxHp, maxHp,
        status: sq.reserve ? 'reserve' : 'active', node, to: -1, moveT: 0, moveDur: 1, path: [], slot: node,
        blockedTicks: 0, fx, fy, cooldown: this.rngInt(20), lastFired: -9999, target: -1, bleedUntil: -1,
        rescueTarget: -1, rescueProgress: 0, revealUntil: -1, kills: 0, momentoUsed: false, momentoArmedUntil: -1,
        stillTicks: 0,
      };
      this.soldiers.push(s);
      sq.soldiers.push(s.id);
    }
    let sf = 0;
    let dp = 0;
    for (const id of sq.soldiers) {
      sf += this.soldiers[id].stats.sangueFrio;
      dp += this.soldiers[id].stats.disposicao;
    }
    sq.sfMean = sf / size;
    sq.dispMean = dp / size;
    this.squads.push(sq);
  }

  private rngInt(n: number): number {
    return this.rng.int(n);
  }

  canUse(kit: KitDef, e: Edge): boolean {
    return !e.climberOnly || kit.climber;
  }

  private hasPerk(s: Soldier, perk: string): boolean {
    const perks = s.hero?.perks;
    return perks !== undefined && perks.length > 0 && perks.includes(perk);
  }

  private sideHasPerk(side: Side, perk: string): boolean {
    for (const s of this.soldiers) {
      if (s.side === side && s.status === 'active' && this.hasPerk(s, perk)) return true;
    }
    return false;
  }

  private nearbyFriendlyPerk(side: Side, node: number, perk: string, maxDist: number): boolean {
    for (const s of this.soldiers) {
      if (s.side !== side || s.status !== 'active' || s.node < 0 || !this.hasPerk(s, perk)) continue;
      if (dist3(this.g, s.node, node) <= maxDist) return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- public API

  get seconds(): number {
    return this.tick / TICK_HZ;
  }

  get secondsLeft(): number {
    return Math.max(0, (this.endTick - this.tick) / TICK_HZ);
  }

  issue(side: Side, cmd: LiveCommand): void {
    this.pending.push({ side, cmd });
  }

  drainEvents(): BattleEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  heroSoldiers(side?: Side): Soldier[] {
    return this.soldiers.filter((s) => s.hero && (!side || s.side === side));
  }

  reserveCount(side: Side): number {
    return this.squads.filter((q) => q.side === side && q.reserve).length;
  }

  /** Run one 1/30 s tick. */
  step(): void {
    if (this.result) return;
    this.tick++;
    const t = this.tick;

    for (const { side, cmd } of this.pending) this.applyCommand(side, cmd);
    this.pending = [];
    for (const side of ['atk', 'def'] as const) {
      if (this.reforcoArrival[side] === t) this.arriveReserves(side);
      if (!this.live[side]) this.runSchedule(side);
    }
    if (t % 3 === 0) this.updateSpotting();
    if (t % 15 === 0) this.updateDanger();
    this.updateSquads();
    this.updateRescues();
    this.moveSoldiers();
    this.fight();
    this.updateObjective();
    this.checkEnd();
  }

  /** Steps until the battle ends (headless). Returns the result. */
  runToEnd(maxSeconds = 200): BattleResult {
    const limit = sec(maxSeconds);
    while (!this.result && this.tick < limit) this.step();
    if (!this.result) this.finish('def', 'held');
    return this.result!;
  }

  /** 32-bit fingerprint of the world, for determinism checks. */
  hash(): number {
    let h = 0x811c9dc5;
    const mix = (v: number) => {
      h = Math.imul(h ^ (v | 0), 0x01000193) >>> 0;
    };
    mix(this.tick);
    for (const s of this.soldiers) {
      mix(s.node); mix(s.to); mix(Math.round(s.hp * 100)); mix(s.status.length); mix(s.kills);
    }
    for (const q of this.squads) {
      mix(Math.round(q.sup * 100)); mix(Math.round(q.morale * 100)); mix(q.routing ? 1 : 0);
    }
    return h;
  }

  // ---------------------------------------------------------------- commands & schedule

  private applyCommand(side: Side, cmd: LiveCommand): void {
    if (cmd.type === 'call') this.doCall(side, cmd.call, cmd.squad);
    else if (cmd.type === 'momento') {
      const s = this.soldiers.find((x) => x.hero?.id === cmd.heroId && x.side === side);
      if (s) this.doMomento(s);
    } else this.doReforco(side);
  }

  private runSchedule(side: Side): void {
    for (const sc of this.schedule[side]) {
      if (sc.done) continue;
      let go = false;
      if (sc.at !== undefined && this.tick >= sec(sc.at)) go = true;
      if (sc.when === 'pontoContested' && (this.ponto === 'contested' || this.ponto === 'atk')) go = true;
      if (sc.when === 'firstContact' && this.firstContact) go = true;
      if (!go) continue;
      sc.done = true;
      if (sc.do === 'reforco') this.doReforco(side);
      else this.doCall(side, sc.do, sc.squad);
    }
  }

  doCall(side: Side, call: CallId, squadId?: string): boolean {
    if (this.rojoes[side] <= 0) return false;
    this.rojoes[side]--;
    const olheiro = this.soldiers.find((s) => s.side === side && s.status === 'active' && s.kit.id === 'olheiro');
    if (olheiro) olheiro.revealUntil = this.tick + sec(3);
    const targets = this.squads.filter(
      (q) => q.side === side && !q.reserve && (!squadId || q.id === squadId) && this.activeSoldiers(q).length > 0,
    );
    for (const q of targets) {
      if (q.routing) {
        // Only "Segura!" reaches a squad that's running: it can pull them back together.
        if (call === 'segura') {
          q.morale += 40;
          if (q.morale >= 35) this.rally(q);
        }
        continue;
      }
      if (call === 'avanca') this.setPosture(q, 'avancar');
      else if (call === 'segura') {
        this.setPosture(q, 'segurar');
        q.morale = Math.min(q.moraleMax, q.morale + 12);
        q.sup = Math.max(0, q.sup - 10);
      } else if (call === 'recua') this.setPosture(q, 'recuar');
      else q.signal = true;
    }
    const sqIdx = squadId ? (targets[0]?.idx ?? -1) : -1;
    this.emit({ t: 'call', tick: this.tick, side, call, squad: sqIdx, olheiro: olheiro ? olheiro.id : -1 });
    return true;
  }

  canMomento(s: Soldier): boolean {
    return !!s.hero?.momento && !s.momentoUsed && s.status === 'active' && this.momentos[s.side] < MAX_MOMENTOS
      && !this.squads[s.squad].routing;
  }

  doMomento(s: Soldier): boolean {
    if (!this.canMomento(s)) return false;
    const m = s.hero!.momento!;
    const q = this.squads[s.squad];
    s.momentoUsed = true;
    this.momentos[s.side]++;
    this.stats[s.id].momentos++;
    if (m === 'tiroCerteiro') {
      s.momentoArmedUntil = this.tick + sec(6);
      s.cooldown = 0;
    } else {
      q.buff = { type: m, until: this.tick + sec(6) };
      q.sup = 0;
      if (m === 'pulaLaje') q.morale = Math.min(q.moraleMax, q.morale + 15);
    }
    this.emit({ t: 'momento', tick: this.tick, side: s.side, soldier: s.id, momento: m });
    return true;
  }

  canReforco(side: Side): boolean {
    return !this.reforcoCalled[side] && this.reserveCount(side) > 0;
  }

  doReforco(side: Side): boolean {
    if (!this.canReforco(side)) return false;
    this.reforcoCalled[side] = true;
    this.reforcoArrival[side] = this.tick + sec(5);
    this.emit({ t: 'reforco', tick: this.tick, side });
    return true;
  }

  private arriveReserves(side: Side): void {
    const spawn = side === 'atk' ? this.g.atkSpawn : this.g.defSpawn;
    const taken = new Set<number>();
    for (const s of this.soldiers) if (s.status === 'active') taken.add(s.node);
    let k = 0;
    for (const q of this.squads) {
      if (q.side !== side || !q.reserve) continue;
      const slots = pickSlots(this.g, spawn[k % spawn.length], q.soldiers.length, (e) => this.canUse(q.kit, e), taken);
      k++;
      q.soldiers.forEach((id, i) => {
        const s = this.soldiers[id];
        s.status = 'active';
        s.node = slots[i];
        s.slot = slots[i];
        taken.add(slots[i]);
      });
      q.reserve = false;
      q.dirty = true;
      this.rojoes[side] += q.kit.rojaoBonus;
    }
    this.emit({ t: 'reforcoArrived', tick: this.tick, side });
  }

  private rally(q: Squad): void {
    q.routing = false;
    q.posture = 'segurar';
    q.dirty = true;
    q.sup = Math.min(q.sup, 40);
    this.emit({ t: 'rally', tick: this.tick, squad: q.idx });
  }

  private setPosture(q: Squad, p: Posture): void {
    if (q.posture === p) return;
    q.posture = p;
    q.dirty = true;
    if (p === 'emboscar') q.ambushSprung = false;
  }

  // ---------------------------------------------------------------- perception

  private visionOf(s: Soldier): number {
    return s.kit.vision * (1 + (s.stats.malicia - 5) * 0.05);
  }

  /** Recomputes what each side sees. Cones for most, 360° for olheiros; light, time of day and muzzle flash matter. */
  updateSpotting(): void {
    const N = this.g.nodes.length;
    const los = this.g.los;
    const rules = TOD_RULES[this.tod];
    for (const side of ['atk', 'def'] as const) {
      const sp = this.spotted[side];
      const viewers = this.soldiers.filter((s) => s.side === side && s.status === 'active');
      for (const e of this.soldiers) {
        if (e.side === side) continue;
        let seen = 0;
        if (e.status === 'active' || e.status === 'downed') {
          if (e.revealUntil > this.tick) seen = 1;
          else {
            const flash = this.tick - e.lastFired < 30;
            const lit = this.g.lit[e.node] === 1;
            const sombraStealth = !lit && !flash && this.hasPerk(e, 'sombra');
            for (const v of viewers) {
              let light = lit ? rules.litMult : v.kit.omni ? rules.darkOmniMult : rules.darkMult;
              if (!lit && this.hasPerk(v, 'olhoDeGato')) light += 0.3;
              const l = los[v.node * N + e.node];
              if (l === 0) continue;
              const d = dist3(this.g, v.node, e.node);
              let range = this.visionOf(v) * light;
              if (sombraStealth) range *= 0.55;
              if (flash) range = Math.max(range, v.kit.vision * rules.flashMult);
              if (d > range) continue;
              if (!v.kit.omni && d > 2) {
                const a = this.g.nodes[v.node];
                const b = this.g.nodes[e.node];
                const dx = b.cx - a.cx;
                const dy = b.cy - a.cy;
                const len = Math.sqrt(dx * dx + dy * dy);
                if (len > 0 && (dx * v.fx + dy * v.fy) / len < 0.5) continue;
              }
              seen = 1;
              break;
            }
          }
        }
        sp[e.id] = seen;
        if (seen) {
          this.lastKnownNode[side][e.id] = e.node;
          this.lastKnownTick[side][e.id] = this.tick;
        }
      }
    }
  }

  /** Per side: how many known enemy guns cover each node. Flankers path around it. */
  private updateDanger(): void {
    const N = this.g.nodes.length;
    for (const side of ['atk', 'def'] as const) {
      const d = this.danger[side];
      d.fill(0);
      for (const e of this.soldiers) {
        if (e.side === side || e.status !== 'active' || e.kit.range === 0) continue;
        if (this.tick - this.lastKnownTick[side][e.id] > sec(6)) continue;
        const from = this.lastKnownNode[side][e.id];
        if (from < 0) continue;
        const r = e.kit.range * 1.1;
        for (let n = 0; n < N; n++) {
          if (this.g.los[from * N + n] === 0) continue;
          if (dist3(this.g, from, n) <= r) d[n] += 1;
        }
      }
    }
  }

  // ---------------------------------------------------------------- squads (AI)

  private activeSoldiers(q: Squad): Soldier[] {
    return q.soldiers.map((id) => this.soldiers[id]).filter((s) => s.status === 'active');
  }

  private updateSquads(): void {
    const t = this.tick;
    for (const q of this.squads) {
      if (q.reserve) continue;
      const act = this.activeSoldiers(q);
      if (act.length === 0) continue;

      // Suppression & morale bookkeeping.
      const immune = q.buff && q.buff.until > t && (q.buff.type === 'muralha' || q.buff.type === 'pulaLaje');
      if (q.buff && q.buff.until <= t) q.buff = null;
      if (immune) q.sup = 0;
      q.sup = Math.max(0, q.sup - (t - q.lastFiredAt > 45 ? 12 : 5) / TICK_HZ);
      if (q.sup >= 90) for (const s of act) this.stats[s.id].pinnedTicks++;
      if (q.sup >= 50 && t - q.pinnedAnnounced > sec(8)) {
        q.pinnedAnnounced = t;
        this.emit({ t: 'pinned', tick: t, squad: q.idx });
      }
      if (q.sup < 25 && t - q.lastCasualty > sec(5)) {
        const boost = this.nearbyFriendlyPerk(q.side, act[0].node, 'vozDeComando', 4.5) ? 3.5 : 2.5;
        q.morale = Math.min(q.moraleMax, q.morale + boost / TICK_HZ);
      }

      if (q.sup > 30 && act.some((s) => s.to >= 0 && this.g.nodes[s.to].level > this.g.nodes[s.node].level)) {
        q.morale -= this.moraleFactor(q) * 1.5 / TICK_HZ;
      }
      if (q.morale < 0) q.morale = 0;
      if (!q.routing && q.morale <= 0) {
        q.routing = true;
        q.morale = 0;
        q.dirty = true;
        for (const s of act) this.stats[s.id].routed = true;
        this.emit({ t: 'rout', tick: t, squad: q.idx });
      }

      // Gatilho.
      if (q.trigger && !q.triggerFired && !q.routing && this.triggerMet(q, act)) {
        q.triggerFired = true;
        const a = q.trigger.action;
        if (a === 'momento') {
          const h = act.find((s) => this.canMomento(s));
          if (h) this.doMomento(h);
        } else {
          const map: Record<string, Posture> = { recuar: 'recuar', avancar: 'avancar', segurar: 'segurar', flanquear: 'flanquear' };
          this.setPosture(q, map[a]);
        }
        this.emit({ t: 'trigger', tick: t, squad: q.idx, action: a });
      }

      if (q.dirty || t % 10 === 0) this.planSquad(q, act);
    }
  }

  private moraleFactor(q: Squad): number {
    let f = Math.max(0.5, 1 - (q.dispMean - 5) * 0.06);
    const rep = q.soldiers.map((id) => this.soldiers[id]).find((s) => s.status === 'active' && s.node >= 0);
    if (rep && this.nearbyFriendlyPerk(q.side, rep.node, 'vozDeComando', 4.5)) f *= 0.75;
    return f;
  }

  private triggerMet(q: Squad, act: Soldier[]): boolean {
    const c = q.trigger!.cond;
    const t = this.tick;
    switch (c) {
      case 'sup70': return q.sup > 70;
      case 'losses50': return act.length <= q.startSize / 2;
      case 'signal': return q.signal;
      case 't30': return t >= sec(30);
      case 't60': return t >= sec(60);
      case 'enemyClose': {
        const enemy = otherSide(q.side);
        for (const e of this.soldiers) {
          if (e.side !== enemy || e.status !== 'active' || !this.spotted[q.side][e.id]) continue;
          for (const s of act) if (dist3(this.g, s.node, e.node) <= 4) return true;
        }
        return false;
      }
    }
  }

  /** Decides where the squad's soldiers should be, and paths them there. */
  private planSquad(q: Squad, act: Soldier[]): void {
    const side = q.side;
    let goal = -1;
    let mode: 'hold' | 'move' | 'rout' = 'hold';

    if (q.routing) mode = 'rout';
    else if (q.posture === 'avancar') {
      goal = side === 'atk' ? this.pontoCenter : this.nearestKnownEnemy(side, act[0].node, false);
      mode = goal >= 0 ? 'move' : 'hold';
    } else if (q.posture === 'flanquear') {
      // Hunt: go for the nearest known gun through the dark; the Ponto in the last 35 s.
      const late = this.secondsLeft < 35;
      goal = late && side === 'atk' ? this.pontoCenter : this.nearestKnownEnemy(side, act[0].node, true);
      if (goal < 0) goal = side === 'atk' ? this.pontoCenter : -1;
      mode = goal >= 0 ? 'move' : 'hold';
    } else if (q.posture === 'recuar') {
      goal = side === 'atk' ? (q.plan.reserve ? this.g.atkSpawn[0] : q.plan.anchor) : this.pontoCenter;
      mode = 'move';
      const arrived = act.every((s) => s.to < 0 && s.path.length === 0 && dist3(this.g, s.node, goal) <= 2.5);
      if (arrived && !q.dirty) {
        this.setPosture(q, 'segurar');
        mode = 'hold';
      }
    }

    const key = `${mode}:${goal}:${q.posture}`;
    const changed = key !== q.goalKey || q.dirty;
    q.goalKey = key;
    q.dirty = false;

    if (mode === 'rout') {
      const exits = side === 'atk' ? this.g.atkExit : this.g.defExit;
      for (const s of act) {
        if (s.rescueTarget >= 0) s.rescueTarget = -1;
        if (!changed && s.path.length > 0) continue;
        let best = exits[0];
        let bd = Infinity;
        for (const x of exits) {
          const d = dist3(this.g, s.node, x);
          if (d < bd) { bd = d; best = x; }
        }
        this.routeSoldier(s, best, 1.0);
      }
      return;
    }

    if (mode === 'hold') {
      if (changed) {
        for (const s of act) {
          if (s.rescueTarget >= 0) continue;
          s.slot = s.to >= 0 ? s.to : s.node;
          s.path = [];
        }
      }
      return;
    }

    if (changed) {
      const taken = new Set<number>();
      for (const o of this.squads) {
        if (o === q || o.side !== side) continue;
        for (const id of o.soldiers) {
          const s = this.soldiers[id];
          if (s.status === 'active') taken.add(s.slot);
        }
      }
      const movers = act.filter((s) => s.rescueTarget < 0);
      const slots = pickSlots(this.g, goal, movers.length, (e) => this.canUse(q.kit, e), taken);
      // Greedy: nearest slot per soldier, in soldier order (deterministic).
      const free = slots.slice();
      for (const s of movers) {
        let bi = 0;
        let bd = Infinity;
        free.forEach((n, i) => {
          const d = dist3(this.g, s.node, n);
          if (d < bd) { bd = d; bi = i; }
        });
        s.slot = free.splice(bi, 1)[0] ?? goal;
        const dangerW = q.posture === 'flanquear' ? 2.5 : q.posture === 'recuar' ? 1.0 : 0.3;
        this.routeSoldier(s, s.slot, dangerW);
      }
    }
  }

  private nearestKnownEnemy(side: Side, from: number, gunsFirst: boolean): number {
    let best = -1;
    let bd = Infinity;
    for (const e of this.soldiers) {
      if (e.side === side || e.status !== 'active') continue;
      if (gunsFirst && e.kit.id === 'cria') continue;
      if (this.tick - this.lastKnownTick[side][e.id] > sec(10)) continue;
      const n = this.lastKnownNode[side][e.id];
      const d = dist3(this.g, from, n);
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }

  edgeSeconds(s: Soldier, from: number, e: Edge): number {
    const q = this.squads[s.squad];
    let speed = s.kit.speed * (1 + (s.stats.agilidade - 5) * 0.04);
    if (this.hasPerk(s, 'catador')) speed *= 1.12;
    if (q.buff && q.buff.type === 'pulaLaje' && q.buff.until > this.tick) speed *= 1.6;
    else if (q.sup >= 50) speed *= 0.6;
    if (q.routing) speed *= 1.15;
    let secs: number;
    switch (e.type) {
      case 'walk': secs = e.dist / speed; break;
      case 'stairs': secs = 1.35 / speed; break;
      case 'vault': secs = 1.8 / speed; break;
      case 'hop': secs = 2.4 / speed; break;
      case 'gap': secs = 1.1; break;
      case 'ladder': secs = s.kit.climber ? 1.4 : 2.4; break;
      case 'tank': secs = 1.5; break;
    }
    if (this.hasPerk(s, 'pesLeves') && (e.type === 'gap' || e.type === 'vault' || e.type === 'hop' || e.type === 'tank')) {
      secs *= 0.65;
    }
    const up = this.g.nodes[e.to].level - this.g.nodes[from].level;
    if (up > 0) secs *= 1 + 0.15 * up;
    return secs;
  }

  private routeSoldier(s: Soldier, goal: number, dangerW: number): void {
    const dz = this.danger[s.side];
    const path = findPath(this.g, s.to >= 0 ? s.to : s.node, goal, (from, e) => {
      if (!this.canUse(s.kit, e)) return Infinity;
      return this.edgeSeconds(s, from, e) + dz[e.to] * dangerW + (this.occ[e.to] >= 2 ? 0.6 : 0);
    });
    s.path = path ?? [];
    s.blockedTicks = 0;
  }

  // ---------------------------------------------------------------- downed heroes

  private updateRescues(): void {
    for (const h of this.soldiers) {
      if (h.status !== 'downed') continue;
      if (this.tick >= h.bleedUntil) {
        h.status = 'dead';
        this.emit({ t: 'heroDead', tick: this.tick, soldier: h.id });
        for (const s of this.soldiers) if (s.rescueTarget === h.id) s.rescueTarget = -1;
        continue;
      }
      const q = this.squads[h.squad];
      if (q.routing) continue;
      let rescuer = this.soldiers.find((s) => s.rescueTarget === h.id && s.status === 'active');
      if (!rescuer) {
        let bd = Infinity;
        for (const id of q.soldiers) {
          const s = this.soldiers[id];
          if (s.status !== 'active' || s.rescueTarget >= 0) continue;
          const d = dist3(this.g, s.node, h.node);
          if (d < bd) { bd = d; rescuer = s; }
        }
        if (!rescuer) continue;
        rescuer.rescueTarget = h.id;
        rescuer.rescueProgress = 0;
        rescuer.slot = h.node;
        this.routeSoldier(rescuer, h.node, 0.5);
      }
      if (rescuer.to < 0 && dist3(this.g, rescuer.node, h.node) <= 1.05) {
        rescuer.rescueProgress++;
        const need = this.hasPerk(rescuer, 'catador') ? sec(1.3) : sec(2);
        if (rescuer.rescueProgress >= need) {
          h.status = 'evacuated';
          this.stats[rescuer.id].rescues++;
          rescuer.rescueTarget = -1;
          q.dirty = true;
          this.emit({ t: 'heroSaved', tick: this.tick, soldier: h.id });
        }
      } else if (rescuer.to < 0 && rescuer.path.length === 0) {
        this.routeSoldier(rescuer, h.node, 0.5);
      }
    }
  }

  // ---------------------------------------------------------------- movement

  private moveSoldiers(): void {
    const occ = this.occ;
    occ.fill(0);
    for (const s of this.soldiers) {
      if (s.status !== 'active') continue;
      occ[s.node]++;
      if (s.to >= 0) occ[s.to]++;
    }
    const exitSet: Record<Side, Set<number>> = { atk: new Set(this.g.atkExit), def: new Set(this.g.defExit) };

    for (const s of this.soldiers) {
      if (s.status !== 'active') continue;
      const q = this.squads[s.squad];
      if (s.to >= 0) {
        s.stillTicks = 0;
        s.moveT++;
        if (s.moveT >= s.moveDur) {
          occ[s.node]--;
          const from = this.g.nodes[s.node];
          const at = this.g.nodes[s.to];
          const mx = at.cx - from.cx;
          const my = at.cy - from.cy;
          this.stats[s.id].cells += Math.sqrt(mx * mx + my * my);
          s.node = s.to;
          s.to = -1;
          if (q.routing && exitSet[s.side].has(s.node)) {
            s.status = 'fled';
            this.stats[s.id].fled = true;
            occ[s.node]--;
            continue;
          }
        } else continue;
      } else {
        s.stillTicks++;
      }
      if (s.path.length === 0) {
        if (s.target < 0 && !q.routing && q.posture !== 'avancar' && q.posture !== 'flanquear') {
          const [fx, fy] = DIR_VEC[q.facing];
          s.fx = fx;
          s.fy = fy;
        }
        continue;
      }
      const leaving = q.routing || q.posture === 'recuar' || s.rescueTarget >= 0;
      if (!leaving && s.kit.haltsToFire && s.target >= 0) continue;
      if (!leaving && q.sup >= 90 && !(q.buff && q.buff.until > this.tick)) {
        this.crawlToCover(s);
        continue;
      }

      const next = s.path[0];
      const edge = this.g.edges[s.node].find((e) => e.to === next);
      if (!edge || (this.g.blocked[next] && next !== s.slot)) {
        this.routeSoldier(s, s.slot, 0.5);
        continue;
      }
      if (occ[next] >= 2 && s.blockedTicks < 45) {
        s.blockedTicks++;
        if (s.blockedTicks % 20 === 0) this.routeSoldier(s, s.slot, 0.5);
        continue;
      }
      s.blockedTicks = 0;
      s.stillTicks = 0;
      if (edge.type === 'ladder') this.stats[s.id].ladders++;
      else if (edge.type !== 'walk' && edge.type !== 'stairs') this.stats[s.id].jumps++;
      s.path.shift();
      s.to = next;
      s.moveT = 0;
      s.moveDur = Math.max(1, Math.round(this.edgeSeconds(s, s.node, edge) * TICK_HZ));
      occ[next]++;
      const a = this.g.nodes[s.node];
      const b = this.g.nodes[next];
      const dx = b.cx - a.cx;
      const dy = b.cy - a.cy;
      const len = Math.sqrt(dx * dx + dy * dy);
      if (len > 0) {
        s.fx = dx / len;
        s.fy = dy / len;
      }
    }
  }

  /** Pinned flat: crawl one node toward less exposure, if there is any. */
  private crawlToCover(s: Soldier): void {
    if (s.to >= 0) return;
    const dz = this.danger[s.side];
    let best = -1;
    let bd = dz[s.node] - 0.5;
    for (const e of this.g.edges[s.node]) {
      if (!this.canUse(s.kit, e) || e.type !== 'walk' || this.g.blocked[e.to] || this.occ[e.to] >= 2) continue;
      if (dz[e.to] < bd) { bd = dz[e.to]; best = e.to; }
    }
    if (best < 0) return;
    s.path = [best];
    s.slot = best;
    s.to = best;
    s.path = [];
    s.moveT = 0;
    s.moveDur = Math.round(TICK_HZ * 1.6);
    this.occ[best]++;
  }

  // ---------------------------------------------------------------- combat

  private effRange(s: Soldier, tNode: number): number {
    const dl = this.g.nodes[s.node].level - this.g.nodes[tNode].level;
    return s.kit.range * (1 + 0.1 * Math.max(0, Math.min(dl, 2)));
  }

  private pickTarget(s: Soldier, q: Squad): number {
    const N = this.g.nodes.length;
    const seen = this.spotted[s.side];
    const momento = s.momentoArmedUntil > this.tick;
    let best = -1;
    let bestScore = -Infinity;
    for (const e of this.soldiers) {
      if (e.side === s.side || e.status !== 'active' || !seen[e.id]) continue;
      const l = this.g.los[s.node * N + e.node];
      if (l === 0) continue;
      const d = dist3(this.g, s.node, e.node);
      if (d > this.effRange(s, e.node)) continue;
      if (q.posture === 'emboscar' && !q.ambushSprung && d > 4.5) continue;
      const eq = this.squads[e.squad];
      let score = -d + (l === 2 ? 3 : 0);
      if (eq.buff && eq.buff.type === 'muralha' && eq.buff.until > this.tick) score += 12;
      if (momento) score += (e.kit.id === 'olheiro' ? 30 : 0) + (e.hero ? 20 : 0) + (e.kit.id === 'contencao' ? 10 : 0);
      if (s.kit.id === 'contencao' && d < 2) score -= 2;
      if (score > bestScore) { bestScore = score; best = e.id; }
    }
    return best;
  }

  private fight(): void {
    const t = this.tick;
    const N = this.g.nodes.length;
    for (const s of this.soldiers) {
      if (s.status !== 'active' || s.kit.range === 0) continue;
      const q = this.squads[s.squad];
      if (q.routing || s.rescueTarget >= 0) { s.target = -1; continue; }
      const buffed = q.buff && q.buff.until > t;
      if (q.sup >= 90 && !buffed) { s.target = -1; continue; }
      if (s.cooldown > 0) s.cooldown--;
      if (t % 6 === s.id % 6 || s.cooldown <= 0) s.target = this.pickTarget(s, q);
      if (s.cooldown > 0 || s.target < 0) continue;
      const e = this.soldiers[s.target];
      if (e.status !== 'active') { s.target = -1; continue; }

      const eq = this.squads[e.squad];
      const sNode = this.g.nodes[s.node];
      const eNode = this.g.nodes[e.node];
      const d = dist3(this.g, s.node, e.node);
      const range = this.effRange(s, e.node);
      if (d > range) { s.target = -1; continue; }
      const l = this.g.los[s.node * N + e.node];
      const dl = sNode.level - eNode.level;
      const momento = s.momentoArmedUntil > t;
      if (q.posture === 'emboscar' && !q.ambushSprung) {
        q.ambushSprung = true;
        q.ambushUntil = t + sec(2);
      }
      const ambush = q.ambushUntil > t;

      const rules = TOD_RULES[this.tod];
      let p = s.kit.acc * (1 + (s.stats.mira - 5) * 0.06);
      p *= 1 - 0.35 * (d / range);
      if (l === 1) p *= this.hasPerk(s, 'furoRapido') && d <= 4.5 ? 0.78 : 0.55;
      if (!buffed) {
        const supPen = this.hasPerk(s, 'rajadaCurta') ? 0.45 : 0.7;
        p *= 1 - (supPen * Math.min(q.sup, 100)) / 100;
      }
      if (s.to >= 0) p *= s.kit.movingAcc;
      if (d <= 1.5) p *= s.kit.pointBlankAcc;
      if (dl >= 1) {
        p *= 1 + 0.06 * Math.min(dl, 2);
        if (this.hasPerk(s, 'tiroDeLaje')) p *= 1.15;
      }
      if (!this.g.lit[e.node]) p *= rules.darkAcc;
      if (eq.buff && eq.buff.type === 'pulaLaje' && eq.buff.until > t) p *= 0.7;
      if (ambush) p *= 1.4;
      const patient = this.hasPerk(s, 'paciencia') && s.stillTicks >= sec(5);
      if (patient) p *= 1.2;
      p = Math.max(0.02, Math.min(0.95, p));
      let dmg = s.kit.dmg * (ambush ? 1.3 : 1);
      if (patient) dmg *= 1.4;
      if (momento) {
        p = 1;
        dmg *= 2.5;
        s.momentoArmedUntil = -1;
      }

      // Shield: the Barricadeiro's plate soaks fire from its front arc.
      const tdx = sNode.cx - eNode.cx;
      const tdy = sNode.cy - eNode.cy;
      const tlen = Math.sqrt(tdx * tdx + tdy * tdy) || 1;
      const facingDot = (tdx * e.fx + tdy * e.fy) / tlen;
      const shield = e.kit.shieldFront < 1 && facingDot >= 0.3 ? e.kit.shieldFront : 1;

      const hit = this.rng.next() < p;
      const st = this.stats[s.id];
      const et = this.stats[e.id];
      st.shots++;
      if (st.firstShotTick < 0) st.firstShotTick = t;
      if (hit) {
        st.hits++;
        et.hitsTaken++;
        if (shield < 1) et.plateHits++;
      } else et.closeCalls++;
      let kill = false;
      if (hit) {
        const muralha = eq.buff && eq.buff.type === 'muralha' && eq.buff.until > t ? 0.6 : 1;
        e.hp -= dmg * shield * muralha;
        if (e.hp <= 0) {
          kill = true;
          this.down(e, s);
        }
      }
      const immune = eq.buff && eq.buff.until > t && (eq.buff.type === 'muralha' || eq.buff.type === 'pulaLaje');
      if (!immune) {
        let comp = Math.max(0.4, 1 - (eq.sfMean - 5) * 0.06);
        if (this.nearbyFriendlyPerk(e.side, e.node, 'costasLargas', 2.5)) comp *= 0.7;
        eq.sup = Math.min(100, eq.sup + s.kit.sup * (hit ? 1 : 0.6) * shield * comp);
      }
      eq.lastFiredAt = t;
      if (facingDot < -0.3) eq.morale -= 3 * this.moraleFactor(eq);
      if (d <= 3) eq.morale -= 1.5 * this.moraleFactor(eq);
      else if (l === 2 && eq.sup >= 50) eq.morale -= 1.5 * this.moraleFactor(eq);

      s.cooldown = Math.max(1, Math.round((TICK_HZ / s.kit.rof) * this.rng.range(0.8, 1.2)));
      s.lastFired = t;
      s.stillTicks = 0;
      const len = Math.sqrt(tdx * tdx + tdy * tdy);
      if (len > 0) { s.fx = -tdx / len; s.fy = -tdy / len; }
      this.firstContact = true;
      this.emit({ t: 'shot', tick: t, from: s.id, to: e.id, hit, kill, momento });

      const enemy = otherSide(s.side);
      if (!this.spotted[enemy][s.id]) {
        const hasOuvido = this.sideHasPerk(enemy, 'ouvido');
        const j = hasOuvido ? rules.soundJitter * 0.35 : rules.soundJitter;
        if (hasOuvido) {
          this.lastKnownNode[enemy][s.id] = s.node;
          this.lastKnownTick[enemy][s.id] = t;
        }
        this.emit({
          t: 'sound', tick: t, forSide: enemy,
          x: sNode.cx + this.rng.range(-j, j), y: sNode.cy + this.rng.range(-j, j), level: sNode.level,
        });
      }
    }
  }

  private down(e: Soldier, killer: Soldier): void {
    const q = this.squads[e.squad];
    killer.kills++;
    q.lastCasualty = this.tick;
    const kq = this.squads[killer.squad];
    kq.morale = Math.min(kq.moraleMax, kq.morale + 4);
    if (e.hero) {
      e.status = 'downed';
      e.hp = 0;
      e.to = -1;
      e.path = [];
      e.bleedUntil = this.tick + sec(20);
      this.stats[e.id].downed = true;
      q.morale -= 26 * this.moraleFactor(q);
      this.emit({ t: 'heroDown', tick: this.tick, soldier: e.id });
    } else {
      e.status = 'dead';
      e.hp = 0;
      q.morale -= 20 * this.moraleFactor(q);
      this.emit({ t: 'kill', tick: this.tick, killer: killer.id, victim: e.id });
    }
    for (const s of this.soldiers) if (s.target === e.id) s.target = -1;
  }

  // ---------------------------------------------------------------- objective & end

  private updateObjective(): void {
    const ponto = this.g.ponto;
    let a = 0;
    let d = 0;
    for (const s of this.soldiers) {
      if (s.status !== 'active' || this.squads[s.squad].routing) continue;
      if (!ponto[this.g.nodes[s.node].cell]) continue;
      if (s.side === 'atk') a++;
      else d++;
    }
    const st: PontoState = a > 0 && d > 0 ? 'contested' : a > 0 ? 'atk' : d > 0 ? 'def' : 'empty';
    if (st !== this.ponto) {
      this.ponto = st;
      this.emit({ t: 'ponto', tick: this.tick, state: st });
    }
  }

  fighting(side: Side): number {
    let n = 0;
    for (const s of this.soldiers) {
      if (s.side !== side) continue;
      if (s.status === 'active' && !this.squads[s.squad].routing) n++;
      else if (s.status === 'reserve' && this.reforcoCalled[side]) n++;
    }
    return n;
  }

  private checkEnd(): void {
    if (this.fighting('def') === 0) return this.finish('atk', 'eliminated');
    if (this.fighting('atk') === 0) return this.finish('def', 'wipedOut');
    if (this.tick < this.endTick) return;
    if (this.ponto === 'atk') return this.finish('atk', 'ponto');
    if (this.ponto === 'contested' && !this.overtime) {
      this.overtime = true;
      this.endTick += sec(OVERTIME_SECONDS);
      this.emit({ t: 'overtime', tick: this.tick });
      return;
    }
    this.finish('def', 'held');
  }

  private finish(winner: Side, reason: EndReason): void {
    const cas = {
      atk: { dead: 0, wounded: 0, fled: 0, start: 0 },
      def: { dead: 0, wounded: 0, fled: 0, start: 0 },
    };
    const heroes: BattleResult['heroes'] = [];
    for (const s of this.soldiers) {
      const c = cas[s.side];
      if (s.status === 'reserve') continue;
      c.start++;
      const routed = this.squads[s.squad].routing;
      if (s.status === 'dead') c.dead++;
      else if (s.status === 'evacuated' || s.status === 'downed') c.wounded++;
      else if (s.status === 'fled' || routed) c.fled++;
      if (!s.hero) continue;
      let fate: HeroFate;
      if (s.status === 'dead') fate = 'morto';
      else if (s.status === 'evacuated') fate = 'ferido';
      else if (s.status === 'downed') fate = s.side === winner ? 'ferido' : 'capturado';
      else if (s.status === 'fled' || routed) fate = 'fugiu';
      else fate = 'ok';
      const xp = 10 + s.kills * 8 + (fate === 'ok' ? 6 : 0) + (s.side === winner ? 10 : 0);
      heroes.push({ heroId: s.hero.id, soldier: s.id, side: s.side, fate, kills: s.kills, xp });
    }
    this.result = { winner, reason, seconds: this.seconds, casualties: cas, heroes, stats: this.stats };
    this.emit({ t: 'end', tick: this.tick, winner, reason });
  }

  private emit(e: BattleEvent): void {
    this.events.push(e);
  }
}
