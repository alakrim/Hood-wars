import type { BattleResult, SoldierTally } from '../sim/battle';
import type { ChronicleEntry, FactionId, MorroState } from '../sim/strategic/types';
import type { KitId, Side } from '../sim/types';

/**
 * The bonde's voice: radio banter in the lulls, the morro reacting, and the Resenha (the group chat after the baque).
 *
 * Pure and cosmetic. It reads the battle; it never touches `battle.rng` or anything the rules use, and it has its own
 * seeded RNG, so a seed always gives the same lines. Everything comes out as i18n keys + params (the voice lives in
 * `i18n/voice.pt.ts` and `i18n/voice.en.ts`).
 *
 * Tone (the human's direction after Phase A; design bible §1.1): **no silly humour.** Dark, heavy, gritty gallows
 * humour from the bonde about themselves: their bodies, their mothers, the money, the state, the life. Profanity now
 * and then, never in every line. Never at residents as targets, never at the dead, never real places, no kill counts.
 * Right after one of yours dies, nobody jokes: the radio gives a grief line (`banter.grief.*`) and the Resenha says
 * goodbye and stops.
 */

export class BanterRng {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0;
  }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(n: number): number {
    return Math.floor(this.next() * n) % n;
  }
  pick<T>(a: readonly T[]): T {
    return a[this.int(a.length)];
  }
}

export type Params = Record<string, string | number>;

/** A line to show: who says it (already a display name, or empty for the morro), an i18n key and its params. */
export interface Line {
  who: string;
  key: string;
  p: Params;
}

/** A squad as the banter sees it. */
export interface Voice {
  squad: number;
  /** Display name: the hero's vulgo, or "Cria 1". */
  name: string;
  heroId: string | null;
  g: 'm' | 'f';
  kit: KitId;
}

/** How many quirk lines each hero has (`banter.<heroId>.<n>`, n from 1). */
export const QUIRKS: Readonly<Record<string, number>> = { gato: 6, mira: 5, muralha: 5, tubarao: 5 };
/** Lines any squad can say (`banter.any.<n>`). */
export const GENERIC_LINES = 10;
/** What gets said once the silence after a death is over (`banter.grief.*`). Never a joke. */
export const GRIEF_LINES = 3;
/** The morro reacting (`morro.<kind>.<n>`). */
export const MORRO: Readonly<Record<MorroCue, number>> = { firstShot: 4, rojao: 3, overtime: 2, reforco: 2 };
/** Variants per Resenha pool. */
export const OPENERS = 3;
export const RIPS = 3;
export const MOMS = 5;
export type MorroCue = 'firstShot' | 'rojao' | 'overtime' | 'reforco';

/** Radio banter during the fight. One per battle screen. */
export class Banter {
  private rng: BanterRng;
  private used = new Set<string>();

  constructor(seed: number) {
    this.rng = new BanterRng(seed);
  }

  /** Someone on your side fills the silence. Heroes talk more. `null` when everyone's out of lines. */
  lull(voices: readonly Voice[]): Line | null {
    const pool: Array<{ v: Voice; key: string }> = [];
    for (const v of voices) {
      const n = v.heroId ? QUIRKS[v.heroId] ?? 0 : 0;
      for (let i = 1; i <= n; i++) {
        const key = `banter.${v.heroId}.${i}`;
        if (!this.used.has(key)) for (let w = 0; w < 3; w++) pool.push({ v, key });
      }
      for (let i = 1; i <= GENERIC_LINES; i++) {
        const key = `banter.any.${i}`;
        if (!this.used.has(key)) pool.push({ v, key });
      }
    }
    if (!pool.length) return null;
    const { v, key } = this.rng.pick(pool);
    this.used.add(key);
    return { who: v.name, key, p: { name: v.name, g: v.g } };
  }

