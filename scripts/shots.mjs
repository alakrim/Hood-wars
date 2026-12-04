// Headless screenshots + frame cost for each screen and graphics tier.
//
//   npm run shots                               all screens, q=low and q=high, into shots/
//   npm run shots -- --q=high --only=battle     one tier, one screen
//   npm run shots -- --dsf=2 --params=tod=tarde extra URL params (e.g. a time of day), retina shots
//   npm run shots -- --seed=7                   another Math.random seed (default 1: same plans every run)
//   npm run shots -- --settle=4000              wait longer before each shot (default 1200 ms)
//
// Starts its own Vite dev server, drives the app through `window.vulgo`, prints draw calls / triangles per
// screen and writes shots/report.json. Exits 1 if the page threw an error. SwiftShader measures draw calls and
// correctness, not real phone performance.
import { createServer } from 'vite';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const body = a.replace(/^--/, '');
  const i = body.indexOf('=');
  return i < 0 ? [body, '1'] : [body.slice(0, i), body.slice(i + 1)];
}));
const tiers = (args.q ?? 'low,high').split(',');
const SCREENS = ['menu', 'morro', 'arsenal', 'deployAtk', 'deployDef', 'slice', 'closeup', 'battle'];
const only = args.only ? args.only.split(',') : SCREENS;
const out = args.out ?? 'shots';
const dsf = Number(args.dsf ?? 1);
const extra = args.params ? `&${args.params}` : '';
const battleWait = Number(args.wait ?? 6000);
const seed = Number(args.seed ?? 1);
/** ms to let the damped camera and FX settle before the shot (SwiftShader at q=high runs only a few fps). */
const settle = Number(args.settle ?? 1200);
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
  await page.waitForTimeout(settle);
  return page.evaluate(() => {
    const { camera } = window.vulgo.stage;
    const cam = camera.position.toArray().map((v) => +v.toFixed(3)).join(',');
    const tm = window.vulgo.stage.world.timings ?? {};
    const boot = `tex ${Math.round(tm.surfaceMs ?? 0)} / bake ${Math.round(tm.bakeMs ?? 0)} ms`;
    return { ...window.vulgo.stage.perf.info, cam, boot };
  });
}

/** Kill the orbit's leftover damping (the menu's auto-rotate) so the camera sits exactly on the screen's preset. */
const still = (page) => page.evaluate(() => {
  const c = window.vulgo.stage.controls;
  c._sphericalDelta.set(0, 0, 0);
  c._panOffset.set(0, 0, 0);
  c._scale = 1;
});

const steps = {
  menu: async () => {},
  morro: async (page) => {
    await page.evaluate(() => window.vulgo.startCampaign(true));
    await page.waitForSelector('.sec-badge', { timeout: 15000 });
    await still(page);
  },
  arsenal: async (page) => {
    await page.evaluate(() => window.vulgo.startCampaign(true));
    await page.waitForSelector('.sec-badge', { timeout: 15000 });
    await still(page);
    await page.evaluate(() => {
      const btn = [...document.querySelectorAll('.topbar button')].find((b) => b.textContent?.includes('Arsenal'));
      btn?.click();
    });
    await page.waitForSelector('.modal', { timeout: 10000 });
  },
  deployAtk: async (page) => { await page.evaluate(() => window.vulgo.attack()); await still(page); },
  deployDef: async (page) => { await page.evaluate(() => window.vulgo.defend()); await still(page); },
  // The Andares slider at level 2 (the slider sets level + 0.5).
  slice: async (page) => { await page.evaluate(() => { window.vulgo.defend(); window.vulgo.stage.setSlice(2.5); }); await still(page); },
  /** Close on the Escadão and its walls: for checking materials and AO. */
  closeup: async (page) => {
    await page.evaluate(() => {
      window.vulgo.defend();
      const { controls, camera } = window.vulgo.stage;
      controls.target.set(-0.5, 2.2, 1.5);
      camera.position.set(3.2, 5.4, 6.4);
      controls.update();
    });
    await still(page);
  },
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
    // Seed Math.random so the same plans and camera come up every run (pixel diffs between builds).
    await page.addInitScript((s0) => {
      let s = s0 >>> 0;
      Math.random = () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      // First-time hints (C4) stay out of the shots.
      try {
        localStorage.setItem('vulgo.hint.camp', '1');
        localStorage.setItem('vulgo.hint.deploy', '1');
      } catch { /* storage blocked */ }
    }, seed);
    page.on('pageerror', (e) => { errors++; console.error(`[${q}/${screen}] page error:`, e.message); });
    page.on('console', (m) => { if (m.type() === 'error') { errors++; console.error(`[${q}/${screen}] console error:`, m.text()); } });
    await page.goto(`${base}?q=${q}${extra}`);
    await page.waitForFunction(() => !!window.vulgo?.stage, null, { timeout: 30000 });
    await steps[screen](page);
    const info = await frame(page);
    const file = join(out, `${screen}-${q}.png`);
    await page.screenshot({ path: file });
    rows.push({ screen, q, scene: info.scene, calls: info.calls, tris: info.tris, fps: info.fps, boot: info.boot, cam: info.cam, file });
    await ctx.close();
  }
}
await browser.close();
await server.close();

console.table(rows.map(({ screen, q, scene, calls, tris, fps, boot }) => ({ screen, q, scene, calls, tris, fps, boot })));
writeFileSync(join(out, 'report.json'), JSON.stringify({ params: extra, dsf, seed, rows }, null, 2));
if (errors) {
  console.error(`${errors} page/console error(s)`);
  process.exit(1);
}
