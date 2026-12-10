/**
 * E5 · Campaign harness: whole AI-only campaigns on a morro, headless.
 *
 * Every crew (the player's Bonde too) plays `planAiOrders`; fights go through the off-screen auto-resolve. It prints
 * who won and how, how long campaigns last, who gets wiped out and when, and how the small crew grows.
 *
 * Usage:
 *   npm run camp:batch -- [seeds] [--graph complexo|ladeira-torta]
 *   npm run camp:batch -- 6 --calibrate     every fight is also fought in the tactical sim: predicted vs real
 *   npm run camp:batch -- 20 --tactical     the Bonde's own fights are fought tactically (like the Auto button)
 */
import { Battle, buildGrid } from '../src/sim/index';
import { KITS } from '../src/content/kits';
import { getMap } from '../src/content/maps/index';
import { aiAttackPlan, defensePlan } from '../src/content/plans';
import { HEROES } from '../src/content/heroes';
import {
  activeFactions,
  applyConfrontoResult,
  ATTACK_BY_LINK,
  autoResolveConfronto,
  buildConfrontoBrief,
  createCampaign,
  MORRO_GRAPHS,
  offscreenOdds,
  planAiOrders,
  planFromSquads,
  resolveOrders,
  sectorsHeld,
  submitOrders,
  survivingSquadIds,
  type FactionId,
  type MorroState,
} from '../src/sim/strategic/index';

const args = process.argv.slice(2);
let seeds = 20;
let graphId = 'complexo';
let calibrate = false;
let tactical = false;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--graph' && args[i + 1]) graphId = args[++i];
  else if (a.startsWith('--graph=')) graphId = a.slice(8);
  else if (a === '--calibrate') calibrate = true;
  else if (a === '--tactical') tactical = true;
  else if (/^\d+$/.test(a)) seeds = Number(a);
}
const graph = MORRO_GRAPHS[graphId];
if (!graph) throw new Error(`unknown graph ${graphId}: ${Object.keys(MORRO_GRAPHS).join(', ')}`);

const PLAYER: FactionId = 'bonde';

/** Fight a Confronto in the tactical sim exactly like the campaign's Auto button (minus heroes and morale). */
function fightTactically(state: MorroState, confId: string): boolean {
  const brief = buildConfrontoBrief(state, confId, graph, (id) => getMap(id));
  const grid = buildGrid(brief.mapDef);
  const atk = planFromSquads(aiAttackPlan(grid, ATTACK_BY_LINK[brief.confronto.linkKind] ?? 'becos'), brief.atkSquads);
  const def = planFromSquads(
    brief.defCustomPlan ?? defensePlan(grid, brief.defTemplate),
    brief.defSquads,
    brief.reserveDefSquads,
  );
  const b = new Battle({ grid, kits: KITS, atk: atk.plan, def: def.plan, seed: brief.seed, tod: brief.tod });
  const result = b.runToEnd();
  const conf = brief.confronto;
  applyConfrontoResult(state, {
    confrontoId: confId,
    result,
    survivingAtkIds: survivingSquadIds(b, result, 'atk', atk.squadMap, conf.atkSquadIds),
    survivingDefIds: survivingSquadIds(b, result, 'def', def.squadMap, [...conf.defSquadIds, ...conf.reserveDefSquadIds]),
  });
  return result.winner === 'atk';
}

interface Run {
  win: MorroState['win'];
  turns: number;
  fights: number;
  eliminated: Partial<Record<FactionId, number>>;
  bondeAt: Record<number, number>;
  peak: Partial<Record<FactionId, number>>;
  final: Partial<Record<FactionId, number>>;
}

/** flips[from][to]: sectors that changed hands (from 'null' = empty ground, to 'null' = an Ocupação). */
const flips: Record<string, Record<string, number>> = {};
/** How many Confrontos a turn hands the player: [turns with 0, 1, 2, 3, 4+]. */
const playerLoad = [0, 0, 0, 0, 0];
const calib: Array<{ p: number; won: boolean; f?: Record<string, unknown> }> = [];
const dumpAt = args.find((a) => a.startsWith('--dump='))?.slice(7);

function play(seed: number): Run {
  const s = createCampaign({
    seed,
    graph,
    heroes: { bonde: [HEROES.mira, HEROES.gato], firma: [HEROES.muralha, HEROES.tubarao] },
  });
  let fights = 0;
  const bondeAt: Record<number, number> = {};
  const peak: Partial<Record<FactionId, number>> = {};
  while (s.phase !== 'ended') {
    if (s.tod === 'manha' || s.turn === 1) bondeAt[s.day] = sectorsHeld(s, PLAYER, graph);
    for (const f of s.factionOrder) peak[f] = Math.max(peak[f] ?? 0, sectorsHeld(s, f, graph));
    const before = graph.sectors.map((d) => s.sectors[d.id].owner);
    for (const f of activeFactions(s)) submitOrders(s, f, planAiOrders(s, f, graph), graph);
    const confs = resolveOrders(s, graph);
    if (!s.factions[PLAYER].eliminatedTurn) {
      const mine = confs.filter((c) => c.attacker === PLAYER || c.defender === PLAYER).length;
      playerLoad[Math.min(4, mine)]++;
    }
    for (const c of confs) {
      if (s.phase !== 'baque') break;
      fights++;
      const involvesPlayer = c.attacker === PLAYER || c.defender === PLAYER;
      if (calibrate) {
        const p = offscreenOdds(s, c.id, graph);
        const kits = (ids: string[]) => ids.map((id) => s.squads.find((q) => q.id === id)?.kit ?? '?');
        const f = {
          atk: kits(c.atkSquadIds),
          def: kits(c.defSquadIds),
          res: kits(c.reserveDefSquadIds),
          link: c.linkKind,
          edge: c.attackEdge,
          tod: c.tod,
          pux: s.sectors[c.sectorId].puxadinho,
          kind: graph.sectors.find((d) => d.id === c.sectorId)!.kind,
          convoy: !!c.convoyId,
        };
        calib.push({ p, won: fightTactically(s, c.id), f });
      } else if (tactical && involvesPlayer) {
        fightTactically(s, c.id);
      } else {
        autoResolveConfronto(s, c.id, graph);
      }
    }
    graph.sectors.forEach((d, i) => {
      const a = String(before[i]);
      const b = String(s.sectors[d.id].owner);
      if (a !== b) (flips[a] ??= {})[b] = (flips[a][b] ?? 0) + 1;
    });
    if (s.turn > s.maxTurns + 2) break;
  }
  const eliminated: Partial<Record<FactionId, number>> = {};
  const final: Partial<Record<FactionId, number>> = {};
  for (const f of s.factionOrder) {
    if (s.factions[f].eliminatedTurn) eliminated[f] = s.factions[f].eliminatedTurn;
    final[f] = sectorsHeld(s, f, graph);
  }
  return { win: s.win, turns: s.turn, fights, eliminated, bondeAt, peak, final };
}