  /** The morro reacts to a moment of the baque. Not every time: `chance` of a line. */
  morro(cue: MorroCue, chance = 1): Line | null {
    if (this.rng.next() >= chance) return null;
    const free: string[] = [];
    for (let i = 1; i <= MORRO[cue]; i++) if (!this.used.has(`morro.${cue}.${i}`)) free.push(`morro.${cue}.${i}`);
    if (!free.length) return null;
    const key = this.rng.pick(free);
    this.used.add(key);
    return { who: '', key, p: {} };
  }
  /** The first thing said on your side after one of yours dies. Somebody who's still standing says it. */
  grief(voices: readonly Voice[]): Line | null {
    if (!voices.length) return null;
    const v = this.rng.pick(voices);
    return { who: v.name, key: `banter.grief.${1 + this.rng.int(GRIEF_LINES)}`, p: { name: v.name, g: v.g } };
  }
}

// ---------------------------------------------------------------- the Resenha

export interface ResenhaMsg {
  /** 'msg' from someone, 'system' (left the group), 'mom' from a hero's mother. */
  kind: 'msg' | 'system' | 'mom';
  who: string;
  /** Mother's label params, for kind 'mom'. */
  whoKey?: string;
  whoP?: Params;
  key: string;
  p: Params;
}

/** Everything about one soldier the Resenha needs, without the battle object. */
export interface ResenhaSoldier {
  id: number;
  side: Side;
  squad: number;
  heroId: string | null;
  g: 'm' | 'f';
  /** Still breathing at the end (default true). A squad with nobody left neither posts nor gets an award. */
  alive?: boolean;
}

export interface ResenhaInput {
  result: BattleResult;
  side: Side;
  soldiers: readonly ResenhaSoldier[];
  /** Display name per squad index (see ui/labels `squadNames`). */
  squadNames: readonly string[];
  /** Hero display names (vulgo) and genders, by hero id. */
  heroes: Readonly<Record<string, { vulgo: string; g: 'm' | 'f' }>>;
  seed: number;
}

interface SquadTotals {
  squad: number;
  name: string;
  g: 'm' | 'f';
  heroId: string | null;
  /** Furthest any member moved, in metres. */
  meters: number;
  plateHits: number;
  closeCalls: number;
  hitsTaken: number;
  shots: number;
  hits: number;
  climbs: number;
  pinnedSecs: number;
  routed: boolean;
  rescues: number;
  firstShotTick: number;
  /** Members still alive at the end. */
  alive: number;
}

const M_PER_CELL = 3;
const TICKS = 30;

function totals(inp: ResenhaInput): SquadTotals[] {
  const bySquad = new Map<number, SquadTotals>();
  for (const s of inp.soldiers) {
    if (s.side !== inp.side) continue;
    const st: SoldierTally = inp.result.stats[s.id];
    if (!st) continue;
    let q = bySquad.get(s.squad);
    if (!q) {
      q = {
        squad: s.squad, name: inp.squadNames[s.squad] ?? '?', g: 'm', heroId: null, meters: 0, plateHits: 0, closeCalls: 0,
        hitsTaken: 0, shots: 0, hits: 0, climbs: 0, pinnedSecs: 0, routed: false, rescues: 0, firstShotTick: -1, alive: 0,
      };
      bySquad.set(s.squad, q);
    }
    if (s.heroId) {
      q.heroId = s.heroId;
      q.g = s.g;
    }
    if (s.alive !== false) q.alive++;
    q.meters = Math.max(q.meters, Math.round(st.cells * M_PER_CELL));
    q.plateHits += st.plateHits;
    q.closeCalls += st.closeCalls;
    q.hitsTaken += st.hitsTaken;
    q.shots += st.shots;
    q.hits += st.hits;
    q.climbs += st.ladders + st.jumps;
    q.pinnedSecs = Math.max(q.pinnedSecs, Math.round(st.pinnedTicks / TICKS));
    q.routed ||= st.routed;
    q.rescues += st.rescues;
    if (st.firstShotTick >= 0 && (q.firstShotTick < 0 || st.firstShotTick < q.firstShotTick)) q.firstShotTick = st.firstShotTick;
  }
  return [...bySquad.values()].sort((a, b) => a.squad - b.squad);
}

