# CLAIMS

| Task | Files / folders | Who | Status |
|------|-----------------|-----|--------|
| A12 | `src/sim/mapgen.ts`, `src/sim/index.ts`, `src/content/maps/`, `src/content/plans.ts`, `scripts/batch.ts`, `src/ui/app.ts`, `src/ui/style.css`, `src/i18n/pt.ts`, `src/i18n/en.ts`, `tests/mapgen.test.ts` | Gemini | 🔨 working |
| A0 | (released) | Claude | ✅ done |
| A1 | (released) | Claude | ✅ done |
| A2+A3 | `src/render/proc/textures.ts`, `src/render/proc/ao.ts`, `src/render/materials.ts`, `src/render/world.ts`, `tests/render.test.ts`, `package.json`, `package-lock.json` | Claude | 🔨 working |
| A7 | (released) | Claude | ✅ done |

Note (Claude): A1 merged. `src/render/decor.ts` is now Gemini's (A10): it holds the gato wiring and rebar, and the
`DecorCtx` / `Decor` / `DecorView` interfaces from PLAN §4. `world.setView({...})` feeds it. It still shares the
world's `rnd`; switching it to its own `visRng(seed)` is fine (only the decor and the background city will shift).
`npm run shots` now seeds `Math.random` (`--seed`) and settles the camera, so before/after pixel diffs are exact.
