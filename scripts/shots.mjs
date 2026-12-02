// Headless screenshots + frame cost for each screen and graphics tier.
//
//   npm run shots                               all screens, q=low and q=high, into shots/
//   npm run shots -- --q=high --only=battle     one tier, one screen
//   npm run shots -- --dsf=2 --params=tod=tarde extra URL params (e.g. a time of day), retina shots
//
// Starts its own Vite dev server, drives the app through `window.vulgo`, prints draw calls / triangles per
// screen and writes shots/report.json. Exits 1 if the page threw an error. SwiftShader measures draw calls and
// correctness, not real phone performance.
import { createServer } from 'vite';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, v] = a.replace(/^--/, '').split('=');
  return [k, v ?? '1'];
}));
const tiers = (args.q ?? 'low,high').split(',');
const SCREENS = ['menu', 'deployAtk', 'deployDef', 'slice', 'battle'];
const only = args.only ? args.only.split(',') : SCREENS;
const out = args.out ?? 'shots';
const dsf = Number(args.dsf ?? 1);
const extra = args.params ? `&${args.params}` : '';
const battleWait = Number(args.wait ?? 6000);
mkdirSync(out, { recursive: true });

// Playwright + Chromium are preinstalled outside the project (never `npx playwright install`). Node's ESM resolver
// ignores NODE_PATH, so load it through require.
const { chromium } = createRequire(import.meta.url)('playwright');

const server = await createServer({ logLevel: 'error', server: { port: 5199, strictPort: false, host: '127.0.0.1' } });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

/** Let a few frames settle, then read the frame meter. */
async function frame(page) {
  await page.waitForTimeout(1200);
  return page.evaluate(() => ({ ...window.vulgo.stage.perf.info }));
}

const steps = {
  menu: async () => {},
  deployAtk: async (page) => page.evaluate(() => window.vulgo.attack()),
  deployDef: async (page) => page.evaluate(() => window.vulgo.defend()),
  slice: async (page) => page.evaluate(() => { window.vulgo.defend(); window.vulgo.stage.setSlice(1); }),
  battle: async (page) => {
    await page.evaluate(() => window.vulgo.defend());
    await page.click('.btn.go');
    await page.waitForSelector('.push button.primary', { timeout: 15000 });
    await page.click('.push button.primary');
    const go = await page.waitForSelector('.refacing .btn.def', { timeout: 15000 }).catch(() => null);
    if (go) await go.click();
    await page.waitForTimeout(battleWait);
  },
};

const rows = [];
let errors = 0;
for (const q of tiers) {
  for (const screen of only) {
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: dsf, locale: 'pt-BR' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { errors++; console.error(`[${q}/${screen}] page error:`, e.message); });
    page.on('console', (m) => { if (m.type() === 'error') { errors++; console.error(`[${q}/${screen}] console error:`, m.text()); } });
    await page.goto(`${base}?q=${q}${extra}`);
    await page.waitForFunction(() => !!window.vulgo?.stage, null, { timeout: 30000 });
    await steps[screen](page);
    const info = await frame(page);
    const file = join(out, `${screen}-${q}.png`);
    await page.screenshot({ path: file });
    rows.push({ screen, q, calls: info.calls, tris: info.tris, file });
    await ctx.close();
  }
}
await browser.close();
await server.close();

console.table(rows.map(({ screen, q, calls, tris }) => ({ screen, q, calls, tris })));
writeFileSync(join(out, 'report.json'), JSON.stringify({ params: extra, dsf, rows }, null, 2));
if (errors) {
  console.error(`${errors} page/console error(s)`);
  process.exit(1);
}