interface Award {
  id: string;
  q: SquadTotals;
  p: Params;
  /** Who replies to the award (defaults to the awarded squad). */
  replyBy?: string;
  replyP?: Params;
}

/** Award id → the best candidate, if anyone qualifies. `relaxed` drops the thresholds (to reach 3 awards). */
function findAwards(qs: SquadTotals[], inp: ResenhaInput, relaxed: boolean): Award[] {
  const out: Award[] = [];
  const best = (f: (q: SquadTotals) => number, min: number) => {
    let top: SquadTotals | null = null;
    for (const q of qs) if (f(q) >= (relaxed ? Math.min(min, 1) : min) && (!top || f(q) > f(top))) top = q;
    return top;
  };
  const chinelo = best((q) => q.meters, 30);
  if (chinelo) out.push({ id: 'chinelo', q: chinelo, p: { m: chinelo.meters } });
  const placa = best((q) => q.plateHits, 3);
  if (placa) out.push({ id: 'placa', q: placa, p: { n: placa.plateHits } });
  const reza = best((q) => (q.hitsTaken === 0 ? q.closeCalls : 0), 6);
  if (reza) out.push({ id: 'reza', q: reza, p: { n: reza.closeCalls } });
  const bala = best((q) => (q.shots >= 15 && q.hits * 4 < q.shots ? q.shots : 0), 15);
  if (bala) out.push({ id: 'bala', q: bala, p: { n: bala.shots } });
  const lagartixa = best((q) => q.climbs, 3);
  if (lagartixa) out.push({ id: 'lagartixa', q: lagartixa, p: { n: lagartixa.climbs } });
  const abraco = best((q) => q.pinnedSecs, 5);
  if (abraco) out.push({ id: 'abraco', q: abraco, p: { s: abraco.pinnedSecs } });
  const firsts = qs.filter((q) => q.firstShotTick >= 0).sort((a, b) => a.firstShotTick - b.firstShotTick);
  if (firsts.length) out.push({ id: 'apressado', q: firsts[0], p: {} });
  for (const q of qs) if (q.routed) out.push({ id: 'pao', q, p: {} });
  // Anjo da Guarda: name who was pulled out, and let them reply.
  for (const q of qs) {
    if (q.rescues <= 0) continue;
    const saved = inp.result.heroes.find((h) => h.side === inp.side && h.fate === 'ferido');
    const who = saved ? inp.heroes[saved.heroId]?.vulgo : undefined;
    if (who && who !== q.name) out.push({ id: 'anjo', q, p: { who }, replyBy: who, replyP: { name: q.name } });
  }
  return out;
}

/**
 * The Resenha thread for your side: an opener by outcome, how the heroes came out of it, 3–4 joke awards from the
 * battle's tallies, and a mother. If one of your heroes died, it's "{name} saiu do grupo.", a goodbye, and nothing else.
 */