const t0 = performance.now();
const runs: Run[] = [];
for (let seed = 1; seed <= seeds; seed++) runs.push(play(seed));
const ms = performance.now() - t0;

const factions = createCampaign({ graph }).factionOrder;
const pct = (n: number) => `${Math.round((100 * n) / runs.length)}%`;
const avg = (xs: number[]) => (xs.length ? (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1) : '–');

console.log(`\n${graph.name} · ${runs.length} campaigns · ${(ms / runs.length).toFixed(0)} ms each${calibrate ? ' · tactical fights' : tactical ? ' · Bonde fights tactical' : ''}`);
console.log(`turns: avg ${avg(runs.map((r) => r.turns))} · fights/campaign ${avg(runs.map((r) => r.fights))}`);
console.log('\nwinner         dominio  dono   respeito  total | wiped out (avg turn) | peak  final');
for (const f of factions) {
  const by = (reason: string) => runs.filter((r) => r.win?.winner === f && r.win.reason === reason).length;
  const won = runs.filter((r) => r.win?.winner === f).length;
  const out = runs.filter((r) => r.eliminated[f]);
  console.log(
    `${f.padEnd(14)} ${pct(by('dominio')).padStart(6)} ${pct(by('donoDoMorro')).padStart(6)} ${pct(by('respeito')).padStart(8)} ${pct(won).padStart(6)} | ${pct(out.length).padStart(5)} (${avg(out.map((r) => r.eliminated[f]!)).padStart(5)})      | ${avg(runs.map((r) => r.peak[f] ?? 0)).padStart(4)} ${avg(runs.map((r) => r.final[f] ?? 0)).padStart(5)}`,
  );
}
for (const reason of ['dominio', 'donoDoMorro', 'respeito']) {
  const rs = runs.filter((r) => r.win?.reason === reason);
  if (rs.length) console.log(`  ${reason}: ${rs.length} · day ${avg(rs.map((r) => Math.ceil(r.win!.turn / 4)))} (earliest ${Math.min(...rs.map((r) => Math.ceil(r.win!.turn / 4)))})`);
}
const noWin = runs.filter((r) => !r.win).length;
if (noWin) console.log(`no winner: ${noWin}`);
console.log(`\nsectors taken per campaign (row lost to column):`);
const cols = [...factions, 'null'];
console.log(`${''.padEnd(8)}${cols.map((c) => c.padStart(7)).join('')}`);
for (const r of cols) console.log(`${r.padEnd(8)}${cols.map((c) => ((flips[r]?.[c] ?? 0) / runs.length).toFixed(1).padStart(7)).join('')}`);
const loadN = playerLoad.reduce((a, b) => a + b, 0);
console.log(`\nBonde fights per turn: ${playerLoad.map((n, i) => `${i === 4 ? '4+' : i}: ${((100 * n) / loadN).toFixed(0)}%`).join(' · ')}`);
const days = [1, 2, 3, 5, 8, 12, 15];
console.log(`\nBonde sectors by day: ${days.map((d) => `d${d} ${avg(runs.filter((r) => r.bondeAt[d] !== undefined).map((r) => r.bondeAt[d]))}`).join(' · ')}`);

if (dumpAt) (await import('node:fs')).writeFileSync(dumpAt, JSON.stringify(calib));
if (calibrate && calib.length) {
  console.log('\ncalibration (off-screen odds vs the tactical sim):');
  const buckets = [0, 0.2, 0.4, 0.6, 0.8, 1.01];
  for (let i = 0; i < buckets.length - 1; i++) {
    const inB = calib.filter((c) => c.p >= buckets[i] && c.p < buckets[i + 1]);
    if (!inB.length) continue;
    const real = inB.filter((c) => c.won).length / inB.length;
    console.log(`  p ${buckets[i].toFixed(1)}–${Math.min(1, buckets[i + 1]).toFixed(1)}: n ${String(inB.length).padStart(4)} · predicted ${avg(inB.map((c) => c.p * 100))}% · tactical ${(real * 100).toFixed(0)}%`);
  }
  console.log(`  all: predicted ${avg(calib.map((c) => c.p * 100))}% · tactical ${((100 * calib.filter((c) => c.won).length) / calib.length).toFixed(0)}%`);
}
