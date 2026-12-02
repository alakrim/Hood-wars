/**
 * Balance harness (design bible §12.4): runs AI-vs-AI battles headless and prints
 * win rates per defense template.
 * Usage:
 *   npm run sim:batch -- [seedsPerTemplate] [--map uma-laje|quadra|valao|all] [--tod tarde|noite|madrugada|manha|all]
 */
import { Battle, buildGrid, isTimeOfDay, TIME_OF_DAY_ORDER, type TimeOfDay } from '../src/sim/index';
import { KITS } from '../src/content/kits';
import { getMap, MAP_ORDER, type MapId } from '../src/content/maps/index';
import { aiAttackPlan, ATK_TEMPLATES, defensePlan, DEF_TEMPLATES } from '../src/content/plans';

const args = process.argv.slice(2);
let seeds = 40;
let mapArg = 'uma-laje';
let todArg = 'noite';

for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--map' && args[i + 1]) {
    mapArg = args[++i];
  } else if (a.startsWith('--map=')) {
    mapArg = a.slice('--map='.length);
  } else if (a === '--tod' && args[i + 1]) {
    todArg = args[++i];
  } else if (a.startsWith('--tod=')) {
    todArg = a.slice('--tod='.length);
  } else if (/^\d+$/.test(a)) {
    seeds = Number(a);
  }
}

const mapIds: MapId[] = mapArg === 'all' ? MAP_ORDER : [getMap(mapArg).id as MapId];
const tods: readonly TimeOfDay[] = todArg === 'all' ? TIME_OF_DAY_ORDER : [isTimeOfDay(todArg) ? todArg : 'noite'];

function runCase(mapId: MapId, tod: TimeOfDay): void {
  const mapDef = getMap(mapId);
  const grid = buildGrid(mapDef);
  const t0 = performance.now();
  let battles = 0;
  const total: Record<string, number> = {};

  if (mapIds.length > 1 || mapArg !== 'uma-laje' || tods.length > 1 || todArg !== 'noite') {
    console.log(`\n=== ${mapDef.name} (${mapDef.id}) · ${tod} ===`);
  }

  for (const atkTpl of ATK_TEMPLATES) {
    for (const tpl of DEF_TEMPLATES) {
      let atkWins = 0;
      let secs = 0;
      const reasons: Record<string, number> = {};
      let atkDead = 0;
      let defDead = 0;
      for (let seed = 1; seed <= seeds; seed++) {
        const b = new Battle({ grid, kits: KITS, atk: aiAttackPlan(grid, atkTpl), def: defensePlan(grid, tpl), seed, tod });
        const r = b.runToEnd();
        battles++;
        if (r.winner === 'atk') atkWins++;
        secs += r.seconds;
        reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
        atkDead += r.casualties.atk.dead;
        defDead += r.casualties.def.dead;
      }
      total[atkTpl] = (total[atkTpl] ?? 0) + atkWins;
      total[tpl] = (total[tpl] ?? 0) + (seeds - atkWins);
      console.log(
        `${atkTpl.padEnd(10)} vs ${tpl.padEnd(15)} atk win ${((100 * atkWins) / seeds).toFixed(0).padStart(3)}%  ` +
          `avg ${(secs / seeds).toFixed(0).padStart(3)}s  dead atk ${(atkDead / seeds).toFixed(1).padStart(4)} def ${(defDead / seeds).toFixed(1).padStart(4)}  ` +
          JSON.stringify(reasons),
      );
    }
  }
  const pct = (n: number) => `${((100 * n) / (seeds * 3)).toFixed(0)}%`;
  console.log('attack plans win:', ATK_TEMPLATES.map((t) => `${t} ${pct(total[t])}`).join('  '));
  console.log('defense plans hold:', DEF_TEMPLATES.map((t) => `${t} ${pct(total[t])}`).join('  '));
  const ms = performance.now() - t0;
  console.log(`${battles} battles in ${(ms / 1000).toFixed(1)}s (${(ms / battles).toFixed(0)} ms each)`);
}

for (const id of mapIds) {
  for (const tod of tods) runCase(id, tod);
}