export function resenha(inp: ResenhaInput): ResenhaMsg[] {
  const rng = new BanterRng(inp.seed);
  const won = inp.result.winner === inp.side;
  const mine = inp.result.heroes.filter((h) => h.side === inp.side);
  const hero = (id: string) => inp.heroes[id] ?? { vulgo: id, g: 'm' as const };
  const alive = mine.filter((h) => h.fate === 'ok' || h.fate === 'fugiu' || h.fate === 'ferido');
  // The dead don't post and don't get joked about: only squads with someone left standing take part. Nor do the
  // taken: a hero nobody can reach ("celular desligado") doesn't reply in the group, and nobody jokes about them.
  const taken = new Set(mine.filter((h) => h.fate === 'capturado').map((h) => h.heroId));
  const qs = totals(inp).filter((q) => q.alive > 0 && !(q.heroId && taken.has(q.heroId)));
  // Everyone on your side posts: living heroes by vulgo, the other squads by name ("Olheiro 1").
  const voices = [...alive.map((h) => hero(h.heroId).vulgo), ...qs.filter((q) => !q.heroId).map((q) => q.name)];
  const speaker = (not?: string) => {
    const pool = voices.filter((v) => v !== not);
    return pool.length ? rng.pick(pool) : voices[0] ?? '?';
  };
  const msgs: ResenhaMsg[] = [];
  const outcome = `${inp.side}.${won ? 'win' : 'loss'}`;
  msgs.push({ kind: 'msg', who: speaker(), key: `resenha.open.${outcome}.${1 + rng.int(OPENERS)}`, p: {} });

  const dead = mine.filter((h) => h.fate === 'morto');
  if (dead.length) {
    for (const d of dead) {
      const hd = hero(d.heroId);
      msgs.push({ kind: 'system', who: '', key: 'resenha.left', p: { name: hd.vulgo, g: hd.g } });
    }
    const gone = new Set(dead.map((d) => hero(d.heroId).vulgo));
    const rips = [1, 2, 3].slice(0, RIPS);
    for (const d of dead) {
      const hd = hero(d.heroId);
      const pool = voices.filter((v) => !gone.has(v));
      const n = rips.length ? rips.splice(rng.int(rips.length), 1)[0] : 1;
      msgs.push({ kind: 'msg', who: pool.length ? rng.pick(pool) : '…', key: `resenha.rip.${n}`, p: { name: hd.vulgo, g: hd.g } });
    }
    return msgs;
  }

  const hurt = [1, 2, 3];
  for (const h of mine) {
    const hd = hero(h.heroId);
    if (h.fate === 'ferido' && hurt.length) {
      const n = hurt.splice(rng.int(hurt.length), 1)[0];
      msgs.push({ kind: 'msg', who: hd.vulgo, key: `resenha.wounded.${n}`, p: { g: hd.g } });
    }
    if (h.fate === 'capturado') msgs.push({ kind: 'msg', who: speaker(hd.vulgo), key: 'resenha.captured', p: { name: hd.vulgo, g: hd.g } });
  }

  let awards = findAwards(qs, inp, false);
  if (awards.length < 3) {
    const seen = new Set(awards.map((a) => a.id));
    for (const a of findAwards(qs, inp, true)) if (!seen.has(a.id)) { awards.push(a); seen.add(a.id); }
  }
  // Shuffle (seeded), keep 4, and don't give one squad more than two.
  for (let i = awards.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [awards[i], awards[j]] = [awards[j], awards[i]];
  }
  const perSquad = new Map<number, number>();
  awards = awards.filter((a) => {
    const n = perSquad.get(a.q.squad) ?? 0;
    if (n >= 2) return false;
    perSquad.set(a.q.squad, n + 1);
    return true;
  }).slice(0, 4);
  for (const a of awards) {
    const pool = voices.filter((v) => v !== a.q.name && v !== a.replyBy);
    const by = pool.length ? rng.pick(pool) : speaker(a.q.name);
    msgs.push({ kind: 'msg', who: by, key: `award.${a.id}`, p: { name: a.q.name, g: a.q.g, ...a.p } });
    msgs.push({ kind: 'msg', who: a.replyBy ?? a.q.name, key: `award.${a.id}.r`, p: { g: a.q.g, ...(a.replyP ?? {}) } });
  }

  const moms = alive.length ? alive : [];
  if (moms.length) {
    const m = hero(rng.pick(moms).heroId);
    msgs.push({ kind: 'mom', who: '', whoKey: 'resenha.mom', whoP: { name: m.vulgo, g: m.g }, key: `resenha.mom.${1 + rng.int(MOMS)}`, p: {} });
  }
  return msgs;
}

// ---------------------------------------------------------------- the morro radio (C6)

/**
 * What the radio on the morro talks about between turns, in the same voice as the bonde's radio in a fight.
 * `us` / `them` is whose it was (see `campHeard`); `all` is the morro itself.
 */
export type CampCue =
  | 'denuncia' | 'x9' | 'convoyArrived' | 'convoyAmbushed' | 'baile' | 'baileBroken'
  | 'warn' | 'operacao' | 'ocupacao' | 'aftermath' | 'lendaria' | 'retire';
export type CampSide = 'us' | 'them' | 'all';

/** Lines per pool: `radio.camp.<cue>.<side>.<n>`, n from 1. */
export const CAMP_RADIO: Readonly<Record<string, number>> = {
  'denuncia.us': 3, // our call to the asfalto went through, nobody traced it
  'denuncia.them': 3, // somebody called the asfalto on one of ours
  'x9.us': 3, // the call was traced back to us: X9 descoberto
  'x9.them': 3, // the call was traced back to them
  'convoyArrived.us': 3,
  'convoyArrived.them': 2,
  'convoyAmbushed.us': 3, // we took theirs on the asfalto
  'convoyAmbushed.them': 3, // ours was taken
  'baile.us': 3,
  'baile.them': 2,
  'baileBroken.us': 3, // we broke the proceder
  'baileBroken.them': 3, // they broke it on our baile
  'warn.all': 3, // the madrugada starts with one of ours too hot
  'operacao.us': 3,
  'operacao.them': 2,
  'ocupacao.us': 2,
  'ocupacao.them': 2,
  'aftermath.all': 3, // the turn after an Operação: the quiet
  'lendaria.us': 3,
  'lendaria.them': 2,
  'retire.us': 3, // somber: no jokes, no swearing
};
/** At most this many radio lines per turn: the heaviest news goes first, the rest waits for the Crônica. */
export const CAMP_MAX = 3;
/** The engine's Operação line (`resolveMadrugadaOperacoes`): a sector this hot can get one tonight. */
export const OPERACAO_HEAT = 60;

/** One thing the radio heard about, before it's put into words. */
export interface CampHeard {
  cue: CampCue;
  side: CampSide;
  p: Params;
}

/** Heaviest first. */
const CAMP_ORDER: readonly string[] = [
  'x9.us', 'ocupacao.us', 'operacao.us', 'baileBroken.them', 'baileBroken.us', 'convoyAmbushed.them', 'convoyAmbushed.us',
  'denuncia.them', 'x9.them', 'warn.all', 'ocupacao.them', 'operacao.them', 'convoyArrived.us', 'denuncia.us',
  'convoyArrived.them', 'baile.us', 'baile.them', 'aftermath.all',
];

const CHRON_CUE: Partial<Record<ChronicleEntry['kind'], CampCue>> = {
  denuncia: 'denuncia',
  denunciaTraced: 'x9',
  convoyArrived: 'convoyArrived',
  convoyAmbushed: 'convoyAmbushed',
  baile: 'baile',
  baileBroken: 'baileBroken',
  operacao: 'operacao',
  ocupacao: 'ocupacao',
};

/** What the screen last showed (the C4 stinger snapshot fits). */
export interface CampSeen {
  tod: string;
  chron: number;
}

/**
 * What the radio has to say about the turn that just closed, from `viewer`'s side: new Crônica entries (one line
 * per kind and side, the first sector named), the madrugada warning, and the quiet after an Operação.
 * With no `prev` (the campaign was just opened) the radio says nothing. Pure.
 *
 * `nameOf` names a sector for the madrugada warning (the Crônica entries carry their own names).
 *
 * Whose it was: the entry's faction for everything but a clean Denúncia, which names nobody. That one was aimed at
 * the target's owner, so it's `them` when the target is ours.
 */
export function campHeard(
  prev: CampSeen | undefined, m: MorroState, viewer: FactionId, nameOf: (sectorId: string) => string = (id) => id,
): CampHeard[] {
  if (!prev || m.phase === 'ended') return [];
  const found = new Map<string, CampHeard>();
  let opNow = false;
  for (const e of m.chronicle.slice(prev.chron)) {
    const cue = CHRON_CUE[e.kind];
    if (!cue) continue;
    if (cue === 'operacao' || cue === 'ocupacao') opNow = true;
    // A clean Denúncia names nobody. With two crews, one that didn't land on us was ours; with more (E1), anyone
    // could have made the call, so the radio only speaks up when it landed on us.
    const notOnUs = m.sectors[e.sectorId ?? '']?.owner !== viewer;
    if (cue === 'denuncia' && notOnUs && (m.factionOrder?.length ?? 2) > 2) continue;
    const ours = cue === 'denuncia' ? notOnUs : e.faction === viewer;
    const side: CampSide = ours ? 'us' : 'them';
    const k = `${cue}.${side}`;
    if (!found.has(k)) found.set(k, { cue, side, p: { sector: String(e.params.sector ?? '') } });
  }
  if (m.tod === 'madrugada' && prev.tod !== 'madrugada') {
    let hot: { id: string; heat: number } | null = null;
    for (const id of Object.keys(m.sectors).sort()) {
      const st = m.sectors[id];
      if (st.owner !== viewer || st.occupiedUntilTurn >= m.turn || st.heat < OPERACAO_HEAT) continue;
      if (!hot || st.heat > hot.heat) hot = { id, heat: st.heat };
    }
    if (hot) found.set('warn.all', { cue: 'warn', side: 'all', p: { sector: nameOf(hot.id) } });
  }
  if (!opNow && prev.tod !== m.tod && m.chronicle.some((e) => (e.kind === 'operacao' || e.kind === 'ocupacao') && e.turn === m.turn - 2)) {
    found.set('aftermath.all', { cue: 'aftermath', side: 'all', p: {} });
  }
  const out: CampHeard[] = [];
  for (const k of CAMP_ORDER) {
    const h = found.get(k);
    if (h) out.push(h);
  }
  return out.slice(0, CAMP_MAX);
}

/** Someone the radio can put on the air: a living hero's vulgo. */
export interface CampVoice {
  name: string;
  g: 'm' | 'f';
}

/** The morro radio: seeded, and it doesn't repeat itself until a pool runs dry. One per campaign screen. */
export class MorroRadio {
  private rng: BanterRng;
  private used = new Set<string>();

  constructor(seed: number) {
    this.rng = new BanterRng(seed);
  }

  /**
   * Put one thing heard into words. Who says it is one of `voices` (never the hero it's about); with nobody left
   * to speak, it's the morro (`who: ''`).
   */
  say(heard: CampHeard, voices: readonly CampVoice[]): Line | null {
    const pool = `${heard.cue}.${heard.side}`;
    const n = CAMP_RADIO[pool] ?? 0;
    if (!n) return null;
    let free: string[] = [];
    for (let i = 1; i <= n; i++) if (!this.used.has(`radio.camp.${pool}.${i}`)) free.push(`radio.camp.${pool}.${i}`);
    if (!free.length) {
      for (let i = 1; i <= n; i++) this.used.delete(`radio.camp.${pool}.${i}`);
      free = Array.from({ length: n }, (_, i) => `radio.camp.${pool}.${i + 1}`);
    }
    const key = this.rng.pick(free);
    this.used.add(key);
    const others = voices.filter((v) => v.name !== heard.p.name);
    const who = others.length ? this.rng.pick(others).name : '';
    return { who, key, p: { ...heard.p } };
  }

  /** Everything heard this turn, in order. */
  lines(heard: readonly CampHeard[], voices: readonly CampVoice[]): Line[] {
    const out: Line[] = [];
    for (const h of heard) {
      const l = this.say(h, voices);
      if (l) out.push(l);
    }
    return out;
  }
}

// ---------------------------------------------------------------- Caramelo (C6 · B9b)

/** Caramelo's lines when he bolts from somebody you can't see (`banter.caramelo.<n>`). */
export const CARAMELO_LINES = 3;
/** At most one Caramelo warning this often (seconds). */
export const CARAMELO_COOLDOWN = 22;
/** How close (cells) a hidden soldier has to be for the dog's run to mean something. */
export const CARAMELO_RANGE = 3.2;

/** The dog as the render sees him: his mode and his cell. */
export interface DogView {
  mode: string;
  cx: number;
  cy: number;
}
/** An enemy soldier standing on the block, and whether your side sees them right now. */
export interface Lurker {
  cx: number;
  cy: number;
  seen: boolean;
}

/**
 * Caramelo as intel (design bible §12.4): when the dog starts running and an enemy your side can't see is close to
 * him, somebody on the radio notices. Read-only and cosmetic, with its own RNG; it never touches the battle.
 * At most once every `CARAMELO_COOLDOWN` s, and never while the bonde is quiet after a death (`quiet`).
 */
export class CarameloWatch {
  private rng: BanterRng;
  private last = -Infinity;
  private prevMode = '';
  private n = 0;

  constructor(seed: number) {
    this.rng = new BanterRng(seed);
  }

  /** Call every frame. Returns a line and where the lurker is, on the frame the dog bolts from one. */
  update(now: number, dog: DogView | null, lurkers: readonly Lurker[], quiet: boolean, voices: readonly CampVoice[] = []):
    { line: Line; at: { cx: number; cy: number } } | null {
    const was = this.prevMode;
    this.prevMode = dog?.mode ?? '';
    if (!dog || dog.mode !== 'flee' || was === 'flee') return null;
    if (quiet || now - this.last < CARAMELO_COOLDOWN) return null;
    let best: Lurker | null = null;
    let bestD = CARAMELO_RANGE * CARAMELO_RANGE;
    for (const l of lurkers) {
      if (l.seen) continue;
      const dx = l.cx - dog.cx;
      const dy = l.cy - dog.cy;
      const d = dx * dx + dy * dy;
      if (d <= bestD) {
        bestD = d;
        best = l;
      }
    }
    if (!best) return null;
    this.last = now;
    const key = `banter.caramelo.${1 + ((this.n + this.rng.int(CARAMELO_LINES)) % CARAMELO_LINES)}`;
    this.n++;
    const v = voices.length ? this.rng.pick(voices) : null;
    return { line: { who: v?.name ?? '', key, p: {} }, at: { cx: best.cx, cy: best.cy } };
  }
}

/** Every i18n key this module can produce, for the i18n completeness test. */
export function allBanterKeys(): string[] {
  const keys: string[] = [];
  for (const [id, n] of Object.entries(QUIRKS)) for (let i = 1; i <= n; i++) keys.push(`banter.${id}.${i}`);
  for (let i = 1; i <= GENERIC_LINES; i++) keys.push(`banter.any.${i}`);
  for (let i = 1; i <= GRIEF_LINES; i++) keys.push(`banter.grief.${i}`);
  for (const [cue, n] of Object.entries(MORRO)) for (let i = 1; i <= n; i++) keys.push(`morro.${cue}.${i}`);
  for (const s of ['atk', 'def']) for (const o of ['win', 'loss']) for (let i = 1; i <= OPENERS; i++) keys.push(`resenha.open.${s}.${o}.${i}`);
  keys.push('resenha.left', 'resenha.captured', 'resenha.wounded.1', 'resenha.wounded.2', 'resenha.wounded.3', 'resenha.mom');
  for (let i = 1; i <= RIPS; i++) keys.push(`resenha.rip.${i}`);
  for (let i = 1; i <= MOMS; i++) keys.push(`resenha.mom.${i}`);
  for (const a of ['chinelo', 'placa', 'reza', 'bala', 'lagartixa', 'abraco', 'apressado', 'pao', 'anjo']) keys.push(`award.${a}`, `award.${a}.r`);
  keys.push(...campRadioKeys());
  for (let i = 1; i <= CARAMELO_LINES; i++) keys.push(`banter.caramelo.${i}`);
  return keys;
}

/** Every morro radio key (C6). */
export function campRadioKeys(): string[] {
  const keys: string[] = [];
  for (const [pool, n] of Object.entries(CAMP_RADIO)) for (let i = 1; i <= n; i++) keys.push(`radio.camp.${pool}.${i}`);
  return keys;
}
